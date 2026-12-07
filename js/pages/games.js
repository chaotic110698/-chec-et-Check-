// Famous games: replay move by move with point-by-point commentary and a Stockfish evaluation bar.
import { boot } from '../app.js';
import { getJSON, url } from '../paths.js';
import { L, t } from '../i18n.js';
import { h, md } from '../dom.js';
import { Board, Chess } from '../board.js';

const { main } = await boot('games', { titleKey: 'games.title', glossary: true });
const params = new URLSearchParams(location.search);
const index = await getJSON('data/games/index.json');
const games = await Promise.all(index.games.map((id) => getJSON('data/games/' + id + '.json')));

const fmtEv = (cp) => (cp == null ? '' : Math.abs(cp) >= 1000 ? (cp > 0 ? '+M' : '−M') : (cp > 0 ? '+' : cp < 0 ? '−' : '') + (Math.abs(cp) / 100).toFixed(1));
const moveLabel = (ply, san) => (ply % 2 === 1 ? Math.ceil(ply / 2) + '. ' : Math.ceil(ply / 2) + '… ') + san;

function list() {
  main.append(h('h1', null, t('games.title')), h('p', { class: 'lead' }, t('games.lead')), h('p', { class: 'notice' }, t('games.sourceNote')));
  main.append(h('div', { class: 'cards' }, games.map((g) => h('a', { class: 'card level', href: url('games.html') + '?g=' + g.id },
    h('div', { class: 'lvl-body' }, h('h3', null, L(g.title)),
      h('p', { class: 'elo' }, g.white + ' – ' + g.black + ' · ' + g.year + ' · ' + g.result),
      h('p', null, L(g.blurb)))))));
}

function detail(g) {
  main.append(h('a', { class: 'back', href: url('games.html') }, '← ' + t('games.title')),
    h('h1', null, L(g.title)),
    h('p', { class: 'elo' }, g.white + ' – ' + g.black + ' · ' + L(g.event) + ' · ' + g.year + ' · ' + g.result));
  const intro = h('div', { class: 'prose' }); intro.innerHTML = md(L(g.intro)); main.append(intro);

  const boards = []; // positions after each ply
  const c = new Chess(); const fens = [c.fen()]; const lasts = [undefined];
  g.moves.forEach((m) => { const mv = c.move(m); fens.push(c.fen()); lasts.push([mv.from, mv.to]); });
  const notes = new Map(g.notes.map((n) => [n.ply, n]));
  const total = g.moves.length;
  let ply = 0; let timer = null;

  const host = h('div', { class: 'ex-board' });
  const evBar = h('div', { class: 'evbar', role: 'img' }, h('i'));
  const evTxt = h('span', { class: 'evtxt' });
  const label = h('p', { class: 'game-move', 'aria-live': 'polite' });
  const noteBox = h('div', { class: 'feedback game-note', role: 'status', 'aria-live': 'polite' });
  const list = h('div', { class: 'movelist game-moves' });
  const board = new Board(host, { mode: 'view', orientation: 'white' });
  const btn = (txt, key, fn, extra = {}) => h('button', { type: 'button', class: 'btn icon', 'aria-label': t('games.' + key), title: t('games.' + key), onclick: fn, ...extra }, txt);
  const playBtn = btn('▶', 'play', () => (timer ? stop() : start()));
  const ctrl = h('div', { class: 'game-ctrl' },
    btn('⏮', 'first', () => go(0)), btn('◀', 'prev', () => go(ply - 1)), playBtn, btn('▶|', 'next', () => go(ply + 1)), btn('⏭', 'last', () => go(total)));
  const moments = h('div', { class: 'moments' });
  main.append(h('div', { class: 'split' }, host, h('div', { class: 'evrow' }, evBar, evTxt), ctrl, label, noteBox, h('h2', null, t('games.keyMoments')), moments, h('h2', null, t('games.moves')), list));

  const moveBtns = g.moves.map((m, i) => h('button', { type: 'button', 'data-ply': i + 1, class: notes.has(i + 1) ? 'has-note' : '', onclick: () => go(i + 1) },
    (i % 2 === 0 ? (i / 2 + 1) + '. ' : '') + m + (notes.has(i + 1) ? ' ★' : '')));
  list.append(...moveBtns);
  [...notes.values()].forEach((n) => moments.append(h('button', { type: 'button', class: 'btn', onclick: () => { go(n.ply); host.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } },
    moveLabel(n.ply, g.moves[n.ply - 1]) + (n.kind === 'brilliant' ? ' !!' : n.kind === 'mistake' ? ' ?' : ''))));
  const tk = h('div', { class: 'prose' }); tk.innerHTML = '<h2>' + t('games.lessons') + '</h2>' + md(L(g.takeaways)); main.append(tk);

  function render() {
    board.setPosition(fens[ply], lasts[ply]);
    const n = notes.get(ply);
    board.setShapes(n && n.arrows ? n.arrows : [], n && n.circles ? n.circles : []);
    label.textContent = ply === 0 ? t('games.start') : moveLabel(ply, g.moves[ply - 1]) + (n && n.kind === 'brilliant' ? ' !!' : n && n.kind === 'mistake' ? ' ?' : '');
    const ev = g.ev ? g.ev[ply] : null;
    if (ev != null) {
      const pct = 50 + 50 * (2 / (1 + Math.exp(-ev / 200)) - 1);
      evBar.firstChild.style.width = pct.toFixed(1) + '%';
      evBar.setAttribute('aria-label', t('games.evalLabel', { v: fmtEv(ev), d: g.evalDepth }));
      evTxt.textContent = t('games.evalShort', { v: fmtEv(ev) });
    }
    noteBox.replaceChildren();
    noteBox.className = 'feedback game-note' + (n ? (n.kind === 'mistake' ? ' bad' : ' good') : '');
    if (n) { const d = h('div', { class: 'prose' }); d.innerHTML = md(L(n.t)); noteBox.append(d); }
    else noteBox.textContent = ply === 0 ? t('games.startHint') : '';
    moveBtns.forEach((b) => { const on = +b.dataset.ply === ply; b.setAttribute('aria-current', on ? 'step' : 'false'); if (on && b.scrollIntoView) b.scrollIntoView({ block: 'nearest' }); });
  }
  function go(p) { ply = Math.max(0, Math.min(total, p)); if (ply === total) stop(); render(); }
  function start() { if (ply >= total) ply = 0; playBtn.textContent = '⏸'; playBtn.setAttribute('aria-label', t('games.pause')); timer = setInterval(() => go(ply + 1), 1600); go(ply + 1); }
  function stop() { if (timer) { clearInterval(timer); timer = null; } playBtn.textContent = '▶'; playBtn.setAttribute('aria-label', t('games.play')); }
  document.addEventListener('keydown', (e) => {
    if (e.target.closest && e.target.closest('input,select,textarea')) return;
    if (e.key === 'ArrowRight') { go(ply + 1); e.preventDefault(); } else if (e.key === 'ArrowLeft') { go(ply - 1); e.preventDefault(); }
  });
  render();
}

const g = games.find((x) => x.id === params.get('g'));
if (g) detail(g); else list();
