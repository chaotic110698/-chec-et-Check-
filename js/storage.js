// Progress and preferences, kept in localStorage (no account). Export/import as JSON.
const KEY = 'chessLearn.v1';
const fresh = () => ({
  v: 1, lang: null, theme: 'auto', sound: false, board: 'brown', pieces: 'cburnett', coords: true, hints: true, mpName: '', mpLocal: false,
  lessons: {}, exercises: {}, quizzes: {}, unlocked: {}, activity: {}, tags: {},
  puzzle: { rating: 800, solved: 0, failed: 0, seen: [] },
  rep: {},
});
let state = fresh();
try {
  const raw = localStorage.getItem(KEY);
  if (raw) state = Object.assign(fresh(), JSON.parse(raw));
  if (!state.puzzle) state.puzzle = fresh().puzzle;
  if (!state.rep) state.rep = {};
} catch (e) { /* storage unavailable: memory only */ }

export const get = () => state;
// Settings can be changed in another document of the same site (a tab, or the page opened over a multiplayer room): re-read them.
export function reload() {
  try {
    const raw = localStorage.getItem(KEY);
    state = Object.assign(fresh(), raw ? JSON.parse(raw) : {});
    if (!state.puzzle) state.puzzle = fresh().puzzle;
    if (!state.rep) state.rep = {};
  } catch (e) { /* keep memory state */ }
}
window.addEventListener('storage', (e) => { if (e.key === KEY || e.key === null) { reload(); window.dispatchEvent(new Event('store-reloaded')); } });
export function save() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { /* ignore */ }
}
export function set(key, value) { state[key] = value; save(); }

const today = () => new Date().toISOString().slice(0, 10);
function bump() { state.activity[today()] = (state.activity[today()] || 0) + 1; }

export function recordExercise(lessonId, exId, tag, ok, firstTry) {
  const key = lessonId + '/' + exId;
  const prev = state.exercises[key] || { ok: false, fails: 0 };
  if (firstTry) {
    const t = state.tags[tag] || { ok: 0, ko: 0 };
    if (ok) t.ok++; else t.ko++;
    state.tags[tag] = t;
  }
  if (!ok) prev.fails++;
  if (ok) prev.ok = true;
  state.exercises[key] = prev;
  bump();
  save();
}
// Opening repertoire: Leitner boxes per line. rep[openingId][lineKey] = { box, due } (due = day number).
const DAY = 86400000;
export const REP_INTERVALS = [0, 1, 3, 7, 14, 30];
export const dayNumber = () => Math.floor(Date.now() / DAY);
export function repLine(openingId, key) {
  return (state.rep[openingId] && state.rep[openingId][key]) || { box: 0, due: 0, seen: 0 };
}
export function repRecord(openingId, key, ok) {
  const r = repLine(openingId, key);
  r.box = ok ? Math.min(REP_INTERVALS.length - 1, r.box + 1) : 0;
  r.due = dayNumber() + REP_INTERVALS[r.box];
  r.seen = (r.seen || 0) + 1;
  (state.rep[openingId] ||= {})[key] = r;
  bump();
  save();
}

// Puzzle trainer: Elo-like rating, per-theme weak points (tag "puzzle:<theme>").
export function recordPuzzle(id, theme, puzzleRating, ok) {
  const p = state.puzzle;
  const expected = 1 / (1 + Math.pow(10, (puzzleRating - p.rating) / 400));
  p.rating = Math.max(400, Math.round(p.rating + 28 * ((ok ? 1 : 0) - expected)));
  if (ok) p.solved++; else p.failed++;
  p.seen = [id, ...p.seen.filter((x) => x !== id)].slice(0, 300);
  const key = 'puzzle:' + theme;
  const t = state.tags[key] || { ok: 0, ko: 0 };
  if (ok) t.ok++; else t.ko++;
  state.tags[key] = t;
  bump();
  save();
}
export function finishLesson(lessonId, score, total) {
  const prev = state.lessons[lessonId];
  state.lessons[lessonId] = {
    done: true, ts: Date.now(), score: Math.max(score, prev ? prev.score : 0), total,
  };
  save();
}
export function finishQuiz(levelId, score, total, passed) {
  const prev = state.quizzes[levelId];
  state.quizzes[levelId] = {
    best: Math.max(score, prev ? prev.best : 0), total,
    passed: passed || (prev ? prev.passed : false), ts: Date.now(),
  };
  bump();
  save();
}
export const lessonDone = (id) => !!(state.lessons[id] && state.lessons[id].done);
export const quizPassed = (lvl) => !!(state.quizzes[lvl] && state.quizzes[lvl].passed);
export function isUnlocked(level) {
  return level <= 1 || !!state.unlocked[level] || quizPassed(level - 1);
}
export function unlock(level, on = true) { state.unlocked[level] = on; save(); }

export function streak() {
  let n = 0;
  const d = new Date();
  if (!state.activity[d.toISOString().slice(0, 10)]) d.setDate(d.getDate() - 1);
  while (state.activity[d.toISOString().slice(0, 10)]) { n++; d.setDate(d.getDate() - 1); }
  return n;
}
export const exportJSON = () => JSON.stringify(state, null, 2);
export function importJSON(text) {
  const data = JSON.parse(text);
  if (!data || typeof data !== 'object' || data.v !== 1 || typeof data.lessons !== 'object') {
    throw new Error('invalid');
  }
  state = Object.assign(fresh(), data);
  if (!state.puzzle) state.puzzle = fresh().puzzle;
  if (!state.rep) state.rep = {};
  save();
}
export function resetAll() { state = fresh(); save(); }
