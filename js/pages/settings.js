import { boot, applyTheme } from '../app.js';
import { getJSON } from '../paths.js';
import { t, L, LANGS, setLang, lang } from '../i18n.js';
import { h } from '../dom.js';
import * as store from '../storage.js';
import { Board } from '../board.js';

const { main } = await boot('settings', { titleKey: 'nav.settings', glossary: false });
const { levels } = await getJSON('data/levels.json');
const s = store.get();
const row = (label, control) => h('label', { class: 'set-row' }, h('span', null, label), control);

const langSel = h('select', { onchange: (e) => setLang(e.target.value) }, LANGS.map((l) => h('option', { value: l, selected: l === lang }, t('settings.lang.' + l))));
const themeSel = h('select', { onchange: (e) => { store.set('theme', e.target.value); applyTheme(); } },
  ['auto', 'light', 'dark'].map((v) => h('option', { value: v, selected: v === s.theme }, t('settings.theme.' + v))));
const soundBox = h('input', { type: 'checkbox', checked: s.sound, onchange: (e) => store.set('sound', e.target.checked) });
const SKINS = { brown: ['#f0d9b5', '#b58863'], green: ['#ebecd0', '#739552'], blue: ['#dee3e6', '#8ca2ad'], gray: ['#e4e4e4', '#8e8e8e'], purple: ['#ece6f2', '#9078a8'], coral: ['#f6e3d3', '#c8755a'], contrast: ['#ffffff', '#3a3a3a'] };
const skinBtns = Object.entries(SKINS).map(([id, [l, d]]) => h('button', { type: 'button', class: 'skin', role: 'radio', 'aria-checked': String((s.board || 'brown') === id), 'data-skin': id,
  onclick: () => { store.set('board', id); applyTheme(); skinBtns.forEach((b) => b.setAttribute('aria-checked', String(b.dataset.skin === id))); } },
  h('span', { class: 'sw', style: '--l:' + l + ';--d:' + d, 'aria-hidden': 'true' }), t('settings.skin.' + id)));
const PIECES = ['cburnett', 'merida', 'chessnut', 'letter', 'pixel', 'fantasy', 'spatial', 'celtic', 'rhosgfx'];
const pieceBtns = PIECES.map((id) => h('button', { type: 'button', class: 'skin', role: 'radio', 'aria-checked': String((s.pieces || 'cburnett') === id), 'data-piece': id,
  onclick: () => { store.set('pieces', id); applyTheme(); pieceBtns.forEach((b) => b.setAttribute('aria-checked', String(b.dataset.piece === id))); } },
  h('span', { class: 'pc', 'aria-hidden': 'true' }, ['wN', 'bQ'].map((p) => h('img', { src: 'pieces/' + id + '/' + p + '.svg', alt: '', width: 32, height: 32, loading: 'lazy' }))), t('settings.piece.' + id)));
const coordsBox = h('input', { type: 'checkbox', checked: s.coords !== false, onchange: (e) => { store.set('coords', e.target.checked); open('board'); } });
const hintsBox = h('input', { type: 'checkbox', checked: s.hints !== false, onchange: (e) => { store.set('hints', e.target.checked); open('board'); } });
const msg = h('p', { class: 'notice', role: 'status', hidden: true });
const flash = (txt) => { msg.hidden = false; msg.textContent = txt; };

const file = h('input', { type: 'file', accept: 'application/json,.json', hidden: true, onchange: async (e) => {
  const f = e.target.files[0];
  if (!f) return;
  try { store.importJSON(await f.text()); flash(t('settings.imported')); } catch (err) { flash(t('settings.importError')); }
} });
const exportBtn = h('button', { type: 'button', class: 'btn', onclick: () => {
  const a = h('a', { href: URL.createObjectURL(new Blob([store.exportJSON()], { type: 'application/json' })), download: 'chess-progress.json' });
  document.body.append(a); a.click(); a.remove();
} }, t('settings.export'));

const section = (title, ...kids) => h('section', { class: 'setup-card' }, h('h2', null, title), ...kids);
const preview = h('div', { class: 'mini-board' });
let previewBoard = null;
const panels = {
  general: () => [
    section(t('settings.appearance'), h('div', { class: 'settings' }, row(t('settings.language'), langSel), row(t('settings.themeLabel'), themeSel))),
    section(t('settings.soundTitle'), h('div', { class: 'settings' }, row(t('settings.sound'), soundBox))),
  ],
  board: () => {
    queueMicrotask(() => { if (previewBoard) previewBoard.destroy(); previewBoard = new Board(preview, { mode: 'view', fen: 'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4', arrows: [['h5', 'f7', 'red']] }); });
    return [
      section(t('settings.board'), h('p', null, t('settings.boardHelp')), h('div', { class: 'skin-grid', role: 'radiogroup', 'aria-label': t('settings.board') }, skinBtns),
        h('h3', null, t('settings.previewTitle')), preview),
      section(t('settings.pieces'), h('p', null, t('settings.piecesHelp')), h('div', { class: 'skin-grid', role: 'radiogroup', 'aria-label': t('settings.pieces') }, pieceBtns)),
      section(t('settings.helpers'), h('div', { class: 'settings' }, row(t('settings.coords'), coordsBox), row(t('settings.hints'), hintsBox)), h('p', { class: 'sub' }, t('settings.reloadNote'))),
    ];
  },
  data: () => [
    section(t('settings.data'), h('p', null, t('settings.dataText')),
      h('div', { class: 'row' }, exportBtn, h('button', { type: 'button', class: 'btn', onclick: () => file.click() }, t('settings.import')), file,
        h('button', { type: 'button', class: 'btn danger', onclick: () => { if (confirm(t('settings.resetConfirm'))) { store.resetAll(); flash(t('settings.resetDone')); } } }, t('settings.reset'))),
      msg),
  ],
  levels: () => [
    section(t('settings.unlock'), h('p', null, t('settings.unlockText')),
      h('div', { class: 'settings' }, levels.filter((l) => l.id > 1).map((l) => row(l.id + '. ' + L(l.title),
        h('input', { type: 'checkbox', checked: !!s.unlocked[l.id], onchange: (e) => store.unlock(l.id, e.target.checked) }))))),
  ],
};
const cats = ['general', 'board', 'data', 'levels'];
const cap = { general: 'settings.catGeneral', board: 'settings.catBoard', data: 'settings.catData', levels: 'settings.catLevels' };
const tablist = h('div', { class: 'seg tabs-seg', role: 'tablist', 'aria-label': t('nav.settings') });
const panel = h('div', { class: 'tab-panel', role: 'tabpanel', tabindex: '-1' });
function open(cat, focus = false) {
  if (previewBoard && cat !== 'board') { previewBoard.destroy(); previewBoard = null; }
  tablist.querySelectorAll('[role=tab]').forEach((b) => { const on = b.dataset.cat === cat; b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; if (on && focus) b.focus(); });
  panel.setAttribute('aria-labelledby', 'tab-' + cat);
  panel.replaceChildren(...panels[cat]());
  history.replaceState(null, '', '#' + cat);
}
cats.forEach((c) => tablist.append(h('button', { type: 'button', class: 'btn', role: 'tab', id: 'tab-' + c, 'data-cat': c, 'aria-selected': 'false', onclick: () => open(c),
  onkeydown: (e) => { const k = cats.indexOf(c); if (e.key === 'ArrowRight') { open(cats[(k + 1) % cats.length], true); e.preventDefault(); } else if (e.key === 'ArrowLeft') { open(cats[(k + cats.length - 1) % cats.length], true); e.preventDefault(); } } }, t(cap[c]))));
main.append(h('h1', null, t('nav.settings')), tablist, panel);
open(cats.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'general');
