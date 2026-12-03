// UI strings live in i18n/<lang>.json. Content fields are {fr, en} objects read with L().
import { getJSON } from './paths.js';
import * as store from './storage.js';

export const LANGS = ['fr', 'en'];
export let lang = 'en';
let dict = {};

export function detect() {
  const nav = (navigator.languages && navigator.languages[0]) || navigator.language || 'en';
  return nav.toLowerCase().startsWith('fr') ? 'fr' : 'en';
}
export async function initI18n() {
  lang = store.get().lang || detect();
  if (!LANGS.includes(lang)) lang = 'en';
  dict = await getJSON('i18n/' + lang + '.json');
  document.documentElement.lang = lang;
  applyDom();
}
export function setLang(l) {
  store.set('lang', l);
  location.reload();
}
export function t(key, vars) {
  let v = key.split('.').reduce((o, k) => (o == null ? o : o[k]), dict);
  if (typeof v !== 'string') return key;
  if (vars) v = v.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m));
  return v;
}
// Localised content: accepts a string (language-neutral) or {fr, en}.
export function L(x) {
  if (x == null) return '';
  if (typeof x === 'string') return x;
  return x[lang] != null ? x[lang] : (x.en != null ? x.en : x.fr || '');
}
export function applyDom(root = document) {
  root.querySelectorAll('[data-i18n]').forEach((el) => { el.textContent = t(el.dataset.i18n); });
  root.querySelectorAll('[data-i18n-attr]').forEach((el) => {
    el.dataset.i18nAttr.split(';').forEach((pair) => {
      const [attr, key] = pair.split(':');
      el.setAttribute(attr.trim(), t(key.trim()));
    });
  });
}
