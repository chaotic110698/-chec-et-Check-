// Resolves every path relative to the site root, so the site works under /repo-name/.
export const ROOT = new URL('../', import.meta.url);
export const url = (p) => new URL(p, ROOT).href;
const cache = new Map();
export function getJSON(p) {
  if (!cache.has(p)) {
    cache.set(p, fetch(url(p)).then((r) => {
      if (!r.ok) throw new Error(p + ' ' + r.status);
      return r.json();
    }));
  }
  return cache.get(p);
}
