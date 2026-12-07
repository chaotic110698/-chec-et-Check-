// Common page shell: language, theme, header/tab bar, footer, service worker, glossary popover.
import { initI18n, t, lang, setLang, applyDom } from './i18n.js';
import * as store from './storage.js';
import { url, getJSON } from './paths.js';
import { h } from './dom.js';
import { initGlossaryPopover, loadLexicon } from './glossary.js';

// Pages opened over a live multiplayer room run inside an iframe with this name (no header/menu of their own).
export const isEmbed = window.name === 'mp-embed';
window.addEventListener('store-reloaded', () => applyTheme());

function closeEmbed() {
  const ov = document.getElementById('embed-overlay');
  if (ov) { ov.remove(); window.dispatchEvent(new Event('embed-closed')); }
}
function openEmbed(href) {
  let ov = document.getElementById('embed-overlay');
  if (!ov) {
    ov = h('div', { id: 'embed-overlay', class: 'embed-overlay' },
      h('div', { class: 'embed-bar' }, h('button', { type: 'button', class: 'btn primary', onclick: closeEmbed }, '← ' + t('mp.backToRoom')), h('span', { class: 'sub' }, t('mp.embedNote'))),
      h('iframe', { name: 'mp-embed', class: 'embed-frame', title: t('mp.embedTitle') }));
    document.body.append(ov);
  }
  ov.querySelector('iframe').src = href;
}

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
  document.documentElement.dataset.pieces = store.get().pieces || 'cburnett';
  if (th === 'light' || th === 'dark') document.documentElement.dataset.theme = th;
  else delete document.documentElement.dataset.theme;
}
const isDark = () => document.documentElement.dataset.theme === 'dark'
  || (!document.documentElement.dataset.theme && matchMedia('(prefers-color-scheme: dark)').matches);

function buildShell(page, main) {
  if (isEmbed) { document.body.classList.add('embed'); return; }
  const groups = [
    ['nav.groupLearn', [['index', 'index.html', 'nav.home', '♞'], ['games', 'games.html', 'nav.games', '♕'], ['lexicon', 'lexicon.html', 'nav.lexicon', 'Aa']]],
    ['nav.groupTrain', [['puzzles', 'puzzles.html', 'nav.puzzles', '♟'], ['play', 'play.html', 'nav.play', '⚔'], ['multiplayer', 'multiplayer.html', 'nav.multiplayer', '⚑'], ['repertoire', 'repertoire.html', 'nav.repertoire', '♗']]],
    ['nav.groupMe', [['progress', 'progress.html', 'nav.progress', '★'], ['settings', 'settings.html', 'nav.settings', '⚙'], ['credits', 'credits.html', 'nav.credits', 'ⓘ']]],
  ];
  const link = ([key, href, label, icon]) => h('a', { href: url(href), 'aria-current': key === page ? 'page' : null },
    h('span', { class: 'ico', 'aria-hidden': 'true' }, icon), h('span', null, t(label)));
  const drawer = h('nav', { class: 'drawer', id: 'drawer', 'aria-label': t('nav.label') },
    h('div', { class: 'drawer-head' }, h('span', { class: 'brand' }, h('span', { 'aria-hidden': 'true' }, '♞ '), t('app.name')),
      h('button', { type: 'button', class: 'icon-btn', 'aria-label': t('nav.closeMenu'), title: t('nav.closeMenu'), onclick: () => setOpen(false) }, '✕')),
    groups.map(([title, items]) => h('div', { class: 'drawer-group' }, h('p', { class: 'drawer-title' }, t(title)), items.map(link))));
  const scrim = h('div', { class: 'scrim', onclick: () => setOpen(false) });
  const menuBtn = h('button', { type: 'button', class: 'icon-btn menu-btn', 'aria-label': t('nav.menu'), title: t('nav.menu'), 'aria-expanded': 'false', 'aria-controls': 'drawer', onclick: () => setOpen(true) }, '☰');
  function setOpen(on) {
    document.body.classList.toggle('drawer-open', on);
    menuBtn.setAttribute('aria-expanded', String(on));
    if (on) drawer.querySelector('a').focus(); else if (document.activeElement && drawer.contains(document.activeElement)) menuBtn.focus();
  }
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && document.body.classList.contains('drawer-open')) setOpen(false); });
  const themeBtn = h('button', { type: 'button', class: 'icon-btn', 'aria-label': t('nav.theme'), title: t('nav.theme'),
    onclick: () => { store.set('theme', isDark() ? 'light' : 'dark'); applyTheme(); themeBtn.textContent = isDark() ? '☀' : '☾'; } }, isDark() ? '☀' : '☾');
  const soundBtn = h('button', { type: 'button', class: 'icon-btn', 'aria-label': t('nav.sound'), 'aria-pressed': String(store.get().sound), title: t('nav.sound'),
    onclick: () => { const on = !store.get().sound; store.set('sound', on); soundBtn.setAttribute('aria-pressed', String(on)); soundBtn.textContent = on ? '🔊' : '🔈'; } }, store.get().sound ? '🔊' : '🔈');
  const other = lang === 'fr' ? 'en' : 'fr';
  const langBtn = h('button', { type: 'button', class: 'icon-btn lang', 'aria-label': t('nav.language'), title: t('nav.language'), onclick: () => { if (window.__keepRoom && !confirm(t('mp.leaveConfirm'))) return; setLang(other); } }, other.toUpperCase());
  const header = h('header', { class: 'site-header' },
    menuBtn,
    h('a', { class: 'brand', href: url('index.html') }, h('span', { 'aria-hidden': 'true' }, '♞ '), t('app.name')),
    h('div', { class: 'tools' }, soundBtn, themeBtn, langBtn));
  const footer = h('footer', { class: 'site-footer' },
    h('a', { href: url('credits.html') }, t('nav.credits')), ' · GPL-3.0');
  // While a multiplayer room is alive, leaving the page would drop the connection: open other pages over it instead.
  for (const el of [drawer, header, footer]) {
    el.addEventListener('click', (e) => {
      const a = e.target.closest('a[href]');
      if (!a || !window.__keepRoom || e.ctrlKey || e.metaKey || e.shiftKey) return;
      e.preventDefault();
      setOpen(false);
      if (new URL(a.href).pathname.endsWith('/multiplayer.html')) closeEmbed(); else openEmbed(a.href);
    });
  }
  document.body.prepend(h('a', { class: 'skip', href: '#main' }, t('nav.skip')), header, scrim, drawer);
  main.after(footer);
}

function registerSW() {
  if (!('serviceWorker' in navigator)) return;
  if (location.protocol === 'file:') return;
  const hadController = !!navigator.serviceWorker.controller;
  // When a new version takes over, reload once so the page and its scripts come from the same release.
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || sessionStorage.getItem('sw-reloaded')) return;
    sessionStorage.setItem('sw-reloaded', '1');
    location.reload();
  });
  navigator.serviceWorker.register(url('sw.js'), { updateViaCache: 'none' }).then((reg) => reg.update().catch(() => {})).catch(() => {});
}

export { getJSON };
