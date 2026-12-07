// Multiplayer core: two browsers talk directly over a WebRTC data channel (no game server).
// The "signalling" (the one-time exchange that lets them find each other) is done by hand:
// the host sends an invitation code/link, the guest sends back an answer code.
// Everything received from the other side is untrusted: it is size-limited, type-checked and
// every chess move is re-validated with chess.js before it is applied.
import { Chess } from '../lib/chess.js/chess.js';

export const TCS = ['none', '1+0', '3+0', '3+2', '5+0', '5+3', '10+0', '15+10', '30+0'];
export const SIDES = ['w', 'b', 'r'];
const MAX_CODE = 9000;
const MAX_SDP = 8000;
const MAX_MSG = 4096;
const MAX_CHAT = 300;
const MAX_NAME = 20;
const INVITE_TTL = 3600e3;
const STALE_MS = 60e3;
const STUN = ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'];
const CTRL = '\\u0000-\\u001f\\u007f-\\u009f\\u200b-\\u200f\\u202a-\\u202e\\u2066-\\u2069';

export const cleanName = (s) => String(s == null ? '' : s).replace(new RegExp('[' + CTRL + ']', 'g'), '').replace(/\s+/g, ' ').trim().slice(0, MAX_NAME);
export const cleanChat = (s) => String(s == null ? '' : s).replace(new RegExp('[' + CTRL.replace('\\u0000-\\u001f', '\\u0000-\\u0009\\u000b-\\u001f') + ']', 'g'), '').trim().slice(0, MAX_CHAT);
export const rtcSupported = () => typeof RTCPeerConnection === 'function';

// Time category (same thresholds as Lichess: base seconds + 40 x increment).
export function tcInfo(tc) {
  if (tc === 'none') return null;
  const [m, s] = tc.split('+').map(Number);
  const total = m * 60 + 40 * s;
  const cat = total < 180 ? 'bullet' : total < 480 ? 'blitz' : total < 1500 ? 'rapid' : 'classic';
  return { m, s, cat };
}

// ---------- invitation / answer codes ----------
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
async function pipe(u8, stream) {
  const w = stream.writable.getWriter();
  w.write(u8); w.close();
  return new Uint8Array(await new Response(stream.readable).arrayBuffer());
}
export async function encodeSignal(obj) {
  const raw = new TextEncoder().encode(JSON.stringify(obj));
  if (typeof CompressionStream === 'function') return 'z' + toB64u(await pipe(raw, new CompressionStream('deflate-raw')));
  return 'p' + toB64u(raw);
}
// Accepts a bare code or a full link (…#j=CODE). Throws on anything suspicious.
export async function decodeSignal(input) {
  const flat = String(input || '').replace(/\s+/g, '');
  const m = flat.match(/#j=([A-Za-z0-9_-]+)$/) || flat.match(/^([zp][A-Za-z0-9_-]+)$/);
  if (!m || m[1].length > MAX_CODE) throw new Error('code');
  const body = m[1];
  let raw = fromB64u(body.slice(1));
  if (body[0] === 'z') {
    if (typeof DecompressionStream !== 'function') throw new Error('code');
    raw = await pipe(raw, new DecompressionStream('deflate-raw'));
  }
  if (raw.length > 20000) throw new Error('code');
  const o = JSON.parse(new TextDecoder().decode(raw));
  if (!o || (o.k !== 'o' && o.k !== 'a') || typeof o.s !== 'string' || typeof o.t !== 'number') throw new Error('code');
  if (o.s.length > MAX_SDP || !/^v=0\r?\n/.test(o.s) || !/^[\x20-\x7e\r\n]+$/.test(o.s)) throw new Error('code');
  return { kind: o.k, sdp: o.s, name: cleanName(o.n), time: o.t };
}

function newPC(useStun) {
  return new RTCPeerConnection({ iceServers: useStun ? [{ urls: STUN }] : [] });
}
function gathered(pc) {
  return new Promise((res) => {
    if (pc.iceGatheringState === 'complete') { res(); return; }
    const done = () => { if (pc.iceGatheringState === 'complete') res(); };
    pc.addEventListener('icegatheringstatechange', done);
    setTimeout(res, 4500);
  });
}

// ---------- the room ----------
class Room {
  constructor() { this.listeners = new Set(); this.gameSeq = 0; this.reset(); }
  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit() { for (const f of this.listeners) { try { f(); } catch (e) { /* a broken view must not break the room */ } } }

  reset() {
    if (this.timer) clearInterval(this.timer);
    if (this.pc) { try { this.pc.close(); } catch (e) { /* already closed */ } }
    Object.assign(this, {
      // idle | hosting | connecting | joining | lobby | game | closed
      state: 'idle', role: null, pc: null, dc: null, timer: null, name: '', peerName: '',
      cfg: { tc: '5+0', side: 'r' }, ready: false, game: null, chat: [], invite: '', answer: '',
      error: '', lost: false, lastSeen: 0, lastPing: 0, burst: [], opened: false, invitedBy: '',
    });
  }
  get active() { return this.state !== 'idle' && this.state !== 'closed'; }
  send(obj) {
    if (this.dc && this.dc.readyState === 'open') { try { this.dc.send(JSON.stringify(obj)); } catch (e) { /* closing */ } }
  }
  sys(key, vars) { this.chat.push({ from: 'sys', key, vars }); }

  // ----- connection set-up -----
  async host(name, useStun) {
    this.reset();
    this.role = 'host'; this.name = cleanName(name); this.state = 'hosting'; this.emit();
    try {
      const pc = newPC(useStun); this.pc = pc;
      this.#wirePC(pc);
      this.#wireDC(pc.createDataChannel('chess', { ordered: true }));
      await pc.setLocalDescription(await pc.createOffer());
      await gathered(pc);
      this.invite = await encodeSignal({ k: 'o', s: pc.localDescription.sdp, n: this.name, t: Date.now() });
    } catch (e) { this.#fail('connect'); return; }
    this.emit();
  }
  async acceptAnswer(code) {
    if (this.role !== 'host' || this.state !== 'hosting' || !this.pc) throw new Error('state');
    const sig = await decodeSignal(code);
    if (sig.kind !== 'a') throw new Error('kind');
    await this.pc.setRemoteDescription({ type: 'answer', sdp: sig.sdp });
    this.state = 'connecting'; this.emit();
  }
  async join(code, name, useStun) {
    const sig = await decodeSignal(code);
    if (sig.kind !== 'o') throw new Error('kind');
    if (Date.now() - sig.time > INVITE_TTL || sig.time > Date.now() + 5 * 60e3) throw new Error('expired');
    this.reset();
    this.role = 'guest'; this.name = cleanName(name); this.invitedBy = sig.name; this.state = 'joining'; this.emit();
    try {
      const pc = newPC(useStun); this.pc = pc;
      this.#wirePC(pc);
      pc.ondatachannel = (e) => { if (e.channel && e.channel.label === 'chess' && !this.dc) this.#wireDC(e.channel); };
      await pc.setRemoteDescription({ type: 'offer', sdp: sig.sdp });
      await pc.setLocalDescription(await pc.createAnswer());
      await gathered(pc);
      this.answer = await encodeSignal({ k: 'a', s: pc.localDescription.sdp, n: this.name, t: Date.now() });
    } catch (e) { this.#fail('connect'); return; }
    this.emit();
  }
  #fail(err) { const was = this.name; this.reset(); this.name = was; this.error = err; this.emit(); }
  #wirePC(pc) {
    pc.onconnectionstatechange = () => {
      if (pc !== this.pc) return;
      if (pc.connectionState === 'failed') { if (this.opened) this.#lost(); else this.#fail('connect'); }
    };
  }
  #wireDC(dc) {
    this.dc = dc;
    dc.onopen = () => {
      if (dc !== this.dc) return;
      this.opened = true; this.state = 'lobby'; this.lastSeen = Date.now();
      this.send({ t: 'hello', name: this.name });
      this.timer = setInterval(() => this.#tick(), 250);
      this.emit();
    };
    dc.onmessage = (e) => this.#receive(e.data);
    dc.onclose = () => { if (dc === this.dc) this.#lost(); };
  }
  #lost() {
    if (!this.opened || this.state === 'closed' || this.state === 'idle') return;
    if (this.timer) { clearInterval(this.timer); this.timer = null; }
    if (this.game && !this.game.over) this.#finish({ winner: null, reason: 'disconnect' });
    this.state = this.game ? 'game' : 'closed';
    this.lost = true;
    this.emit();
  }
  leave() { this.send({ t: 'bye' }); this.reset(); this.emit(); }
  dismiss() { this.reset(); this.emit(); }

  // ----- incoming messages (all untrusted) -----
  #receive(raw) {
    if (typeof raw !== 'string' || raw.length > MAX_MSG) return;
    const now = Date.now();
    this.burst = this.burst.filter((x) => now - x < 1000);
    if (this.burst.push(now) > 40) return;
    let m; try { m = JSON.parse(raw); } catch (e) { return; }
    if (!m || typeof m !== 'object' || typeof m.t !== 'string') return;
    this.lastSeen = now;
    const g = this.game;
    switch (m.t) {
      case 'hello':
        this.peerName = cleanName(m.name);
        this.sys('mp.sys.joined', { name: this.peerName });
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
    if (now - this.lastPing > 4000) { this.lastPing = now; this.send({ t: 'ping' }); }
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
