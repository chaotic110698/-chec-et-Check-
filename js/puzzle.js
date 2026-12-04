// Lichess-style puzzle: the first move of the list is played by the opponent, then the solver plays.
import { Board, Chess } from './board.js';

const uciOf = (m) => m.from + m.to + (m.promotion || '');

export class PuzzlePlayer {
  /** opts: fen, uci:[...], onSolved(), onWrong(), onReply() */
  constructor(host, opts) {
    this.uci = opts.uci;
    this.opts = opts;
    this.idx = 0;
    this.wrong = 0;
    this.done = false;
    const c = new Chess(opts.fen);
    this.solver = c.turn() === 'w' ? 'black' : 'white';
    this.board = new Board(host, {
      fen: opts.fen, mode: 'play', orientation: this.solver,
      onMove: (info) => this.#user(info),
    });
    this.board.setMovable(false);
    this.timer = setTimeout(() => { this.board.playUci(this.uci[0]); this.idx = 1; this.board.setMovable(true); }, 600);
  }
  get sideToSolve() { return this.solver; }
  destroy() { clearTimeout(this.timer); this.board.destroy(); }
  #user({ move, chess }) {
    if (this.done) return false;
    const exp = this.uci[this.idx];
    if (uciOf(move) !== exp && !chess.isCheckmate()) {
      this.wrong++;
      if (this.opts.onWrong) this.opts.onWrong(move.san);
      return false;
    }
    this.idx++;
    if (chess.isCheckmate() || this.idx >= this.uci.length) { this.#finish(); return true; }
    this.board.setMovable(false);
    this.timer = setTimeout(() => {
      this.board.playUci(this.uci[this.idx]);
      this.idx++;
      if (this.idx >= this.uci.length) { this.#finish(); return; }
      this.board.setMovable(true);
      if (this.opts.onReply) this.opts.onReply();
    }, 450);
    return true;
  }
  #finish() { this.done = true; this.board.setMovable(false); if (this.opts.onSolved) this.opts.onSolved(); }
  nextMove() { const u = this.uci[this.idx]; return u ? { from: u.slice(0, 2), to: u.slice(2, 4) } : null; }
  hint() { const m = this.nextMove(); if (m) this.board.setShapes([], [[m.from, 'yellow']]); }
  reveal() { const m = this.nextMove(); if (m) this.board.setShapes([[m.from, m.to, 'green']], []); }
}
