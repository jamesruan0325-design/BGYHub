// The campaign harness (design 8.3): one chapter run on a clock the tool drives, written out as
// one JSON file.
//
//   node tools/campaign-sim.mjs --seed 1 [--page desktop|touch] [--preset low|medium|high]
//        [--bot shooter|idle|thumbs|none] [--max 900] [--render 6] [--ratio 1.5] [--cpu 1] [--chapter c1]
//        [--set campaign.director.tide.runners=0.5,...] [--retries 3]
//        [--god] [--pixels] [--from run.json] [--after c2[:30]] [--root <built page>] [--out run.json]
//
//   --page     desktop: the mouse page at 1280 x 720; touch: the phone page at 844 x 390
//   --bot      shooter: walks, fights, deals with Standers; idle: walks and never fires (`walk`
//              is its old name); thumbs: the shooter's habits through the touch controls, with
//              touch events on the page's own buttons (the touch page only); none: nobody plays
//              (src/campaign/bot.js)
//   --max      game seconds after which a run that has not ended is stopped
//   --render   draw every Nth frame and count its draw calls and triangles; 0 draws nothing,
//              which is several times faster
//   --chapter  which chapter is played, from its beginning
//   --set      an experiment: numbers of CONFIG changed for this run only (the JSON says which);
//              a run with --set measures that experiment and not the game as it is. A name that begins
//              with `level.` is a number of the chapter's own level: level.director.tide.squad.pulse=6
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
//              and `attempts` (how each failed try ended, and in `again` how the next began: its
//              `squad` {id: {health, downs, boxes, dead, mag}} as the companions stood, `you` the
//              player's {health, downs, boxes}, `kept` the companions' block of the stored
//              checkpoint or null); the counts that hold always (created
//              in view, the wave game's events, the touches) are those of all tries together
//   --from     a run file of this tool: the run starts in the waiting hall, from what that run had
//              stored there (its `hall`): the end at the bus without the way to it
//   --after    another chapter is played on the same page first, by the same bot, for so many seconds
//              (30 unless it says), and left; then what is stored is taken away and the run begins. With
//              the run's own chapter here that one is built anew for it. So `--after c1:40` and `--after c2:40`
//              must be, event for event, the same run of chapter 1: a part that keeps something of the
//              chapter before shows here. (Neither is the run of the seed on a new page: the page's clock is
//              further on, and the first-run hint, under which the coach holds its first line, has been up.)
//   --ratio    device pixel ratio of the page, which the preset is then allowed to use in full
//   --cpu      slow the page's processor this many times (the browser's own throttle)
//   --god      the player takes no damage (to watch crowds on a whole chapter)
//   --pixels   in the drawn frames in which the company is looked for (`company` below), read the
//              picture where each lamp should be and say whether its colour is there. It makes
//              the graphics process finish every such frame before the next: do not read
//              milliseconds from a run with it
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
// row for each drawn frame: time, x, z, draw calls, triangles, infected alive, companions drawn:
// those whose figure is shown and inside the camera's view, which is when the renderer draws
// it), `worst` (the dearest frame by draw calls and by triangles, and where), `budget` (the
// frames by how many companions were drawn in them, each held against the limit of the run:
// see BUDGET below), `warmUp` (the first frame drawn, the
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
//              (owner's decision B-15). `inView` counts them and must be 0. Beside a squad the
//              two flags are of any living survivor's eye (the metres stay the player's), and
//              `inViewBy` says for each survivor's id how many were created with the middle or
//              an edge in that survivor's view
//   squadStep  {steps, meanMs, maxMs, top}: what the part `squad` cost a step, on the real clock (all
//              tries of the run together); `fields.ms` is all the followings' milliseconds, so
//              fields.ms / squadStep.steps is the fields' cost a frame
//   hunted     zombie-seconds each survivor was hunted in the run (of its last try), by the
//              survivor's id, the player's as 'you': {you, zhou, hui, shitou}; the game's own
//              count (snapshot().squad[i].hunted), every awake zombie counted for its prey
//   squad      the survivors, the player first: [{id, slot, track}], track every half second
//              [time, x, z, yaw, zombies hunting them, awake zombies within 2 m, doing, and for
//              a companion its goal's x, z], so that a run can be drawn (tools/level-view.mjs
//              --tracks).
//              Each companion's entry also holds what the game's part `squad` counted of it in
//              the run (of its last try): `seconds` {slot, sprint, placed} in each `doing`;
//              `placed` (times it was put back, 'campaign:squad:placed') and `why` {far, lost};
//              `farthest` (the most metres of path it was from the player); `shortened` (frames
//              in which it shortened the player's step: frames in which the player's place or
//              speed changed while its body was stepped, and frames in which the tool found its
//              body among what the player's body collides with, the world's colliders and the
//              horde's list; must be 0); `lane` (seconds its middle was in the player's line of
//              fire with a free line); `walled` (seconds its middle was inside a solid, or it had
//              no way to a player close by: beyond a shut door; must be 0); `close` and `crowd`
//              (seconds nearer than squad.keep to the player, and to another companion);
//              `nearest` (the least metres to the player); `off` (mean metres from its goal);
//              `poses` (times its figure changed its pose) and `briefest` (the fewest seconds a
//              pose was kept before it changed, a fall, a death and a lift's kneel left out: they
//              are told at once; null when none that began in the run has ended).
//              And `tool`, the same things counted by this tool from outside, every frame:
//              {lane, solid, close, crowd, nearest, nearestAt, collides, placedInView} (nearestAt:
//              [time, its x, z, the player's x, z] when it was nearest). lane: the tool's own
//              geometry (squad.lane) and the world's raycast at eye height for the free line;
//              solid: the middle inside a solid collider; collides: frames with the body in the
//              world's colliders or the horde's list; placedInView: placings at which a ray from
//              another living survivor's eye reached the middle or an edge of the placed body
//              (must be 0: the tool's test of "never placed in view", made as for a creature)
//              placedInSight: placings after which the figure, in the first frame it was drawn
//              at its new place, was inside the player's picture with a free line from the
//              camera to its chest lamp, its back lamp or its middle (must be 0: nobody pops into
//              the human's view); `placings` lists each one [time, id, x, z, in sight (1/0),
//              seconds until it was first in sight after that or null]
//              Since the companions fight, `seconds` also holds `fight`, and each entry `guns`:
//              what the game's part counted of its gun {shots, hits, kills, damage, cone, held,
//              spared, bursts, reloads}: rounds fired, rounds that struck an infected, kills,
//              damage dealt, rounds whose target or whose struck body was the player's own when
//              they left (inside the player's aim cone, outside the exceptions: must be 0),
//              rounds held back for a survivor in the line, rounds held back because the first
//              infected on the line slept or was the player's own, shots or bursts begun,
//              magazines changed. The tool counts from outside, at every round's streak
//              ('weapon:trace' with source 'squad') and at the hit told before it ('zombie:hit'
//              with source 'squad'), by geometry of its own: tool.rounds; tool.hits (rounds that
//              struck an infected); tool.own (of those, the body struck stood within
//              squad.leaveAim degrees of the player's aim, farther than squad.close from them,
//              while they neither reloaded nor were down: must be 0); tool.cone (the round's
//              target was the player's own in that sense, or the body it struck was: must be 0;
//              the band's row 10); tool.past (a living survivor nearer than the target stood
//              within squad.fight.clear metres of the round's line: must be 0); tool.asleep (the
//              target slept: must be 0); tool.mate (the round's target, or the body it struck,
//              stood in the player's aim and was at a companion, squad.fight.onMate, or was the
//              Mole with somebody by the legs: nobody's own, allowed, and in none of tool.own and tool.cone; the game's count of them is
//              guns.mate). `struckOwn` lists every hit counted in tool.own:
//              [time, who, metres from the player, degrees off their aim, killed (1/0), type]
//   care       beside a squad, over all tries: {mates: {id: {downs, deaths, back, liftsGiven,
//              liftsTaken, broken, boxesGiven, boxesUsed, boxesTaken, boxesGot, secondsDown, harm,
//              blows, from {type: health lost, by the nearest awake infected within 4 m when a blow
//              fell, 'far' where there was none}, shots [[time, metres to the target] of each shot
//              or burst]}}, human: {downs, downsWith (with a companion on their feet), lifted {by:
//              times}, waits [seconds from going down to a lift's start], stood [seconds from
//              going down, with a companion on their feet, to standing by a lift], begun and
//              broken (lifts of the player that a companion began, and that broke), eased (blows
//              that took seconds back from such a lift, which went on), ownEased (the same of
//              the player's own ring on a companion), unlifted (died waiting), lifts (of
//              companions), gave, boxesGot}, lost [why each failed try was lost: 'bar', 'giveup',
//              'allDown'], brought (times a door had a companion put beside the player), lifts
//              {begun, eased, broken, done}: every lift of the run, whoever gave it}; a mate's
//              `eased`: blows that took seconds back from a lift it gave. `falls` [[try, time,
//              who, zone, metres of the way, the director's state, x, z]]: every fall of the run,
//              the player's ('you') and the companions'; `least`: the player's least health in
//              any try (null: never hurt). From the facts of src/campaign/squadlife.js
//   doors      beside a squad, over all tries, counted every frame by this tool: `waits` {door:
//              {refused, behind, longest}} for each shutter with a chain and the gate, seconds the
//              player waited there for a companion on their feet. refused: what the player wants
//              of the door is refused for a companion's sake alone (at the last shutter: they
//              stand at its chain and it says "outside"; at the gate: the hold is past the step
//              from which passing ends it, they are beyond the line, and it goes on). behind: the
//              player is through and a companion on their feet is not, whether or not the player
//              wants anything (`refused` is part of it). longest: the longest stretch of
//              `behind`. `brought` [[time, who, door]]: companions put beside the player at a door.
//              `hold` and `road` {seconds, lane}: the seconds of the gate's hold, and the seconds of
//              the way outside it (from the first shutter's rising), each with the seconds the
//              companions' middles were in the player's line of fire then (all three together,
//              the tool's own test, as tool.lane). `stands` {id: {seconds, opening, still, box,
//              lane}}: of the hold, for each companion alive in it, the seconds its body touched
//              the gate's own place in the wall (the whole leaf, open or not), those of them it
//              stood still in, and the seconds it was within squad.clear metres of the control box
//   start      what the page says of itself as the run begins; start.tuning is the numbers of
//              the game that tuning moves, as this page runs them (null: it has none): {size,
//              damageMul, tide {base, perProgress, pulse, runners, mercy}, gate {awake, refill, notice, runners},
//              teammateDamageMul, blowBack, guard, onMate, sleeperPatience}
//   killsBy    the kills of the run (of its last try) by their source: {bullet, squad,
//              explosion, ...}; squadAsleep: kills by a companion of an infected that slept
//              before the blow (must be 0)
//   company    "company is visible" (brief section 6, row 14), counted every frame of the last
//              try in which the director's state was Quiet and the player walked forward (at
//              least 2 m/s over the ground, within 60 degrees of where they look): {frames, seen,
//              ray, by {id: {seen, ray}}, lamps {chest, back}} and, with --pixels, `picture`.
//              A lamp counts when its figure is drawn and lit, the lamp is on the side of the
//              body turned to the camera (the chest lamp from the front, the back lamp from
//              behind; neither within 10 degrees of edge-on), its place (the look module's
//              lampPlace and backPlace) is inside the picture, and it is not hidden. `seen`:
//              frames with at least one lamp not hidden by the test the spawn picks use (the
//              road's spawns.seen from the camera's place: a free line over the path grid, or any
//              part of a body's width at the height of the eye). `ray`: frames with at least one
//              lamp to which the world's raycast from the camera finds a free line in three
//              dimensions (the stricter test: a counter or a wreck below the eye hides a lamp).
//              `picture` {frames, seen, ray, lit, rayLit, rayDark, hidLit}: of the drawn frames
//              among them, those in which a lamp's own colour was found in the picture where a
//              lamp should be (`lit`), and how that agrees with `ray` lamp by lamp: lamps the ray
//              called free and the picture showed, called free and not shown (another figure, an
//              infected, the gun in the hand or a prop without a collider was before it), called
//              hidden and shown all the same
//   specials   the journey's own three, over all tries (null in a run that has none: one walks, or
//              campaign.specials.on is 0): `made` one row for each that was made ({try, id, made, met,
//              end, how, by, x, z, asked, away, inView, edgeInView}: when it was made, first in some
//              survivor's free sight and gone, how it went and what killed it, the metres of path to
//              the nearest survivor when it was made, null when that was farther than the survivors'
//              path fields reach, or no way led there), `met` the kinds that were met, `mole`
//              {cracks, missed, holds}, `gong` {strokes, brass, alarms}, `lamp` {strikes, out, lit,
//              relit}, `near` the infected made nearer than the spawn band's near edge, each with
//              whether its zone was dark, `tries`. tools/lib/specials-count.mjs has the arithmetic
//   bus        the end at the Route 13 bus, over all tries (null in a chapter that ends in the waiting
//              hall): `tries` one row for each try of the run ({try, from, began, clock, driver, tries,
//              door, aboardAt, left, aboard, behind, health, falls, dead, harm, ends, most, samples,
//              last}: when the bus was started, its tries and its door in seconds after that, who
//              left with it, who fell), `made`, `inView`, `edgeInView` (infected made in the yard) and
//              `stuck`. tools/lib/bus-count.mjs says what each is and has the arithmetic
//   hall       what the run had stored when it was let into the waiting hall, as text (null: it never
//              came there): --from takes it up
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
import { specialsOf } from './lib/specials-count.mjs';
import { busOf, collectBus } from './lib/bus-count.mjs';

export const HZ = 60;
/**
 * What a drawn frame may cost on the low preset at pixel ratio 1.5 (the milestone's budget):
 * 48 draw calls and 78 000 triangles in a run of one, and 2 and 3 000 more for each companion of
 * the run, in the picture or not: 54 and 87 000 in any frame of a run of four.
 */
export const BUDGET = { calls: 48, triangles: 78000, callsEach: 2, trianglesEach: 3000 };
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

/** Runs in the page: another chapter, as the title's button would start it, with the bot at the controls (--after). */
const BEFORE = ([chapter, bot, god]) => {
  const G = window.__game;
  G.ctx.events.emit('ui:start', { game: 'campaign', chapter });
  if (bot !== 'none') G.campaign.botKind = bot === 'walk' ? 'idle' : bot;
  G.debug.bot = bot !== 'none';
  G.debug.god = !!god;
};

/** Runs in the page: that chapter is left by its pause screen's way, with nothing of it stored, and the chapter the run is of is not there. */
const BETWEEN = (next) => {
  const G = window.__game;
  const was = { chapter: G.campaign.snapshot().chapter, metres: +G.campaign.snapshot().metres.toFixed(1), state: G.campaign.snapshot().state };
  G.debug.bot = false; G.debug.god = false;
  G.ctx.events.emit('ui:quit', {});
  localStorage.removeItem('zombie-night:campaign');
  if (was.chapter === next) G.campaign.drop(next);
  return was;
};

/** `c2` or `c2:45` as --after takes it: the chapter that is played first, and for how many seconds. */
export function parseAfter(text) {
  if (!text) return null;
  const [, chapter, seconds] = /^([a-z]\w*)(?::(\d+))?$/.exec(text) || [];
  if (!chapter) throw new Error(`--after ${text}: a chapter, or a chapter and its seconds, as c2:45`);
  return { chapter, seconds: Number(seconds || 30) };
}

/** Runs in the page: start the chapter as the title's button does, and hang the counters on it. */
const START = ([seed, chapter, bot, render, god, sets, retries, pixels, from]) => {
  const G = window.__game; const ctx = G.ctx; const C = G.campaign;
  C.clock = window.__realNow;
  // --set: numbers of the configuration changed for this page only, before the run starts; or, behind
  // `level.`, of the chapter's level as it is written, which is built from there when the run is entered.
  for (const [key, value] of sets) {
    let names = key.split('.');
    let at = ctx.config;
    if (names[0] === 'level') { at = C.source(chapter); names = names.slice(1); }
    for (const name of names.slice(0, -1)) { at = at[name]; if (!at || typeof at !== 'object') throw new Error(`--set: ${names.length < key.split('.').length ? `the level of ${chapter}` : 'the configuration'} has no ${key}`); }
    const last = names[names.length - 1];
    // A switch of the configuration (true or false, as campaign.squad.armed) is set by 1 or 0.
    if (typeof at[last] === 'boolean') { at[last] = value !== 0; continue; }
    if (typeof at[last] !== 'number') throw new Error(`--set: ${key} is no number of the configuration`);
    at[last] = value;
  }
  const T = window.__sim = {
    frames: [], costs: [], calls: 0, triangles: 0, drawn: false,
    events: [], names: {}, created: [], kills: [], hurts: [], death: null, timeline: [],
    stuck: { seconds: 0, byZone: {}, samples: [] }, marks: new Map(), loot: 0, fates: [], last: null,
    seenBy: {}, squad: [], placings: [], company: null,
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
      tried.again = {
        mode: G.snapshot().mode, state: c.state, metres: c.metres, clock: c.clock, resumed: c.checkpoint ? c.checkpoint.resumed : null, retries: c.checkpoint ? c.checkpoint.retries : null,
        reached: c.checkpoint ? c.checkpoint.reached : null, ...T.company4(c),
      };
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
  // The same test at the moment a companion is put back ('campaign:squad:placed'): from the eye
  // of every other living survivor, to the middle and to both edges of the body where it now stands.
  const toolOf = (i, m) => {
    if (!T.squad[i]) T.squad[i] = { id: m.id, slot: m.slot, track: [] };
    if (i > 0 && !T.squad[i].tool) T.squad[i].tool = { lane: 0, solid: 0, close: 0, crowd: 0, nearest: null, nearestAt: null, collides: 0, placedInView: 0, placedInSight: 0, rounds: 0, hits: 0, own: 0, cone: 0, mate: 0, past: 0, asleep: 0 };
    return T.squad[i].tool;
  };

  // ---- what the player's picture holds of a companion ---------------------------------------------
  // The camera as the player's body left it in this step (its place and its turn; the matrices
  // a render would make of them are not touched, so a run that is not drawn reads the same).
  const view = { x: 0, y: 0, z: 0, depth: 0 };
  const lampAt = { x: 0, y: 0, z: 0 };
  const backAt = { x: 0, y: 0, z: 0 };
  const watcher = [{ x: 0, z: 0, alive: true }];
  const ray = { x: 0, y: 0, z: 0 };
  const EDGE = 0.985;               // of the half picture: the lamp's middle is inside the picture
  /** Where a place in the world is in the picture: view.x, view.y from -1 to 1 inside it, view.depth metres ahead of the camera. */
  const toPicture = (x, y, z) => {
    const cam = ctx.camera; const q = cam.quaternion; const c = cam.position; const pe = cam.projectionMatrix.elements;
    const dx = x - c.x; const dy = y - c.y; const dz = z - c.z;
    const vx = dx * (1 - 2 * (q.y * q.y + q.z * q.z)) + dy * (2 * (q.x * q.y + q.z * q.w)) + dz * (2 * (q.x * q.z - q.y * q.w));
    const vy = dx * (2 * (q.x * q.y - q.z * q.w)) + dy * (1 - 2 * (q.x * q.x + q.z * q.z)) + dz * (2 * (q.y * q.z + q.x * q.w));
    const vz = dx * (2 * (q.x * q.z + q.y * q.w)) + dy * (2 * (q.y * q.z - q.x * q.w)) + dz * (1 - 2 * (q.x * q.x + q.y * q.y));
    view.depth = -vz;
    if (!(view.depth > 0.05)) { view.x = 9; view.y = 9; return false; }
    view.x = (pe[0] * vx) / view.depth; view.y = (pe[5] * vy) / view.depth;
    return Math.abs(view.x) <= EDGE && Math.abs(view.y) <= EDGE;
  };
  /** A free line in three dimensions from the camera to a place (a lamp post hides nothing, B-15). */
  const freeLine = (x, y, z) => {
    const c = ctx.camera.position;
    const dx = x - c.x; const dy = y - c.y; const dz = z - c.z; const d = Math.hypot(dx, dy, dz);
    if (d < 0.05) return true;
    ray.x = dx / d; ray.y = dy / d; ray.z = dz / d;
    const hit = ctx.world.raycast(c, ray, d, 'lamp');
    return !hit || hit.dist >= d - 0.05;
  };
  /** The test the spawn picks use, from the camera's place (the road's own `seen`; false when the page has none). */
  const seenAsSpawns = (x, z) => {
    const road = C.part('road'); const spawns = road && road.spawns;
    if (!spawns || typeof spawns.seen !== 'function') return false;
    watcher[0].x = ctx.camera.position.x; watcher[0].z = ctx.camera.position.z;
    return spawns.seen(x, z, watcher);
  };
  /**
   * The lamp of companion i (the order of the squad's figures) that is turned to the camera,
   * written into lampAt; 'chest', 'back', or null when the figure is not drawn, its lamp is out,
   * or it stands edge-on.
   */
  const lampToward = (look, i) => {
    const f = look.figures[i];
    if (!f || !f.mesh.visible) return null;
    const glow = look.glows.geometry.getAttribute('glow').array;
    look.lampPlace(i, lampAt); look.backPlace(i, backAt);
    const fx = lampAt.x - backAt.x; const fz = lampAt.z - backAt.z; const fl = Math.hypot(fx, fz) || 1;
    const c = ctx.camera.position;
    const tx = c.x - (lampAt.x + backAt.x) / 2; const tz = c.z - (lampAt.z + backAt.z) / 2; const tl = Math.hypot(tx, tz) || 1;
    const cos = (fx * tx + fz * tz) / (fl * tl);
    if (cos > 0.17) return glow[i * 9] + glow[i * 9 + 1] + glow[i * 9 + 2] > 0.05 ? 'chest' : null;
    if (cos < -0.17) {
      if (!(glow[i * 9 + 3] + glow[i * 9 + 4] + glow[i * 9 + 5] > 0.05)) return null;
      lampAt.x = backAt.x; lampAt.y = backAt.y; lampAt.z = backAt.z;
      return 'back';
    }
    return null;
  };
  // --pixels: is a lamp's own colour in the picture where the lamp should be? The hue of the
  // lamp's colour within 25 degrees, saturated and bright, in at least two pixels of a block of
  // 13 x 13 round the place (device pixels; a lamp is never drawn smaller than 3 CSS pixels).
  const hueOf = (r, g, b) => {
    const max = Math.max(r, g, b); const min = Math.min(r, g, b);
    if (max === min) return -1;
    const h = max === r ? ((g - b) / (max - min)) % 6 : max === g ? (b - r) / (max - min) + 2 : (r - g) / (max - min) + 4;
    return (h * 60 + 360) % 360;
  };
  const BLOCK = 13;
  const block = new Uint8Array(BLOCK * BLOCK * 4);
  const lampHue = (id) => { const hex = ctx.config.campaign.squadLook.colours[id]; return hueOf((hex >> 16) & 255, (hex >> 8) & 255, hex & 255); };
  const lampInPicture = (id) => {
    const r = ctx.renderer; const gl = r.getContext();
    const w = gl.drawingBufferWidth; const h = gl.drawingBufferHeight;
    const x0 = Math.max(0, Math.min(w - BLOCK, Math.round((view.x * 0.5 + 0.5) * w - BLOCK / 2)));
    const y0 = Math.max(0, Math.min(h - BLOCK, Math.round((view.y * 0.5 + 0.5) * h - BLOCK / 2)));
    gl.readPixels(x0, y0, BLOCK, BLOCK, gl.RGBA, gl.UNSIGNED_BYTE, block);
    const want = lampHue(id);
    let n = 0;
    for (let k = 0; k < block.length; k += 4) {
      const max = Math.max(block[k], block[k + 1], block[k + 2]); const min = Math.min(block[k], block[k + 1], block[k + 2]);
      if (max < 140 || (max - min) / max < 0.35) continue;
      const hue = hueOf(block[k], block[k + 1], block[k + 2]);
      const off = Math.abs(((hue - want + 540) % 360) - 180);
      if (hue >= 0 && off <= 25) n += 1;
    }
    return n >= 2;
  };
  const walked = { x: 0, z: 0, set: false };
  /** How many companions the renderer draws in this frame: figures shown whose sphere reaches into the camera's view. */
  const figuresDrawn = () => {
    const look = squadPart ? squadPart.look : null;
    if (!look) return 0;
    const cam = ctx.camera; const q = cam.quaternion; const c = cam.position; const pe = cam.projectionMatrix.elements;
    const tx = 1 / pe[0]; const ty = 1 / pe[5]; const lx = Math.hypot(1, tx); const ly = Math.hypot(1, ty);
    let n = 0;
    for (const f of look.figures) {
      if (!f.mesh.visible) continue;
      const sp = f.geometry.boundingSphere; const r = sp.radius;
      const dx = sp.center.x - c.x; const dy = sp.center.y - c.y; const dz = sp.center.z - c.z;
      const vx = dx * (1 - 2 * (q.y * q.y + q.z * q.z)) + dy * (2 * (q.x * q.y + q.z * q.w)) + dz * (2 * (q.x * q.z - q.y * q.w));
      const vy = dx * (2 * (q.x * q.y - q.z * q.w)) + dy * (1 - 2 * (q.x * q.x + q.z * q.z)) + dz * (2 * (q.y * q.z + q.x * q.w));
      const depth = -(dx * (2 * (q.x * q.z + q.y * q.w)) + dy * (2 * (q.y * q.z - q.x * q.w)) + dz * (1 - 2 * (q.x * q.x + q.y * q.y)));
      if (depth < cam.near - r || depth > cam.far + r) continue;
      if ((depth * tx - Math.abs(vx)) / lx < -r || (depth * ty - Math.abs(vy)) / ly < -r) continue;
      n += 1;
    }
    return n;
  };
  // Every round of a companion's gun, looked at from outside when its streak is told: was its
  // target the player's own, or the body it struck (brief section 6, row 10: a round harms the
  // first infected on its line, which need not be its target), did its line pass a survivor,
  // did the target sleep. The target is the gun's own record at that moment; a round that
  // killed it has none left, and is judged by where it struck. The hit of a round is told
  // before its streak ('zombie:hit', then 'weapon:trace'): the body struck is kept until then.
  const offAim = (at) => {
    const H = ctx.player; const K = ctx.config.campaign.squad;
    const dx = at.x - H.pos.x; const dz = at.z - H.pos.z; const d = Math.hypot(dx, dz);
    const reloading = !!(ctx.weapons && ctx.weapons.current && ctx.weapons.current.reloading);
    if (!(H.alive && !H.downed && !reloading && d > K.close)) return null;
    const cos = (-Math.sin(H.yaw) * dx - Math.cos(H.yaw) * dz) / d;
    return cos >= Math.cos(K.leaveAim * Math.PI / 180) ? { metres: d, degrees: Math.acos(Math.min(1, cos)) * 180 / Math.PI } : null;
  };
  // An infected at a companion is nobody's own (squad.fight.onMate): its prey is a companion who
  // lives and it stands within that many metres of them. Asked of the body, with geometry of the
  // tool's own; a round at such a one inside the player's aim is counted apart, as tool.mate.
  // So is the Mole while it has somebody by the legs, whoever they are (the round that ends it has freed them already).
  let freedAt = -1;
  ctx.events.on('campaign:special:mole', (e) => { if (e.phase === 'free') freedAt = now(); });
  const grips = (z) => !!z && z.type === 'mole' && ((!!z.mind && z.mind.own.phase === 'hold') || freedAt === now());
  const atMate = (z) => {
    if (grips(z)) return true;
    const within = ctx.config.campaign.squad.fight.onMate;
    const mate = z && z.prey > 0 ? (ctx.survivors || [])[z.prey] : null;
    return !!mate && within > 0 && mate.alive !== false && Math.hypot(z.pos.x - mate.pos.x, z.pos.z - mate.pos.z) <= within;
  };
  let struck = null;              // the hit of the round whose streak comes next: {own, killed, type}
  T.struckOwn = [];
  ctx.events.on('zombie:hit', (e) => {
    if (!e || e.source !== 'squad' || ctx.game !== 'campaign' || !e.zombie) return;
    const aimed = offAim(e.zombie.pos);
    const free = !!aimed && atMate(e.zombie);
    struck = { own: free ? null : aimed, mate: free, killed: !!e.killed, type: e.zombie.type };
  });
  ctx.events.on('weapon:trace', (e) => {
    if (!e || e.source !== 'squad' || ctx.game !== 'campaign') return;
    const hit = struck;
    struck = null;
    const squad = ctx.survivors || [];
    const i = e.index + 1;
    const b = squad[i];
    if (!b) return;
    const tool = toolOf(i, b);
    tool.rounds += 1;
    if (hit) tool.hits += 1;
    if (hit && hit.own) {
      tool.own += 1;
      T.struckOwn.push([+now().toFixed(2), b.id, +hit.own.metres.toFixed(1), +hit.own.degrees.toFixed(1), hit.killed ? 1 : 0, hit.type]);
    }
    const part = window.__game.campaign.part('squad');
    const gun = part && part.guns ? part.guns.of(e.index) : null;
    const z = gun && gun.target ? gun.target : null;
    const at = z ? z.pos : e.kind === 'zombie' ? e.to : null;
    const aimed = !!at && !!offAim(at);
    const free = aimed && (z ? atMate(z) : !!(hit && hit.mate));
    if ((hit && hit.own) || (aimed && !free)) tool.cone += 1;
    else if ((hit && hit.mate) || free) tool.mate += 1;
    if (!at) return;
    if (z && z.dormant) tool.asleep += 1;
    const lx = at.x - b.pos.x; const lz = at.z - b.pos.z; const len = Math.hypot(lx, lz);
    const clear = ctx.config.campaign.squad.fight.clear;
    for (let k = 0; k < squad.length && len > 1e-6; k++) {
      const o = squad[k];
      if (k === i || o.alive === false) continue;
      const along = ((o.pos.x - b.pos.x) * lx + (o.pos.z - b.pos.z) * lz) / len;
      if (along <= 0 || along >= len) continue;
      if (Math.abs((o.pos.x - b.pos.x) * lz - (o.pos.z - b.pos.z) * lx) / len < clear) { tool.past += 1; break; }
    }
  });
  ctx.events.on('campaign:squad:placed', (e) => {
    if (ctx.game !== 'campaign') return;
    // (Somebody a door had waited for is put beside the player, where everybody sees it: that
    // is counted apart, as `care.brought`, and not held against "never placed in view".)
    if (e.why === 'door') return;
    const squad = ctx.survivors || [];
    const i = squad.findIndex((b) => b.id === e.who);
    if (i < 1) return;
    let seen = false;
    for (let k = 0; k < squad.length && !seen; k++) {
      const b = squad[k];
      if (k === i || !b.alive) continue;
      eye.set(b.pos.x, b.pos.y + ctx.config.player.eyeHeight, b.pos.z);
      const bx = e.x - eye.x; const bz = e.z - eye.z; const bd = Math.hypot(bx, bz) || 1;
      const ex = (-bz / bd) * squad[i].radius; const ez = (bx / bd) * squad[i].radius;
      seen = clear(e.x, e.z) || clear(e.x + ex, e.z + ez) || clear(e.x - ex, e.z - ez);
    }
    if (seen) toolOf(i, squad[i]).placedInView += 1;
    // And what the player's picture holds of it: looked at in the first frame it is drawn there.
    T.placings.push({ time: now(), id: e.who, i, x: +e.x.toFixed(2), z: +e.z.toFixed(2), frame: window.__pump.frame, sight: null, first: null });
  });
  ctx.events.on('zombie:spawn', ({ zombie }) => {
    if (ctx.game !== 'campaign') return;
    const P = ctx.player;
    eye.set(P.pos.x, P.pos.y + ctx.config.player.eyeHeight, P.pos.z);
    const x = zombie.pos.x; const z = zombie.pos.z;
    const dx = x - eye.x; const dz = z - eye.z; const d = Math.hypot(dx, dz) || 1;
    const sx = (-dz / d) * zombie.radius; const sz = (dx / d) * zombie.radius;
    let centre = clear(x, z);
    let edge = centre || clear(x + sx, z + sz) || clear(x - sx, z - sz);
    if (edge) T.seenBy.you = (T.seenBy.you || 0) + 1;
    // The same from the eye of every companion who lives: seen by one is seen.
    const squad = ctx.survivors || [];
    for (let i = 1; i < squad.length; i++) {
      const b = squad[i];
      if (!b.alive) continue;
      eye.set(b.pos.x, b.pos.y + ctx.config.player.eyeHeight, b.pos.z);
      const bx = x - eye.x; const bz = z - eye.z; const bd = Math.hypot(bx, bz) || 1;
      const ex = (-bz / bd) * zombie.radius; const ez = (bx / bd) * zombie.radius;
      const mid = clear(x, z);
      const any = mid || clear(x + ex, z + ez) || clear(x - ex, z - ez);
      if (any) T.seenBy[b.id] = (T.seenBy[b.id] || 0) + 1;
      centre = centre || mid;
      edge = edge || any;
    }
    T.created.push([now(), zombie.type, +x.toFixed(2), +z.toFixed(2), +d.toFixed(1), zombie.dormant ? 1 : 0, centre ? 1 : 0, edge ? 1 : 0, zoneAt(x, z)]);
    if (T.bus) T.bus.made(x, z, centre, edge);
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

  // Harm, lifts and medicine among the survivors (src/campaign/squadlife.js), over all tries of
  // the run: what each companion's facts say of it, the seconds it lay on the ground (counted
  // frame by frame below), and for the player the seconds from going down, with a companion on
  // their feet, to the start of a lift.
  const care = T.care = { mates: {}, human: { downs: 0, downsWith: 0, lifted: {}, waits: [], stood: [], begun: 0, broken: 0, eased: 0, ownEased: 0, unlifted: 0, lifts: 0, gave: 0, boxesGot: 0 }, lost: [], brought: 0, lifts: { begun: 0, eased: 0, broken: 0, done: 0 }, falls: [], least: null };
  const mateOf = (id) => care.mates[id] || (care.mates[id] = { downs: 0, deaths: 0, liftsGiven: 0, liftsTaken: 0, boxesGiven: 0, boxesUsed: 0, boxesTaken: 0, boxesGot: 0, back: 0, secondsDown: 0, harm: 0, blows: 0, broken: 0, eased: 0, from: {}, shots: [] });
  let waitFrom = null;            // run time at which the player went down with somebody on their feet
  let downFrom = null;            // the same, kept until they stand or die (waitFrom ends with the first lift's start)
  const standing = () => (ctx.survivors || []).some((b, i) => i > 0 && b.alive !== false && !b.downed);
  const hear = (name, fn) => ctx.events.on(name, (e) => { if (ctx.game === 'campaign' && e) fn(e); });
  const bodyOf = (id) => (ctx.survivors || []).find((b) => b.id === id) || null;
  hear('campaign:squad:hurt', (e) => {
    const m = mateOf(e.who); m.harm += e.amount; m.blows += 1;
    // A blow names nobody: the nearest awake infected within 4 m is taken for it, and what comes from farther is 'far' (acid, a burst).
    const b = bodyOf(e.who); let what = 'far'; let least = 4;
    if (b) for (const z of ctx.zombies.list) { if (!z.alive || z.dormant) continue; const d = Math.hypot(z.pos.x - b.pos.x, z.pos.z - b.pos.z); if (d < least) { least = d; what = z.type; } }
    m.from[what] = +((m.from[what] || 0) + e.amount).toFixed(1);
  });
  // How far off a companion shoots: metres to the target of each shot, or of each burst.
  hear('campaign:squad:fire', (e) => {
    const b = bodyOf(e.who); const z = ctx.zombies.list.find((q) => q.id === e.target);
    if (b && z) mateOf(e.who).shots.push([+now().toFixed(1), +Math.hypot(z.pos.x - b.pos.x, z.pos.z - b.pos.z).toFixed(1)]);
  });
  // Every fall of the run, the player's and the companions', with its try and its place: where a road is too hard.
  const fell = (who, x, z) => { const c = C.snapshot(); care.falls.push([T.tries, +now().toFixed(2), who, zoneAt(x, z), +c.metres.toFixed(1), c.road ? c.road.state : null, +x.toFixed(1), +z.toFixed(1)]); };
  hear('player:hurt', (e) => { if (care.least === null || e.health < care.least) care.least = +e.health.toFixed(1); });
  hear('campaign:squad:down', (e) => { mateOf(e.who).downs += 1; fell(e.who, e.x, e.z); });
  hear('campaign:squad:dead', (e) => { mateOf(e.who).deaths += 1; });
  hear('campaign:squad:back', (e) => { mateOf(e.who).back += 1; });
  hear('campaign:squad:heal', (e) => { mateOf(e.who).boxesUsed += 1; });
  hear('campaign:squad:take', (e) => { mateOf(e.who).boxesTaken += 1; });
  hear('campaign:squad:give', (e) => {
    if (e.by === 'you') { care.human.gave += 1; mateOf(e.whom).boxesGot += 1; } else { mateOf(e.by).boxesGiven += 1; care.human.boxesGot += 1; }
  });
  hear('campaign:squad:lift', (e) => {
    care.lifts[e.phase === 'start' ? 'begun' : e.phase === 'done' ? 'done' : 'broken'] += 1;
    if (e.phase === 'start' && e.whom === 'you' && waitFrom !== null) { care.human.waits.push(+(now() - waitFrom).toFixed(2)); waitFrom = null; }
    if (e.phase === 'broken' && e.by !== 'you') mateOf(e.by).broken += 1;
    if (e.whom === 'you' && e.phase === 'start') care.human.begun += 1;
    if (e.whom === 'you' && e.phase === 'broken') care.human.broken += 1;
    if (e.phase !== 'done') return;
    if (e.by === 'you') care.human.lifts += 1; else mateOf(e.by).liftsGiven += 1;
    if (e.whom === 'you') care.human.lifted[e.by] = (care.human.lifted[e.by] || 0) + 1; else mateOf(e.whom).liftsTaken += 1;
  });
  // A blow took seconds back from a lift that goes on (rules.lift.blowBack).
  hear('campaign:squad:setback', (e) => {
    care.lifts.eased += 1;
    if (e.by === 'you') care.human.ownEased += 1; else mateOf(e.by).eased += 1;
    if (e.whom === 'you') care.human.eased += 1;
  });
  hear('campaign:squad:placed', (e) => { if (e.why === 'door') { care.brought += 1; doors.brought.push([+now().toFixed(2), e.who, doorNow]); } });

  // At the doors and in the gate's hold (over all tries): how long the player waits there for a
  // companion on their feet, and where the companions are while the gate opens.
  const doors = T.doors = { waits: {}, brought: [], hold: { seconds: 0, lane: 0 }, road: { seconds: 0, lane: 0 }, stands: {} };
  let doorNow = null;             // the door a companion was missing at last
  const stretch = {};             // seconds of the stretch of `behind` that runs, by door
  const waitAt = (id, refused, behind, dt) => {
    const w = doors.waits[id] || (doors.waits[id] = { refused: 0, behind: 0, longest: 0 });
    if (refused) w.refused += dt;
    if (!behind && !refused) { stretch[id] = 0; return; }
    doorNow = id;
    w.behind += dt;
    stretch[id] = (stretch[id] || 0) + dt;
    if (stretch[id] > w.longest) w.longest = stretch[id];
  };
  const feet = (b) => b.alive !== false && !b.downed;
  const closes = (id) => C.part('doors').chains().some((c) => c.id === id && c.role === 'close');
  T.atDoors = (squad, dt, lanes) => {
    const level = C.chapter.level; const H = ctx.player;
    const use = C.part('use') ? C.part('use').snapshot() : null;
    const wholly = (zone, b) => { const r = b.radius || H.radius; return b.pos.x >= zone.minX + r && b.pos.x <= zone.maxX - r && b.pos.z >= zone.minZ + r && b.pos.z <= zone.maxZ - r; };
    for (const id of Object.keys(level.doors)) {
      const door = level.doors[id];
      if (door.kind !== 'shutter' || !door.chain) continue;
      const zone = level.zones.find((z) => z.id === door.chain.zone);
      // Who is through a shutter of a room the player is in: whoever is wholly in the room. (In
      // the room a chapter starts in everybody begins inside.)
      // (A shutter that leads on out of such a room waits for nobody.)
      const inRoom = !!zone && zone.id !== level.start.zone && door.step > 0 && wholly(zone, H) && closes(id);
      let out = 0;
      if (inRoom) for (let i = 1; i < squad.length; i++) if (feet(squad[i]) && !wholly(zone, squad[i])) out += 1;
      waitAt(id, !!use && use.id === id && use.blocked === 'campaign.use.outside', out > 0, dt);
    }
    const gate = C.part('gate'); const side = gate ? gate.side : null; const clock = gate ? gate.clock : null;
    const holding = !!clock && clock.state === 'running' && clock.hold;
    if (side && clock && gate.door) {
      const over = (b) => ((side.alongX ? b.pos.z : b.pos.x) - side.edge) * side.sign >= H.radius;
      const may = clock.state === 'over' || (clock.state === 'running' && clock.step >= ctx.config.campaign.events.gate.passFrom);
      let out = 0;
      if (may && over(H)) for (let i = 1; i < squad.length; i++) if (feet(squad[i]) && !over(squad[i])) out += 1;
      waitAt(gate.door, out > 0 && holding, out > 0, dt);
    }
    const part = holding ? doors.hold : C.part('doors').snapshot().opened ? doors.road : null;
    if (!part) return;
    part.seconds += dt;
    for (let i = 1; i < squad.length; i++) part.lane += lanes[i] || 0;
    if (!holding) return;
    const leaf = level.doors[gate.door].r; const box = level.events.find((e) => e.door === gate.door);
    for (let i = 1; i < squad.length; i++) {
      const b = squad[i];
      if (b.alive === false) continue;
      const s = doors.stands[b.id] || (doors.stands[b.id] = { seconds: 0, opening: 0, still: 0, box: 0, lane: 0 });
      const r = b.radius || H.radius;
      s.seconds += dt;
      s.lane += lanes[i] || 0;
      const dx = Math.max(Math.min(leaf[0], leaf[2]) - b.pos.x, 0, b.pos.x - Math.max(leaf[0], leaf[2]));
      const dz = Math.max(Math.min(leaf[1], leaf[3]) - b.pos.z, 0, b.pos.z - Math.max(leaf[1], leaf[3]));
      if (Math.hypot(dx, dz) < r) { s.opening += dt; if (Math.hypot(b.vel.x, b.vel.z) < 0.3) s.still += dt; }
      if (box && Math.hypot(b.pos.x - box.x, b.pos.z - box.z) < ctx.config.campaign.squad.clear) s.box += dt;
    }
  };
  /** How the four stand as a try begins, and what the stored checkpoint holds of the three. */
  T.company4 = (c) => {
    const mates = (c.squad || []).slice(1);
    if (mates.length === 0) return {};
    const guns = C.part('squad') && C.part('squad').guns;
    const you = C.part('survivor') && C.part('survivor').records ? C.part('survivor').records[0] : null;
    let kept = null;
    try { const cp = JSON.parse(localStorage.getItem('zombie-night:campaign')).checkpoint; kept = cp && cp.squad ? cp.squad : null; } catch (e) { kept = null; }
    return {
      you: you ? { health: you.health, downs: you.downs, boxes: you.boxes } : null,
      squad: Object.fromEntries(mates.map((m, i) => [m.id, { health: m.health, downs: m.downs, boxes: m.boxes, dead: m.dead, down: m.down, mag: guns ? guns.of(i).mag : null }])),
      kept,
    };
  };
  hear('campaign:down', (e) => { care.human.downs += 1; fell('you', e.x, e.z); if (standing()) { care.human.downsWith += 1; waitFrom = now(); } else waitFrom = null; downFrom = waitFrom; });
  hear('campaign:stand', (e) => { if (downFrom !== null && e.by === 'lift') care.human.stood.push(+(now() - downFrom).toFixed(2)); waitFrom = null; downFrom = null; });
  hear('campaign:dead', () => { if (waitFrom !== null) care.human.unlifted += 1; waitFrom = null; downFrom = null; });
  hear('campaign:end', (e) => { if (e.failed) care.lost.push(e.lost || 'bar'); });

  // The journey's own three (src/campaign/specials.js): their events, their log, and what was lost
  // and made meanwhile, over all tries. What it comes to is worked out in tools/lib/specials-count.mjs.
  const three = T.special = { made: [], events: [], hurts: [], downs: [], near: [], left: [], ends: [] };
  const known = new Set();        // entries of the part's log that were taken over already
  const threes = () => { const p = C.part('specials'); return p && p.on ? p : null; };
  for (const kind of ['mole', 'gong', 'lamp']) hear(`campaign:special:${kind}`, (e) => three.events.push([T.tries, now(), kind, { ...e }]));
  hear('player:hurt', (e) => { if (threes()) three.hurts.push([T.tries, now(), 'you', e.amount, e.kind || '']); });
  hear('campaign:squad:hurt', (e) => { if (threes()) three.hurts.push([T.tries, now(), e.who, e.amount, '']); });
  hear('campaign:down', () => { if (threes()) three.downs.push([T.tries, now(), 'you']); });
  hear('campaign:squad:down', (e) => { if (threes()) three.downs.push([T.tries, now(), e.who]); });
  // Nobody but a dark zone lets a hidden place be used nearer than the band's near edge, or an entry nearer than its own metres.
  hear('campaign:spawn', (e) => {
    if (!threes()) return;
    const road = C.part('road'); const away = road.spawns.nearest(e.x, e.z, road.survivors);
    const { band, entryClear } = (road.table || ctx.config.campaign.director).spawn;
    if (!(away < (e.via === 'cell' ? band[0] : entryClear))) return;
    const level = C.chapter.level; const zone = zoneAt(e.x, e.z);
    const out = level.lamps.filter((l, i) => l.zone === zone && !l.dead && !C.chapter.world.lampHeads[i].lit).length;
    three.near.push({ try: T.tries, time: now(), type: e.type, x: e.x, z: e.z, away, zone, dark: out >= ctx.config.campaign.specials.snuffer.dark });
  });
  /** One that was made since the last frame: from whose eye a free line leads to where it stands. */
  T.watchThree = () => {
    const part = threes();
    if (!part) return;
    // The player has left the Gong-Beater behind that rang: from here on it calls nobody.
    const gong = part.alive('gong'); const me = ctx.player.pos;
    if (gong && Math.hypot(me.x - gong.pos.x, me.z - gong.pos.z) > ctx.config.campaign.specials.gong.alarm.far && !three.left.some((l) => l[0] === T.tries)
      && three.events.some((e) => e[0] === T.tries && e[2] === 'gong' && e[3].phase === 'alarm')) three.left.push([T.tries, now()]);
    for (const entry of part.log) {
      if (known.has(entry)) continue;
      known.add(entry);
      const r = ctx.config.campaign.zombies[entry.id].radius; const road = C.part('road');
      let inView = false; let edge = false;
      for (const b of ctx.survivors) {
        if (b.alive === false) continue;
        eye.set(b.pos.x, b.pos.y + ctx.config.player.eyeHeight, b.pos.z);
        const dx = entry.x - eye.x; const dz = entry.z - eye.z; const d = Math.hypot(dx, dz) || 1;
        const mid = clear(entry.x, entry.z);
        inView = inView || mid;
        edge = edge || mid || clear(entry.x - (dz / d) * r, entry.z + (dx / d) * r) || clear(entry.x + (dz / d) * r, entry.z - (dx / d) * r);
      }
      three.made.push({ try: T.tries, entry, zone: zoneAt(entry.x, entry.z), away: road.spawns.nearest(entry.x, entry.z, road.survivors), inView: !entry.asked && inView, edgeInView: !entry.asked && edge });
    }
  };
  T.endThree = () => { three.ends.push({ try: T.tries, time: now(), failed: C.snapshot().state === 'failed' }); };
  // The end at the Route 13 bus (src/campaign/bus.js), over all tries: collected by tools/lib/bus-count.mjs.
  T.hall = null;
  hear('campaign:checkpoint', (e) => { if (e.id === 'hall' && T.hall === null) T.hall = localStorage.getItem('zombie-night:campaign'); });
  T.bus = window.__collectBus({ hear, now, tryNo: () => T.tries, campaign: C, ctx });
  /** The records as plain data (the run is over: what the part's log says of each is its last word). */
  T.threeRecords = () => (C.part('specials') && (threes() || three.made.length) ? { ...three, made: three.made.map(({ entry, ...m }) => ({ ...m, ...entry })) } : null);

  // A try has failed and the next begins (--retries): what is counted for one try starts again;
  // what must hold always (created, the wave game's events, the touches) runs on.
  T.again = () => {
    lastDown = null;
    T.death = null; T.events = []; T.kills = []; T.hurts = []; T.timeline = []; T.fates = []; T.last = null;
    T.squad = []; T.placings = []; T.struckOwn = []; T.company = null; walked.set = false;
    T.frames = []; T.costs = []; T.shots = { fired: 0, hit: 0 }; T.stuck = { seconds: 0, byZone: {}, samples: [] };
    T.marks.clear(); live.clear(); asleep.clear();
    C.chapter.fields.stats.log = [];
    T.tries += 1;
  };
  // How a try that failed ended, in short; then its records are put away.
  T.attempt = () => {
    const c = C.snapshot();
    T.endThree();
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
  // --from: what another run had stored when it was let into the waiting hall, taken up there.
  if (from) localStorage.setItem('zombie-night:campaign', from);
  ctx.events.emit('ui:start', { game: 'campaign', chapter, ...(from ? { resume: true } : null) });
  if (bot !== 'none') C.botKind = bot === 'walk' ? 'idle' : bot;
  G.debug.bot = bot !== 'none';
  G.debug.god = !!god;
  G.debug.renderEvery = render > 0 ? render : 1e9;
  const fields = C.chapter.fields;
  fields.stats.log = [];
  // What the companions' steps cost: the part `squad` is timed from outside, on the real clock
  // (where each wants to be, its steering, its body's own step; and the count of who is hunted).
  T.squadStep = { steps: 0, ms: 0, max: 0, top: [] };
  const squadPart = C.part('squad');
  if (squadPart && typeof squadPart.step === 'function') {
    const stepSquad = squadPart.step;
    squadPart.step = (dt) => {
      const t0 = window.__realNow();
      stepSquad(dt);
      const ms = window.__realNow() - t0;
      T.squadStep.steps += 1; T.squadStep.ms += ms;
      if (ms > T.squadStep.max) T.squadStep.max = ms;
      // The dearest steps, with when they fell: [ms, the step's number, the run's seconds].
      const top = T.squadStep.top;
      if (top.length < 5 || ms > top[top.length - 1][0]) {
        top.push([+ms.toFixed(3), T.squadStep.steps, +now().toFixed(2)]);
        top.sort((a, b) => b[0] - a[0]);
        if (top.length > 5) top.length = 5;
      }
    };
  }
  // Draw calls and triangles of a frame: the scene and the gun in the hand are two renders.
  const r = ctx.renderer; const draw = r.render.bind(r);
  r.render = (scene, camera) => { draw(scene, camera); T.calls += r.info.render.calls; T.triangles += r.info.render.triangles; T.drawn = true; };
  let beat = 0;
  window.__pump.after = () => {
    const playing = G.snapshot().mode === 'playing' && ctx.game === 'campaign';
    if (playing) {
      // Every frame, each companion from outside: in the player's line of fire, inside a solid,
      // nearer than it keeps, among what the player's body collides with.
      const squad = ctx.survivors || [];
      if (squad.length > 1) {
        const H = ctx.player; const K = ctx.config.campaign.squad; const dt = 1 / 60;
        const ax = -Math.sin(H.yaw); const az = -Math.cos(H.yaw); const tan = Math.tan((K.lane.angle * Math.PI) / 180);
        const solids = ctx.world.colliders; const horde = ctx.zombies.list;
        const lanes = [];
        for (let i = 1; i < squad.length; i++) {
          const b = squad[i]; const tool = toolOf(i, b);
          if (b.alive && b.downed) mateOf(b.id).secondsDown += dt;
          if (!b.alive) continue;
          const dx = b.pos.x - H.pos.x; const dz = b.pos.z - H.pos.z; const d = Math.hypot(dx, dz);
          const along = dx * ax + dz * az; const lat = -dx * az + dz * ax;
          if (along > 0 && d <= K.lane.length && Math.abs(lat) < along * tan) {
            eye.set(H.pos.x, H.pos.y + ctx.config.player.eyeHeight, H.pos.z);
            if (clear(b.pos.x, b.pos.z)) { tool.lane += dt; lanes[i] = dt; }
          }
          for (let k = 0; k < solids.length; k++) {
            const c = solids[k];
            if (c.solid && c.active !== false && b.pos.x > c.minX && b.pos.x < c.maxX && b.pos.z > c.minZ && b.pos.z < c.maxZ) { tool.solid += dt; break; }
          }
          if (d < K.keep) tool.close += dt;
          if (tool.nearest === null || d < tool.nearest) { tool.nearest = d; tool.nearestAt = [now(), +b.pos.x.toFixed(2), +b.pos.z.toFixed(2), +H.pos.x.toFixed(2), +H.pos.z.toFixed(2)]; }
          for (let k = i + 1; k < squad.length; k++) {
            const o = squad[k];
            if (o.alive && Math.hypot(o.pos.x - b.pos.x, o.pos.z - b.pos.z) < K.keep) { tool.crowd += dt; toolOf(k, o).crowd += dt; }
          }
          if (solids.includes(b) || horde.includes(b)) tool.collides += 1;
        }
        T.atDoors(squad, dt, lanes);
      }
      // Every frame: what the player's picture holds of the companions.
      const look = squad.length > 1 && squadPart ? squadPart.look : null;
      if (look) {
        // A companion that was put back: in the first frame its figure is drawn at the new place,
        // and until it is first in sight after that.
        for (const p of T.placings) {
          if (p.first !== null || window.__pump.frame <= p.frame) continue;
          const f = look.figures[p.i - 1];
          let sight = false;
          if (f && f.mesh.visible) {
            look.lampPlace(p.i - 1, lampAt); look.backPlace(p.i - 1, backAt);
            const mx = (lampAt.x + backAt.x) / 2; const mz = (lampAt.z + backAt.z) / 2;
            sight = (toPicture(lampAt.x, lampAt.y, lampAt.z) && freeLine(lampAt.x, lampAt.y, lampAt.z)) ||
              (toPicture(backAt.x, backAt.y, backAt.z) && freeLine(backAt.x, backAt.y, backAt.z)) ||
              (toPicture(mx, 0.9, mz) && freeLine(mx, 0.9, mz));
          }
          if (p.sight === null) { p.sight = sight ? 1 : 0; if (sight) toolOf(p.i, squad[p.i]).placedInSight += 1; }
          if (sight) p.first = +((window.__pump.frame - p.frame) / 60).toFixed(2);
          else if (window.__pump.frame - p.frame > 1200) p.first = -1;
        }
        // Row 14, company is visible: in Quiet, the player walking forward.
        const H = ctx.player; const road = C.part('road'); const D = road ? road.director : null;
        const vx = walked.set ? (H.pos.x - walked.x) * 60 : 0; const vz = walked.set ? (H.pos.z - walked.z) * 60 : 0;
        walked.x = H.pos.x; walked.z = H.pos.z; walked.set = true;
        const pace = Math.hypot(vx, vz);
        const forward = pace >= 2 && (vx * -Math.sin(H.yaw) + vz * -Math.cos(H.yaw)) >= 0.5 * pace;
        if (forward && D && !D.resting && D.state === 'quiet') {
          if (!T.company) {
            T.company = { frames: 0, seen: 0, ray: 0, by: {}, lamps: { chest: 0, back: 0 }, picture: pixels ? { frames: 0, seen: 0, ray: 0, lit: 0, rayLit: 0, rayDark: 0, hidLit: 0 } : null };
            for (let i = 0; i < look.ids.length; i++) T.company.by[look.ids[i]] = { seen: 0, ray: 0 };
          }
          const K = T.company; const pic = pixels && T.drawn ? K.picture : null;
          let seen = false; let free = false; let lit = false;
          for (let i = 0; i < look.ids.length; i++) {
            const which = lampToward(look, i);
            if (!which || !toPicture(lampAt.x, lampAt.y, lampAt.z)) continue;
            const s1 = seenAsSpawns(lampAt.x, lampAt.z);
            const s2 = freeLine(lampAt.x, lampAt.y, lampAt.z);
            const by = K.by[look.ids[i]];
            if (s1) { by.seen += 1; if (!seen) K.lamps[which] += 1; seen = true; }
            if (s2) { by.ray += 1; free = true; }
            if (pic) {
              const shown = lampInPicture(look.ids[i]);
              if (shown) lit = true;
              if (s2 && shown) pic.rayLit += 1; else if (s2) pic.rayDark += 1; else if (shown) pic.hidLit += 1;
            }
          }
          K.frames += 1; if (seen) K.seen += 1; if (free) K.ray += 1;
          if (pic) { pic.frames += 1; if (seen) pic.seen += 1; if (free) pic.ray += 1; if (lit) pic.lit += 1; }
        }
      }
      T.watchThree();
      T.bus.step();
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
      // Where every survivor stands, and where each companion wants to stand.
      const mates = c.squad || [];
      const squadPart = C.part('squad');
      const goals = squadPart && typeof squadPart.goals === 'function' ? squadPart.goals() : [];
      for (let i = 0; i < mates.length; i++) {
        const m = mates[i];
        toolOf(i, m);
        // And what is on them: who hunts them, and how many awake zombies are within 2 m of the body.
        let near = 0;
        for (const z of ctx.zombies.list) if (z.alive && !z.dormant && Math.hypot(z.pos.x - m.x, z.pos.z - m.z) < 2) near += 1;
        const row = [+c.time.toFixed(1), +m.x.toFixed(2), +m.z.toFixed(2), +m.yaw.toFixed(2), m.hunters, near, m.doing];
        const goal = goals.find((g) => g.id === m.id);
        if (goal) row.push(+goal.x.toFixed(2), +goal.z.toFixed(2));
        T.squad[i].track.push(row);
      }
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
      T.frames.push([+C.snapshot().time.toFixed(2), +ctx.player.pos.x.toFixed(1), +ctx.player.pos.z.toFixed(1), T.calls, T.triangles, ctx.zombies.count, figuresDrawn()]);
      T.costs.push(window.__pump.cost);
    }
    T.calls = 0; T.triangles = 0; T.drawn = false;
  };
  const lights = {};
  ctx.scene.traverse((o) => { if (o.isLight) lights[o.type] = (lights[o.type] || 0) + 1; });
  // The director's two rules as this run has them (a page from before them has neither): a chapter may have
  // numbers of its own for the director, and the road says which hold (a page from before that has one table).
  const D = (C.part('road') && C.part('road').table) || ctx.config.campaign.director;
  const rules = {
    pass: typeof D.dread.pass === 'number' ? D.dread.pass : null,
    firstAfter: D.tide.firstAfter ? { metres: D.tide.firstAfter.metres, clock: D.tide.firstAfter.clock } : null,
  };
  // The numbers of the game that tuning moves, as this page runs them (null: the page has no
  // such number): a table of runs says them in its head, so that two tables are not mixed up.
  const CC = ctx.config.campaign;
  const num = (v) => (typeof v === 'number' ? v : null);
  // (The hold's as a run with the three has them: gateSize of src/campaign/pacing.js.)
  const squadGate = CC.events && CC.events.gate ? CC.events.gate.squad : null;
  const gate = squadGate && CC.specials && CC.specials.on && CC.specials.gate ? { ...squadGate, ...CC.specials.gate } : squadGate;
  const tuning = {
    size: num(CC.squad && CC.squad.size),
    damageMul: num(CC.squad && CC.squad.damageMul),
    tide: D.tide.squad ? { base: num(D.tide.squad.base), perProgress: num(D.tide.squad.perProgress), pulse: num(D.tide.squad.pulse), runners: num(D.tide.squad.runners), mercy: num(D.tide.squad.mercy) } : null,
    gate: gate ? { awake: gate.awake.slice(), refill: num(gate.refill), notice: num(gate.notice), runners: num(gate.runners) } : null,
    teammateDamageMul: num(CC.rules.teammateDamageMul),
    blowBack: num(CC.rules.lift && CC.rules.lift.blowBack),
    guard: num(CC.rules.lift && CC.rules.lift.guard),
    onMate: num(CC.squad && CC.squad.fight && CC.squad.fight.onMate),
    sleeperPatience: num(CC.bot && CC.bot.sleeperPatience),
  };
  return {
    rules, tuning,
    game: ctx.game, mode: G.snapshot().mode, level: ctx.world.level && ctx.world.level.id, length: ctx.world.level && ctx.world.level.length,
    build: C.snapshot().buildMs, world: ctx.world.stats, lights, sceneChildren: ctx.scene.children.length,
    pixelRatio: r.getPixelRatio(), quality: ctx.quality.name, waveShown: getComputedStyle(document.querySelector('#hud-wave')).display,
    scoreShown: getComputedStyle(document.querySelector('.scorebox')).display, hudGame: document.querySelector('#hud-root').dataset.game,
    botKind: C.botKind,
    // The companions' figures: what making them took when the run was entered (the chapter's build is `build`), and what three in view add to a frame.
    look: squadPart && squadPart.look ? { ms: squadPart.lookMs, ...(({ drawCalls, triangles, points }) => ({ drawCalls, triangles, points }))(squadPart.look.stats()) } : null,
  };
};

/**
 * The wave game's own events: none of them may be sent in a campaign run. 'weapon:unlock' is not
 * among them: a gun found on the road is unlocked with the guns' own call (design 6.4).
 */
export const WAVE_EVENTS = ['score:add', 'combo:end', 'pickup:spawn', 'pickup:collect', 'powerup:start', 'powerup:end',
  'wave:start', 'wave:clear', 'wave:countdown', 'boss:spawn', 'boss:telegraph', 'boss:slam', 'game:over'];

/** Runs in the page: what the run came to. Later stages add their parts here. */
const RESULT_PARTS = ([waveEvents, BUDGET]) => {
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
  const where = (f) => (f ? { time: f[0], x: f[1], z: f[2], zone: (C.chapter.level.zoneAt(f[1], f[2]) || {}).id || null, calls: f[3], triangles: f[4], alive: f[5], mates: f[6] || 0 } : null);
  // The frames by how many companions were drawn in them, each against the limit of the run.
  const mates = Math.max(0, (C.snapshot().squad || []).length - 1);
  const budget = { limits: BUDGET, by: {}, over: { calls: 0, triangles: 0 }, nearest: { calls: null, triangles: null } };
  for (const f of T.frames) {
    const n = f[6] || 0;
    const row = budget.by[n] || (budget.by[n] = { frames: 0, calls: null, triangles: null, limit: { calls: BUDGET.calls + BUDGET.callsEach * mates, triangles: BUDGET.triangles + BUDGET.trianglesEach * mates } });
    row.frames += 1;
    if (!row.calls || f[3] > row.calls[3]) row.calls = f;
    if (!row.triangles || f[4] > row.triangles[4]) row.triangles = f;
    if (f[3] > row.limit.calls) budget.over.calls += 1;
    if (f[4] > row.limit.triangles) budget.over.triangles += 1;
    // The frame that came nearest the limit (or went farthest over it).
    const spareCalls = row.limit.calls - f[3]; const spareTriangles = row.limit.triangles - f[4];
    if (!budget.nearest.calls || spareCalls < budget.nearest.calls.spare) budget.nearest.calls = { spare: spareCalls, frame: f };
    if (!budget.nearest.triangles || spareTriangles < budget.nearest.triangles.spare) budget.nearest.triangles = { spare: spareTriangles, frame: f };
  }
  for (const n of Object.keys(budget.by)) { budget.by[n].calls = where(budget.by[n].calls); budget.by[n].triangles = where(budget.by[n].triangles); }
  for (const k of ['calls', 'triangles']) if (budget.nearest[k]) budget.nearest[k] = { spare: budget.nearest[k].spare, ...where(budget.nearest[k].frame) };
  const sent = {};
  for (const name of waveEvents) if (T.names[name]) sent[name] = T.names[name];
  const s = G.snapshot();
  T.endThree();
  return {
    end: { ...C.snapshot(), mode: s.mode, screen: document.querySelector('#hud-root').dataset.screen, health: G.ctx.player.health },
    fields: { followings: stats.rebuilds, grids: stats.grids, meanMs: stats.rebuilds ? stats.ms / stats.rebuilds : 0, p95Ms: at(0.95), maxMs: stats.max, ms: stats.ms },
    squadStep: { steps: T.squadStep.steps, meanMs: T.squadStep.steps ? T.squadStep.ms / T.squadStep.steps : 0, maxMs: T.squadStep.max, top: T.squadStep.top },
    botStats: { ...C.botStats },
    worst: { calls: where(worstCalls), triangles: where(worstTriangles) },
    budget: T.frames.length ? budget : null,
    warmUp: where(warm),
    events: T.events, names: T.names,
    created: T.created,
    inView: T.created.filter((c) => c[6]).length, edgeInView: T.created.filter((c) => c[7]).length,
    inViewBy: T.seenBy,
    specials: T.threeRecords(),
    bus: C.part('bus') && C.part('bus').clock ? T.bus.records : null,
    hall: T.hall,
    hunted: Object.fromEntries((C.snapshot().squad || []).map((m) => [m.id, +m.hunted.toFixed(2)])),
    care: (G.ctx.survivors || []).length > 1 || Object.keys(T.care.mates).length > 0 ? T.care : null,
    doors: (G.ctx.survivors || []).length > 1 ? T.doors : null,
    squad: (() => {
      // What the game's own part counted of each companion, beside the tool's counts and the track.
      const part = C.part('squad');
      const tally = part && typeof part.tally === 'function' ? part.tally() : [];
      const round = (v) => (typeof v === 'number' ? +v.toFixed(3) : v);
      return T.squad.map((m) => {
        const t = tally.find((x) => x.id === m.id);
        if (!t) return m;
        const tool = m.tool ? Object.fromEntries(Object.entries(m.tool).map(([k, v]) => [k, round(v)])) : null;
        if (tool && m.tool.nearestAt) tool.nearestAt = m.tool.nearestAt;
        return {
          id: m.id, slot: m.slot,
          seconds: { slot: round(t.seconds.slot), sprint: round(t.seconds.sprint), placed: round(t.seconds.placed), fight: round(t.seconds.fight || 0) },
          guns: Number.isFinite(t.shots) ? { shots: t.shots, hits: t.hits, kills: t.kills, damage: round(t.damage), cone: t.cone, mate: t.mate || 0, held: t.held, spared: t.spared || 0, bursts: t.bursts, reloads: t.reloads } : null,
          placed: t.placed, why: t.why, farthest: round(t.farthest), shortened: t.shortened + (tool ? tool.collides : 0),
          lane: round(t.lane), walled: round(t.walled), close: round(t.close), crowd: round(t.crowd), nearest: round(t.nearest), off: round(t.off),
          poses: t.poses, briefest: round(t.briefest),
          tool, track: m.track,
        };
      });
    })(),
    placings: T.placings.map((p) => [p.time, p.id, p.x, p.z, p.sight, p.first === null || p.first < 0 ? null : p.first]),
    company: T.company,
    kills: T.kills, hurts: T.hurts, death: T.death, timeline: T.timeline,
    killsBy: T.kills.reduce((a, k) => { const by = k[3] || 'bullet'; a[by] = (a[by] || 0) + 1; return a; }, {}),
    squadAsleep: T.kills.filter((k) => k[3] === 'squad' && k[4]).length,
    struckOwn: T.struckOwn,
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

/**
 * Each survivor's share of the zombie-seconds of hunting, in per cent, by the survivor's id (a
 * run's `hunted`); null when nobody was hunted at all.
 */
export function huntedShares(hunted) {
  const ids = Object.keys(hunted || {});
  const all = ids.reduce((a, id) => a + hunted[id], 0);
  if (!(all > 0)) return null;
  return Object.fromEntries(ids.map((id) => [id, (hunted[id] / all) * 100]));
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
export async function runChapter({ root, seed = 1, page = 'desktop', preset = 'low', bot = 'shooter', max = 900, render = 6, ratio = 1.5, cpu = 1, chapter = 'c1', god = false, set = [], retries = 0, pixels = false, from = null, after = null } = {}) {
  if (!['shooter', 'idle', 'walk', 'thumbs', 'none'].includes(bot)) throw new Error(`unknown bot "${bot}": shooter, idle, thumbs or none`);
  if (bot === 'thumbs' && page !== 'touch') throw new Error(THUMBS_NEED_TOUCH);
  const sim = await openCampaignPage({ root, seed, page, preset, ratio, cpu });
  try {
    const wall0 = Date.now();
    let before = null;
    if (after) {
      await sim.page.evaluate(BEFORE, [after.chapter, bot, god]);
      await sim.pump(after.seconds * HZ);
      before = { ...after, ...(await sim.page.evaluate(BETWEEN, chapter)) };
      await sim.pump(HZ);
    }
    await sim.page.evaluate(`window.__collectBus = ${collectBus.toString()}`);
    const start = await sim.page.evaluate(START, [seed, chapter, bot, render, god, set, retries, !!pixels && render > 0, from]);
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
    const parts = await sim.page.evaluate(RESULT_PARTS, [WAVE_EVENTS, BUDGET]);
    // The records of the three become their block; one of them made in view counts as any other does.
    parts.specials = specialsOf(parts.specials);
    parts.bus = busOf(parts.bus);
    if (parts.specials) { parts.inView += parts.specials.inView; parts.edgeInView += parts.specials.made.filter((m) => m.edgeInView).length; }
    const res = {
      seed, page, preset, bot, chapter, ratio, cpu, render, god, set, pixels: !!pixels && render > 0, ...(before ? { before } : null),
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
  if (res.specials) {
    const p = res.specials; const when = (v) => (v === null || v === undefined ? '-' : v.toFixed(0));
    out.push(`  the three: ${p.made.length ? p.made.map((m) => `${m.id} made ${when(m.made)} s at (${m.x}, ${m.z}), met ${when(m.met)}, ${m.how === null ? 'there at the end' : `${m.how} ${when(m.end)}`}`).join('; ') : 'none made'}; ` +
      `Mole: ${p.mole.cracks} cracks, ${p.mole.holds.length} holds; gong: ${p.gong.strokes} strokes, ${p.gong.alarms.length} alarms; lamps out ${p.lamp.out.length}, zones lit again ${p.lamp.relit.length}`);
  }
  for (const t of res.bus ? res.bus.tries.filter((b) => b.began !== null) : []) {
    out.push(`  the bus, try ${t.try}: started ${t.began.toFixed(1)} s in, ${t.clock.toFixed(1)} s on the clock, health ${t.health.at}, driver ${t.driver.join(' then ')}; tries at ${t.tries.map((v) => v.toFixed(2)).join(', ')} s, door ${t.door === null ? 'never' : `${t.door.toFixed(2)} s (health ${t.health.door})`}, in ${t.aboardAt === null ? 'never' : `${t.aboardAt.toFixed(1)} s`}; ` +
      `${t.left ? `left with ${t.aboard.join(', ')}${t.behind.length ? `, without ${t.behind.join(', ')}` : ''}` : `lost (${t.ends ? t.ends.lost : 'not ended'}) at ${t.ends ? t.ends.t : '?'} s of it`}; falls ${t.falls.map((f) => `${f[2]} ${f[1].toFixed(0)} s`).join(', ') || 'none'}; most awake ${t.most}, harm ${t.harm}`);
  }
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
  const shares = huntedShares(res.hunted);
  if (shares && Object.keys(shares).length > 1) {
    out.push(`  hunted: ${Object.keys(shares).map((id) => `${id} ${shares[id].toFixed(1)} %`).join(', ')} of ${Object.values(res.hunted).reduce((a, b) => a + b, 0).toFixed(0)} zombie-seconds; ` +
      `created in a survivor's view (the middle or an edge): ${JSON.stringify(res.inViewBy || {})}`);
  }
  for (const m of (res.squad || []).filter((x) => x.seconds)) {
    out.push(`  ${m.id}: slot ${m.seconds.slot.toFixed(1)} s, sprint ${m.seconds.sprint.toFixed(1)} s, fight ${(m.seconds.fight || 0).toFixed(1)} s, lost ${m.seconds.placed.toFixed(1)} s; placed ${m.placed} ${JSON.stringify(m.why)}` +
      `${m.tool && m.tool.placedInView ? `, IN VIEW ${m.tool.placedInView}` : ''}${m.tool && m.tool.placedInSight ? `, IN THE PLAYER'S PICTURE ${m.tool.placedInSight}` : ''}; farthest ${m.farthest.toFixed(1)} m of path; shortened the player's step in ${m.shortened} frames; ` +
      `in the line of fire ${m.lane.toFixed(2)} s (the tool: ${m.tool ? m.tool.lane.toFixed(2) : '-'}); in a solid or beyond a shut door ${m.walled.toFixed(2)} s (the tool, in a solid: ${m.tool ? m.tool.solid.toFixed(2) : '-'}); ` +
      `nearer than it keeps: the player ${m.close.toFixed(2)} s (nearest ${m.nearest === null ? '-' : m.nearest.toFixed(2)} m), a companion ${m.crowd.toFixed(2)} s; ${m.off.toFixed(2)} m from its goal on average`);
    if (m.guns) {
      const g = m.guns;
      out.push(`    its gun: ${g.shots} rounds in ${g.bursts} shots or bursts, ${g.hits} struck an infected, ${g.kills} kills, ${g.damage.toFixed(0)} damage; ${g.reloads} magazines changed; ` +
        `rounds at, or striking, an infected that was the player's own ${g.cone} (the tool: ${m.tool ? m.tool.cone : '-'} of ${m.tool ? m.tool.rounds : '-'} rounds; by the body struck ${m.tool ? m.tool.own : '-'} of ${m.tool ? m.tool.hits : '-'} hits)${g.cone || (m.tool && (m.tool.cone || m.tool.own)) ? ' !' : ''}; ` +
        `in the player's aim at one that was at a companion, which is nobody's own ${g.mate || 0} (the tool: ${m.tool ? m.tool.mate || 0 : '-'}); ` +
        `held back for a survivor in the line ${g.held}, for one asleep or the player's own first on the line ${g.spared || 0}; fired past a survivor (the tool) ${m.tool ? m.tool.past : '-'}${m.tool && m.tool.past ? ' !' : ''}; at one asleep (the tool) ${m.tool ? m.tool.asleep : '-'}${m.tool && m.tool.asleep ? ' !' : ''}`);
    }
  }
  if (res.care) {
    const c = res.care; const h = c.human;
    out.push(`  among the survivors (all tries): the player down ${h.downs} times, ${h.downsWith} with a companion on their feet; lifted ${Object.values(h.lifted).reduce((a, b) => a + b, 0)} times ${JSON.stringify(h.lifted)}, ` +
      `seconds from going down to a lift's start ${JSON.stringify(h.waits)}, to standing by a lift ${JSON.stringify(h.stood)} (lifts of the player begun ${h.begun}, taken back by a blow ${h.eased || 0} times, broken ${h.broken})${h.unlifted ? `, died waiting ${h.unlifted}` : ''}; lifted a companion ${h.lifts} times, gave a box ${h.gave} times, was given ${h.boxesGot}; ` +
      `a door had a companion brought in ${c.brought} times; tries lost because ${JSON.stringify(c.lost)}` +
      (c.lifts ? `; every lift: begun ${c.lifts.begun}, taken back by a blow ${c.lifts.eased} times, broken ${c.lifts.broken}, finished ${c.lifts.done}` : ''));
    for (const id of Object.keys(c.mates)) {
      const m = c.mates[id];
      out.push(`    ${id}: down ${m.downs} (${m.secondsDown.toFixed(1)} s on the ground), dead ${m.deaths}, back ${m.back}; lifts given ${m.liftsGiven} (broken ${m.broken}, taken back by a blow ${m.eased || 0} times), taken ${m.liftsTaken}; boxes given ${m.boxesGiven}, used ${m.boxesUsed}, picked up ${m.boxesTaken}, got ${m.boxesGot}; ${m.blows} blows, ${m.harm.toFixed(0)} health`);
    }
  }
  if (res.doors) {
    const D = res.doors; const each = (part) => (part.seconds > 0 ? `${(60 * part.lane / part.seconds).toFixed(1)} s a minute` : '-');
    out.push(`  at the doors (all tries): ${Object.keys(D.waits).map((id) => `${id} refused for a companion ${D.waits[id].refused.toFixed(1)} s, somebody still behind ${D.waits[id].behind.toFixed(1)} s (longest ${D.waits[id].longest.toFixed(1)} s)`).join('; ')}; ` +
      `put beside the player ${D.brought.length}${D.brought.length ? ` ${JSON.stringify(D.brought)}` : ''}; companions in the line of fire ${each(D.hold)} of the gate's hold (${D.hold.seconds.toFixed(0)} s), ${each(D.road)} of the way outside it (${D.road.seconds.toFixed(0)} s); ` +
      `in the hold ${Object.keys(D.stands).map((id) => `${id} in the gateway ${D.stands[id].opening.toFixed(1)} s (standing ${D.stands[id].still.toFixed(1)}), by the control box ${D.stands[id].box.toFixed(1)} s`).join(', ')}`);
  }
  for (const [i, a] of (res.attempts || []).entries()) {
    if (!a.again || !a.again.squad) continue;
    out.push(`  try ${i + 2} began at ${a.again.reached}: you ${a.again.you ? `${a.again.you.health.toFixed(0)} health, ${a.again.you.downs} falls, ${a.again.you.boxes} boxes` : '-'}; ` +
      `${Object.keys(a.again.squad).map((id) => { const m = a.again.squad[id]; const k = (a.again.kept || []).find((x) => x.id === id); return `${id} ${m.health.toFixed(0)} health, ${m.downs} falls, ${m.boxes} boxes, ${m.mag} rounds${m.dead ? ', DEAD !' : ''}${m.down ? ', DOWN !' : ''}${k ? ` (stored ${k.dead ? 'dead' : k.health})` : ''}`; }).join('; ')}`);
  }
  if (res.killsBy && (res.squad || []).some((m) => m.guns)) {
    const all = res.kills.length;
    const friends = res.killsBy.squad || 0;
    out.push(`  kills by source: ${JSON.stringify(res.killsBy)}; the companions' share ${all > 0 ? `${((100 * friends) / all).toFixed(1)} %` : '-'} of ${all}; by a companion of one asleep ${res.squadAsleep || 0}${res.squadAsleep ? ' !' : ''}`);
  }
  const co = res.company;
  if (co && co.frames > 0) {
    const pc = (k, n) => (n > 0 ? `${((100 * k) / n).toFixed(1)} %` : '-');
    out.push(`  company (Quiet, the player walking forward, ${co.frames} frames, ${(co.frames / HZ).toFixed(1)} s): a lamp in the picture and not hidden in ${pc(co.seen, co.frames)} by the spawn picks' test (${co.seen}), ` +
      `${pc(co.ray, co.frames)} by a free line from the camera (${co.ray}); by companion ${Object.keys(co.by).map((id) => `${id} ${pc(co.by[id].seen, co.frames)} / ${pc(co.by[id].ray, co.frames)}`).join(', ')}; ` +
      `the first lamp found was on a chest in ${co.lamps.chest} frames, on a back in ${co.lamps.back}` +
      (co.picture && co.picture.frames > 0 ? `; in the ${co.picture.frames} drawn ones: a lamp's colour in the picture in ${pc(co.picture.lit, co.picture.frames)} (the free line: ${pc(co.picture.ray, co.picture.frames)}); lamps the line called free and the picture showed ${co.picture.rayLit}, called free and not shown ${co.picture.rayDark}, called hidden and shown ${co.picture.hidLit}` : ''));
  }
  if (res.start.look) out.push(`  the figures: made in ${res.start.look.ms.toFixed(1)} ms when the run was entered (cpu x${res.cpu}); ${res.start.look.drawCalls} draw calls and ${res.start.look.triangles} triangles when all are in view`);
  out.push(`  stuck: ${res.stuck.seconds.toFixed(1)} zombie-seconds by the tool ${JSON.stringify(res.stuck.byZone)}, ${(road.stuckSeconds || 0).toFixed(1)} by the game; picks ${JSON.stringify(road.picks)}`);
  out.push(`  build ${res.start.build.toFixed(1)} ms (cpu x${res.cpu}); fields: ${res.fields.followings} followings, mean ${res.fields.meanMs.toFixed(3)} ms, 95th ${res.fields.p95Ms.toFixed(3)} ms, worst ${res.fields.maxMs.toFixed(3)} ms; ` +
    `lights ${JSON.stringify(res.start.lights)}; pixel ratio ${res.start.pixelRatio}`);
  if (res.squadStep && res.squadStep.steps > 0) {
    out.push(`  a frame: the fields ${(res.fields.ms / res.squadStep.steps).toFixed(4)} ms, the squad's step ${res.squadStep.meanMs.toFixed(4)} ms (worst ${res.squadStep.maxMs.toFixed(2)} ms${res.squadStep.top && res.squadStep.top.length ? `; the dearest steps, ms at the run's second: ${res.squadStep.top.map((t) => `${t[0].toFixed(2)} at ${t[2].toFixed(2)} s`).join(', ')}` : ''}), means over ${res.squadStep.steps} steps on the real clock (cpu x${res.cpu})`);
  }
  if (w.calls) {
    out.push(`  ${res.frames.length} frames drawn; most draw calls ${w.calls.calls} at t=${w.calls.time} (${w.calls.x}, ${w.calls.z}) in ${w.calls.zone} with ${w.calls.alive} alive; ` +
      `most triangles ${w.triangles.triangles} at t=${w.triangles.time} (${w.triangles.x}, ${w.triangles.z}) in ${w.triangles.zone} with ${w.triangles.alive} alive`);
  }
  if (res.budget && Object.keys(res.budget.by).some((n) => n !== '0')) {
    const bg = res.budget;
    out.push(`  the frames by companions drawn: ${Object.keys(bg.by).sort().map((n) => `${n}: ${bg.by[n].frames} frames, most ${bg.by[n].calls.calls} draw calls of ${bg.by[n].limit.calls} and ${bg.by[n].triangles.triangles} triangles of ${bg.by[n].limit.triangles}`).join('; ')}; ` +
      `frames over their limit: ${bg.over.calls} by draw calls, ${bg.over.triangles} by triangles${bg.over.calls + bg.over.triangles > 0 ? ' !' : ''}; the least to spare ${bg.nearest.calls.spare} draw calls (${bg.nearest.calls.mates} drawn, ${bg.nearest.calls.alive} alive, ${bg.nearest.calls.zone}) and ${bg.nearest.triangles.spare} triangles (${bg.nearest.triangles.mates} drawn, ${bg.nearest.triangles.alive} alive, ${bg.nearest.triangles.zone})`);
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
    retries: Math.max(0, Math.floor(Number(arg('retries', 0)) || 0)), pixels: process.argv.includes('--pixels'),
    after: parseAfter(arg('after', '')),
  };
  const out = arg('out', '');
  const from = arg('from', '');
  if (from) {
    options.from = JSON.parse(fs.readFileSync(from, 'utf8')).hall;
    if (!options.from) { console.error(`${from} holds no run that came into the waiting hall of a chapter that goes on to the bus`); process.exit(2); }
  }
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
