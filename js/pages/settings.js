import { boot, applyTheme } from '../app.js';
import { getJSON } from '../paths.js';
import { t, L, LANGS, setLang, lang } from '../i18n.js';
import { h } from '../dom.js';
import * as store from '../storage.js';

const { main } = await boot('settings', { titleKey: 'nav.settings', glossary: false });
const { levels } = await getJSON('data/levels.json');
const s = store.get();
const row = (label, control) => h('label', { class: 'set-row' }, h('span', null, label), control);

const langSel = h('select', { onchange: (e) => setLang(e.target.value) }, LANGS.map((l) => h('option', { value: l, selected: l === lang }, t('settings.lang.' + l))));
const themeSel = h('select', { onchange: (e) => { store.set('theme', e.target.value); applyTheme(); } },
  ['auto', 'light', 'dark'].map((v) => h('option', { value: v, selected: v === s.theme }, t('settings.theme.' + v))));
const soundBox = h('input', { type: 'checkbox', checked: s.sound, onchange: (e) => store.set('sound', e.target.checked) });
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

main.append(
  h('h1', null, t('nav.settings')),
  h('div', { class: 'settings' }, row(t('settings.language'), langSel), row(t('settings.themeLabel'), themeSel), row(t('settings.sound'), soundBox)),
  h('h2', null, t('settings.data')),
  h('p', null, t('settings.dataText')),
  h('div', { class: 'row' }, exportBtn, h('button', { type: 'button', class: 'btn', onclick: () => file.click() }, t('settings.import')), file,
    h('button', { type: 'button', class: 'btn danger', onclick: () => { if (confirm(t('settings.resetConfirm'))) { store.resetAll(); flash(t('settings.resetDone')); } } }, t('settings.reset'))),
  msg,
  h('h2', null, t('settings.unlock')),
  h('p', null, t('settings.unlockText')),
  h('div', { class: 'settings' }, levels.filter((l) => l.id > 1).map((l) => row(l.id + '. ' + L(l.title),
    h('input', { type: 'checkbox', checked: !!s.unlocked[l.id], onchange: (e) => store.unlock(l.id, e.target.checked) })))));
