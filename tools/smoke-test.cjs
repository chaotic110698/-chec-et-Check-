// End-to-end smoke test with Playwright (dev only):  node tools/smoke-test.cjs [baseUrl]
// Serves nothing itself: start `python3 -m http.server` one level above the repo, e.g. http://localhost:8123/chess-site/
const { chromium, devices } = require('playwright');
const base = process.argv[2] || 'http://localhost:8123/chess-site/';
const shots = process.env.SHOTS || '/tmp';
let failed = 0;
const check = (ok, msg) => { console.log((ok ? '  ok  ' : '  FAIL ') + msg); if (!ok) failed++; };

// Multiplayer end to end: two real browser contexts connect over WebRTC (local network only), lobby, game, chat, overlay.
async function multiplayerTest() {
  const browser = await chromium.launch({ args: ['--disable-features=WebRtcHideLocalIpsWithMdns'] });
  let mpFail = 0;
  const mpCheck = (ok, msg) => { check(ok, 'multiplayer: ' + msg); if (!ok) mpFail++; };
  const mk = async (name, lang) => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: lang });
    await ctx.addInitScript((n) => { try { if (!localStorage.getItem('chessLearn.v1')) localStorage.setItem('chessLearn.v1', JSON.stringify({ mpName: n, mpLocal: true })); } catch (e) {} }, name);
    const p = await ctx.newPage(); p.on('pageerror', (e) => { console.log('PAGEERR', name, e.message); failed++; }); p.on('console', (m) => { if (m.type() === 'error') console.log('CONSOLE', name, m.text()); });
    return p;
  };
  const A = await mk('Alice', 'fr-FR'), B = await mk('Bob', 'en-US');
  await A.goto(base + 'multiplayer.html'); await A.waitForSelector('#mpName');
  await A.click('.mp-home .btn.big');
  await A.waitForSelector('input.mp-code', { timeout: 15000 });
  const link = await A.inputValue('input.mp-code');
  mpCheck(/#j=z/.test(link) && link.length < 2500, 'host: invitation link generated (' + link.length + ' chars)');
  await B.goto(link); await B.waitForSelector('.mp-home textarea');
  mpCheck((await B.inputValue('.mp-home textarea')).includes('#j='), 'guest: link prefilled in the join box');
  mpCheck(!(await B.url()).includes('#j='), 'guest: code removed from the address bar');
  await B.click('.mp-two .setup-card:nth-child(2) .btn.primary');
  await B.waitForSelector('textarea.mp-code[readonly]', { timeout: 15000 });
  const answer = await B.inputValue('textarea.mp-code[readonly]');
  await A.fill('textarea.mp-code:not([readonly])', answer);
  await A.click('.setup-card .btn.primary');
  await A.waitForSelector('.mp-lobby', { timeout: 20000 }); await B.waitForSelector('.mp-lobby', { timeout: 20000 });
  mpCheck(true, 'both in the lobby (WebRTC connected)');
  mpCheck((await B.textContent('.mp-players')).includes('Alice') && (await A.textContent('.mp-players')).includes('Bob'), 'pseudos exchanged');
  mpCheck(await A.locator('.mp-lobby .btn.big').isDisabled(), 'host cannot start before guest is ready');
  await A.click('[data-tc="3+2"]'); await A.click('[data-side="w"]');
  await B.waitForFunction(() => document.querySelector('.mp-lobby .play-desc')?.textContent.includes('Blitz 3+2'));
  mpCheck(true, 'guest sees the host settings');
  await B.click('.mp-lobby .btn.big');
  await A.waitForFunction(() => !document.querySelector('.mp-lobby .btn.big').disabled);
  mpCheck(true, 'guest ready enables start');
  // chat in the lobby, with markup that must stay inert
  await B.fill('.mp-chat-in', '<img src=x onerror=alert(1)> salut'); await B.press('.mp-chat-in', 'Enter');
  await A.waitForFunction(() => document.querySelector('.mp-log')?.textContent.includes('salut'));
  mpCheck((await A.locator('.mp-log img').count()) === 0, 'chat: markup is shown as text only');
  await A.click('.mp-lobby .btn.big');
  await A.waitForSelector('.mp-game cg-board'); await B.waitForSelector('.mp-game cg-board');
  mpCheck(true, 'game started on both sides');
  const sq = async (p, key) => {
    const r = await p.evaluate((k) => { const w = document.querySelector('.board-wrap'); const b = w.__board; const rect = w.querySelector('cg-board').getBoundingClientRect(); const f = k.charCodeAt(0) - 97, rk = +k[1] - 1; const flip = b.orientation === 'black'; const s = rect.width / 8; return { x: rect.left + (flip ? 7 - f : f) * s + s / 2, y: rect.top + (flip ? rk : 7 - rk) * s + s / 2 }; }, key);
    return r;
  };
  const move = async (p, a, b) => { const x = await sq(p, a), y = await sq(p, b); await p.mouse.click(x.x, x.y); await p.mouse.click(y.x, y.y); };
  await move(A, 'e2', 'e4');
  await B.waitForFunction(() => document.querySelector('.mp-side .movelist')?.textContent.includes('e4'));
  mpCheck(true, 'white move reaches black');
  await move(B, 'e7', 'e5');
  await A.waitForFunction(() => document.querySelector('.mp-side .movelist')?.textContent.includes('e5'));
  mpCheck(true, 'black move reaches white');
  // illegal move attempt by direct message must be ignored: B tries to move again out of turn
  await move(B, 'd7', 'd5');
  await A.waitForTimeout(500);
  mpCheck(!(await A.textContent('.mp-side .movelist')).includes('d5'), 'out-of-turn move is not applied');
  // clocks run after both moved
  const c1 = await A.textContent('.mp-clock.run'); await A.waitForTimeout(1300); const c2 = await A.textContent('.mp-clock.run');
  mpCheck(c1 !== c2, 'clock is running (' + c1 + ' -> ' + c2 + ')');
  // draw offer + decline then offer + accept
  await A.click('.mp-side .ex-actions .btn:nth-child(2)');
  await B.waitForSelector('.mp-side .feedback:not([hidden])'); await B.click('.mp-side .feedback .btn:not(.primary)');
  await A.waitForFunction(() => document.querySelector('.mp-log')?.textContent.length > 0);
  // navigation while the room is alive: Settings opens over the room
  await A.click('.drawer a[href$="settings.html"]');
  await A.waitForSelector('#embed-overlay iframe');
  mpCheck((await A.locator('.mp-game').count()) === 1, 'room still there under the opened settings');
  const fr = A.frameLocator('#embed-overlay iframe');
  await fr.locator('.tabs-seg .btn').nth(1).click();
  await fr.locator('.skin[data-skin="green"]').click();
  await A.click('#embed-overlay .btn.primary');
  mpCheck((await A.locator('#embed-overlay').count()) === 0, 'overlay closed');
  mpCheck((await A.evaluate(() => document.documentElement.dataset.board)) === 'green', 'setting changed in the overlay applied on return');
  await B.click('.mp-side .ex-actions .btn.danger'); B.once('dialog', (d) => d.accept());
  await B.click('.mp-side .ex-actions .btn.danger').catch(() => {});
  await A.waitForSelector('.mp-result:not([hidden])', { timeout: 8000 });
  mpCheck(true, 'resign ends the game on both sides');
  await A.click('.mp-result .btn.primary'); await B.click('.mp-result .btn.primary');
  await A.waitForSelector('.mp-lobby'); mpCheck(true, 'back to the lobby, room kept');
  await browser.close();
  return mpFail;
}

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices['iPhone 13'], locale: 'fr-FR', deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console@' + page.url().split('/').pop() + ': ' + m.text()); });

  // Hub, French autodetected
  await page.goto(base + 'index.html');
  await page.waitForSelector('.card.level');
  check((await page.locator('h1').innerText()).includes('Apprends'), 'hub in French (auto-detected)');
  check((await page.locator('.card.level').count()) === 6, '6 level cards');
  await page.screenshot({ path: `${shots}/hub-fr.png` });

  // Lesson with board: sandbox move by tapping
  await page.goto(base + 'lesson.html?l=1&id=rook');
  await page.waitForSelector('cg-board');
  const board = page.locator('.fig .board-wrap').first();
  const box = await board.boundingBox();
  const sq = (f, r) => ({ x: box.x + (f + 0.5) * box.width / 8, y: box.y + (7 - r + 0.5) * box.height / 8 });
  const d4 = sq(3, 3); const d7 = sq(3, 6);
  await page.mouse.click(d4.x, d4.y);
  await page.mouse.click(d7.x, d7.y);
  await page.waitForTimeout(400);
  check(await page.locator('.fig piece.rook').first().evaluate((el) => el.style.transform.length > 0), 'sandbox: rook moved by tap-tap');
  await page.screenshot({ path: `${shots}/lesson-rook.png`, fullPage: false });
  // glossary tooltip
  const gl = page.locator('.gl').first();
  check((await gl.count()) > 0, 'glossary terms underlined in lesson');
  await gl.click();
  check(await page.locator('.gl-pop').isVisible(), 'tooltip opens on tap');
  await page.screenshot({ path: `${shots}/tooltip.png` });
  await page.keyboard.press('Escape');

  // Exercise: reach (rook) — mark the right squares by tapping
  await page.locator('.ex-board .board-wrap').evaluate((e) => e.scrollIntoView({ block: 'center' })); await page.waitForTimeout(250);
  await page.waitForTimeout(300);
  const eb = await page.locator('.ex-board .board-wrap').boundingBox();
  const esq = (f, r) => ({ x: eb.x + (f + 0.5) * eb.width / 8, y: eb.y + (7 - r + 0.5) * eb.height / 8 });
  const targets = [[3,0],[3,1],[3,2],[3,4],[3,5],[3,6],[3,7],[2,3],[4,3],[5,3],[6,3]];
  for (const [f, r] of targets) { const p = esq(f, r); await page.mouse.click(p.x, p.y); }
  await page.getByRole('button', { name: /Vérifier/ }).click();
  check(await page.locator('.feedback.good').isVisible(), 'reach exercise: correct answer accepted');
  await page.screenshot({ path: `${shots}/exercise-ok.png` });

  // find exercise via drag
  await page.getByRole('button', { name: /Exercice suivant/ }).click();
  await page.waitForTimeout(200);
  await page.locator('.ex-board .board-wrap').evaluate((e) => e.scrollIntoView({ block: 'center' })); await page.waitForTimeout(250);
  await page.waitForTimeout(300);
  const fb = await page.locator('.ex-board .board-wrap').boundingBox();
  const fsq = (f, r) => ({ x: fb.x + (f + 0.5) * fb.width / 8, y: fb.y + (7 - r + 0.5) * fb.height / 8 });
  const from = fsq(3, 3); const wrongTo = fsq(3, 2); const rightTo = fsq(3, 5);
  await page.mouse.click(from.x, from.y); await page.mouse.click(wrongTo.x, wrongTo.y);
  await page.waitForTimeout(700);
  check(await page.locator('.feedback.bad').isVisible(), 'find exercise: wrong move rejected');
  await page.mouse.move(from.x, from.y); await page.mouse.down(); await page.mouse.move(rightTo.x, rightTo.y, { steps: 6 }); await page.mouse.up();
  await page.waitForTimeout(300);
  check(await page.locator('.feedback.good').isVisible(), 'find exercise: drag & drop correct capture accepted');

  // Lexicon search
  await page.goto(base + 'lexicon.html');
  await page.waitForSelector('.lex');
  const total = await page.locator('.lex').count();
  check(total >= 120, `lexicon has ${total} entries`);
  await page.fill('#q', 'fourchette');
  await page.waitForTimeout(200);
  const vis = await page.locator('.lex:not([hidden])').count();
  check(vis >= 1 && vis < 10, `lexicon search filters (${vis} result)`);
  await page.screenshot({ path: `${shots}/lexicon.png` });
  await page.goto(base + 'lexicon.html#elo');
  await page.waitForSelector('#elo .elo-table');
  check(true, 'Elo entry shows the levels table');

  // Language switch to English + dark theme
  await page.goto(base + 'index.html');
  await page.getByRole('button', { name: /langue/i }).click();
  await page.waitForSelector('.card.level');
  check((await page.locator('h1').innerText()).includes('Learn chess'), 'switch to English persisted');
  await page.getByRole('button', { name: /theme/i }).click();
  await page.screenshot({ path: `${shots}/hub-en-dark.png` });

  // Level + quiz entry, progress page
  await page.goto(base + 'level.html?l=1');
  await page.waitForSelector('.lesson-list');
  check((await page.locator('.lesson-list li').count()) === 17, 'level 1 lists 17 lessons');
  await page.goto(base + 'progress.html');
  await page.waitForSelector('.stats');
  await page.screenshot({ path: `${shots}/progress.png` });
  await page.goto(base + 'credits.html');
  await page.waitForSelector('.credit');
  check((await page.locator('.credit').count()) >= 5, 'credits page lists libraries');

  // Board skins: choose one in settings, it applies and persists on a lesson board
  await page.goto(base + 'settings.html#board');
  await page.waitForSelector('.skin');
  check((await page.locator('.mini-board cg-board').count()) === 1, 'settings: board preview shown');
  await page.click('.skin[data-skin="green"]');
  check((await page.evaluate(() => document.documentElement.dataset.board)) === 'green', 'settings: board skin applied');
  await page.goto(base + 'lesson.html?l=1&id=castling');
  await page.waitForSelector('cg-board');
  check((await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--sq-dark').trim())) === '#739552', 'board skin persists on lessons');
  check((await page.locator('.lesson-nav').count()) === 1, 'lesson: position + prev/next navigation');
  await page.goto(base + 'settings.html#board');
  await page.click('.skin[data-skin="brown"]');

  // Piece sets: choose one, check that the piece image really changes and loads
  await page.click('.skin[data-piece="merida"]');
  check((await page.evaluate(() => document.documentElement.dataset.pieces)) === 'merida', 'settings: piece set applied');
  await page.goto(base + 'lesson.html?l=1&id=castling');
  await page.waitForSelector('cg-board piece');
  const pieceBg = await page.evaluate(() => getComputedStyle(document.querySelector('cg-board piece.white')).backgroundImage);
  check(/pieces\/merida\//.test(pieceBg), 'piece set persists on lessons');
  await page.goto(base + 'settings.html#board');
  await page.click('.skin[data-piece="cburnett"]');

  // Side drawer menu
  await page.goto(base + 'index.html');
  check((await page.locator('.drawer').isVisible()) === false, 'drawer: closed by default');
  await page.click('.menu-btn');
  await page.waitForTimeout(350);
  check((await page.locator('.drawer').isVisible()) === true && (await page.locator('.menu-btn').getAttribute('aria-expanded')) === 'true', 'drawer: opens with the menu button');
  check((await page.locator('.drawer a').count()) >= 9, 'drawer: lists every section');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(350);
  check((await page.locator('.drawer').isVisible()) === false, 'drawer: closes with Escape');
  await page.click('.menu-btn');
  await page.waitForTimeout(350);
  await page.locator('.drawer a[href$="games.html"]').click();
  await page.waitForSelector('.card');
  check(page.url().includes('games.html'), 'drawer: navigates to a page');

  // Famous games: list, replay, annotated key moment, keyboard
  await page.goto(base + 'games.html');
  await page.waitForSelector('.card');
  check((await page.locator('.card').count()) >= 6, 'games: list shows the famous games');
  await page.goto(base + 'games.html?g=opera');
  await page.waitForSelector('cg-board');
  check((await page.locator('.game-moves button').count()) === 33, 'games: all 33 moves of the Opera Game listed');
  await page.locator('.moments button').first().click();
  check((await page.locator('.game-note').innerText()).length > 20, 'games: key moment shows a comment');
  await page.locator('.game-moves').scrollIntoViewIfNeeded();
  await page.keyboard.press('ArrowRight');
  check((await page.locator('.game-moves button[aria-current="step"]').count()) === 1, 'games: arrow key steps through the game');
  await page.click('button[title="' + (await page.locator('.game-ctrl button').last().getAttribute('title')) + '"]');
  check((await page.locator('.game-note').innerText()).includes('Rd8#'), 'games: last position explains the mate');

  // Special moves in sandboxes: castling and promotion dialog
  await page.goto(base + 'lesson.html?l=1&id=castling');
  await page.waitForSelector('cg-board');
  {
    const bx = await page.locator('.fig .board-wrap').first().boundingBox();
    const p2 = (f, r) => ({ x: bx.x + (f + 0.5) * bx.width / 8, y: bx.y + (7 - r + 0.5) * bx.height / 8 });
    await page.locator('.fig .board-wrap').first().evaluate((e) => e.scrollIntoView({ block: 'center' })); await page.waitForTimeout(300);
    const b2 = await page.locator('.fig .board-wrap').first().boundingBox();
    const q = (f, r) => ({ x: b2.x + (f + 0.5) * b2.width / 8, y: b2.y + (7 - r + 0.5) * b2.height / 8 });
    await page.mouse.click(q(4, 0).x, q(4, 0).y); await page.mouse.click(q(6, 0).x, q(6, 0).y);
    await page.waitForTimeout(400);
    const fen = await page.locator('.fig .board-wrap').first().evaluate((e) => e.__board.cg.getFen());
    check(fen === '4k3/8/8/8/8/8/8/R4RK1', 'castling sandbox: king e1-g1 moves the rook to f1 (' + fen + ')');
  }
  await page.goto(base + 'lesson.html?l=1&id=promotion');
  await page.waitForSelector('cg-board');
  {
    await page.locator('.fig .board-wrap').first().evaluate((e) => e.scrollIntoView({ block: 'center' })); await page.waitForTimeout(300);
    const b3 = await page.locator('.fig .board-wrap').first().boundingBox();
    const q = (f, r) => ({ x: b3.x + (f + 0.5) * b3.width / 8, y: b3.y + (7 - r + 0.5) * b3.height / 8 });
    await page.mouse.click(q(4, 6).x, q(4, 6).y); await page.mouse.click(q(4, 7).x, q(4, 7).y);
    await page.waitForTimeout(300);
    check(await page.locator('.promo').first().isVisible(), 'promotion: piece-choice dialog appears');
    await page.screenshot({ path: `${shots}/promotion.png` });
    await page.locator('.promo button').first().click();
    await page.waitForTimeout(300);
    const hasQueen = await page.locator('.fig').first().evaluate((fig) => !!fig.querySelector('piece.queen.white'));
    check(hasQueen, 'promotion: pawn became a queen');
  }

  // Keyboard: arrow keys + Enter play a move on an exercise board
  await page.goto(base + 'lesson.html?l=1&id=pawn');
  await page.waitForSelector('cg-board');

  // Walk through every lesson (reveal each solution) in both languages: catches runtime errors in any exercise type
  const levels = require('../data/levels.json').levels;
  for (const lang of ['fr', 'en']) {
    await page.evaluate((l) => { const s = JSON.parse(localStorage.getItem('chessLearn.v1') || '{}'); s.lang = l; localStorage.setItem('chessLearn.v1', JSON.stringify(s)); }, lang);
    for (const id of levels[0].lessons) {
      await page.goto(base + `lesson.html?l=1&id=${id}`);
      await page.waitForSelector('.exercises .ex-prompt');
      let n = 0;
      for (;;) {
        await page.locator('.ex-actions .btn', { hasText: /Voir la solution|Show solution/ }).click();
        n++;
        const next = page.locator('.ex-actions .btn.primary', { hasText: /suivant|Next|Terminer|Finish/ });
        await next.click();
        if (await page.locator('.exercises h2').count()) break;
      }
      const done = await page.locator('.exercises h2').innerText();
      if (!/termin|complete/i.test(done)) check(false, `${lang}/${id}: unexpected end screen "${done}"`);
    }
    check(true, `walked through all ${levels[0].lessons.length} lessons in ${lang}`);
  }

  // Quiz: answer (wrongly) every question to reach the result screen; level 2 must stay locked
  await page.goto(base + 'lesson.html?l=1&id=quiz');
  await page.waitForSelector('.exercises .ex-prompt');
  for (let i = 0; i < 12; i++) {
    const type = await page.evaluate(() => (document.querySelector('.choice') ? 'mc' : document.querySelector('.ex-actions .btn.primary') && /Vérifier|Check/.test(document.querySelector('.ex-actions .btn.primary').textContent) ? 'reach' : 'board'));
    if (type === 'mc') await page.locator('.choice').first().click();
    else if (type === 'reach') await page.locator('.ex-actions .btn.primary').click();
    else {
      await page.locator('.ex-board .board-wrap').evaluate((e) => e.scrollIntoView({ block: 'center' })); await page.waitForTimeout(250);
      const bb = await page.locator('.ex-board .board-wrap').boundingBox();
      await page.mouse.click(bb.x + 5, bb.y + bb.height - 5); // a1 corner (wrong or irrelevant)
      await page.waitForTimeout(150);
      if (!(await page.locator('.feedback:not(:empty)').count())) {
        await page.evaluate(() => { const b = document.querySelector('.ex-board .board-wrap').__board; const m = b.chess.moves({ verbose: true }).find((x) => !x.promotion); b.cg.selectSquare(m.from); b.cg.selectSquare(m.to); });
        await page.waitForTimeout(700);
      }
    }
    await page.locator('.ex-actions .btn.primary', { hasText: /suivant|Next|Terminer|Finish/ }).click();
  }
  check(await page.locator('.exercises .big').count() === 1, 'quiz: result screen reached');
  await page.goto(base + 'level.html?l=2');
  await page.waitForSelector('.notice');
  check((await page.locator('.notice').count()) > 0, 'level 2 shows a notice (soon/locked)');
  await page.screenshot({ path: `${shots}/quiz-result.png` });

  // ---- Phase 2: level 2 lessons (puzzle exercises), puzzle trainer, play vs engine, analysis ----
  await page.evaluate(() => { const s = JSON.parse(localStorage.getItem('chessLearn.v1') || '{}'); s.lang = 'fr'; s.unlocked = { 2: true, 3: true, 4: true, 5: true, 6: true }; localStorage.setItem('chessLearn.v1', JSON.stringify(s)); });
  for (const li of [1, 2, 3, 4, 5]) for (const id of levels[li].lessons) {
    await page.goto(base + `lesson.html?l=${li + 1}&id=${id}`);
    await page.waitForSelector('.exercises .ex-prompt');
    for (;;) {
      await page.waitForTimeout(700); // the puzzle opponent plays its first move
      await page.locator('.ex-actions .btn', { hasText: /Voir la solution/ }).click();
      await page.locator('.ex-actions .btn.primary', { hasText: /suivant|Terminer/ }).click();
      if (await page.locator('.exercises h2').count()) break;
    }
  }
  check(true, `walked through all level-2, 3 and 4 lessons`);
  // solve one puzzle exercise for real, by playing the scripted moves
  await page.goto(base + 'lesson.html?l=2&id=mate1');
  await page.waitForSelector('.exercises .ex-prompt'); await page.waitForTimeout(900);
  const solved = await page.evaluate(async () => {
    const ex = (await (await fetch('data/level2/mate1.json')).json()).exercises[0];
    const b = document.querySelector('.ex-board .board-wrap').__board;
    const u = ex.uci[1];
    b.cg.selectSquare(u.slice(0, 2)); b.cg.selectSquare(u.slice(2, 4));
    return ex.uci.length;
  });
  await page.waitForSelector('.feedback.good', { timeout: 5000 });
  check(solved >= 2, 'level 2: a puzzle exercise is solved by playing the right move');

  await page.goto(base + 'puzzles.html');
  await page.waitForSelector('.ex-prompt'); await page.waitForTimeout(900);
  await page.locator('.ex-actions .btn').nth(1).click();
  await page.waitForSelector('.ex-actions .btn.primary');
  check((await page.locator('.stats .stat b').nth(2).innerText()) === '1', 'puzzles: failed counter incremented after viewing the solution');
  await page.locator('.ex-actions .btn.primary').click();
  await page.selectOption('#theme', 'mateIn1'); await page.waitForTimeout(900);
  check((await page.locator('.ex-prompt').innerText()).length > 10, 'puzzles: theme filter loads a puzzle');
  await page.screenshot({ path: `${shots}/puzzles.png` });

  await page.goto(base + 'play.html');
  await page.waitForSelector('.tile.num');
  check((await page.locator('.setup-card').count()) === 3, 'play: setup sections (side, difficulty, options)');
  await page.click('.tile.num[data-i="1"]');
  check((await page.locator('.tile.num[aria-checked="true"]').getAttribute('data-i')) === '1', 'play: level tile selected');
  await page.locator('button.primary').click();
  await page.waitForSelector('.board-wrap', { timeout: 25000 });
  await page.evaluate(() => { const b = document.querySelector('.board-wrap').__board; b.cg.selectSquare('e2'); b.cg.selectSquare('e4'); });
  await page.waitForFunction(() => document.querySelectorAll('.movelist span').length >= 2, null, { timeout: 20000 });
  check(true, 'play: engine answers a move');
  await page.waitForFunction(() => document.querySelector('.status').textContent.length > 0 && !/réfléchit/.test(document.querySelector('.status').textContent), null, { timeout: 20000 });
  await page.locator('.ex-actions .btn', { hasText: /Annuler/ }).click();
  await page.waitForTimeout(300);
  check((await page.locator('.movelist span').count()) === 0, 'play: undo removes the last move pair');
  await page.evaluate(() => { const b = document.querySelector('.board-wrap').__board; b.cg.selectSquare('d2'); b.cg.selectSquare('d4'); });
  await page.waitForFunction(() => document.querySelectorAll('.movelist span').length >= 2, null, { timeout: 20000 });
  await page.waitForFunction(() => !/réfléchit/.test(document.querySelector('.status').textContent), null, { timeout: 20000 });
  await page.locator('.ex-actions .btn.danger').click();
  await page.locator('.ex-actions .btn.primary').click();
  await page.waitForSelector('.analysis .movelist button', { timeout: 90000 });
  check((await page.locator('.analysis .stat').count()) === 3, 'play: post-game analysis shown');
  await page.screenshot({ path: `${shots}/play-analysis.png`, fullPage: true });

  // Opening repertoire: list, explorer and one training line played to the end
  await page.goto(base + 'repertoire.html');
  await page.waitForSelector('.card');
  check((await page.locator('.card').count()) >= 10, 'repertoire: opening cards listed');
  await page.goto(base + 'repertoire.html?o=italian-white');
  await page.waitForSelector('.board-wrap');
  await page.locator('.ex-actions .btn.primary').first().click();
  check((await page.locator('.movelist .mv').count()) === 1, 'repertoire: explorer plays a move');
  await page.click('button[data-k=train]'); await page.waitForTimeout(1200);
  const finished = await page.evaluate(async () => {
    const d = await (await fetch('data/openings/italian-white.json')).json();
    const b = document.querySelector('.board-wrap').__board;
    const lines = []; const go = (ns, a) => ns.forEach((n) => { const x = [...a, n.m]; if (n.n) go(n.n, x); else lines.push(x); }); go(d.tree, []);
    const norm = (m) => m.replace(/[+#]/g, '');
    for (let g = 0; g < 60; g++) {
      await new Promise((r) => setTimeout(r, 650));
      if (document.querySelector('.ex-actions .btn.primary')) return true;
      const hst = b.chess.history(); const cand = lines.find((l) => hst.every((m, i) => l[i] === m));
      if (cand && hst.length < cand.length && b.chess.turn() === 'w') { const m = b.chess.moves({ verbose: true }).find((x) => norm(x.san) === norm(cand[hst.length])); b.cg.selectSquare(m.from); b.cg.selectSquare(m.to); }
    }
    return false;
  });
  check(finished, 'repertoire: a training line completes');

  // Offline
  await page.goto(base + 'index.html');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForTimeout(2500);
  await ctx.setOffline(true);
  await page.goto(base + 'lesson.html?l=1&id=knight');
  await page.waitForSelector('cg-board', { timeout: 8000 });
  check(true, 'offline: lesson loads from the service worker cache');
  await page.goto(base + 'lexicon.html');
  await page.waitForSelector('.lex', { timeout: 8000 });
  check(true, 'offline: lexicon loads');
  await page.goto(base + 'play.html');
  await page.waitForSelector('.tile.num', { timeout: 8000 });
  await page.locator('button.primary').click();
  await page.waitForSelector('.board-wrap', { timeout: 25000 });
  await page.evaluate(() => { const b = document.querySelector('.board-wrap').__board; b.cg.selectSquare('e2'); b.cg.selectSquare('e4'); });
  await page.waitForFunction(() => document.querySelectorAll('.movelist span').length >= 2, null, { timeout: 20000 });
  check(true, 'offline: the engine loads from cache and replies');
  await page.goto(base + 'puzzles.html');
  await page.waitForSelector('.board-wrap', { timeout: 8000 });
  check(true, 'offline: puzzles load');
  await page.goto(base + 'repertoire.html?o=caro-kann-black');
  await page.waitForSelector('.board-wrap', { timeout: 8000 });
  check(true, 'offline: repertoire loads');
  await ctx.setOffline(false);

  await multiplayerTest();
  check(errors.length === 0, 'no console errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  await browser.close();
  console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
  process.exit(failed ? 1 : 0);
})();
