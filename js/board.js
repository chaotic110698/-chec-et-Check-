// Board = chessground (display + touch/drag/tap input) + chess.js (rules).
import { Chessground } from '../lib/chessground/chessground.js';
import { Chess } from '../lib/chess.js/chess.js';
import { t } from './i18n.js';
import * as sound from './sound.js';
import * as store from './storage.js';

const FILES = 'abcdefgh';
export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const full = (fen) => (fen.includes(' ') ? fen : fen + ' w - - 0 1');
const colorName = (c) => (c === 'w' ? 'white' : 'black');

export class Board {
  /**
   * opts: fen, orientation ('white'|'black'), mode ('view'|'play'|'tap'|'sandbox'),
   *       sandbox (square of the free piece), onMove(info) -> true|false|undefined,
   *       onSquare(key) for 'tap' mode, arrows [[from,to,color]], circles [sq|[sq,color]]
   */
  constructor(host, opts = {}) {
    this.host = host;
    this.opts = opts;
    this.mode = opts.mode || 'view';
    this.orientation = opts.orientation || 'white';
    this.wrap = document.createElement('div');
    this.wrap.className = 'board-wrap';
    this.wrap.tabIndex = 0;
    this.wrap.setAttribute('role', 'application');
    this.wrap.setAttribute('aria-label', t('board.aria'));
    this.wrap.__board = this; // handy for tests/debugging
    this.stage = document.createElement('div');
    this.stage.className = 'cg-stage';
    this.cursorEl = document.createElement('div');
    this.cursorEl.className = 'kb-cursor';
    this.live = document.createElement('div');
    this.live.className = 'sr-only';
    this.live.setAttribute('aria-live', 'polite');
    this.wrap.append(this.stage, this.cursorEl, this.live);
    host.appendChild(this.wrap);
    this.cursor = 'e2';
    this.shapesBase = { arrows: opts.arrows || [], circles: opts.circles || [] };
    this.chess = null;
    this.sbSquare = opts.sandbox || null;
    this.cg = Chessground(this.stage, {
      fen: opts.fen || START_FEN,
      orientation: this.orientation,
      coordinates: store.get().coords !== false,
      animation: { enabled: true, duration: 180 },
      highlight: { lastMove: true, check: true },
      draggable: { enabled: true, showGhost: true },
      selectable: { enabled: true },
      movable: { free: false, color: undefined, showDests: store.get().hints !== false, events: { after: (o, d) => this.#handleMove(o, d) } },
      premovable: { enabled: false },
      drawable: { enabled: false, visible: true },
    });
    this.#bindInput();
    this.setPosition(opts.fen || START_FEN);
    // Re-measure when the board gets its real size (first layout, rotation, window resize).
    if ('ResizeObserver' in window) {
      this.ro = new ResizeObserver(() => { this.cg.redrawAll(); if (this.shapesPending && this.stage.clientWidth) this.drawShapes(this.lastExtra || []); });
      this.ro.observe(this.stage);
    }
  }

  destroy() { if (this.ro) this.ro.disconnect(); this.cg.destroy(); this.wrap.remove(); }
  get fen() { return this.chess ? this.chess.fen() : this.cg.getFen(); }
  get turn() { return this.chess ? this.chess.turn() : 'w'; }

  setPosition(fen, lastMove) {
    this.startFen = this.startFen || fen;
    this.sbBase = this.sbBase || fen;
    if (this.mode === 'view' || this.mode === 'tap') {
      this.chess = null;
      this.cg.set({ fen: fen.split(' ')[0], lastMove: lastMove || undefined, check: false, movable: { color: undefined, dests: new Map() } });
    } else {
      this.chess = new Chess(full(fen));
      this.#sync(lastMove);
    }
    this.drawShapes();
  }

  // Programmatic move (animated), used for replies and demonstrations.
  play(san) {
    if (!this.chess) throw new Error('no rules in view mode');
    const m = this.chess.move(san);
    if (!m) throw new Error('illegal ' + san);
    this.#after(m, false);
    return m;
  }
  playUci(uci) {
    return this.play({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] || undefined });
  }
  undo() { if (this.chess) { this.chess.undo(); this.#sync(); } }
  reset() {
    this.sbSquare = this.opts.sandbox || null;
    this.shapesBase = { arrows: this.opts.arrows || [], circles: this.opts.circles || [] };
    this.setPosition(this.sbBase);
    this.live.textContent = '';
  }
  flip() { this.cg.toggleOrientation(); this.orientation = this.orientation === 'white' ? 'black' : 'white'; this.#placeCursor(); }

  setShapes(arrows = [], circles = []) {
    this.shapesBase = { arrows, circles };
    this.drawShapes();
  }
  drawShapes(extra = []) {
    const shapes = [];
    for (const a of this.shapesBase.arrows) shapes.push({ orig: a[0], dest: a[1], brush: a[2] || 'green' });
    for (const c of this.shapesBase.circles) {
      const [sq, brush] = Array.isArray(c) ? c : [c, 'blue'];
      shapes.push({ orig: sq, brush });
    }
    this.lastExtra = extra;
    // A hidden/not-yet-laid-out board has zero size: drawing arrows then yields NaN coordinates. Defer until it has a size.
    if (!this.stage.clientWidth) { this.shapesPending = true; return; }
    this.shapesPending = false;
    this.cg.setAutoShapes(shapes.concat(extra));
  }
  setMovable(on) {
    if (!this.chess) return;
    this.enabled = on;
    this.#sync();
  }

  // ---- internals ----
  #dests() {
    const map = new Map();
    if (!this.chess) return map;
    const moves = this.chess.moves({ verbose: true });
    for (const m of moves) {
      if (this.sbSquare && m.from !== this.sbSquare) continue;
      if (this.sbSquare && /k/i.test(this.chess.get(m.to) ? this.chess.get(m.to).type : '')) continue;
      if (!map.has(m.from)) map.set(m.from, []);
      if (!map.get(m.from).includes(m.to)) map.get(m.from).push(m.to);
    }
    return map;
  }
  #sync(lastMove) {
    const turn = colorName(this.chess.turn());
    const canMove = this.enabled !== false && (this.mode === 'play' || this.mode === 'sandbox');
    this.cg.set({
      fen: this.chess.fen().split(' ')[0],
      turnColor: turn,
      check: this.chess.isCheck() ? turn : false,
      lastMove: lastMove || undefined,
      movable: { color: canMove ? turn : undefined, dests: canMove ? this.#dests() : new Map(), showDests: true },
    });
  }
  #handleMove(orig, dest) {
    if (!this.chess) return;
    const cands = this.chess.moves({ verbose: true }).filter((m) => m.from === orig && m.to === dest);
    if (!cands.length) { this.#sync(); return; }
    this.fenBefore = this.chess.fen();
    if (cands.some((m) => m.promotion)) {
      this.#askPromotion(cands[0].color, (p) => {
        if (!p) { this.#sync(); return; }
        this.#commit({ from: orig, to: dest, promotion: p });
      });
    } else {
      this.#commit({ from: orig, to: dest });
    }
  }
  #commit(mv) {
    const m = this.chess.move(mv);
    this.#after(m, true);
  }
  #after(m, byUser) {
    if (m.isCapture() || m.isEnPassant()) sound.capture(); else sound.move();
    if (this.chess.isCheck()) sound.check();
    this.live.textContent = m.san;
    if (this.sbSquare) {
      // Free-piece sandbox: hand the turn back to the same side, drop en passant, follow the piece.
      const p = this.chess.fen().split(' ');
      p[1] = m.color; p[3] = '-'; p[2] = '-';
      this.chess = new Chess(p.join(' '));
      this.sbSquare = m.to;
      if (this.shapesBase.arrows.length) this.setShapes([], this.shapesBase.circles); // arrows described the starting square
      this.#sync([m.from, m.to]);
      return;
    }
    this.#sync([m.from, m.to]);
    if (byUser && this.opts.onMove) {
      const verdict = this.opts.onMove({ move: m, san: m.san, fenBefore: this.fenBefore, chess: this.chess });
      // Revert after chessground has finished its own move handling, so the piece visibly snaps back.
      if (verdict === false) setTimeout(() => this.revert(), 160);
    }
  }
  revert() {
    if (!this.fenBefore) return;
    this.chess = new Chess(this.fenBefore);
    this.#sync();
    this.wrap.classList.remove('shake');
    void this.wrap.offsetWidth;
    this.wrap.classList.add('shake');
  }
  #askPromotion(color, cb) {
    const dlg = document.createElement('div');
    dlg.className = 'promo';
    dlg.setAttribute('role', 'dialog');
    dlg.setAttribute('aria-label', t('board.promote'));
    const glyph = { q: color === 'w' ? '♕' : '♛', r: color === 'w' ? '♖' : '♜', b: color === 'w' ? '♗' : '♝', n: color === 'w' ? '♘' : '♞' };
    for (const p of ['q', 'r', 'b', 'n']) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = glyph[p];
      b.setAttribute('aria-label', t('pieces.' + p));
      b.addEventListener('click', () => { dlg.remove(); cb(p); });
      dlg.appendChild(b);
    }
    const x = document.createElement('button');
    x.type = 'button'; x.className = 'promo-cancel';
    x.textContent = '✕'; x.setAttribute('aria-label', t('common.cancel'));
    x.addEventListener('click', () => { dlg.remove(); cb(null); });
    dlg.appendChild(x);
    this.wrap.appendChild(dlg);
    dlg.querySelector('button').focus();
  }

  // Tap mode (squares exercises) and keyboard cursor
  #bindInput() {
    this.wrap.addEventListener('pointerdown', (e) => {
      if (this.mode !== 'tap' || !this.opts.onSquare) return;
      const key = this.cg.getKeyAtDomPos([e.clientX, e.clientY]);
      if (key) { this.cursor = key; this.#placeCursor(); this.opts.onSquare(key); }
    });
    this.wrap.addEventListener('keydown', (e) => {
      const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key];
      const flip = this.orientation === 'black' ? -1 : 1;
      if (d) {
        e.preventDefault();
        let f = FILES.indexOf(this.cursor[0]) + d[0] * flip;
        let r = +this.cursor[1] - 1 + d[1] * flip;
        f = Math.max(0, Math.min(7, f)); r = Math.max(0, Math.min(7, r));
        this.cursor = FILES[f] + (r + 1);
        this.#placeCursor();
        const piece = this.cg.state.pieces.get(this.cursor);
        this.live.textContent = this.cursor + (piece ? ' ' + t('pieces.' + (piece.role === 'knight' ? 'n' : piece.role[0]) ) : '');
      } else if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        if (this.mode === 'tap' && this.opts.onSquare) this.opts.onSquare(this.cursor);
        else if (this.mode === 'play' || this.mode === 'sandbox') this.cg.selectSquare(this.cursor);
      } else if (e.key === 'Escape') {
        this.cg.cancelMove();
      }
    });
    this.wrap.addEventListener('focus', () => { this.wrap.classList.add('kb'); this.#placeCursor(); });
    this.wrap.addEventListener('pointerdown', () => this.wrap.classList.remove('kb'));
    this.wrap.addEventListener('blur', () => this.wrap.classList.remove('kb'));
  }
  #placeCursor() {
    const f = FILES.indexOf(this.cursor[0]);
    const r = +this.cursor[1] - 1;
    const white = this.orientation === 'white';
    this.cursorEl.style.left = (white ? f : 7 - f) * 12.5 + '%';
    this.cursorEl.style.top = (white ? 7 - r : r) * 12.5 + '%';
  }
}

// A position spec is {fen} or {moves:[SAN...], startFen?}; returns the resulting FEN and last move.
export function positionOf(spec) {
  if (!spec.moves && !spec.uci) return { fen: spec.fen };
  const c = new Chess(spec.startFen || spec.fen || undefined);
  for (const m of spec.moves || []) c.move(m);
  for (const u of spec.uci || []) c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] || undefined });
  const hist = c.history({ verbose: true });
  const last = hist[hist.length - 1];
  return { fen: c.fen(), lastMove: last ? [last.from, last.to] : undefined };
}

export { Chess };
