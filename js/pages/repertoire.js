// Opening repertoire: explore the tree, train lines with spaced repetition.
import { boot } from '../app.js';
import { getJSON, url } from '../paths.js';
import { L, t } from '../i18n.js';
import { h, md, chips } from '../dom.js';
import { Board, Chess } from '../board.js';
import * as store from '../storage.js';
import * as sound from '../sound.js';

const { main } = await boot('repertoire', { titleKey: 'repertoire.title', glossary: false });
const params = new URLSearchParams(location.search);
const index = await getJSON('data/openings/index.json');
const openings = await Promise.all(index.openings.map((id) => getJSON('data/openings/' + id + '.json')));

// All root-to-leaf lines of a tree: [{ moves:[san], nodes:[node] }]
function linesOf(tree) {
  const out = [];
  const go = (nodes, acc) => nodes.forEach((n) => { const a = [...acc, n]; if (n.n) go(n.n, a); else out.push({ nodes: a, moves: a.map((x) => x.m), key: a.map((x) => x.m).join(' ') }); });
  go(tree, []);
  return out;
}
const dueCount = (o) => linesOf(o.tree).filter((l) => store.repLine(o.id, l.key).due <= store.dayNumber()).length;

function list() {
  main.append(h('h1', null, t('repertoire.title')), h('p', { class: 'lead' }, t('repertoire.lead')));
  for (const side of ['white', 'black']) {
    main.append(h('h2', null, t('repertoire.' + side)));
    main.append(h('div', { class: 'cards' }, openings.filter((o) => o.side === side).map((o) => {
      const n = linesOf(o.tree).length; const due = dueCount(o);
      return h('a', { class: 'card level', href: url('repertoire.html') + '?o=' + o.id },
        h('div', { class: 'lvl-body' }, h('h3', null, L(o.title)), h('p', null, L(o.desc)),
          h('p', { class: 'elo' }, t('repertoire.lines', { n }) + ' · ' + t('repertoire.due', { n: due }))));
    })));
  }
}

const prose = (txt) => { const d = h('div', { class: 'prose' }); d.innerHTML = md(txt); return d; };
function detail(o) {
  const lines = linesOf(o.tree);
  main.append(h('a', { class: 'back', href: url('repertoire.html') }, '← ' + t('repertoire.title')),
    h('h1', null, L(o.title)), prose(L(o.desc)), ...(o.vs ? [h('p', { class: 'notice' }, L(o.vs))] : []),
    h('p', { class: 'sub' }, t('repertoire.notationHelp') + ' ', h('a', { href: url('lesson.html') + '?l=1&id=notation' }, t('repertoire.notationLink'))));
  const mode = h('div', { class: 'seg', role: 'group' });
  const pane = h('div');
  main.append(mode, pane);
  let board = null;
  const kill = () => { if (board) { board.destroy(); board = null; } };
  const tabs = [['explore', explore], ['train', train]];
  tabs.forEach(([k, fn]) => mode.append(h('button', { type: 'button', class: 'btn', 'aria-pressed': 'false', 'data-k': k, onclick: () => open(k) }, t('repertoire.' + k))));
  function open(k) {
    mode.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.k === k)));
    kill(); pane.replaceChildren();
    tabs.find(([x]) => x === k)[1]();
  }

  // ---- explorer ----
  function explore() {
    let path = [];                      // SAN played so far
    const host = h('div', { class: 'ex-board' });
    const info = h('div', { class: 'feedback', role: 'status', 'aria-live': 'polite' });
    const choices = h('div', { class: 'ex-actions' });
    const trail = h('div', { class: 'movelist' });
    pane.append(host, trail, info, choices);
    board = new Board(host, { mode: 'view', orientation: o.side });
    const nodesAt = () => { let lv = o.tree; let node = null; for (const m of path) { node = lv.find((n) => n.m === m); lv = node.n || []; } return { node, next: lv }; };
    const render = () => {
      const c = new Chess(); path.forEach((m) => c.move(m));
      board.setPosition(c.fen(), c.history({ verbose: true }).slice(-1).map((m) => [m.from, m.to])[0]);
      const { node, next } = nodesAt();
      trail.replaceChildren(...path.map((m, i) => { const e = h('span', { class: 'mv' + (i % 2 ? ' b' : '') }); e.innerHTML = (i % 2 === 0 ? '<span class="mn">' + (i / 2 + 1) + '.</span>' : '') + m; return e; }));
      info.className = 'feedback'; info.innerHTML = chips(node && node.c ? L(node.c).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c])) : (path.length ? '' : t('repertoire.startHint')));
      choices.replaceChildren(...[
        path.length ? h('button', { type: 'button', class: 'btn', onclick: () => { path.pop(); render(); } }, '← ' + t('repertoire.back')) : null,
        ...next.map((n) => h('button', { type: 'button', class: 'btn primary', onclick: () => { path.push(n.m); render(); } }, (c.turn() === 'w' ? (c.moveNumber()) + '.' : c.moveNumber() + '…') + n.m)),
        !next.length ? h('span', { class: 'notice' }, t('repertoire.endLine')) : null,
        path.length ? h('button', { type: 'button', class: 'btn', onclick: () => { path = []; render(); } }, t('repertoire.restart')) : null].filter(Boolean));
    };
    render();
  }

  // ---- training with spaced repetition ----
  function train() {
    const box = h('div');
    pane.append(box);
    const pickLine = () => {
      const d = store.dayNumber();
      const ranked = lines.map((l) => ({ l, r: store.repLine(o.id, l.key) })).sort((a, b) => a.r.due - b.r.due || a.r.box - b.r.box);
      const due = ranked.filter((x) => x.r.due <= d);
      const pool = due.length ? due : ranked.slice(0, 1);
      return { line: pool[Math.floor(Math.random() * Math.min(pool.length, 3))].l, wasDue: due.length > 0 };
    };
    const run = () => {
      kill(); box.replaceChildren();
      const { line, wasDue } = pickLine();
      const mine = o.side === 'white' ? 'w' : 'b';
      let i = 0; let mistakes = 0; let done = false;
      const host = h('div', { class: 'ex-board' });
      const info = h('div', { class: 'feedback', role: 'status', 'aria-live': 'polite' });
      const actions = h('div', { class: 'ex-actions' });
      const status = h('p', { class: 'elo' }, t(wasDue ? 'repertoire.dueLine' : 'repertoire.extraLine') + ' · ' + t('repertoire.box', { n: store.repLine(o.id, line.key).box + 1 }));
      box.append(status, host, info, actions);
      board = new Board(host, {
        mode: 'play', orientation: o.side,
        onMove: ({ san }) => {
          if (done) return false;
          const exp = line.moves[i];
          if (san.replace(/[+#]/g, '') === exp.replace(/[+#]/g, '')) {
            i++; info.className = 'feedback good'; info.textContent = line.nodes[i - 1].c ? L(line.nodes[i - 1].c) : '';
            advance(); return true;
          }
          mistakes++; sound.bad();
          info.className = 'feedback bad'; info.textContent = t('repertoire.wrong');
          return false;
        },
      });
      const finish = () => {
        done = true; board.setMovable(false);
        store.repRecord(o.id, line.key, mistakes === 0);
        info.className = 'feedback ' + (mistakes ? 'info' : 'good');
        info.textContent = t(mistakes ? 'repertoire.doneMistakes' : 'repertoire.doneClean', { n: mistakes });
        actions.replaceChildren(h('button', { type: 'button', class: 'btn primary', onclick: run }, t('repertoire.nextLine')));
        actions.firstChild.focus({ preventScroll: true });
      };
      const advance = () => {
        if (i >= line.moves.length) { finish(); return; }
        const c = board.chess;
        if (c.turn() === mine) { board.setMovable(true); return; }
        board.setMovable(false);
        setTimeout(() => { if (done) return; board.play(line.moves[i]); i++; advance(); }, 500);
      };
      actions.append(
        h('button', { type: 'button', class: 'btn', onclick: () => { const m = new Chess(board.fen).move(line.moves[i]); if (m) board.setShapes([], [[m.from, 'yellow']]); } }, t('exercise.hint')),
        h('button', { type: 'button', class: 'btn', onclick: () => { mistakes++; const m = new Chess(board.fen).move(line.moves[i]); if (m) board.setShapes([[m.from, m.to, 'green']], []); } }, t('exercise.solution')));
      setTimeout(advance, 300);
    };
    run();
  }
  open('explore');
}

const sel = params.get('o');
const op = openings.find((x) => x.id === sel);
if (op) detail(op); else list();
