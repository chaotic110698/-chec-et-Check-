// Small helpers: DOM builder and a safe mini-markdown (**bold**, *italic*, `code`, "- " lists, blank-line paragraphs).
export function h(tag, attrs, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) {
    if (c == null || c === false) continue;
    el.append(c.nodeType ? c : document.createTextNode(String(c)));
  }
  return el;
}
const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// Move chips: "3.Bc4 Nf6" -> one small framed chip per move (number+white move, then black reply).
const SAN = '(?:O-O-O|O-O|[KQRBN][a-h]?[1-8]?x?[a-h][1-8]|[a-h]x[a-h][1-8]|[a-h][1-8])(?:=[QRBN])?[+#]?';
const MOVES = new RegExp('(?<![\\w.])(\\d{1,3})(\\.{1,3}|…)\\s?(' + SAN + ')(?![\\w-])(?:(\\s)(' + SAN + ')(?![\\w-]))?', 'g');
const chip = (s) => s.replace(MOVES, (m, n, dots, san, sp, black) =>
  '<span class="mv"><span class="mn">' + n + dots.replace('...', '…') + '</span>' + san + '</span>'
  + (black ? sp + '<span class="mv b">' + black + '</span>' : ''));
export const chips = chip;
const inline = (s) => chip(esc(s))
  .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
  .replace(/\*(.+?)\*/g, '<em>$1</em>')
  .replace(/`(.+?)`/g, '<code>$1</code>');
export function md(src) {
  return String(src).trim().split(/\n{2,}/).map((block) => {
    const lines = block.split('\n');
    if (lines.every((l) => /^\s*- /.test(l))) {
      return '<ul>' + lines.map((l) => '<li>' + inline(l.replace(/^\s*- /, '')) + '</li>').join('') + '</ul>';
    }
    return '<p>' + inline(block.replace(/\n/g, ' ')) + '</p>';
  }).join('');
}
