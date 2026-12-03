import { boot } from '../app.js';
import { getJSON } from '../paths.js';
import { lang, t, L } from '../i18n.js';
import { h } from '../dom.js';
import { Board, positionOf } from '../board.js';
import { loadLexicon } from '../glossary.js';

const { main } = await boot('lexicon', { titleKey: 'nav.lexicon', glossary: false });
const entries = await loadLexicon();
const { levels } = await getJSON('data/levels.json');
const fold = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const coll = new Intl.Collator(lang);
const list = entries.filter((e) => e[lang]).sort((a, b) => coll.compare(a[lang].term, b[lang].term));
const byId = new Map(entries.map((e) => [e.id, e]));
const other = lang === 'fr' ? 'en' : 'fr';

const search = h('input', { type: 'search', id: 'q', placeholder: t('lexicon.search'), 'aria-label': t('lexicon.search'), autocomplete: 'off' });
const count = h('p', { class: 'count', 'aria-live': 'polite' });
const letters = h('nav', { class: 'letters', 'aria-label': t('lexicon.letters') });
const listEl = h('div', { class: 'lex-list' });
main.append(h('h1', null, t('nav.lexicon')), h('p', null, t('lexicon.intro')), search, count, letters, listEl);

function eloTable() {
  return h('table', { class: 'elo-table' },
    h('thead', null, h('tr', null, h('th', null, t('lexicon.level')), h('th', null, 'Elo'))),
    h('tbody', null, levels.map((l) => h('tr', null, h('td', null, l.id + '. ' + L(l.title)), h('td', null, l.elo[0] + '–' + l.elo[1] + (l.id === 6 ? '+' : ''))))));
}

function card(e) {
  const d = e[lang];
  const art = h('article', { class: 'lex', id: e.id },
    h('h2', null, d.term, ' ', h('small', null, e[other] ? e[other].term : '')),
    h('p', null, d.def));
  if (d.example) art.append(h('p', { class: 'example' }, h('strong', null, t('lexicon.example') + ' '), d.example));
  if (e.levelsTable) art.append(eloTable());
  if (e.fen || e.moves) {
    const host = h('div', { class: 'mini-board' });
    art.append(host);
    art.dataset.fen = '1';
    art._mount = () => new Board(host, { fen: positionOf(e).fen, orientation: e.orientation || 'white', mode: 'view', arrows: e.arrows || [], circles: e.circles || [] });
  }
  if (e.see && e.see.length) {
    art.append(h('p', { class: 'see' }, t('lexicon.see') + ' ',
      e.see.filter((s) => byId.get(s) && byId.get(s)[lang]).map((s) => h('a', { href: '#' + s, class: 'chip' }, byId.get(s)[lang].term))));
  }
  return art;
}
const io = 'IntersectionObserver' in window ? new IntersectionObserver((items) => {
  items.forEach((it) => { if (it.isIntersecting) { const a = it.target; io.unobserve(a); if (a._mount && !a._mounted) { a._mounted = true; a._mount(); } } });
}, { rootMargin: '300px' }) : null;

const cards = list.map((e) => ({ e, el: card(e), text: fold([e[lang].term, ...(e[lang].alt || []), e[other] ? e[other].term : '', e[lang].def].join(' ')) }));
cards.forEach((c) => { listEl.append(c.el); if (c.el._mount) { if (io) io.observe(c.el); else c.el._mount(); } });

function render() {
  const q = fold(search.value.trim());
  let shown = 0;
  const firstLetters = new Set();
  for (const c of cards) {
    const ok = !q || c.text.includes(q);
    c.el.hidden = !ok;
    if (ok) { shown++; firstLetters.add(fold(c.e[lang].term)[0].toUpperCase()); }
  }
  count.textContent = t('lexicon.count', { n: shown, total: cards.length });
  letters.replaceChildren(...[...firstLetters].sort().map((l) => h('a', { href: '#', onclick: (ev) => {
    ev.preventDefault();
    const target = cards.find((c) => !c.el.hidden && fold(c.e[lang].term)[0].toUpperCase() === l);
    if (target) target.el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  } }, l)));
}
search.addEventListener('input', render);
render();
function focusHash() {
  const id = decodeURIComponent(location.hash.slice(1));
  const el = id && document.getElementById(id);
  if (el) { el.hidden = false; el.scrollIntoView({ block: 'start' }); el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 2000); if (el._mount && !el._mounted) { el._mounted = true; el._mount(); } }
}
window.addEventListener('hashchange', focusHash);
focusHash();
