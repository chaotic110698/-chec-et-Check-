import { boot } from '../app.js';
import { t } from '../i18n.js';
import { h } from '../dom.js';
import { Board, Chess, START_FEN } from '../board.js';
import { Engine, LEVELS } from '../engine.js';
import * as store from '../storage.js';
import * as sound from '../sound.js';

const { main } = await boot('play', { titleKey: 'nav.play', glossary: false });

let engine = null, board = null, userColor = 'w', gen = 0, over = false, thinking = false;
let levelIdx = store.get().playLevel || 4, colorPick = 'w';

const root = h('div', { class: 'play-root' });
main.append(h('h1', null, t('play.title')), root);

const san2uci = (m) => m.from + m.to + (m.promotion || '');
const sideName = (c) => (c === 'w' ? 'white' : 'black');
const pawns = (cp) => (cp / 100).toFixed(1);
const fmtEval = (e) => (e.mate != null ? t('play.mateIn', { n: Math.abs(e.mate) }) : (e.cp >= 0 ? '+' : '') + pawns(e.cp));

// ---------- setup ----------
const bandOf = (i) => Math.min(5, Math.floor(i / 2) + 1); // levels 1-2, 3-4, ... -> descriptions 1..5
function setup() {
  gen++; over = false;
  if (board) { board.destroy(); board = null; }
  const allowUndo = store.get().playUndo !== false;
  const summary = h('p', { class: 'play-summary', 'aria-live': 'polite' });
  const lvlName = h('p', { class: 'play-level-name', 'aria-live': 'polite' });
  const lvlDesc = h('p', { class: 'play-desc' });
  const sideDesc = h('p', { class: 'play-desc' });
  const refresh = () => {
    const sideKey = { w: 'play.white', b: 'play.black', r: 'play.random' }[colorPick];
    lvlName.textContent = t('play.levelN', { n: levelIdx + 1, name: t('play.levels.' + (levelIdx + 1)) });
    lvlDesc.textContent = t('play.band.' + bandOf(levelIdx));
    sideDesc.textContent = t('play.sideHint.' + colorPick);
    summary.textContent = t('play.summary', { side: t(sideKey), n: levelIdx + 1, name: t('play.levels.' + (levelIdx + 1)) });
  };
  const sides = [['w', 'play.white', '♔'], ['b', 'play.black', '♚'], ['r', 'play.random', '🎲']];
  const sideGrid = h('div', { class: 'tile-grid three', role: 'radiogroup', 'aria-label': t('play.sectionSide') }, sides.map(([k, key, icon]) =>
    h('button', { type: 'button', class: 'tile', role: 'radio', 'aria-checked': String(colorPick === k), 'data-k': k, onclick: () => {
      colorPick = k; sideGrid.querySelectorAll('.tile').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.k === k))); refresh();
    } }, h('span', { class: 'tile-ico', 'aria-hidden': 'true' }, icon), h('span', null, t(key)))));
  const lvlGrid = h('div', { class: 'tile-grid five', role: 'radiogroup', 'aria-label': t('play.sectionLevel') }, LEVELS.map((_, i) =>
    h('button', { type: 'button', class: 'tile num', role: 'radio', 'aria-checked': String(levelIdx === i), 'data-i': i, 'aria-label': t('play.pickLevel', { n: i + 1 }) + ' — ' + t('play.levels.' + (i + 1)),
      onclick: () => { levelIdx = i; store.set('playLevel', i); lvlGrid.querySelectorAll('.tile').forEach((b) => b.setAttribute('aria-checked', String(+b.dataset.i === i))); refresh(); } }, String(i + 1))));
  const undoBox = h('input', { type: 'checkbox', id: 'undoOpt', checked: allowUndo, onchange: (e) => store.set('playUndo', e.target.checked) });
  const err = h('p', { class: 'notice', hidden: true, role: 'status' });
  const go = h('button', { type: 'button', class: 'btn primary big', onclick: async () => {
    go.disabled = true; err.hidden = false; err.textContent = t('play.loadingEngine');
    try {
      if (!engine) engine = new Engine();
      await Promise.race([engine.ready, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 20000))]);
    } catch (e) { err.textContent = t('play.engineError'); go.disabled = false; engine = null; return; }
    err.hidden = true;
    start(colorPick === 'r' ? (Math.random() < 0.5 ? 'w' : 'b') : colorPick);
  } }, t('play.start'));
  root.className = 'play-root play-setup';
  root.replaceChildren(
    h('p', { class: 'lead' }, t('play.lead')),
    h('section', { class: 'setup-card' }, h('h2', null, '1 · ' + t('play.sectionSide')), sideGrid, sideDesc),
    h('section', { class: 'setup-card' }, h('h2', null, '2 · ' + t('play.sectionLevel')), lvlGrid,
      lvlName, lvlDesc),
    h('section', { class: 'setup-card' }, h('h2', null, '3 · ' + t('play.sectionOptions')),
      h('label', { class: 'set-row', for: 'undoOpt' }, h('span', null, t('play.allowUndo'), h('small', { class: 'sub' }, t('play.allowUndoHint'))), undoBox)),
    h('div', { class: 'setup-bar' }, summary, go, err));
  refresh();
}

// ---------- game ----------
let statusEl, listEl, undoBtn, resignBtn, analyzeBtn;
function start(color) {
  userColor = color; over = false; thinking = false;
  const myGen = ++gen;
  const lv = LEVELS[levelIdx];
  engine.setSkill(lv.skill); engine.newGame();
  statusEl = h('div', { class: 'status', role: 'status', 'aria-live': 'polite' });
  const host = h('div', { class: 'ex-board' });
  listEl = h('div', { class: 'movelist', 'aria-label': t('play.moves') });
  undoBtn = h('button', { type: 'button', class: 'btn', onclick: undo, hidden: store.get().playUndo === false }, t('play.undo'));
  resignBtn = h('button', { type: 'button', class: 'btn danger', onclick: () => finish(t('play.resigned'), 'resign') }, t('play.resign'));
  analyzeBtn = h('button', { type: 'button', class: 'btn primary', hidden: true, onclick: analyze }, t('play.analyze'));
  const flipBtn = h('button', { type: 'button', class: 'btn', onclick: () => board.flip() }, t('play.flip'));
  const copyBtn = h('button', { type: 'button', class: 'btn', onclick: copyPgn }, t('play.copy'));
  const newBtn = h('button', { type: 'button', class: 'btn', onclick: setup }, t('play.newGame'));
  root.className = 'play-root';
  root.replaceChildren(h('div', { class: 'split' }, statusEl, host, h('div', { class: 'ex-actions' }, undoBtn, resignBtn, flipBtn, copyBtn, newBtn, analyzeBtn), h('h2', null, t('play.moves')), listEl));
  board = new Board(host, {
    fen: START_FEN, mode: 'play', orientation: sideName(color),
    onMove: () => { if (thinking || over) return false; afterMove(); return true; },
  });
  board.setMovable(color === 'w');
  refresh();
  if (color === 'b') engineMove(myGen);
}

function setStatus(msg) { statusEl.textContent = msg; }
function refresh() {
  const hist = board.chess.history();
  listEl.replaceChildren();
  for (let i = 0; i < hist.length; i += 2) {
    listEl.append(h('b', null, (i / 2 + 1) + '.'), h('span', null, hist[i]), ...(hist[i + 1] ? [h('span', null, hist[i + 1])] : []));
  }
  undoBtn.disabled = thinking || over || hist.length < (board.chess.turn() === userColor ? 2 : 1) || (userColor === 'b' && hist.length < 2);
  if (!over && !thinking && board.chess.turn() === userColor) setStatus((board.chess.isCheck() ? t('play.check') + ' ' : '') + t('play.yourTurn'));
}

function gameResult() {
  const c = board.chess;
  if (c.isCheckmate()) return c.turn() === userColor ? t('play.mate_cpu') : t('play.mate_you');
  if (c.isStalemate()) return t('play.stalemate');
  if (c.isInsufficientMaterial()) return t('play.draw_material');
  if (c.isThreefoldRepetition()) return t('play.draw_rep');
  if (c.isDraw()) return t('play.draw_50');
  return null;
}
function finish(msg) {
  over = true; gen++; thinking = false;
  if (engine) engine.stop();
  board.setMovable(false);
  setStatus(t('play.over') + ' — ' + msg);
  analyzeBtn.hidden = false; undoBtn.disabled = true; resignBtn.disabled = true;
}

function afterMove() {
  const r = gameResult();
  if (r) { finish(r); return; }
  refresh();
  engineMove(gen);
}

async function engineMove(myGen) {
  thinking = true; board.setMovable(false); undoBtn.disabled = true;
  setStatus(t('play.thinking'));
  const lv = LEVELS[levelIdx];
  const res = await engine.search(board.chess.fen(), { depth: lv.depth, movetime: 2500 });
  if (myGen !== gen || over) return;
  thinking = false;
  if (!res.best) { const r = gameResult(); if (r) finish(r); return; }
  let best = res.best;
  if (lv.err && Math.random() < lv.err) {
    const mvs = board.chess.moves({ verbose: true });
    if (mvs.length) { const m = mvs[Math.floor(Math.random() * mvs.length)]; best = m.from + m.to + (m.promotion || ''); }
  }
  board.playUci(best);
  const r = gameResult();
  if (r) { finish(r); return; }
  board.setMovable(true);
  refresh();
}

function undo() {
  if (thinking || over) return;
  const c = board.chess;
  const n = c.turn() === userColor ? 2 : 1;
  if (c.history().length < n) return;
  for (let i = 0; i < n; i++) board.undo();
  board.setMovable(board.chess.turn() === userColor);
  refresh();
  if (board.chess.turn() !== userColor) engineMove(gen);
}

async function copyPgn() {
  const c = new Chess();
  board.chess.history({ verbose: true }).forEach((m) => c.move(m));
  c.setHeader('White', userColor === 'w' ? 'You' : 'Stockfish'); c.setHeader('Black', userColor === 'b' ? 'You' : 'Stockfish');
  const pgn = c.pgn();
  try { await navigator.clipboard.writeText(pgn); setStatus(t('play.copied')); } catch (e) { window.prompt('PGN', pgn); }
}

// ---------- post-game analysis ----------
async function analyze() {
  analyzeBtn.disabled = true;
  const moves = board.chess.history({ verbose: true });
  if (!moves.length) { setStatus(t('play.noMoves')); return; }
  const box = h('section', { class: 'analysis' });
  const prog = h('p', { class: 'notice', role: 'status' });
  box.append(h('h2', null, t('play.analysis')), prog);
  root.append(box);
  box.scrollIntoView({ block: 'nearest' });
  engine.setSkill(20); engine.newGame();
  const fens = [START_FEN]; const c = new Chess();
  for (const m of moves) { c.move(m); fens.push(c.fen()); }
  const evals = []; // from the point of view of the side to move in fens[i]
  for (let i = 0; i < fens.length; i++) {
    prog.textContent = t('play.analyzing', { n: i + 1, total: fens.length });
    const cc = new Chess(fens[i]);
    if (cc.isCheckmate()) evals.push({ cp: -10000, mate: 0, best: null, pv: [] });
    else if (cc.isDraw() || cc.isStalemate()) evals.push({ cp: 0, mate: null, best: null, pv: [] });
    else evals.push(await engine.search(fens[i], { depth: 11, movetime: 1500 }));
  }
  engine.setSkill(LEVELS[levelIdx].skill);
  const score = (e) => (e.mate != null ? (e.mate > 0 ? 1 : -1) * (10000 - Math.min(Math.abs(e.mate), 50) * 10) : e.cp ?? 0);
  const win = (cp) => 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * Math.max(-1000, Math.min(1000, cp)))) - 1);
  const rows = moves.map((m, i) => {
    const before = score(evals[i]);          // mover's POV
    const after = -score(evals[i + 1]);      // mover's POV
    const loss = Math.max(0, before - after);
    const wl = Math.max(0, win(before) - win(after));
    const acc = Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * wl) - 3.1669));
    const bestUci = evals[i].best;
    const isBest = bestUci === san2uci(m);
    let q = 'good';
    if (!isBest) q = loss >= 300 ? 'blunder' : loss >= 150 ? 'mistake' : loss >= 60 ? 'inaccuracy' : 'good';
    return { m, i, loss, acc, q, bestUci, color: m.color };
  });
  prog.remove();
  const mine = rows.filter((r) => r.color === userColor);
  const avg = (a) => (a.length ? Math.round(a.reduce((s, r) => s + r.acc, 0) / a.length) : 100);
  const count = (q) => mine.filter((r) => r.q === q).length;
  const sum = h('div', { class: 'stats' },
    h('div', { class: 'stat' }, h('b', null, avg(mine) + '%'), h('span', null, t('play.accuracyLabel'))),
    h('div', { class: 'stat' }, h('b', null, count('blunder') + count('mistake')), h('span', null, t('play.mistake') + ' / ' + t('play.blunder'))),
    h('div', { class: 'stat' }, h('b', null, count('inaccuracy')), h('span', null, t('play.inaccuracy'))));
  const viewHost = h('div', { class: 'ex-board' });
  const info = h('div', { class: 'feedback', role: 'status', 'aria-live': 'polite' });
  const evalbar = h('div', { class: 'evalbar', 'aria-hidden': 'true' }, h('i'));
  const list = h('div', { class: 'movelist' });
  const nav = h('div', { class: 'ex-actions' });
  box.append(sum, h('div', null, evalbar, viewHost, info, nav, list));
  const vb = new Board(viewHost, { fen: fens[0], mode: 'view', orientation: sideName(userColor) });
  let cur = rows.findIndex((r) => r.color === userColor && (r.q === 'blunder' || r.q === 'mistake'));
  if (cur < 0) cur = 0;
  const sanLine = (fen, pv) => {
    const cc = new Chess(fen); const out = [];
    for (const u of pv.slice(0, 5)) { try { out.push(cc.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] || undefined }).san); } catch (e) { break; } }
    return out.join(' ');
  };
  const btns = [];
  const show = (i) => {
    cur = i;
    btns.forEach((b, k) => b.setAttribute('aria-current', String(k === i)));
    const r = rows[i]; const e = evals[i];
    vb.setPosition(fens[i]);
    const arrows = [];
    if (r.bestUci) arrows.push([r.bestUci.slice(0, 2), r.bestUci.slice(2, 4), 'green']);
    if (r.bestUci !== san2uci(r.m)) arrows.push([r.m.from, r.m.to, r.q === 'good' ? 'blue' : 'red']);
    vb.setShapes(arrows, []);
    const whiteCp = score(e) * (r.color === 'w' ? 1 : -1);
    evalbar.firstChild.style.width = win(whiteCp) + '%';
    const bestSan = r.bestUci ? sanLine(fens[i], [r.bestUci]) : '';
    info.className = 'feedback ' + (r.q === 'good' ? 'good' : r.q === 'inaccuracy' ? 'info' : 'bad');
    info.replaceChildren(
      h('p', null, h('b', null, (Math.floor(i / 2) + 1) + (r.color === 'w' ? '. ' : '… ') + r.m.san), ' — ', t('play.' + (r.bestUci === san2uci(r.m) ? 'bestMove' : r.q))),
      h('p', null, t('play.evalLabel', { e: fmtEval({ cp: whiteCp, mate: e.mate != null ? e.mate * (r.color === 'w' ? 1 : -1) : null }) })),
      r.bestUci && r.bestUci !== san2uci(r.m) && h('p', null, t('play.best', { m: bestSan }) + ' · ' + t('play.continuation', { line: sanLine(fens[i], e.pv) })));
  };
  nav.append(
    h('button', { type: 'button', class: 'btn', onclick: () => show(Math.max(0, cur - 1)) }, '← ' + t('play.prev')),
    h('button', { type: 'button', class: 'btn', onclick: () => show(Math.min(rows.length - 1, cur + 1)) }, t('play.nextMove') + ' →'));
  rows.forEach((r, i) => {
    const b = h('button', { type: 'button', class: 'q-' + r.q, onclick: () => show(i) }, (r.color === 'w' ? (Math.floor(i / 2) + 1) + '.' : '') + r.m.san + (r.q === 'blunder' ? '??' : r.q === 'mistake' ? '?' : r.q === 'inaccuracy' ? '?!' : ''));
    btns.push(b); list.append(b);
  });
  show(cur);
}

setup();
