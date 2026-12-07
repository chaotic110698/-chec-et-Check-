// Chess relay. It only forwards opaque messages between the (at most two) browsers of a room.
// The messages are end-to-end encrypted by the browsers (AES-GCM, key kept in the invitation link's #fragment),
// so this code never sees moves or chat. It keeps no logs and stores nothing.
//
// Frames sent to a browser:  "!" + JSON  = control message from the relay ({"n": number of people in the room})
//                            ">" + data  = data from the other browser (opaque to the relay)
// A browser cannot forge a control frame: its data is always wrapped with ">".

const MAX_FRAME = 8192;       // bytes per message
const MAX_PER_SECOND = 20;    // messages per second per browser
const ROOM_LIFETIME = 6 * 3600e3;

const cors = (origin) => ({ 'access-control-allow-origin': origin, vary: 'Origin' });

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get('Origin') || '';
    const allowed = String(env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
    if (url.pathname === '/health') {
      return new Response('ok', { headers: allowed.includes(origin) ? cors(origin) : {} });
    }
    const m = url.pathname.match(/^\/room\/([A-Za-z0-9_-]{22,64})$/);
    if (!m || request.headers.get('Upgrade') !== 'websocket') return new Response('not found', { status: 404 });
    if (!allowed.includes(origin)) return new Response('forbidden', { status: 403 });
    return env.ROOMS.get(env.ROOMS.idFromName(m[1])).fetch(request);
  },
};

export class Room {
  constructor(state) {
    this.state = state;
    // "ping" -> "pong" is answered by the platform without waking the room (keeps connections alive cheaply).
    this.state.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  async fetch() {
    if (this.state.getWebSockets().length >= 2) return new Response('full', { status: 409 });
    const { 0: client, 1: server } = new WebSocketPair();
    this.state.acceptWebSocket(server);
    server.serializeAttachment({ w: Date.now(), c: 0 });
    if ((await this.state.storage.getAlarm()) == null) await this.state.storage.setAlarm(Date.now() + ROOM_LIFETIME);
    this.#announce();
    return new Response(null, { status: 101, webSocket: client });
  }

  #announce(except) {
    const socks = this.state.getWebSockets().filter((s) => s !== except);
    for (const s of socks) { try { s.send('!' + JSON.stringify({ n: socks.length })); } catch (e) { /* closing */ } }
  }

  webSocketMessage(ws, msg) {
    if (typeof msg !== 'string' || msg.length > MAX_FRAME) { ws.close(1009, 'too big'); return; }
    const a = ws.deserializeAttachment() || { w: Date.now(), c: 0 };
    const now = Date.now();
    if (now - a.w > 1000) { a.w = now; a.c = 0; }
    a.c++;
    ws.serializeAttachment(a);
    if (a.c > MAX_PER_SECOND) { ws.close(1008, 'slow down'); return; }
    for (const s of this.state.getWebSockets()) if (s !== ws) { try { s.send('>' + msg); } catch (e) { /* closing */ } }
  }

  webSocketClose(ws) { this.#announce(ws); }
  webSocketError(ws) { this.#announce(ws); }

  async alarm() {
    for (const s of this.state.getWebSockets()) { try { s.close(1000, 'room expired'); } catch (e) { /* already closed */ } }
  }
}
