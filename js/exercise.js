// Exercise engine. Types: find, line, reach, tap, mc. Used by lessons (hints, solutions) and quizzes (strict).
import { Board, Chess, positionOf } from './board.js';
import { PuzzlePlayer } from './puzzle.js';
import { h, md } from './dom.js';
import { L, t } from './i18n.js';
import { linkTerms } from './glossary.js';
import * as store from './storage.js';
import * as sound from './sound.js';

const clean = (san) => san.replace(/[+#!?]/g, '');
const sideOf = (fen) => (fen.split(' ')[1] === 'b' ? 'black' : 'white');
const rich = (el, text) => { el.innerHTML = md(text); linkTerms(el); return el; };

export class ExerciseRunner {
  constructor(container, { lessonId, exercises, strict = false, onDone }) {
    this.box = container;
    this.lessonId = lessonId;
    this.list = exercises;
    this.strict = strict;
    this.onDone = onDone;
    this.i = 0;
    this.score = 0;
    this.show();
  }

  show() {
    if (this.pp) { this.pp.destroy(); this.pp = null; this.board = null; }
    if (this.board) { this.board.destroy(); this.board = null; }
    const ex = this.list[this.i];
    if (ex.type === 'puzzle') this.fillPuzzle(ex);
    if (ex.moves && !ex.fen) ex.fen = positionOf(ex).fen;
    this.ex = ex;
    this.attempts = 0;
    this.finished = false;
    this.box.replaceChildren();
    const head = h('div', { class: 'ex-head' },
      h('span', { class: 'ex-count' }, t('exercise.progress', { n: this.i + 1, total: this.list.length })),
      h('progress', { max: this.list.length, value: this.i }));
    this.promptEl = rich(h('div', { class: 'ex-prompt' }), L(ex.prompt));
    this.slot = h('div', { class: 'ex-board' });
    this.body = h('div', { class: 'ex-body' });
    this.feedback = h('div', { class: 'feedback', role: 'status', 'aria-live': 'polite' });
    this.actions = h('div', { class: 'ex-actions' });
    this.box.append(head, this.promptEl, this.slot, this.body, this.feedback, this.actions);
    if (!this.strict) {
      this.hintBtn = h('button', { type: 'button', class: 'btn', onclick: () => this.hint() }, t('exercise.hint'));
      this.solBtn = h('button', { type: 'button', class: 'btn', onclick: () => this.reveal() }, t('exercise.solution'));
      this.actions.append(this.hintBtn, this.solBtn);
    }
    this['init_' + ex.type](ex);
  }

  fillPuzzle(ex) {
    const side = new Chess(ex.fen).turn() === 'w' ? 'black' : 'white';
    ex.tag = ex.tag || 'puzzle:' + ex.theme;
    ex.prompt = ex.prompt || t('puzzle.prompt', { side: t('puzzle.side.' + side) });
    ex.hint = ex.hint || t('themes.' + ex.theme + '.hint');
    ex.explain = ex.explain || t('themes.' + ex.theme + '.explain');
  }

  say(msg, kind) {
    this.feedback.className = 'feedback ' + (kind || '');
    this.feedback.replaceChildren();
    if (msg) { const p = h('div'); rich(p, msg); this.feedback.append(p); }
  }
  hint() {
    const ex = this.ex;
    this.say(ex.hint ? L(ex.hint) : t('exercise.noHint'), 'info');
    if (this.hintHook) this.hintHook();
  }
  reveal() {
    if (this.finished) return;
    if (this.revealHook) this.revealHook();
    this.finish(false);
  }
  fail(msg) {
    this.attempts++;
    sound.bad();
    if (this.strict) { if (this.revealHook) this.revealHook(); this.finish(false, msg); return; }
    this.say(msg || t('exercise.wrong'), 'bad');
  }
  win() { this.finish(true); }

  finish(ok, msg) {
    if (this.finished) return;
    this.finished = true;
    const clean1 = ok && this.attempts === 0;
    if (clean1) this.score++;
    store.recordExercise(this.lessonId, this.ex.id, this.ex.tag || 'general', ok, this.attempts === 0 && !this.revealed);
    if (ok) sound.good();
    const parts = [];
    if (ok) parts.push('**' + t('exercise.correct') + '**');
    else if (this.strict) parts.push('**' + t('exercise.incorrect') + '**' + (msg ? ' ' + msg : ''));
    else parts.push('**' + t('exercise.shown') + '**');
    if (this.ex.explain) parts.push(L(this.ex.explain));
    this.say(parts.join('\n\n'), ok ? 'good' : (this.strict ? 'bad' : 'info'));
    if (this.hintBtn) { this.hintBtn.disabled = true; this.solBtn.disabled = true; }
    if (this.board) this.board.setMovable(false);
    if (this.disableHook) this.disableHook();
    const last = this.i === this.list.length - 1;
    const next = h('button', { type: 'button', class: 'btn primary', onclick: () => {
      if (last) { if (this.pp) { this.pp.destroy(); this.pp = null; } else if (this.board) this.board.destroy(); this.board = null; this.onDone({ score: this.score, total: this.list.length }); } else { this.i++; this.show(); }
    } }, last ? t('exercise.finish') : t('exercise.next'));
    this.actions.append(next);
    next.focus({ preventScroll: false });
  }

  mkBoard(opts) {
    this.board = new Board(this.slot, opts);
    return this.board;
  }

  // ---- find: play the right move (explicit solutions, or any checkmate) ----
  init_find(ex) {
    const side = sideOf(ex.fen);
    const sols = (ex.solutions || []).map(clean);
    const b = this.mkBoard({
      fen: ex.fen, mode: 'play', orientation: ex.orientation || side,
      arrows: [], circles: ex.circles || [],
      onMove: ({ san, chess }) => {
        const okMove = ex.goal === 'mate' ? chess.isCheckmate() : sols.includes(clean(san));
        if (okMove) { this.win(); return true; }
        const fb = ex.feedback && ex.feedback[clean(san)];
        this.fail(fb ? L(fb) : (ex.goal === 'mate' ? t('exercise.notMate') : t('exercise.wrongMove')));
        return false;
      },
    });
    this.hintHook = () => {
      const c = new Chess(ex.fen);
      const mv = ex.goal === 'mate' ? c.moves({ verbose: true }).find((m) => { const d = new Chess(ex.fen); d.move(m); return d.isCheckmate(); }) : c.moves({ verbose: true }).find((m) => clean(m.san) === sols[0]);
      if (mv) b.setShapes([], [[mv.from, 'yellow']]);
    };
    this.revealHook = () => {
      this.revealed = true;
      const c = new Chess(ex.fen);
      const mv = ex.goal === 'mate' ? c.moves({ verbose: true }).find((m) => { const d = new Chess(ex.fen); d.move(m); return d.isCheckmate(); }) : c.moves({ verbose: true }).find((m) => clean(m.san) === sols[0]);
      if (mv) b.setShapes([[mv.from, mv.to, 'green']], []);
    };
  }

  // ---- line: a scripted sequence; the user plays the odd plies, the app replies ----
  init_line(ex) {
    const side = sideOf(ex.fen);
    let ply = 0;
    const b = this.mkBoard({
      fen: ex.fen, mode: 'play', orientation: ex.orientation || side,
      onMove: ({ san, chess }) => {
        const exp = ex.line[ply];
        const lastUser = ply >= ex.line.length - 1 || ply === ex.line.length - 2;
        const mates = chess.isCheckmate() && /#$/.test(ex.line[ex.line.length - 1]) && ply >= ex.line.length - 2;
        if (clean(san) === clean(exp) || mates) {
          ply++;
          if (chess.isCheckmate() || ply >= ex.line.length) { this.win(); return true; }
          const reply = ex.line[ply];
          ply++;
          b.setMovable(false);
          setTimeout(() => {
            b.play(reply);
            if (ply >= ex.line.length) { this.win(); return; }
            b.setMovable(true);
          }, 450);
          return true;
        }
        this.fail(t('exercise.wrongMove'));
        return false;
      },
    });
    this.revealHook = () => {
      this.revealed = true;
      const c = new Chess(b.fen);
      const m = c.move(ex.line[ply]);
      if (m) b.setShapes([[m.from, m.to, 'green']], []);
    };
    this.hintHook = () => {
      const c = new Chess(b.fen);
      const m = c.move(ex.line[ply]);
      if (m) b.setShapes([], [[m.from, 'yellow']]);
    };
  }

  // ---- reach: mark every square a piece can move to ----
  init_reach(ex) {
    const c = new Chess(ex.fen);
    const expected = new Set(c.moves({ square: ex.square, verbose: true }).map((m) => m.to));
    const picked = new Set();
    const draw = (wrong = [], miss = []) => {
      const circles = [[ex.square, 'yellow']];
      picked.forEach((s) => circles.push([s, wrong.includes(s) ? 'red' : 'blue']));
      miss.forEach((s) => circles.push([s, 'red']));
      b.setShapes([], circles);
    };
    const b = this.mkBoard({
      fen: ex.fen, mode: 'tap', orientation: ex.orientation || sideOf(ex.fen),
      onSquare: (k) => { if (this.finished) return; if (picked.has(k)) picked.delete(k); else picked.add(k); draw(); },
    });
    draw();
    const check = h('button', { type: 'button', class: 'btn primary', onclick: () => {
      const wrong = [...picked].filter((s) => !expected.has(s));
      const miss = [...expected].filter((s) => !picked.has(s));
      if (!wrong.length && !miss.length) { this.win(); return; }
      draw(wrong);
      this.fail(t('exercise.reachFeedback', { wrong: wrong.length, missing: miss.length }));
    } }, t('exercise.check'));
    this.actions.prepend(check);
    this.disableHook = () => { check.disabled = true; };
    this.revealHook = () => {
      this.revealed = true;
      picked.clear(); expected.forEach((s) => picked.add(s)); draw();
    };
    this.hintHook = () => { this.say(t('exercise.reachHint', { n: expected.size }), 'info'); };
  }

  // ---- puzzle: Lichess-style sequence (opponent move first, then the solver) ----
  init_puzzle(ex) {
    const pp = new PuzzlePlayer(this.slot, {
      fen: ex.fen, uci: ex.uci,
      onSolved: () => this.win(),
      onWrong: () => this.fail(t('exercise.wrongMove')),
    });
    this.board = pp.board;
    this.pp = pp;
    this.hintHook = () => pp.hint();
    this.revealHook = () => { this.revealed = true; pp.reveal(); };
  }

  // ---- tap: touch the right square ----
  init_tap(ex) {
    const targets = ex.targets;
    const b = this.mkBoard({
      fen: ex.fen || '8/8/8/8/8/8/8/8', mode: 'tap', orientation: ex.orientation || 'white',
      arrows: ex.arrows || [], circles: ex.circles || [],
      onSquare: (k) => {
        if (this.finished) return;
        if (targets.includes(k)) { b.setShapes([], [[k, 'green']]); this.win(); } else { b.setShapes([], [[k, 'red']]); this.fail(t('exercise.wrongSquare', { sq: k })); }
      },
    });
    this.revealHook = () => { this.revealed = true; b.setShapes([], targets.map((s) => [s, 'green'])); };
    this.hintHook = () => { if (ex.hint) return; };
  }

  // ---- mc: multiple choice, optional position ----
  init_mc(ex) {
    if (ex.fen) this.mkBoard({ fen: ex.fen, mode: 'view', orientation: ex.orientation || 'white', arrows: ex.arrows || [], circles: ex.circles || [] });
    const btns = ex.options.map((o, idx) => h('button', { type: 'button', class: 'choice', onclick: () => {
      if (this.finished) return;
      if (idx === ex.answer) { btns[idx].classList.add('ok'); this.win(); } else {
        btns[idx].classList.add('ko'); btns[idx].disabled = true; this.fail(ex.feedback && ex.feedback[idx] ? L(ex.feedback[idx]) : t('exercise.wrong'));
      }
    } }, L(o)));
    this.body.append(h('div', { class: 'choices' }, btns));
    this.revealHook = () => { this.revealed = true; btns[ex.answer].classList.add('ok'); };
    this.disableHook = () => btns.forEach((b) => { b.disabled = true; });
  }
}
