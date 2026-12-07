// Multiplayer page: create / join a room, lobby, game, chat. The room itself lives in js/mp.js
// (a singleton), so it survives when other pages are opened over it (see app.js "embed").
import { boot, applyTheme } from '../app.js';
import { t, lang } from '../i18n.js';
import { h } from '../dom.js';
import { Board, START_FEN } from '../board.js';
import * as store from '../storage.js';
import * as sound from '../sound.js';
import { room, TCS, SIDES, tcInfo, cleanName, rtcSupported } from '../mp.js';

const { main } = await boot('multiplayer', { titleKey: 'nav.multiplayer', glossary: false });

const errText = (e) => {
  const m = e && e.message;
  return t(m === 'kind' ? 'mp.errKind' : m === 'expired' ? 'mp.errExpired' : m === 'connect' ? 'mp.errConnect' : 'mp.errCode');
};
const nameOf = (who) => (who === 'me' ? room.name : room.peerName) || t(who === 'me' ? (room.role === 'host' ? 'mp.hostName' : 'mp.guestName') : (room.role === 'host' ? 'mp.guestName' : 'mp.hostName'));
const tcLabel = (tc) => {
  const i = tcInfo(tc);
  return i ? t('mp.tc.fmt', { cat: t('mp.cat.' + i.cat), m: i.m, s: i.s }) : t('mp.tc.none');
};
const fmtClock = (ms) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
};
async function copy(text, btn) {
  try { await navigator.clipboard.writeText(text); } catch (e) { const ta = h('textarea'); ta.value = text; document.body.append(ta); ta.select(); try { document.execCommand('copy'); } catch (e2) { /* no clipboard */ } ta.remove(); }
  if (btn) { const old = btn.textContent; btn.textContent = t('mp.copied'); setTimeout(() => { btn.textContent = old; }, 1500); }
}
const copyBtn = (getText) => { const b = h('button', { type: 'button', class: 'btn small', onclick: () => copy(getText(), b) }, t('mp.copy')); return b; };
const roField = (label, value, multiline) => {
  const id = 'f' + Math.random().toString(36).slice(2, 8);
  const el = h(multiline ? 'textarea' : 'input', { id, readonly: '', class: 'mp-code', rows: multiline ? 4 : null, type: multiline ? null : 'text' });
  el.value = value;
  el.addEventListener('focus', () => el.select());
  return h('div', { class: 'field' }, h('label', { for: id }, label), el);
};

// ---------- chat (one instance, moved between screens) ----------
const chat = (() => {
  const log = h('div', { class: 'mp-log', role: 'log', 'aria-live': 'polite', 'aria-label': t('mp.chatTitle') });
  const input = h('input', { type: 'text', class: 'mp-chat-in', maxlength: 300, placeholder: t('mp.chatPh'), 'aria-label': t('mp.chatPh'), autocomplete: 'off' });
  const send = () => { if (room.sendChat(input.value)) input.value = ''; };
  const form = h('form', { class: 'mp-chat-form', onsubmit: (e) => { e.preventDefault(); send(); } }, input, h('button', { type: 'submit', class: 'btn' }, t('mp.send')));
  const el = h('section', { class: 'setup-card mp-chat' }, h('h2', null, t('mp.chatTitle')), log, form);
  let shown = -1;
  const update = () => {
    form.querySelectorAll('input,button').forEach((x) => { x.disabled = room.lost || !room.active; });
    if (shown === room.chat.length) return;
    const stick = log.scrollTop + log.clientHeight >= log.scrollHeight - 30;
    log.replaceChildren(...(room.chat.length ? room.chat : [{ from: 'empty' }]).map((m) => {
      if (m.from === 'empty') return h('p', { class: 'sub' }, t('mp.chatEmpty'));
      if (m.from === 'sys') return h('p', { class: 'mp-sys' }, t(m.key, m.vars));
      return h('p', { class: 'mp-msg ' + m.from }, h('b', null, nameOf(m.from) + ' '), m.text);
    }));
    if (stick || shown < 0) log.scrollTop = log.scrollHeight;
    if (shown >= 0 && room.chat.length > shown && room.chat[room.chat.length - 1].from === 'peer') sound.move();
    shown = room.chat.length;
  };
  return { el, update };
})();

const errBox = h('p', { class: 'notice', role: 'alert', hidden: true });
const showErr = (txt) => { errBox.hidden = !txt; errBox.textContent = txt || ''; };

// ---------- screens ----------
function homeScreen() {
  const hash = location.hash.match(/#j=([A-Za-z0-9_-]+)/);
  const pre = hash ? location.href : '';
  if (hash) history.replaceState(null, '', location.pathname + location.search);
  const name = h('input', { type: 'text', id: 'mpName', maxlength: 20, placeholder: t('mp.namePh'), value: store.get().mpName || '', autocomplete: 'nickname' });
  const local = h('input', { type: 'checkbox', id: 'mpLocal', checked: store.get().mpLocal === true, onchange: (e) => store.set('mpLocal', e.target.checked) });
  const code = h('textarea', { rows: 3, class: 'mp-code', placeholder: t('mp.joinPh'), 'aria-label': t('mp.joinPh') });
  code.value = pre;
  const need = () => {
    const n = cleanName(name.value);
    if (!n) { showErr(t('mp.errName')); name.focus(); return null; }
    if (!rtcSupported()) { showErr(t('mp.errNoRtc')); return null; }
    store.set('mpName', n);
    showErr('');
    return n;
  };
  const create = h('button', { type: 'button', class: 'btn primary big', onclick: () => { const n = need(); if (n) room.host(n, !local.checked); } }, t('mp.create'));
  const join = h('button', { type: 'button', class: 'btn primary', onclick: async () => {
    const n = need(); if (!n) return;
    try { await room.join(code.value, n, !local.checked); } catch (e) { showErr(errText(e)); }
  } }, t('mp.joinBtn'));
  const el = h('div', { class: 'mp-home' },
    h('h1', null, t('mp.title')), h('p', { class: 'lead' }, t('mp.lead')), h('p', { class: 'notice' }, t('mp.how')), errBox,
    h('section', { class: 'setup-card' }, h('div', { class: 'field' }, h('label', { for: 'mpName' }, t('mp.name')), name),
      h('label', { class: 'set-row', for: 'mpLocal' }, h('span', null, t('mp.local'), h('small', { class: 'sub' }, t('mp.localHelp'))), local)),
    h('div', { class: 'mp-two' },
      h('section', { class: 'setup-card' }, h('h2', null, t('mp.create')), h('p', null, t('mp.createHelp')), create),
      h('section', { class: 'setup-card' }, h('h2', null, t('mp.join')), h('p', null, t('mp.joinHelp')), code, h('div', { class: 'row' }, join))));
  if (room.error) { showErr(t(room.error === 'connect' ? 'mp.errConnect' : 'mp.errCode')); room.error = ''; }
  else showErr('');
  if (hash) name.focus();
  return { el };
}

function hostingScreen() {
  const box = h('div');
  const reply = h('textarea', { rows: 3, class: 'mp-code', placeholder: t('mp.replyPh'), 'aria-label': t('mp.replyPh') });
  const connect = h('button', { type: 'button', class: 'btn primary', onclick: async () => {
    showErr('');
    try { await room.acceptAnswer(reply.value); } catch (e) { showErr(errText(e)); }
  } }, t('mp.connect'));
  const el = h('div', null, h('h1', null, t('mp.roomTitle')), errBox, box);
  let built = false;
  const update = () => {
    if (room.state === 'connecting') { box.replaceChildren(h('p', { class: 'notice', role: 'status' }, t('mp.connecting'))); built = false; return; }
    if (!room.invite) { box.replaceChildren(h('p', { class: 'notice', role: 'status' }, t('mp.invPreparing'))); return; }
    if (built) return;
    built = true;
    const link = new URL('multiplayer.html', location.href).href + '#j=' + room.invite;
    const share = navigator.share ? h('button', { type: 'button', class: 'btn small', onclick: () => navigator.share({ url: link }).catch(() => {}) }, t('mp.share')) : null;
    box.replaceChildren(
      h('section', { class: 'setup-card' }, h('h2', null, t('mp.invTitle')), h('p', null, t('mp.invHelp')),
        roField(t('mp.linkLabel'), link, false), h('div', { class: 'row' }, copyBtn(() => link), share),
        roField(t('mp.codeLabel'), room.invite, true), h('div', { class: 'row' }, copyBtn(() => room.invite))),
      h('section', { class: 'setup-card' }, h('h2', null, t('mp.replyTitle')), h('p', null, t('mp.replyHelp')), reply, h('div', { class: 'row' }, connect)),
      h('div', { class: 'row' }, h('button', { type: 'button', class: 'btn', onclick: () => room.dismiss() }, t('mp.cancel'))));
  };
  update();
  return { el, update };
}

function joiningScreen() {
  const box = h('div');
  const el = h('div', null, h('h1', null, t('mp.roomTitle')), box);
  let built = false;
  const update = () => {
    if (!room.answer) { box.replaceChildren(h('p', { class: 'notice', role: 'status' }, t('mp.invPreparing'))); return; }
    if (built) return;
    built = true;
    box.replaceChildren(
      room.invitedBy ? h('p', { class: 'lead' }, t('mp.invitedBy', { name: room.invitedBy })) : null,
      h('section', { class: 'setup-card' }, h('h2', null, t('mp.ansTitle')),
        h('p', null, room.invitedBy ? t('mp.ansHelp', { name: room.invitedBy }) : t('mp.ansHelpNoName')),
        roField(t('mp.answerLabel'), room.answer, true), h('div', { class: 'row' }, copyBtn(() => room.answer))),
      h('p', { class: 'notice', role: 'status' }, t('mp.waitingHost')),
      h('div', { class: 'row' }, h('button', { type: 'button', class: 'btn', onclick: () => room.dismiss() }, t('mp.cancel'))));
  };
  update();
  return { el, update };
}

function leaveBtn() {
  return h('button', { type: 'button', class: 'btn danger', onclick: () => { if (confirm(t('mp.leaveConfirm'))) room.leave(); } }, t('mp.leave'));
}

function lobbyScreen() {
  const isHost = room.role === 'host';
  const hostName = h('b'), guestName = h('b'), hostTag = h('span', { class: 'badge' }, t('mp.host')), guestTag = h('span', { class: 'badge' });
  const players = h('div', { class: 'mp-players' }, h('div', { class: 'mp-player' }, hostName, hostTag), h('div', { class: 'mp-player' }, guestName, guestTag));
  const tcTiles = TCS.map((tc) => h('button', { type: 'button', class: 'tile', role: 'radio', 'data-tc': tc, onclick: () => room.setCfg({ tc }) }, h('span', null, tcLabel(tc))));
  const sideTiles = SIDES.map((s) => h('button', { type: 'button', class: 'tile', role: 'radio', 'data-side': s, onclick: () => room.setCfg({ side: s }) }, h('span', null, t('mp.side.' + s))));
  const summary = h('p', { class: 'play-desc' });
  const settings = h('section', { class: 'setup-card' }, h('h2', null, t('mp.settings')),
    isHost ? h('div', null, h('h3', null, t('mp.tcTitle')), h('div', { class: 'tile-grid three', role: 'radiogroup', 'aria-label': t('mp.tcTitle') }, tcTiles),
      h('h3', { class: 'mp-h3' }, t('mp.sideTitle')), h('div', { class: 'tile-grid three', role: 'radiogroup', 'aria-label': t('mp.sideTitle') }, sideTiles))
      : h('div', null, summary, h('p', { class: 'sub' }, t('mp.hostChooses'))));
  const status = h('p', { class: 'play-summary', role: 'status', 'aria-live': 'polite' });
  const action = isHost
    ? h('button', { type: 'button', class: 'btn primary big', onclick: () => room.start() }, t('mp.start'))
    : h('button', { type: 'button', class: 'btn primary big', onclick: () => room.setReady(!room.ready) }, t('mp.imReady'));
  const el = h('div', { class: 'mp-lobby' },
    h('h1', null, t('mp.roomTitle')),
    h('div', { class: 'mp-cols' },
      h('div', null, h('section', { class: 'setup-card' }, players), settings, status, action, h('div', { class: 'row' }, leaveBtn())),
      chat.el));
  const update = () => {
    const meH = isHost;
    hostName.textContent = nameOf(meH ? 'me' : 'peer') + (meH ? ' (' + t('mp.you') + ')' : '');
    guestName.textContent = nameOf(meH ? 'peer' : 'me') + (meH ? '' : ' (' + t('mp.you') + ')');
    guestTag.textContent = t(room.ready ? 'mp.ready' : 'mp.notReady');
    guestTag.className = 'badge ' + (room.ready ? 'ok' : '');
    tcTiles.forEach((b) => b.setAttribute('aria-checked', String(b.dataset.tc === room.cfg.tc)));
    sideTiles.forEach((b) => b.setAttribute('aria-checked', String(b.dataset.side === room.cfg.side)));
    summary.textContent = tcLabel(room.cfg.tc) + ' · ' + t('mp.side.' + room.cfg.side);
    if (isHost) {
      action.disabled = !room.ready;
      status.textContent = room.ready ? '' : t('mp.waitReady', { name: nameOf('peer') });
    } else {
      action.textContent = t(room.ready ? 'mp.imNotReady' : 'mp.imReady');
      action.setAttribute('aria-pressed', String(room.ready));
      status.textContent = '';
    }
    chat.update();
  };
  update();
  return { el, update };
}

function gameScreen() {
  const g = room.game;
  const orient = g.myColor === 'w' ? 'white' : 'black';
  const host = h('div', { class: 'ex-board' });
  const nameTop = h('b'), nameBot = h('b'), clockTop = h('span', { class: 'mp-clock' }), clockBot = h('span', { class: 'mp-clock' });
  const bar = (n, c, cls) => h('div', { class: 'mp-bar ' + cls }, n, c);
  const status = h('p', { class: 'status', role: 'status', 'aria-live': 'polite' });
  const banner = h('div', { class: 'feedback', role: 'alert', hidden: true });
  const bannerTxt = h('span'), accept = h('button', { type: 'button', class: 'btn small primary', onclick: () => room.acceptDraw() }, t('mp.accept')), decline = h('button', { type: 'button', class: 'btn small', onclick: () => room.declineDraw() }, t('mp.decline'));
  banner.append(bannerTxt, ' ', accept, ' ', decline);
  const resignB = h('button', { type: 'button', class: 'btn danger', onclick: () => { if (confirm(t('mp.resignConfirm'))) room.resign(); } }, t('mp.resign'));
  const drawB = h('button', { type: 'button', class: 'btn', onclick: () => room.offerDraw() }, t('mp.draw'));
  const flipB = h('button', { type: 'button', class: 'btn', onclick: () => board.flip() }, t('mp.flip'));
  const result = h('section', { class: 'setup-card mp-result', hidden: true, role: 'status', 'aria-live': 'polite' });
  const moves = h('div', { class: 'movelist', 'aria-label': t('mp.moves') });
  const board = new Board(host, {
    fen: START_FEN, mode: 'play', orientation: orient,
    onMove: ({ move }) => room.localMove(move.from + move.to + (move.promotion || '')),
  });
  const hint = h('p', { class: 'sub' }, t('mp.waitingFirst'));
  const el = h('div', { class: 'mp-game' },
    h('div', { class: 'mp-cols game' },
      h('div', { class: 'mp-boardcol' }, bar(nameTop, clockTop, 'top'), host, bar(nameBot, clockBot, 'bot')),
      h('div', { class: 'mp-side' }, status, banner, h('div', { class: 'ex-actions' }, resignB, drawB, flipB), result, hint, h('h2', null, t('mp.moves')), moves, chat.el)));

  const side = (color) => (g.myColor === color ? 'me' : 'peer');
  const renderClocks = () => {
    const bottom = board.orientation === 'white' ? 'w' : 'b', top = bottom === 'w' ? 'b' : 'w';
    nameBot.textContent = nameOf(side(bottom)); nameTop.textContent = nameOf(side(top));
    const show = (el, c) => {
      if (!g.base) { el.textContent = ''; el.hidden = true; return; }
      el.hidden = false;
      const r = room.remaining(c);
      el.textContent = fmtClock(r);
      el.classList.toggle('low', r < 20000 && !g.over);
      el.classList.toggle('run', !g.over && g.since != null && g.chess.turn() === c);
    };
    show(clockBot, bottom); show(clockTop, top);
  };
  const update = () => {
    // apply opponent moves the board has not seen yet
    const hist = g.chess.history({ verbose: true });
    for (let i = board.chess.history().length; i < hist.length; i++) board.playUci(hist[i].from + hist[i].to + (hist[i].promotion || ''));
    board.setMovable(room.myTurn);
    moves.replaceChildren(...hist.flatMap((m, i) => [i % 2 === 0 ? h('b', null, (i / 2 + 1) + '.') : null, h('span', { class: 'mv' + (i % 2 ? ' b' : '') }, m.san)]).filter(Boolean));
    const over = g.over;
    status.textContent = over ? '' : (g.chess.isCheck() ? t('mp.check') + ' ' : '') + (room.myTurn ? t('mp.yourTurn') : t('mp.theirTurn', { name: nameOf('peer') }));
    hint.hidden = !!over || !g.base || hist.length >= 2;
    banner.hidden = g.offer !== 'peer' || !!over;
    bannerTxt.textContent = t('mp.drawOffered', { name: nameOf('peer') });
    resignB.disabled = !!over; flipB.disabled = false;
    drawB.disabled = !!over || g.offer === 'me' || g.offerPly === hist.length;
    drawB.textContent = g.offer === 'me' ? t('mp.drawSent') : t('mp.draw');
    if (over) {
      const title = over.reason === 'disconnect' ? 'abort' : over.winner === 'me' ? 'win' : over.winner === 'peer' ? 'lose' : 'draw';
      result.hidden = false;
      result.replaceChildren(h('h2', null, t('mp.result.' + title)), h('p', null, t('mp.end.' + over.reason)),
        h('div', { class: 'row' }, room.lost ? h('button', { type: 'button', class: 'btn primary', onclick: () => room.dismiss() }, t('mp.back'))
          : h('button', { type: 'button', class: 'btn primary', onclick: () => room.backToLobby() }, t('mp.backToRoom'))));
      if (!result.dataset.done) { result.dataset.done = '1'; (title === 'win' ? sound.good : title === 'lose' ? sound.bad : sound.check)(); }
    }
    renderClocks();
    chat.update();
  };
  const timer = setInterval(renderClocks, 250);
  update();
  return { el, update, destroy: () => { clearInterval(timer); board.destroy(); } };
}

function closedScreen() {
  return { el: h('div', null, h('h1', null, t('mp.closedTitle')), h('p', { class: 'notice' }, t('mp.closedText')),
    h('div', { class: 'row' }, h('button', { type: 'button', class: 'btn primary', onclick: () => room.dismiss() }, t('mp.back')))) };
}

// ---------- controller ----------
let cur = null, curKey = null;
function sync() {
  const s = room.state;
  const key = s === 'game' ? 'game' + room.game.id : s === 'connecting' ? 'hosting' : s;
  if (key !== curKey) {
    if (cur && cur.destroy) cur.destroy();
    const make = { idle: homeScreen, hosting: hostingScreen, joining: joiningScreen, lobby: lobbyScreen, closed: closedScreen }[key] || gameScreen;
    cur = make(); curKey = key;
    main.replaceChildren(cur.el);
    if (key === 'lobby' || key.startsWith('game')) window.scrollTo(0, 0);
  } else if (cur.update) cur.update();
  window.__keepRoom = room.active;
}
room.on(sync);
sync();

window.addEventListener('beforeunload', (e) => { if (room.active && room.state !== 'hosting' && room.state !== 'joining') { e.preventDefault(); e.returnValue = ''; } });
// Back from a page opened over the room: pick up changed settings (theme, board, pieces, language note).
window.addEventListener('embed-closed', () => {
  store.reload(); applyTheme();
  if (store.get().lang && store.get().lang !== lang) chat.el.before(h('p', { class: 'notice' }, t('mp.langNote')));
});
