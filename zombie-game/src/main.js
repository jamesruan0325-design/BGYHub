// Entry point: builds the renderer and the shared context, creates every system, runs the
// state machine (menu → playing ⇄ paused → gameover) and the frame loop.
import * as THREE from 'three';
import { CONFIG } from './config.js';
import { createEvents } from './events.js';
import { createScore } from './score.js';
import { loadJSON, saveJSON } from './storage.js';
import { LANGUAGES, getLanguage, onLanguageChange, setLanguage, t } from './i18n.js';
import { angleDelta, blastCoverHeight, blastSheltered, clamp, damp, explosionFalloff, lerp, rayAABB, shellAimPitch, smoothstep } from './mathutil.js';
import { createInput } from './input.js';
import { createWorld } from './world.js';
import { createNav } from './nav.js';
import { createWaveDirector } from './waves.js';
import { createPlayer } from './player.js';
import { createWeapons } from './weapons.js';
import { createZombies } from './zombies.js';
import { createBarrels } from './barrels.js';
import { createGames } from './games.js';
import { createCampaign } from './campaign/index.js';
import { createPickups } from './pickups.js';
import { createEffects } from './effects.js';
import { createAudio } from './audio.js';
import { createHud } from './hud.js';
import { createPortal } from './portal/index.js';

const MAX_FRAME_DT = 0.05;      // simulation never advances more than this per frame
const MAX_REAL_DT = 0.25;       // real-time timers ignore more than this per frame (a tab that was away)
const DEATH_SLOWMO_TIME = 2.2;  // real seconds between dying and the game-over screen
const NAV_RETARGET_INTERVAL = 0.2;
const SPAWN_PICK_TRIES = 4;        // draws for a spawn point clear of the drums before the spawn is put back in the queue
const PAUSE_REDRAW_INTERVAL = 1;   // seconds between repaints of the still picture behind the pause menu
const FAULT_FRAME_LIMIT = 60;      // consecutive frames with a failing system before the game stops with a message
const FAULT_REPORT_LIMIT = 20;     // failures written to the console per session: one that comes and goes must not flood it

// Render resolution. A preset's pixelRatio caps devicePixelRatio; the budget caps the drawing buffer
// (in pixels) on large HiDPI viewports, but never below one buffer pixel per CSS pixel.
const PIXEL_BUDGET = { low: 1.0e6, medium: 2.3e6, high: 3.7e6 };
const TOUCH_AUTO_PIXEL_RATIO = 1.5;   // 'auto' on touch: the low preset, sharpened for dense phone screens

// Adaptive quality (setting 'auto'): slow frame-rate samples lower resolution and shadows step by step.
const PERF_WINDOW = 2.5;        // seconds of play per frame-rate sample
const PERF_MIN_FPS = 27;        // just under the 30 Hz that power-saving modes and some displays cap at
const PERF_STRIKES = 2;         // slow samples in a row before a step down
const PERF_MAX_GAP = 1;         // a longer frame is a stall, not a sample
const PERF_STEP_GAIN = 1.08;    // a resolution step is kept only if the frame rate rises by this factor
const MIN_RENDER_SCALE = 0.64;  // lowest resolution, as a fraction of one buffer pixel per CSS pixel

const SENSITIVITY_RANGE = [0.3, 2.5];   // same limits as the settings sliders
const VOLUME_RANGE = [0, 1];

// Test bot (debug.bot). Once it has found one of the later guns it chooses by range and target, and
// keeps the gun it holds while a zombie is near: a switch is a third of a second without a shot, which
// at that range is what gets the bot bitten or caught in a burster's blast (measured: switching to
// the SMG as zombies closed in doubled the damage runners and bursters did in wave 6).
const BOT_LATER_GUNS = ['smg', 'sniper', 'launcher'];   // with none of these the bot keeps its first rule
const BOT_NEAR = 9;               // metres: a zombie this close keeps the gun in hand while it can fire
const BOT_CALM = 14;              // nothing this close: the bot tops up the magazine of a later gun in hand…
const BOT_TOP_UP = 1 / 3;         // …once it is down to this share (not after every shot at a far target).
                                  // The first three guns reload as they always did, when empty: the bot's
                                  // play with them is the measure the later guns are weighed against.
// The sniper rifle at a brute beyond this, kept while the brute is no more than BOT_KEEP nearer: in those
// 4 m (1.9 s at a wave-6 brute's 2.15 m/s) the bolt gets two rounds off, the two head shots such a brute
// takes, after the switch and the aim (0.5 s). From 12 m the brute was within BOT_NEAR 1.4 s later: one
// round for two switches. Not at walkers far out: the bot's rifle, aimed at heads, kills them about as
// soon at 30 m (0.5 s against the bolt's 1.25 s a round), without the slow walk of a raised scope.
const BOT_SNIPER_BIG = 16;
const BOT_SNIPER_READY = 0.9;     // the sniper rifle fires only this far into its aim (poor from the hip)
const BOT_LAUNCHER_MARGIN = 3;    // the launcher is taken up this far beyond its safe distance…
const BOT_LAUNCHER_MAX = 26;      // …and no farther than this (its arc comes down sooner)…
const BOT_LAUNCHER_PACK = 3;      // …at a target with this many zombies (itself included) within…
const BOT_LAUNCHER_CLUSTER = 0.6; // …this share of the blast radius of it (a brute is the sniper rifle's)
const BOT_LAUNCHER_AIM_Y = 0.9;   // metres above a zombie's feet the bot aims a shell at
const BOT_KEEP = 4;               // metres a held gun's range bounds are widened by (no swapping about a bound)
// Otherwise the first of these that can shoot. The rifle first: aimed at heads, as the bot aims, it
// kills sooner than the SMG at any range. So the SMG is the gun it fights with until the rifle is found
// or when the rifle has run dry, and an empty rifle close in is reloaded, not swapped for the SMG. The
// swap (quicker than a reload) left the rifle empty: the bot fought on with the SMG, and gave up the
// rifle's reload whenever it came back to it with a zombie near. Measured in wave 6 from its start,
// both guns loaded, 96 seeds: with the swap the SMG was in hand 52 % of the time, 13 switches a
// minute, and the bot died in 35 waves; with these rules (no swap, the sniper rifle's hand-over to
// this order close in, and BOT_SNIPER_BIG at 16 m) in 18, as with only the first three guns (16).
const BOT_ORDER = ['rifle', 'smg', 'shotgun', 'pistol', 'sniper'];
const BOT_SWITCH_HOLD = 1.5;      // seconds a choice of gun stands before it is weighed again

// Game-over camera: rises from the death pose into a slow orbit round the place the player fell.
const OVER_EASE_TIME = 1.6;       // real seconds from the death pose to the orbit
const OVER_ORBIT_SPEED = 0.08;    // rad/s
const OVER_ORBIT_START = 2.5;     // rad round from behind the player's back: ahead and to one side
const OVER_ELEVATION = 0.5;       // rad above the horizon, seen from the body
const OVER_DISTANCE = 8.5;        // metres from the body, less where the world is in the way
const OVER_MIN_DISTANCE = 0.1;
const OVER_CLEARANCE = 0.35;      // metres kept between the camera and anything solid
const OVER_PROBE_STEP = 0.06;     // rad from one probe ray to the next: the camera's own and OVER_PROBES either side of it
const OVER_PROBES = 3;            // a lead of two seconds and more on the orbit, enough to close in gently
const OVER_LEAD_SHARE = 0.5;      // the outermost probes pull by this share of what is in their way: they only start the move in
const OVER_PULL_RATE = 2.5;       // 1/s the camera closes in at; it backs off at OVER_RELEASE_RATE
const OVER_RELEASE_RATE = 1.2;
const OVER_LIFT_BELOW = 4.5;      // closer than this the camera also rises, to look down past the horde
const OVER_LIFT = 0.8;            // metres of height per metre closer
const OVER_TURN_AHEAD = 0.3;      // rad: the orbit turns back from anything this far ahead that would bring it that close
const OVER_TURN_RATE = 1.5;       // 1/s the orbit changes direction at
const OVER_PIVOT_HEIGHT = 1.0;
const OVER_FOCUS_HEIGHT = 0.7;
const OVER_FOCUS_SIDE = 0.2;      // wide screen: the body sits this fraction of the half-width right of centre
const OVER_FOCUS_NEAR = 0.54;     // tall screen: the aim moves this fraction of the way from the body to the ground under the camera
// Metres from the camera to the body per metre between them over the ground, on the full orbit.
const OVER_SLANT = Math.hypot(1, Math.tan(OVER_ELEVATION) + (OVER_PIVOT_HEIGHT - OVER_FOCUS_HEIGHT) / (OVER_DISTANCE * Math.cos(OVER_ELEVATION)));

// The page's own messages, as keys of the string tables.
const TEXT_BOOT_FAILED = 'game.page.bootFailed';
const TEXT_RUN_FAILED = 'game.page.runFailed';
const TEXT_CONTEXT_LOST = 'game.page.contextLost';
const TEXT_NO_CANVAS = 'game.page.noCanvas';
const TEXT_NO_WEBGL = 'game.page.noWebGL';
const NOTICE_COMPACT_BELOW = 320; // CSS px of window height under which the notice plate is set smaller
const NOTICE_NARROW_BELOW = 480;  // CSS px of window width under which it already is so ...
const NOTICE_NARROW_COMPACT_BELOW = 420;  // ... in a window lower than this

// Both messages stay up for as long as their cause lasts, so each remembers the key of its
// text and says it again in the language the player switches to.
let fatalKey = '';
let noticeKey = '';

/** `key` names the message in the string tables. */
function showFatal(key) {
  let el = document.getElementById('fatal');
  if (!el) {
    el = document.createElement('div');
    el.id = 'fatal';
    el.style.cssText = 'position:fixed;inset:0;display:flex;align-items:center;justify-content:center;' +
      'padding:24px;background:#0b0e10;color:#e8e2d4;font:16px/1.6 system-ui,sans-serif;text-align:center;z-index:999';
    document.body.appendChild(el);
  }
  fatalKey = key;
  el.textContent = t(key);
  el.hidden = false;
}

/**
 * A plate over every screen, under the fatal message. The HUD's toasts cannot carry a notice
 * that has to be read on the title, pause and game-over screens: they are hidden there.
 * `key` names the message in the string tables.
 */
function showNotice(key) {
  let el = document.getElementById('notice');
  if (!el) {
    el = document.createElement('div');
    el.id = 'notice';
    el.setAttribute('role', 'status');
    el.style.cssText = 'position:fixed;left:50%;transform:translateX(-50%);' +
      'width:max-content;max-width:92%;background:var(--slate, #1b2730);' +
      'border-left:3px solid var(--sodium, #f1a43a);color:var(--sodium, #f1a43a);font-weight:500;letter-spacing:.08em;' +
      'text-align:center;word-break:keep-all;text-wrap:balance;pointer-events:none;z-index:900';
    document.body.appendChild(el);
  }
  noticeKey = key;
  fitNotice(el);
  el.textContent = t(key);
  el.hidden = false;
}

/**
 * In a very short window the game-over score sits close under the top edge: there the plate is
 * set small and tight enough to end above its digits. A phone on its side has room for the
 * full-size plate. A narrow window is short for it sooner: the full-size plate takes two lines
 * there, and the report under it, with fewer columns, starts higher up. The small plate's type
 * follows the width, so that it is still one line in a window 360px wide. Narrower than that it
 * takes two, and in a window lower than some 370px the second lies on the top of the digits.
 * The English sentence has twice the characters at half the width: with the spacing Chinese is
 * set in it would run a third wider than the Chinese one and break where that does not, so it
 * gets little spacing, and none in the small plate.
 */
function fitNotice(el) {
  const compact = window.innerHeight < NOTICE_COMPACT_BELOW
    || (window.innerWidth < NOTICE_NARROW_BELOW && window.innerHeight < NOTICE_NARROW_COMPACT_BELOW);
  el.style.top = `calc(${compact ? '.15rem' : '.9rem'} + env(safe-area-inset-top, 0px))`;
  el.style.padding = compact ? '.1rem .8rem' : '.4rem 1rem';
  el.style.fontSize = compact ? 'clamp(.75em, 3vw, .85em)' : '';
  el.style.lineHeight = compact ? '1.3' : '';
  if (getLanguage() === 'en') el.style.letterSpacing = compact ? '0' : '.02em';
  else el.style.letterSpacing = '.08em';
}

/** The window was resized or turned: a plate that is up is fitted to the new size. */
function refitNotice() {
  const el = document.getElementById('notice');
  if (el && !el.hidden) fitNotice(el);
}

function hideNotice() {
  const el = document.getElementById('notice');
  if (el) el.hidden = true;
}

/**
 * What the page says outside the HUD, in the language in use: its title, and a message that is
 * up. The notice plate is fitted to its sentence, so it is fitted again.
 */
function applyLanguage() {
  document.title = t('common.title');
  const fatal = document.getElementById('fatal');
  if (fatal && !fatal.hidden) fatal.textContent = t(fatalKey);
  const notice = document.getElementById('notice');
  if (notice && !notice.hidden) {
    fitNotice(notice);
    notice.textContent = t(noticeKey);
  }
}

function detectTouch() {
  if (!(navigator.maxTouchPoints > 0 || 'ontouchstart' in window)) return false;
  try {
    if (window.matchMedia('(pointer: coarse)').matches) return true;
  } catch {
    return true;
  }
  // A phone whose primary pointer reports as fine (a stylus model) still needs the touch controls;
  // a touch-screen laptop, with a desktop user agent, keeps mouse and keyboard.
  const uaData = navigator.userAgentData;
  if (uaData && typeof uaData.mobile === 'boolean') return uaData.mobile;
  return /Mobi|iPhone|iPod/i.test(navigator.userAgent || '');
}

function resolveQuality(name, isTouch) {
  if (Object.prototype.hasOwnProperty.call(CONFIG.quality, name)) return { ...CONFIG.quality[name] };
  // 'auto'. Adaptive quality steps a device down from here if it cannot keep up.
  return isTouch ? { ...CONFIG.quality.low, pixelRatio: TOUCH_AUTO_PIXEL_RATIO } : { ...CONFIG.quality.high };
}

/** Stored settings are untrusted: keep known keys of the right type, within the ranges the menu offers. */
function loadSettings() {
  const defaults = CONFIG.settingsDefaults;
  const settings = { ...defaults };
  const stored = loadJSON('settings', null);
  if (stored && typeof stored === 'object') {
    for (const key of Object.keys(defaults)) {
      if (typeof stored[key] === typeof defaults[key]) settings[key] = stored[key];
    }
  }
  settings.sensitivity = clamp(settings.sensitivity, SENSITIVITY_RANGE[0], SENSITIVITY_RANGE[1]);
  settings.volume = clamp(settings.volume, VOLUME_RANGE[0], VOLUME_RANGE[1]);
  if (!Object.prototype.hasOwnProperty.call(CONFIG.quality, settings.quality)) settings.quality = defaults.quality;
  return settings;
}

function toCount(value) {
  const n = Math.floor(Number(value));
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/** A stored record that is not a number could never be beaten: coerce it once, here. */
function loadBest() {
  const stored = loadJSON('best', null);
  const record = stored && typeof stored === 'object' ? stored : {};
  return { score: toCount(record.score), wave: toCount(record.wave) };
}

// ---- test bot: its choice of gun ----------------------------------------------------------
// Pure (exported for test/bot.test.js): `slots` is weapons.slots (indices follow CONFIG.weaponOrder),
// `cur` the slot in hand, `list` zombies.list, `target` the nearest live zombie and `dist` its distance.
const BOT_LATER_SLOTS = BOT_LATER_GUNS.map((id) => CONFIG.weaponOrder.indexOf(id)).filter((i) => i >= 0);
const BOT_LAUNCHER = CONFIG.weapons.launcher;
const botSlot = (id) => CONFIG.weaponOrder.indexOf(id);

function botCanShoot(slots, i) {
  const s = slots[i];
  return !!s && s.unlocked && (s.mag > 0 || s.reserve > 0);
}

/** Zombies (alive) within `radius` of `z` over the ground, `z` itself included. */
function botPack(list, z, radius) {
  let n = 0;
  for (let i = 0; i < list.length; i++) {
    const o = list[i];
    if (!o.alive) continue;
    const dx = o.pos.x - z.pos.x;
    const dz = o.pos.z - z.pos.z;
    if (dx * dx + dz * dz <= radius * radius) n += 1;
  }
  return n;
}

/**
 * The gun for the nearest zombie `target` at `dist`, once one of the later guns is in the kit:
 * the launcher at a pack beyond its safe distance; the sniper rifle at a brute some way off;
 * otherwise the first of BOT_ORDER that can shoot. `held` is the slot chosen now (its range
 * bounds are widened by BOT_KEEP).
 */
function botPick(slots, list, target, dist, held) {
  const launcher = botSlot('launcher');
  const sniper = botSlot('sniper');
  const keep = (i) => (i === held ? BOT_KEEP : 0);
  if (launcher >= 0 && botCanShoot(slots, launcher)
      && dist >= BOT_LAUNCHER.shell.safeDistance + BOT_LAUNCHER_MARGIN - keep(launcher) && dist <= BOT_LAUNCHER_MAX + keep(launcher)
      && botPack(list, target, BOT_LAUNCHER.shell.radius * BOT_LAUNCHER_CLUSTER) >= BOT_LAUNCHER_PACK) return launcher;
  if (sniper >= 0 && botCanShoot(slots, sniper) && target.type === 'brute' && dist >= BOT_SNIPER_BIG - keep(sniper)) return sniper;
  return botPrimary(slots);
}

/** The first gun of BOT_ORDER that can shoot (the pistol always can). */
function botPrimary(slots) {
  for (let k = 0; k < BOT_ORDER.length; k++) {
    const i = botSlot(BOT_ORDER[k]);
    if (i >= 0 && botCanShoot(slots, i)) return i;
  }
  return botSlot('pistol');
}

/**
 * Close in, the gun in hand stays while it can fire, and an empty magazine is reloaded, as with the
 * first rule (-1: no change). The sniper rifle and the launcher give way to the first gun of BOT_ORDER
 * that can shoot, empty or not: taking up whatever gun had a round left put the bot on a shotgun with
 * one shell and its 2.2 s reloads, close in, while the rifle lay empty.
 */
function botNear(slots, cur) {
  if (cur.id === 'sniper' || cur.def.shell) return botPrimary(slots);
  return botCanShoot(slots, slots.indexOf(cur)) ? -1 : botPrimary(slots);
}

/**
 * The bot's gun this frame: the slot to switch to, or −1 to keep the one in hand. `mem` carries the
 * choice from frame to frame ({ choice, hold, later }; `later`: one of the later guns is in the kit).
 * With none of them the bot keeps its first rule. With one it weighs the choice now and then while
 * nothing is near (botPick); with a zombie near it keeps firing what is in hand and swaps only when
 * that cannot fire (botNear).
 */
export function botGun(mem, slots, cur, target, dist, list, dt) {
  let later = false;
  for (let i = 0; i < BOT_LATER_SLOTS.length; i++) if (slots[BOT_LATER_SLOTS[i]].unlocked) later = true;
  mem.later = later;
  if (!later) {
    // The choice of the later rules means nothing yet, and is forgotten: every run starts here (with
    // the pistol), so none takes up its first later gun with the last run's choice still standing.
    mem.choice = -1;
    mem.hold = 0;
    // Prefer the highest unlocked weapon that still has ammunition.
    for (let i = slots.length - 1; i >= 0; i--) {
      const s = slots[i];
      if (s.unlocked && (s.mag > 0 || s.reserve > 0)) return cur !== s ? i : -1;
    }
    return -1;
  }
  mem.hold -= dt;
  const near = dist < BOT_NEAR;
  let pick = mem.choice;
  if (near) {
    const close = botNear(slots, cur);
    if (close >= 0) pick = close;
    else pick = slots.indexOf(cur);
  } else if (mem.choice < 0 || mem.hold <= 0 || !botCanShoot(slots, mem.choice)) {
    pick = botPick(slots, list, target, dist, mem.choice);
  }
  if (pick !== mem.choice) { mem.choice = pick; mem.hold = BOT_SWITCH_HOLD; }
  return cur !== slots[mem.choice] ? mem.choice : -1;
}

/**
 * A quiet moment (`calm`: no zombie within BOT_CALM) tops up the magazine of a later gun in hand
 * that is down to BOT_TOP_UP of it. Never one of the first three guns: they reload as on base.
 */
export function botTopUp(slots, cur, calm) {
  return calm && BOT_LATER_SLOTS.indexOf(slots.indexOf(cur)) >= 0
    && cur.mag <= cur.def.magSize * BOT_TOP_UP && cur.reserve > 0 && !cur.reloading;
}

/**
 * With a later gun in the kit, after the choice of gun (botGun): the bot's reload, scope and trigger for
 * the gun in hand `cur`, written into the input state `st`, whose `fire` already says whether the aim is
 * on the target. `dist` is the nearest zombie's distance, `ads` how far into its aim the gun is
 * (weapons.adsAmount), and `cover(d)` says whether something solid lies along the aim nearer than d
 * (botShellBlocked); it is asked only when a shell would otherwise leave.
 */
export function botTrigger(st, mem, slots, cur, dist, ads, cover) {
  // A quiet moment (nothing within BOT_CALM) tops up a later gun's magazine that is running low.
  if (botTopUp(slots, cur, dist >= BOT_CALM)) st.reloadPressed = true;
  // The sniper rifle is fired through its raised scope, once that is nearly up.
  if (cur.id === 'sniper' && dist >= BOT_NEAR) {
    st.ads = true;
    if (ads < BOT_SNIPER_READY) st.fire = false;
  }
  // Never a shell at a zombie inside the safe distance, nor with the next gun on its way, nor with
  // something solid in the way nearer than that: the shell would go off on it.
  const shell = cur.def.shell;
  if (shell && (dist < shell.safeDistance || cur !== slots[mem.choice] || cover(shell.safeDistance))) st.fire = false;
}

/** Is there cover (a prop, a wall, a drum) in `world` from `eye` along `aim` nearer than `dist`? */
export function botShellBlocked(world, eye, aim, dist) {
  if (!world || typeof world.raycast !== 'function') return false;
  const wall = world.raycast(eye, aim, dist);
  return !!wall && wall.dist < dist;
}

function boot() {
  const canvas = document.getElementById('game-canvas');
  if (!canvas) { showFatal(TEXT_NO_CANVAS); return; }

  const isTouch = detectTouch();
  const settings = loadSettings();
  const quality = resolveQuality(settings.quality, isTouch);

  /** @type {THREE.WebGLRenderer} */
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: quality.antialias, powerPreference: 'high-performance' });
  } catch (err) {
    console.error(err);
    showFatal(TEXT_NO_WEBGL);
    return;
  }
  renderer.shadowMap.enabled = true;               // per-light castShadow follows ctx.quality.shadows
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.autoClear = false;                      // the view-model is a second pass over the same frame

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(CONFIG.player.fov, 16 / 9, 0.08, 400);
  camera.rotation.order = 'YXZ';
  scene.add(camera);

  const events = createEvents();
  const ctx = {
    config: CONFIG,
    events,
    renderer,
    scene,
    camera,
    canvas,
    isTouch,
    settings,
    quality,
    rng: Math.random,
    /** The interface language (src/i18n.js), for tools and tests: read it, switch it, look a string up. */
    i18n: { getLanguage, setLanguage, t, LANGUAGES },
    /** mode: 'menu' | 'playing' | 'paused' | 'gameover'. time: seconds of play in this run. */
    state: { mode: 'menu', time: 0, dying: false },
    /**
     * Which game is on: 'wave' | 'campaign'. `campaign` is the second game once one is registered,
     * `arena` the wave game's own world, nav and barrels: all three are set by createGames() below.
     * world, nav and barrels further down are those of the game that is on.
     */
    game: 'wave', campaign: null, arena: null,
    /** renderEvery: draw only every Nth frame (tests fast-forward without paying for pixels). */
    debug: { god: false, timeScale: 1, bot: false, noSpawn: false, renderEvery: 1 },
    score: createScore(CONFIG.score),
    // systems, filled in below
    input: null, world: null, nav: null, director: null, player: null, weapons: null,
    zombies: null, barrels: null, pickups: null, effects: null, audio: null, hud: null,
    /** Shared explosion resolution, set below. */
    explode: null,
  };

  // ---- systems (construction order matters only where a factory reads another system) ----
  // Only in a build for a site that shows advertising (tools/build.mjs --portal): what may come between a press and
  // the run it asks for. It comes first: while it holds the page it must hear a key before the input and the menus do.
  const portal = ZG_PORTAL ? createPortal(ctx, ZG_PORTAL, { pause }) : null;
  ctx.portal = portal !== null;
  ctx.input = createInput(ctx);
  ctx.world = createWorld(ctx);
  ctx.nav = createNav({
    bounds: ctx.world.bounds,
    colliders: ctx.world.colliders,
    cellSize: CONFIG.arena.navCell,
    agentRadius: CONFIG.arena.navAgentRadius,
  });
  ctx.director = createWaveDirector(CONFIG.waves, ctx.rng);
  ctx.player = createPlayer(ctx);
  ctx.weapons = createWeapons(ctx);
  ctx.zombies = createZombies(ctx);
  ctx.barrels = createBarrels(ctx);
  ctx.pickups = createPickups(ctx);
  ctx.effects = createEffects(ctx);
  ctx.audio = createAudio(ctx);
  ctx.hud = createHud(ctx);

  // The world, the path field and the drums belong to the game that is on (src/games.js), so they
  // are not taken out of the context here: every use below reads ctx.world, ctx.nav, ctx.barrels.
  const { input, director, player, weapons, zombies, pickups, effects, audio, hud, score, state } = ctx;
  const games = createGames(ctx);
  const arena = games.arena;
  // A build that holds the campaign registers it on the next line, and nowhere else.
  games.register(createCampaign(ctx));

  // ---- shared combat helper ---------------------------------------------------------------
  const tmpV = new THREE.Vector3();
  const tmpV2 = new THREE.Vector3();
  const blastFrom = new THREE.Vector3();
  const blastRay = new THREE.Vector3();

  /** True when the world shelters the player from a blast at `centre` (see mathutil.blastSheltered). */
  function playerSheltered(centre) {
    const fromY = blastCoverHeight(ctx.world, centre.x, centre.y, centre.z, blastFrom, blastRay);
    player.getEyePosition(tmpV);
    return blastSheltered(ctx.world, centre.x, fromY, centre.z, tmpV.x, tmpV.z, player.radius,
      tmpV.y - CONFIG.player.eyeHeight * 0.5, tmpV.y, blastFrom, blastRay);
  }

  /**
   * Resolve an explosion: visuals/sound via the 'explosion' event, then damage to zombies,
   * barrels and the player (linear falloff, see mathutil.explosionFalloff; none behind cover).
   * @param {THREE.Vector3} position
   * @param {{radius:number, damage:number, source:'grenade'|'launcher'|'barrel'|'exploder', weaponId?:string,
   *          playerDamage?:number, zombieDamage?:number}} opts
   *   playerDamage / zombieDamage override the peak damage dealt to that side (default: damage).
   */
  ctx.explode = function explode(position, opts) {
    const pos = tmpV2.copy(position);            // callers may pass scratch vectors
    const radius = opts.radius;
    events.emit('explosion', { position: pos, radius, source: opts.source });
    const zombieDamage = opts.zombieDamage ?? opts.damage;
    const playerDamage = opts.playerDamage ?? opts.damage;
    zombies.damageRadius(pos, radius, zombieDamage, { source: 'explosion', weaponId: opts.weaponId || opts.source });
    ctx.barrels.damageRadius(pos, radius, opts.damage);
    if (player.alive && playerDamage > 0) {
      player.getEyePosition(tmpV);
      tmpV.y -= CONFIG.player.eyeHeight * 0.5;   // measure to the body centre
      const f = explosionFalloff(tmpV.distanceTo(pos), radius);
      if (f > 0 && !playerSheltered(pos)) player.damage(playerDamage * f, pos, 'explosion');
    }
  };

  // ---- run bookkeeping --------------------------------------------------------------------
  let best = loadBest();
  let waveFlawless = true;
  let deathTimer = 0;
  let navTimer = 0;
  let halted = false;             // a system kept failing: the loop has stopped behind a message
  let redraw = true;              // the picture changed while no frame was due (pause menu)
  let warmPending = true;         // shader variants of hidden objects still have to be compiled

  function resetRun() {
    botMem.choice = -1;
    botMem.hold = 0;
    state.time = 0;
    state.dying = false;
    deathTimer = 0;
    navTimer = 0;
    waveFlawless = true;
    score.reset();
    effects.reset();
    zombies.reset();
    ctx.barrels.reset();
    pickups.reset();
    player.reset();
    weapons.reset();
    // The wave game's own start. A campaign run starts in its enter(), which startRun() calls next.
    if (ctx.game === 'wave') {
      director.start();
      ctx.nav.updateTarget(player.pos.x, player.pos.z);
    }
  }

  /**
   * Show the place of `game` ('wave' | 'campaign') and put its world, path field and drums into
   * the context (src/games.js). Asking for the game that is on changes nothing.
   */
  function enterGame(game) {
    games.enter(game);
  }

  function setMode(mode) {
    state.mode = mode;
    redraw = true;
    input.setEnabled(mode === 'playing');
  }

  /** True (after telling the player) while the WebGL context is gone: nothing could be seen. */
  function pictureLost() {
    if (!renderer.getContext().isContextLost()) return false;
    showNotice(TEXT_CONTEXT_LOST);
    return true;
  }

  function showTitle() {
    bankRun();
    enterGame('wave');            // the title is the arena's
    resetRun();
    setMode('menu');
    input.exitLock();
    hud.showScreen('title', { best });
  }

  /**
   * Must run inside a user gesture (menu click): it unlocks audio and requests pointer lock.
   * @param {{game?: 'wave'|'campaign'}} [payload]  which game to start: the wave game when it names
   *   none. A campaign gets the whole payload in its enter(). A game this build cannot play is
   *   refused before anything is touched (games.wanted writes the one warning).
   */
  function startRun(payload) {
    const game = games.wanted(payload);
    if (game === null) return;
    if (halted || pictureLost()) return;
    bankRun();
    audio.unlock();
    input.requestLock();
    enterGame(game);
    resetRun();
    if (game === 'campaign') ctx.campaign.enter(payload);
    setMode('playing');
    hud.showScreen(null);
    events.emit('game:start', {});
  }

  function pause() {
    if (state.mode !== 'playing' || state.dying) return;
    setMode('paused');
    input.exitLock();
    hud.showScreen('pause', {});
    events.emit('game:pause', {});
  }

  /** Must run inside a user gesture. */
  function resume() {
    if (state.mode !== 'paused' || halted || pictureLost()) return;
    audio.unlock();
    input.requestLock();
    setMode('playing');
    hud.showScreen(null);
    events.emit('game:resume', {});
  }

  function buildStats() {
    const st = score.stats;
    return {
      score: score.score,
      wave: director.wave,
      time: state.time,
      kills: st.kills,
      headshots: st.headshots,
      accuracy: score.accuracy(),
      bestCombo: st.bestCombo,
      grenadeKills: st.grenadeKills,
      byType: { ...st.byType },
      best: best.score,
      bestWave: best.wave,
      isNewBest: false,
    };
  }

  /**
   * Fold a run's result into the stored record and into the stats that report it. The record is
   * the wave game's: a campaign run never reaches the storage key behind it.
   */
  function commitBest(stats) {
    if (ctx.game !== 'wave') return;
    if (stats.score > best.score) {
      stats.isNewBest = true;
      best = { score: stats.score, wave: Math.max(stats.wave, best.wave) };
    } else if (stats.wave > best.wave) {
      best = { score: best.score, wave: stats.wave };
    } else {
      return;
    }
    saveJSON('best', best);
    stats.best = best.score;
    stats.bestWave = best.wave;
  }

  /**
   * A run left through the pause menu, or stopped by halt(), still counts toward the record
   * (game over has banked its own).
   */
  function bankRun() {
    if (ctx.game !== 'wave') return;
    if (state.mode === 'playing' || state.mode === 'paused') commitBest(buildStats());
  }

  /** The end of a wave run. A campaign ends its runs itself, with screens of its own. */
  function gameOver() {
    if (ctx.game !== 'wave') return;
    const stats = buildStats();
    commitBest(stats);
    state.dying = false;
    setMode('gameover');
    input.exitLock();
    startOverCamera();
    hud.showScreen('gameover', stats);
    events.emit('game:over', { stats });
  }

  /**
   * The end of a campaign run, finished or failed: the campaign calls this (ctx.endRun) with
   * {chapter, done, failed, time, metres, progress, downs, retries, checkpoint}. After a failure the
   * view goes round the place as after a wave run; a chapter that was finished is looked at from
   * the place its level names (endView, src/campaign/level.js), since it may end indoors behind a
   * shutter, where a view round the player is a view of walls. A chapter that has something to see
   * off (the bus: src/campaign/busout.js) is shown that first: the loop steps it, the screen comes
   * when it is over or skipped, and 'campaign:end' with the screen. A page that draws no frames goes
   * straight on. The screen is the campaign's own,
   * and nothing is stored here: the record is the wave game's.
   * 'game:over' is not sent, since its listeners speak of a death; 'campaign:end' is.
   */
  function endCampaignRun(result) {
    if (ctx.game !== 'campaign' || state.mode !== 'playing') return;
    state.dying = false;
    setMode('gameover');
    startOverCamera();
    if (result && result.done) endView = typeof ctx.campaign.endView === 'function' ? ctx.campaign.endView(result) : null;
    const scene = result && result.done && typeof ctx.campaign.scene === 'function' ? ctx.campaign.scene() : null;
    if (scene && !(ctx.debug.renderEvery > 1)) {
      seenOff = { scene, result };
      hud.showScreen('scene');
      return;
    }
    showCampaignEnd(scene, result);
  }

  function showCampaignEnd(scene, result) {
    seenOff = null;
    if (scene) scene.settle();
    input.exitLock();
    hud.showScreen('chapterend', result);
    events.emit('campaign:end', result);
  }

  /** Any press during the scene a chapter ends with goes on to its screen, once the scene lets it. */
  function skipScene(e) {
    if (seenOff && !(e && e.repeat) && !(portal !== null && portal.returning())) seenOff.scene.skip();
  }
  ctx.endRun = endCampaignRun;

  // ---- event wiring -----------------------------------------------------------------------
  /**
   * A press that asks for a run. On a site's page an advertisement may come first, where nothing is going on: from the
   * title and from the screen a run ends with, and not where a run that is paused is begun again.
   */
  function askRun(payload) {
    if (portal === null || halted || (state.mode !== 'menu' && state.mode !== 'gameover')) { startRun(payload); return; }
    audio.unlock();               // the press is a gesture now; after an advertisement it is none any more
    portal.before(state.mode === 'menu' ? 'start' : 'next', state.mode === 'menu' ? 'begin-run' : 'next-run', () => startRun(payload));
  }
  events.on('ui:start', askRun);
  events.on('ui:restart', () => askRun(ctx.game === 'campaign' ? { game: 'campaign', chapter: ctx.campaign.chapter.id } : { game: ctx.game }));      // the same game again, and of the journey the chapter that is on
  events.on('ui:resume', resume);
  events.on('ui:quit', showTitle);

  events.on('input:lockchange', ({ locked }) => {
    if (!locked && state.mode === 'playing') pause();
    if (locked || !seenOff) return;
    // Esc gives the pointer back and is not heard as a key. On a site's page it may also be gone with the focus, which
    // is told a moment later and skips nothing.
    if (portal !== null) setTimeout(skipScene, 120);
    else skipScene();
  });
  window.addEventListener('keydown', skipScene, true);
  window.addEventListener('pointerdown', skipScene, true);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) pause();
    else redraw = true;           // a browser may drop the canvas of a tab that was away
  });
  window.addEventListener('blur', () => pause());

  // three.js restores its own GL state; the game only has to stop while nothing can be seen and
  // rebuild what depends on the context once it is back.
  canvas.addEventListener('webglcontextlost', () => {
    pause();
    showNotice(TEXT_CONTEXT_LOST);
  });
  canvas.addEventListener('webglcontextrestored', () => {
    hideNotice();
    warmPending = true;
    applyQuality();
  });

  events.on('weapon:fire', ({ hitZombie }) => {
    score.stats.shots += 1;
    if (hitZombie) score.stats.hits += 1;
  });
  // A launcher shell is fired as a shot and only counts as a hit when its blast reaches a zombie.
  events.on('weapon:hit', () => { score.stats.hits += 1; });

  // The score, the flawless wave and the slow death are the wave game's: the three listeners below
  // leave a campaign run alone (it keeps no score, and going down is not dying there).
  events.on('zombie:killed', ({ zombie, type, headshot, source }) => {
    if (ctx.game !== 'wave') return;
    const def = CONFIG.zombies[type] || (zombie && zombie.def);
    const r = score.onKill({ type, baseScore: def ? def.score : 100, headshot, source, time: state.time });
    events.emit('score:add', {
      amount: r.points, reason: 'kill', headshot: !!headshot, combo: r.combo, multiplier: r.multiplier, total: score.score,
    });
  });

  events.on('player:hurt', ({ amount }) => {
    if (ctx.game !== 'wave') return;
    score.stats.damageTaken += amount;
    waveFlawless = false;
  });

  events.on('player:died', () => {
    if (ctx.game !== 'wave') return;
    if (state.mode !== 'playing' || state.dying) return;
    state.dying = true;
    deathTimer = DEATH_SLOWMO_TIME;
  });

  let warmedShadows = ctx.quality.shadows;
  function applyQuality() {
    // Lit materials compile a different program with and without shadows.
    if (ctx.quality.shadows !== warmedShadows) {
      warmedShadows = ctx.quality.shadows;
      warmPending = true;
    }
    resize(true);
    events.emit('quality:change', { quality: ctx.quality });
  }

  // A setting is the player's, whichever game is on: one that is changed in the pause menu of a campaign run is
  // stored at once, as in a wave run, and with the same bytes. A campaign run stores nothing else under this key
  // and nothing under 'best'.
  events.on('ui:setting', ({ key, value }) => {
    if (!(key in CONFIG.settingsDefaults)) return;
    settings[key] = value;
    saveJSON('settings', settings);
    if (key === 'quality') {
      Object.assign(ctx.quality, resolveQuality(value, isTouch));
      resetAdaptiveQuality();
      applyQuality();
    }
    events.emit('settings:change', { key, value });
  });

  // ---- viewport ---------------------------------------------------------------------------
  let viewW = 0;
  let viewH = 0;
  let viewRatio = 0;

  /** Drawing-buffer pixels per CSS pixel for a viewport of w × h CSS pixels. */
  function renderPixelRatio(w, h) {
    const q = ctx.quality;
    const budget = PIXEL_BUDGET[q.name];
    const cap = budget > 0 ? Math.max(1, Math.sqrt(budget / (w * h))) : Infinity;
    return Math.min(window.devicePixelRatio || 1, q.pixelRatio, cap);
  }

  /** Runs every frame: devicePixelRatio changes (browser zoom, another monitor) without any event. */
  function resize(force) {
    const w = Math.max(1, canvas.clientWidth || window.innerWidth);
    const h = Math.max(1, canvas.clientHeight || window.innerHeight);
    const ratio = renderPixelRatio(w, h);
    if (!force && w === viewW && h === viewH && ratio === viewRatio) return;
    viewW = w;
    viewH = h;
    viewRatio = ratio;
    renderer.setDrawingBufferSize(w, h, ratio);
    redraw = true;                // resizing the buffer clears it
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    events.emit('resize', { width: w, height: h });
  }
  window.addEventListener('resize', () => {
    resize(false);
    refitNotice();
  });

  // ---- adaptive quality (only when the setting is 'auto') ---------------------------------
  let autoQualityLocked = settings.quality !== 'auto';
  let scalingLocked = false;      // a resolution step did not pay: fill rate is not what limits this device
  let perfTime = 0;
  let perfFrames = 0;
  let perfStrikes = 0;
  /**
   * The resolution step on trial: what it replaced, the frame rate it has to beat, and whether a
   * step that shows no gain is followed by one more before both are taken back.
   */
  const trial = { active: false, fps: 0, pixelRatio: 0, particles: 0, further: false };

  function resetAdaptiveQuality() {
    autoQualityLocked = settings.quality !== 'auto';
    scalingLocked = false;
    perfTime = 0;
    perfFrames = 0;
    perfStrikes = 0;
    trial.active = false;
  }

  /**
   * One step: supersampling goes first (down to one buffer pixel per CSS pixel), then shadows, then
   * resolution below native. Steps start from the ratio actually in use, so each one changes the picture.
   * A resolution step is on trial until the next sample, below native until the one after that if
   * need be (see trackPerformance). The shadow step is not: putting shadows back would recompile
   * every lit material a second time.
   */
  function stepDownQuality(fps) {
    const q = ctx.quality;
    const native = Math.min(1, window.devicePixelRatio || 1);
    let ratio = 0;
    let particles = q.particles;
    let further = false;
    if (!scalingLocked && viewRatio > native * 1.01) {
      ratio = Math.max(native, viewRatio - 0.5);
    } else if (q.shadows) {
      q.shadows = false;
      q.particles = Math.min(q.particles, 0.75);
    } else if (!scalingLocked && viewRatio > native * MIN_RENDER_SCALE * 1.01) {
      ratio = Math.max(native * MIN_RENDER_SCALE, viewRatio * 0.8);
      particles = Math.min(particles, 0.45);
      further = true;
    } else {
      autoQualityLocked = true;
      return;
    }
    if (ratio > 0) {
      trial.active = true;
      trial.further = further;
      trial.fps = fps;
      trial.pixelRatio = q.pixelRatio;
      trial.particles = q.particles;
      q.pixelRatio = ratio;
      q.particles = particles;
    }
    applyQuality();
  }

  function trackPerformance(rawDt) {
    if (autoQualityLocked || state.mode !== 'playing' || rawDt > PERF_MAX_GAP) return;
    perfTime += rawDt;
    perfFrames += 1;
    if (perfTime < PERF_WINDOW) return;
    const fps = perfFrames / perfTime;
    perfTime = 0;
    perfFrames = 0;
    if (trial.active) {
      if (fps < trial.fps * PERF_STEP_GAIN) {
        // One sample can hide what fewer pixels buy: frames that wait for the display's refresh get
        // no shorter until a step reaches the next refresh down, and a horde that grew during the
        // sample eats the gain. Below native the next step is tried as well before giving up.
        const floor = Math.min(1, window.devicePixelRatio || 1) * MIN_RENDER_SCALE;
        if (trial.further && viewRatio > floor * 1.01) {
          trial.further = false;
          ctx.quality.pixelRatio = Math.max(floor, viewRatio * 0.8);
          applyQuality();
          return;
        }
        trial.active = false;
        // Fewer pixels bought nothing (a capped frame rate, or a busy main thread): take them back
        // and leave resolution alone from here on.
        ctx.quality.pixelRatio = trial.pixelRatio;
        ctx.quality.particles = trial.particles;
        scalingLocked = true;
        perfStrikes = 0;
        applyQuality();
        return;
      }
      trial.active = false;
    }
    if (fps < PERF_MIN_FPS) {
      perfStrikes += 1;
      if (perfStrikes >= PERF_STRIKES) { perfStrikes = 0; stepDownQuality(fps); }
    } else {
      perfStrikes = 0;
    }
  }

  // ---- test bot (window.__game.debug.bot = true) ------------------------------------------
  const botEye = new THREE.Vector3();
  const botHead = new THREE.Vector3();
  const botAim = new THREE.Vector3();
  let botGrenadeTimer = 6;
  // The gun the bot settled on with the later guns, and for how long more (botGun).
  const botMem = { choice: -1, hold: 0, later: false };

  function runBot(dt) {
    const st = input.state;
    st.fire = false;
    st.ads = false;
    st.sprint = false;
    st.moveX = 0;
    st.moveY = 0;
    if (!player.alive) return;

    let target = null;
    let bestD2 = Infinity;
    const list = zombies.list;
    for (let i = 0; i < list.length; i++) {
      const z = list[i];
      if (!z.alive) continue;
      const dx = z.pos.x - player.pos.x;
      const dz = z.pos.z - player.pos.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestD2) { bestD2 = d2; target = z; }
    }
    // Nothing within 14 m: go and collect the nearest loot or supply crate.
    if (!target || bestD2 > 14 * 14) {
      const loot = pickups.list;
      let goal = null;
      let goalD2 = Infinity;
      for (let i = 0; i < loot.length; i++) {
        const p = loot[i];
        if (p.pos.y > 1.2) continue;             // a crate still falling
        const dx = p.pos.x - player.pos.x;
        const dz = p.pos.z - player.pos.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < goalD2) { goalD2 = d2; goal = p; }
      }
      if (goal) {
        const wantYaw = Math.atan2(-(goal.pos.x - player.pos.x), -(goal.pos.z - player.pos.z));
        player.yaw += angleDelta(player.yaw, wantYaw) * Math.min(1, 10 * dt);
        player.pitch += (0 - player.pitch) * Math.min(1, 10 * dt);
        st.moveY = 1;
        st.sprint = goalD2 > 36;
        // Sidestep now and then so a prop in the way does not hold the bot forever.
        st.moveX = Math.sin(state.time * 1.7) > 0.6 ? 1 : 0;
        return;
      }
    }
    if (!target) return;

    player.getEyePosition(botEye);
    zombies.getHeadPosition(target, botHead);
    const dx = botHead.x - botEye.x;
    const dy = botHead.y - botEye.y;
    const dz = botHead.z - botEye.z;
    const wantYaw = Math.atan2(-dx, -dz);
    let wantPitch = Math.atan2(dy, Math.hypot(dx, dz));
    const shell = weapons.current.def.shell;
    if (shell) {
      // A launcher shell is aimed at the body, along its arc.
      const arc = shellAimPitch(shell, Math.hypot(dx, dz), target.pos.y + BOT_LAUNCHER_AIM_Y - botEye.y);
      if (Number.isFinite(arc)) wantPitch = arc;
    }
    const k = Math.min(1, 16 * dt);
    const dyaw = angleDelta(player.yaw, wantYaw);
    const dpitch = wantPitch - player.pitch;
    player.yaw += dyaw * k;
    player.pitch = clamp(player.pitch + dpitch * k, -1.5, 1.5);
    st.fire = Math.abs(dyaw) < 0.05 && Math.abs(dpitch) < 0.05;

    const dist = Math.sqrt(bestD2);
    if (dist < 7) { st.moveY = -1; st.sprint = dist < 3.5; }
    st.moveX = Math.sin(state.time * 0.8) > 0 ? 1 : -1;

    botGrenadeTimer -= dt;
    if (botGrenadeTimer <= 0 && dist > 7 && dist < 18) { st.grenadePressed = true; botGrenadeTimer = 9; }

    const slots = weapons.slots;
    const cur = weapons.current;
    const pick = botGun(botMem, slots, cur, target, dist, list, dt);
    if (pick >= 0) st.switchTo = pick;
    if (!botMem.later) return;
    botTrigger(st, botMem, slots, cur, dist, weapons.adsAmount, botCover);
  }

  /** Is there cover (a prop, a wall, a drum) along the aim from the eye nearer than `dist`? */
  function botCover(dist) {
    player.getAimDirection(botAim);
    return botShellBlocked(ctx.world, botEye, botAim, dist);
  }

  // ---- simulation -------------------------------------------------------------------------
  const spawnPick = { minDist: CONFIG.waves.spawnMinDist, maxDist: CONFIG.waves.spawnMaxDist, rng: null };

  /** False when the zombie could not be placed: the director then hands it out again. */
  function spawnFromDirector(type) {
    const def = CONFIG.zombies[type];
    const radius = def ? def.radius : 0;
    spawnPick.rng = ctx.rng;
    // The nav grid does not know the drums, so a cell it offers may have one standing in it, and
    // a zombie would climb out of the ground through the drum.
    for (let tries = 0; tries < SPAWN_PICK_TRIES; tries++) {
      const p = ctx.nav.pickSpawn(player.pos.x, player.pos.z, spawnPick);
      if (!p) return false;
      if (!ctx.barrels.overlaps(p.x, p.z, radius)) return !!zombies.spawn(type, p.x, p.z, director.modifiers);
    }
    return false;
  }

  function stepPlaying(dt) {
    state.time += dt;

    player.update(dt);
    weapons.update(dt);            // also while dying: grenades already in flight still go off

    // Who comes, and when: the wave game's director in the arena, or the campaign's own step.
    // What goes before (the player, the guns) and after (the horde, the drums, the loot, the
    // score's clock) is the same in both.
    if (ctx.game === 'wave') {
      navTimer -= dt;
      if (navTimer <= 0) {
        navTimer = NAV_RETARGET_INTERVAL;
        ctx.nav.updateTarget(player.pos.x, player.pos.z);
      }

      if (!ctx.debug.noSpawn && player.alive) {
        const res = director.update(dt, zombies.count, ctx.quality.maxZombies);
        if (res.countdown != null) events.emit('wave:countdown', { wave: director.wave + 1, seconds: res.countdown });
        if (res.started) {
          waveFlawless = true;
          events.emit('wave:start', res.started);
        }
        for (let i = 0; i < res.spawns.length; i++) {
          if (!spawnFromDirector(res.spawns[i])) director.requeue(res.spawns[i]);
        }
        if (res.cleared) {
          const { bonus } = score.onWaveClear(res.cleared.wave, waveFlawless);
          events.emit('score:add', {
            amount: bonus, reason: waveFlawless ? 'flawless' : 'wave', combo: score.combo, multiplier: score.multiplier, total: score.score,
          });
          events.emit('wave:clear', { ...res.cleared, bonus, flawless: waveFlawless });
        }
      }
    } else {
      ctx.campaign.step(dt);
    }

    zombies.update(dt);
    ctx.barrels.update(dt);
    pickups.update(dt);

    const ended = score.update(state.time);
    if (ended > 1) events.emit('combo:end', { count: ended });
  }

  let titleAngle = 0;
  function stepTitleCamera(dt) {
    titleAngle += dt * 0.045;
    const shot = ctx.world.titleShot || { radius: 27, height: 8.5, lookY: 1.2 };
    camera.position.set(Math.cos(titleAngle) * shot.radius, shot.height, Math.sin(titleAngle) * shot.radius);
    camera.lookAt(0, shot.lookY, 0);
    if (camera.fov !== CONFIG.player.fov) { camera.fov = CONFIG.player.fov; camera.updateProjectionMatrix(); }
  }

  // ---- game-over camera -------------------------------------------------------------------
  const overPivot = new THREE.Vector3();
  const overRay = new THREE.Vector3();
  const overEye = new THREE.Vector3();
  const overFocus = new THREE.Vector3();
  const overMatrix = new THREE.Matrix4();
  const overQuat = new THREE.Quaternion();
  const overBox = { minX: 0, minY: 0, minZ: 0, maxX: 0, maxY: 0, maxZ: 0 };
  let overTime = 0;
  let overAngle = 0;
  let overTurn = 1;               // the way the orbit is heading: 1 or -1
  let overSpin = 0;               // rad/s, eased toward that heading
  let overGoal = 0;
  let overDist = 0;
  let seenOff = null;             // the scene a finished chapter ends with, {scene, result}, while it is looked at
  let endView = null;             // the fixed view of a finished chapter, or null: the orbit round the player

  /**
   * How far a camera can travel from `from` along `dir` (at most `max`) and still be
   * OVER_CLEARANCE away from everything that stops a bullet. An obstacle closer than that to
   * `from` itself counts with the gap it has, or the camera could not leave at all.
   */
  function overCast(from, dir, max) {
    const list = ctx.world.colliders;
    let reach = max;
    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      if (!c.bullets || !c.active) continue;
      const gap = Math.max(c.minX - from.x, from.x - c.maxX, c.minY - from.y, from.y - c.maxY, c.minZ - from.z, from.z - c.maxZ);
      if (gap <= 0) continue;
      const pad = Math.min(OVER_CLEARANCE, gap * 0.9);
      overBox.minX = c.minX - pad; overBox.maxX = c.maxX + pad;
      overBox.minY = c.minY - pad; overBox.maxY = c.maxY + pad;
      overBox.minZ = c.minZ - pad; overBox.maxZ = c.maxZ + pad;
      const t = rayAABB(from.x, from.y, from.z, dir.x, dir.y, dir.z, overBox, reach);
      if (t >= 0) reach = t;
    }
    return reach;
  }

  /** Free distance from the body along the orbit ray at `angle`; leaves that ray in overRay. */
  function overReach(angle) {
    const flat = Math.cos(OVER_ELEVATION);
    overRay.set(Math.sin(angle) * flat, Math.sin(OVER_ELEVATION), Math.cos(angle) * flat);
    return overCast(overPivot, overRay, OVER_DISTANCE);
  }

  /**
   * How far out a camera at `angle` may sit: the shortest of its own ray and those either side,
   * so that it has pulled in by the time an obstacle comes round. The outermost rays count for
   * part only, or the camera would close in on things it merely passes or turns back from. Its
   * own ray is cast last and stays in overRay.
   */
  function overRoom(angle) {
    let room = OVER_DISTANCE;
    for (let i = 1; i <= OVER_PROBES; i++) {
      let near = Math.min(overReach(angle - i * OVER_PROBE_STEP), overReach(angle + i * OVER_PROBE_STEP));
      if (i === OVER_PROBES) near += (OVER_DISTANCE - near) * (1 - OVER_LEAD_SHARE);
      room = Math.min(room, near);
    }
    return Math.max(OVER_MIN_DISTANCE, Math.min(room, overReach(angle)));
  }

  function startOverCamera() {
    endView = null;
    overTime = 0;
    overTurn = 1;
    overSpin = 0;
    overPivot.set(player.pos.x, OVER_PIVOT_HEIGHT, player.pos.z);
    // Start where the coming stretch of the orbit is most open, preferring headings near the default.
    let most = -1;
    for (let i = 0; i < 8; i++) {
      const start = player.yaw + OVER_ORBIT_START + ((i + 1) >> 1) * (i & 1 ? 1 : -1) * (Math.PI / 4);
      let room = Infinity;
      for (let k = 0; k < 5; k++) room = Math.min(room, overRoom(start + k * OVER_PROBE_STEP * 3));
      if (room > most + 0.25) { most = room; overAngle = start; }
    }
    overGoal = overDist = overRoom(overAngle);
  }

  /**
   * The view over a chapter that was finished: from `eye` at `look`, both [x, y, z] in the chapter,
   * swaying `sway` metres to either side once in `period` seconds. It is cut to, not flown to: the
   * way there from the player's eyes would lead through a wall.
   */
  function stepEndView(realDt) {
    const v = endView;
    const look = v.tall && camera.aspect < 1 ? v.tall : v.look;      // the card covers another part of a tall page
    overTime += realDt;
    const dx = look[0] - v.eye[0];
    const dz = look[2] - v.eye[2];
    const flat = Math.hypot(dx, dz) || 1;
    const off = Math.sin(overTime * Math.PI * 2 / v.period) * v.sway;
    // Aside: square to the line of sight, on the ground's plane.
    camera.position.set(v.eye[0] - (dz / flat) * off, v.eye[1], v.eye[2] + (dx / flat) * off);
    camera.lookAt(look[0], look[1], look[2]);
    const fov = v.fov || CONFIG.player.fov;
    if (camera.fov !== fov) { camera.fov = fov; camera.updateProjectionMatrix(); }
  }

  function stepOverCamera(realDt) {
    if (endView) { stepEndView(realDt); return; }
    overTime += realDt;
    overPivot.set(player.pos.x, OVER_PIVOT_HEIGHT, player.pos.z);
    // Beside a wall or a vehicle a full circle would spend half its time pressed against it, looking
    // straight down. From open ground the orbit turns back before that and sweeps the open side.
    if (overReach(overAngle + overTurn * OVER_TURN_AHEAD) < OVER_LIFT_BELOW && overReach(overAngle) >= OVER_LIFT_BELOW) {
      overTurn = -overTurn;
    }
    overSpin = damp(overSpin, overTurn * OVER_ORBIT_SPEED, OVER_TURN_RATE, realDt);
    overAngle += overSpin * realDt;
    const room = overRoom(overAngle);             // overRay is now the camera's own ray
    // Two stages, so the camera gathers speed rather than lurching when something comes into its path.
    overGoal = damp(overGoal, room, room < overGoal ? OVER_PULL_RATE : OVER_RELEASE_RATE, realDt);
    overDist = damp(overDist, overGoal, OVER_PULL_RATE, realDt);
    overEye.copy(overPivot).addScaledVector(overRay, overDist);
    // Pushed in close, the camera would sit among the horde: rise instead, as far as there is headroom.
    const lift = Math.max(0, OVER_LIFT_BELOW - overDist) * OVER_LIFT;
    if (lift > 0) overEye.y += overCast(overEye, camera.up, lift);

    // player.update() has just written the death pose, and the field of view of a player who died
    // aiming (weapons stop updating then): blend from both.
    const k = smoothstep(0, OVER_EASE_TIME, overTime);
    const fov = lerp(camera.fov, CONFIG.player.fov, k);
    if (camera.fov !== fov) { camera.fov = fov; camera.updateProjectionMatrix(); }

    // The report fills the left of a wide screen and the lower half of a tall one: turn the view
    // left, or tip it down, so the body shows beside or above it. Both shifts are fractions of the
    // camera's distance over the ground. Measured in metres they would swing the view right round
    // whenever the camera is pushed in over the body.
    const side = OVER_FOCUS_SIDE * clamp((camera.aspect - 1) * 2, 0, 1) * Math.tan(fov * Math.PI / 360) * camera.aspect * OVER_SLANT;
    const near = OVER_FOCUS_NEAR * clamp((1 - camera.aspect) * 2, 0, 1);
    const dx = overEye.x - overPivot.x;
    const dz = overEye.z - overPivot.z;
    overFocus.set(overPivot.x + dx * near - dz * side, OVER_FOCUS_HEIGHT, overPivot.z + dz * near + dx * side);
    overMatrix.lookAt(overEye, overFocus, camera.up);
    overQuat.setFromRotationMatrix(overMatrix);
    camera.position.lerp(overEye, k);
    camera.quaternion.slerp(overQuat, k);
  }

  // ---- shader warm-up ---------------------------------------------------------------------
  // Zombies, effects, pickups and spare weapons sit hidden in their scenes until first used, and
  // three.js compiles a material (and uploads its geometry and textures) the first time it is drawn:
  // in the middle of a fight. One throwaway frame with everything shown pays for that up front.
  const warmHidden = [];
  const warmEmpty = [];
  const warmCulled = [];
  const warmCasters = [];

  // The shadow pass draws every caster with one shared depth material and picks a new program for
  // it only when instancing and the like change from one caster to the next, so which variants
  // exist depends on the order casters happen to be drawn in. Marking the material stale before
  // each caster builds every caster's own variant.
  function warmDepthVariant(_renderer, _object, _camera, _shadowCamera, _geometry, depthMaterial) {
    depthMaterial.needsUpdate = true;
  }

  function warmReveal(object) {
    if (object.isLight) return;                   // an extra light would compile programs for the wrong light count
    if (!object.visible) { object.visible = true; warmHidden.push(object); }
    if (object.frustumCulled) { object.frustumCulled = false; warmCulled.push(object); }
    if (object.isInstancedMesh && object.count === 0) { object.count = 1; warmEmpty.push(object); }
    if (object.castShadow && !Object.prototype.hasOwnProperty.call(object, 'onBeforeShadow')) {
      object.onBeforeShadow = warmDepthVariant;
      warmCasters.push(object);
    }
  }

  function warmScene(target, eye) {
    target.traverse(warmReveal);
    try {
      // Drawn to the canvas itself: a render target would select other tone-mapping variants.
      // Twice, because the shadow pass keys its depth programs on the light set-up left by the
      // render before it, which only the first pass makes current.
      renderer.render(target, eye);
      renderer.render(target, eye);
    } finally {
      for (let i = 0; i < warmHidden.length; i++) warmHidden[i].visible = false;
      for (let i = 0; i < warmCulled.length; i++) warmCulled[i].frustumCulled = true;
      for (let i = 0; i < warmEmpty.length; i++) warmEmpty[i].count = 0;
      for (let i = 0; i < warmCasters.length; i++) delete warmCasters[i].onBeforeShadow;
      warmHidden.length = 0;
      warmCulled.length = 0;
      warmEmpty.length = 0;
      warmCasters.length = 0;
    }
  }

  let warmViewMissing = false;

  /** Call right before a normal frame is drawn: that frame replaces this one before it is ever shown. */
  function warmUp() {
    warmPending = false;
    try {
      warmScene(scene, camera);
      // The view-model has a scene of its own, reached through two handles weapons.js keeps for
      // tools. Without them every weapon would compile at its first draw again: say so.
      if (weapons.viewScene && weapons.viewCamera) {
        warmScene(weapons.viewScene, weapons.viewCamera);
      } else if (!warmViewMissing) {
        warmViewMissing = true;
        console.warn('[main] weapons.viewScene / viewCamera not found: the view-model is not warmed up');
      }
    } catch (err) {
      console.warn('[main] shader warm-up skipped', err);
    }
  }

  // ---- frame loop -------------------------------------------------------------------------
  let lastMs = performance.now();
  let frameCount = 0;
  let sinceDraw = 0;              // real seconds since the last frame was drawn
  let faultStreak = 0;
  let faultReports = 0;
  let frameFaulted = false;
  let lastFault = null;
  const faultLogged = { simulation: false, presentation: false, render: false, input: false };

  /**
   * One broken system must not take the picture and the input with it: note the failure and carry
   * on. A run of failing frames is reported once per stage, not once per frame.
   */
  function reportFault(stage, err) {
    frameFaulted = true;
    lastFault = err;
    if (faultLogged[stage] || faultReports >= FAULT_REPORT_LIMIT) return;
    faultLogged[stage] = true;
    faultReports += 1;
    console.error(`[main] ${stage} failed`, err);
  }

  /** The failure did not go away: stop for good rather than let a half-working run play on. */
  function halt() {
    halted = true;
    console.error('[main] stopped after repeated failures', lastFault);
    // The message asks for a reload, which would lose this run's score: bank it first. In a try of
    // its own, because the score may be the very thing that fails, and the run still has to be
    // stopped and the pointer released.
    try {
      bankRun();
    } catch (err) {
      console.error(err);
    }
    try {
      if (state.mode === 'playing') setMode('paused');
      input.exitLock();
      events.emit('game:pause', {});              // fades the audio
    } catch (err) {
      console.error(err);
    }
    showFatal(TEXT_RUN_FAILED);
  }

  function frame(nowMs) {
    if (halted) return;
    requestAnimationFrame(frame);
    const rawDt = Math.max(0, (nowMs - lastMs) / 1000);
    lastMs = nowMs;
    const frameDt = Math.min(rawDt, MAX_FRAME_DT);
    const realDt = Math.min(rawDt, MAX_REAL_DT);
    // debug.timeScale > 1 runs several fixed-size simulation steps per frame (fast-forward for
    // tests) instead of one oversized step; values below 1 are plain slow motion.
    const scale = Math.max(0, ctx.debug.timeScale);
    const steps = scale > 1 ? Math.min(24, Math.ceil(scale)) : 1;
    const stepDt = (frameDt * scale) / steps;
    let dt = 0;                   // simulated seconds this frame, shared by world/effects/audio/hud
    frameFaulted = false;

    try {
      resize(false);
      trackPerformance(rawDt);

      input.update(frameDt);

      // On a site's page nothing goes on while the player is elsewhere or an advertisement is up: what has no pause
      // menu (the slow death, the scene a chapter ends with) stands still and goes on from there.
      const held = portal !== null && portal.holds();
      if (state.mode === 'playing') {
        if (input.state.pausePressed || (held && !state.dying)) {
          pause();
        } else if (!held) {
          // The death pause runs on real time, however slowly frames arrive.
          if (state.dying) deathTimer -= realDt;
          for (let s = 0; s < steps && state.mode === 'playing'; s++) {
            if (s > 0) input.endFrame();          // one-shot presses count once per frame
            if (ctx.debug.bot) {
              // The bot of the game that is on: a campaign brings its own, if it has one.
              if (ctx.game === 'wave') runBot(stepDt);
              else if (typeof ctx.campaign.bot === 'function') ctx.campaign.bot(stepDt);
            }
            let d = stepDt;
            if (state.dying) d *= 0.35;
            stepPlaying(d);
            dt += d;
            if (state.dying && deathTimer <= 0) gameOver();
          }
        }
      } else if (state.mode === 'menu') {
        dt = frameDt;
        stepTitleCamera(dt);
      } else if (state.mode === 'gameover' && !(held && seenOff)) {
        dt = seenOff ? frameDt : frameDt * 0.5;
        player.update(dt);
        if (seenOff && !seenOff.scene.step(dt, camera)) showCampaignEnd(seenOff.scene, seenOff.result);
        if (!seenOff) stepOverCamera(realDt);
        zombies.update(dt);
      }                           // paused: dt stays 0, menus animate on their own clocks
    } catch (err) {
      reportFault('simulation', err);
    }

    try {
      // The sky and the dust are the arena's in either game (hidden, it updates nothing else);
      // a campaign's level is a world of its own beside it.
      arena.world.update(dt);
      if (ctx.world !== arena.world) ctx.world.update(dt);
      effects.update(dt);
      audio.update(dt);
      hud.update(dt);
    } catch (err) {
      reportFault('presentation', err);
    }

    try {
      frameCount += 1;
      sinceDraw += realDt;
      // Nothing moves behind the pause menu: repaint only when the picture changed, and now and
      // then in case the browser dropped it.
      const still = state.mode === 'paused' && !redraw && sinceDraw < PAUSE_REDRAW_INTERVAL;
      if (!still && (!(ctx.debug.renderEvery > 1) || frameCount % ctx.debug.renderEvery === 0)) {
        redraw = false;
        sinceDraw = 0;
        if (warmPending) warmUp();
        renderer.clear();
        renderer.render(scene, camera);
        if ((state.mode === 'playing' || state.mode === 'paused') && player.alive) weapons.renderViewModel(renderer);
      }
    } catch (err) {
      reportFault('render', err);
    }

    try {
      input.endFrame();
    } catch (err) {
      reportFault('input', err);
    }

    if (frameFaulted) {
      faultStreak += 1;
      if (faultStreak >= FAULT_FRAME_LIMIT) halt();
    } else if (faultStreak > 0) {
      // The failure passed: whatever fails next is news again.
      faultStreak = 0;
      faultLogged.simulation = faultLogged.presentation = faultLogged.render = faultLogged.input = false;
    }
  }

  // ---- go ---------------------------------------------------------------------------------
  applyQuality();
  showTitle();
  requestAnimationFrame((t) => { lastMs = t; frame(t); });

  // Hooks for automated tests and debugging from the console. `i18n` is ctx.i18n: getLanguage(),
  // setLanguage('zh' | 'en') switches the interface while the game runs, t(key, params) is the
  // string for a key in the language in use, LANGUAGES lists what can be asked for.
  // `start(payload)` starts a run: the wave game with no payload or { game: 'wave' }, the campaign
  // with { game: 'campaign' } in a build that holds one (in one that does not, nothing happens but
  // a console warning). `campaign` is there only in such a build: see the end of this block.
  // A build for a site is without them, unless it is made for the tools (tools/build.mjs --hooks).
  if (!ZG_HOOKS) return;
  window.__game = {
    ctx,
    i18n: ctx.i18n,
    start: startRun,
    pause,
    resume,
    gameOver,
    debug: ctx.debug,
    /** Compact snapshot used by the smoke test. */
    snapshot() {
      return {
        game: ctx.game,
        mode: state.mode, time: state.time, wave: director.wave, phase: director.phase,
        zombies: zombies.count, remaining: director.remaining, score: score.score,
        health: player.health, alive: player.alive,
        weapon: weapons.current ? weapons.current.id : null,
        mag: weapons.current ? weapons.current.mag : 0,
        kills: score.stats.kills, shots: score.stats.shots, hits: score.stats.hits,
        pos: [player.pos.x, player.pos.y, player.pos.z],
      };
    },
  };
  if (ctx.campaign) window.__game.campaign = ctx.campaign;
}

function safeBoot() {
  try {
    boot();
  } catch (err) {
    console.error(err);
    showFatal(TEXT_BOOT_FAILED);
  }
}

applyLanguage();
onLanguageChange(applyLanguage);

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', safeBoot);
else safeBoot();
