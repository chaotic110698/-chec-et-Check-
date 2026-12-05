// Quality gate. Run before every commit:  node tools/validate.js
// Fails (exit 1) on: illegal moves/positions, duplicates, missing translations, hard-coded text, bad paths.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Chess } from '../lib/chess.js/chess.js';
import { buildPrecache } from './build-precache.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const errors = [];
const warnings = [];
const err = (where, msg) => errors.push(`${where}: ${msg}`);
const rel = (p) => path.relative(ROOT, p);
const readJSON = (p) => {
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch (e) { err(rel(p), 'invalid JSON (' + e.message + ')'); return null; }
};
const SQ = /^[a-h][1-8]$/;
const clean = (san) => san.replace(/[+#!?]/g, '');
const nonEmpty = (s) => typeof s === 'string' && s.trim().length > 0;
const loc = (o) => o && typeof o === 'object' && nonEmpty(o.fr) && nonEmpty(o.en);

// ---------- positions ----------
function placementOk(fen) {
  const ranks = fen.split(' ')[0].split('/');
  if (ranks.length !== 8) return false;
  return ranks.every((r) => {
    let n = 0;
    for (const ch of r) { if (/[1-8]/.test(ch)) n += +ch; else if (/[pnbrqkPNBRQK]/.test(ch)) n++; else return false; }
    return n === 8;
  });
}
// Returns { fen, chess|null }. `needRules`: position must load in chess.js (kings etc.)
function resolvePosition(where, spec, needRules) {
  try {
    if (spec.uci) {
      const c = new Chess(spec.fen);
      for (const u of spec.uci) {
        let ok = null;
        try { ok = c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] || undefined }); } catch (e) { ok = null; }
        if (!ok) { err(where, `illegal uci move "${u}" after ${c.history().join(' ')}`); return null; }
      }
      return { fen: c.fen(), chess: c };
    }
    if (spec.moves) {
      const c = new Chess(spec.startFen || undefined);
      for (const m of spec.moves) {
        let ok = null;
        try { ok = c.move(m); } catch (e) { ok = null; }
        if (!ok) { err(where, `illegal move "${m}" after ${c.history().join(' ')}`); return null; }
      }
      return { fen: c.fen(), chess: c };
    }
    if (!nonEmpty(spec.fen)) { err(where, 'missing fen'); return null; }
    if (!placementOk(spec.fen)) { err(where, `bad piece placement in FEN "${spec.fen}"`); return null; }
    if (!needRules && !spec.fen.includes(' ')) return { fen: spec.fen, chess: null };
    const c = new Chess(spec.fen.includes(' ') ? spec.fen : spec.fen + ' w - - 0 1');
    return { fen: c.fen(), chess: c };
  } catch (e) {
    err(where, `invalid position (${e.message})`);
    return null;
  }
}
function checkShapes(where, spec) {
  for (const a of spec.arrows || []) {
    if (!SQ.test(a[0]) || !SQ.test(a[1])) err(where, `bad arrow ${JSON.stringify(a)}`);
  }
  for (const c of spec.circles || []) {
    const sq = Array.isArray(c) ? c[0] : c;
    if (!SQ.test(sq)) err(where, `bad circle ${JSON.stringify(c)}`);
  }
}
const statusOf = (c) => (c.isCheckmate() ? 'checkmate' : c.isStalemate() ? 'stalemate' : c.isCheck() ? 'check' : 'none');
const sig = (c) => c.fen().split(' ').slice(0, 4).join(' ');

// ---------- i18n ----------
const flat = (o, pre = '') => Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' ? flat(v, pre + k + '.') : [[pre + k, v]]));
const fr = readJSON(path.join(ROOT, 'i18n/fr.json'));
const en = readJSON(path.join(ROOT, 'i18n/en.json'));
let frKeys = new Set();
if (fr && en) {
  const a = new Map(flat(fr)); const b = new Map(flat(en));
  frKeys = new Set(a.keys());
  for (const k of a.keys()) if (!b.has(k)) err('i18n', `key "${k}" missing in en.json`);
  for (const k of b.keys()) if (!a.has(k)) err('i18n', `key "${k}" missing in fr.json`);
  for (const [k, v] of [...a, ...b]) if (!nonEmpty(v)) err('i18n', `empty value for "${k}"`);
}

// ---------- source files: no hard-coded text, no absolute paths ----------
function walk(dir, exts, out = []) {
  for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
    if (['node_modules', '.git', 'lib', 'tools', 'licenses'].includes(f.name)) continue;
    const p = path.join(dir, f.name);
    if (f.isDirectory()) walk(p, exts, out); else if (exts.some((e) => f.name.endsWith(e))) out.push(p);
  }
  return out;
}
for (const f of walk(ROOT, ['.html'])) {
  const src = fs.readFileSync(f, 'utf8');
  const text = src.replace(/<!--[\s\S]*?-->/g, '').replace(/<(script|style)[\s\S]*?<\/\1>/g, '').replace(/<[^>]*>/g, '');
  if (text.replace(/<!DOCTYPE html>/i, '').trim()) err(rel(f), 'contains hard-coded text: "' + text.trim().slice(0, 40) + '"');
  for (const m of src.matchAll(/(?:href|src)="([^"]+)"/g)) {
    if (/^(https?:)?\/\//.test(m[1])) err(rel(f), `external resource ${m[1]} (everything must be vendored)`);
    else if (m[1].startsWith('/')) err(rel(f), `absolute path ${m[1]} (use relative paths)`);
    else if (!m[1].startsWith('#') && !fs.existsSync(path.join(ROOT, m[1].split(/[?#]/)[0]))) err(rel(f), `missing file ${m[1]}`);
  }
}
const usedKeys = new Set();
for (const f of walk(path.join(ROOT, 'js'), ['.js'])) {
  const src = fs.readFileSync(f, 'utf8');
  const noComments = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
  for (const m of noComments.matchAll(/(["'`])(?:(?!\1)[^\\\n]|\\.)*?[àâäçéèêëîïôöùûüÿœÀÂÇÉÈÊËÎÏÔÙÛÜŒ](?:(?!\1)[^\\\n]|\\.)*?\1/g)) {
    err(rel(f), `hard-coded accented text ${m[0].slice(0, 50)} (move it to i18n/*.json)`);
  }
  if (/https?:\/\/(?!www\.gnu)/.test(noComments) && !/credits/.test(f)) err(rel(f), 'external URL in code (offline/CDN rule)');
  for (const m of src.matchAll(/\bt\('([A-Za-z0-9_.]+)'/g)) if (!m[1].endsWith('.')) usedKeys.add(m[1]);
  for (const m of src.matchAll(/titleKey: '([A-Za-z0-9_.]+)'/g)) usedKeys.add(m[1]);
  for (const m of src.matchAll(/data-i18n="([^"]+)"/g)) usedKeys.add(m[1]);
}
for (const k of usedKeys) if (frKeys.size && !frKeys.has(k)) err('i18n', `code uses key "${k}" which is not defined`);

// ---------- lexicon ----------
const norm = (s) => s.toLowerCase().replace(/’/g, "'").normalize('NFC');
const lexIds = new Set();
let lexCount = 0;
{
  const idx = readJSON(path.join(ROOT, 'data/lexicon/index.json'));
  const entries = [];
  for (const f of (idx && idx.files) || []) {
    const p = path.join(ROOT, 'data/lexicon', f);
    if (!fs.existsSync(p)) { err('lexicon', `file ${f} listed but missing`); continue; }
    const arr = readJSON(p);
    if (Array.isArray(arr)) arr.forEach((e) => entries.push([f, e]));
  }
  const seenTerm = { fr: new Map(), en: new Map() };
  for (const [f, e] of entries) {
    const w = `lexicon/${f}#${e.id}`;
    if (!/^[a-z0-9-]+$/.test(e.id || '')) err(w, 'bad or missing id');
    if (lexIds.has(e.id)) err(w, 'duplicate id');
    lexIds.add(e.id);
    for (const lang of ['fr', 'en']) {
      const d = e[lang];
      if (!d || !nonEmpty(d.term) || !nonEmpty(d.def)) { err(w, `missing ${lang} term/definition`); continue; }
      for (const t of new Set([d.term, ...(d.alt || [])])) {
        const k = norm(t);
        const prev = seenTerm[lang].get(k);
        if (prev && prev !== e.id) err(w, `${lang} term "${t}" already used by "${prev}"`);
        seenTerm[lang].set(k, e.id);
      }
    }
    if (e.fen || e.moves) {
      const pos = resolvePosition(w, e, false);
      checkShapes(w, e);
      if (pos && e.expect) {
        const c = pos.chess || new Chess(pos.fen);
        if (statusOf(c) !== e.expect) err(w, `expected ${e.expect} but position is ${statusOf(c)}`);
      }
    }
  }
  for (const [f, e] of entries) for (const s of e.see || []) if (!lexIds.has(s)) err(`lexicon/${f}#${e.id}`, `see: unknown id "${s}"`);
  lexCount = entries.length;
  if (lexCount < 120) err('lexicon', `only ${lexCount} entries (minimum 120)`);
}

// ---------- levels + lessons ----------
const levelsData = readJSON(path.join(ROOT, 'data/levels.json'));
const tagsKnown = new Set(Object.keys((fr && fr.tags) || {}));
const exSigs = new Map();
const themeNames = new Set(Object.keys((fr && fr.themes) || {}));
let nLessons = 0; let nExercises = 0;

function checkText(where, o, label) { if (!loc(o)) err(where, `${label} must have non-empty fr and en`); }
function checkExercise(file, ex, isQuiz) {
  const w = `${file}#${ex.id}`;
  nExercises++;
  if (!/^[a-z0-9-]+$/.test(ex.id || '')) { err(w, 'bad or missing exercise id'); return; }
  const isPuzzle = ex.type === 'puzzle';
  if (!isPuzzle) {
    if (!tagsKnown.has(ex.tag) && !(/^puzzle:/.test(ex.tag || '') && themeNames.has(ex.tag.slice(7)))) err(w, `tag "${ex.tag}" has no translation in i18n tags.*`);
    checkText(w, ex.prompt, 'prompt');
    checkText(w, ex.explain, 'explain');
    if (!isQuiz) checkText(w, ex.hint, 'hint');
  }
  checkShapes(w, ex);
  let key = '';
  const needsRules = ['find', 'line', 'reach', 'puzzle'].includes(ex.type);
  let pos = null;
  if (ex.type === 'puzzle') {
    if (!themeNames.has(ex.theme)) err(w, `puzzle theme "${ex.theme}" unknown (needs i18n themes.<theme>)`);
    if (!Array.isArray(ex.uci) || ex.uci.length < 2) { err(w, 'puzzle needs uci[] with at least 2 moves'); return; }
    pos = resolvePosition(w, { fen: ex.fen, uci: ex.uci }, true);
    key = 'puzzle:' + sig(new Chess(ex.fen)) + ':' + ex.uci.join(',');
    if (exSigs.has(key)) err(w, `duplicate of ${exSigs.get(key)}`); else exSigs.set(key, w);
    return;
  }
  if (ex.fen || ex.moves) pos = resolvePosition(w, ex, needsRules);
  switch (ex.type) {
    case 'find': {
      if (!pos) break;
      const c = pos.chess;
      const legal = c.moves({ verbose: true });
      if (ex.goal === 'mate') {
        const mates = legal.filter((m) => { const d = new Chess(pos.fen); d.move(m); return d.isCheckmate(); });
        if (!mates.length) err(w, 'goal "mate" but no mating move exists');
        key = 'mate:' + sig(c);
      } else {
        if (!Array.isArray(ex.solutions) || !ex.solutions.length) { err(w, 'find needs solutions or goal:"mate"'); break; }
        for (const s of ex.solutions) if (!legal.some((m) => clean(m.san) === clean(s))) err(w, `solution "${s}" is not a legal move`);
        key = 'find:' + sig(c) + ':' + ex.solutions.map(clean).sort().join(',');
      }
      break;
    }
    case 'line': {
      if (!pos || !Array.isArray(ex.line) || ex.line.length < 1) { err(w, 'line needs a fen and a line[]'); break; }
      const c = new Chess(pos.fen);
      ex.line.forEach((m, i) => { let ok = null; try { ok = c.move(m); } catch (e) { ok = null; } if (!ok) err(w, `illegal move "${m}" at ply ${i + 1}`); });
      if (/#$/.test(ex.line[ex.line.length - 1]) && !c.isCheckmate()) err(w, 'line ends with # but is not checkmate');
      key = 'line:' + sig(new Chess(pos.fen)) + ':' + ex.line.join(',');
      break;
    }
    case 'reach': {
      if (!pos) break;
      if (!SQ.test(ex.square || '')) { err(w, 'reach needs a square'); break; }
      const piece = pos.chess.get(ex.square);
      if (!piece) { err(w, `no piece on ${ex.square}`); break; }
      if (piece.color !== pos.chess.turn()) err(w, `piece on ${ex.square} is not the side to move`);
      if (!pos.chess.moves({ square: ex.square }).length) err(w, 'the piece has no legal move');
      key = 'reach:' + sig(pos.chess) + ':' + ex.square;
      break;
    }
    case 'tap': {
      if (!Array.isArray(ex.targets) || !ex.targets.length || !ex.targets.every((s) => SQ.test(s))) err(w, 'tap needs targets[] of squares');
      key = 'tap:' + (pos ? pos.fen : 'empty') + ':' + (ex.targets || []).join(',') + ':' + (ex.orientation || '') + ':' + ex.prompt.fr;
      break;
    }
    case 'mc': {
      if (!Array.isArray(ex.options) || ex.options.length < 2) { err(w, 'mc needs at least 2 options'); break; }
      if (!Number.isInteger(ex.answer) || ex.answer < 0 || ex.answer >= ex.options.length) err(w, 'answer index out of range');
      ex.options.forEach((o, i) => { if (typeof o !== 'string' && !loc(o)) err(w, `option ${i} needs fr and en`); });
      if (ex.feedback) for (const k of Object.keys(ex.feedback)) { if (!(+k >= 0 && +k < ex.options.length)) err(w, `feedback index ${k} out of range`); else checkText(w, ex.feedback[k], 'feedback'); }
      if (pos && ex.expect) {
        const c = pos.chess || new Chess(pos.fen);
        if (statusOf(c) !== ex.expect.status) err(w, `expected status ${ex.expect.status} but position is ${statusOf(c)}`);
      }
      key = 'mc:' + (pos ? pos.fen.split(' ').slice(0, 4).join(' ') : '') + ':' + ex.prompt.fr;
      break;
    }
    default: err(w, `unknown exercise type "${ex.type}"`);
  }
  if (key) {
    if (exSigs.has(key)) err(w, `duplicate of ${exSigs.get(key)}`); else exSigs.set(key, w);
  }
}

if (levelsData) {
  const seenLessonIds = new Set();
  for (const lvl of levelsData.levels) {
    checkText(`levels#${lvl.id}`, lvl.title, 'title');
    checkText(`levels#${lvl.id}`, lvl.desc, 'desc');
    if (lvl.status !== 'ready') continue;
    for (const lid of lvl.lessons) {
      const file = `data/level${lvl.id}/${lid}.json`;
      if (seenLessonIds.has(lvl.id + '/' + lid)) err(file, 'lesson listed twice');
      seenLessonIds.add(lvl.id + '/' + lid);
      const p = path.join(ROOT, file);
      if (!fs.existsSync(p)) { err(file, 'listed in levels.json but missing'); continue; }
      const d = readJSON(p);
      if (!d) continue;
      nLessons++;
      if (d.id !== lid) err(file, `id "${d.id}" does not match file name`);
      checkText(file, d.title, 'title');
      if (!Array.isArray(d.sections) || !d.sections.length) err(file, 'needs sections[]');
      (d.sections || []).forEach((s, i) => {
        const sw = `${file}[section ${i + 1}]`;
        checkText(sw, s.text, 'text');
        if (s.heading) checkText(sw, s.heading, 'heading');
        if (s.board) {
          checkShapes(sw, s.board);
          const pos = resolvePosition(sw, s.board, !!s.board.sandbox);
          if (s.board.sandbox && pos && !pos.chess.get(s.board.sandbox)) err(sw, `sandbox square ${s.board.sandbox} is empty`);
          if (s.board.caption) checkText(sw, s.board.caption, 'caption');
        }
      });
      const n = (d.exercises || []).length;
      if (n < 3 || n > 10) err(file, `${n} exercises (must be 3 to 10)`);
      const ids = new Set();
      for (const ex of d.exercises || []) {
        if (ids.has(ex.id)) err(`${file}#${ex.id}`, 'duplicate exercise id');
        ids.add(ex.id);
        checkExercise(file, ex, false);
      }
    }
    const qp = path.join(ROOT, `data/level${lvl.id}/quiz.json`);
    const qf = `data/level${lvl.id}/quiz.json`;
    if (!fs.existsSync(qp)) err(qf, 'missing quiz');
    else {
      const q = readJSON(qp);
      if (q) {
        checkText(qf, q.title, 'title'); checkText(qf, q.intro, 'intro');
        if ((q.exercises || []).length < 8) err(qf, 'quiz needs at least 8 questions');
        const ids = new Set();
        for (const ex of q.exercises || []) { if (ids.has(ex.id)) err(`${qf}#${ex.id}`, 'duplicate id'); ids.add(ex.id); checkExercise(qf, ex, true); }
      }
    }
  }
}

// ---------- puzzle database (Lichess, CC0) ----------
let nPuzzles = 0;
{
  const dir = path.join(ROOT, 'data/puzzles');
  const idx = readJSON(path.join(dir, 'index.json'));
  const seenIds = new Map();
  for (const { theme, count } of (idx && idx.themes) || []) {
    const f = `data/puzzles/${theme}.json`;
    for (const lang of ['fr', 'en']) {
      const th = ((lang === 'fr' ? fr : en) || {}).themes || {};
      for (const k of ['name', 'hint', 'explain']) if (!th[theme] || !nonEmpty(th[theme][k])) err(f, `i18n themes.${theme}.${k} missing in ${lang}.json`);
    }
    const d = readJSON(path.join(ROOT, f));
    if (!d) continue;
    if (d.puzzles.length !== count) err(f, `index says ${count} puzzles, file has ${d.puzzles.length}`);
    for (const [id, fen, moves, rating] of d.puzzles) {
      nPuzzles++;
      const w = `${f}#${id}`;
      if (seenIds.has(id + theme)) err(w, 'duplicate in theme');
      seenIds.set(id + theme, 1);
      if (!Number.isInteger(rating)) err(w, 'bad rating');
      const uci = moves.split(' ');
      if (uci.length < 2) { err(w, 'too short'); continue; }
      const c = (() => { try { return new Chess(fen); } catch (e) { err(w, 'bad fen'); return null; } })();
      if (!c) continue;
      let bad = false;
      for (const u of uci) { let ok = null; try { ok = c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] || undefined }); } catch (e) { ok = null; } if (!ok) { err(w, `illegal move ${u}`); bad = true; break; } }
      if (!bad && /^mateIn\d$/.test(theme) && !c.isCheckmate()) err(w, 'mateInN puzzle does not end in checkmate');
    }
  }
  if (idx && !idx.themes.length) err('data/puzzles', 'no themes');
}

// ---------- opening repertoire trees ----------
let nOpenings = 0; let nOpeningLines = 0;
{
  const dir = path.join(ROOT, 'data/openings');
  const idx = readJSON(path.join(dir, 'index.json'));
  for (const id of (idx && idx.openings) || []) {
    const f = `data/openings/${id}.json`;
    const d = readJSON(path.join(ROOT, f));
    if (!d) continue;
    nOpenings++;
    if (d.id !== id) err(f, 'id does not match file name');
    if (!['white', 'black'].includes(d.side)) err(f, 'side must be white or black');
    checkText(f, d.title, 'title'); checkText(f, d.desc, 'desc');
    if (d.vs) checkText(f, d.vs, 'vs');
    const mine = d.side === 'white' ? 'w' : 'b';
    const walkTree = (nodes, chess, trail) => {
      if (!Array.isArray(nodes) || !nodes.length) { err(f, `empty branch after ${trail.join(' ')}`); return; }
      if (chess.turn() === mine && nodes.length > 1) err(f, `repertoire needs ONE move for you at ${trail.join(' ') || 'start'} (found ${nodes.map((n) => n.m).join(', ')})`);
      const seen = new Set();
      for (const n of nodes) {
        if (seen.has(n.m)) err(f, `duplicate move ${n.m} after ${trail.join(' ')}`);
        seen.add(n.m);
        const c = new Chess(chess.fen());
        let ok = null; try { ok = c.move(n.m); } catch (e) { ok = null; }
        if (!ok) { err(f, `illegal move "${n.m}" after ${trail.join(' ') || 'start'}`); continue; }
        if (n.c) checkText(f, n.c, `comment at ${[...trail, n.m].join(' ')}`);
        if (n.n) walkTree(n.n, c, [...trail, n.m]); else nOpeningLines++;
      }
    };
    walkTree(d.tree, new Chess(), []);
  }
}

// ---------- offline precache ----------
const pre = buildPrecache(ROOT);

if (errors.length) {
  console.error(`\n✗ ${errors.length} problem(s):\n`);
  for (const e of errors) console.error('  - ' + e);
  process.exit(1);
}
// ---------- famous games ----------
let nGames = 0;
{
  const idx = readJSON(path.join(ROOT, 'data/games/index.json'));
  for (const id of (idx && idx.games) || []) {
    const f = `data/games/${id}.json`; const g = readJSON(path.join(ROOT, f));
    if (!g) continue;
    nGames++;
    for (const k of ['title', 'blurb', 'intro', 'event', 'takeaways']) checkText(f, g[k], k);
    if (!nonEmpty(g.white) || !nonEmpty(g.black) || !/^(1-0|0-1|1\/2-1\/2)$/.test(g.result)) err(f, 'players/result invalid');
    const c = new Chess();
    for (let i = 0; i < g.moves.length; i++) { try { c.move(g.moves[i]); } catch (e) { err(f, `illegal move ${g.moves[i]} at ply ${i + 1}`); break; } }
    if (/#$/.test(g.moves[g.moves.length - 1]) && !c.isCheckmate()) err(f, 'last move is marked mate but position is not');
    if (g.result === '1-0' && c.isCheckmate() && c.turn() !== 'b') err(f, 'result 1-0 but White is mated');
    if (!Array.isArray(g.ev) || g.ev.length !== g.moves.length + 1) err(f, 'ev must have moves+1 values');
    const seen = new Set();
    for (const n of g.notes || []) {
      checkText(f, n.t, `note @${n.ply}`);
      if (!Number.isInteger(n.ply) || n.ply < 1 || n.ply > g.moves.length) err(f, `note ply ${n.ply} out of range`);
      if (seen.has(n.ply)) err(f, `two notes on ply ${n.ply}`); seen.add(n.ply);
    }
    if (!(g.notes || []).length) err(f, 'needs notes');
  }
}
console.log(`✓ OK — ${lexCount} lexicon entries, ${nLessons} lessons, ${nExercises} exercises, ${nPuzzles} puzzles, ${nOpenings} openings (${nOpeningLines} lines), ${nGames} games, ${pre.files.length} precached files (v ${pre.version.slice(0, 8)})`);
