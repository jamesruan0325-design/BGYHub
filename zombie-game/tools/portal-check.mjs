// The page for Y8 (tools/build.mjs --portal y8) tried in a browser with Y8's own script and made-up advertisements:
// whatever the site does, the run that was asked for begins once, never under an advertisement, with its sound.
//
//   node tools/build.mjs --out <dir> --portal y8 --y8-app app1 --y8-game game1 --hooks
//   node tools/portal-check.mjs --root <dir> [--sdk <file>] [--only <part of a name>] [--shots <dir>]
//
//   --sdk   a copy of https://cdn.y8.com/minimal-sdk/2-0/y8.min.js; without it the script is fetched from Y8
//
// Only what stands behind Y8's script is made up: the answer about the game's advertisements (video_ad_settings) and
// the two scripts of Google's that Y8's may use (gpt.js, adsbygoogle.js). The page is laid out as on Y8: the game in a
// frame on one address of theirs, in a page on another. Nothing is sent to Y8 or to Google.
// A page built without --hooks, which is the one that is uploaded, is only looked at from outside: it has nothing the
// other checks could ask. Prints a line for every check and exits with 1 when one failed. Run it alone: it waits for the
// page by the clock, and beside other work that fills the machine some of its checks fail for want of time.
import fs from 'node:fs';
import path from 'node:path';
import { openPage, realErrors, screenshot } from './lib/browser.mjs';

const args = Object.fromEntries(process.argv.slice(2).join('\n').split('--').filter(Boolean).map((a) => a.trim().split('\n')));
if (!args.root) { console.error('usage: node tools/portal-check.mjs --root <built page> [--sdk <file>] [--only <name>] [--shots <dir>]'); process.exit(2); }
const SDK = 'https://cdn.y8.com/minimal-sdk/2-0/y8.min.js';
const sdk = args.sdk ? fs.readFileSync(args.sdk, 'utf8') : await (await fetch(SDK)).text();
const GAME = 'https://storage.y8.com/night/';
const SITE = 'https://www.y8.com/games/night';
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8' };
const HOOKS = /window\.__game\s*=/.test(fs.readFileSync(path.join(args.root, 'dist/game.js'), 'utf8'));

// ---- what stands behind Y8's script -------------------------------------------------------------

/** In the game's page before any script: how the next advertisements go, and what was seen of the page meanwhile. */
function stage({ plan, hides, hurry, gap }) {
  // The three minutes after which an advertisement is no longer waited for, in three seconds.
  const later = window.setTimeout;
  if (hurry) window.setTimeout = (fn, ms, ...rest) => later(fn, ms === 180000 ? 3000 : ms, ...rest);
  window.__ads = { plan: [...plan], asked: [], up: false, open(close) {
    // A cover of the advertiser's with a frame in it that takes the focus, as theirs do.
    const el = document.createElement('div');
    el.id = 'made-up-ad';
    el.style.cssText = 'position:fixed;inset:0;z-index:2147483647;background:#123;display:grid;place-items:center';
    const frame = document.createElement('iframe');
    frame.srcdoc = '<body style="color:#fff;font:20px sans-serif">advertisement <button id="inside">x</button></body>';
    const button = document.createElement('button');
    button.id = 'made-up-close';
    button.textContent = 'close';
    button.style.cssText = 'font-size:30px';
    // One that is closed goes, or is only hidden, with the focus still in its frame.
    const shut = () => { if (hides) el.style.visibility = 'hidden'; else el.remove(); this.up = false; if (gap) later(close, gap); else close(); };
    button.onclick = shut;
    el.append(frame, button);
    document.body.append(el);
    frame.onload = () => { frame.contentWindow.focus(); frame.contentDocument.querySelector('#inside').onclick = shut; };
    this.up = true;
  } };
  const own = Element.prototype.requestPointerLock;
  window.__locks = [];
  Element.prototype.requestPointerLock = function requestPointerLock(...rest) {
    window.__locks.push(navigator.userActivation.isActive);
    return own.apply(this, rest);
  };
}

/** gpt.js, as far as Y8's script uses it. */
function gpt() {
  const heard = {};
  const say = (type, event) => (heard[type] || []).slice().forEach((fn) => fn(event));
  const pubads = { setPrivacySettings() {}, addEventListener: (t, fn) => { (heard[t] = heard[t] || []).push(fn); }, removeEventListener: (t, fn) => { heard[t] = (heard[t] || []).filter((x) => x !== fn); } };
  const queue = window.googletag.cmd;
  Object.assign(window.googletag, {
    enums: { OutOfPageFormat: { REWARDED: 1, GAME_MANUAL_INTERSTITIAL: 2 } },
    pubads: () => pubads, enableServices() {}, destroySlots() {},
    defineOutOfPageSlot: () => ({ addService() {}, setConfig() {} }),
    display(slot) {
      const ads = window.__ads;
      const [how, ms = 300] = ads.plan.length > 1 ? ads.plan.shift() : ads.plan[0];
      ads.asked.push(how);
      if (how === 'silent') return;
      setTimeout(() => { if (ads.soon) ads.soon(); }, ms - 600);
      setTimeout(() => {
        if (how === 'empty') { say('slotRenderEnded', { slot, isEmpty: true }); return; }
        say('slotRenderEnded', { slot, isEmpty: false });
        say('gameManualInterstitialSlotReady', { slot, makeGameManualInterstitialVisible: () => ads.open(() => say('gameManualInterstitialSlotClosed', { slot })) });
      }, ms);
    },
    cmd: { push: (fn) => fn() },
  });
  queue.forEach((fn) => fn());
}

/** adsbygoogle.js, as far as Y8's script uses it. */
function adsense() {
  const queue = window.adsbygoogle;
  const take = (o) => {
    if (o.onReady) { setTimeout(o.onReady, 50); return; }
    if (!o.type) return;
    const ads = window.__ads;
    const [how, ms = 300] = ads.plan.length > 1 ? ads.plan.shift() : ads.plan[0];
    ads.asked.push(how);
    if (how === 'silent') return;
    setTimeout(() => {
      if (how === 'empty') { o.adBreakDone({ breakType: o.type, breakStatus: 'noAdPreloaded' }); return; }
      o.beforeAd();
      ads.open(() => { o.afterAd(); o.adBreakDone({ breakType: o.type, breakStatus: 'viewed' }); });
    }, ms);
  };
  const all = Array.from(queue);
  window.adsbygoogle = { push: take };
  all.forEach(take);
}

// ---- a page -------------------------------------------------------------------------------------

async function open({ plan = [['shown']], provider = 'gam', draft = false, blocked = [], mobile = false, ids = true, lang = 'en', timing = 180, framed = true, hides = false, hurry = false, gap = 0 }) {
  const session = await openPage('about:blank', { mobile, lang, init: [[stage, { plan, hides, hurry, gap }]], width: 1280, height: 720 });
  const { page, context } = session;
  const sent = [];
  const hosts = new Set();
  await context.route('**/*', async (route) => {
    const url = route.request().url();
    hosts.add(new URL(url).hostname);
    const js = (fn) => route.fulfill({ contentType: TYPES['.js'], body: `(${fn})()` });
    const json = (value) => route.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, body: JSON.stringify(value) });
    if (blocked.some((part) => url.includes(part))) return route.abort();
    if (url.startsWith(GAME)) {
      const file = path.join(args.root, new URL(url).pathname.slice('/night/'.length) || 'index.html');
      let body = fs.readFileSync(file);
      if (!ids && path.extname(file) === '.html') body = body.toString().replace(/"(appId|gameId)":"[^"]*"/g, '"$1":""');
      return route.fulfill({ contentType: TYPES[path.extname(file)], body });
    }
    if (url === SITE) {
      return route.fulfill({ contentType: TYPES['.html'], body: `<!doctype html><body style="margin:0"><button id="around" style="height:40px">around the game</button> <input id="note" style="height:34px;box-sizing:border-box">
<iframe id="g" src="${GAME}index.html" style="border:0;display:block;width:100vw;height:calc(100vh - 40px)" allow="autoplay; fullscreen; pointer-lock"></iframe>
<div style="height:3000px">what else the page has</div>
<script>addEventListener('message', (e) => { if (e.data && e.data.type === 'waitForCMP:request') e.source.postMessage({ type: 'waitForCMP:response', callId: e.data.callId, value: false }, '*'); });</script>` });
    }
    if (url === SDK) return route.fulfill({ contentType: TYPES['.js'], body: sdk });
    if (url.includes('/video_ad_settings')) {
      sent.push(url);
      return json({ ad_provider: provider === 'gam' ? 'ad_gam' : 'ad_afp', test_ads: draft, ad_timing: timing, ...(provider === 'gam' ? { gam_ad_units: { in_game: '/1/in', reward: '/1/re' } } : { afp_client: 'ca-pub-1' }) });
    }
    if (url.includes('/gpt.js')) return js(gpt);
    if (url.includes('/adsbygoogle.js')) return js(adsense);
    return json({});
  });
  await page.goto(framed ? SITE : `${GAME}index.html`);
  const game = framed ? page.frames().find((f) => f.url().startsWith(GAME)) : page.mainFrame();
  await game.waitForFunction((hooks) => (window.__game || !hooks) && document.querySelector('#btn-start') && document.querySelector('#btn-start').offsetParent !== null, HOOKS, { timeout: 40000 });
  await page.waitForTimeout(1500);      // the menu arms its buttons, and the advertisements get ready
  const see = () => game.evaluate(() => ({
    mode: window.__game.ctx.state.mode, game: window.__game.ctx.game, silent: window.__game.ctx.audio.silent, time: window.__game.ctx.state.time,
    up: window.__ads.up, asked: window.__ads.asked.slice(), locks: window.__locks.slice(), locked: !!document.pointerLockElement,
    focus: document.hasFocus(), dying: window.__game.ctx.state.dying, pos: window.__game.snapshot().pos, cover: getComputedStyle(document.querySelector('#portal-cover')).display !== 'none', word: document.querySelector('#portal-cover p').textContent,
    offer: document.querySelector('#portal-cover button').offsetParent !== null ? document.querySelector('#portal-cover button').textContent : '',
    panel: !!document.querySelector('[role=dialog][aria-label="No ad available"]'), starts: window.__starts, inert: document.querySelector('#app').inert,
  }));
  if (HOOKS) await game.evaluate(() => { window.__starts = 0; window.__game.ctx.events.on('game:start', () => { window.__starts += 1; }); });
  const until = (what, ms = 15000) => game.waitForFunction(what, null, { timeout: ms, polling: 50 }).then(() => true, () => false);
  const press = (selector) => (mobile ? game.tap(selector) : game.click(selector));
  const around = () => (mobile ? page.tap('#around') : page.click('#around'));
  const scrolled = () => page.evaluate(() => window.scrollY);
  /** The close button that is inside the advertisement's frame: what takes the focus there. */
  const closeInside = async () => {
    const frame = page.frames().find((f) => f.url() === 'about:srcdoc');
    if (mobile) await frame.tap('#inside'); else await frame.click('#inside');
  };
  return { ...session, game, see, until, press, around, scrolled, closeInside, sent, hosts };
}
const PLAYING = () => window.__game.ctx.state.mode === 'playing';
const UP = () => window.__ads.up;
const PANEL = '[role=dialog][aria-label="No ad available"]';
const PANEL_UP = () => !!document.querySelector('[role=dialog][aria-label="No ad available"]');
const OFFER = () => document.querySelector('#portal-cover button').offsetParent !== null;

// ---- the checks ----------------------------------------------------------------------------------

const CASES = {
  async 'shown, mouse'(ok, { provider = 'gam' } = {}) {
    const s = await open({ provider });
    await s.press('#btn-start');
    ok('the run waits', (await s.see()).mode === 'menu');
    ok('it appears', await s.until(UP));
    await s.page.waitForTimeout(1200);
    let v = await s.see();
    ok('no sound and no run under it', v.silent && v.mode === 'menu' && v.starts === 0, v);
    await s.page.keyboard.press('Enter'); await s.page.keyboard.press('Space');
    ok('no key begins one', (await s.see()).starts === 0);
    await s.press('#made-up-close');
    ok('a press is asked for when it has closed', await s.until(OFFER));
    v = await s.see();
    ok('the button has its word and the sound is back', v.offer === 'Play' && !v.silent && v.starts === 0, v);
    await shot(s, `offer-${provider}`);
    await s.press('#portal-cover button');
    ok('the run begins', await s.until(PLAYING));
    await s.page.waitForTimeout(700);
    v = await s.see();
    ok('once, with the mouse caught on a fresh press and nothing over it', v.starts === 1 && v.locks.length === 1 && v.locks[0] === true && v.locked && !v.cover && !v.inert && !v.silent && v.time > 0, v);
    // The run is lost: the next one is asked for at once after the last advertisement.
    await s.game.evaluate(() => { window.__game.gameOver(); });
    await s.until(() => window.__game.ctx.state.mode === 'gameover' && document.querySelector('#btn-again').offsetParent !== null);
    await s.page.waitForTimeout(1500);
    await s.press('#btn-again');
    ok('the next run so soon has none before it', await s.until(PLAYING, 4000));
    v = await s.see();
    ok('and was begun once', v.starts === 2 && v.asked.length === 1 && !v.cover, v);
    return s;
  },
  'shown, mouse, AdSense': (ok) => CASES['shown, mouse'](ok, { provider: 'afp' }),
  async 'shown, phone, first chapter'(ok) {
    const s = await open({ mobile: true, timing: 0 });
    await s.press('#btn-campaign');
    ok('it appears', await s.until(UP));
    ok('silent', (await s.see()).silent);
    await s.press('#made-up-close');
    ok('the run begins by itself', await s.until(PLAYING));
    await s.page.touchscreen.tap(500, 200);
    await s.page.waitForTimeout(600);
    let v = await s.see();
    ok('the chapter, once, with its sound', v.game === 'campaign' && v.starts === 1 && !v.silent && !v.cover, v);
    await s.game.evaluate(() => { window.__game.pause(); });
    await s.page.waitForTimeout(1200);
    const retry = await s.game.evaluate(() => { const b = [...document.querySelectorAll('button')].filter((x) => x.offsetParent !== null).map((x) => x.id); return b; });
    await s.game.evaluate(() => { window.__game.ctx.events.emit('ui:start', { game: 'campaign' }); });
    await s.page.waitForTimeout(800);
    v = await s.see();
    ok('none where a paused run is begun again', v.asked.length === 1 && v.starts === 2, { v, retry });
    return s;
  },
  async 'nothing to show, live'(ok) {
    const s = await open({ plan: [['empty', 1500]] });
    await s.press('#btn-start');
    await s.page.waitForTimeout(900);
    ok('a word while it is asked', (await s.see()).word === 'One moment…');
    await shot(s, 'wait');
    ok('the run begins by itself', await s.until(PLAYING, 5000));
    await s.page.waitForTimeout(500);
    const v = await s.see();
    ok('once, the mouse caught, with sound', v.starts === 1 && v.locked && v.locks[0] && !v.silent && !v.cover, v);
    return s;
  },
  async 'nothing to show, in review'(ok) {
    const s = await open({ plan: [['empty']], draft: true });
    await s.press('#btn-start');
    ok('their panel comes', await s.until(() => !!document.querySelector('[role=dialog][aria-label="No ad available"]')));
    await s.page.waitForTimeout(800);
    let v = await s.see();
    ok('and the run waits under it', v.starts === 0 && v.silent && v.mode === 'menu', v);
    await shot(s, 'panel');
    await s.press('[role=dialog][aria-label="No ad available"] button');
    ok('a press is asked for', await s.until(OFFER));
    await s.press('#portal-cover button');
    ok('the run begins', await s.until(PLAYING));
    v = await s.see();
    ok('once, nothing over it', v.starts === 1 && !v.cover && !v.panel && !v.silent && v.locked, v);
    return s;
  },
  async 'no answer, mouse'(ok) {
    const s = await open({ plan: [['silent']] });
    await s.press('#btn-start');
    // Not a question to the page meanwhile: the browser takes each for a press of the player's.
    await s.page.waitForTimeout(8700);
    const waited = await s.see();
    ok('the run waits, and then a press is asked for', waited.starts === 0 && waited.offer === 'Play' && !waited.silent, waited);
    await s.page.keyboard.press('Enter');
    ok('and a key will do', await s.until(PLAYING, 3000));
    let v = await s.see();
    ok('once, on a fresh press', v.starts === 1 && v.locks[0] === true && v.locked, v);
    await s.game.evaluate(() => { window.__game.gameOver(); });
    await s.until(() => window.__game.ctx.state.mode === 'gameover' && document.querySelector('#btn-again').offsetParent !== null);
    await s.page.waitForTimeout(1500);
    await s.press('#btn-again');
    await s.page.waitForTimeout(600);
    v = await s.see();
    ok('it is not waited for again', v.starts === 2 && v.mode === 'playing' && v.asked.length === 1, v);
    return s;
  },
  async 'too late, phone'(ok) {
    const s = await open({ plan: [['shown', 11000]], mobile: true });
    await s.press('#btn-start');
    ok('the run begins without it', await s.until(PLAYING, 11000));
    ok('it comes into the run', await s.until(UP, 9000));
    let v = await s.see();
    ok('which stops, silent', v.mode === 'paused' && v.silent && v.starts === 1, v);
    await s.page.waitForTimeout(800);
    const before = (await s.see()).time;
    await s.page.keyboard.press('Enter'); await s.page.keyboard.press('Escape'); await s.page.keyboard.press('p');
    await s.page.waitForTimeout(500);
    v = await s.see();
    ok('and no key goes on with it under there', v.mode === 'paused' && v.time === before, v);
    await s.press('#made-up-close');
    await s.page.waitForTimeout(900);
    v = await s.see();
    ok('when it has closed the pause menu is there', v.mode === 'paused' && !v.cover && !v.inert, v);
    await s.press('#btn-resume');
    await s.page.waitForTimeout(500);
    v = await s.see();
    ok('and goes on with the run, with its sound', v.mode === 'playing' && !v.silent && v.time > before && v.starts === 1, v);
    return s;
  },
  async 'Y8\'s script blocked'(ok) { return atOnce(ok, { blocked: ['cdn.y8.com'] }); },
  async 'the advertisers blocked'(ok) { return atOnce(ok, { blocked: ['gpt.js', 'doubleclick', 'googlesyndication'] }); },
  async 'Y8 gives no answer about the game'(ok) { return atOnce(ok, { blocked: ['video_ad_settings'] }); },
  async 'no numbers in the page'(ok) { return atOnce(ok, { ids: false }, (s) => ok('and Y8 is asked nothing', s.sent.length === 0, s.sent)); },
  // The player goes to what lies around the game while it is asked: the run waits for the return, wherever it is made.
  async 'left while it is asked, mouse'(ok) {
    const s = await open({ plan: [['empty', 4000]] });
    await s.press('#btn-start');
    await s.page.click('#note');
    await s.page.keyboard.type('what a nice game ', { delay: 330 });
    let v = await s.see();
    ok('no run begins, and the mouse is not caught', v.mode === 'menu' && v.starts === 0 && v.locks.length === 0 && v.silent, v);
    ok('the button is there, and the focus is where the player is', v.offer === 'Play' && !v.focus && await s.page.inputValue('#note') === 'what a nice game ', { v, note: await s.page.inputValue('#note') });
    await s.press('#portal-cover button');
    ok('the run begins on the return', await s.until(PLAYING));
    await s.page.waitForTimeout(400);
    v = await s.see();
    ok('once, with sound, the mouse caught', v.starts === 1 && v.mode === 'playing' && !v.silent && v.locked && v.focus, v);
    return s;
  },
  async 'left while it is asked, phone'(ok) {
    const s = await open({ plan: [['empty', 3000]], mobile: true });
    await s.press('#btn-start');
    await s.around();
    await s.page.waitForTimeout(3600);
    let v = await s.see();
    ok('no run begins', v.mode === 'menu' && v.starts === 0 && v.offer === 'Play' && v.silent, v);
    await s.press('#portal-cover button');
    await s.until(PLAYING);
    await s.page.waitForTimeout(400);
    v = await s.see();
    ok('it begins on the return, with sound', v.starts === 1 && v.mode === 'playing' && !v.silent, v);
    return s;
  },
  'left after one whose frame had the focus'(ok) { return frameFocus(ok, false); },
  'left after one that is only hidden'(ok) { return frameFocus(ok, true); },
  async 'its end is told late, phone'(ok) {
    const s = await open({ mobile: true, gap: 600 });
    await s.press('#btn-start');
    await s.until(UP);
    await s.page.waitForTimeout(500);
    await s.closeInside();
    ok('the run begins by itself all the same', await s.until(PLAYING, 6000), await s.see());
    await s.page.waitForTimeout(400);
    const v = await s.see();
    ok('with its sound and the focus', !v.silent && v.focus && v.starts === 1, v);
    return s;
  },
  async 'its end is told late, mouse'(ok) {
    const s = await open({ gap: 600 });
    await s.press('#btn-start');
    await s.until(UP);
    await s.page.waitForTimeout(500);
    await s.closeInside();
    await s.until(OFFER);
    await s.page.waitForTimeout(300);
    const v = await s.see();
    ok('the button is there, with sound and the focus', v.offer === 'Play' && !v.silent && v.focus, v);
    await s.page.keyboard.press('Enter');
    ok('a key begins the run', await s.until(PLAYING, 3000));
    return s;
  },
  async 'a press beside the button, then Space'(ok) {
    const s = await open({});
    await s.press('#btn-start');
    await s.until(UP);
    await s.press('#made-up-close');
    await s.until(OFFER);
    await s.page.mouse.click(200, 200);
    await s.game.evaluate(() => { window.__high = 0; setInterval(() => { window.__high = Math.max(window.__high, window.__game.snapshot().pos[1]); }, 10); });
    const from = (await s.see()).pos[1];
    await s.page.keyboard.press('Space');
    ok('it begins the run', await s.until(PLAYING, 3000));
    await s.page.waitForTimeout(1200);
    ok('and is no jump', await s.game.evaluate(() => window.__high) - from < 0.05, { from, high: await s.game.evaluate(() => window.__high) });
    return s;
  },
  async 'late, then Space on the menu'(ok) {
    const s = await open({ plan: [['shown', 10500]], mobile: true });
    await s.press('#btn-start');
    await s.until(UP, 20000);
    await s.page.waitForTimeout(1200);
    await s.closeInside();
    await s.page.waitForTimeout(1500);
    await s.page.keyboard.press('Space');
    ok('it goes on with the run', await s.until(PLAYING, 3000), await s.see());
    return s;
  },
  async 'late, closed in its own frame, then keys'(ok) {
    const s = await open({ plan: [['shown', 10500]], mobile: true });
    await s.press('#btn-start');
    await s.until(UP, 20000);
    await s.page.waitForTimeout(500);
    await s.closeInside();
    await s.page.waitForTimeout(1500);
    const v = await s.see();
    ok('the pause menu is there, with the focus in the game', v.mode === 'paused' && v.focus && !v.cover, v);
    await s.page.keyboard.press('p');
    ok('a key goes on with the run', await s.until(PLAYING, 3000));
    return s;
  },
  async 'their panel, by keys'(ok) {
    const s = await open({ plan: [['empty']], draft: true });
    await s.press('#btn-start');
    await s.until(PANEL_UP);
    await s.page.waitForTimeout(300);
    await s.page.keyboard.press('Escape');
    ok('Escape closes it', await s.until(OFFER, 2000), await s.see());
    await s.page.keyboard.press('Space');
    ok('and Space begins the run', await s.until(PLAYING, 3000));
    return s;
  },
  async 'their panel, late, by keys'(ok) {
    const s = await open({ plan: [['empty', 10500]], draft: true, mobile: true });
    await s.press('#btn-start');
    await s.until(PLAYING, 12000);
    await s.until(PANEL_UP, 9000);
    await s.page.waitForTimeout(900);
    await s.game.focus(`${PANEL} button`);
    await s.page.keyboard.press('p');
    await s.page.waitForTimeout(300);
    let v = await s.see();
    ok('P does not go on under it', v.mode === 'paused' && v.panel, v);
    await s.page.keyboard.press('Enter');
    await s.page.waitForTimeout(300);
    v = await s.see();
    ok('Enter closes it, and only that', v.mode === 'paused' && !v.panel && !v.cover, v);
    return s;
  },
  async 'a key let go while it is asked'(ok) {
    const s = await open({ plan: [['empty', 1200]] });
    await s.page.keyboard.down('w');
    await s.press('#btn-start');
    await s.page.waitForTimeout(400);
    await s.page.keyboard.up('w');
    await s.until(PLAYING);
    await s.page.waitForTimeout(300);
    const from = (await s.see()).pos;
    await s.page.waitForTimeout(1500);
    const to = (await s.see()).pos;
    ok('the player stands still', Math.hypot(to[0] - from[0], to[2] - from[2]) < 0.05, { from, to });
    return s;
  },
  'up for very long, phone'(ok) { return veryLong(ok, { mobile: true }); },
  'up for very long, mouse'(ok) { return veryLong(ok, {}); },
  async 'their panel for very long'(ok) {
    const s = await open({ plan: [['empty']], draft: true, mobile: true, hurry: true });
    await s.press('#btn-start');
    await s.until(PANEL_UP);
    await s.page.waitForTimeout(4200);
    const v = await s.see();
    ok('the run waits for as long as it is there', v.panel && v.starts === 0 && v.silent && !v.offer, v);
    await s.press(`${PANEL} button`);
    ok('and begins when it has closed', await s.until(PLAYING));
    return s;
  },
  async 'late, in the moment of death'(ok) {
    const s = await open({ plan: [['shown', 11000]], mobile: true });
    await s.press('#btn-start');
    await s.until(PLAYING, 12000);
    await s.game.evaluate(() => {
      const { ctx } = window.__game;
      window.__ads.soon = () => ctx.events.emit('player:died', {});
      ctx.events.on('game:over', () => { window.__over = (window.__over || 0) + 1; });
    });
    await s.until(UP, 9000);
    await s.page.waitForTimeout(3000);
    let v = await s.see();
    const time = v.time;
    await s.page.waitForTimeout(1500);
    v = await s.see();
    ok('the death waits under it', v.mode === 'playing' && v.dying && v.time === time && v.silent && v.up, { v, time });
    await s.press('#made-up-close');
    ok('and goes on after it', await s.until(() => window.__game.ctx.state.mode === 'gameover', 6000));
    v = await s.see();
    ok('with sound', !v.silent && !v.cover, v);
    return s;
  },
  async 'left in the moment of death'(ok) {
    const s = await open({ plan: [['empty', 100]], mobile: true });
    await s.press('#btn-start');
    await s.until(PLAYING);
    await s.page.waitForTimeout(600);
    await s.page.touchscreen.tap(600, 200);
    await s.game.evaluate(() => { window.__game.ctx.events.emit('player:died', {}); });
    await s.page.waitForTimeout(300);
    await s.around();
    await s.page.waitForTimeout(3500);
    let v = await s.see();
    ok('all stands still and silent, and the focus is left alone', v.dying && v.silent && !v.focus, v);
    await s.page.touchscreen.tap(600, 200);
    ok('the end comes after the return', await s.until(() => window.__game.ctx.state.mode === 'gameover', 6000));
    await s.around();
    await s.page.waitForTimeout(1500);
    v = await s.see();
    ok('the result takes no focus from outside either', v.silent && !v.focus, v);
    return s;
  },
  async 'left in the scene a chapter ends with'(ok) {
    const s = await open({ plan: [['empty', 100]], mobile: true });
    await s.game.evaluate(() => { const g = window.__game; g.debug.noSpawn = true; g.debug.god = true; g.ctx.events.emit('ui:start', { game: 'campaign', chapter: 'c2' }); });
    await s.until(PLAYING, 40000);
    await s.page.waitForTimeout(1500);
    await s.page.touchscreen.tap(600, 200);
    await s.page.waitForTimeout(300);
    await s.game.evaluate(() => { window.__game.campaign.finish(); });
    const at = () => s.game.evaluate(() => ({ t: (window.__game.ctx.campaign.scene() || {}).t, silent: window.__game.ctx.audio.silent, end: !!document.querySelector('#btn-quit').offsetParent }));
    await s.page.waitForTimeout(4500);
    await s.around();
    await s.page.waitForTimeout(300);
    const left = await at();
    await s.page.waitForTimeout(3000);
    const still = await at();
    ok('it stands still, silent', left.t > 1 && still.t - left.t < 0.1 && still.silent && !still.end, { left, still });
    await s.page.touchscreen.tap(600, 200);
    await s.page.waitForTimeout(1500);
    const on = await at();
    ok('the press that comes back goes on with it', on.t > still.t + 0.5 && !on.silent && !on.end, { still, on });
    await s.page.touchscreen.tap(600, 200);
    await s.page.waitForTimeout(700);
    ok('the next one skips it', (await at()).end, await at());
    return s;
  },
  async 'a page longer than the window'(ok) {
    const s = await open({ plan: [['empty', 4500]] });
    // A picture drawn without a graphics card leaves the browser no time to scroll: fewer of them, or this shows nothing.
    await s.game.evaluate(() => { window.__game.debug.renderEvery = 6; window.__game.ctx.events.emit('ui:setting', { key: 'quality', value: 'low' }); });
    await s.page.waitForTimeout(800);
    const keys = ['ArrowDown', 'ArrowUp', 'ArrowRight', 'PageDown', 'End', 'Space'];
    const all = async (what, skip = []) => {
      for (const key of keys) if (!skip.includes(key)) { await s.page.keyboard.press(key); await s.page.waitForTimeout(150); }
      await s.page.waitForTimeout(400);
      ok(`no key moves the game out of sight: ${what}`, await s.scrolled() === 0, await s.scrolled());
      await s.page.evaluate(() => window.scrollTo(0, 0));
    };
    await s.around();
    await s.page.keyboard.press('PageDown');
    await s.page.waitForTimeout(1200);
    ok('(beside the game they do)', await s.scrolled() > 0);
    await s.page.evaluate(() => window.scrollTo(0, 0));
    await s.page.waitForTimeout(300);
    await s.game.evaluate(() => { window.__menus = []; window.addEventListener('contextmenu', (e) => window.__menus.push(e.defaultPrevented)); });
    await s.page.mouse.click(40, 700, { button: 'right' });
    await s.page.mouse.click(40, 700);
    await all('title', ['Space']);
    await s.press('#btn-start');
    await s.page.waitForTimeout(200);
    await s.page.mouse.click(40, 700, { button: 'right' });
    await all('while it is asked');
    await s.page.mouse.wheel(0, 300);
    await s.page.waitForTimeout(500);
    ok('nor does the wheel', await s.scrolled() === 0 && (await s.see()).cover, await s.scrolled());
    ok('two fingers do not zoom it', await s.game.evaluate(() => getComputedStyle(document.querySelector('#portal-cover')).touchAction) === 'none');
    await s.until(PLAYING);
    await all('play');
    await s.page.keyboard.down('ArrowDown');
    await s.game.evaluate(() => { window.__game.ctx.events.emit('player:died', {}); });
    for (let i = 0; i < 40; i++) { await s.page.keyboard.down('ArrowDown'); await s.page.waitForTimeout(80); }
    await s.page.keyboard.up('ArrowDown');
    ok('nor one held through the end of a run', await s.scrolled() === 0 && (await s.see()).mode === 'gameover', await s.scrolled());
    await s.page.mouse.click(40, 700, { button: 'right' });
    const menus = await s.game.evaluate(() => window.__menus);
    ok('and the right button opens no menu of the browser\'s', menus.length === 3 && menus.every(Boolean), menus);
    return s;
  },
  async 'the player looks elsewhere'(ok) {
    const s = await open({ plan: [['empty', 100]], mobile: true });
    await s.press('#btn-start');
    await s.until(PLAYING);
    await s.page.waitForTimeout(600);
    ok('the run is on', !(await s.see()).silent);
    await s.page.click('#around');
    await s.page.waitForTimeout(400);
    let v = await s.see();
    ok('a press beside the game: stopped and silent', v.mode === 'paused' && v.silent, v);
    await s.page.waitForTimeout(600);
    await s.press('#btn-resume');
    await s.page.waitForTimeout(400);
    v = await s.see();
    ok('back: on, with sound', v.mode === 'playing' && !v.silent, v);
    await s.game.evaluate(() => window.__game.ctx.events.emit('ui:quit', {}));
    await s.page.waitForTimeout(600);
    await s.page.click('#around');
    await s.page.waitForTimeout(400);
    ok('the title is silent too', (await s.see()).silent);
    return s;
  },
};

/** The advertisement is closed in its own frame, which had the focus: the page has to have it back, or it learns nothing. */
async function frameFocus(ok, hides) {
  const s = await open({ mobile: true, hides });
  await s.press('#btn-start');
  await s.until(UP);
  await s.page.waitForTimeout(500);
  await s.closeInside();
  ok('the run begins by itself', await s.until(PLAYING));
  await s.page.waitForTimeout(600);
  let v = await s.see();
  ok('with its sound', !v.silent && v.starts === 1, v);
  await s.around();
  await s.page.waitForTimeout(500);
  v = await s.see();
  ok('a press beside the game: stopped and silent', v.mode === 'paused' && v.silent && !v.focus, v);
  return s;
}

/** Its end is not heard of: a press may begin the run then, and nothing else. */
async function veryLong(ok, opts) {
  const s = await open({ ...opts, hurry: true });
  await s.press('#btn-start');
  await s.until(UP);
  await s.page.waitForTimeout(4200);
  await s.page.keyboard.press('Enter');
  await s.page.keyboard.press('Space');
  await s.page.waitForTimeout(300);
  let v = await s.see();
  ok('no run and no sound under it', v.up && v.starts === 0 && v.silent && v.offer === 'Play', v);
  await s.press('#made-up-close');
  await s.page.waitForTimeout(400);
  v = await s.see();
  ok('the sound is back when it has closed after all', !v.silent && v.starts === 0 && v.offer === 'Play', v);
  await s.press('#portal-cover button');
  ok('a press begins the run', await s.until(PLAYING));
  ok('once', (await s.see()).starts === 1);
  return s;
}

/** The page that is uploaded, from outside: it comes up, asks nobody but Y8 for anything, and plays. */
async function fromOutside(ok) {
  const s = await open({ plan: [['empty', 300]] });
  ok('it has no test hooks', await s.game.evaluate(() => !('__game' in window)));
  const fonts = await s.game.evaluate(async () => { await document.fonts.ready; return [...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family.replace(/"/g, '')); });
  ok('its fonts come with it', fonts.includes('Barlow Condensed') && fonts.includes('Ma Shan Zheng'), fonts);
  await shot(s, 'outside-title');
  await s.press('#btn-start');
  ok('a press begins a run', await s.until(() => document.querySelector('#btn-start').offsetParent === null && getComputedStyle(document.querySelector('#portal-cover')).display === 'none'));
  await s.page.waitForTimeout(2500);
  await shot(s, 'outside-run');
  const others = [...s.hosts].filter((host) => !/(^|\.)(y8|idnet)\.com$|^(securepubads|pagead2)\./.test(host));
  ok('it asks nobody but Y8 and its advertisers for anything', others.length === 0, others);
  return s;
}

/** No advertisement can be had: the press begins the run as on the game's own page. */
async function atOnce(ok, opts, more = () => {}) {
  const s = await open(opts);
  await s.press('#btn-start');
  await s.page.waitForTimeout(500);
  const v = await s.see();
  ok('the run begins at once', v.mode === 'playing' && v.starts === 1 && v.asked.length === 0 && !v.cover && v.locked && !v.silent, v);
  more(s);
  return s;
}
async function shot(s, name) {
  if (!args.shots) return;
  fs.mkdirSync(args.shots, { recursive: true });
  await screenshot(s.page, path.join(args.shots, `${name}.png`));
}

if (!HOOKS) { for (const name of Object.keys(CASES)) delete CASES[name]; CASES['the page that is uploaded'] = fromOutside; }
const names = Object.keys(CASES).filter((name) => !args.only || name.includes(args.only));
let failed = 0;
let checks = 0;
const next = async () => {
  for (let name = names.shift(); name; name = names.shift()) {
    const lines = [];
    const ok = (what, good, seen) => { checks += 1; if (!good) failed += 1; lines.push(`${good ? '  ok  ' : '  FAIL'} ${what}${good || !seen ? '' : `  ${JSON.stringify(seen)}`}`); };
    let s = null;
    try {
      s = await CASES[name](ok);
      const errors = realErrors(s.errors).filter((line) => !/ERR_FAILED|net::/.test(line));
      ok('no error in the page', errors.length === 0, errors.slice(0, 3));
    } catch (err) {
      ok(`threw: ${err.message.split('\n')[0]}`, false);
    }
    if (s) await s.close().catch(() => {});
    console.log([name, ...lines].join('\n'));
  }
};
await Promise.all([next(), next(), next(), next()]);
console.log(`${checks} checks, ${failed} failed`);
process.exit(failed ? 1 : 0);
