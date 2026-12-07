import { boot } from '../app.js';
import { getJSON } from '../paths.js';
import { t } from '../i18n.js';
import { h } from '../dom.js';
import { PuzzlePlayer } from '../puzzle.js';
import * as store from '../storage.js';
import * as sound from '../sound.js';

const { main } = await boot('puzzles', { titleKey: 'nav.puzzles', glossary: false });
const index = await getJSON('data/puzzles/index.json');
const cache = {};
const load = async (theme) => (cache[theme] ||= (await getJSON('data/puzzles/' + theme + '.json')).puzzles);

const select = h('select', { id: 'theme' },
  h('option', { value: '' }, t('puzzles.all')),
  index.themes.map((x) => h('option', { value: x.theme }, t('themes.' + x.theme + '.name'))));
select.value = new URLSearchParams(location.search).get('theme') || '';
const stats = h('div', { class: 'stats' });
const boardHost = h('div', { class: 'ex-board' });
const promptEl = h('div', { class: 'ex-prompt' });
const feedback = h('div', { class: 'feedback', role: 'status', 'aria-live': 'polite' });
const actions = h('div', { class: 'ex-actions' });
main.append(h('h1', null, t('puzzles.title')), h('p', { class: 'lead' }, t('puzzles.lead')),
  h('div', { class: 'split' }, stats, h('div', { class: 'field' }, h('label', { for: 'theme' }, t('puzzles.theme')), select),
    promptEl, boardHost, feedback, actions));

const say = (msg, kind) => { feedback.className = 'feedback ' + (kind || ''); feedback.textContent = msg || ''; };
function drawStats() {
  const p = store.get().puzzle;
  stats.replaceChildren(
    ...[[p.rating, t('puzzles.rating')], [p.solved, t('puzzles.solved')], [p.failed, t('puzzles.failed')]]
      .map(([n, l]) => h('div', { class: 'stat' }, h('b', null, n), h('span', null, l))));
}

let pp = null;
const pick = (list) => {
  const p = store.get().puzzle;
  const fresh = list.filter((x) => !p.seen.includes(x[0]));
  const pool = (fresh.length >= 5 ? fresh : list).slice().sort((a, b) => Math.abs(a[3] - p.rating) - Math.abs(b[3] - p.rating)).slice(0, 8);
  return pool[Math.floor(Math.random() * pool.length)];
};

async function next() {
  if (pp) { pp.destroy(); pp = null; }
  actions.replaceChildren(); say(t('puzzles.loading'));
  let theme = select.value;
  if (!theme) theme = index.themes[Math.floor(Math.random() * index.themes.length)].theme;
  const list = await load(theme);
  if (!list.length) { say(t('puzzles.none')); return; }
  const [id, fen, moves, rating] = pick(list);
  let recorded = false, revealed = false;
  const record = (ok) => { if (!recorded) { recorded = true; store.recordPuzzle(id, theme, rating, ok); drawStats(); } };
  const solutionBtn = h('button', { type: 'button', class: 'btn', onclick: () => { revealed = true; record(false); pp.reveal(); say(t('puzzles.bad') + ' ' + t('puzzles.theme_is', { name: t('themes.' + theme + '.name') }) + '. ' + t('themes.' + theme + '.explain'), 'info'); solutionBtn.disabled = true; hintBtn.disabled = true; if (!actions.querySelector('.primary')) actions.append(h('button', { type: 'button', class: 'btn primary', onclick: next }, t('puzzles.next'))); } }, t('exercise.solution'));
  const hintBtn = h('button', { type: 'button', class: 'btn', onclick: () => { pp.hint(); say(t('puzzles.theme_is', { name: t('themes.' + theme + '.name') }) + ' — ' + t('themes.' + theme + '.hint'), 'info'); } }, t('exercise.hint'));
  say('');
  actions.append(hintBtn, solutionBtn);
  const side = fen.split(' ')[1] === 'w' ? 'black' : 'white';
  promptEl.textContent = t('puzzle.prompt', { side: t('puzzle.side.' + side) }) + ' · ' + t('puzzles.difficulty', { n: rating });
  boardHost.replaceChildren();
  pp = new PuzzlePlayer(boardHost, {
    fen, uci: moves.split(' '),
    onSolved: () => {
      record(true); sound.good();
      say((revealed || pp.wrong ? t('puzzles.bad') : t('puzzles.good')) + ' ' + t('puzzles.theme_is', { name: t('themes.' + theme + '.name') }) + '. ' + t('themes.' + theme + '.explain'), revealed || pp.wrong ? 'info' : 'good');
      actions.replaceChildren(h('button', { type: 'button', class: 'btn primary', onclick: next }, t('puzzles.next')));
      actions.firstChild.focus({ preventScroll: true });
    },
    onWrong: () => { record(false); sound.bad(); say(t('exercise.wrongMove'), 'bad'); },
  });
}
select.addEventListener('change', next);
drawStats();
next();
