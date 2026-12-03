// Tiny synthesised sounds (WebAudio): no audio files, no licence issue. Off by default.
import * as store from './storage.js';
let ctx = null;
function tone(freq, dur, type = 'sine', gain = 0.12, delay = 0) {
  if (!store.get().sound) return;
  try {
    ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    const t0 = ctx.currentTime + delay;
    o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(gain, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); g.connect(ctx.destination);
    o.start(t0); o.stop(t0 + dur);
  } catch (e) { /* audio unavailable */ }
}
export const move = () => tone(220, 0.06, 'triangle', 0.18);
export const capture = () => { tone(150, 0.1, 'square', 0.1); tone(110, 0.1, 'triangle', 0.16); };
export const check = () => { tone(660, 0.08, 'square', 0.07); tone(880, 0.1, 'square', 0.07, 0.08); };
export const good = () => { tone(523, 0.12, 'sine'); tone(784, 0.18, 'sine', 0.12, 0.1); };
export const bad = () => tone(180, 0.25, 'sawtooth', 0.07);
