// End-to-end smoke test: loads the built game in headless Chromium and drives it with real input
// events and the debug hooks (window.__game). One session per interface language (--lang), and
// in each session three passes, one browser at a time:
//   desktop   title → start under the (emulated) pointer lock → the bot plays the waves
//             fast-forwarded → Esc pause, settings, resume → death → game over → play again → quit
//             → Enter starts the next run
//   fallback  the free-cursor look of a frame that is refused the pointer lock: mouse look, edge
//             turning, click to fire, then every gameplay key (W A S D and the arrows, Shift,
//             Space, R, G, 1 to 6, Q), the wheel and the other two mouse buttons, P and Esc to
//             pause and resume
//   touch     phone layout: on-screen controls, look drag, move stick, every button (fire, jump,
//             reload, grenade, weapon, pause), the scope button (there only with a gun that has a
//             scope; a tap raises the scope and draws the controls over its mask, the next lowers it,
//             a switch takes it down, and so does the stick pushed into a run), the launcher's safe
//             distance for touch auto-fire and for the bot (also with a wall that near and the pack
//             beyond it), a short fight
// The bot plays through the game's own input state, so a control counts as checked only where
// a pass works it with a real key, button, wheel or touch event of its own.
//
// Every pass opens a browser of its own, set to the language of its session, so nothing a pass
// stores (the language chosen in the settings among it) reaches the next, which a pass makes sure
// of before anything else. On each screen it comes through, a pass also reads what the page says:
// <html lang> and the title are the language's, the language switch has that language checked, a
// few fixed controls read what the string tables have for them, no key shows in place of its
// string, nothing reads what the tables have for another language, and on an English page nothing
// is Chinese. Excepted are the few ornaments that are set in a language of their own and marked
// with it, and those are held to what they are meant to read.
// The English session also works the language switch of the settings panel: on the title (by a
// click, and by a call from outside the panel), in the pause menu of the bot's run, and by tap on
// the touch page. The game-over screen has no panel: there the language is switched by a call,
// under the report of the run.
// The test holds no wording of either language. It finds a control by id or class, and the words
// it expects are the entries of the string tables of this tree (src/lang), also when ZG_ROOT
// points it at another build. A page built for one language (build.mjs --lang) does not follow the
// browser: it passes in that language only, and a session in another says so and ends.
//
//   node tools/smoke.mjs [--lang zh|en|both] [--waves 3] [--timeout 420] [--scale 10] [--shots dir]
//                        [--no-fallback] [--no-mobile] [--road]
//
// --road leaves the wave game out: the pages are loaded and go straight to the second game's stage.
// Nothing waits a fixed time for the game to get somewhere: every wait is on game state, on
// animation frames or on the run's own clock, under a cap that only a hang reaches.
// Exits 1 on any failed check, page error or console error. A pass that throws counts as a failed
// check naming the step it was in, and the remaining passes still run. The page's web fonts are
// optional, so a font host that is down or never answers fails nothing.
import fs from 'node:fs';
import path from 'node:path';
import { openGame, realErrors, screenshot, watchPage } from './lib/browser.mjs';
import { HTML_LANG, LANGUAGES, LANGUAGE_NAMES, stringTables } from '../src/i18n.js';
import { CONFIG } from '../src/config.js';
import { SQUAD_MARK_KEY, SQUAD_ORDER, coachKey, gongMarkup, moleMarkup } from '../src/hud.js';

const EVERY_LANGUAGE = 'both';
const USAGE = `usage: node tools/smoke.mjs [--lang ${[...LANGUAGES, EVERY_LANGUAGE].join('|')}] [--waves n] [--timeout seconds] [--scale n] [--shots dir] [--no-fallback] [--no-mobile] [--road]`;
const args = process.argv.slice(2);
const opt = { lang: EVERY_LANGUAGE, waves: 3, shots: null, timeout: 420, scale: 10, fallback: true, mobile: true, road: false };
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '--waves') opt.waves = Number(args[++i]);
  else if (a === '--lang') opt.lang = args[++i];
  else if (a === '--shots') opt.shots = args[++i];
  else if (a === '--timeout') opt.timeout = Number(args[++i]);
  else if (a === '--scale') opt.scale = Number(args[++i]);
  else if (a === '--no-fallback') opt.fallback = false;
  else if (a === '--no-mobile') opt.mobile = false;
  else if (a === '--road') { opt.road = true; opt.fallback = false; }
  else { console.error(`unknown arg ${a}\n${USAGE}`); process.exit(2); }
}
if (!(Number.isInteger(opt.waves) && opt.waves >= 1) || !(opt.timeout > 0) || !(opt.scale > 0) || opt.shots === undefined
    || !(opt.lang === EVERY_LANGUAGE || LANGUAGES.includes(opt.lang))) {
  console.error(USAGE);
  process.exit(2);
}
if (opt.shots) fs.mkdirSync(opt.shots, { recursive: true });
// The language switch is worked in one session only, the English one, so that a run of one
// language that leaves the switch alone (--lang zh) stays short. That session runs first, so that
// the next starts in another language and would show at once a choice that outlived the browser
// it was made in.
const SWITCH_SESSION = 'en';
const asked = opt.lang === EVERY_LANGUAGE ? LANGUAGES : [opt.lang];
const sessionLanguages = [...asked.filter((lang) => lang === SWITCH_SESSION), ...asked.filter((lang) => lang !== SWITCH_SESSION)];

const HANG_MS = 60000;      // cap on a wait that normally lasts a few frames; reaching it is a failure
const BOOT_LOOK_MS = 100;   // pause between two looks for the game while the page starts up
// The wave game's pause line (wave and score) is set as the released game sets it: its words as they are, with none
// of the journey's separators, which are a little narrower (the line was 128.8 px wide with them, 131.0 px released).
const PAUSE_AS_RELEASED = 'the wave game\'s pause line is set as released: none of the journey\'s separators in it';
const pauseLineAsReleased = (page) => page.evaluate(() => {
  const line = document.querySelector('#pause-sub');
  return !!line && line.textContent.trim() !== '' && line.querySelectorAll('.sep').length === 0;
});
const BOOT_GRACE_MS = 5000; // what a page that has reported an error still gets to bring the game up
const STALL_GAME_S = 150;   // the bot's run is given up after this much game time without a kill in an active wave
const REACT_GAME_S = 1;     // game time a control gets to show its effect; the slowest, a grenade leaving the hand, takes 0.2 s
const HOLD_GAME_S = 0.4;    // game time a movement key, the stick or the aim button is held for
const MOVE_MIN_M = 0.5;     // the least that must carry the player; a walk from standing covers about 1.8 m in that time
const RELOAD_CLICKS = 5;    // clicks a gun in any state gets to fire: the slowest reload takes three of them, a second apart
const WATCHDOG_S = (opt.timeout + 300) * sessionLanguages.length;

const firstLine = (err) => String((err && err.message) || err).split('\n')[0];

let failures = 0;
let stage = 'starting';     // what the test is doing, for the report of a pass that throws or hangs
let abandoned = false;      // the pass was given up on; a step of it that is still pending reports nothing more
// The language being run: { lang, live, builtFor, checks, failed, seconds }. live: it works the
// language switch; builtFor: the other language the page turned out to be built for (the rest of
// the session is then left out).
let session = null;
function record(name, ok, detail = '') {
  session.checks += 1;
  if (ok) console.log(`  ok   ${name}${detail ? ' — ' + detail : ''}`);
  else { failures += 1; session.failed += 1; console.log(`  FAIL ${name}${detail ? ' — ' + detail : ''}`); }
}
function check(name, ok, detail) {
  if (!abandoned) record(name, ok, detail);
}

// Last resort, should the browser itself stop answering: exiting takes it down with this process.
const watchdog = setTimeout(() => {
  console.log(`  FAIL watchdog — no end after ${WATCHDOG_S} s, stuck at "${stage}"`);
  process.exit(1);
}, WATCHDOG_S * 1000);

// Told to stop: leave at once (which also ends the browser) rather than go on to the next pass.
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(signal, () => {
    console.log(`\nstopped by ${signal} at "${stage}"`);
    process.exit(1);
  });
}

/**
 * Page-side bookkeeping: animation frames seen, how far the view has turned in total (summed
 * frame by frame, so the yaw wrapping round does not matter), event counts, and whatever text
 * the input layer has put on screen.
 */
function installProbe(page) {
  return page.evaluate(() => {
    const { ctx } = window.__game;
    const probe = { frames: 0, turned: 0, events: {}, types: {}, weapons: {}, crates: 0, hint: '' };
    window.__smoke = probe;
    let lastYaw = ctx.player.yaw;
    const tick = () => {
      probe.frames += 1;
      const yaw = ctx.player.yaw;
      probe.turned += Math.atan2(Math.sin(yaw - lastYaw), Math.cos(yaw - lastYaw));
      lastYaw = yaw;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    for (const name of ['wave:start', 'wave:clear', 'zombie:spawn', 'zombie:killed', 'weapon:fire', 'weapon:reload',
      'weapon:switch', 'weapon:unlock', 'grenade:throw', 'explosion', 'pickup:spawn', 'pickup:collect', 'player:hurt',
      'player:jump', 'score:add', 'boss:spawn', 'powerup:start', 'zombie:attack', 'zombie:spit']) {
      ctx.events.on(name, (p) => {
        probe.events[name] = (probe.events[name] || 0) + 1;
        if (name === 'zombie:spawn' && p && p.zombie) probe.types[p.zombie.type] = (probe.types[p.zombie.type] || 0) + 1;
        if (name === 'weapon:unlock' && p) probe.weapons[p.weaponId] = true;
        if (name === 'pickup:spawn' && p && p.kind === 'crate') probe.crates += 1;
      });
    }
    new MutationObserver((records) => {
      for (const r of records) for (const node of r.addedNodes) if (node.textContent) probe.hint = node.textContent;
    }).observe(document.querySelector('#touch-root'), { childList: true, subtree: true });
  });
}

/** The game's snapshot plus what the checks need about the view, the input mode and the probe. */
const snap = (page) => page.evaluate(() => {
  const g = window.__game;
  const { ctx } = g;
  const probe = window.__smoke;
  return {
    ...g.snapshot(),
    maxHealth: ctx.player.maxHealth, yaw: ctx.player.yaw, pitch: ctx.player.pitch, turned: probe.turned,
    sprinting: ctx.player.sprinting === true, aim: ctx.weapons.adsAmount,
    look: ctx.input.mode, locked: ctx.input.locked, lockHeld: document.pointerLockElement === ctx.canvas,
    fires: probe.events['weapon:fire'] || 0, cleared: probe.events['wave:clear'] || 0, crates: probe.crates,
  };
});

/**
 * Poll a predicate in the page; false when the cap is reached. Any other failure is passed on.
 * The poll needs a few answers from the page before it can report anything, and a busy page gives
 * one per frame: under a cap of only a few frames it reports false for what is true.
 */
async function until(page, fn, arg, timeoutMs = HANG_MS) {
  try {
    await page.waitForFunction(fn, arg, { timeout: timeoutMs, polling: 100 });
    return true;
  } catch (err) {
    if (err && err.name === 'TimeoutError') return false;
    throw err;
  }
}
const untilMode = (page, mode) => until(page, (m) => window.__game.ctx.state.mode === m, mode);

/** Let the game run `n` whole frames: input sent before the call has been through an update by then. */
async function frames(page, n = 2) {
  const target = (await page.evaluate(() => window.__smoke.frames)) + n;
  await page.waitForFunction((t) => window.__smoke.frames >= t, target, { timeout: HANG_MS, polling: 'raf' });
}

/** Wait until the run's clock reads `time`. */
const clockAt = (page, time) => page.waitForFunction((t) => window.__game.ctx.state.time >= t, time, { timeout: HANG_MS, polling: 'raf' });

/** Let the run's clock advance by `seconds`. */
const playOn = async (page, seconds) => clockAt(page, (await snap(page)).time + seconds);

/** Let the run's clock advance by `seconds`; returns how far the view turned meanwhile. */
async function turnOver(page, seconds) {
  const from = await snap(page);
  await clockAt(page, from.time + seconds);
  const to = await snap(page);
  return { yaw: to.turned - from.turned, pitch: to.pitch - from.pitch };
}

/**
 * Let the run's clock advance by `seconds`; returns how far the player went meanwhile, in metres
 * ahead and to the right of where the view pointed, and whether a sprint was on at the end.
 */
async function walkOver(page, seconds) {
  const from = await snap(page);
  await clockAt(page, from.time + seconds);
  const to = await snap(page);
  const dx = to.pos[0] - from.pos[0];
  const dz = to.pos[2] - from.pos[2];
  // The player's own steering has ahead at (-sin yaw, -cos yaw) and right at (cos yaw, -sin yaw).
  return {
    ahead: -(Math.sin(from.yaw) * dx + Math.cos(from.yaw) * dz),
    right: Math.cos(from.yaw) * dx - Math.sin(from.yaw) * dz,
    sprinting: to.sprinting,
  };
}

/** How often the probe has seen the event `name`. */
const eventCount = (page, name) => page.evaluate((n) => window.__smoke.events[n] || 0, name);

/**
 * Work a control with `act` (press a key, tap a button) and wait for the event it should bring
 * about, REACT_GAME_S of the run's clock at most: a dead control is known by then, long before the
 * cap for a hang. Returns how many times the event came.
 */
async function eventsAfter(page, name, act) {
  const before = await eventCount(page, name);
  await act();
  const deadline = (await snap(page)).time + REACT_GAME_S;
  await page.waitForFunction(([n, had, t]) => (window.__smoke.events[n] || 0) > had || window.__game.ctx.state.time >= t,
    [name, before, deadline], { timeout: HANG_MS, polling: 'raf' });
  return (await eventCount(page, name)) - before;
}

/**
 * Unlock every weapon and make sure of a grenade, so that the weapon and grenade controls have
 * something to act on (no crate lands while nothing spawns). Returns the weapons in slot order.
 */
const fullKit = (page) => page.evaluate(() => {
  const { weapons, config } = window.__game.ctx;
  for (const id of config.weaponOrder) weapons.unlock(id);
  if (!(weapons.grenades > 0)) weapons.addGrenades(1);
  return config.weaponOrder;
});

/**
 * Let the weapon in hand come up before the next switch, as a player does. That is also longer
 * than the pause the game wants between two steps of the wheel: at normal speed the run's clock
 * never outruns the wall clock. (gunRaised() has reported a raise time that cannot be waited for.)
 */
async function weaponUp(page) {
  const raiseTime = await page.evaluate(() => window.__game.ctx.config.switchTime);
  if (Number.isFinite(raiseTime)) await playOn(page, raiseTime);
}

/**
 * A scene for the launcher's safe distance: zombies pinned straight ahead of a pinned player at `spots`
 * ([metres to the side, metres ahead] each; hit points × 50, so nothing dies), the view held on the
 * chest of the first unless the test bot aims. Counts the launcher's shots from now on in
 * window.__launcherShots. Without `spots` the scene is taken down: wrappers off, the zombies gone.
 */
/**
 * Where the test bot's launcher shell would meet cover: open ground (nothing solid within 1 m) with a wall at least 3 m
 * wide and high half the launcher's safe distance straight ahead (−z, the way launcherScene faces the player), and open
 * ground for a pack 5 m beyond that distance. The first such spot of the map ({ x, z, wall: metres to the wall along a
 * slightly raised aim }), or null.
 */
const coverSpot = (page) => page.evaluate(() => {
  const { ctx } = window.__game;
  const W = ctx.world;
  const safe = ctx.config.weapons.launcher.shell.safeDistance;
  const far = safe + 5;
  const eyeY = ctx.config.player.eyeHeight;
  const clear = (x, z, r) => !W.colliders.some((o) => o.solid && o.active && x > o.minX - r && x < o.maxX + r && z > o.minZ - r && z < o.maxZ + r);
  const inside = (x, z) => x > W.bounds.minX + 2 && x < W.bounds.maxX - 2 && z > W.bounds.minZ + 2 && z < W.bounds.maxZ - 2;
  for (const c of W.colliders) {
    if (!c.solid || !c.bullets || !c.active || c.maxY < 3 || c.maxX - c.minX < 3) continue;
    const x = (c.minX + c.maxX) / 2;
    const z = c.maxZ + safe / 2;
    if (!inside(x, z) || !inside(x, z - far - 1) || !clear(x, z, 1)) continue;
    if (![[0, far], [1.2, far + 0.5], [-1.2, far + 0.5]].every(([side, ahead]) => clear(x + side, z - ahead, 0.6))) continue;
    const hit = W.raycast({ x, y: eyeY, z }, { x: 0, y: 0.1, z: -0.995 }, safe);
    if (hit && hit.collider === c) return { x, z, wall: hit.dist };
  }
  return null;
});

const launcherScene = (page, spots, botAims) => page.evaluate(([spots, botAims]) => {
  const { ctx } = window.__game;
  const P = ctx.player;
  const Z = ctx.zombies;
  const S = window.__launcher || (window.__launcher = { player: P.update, zombies: Z.update, pins: [] });
  if (!S.counting) {
    S.counting = true;
    ctx.events.on('weapon:fire', (e) => { if (e && e.weaponId === 'launcher') window.__launcherShots += 1; });
  }
  window.__launcherShots = 0;
  const launcher = ctx.weapons.slots[ctx.config.weaponOrder.indexOf('launcher')];
  launcher.mag = launcher.def.magSize;    // every scene starts with a full drum
  Z.reset();
  S.pins = [];
  if (!spots) { P.update = S.player; Z.update = S.zombies; return; }
  const x = P.pos.x;
  const z = P.pos.z;
  const mods = { hpMul: 50, speedMul: 1, damageMul: 1, bossHpMul: 1, bossCompany: 1 };
  for (const [side, ahead] of spots) {
    const zombie = Z.spawn('walker', x + side, z - ahead, mods);
    if (zombie) S.pins.push([zombie, x + side, z - ahead]);
  }
  const eyeY = P.pos.y + ctx.config.player.eyeHeight;
  const chest = ctx.config.zombies.walker.height * 0.6;
  Z.update = function update(...args) {
    const r = S.zombies.apply(this, args);
    for (const [zombie, px, pz] of S.pins) if (zombie.alive) { zombie.pos.x = px; zombie.pos.z = pz; }
    return r;
  };
  P.update = function update(...args) {
    P.pos.x = x; P.pos.z = z; P.vel.x = 0; P.vel.z = 0;
    if (!botAims) { P.yaw = 0; P.pitch = Math.atan2(chest - eyeY, spots[0][1]); }
    return S.player.apply(this, args);
  };
}, [spots, botAims]);

/** A point of the touch layer that no button covers, at the first of the given fractions of the window that has one. */
const touchSpot = (page, fractionsX, fractionsY) => page.evaluate(([fxs, fys]) => {
  const root = document.querySelector('#touch-root');
  for (const fy of fys) {
    for (const fx of fxs) {
      const x = Math.round(window.innerWidth * fx);
      const y = Math.round(window.innerHeight * fy);
      const el = document.elementFromPoint(x, y);
      if (el && root.contains(el) && !el.closest('[role="button"]')) return { x, y };
    }
  }
  return null;
}, [fractionsX, fractionsY]);

/**
 * A run opens with the gun still being raised: wait on the run's clock until it is ready to fire.
 * Reported as a check of its own, so that a wait which can never end (the setting it reads is
 * gone) is named at once instead of running into the cap unseen.
 */
async function gunRaised(page) {
  const raiseTime = await page.evaluate(() => window.__game.ctx.config.switchTime);
  const known = Number.isFinite(raiseTime) && raiseTime >= 0;
  const up = known && await until(page, (t) => window.__game.ctx.state.time > t, 2 * raiseTime);
  const why = !known ? `ctx.config.switchTime is ${raiseTime}` : up ? '' : `the run's clock has not passed ${2 * raiseTime} s`;
  check('the gun is raised before the first shot', up, why);
}

async function visible(page, selector) {
  return page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (!el) return false;
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none';
  }, selector);
}

async function shot(page, name) {
  if (!opt.shots) return;
  // A screenshot needs the picture on screen to be current: draw every frame, at normal speed, for a moment.
  const saved = await page.evaluate(() => {
    const d = window.__game.debug; const s = { r: d.renderEvery, t: d.timeScale };
    d.renderEvery = 1; d.timeScale = Math.min(d.timeScale, 1); return s;
  });
  await frames(page, 3);
  await screenshot(page, path.join(opt.shots, `${session.lang}-${name}.png`));
  await page.evaluate((s) => { const d = window.__game.debug; d.renderEvery = s.r; d.timeScale = s.t; }, saved);
}

const fmt = (v) => v.toFixed(3);

// ---- what the page says ---------------------------------------------------------------------------
const TABLES = stringTables();
const KEYS = new Set(LANGUAGES.flatMap((lang) => Object.keys(TABLES[lang])));
const TABLE_NAMES = [...new Set([...KEYS].map((key) => key.split('.')[0]))];
// A key where its string should be, alone or inside a longer line: a table's name, a dot and more.
const KEY_SHOWN = new RegExp(`(?:^|[^\\w.])(?:${TABLE_NAMES.join('|')})\\.\\w+`);
// Chinese characters, and the punctuation and full-width forms that are set with them.
const CHINESE = /[\p{Script=Han}\u3000-\u303f\uff00-\uffef]/u;
const CHINESE_LANGUAGE = 'zh';
// A text of Chinese characters alone: no space or punctuation, which part a line into words and
// clauses, and no letter or figure of another script. A seal is cut from such characters.
const CHINESE_CHARACTERS_ONLY = /^\p{Script=Han}+$/u;
const otherLanguage = (lang) => LANGUAGES.find((other) => other !== lang);
// The page is read with every run of white space as one space. What it is held against is put the
// same way: an entry of the tables may keep its words together with no-break spaces.
const tidied = (text) => text.replace(/\s+/g, ' ').trim();
const PARAMETER = /\{\w+\}/g;
// A page whose runs have companions (CONFIG.campaign.squad.size over 1) offers the second game as its first
// chapter and says what comes after it (owner's decision H-8; src/hud.js CG_WORDS): the entries a page of a
// run of one reads, and those a page of four reads in their place.
const FOUR = CONFIG.campaign.squad.size > 1;
const FOUR_WORDING = {
  'campaign.title.about': 'campaign.squad.title.about', 'campaign.title.done': 'campaign.squad.title.done', 'campaign.title.fresh': 'campaign.squad.title.fresh',
  'campaign.pause.restart': 'campaign.squad.pause.restart', 'campaign.end.next': 'campaign.squad.end.next',
};
const roadKey = (key) => (FOUR ? FOUR_WORDING[key] : key);
// Whether the chapter goes on to the bus in the yard behind the waiting hall (CONFIG.campaign.yard): the title says
// so in its own words, and who gets in is what the end is about (src/campaign/bus.js, src/campaign/busout.js).
const TO_THE_BUS = FOUR && CONFIG.campaign.yard > 0;
// Controls that read one entry of the tables each, whatever screen is up: [selector, key].
const MENU_WORDING = [
  ['#btn-start .btn-lines > span:first-child', 'hud.menu.start'], ['#btn-resume span', 'hud.menu.resume'], ['#btn-again span', 'hud.menu.again'],
  ['#btn-settings', 'hud.settings.title'], ['#btn-settings-back', 'hud.menu.back'], ['#btn-quit', 'hud.menu.quit'],
  ['#set-language legend', 'hud.settings.language'],
  // ... and those of the second game (src/lang/campaign.js).
  ['#btn-campaign > span:first-child', 'campaign.mode'], ['#btn-walk', 'campaign.end.walk'], ['#btn-pause-retry > span:first-child', 'campaign.menu.retry'],
  ['#end-next', roadKey('campaign.end.next')],
];
// The spine of the menu names the screen that is up, or the open panel. The second game's screens are named
// "road: ..." here: its title and pause screens are the wave game's, a chapter that was lost has the spine of
// a lost night, and a finished one its own.
const SPINE_WORDING = {
  title: 'common.title', settings: 'hud.settings.title', pause: 'hud.title.pause', gameover: 'hud.title.gameover',
  'road: title': 'common.title', 'road: pause': 'hud.title.pause', 'road: failed': 'hud.title.gameover', 'road: finished': TO_THE_BUS ? 'campaign.squad.end.away' : 'campaign.end.done', 'reel: finished': 'campaign.squad.end.c2.word',
};
// Touch buttons: [class, key of the name a screen reader is told, key of the word under the icon].
const TOUCH_WORDING = [
  ['tc-fire', 'game.touch.fire', 'game.touch.fire'], ['tc-jump', 'game.touch.jump', 'game.touch.jump'],
  ['tc-reload', 'game.touch.reload', 'game.touch.reload'], ['tc-grenade', 'game.touch.grenade', 'game.touch.grenade'],
  ['tc-swap', 'game.touch.swapName', 'game.touch.swap'], ['tc-scope', 'game.touch.scopeName', 'game.touch.scope'],
  ['tc-pause', 'game.touch.pause', null],
];
// The hint of the free-cursor look where the lock was never held: its two lines.
const HINT_WORDING = ['game.hint.unlocked', 'game.hint.edges'];

const quote = (text) => (text === null ? 'nothing (no such element)' : JSON.stringify(text));
const SHOWN_LENGTH = 60;
const shortened = (text) => (text.length > SHOWN_LENGTH ? `${text.slice(0, SHOWN_LENGTH)}…` : text);

/** The entry for `key` in `lang`: what the page shows where that entry stands by itself. */
function wording(lang, key) {
  const entry = TABLES[lang][key];
  if (typeof entry !== 'string') throw new Error(`the string tables (src/lang) have no plain entry "${key}" for ${lang}`);
  return entry;
}

/** The elements that must read an entry of the tables on `screen`, each with the words expected in `lang`. */
function fixedWording(lang, screen, touch) {
  const list = MENU_WORDING.map(([selector, key]) => ({ selector, attribute: null, expected: wording(lang, key) }));
  if (SPINE_WORDING[screen]) list.push({ selector: '#menu-title', attribute: null, expected: wording(lang, SPINE_WORDING[screen]) });
  if (touch) {
    for (const [name, label, word] of TOUCH_WORDING) {
      list.push({ selector: `#touch-root .${name}`, attribute: 'aria-label', expected: wording(lang, label) });
      if (word) list.push({ selector: `#touch-root .${name} span`, attribute: null, expected: wording(lang, word) });
    }
  }
  return list;
}

// What a page sets in a language of its own and marks with that language (a lang attribute): the
// seal under the title, the line under the eyebrow, and the options of the language switch. These
// are all there may be, each once: any other element with such a mark, and a second element that
// passes for one of these, would be a way to pass off a missing translation.
const optionOf = (lang) => `label[for="set-language-${lang}"]`;
// (The one character on a companion's plate is no ornament: it is the page's own language, an entry of the
// tables like any other text, and is held to them where the plates are checked.)
const ORNAMENT_SELECTORS = ['.seal', '.name-alt', ...LANGUAGES.map(optionOf)];

/**
 * The ornaments as a page in `lang` has them, in the order of ORNAMENT_SELECTORS: the language
 * each is marked as and what it reads, so that no other words can hide inside one. The seal is
 * Chinese on every page; it is a picture made of two characters and in no table, so it must hold
 * nothing but its text and be hidden from a screen reader. With no entry to hold that text to, it
 * is held to what a seal can be: Chinese characters and nothing between or beside them, no more
 * of them than the game's Chinese name has, and the same whatever the language (a line left
 * untranslated is none of that, and neither is a word in Latin letters). The line under the
 * eyebrow is the game's name in the other language, in capitals where that language has them. An
 * option of the switch is its language's own name.
 */
function ornaments(lang) {
  const other = otherLanguage(lang);
  const expected = [
    { lang: CHINESE_LANGUAGE, picture: true, longest: Array.from(wording(CHINESE_LANGUAGE, 'common.title')).length },
    { lang: other, reads: wording(other, 'common.title'), anyCase: true },
    ...LANGUAGES.map((own) => ({ lang: own, reads: LANGUAGE_NAMES[own] })),
  ];
  return expected.map((ornament, i) => ({ selector: ORNAMENT_SELECTORS[i], ...ornament }));
}

/**
 * What a page in `lang` must not read anywhere: the wording another language has for an entry.
 * One rule per entry of the other languages that is a string: a pattern for the whole of it, a
 * parameter standing for any text. Left out are an entry that is the same in `lang`, one that is
 * nothing but parameters, and one that some entry of `lang` reads like (the page may then say it).
 * Left out too is the one character on a companion's plate: the English page's is a single letter, which a
 * Chinese page shows as the cap of a key (the S of W A S D). The plates are held to the page's language where
 * they are checked (squadHud), before and after the language is switched.
 */
function foreignWording(lang) {
  const own = Object.values(TABLES[lang]).filter((entry) => typeof entry === 'string').map(tidied);
  const rules = [];
  for (const other of LANGUAGES) {
    if (other === lang) continue;
    for (const [key, entry] of Object.entries(TABLES[other])) {
      if (typeof entry !== 'string' || entry === TABLES[lang][key] || !tidied(entry.replace(PARAMETER, '')) || key.startsWith(SQUAD_MARK_KEY)) continue;
      const fixed = tidied(entry).split(PARAMETER).map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
      const pattern = new RegExp(`^${fixed.join('.+')}$`, 'u');
      if (!own.some((words) => pattern.test(words))) rules.push({ pattern, key, lang: other });
    }
  }
  return rules;
}

// An entry the checks need and the tables do not have is named now, not by a pass that stops halfway.
const ORNAMENTS = {};
const FOREIGN_WORDING = {};
try {
  for (const lang of LANGUAGES) {
    for (const screen of Object.keys(SPINE_WORDING)) fixedWording(lang, screen, true);
    for (const key of HINT_WORDING) wording(lang, key);
    ORNAMENTS[lang] = ornaments(lang);
    FOREIGN_WORDING[lang] = foreignWording(lang);
  }
} catch (err) {
  console.error(firstLine(err));
  process.exit(1);
}

/**
 * What the page says, for the checks on its language. Text that is not on screen now is read as
 * well: a plate that is hidden holds what it will show.
 *   texts   every text node from <body> down and every aria-label, title and placeholder, in
 *           document order, each with the element it belongs to
 *   lines   what an element says as a whole where that is more than one piece of text: the game
 *           sets a line with a number in it as words around an element for the number, and
 *           another as one element per phrase. The words of an ornament inside are not part of
 *           the line, and an element that only wraps a line is not another one.
 *   ornaments  for each of ORNAMENT_SELECTORS, the elements that match it, marked or not
 *   marks   the other elements that carry a lang attribute, <body> among them
 * A text and a line name the ornament they are in by its place in ORNAMENT_SELECTORS (-1: none):
 * the nearest element around them that carries a lang mark, where that is an ornament. A text
 * also says whether it is part of the menu, the screen that lies over the game. Also what
 * each of the `wanted` elements reads, which options of the language switch are checked, and
 * where the settings panel and the focus are.
 */
const readPage = (page, wanted) => page.evaluate(([list, ornamentSelectors]) => {
  const tidy = (text) => text.replace(/\s+/g, ' ').trim();
  const named = (el) => `<${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}${el.classList.length ? '.' + Array.from(el.classList).join('.') : ''}>`;
  const ornamentItself = (el) => ornamentSelectors.findIndex((selector) => el.matches(selector));
  const ornamentAround = (el) => {
    const mark = el.closest('[lang]');
    return mark && mark !== document.documentElement ? ornamentItself(mark) : -1;
  };
  const texts = [];
  const lines = [];
  const marks = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
  // The walk begins at <body> itself: a mark or a label on it counts like one further in.
  for (let node = walker.currentNode; node; node = walker.nextNode()) {
    if (node.nodeType === Node.TEXT_NODE) {
      const el = node.parentElement;
      const text = tidy(node.nodeValue);
      if (text && !el.closest('script, style')) texts.push({ text, where: named(el), ornament: ornamentAround(el), menu: !!el.closest('#menu') });
      continue;
    }
    for (const attribute of ['aria-label', 'title', 'placeholder']) {
      const text = tidy(node.getAttribute(attribute) || '');
      if (text) texts.push({ text, where: `${attribute} of ${named(node)}`, ornament: ornamentAround(node), menu: !!node.closest('#menu') });
    }
    if (node.hasAttribute('lang') && ornamentItself(node) < 0) {
      marks.push({ where: named(node), lang: node.getAttribute('lang'), text: tidy(node.textContent) });
    }
  }
  const ornaments = ornamentSelectors.map((selector) => Array.from(document.querySelectorAll(selector), (el) => ({
    where: named(el), lang: el.getAttribute('lang'), text: tidy(el.textContent),
    hidden: el.getAttribute('aria-hidden') === 'true', plain: el.childElementCount === 0,
  })));
  const whole = (el) => {
    let text = '';
    let pieces = 0;
    let most = 0;       // the pieces of the child that holds the most of them
    for (const child of el.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) {
        text += child.nodeValue;
        if (child.nodeValue.trim()) pieces += 1;
      } else if (child.nodeType === Node.ELEMENT_NODE && !child.matches('script, style')) {
        const inner = whole(child);
        if (ornamentItself(child) < 0) {
          text += inner.text;
          pieces += inner.pieces;
          most = Math.max(most, inner.pieces);
        }
      }
    }
    if (pieces > 1 && pieces > most) lines.push({ text: tidy(text), where: named(el), ornament: ornamentAround(el) });
    return { text, pieces };
  };
  whole(document.body);
  const menu = document.querySelector('#menu');
  const active = document.activeElement;
  return {
    htmlLang: document.documentElement.lang,
    title: document.title,
    lang: window.__game.i18n.getLanguage(),
    texts,
    lines,
    ornaments,
    marks,
    fixed: list.map(({ selector, attribute }) => {
      const el = document.querySelector(selector);
      return el ? tidy(attribute ? el.getAttribute(attribute) || '' : el.textContent) : null;
    }),
    checked: Array.from(document.querySelectorAll('input[name="set-language"]:checked'), (el) => el.value),
    view: menu ? menu.dataset.view : '',
    focus: active && active !== document.body ? active.id || named(active) : '',
  };
}, [wanted, ORNAMENT_SELECTORS]);

/** What is wrong with a page read by readPage() that should be in `lang`: one line per fault. */
function wordingFaults(seen, lang, wanted) {
  const faults = [];
  const expect = (what, found, expected) => {
    if (found !== expected) faults.push(`${what} is ${quote(found)}, expected ${quote(expected)}`);
  };
  expect('the language in use', seen.lang, lang);
  expect('<html lang>', seen.htmlLang, HTML_LANG[lang]);
  expect('document.title', seen.title, wording(lang, 'common.title'));
  wanted.forEach(({ selector, attribute, expected }, i) => {
    expect(attribute ? `${attribute} of ${selector}` : selector, seen.fixed[i], expected);
  });
  if (seen.checked.length !== 1 || seen.checked[0] !== lang) {
    faults.push(`the language switch has ${seen.checked.length ? seen.checked.join(' and ') : 'no option'} checked, expected ${lang}`);
  }
  for (const { text, where } of seen.texts) {
    if (KEYS.has(text) || KEY_SHOWN.test(text)) faults.push(`a key in place of its string: ${quote(text)}, ${where}`);
  }

  // Every text in the language it is meant to be in: its ornament's, or else the page's.
  const set = ORNAMENTS[lang];
  const languageOf = (item) => (item.ornament < 0 ? lang : set[item.ornament].lang);
  const chineseBarred = (item) => lang !== CHINESE_LANGUAGE && languageOf(item) !== CHINESE_LANGUAGE && CHINESE.test(item.text);
  for (const item of seen.texts) {
    if (chineseBarred(item)) faults.push(`Chinese outside the marked ornaments: ${quote(item.text)}, ${item.where}`);
  }
  // Chinese that has just been named is not named again as the wording of an entry. Neither is a
  // line around a text or a line that has been: read from its first word it can match as well,
  // and it says nothing new. The lines come innermost first.
  const told = [];
  const judge = (item) => {
    if (languageOf(item) !== lang || chineseBarred(item)) return;
    const rule = FOREIGN_WORDING[lang].find(({ pattern }) => pattern.test(item.text));
    if (!rule) return;
    told.push(item.text);
    faults.push(`the ${rule.lang} wording of ${rule.key}: ${quote(shortened(item.text))}, ${item.where}`);
  };
  seen.texts.forEach(judge);
  for (const line of seen.lines) {
    if (!told.some((inner) => line.text.includes(inner))) judge(line);
  }

  set.forEach((ornament, i) => {
    const found = seen.ornaments[i];
    if (found.length !== 1) faults.push(`${found.length} elements match ${ornament.selector}, expected 1`);
    for (const el of found) {
      if (el.lang === null) faults.push(`the ornament ${el.where} has no lang mark, expected "${HTML_LANG[ornament.lang]}"`);
      else expect(`the lang mark of ${el.where}`, el.lang, HTML_LANG[ornament.lang]);
      if (ornament.reads !== undefined) {
        const [reads, expected] = [el.text, tidied(ornament.reads)].map((text) => (ornament.anyCase ? text.toLowerCase() : text));
        if (reads !== expected) faults.push(`the ornament ${el.where} reads ${quote(el.text)}, expected ${quote(tidied(ornament.reads))}${ornament.anyCase ? ' in any case' : ''}`);
      }
      if (ornament.picture && !el.plain) faults.push(`the ornament ${el.where} holds elements, expected its text alone`);
      if (ornament.picture && !el.hidden) faults.push(`the ornament ${el.where} is not hidden from a screen reader (aria-hidden)`);
      if (ornament.longest !== undefined) {
        if (!CHINESE_CHARACTERS_ONLY.test(el.text) || Array.from(el.text).length > ornament.longest) {
          faults.push(`the ornament ${el.where} reads ${quote(shortened(el.text))}, expected 1 to ${ornament.longest} Chinese characters and nothing else`);
        }
      }
    }
  });
  for (const mark of seen.marks) {
    faults.push(`marked lang="${mark.lang}" and none of the ${set.length} ornaments: ${mark.where} ${quote(shortened(mark.text))}`);
  }
  return faults;
}

const SHOWN_FAULTS = 4;
const listed = (faults) => faults.slice(0, SHOWN_FAULTS).join(' | ') + (faults.length > SHOWN_FAULTS ? ` | … ${faults.length - SHOWN_FAULTS} more` : '');

/**
 * The [i18n] lines the console has got since the last look: a key the tables do not have, an entry
 * asked for without its parameters, a language there is none of, a listener that threw.
 */
function reportedByI18n(pass) {
  const lines = pass.errors.slice(pass.heard).filter((line) => line.includes('[i18n]'));
  pass.heard = pass.errors.length;
  return lines.map((line) => `console: ${line}`);
}

/** One check: the page as it stands on `screen` is in `lang` (the session's own, unless it was just switched). */
async function checkWording(page, pass, screen, lang = session.lang) {
  const wanted = fixedWording(lang, screen, pass.touch);
  const seen = await readPage(page, wanted);
  const faults = wordingFaults(seen, lang, wanted).concat(reportedByI18n(pass));
  check(`${screen}: the page is in ${lang}`, faults.length === 0,
    faults.length ? listed(faults) : `${seen.texts.length} texts and ${seen.lines.length} lines read, ${wanted.length} elements held to their entries`);
}

// How the language is switched with the settings panel open. A player presses the option, and the
// focus is on it afterwards. Any other part of the game, or a tool, calls setLanguage(), and the
// panel follows without the focus moving (such a call is not the player's choice and is not kept).
const BY_CLICK = { what: 'a click on the switch', choose: (page, lang) => page.click(optionOf(lang)), focusMoves: true };
const BY_TAP = { what: 'a tap on the switch', choose: (page, lang) => page.tap(optionOf(lang)), focusMoves: true };
const BY_CALL = {
  what: 'a call of setLanguage()',
  choose: (page, lang) => page.evaluate((to) => { window.__game.i18n.setLanguage(to, { remember: false }); }, lang),
  focusMoves: false,
};

// The screens of the menu on which the language is switched, as fixedWording() names them: the
// settings panel, and the report of a run, which has no panel and is reached from outside only.
const PANEL = 'settings';
const REPORT = 'gameover';

/**
 * The language of the page switched to the other one and back, in the way `by`, on `screen`:
 * with the settings panel open, or on a screen without the panel. After each switch the menu
 * shows what it showed (the panel is still open, or still shut), the focus is where that way
 * leaves it, the switch has the language as its checked option, everything the page says is in
 * that language and an ornament that is a picture reads what it read; after the second the page
 * reads word for word as it did before the first.
 */
async function switchLanguageAndBack(page, pass, where, by, screen = PANEL) {
  const own = session.lang;
  const other = otherLanguage(own);
  const first = await readPage(page, []);
  let last = first;
  for (const lang of [other, own]) {
    stage = `${where}: switching to ${lang}`;
    await by.choose(page, lang);
    await frames(page);
    const wanted = fixedWording(lang, screen, pass.touch);
    last = await readPage(page, wanted);
    const faults = wordingFaults(last, lang, wanted).concat(reportedByI18n(pass));
    const panelShown = await visible(page, '#set-language');
    if (screen === PANEL) {
      if (last.view !== PANEL || !panelShown) faults.push(`the settings panel is not open any more (the menu shows "${last.view}")`);
    } else if (last.view !== first.view || panelShown) {
      faults.push(`the menu shows "${last.view}"${panelShown ? ' with the settings panel open' : ''}, and showed "${first.view}" with the panel shut`);
    }
    if (by.focusMoves && last.focus !== `set-language-${lang}`) faults.push(`the focus is on ${last.focus || 'nothing'}, expected the chosen option #set-language-${lang}`);
    if (!by.focusMoves && last.focus !== first.focus) faults.push(`the focus is on ${last.focus || 'nothing'}, and was on ${first.focus || 'nothing'}`);
    ORNAMENTS[lang].forEach((ornament, i) => {
      if (!ornament.picture) return;
      const [read, reads] = [first, last].map((seen) => seen.ornaments[i].map((el) => el.text).join(' | '));
      if (reads !== read) faults.push(`the ornament ${ornament.selector} reads ${quote(reads)} in ${lang}, and read ${quote(read)} before the switch: it is the same picture in every language`);
    });
    check(`${where}: ${by.what} puts the page in ${lang}, ${screen === PANEL ? 'the panel stays open' : 'the screen stays up'}, the focus ${by.focusMoves ? 'is on the choice' : 'stays where it was'}`,
      faults.length === 0, faults.length ? listed(faults) : `${last.texts.length} texts and ${last.lines.length} lines read`);
  }
  // Behind the title and behind a pause the game stands still, and the whole page must read as
  // before. Behind the report of a run it goes on (the infected keep moving, and a plate of the
  // HUD may get other words by their doing between two readings): there it is the menu, which
  // the report is part of, that must read as before.
  const steady = (seen) => (screen === REPORT ? seen.texts.filter((item) => item.menu) : seen.texts);
  const was = steady(first);
  const now = steady(last);
  const at = was.findIndex((item, i) => !now[i] || now[i].text !== item.text);
  let differs = '';
  if (at >= 0) differs = `text ${at + 1} of ${was.length} was ${quote(was[at].text)}, ${was[at].where}, and ${now[at] ? `is now ${quote(now[at].text)}` : 'is gone'}`;
  else if (now.length > was.length) differs = `${now.length - was.length} more text(s) than before, the first ${quote(now[was.length].text)}, ${now[was.length].where}`;
  else if (last.title !== first.title) differs = `document.title was ${quote(first.title)} and is now ${quote(last.title)}`;
  else if (last.htmlLang !== first.htmlLang) differs = `<html lang> was ${quote(first.htmlLang)} and is now ${quote(last.htmlLang)}`;
  check(`${where}: switching back gives the first wording again`, !differs, differs || `${was.length} texts, word for word`);
}

/**
 * Open the game in a browser of the session's language, run `body`, then report console errors.
 * Whatever happens (a step throws, the page stops answering), the browser and the server are
 * closed before the next pass. `body` gets the page and what the checks on its wording need:
 * the error lines so far, whether it is the touch page, and how many of the lines were looked at.
 */
async function runPass(name, openOptions, body) {
  const label = `${name}, ${session.lang}`;
  console.log(label);
  stage = `${label}: opening the page`;
  const startedAt = Date.now();
  let s = null;
  let watch = null;
  abandoned = false;
  try {
    s = await openGame({ ...openOptions, lang: session.lang });
    s.page.setDefaultTimeout(HANG_MS);
    watch = watchPage(s.page, HANG_MS);
    await Promise.race([body(s.page, { errors: s.errors, touch: openOptions.mobile === true, heard: 0 }), watch.hung]);
  } catch (err) {
    abandoned = true;
    record(`${label}: ran to the end`, false, `stopped at "${stage}": ${firstLine(err)}`);
  }
  if (watch) watch.stop();
  if (!s) return;
  const errs = realErrors(s.errors);
  record(`no console or page errors (${label})`, errs.length === 0, errs.slice(0, 6).join(' | '));
  if (errs.length > 6) console.log(`    … ${errs.length - 6} more`);
  stage = `${label}: closing the browser`;
  try { await s.close(); } catch (err) { record(`${label}: browser and server closed`, false, firstLine(err)); }
  console.log(`    took ${Math.round((Date.now() - startedAt) / 1000)} s`);
}

/**
 * Wait for the game, pick the low preset (software GL is fill-rate bound) and install the probe.
 * A page that reports an error and still has no game a little later is not waited for any longer.
 *
 * Each look is a single question to the page, waited for as long as the answer takes. The page
 * answers once per frame, and the title screen, still at the default preset, needs a third of a
 * second for one in software GL. A poll that must fit several answers inside a short cap of its
 * own, so as to get back to the error list, can miss a game that is there every time it tries.
 */
async function boot(page, { errors }) {
  stage = 'booting';
  const isUp = () => !!window.__game;
  let giveUpAt = Date.now() + HANG_MS;
  let errorSeen = false;
  let booted = await page.evaluate(isUp);
  while (!booted && Date.now() < giveUpAt) {
    if (!errorSeen && realErrors(errors).length > 0) {
      errorSeen = true;
      giveUpAt = Math.min(giveUpAt, Date.now() + BOOT_GRACE_MS);
    }
    await new Promise((resolve) => { setTimeout(resolve, BOOT_LOOK_MS); });
    booted = await page.evaluate(isUp);
  }
  check('game booted', booted, booted ? '' : realErrors(errors)[0] || `no window.__game after ${HANG_MS / 1000} s`);
  if (!booted) return false;
  // The game stores only what a player chooses or scores, so a new browser holds nothing yet and
  // its language decides. An entry here means that an earlier pass has reached this one, the
  // language it chose among what it stored; another language, that or a browser not followed.
  const begun = await page.evaluate(() => ({
    stored: Object.keys(window.localStorage), lang: window.__game.i18n.getLanguage(), pageDefault: document.documentElement.dataset.lang || '',
  }));
  check('nothing is stored when the pass begins', begun.stored.length === 0, begun.stored.length ? `found ${begun.stored.join(', ')}` : '');
  // A page built for one language starts in it whatever the browser asks for. Every check of
  // this session would then fail for that one reason: it is said once, and the session ends.
  if (begun.pageDefault && begun.lang !== session.lang) {
    session.builtFor = begun.lang;
    check(`this page is built for ${begun.lang}: test it with --lang ${begun.lang}`, false,
      `<html data-lang="${begun.pageDefault}">, so it does not follow the browser, which asks for ${session.lang}`);
    return false;
  }
  check(`the page comes up in the language of its browser, ${session.lang}`, begun.lang === session.lang, begun.lang === session.lang ? '' : `it came up in ${begun.lang}`);
  await page.evaluate(() => window.__game.ctx.events.emit('ui:setting', { key: 'quality', value: 'low' }));
  await installProbe(page);
  await frames(page);
  return true;
}

/** The spine's title as markup: its words and the elements they stand in. */
const spineMarkup = (page) => page.evaluate(() => document.querySelector('#menu-title').innerHTML);

/** The second game's stage alone, on a page that has played nothing (--road). */
async function roadPass(page, pass) {
  if (await boot(page, pass)) await roadStage(page, pass);
}

async function desktopPass(page, pass) {
  if (!(await boot(page, pass))) return;
  stage = 'title screen';
  let st = await snap(page);
  check('title screen is the first mode', st.mode === 'menu', `mode=${st.mode}`);
  check('start button visible', await visible(page, '#btn-start'));
  await checkWording(page, pass, 'title');
  await shot(page, 'desktop-title');

  if (session.live) {
    stage = 'title: the settings panel';
    await page.click('#btn-settings');
    check('title: the settings panel opens', await visible(page, '#set-language') && !(await visible(page, '#btn-start')));
    await switchLanguageAndBack(page, pass, 'title', BY_CLICK);
    await switchLanguageAndBack(page, pass, 'title, from outside', BY_CALL);
    await page.click('#btn-settings-back');
    check('title: the settings panel closes', !(await visible(page, '#set-language')) && await visible(page, '#btn-start'));
  }

  stage = 'starting a run';
  const spineOnTitle = await spineMarkup(page);
  await page.click('#btn-start');
  await frames(page);
  st = await snap(page);
  check('clicking start begins a run', st.mode === 'playing', `mode=${st.mode}`);
  // The menu fades out over the fight for a moment, and what fades is the title screen: its spine must not be set
  // again in another form on the way out (the English name loses its lockup and stands as one tall line if it is).
  const spineInPlay = await spineMarkup(page);
  check('the spine keeps the game\'s name as it stood on the title while the menu fades', spineInPlay === spineOnTitle, `on the title ${shortened(spineOnTitle)}, in the run ${shortened(spineInPlay)}`);
  check('player starts alive at full health', st.alive && st.health === st.maxHealth, `health=${st.health}/${st.maxHealth}`);
  const firstWeapon = await page.evaluate(() => window.__game.ctx.config.weaponOrder[0]);
  check('first weapon in hand', st.weapon === firstWeapon, `weapon=${st.weapon}`);
  check('start takes the pointer lock', st.look === 'pointerlock' && st.locked && st.lockHeld, `look=${st.look} locked=${st.locked}`);

  // The game drops mouse deltas for a moment after locking, so the first moves may not count.
  stage = 'mouse look under the lock';
  await page.mouse.move(400, 300);
  let turn = 0;
  for (let i = 1; i <= 10 && !(turn < -0.02); i++) {
    const before = (await snap(page)).turned;
    await page.mouse.move(400 + 40 * i, 300);
    await frames(page);
    turn = (await snap(page)).turned - before;
  }
  check('moving the mouse right turns the view right under the lock', turn < -0.02, `yaw ${fmt(turn)} rad`);
  await checkWording(page, pass, 'play');
  await shot(page, 'desktop-start');

  // --- fast-forward with the bot ---------------------------------------------------------
  stage = 'bot run';
  await page.evaluate((scale) => {
    const d = window.__game.debug;
    d.god = true; d.bot = true; d.timeScale = scale; d.renderEvery = 8;
  }, opt.scale);
  const t0 = Date.now();
  const realSeconds = () => Math.round((Date.now() - t0) / 1000);
  let last = '';
  let shotAt = 0;
  let lastKills = -1;
  let lastKillTime = 0;
  for (;;) {
    const done = await until(page, (n) => window.__game.ctx.state.mode !== 'playing' || (window.__smoke.events['wave:clear'] || 0) >= n, opt.waves, 3000);
    st = await snap(page);
    const line = `wave ${st.wave} ${st.phase} zombies=${st.zombies} left=${st.remaining} kills=${st.kills} score=${st.score} hp=${Math.round(st.health)} ${st.weapon}`;
    if (line !== last) { console.log(`    [${realSeconds()}s t=${st.time.toFixed(0)}] ${line}`); last = line; }
    if (done) break;
    if (st.kills !== lastKills || st.phase !== 'active') { lastKills = st.kills; lastKillTime = st.time; }
    if (st.time - lastKillTime > STALL_GAME_S) { console.log(`    no kill for ${STALL_GAME_S} s of game time — giving up`); break; }
    if (realSeconds() > opt.timeout) { console.log(`    --timeout ${opt.timeout} s reached — giving up`); break; }
    if (st.zombies >= 6 && shotAt < 2) { shotAt += 1; await shot(page, `desktop-fight-${shotAt}`); }
  }
  const seen = await page.evaluate(() => window.__smoke);
  console.log('    events:', JSON.stringify(seen.events));
  console.log('    spawned types:', JSON.stringify(seen.types), 'unlocked:', Object.keys(seen.weapons).join(',') || '-');
  check(`bot cleared ${opt.waves} wave(s)`, st.cleared >= opt.waves, `wave:clear x${st.cleared}, now wave ${st.wave} ${st.phase}`);
  check('zombies spawned and died', (seen.events['zombie:spawn'] || 0) > 0 && st.kills > 0, `spawned ${seen.events['zombie:spawn'] || 0}, kills ${st.kills}`);
  check('shots registered hits', st.shots > 0 && st.hits > 0, `shots ${st.shots}, hits ${st.hits}`);
  check('score increased', st.score > 0, `score ${st.score}`);
  check('still playing after the fast-forward', st.mode === 'playing', `mode=${st.mode}`);
  const half = await page.evaluate(() => window.__game.ctx.config.arena.half);
  check('player inside the arena', Math.abs(st.pos[0]) <= half && Math.abs(st.pos[2]) <= half && Number.isFinite(st.pos[1]), `pos=${st.pos.map((v) => v.toFixed(1))}`);
  // The crate is reported when it lands, a moment of game time after the wave was cleared.
  const crate = st.cleared > 0 && await until(page, () => window.__smoke.crates > 0);
  check('a supply crate landed after a cleared wave', crate, st.cleared > 0 ? '' : 'no wave was cleared');
  // A toast of the wave game in play is set as the released game sets it: each part in a span with the dot that
  // ends it, a space between two spans, and none of the journey's separators (which are a little narrower and
  // break elsewhere: with them a supply crate's toast was up to 5 px narrower than the released game's). The
  // toast is a supply crate's own, worded by the page as a crate words it.
  const crateParts = ['game.crate.supply', 'game.crate.ammo', 'game.crate.grenade'].map((key) => wording(session.lang, key));
  const waveToast = await page.evaluate((keys) => {
    const G = window.__game;
    const word = () => keys.map((key) => G.i18n.t(key)).join(G.i18n.t('game.crate.separator'));
    G.ctx.events.emit('pickup:collect', { kind: 'crate', position: { x: 0, y: 0.5, z: 0 }, label: word(), word });
    const rows = Array.from(document.querySelectorAll('#hud-toasts .toast-text')).filter((el) => el.textContent === word());
    const el = rows[rows.length - 1];
    return el ? { seps: el.querySelectorAll('.sep').length, nodes: Array.from(el.childNodes, (n) => (n.nodeType === 3 ? `"${n.nodeValue}"` : `<${n.tagName.toLowerCase()}>${n.textContent}</>`)) } : null;
  }, ['game.crate.supply', 'game.crate.ammo', 'game.crate.grenade']);
  check('a toast of the wave game is set as released: the dot with the part it ends, a space between, no separator of the journey\'s',
    !!waveToast && waveToast.seps === 0 && JSON.stringify(waveToast.nodes) === JSON.stringify([`<span>${crateParts[0]} ·</>`, '" "', `<span>${crateParts[1]} ·</>`, '" "', `<span>${crateParts[2]}</>`]),
    `${JSON.stringify(waveToast)}`);
  // The plates now hold what a fight leaves in them: counts, notices of loot and drops, a banner.
  await checkWording(page, pass, 'play after the waves');
  await shot(page, 'desktop-after-waves');

  // --- pause / resume --------------------------------------------------------------------
  stage = 'pausing with Esc';
  await page.evaluate(() => { const d = window.__game.debug; d.timeScale = 1; d.bot = false; });
  await page.keyboard.press('Escape');
  await untilMode(page, 'paused');
  st = await snap(page);
  check('Esc releases the pointer lock and pauses', st.mode === 'paused' && !st.locked && !st.lockHeld, `mode=${st.mode} locked=${st.locked}`);
  check('resume button visible while paused', await visible(page, '#btn-resume'));
  await checkWording(page, pass, 'pause');
  check(PAUSE_AS_RELEASED, await pauseLineAsReleased(page));
  await shot(page, 'desktop-pause');
  await frames(page, 3);
  check('time stands still while paused', (await snap(page)).time === st.time);

  stage = 'settings panel';
  await page.click('#btn-settings');
  check('settings panel opens', await visible(page, '#set-volume') && !(await visible(page, '#btn-resume')));
  await checkWording(page, pass, 'settings');
  await shot(page, 'desktop-settings');
  if (session.live) {
    await switchLanguageAndBack(page, pass, 'pause', BY_CLICK);
    stage = 'settings panel';
    check('time stands still while the language is switched', (await snap(page)).time === st.time);
  }
  await page.click('#btn-settings-back');
  check('settings panel closes', !(await visible(page, '#set-volume')) && await visible(page, '#btn-resume'));

  stage = 'resuming';
  await page.click('#btn-resume');
  const running = await until(page, (t) => window.__game.ctx.state.time > t, st.time);
  st = await snap(page);
  check('resume button resumes', st.mode === 'playing' && running, `mode=${st.mode}`);
  check('the pointer lock is held again after resuming', st.locked && st.lockHeld && st.look === 'pointerlock', `look=${st.look} locked=${st.locked}`);

  if (session.live) {
    // The run the language was switched in goes on as a run: its player walks and its gun fires.
    // The bot may have left the player against a wall and the gun empty or half way through a
    // reload, so the walk is from where every run starts and the gun gets the clicks a reload takes.
    stage = 'playing on after the switch';
    await page.evaluate(() => {
      const { player, world } = window.__game.ctx;
      player.pos.set(world.playerStart.x, 0, world.playerStart.z);
      player.yaw = world.playerStart.yaw;
    });
    await page.keyboard.down('KeyW');
    const went = await walkOver(page, HOLD_GAME_S);
    await page.keyboard.up('KeyW');
    check('after the switch in the pause menu W still walks ahead', went.ahead > MOVE_MIN_M, `${went.ahead.toFixed(2)} m ahead, ${went.right.toFixed(2)} m to the right`);
    const { width, height } = page.viewportSize();
    let clicks = 0;
    let shots = 0;
    while (shots === 0 && clicks < RELOAD_CLICKS) {
      clicks += 1;
      shots = await eventsAfter(page, 'weapon:fire', () => page.mouse.click(width / 2, height / 2));
    }
    check('after the switch in the pause menu a click still fires', shots > 0, `weapon:fire x${shots} after ${clicks} click(s)`);
    await checkWording(page, pass, 'play after the switch');
  }

  // --- cover from a blast ------------------------------------------------------------------
  // In one call, so that no frame passes: the same blast at the same distance, once with a container
  // between it and the player and once on open ground. The player is back in place before play goes on.
  stage = 'blast cover';
  const blast = await page.evaluate(() => {
    const g = window.__game;
    const { player, world } = g.ctx;
    const box = world.colliders.find((c) => c.tag === 'container' && c.minY === 0 && c.active);
    if (!box) return null;
    const alongX = box.maxX - box.minX > box.maxZ - box.minZ;
    const mid = alongX ? (box.minX + box.maxX) / 2 : (box.minZ + box.maxZ) / 2;
    const near = (alongX ? box.maxZ : box.maxX) + 1.2;      // the player, 1.2 m off one long side
    const far = (alongX ? box.minZ : box.minX) - 1.2;       // the blast, as far off the other
    const was = { x: player.pos.x, y: player.pos.y, z: player.pos.z, health: player.health, god: g.debug.god };
    const hurtBy = (px, pz, bx, bz) => {
      player.pos.set(px, 0, pz);
      player.health = player.maxHealth;
      g.ctx.explode({ x: bx, y: 0.2, z: bz }, { radius: 7, damage: 120, source: 'grenade' });
      return player.maxHealth - player.health;
    };
    g.debug.god = false;
    const behind = alongX ? hurtBy(mid, near, mid, far) : hurtBy(near, mid, far, mid);
    const start = world.playerStart;
    const open = hurtBy(start.x, start.z, start.x, start.z - (near - far));
    g.debug.god = was.god;
    player.pos.set(was.x, was.y, was.z);
    player.health = was.health;
    return { behind, open };
  });
  check('a container between them shelters the player from a blast', !!blast && blast.behind === 0 && blast.open > 0,
    blast ? `damage behind the container ${blast.behind}, on open ground ${blast.open.toFixed(1)}` : 'no container on the ground');

  // --- death → game over → restart ---------------------------------------------------------
  stage = 'death';
  const died = await page.evaluate(() => {
    const g = window.__game;
    g.debug.god = false;
    g.ctx.player.damage(g.ctx.player.maxHealth * 100, null, 'test');
    return !g.ctx.player.alive;
  });
  check('lethal damage kills the player', died);
  check('game over reached after dying', await untilMode(page, 'gameover'));
  st = await snap(page);
  check('game over releases the pointer lock', !st.locked && !st.lockHeld);
  check('play-again button visible', await visible(page, '#btn-again'));
  await checkWording(page, pass, 'gameover');
  await shot(page, 'desktop-gameover');
  if (session.live) {
    // The report stays up until a button is pressed, so it has to follow a switch like any other
    // screen. Its buttons are given the focus once their moment of grace is over, and a switch
    // must leave the focus alone: the switch waits for that moment, or it would see the focus move.
    stage = 'game over: the buttons taking input';
    const armed = await until(page, () => !document.querySelector('#menu').classList.contains('is-arming'));
    check('game over: the buttons take input after their moment of grace', armed);
    await switchLanguageAndBack(page, pass, 'game over', BY_CALL, REPORT);
  }
  stage = 'playing again';
  await page.click('#btn-again');
  await frames(page);
  st = await snap(page);
  check('play again starts a fresh run', st.mode === 'playing' && st.alive && st.health === st.maxHealth && st.kills === 0 && st.score === 0 && st.locked,
    `mode=${st.mode} health=${st.health} kills=${st.kills} score=${st.score} wave=${st.wave} locked=${st.locked}`);
  const spineAgain = await spineMarkup(page);
  check('play again: the spine is the game\'s name as it stands on the title', spineAgain === spineOnTitle, `on the title ${shortened(spineOnTitle)}, in the run ${shortened(spineAgain)}`);

  // --- quit to title ---------------------------------------------------------------------
  stage = 'quitting to the title';
  await page.evaluate(() => window.__game.pause());
  st = await snap(page);
  check('pause() pauses', st.mode === 'paused', `mode=${st.mode}`);
  await page.click('#btn-quit');
  await frames(page);
  st = await snap(page);
  check('quit returns to the title', st.mode === 'menu' && await visible(page, '#btn-start'), `mode=${st.mode}`);

  stage = 'starting with Enter';
  await page.keyboard.press('Enter');
  await frames(page);
  st = await snap(page);
  check('Enter on the title starts a run', st.mode === 'playing' && st.locked, `mode=${st.mode} locked=${st.locked}`);

  await roadStage(page, pass);
}

async function fallbackPass(page, pass) {
  if (!(await boot(page, pass))) return;
  const { width, height } = page.viewportSize();
  const cx = Math.round(width / 2);
  const cy = Math.round(height / 2);
  // Nothing but the mouse may turn the view or hurt the player here.
  await page.evaluate(() => { const d = window.__game.debug; d.noSpawn = true; d.god = true; d.renderEvery = 4; });

  stage = 'starting a run without the pointer lock';
  await page.click('#btn-start');
  await frames(page);
  let st = await snap(page);
  check('a run starts although the lock is refused', st.mode === 'playing', `mode=${st.mode}`);
  check('look mode is the free-cursor fallback', st.look === 'fallback' && !st.locked && !st.lockHeld, `look=${st.look} locked=${st.locked}`);
  const hint = await page.evaluate(() => window.__smoke.hint);
  const hintLines = HINT_WORDING.map((key) => wording(session.lang, key));
  const hintRight = hint === hintLines.join('\n');
  check('a hint explains the free-cursor look', hintRight,
    hintRight ? hint.replace(/\s+/g, ' ') : `it reads ${quote(hint)}, expected ${quote(hintLines.join('\n'))}`);
  await checkWording(page, pass, 'play');

  stage = 'free-cursor mouse look';
  await page.mouse.move(cx, cy);
  await frames(page);
  let before = await snap(page);
  await page.mouse.move(cx + 80, cy);
  await frames(page);
  st = await snap(page);
  check('moving the mouse right turns the view right', st.turned - before.turned < -0.02, `yaw ${fmt(st.turned - before.turned)} rad`);
  before = st;
  await page.mouse.move(cx + 80, cy - 50);
  await frames(page);
  st = await snap(page);
  check('moving the mouse up looks up', st.pitch - before.pitch > 0.02, `pitch ${fmt(st.pitch - before.pitch)} rad`);
  let turn = await turnOver(page, 0.25);
  check('the view rests while the cursor rests in the middle', Math.abs(turn.yaw) < 1e-3 && Math.abs(turn.pitch) < 1e-3, `yaw ${fmt(turn.yaw)} pitch ${fmt(turn.pitch)} rad`);

  stage = 'edge turning';
  await page.mouse.move(width - 2, cy);
  await frames(page);
  turn = await turnOver(page, 0.2);
  const further = await turnOver(page, 0.2);
  check('the cursor resting at the right edge keeps turning right', turn.yaw < -0.03 && further.yaw < -0.03, `yaw ${fmt(turn.yaw)} then ${fmt(further.yaw)} rad`);
  await page.mouse.move(1, cy);
  await frames(page);
  turn = await turnOver(page, 0.2);
  check('the cursor resting at the left edge keeps turning left', turn.yaw > 0.03, `yaw ${fmt(turn.yaw)} rad`);
  await page.mouse.move(cx, cy);
  await frames(page);
  turn = await turnOver(page, 0.2);
  check('turning stops when the cursor is back in the middle', Math.abs(turn.yaw) < 1e-3, `yaw ${fmt(turn.yaw)} rad`);

  stage = 'click to fire';
  await gunRaised(page);
  before = await snap(page);
  await page.mouse.click(cx, cy);
  const fired = await until(page, (n) => (window.__smoke.events['weapon:fire'] || 0) > n, before.fires);
  st = await snap(page);
  check('a click fires', fired && st.mode === 'playing' && st.look === 'fallback', `shots ${before.shots} → ${st.shots}, mode=${st.mode}`);

  // --- the keyboard ------------------------------------------------------------------------
  // The cursor rests in the middle, so the view keeps still and ahead stays where it is. Each key
  // turns a quarter from the one before: the speed left over from that one is across the way this
  // one is measured, and the eight walk two squares that end where they began.
  stage = 'movement keys';
  for (const [code, name, axis, sign] of [
    ['KeyW', 'W walks ahead', 'ahead', 1], ['KeyA', 'A walks left', 'right', -1],
    ['KeyS', 'S walks back', 'ahead', -1], ['KeyD', 'D walks right', 'right', 1],
    ['ArrowUp', 'the up arrow walks ahead', 'ahead', 1], ['ArrowLeft', 'the left arrow walks left', 'right', -1],
    ['ArrowDown', 'the down arrow walks back', 'ahead', -1], ['ArrowRight', 'the right arrow walks right', 'right', 1],
  ]) {
    await page.keyboard.down(code);
    const went = await walkOver(page, HOLD_GAME_S);
    await page.keyboard.up(code);
    check(name, went[axis] * sign > MOVE_MIN_M, `${went.ahead.toFixed(2)} m ahead, ${went.right.toFixed(2)} m to the right`);
  }
  await page.keyboard.down('ShiftLeft');
  await page.keyboard.down('KeyW');
  const dash = await walkOver(page, HOLD_GAME_S);
  await page.keyboard.up('KeyW');
  await page.keyboard.up('ShiftLeft');
  check('Shift with W sprints', dash.sprinting, `sprinting=${dash.sprinting}, ${dash.ahead.toFixed(2)} m ahead`);

  stage = 'jump, reload and grenade keys';
  let came = await eventsAfter(page, 'player:jump', () => page.keyboard.press('Space'));
  check('Space jumps', came === 1, `player:jump x${came}`);
  // The click above left the magazine one round short.
  came = await eventsAfter(page, 'weapon:reload', () => page.keyboard.press('KeyR'));
  check('R reloads', came === 1, `weapon:reload x${came}, magazine at ${(await snap(page)).mag}`);
  const slots = await fullKit(page);
  came = await eventsAfter(page, 'grenade:throw', () => page.keyboard.press('KeyG'));
  check('G throws a grenade', came === 1, `grenade:throw x${came}`);

  // The number keys are gone through beginning with the slot after the weapon in hand, so each of
  // them has a switch to make even when the one before it did nothing; Q and the wheel step from
  // wherever that leaves off.
  stage = 'weapon keys and the wheel';
  const count = slots.length;
  const back = (from) => (from + count - 1) % count;
  const key = (code) => () => page.keyboard.press(code);
  const wheel = (deltaY) => () => page.mouse.wheel(0, deltaY);
  const inHand = slots.indexOf((await snap(page)).weapon);
  const steps = slots.map((_, k) => (inHand + 1 + k) % count)
    .map((slot) => [`${slot + 1} takes the weapon in slot ${slot + 1}`, key(`Digit${slot + 1}`), () => slot]);
  steps.push(['Q steps back one weapon', key('KeyQ'), back]);
  steps.push(['the wheel turned down steps on one weapon', wheel(120), (from) => (from + 1) % count]);
  steps.push(['the wheel turned up steps back one weapon', wheel(-120), back]);
  for (const [name, act, to] of steps) {
    await weaponUp(page);
    const from = slots.indexOf((await snap(page)).weapon);
    came = await eventsAfter(page, 'weapon:switch', act);
    st = await snap(page);
    check(name, came === 1 && st.weapon === slots[to(from)], `weapon:switch x${came}, ${slots[from]} → ${st.weapon}`);
  }

  // The sights only come up once the weapon has, and G may have thrown the one grenade there was.
  stage = 'right and middle mouse buttons';
  await weaponUp(page);
  await page.mouse.down({ button: 'right' });
  await playOn(page, HOLD_GAME_S);
  st = await snap(page);
  await page.mouse.up({ button: 'right' });
  check('the right button held aims down the sights', st.aim > 0.5, `aiming ${fmt(st.aim)} of 1`);
  await fullKit(page);
  came = await eventsAfter(page, 'grenade:throw', () => page.mouse.click(cx, cy, { button: 'middle' }));
  check('the middle button throws a grenade', came === 1, `grenade:throw x${came}`);

  stage = 'pause keys';
  await page.keyboard.press('KeyP');
  check('P pauses', await untilMode(page, 'paused'));
  check('resume button visible while paused', await visible(page, '#btn-resume'));
  await checkWording(page, pass, 'pause');
  await page.keyboard.press('KeyP');
  await untilMode(page, 'playing');
  await frames(page, 3);
  st = await snap(page);
  check('P resumes, and the same press does not pause again', st.mode === 'playing', `mode=${st.mode}`);
  await page.keyboard.press('Escape');
  check('Esc pauses', await untilMode(page, 'paused'));
  await page.keyboard.press('Escape');
  await untilMode(page, 'playing');
  await frames(page, 3);
  st = await snap(page);
  check('Esc resumes without the lock', st.mode === 'playing' && st.look === 'fallback', `mode=${st.mode} look=${st.look}`);

  // After a menu the cursor has to enter the picture again before it steers.
  stage = 'mouse look after resuming';
  await page.mouse.move(cx + 20, cy);
  await frames(page);
  before = await snap(page);
  await page.mouse.move(cx + 100, cy);
  await frames(page);
  st = await snap(page);
  check('mouse look works again after resuming', st.turned - before.turned < -0.02, `yaw ${fmt(st.turned - before.turned)} rad`);
  await shot(page, 'fallback-play');
}

async function mobilePass(page, pass) {
  if (!(await boot(page, pass))) return;
  const controlsShown = () => page.evaluate(() => Array.from(document.querySelectorAll('#touch-root *')).filter((el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }).length);
  stage = 'title screen';
  let st = await snap(page);
  check('touch detected', st.look === 'touch' && await page.evaluate(() => window.__game.ctx.isTouch === true), `look=${st.look}`);
  check('no touch controls on the title screen', (await controlsShown()) === 0);
  await checkWording(page, pass, 'title');
  await shot(page, 'mobile-title');

  stage = 'starting a run';
  await page.evaluate(() => { const d = window.__game.debug; d.noSpawn = true; d.god = true; });
  await page.tap('#btn-start');
  await frames(page);
  st = await snap(page);
  check('tap on start begins a run', st.mode === 'playing', `mode=${st.mode}`);
  const shown = await controlsShown();
  check('touch controls shown during play', shown > 0, `${shown} element(s) on screen in #touch-root`);
  await checkWording(page, pass, 'play');

  const cdp = await page.context().newCDPSession(page);
  const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] });
  const tap = (role) => page.tap(`#touch-root .tc-${role}`);

  stage = 'look drag';
  const spot = await touchSpot(page, [0.62, 0.7, 0.55], [0.4, 0.3, 0.5]);
  check('the right half of the screen takes look drags', !!spot);
  if (spot) {
    const from = await snap(page);
    await touch('touchStart', spot.x, spot.y);
    for (let i = 1; i <= 4; i++) await touch('touchMove', spot.x - 25 * i, spot.y);
    await touch('touchEnd');
    await frames(page);
    st = await snap(page);
    check('dragging left on the right half turns the view left', st.turned - from.turned > 0.02, `yaw ${fmt(st.turned - from.turned)} rad`);
  }

  // The drag is longer than the stick travels at any size of its base, so it ends pushed all the way: a sprint.
  stage = 'move stick';
  const thumb = await touchSpot(page, [0.2, 0.3, 0.12], [0.6, 0.5, 0.7]);
  check('the left half of the screen takes the move stick', !!thumb);
  if (thumb) {
    await touch('touchStart', thumb.x, thumb.y);
    for (let i = 1; i <= 4; i++) await touch('touchMove', thumb.x, thumb.y - 25 * i);
    const went = await walkOver(page, HOLD_GAME_S);
    await touch('touchEnd');
    await frames(page);
    check('dragging up on the left half walks ahead', went.ahead > MOVE_MIN_M, `${went.ahead.toFixed(2)} m ahead, ${went.right.toFixed(2)} m to the right`);
    check('the stick pushed to its end sprints', went.sprinting, `sprinting=${went.sprinting}`);
  }

  stage = 'fire button';
  await gunRaised(page);
  const before = await snap(page);
  await tap('fire');
  const fired = await until(page, (n) => (window.__smoke.events['weapon:fire'] || 0) > n, before.fires);
  check('a tap on the fire button fires', fired, `shots ${before.shots} → ${(await snap(page)).shots}`);

  stage = 'jump, reload, grenade and weapon buttons';
  let came = await eventsAfter(page, 'player:jump', () => tap('jump'));
  check('the jump button jumps', came === 1, `player:jump x${came}`);
  // The shot above left the magazine one round short.
  came = await eventsAfter(page, 'weapon:reload', () => tap('reload'));
  check('the reload button reloads', came === 1, `weapon:reload x${came}, magazine at ${(await snap(page)).mag}`);
  const slots = await fullKit(page);
  came = await eventsAfter(page, 'grenade:throw', () => tap('grenade'));
  check('the grenade button throws a grenade', came === 1, `grenade:throw x${came}`);
  await weaponUp(page);
  const held = (await snap(page)).weapon;
  came = await eventsAfter(page, 'weapon:switch', () => tap('swap'));
  st = await snap(page);
  check('the weapon button takes the next weapon', came === 1 && st.weapon === slots[(slots.indexOf(held) + 1) % slots.length],
    `weapon:switch x${came}, ${held} → ${st.weapon}`);

  // The scope button is there only while a gun with a scope is in hand. A real tap raises the scope, and the
  // controls are then drawn over its black mask; a second tap lowers it; a switch of guns takes it down, and it
  // stays down when that gun comes back; a push of the stick into a run takes it down too, and the player runs.
  // (The switch here is to a gun without a scope, which never keeps it up anyway: test/touch-scope.test.js
  // switches between two guns that have one.)
  stage = 'scope button';
  const takeGun = async (id) => {
    for (let i = 0; i < slots.length && (await snap(page)).weapon !== id; i++) {
      await tap('swap');
      await weaponUp(page);
    }
    return (await snap(page)).weapon === id;
  };
  const scopeState = () => page.evaluate(() => {
    const { weapons, input } = window.__game.ctx;
    const el = document.querySelector('#touch-root .tc-scope');
    const z = (sel) => Number(getComputedStyle(document.querySelector(sel)).zIndex) || 0;
    return {
      aim: weapons.adsAmount, scoped: weapons.scoped === true, ads: input.state.ads === true, lit: !!el && el.classList.contains('is-on'),
      words: el ? el.textContent.trim() : null, name: el ? el.getAttribute('aria-label') : null, over: z('#touch-root') > z('#hud-root'),
    };
  });
  const guns = await page.evaluate(() => {
    const { weapons } = window.__game.ctx;
    return { scoped: weapons.slots.filter((s) => weapons.hasScope(s)).map((s) => s.id), plain: weapons.slots.filter((s) => !weapons.hasScope(s)).map((s) => s.id) };
  });
  check('some gun has a scope, and some none', guns.scoped.length > 0 && guns.plain.length > 0, `scope: ${guns.scoped.join(', ')}`);
  if (guns.scoped.length && guns.plain.length) {
    const plain = guns.plain.includes((await snap(page)).weapon) ? (await snap(page)).weapon : guns.plain[0];
    await takeGun(plain);
    check(`no scope button with the ${plain} in hand`, !(await visible(page, '#touch-root .tc-scope')));
    const scoped = guns.scoped[0];
    check(`the ${scoped} comes to hand by the weapon button`, await takeGun(scoped));
    check(`the scope button is there with the ${scoped} in hand`, await visible(page, '#touch-root .tc-scope'));
    await tap('scope');
    await playOn(page, REACT_GAME_S / 2);
    let sc = await scopeState();
    check('a tap on the scope button raises the scope', sc.ads && sc.aim > 0 && sc.scoped, `ads ${sc.ads}, aim ${fmt(sc.aim)}, scoped ${sc.scoped}`);
    check('the raised scope lights the button and turns its words', sc.lit && sc.words === wording(session.lang, 'game.touch.unscope') && sc.name === wording(session.lang, 'game.touch.unscopeName'),
      `lit ${sc.lit}, ${quote(sc.words)}, aria-label ${quote(sc.name)}`);
    check('through the scope the controls are drawn over its mask', sc.over);
    await tap('scope');
    await playOn(page, REACT_GAME_S / 2);
    sc = await scopeState();
    check('a second tap lowers it', !sc.ads && sc.aim === 0 && !sc.scoped && !sc.lit, `ads ${sc.ads}, aim ${fmt(sc.aim)}, scoped ${sc.scoped}`);
    await tap('scope');
    await playOn(page, REACT_GAME_S / 2);
    sc = await scopeState();
    check('a third tap raises it again', sc.ads && sc.aim > 0 && sc.scoped && sc.lit, `ads ${sc.ads}, aim ${fmt(sc.aim)}, scoped ${sc.scoped}`);
    await tap('swap');
    await weaponUp(page);
    sc = await scopeState();
    check('a switch of guns lowers it', !sc.ads && sc.aim === 0 && !sc.scoped, `${(await snap(page)).weapon} in hand: ads ${sc.ads}, aim ${fmt(sc.aim)}`);
    await takeGun(scoped);
    await playOn(page, REACT_GAME_S / 2);
    sc = await scopeState();
    check(`and it is still down when the ${scoped} comes back`, !sc.ads && sc.aim === 0 && !sc.lit, `ads ${sc.ads}, aim ${fmt(sc.aim)}`);
    if (thumb) {
      await tap('scope');
      await playOn(page, REACT_GAME_S / 2);
      const up = (await scopeState()).ads;
      await touch('touchStart', thumb.x, thumb.y);
      for (let i = 1; i <= 4; i++) await touch('touchMove', thumb.x, thumb.y - 25 * i);
      const went = await walkOver(page, HOLD_GAME_S);
      sc = await scopeState();
      await touch('touchEnd');
      await frames(page);
      check('the stick pushed into a run lowers it, and the player runs', up && !sc.ads && !sc.scoped && !sc.lit && went.sprinting,
        `up before ${up}; after the push: ads ${sc.ads}, aim ${fmt(sc.aim)}, sprinting ${went.sprinting}`);
    }
  }

  // A gun whose blast reaches the shooter is never fired unasked at a zombie that near: touch auto-fire
  // holds, and the test bot neither takes the launcher up there nor fires it; farther off both fire it.
  stage = 'launcher safe distance';
  for (let i = 0; i < slots.length && (await snap(page)).weapon !== 'launcher'; i++) {
    await tap('swap');
    await weaponUp(page);
  }
  const safe = await page.evaluate(() => window.__game.ctx.config.weapons.launcher.shell.safeDistance);
  const near = safe * 0.6;
  const far = safe + 5;
  const shotsAt = async (spots, bot) => {
    await launcherScene(page, spots, bot);
    await page.evaluate((on) => { window.__game.debug.bot = on; }, bot);
    await playOn(page, 2.5);
    return page.evaluate(() => window.__launcherShots);
  };
  const pack = (d) => [[0, d], [1.2, d + 0.5], [-1.2, d + 0.5]];
  let shots = await shotsAt([[0, near]], false);
  check(`touch auto-fire holds the launcher with a zombie under the crosshair ${near.toFixed(1)} m away`, shots === 0, `${shots} shot(s)`);
  shots = await shotsAt([[0, far]], false);
  check(`touch auto-fire fires the launcher at a zombie ${far} m away`, shots > 0, `${shots} shot(s)`);
  shots = await shotsAt(pack(near), true);
  check(`the test bot does not fire the launcher at a pack ${near.toFixed(1)} m away`, shots === 0, `${shots} shot(s)`);
  shots = await shotsAt(pack(far), true);
  check(`the test bot fires the launcher at a pack ${far} m away`, shots > 0, `${shots} shot(s)`);
  // The same pack with a wall nearer than the safe distance in between: the shell would go off on the wall.
  await page.evaluate(() => { window.__game.debug.bot = false; });
  await launcherScene(page, null, false);
  const cover = await coverSpot(page);
  check('the map has a wall to stand before, with open ground beyond it', !!cover);
  if (cover) {
    await page.evaluate(([x, z]) => { const P = window.__game.ctx.player; P.pos.x = x; P.pos.z = z; P.vel.set(0, 0, 0); }, [cover.x, cover.z]);
    shots = await shotsAt(pack(far), true);
    const pinned = await page.evaluate(() => window.__launcher.pins.filter(([zombie]) => zombie.alive).length);
    check(`the test bot does not fire the launcher at a pack ${far} m away behind a wall ${cover.wall.toFixed(1)} m ahead`,
      pinned === 3 && shots === 0, `${shots} shot(s), ${pinned} of 3 in the pack`);
  }
  await page.evaluate(() => { window.__game.debug.bot = false; });
  await launcherScene(page, null, false);

  stage = 'pause button';
  await tap('pause');
  check('the pause button pauses', await untilMode(page, 'paused'));
  check('touch controls hidden while paused', (await controlsShown()) === 0);
  await checkWording(page, pass, 'pause');
  check(PAUSE_AS_RELEASED, await pauseLineAsReleased(page));
  if (session.live) {
    // The buttons are not on screen behind the menu, but they are the ones that come back: their
    // names and words are read with the rest of the page after each choice.
    stage = 'pause: the settings panel';
    await page.tap('#btn-settings');
    check('pause: a tap opens the settings panel', await visible(page, '#set-language') && !(await visible(page, '#btn-resume')));
    await switchLanguageAndBack(page, pass, 'pause', BY_TAP);
    await page.tap('#btn-settings-back');
    check('pause: a tap closes the settings panel', !(await visible(page, '#set-language')) && await visible(page, '#btn-resume'));
    stage = 'pause button';
  }
  await page.tap('#btn-resume');
  await untilMode(page, 'playing');
  await frames(page, 3);
  st = await snap(page);
  check('tap on resume resumes', st.mode === 'playing' && (await controlsShown()) > 0, `mode=${st.mode}`);
  if (session.live) await checkWording(page, pass, 'play after the switch');

  stage = 'touch fight';
  await page.evaluate((scale) => {
    const d = window.__game.debug;
    d.noSpawn = false; d.bot = true; d.timeScale = scale; d.renderEvery = 8;
  }, opt.scale);
  check('the horde arrives and the bot kills on touch', await until(page, () => window.__game.snapshot().kills > 0), `kills ${(await snap(page)).kills}`);
  if (opt.shots) {
    // Only for the picture: a few of them in view, if that many come at once.
    await until(page, () => window.__game.snapshot().zombies >= 4, null, 20000);
    await shot(page, 'mobile-fight');
  }
  st = await snap(page);
  check('run still going on touch', st.mode === 'playing' && st.alive, `mode=${st.mode}`);

  await roadStage(page, pass);
}

// ---- the second game: The Road by Night ---------------------------------------------------------
const ROAD_KEY = 'zombie-night:campaign';
const ROAD_CHECKPOINT = 'market';     // the prologue's one checkpoint beyond its start
/** An entry of the tables with its parameters filled in. */
const filled = (lang, key, args) => wording(lang, key).replace(PARAMETER, (slot) => String(args[slot.slice(1, -1)]));
/** The title's line on a run that goes on: a page of four names the chapter with the place, a page of one the place. */
const goesOnLine = (lang, chapter, name) => tidied(filled(lang, FOUR ? 'campaign.title.continueAt' : 'campaign.title.continue', { chapter: wording(lang, `campaign.chapter.${chapter}`), name }));
/** The chapter's clock as the screens set it (src/hud.js formatTime). */
const clockText = (seconds) => { const t = seconds > 0 ? Math.floor(seconds) : 0; return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`; };
/** What an element reads, every run of white space as one space; null when there is none. */
const reads = (page, selector) => page.evaluate((sel) => { const el = document.querySelector(sel); return el ? el.textContent.replace(/\s+/g, ' ').trim() : null; }, selector);
/** What the second game says of itself, with what the screens and the storage hold of it. */
const road = (page) => page.evaluate((key) => {
  const G = window.__game; const ctx = G.ctx; const C = G.campaign; const s = C.snapshot();
  const raw = window.localStorage.getItem(key);
  const save = raw ? JSON.parse(raw) : null;
  const root = document.querySelector('#hud-root');
  const act = document.querySelector('#cg-act');
  const active = document.activeElement;
  return {
    game: ctx.game, mode: ctx.state.mode, screen: root.dataset.screen || '', end: root.dataset.end || '',
    chapter: s.chapter, clock: s.clock, guide: s.guide ? s.guide.key : null, use: s.use ? s.use.verb : null, doors: s.doors ? s.doors.steps : {},
    reached: s.checkpoint ? s.checkpoint.reached : null, resumed: s.checkpoint ? s.checkpoint.resumed : null, retries: s.checkpoint ? s.checkpoint.retries : null,
    coach: s.coach ? s.coach.line : null, health: ctx.player.health, boxes: s.survivor ? s.survivor.boxes : null, downs: s.survivor ? s.survivor.downs : null, downsAll: s.checkpoint ? s.checkpoint.downsAll : null,
    weapons: JSON.stringify(ctx.weapons.snapshot()), pos: [ctx.player.pos.x, ctx.player.pos.z],
    kept: save ? save.checkpoint : null, done: save ? Object.keys(save.chapters) : [], taught: save ? save.taught : [],
    act: act ? act.dataset.show || '' : '', focus: active && active !== document.body ? active.id : '',
    keys: Object.keys(window.localStorage),
  };
}, ROAD_KEY);
/** The stored checkpoint in the words the checks compare: who, with what, when. */
const carried = (kept) => (kept ? `health ${kept.survivors[0].health}, medicine ${kept.survivors[0].boxes}, ${JSON.stringify(kept.weapons)}, time ${kept.time}` : 'nothing stored');

/**
 * The end of a chapter that goes on to the bus: the run is put into the yard, the hall's south shutter down and
 * its north one up, and from there the door is worked as a player works it: the hand that sends the driver to
 * the wheel, the hand that gets in once it stands open (the engine's clock is set forward to its last try in
 * between), the scene, and a press that goes on from it. Ends as the result screen comes up; leaves who left
 * with the bus in window.__leftWith.
 */
async function leaveWithTheBus(page, pass, holdUse, untilRoad) {
  await page.evaluate(() => {
    const G = window.__game; const C = G.campaign;
    for (const [id, step] of [['gate', 4], ['shutterB', 0], ['shutterC', 1]]) C.setDoor(id, step);
    const { place } = C.part('bus');
    G.ctx.survivors.forEach((b, i) => { b.pos.set(place.x + [0, -3, 3, -5][i], 0, place.z + [1.1, 3, 3, 4][i]); });
    G.ctx.player.vel.set(0, 0, 0); G.ctx.player.yaw = 0; G.ctx.player.pitch = 0;
    window.__leftWith = null;
    G.ctx.events.on('campaign:end', (e) => { window.__leftWith = e.aboard || null; });
  });
  const atDoor = () => { const s = window.__game.campaign.snapshot(); const act = document.querySelector('#cg-act'); return !!s.use && s.use.id === 'bus' && !s.use.blocked && act.dataset.show === 'use'; };
  const askedAt = await untilRoad(atDoor);
  const asks = await page.evaluate(() => { const s = window.__game.campaign.snapshot(); return { key: s.use && s.use.verb, state: s.bus.state, name: s.use && s.use.who ? window.__game.i18n.t(`campaign.squad.name.${s.use.who}`) : '' }; });
  check('road: at the bus\'s door the prompt says who is to start it', askedAt && asks.state === 'waiting' && asks.name.length > 0 && (await reads(page, '#cg-verb')) === tidied(filled(session.lang, asks.key, { name: asks.name, who: asks.name })),
    `${quote(await reads(page, '#cg-verb'))}, for ${asks.name || 'nobody'} (${asks.key})`);
  check(`road: ${pass.touch ? 'the use button' : 'E'} held at the door sends the driver to the wheel`, await holdUse(() => window.__game.campaign.snapshot().bus.state !== 'waiting'));
  check('road: the driver sits at the wheel and is one of the four', await untilRoad(() => { const b = window.__game.campaign.snapshot().bus; return b.wheel && b.aboard.length === 1 && b.driver === b.aboard[0]; }));
  await shot(page, pass.touch ? 'mobile-road-bus' : 'desktop-road-bus');
  await page.evaluate(() => { const c = window.__game.campaign.part('bus').clock; const B = window.__game.ctx.config.campaign.bus; c.n = B.tries.length - 1; c.t = B.tries[c.n] - 0.2; });
  check('road: the engine catches and the door opens', await untilRoad(() => { const b = window.__game.campaign.snapshot().bus; return b.caught && b.state === 'open'; }));
  await page.evaluate(() => { const P = window.__game.ctx.player; const { place } = window.__game.campaign.part('bus'); P.pos.set(place.x, 0, place.z + 1.1); P.vel.set(0, 0, 0); });
  // (A page that draws only now and then goes straight on to the result: from here on every frame is drawn.)
  await page.evaluate(() => { window.__game.debug.renderEvery = 1; });
  await untilRoad(atDoor);
  check(`road: ${pass.touch ? 'the button' : 'the key'} held at the open door gets the player in`, await holdUse(() => window.__game.campaign.part('bus').safe));
  check('road: when everybody on their feet is in, the bus goes: its scene is up, with no screen over it', await untilRoad(() => document.querySelector('#hud-root').dataset.screen === 'scene'));
  await frames(page, 4);
  // (The first half second cannot be skipped.)
  await untilRoad(() => { const s = window.__game.campaign.scene(); return !!s && s.t > 0.8; });
  await shot(page, pass.touch ? 'mobile-road-scene' : 'desktop-road-scene');
  if (pass.touch) await page.touchscreen.tap(200, 200); else await page.keyboard.press('Space');
  check('road: a press goes on from the scene to the result', await untilRoad(() => document.querySelector('#hud-root').dataset.screen === 'chapterend'));
  await page.evaluate(() => { window.__game.debug.renderEvery = 8; });
}

/**
 * The second game on a page that has done its wave checks: from the title's button into the chapter, the
 * first shutter, a checkpoint, the pause screen, a chapter lost and taken up again, a chapter finished, and
 * what the title says after each and after the page is loaded again. The run is placed with the test
 * interface (window.__game.campaign) and not walked; every screen is worked as a player works it, with the
 * keyboard and mouse on a desktop page and with a finger on a touch page. The stage leaves nothing of the
 * second game in storage.
 */
async function roadStage(page, pass) {
  const startedAt = Date.now();
  const lang = session.lang;
  const press = (selector) => (pass.touch ? page.tap(selector) : page.click(selector));
  const untilRoad = (fn, arg) => until(page, fn, arg, 30000);
  const calm = () => page.evaluate(() => { const d = window.__game.debug; d.bot = false; d.god = true; d.noSpawn = true; d.timeScale = 1; d.renderEvery = 8; });
  /** The player stood at a place of the level, looking up the road. */
  const stand = (x, z) => page.evaluate(([px, pz]) => { const P = window.__game.ctx.player; P.pos.set(px, 0, pz); P.vel.set(0, 0, 0); P.yaw = 0; P.pitch = 0; }, [x, z]);
  /** The use control held, the key or the button under a finger, until `is` is true in the page; whether it came to be. */
  let cdp = null;
  const holdUse = async (is) => {
    if (pass.touch) {
      const at = await page.evaluate(() => { const b = document.querySelector('#touch-root .tc-use').getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; });
      cdp = cdp || await page.context().newCDPSession(page);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: at.x, y: at.y, id: 7 }] });
    } else await page.keyboard.down('KeyE');
    const came = await untilRoad(is);
    if (pass.touch) await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    else await page.keyboard.up('KeyE');
    return came;
  };
  /** The health a start at a stored checkpoint beyond the chapter's start gives: what was stored, and at least rules.resumeHealth (owner's decision D-2). */
  const least = await page.evaluate(() => window.__game.ctx.config.campaign.rules.resumeHealth);
  const gives = (kept) => Math.max(kept.survivors[0].health, least);
  /**
   * The guns such a start gives (owner's decision E-4), in the form the run's guns are read in: every gun that
   * was carried with its magazine full and, in reserve, what was stored and at least rules.resumeAmmo.magazines
   * magazines' worth, never more than the gun holds; an endless reserve endless; grenades and the gun in the
   * hand as stored.
   */
  const gunRules = await page.evaluate(() => {
    const c = window.__game.ctx.config;
    const guns = {};
    for (const id of Object.keys(c.weapons)) guns[id] = { mag: c.weapons[id].magSize, most: Number.isFinite(c.weapons[id].reserveMax) ? c.weapons[id].reserveMax : null };
    return { magazines: c.campaign.rules.resumeAmmo.magazines, guns };
  });
  const loaded = (kept) => JSON.stringify({ ...kept.weapons, guns: kept.weapons.guns.map((g) => ({
    id: g.id, mag: gunRules.guns[g.id].mag, reserve: g.reserve === null ? null : Math.max(g.reserve, Math.min(gunRules.guns[g.id].most, gunRules.magazines * gunRules.guns[g.id].mag)) })) });

  // --- the title, nothing stored ---------------------------------------------------------
  stage = 'road: the title';
  await calm();
  await page.evaluate(() => window.__game.ctx.events.emit('ui:quit', {}));
  await untilMode(page, 'menu');
  await frames(page);
  let r = await road(page);
  check('road: nothing of the second game is stored before it is played', !r.keys.includes(ROAD_KEY), `stored: ${r.keys.join(', ') || 'nothing'}`);
  // The companions' figures are in the scene for the length of a run of the second game and at no other time:
  // the objects named 'squad:...' (src/campaign/squadlook.js), and how many objects the scene holds.
  const figures = () => page.evaluate(() => {
    const G = window.__game; const names = []; let n = 0; let shown = 0;
    G.ctx.scene.traverse((o) => { n += 1; if (typeof o.name === 'string' && o.name.startsWith('squad:')) { names.push(o.name); if (o.isMesh && o.visible) shown += 1; } });
    return { names, n, shown, survivors: G.ctx.survivors.length, size: G.ctx.config.campaign.squad.size };
  });
  let drawn = await figures();
  check('road: no figure of a companion is in the scene of the wave game and its title', drawn.names.length === 0 && drawn.survivors === 1, `${drawn.names.join(', ') || 'none'}; ${drawn.survivors} in the wave game's list`);
  check('road: the title offers the second game from its beginning, and says what it is', await visible(page, '#btn-campaign') && (await reads(page, '#btn-campaign-line')) === tidied(wording(lang, TO_THE_BUS ? 'campaign.squad.title.aboutBus' : roadKey('campaign.title.about')))
    && await visible(page, '#btn-campaign-line') && !(await visible(page, '#btn-fresh')), `the button's second line reads ${quote(await reads(page, '#btn-campaign-line'))}`);
  // The wave game's record stands in the wave game's own button, under its name; with no record the line is empty.
  const recordLine = await page.evaluate(() => { const el = document.querySelector('#title-best'); return { inside: !!el && el.closest('button') === document.querySelector('#btn-start'), text: el ? el.textContent.trim() : null }; });
  await page.evaluate(() => window.__game.ctx.hud.showScreen('title', { best: { score: 4321, wave: 7 } }));
  await frames(page);
  const recordShown = await page.evaluate(() => { const el = document.querySelector('#title-best'); const b = el.getBoundingClientRect(); const own = document.querySelector('#btn-start').getBoundingClientRect();
    return { text: el.textContent.replace(/\s+/g, ' ').trim(), within: b.width > 0 && b.left >= own.left && b.right <= own.right && b.top >= own.top && b.bottom <= own.bottom }; });
  check('road: the wave game\'s record is read in the wave game\'s button', recordLine.inside && recordShown.within && recordShown.text.includes('4,321') && recordShown.text.includes('7'), `in the button: ${recordLine.inside}, within its box: ${recordShown.within}, it reads ${quote(recordShown.text)}`);
  await page.evaluate(() => window.__game.ctx.events.emit('ui:quit', {}));
  await untilMode(page, 'menu');
  await frames(page);
  // The card's rows for the second game, each as "what is pressed: what it does".
  const card = await page.evaluate(() => Array.from(document.querySelectorAll('#manual .keys-road'), (row) => Array.from(row.children, (el) => el.textContent.replace(/\s+/g, ' ').trim()).join(': ')));
  const cardWants = pass.touch ? [`${tidied(wording(lang, 'campaign.card.touch'))}: ${tidied(wording(lang, 'campaign.card.touchDoes'))}`]
    : [`E: ${tidied(wording(lang, 'campaign.card.use'))}`, `F: ${tidied(wording(lang, 'campaign.card.med'))}`];
  check('road: the controls card names the second game\'s two controls', JSON.stringify(card) === JSON.stringify(cardWants) && await visible(page, '#manual .keys-road'), `it reads ${JSON.stringify(card)}`);

  // The result screen's elements, counted before any chapter has ended on this page.
  const resultTree = () => page.evaluate(() => document.querySelector('#end-time').closest('section').querySelectorAll('*').length);
  const resultBefore = await resultTree();

  // --- into the chapter --------------------------------------------------------------------
  stage = 'road: starting the chapter';
  await press('#btn-campaign');
  check('road: the title\'s button starts the chapter', await untilRoad(() => window.__game.ctx.state.mode === 'playing' && window.__game.ctx.game === 'campaign' && window.__game.campaign.snapshot().state === 'playing'));
  await frames(page, 3);
  drawn = await figures();
  check('road: the companions walk with the player and are drawn: a figure for each, and their lamps', drawn.survivors === drawn.size && drawn.size === 4 && drawn.shown === 3
    && drawn.names.join() === 'squad:look,squad:zhou,squad:hui,squad:shitou,squad:glows', `${drawn.survivors} survivors, ${drawn.shown} figures shown: ${drawn.names.join(', ') || 'none'}`);
  // ---- the companions' guns ----
  // Each carries its gun with a full magazine; a blast at their feet asks nothing of their bodies
  // (no survivor's weapon harms a survivor, owner's decision H-2); and an infected put behind the
  // player, where the player does not look, is shot by a companion: a round of source 'squad'
  // whose streak starts at that companion's own gun, not at the player's.
  const gunsCarried = await page.evaluate(() => window.__game.campaign.snapshot().squad.map((m) => [m.id, m.gun, m.mag, m.reloading, m.target]));
  check('road: the companions carry the rifle, the shotgun and the SMG, each with a full magazine', JSON.stringify(gunsCarried) === JSON.stringify([['you', null, 0, false, null], ['zhou', 'rifle', 10, false, null], ['hui', 'shotgun', 6, false, null], ['shitou', 'smg', 30, false, null]]), JSON.stringify(gunsCarried));
  const blast = await page.evaluate(() => {
    const G = window.__game; const ctx = G.ctx; const K = ctx.config.campaign.squad;
    const mates = ctx.survivors.slice(1);
    let asked = 0;
    const kept = mates.map((b) => b.damage);
    mates.forEach((b, i) => { b.damage = (...args) => { asked += 1; return kept[i].apply(b, args); }; });
    const armed = K.armed;
    K.armed = true;
    const before = mates.map((b) => b.health);
    try {
      ctx.explode(mates[0].pos, { radius: 7, damage: 320, playerDamage: 0, source: 'grenade' });
    } finally {
      K.armed = armed;
      mates.forEach((b, i) => { b.damage = kept[i]; });
    }
    return { asked, before, after: mates.map((b) => b.health) };
  });
  check('road: a grenade\'s blast at a companion\'s feet harms no companion', blast.asked === 0 && JSON.stringify(blast.before) === JSON.stringify(blast.after), `their bodies were asked ${blast.asked} times; health ${blast.before.join(', ')} before, ${blast.after.join(', ')} after`);
  const shotAt = await page.evaluate(() => {
    const G = window.__game; const ctx = G.ctx; const P = ctx.player;
    const nav = G.campaign.chapter.fields.bySurvivor[0];
    // A walkable place 3.5 to 7 m from the player with a free line, behind them, and 2 m from every companion.
    let spot = null;
    for (let r = 3.5; r <= 7 && !spot; r += 0.5) {
      for (let a = 0; a < 24 && !spot; a++) {
        const x = P.pos.x + Math.cos((a * Math.PI) / 12) * r; const z = P.pos.z + Math.sin((a * Math.PI) / 12) * r;
        const ahead = (-Math.sin(P.yaw) * (x - P.pos.x) - Math.cos(P.yaw) * (z - P.pos.z)) / r;
        if (ahead > -0.3 || !nav.isWalkable(x, z) || !nav.hasLineOfSight(P.pos.x, P.pos.z, x, z)) continue;
        if (ctx.survivors.slice(1).some((b) => Math.hypot(b.pos.x - x, b.pos.z - z) < 2 || !nav.hasLineOfSight(b.pos.x, b.pos.z, x, z))) continue;
        spot = { x, z };
      }
    }
    if (!spot) return null;
    const z = ctx.zombies.spawn('walker', spot.x, spot.z, { hpMul: 50, speedMul: 0.001 }, { rise: false });
    const seen = { rounds: [], hits: 0, playerShots: 0, zombie: !!z };
    window.__squadShot = seen;
    seen.offs = [
      ctx.events.on('weapon:trace', (e) => { if (e.source === 'squad') seen.rounds.push({ who: e.who, index: e.index, gun: e.weaponId, from: [e.from.x, e.from.y, e.from.z] }); }),
      ctx.events.on('zombie:hit', (e) => { if (e.zombie === z && e.source === 'squad') seen.hits += 1; }),
      ctx.events.on('weapon:fire', () => { seen.playerShots += 1; }),
    ];
    seen.target = z;
    return spot;
  });
  if (shotAt) {
    const fired = await untilRoad(() => window.__squadShot.rounds.length >= 2 && window.__squadShot.hits >= 1);
    const told = await page.evaluate(() => {
      const G = window.__game; const ctx = G.ctx; const seen = window.__squadShot;
      for (const off of seen.offs) if (typeof off === 'function') off();
      if (seen.target) ctx.zombies.remove(seen.target);
      const r = seen.rounds[0] || null;
      const b = r ? ctx.survivors[r.index + 1] : null;
      const own = r ? Math.hypot(r.from[0] - b.pos.x, r.from[2] - b.pos.z) : null;
      const theirs = r ? Math.hypot(r.from[0] - ctx.player.pos.x, r.from[2] - ctx.player.pos.z) : null;
      delete window.__squadShot;
      return { rounds: seen.rounds.length, hits: seen.hits, playerShots: seen.playerShots, first: r, own, theirs, id: b ? b.id : null };
    });
    check('road: a companion shoots an infected the player does not look at: its round is the squad\'s, starts at its own gun and strikes; the player has not fired',
      fired && told.first !== null && told.first.who === told.id && told.own < 1.4 && told.theirs > 0.6 && told.first.from[1] > 0.8 && told.first.from[1] < 2 && told.playerShots === 0,
      told.first ? `${told.rounds} rounds, ${told.hits} hits; the first by ${told.first.who} with the ${told.first.gun}, its streak from ${told.own.toFixed(2)} m of its body and ${told.theirs.toFixed(2)} m of the player, ${told.first.from[1].toFixed(2)} m up` : `${told.rounds} rounds`);
    await untilRoad(() => window.__game.campaign.snapshot().squad.every((m) => m.target === null));
  } else {
    check('road: a companion shoots an infected the player does not look at: its round is the squad\'s, starts at its own gun and strikes; the player has not fired', false, 'no place behind the player was found to put an infected');
  }
  // squad: rules. A companion can be harmed (owner's decision H-1): a blow costs them their share
  // of it (rules.teammateDamageMul), the blow that would kill puts them on the ground with the
  // first bar, and with nothing awake about somebody lifts them: they stand with rules.liftHealth.
  const fall = await page.evaluate(() => {
    const G = window.__game; const ctx = G.ctx;
    const seen = window.__squadFall = { facts: [], offs: [] };
    for (const name of ['campaign:squad:hurt', 'campaign:squad:down', 'campaign:squad:lift']) {
      seen.offs.push(ctx.events.on(name, (e) => seen.facts.push([name.slice(15), e.who || e.whom, e.phase || null, e.by || null])));
    }
    const b = ctx.survivors[2];
    const before = b.health;
    const dealt = b.damage(40, b.pos, 'acid');
    b.damage(5000, b.pos, 'acid');
    return { id: b.id, before, dealt, health: b.health, downed: b.downed, alive: b.alive };
  });
  const lay = await untilRoad(() => { const m = window.__game.campaign.snapshot().squad[2]; return m.down === true && m.doing === 'down'; });
  const onGround = await page.evaluate(() => { const m = window.__game.campaign.snapshot().squad[2]; return { down: m.down, dead: m.dead, health: m.health, bar: m.bar, barMax: m.barMax, downs: m.downs, doing: m.doing }; });
  check('road: a companion who is struck loses their share of the blow; the blow that would kill puts them on the ground, alive, with the first bar',
    lay && Math.abs(fall.dealt - 40 * CONFIG.campaign.rules.teammateDamageMul) < 1e-6 && fall.dealt < 40 && fall.health === 1 && fall.downed === true && fall.alive === true && onGround.barMax === 40 && onGround.bar > 30 && onGround.bar <= 40 && onGround.downs === 1 && onGround.doing === 'down',
    `${fall.id}: ${fall.dealt} of 40 taken at ${fall.before} health; then down ${onGround.down}, health ${onGround.health}, bar ${onGround.bar.toFixed(1)} of ${onGround.barMax} s`);
  // The player steps beside them (on a side where nothing lies to be taken): the prompt says what
  // the use control would do, in the page's language. Then the player is back where they stood.
  const besideMate = await page.evaluate(() => {
    const G = window.__game; const ctx = G.ctx; const P = ctx.player; const b = ctx.survivors[2];
    const nav = G.campaign.chapter.fields.bySurvivor[0];
    const lying = G.campaign.part('items').lying;
    const was = [P.pos.x, P.pos.z];
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1], [0.7, 0.7], [-0.7, 0.7], [0.7, -0.7], [-0.7, -0.7]]) {
      const x = b.pos.x + dx; const z = b.pos.z + dz;
      if (!nav.isWalkable(x, z) || lying.some((t) => Math.hypot(t.x - x, t.z - z) < 2.2)) continue;
      P.pos.set(x, 0, z); P.vel.set(0, 0, 0);
      return { was, at: [x, z] };
    }
    return { was, at: null };
  });
  const mateNamed = besideMate.at !== null && await untilRoad(() => window.__game.campaign.snapshot().use.id === 'mate:hui');
  const mateVerb = await reads(page, '#cg-verb');
  const mateHow = await reads(page, '#cg-how');
  await page.evaluate(([x, z]) => { const P = window.__game.ctx.player; P.pos.set(x, 0, z); P.vel.set(0, 0, 0); }, besideMate.was);
  check('road: beside a companion on the ground the prompt says to lift them, by their name, and how, in the page\'s language',
    mateNamed && mateVerb === tidied(wording(lang, 'campaign.squad.use.lift').replace('{name}', wording(lang, 'campaign.squad.name.hui'))) && mateHow === tidied(wording(lang, pass.touch ? 'campaign.prompt.touchStill' : 'campaign.prompt.still')), `${quote(mateVerb)} ${quote(mateHow)}`);
  // Waited for by the game's clock, 20 s of it: on a busy machine the five the lift takes can be more than a minute.
  const liftDone = () => { const m = window.__game.campaign.snapshot().squad[2]; return !m.down && window.__squadFall.facts.some((f) => f[0] === 'lift' && f[2] === 'done'); };
  const liftBy = await page.evaluate(() => window.__game.campaign.snapshot().time + 20);
  await until(page, (t) => window.__game.campaign.snapshot().time > t || window.__squadFall.facts.some((f) => f[0] === 'lift' && f[2] === 'done'), liftBy, 240000);
  const up = await page.evaluate(liftDone);
  const stood = await page.evaluate(() => {
    const G = window.__game; const seen = window.__squadFall;
    for (const off of seen.offs) if (typeof off === 'function') off();
    delete window.__squadFall;
    const m = G.campaign.snapshot().squad[2];
    const done = seen.facts.find((f) => f[0] === 'lift' && f[2] === 'done') || null;
    const row = { health: m.health, down: m.down, dead: m.dead, by: done ? done[3] : null, whom: done ? done[1] : null, said: seen.facts.map((f) => f[0] + (f[2] ? ':' + f[2] : '')).join(' ') };
    // The run goes on with everybody whole.
    const b = G.ctx.survivors[2];
    b.heal(b.maxHealth);
    const rec = G.campaign.part('squad').records()[1];
    if (rec) rec.downs = 0;
    return row;
  });
  check('road: a companion on the ground is lifted, by another companion or by the player beside them, and stands with 25 health',
    up && stood.health === 25 && stood.down === false && stood.dead === false && stood.whom === fall.id && stood.by !== null && stood.by !== fall.id,
    `lifted by ${stood.by}; health ${stood.health}; said: ${stood.said}`);
  r = await road(page);
  const goal = await reads(page, '#cg-goal-text');
  check('road: the objective is on screen in the page\'s language', r.guide !== null && goal === tidied(wording(lang, r.guide)) && await page.evaluate(() => document.querySelector('#cg-goal').classList.contains('is-on')),
    `${r.guide}: ${quote(goal)}`);
  check('road: a run that begins stores the chapter\'s start', !!r.kept && r.kept.id === 'start' && r.reached === 'start', carried(r.kept));
  // The hint at the foot is the second game's own, with its two keys, or the thumbs' on a touch page.
  const hint = await reads(page, '#hud-coach');
  const hintOn = await page.evaluate(() => { const el = document.querySelector('#hud-coach'); return el.classList.contains('is-on') && el.classList.contains('is-road') && !el.classList.contains('is-line'); });
  check('road: the first-run hint is the second game\'s, in the page\'s language', hintOn && hint === tidied(wording(lang, pass.touch ? 'campaign.hint.touch' : 'campaign.hint.keys')), quote(hint));
  if (pass.touch) {
    const names = await page.evaluate(() => ['use', 'med'].map((role) => { const el = document.querySelector(`#touch-root .tc-${role}`); return el ? [el.getAttribute('aria-label'), el.textContent.replace(/\s+/g, ' ').trim()] : null; }));
    check('road: the two held buttons are up, named in the page\'s language', JSON.stringify(names) === JSON.stringify([
      [wording(lang, 'campaign.touch.useName'), wording(lang, 'campaign.touch.use')], [wording(lang, 'campaign.touch.medName'), wording(lang, 'campaign.touch.med')]]), JSON.stringify(names));
  }

  // --- the first shutter -------------------------------------------------------------------
  stage = 'road: the first shutter';
  const chain = await page.evaluate(() => window.__game.campaign.chapter.level.doors.shutterA.chain.stand);
  // Nobody leaves the first room without its gun (owner's decision E-5). Beside the chain, a
  // metre to the side of where one stands to pull it, the gun on the table is out of reach: the
  // chain refuses, says why in the page's language, and standing there raises nothing.
  const room = await page.evaluate(() => {
    const C = window.__game.campaign; const c = C.chapter.level.doors.shutterA.chain;
    const gun = C.part('items').lying.find((thing) => thing.kind === 'gun' && thing.zone === C.chapter.level.start.zone);
    return { beside: { x: c.x - 1, z: c.stand.z }, gun: gun ? { id: gun.id, x: gun.x, z: gun.z } : null, gear: C.snapshot().items.gear };
  });
  check('road: the first room lists its gun first among what lies untaken', !!room.gun && !!room.gear && room.gear.gun === true && room.gear.left.length > 0 && room.gear.left[0].id === room.gun.id,
    `gear ${JSON.stringify(room.gear)}`);
  await stand(room.beside.x, room.beside.z);
  const refuses = await untilRoad(() => { const u = window.__game.campaign.snapshot().use; return u.id === 'shutterA' && u.refused === 'gear' && document.querySelector('#cg-act').dataset.show === 'use'; });
  await frames(page, 2);
  const why = await reads(page, '#cg-how');
  check('road: with the gun on the table the chain refuses, and the prompt says to take the gun first', refuses && why === tidied(wording(lang, 'campaign.use.gear'))
    && await page.evaluate(() => document.querySelector('#cg-use').classList.contains('is-refused')), `the prompt reads ${quote(why)}`);
  // One second of the run beside it: a chain that did not refuse would have begun to rise after
  // 0.4 s of standing. (No longer than that: the first-run hint at the foot of the screen lasts ten
  // seconds of play, and the checks of the medicine box below count on meeting it.)
  const since = await page.evaluate(() => window.__game.campaign.snapshot().time);
  await untilRoad((t0) => window.__game.campaign.snapshot().time >= t0 + 1, since);
  const stuck = await page.evaluate(() => { const s = window.__game.campaign.snapshot(); return { step: s.doors.steps.shutterA, working: s.doors.working, ring: s.use.progress, refused: s.use.refused, clock: s.clock, stood: s.time }; });
  check('road: ... and standing at it raises nothing', stuck.step === 0 && stuck.working === null && stuck.ring === 0 && stuck.refused === 'gear' && stuck.clock === 0 && stuck.stood >= since + 1,
    `${JSON.stringify(stuck)}, beside the chain since ${fmt(since)} s`);
  // The gun is taken by walking to it; then the chain is a chain.
  if (room.gun) await stand(room.gun.x, room.gun.z + 0.5);
  check('road: the gun is taken from the table', await untilRoad(() => { const g = window.__game.campaign.snapshot().items.gear; return !!g && g.gun === false; }),
    `gear ${JSON.stringify(await page.evaluate(() => window.__game.campaign.snapshot().items.gear))}, ${fmt(await page.evaluate(() => window.__game.campaign.snapshot().time))} s into the run`);
  await stand(chain.x, chain.z);
  check('road: at the chain a prompt comes up', await untilRoad(() => window.__game.campaign.snapshot().use.id !== null && document.querySelector('#cg-act').dataset.show === 'use'));
  check('road: with the gun taken the chain no longer refuses', await untilRoad(() => window.__game.campaign.snapshot().use.refused === null && !document.querySelector('#cg-use').classList.contains('is-refused')));
  // The tin and the box still lie on the other table: standing at the chain raises nothing, and the prompt
  // asks for the use control alone (a walk raised the shutter by standing there to read, and left without the box).
  const stoodAt = await page.evaluate(() => window.__game.campaign.snapshot().time);
  await untilRoad((t0) => window.__game.campaign.snapshot().time >= t0 + 1.5, stoodAt);
  const waits = await page.evaluate(() => { const s = window.__game.campaign.snapshot(); return { still: s.use.still, ring: s.use.progress, by: s.use.by, step: s.doors.steps.shutterA, left: s.items.gear.left.length, speed: s.use.speed }; });
  const how = await reads(page, '#cg-how');
  const holdKey = pass.touch ? 'campaign.prompt.touchHold' : 'campaign.prompt.hold';
  check('road: while things of the room lie untaken, standing at its chain raises nothing and the prompt asks for the held control',
    waits.still === false && waits.ring === 0 && waits.by === null && waits.step === 0 && waits.left === 2 && how === tidied(wording(lang, holdKey)),
    `${JSON.stringify(waits)}; the prompt's second line ${quote(how)}, wanted ${quote(tidied(wording(lang, holdKey)))}`);
  r = await road(page);
  const verb = await reads(page, '#cg-verb');
  check('road: the prompt is in the page\'s language', r.use !== null && verb === tidied(wording(lang, r.use)), `${r.use}: ${quote(verb)}`);
  await checkWording(page, pass, 'road: play');
  await shot(page, pass.touch ? 'mobile-road' : 'desktop-road');
  await page.evaluate(() => { window.__game.debug.timeScale = 4; });
  const risen = await holdUse(() => window.__game.campaign.snapshot().doors.steps.shutterA > 0);
  await page.evaluate(() => { window.__game.debug.timeScale = 1; });
  check(`road: holding ${pass.touch ? 'the use button' : 'E'} raises the first shutter`, risen, `shutterA at step ${(await road(page)).doors.shutterA}`);
  check('road: the chapter\'s clock runs from then', await untilRoad(() => window.__game.campaign.snapshot().clock > 0));

  // --- a medicine box, and the coach line it brings ----------------------------------------
  stage = 'road: the medicine box';
  const box = await page.evaluate(() => { const t = window.__game.campaign.part('items').lying.find((thing) => thing.kind === 'box' && thing.zone === 'shelterA'); return t ? { x: t.x, z: t.z } : null; });
  check('road: a medicine box lies in the first shelter', !!box);
  if (box) {
    await stand(box.x, box.z + 0.5);
    // The line waits its turn: the hint of the first run and the toast of the box are read first. While they are
    // up, no line is; the wait is run at four times the clock's pace.
    await untilRoad(() => window.__game.campaign.snapshot().survivor.boxes === 1);
    await frames(page, 2);
    const early = await page.evaluate(() => ({ telling: window.__game.ctx.hud.telling(), line: window.__game.campaign.snapshot().coach.line, waiting: window.__game.campaign.snapshot().coach.waiting,
      shown: document.querySelector('#hud-coach').classList.contains('is-line') }));
    check('road: while the hint and the toast of the box are up, the line about the box waits', early.telling === true && early.line === null && early.waiting.includes('box') && !early.shown,
      `something is being told: ${early.telling}; line ${early.line}, waiting ${early.waiting.join(', ') || 'none'}`);
    await page.evaluate(() => { window.__game.debug.timeScale = 4; });
    check('road: the box is taken, and the first-run line about it comes up', await untilRoad(() => { const s = window.__game.campaign.snapshot(); return s.survivor.boxes === 1 && s.coach.line === 'box'; }),
      `medicine ${(await road(page)).boxes}, line ${(await road(page)).coach}`);
    await page.evaluate(() => { window.__game.debug.timeScale = 1; });
    await frames(page, 2);
    const line = await reads(page, '#hud-coach');
    const lineOn = await page.evaluate(() => { const el = document.querySelector('#hud-coach'); return el.classList.contains('is-on') && el.classList.contains('is-line'); });
    // (Among four it is the sentence that says the box can be given; a page of a run of one keeps the prologue's.)
    check('road: the line is on screen in the page\'s language', lineOn && line === tidied(wording(lang, coachKey('box', pass.touch, FOUR))), quote(line));
    // A toast counts as told for its 2.8 s on the run's clock and fades on the real one, and this wait ran the run's
    // clock at four times its pace: a toast of the wait is given the rest of its real seconds (the line stays up
    // 6 s of the run's clock, which now runs at its own pace), and then nothing may be up beside the line. A
    // companion's words stand in the same rows and are no toast: somebody may speak while a line is up (they bear
    // the companion's shape before them).
    const faded = await until(page, () => Array.from(document.querySelectorAll('#hud-toasts .toast-body')).every((el) => el.textContent.trim() === '' || el.querySelector('.toast-icon .cg-shape') || !(getComputedStyle(el).opacity > 0.05) || !(el.getBoundingClientRect().height > 1)), null, 3200);
    const alone = await page.evaluate(() => ({ telling: window.__game.ctx.hud.telling(), covered: document.querySelector('#hud-coach').classList.contains('is-covered'),
      still: document.querySelector('#hud-coach').classList.contains('is-on') && window.__game.campaign.snapshot().coach.line === 'box',
      toasts: Array.from(document.querySelectorAll('#hud-toasts .toast-body')).filter((el) => el.textContent.trim() !== '' && !el.querySelector('.toast-icon .cg-shape') && getComputedStyle(el).opacity > 0.05 && el.getBoundingClientRect().height > 1).map((el) => el.textContent.replace(/\s+/g, ' ').trim()) }));
    check('road: ... with no toast and no new-weapon plate up beside it', faded && alone.telling === false && !alone.covered && alone.toasts.length === 0 && alone.still,
      `something else is being told: ${alone.telling}; toasts on screen: ${alone.toasts.length ? JSON.stringify(alone.toasts) : 0}; the line still up: ${alone.still}`);
  }

  // --- a checkpoint beyond the start ---------------------------------------------------------
  stage = 'road: the checkpoint';
  // What the run carries there is made unlike a fresh run's, so that a start from the checkpoint can be told from one.
  await page.evaluate(() => {
    const { ctx } = window.__game;
    ctx.debug.god = false; ctx.player.damage(38, null, 'acid'); ctx.debug.god = true;
    ctx.weapons.unlock('shotgun');
    ctx.weapons.addGrenades(1);
    ctx.weapons.current.mag = Math.max(1, ctx.weapons.current.mag - 3);
  });
  const market = await page.evaluate((id) => { const cp = window.__game.campaign.chapter.level.checkpoints.find((c) => c.id === id); return { x: cp.spawn[0].x, z: cp.spawn[0].z, zh: cp.zh, en: cp.en }; }, ROAD_CHECKPOINT);
  await stand(market.x, market.z);
  check('road: passing the market\'s north door stores a checkpoint', await untilRoad((id) => window.__game.campaign.snapshot().checkpoint.reached === id, ROAD_CHECKPOINT));
  r = await road(page);
  const kept = r.kept;
  check('road: the checkpoint holds the run as it stood', !!kept && kept.id === ROAD_CHECKPOINT && kept.survivors[0].health === r.health && kept.survivors[0].boxes === r.boxes
    && JSON.stringify(kept.weapons) === r.weapons && kept.time > 0 && kept.time <= r.clock, `${carried(kept)}; the run: health ${r.health}, medicine ${r.boxes}, ${r.weapons}, time ${r.clock}`);
  const place = market[lang];

  // --- pause and resume -----------------------------------------------------------------------
  stage = 'road: pause';
  if (pass.touch) await page.tap('#touch-root .tc-pause'); else await page.keyboard.press('KeyP');
  check('road: the run pauses', await untilMode(page, 'paused'));
  await frames(page);
  r = await road(page);
  const pauseLine = await reads(page, '#pause-sub');
  check('road: the pause screen shows the time so far', pauseLine !== null && pauseLine.endsWith(tidied(filled(lang, 'campaign.pause.time', { time: clockText(r.clock) }))), `${quote(pauseLine)}, the clock at ${fmt(r.clock)} s`);
  const pauseButtons = {};
  for (const id of ['btn-resume', 'btn-pause-retry', 'btn-chapter', 'btn-restart', 'btn-settings', 'btn-quit']) pauseButtons[id] = await visible(page, `#${id}`);
  check('road: its buttons are resume, retry from checkpoint, restart chapter, settings and quit', JSON.stringify(pauseButtons) === JSON.stringify({
    'btn-resume': true, 'btn-pause-retry': true, 'btn-chapter': true, 'btn-restart': false, 'btn-settings': true, 'btn-quit': true }), JSON.stringify(pauseButtons));
  // Each of the two ways back says what it costs, under its name, before it is pressed (and without a pointer over it).
  const startName = await page.evaluate((zh) => { const cp = window.__game.campaign.chapter.level.checkpoints.find((c) => c.id === 'start'); return zh ? cp.zh : cp.en; }, lang === 'zh');
  const costs = [await reads(page, '#pause-retry-cost'), await reads(page, '#pause-restart-cost')];
  const costsWanted = [tidied(filled(lang, 'campaign.pause.retryCost', { name: place })), tidied(filled(lang, 'campaign.pause.restartCost', { name: startName }))];
  check('road: each way back says its cost before the press', JSON.stringify(costs) === JSON.stringify(costsWanted) && await visible(page, '#pause-retry-cost') && await visible(page, '#pause-restart-cost'),
    `${JSON.stringify(costs)}, expected ${JSON.stringify(costsWanted)}`);
  check('road: the resume button has the focus', r.focus === 'btn-resume', `focus on ${r.focus || 'nothing'}`);
  await checkWording(page, pass, 'road: pause');
  await shot(page, pass.touch ? 'mobile-road-pause' : 'desktop-road-pause');
  // A setting changed here is stored where a wave run stores it, and the run's own key is left as it was.
  const storedBefore = await page.evaluate(() => ({ settings: window.localStorage.getItem('zombie-night:settings'), road: window.localStorage.getItem('zombie-night:campaign') }));
  await press('#btn-settings');
  const panelOpen = await visible(page, '#set-invert-y') && !(await visible(page, '#btn-resume'));
  await press('#set-invert-y');
  await frames(page);
  const storedAfter = await page.evaluate(() => ({ settings: window.localStorage.getItem('zombie-night:settings'), road: window.localStorage.getItem('zombie-night:campaign'),
    inUse: window.__game.ctx.settings.invertY }));
  const was = storedBefore.settings ? JSON.parse(storedBefore.settings).invertY === true : false;
  check('road: a setting changed on its pause screen is stored under the settings\' key', panelOpen && storedAfter.settings !== null && JSON.parse(storedAfter.settings).invertY === !was
    && storedAfter.inUse === !was && storedAfter.road === storedBefore.road, `the panel ${panelOpen ? 'opened' : 'did not open'}; stored ${storedAfter.settings}, in use ${storedAfter.inUse}`);
  await press('#set-invert-y');
  await press('#btn-settings-back');
  check('road: ... and the panel closes to the same buttons', !(await visible(page, '#set-invert-y')) && await visible(page, '#btn-resume') && await visible(page, '#btn-pause-retry')
    && (await page.evaluate(() => window.__game.ctx.settings.invertY)) === was);
  // Restarting the chapter would lose the checkpoint: the first press only asks.
  await press('#btn-chapter');
  await frames(page);
  r = await road(page);
  check('road: one press on "restart chapter" restarts nothing and says what a second would lose', r.mode === 'paused' && r.kept && r.kept.id === ROAD_CHECKPOINT
    && (await reads(page, '#btn-chapter-text')) === tidied(wording(lang, 'campaign.menu.sure')) && !(await visible(page, '#pause-restart-cost')), `mode=${r.mode}, the button reads ${quote(await reads(page, '#btn-chapter-text'))}`);
  if (pass.touch) await page.tap('#btn-resume'); else await page.keyboard.press('KeyP');
  check(`road: ${pass.touch ? 'a tap on resume' : 'P'} resumes`, await untilMode(page, 'playing'));

  // --- a chapter that is lost ------------------------------------------------------------------
  stage = 'road: a lost chapter';
  // The try that is lost has a time down of its own: the finished screen further down counts it (every try's).
  await page.evaluate(() => { const G = window.__game; const god = G.debug.god; G.debug.god = false; G.ctx.player.damage(G.ctx.player.health + 500, null, 'melee'); G.debug.god = god; });
  await frames(page);
  r = await road(page);
  check('road: the player is down before the chapter is lost', r.act === 'down' && r.downs === 1 && r.downsAll === 1, `act ${r.act || 'none'}, down ${r.downs}, in every try ${r.downsAll}`);
  // The down view says the way up as the rules give it. With a companion on their feet the way up is their hand:
  // the view names who comes (or says that help is coming until one is named) and offers no box, carried or
  // lying near, and no way out of the try (the rules refuse both then). With nobody to come it is the survivor
  // part's `reach`: the box that is carried; or one a crawl gets to, with its metres and an arrow; or none, and
  // then the way out of the try where it is offered.
  const downView = await page.evaluate(() => {
    const c = window.__game.campaign.snapshot();
    const s = c.survivor;
    const on = (id) => document.getElementById(id).classList.contains('is-on');
    const read = (id) => document.getElementById(id).textContent.replace(/\s+/g, ' ').trim();
    const help = (c.squad || []).slice(1).some((m) => m.dead !== true && m.down !== true);
    return { boxes: s.boxes, reach: s.reach, way: read('cg-down-way'), arrow: on('cg-down-arrow'), give: on('cg-down-give'), help, mate: on('cg-down-mate') ? read('cg-down-mate-text') : '' };
  });
  const downWants = downView.help ? { way: downView.mate ? '' : wording(lang, 'campaign.med.wait'), arrow: false, give: false }
    : downView.boxes > 0 ? { way: wording(lang, pass.touch ? 'campaign.down.touchBox' : 'campaign.down.box'), arrow: false, give: false }
      : downView.reach && downView.reach.box ? { way: filled(lang, 'campaign.down.reach', { n: Math.max(1, Math.round(downView.reach.box.metres)) }), arrow: true, give: false }
        : { way: wording(lang, 'campaign.down.none'), arrow: false, give: !!downView.reach && downView.reach.giveUp.offered };
  check('road: the down view names the way up as the rules give it', !!downView.reach && downView.way === tidied(downWants.way) && downView.arrow === downWants.arrow && downView.give === downWants.give,
    `${downView.boxes} carried, a companion on their feet ${downView.help}, reach ${JSON.stringify(downView.reach)}; the view: ${quote(downView.way)}, the companions' line ${quote(downView.mate)}, arrow ${downView.arrow}, way out ${downView.give}; expected ${quote(tidied(downWants.way))}, ${downWants.arrow}, ${downWants.give}`);
  await page.evaluate(() => window.__game.campaign.fail());
  check('road: a failure shows the failed screen', await untilRoad(() => { const d = document.querySelector('#hud-root').dataset; return d.screen === 'chapterend' && d.end === 'failed'; }));
  await until(page, () => !document.querySelector('#menu').classList.contains('is-arming'));
  await frames(page);
  r = await road(page);
  const lostLine = await reads(page, '#end-checkpoint');
  check('road: it names the checkpoint the retry starts from, and the time', lostLine === tidied(filled(lang, 'campaign.end.checkpoint', { name: place })) && await visible(page, '#end-checkpoint')
    && (await reads(page, '#end-time')) === clockText(r.clock), `${quote(lostLine)}, time ${quote(await reads(page, '#end-time'))}`);
  // Where the next try begins, and with what: the result of the failed run says it (campaign:end `next`), and it
  // is what the checkpoint part's stored() gives: the stored health, and never under the rules' least. Both
  // forms of the line are then put up with a result of their own, and read.
  const nextSaid = await page.evaluate(() => { const G = window.__game; const kept = G.campaign.stored();
    return { id: kept.id, zh: kept.zh, en: kept.en, beyond: kept.beyond, health: kept.health, clock: kept.time, floor: kept.floor, rule: G.ctx.config.campaign.rules.resumeHealth }; });
  const fromLine = await reads(page, '#end-from');
  check('road: under it, where the next try begins and with what', nextSaid.beyond === true && nextSaid.floor === nextSaid.rule && nextSaid.health >= nextSaid.floor && nextSaid.health === gives(kept)
    && fromLine === tidied(filled(lang, 'campaign.end.from', { name: place, n: Math.round(Math.min(nextSaid.floor, nextSaid.health)), time: clockText(nextSaid.clock) })) && await visible(page, '#end-from'),
    `${quote(fromLine)}; a start there gives ${nextSaid.health} health, at least ${nextSaid.floor}`);
  const fromForms = [];
  for (const beyond of [true, false]) {
    await page.evaluate(([far, placeNames, clock]) => {
      const G = window.__game; const start = G.campaign.chapter.level.checkpoints.find((c) => c.id === 'start');
      const next = far ? { id: placeNames.id, zh: placeNames.zh, en: placeNames.en, beyond: true, health: 60, clock: 75 } : { id: start.id, zh: start.zh, en: start.en, beyond: false, health: 100, clock: 0 };
      G.ctx.hud.showScreen('chapterend', { chapter: 'c1', done: false, failed: true, time: clock, downs: 1, retries: 0, next });
    }, [beyond, await page.evaluate((id) => window.__game.campaign.chapter.level.checkpoints.find((c) => c.id === id), ROAD_CHECKPOINT), r.clock]);
    await frames(page);
    fromForms.push(await visible(page, '#end-from') ? await reads(page, '#end-from') : null);
  }
  // "At least" is the rules' least health for such a start, whatever this start gives: a result whose next
  // try has 2 more than the least is read, and the line names the least.
  await page.evaluate(([clock, next]) => window.__game.ctx.hud.showScreen('chapterend', { chapter: 'c1', done: false, failed: true, time: clock, downs: 1, downsAll: 1, retries: 0, next }),
    [r.clock, { id: nextSaid.id, zh: nextSaid.zh, en: nextSaid.en, beyond: true, health: nextSaid.floor + 2, clock: 75 }]);
  await frames(page);
  const leastLine = await reads(page, '#end-from');
  check('road: "at least" on that line is the rules\' least health, not the health this start gives',
    leastLine === tidied(filled(lang, 'campaign.end.from', { name: place, n: nextSaid.floor, time: clockText(75) })), `${quote(leastLine)} for a start with ${nextSaid.floor + 2}`);
  await page.evaluate(([clock, next]) => window.__game.ctx.hud.showScreen('chapterend', { chapter: 'c1', done: false, failed: true, time: clock, downs: 1, downsAll: 1, retries: 0, next }),
    [r.clock, { id: nextSaid.id, zh: nextSaid.zh, en: nextSaid.en, beyond: nextSaid.beyond, health: nextSaid.health, clock: nextSaid.clock }]);
  await until(page, () => !document.querySelector('#menu').classList.contains('is-arming'));
  await frames(page);
  const fromWanted = [tidied(filled(lang, 'campaign.end.from', { name: place, n: 60, time: clockText(75) })), tidied(filled(lang, 'campaign.end.fromStart', { name: startName }))];
  check('road: a result that says where the next try begins is read in both its forms', JSON.stringify(fromForms) === JSON.stringify(fromWanted), `${JSON.stringify(fromForms)}, expected ${JSON.stringify(fromWanted)}`);
  r = await road(page);
  check('road: its first button retries from the checkpoint and has the focus', (await reads(page, '#btn-retry')) === tidied(wording(lang, 'campaign.menu.retry')) && await visible(page, '#btn-retry')
    && r.focus === 'btn-retry' && await visible(page, '#btn-quit') && !(await visible(page, '#btn-walk')) && !(await visible(page, '#end-downs')), `focus on ${r.focus || 'nothing'}`);
  if (!pass.touch) {
    // The keyboard alone: Down and Up walk the buttons that are shown, as on the wave game's screens.
    await page.keyboard.press('ArrowDown');
    const down = (await road(page)).focus;
    await page.keyboard.press('ArrowUp');
    const up = (await road(page)).focus;
    check('road: the arrow keys walk its buttons', down === 'btn-quit' && up === 'btn-retry', `Down went to ${down || 'nothing'}, Up to ${up || 'nothing'}`);
  }
  // The run's own marks lie on the full-screen layer, which stays: the tide's arc, the loudspeaker's bracket, the
  // companions' arcs, the ring at the player's feet. One that was up when the run ended is not drawn over the
  // screen that ends it. Whatever lies there is put up as the HUD puts it up, and read; the Mole's and the
  // Gong-Beater's, which are in the page only once one has come, are lent to it for that moment.
  const marks = await page.evaluate((lent) => {
    const layer = document.querySelector('#hud-root .fx');
    const own = new Set(layer.children);
    const sheet = document.createElement('template');
    sheet.innerHTML = lent;
    for (const el of [...sheet.content.children]) if (!document.getElementById(el.id)) layer.append(el);
    const drawn = {};
    for (const el of [...layer.children].filter((node) => /^cg-/.test(node.id))) {
      const was = { on: el.classList.contains('is-on'), state: el.dataset.state };
      el.classList.add('is-on');
      if (was.state !== undefined) el.dataset.state = 'hold';
      drawn[el.id] = getComputedStyle(el).display;
      if (!was.on) el.classList.remove('is-on');
      if (was.state !== undefined) el.dataset.state = was.state;
      if (!own.has(el)) el.remove();
    }
    return drawn;
  }, moleMarkup().fx + gongMarkup(CONFIG.campaign.specials.gong.brass.rings).fx);
  const stay = Object.keys(marks).filter((id) => marks[id] !== 'none');
  check('road: a mark of the run that was up when it ended is not drawn over the failed screen', ['cg-tide', 'cg-mark', 'cg-feet', 'cg-toll'].every((id) => id in marks) && stay.length === 0,
    `${Object.keys(marks).length} marks put up: ${stay.length ? `drawn ${stay.join(', ')}` : 'none drawn'}`);
  check('road: a lost chapter keeps its checkpoint and counts a retry', !!r.kept && r.kept.id === ROAD_CHECKPOINT && r.kept.tally.retries === 1, r.kept ? `retries ${r.kept.tally.retries}` : 'nothing stored');
  await checkWording(page, pass, 'road: failed');
  await shot(page, pass.touch ? 'mobile-road-failed' : 'desktop-road-failed');
  await page.evaluate(() => { window.__game.debug.timeScale = 0; });      // the clock stands still: what the retry starts with is read as it starts
  if (pass.touch) await page.tap('#btn-retry'); else await page.keyboard.press('Enter');
  check(`road: ${pass.touch ? 'a tap on it' : 'Enter'} starts a run`, await untilRoad(() => window.__game.ctx.state.mode === 'playing' && window.__game.campaign.snapshot().state === 'playing'));
  await frames(page);
  r = await road(page);
  const near = (a, b) => Math.hypot(a[0] - b.x, a[1] - b.z) < 1.5;
  check('road: the retry starts at the checkpoint with what was carried there', r.resumed === true && r.reached === ROAD_CHECKPOINT && near(r.pos, market) && r.health === gives(kept)
    && r.boxes === kept.survivors[0].boxes && r.weapons === loaded(kept) && r.clock === kept.time && r.retries === 1,
    `${carried(kept)}, and a start there gives ${gives(kept)} health and the guns ${loaded(kept)}; the run: at ${fmt(r.pos[0])}, ${fmt(r.pos[1])}, health ${r.health}, medicine ${r.boxes}, ${r.weapons}, time ${r.clock}, retries ${r.retries}`);
  // The guns of a retry are loaded (owner's decision E-4): the magazine that was three rounds short is full, and
  // what is stored is still what was carried.
  const short = kept.weapons.guns.filter((g) => g.mag < gunRules.guns[g.id].mag).map((g) => g.id);
  const full = JSON.parse(r.weapons).guns.every((g) => g.mag === gunRules.guns[g.id].mag && (g.reserve === null || g.reserve >= Math.min(gunRules.guns[g.id].most, gunRules.magazines * gunRules.guns[g.id].mag)));
  check('road: ... with every magazine full, while the checkpoint keeps the guns as they were carried', short.length > 0 && full && JSON.stringify(r.kept.weapons) === JSON.stringify(kept.weapons)
    && JSON.parse(r.weapons).grenades === kept.weapons.grenades, `stored short of a full magazine: ${short.join(', ') || 'none'}; the run: ${r.weapons}; stored: ${JSON.stringify(r.kept.weapons)}`);
  await page.evaluate(() => { window.__game.debug.timeScale = 1; });

  // --- a chapter that is finished ----------------------------------------------------------------
  stage = 'road: a finished chapter';
  if (TO_THE_BUS) await leaveWithTheBus(page, pass, holdUse, untilRoad);
  else await page.evaluate(() => window.__game.campaign.finish());
  check('road: a finish shows the finished screen', await untilRoad(() => { const d = document.querySelector('#hud-root').dataset; return d.screen === 'chapterend' && d.end === 'done'; }));
  await until(page, () => !document.querySelector('#menu').classList.contains('is-arming'));
  await frames(page);
  r = await road(page);
  const numbers = [await reads(page, '#end-time'), await reads(page, '#end-downs'), await reads(page, '#end-retries')];
  // The times down are those of every try since the chapter was begun (the lost try's one), not the arriving try's own.
  const wanted = [clockText(r.clock), tidied(filled(lang, 'campaign.end.count', { n: r.downsAll })), tidied(filled(lang, 'campaign.end.count', { n: 1 }))];
  // A run of one shows the two counts; a run with companions shows a lamp for each survivor and the metres in
  // their place (owner's decision H-10), and no count of anybody's.
  if (!FOUR) {
    check('road: it shows the time, the times down of every try and the retries', r.downsAll === 1 && r.downs === 0 && JSON.stringify(numbers) === JSON.stringify(wanted) && await visible(page, '#end-downs') && await visible(page, '#end-retries'),
      `${JSON.stringify(numbers)}, expected ${JSON.stringify(wanted)}; down ${r.downs} in the try that arrived, ${r.downsAll} in every try`);
  } else {
    const end = await page.evaluate(() => {
      const squad = window.__game.campaign.snapshot().squad;
      const lamps = [...document.querySelectorAll('#end-lamps .end-lamp')].filter((el) => !el.hidden && el.getBoundingClientRect().width > 0);
      return {
        up: lamps.map((el) => el.dataset.who), lit: lamps.filter((el) => el.classList.contains('is-lit')).map((el) => el.dataset.who),
        shapes: lamps.filter((el) => el.querySelector('svg.cg-shape')).length, colours: new Set(lamps.map((el) => getComputedStyle(el).getPropertyValue('--mate').trim())).size,
        squad: squad.map((m) => m.id), arrived: window.__leftWith ? squad.map((m) => m.id).filter((id) => window.__leftWith.includes(id)) : squad.filter((m) => !m.dead && !m.down).map((m) => m.id), metres: window.__game.campaign.snapshot().metres,
      };
    });
    const far = tidied(filled(lang, 'campaign.squad.end.far', { n: Math.round(end.metres) }));
    check('road: it shows a lamp for each of the four, lit for those who arrived, each with a shape in a colour of its own', end.up.join() === end.squad.join() && end.up.length === CONFIG.campaign.squad.size
      && end.lit.join() === end.arrived.join() && end.lit.length > 0 && end.shapes === end.up.length && end.colours === end.up.length,
      `lamps for ${end.up.join(', ') || 'nobody'}, lit for ${end.lit.join(', ') || 'nobody'}; the run had ${end.squad.join(', ')}, arrived ${end.arrived.join(', ')}; ${end.shapes} shapes, ${end.colours} colours`);
    check('road: ... the time and the metres, and no count of anybody\'s', numbers[0] === wanted[0] && (await reads(page, '#end-metres')) === far && await visible(page, '#end-metres') && await visible(page, '#end-lamps')
      && !(await visible(page, '#end-downs')) && !(await visible(page, '#end-retries')), `time ${quote(numbers[0])}, expected ${quote(wanted[0])}; metres ${quote(await reads(page, '#end-metres'))}, expected ${quote(far)}`);
  }
  // A page of four has a chapter after this one: its first button leads there, and Enter with it. A page of one has not.
  const onward = tidied(filled(lang, 'campaign.end.nextChapter', { name: wording(lang, 'campaign.chapter.c2') }));
  check('road: ... and no row for an audience, where there is none', !(await visible(page, '#end-show')));
  check('road: it says what comes next, and offers to walk it again or to quit', (FOUR ? !(await visible(page, '#end-next')) && await visible(page, '#btn-next') && (await reads(page, '#btn-next-text')) === onward : await visible(page, '#end-next') && !(await visible(page, '#btn-next')))
    && await visible(page, '#btn-walk') && await visible(page, '#btn-quit')
    && !(await visible(page, '#btn-retry')) && !(await visible(page, '#end-checkpoint')) && r.focus === (FOUR ? 'btn-next' : 'btn-quit'), `the first button reads ${quote(await reads(page, '#btn-next-text'))}, focus on ${r.focus || 'nothing'}`);
  check('road: a finished chapter clears its checkpoint and is kept as done', r.kept === null && r.done.includes('c1'), `checkpoint ${r.kept ? r.kept.id : 'none'}, done: ${r.done.join(', ') || 'none'}`);
  await checkWording(page, pass, 'road: finished');
  await shot(page, pass.touch ? 'mobile-road-finished' : 'desktop-road-finished');
  if (!pass.touch && FOUR) await page.keyboard.press('ArrowUp');          // the last of its buttons, from the first
  if (pass.touch) await page.tap('#btn-quit'); else await page.keyboard.press('Enter');
  check(`road: ${pass.touch ? 'a tap on quit' : `${FOUR ? 'Up and ' : ''}Enter`} goes back to the title`, await untilMode(page, 'menu') && !(await page.evaluate(() => window.__game.campaign.snapshot().state === 'playing')));
  await frames(page);
  // The title of four stands on the chapter that comes after the finished one; the other half of its switch goes back to this.
  if (FOUR) {
    check('road: with the chapter finished the title stands on the next', await page.evaluate(() => document.querySelector('.pick-half[aria-checked="true"]').dataset.chapter) === 'c2' && (await reads(page, '#btn-campaign-line')) === tidied(wording(lang, 'campaign.squad.title.c2.about')), quote(await reads(page, '#btn-campaign-line')));
    await press('.pick-half[data-chapter="c1"]');
    await frames(page);
  }
  const { best, lamps } = await page.evaluate((key) => { const c = JSON.parse(window.localStorage.getItem(key)).chapters.c1; return { best: c.best > 0 ? c.best : c.time, lamps: c.lamps }; }, ROAD_KEY);
  check('road: with the chapter finished the title says so, with the best time, and offers it from its beginning',
    (await reads(page, '#btn-campaign-line')) === tidied(filled(lang, TO_THE_BUS ? 'campaign.squad.title.doneBus' : roadKey('campaign.title.done'), { time: clockText(best), n: lamps })) && !(await visible(page, '#btn-fresh')),
    `the button's second line reads ${quote(await reads(page, '#btn-campaign-line'))}, the best time stored is ${fmt(best)} s`);
  check('road: a chapter that has ended leaves the result screen\'s elements as they were', (await resultTree()) === resultBefore, `${await resultTree()} elements, ${resultBefore} before`);
  drawn = await figures();
  check('road: back on the title no figure of a companion is left in the scene', drawn.names.length === 0 && drawn.survivors === 1, `${drawn.names.join(', ') || 'none'}; ${drawn.survivors} in the wave game's list`);
  check('road: back on the title the hint at the foot of the play screen has its own words again', await page.evaluate(() => { const c = document.querySelector('#hud-coach').classList; return !c.contains('is-line') && !c.contains('is-road') && !c.contains('is-covered'); }));

  // --- a run that is left at a checkpoint, and the page loaded again -------------------------------
  stage = 'road: leaving a run at its checkpoint';
  await press('#btn-campaign');
  check('road: the chapter starts again from its beginning', await untilRoad(() => window.__game.ctx.state.mode === 'playing' && window.__game.campaign.snapshot().state === 'playing' && window.__game.campaign.snapshot().checkpoint.reached === 'start'));
  await page.evaluate(() => {
    const { ctx } = window.__game;
    window.__game.campaign.setDoor('shutterA', 1);
    ctx.debug.god = false; ctx.player.damage(51, null, 'acid'); ctx.debug.god = true;
    ctx.weapons.unlock('rifle');
    ctx.weapons.current.mag = Math.max(1, ctx.weapons.current.mag - 5);
  });
  await stand(market.x, market.z);
  check('road: the checkpoint is stored again', await untilRoad((id) => window.__game.campaign.snapshot().checkpoint.reached === id, ROAD_CHECKPOINT));
  const left = (await road(page)).kept;
  await page.evaluate(() => window.__game.pause());
  await untilMode(page, 'paused');
  await press('#btn-quit');
  check('road: quitting from the pause screen goes back to the title', await untilMode(page, 'menu'));
  await frames(page);
  const goesOn = goesOnLine(lang, 'c1', place);
  r = await road(page);
  check('road: the title says where the run goes on, and offers to start over', (await reads(page, '#btn-campaign-line')) === goesOn && await visible(page, '#btn-fresh')
    && (await reads(page, '#btn-fresh')) === tidied(wording(lang, roadKey('campaign.title.fresh'))) && !!r.kept && r.kept.id === ROAD_CHECKPOINT, `the button's second line reads ${quote(await reads(page, '#btn-campaign-line'))}`);
  await checkWording(page, pass, 'road: title');
  await shot(page, pass.touch ? 'mobile-road-title' : 'desktop-road-title');
  await press('#btn-fresh');
  await frames(page);
  r = await road(page);
  check('road: one press on "start over" starts nothing and says what a second would lose', r.mode === 'menu' && !!r.kept && r.kept.id === ROAD_CHECKPOINT
    && (await reads(page, '#btn-fresh')) === tidied(wording(lang, 'campaign.menu.sure')), `mode=${r.mode}, the button reads ${quote(await reads(page, '#btn-fresh'))}`);

  stage = 'road: the page loaded again';
  await page.reload({ waitUntil: 'load' });
  check('road: the page comes up again', await until(page, () => !!(window.__game && window.__game.ctx && window.__game.campaign)));
  await installProbe(page);
  await frames(page);
  r = await road(page);
  check('road: after loading the page again the title still says where the run goes on', r.mode === 'menu' && (await reads(page, '#btn-campaign-line')) === goesOn && await visible(page, '#btn-fresh')
    && (await reads(page, '#btn-fresh')) === tidied(wording(lang, roadKey('campaign.title.fresh'))), `the button's second line reads ${quote(await reads(page, '#btn-campaign-line'))}`);
  await calm();
  await page.evaluate(() => { window.__game.debug.timeScale = 0; });
  await press('#btn-campaign');
  check('road: its button goes on with the run', await untilRoad(() => window.__game.ctx.state.mode === 'playing' && window.__game.ctx.game === 'campaign' && window.__game.campaign.snapshot().state === 'playing'));
  await frames(page);
  r = await road(page);
  check('road: the run goes on at the checkpoint with the health, guns, medicine, grenades and time that were stored', r.resumed === true && r.reached === ROAD_CHECKPOINT && near(r.pos, market)
    && r.health === gives(left) && r.boxes === left.survivors[0].boxes && r.weapons === loaded(left) && r.clock === left.time,
    `${carried(left)}, and a start there gives ${gives(left)} health and the guns ${loaded(left)}; the run: at ${fmt(r.pos[0])}, ${fmt(r.pos[1])}, health ${r.health}, medicine ${r.boxes}, ${r.weapons}, time ${r.clock}`);
  check('road: what was said once is not said again after the page is loaded again', r.taught.includes('box'), `taught: ${r.taught.join(', ') || 'nothing'}`);

  // --- the pause screen's two ways back, and the title's way to start over -------------------------
  stage = 'road: back to the checkpoint from the pause screen';
  await page.evaluate(() => window.__game.pause());
  await untilMode(page, 'paused');
  await press('#btn-pause-retry');
  check('road: "retry from checkpoint" on the pause screen starts there again and counts a retry', await untilRoad(() => window.__game.ctx.state.mode === 'playing' && window.__game.campaign.snapshot().state === 'playing')
    && await untilRoad((n) => window.__game.campaign.snapshot().checkpoint.retries === n, left.tally.retries + 1), `retries ${(await road(page)).retries}, ${left.tally.retries} stored before`);
  r = await road(page);
  // The run says that it is a retry, from where, and the how-manieth.
  const retriedWants = tidied(filled(lang, 'campaign.toast.retried', { name: place, n: left.tally.retries + 1 }));
  const retriedSaid = await until(page, (words) => Array.from(document.querySelectorAll('#hud-toasts .toast-text')).some((el) => el.textContent.replace(/\s+/g, ' ').trim() === words), retriedWants, 6000);
  check('road: ... and says so, with the place and the count', retriedSaid, `expected a toast ${quote(retriedWants)}; up: ${JSON.stringify(await page.evaluate(() => Array.from(document.querySelectorAll('#hud-toasts .toast-text'), (el) => el.textContent.trim())))}`);
  // A toast of the journey is set the journey's way (owner's decision E-9): a separator between its parts, so that
  // no dot hangs at a line's end where the toast wraps. (A wave run's toast is set as released; see above.)
  const retriedSeps = await page.evaluate((words) => {
    const row = Array.from(document.querySelectorAll('#hud-toasts .toast-text')).filter((el) => el.textContent.replace(/\s+/g, ' ').trim() === words).pop();
    return row ? row.querySelectorAll('.sep').length : -1;
  }, retriedWants);
  check('road: ... in a toast set the journey\'s way: a separator between its parts', retriedSeps > 0 && retriedSeps === retriedWants.split(' · ').length - 1, `${retriedSeps} separator(s) in ${quote(retriedWants)}`);
  check('road: ... with what was carried there', r.resumed === true && near(r.pos, market) && r.health === gives(left) && r.weapons === loaded(left) && r.clock === left.time,
    `a start there gives ${gives(left)} health and the guns ${loaded(left)}; at ${fmt(r.pos[0])}, ${fmt(r.pos[1])}, health ${r.health}, ${r.weapons}, time ${r.clock}`);
  stage = 'road: restarting the chapter';
  await page.evaluate(() => window.__game.pause());
  await untilMode(page, 'paused');
  await press('#btn-chapter');
  await frames(page);
  await press('#btn-chapter');
  check('road: a second press on "restart chapter" begins the chapter again', await untilRoad(() => window.__game.ctx.state.mode === 'playing' && window.__game.campaign.snapshot().state === 'playing'
    && window.__game.campaign.snapshot().checkpoint.resumed === false));
  r = await road(page);
  check('road: ... and the checkpoint is the chapter\'s start again', r.reached === 'start' && !!r.kept && r.kept.id === 'start' && r.clock === 0 && r.retries === 0, `${carried(r.kept)}, at ${r.kept ? r.kept.id : 'nothing'}`);
  await page.evaluate(() => window.__game.pause());
  await untilMode(page, 'paused');
  const startButtons = [await visible(page, '#btn-pause-retry'), await visible(page, '#btn-chapter')];
  check('road: with only the start stored the pause screen offers no retry from a checkpoint', startButtons[0] === false && startButtons[1] === true, `retry shown: ${startButtons[0]}, restart shown: ${startButtons[1]}`);
  const freeWanted = tidied(filled(lang, 'campaign.pause.restartFree', { name: startName }));
  const freeSaid = await reads(page, '#pause-restart-cost');
  check('road: ... and the restart says where it goes back to, and of nothing that would be cleared', freeSaid === freeWanted && await visible(page, '#pause-restart-cost'), `the line reads ${quote(freeSaid)}, wanted ${quote(freeWanted)}`);
  await press('#btn-chapter');
  check('road: ... and one press restarts the chapter, since nothing would be lost', await untilRoad(() => window.__game.ctx.state.mode === 'playing' && window.__game.campaign.snapshot().time < 1));

  stage = 'road: starting over from the title';
  await page.evaluate(() => { window.__game.debug.timeScale = 1; });
  await stand(market.x, market.z);
  await untilRoad((id) => window.__game.campaign.snapshot().checkpoint.reached === id, ROAD_CHECKPOINT);
  await page.evaluate(() => window.__game.ctx.events.emit('ui:quit', {}));
  await untilMode(page, 'menu');
  await frames(page);
  await press('#btn-fresh');
  await frames(page);
  const asked = await reads(page, '#btn-fresh');
  const backAfter = await until(page, (words) => document.querySelector('#btn-fresh').textContent.replace(/\s+/g, ' ').trim() === words, tidied(wording(lang, roadKey('campaign.title.fresh'))), 6000);
  r = await road(page);
  check('road: "start over" that is not pressed again goes back to its own words, and nothing is lost', asked === tidied(wording(lang, 'campaign.menu.sure')) && backAfter && r.mode === 'menu'
    && !!r.kept && r.kept.id === ROAD_CHECKPOINT, `it read ${quote(asked)}, then ${quote(await reads(page, '#btn-fresh'))}`);
  await press('#btn-fresh');
  await frames(page);
  await press('#btn-fresh');
  check('road: a second press on "start over" begins the chapter', await untilRoad(() => window.__game.ctx.state.mode === 'playing' && window.__game.ctx.game === 'campaign' && window.__game.campaign.snapshot().state === 'playing'));
  r = await road(page);
  check('road: ... from its beginning, and the stored checkpoint is the start', r.resumed === false && r.reached === 'start' && !!r.kept && r.kept.id === 'start', `${r.kept ? r.kept.id : 'nothing'} stored, resumed ${r.resumed}`);

  // --- the first-time lines of a run with companions --------------------------------------------
  if (FOUR) {
    stage = 'road: the squad\'s first-time lines';
    await squadCoach(page, pass);
  }

  // --- the companions on the screen ----------------------------------------------------------------
  stage = 'road: the companions on the screen';
  await squadHud(page, pass);

  // --- the other chapter ---------------------------------------------------------------------------
  await otherChapter(page, pass, { press, untilRoad, market });

  // --- from the end of the first chapter into the second, and the second to its end -----------------
  if (FOUR) await lastReel(page, pass, { press, untilRoad });

  // --- nothing of it is left ---------------------------------------------------------------------
  stage = 'road: leaving';
  await page.evaluate((key) => {
    const G = window.__game;
    G.ctx.events.emit('ui:quit', {});
    window.localStorage.removeItem(key);
    const d = G.debug; d.timeScale = 1; d.renderEvery = 1; d.god = false; d.noSpawn = false;
  }, ROAD_KEY);
  await untilMode(page, 'menu');
  r = await road(page);
  check('road: the stage leaves nothing of the second game in storage', !r.keys.includes(ROAD_KEY), `stored: ${r.keys.join(', ') || 'nothing'}`);
  const took = Math.round((Date.now() - startedAt) / 1000);
  session.road = (session.road || 0) + took;
  console.log(`    the second game's stage took ${took} s`);
}

/**
 * The other chapter on a page that has played the first: one world at a time, every way back into a run stays in
 * the chapter it was pressed in, one place is stored and a beginning does not take it, and the wave game after it
 * is the wave game. The chapter is started as the title's own button would start it, by its event.
 */
async function otherChapter(page, pass, { press, untilRoad, market }) {
  const lang = session.lang;
  stage = 'road: another chapter';
  const playing = (id) => untilRoad((chapter) => window.__game.ctx.state.mode === 'playing' && window.__game.ctx.game === 'campaign' && window.__game.campaign.snapshot().state === 'playing' && window.__game.campaign.snapshot().chapter === chapter, id);
  const quit = async () => { await page.evaluate(() => window.__game.ctx.events.emit('ui:quit', {})); await untilMode(page, 'menu'); await frames(page); };
  const pause = async () => { await page.evaluate(() => window.__game.pause()); await untilMode(page, 'paused'); await frames(page); };
  const start = (chapter) => page.evaluate((id) => window.__game.ctx.events.emit('ui:start', { game: 'campaign', chapter: id }), chapter);
  const worlds = () => page.evaluate(() => window.__game.campaign.group.children.filter((o) => o.name !== 'squad:look').map((o) => o.visible));
  const placeOf = (id) => page.evaluate(([name, zh]) => { const cp = window.__game.campaign.chapter.level.checkpoints.find((c) => c.id === name); return zh ? cp.zh : cp.en; }, [id, lang === 'zh']);
  const store = (id) => page.evaluate((name) => window.__game.campaign.part('checkpoint').write(name), id);

  // A place on the way of the first chapter is stored; the second is begun.
  await quit();
  await start('c1');
  await playing('c1');
  await store(ROAD_CHECKPOINT);
  await start('c2');
  check('chapters: the second chapter is started from the first', await playing('c2'));
  await frames(page, 3);
  let r = await road(page);
  check('chapters: one world is in the scene, and it is drawn', JSON.stringify(await worlds()) === '[true]', JSON.stringify(await worlds()));
  check('chapters: its beginning does not take the place of the one that is stored in the first', !!r.kept && r.kept.chapter === 'c1' && r.kept.id === ROAD_CHECKPOINT && r.reached === 'start' && r.resumed === false, `${r.kept ? `${r.kept.chapter} ${r.kept.id}` : 'nothing'} is stored`);
  const kit = await page.evaluate(() => { const c = window.__game.ctx.config.campaign.kit.c2; return { ...c, held: window.__game.ctx.weapons.snapshot() }; });
  check('chapters: it is begun with its own guns, grenades and medicine box', kit.guns.every((id) => kit.held.guns.some((g) => g.id === id)) && kit.held.current === kit.hand && kit.held.grenades >= kit.grenades && r.boxes >= kit.boxes, `${r.weapons}, medicine ${r.boxes}`);
  await checkWording(page, pass, 'chapters: play');

  // Its pause screen: named after it, no way back to the other chapter's place, and "restart" stays in it.
  await pause();
  const line = await reads(page, '#pause-sub');
  check('chapters: the pause screen names the chapter', !!line && line.startsWith(tidied(`${wording(lang, 'campaign.name')} · ${wording(lang, 'campaign.chapter.c2')}`)), quote(line));
  check('chapters: ... and offers no way back to a place of the other', !(await visible(page, '#btn-pause-retry')) && await visible(page, '#btn-chapter'));
  await checkWording(page, pass, 'chapters: pause');
  await press('#btn-chapter');
  check('chapters: one press on "restart" begins the same chapter again: nothing of it would be lost', await playing('c2'));

  // Lost before a place of its own: the first button of the failed screen begins it again.
  await page.evaluate(() => window.__game.campaign.fail());
  await untilRoad(() => document.querySelector('#hud-root').dataset.screen === 'chapterend');
  const from = tidied(filled(lang, 'campaign.end.fromStart', { name: await placeOf('start') }));
  check('chapters: a try that is lost there goes back to its beginning, and the screen says so', (await reads(page, '#end-from')) === from && !(await visible(page, '#end-checkpoint')), `${quote(await reads(page, '#end-from'))}, expected ${quote(from)}`);
  await untilRoad(() => !document.querySelector('#menu.is-arming'));
  await press('#btn-retry');
  check('chapters: ... and its button begins that chapter', await playing('c2'));
  r = await road(page);
  check('chapters: ... with the first one\'s place untouched', r.reached === 'start' && !!r.kept && r.kept.chapter === 'c1' && r.kept.tally.retries === 0, r.kept ? `${r.kept.chapter} ${r.kept.id}, retries ${r.kept.tally.retries}` : 'nothing stored');
  check('chapters: ... and the try that was lost is counted, though the only place that is stored is the first one\'s', r.retries === 1, `retries ${r.retries}`);

  // A place of its own is stored over it, and every way back leads there: the pause screen's, the title's, a page loaded again.
  const own = await page.evaluate(() => window.__game.campaign.chapter.level.checkpoints.find((c) => c.id !== 'start').id);
  await store(own);
  const place = await placeOf(own);
  await pause();
  check('chapters: with a place of its own stored the pause screen offers it, by its name', (await reads(page, '#pause-retry-cost')) === tidied(filled(lang, 'campaign.pause.retryCost', { name: place })), quote(await reads(page, '#pause-retry-cost')));
  await press('#btn-pause-retry');
  check('chapters: "retry from checkpoint" stays in the chapter', await playing('c2'));
  r = await road(page);
  check('chapters: ... at that place, and both tries are counted: the one that was lost before it and the one given up for it', r.reached === own && r.resumed === true && r.retries === 2, `${r.reached}, resumed ${r.resumed}, retries ${r.retries}`);
  await quit();
  const goesOn = goesOnLine(lang, 'c2', place);
  check('chapters: the title says where that run goes on', (await reads(page, '#btn-campaign-line')) === goesOn && await visible(page, '#btn-fresh'), quote(await reads(page, '#btn-campaign-line')));
  await page.reload({ waitUntil: 'load' });
  check('chapters: the page comes up again', await until(page, () => !!(window.__game && window.__game.ctx && window.__game.campaign)));
  await installProbe(page);
  await frames(page);
  await page.evaluate(() => { const d = window.__game.debug; d.bot = false; d.god = true; d.noSpawn = true; d.timeScale = 1; d.renderEvery = 8; });
  await press('#btn-campaign');
  check('chapters: ... and after loading it again the button goes on in that chapter', await playing('c2'));
  r = await road(page);
  check('chapters: ... at that place', r.reached === own && r.resumed === true && !!r.kept && r.kept.chapter === 'c2', `${r.reached}, resumed ${r.resumed}`);

  // Finished: walked again it is the same chapter; the first keeps its record.
  await page.evaluate(() => window.__game.campaign.finish());
  await untilRoad(() => { const d = document.querySelector('#hud-root').dataset; return d.screen === 'chapterend' && d.end === 'done'; });
  const arrivedAt = await page.evaluate((zh) => { const end = window.__game.campaign.chapter.level.route.at(-1); return zh ? end.zh : end.en; }, lang === 'zh');
  check('chapters: its result has a word of its own and names the place it ends at', (await reads(page, '#menu-title')) === tidied(wording(lang, 'campaign.squad.end.c2.word')) && (await reads(page, '#end-chapter')) === tidied(`${wording(lang, 'campaign.end.done')} · ${arrivedAt}`), `${quote(await reads(page, '#menu-title'))}, ${quote(await reads(page, '#end-chapter'))}`);
  await untilRoad(() => !document.querySelector('#menu.is-arming'));
  await press('#btn-walk');
  check('chapters: "walk it again" walks the chapter that was finished', await playing('c2'));
  r = await road(page);
  check('chapters: ... which has a record of its own beside the first\'s', r.done.includes('c1') && r.done.includes('c2'), r.done.join(', '));

  // The wave game after it, and the first chapter after that.
  await quit();
  await page.evaluate(() => { window.__game.debug.noSpawn = false; });
  await press('#btn-start');
  check('chapters: the wave game after it is the wave game', await untilRoad(() => window.__game.ctx.state.mode === 'playing' && window.__game.ctx.game === 'wave'));
  const wave = await page.evaluate(() => {
    const G = window.__game; const { ctx } = G;
    return { world: ctx.world === ctx.arena.world, barrels: ctx.barrels === ctx.arena.barrels, road: G.campaign.group.children.filter((o) => o.visible).length, company: ctx.survivors.length, guns: ctx.weapons.snapshot().guns.map((g) => g.id).join(), hud: document.querySelector('#hud-root').dataset.game };
  });
  check('chapters: ... in the arena, alone, with the pistol, and nothing of the road drawn', wave.world && wave.barrels && wave.road === 0 && wave.company === 1 && wave.guns === 'pistol' && wave.hud === 'wave', JSON.stringify(wave));
  await quit();
  await page.evaluate(() => { window.__game.debug.noSpawn = true; });
  await start('c1');
  check('chapters: the first chapter after both', await playing('c1') && JSON.stringify(await worlds()) === '[true]');
  r = await road(page);
  check('chapters: ... begins at its beginning', r.reached === 'start' && r.resumed === false && Math.hypot(r.pos[0] - market.x, r.pos[1] - market.z) > 50, `at ${fmt(r.pos[0])}, ${fmt(r.pos[1])}`);
}

// What a walk through the second chapter comes by: the clock of the film in this order, and at least these objectives.
const FILM_STATES = ['road', 'tail', 'change', 'leader', 'last', 'white', 'over'];
const FILM_GOALS = ['start', 'can', 'gen', 'tin', 'change', 'leader', 'door', 'break', 'over'].map((id) => `campaign.goal.c2.${id}`);
/** Whether `text` is an entry of the tables with something in the place of each of its parameters. */
const readsAs = (lang, key, text) => typeof TABLES[lang][key] === 'string'
  && new RegExp(`^${tidied(TABLES[lang][key]).replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(PARAMETER, '.+')}$`).test(text);

/**
 * The way from one chapter into the next, as a player goes it. First out of the first chapter's result: one press
 * (Enter on a page with a keyboard) on its first button, and the second chapter is on, with what was carried out of the
 * first. Then from the title: the switch chooses the chapter its button plays, and the second one is walked to its end
 * by the test's own player with everything on its way as it comes, only faster and with a reel that snaps early: the film with all its states on the
 * strip, each of its goals in the page's language, the door; and the result says who got in and that more is being made.
 */
async function lastReel(page, pass, { press, untilRoad }) {
  const lang = session.lang;
  stage = 'reel: from the first chapter\'s end';
  const playing = (id) => untilRoad((chapter) => window.__game.ctx.state.mode === 'playing' && window.__game.ctx.game === 'campaign' && window.__game.campaign.snapshot().state === 'playing' && window.__game.campaign.snapshot().chapter === chapter, id);
  const result = async () => {
    const up = await untilRoad(() => { const d = document.querySelector('#hud-root').dataset; return d.screen === 'chapterend' && d.end === 'done'; });
    await until(page, () => !document.querySelector('#menu').classList.contains('is-arming'));
    await frames(page);
    return up;
  };
  const quit = async () => { await page.evaluate(() => window.__game.ctx.events.emit('ui:quit', {})); await untilMode(page, 'menu'); await frames(page); };
  await quit();
  await page.evaluate((key) => window.localStorage.removeItem(key), ROAD_KEY);
  await page.evaluate(() => { const G = window.__game; G.ctx.events.emit('ui:start', { game: 'campaign', chapter: 'c1' }); });
  await playing('c1');
  // Carried to its end: a gun that chapter 2 does not give, and more grenades than it gives.
  const given = await page.evaluate(() => { const G = window.__game; const c = G.ctx.config; const kit = c.campaign.kit.c2; const more = Object.keys(c.weapons).find((id) => id !== 'pistol' && !kit.guns.includes(id)); G.ctx.weapons.unlock(more); return { more, guns: kit.guns }; });
  await page.evaluate(() => window.__game.campaign.finish());
  check('reel: the first chapter is finished', await result());
  await page.evaluate(() => { window.__game.debug.timeScale = 0; });
  if (pass.touch) await page.tap('#btn-next'); else await page.keyboard.press('Enter');
  check(`reel: one ${pass.touch ? 'tap on the first button' : 'press of Enter'} goes on into the second chapter`, await playing('c2'));
  await frames(page, 3);
  let r = await road(page);
  const held = JSON.parse(r.weapons).guns.map((g) => g.id);
  check('reel: ... at its beginning, with its own guns and the one that was carried out of the first', r.reached === 'start' && r.resumed === false && r.done.includes('c1') && !!given.more && [...given.guns, given.more].every((id) => held.includes(id)), `${held.join(', ')}; carried ${given.more}`);
  const gift = wording(lang, `common.weapon.${given.more}`);
  const toasts = await page.evaluate(() => [...document.querySelectorAll('#hud-toasts .toast-text')].filter((el) => el.getBoundingClientRect().height > 0).map((el) => el.textContent.replace(/\s+/g, ' ').trim()));
  check('reel: ... and says what that was', toasts.some((text) => text.includes(tidied(gift))), `up: ${JSON.stringify(toasts)}, expected one with ${quote(gift)}`);
  check('reel: the strip of film is up under the objective, full', await untilRoad(() => { const el = document.querySelector('#cg-goal #cg-film'); return !!el && el.getBoundingClientRect().width > 60 && el.dataset.state === 'play'; }));
  await checkWording(page, pass, 'reel: play');

  // The title of a page that has finished the first and begun the second.
  stage = 'reel: the title\'s switch';
  await quit();
  const halves = () => page.evaluate(() => [...document.querySelectorAll('#title-pick .pick-half')].map((el) => { const b = el.getBoundingClientRect(); return { id: el.dataset.chapter, on: el.getAttribute('aria-checked') === 'true', w: Math.round(b.width), h: Math.round(b.height * 10) / 10 }; }));
  const chosen = async () => (await halves()).filter((half) => half.on).map((half) => half.id).join();
  check('reel: back on the title the switch stands on the second chapter', (await chosen()) === 'c2', JSON.stringify(await halves()));
  check('reel: ... and its button says what that is', (await reads(page, '#btn-campaign-line')) === tidied(wording(lang, 'campaign.squad.title.c2.about')) && !(await visible(page, '#btn-fresh')), quote(await reads(page, '#btn-campaign-line')));
  await press('.pick-half[data-chapter="c1"]');
  await frames(page);
  check('reel: the other half chooses the first, starts nothing, and the button speaks of that one', (await chosen()) === 'c1' && (await road(page)).mode === 'menu' && (await reads(page, '#btn-campaign-line')).startsWith(tidied(wording(lang, 'campaign.squad.title.doneBus')).split(' · ')[0]), quote(await reads(page, '#btn-campaign-line')));
  await page.reload({ waitUntil: 'load' });
  await until(page, () => !!(window.__game && window.__game.ctx && window.__game.campaign));
  await installProbe(page);
  await frames(page);
  check('reel: the choice is kept when the page is loaded again', (await chosen()) === 'c1', JSON.stringify(await halves()));
  // Pressed again, the half that is chosen starts its chapter, as the button does.
  await press('.pick-half[data-chapter="c1"]');
  check('reel: the half that is chosen already, pressed again, starts that chapter', await playing('c1'));
  await quit();
  check('reel: ... and back on the title it is the one that is chosen', (await chosen()) === 'c1', JSON.stringify(await halves()));
  await press('.pick-half[data-chapter="c2"]');
  await frames(page);
  if (pass.touch) check('reel: both halves are large enough for a thumb', (await halves()).every((half) => half.w >= 44 && half.h >= 44), JSON.stringify(await halves()));
  await checkWording(page, pass, 'road: title');
  await shot(page, pass.touch ? 'mobile-reel-title' : 'desktop-reel-title');

  // The chapter from the title's button to its end.
  stage = 'reel: the walk';
  await page.evaluate(() => { const d = window.__game.debug; d.god = true; d.noSpawn = false; d.timeScale = 1; d.renderEvery = 1; });
  // Who is in a hurry is at the storehouse before the last reel snaps for the first time (two walks of four on a
  // loaded machine): for this walk it snaps as soon as it may after its light.
  const pace = await page.evaluate(() => { const L = window.__game.ctx.config.campaign.film.last; const was = { clock: L.clock, least: L.least }; L.clock = 0.5; L.least = 3.5; return was; });
  await press('#btn-campaign');
  check('reel: the title\'s button starts the second chapter', await playing('c2'));
  await page.evaluate(() => {
    const G = window.__game; const seen = { film: [], strip: [], goals: [], words: {} };
    window.__reel = seen;
    const last = (list, value) => { if (value && list[list.length - 1] !== value) list.push(value); };
    const watch = () => {
      if (window.__reel !== seen) return;
      const c = G.campaign.snapshot();
      if (G.ctx.state.mode === 'playing' && c.film) {
        last(seen.film, c.film.state);
        const el = document.querySelector('#cg-film');
        last(seen.strip, el ? el.dataset.state : 'none');
        // (The goal's words are put up as the frame after it is drawn: they are read once they stand.)
        const key = c.guide && c.guide.key;
        const text = document.querySelector('#cg-goal-text').textContent.replace(/\s+/g, ' ').trim();
        if (key && key === seen.key) { last(seen.goals, key); (seen.words[key] = seen.words[key] || new Set()).add(text); }
        seen.key = key;
      }
      requestAnimationFrame(watch);
    };
    requestAnimationFrame(watch);
    G.campaign.botKind = matchMedia('(pointer: coarse)').matches ? 'thumbs' : 'shooter';
    G.debug.bot = true; G.debug.timeScale = 8; G.debug.renderEvery = 30;
  });
  const walkedAt = Date.now();
  const there = await until(page, () => window.__game.ctx.state.mode !== 'playing' || window.__game.campaign.snapshot().state === 'done', null, 600000);
  const walk = await page.evaluate(() => { const seen = window.__reel; window.__reel = null; const c = window.__game.campaign.snapshot(); return { ...seen, words: Object.fromEntries(Object.entries(seen.words).map(([key, texts]) => [key, [...texts]])), state: c.state, clock: Math.round(c.time), squad: (c.squad || []).map((m) => m.dead === true), end: document.querySelector('#hud-root').dataset.end || '' }; });
  console.log(`    the second chapter was walked in ${Math.round((Date.now() - walkedAt) / 1000)} s, ${walk.clock} s of its own`);
  check('reel: the chapter is walked to its end', there && walk.state === 'done', `${walk.state} after ${walk.clock} s`);
  check('reel: the film came by all its states, in their order', JSON.stringify(walk.film.filter((state) => FILM_STATES.includes(state))) === JSON.stringify(FILM_STATES), walk.film.join(', '));
  check('reel: the strip showed it playing, about to go, gone, starting, torn and over', ['play', 'tell', 'dark', 'lead', 'torn', 'over'].every((state) => walk.strip.includes(state)) && !walk.strip.includes('none'), walk.strip.join(', '));
  const unread = Object.keys(walk.words).filter((key) => !walk.words[key].every((text) => readsAs(lang, key, text)));
  check('reel: every objective on the way was read in the page\'s language', FILM_GOALS.every((key) => walk.goals.includes(key)) && unread.length === 0, `${walk.goals.map((key) => key.replace('campaign.goal.', '')).join(', ')}${unread.length ? `; not as in the tables: ${unread.map((key) => `${key} ${quote(walk.words[key].join(' / '))}`).join('; ')}` : ''}`);
  await page.evaluate((was) => { const d = window.__game.debug; d.bot = false; d.timeScale = 1; d.renderEvery = 1; Object.assign(window.__game.ctx.config.campaign.film.last, was); }, pace);
  // (The end's scene, where a build has one, is gone on from by a press.)
  await until(page, () => ['chapterend', 'scene'].includes(document.querySelector('#hud-root').dataset.screen), null, 30000);
  if (await page.evaluate(() => document.querySelector('#hud-root').dataset.screen === 'scene')) {
    await untilRoad(() => { const s = window.__game.campaign.scene(); return !!s && s.t > 0.8; });
    if (pass.touch) await page.touchscreen.tap(200, 200); else await page.keyboard.press('Space');
  }
  check('reel: its result comes up', await result());
  r = await road(page);
  const inside = await page.evaluate(() => ({ lamps: [...document.querySelectorAll('#end-lamps .end-lamp')].filter((el) => !el.hidden).length, lit: document.querySelectorAll('#end-lamps .end-lamp.is-lit:not([hidden])').length, portal: !!window.__game.ctx.portal }));
  // (A page for a site says nothing of a chapter that is still being made: tools/build.mjs --portal.)
  check('reel: ... with a lamp for each of the four, lit for those who got in, and what comes next', inside.lamps === CONFIG.campaign.squad.size && inside.lit >= 1 && (await visible(page, '#end-next')) === !inside.portal && !(await visible(page, '#btn-next')) && r.focus === 'btn-quit', `${inside.lit} of ${inside.lamps} lit, focus on ${r.focus || 'nothing'}`);
  // Its row for the audience: how many the walk disturbed, or that it was nobody, in the page's language.
  const show = await page.evaluate((key) => {
    const up = (sel) => { const el = document.querySelector(sel); return !!el && !el.hidden && el.getBoundingClientRect().width > 0; };
    const says = (sel) => (up(sel) ? document.querySelector(sel).textContent.replace(/\s+/g, ' ').trim() : '');
    return { film: window.__game.campaign.snapshot().film.disturbed, kept: JSON.parse(window.localStorage.getItem(key)).chapters.c2.disturbed, up: up('#end-show'), count: says('#end-show-count'), none: says('#end-show-none'), full: says('#end-show-full'), best: says('#end-show-best'), turned: document.querySelectorAll('#end-show .show-head.is-turned').length };
  }, ROAD_KEY);
  check('reel: ... and with how many of the audience were disturbed, which is kept', Number.isInteger(show.film) && show.up && show.kept === show.film && show.turned === Math.min(5, show.film) && show.best === (show.film === 0 ? '' : wording(lang, 'campaign.result.c2.disturbed.fewer'))
    && (show.film === 0 ? show.none === wording(lang, 'campaign.result.c2.disturbed.none') && show.full === wording(lang, 'campaign.result.c2.disturbed.full') && show.count === '' : show.count === tidied(filled(lang, 'campaign.result.c2.disturbed.count', { n: show.film })) && show.none === '' && show.full === ''), JSON.stringify(show));
  check('reel: ... and the chapter is kept as done, its place gone', r.kept === null && r.done.includes('c1') && r.done.includes('c2'), `checkpoint ${r.kept ? r.kept.id : 'none'}, done: ${r.done.join(', ')}`);
  await checkWording(page, pass, 'reel: finished');
  await shot(page, pass.touch ? 'mobile-reel-finished' : 'desktop-reel-finished');
  if (pass.touch) await page.tap('#btn-quit'); else await page.keyboard.press('Enter');
  check(`reel: ${pass.touch ? 'a tap' : 'Enter'} goes back to the title`, await untilMode(page, 'menu'));
  await frames(page);
  const best = await page.evaluate((key) => { const c = JSON.parse(window.localStorage.getItem(key)).chapters.c2; return { time: c.best > 0 ? c.best : c.time, lamps: c.lamps, line: c.disturbed === 0 ? 'campaign.squad.title.c2.full' : 'campaign.squad.title.c2.done' }; }, ROAD_KEY);
  check('reel: ... which has the chapter as finished, with its best time', (await chosen()) === 'c2' && (await reads(page, '#btn-campaign-line')) === tidied(filled(lang, best.line, { time: clockText(best.time), n: best.lamps })), quote(await reads(page, '#btn-campaign-line')));
}

/**
 * The three first-time lines of a run with companions (src/campaign/coach.js; owner's decision I-5), each once
 * on its occasion and in the page's language: a companion on the ground within a walk (at the foot of the
 * screen, naming the key or the touch page's button), that companion's death (their name, and where they come
 * back), and the player's own fall (read on the ground: in the notice lane, with the down view up). The run is
 * a fresh one on a save that was taught the seven lines of a run of one; it leaves a fresh run of four behind.
 */
async function squadCoach(page, pass) {
  const lang = session.lang;
  const untilRoad = (fn, arg) => until(page, fn, arg, 30000);
  const name = (id) => wording(lang, `campaign.squad.name.${id}`);
  const SEVEN = ['take', 'box', 'cap', 'sleeper', 'saved', 'gate', 'speaker'];
  const begin = async (taught) => {
    await page.evaluate(() => window.__game.ctx.events.emit('ui:quit', {}));
    await untilMode(page, 'menu');
    await page.evaluate(([key, list]) => {
      const G = window.__game;
      if (list) {
        const raw = window.localStorage.getItem(key);
        const save = raw ? JSON.parse(raw) : { v: 1, chapters: {}, checkpoint: null, taught: [] };
        save.taught = list;
        save.checkpoint = null;
        window.localStorage.setItem(key, JSON.stringify(save));
      }
      const d = G.debug; d.timeScale = 1; d.god = true; d.noSpawn = true;
      G.start({ game: 'campaign' });
    }, [ROAD_KEY, taught]);
    await until(page, () => window.__game.ctx.state.mode === 'playing' && window.__game.ctx.game === 'campaign' && window.__game.campaign.snapshot().state === 'playing', null, 30000);
    await frames(page, 3);
  };
  await begin(SEVEN);
  const coachEl = () => page.evaluate(() => { const el = document.querySelector('#hud-coach'); return { on: el.classList.contains('is-on'), line: el.classList.contains('is-line'), text: el.textContent.replace(/\s+/g, ' ').trim() }; });
  const pace = (n) => page.evaluate((scale) => { window.__game.debug.timeScale = scale; }, n);
  const coachNow = () => page.evaluate(() => { const c = window.__game.campaign.snapshot().coach; return `line ${c.line}, waiting ${c.waiting.join(' ') || 'none'}, told ${c.told.join(' ') || 'none'}`; });

  // A companion goes down 4 m from the player, and nobody else lifts him: the line about lifting.
  await page.evaluate(() => {
    const G = window.__game; const ctx = G.ctx; const K = ctx.config.campaign.squad;
    const seen = window.__squadCoach = { ids: [], delay: K.liftFriendDelay };
    seen.off = ctx.events.on('campaign:coach', (e) => seen.ids.push(e.id));
    K.liftFriendDelay = 1e9;
    const b = ctx.survivors[1];
    b.damage(5000, b.pos, 'acid');
  });
  const liftUp = await untilRoad(() => window.__game.campaign.snapshot().coach.line === 'lift');
  await frames(page, 2);
  const lift = await coachEl();
  const liftWants = tidied(wording(lang, coachKey('lift', pass.touch, true)));
  check(`squad: a companion goes down within a walk: the line says how to lift them, naming ${pass.touch ? 'the touch page\'s button' : 'the key'}, in the page's language`,
    liftUp && lift.on && lift.line && lift.text === liftWants && (pass.touch ? liftWants.toLowerCase().includes(wording(lang, 'campaign.touch.use').toLowerCase()) : / E$/.test(liftWants)), `${quote(lift.text)}; ${await coachNow()}`);

  // He dies there: the line with his name, once the first has gone and the gap after it has passed.
  await page.evaluate(() => {
    const G = window.__game;
    const rec = G.campaign.part('squad').records()[0];
    const b = G.ctx.survivors[1];
    if (!b.downed) b.damage(5000, b.pos, 'acid');
    rec.bar = 0.001;
  });
  await pace(4);
  const died = await untilRoad(() => window.__game.ctx.survivors[1].alive === false);
  const rejoinUp = await untilRoad(() => window.__game.campaign.snapshot().coach.line === 'rejoin');
  await pace(1);
  await frames(page, 2);
  const rejoin = await coachEl();
  const rejoinWants = tidied(filled(lang, 'campaign.coach.rejoin', { name: name('zhou') }));
  check('squad: a companion dies with a checkpoint ahead: the line names them and says where they come back, in the page\'s language',
    died && rejoinUp && rejoin.on && rejoin.line && rejoin.text === rejoinWants && rejoinWants.includes(name('zhou')), `${quote(rejoin.text)}; ${await coachNow()}`);

  // The player falls, once that line has gone and the gap after it has passed: the fall's line is read on the
  // ground. It stands in the notice lane, the down view is up, and the foot of the screen shows no line.
  await pace(4);
  await untilRoad(() => window.__game.campaign.snapshot().coach.line === null);
  const gone = await page.evaluate(() => window.__game.campaign.snapshot().time);
  await untilRoad((t0) => window.__game.campaign.snapshot().time >= t0 + window.__game.ctx.config.campaign.coach.gap + 0.5, gone);
  await pace(1);
  await page.evaluate(() => {
    const G = window.__game; const ctx = G.ctx; const P = ctx.player;
    ctx.config.campaign.squad.liftFriendDelay = window.__squadCoach.delay;
    ctx.debug.god = false; P.damage(5000, P.pos, 'acid'); ctx.debug.god = true;
  });
  const downUp = await untilRoad(() => { const c = window.__game.campaign.snapshot().coach; return c.line === 'down' && c.lane === true; });
  await frames(page, 2);
  const laneRead = () => page.evaluate(() => {
    const el = document.querySelector('#hud-coach');
    const rows = [...document.querySelectorAll('#hud-toasts .toast')].filter((row) => row.getBoundingClientRect().height > 1 && getComputedStyle(row).opacity > 0.05)
      .map((row) => row.querySelector('.toast-text').textContent.replace(/\s+/g, ' ').trim()).filter((words) => words !== '');
    return { rows, foot: el.classList.contains('is-on') && el.classList.contains('is-line'), act: document.querySelector('#cg-act').dataset.show || '', downed: window.__game.ctx.player.downed === true };
  });
  const down = await laneRead();
  const downWants = tidied(wording(lang, coachKey('down', pass.touch, true)));
  check('squad: the player\'s first fall among four: the line is read on the ground, in the notice lane, in the page\'s language, with the down view up',
    downUp && down.downed && down.rows.includes(downWants) && !down.foot && down.act === 'down', `the lane reads ${JSON.stringify(down.rows)}, wanted ${quote(downWants)}; the foot shows a line: ${down.foot}; ${down.act} is up; ${await coachNow()}`);
  await checkWording(page, pass, 'road: play');
  // The row in the lane is the line's own: it follows the language when that is switched, and comes back with it.
  const elsewhere = LANGUAGES.find((l) => l !== lang);
  const reworded = [];
  for (const to of [elsewhere, lang]) {
    await page.evaluate((l) => { window.__game.i18n.setLanguage(l, { remember: false }); }, to);
    await frames(page, 2);
    reworded.push((await laneRead()).rows);
  }
  const rewordWants = [elsewhere, lang].map((l) => tidied(wording(l, coachKey('down', pass.touch, true))));
  check('squad: ... and the line in the lane follows the language when it is switched', reworded[0].includes(rewordWants[0]) && !reworded[0].includes(rewordWants[1]) && reworded[1].includes(rewordWants[1]) && rewordWants[0] !== rewordWants[1],
    `in ${elsewhere} the lane reads ${JSON.stringify(reworded[0])}, back in ${lang} ${JSON.stringify(reworded[1])}`);

  // The player stands before the line's seconds are over: its row fades then. (Its own clock is the page's, not the
  // game's, so it is held at its beginning until the line has gone; what is read is how far it was put forward.)
  await pace(4);
  const faded = await page.evaluate((words) => new Promise((done) => {
    const G = window.__game;
    const tidy = (el) => el.textContent.replace(/\s+/g, ' ').trim();
    const row = [...document.querySelectorAll('#hud-toasts .toast-body')].find((el) => tidy(el.querySelector('.toast-text')) === words);
    const life = () => (row ? row.getAnimations()[0] : null);
    const until = performance.now() + 60000;
    let after = 0;
    const look = () => {
      const up = G.campaign.snapshot().coach.line === 'down';
      const anim = life();
      if (up && anim) anim.currentTime = 600;
      if (!up) after += 1;
      if (after < 3 && performance.now() < until) { requestAnimationFrame(look); return; }
      const all = anim ? anim.effect.getTiming().duration : 0;
      done({ gone: !up, held: !!row, share: anim ? Math.round((anim.currentTime / all) * 100) / 100 : 1 });
    };
    look();
  }), downWants);
  check('squad: ... and it goes when the player stands: its row fades instead of standing its 6 s', faded.gone && faded.held && faded.share >= 0.86, JSON.stringify(faded));

  // Each was said once: a second fall of the player and of a companion bring nothing, and the save keeps the three.
  const stood = await untilRoad(() => window.__game.ctx.player.downed !== true && window.__game.campaign.snapshot().coach.line === null);
  const later = await page.evaluate(() => window.__game.campaign.snapshot().time);
  await untilRoad((t0) => window.__game.campaign.snapshot().time >= t0 + window.__game.ctx.config.campaign.coach.gap + 2, later);
  await page.evaluate(() => {
    const G = window.__game; const ctx = G.ctx; const P = ctx.player;
    const b = ctx.survivors[2];
    b.damage(5000, b.pos, 'acid');
    ctx.debug.god = false; P.damage(5000, P.pos, 'acid'); ctx.debug.god = true;
  });
  const again = await page.evaluate(() => window.__game.campaign.snapshot().time);
  await untilRoad((t0) => window.__game.campaign.snapshot().time >= t0 + 3, again);
  await pace(1);
  const once = await page.evaluate((key) => {
    const G = window.__game; const seen = window.__squadCoach;
    if (typeof seen.off === 'function') seen.off();
    delete window.__squadCoach;
    const save = JSON.parse(window.localStorage.getItem(key));
    return { ids: seen.ids, v: save.v, taught: save.taught };
  }, ROAD_KEY);
  check('squad: each of the three lines is said once, and the save keeps them beside the seven with its version unchanged',
    stood && JSON.stringify(once.ids) === JSON.stringify(['lift', 'rejoin', 'down']) && once.v === 1 && JSON.stringify(once.taught) === JSON.stringify([...SEVEN, 'lift', 'rejoin', 'down']),
    `said: ${once.ids.join(', ') || 'nothing'}; the save, version ${once.v}, holds ${once.taught.join(', ')}`);
  // A fresh run of four for what follows.
  await begin(null);
}

/**
 * The companions on the screen (src/hud.js; design 4.6, owner's decision H-7), in a run that is on: a run of
 * four shows a plate for each of the three companions and a run of one none; a companion's line stands in the
 * notice lane in the page's language with its speaker's name; and the lane never holds more rows than its limit,
 * however many are said into it (on an upright phone the limit is two).
 */
async function squadHud(page, pass) {
  const lang = session.lang;
  const size = CONFIG.campaign.squad.size;
  const ids = SQUAD_ORDER.slice(0, size - 1);
  // (toll: the arc of the Gong-Beater's strokes lies in the same square, and is nobody's trouble.)
  const plates = () => page.evaluate(() => {
    const G = window.__game;
    const up = [...document.querySelectorAll('#cg-mates .cg-mate')].filter((el) => { const b = el.getBoundingClientRect(); return b.width > 0 && b.height > 0 && getComputedStyle(el).visibility !== 'hidden'; });
    return { up: up.map((el) => el.id), all: document.querySelectorAll('.cg-mate').length, arcs: document.querySelectorAll('.cg-arc:not(.cg-toll)').length, toll: document.querySelectorAll('.cg-toll').length, line: !!document.querySelector('#cg-down-mate'),
      squad: G.campaign.snapshot().squad.length, glyphs: up.map((el) => el.querySelector('.cg-glyph').textContent).join(''), marked: up.filter((el) => el.querySelector('[lang]')).length };
  });
  await page.evaluate(() => { const d = window.__game.debug; d.timeScale = 1; d.god = true; d.noSpawn = true; });
  await frames(page, 3);
  const four = await plates();
  if (FOUR) {
    // The character is the page's (owner's decision I-5): the character of the name on a Chinese page, the initial on an English one.
    const marks = ids.map((id) => wording(lang, SQUAD_MARK_KEY + id)).join('');
    check('squad: a run of four shows a plate for each companion, with their character in the page\'s language', four.squad === size && four.up.join() === ids.map((id) => `cg-mate-${id}`).join() && four.glyphs === marks
      && new Set(Array.from(marks)).size === ids.length && (lang === CHINESE_LANGUAGE || !CHINESE.test(marks)) && four.marked === 0
      && four.arcs === ids.length && four.line, `${four.squad} survivors; plates ${four.up.join(', ') || 'none'} reading ${quote(four.glyphs)}, expected ${quote(marks)}; ${four.marked} of them marked as another language; ${four.arcs} arcs`);
    // ... and it follows the language when that is switched in the run, and comes back with it.
    const other = LANGUAGES.find((l) => l !== lang);
    const switched = [];
    for (const to of [other, lang]) {
      await page.evaluate((l) => { window.__game.i18n.setLanguage(l, { remember: false }); }, to);
      await frames(page, 2);
      switched.push((await plates()).glyphs);
    }
    const wanted = [other, lang].map((l) => ids.map((id) => wording(l, SQUAD_MARK_KEY + id)).join(''));
    check('squad: the plates\' characters follow the language when it is switched in the run', JSON.stringify(switched) === JSON.stringify(wanted) && wanted[0] !== wanted[1],
      `in ${other} they read ${quote(switched[0])}, back in ${lang} ${quote(switched[1])}; expected ${quote(wanted[0])} and ${quote(wanted[1])}`);
    // Five lines said into the lane one after another, as src/campaign/squadtalk.js sends them: after each the
    // rows that are up are counted, and the last one is read.
    const names = ['open', 'tide', 'mateDown', 'far', 'gate'];
    const lane = async () => page.evaluate((list) => {
      const G = window.__game; const hud = G.ctx.hud;
      const seen = [];
      for (let i = 0; i < list.length; i++) {
        G.ctx.events.emit('campaign:squad:say', { who: ['zhou', 'hui', 'shitou'][i % 3], key: `campaign.squad.line.${list[i]}`, about: list[i] === 'mateDown' ? 'zhou' : null });
        seen.push(hud.notices().up);
      }
      const rows = [...document.querySelectorAll('#hud-toasts .toast')].filter((el) => el.querySelector('.toast-icon .cg-shape') && el.getBoundingClientRect().height > 0);
      return { seen, limit: hud.notices().limit, rows: rows.length, texts: [...document.querySelectorAll('#hud-toasts .toast-text')].map((el) => el.textContent.replace(/\s+/g, ' ').trim()) };
    }, names);
    const name = (id) => wording(lang, `campaign.squad.name.${id}`);
    const lastLine = tidied(filled(lang, 'campaign.squad.line.gate', { who: name('hui') }));
    const downLine = tidied(filled(lang, 'campaign.squad.line.mateDown', { who: name('shitou'), name: name('zhou') }));
    const wide = await lane();
    check('squad: the notice lane holds a companion\'s lines in the page\'s language, never more than three', wide.limit === 3 && Math.max(...wide.seen) === 3 && wide.seen.join() === '1,2,3,3,3'
      && wide.texts.includes(lastLine) && wide.texts.includes(downLine), `rows up after each line: ${wide.seen.join(', ')}, limit ${wide.limit}; the lane reads ${JSON.stringify(wide.texts)}, expected among them ${quote(lastLine)} and ${quote(downLine)}`);
    if (pass.touch) {
      // ... and on the same phone held upright, never more than two.
      const was = page.viewportSize();
      await page.setViewportSize({ width: was.height, height: was.width });
      await frames(page, 3);
      await page.evaluate(() => window.__game.ctx.hud.reset());
      const tall = await lane();
      check('squad: ... and on an upright phone never more than two', tall.limit === 2 && Math.max(...tall.seen) === 2 && tall.seen.join() === '1,2,2,2,2' && tall.texts.includes(lastLine),
        `rows up after each line: ${tall.seen.join(', ')}, limit ${tall.limit}; the lane reads ${JSON.stringify(tall.texts)}`);
      const row = await plates();
      check('squad: ... where the plates stand in a row under the objective', row.up.length === ids.length && await page.evaluate(() => {
        const boxes = [...document.querySelectorAll('#cg-mates .cg-mate')].map((el) => el.getBoundingClientRect());
        const goal = document.querySelector('#cg-goal .wave-plate').getBoundingClientRect();
        return boxes.every((b) => Math.abs(b.top - boxes[0].top) < 1 && b.top >= goal.bottom - 0.5 && b.right <= window.innerWidth);
      }), `plates ${row.up.join(', ') || 'none'}`);
      await page.setViewportSize(was);
      await frames(page, 3);
    }
    await page.evaluate(() => window.__game.ctx.hud.reset());
  }
  // A run of one, on the same page: the squad is mustered by the size the configuration has when the run is entered.
  await page.evaluate(() => window.__game.ctx.events.emit('ui:quit', {}));
  await untilMode(page, 'menu');
  await page.evaluate(() => { const G = window.__game; const S = G.ctx.config.campaign.squad; const was = S.size; S.size = 1; G.start({ game: 'campaign' }); S.size = was; });
  await until(page, () => window.__game.ctx.state.mode === 'playing' && window.__game.ctx.game === 'campaign', null, 30000);
  await frames(page, 3);
  const one = await plates();
  check('squad: a run of one shows no plate, no arc and no line about a companion', one.squad === 1 && one.all === 0 && one.arcs === 0 && one.toll === 0 && !one.line
    && await page.evaluate(() => !document.querySelector('#hud-root').hasAttribute('data-squad')), `${one.squad} survivors, ${one.all} plates, ${one.arcs} arcs`);
}

const passes = [['desktop 1280x720', { width: 1280, height: 720 }, opt.road ? roadPass : desktopPass]];
if (opt.fallback) passes.push(['fallback look 960x540', { width: 960, height: 540, pointerLock: 'deny' }, fallbackPass]);
if (opt.mobile) passes.push(['touch 844x390', { mobile: true }, opt.road ? roadPass : mobilePass]);
const sessions = sessionLanguages.map((lang) => ({ lang, live: lang === SWITCH_SESSION, builtFor: null, checks: 0, failed: 0, seconds: 0 }));
for (session of sessions) {
  const startedAt = Date.now();
  for (const [name, openOptions, body] of passes) {
    if (session.builtFor) console.log(`${name}, ${session.lang}: left out, the page is built for ${session.builtFor}`);
    else await runPass(name, openOptions, body);
  }
  session.seconds = Math.round((Date.now() - startedAt) / 1000);
}
clearTimeout(watchdog);
console.log('');
for (const { lang, checks, failed, seconds, road: roadSeconds } of sessions) console.log(`${lang}: ${checks} checks, ${failed} failed, ${seconds} s${roadSeconds ? ` (${roadSeconds} s of them the second game's stage)` : ''}`);
console.log(failures ? `\n${failures} check(s) failed` : '\nall checks passed');
process.exit(failures ? 1 : 0);
