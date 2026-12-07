// Multiplayer core. The two browsers talk through a tiny relay (Cloudflare Worker, see relay/) so that
// neither player ever sees the other's IP address. Everything is end-to-end encrypted (AES-GCM) with a key that
// lives only in the invitation link's #fragment: the relay sees opaque bytes, never moves or chat.
// Everything received from the other side is untrusted: it is authenticated, replay-protected, size-limited,
// type-checked, and every chess move is re-validated with chess.js before it is applied.
import { Chess } from '../lib/chess.js/chess.js';
import { getJSON } from './paths.js';
import * as store from './storage.js';

export const TCS = ['none', '1+0', '3+0', '3+2', '5+0', '5+3', '10+0', '15+10', '30+0'];
export const SIDES = ['w', 'b', 'r'];
const MAX_MSG = 4096;
const MAX_CHAT = 300;
const MAX_NAME = 20;
const STALE_MS = 60e3;
const PING_MS = 20e3;
const CTRL = '\\u0000-\\u001f\\u007f-\\u009f\\u200b-\\u200f\\u202a-\\u202e\\u2066-\\u2069';

export const cleanName = (s) => String(s == null ? '' : s).replace(new RegExp('[' + CTRL + ']', 'g'), '').replace(/\s+/g, ' ').trim().slice(0, MAX_NAME);
export const cleanChat = (s) => String(s == null ? '' : s).replace(new RegExp('[' + CTRL.replace('\\u0000-\\u001f', '\\u0000-\\u0009\\u000b-\\u001f') + ']', 'g'), '').trim().slice(0, MAX_CHAT);
export const cryptoSupported = () => typeof WebSocket === 'function' && !!(window.crypto && crypto.subtle);

// Time category (same thresholds as Lichess: base seconds + 40 x increment).
export function tcInfo(tc) {
  if (tc === 'none') return null;
  const [m, s] = tc.split('+').map(Number);
  const total = m * 60 + 40 * s;
  const cat = total < 180 ? 'bullet' : total < 480 ? 'blitz' : total < 1500 ? 'rapid' : 'classic';
  return { m, s, cat };
}


// ---------- end-to-end encryption ----------
const toB64u = (u8) => {
  let s = '';
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const fromB64u = (s) => {
  const b = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
  const u = new Uint8Array(b.length);
  for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i);
  return u;
};
export const randomId = (bytes) => toB64u(crypto.getRandomValues(new Uint8Array(bytes)));
const importKey = (b64) => crypto.subtle.importKey('raw', fromB64u(b64), 'AES-GCM', false, ['encrypt', 'decrypt']);
async function seal(key, obj) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(obj))));
  const out = new Uint8Array(12 + ct.length);
  out.set(iv); out.set(ct, 12);
  return toB64u(out);
}
async function unseal(key, text) {
  if (typeof text !== 'string' || text.length > MAX_MSG * 2 || !/^[A-Za-z0-9_-]+$/.test(text)) return null;
  try {
    const u = fromB64u(text);
    if (u.length < 29) return null;
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: u.subarray(0, 12) }, key, u.subarray(12));
    const o = JSON.parse(new TextDecoder().decode(pt));
    return o && typeof o === 'object' ? o : null;
  } catch (e) { return null; } // wrong key / tampered data
}
// Invitation = "<room id>.<key>" (22 + 43 characters), usually inside a link ...multiplayer.html#r=<room id>.<key>
export function parseInvite(input) {
  const m = String(input || '').replace(/\s+/g, '').match(/(?:#r=)?([A-Za-z0-9_-]{22})\.([A-Za-z0-9_-]{43})$/);
  if (!m) throw new Error('code');
  return { room: m[1], key: m[2] };
}
// Relay address: data/relay.json (set once after deploying the Worker); localStorage "mpRelay" overrides it (tests).
async function relayBase() {
  const own = store.get().mpRelay;
  let base = typeof own === 'string' && own ? own : '';
  if (!base) { try { base = (await getJSON('data/relay.json')).url || ''; } catch (e) { base = ''; } }
  base = base.replace(/^https:/, 'wss:').replace(/^http:/, 'ws:').replace(/\/+$/, '');
  return /^wss?:\/\/[A-Za-z0-9.:_-]+$/.test(base) ? base : '';
}
export const relayConfigured = async () => !!(await relayBase());

// ---------- the room ----------
class Room {
  constructor() { this.listeners = new Set(); this.gameSeq = 0; this.reset(); }
  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit() { for (const f of this.listeners) { try { f(); } catch (e) { /* a broken view must not break the room */ } } }

  reset() {
    if (this.timer) clearInterval(this.timer);
    if (this.ws) { const w = this.ws; this.ws = null; try { w.close(); } catch (e) { /* already closed */ } }
    Object.assign(this, {
      // idle | hosting | joining | lobby | game | closed
      state: 'idle', role: null, ws: null, timer: null, key: null, roomId: '', keyB64: '', name: '', peerName: '',
      cfg: { tc: '5+0', side: 'r' }, ready: false, game: null, chat: [], invite: '',
      error: '', lost: false, lastSeen: 0, lastPing: 0, burst: [], opened: false,
      sid: randomId(8), seq: 0, peerSid: null, peerSeq: 0, tx: Promise.resolve(), rx: Promise.resolve(),
    });
  }
  get active() { return this.state !== 'idle' && this.state !== 'closed'; }
  send(obj) {
    if (!this.ws || this.ws.readyState !== 1 || !this.key) return;
    const msg = Object.assign({}, obj, { s: this.sid, q: ++this.seq });
    const ws = this.ws, key = this.key;
    this.tx = this.tx.then(async () => { try { const body = await seal(key, msg); if (ws.readyState === 1) ws.send(body); } catch (e) { /* closing */ } });
  }
  sys(key, vars) { this.chat.push({ from: 'sys', key, vars }); }

  // ----- connection set-up -----
  async host(name) {
    this.reset();
    this.role = 'host'; this.name = cleanName(name); this.state = 'hosting';
    this.roomId = randomId(16); this.keyB64 = randomId(32);
    this.invite = new URL('multiplayer.html', location.href).href + '#r=' + this.roomId + '.' + this.keyB64;
    this.emit();
    await this.#connect();
  }
  async join(input, name) {
    const inv = parseInvite(input);
    this.reset();
    this.role = 'guest'; this.name = cleanName(name); this.state = 'joining';
    this.roomId = inv.room; this.keyB64 = inv.key;
    this.emit();
    await this.#connect();
  }
  async #connect() {
    const base = await relayBase();
    if (!base) { this.#fail('norelay'); return; }
    try { this.key = await importKey(this.keyB64); } catch (e) { this.#fail('connect'); return; }
    let ws;
    try { ws = new WebSocket(base + '/room/' + this.roomId); } catch (e) { this.#fail('connect'); return; }
    this.ws = ws;
    ws.onopen = () => { this.lastSeen = Date.now(); this.timer = setInterval(() => this.#tick(), 250); };
    ws.onmessage = (e) => this.#frame(e.data);
    ws.onclose = () => { if (ws !== this.ws) return; if (this.opened) this.#lost(); else this.#fail('connect'); };
  }
  #fail(err) { const was = this.name; this.reset(); this.name = was; this.error = err; this.emit(); }
  // Frames from the relay: "!{json}" = relay control, ">data" = opaque data from the other browser.
  #frame(data) {
    if (typeof data !== 'string') return;
    this.lastSeen = Date.now();
    if (data === 'pong') return;
    if (data[0] === '!') {
      let c; try { c = JSON.parse(data.slice(1)); } catch (e) { return; }
      if (c && typeof c.n === 'number') {
        if (c.n >= 2) this.send({ t: 'hello', name: this.name });
        else if (this.opened) { this.#lost(); }
      }
      return;
    }
    if (data[0] !== '>') return;
    const key = this.key, body = data.slice(1);
    this.rx = this.rx.then(async () => { const m = await unseal(key, body); if (m && key === this.key) this.#receive(m); });
  }
  #lost() {
    if (!this.opened || this.state === 'closed' || this.state === 'idle') return;
    if (this.timer) { clearInterval(this.timer); this.timer = null; }
    if (this.game && !this.game.over) this.#finish({ winner: null, reason: 'disconnect' });
    this.state = this.game ? 'game' : 'closed';
    this.lost = true;
    if (this.ws) { const w = this.ws; this.ws = null; try { w.close(); } catch (e) { /* closed */ } }
    this.emit();
  }
  leave() { this.send({ t: 'bye' }); const w = this.ws; this.tx.then(() => { try { w.close(); } catch (e) { /* closed */ } }); this.ws = null; this.reset(); this.emit(); }
  dismiss() { this.reset(); this.emit(); }

  // ----- incoming messages (all untrusted) -----
  #receive(m) {
    const now = Date.now();
    this.burst = this.burst.filter((x) => now - x < 1000);
    if (this.burst.push(now) > 40) return;
    if (typeof m.t !== 'string' || typeof m.s !== 'string' || m.s.length > 16 || typeof m.q !== 'number') return;
    // Authenticity comes from the key; ordering/replay protection from the per-session counter.
    if (this.peerSid == null) { if (m.t !== 'hello') return; this.peerSid = m.s; this.peerSeq = m.q; }
    else { if (m.s !== this.peerSid || !(m.q > this.peerSeq)) return; this.peerSeq = m.q; }
    this.lastSeen = now;
    const g = this.game;
    switch (m.t) {
      case 'hello':
        this.peerName = cleanName(m.name);
        if (!this.opened) { this.opened = true; this.state = 'lobby'; this.sys('mp.sys.joined', { name: this.peerName }); }
        if (this.role === 'host') this.#sendCfg();
        break;
      case 'cfg':
        if (this.role !== 'guest' || this.state !== 'lobby') break;
        if (TCS.includes(m.tc) && SIDES.includes(m.side)) { this.cfg = { tc: m.tc, side: m.side }; this.ready = false; }
        break;
      case 'ready':
        if (this.role === 'host' && this.state === 'lobby') this.ready = m.on === true;
        break;
      case 'start':
        if (this.role === 'guest' && this.state === 'lobby' && this.ready && typeof m.hw === 'boolean' && TCS.includes(m.tc)) this.#begin(m.hw ? 'peer' : 'me', m.tc);
        break;
      case 'move': this.#remoteMove(m); break;
      case 'resign': if (g && !g.over) this.#finish({ winner: 'me', reason: 'resign' }); break;
      case 'flag':
        if (g && !g.over && g.base && this.remaining(this.#peerColor()) <= 2000) this.#finish({ winner: 'me', reason: 'timeout' });
        break;
      case 'draw': this.#remoteDraw(m.a); break;
      case 'chat': {
        const text = cleanChat(m.m);
        if (text) { this.chat.push({ from: 'peer', text }); if (this.chat.length > 200) this.chat.shift(); }
        break;
      }
      case 'bye': this.#lost(); return;
      default: return; // ping and anything unknown
    }
    this.emit();
  }

  // ----- lobby actions -----
  #sendCfg() { this.send({ t: 'cfg', tc: this.cfg.tc, side: this.cfg.side }); }
  setCfg(part) {
    if (this.role !== 'host' || this.state !== 'lobby') return;
    if (part.tc && TCS.includes(part.tc)) this.cfg.tc = part.tc;
    if (part.side && SIDES.includes(part.side)) this.cfg.side = part.side;
    this.ready = false; this.#sendCfg(); this.emit();
  }
  setReady(on) {
    if (this.role !== 'guest' || this.state !== 'lobby') return;
    this.ready = !!on; this.send({ t: 'ready', on: this.ready }); this.emit();
  }
  start() {
    if (this.role !== 'host' || this.state !== 'lobby' || !this.ready) return;
    const hw = this.cfg.side === 'w' ? true : this.cfg.side === 'b' ? false : Math.random() < 0.5;
    this.send({ t: 'start', hw, tc: this.cfg.tc });
    this.#begin(hw ? 'me' : 'peer', this.cfg.tc);
  }
  #begin(white, tc) {
    const info = tcInfo(tc);
    const base = info ? info.m * 60000 : 0;
    this.game = {
      id: ++this.gameSeq, chess: new Chess(), white, myColor: white === 'me' ? 'w' : 'b', tc, base, inc: info ? info.s * 1000 : 0,
      clock: { w: base, b: base }, since: null, over: null, offer: null, offerPly: -1,
    };
    this.state = 'game'; this.ready = false; this.emit();
  }
  backToLobby() {
    if (!this.game || !this.game.over || this.lost) return;
    this.game = null; this.state = 'lobby'; this.ready = false;
    if (this.role === 'guest') this.send({ t: 'ready', on: false });
    this.emit();
  }

  // ----- game -----
  #peerColor() { return this.game.myColor === 'w' ? 'b' : 'w'; }
  remaining(color) {
    const g = this.game;
    let r = g.clock[color];
    if (g.base && g.since != null && !g.over && g.chess.turn() === color) r -= Date.now() - g.since;
    return r;
  }
  get myTurn() { const g = this.game; return !!g && !g.over && g.chess.turn() === g.myColor; }

  // Called by the board when the local player moved. Returns false to snap the piece back.
  localMove(uci) {
    const g = this.game;
    if (!g || g.over || g.chess.turn() !== g.myColor || !/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(uci)) return false;
    const me = g.myColor;
    const rem = this.remaining(me);
    const ply = g.chess.history().length;
    let mv = null;
    try { mv = g.chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }); } catch (e) { mv = null; }
    if (!mv) return false;
    if (g.base && g.since != null) g.clock[me] = Math.max(0, rem + g.inc);
    this.send({ t: 'move', uci, n: ply, c: Math.round(g.clock[me]) });
    this.#afterMove();
    this.emit();
    return true;
  }
  #remoteMove(m) {
    const g = this.game;
    if (!g || g.over || g.chess.turn() === g.myColor) return;
    if (typeof m.uci !== 'string' || !/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(m.uci) || m.n !== g.chess.history().length) { this.#illegal(); return; }
    const pc = this.#peerColor();
    let mv = null;
    try { mv = g.chess.move({ from: m.uci.slice(0, 2), to: m.uci.slice(2, 4), promotion: m.uci[4] }); } catch (e) { mv = null; }
    if (!mv) { this.#illegal(); return; }
    if (g.base && g.since != null && typeof m.c === 'number' && isFinite(m.c)) {
      g.clock[pc] = Math.max(0, Math.min(m.c, g.clock[pc] + g.inc)); // a clock can only lose time, plus the increment
    }
    this.#afterMove();
  }
  #illegal() { this.sys('mp.sys.illegal'); }
  #afterMove() {
    const g = this.game, c = g.chess;
    g.offer = null;
    g.since = g.base && c.history().length >= 2 ? Date.now() : null;
    const mover = c.turn() === 'w' ? 'b' : 'w';
    const who = mover === g.myColor ? 'me' : 'peer';
    if (c.isCheckmate()) this.#finish({ winner: who, reason: 'mate' });
    else if (c.isStalemate()) this.#finish({ winner: null, reason: 'stalemate' });
    else if (c.isInsufficientMaterial()) this.#finish({ winner: null, reason: 'material' });
    else if (c.isThreefoldRepetition()) this.#finish({ winner: null, reason: 'repetition' });
    else if (c.isDraw()) this.#finish({ winner: null, reason: 'fifty' });
  }
  #finish(result) {
    const g = this.game;
    if (!g || g.over) return;
    if (g.base && g.since != null && result.reason !== 'timeout') {
      const t = g.chess.turn();
      g.clock[t] = Math.max(0, this.remaining(t));
    }
    g.since = null; g.offer = null; g.over = result;
  }
  resign() {
    const g = this.game;
    if (!g || g.over) return;
    this.send({ t: 'resign' }); this.#finish({ winner: 'peer', reason: 'resign' }); this.emit();
  }
  offerDraw() {
    const g = this.game;
    if (!g || g.over || g.offer === 'me' || g.offerPly === g.chess.history().length) return;
    if (g.offer === 'peer') { this.acceptDraw(); return; }
    g.offer = 'me'; g.offerPly = g.chess.history().length; this.send({ t: 'draw', a: 'offer' }); this.emit();
  }
  acceptDraw() {
    const g = this.game;
    if (!g || g.over || g.offer !== 'peer') return;
    this.send({ t: 'draw', a: 'accept' }); this.#finish({ winner: null, reason: 'agreement' }); this.emit();
  }
  declineDraw() {
    const g = this.game;
    if (!g || g.over || g.offer !== 'peer') return;
    g.offer = null; this.send({ t: 'draw', a: 'decline' }); this.emit();
  }
  #remoteDraw(a) {
    const g = this.game;
    if (!g || g.over) return;
    if (a === 'offer') { if (g.offer === 'me') { this.send({ t: 'draw', a: 'accept' }); this.#finish({ winner: null, reason: 'agreement' }); } else g.offer = 'peer'; }
    else if (a === 'accept' && g.offer === 'me') this.#finish({ winner: null, reason: 'agreement' });
    else if (a === 'decline' && g.offer === 'me') { g.offer = null; this.sys('mp.sys.declined', { name: this.peerName }); }
  }

  // ----- chat -----
  sendChat(raw) {
    const text = cleanChat(raw);
    if (!text || this.lost || !this.opened) return false;
    this.send({ t: 'chat', m: text });
    this.chat.push({ from: 'me', text });
    if (this.chat.length > 200) this.chat.shift();
    this.emit();
    return true;
  }

  #tick() {
    const now = Date.now();
    if (now - this.lastPing > PING_MS && this.ws && this.ws.readyState === 1) { this.lastPing = now; this.ws.send('ping'); }
    if (now - this.lastSeen > STALE_MS) { this.#lost(); return; }
    const g = this.game;
    if (g && !g.over && g.base && g.since != null) {
      const turn = g.chess.turn(), rem = this.remaining(turn);
      if (turn === g.myColor && rem <= 0) { this.send({ t: 'flag' }); this.#finish({ winner: 'peer', reason: 'timeout' }); this.emit(); }
      else if (turn !== g.myColor && rem <= -3000) { this.#finish({ winner: 'me', reason: 'timeout' }); this.emit(); }
    }
  }
}

export const room = new Room();
