// The campaign harness (design 8.3): one chapter run on a clock the tool drives, written out as
// one JSON file.
//
//   node tools/campaign-sim.mjs --seed 1 [--page desktop|touch] [--preset low|medium|high]
//        [--bot shooter|idle|thumbs|none] [--max 900] [--render 6] [--ratio 1.5] [--cpu 1] [--chapter c1]
//        [--set campaign.director.tide.runners=0.5,...] [--retries 3]
//        [--god] [--root <built page>] [--out run.json]
//
//   --page     desktop: the mouse page at 1280 x 720; touch: the phone page at 844 x 390
//   --bot      shooter: walks, fights, deals with Standers; idle: walks and never fires (`walk`
//              is its old name); thumbs: the shooter's habits through the touch controls, with
//              touch events on the page's own buttons (the touch page only); none: nobody plays
//              (src/campaign/bot.js)
//   --max      game seconds after which a run that has not ended is stopped
//   --render   draw every Nth frame and count its draw calls and triangles; 0 draws nothing,
//              which is several times faster
//   --set      an experiment: numbers of CONFIG changed for this run only (the JSON says which);
//              a run with --set measures that experiment and not the game as it is
//   --retries  a player who retries: after a failure the run is started again from the stored
//              checkpoint, up to this many times. The phone player does it itself: two seconds
//              on the failed screen, then its thumb on the screen's first button, a touch like
//              its others and held against the same limits (src/campaign/bot/thumbs.js); the
//              tool only waits for it. For the other bots, which have no hand for a screen, the
//              tool presses: start({game: 'campaign', resume: true}), what that button does,
//              after the failed screen has stood for 2 s, and the bot plays again 0.25 s after
//              the press (two guesses at a person). Every run of this tool opens a browser
//              context of its own, so the stored checkpoint is this seed's and nobody else's.
//              The JSON is then that of the last try, with `tries` (how many starts it took)
//              and `attempts` (how each failed try ended); the counts that hold always (created
//              in view, the wave game's events, the touches) are those of all tries together
//   --ratio    device pixel ratio of the page, which the preset is then allowed to use in full
//   --cpu      slow the page's processor this many times (the browser's own throttle)
//   --god      the player takes no damage (to watch crowds on a whole chapter)
//   --root     a page built with `node tools/build.mjs --out <dir>`; this tree's own build if absent
//
// What makes a run repeatable: requestAnimationFrame, timers, performance.now, Date.now and the
// time stamp of every event follow a clock that only moves when the tool pumps a frame (1/60 s
// each, however slow the machine is), Math.random is seeded, and Web Audio is absent. Milliseconds
// (the chapter's build, the path fields) are read from the real clock, which the page keeps as
// window.__realNow.
//
// Two times (owner's decision B-18). A run's time, wherever this tool prints or stores one, is
// the chapter's clock, snapshot().clock: it stands at 0 until the first shutter is up and is the
// time of the result. The times inside a run (events, kills, the timeline) are seconds since the
// run was entered, snapshot().time, a few seconds ahead of the clock.
//
// The JSON: seed, page, preset, bot, `clock` (the run's time), the run's end (the campaign's
// snapshot with every part's fields, mode, screen), `start` (milliseconds of the chapter's build on entry, lights, pixel
// ratio), `fields` (followings, their milliseconds: mean, 95th percentile, worst), `frames` (one
// row for each drawn frame: time, x, z, draw calls, triangles, infected alive), `worst` (the
// dearest frame by draw calls and by triangles, and where), `warmUp` (the first frame drawn, the
// game's shader warm-up, which draws every hidden thing once and is kept out of `frames` and
// `worst`), `frameCost` (see below; only when frames are drawn), `lines` (the state every 5 game
// seconds), `errors` (what the page logged as errors), and what the tool counts by itself:
//
//   events     every 'campaign:*' event the page sent: [game time, name, payload]. A stage that
//              adds an event needs no change here
//   created    every creature at the moment it was created (the horde's own 'zombie:spawn'):
//              [time, type, x, z, metres from the player, asleep (1/0), in view (1/0), an edge of
//              its body in view (1/0), zone]. "In view" is the tool's own test, independent of
//              the game's: the world's raycast along the line at eye height from the player's eye
//              to the creature finds nothing in between. A lamp post is nothing: it hides nobody
//              (owner's decision B-15). `inView` counts them and must be 0
//   shots      {fired, hit}: rounds the guns fired ('weapon:fire'), and those that hit a zombie
//   touches    the phone player only: every touch event as it arrived at the page's touch layer,
//              [seconds on the tool's clock, type, the control's role, identifier, x, y], and
//              every touch on a button of a screen (the failed screen's, for a retry), whose
//              role is the button's id;
//              `thumbs`: what tools/lib/thumbs-check.mjs finds in them against the phone player's
//              limits ({contacts, drags, presses, breaches: []}; a breach fails the run)
//   kills      [time, type, headshot (1/0), source, asleep before the blow (1/0)]
//   hurts      [time, amount, health after, kind];  death: {time, x, z, zone, metres, state, stateAtDeath,
//              down} or null: state is the director's when the player went down for the last time
//   fates      what became of every creature: [why it was made ('dread', 'tide', 'stuck',
//              'stander'), type, time made, fate ('killed', 'killed asleep', 'removed, behind',
//              'removed, lost', 'removed, stuck', 'there at the end'), time of it, metres from the
//              player then, the nearest it was seen to the player (looked at twice a second),
//              time it woke or null, the time it was first within 10 m of the player or null,
//              the same for 3 m (both looked at every frame, awake or not)]
//   tides      every tide of the run with what became of its own creatures (tideRows below)
//   draws      what the run drew at its start: the gun on every weapon spot, and for every
//              Stander spot whether one stands there (null, 'walker' or 'runner')
//   tries, attempts   see --retries
//   director   what the director did (summarise below): the share of time in each state, every
//              tide, and its two rules beside the states: `passes` (Dreads that passed without a
//              tide), `firstTide` ({clock, metres} of the first tide's warning, or null), `breaks`
//              (1 when the dwell rule let that tide come before tide.firstAfter), `held` (the try
//              began in the first shelter, so its first tide is one that waits). `start.rules` has
//              the numbers of the two rules as this page ran them (after --set). A failed try's
//              entry in `attempts` carries the same four
//   frameCost  {n, median, p95, max}: milliseconds on the real clock around the page's whole frame
//              function (the update and the render call) in the drawn frames of the play, the
//              shader warm-up's frame left out; absent with --render 0. It is the script's
//              cost with the processor as slow as --cpu makes it; what the graphics process does
//              with the commands afterwards is not in it (the browser hands them on and returns)
//   timeline   every half second: [time, metres, director's state, team strain, alive, awake, health]
//   stuck      zombie-seconds spent hunting without moving, counted by the tool (an awake zombie
//              on its way, farther than 3 m from the player, that has moved less than 0.5 m in
//              2 s): the total, by zone, and the first samples [time, x, z, type, metres from the
//              player, the horde's state of it]
//   waveGame   what must not happen in a campaign run: the count of every wave-game event
//              (score, combo, loot, crate, wave, boss, game over), the most loot on the ground,
//              the score at the end, and the stored record before and after
//   names      how often each event name was sent
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openGame, realErrors } from './lib/browser.mjs';
import { checkTouches, checkNotes } from './lib/thumbs-check.mjs';

export const HZ = 60;
/** What the tools say when the phone player is asked for on a page without touch controls. */
export const THUMBS_NEED_TOUCH = 'The bot "thumbs" plays with touch events on the touch controls: it needs --page touch. The desktop page has no such controls.';
export const PAGES = { desktop: { width: 1280, height: 720, mobile: false }, touch: { width: 844, height: 390, mobile: true } };

/** Runs in the page before its first script: the clock, the random source, no audio. */
const CLOCK = ({ seed }) => {
  const realNow = performance.now.bind(performance);
  window.__realNow = () => realNow();
  let a = (seed >>> 0) || 1;
  Math.random = () => {
    a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  try { delete window.AudioContext; delete window.webkitAudioContext; } catch (e) { /* stays */ }
  window.AudioContext = undefined; window.webkitAudioContext = undefined;
  const queue = []; let now = 1000; const timers = new Map(); let nextId = 1; const base = 1700000000000;
  window.requestAnimationFrame = (cb) => { queue.push(cb); return queue.length; };
  window.cancelAnimationFrame = () => {};
  window.setTimeout = (fn, ms, ...args) => { const id = nextId++; timers.set(id, { at: now + Math.max(0, +ms || 0), fn, args, every: 0 }); return id; };
  window.setInterval = (fn, ms, ...args) => { const id = nextId++; const e = Math.max(1, +ms || 0); timers.set(id, { at: now + e, fn, args, every: e }); return id; };
  window.clearTimeout = window.clearInterval = (id) => { timers.delete(id); };
  try { performance.now = () => now; } catch (e) { /* stays real */ }
  Date.now = () => base + Math.floor(now);
  // An event is stamped by the same clock: the touch layer reads how fast a finger moves from the
  // stamps of its events, and the phone player's thumbs move in the frames the tool pumps.
  try { Object.defineProperty(Event.prototype, 'timeStamp', { configurable: true, get() { return now; } }); } catch (e) { /* stays real */ }
  const fireTimers = () => {
    for (let guard = 0; guard < 1000; guard++) {
      let best = 0; let bestAt = Infinity;
      for (const [id, t] of timers) if (t.at <= now && (t.at < bestAt || (t.at === bestAt && id < best))) { best = id; bestAt = t.at; }
      if (!best) return;
      const t = timers.get(best);
      if (t.every) t.at += t.every; else timers.delete(best);
      try { if (typeof t.fn === 'function') t.fn(...t.args); } catch (e) { console.error(e); }
    }
  };
  const pump = window.__pump = {
    frame: 0,
    cost: 0,                      // real milliseconds the page's frame callbacks took in the last frame
    after: null,                  // called after every frame
    reseed(v) { a = (v >>> 0) || 1; },
    run(frames, stepMs) {
      for (let i = 0; i < frames; i++) {
        now += stepMs; fireTimers();
        const cbs = queue.splice(0);
        // The page's whole frame function on the real clock (frameCost): two readings a frame.
        const t0 = realNow();
        for (const cb of cbs) cb(now);
        pump.cost = realNow() - t0;
        pump.frame += 1;
        if (pump.after) pump.after();
      }
    },
  };
};

/**
 * Open a built page on the driven clock and leave it on the title screen with the preset set.
 * @returns the browser session of tools/lib/browser.mjs, and: stepMs, pump(frames, each),
 *   cdp (a DevTools session of the page), errors()
 */
export async function openCampaignPage({ root, seed = 1, page = 'desktop', preset = 'low', ratio = 1, cpu = 1, lang = 'zh' } = {}) {
  const view = PAGES[page];
  if (!view) throw new Error(`unknown page "${page}": desktop or touch`);
  const g = await openGame({ root, ...view, scale: ratio, lang, init: [[CLOCK, { seed }]] });
  const p = g.page;
  const stepMs = 1000 / HZ;
  try {
    for (let i = 0; ; i++) {
      if (await p.evaluate(() => !!(window.__game && window.__game.ctx))) break;
      const said = realErrors(g.errors);
      if (said.some((e) => e.startsWith('[pageerror]')) || (i >= 50 && said.length)) throw new Error(`the game did not come up; the page says: ${said[0].split('\n')[0].slice(0, 300)}`);
      if (i > 600) throw new Error('the game did not come up in 60 s, and the page logged no error');
      if (i >= 30) await p.evaluate(() => { window.__pump.run(2, 16); });
      await new Promise((r) => setTimeout(r, 100));
    }
    if (!(await p.evaluate(() => !!window.__game.campaign))) throw new Error('this build holds no campaign');
    const cdp = await g.context.newCDPSession(p);
    if (cpu > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu });
    await p.evaluate(([preset, ratio, ms]) => {
      const G = window.__game;
      window.__pump.run(2, 16);
      G.ctx.events.emit('ui:setting', { key: 'quality', value: preset });
      // The preset caps the pixel ratio; a harness that asks for a ratio gets it (within the
      // preset's own pixel budget, which main.js still applies).
      if (ratio > 1) G.ctx.quality.pixelRatio = ratio;
      G.debug.renderEvery = 1e9;
      G.debug.timeScale = 1;
      window.__pump.run(5, ms);
    }, [preset, ratio, stepMs]);
    return {
      ...g, stepMs, cdp,
      /** Advance by n frames in batches of 5 game seconds (or `batch` frames); `each()` may return true to stop. */
      async pump(n, each, batch = HZ * 5) {
        let left = Math.round(n);
        while (left > 0) {
          const k = Math.min(batch, left); left -= k;
          await p.evaluate(([k, ms]) => { window.__pump.run(k, ms); }, [k, stepMs]);
          if (each && (await each()) === true) break;
        }
      },
      errors: () => realErrors(g.errors),
    };
  } catch (err) { await g.close().catch(() => {}); throw err; }
}

/** Runs in the page: start the chapter as the title's button does, and hang the counters on it. */
const START = ([seed, chapter, bot, render, god, sets, retries]) => {
  const G = window.__game; const ctx = G.ctx; const C = G.campaign;
  C.clock = window.__realNow;
  // --set: numbers of the configuration changed for this page only, before the run starts.
  for (const [key, value] of sets) {
    const names = key.split('.');
    let at = ctx.config;
    for (const name of names.slice(0, -1)) { at = at[name]; if (!at || typeof at !== 'object') throw new Error(`--set: the configuration has no ${key}`); }
    const last = names[names.length - 1];
    if (typeof at[last] !== 'number') throw new Error(`--set: ${key} is no number of the configuration`);
    at[last] = value;
  }
  const T = window.__sim = {
    frames: [], costs: [], calls: 0, triangles: 0, drawn: false,
    events: [], names: {}, created: [], kills: [], hurts: [], death: null, timeline: [],
    stuck: { seconds: 0, byZone: {}, samples: [] }, marks: new Map(), loot: 0, fates: [], last: null,
    best0: localStorage.getItem('zombie-night:best'),
    shots: { fired: 0, hit: 0 }, touches: [], again: null, tries: 1, attempts: [],
  };
  ctx.events.on('weapon:fire', (e) => { if (ctx.game === 'campaign') { T.shots.fired += 1; if (e && e.hitZombie) T.shots.hit += 1; } });
  // The phone player: every touch event as the page's touch layer gets it, before the layer's own
  // listeners. The tool reads the thumbs' limits from this list, not from what the bot says it did.
  const layer = bot === 'thumbs' ? document.querySelector('#touch-root .tc-layer') : null;
  if (layer) {
    // And every touch on a screen of the page (the failed screen's button): a thumb is the same
    // thumb there, and its press is held against the same limits. Its role is the button's id.
    const screens = document.querySelector('#hud-root');
    for (const type of ['touchstart', 'touchmove', 'touchend', 'touchcancel']) {
      layer.addEventListener(type, (e) => {
        for (const t of e.changedTouches) {
          const el = t.target && t.target.closest ? t.target.closest('[data-tc]') : null;
          T.touches.push([+(e.timeStamp / 1000).toFixed(4), type, el ? el.dataset.tc : '', t.identifier, +t.clientX.toFixed(2), +t.clientY.toFixed(2)]);
        }
      }, true);
      screens.addEventListener(type, (e) => {
        for (const t of e.changedTouches) {
          const el = t.target && t.target.closest ? t.target.closest('button') : null;
          T.touches.push([+(e.timeStamp / 1000).toFixed(4), type, el ? el.id || 'button' : 'screen', t.identifier, +t.clientX.toFixed(2), +t.clientY.toFixed(2)]);
        }
      }, true);
    }
  }
  const now = () => +C.snapshot().time.toFixed(2);
  const zoneAt = (x, z) => { const zone = C.chapter && C.chapter.level.zoneAt(x, z); return zone ? zone.id : null; };

  // Every event by name, and every campaign event with its payload. Each module calls
  // events.emit on this one object, so wrapping the method sees them all.
  const emit = ctx.events.emit;
  ctx.events.emit = (name, payload) => {
    T.names[name] = (T.names[name] || 0) + 1;
    // A try has failed and no retry is left: the phone player's hands come off the glass, or it
    // would press the failed screen's button once more.
    if (name === 'campaign:end' && payload && payload.failed && T.attempts.length >= retries) G.debug.bot = false;
    // The failed screen's first button is pressed, by the phone player's thumb or by this tool:
    // how the failed try ended is written down, its records are put away, and the next try begins.
    if (name === 'ui:start' && payload && payload.game === 'campaign' && payload.resume && ctx.game === 'campaign' && C.snapshot().state === 'failed') {
      const tried = T.attempt();
      const result = emit(name, payload);
      const c = C.snapshot();
      tried.again = { mode: G.snapshot().mode, state: c.state, metres: c.metres, clock: c.clock, resumed: c.checkpoint ? c.checkpoint.resumed : null, retries: c.checkpoint ? c.checkpoint.retries : null };
      T.attempts.push(tried);
      return result;
    }
    if (name.startsWith('campaign:')) {
      let plain = null;
      try { plain = JSON.parse(JSON.stringify(payload === undefined ? null : payload)); } catch (e) { plain = String(e); }
      T.events.push([ctx.game === 'campaign' && C.chapter ? now() : -1, name, plain]);
      // The road says why a creature was made right after the horde made it, and what it took out.
      if (name === 'campaign:spawn' && T.last) { T.last.why = plain.why; T.last = null; }
      if (name === 'campaign:stander' && T.last) { T.last.why = 'stander'; T.last = null; }
      if (name === 'campaign:cull') {
        let best = null; let bd = 0.05;
        for (const f of T.fates) {
          if (f.fate) continue;
          const d = Math.hypot(f.zombie.pos.x - plain.x, f.zombie.pos.z - plain.z);
          if (d < bd) { bd = d; best = f; }
        }
        if (best) { best.fate = `removed, ${plain.why}`; best.at = now(); best.d = +Math.hypot(plain.x - ctx.player.pos.x, plain.z - ctx.player.pos.z).toFixed(1); }
      }
    }
    return emit(name, payload);
  };

  // The tool's own test of rule 5, made at the moment a creature is created: a ray of the
  // world's own raycast, level at the height of the eye, from the player's eye to the place the
  // creature stands on. Nothing in between: it was created in view.
  const eye = { x: 0, y: 0, z: 0, set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; }, copy(v) { this.x = v.x; this.y = v.y; this.z = v.z; return this; } };
  const dir = { x: 0, y: 0, z: 0 };
  const clear = (x, z) => {
    const dx = x - eye.x; const dz = z - eye.z; const d = Math.hypot(dx, dz);
    if (d < 0.05) return true;
    dir.x = dx / d; dir.y = 0; dir.z = dz / d;
    // A lamp post is as thin as an arm and hides nobody (owner's decision B-15): the ray passes it.
    const hit = ctx.world.raycast(eye, dir, d, 'lamp');
    return !hit || hit.dist >= d - 0.02;
  };
  ctx.events.on('zombie:spawn', ({ zombie }) => {
    if (ctx.game !== 'campaign') return;
    const P = ctx.player;
    eye.set(P.pos.x, P.pos.y + ctx.config.player.eyeHeight, P.pos.z);
    const x = zombie.pos.x; const z = zombie.pos.z;
    const dx = x - eye.x; const dz = z - eye.z; const d = Math.hypot(dx, dz) || 1;
    const sx = (-dz / d) * zombie.radius; const sz = (dx / d) * zombie.radius;
    const centre = clear(x, z);
    const edge = centre || clear(x + sx, z + sz) || clear(x - sx, z - sz);
    T.created.push([now(), zombie.type, +x.toFixed(2), +z.toFixed(2), +d.toFixed(1), zombie.dormant ? 1 : 0, centre ? 1 : 0, edge ? 1 : 0, zoneAt(x, z)]);
    // Who sleeps is the tool's own list: asleep from its creation until the horde says it woke.
    if (zombie.dormant) asleep.add(zombie); else asleep.delete(zombie);
    // What becomes of it: the horde hands its record out again, so the record's id tells it apart.
    T.last = { zombie, id: zombie.id, type: zombie.type, why: 'other', made: now(), fate: null, at: null, d: null, closest: +d.toFixed(1), woke: null, in10: null, in3: null };
    T.fates.push(T.last);
    live.set(zombie, T.last);
  });
  const asleep = new Set();
  // The record of what becomes of it, by the horde's own record of a creature that lives now.
  const live = new Map();
  const fateOf = (zombie) => { for (let i = T.fates.length - 1; i >= 0; i--) if (T.fates[i].zombie === zombie && T.fates[i].id === zombie.id && !T.fates[i].fate) return T.fates[i]; return null; };
  ctx.events.on('zombie:wake', ({ zombie }) => { asleep.delete(zombie); const f = fateOf(zombie); if (f) f.woke = now(); });
  ctx.events.on('zombie:killed', ({ zombie, type, headshot, source }) => {
    if (ctx.game !== 'campaign') return;
    const f = fateOf(zombie);
    if (f) { f.fate = asleep.has(zombie) ? 'killed asleep' : 'killed'; f.at = now(); f.d = +Math.hypot(zombie.pos.x - ctx.player.pos.x, zombie.pos.z - ctx.player.pos.z).toFixed(1); }
    T.kills.push([now(), type, headshot ? 1 : 0, source || '', asleep.has(zombie) ? 1 : 0]);
    asleep.delete(zombie);
    T.marks.delete(zombie);
  });
  ctx.events.on('player:hurt', ({ amount, health, kind }) => {
    if (ctx.game === 'campaign') T.hurts.push([now(), +amount.toFixed(1), +health.toFixed(1), kind || '']);
  });
  // A death is counted by the director's state when the player went down for the last time
  // (owner's decision B-9): the bar runs on into whatever state comes after.
  let lastDown = null;
  ctx.events.on('campaign:down', (e) => { lastDown = { time: now(), state: e.state, zone: e.zone, metres: +e.metres.toFixed(1) }; });
  ctx.events.on('player:died', () => {
    if (ctx.game !== 'campaign') return;
    const P = ctx.player; const c = C.snapshot();
    const stateNow = c.road ? c.road.state : null;
    T.death = {
      time: now(), x: +P.pos.x.toFixed(1), z: +P.pos.z.toFixed(1), zone: zoneAt(P.pos.x, P.pos.z), metres: +c.metres.toFixed(1),
      state: lastDown ? lastDown.state : stateNow, stateAtDeath: stateNow, down: lastDown, strain: c.road ? +c.road.strain.toFixed(1) : null,
    };
  });

  // A try has failed and the next begins (--retries): what is counted for one try starts again;
  // what must hold always (created, the wave game's events, the touches) runs on.
  T.again = () => {
    lastDown = null;
    T.death = null; T.events = []; T.kills = []; T.hurts = []; T.timeline = []; T.fates = []; T.last = null;
    T.frames = []; T.costs = []; T.shots = { fired: 0, hit: 0 }; T.stuck = { seconds: 0, byZone: {}, samples: [] };
    T.marks.clear(); live.clear(); asleep.clear();
    C.chapter.fields.stats.log = [];
    T.tries += 1;
  };
  // How a try that failed ended, in short; then its records are put away.
  T.attempt = () => {
    const c = C.snapshot();
    const out = {
      state: c.state, clock: c.clock, time: c.time, metres: c.metres, zone: c.zone, death: T.death,
      checkpoint: c.checkpoint ? c.checkpoint.reached : null, retries: c.checkpoint ? c.checkpoint.retries : null,
      downs: c.survivor ? c.survivor.downs : null, kills: T.kills.length,
      tides: c.road ? c.road.tides.length : null, director: c.road ? c.road.state : null,
      // The director's two rules in this try (absent on a page from before them).
      ...(c.road && c.road.director ? c.road.director : { passes: null, firstTide: null, breaks: null, held: null }),
    };
    T.again();
    return out;
  };
  window.__pump.reseed(seed);
  ctx.events.emit('ui:start', { game: 'campaign', chapter });
  if (bot !== 'none') C.botKind = bot === 'walk' ? 'idle' : bot;
  G.debug.bot = bot !== 'none';
  G.debug.god = !!god;
  G.debug.renderEvery = render > 0 ? render : 1e9;
  const fields = C.chapter.fields;
  fields.stats.log = [];
  // Draw calls and triangles of a frame: the scene and the gun in the hand are two renders.
  const r = ctx.renderer; const draw = r.render.bind(r);
  r.render = (scene, camera) => { draw(scene, camera); T.calls += r.info.render.calls; T.triangles += r.info.render.triangles; T.drawn = true; };
  let beat = 0;
  window.__pump.after = () => {
    const playing = G.snapshot().mode === 'playing' && ctx.game === 'campaign';
    if (playing) {
      // Every frame: who has come within 10 m and within 3 m of the player for the first time.
      const P = ctx.player; let t = null;
      for (const z of ctx.zombies.list) {
        const f = live.get(z);
        if (!f || f.id !== z.id || f.fate || f.in3 !== null) continue;
        const d = Math.hypot(z.pos.x - P.pos.x, z.pos.z - P.pos.z);
        if (d > 10) continue;
        if (t === null) t = now();
        if (f.in10 === null) f.in10 = t;
        if (d <= 3) f.in3 = t;
      }
    }
    if (playing && ++beat % 30 === 0) {
      // Every half second: the director's line, and who hunts without moving.
      const c = C.snapshot(); const road = c.road || {}; const P = ctx.player;
      T.timeline.push([+c.time.toFixed(1), +c.metres.toFixed(1), road.resting ? 'rest' : road.state, +(road.strain || 0).toFixed(1), road.alive || 0, road.awake || 0, +P.health.toFixed(0)]);
      if (ctx.pickups.list.length > T.loot) T.loot = ctx.pickups.list.length;
      for (const f of T.fates) {
        if (f.fate || f.zombie.id !== f.id) continue;
        const d = Math.hypot(f.zombie.pos.x - P.pos.x, f.zombie.pos.z - P.pos.z);
        if (d < f.closest) f.closest = +d.toFixed(1);
      }
      for (const z of ctx.zombies.list) {
        const d = Math.hypot(z.pos.x - P.pos.x, z.pos.z - P.pos.z);
        const waits = !z.alive || z.dormant || z.state !== 'chase' || d < 3 || (z.def.spit && d <= z.def.spit.maxRange);
        let m = T.marks.get(z);
        if (!m || m.id !== z.id) { m = { id: z.id, x: z.pos.x, z: z.pos.z, t: c.time }; T.marks.set(z, m); }
        if (waits || Math.hypot(z.pos.x - m.x, z.pos.z - m.z) >= 0.5) { m.x = z.pos.x; m.z = z.pos.z; m.t = c.time; continue; }
        if (c.time - m.t < 2) continue;
        const zone = zoneAt(z.pos.x, z.pos.z) || 'none';
        T.stuck.seconds += 0.5;
        T.stuck.byZone[zone] = (T.stuck.byZone[zone] || 0) + 0.5;
        if (T.stuck.samples.length < 400) T.stuck.samples.push([+c.time.toFixed(1), +z.pos.x.toFixed(1), +z.pos.z.toFixed(1), z.type, +d.toFixed(1), z.blocked ? 'blocked' : z.queue > 0.5 ? 'queue' : 'free', z.id]);
      }
    }
    if (!T.drawn) return;
    if (playing) {
      T.frames.push([+C.snapshot().time.toFixed(2), +ctx.player.pos.x.toFixed(1), +ctx.player.pos.z.toFixed(1), T.calls, T.triangles, ctx.zombies.count]);
      T.costs.push(window.__pump.cost);
    }
    T.calls = 0; T.triangles = 0; T.drawn = false;
  };
  const lights = {};
  ctx.scene.traverse((o) => { if (o.isLight) lights[o.type] = (lights[o.type] || 0) + 1; });
  // The director's two rules as this page runs them (a page from before them has neither).
  const D = ctx.config.campaign.director;
  const rules = {
    pass: typeof D.dread.pass === 'number' ? D.dread.pass : null,
    firstAfter: D.tide.firstAfter ? { metres: D.tide.firstAfter.metres, clock: D.tide.firstAfter.clock } : null,
  };
  return {
    rules,
    game: ctx.game, mode: G.snapshot().mode, level: ctx.world.level && ctx.world.level.id, length: ctx.world.level && ctx.world.level.length,
    build: C.snapshot().buildMs, world: ctx.world.stats, lights, sceneChildren: ctx.scene.children.length,
    pixelRatio: r.getPixelRatio(), quality: ctx.quality.name, waveShown: getComputedStyle(document.querySelector('#hud-wave')).display,
    scoreShown: getComputedStyle(document.querySelector('.scorebox')).display, hudGame: document.querySelector('#hud-root').dataset.game,
    botKind: C.botKind,
  };
};

/**
 * The wave game's own events: none of them may be sent in a campaign run. 'weapon:unlock' is not
 * among them: a gun found on the road is unlocked with the guns' own call (design 6.4).
 */
export const WAVE_EVENTS = ['score:add', 'combo:end', 'pickup:spawn', 'pickup:collect', 'powerup:start', 'powerup:end',
  'wave:start', 'wave:clear', 'wave:countdown', 'boss:spawn', 'boss:telegraph', 'boss:slam', 'game:over'];

/** Runs in the page: what the run came to. Later stages add their parts here. */
const RESULT_PARTS = (waveEvents) => {
  const G = window.__game; const C = G.campaign; const T = window.__sim;
  const log = C.chapter.fields.stats.log.slice().sort((a, b) => a - b);
  const at = (q) => (log.length ? log[Math.min(log.length - 1, Math.floor(q * log.length))] : 0);
  const stats = C.chapter.fields.stats;
  let worstCalls = null; let worstTriangles = null;
  // The first frame drawn in a run is the game's shader warm-up (src/main.js, warmScene): every
  // hidden thing is drawn once so that nothing compiles in the middle of a fight. It is no frame of
  // the play, in either game; it is kept apart and not counted among the worst.
  const warm = T.tries === 1 && T.frames.length ? T.frames.shift() : null;
  if (warm) T.costs.shift();
  const costs = T.costs.slice().sort((a, b) => a - b);
  const cost = (q) => +costs[Math.min(costs.length - 1, Math.floor(q * costs.length))].toFixed(3);
  for (const f of T.frames) {
    if (!worstCalls || f[3] > worstCalls[3]) worstCalls = f;
    if (!worstTriangles || f[4] > worstTriangles[4]) worstTriangles = f;
  }
  const where = (f) => (f ? { time: f[0], x: f[1], z: f[2], zone: (C.chapter.level.zoneAt(f[1], f[2]) || {}).id || null, calls: f[3], triangles: f[4], alive: f[5] } : null);
  const sent = {};
  for (const name of waveEvents) if (T.names[name]) sent[name] = T.names[name];
  const s = G.snapshot();
  return {
    end: { ...C.snapshot(), mode: s.mode, screen: document.querySelector('#hud-root').dataset.screen, health: G.ctx.player.health },
    fields: { followings: stats.rebuilds, grids: stats.grids, meanMs: stats.rebuilds ? stats.ms / stats.rebuilds : 0, p95Ms: at(0.95), maxMs: stats.max },
    botStats: { ...C.botStats },
    worst: { calls: where(worstCalls), triangles: where(worstTriangles) },
    warmUp: where(warm),
    events: T.events, names: T.names,
    created: T.created,
    inView: T.created.filter((c) => c[6]).length, edgeInView: T.created.filter((c) => c[7]).length,
    kills: T.kills, hurts: T.hurts, death: T.death, timeline: T.timeline,
    shots: T.shots, touches: T.touches,
    fates: T.fates.map((f) => [f.why, f.type, f.made, f.fate || 'there at the end', f.at, f.d, f.closest, f.woke, f.in10, f.in3]),
    draws: (() => { const road = C.part('road'); const d = road && road.draws; return d ? { guns: d.guns.slice(), standers: d.standers.slice() } : null; })(),
    stuck: T.stuck,
    waveGame: {
      sent, loot: T.loot, score: s.score, wave: s.wave, kills: s.kills,
      best: [T.best0, localStorage.getItem('zombie-night:best')],
      waveShown: getComputedStyle(document.querySelector('#hud-wave')).display,
      scoreShown: getComputedStyle(document.querySelector('.scorebox')).display,
    },
    frames: T.frames,
    frameCost: costs.length ? { n: costs.length, median: cost(0.5), p95: cost(0.95), max: cost(1) } : null,
  };
};

/**
 * A person who retries with the mouse, in two guesses that are not measurements; they are the
 * tool's for the bots that have no hand for a screen (the shooter, the idle bot). RETRY_AFTER:
 * seconds the failed screen stands before its first button is pressed. HANDS_BACK: seconds from
 * that press until the hands are on the controls again; the bot is off for them.
 * The phone player needs neither: it waits its own two seconds, presses the button with its own
 * thumb, and its thumbs remember across the new start when they lifted (owner's decision D-22;
 * shown with retried runs whose every touch, the press on the screen among them, is within a
 * thumb's limits). RETRY_PATIENCE: seconds the tool waits for that press before it says the
 * phone player did not retry.
 */
const RETRY_AFTER = 2;
const HANDS_BACK = 0.25;
const RETRY_PATIENCE = 6;

/** Runs in the page: the failed screen's first button, "retry from checkpoint" (owner's decision B-6), pressed by the tool. */
const RETRY = ([chapter]) => {
  window.__game.ctx.events.emit('ui:start', { game: 'campaign', chapter, resume: true });
  window.__game.debug.bot = false;      // until the hands are back: runChapter switches it on again
};

/**
 * Every tide of a run with what became of its own creatures (design 1.3, rules 4 and 6: a tide
 * reaches the player, and a tide ends). A creature made for a tide belongs to the last tide
 * warned of before it was made. Times are seconds; `null` where the thing did not happen.
 *
 *   index, at (the warning, seconds since the run was entered), metres, side, total (ordered by
 *   the director), made (created), runners, near10 and near3 (of them, how many came within 10 m
 *   and 3 m of the player), first10 and first3 (seconds from the warning to the first of them
 *   within 10 m and 3 m), strainBefore, strainPeak, lift, end (the director's: 'spent', 'time',
 *   'mercy', 'hold', 'shutter', or null when the run ended in it), seconds (from the warning to
 *   that end), rest (from the warning to the Lull that followed, null when none did), gone (from
 *   the warning until the last of its creatures was killed or taken out, null while one was still
 *   there when the run ended), killed, removed, left (there at the end)
 */
export function tideRows(res) {
  const events = res.events || [];
  const warned = events.filter((e) => e[1] === 'campaign:tide');
  const tides = (res.director && res.director.tides) || [];
  const rows = [];
  for (let k = 0; k < tides.length; k++) {
    const t = tides[k];
    const warn = warned.find((e) => e[2] && e[2].index === t.index);
    const at = warn ? warn[0] : t.at;
    const next = warned.find((e) => e[2] && e[2].index === t.index + 1);
    const until = next ? next[0] : Infinity;
    const mine = (res.fates || []).filter((f) => f[0] === 'tide' && f[2] >= at && f[2] < until);
    const first = (col) => { const v = mine.map((f) => f[col]).filter((x) => x !== null && x !== undefined); return v.length ? +(Math.min(...v) - at).toFixed(2) : null; };
    const lull = events.find((e) => e[1] === 'campaign:state' && e[0] >= at && e[0] < until && e[2] && e[2].state === 'lull' && e[2].from === 'tide');
    const left = mine.filter((f) => f[3] === 'there at the end').length;
    rows.push({
      index: t.index, at, metres: t.metres, side: warn && warn[2] ? warn[2].side : null, total: t.total, out: t.out, made: mine.length,
      runners: mine.filter((f) => f[1] === 'runner').length,
      near10: mine.filter((f) => f[8] !== null && f[8] !== undefined).length, near3: mine.filter((f) => f[9] !== null && f[9] !== undefined).length,
      first10: first(8), first3: first(9),
      strainBefore: t.strainBefore, strainPeak: t.strainPeak, lift: +(t.strainPeak - t.strainBefore).toFixed(1),
      end: t.end, seconds: t.seconds, rest: lull ? +(lull[0] - at).toFixed(2) : null,
      gone: mine.length && left === 0 ? +(Math.max(...mine.map((f) => f[4])) - at).toFixed(2) : null,
      killed: mine.filter((f) => f[3] === 'killed').length, removed: mine.filter((f) => f[3].startsWith('removed')).length, left,
    });
  }
  return rows;
}

/**
 * What the director did, from the snapshot of the road part: the share of time in each state,
 * every tide {index, at, metres, total, out, strainBefore, strainPeak, end, seconds}, and its two
 * rules beside the states: passes, firstTide ({clock, metres} or null), breaks, held (all null
 * for a page from before the rules).
 */
export function summarise(res) {
  const road = (res.end && res.end.road) || {};
  const states = road.states || {};
  const out = Object.keys(states).filter((k) => k !== 'rest').reduce((a, k) => a + states[k], 0);
  const shares = {};
  for (const k of Object.keys(states)) if (k !== 'rest') shares[k] = out > 0 ? states[k] / out : 0;
  const tides = (road.tides || []).map((t) => ({
    index: t.index, at: +t.at.toFixed(1), metres: +t.metres.toFixed(1), total: t.total, out: t.out,
    strainBefore: +t.strainBefore.toFixed(1), strainPeak: +t.strainPeak.toFixed(1), end: t.end, seconds: t.seconds === null ? null : +t.seconds.toFixed(1),
  }));
  const rules = road.director || {};
  const first = rules.firstTide ? { clock: rules.firstTide.clock, metres: rules.firstTide.metres } : null;
  const known = (v) => (v === undefined ? null : v);
  return { shares, tides, rest: states.rest || 0, outside: out, passes: known(rules.passes), firstTide: first, breaks: known(rules.breaks), held: known(rules.held) };
}

/** "--set a.b=1,c.d=2" -> [['a.b', 1], ['c.d', 2]] */
export function parseSet(text) {
  const out = [];
  for (const part of String(text || '').split(',')) {
    if (!part.trim()) continue;
    const [key, value] = part.split('=');
    if (!key || !Number.isFinite(Number(value))) throw new Error(`--set wants name=number, got "${part}"`);
    out.push([key.trim(), Number(value)]);
  }
  return out;
}

/** What became of the creatures, counted by why they were made: {why: {made, fate: count, ..., near}}. */
export function fateCounts(fates) {
  const by = {};
  for (const [why, , , fate, , , closest] of fates) {
    const row = by[why] || (by[why] = { made: 0, near: 0 });
    row.made += 1;
    row[fate] = (row[fate] || 0) + 1;
    if (closest <= 3) row.near += 1;
  }
  return by;
}

function fateLine(fates) {
  const by = fateCounts(fates);
  return Object.keys(by).map((why) => `${why} ${by[why].made} (${Object.keys(by[why]).filter((k) => k !== 'made' && k !== 'near').map((k) => `${k} ${by[why][k]}`).join(', ')}; within 3 m of the player ${by[why].near})`).join('; ');
}

/** One run. @returns the JSON described at the top of this file. */
export async function runChapter({ root, seed = 1, page = 'desktop', preset = 'low', bot = 'shooter', max = 900, render = 6, ratio = 1.5, cpu = 1, chapter = 'c1', god = false, set = [], retries = 0 } = {}) {
  if (!['shooter', 'idle', 'walk', 'thumbs', 'none'].includes(bot)) throw new Error(`unknown bot "${bot}": shooter, idle, thumbs or none`);
  if (bot === 'thumbs' && page !== 'touch') throw new Error(THUMBS_NEED_TOUCH);
  const sim = await openCampaignPage({ root, seed, page, preset, ratio, cpu });
  try {
    const wall0 = Date.now();
    const start = await sim.page.evaluate(START, [seed, chapter, bot, render, god, set, retries]);
    let lines = [];
    let frames = 0;
    let tries = 1;
    let unpressed = false;
    const where = () => sim.page.evaluate(() => ({ state: window.__game.campaign.snapshot().state, tries: window.__sim.tries }));
    for (;;) {
      await sim.pump(max * HZ, async () => {
        frames += HZ * 5;
        const s = await sim.page.evaluate(() => {
          const G = window.__game; const c = G.campaign.snapshot(); const P = G.ctx.player; const road = c.road || {};
          return {
            mode: G.snapshot().mode, state: c.state, time: +c.time.toFixed(1), progress: +c.progress.toFixed(3), metres: +c.metres.toFixed(1), zone: c.zone,
            x: +P.pos.x.toFixed(1), z: +P.pos.z.toFixed(1), health: +P.health.toFixed(0), director: road.resting ? 'rest' : road.state,
            strain: +(road.strain || 0).toFixed(0), alive: road.alive, awake: road.awake, asleep: road.asleep, tries: window.__sim.tries,
          };
        });
        // The phone player may have failed and pressed the retry between two looks: the lines are the new try's.
        if (s.tries !== tries) { tries = s.tries; lines = []; }
        lines.push(s);
        return s.mode !== 'playing';
      });
      // A player who retries: a failed try is started again from the stored checkpoint.
      let now = await where();
      if (now.state === 'playing' && now.tries !== tries) { tries = now.tries; lines = []; continue; }   // the time ran out in a later try than it began in
      if (now.state !== 'failed' || now.tries > retries) break;
      if (bot === 'thumbs') {
        // The phone player presses the failed screen's button itself; the tool waits for it.
        await sim.pump(RETRY_PATIENCE * HZ, async () => (await where()).tries !== now.tries, 10);
        const after = await where();
        if (after.tries === now.tries) { unpressed = true; break; }
      } else {
        // The failed screen stands before its button is pressed, and the hands take a moment to
        // be back on the controls (RETRY_AFTER, HANDS_BACK).
        await sim.pump(RETRY_AFTER * HZ);
        await sim.page.evaluate(RETRY, [chapter]);
        await sim.pump(Math.round(HANDS_BACK * HZ));
        if (bot !== 'none') await sim.page.evaluate(() => { window.__game.debug.bot = true; });
      }
      now = await where();
      tries = now.tries;
      lines = [];
    }
    const attempts = await sim.page.evaluate(() => window.__sim.attempts);
    const parts = await sim.page.evaluate(RESULT_PARTS, WAVE_EVENTS);
    const res = {
      seed, page, preset, bot, chapter, ratio, cpu, render, god, set,
      retries, tries: attempts.length + 1, attempts,
      clock: parts.end.clock,
      start, ...parts,
      gameSeconds: frames / HZ, wallSeconds: (Date.now() - wall0) / 1000,
      lines, errors: sim.errors(),
    };
    res.director = summarise(res);
    res.tides = tideRows(res);
    if (bot === 'thumbs') {
      // The limits read from the glass, and the two the bot wrote down of every drag.
      res.thumbs = checkTouches(res.touches, 1 / HZ);
      res.thumbs.notes = checkNotes(res.botStats.thumbs);
      res.thumbs.breaches.push(...res.thumbs.notes.breaches);
      if ((res.botStats.thumbs.missed || 0) > 0) res.thumbs.breaches.push(`the thumbs found no control where they meant to press, ${res.botStats.thumbs.missed} times`);
      // A retry is a press of the failed screen's button by the right thumb: one for every try after the first.
      res.thumbs.retryPresses = res.touches.filter((t) => t[1] === 'touchstart' && t[2] === 'btn-retry').length;
      if (res.thumbs.retryPresses !== attempts.length) res.thumbs.breaches.push(`${attempts.length} tries were started again and the thumbs pressed the failed screen's button ${res.thumbs.retryPresses} times`);
      if (unpressed) res.thumbs.breaches.push(`a try failed with a retry left, and the phone player did not press the failed screen's button within ${RETRY_PATIENCE} s`);
    }
    return res;
  } finally {
    await sim.close();
  }
}

/** The lines the tool prints for a run. */
export function describe(res) {
  const e = res.end; const w = res.worst; const road = e.road || {}; const d = res.director;
  const pct = (v) => `${(100 * (v || 0)).toFixed(0)} %`;
  const out = [];
  out.push(`seed ${res.seed} ${res.page} ${res.preset} bot ${res.bot}: ${e.state} with ${e.clock.toFixed(1)} s on the chapter's clock (${e.time.toFixed(1)} s since the run was entered, ${res.wallSeconds.toFixed(1)} s real), ` +
    `progress ${e.progress.toFixed(3)}, ${e.metres.toFixed(1)} m of ${res.start.length} m, zone ${e.zone}, screen ${e.screen}, health ${Math.round(e.health)}, bot stuck ${res.botStats.stuck} times, errors ${res.errors.length}`);
  out.push(`  created ${res.created.length} (${road.spawned} ordered, ${road.standing} Standers; ${road.skipped} Standers skipped), IN VIEW ${res.inView} (an edge of the body: ${res.edgeInView}); ` +
    `most alive ${road.mostAlive}; kills ${res.kills.length} (${res.kills.filter((k) => k[4]).length} in their sleep); woke ${JSON.stringify(road.woke)}; removed ${JSON.stringify(road.removed)}; hurt ${res.hurts.length} times, ${res.hurts.reduce((a, h) => a + h[1], 0).toFixed(0)} health`);
  out.push(`  director: quiet ${pct(d.shares.quiet)}, dread ${pct(d.shares.dread)}, tide ${pct(d.shares.tide)}, lull ${pct(d.shares.lull)} of ${d.outside.toFixed(0)} s outside the shelter; ` +
    `${d.tides.length} tides${d.tides.map((t) => ` [${t.at} s, ${t.metres} m, ${t.out}/${t.total}, strain ${t.strainBefore} to ${t.strainPeak}, ${t.end}]`).join('')}`);
  if (d.held !== null && d.held !== undefined) {
    const F = (res.start.rules && res.start.rules.firstAfter) || { metres: 0, clock: 0 };
    out.push(`  the first tide: ${d.firstTide ? `warned with ${d.firstTide.clock.toFixed(1)} s on the clock at ${d.firstTide.metres.toFixed(1)} m` : 'none'}` +
      `${d.held ? ` (it waits for ${F.metres} m and ${F.clock} s; ${d.breaks ? 'THE DWELL RULE BROKE THE WAIT' : 'the dwell rule did not break the wait'})` : ' (a try from a checkpoint beyond the start: not held)'}; Dreads that passed without a tide: ${d.passes}`);
  }
  for (const t of res.tides || []) {
    out.push(`  tide ${t.index + 1}: ${t.made} made of ${t.total} (${t.runners} runners) from ${t.side} at ${t.metres.toFixed(0)} m; within 10 m ${t.near10}, within 3 m ${t.near3}; ` +
      `the first within 10 m ${t.first10 === null ? 'never' : `${t.first10.toFixed(1)} s after the warning`}; strain ${t.strainBefore} to ${t.strainPeak}; ` +
      `ended ${t.end === null ? 'with the run' : `"${t.end}" after ${t.seconds} s`}${t.rest === null ? '' : `, the Lull ${t.rest.toFixed(1)} s after the warning`}; ` +
      `${t.killed} killed, ${t.removed} taken out, ${t.left} there at the end${t.gone === null ? '' : `; the last of it gone after ${t.gone.toFixed(1)} s`}`);
  }
  if (res.retries > 0) {
    out.push(`  a player who retries (up to ${res.retries}): ${res.tries} ${res.tries === 1 ? 'try' : 'tries'}; the result's own count of retries ${e.checkpoint ? e.checkpoint.retries : 'not told'}` +
      res.attempts.map((a, i) => `; try ${i + 1} failed at ${a.metres.toFixed(0)} m in ${a.zone} with ${a.clock.toFixed(1)} s on the clock and started again at ${a.again.metres.toFixed(0)} m with ${a.again.clock.toFixed(1)} s`).join(''));
  }
  if (res.set && res.set.length) out.push(`  AN EXPERIMENT, not the game as it is: ${res.set.map(([k, v]) => `${k} = ${v}`).join(', ')}`);
  out.push(`  fates: ${fateLine(res.fates)}`);
  out.push(`  stuck: ${res.stuck.seconds.toFixed(1)} zombie-seconds by the tool ${JSON.stringify(res.stuck.byZone)}, ${(road.stuckSeconds || 0).toFixed(1)} by the game; picks ${JSON.stringify(road.picks)}`);
  out.push(`  build ${res.start.build.toFixed(1)} ms (cpu x${res.cpu}); fields: ${res.fields.followings} followings, mean ${res.fields.meanMs.toFixed(3)} ms, 95th ${res.fields.p95Ms.toFixed(3)} ms, worst ${res.fields.maxMs.toFixed(3)} ms; ` +
    `lights ${JSON.stringify(res.start.lights)}; pixel ratio ${res.start.pixelRatio}`);
  if (w.calls) {
    out.push(`  ${res.frames.length} frames drawn; most draw calls ${w.calls.calls} at t=${w.calls.time} (${w.calls.x}, ${w.calls.z}) in ${w.calls.zone} with ${w.calls.alive} alive; ` +
      `most triangles ${w.triangles.triangles} at t=${w.triangles.time} (${w.triangles.x}, ${w.triangles.z}) in ${w.triangles.zone} with ${w.triangles.alive} alive`);
  }
  const wg = res.waveGame;
  out.push(`  wave game in this run: events ${JSON.stringify(wg.sent)}, score ${wg.score}, loot on the ground at most ${wg.loot}, record ${wg.best[0]} -> ${wg.best[1]}`);
  const sv = e.survivor; const it = e.items; const cp = e.checkpoint;
  if (sv && it && cp) {
    out.push(`  rules: down ${sv.downs} times, medicine used ${res.events.filter((ev) => ev[1] === 'campaign:heal' && ev[2] && ev[2].phase === 'done').length} times, carried at the end ${sv.boxes}; took ${JSON.stringify(it.took)}, ${it.lying.length} things still lying; ` +
      `checkpoints stored ${cp.wrote} (last ${cp.reached}), refused ${cp.refused}`);
  }
  if (res.shots) {
    const heads = res.kills.filter((k) => k[2]).length;
    out.push(`  shots: ${res.shots.fired} fired, ${res.shots.hit} hit a zombie; kills by a head shot ${heads} of ${res.kills.length}; seconds in each habit ${JSON.stringify(Object.fromEntries(Object.entries(res.botStats.seconds || {}).map(([k, v]) => [k || 'none', +v.toFixed(1)])))}`);
  }
  if (res.thumbs) {
    const th = res.thumbs; const own = res.botStats.thumbs || {};
    out.push(`  thumbs: ${res.touches.length} touch events in ${th.contacts} contacts (${th.drags} drags of the view, ${th.presses} presses of a button); the bot found no control where it meant to press ${own.missed || 0} times; ` +
      `against the phone player's limits: ${th.breaches.length ? `${th.breaches.length} BREACHES, the first: ${th.breaches[0]}` : 'no breach'}` +
      `${res.retries > 0 ? `; presses of the failed screen's button ${th.retryPresses}; the shortest way from one control to another ${th.shortestTravel === null ? 'none' : `${th.shortestTravel} s`}, the shortest rest between two drags ${th.shortestRest === null ? 'none' : `${th.shortestRest} s`}` : ''}`);
  }
  if (res.death) {
    const dn = res.death.down;
    out.push(`  died at ${res.death.time} s in ${res.death.zone} (${res.death.metres} m), strain ${res.death.strain}; ` +
      (dn ? `went down for the last time at ${dn.time} s in ${dn.zone} with the director in ${dn.state} (${res.death.stateAtDeath} at the death)` : `director ${res.death.state}, never down`));
  }
  for (const line of res.errors.slice(0, 5)) out.push(`  page error: ${line.split('\n')[0].slice(0, 300)}`);
  return out;
}

/**
 * True when the run broke nothing it must hold: no page error, nothing created in view, nothing of
 * the wave game, and, with the phone player, no touch beyond a thumb's limits.
 */
export function clean(res) {
  const wg = res.waveGame;
  const thumbs = !res.thumbs || res.thumbs.breaches.length === 0;
  return res.errors.length === 0 && res.inView === 0 && thumbs && Object.keys(wg.sent).length === 0 && wg.score === 0 && wg.loot === 0 && wg.best[0] === wg.best[1];
}

const invoked = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invoked) {
  const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? fallback : process.argv[i + 1]; };
  const options = {
    root: arg('root', undefined), seed: Number(arg('seed', 1)), page: arg('page', 'desktop'), preset: arg('preset', 'low'),
    bot: arg('bot', 'shooter'), max: Number(arg('max', 900)), render: Number(arg('render', 6)), ratio: Number(arg('ratio', 1.5)),
    cpu: Number(arg('cpu', 1)), chapter: arg('chapter', 'c1'), god: process.argv.includes('--god'), set: parseSet(arg('set', '')),
    retries: Math.max(0, Math.floor(Number(arg('retries', 0)) || 0)),
  };
  const out = arg('out', '');
  if (options.bot === 'thumbs' && options.page !== 'touch') {
    console.error(THUMBS_NEED_TOUCH);
    process.exit(2);
  }
  const res = await runChapter(options);
  if (out) fs.writeFileSync(out, JSON.stringify(res));
  for (const line of describe(res)) console.log(line);
  if (res.frameCost) {
    const c = res.frameCost;
    console.log(`  the frame's script with the draw (real ms around the page's frame function, ${c.n} drawn frames, cpu x${res.cpu}): median ${c.median.toFixed(2)} ms, 95th ${c.p95.toFixed(2)} ms, worst ${c.max.toFixed(2)} ms; what the graphics process does afterwards is not in it`);
  }
  process.exit(clean(res) ? 0 : 1);
}
