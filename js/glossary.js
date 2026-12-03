// Automatic glossary: every lexicon term found in a text is underlined; a tap opens its definition.
import { getJSON, url } from './paths.js';
import { lang, t } from './i18n.js';
import { h } from './dom.js';

let entries = null;
let regex = null;
let lookup = new Map();
const norm = (s) => s.toLowerCase().replace(/[’]/g, "'");
const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/'/g, "['’]").replace(/ /g, '\\s+');

export async function loadLexicon() {
  if (entries) return entries;
  const index = await getJSON('data/lexicon/index.json');
  const parts = await Promise.all(index.files.map((f) => getJSON('data/lexicon/' + f)));
  entries = parts.flat();
  const variants = [];
  for (const e of entries) {
    const d = e[lang];
    if (!d) continue;
    for (const term of [d.term, ...(d.alt || [])]) {
      const k = norm(term);
      if (lookup.has(k)) continue;
      lookup.set(k, e.id);
      variants.push(k);
    }
  }
  variants.sort((a, b) => b.length - a.length);
  const body = variants.map(escRe).join('|');
  regex = new RegExp("(?<![\\p{L}\\p{N}])(" + body + ")(s|x)?(?![\\p{L}\\p{N}])", 'giu');
  return entries;
}
export const getEntry = (id) => (entries || []).find((e) => e.id === id);

function idFor(match, plural) {
  const k = norm(match);
  if (lookup.has(k)) return lookup.get(k);
  return null;
}

// Wrap the first occurrence of each term inside `root` (call it once per paragraph).
export function linkTerms(root) {
  if (!regex) return;
  const seen = new Set();
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(n) {
      return n.parentElement.closest('a,button,code,.no-gloss,h1,h2,h3') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT;
    },
  });
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  for (const node of nodes) {
    const text = node.nodeValue;
    regex.lastIndex = 0;
    let m; let last = 0; let frag = null;
    while ((m = regex.exec(text))) {
      let id = idFor(m[1] + (m[2] || ''));
      let shown = m[0];
      if (!id) { id = idFor(m[1]); }
      if (!id || seen.has(id)) continue;
      const ent = getEntry(id);
      if (ent && ent[lang].noPlural && m[2]) continue;
      seen.add(id);
      frag = frag || document.createDocumentFragment();
      frag.append(text.slice(last, m.index));
      frag.append(h('button', { type: 'button', class: 'gl', 'data-gl': id }, shown));
      last = m.index + shown.length;
    }
    if (frag) { frag.append(text.slice(last)); node.replaceWith(frag); }
  }
}

let pop = null;
function closePop() { if (pop) { pop.remove(); pop = null; } }
export function initGlossaryPopover() {
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('.gl');
    if (!btn) { if (!e.target.closest('.gl-pop')) closePop(); return; }
    e.preventDefault();
    const wasSame = pop && pop.dataset.for === btn.dataset.gl && pop.anchor === btn;
    closePop();
    if (wasSame) return;
    const ent = getEntry(btn.dataset.gl);
    if (!ent) return;
    const d = ent[lang];
    pop = h('div', { class: 'gl-pop', role: 'dialog', 'aria-label': d.term, 'data-for': ent.id },
      h('strong', null, d.term),
      h('p', null, d.def),
      h('a', { href: url('lexicon.html') + '#' + ent.id }, t('lexicon.more')));
    pop.anchor = btn;
    document.body.append(pop);
    const r = btn.getBoundingClientRect();
    const w = pop.offsetWidth;
    let left = Math.max(8, Math.min(window.innerWidth - w - 8, r.left + window.scrollX));
    pop.style.left = left + 'px';
    pop.style.top = (r.bottom + window.scrollY + 6) + 'px';
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closePop(); });
}
