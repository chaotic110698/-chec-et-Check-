// Stockfish (UCI) in a Web Worker. One command at a time: each call resolves when the engine answers.
import { url } from './paths.js';

// Level 1..10 -> Skill Level (0-20) and search depth; `err` = chance of a random legal move (gentle for beginners).
export const LEVELS = [
  { skill: 0, depth: 1, err: 0.7 }, { skill: 2, depth: 2, err: 0.5 }, { skill: 4, depth: 3, err: 0.35 }, { skill: 7, depth: 4, err: 0.2 }, { skill: 9, depth: 5, err: 0.08 },
  { skill: 12, depth: 7 }, { skill: 14, depth: 9 }, { skill: 17, depth: 11 }, { skill: 19, depth: 13 }, { skill: 20, depth: 16 },
];

export class Engine {
  constructor() {
    this.worker = new Worker(url('lib/stockfish/stockfish-19-lite-single.js'));
    this.listeners = new Set();
    this.worker.onmessage = (e) => { const line = typeof e.data === 'string' ? e.data : String(e.data); this.listeners.forEach((f) => f(line)); };
    this.ready = this.#wait('uciok', 'uci').then(() => this.#wait('readyok', 'isready'));
  }
  send(cmd) { this.worker.postMessage(cmd); }
  #wait(token, cmd) {
    return new Promise((res) => {
      const f = (l) => { if (l.startsWith(token)) { this.listeners.delete(f); res(); } };
      this.listeners.add(f);
      this.send(cmd);
    });
  }
  setSkill(skill) { this.send('setoption name Skill Level value ' + skill); }
  newGame() { this.send('ucinewgame'); }
  /** Searches fen; resolves {best, cp, mate, pv} where cp/mate are from the side to move's point of view. */
  search(fen, { depth = 10, movetime } = {}) {
    // Searches are queued: a stopped search must finish its "bestmove" before the next one starts.
    const run = () => new Promise((res) => {
      let last = {};
      const f = (l) => {
        if (l.startsWith('info') && / score /.test(l) && / pv /.test(l) && !/multipv [2-9]/.test(l)) {
          const cp = l.match(/score cp (-?\d+)/), mate = l.match(/score mate (-?\d+)/), pv = l.match(/ pv (.+)$/);
          last = { cp: cp ? +cp[1] : null, mate: mate ? +mate[1] : null, pv: pv ? pv[1].trim().split(' ') : [] };
        } else if (l.startsWith('bestmove')) {
          this.listeners.delete(f);
          const best = l.split(' ')[1];
          res({ best: best === '(none)' ? null : best, ...last });
        }
      };
      this.listeners.add(f);
      this.send('position fen ' + fen);
      this.send('go depth ' + depth + (movetime ? ' movetime ' + movetime : ''));
    });
    const p = (this.queue || Promise.resolve()).then(() => { this.searching = true; return run(); }).then((r) => { this.searching = false; return r; });
    this.queue = p.catch(() => {});
    return p;
  }
  stop() { if (this.searching) this.send('stop'); }
  destroy() { this.worker.terminate(); }
}
