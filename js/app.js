// Common page shell: language, theme, header/tab bar, footer, service worker, glossary popover.
import { initI18n, t, lang, setLang, applyDom } from './i18n.js';
import * as store from './storage.js';
import { url, getJSON } from './paths.js';
import { h } from './dom.js';
import { initGlossaryPopover, loadLexicon } from './glossary.js';

export async function boot(page, { titleKey, glossary = true } = {}) {
  await initI18n();
  applyTheme();
  const main = document.getElementById('main');
  document.title = (titleKey ? t(titleKey) + ' · ' : '') + t('app.name');
  buildShell(page, main);
  applyDom();
  if (glossary) { try { await loadLexicon(); } catch (e) { /* lexicon optional */ } }
  initGlossaryPopover();
  registerSW();
  return { main };
}

export function applyTheme() {
  const th = store.get().theme;
  document.documentElement.dataset.board = store.get().board || 'brown';
  if (th === 'light' || th === 'dark') document.documentElement.dataset.theme = th;
  else delete document.documentElement.dataset.theme;
}
const isDark = () => document.documentElement.dataset.theme === 'dark'
  || (!document.documentElement.dataset.theme && matchMedia('(prefers-color-scheme: dark)').matches);

function buildShell(page, main) {
  const items = [['index', 'index.html', 'nav.home', '♞'], ['puzzles', 'puzzles.html', 'nav.puzzles', '♟'], ['play', 'play.html', 'nav.play', '⚔'], ['lexicon', 'lexicon.html', 'nav.lexicon', 'Aa'], ['progress', 'progress.html', 'nav.progress', '★']];
  const nav = h('nav', { class: 'tabs', 'aria-label': t('nav.label') },
    items.map(([key, href, label, icon]) => h('a', { href: url(href), 'aria-current': key === page ? 'page' : null },
      h('span', { class: 'ico', 'aria-hidden': 'true' }, icon), h('span', null, t(label)))));
  const themeBtn = h('button', { type: 'button', class: 'icon-btn', 'aria-label': t('nav.theme'), title: t('nav.theme'),
    onclick: () => { store.set('theme', isDark() ? 'light' : 'dark'); applyTheme(); themeBtn.textContent = isDark() ? '☀' : '☾'; } }, isDark() ? '☀' : '☾');
  const soundBtn = h('button', { type: 'button', class: 'icon-btn', 'aria-label': t('nav.sound'), 'aria-pressed': String(store.get().sound), title: t('nav.sound'),
    onclick: () => { const on = !store.get().sound; store.set('sound', on); soundBtn.setAttribute('aria-pressed', String(on)); soundBtn.textContent = on ? '🔊' : '🔈'; } }, store.get().sound ? '🔊' : '🔈');
  const other = lang === 'fr' ? 'en' : 'fr';
  const langBtn = h('button', { type: 'button', class: 'icon-btn lang', 'aria-label': t('nav.language'), title: t('nav.language'), onclick: () => setLang(other) }, other.toUpperCase());
  const header = h('header', { class: 'site-header' },
    h('a', { class: 'brand', href: url('index.html') }, h('span', { 'aria-hidden': 'true' }, '♞ '), t('app.name')),
    nav,
    h('div', { class: 'tools' }, soundBtn, themeBtn, langBtn,
      h('a', { class: 'icon-btn gear', href: url('settings.html'), 'aria-label': t('nav.settings'), title: t('nav.settings'), 'aria-current': page === 'settings' ? 'page' : null }, '⚙')));
  const footer = h('footer', { class: 'site-footer' },
    h('a', { href: url('credits.html') }, t('nav.credits')), ' · GPL-3.0');
  document.body.prepend(h('a', { class: 'skip', href: '#main' }, t('nav.skip')), header);
  main.after(footer);
}

function registerSW() {
  if (!('serviceWorker' in navigator)) return;
  if (location.protocol === 'file:') return;
  navigator.serviceWorker.register(url('sw.js')).catch(() => {});
}

export { getJSON };
