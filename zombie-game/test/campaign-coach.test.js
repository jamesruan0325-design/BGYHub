// The coach lines of a campaign run (src/campaign/coach.js; owner's decision B-21): the rule of
// each of the seven occasions of a run of one (the three of a run with companions are in
// test/campaign-coach-squad.test.js), the turn-taking of the lines (among themselves, and with what else
// the screen tells), and, with the real player, guns, horde and parts in Node against a stand-in
// for window.localStorage, a scripted first run that is told each line exactly once, a second run
// on the same storage that is told none, a save without the list that is told them again, and a
// save of the preview, which named one line otherwise.
// Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CONFIG } from '../src/config.js';
import { createEvents } from '../src/events.js';
import { createGames } from '../src/games.js';
import { createZombies } from '../src/zombies.js';
import { createPlayer } from '../src/player.js';
import { mulberry32 } from '../src/mathutil.js';
import { STRINGS } from '../src/lang/campaign.js';

// The arena's kit, the drums and the view-models paint textures on a canvas: in Node one that takes every call.
const paint = new Proxy({}, { get: (o, k) => (k in o ? o[k] : () => paint), set: (o, k, v) => { o[k] = v; return true; } });
if (typeof globalThis.document === 'undefined') {
  globalThis.document = { createElement: () => ({ width: 0, height: 0, style: {}, getContext: () => paint }) };
}
const { createWeapons } = await import('../src/weapons.js');
const { createCampaign } = await import('../src/campaign/index.js');
const {
  COACH_LINES, FILM_COACH, SQUAD_LINES, COACH_WAS, taughtAs, inView, thingNear, checkpointSaved, boxTaken, capSeconds, sleeperShown, roadCalm, gateBoxInView, noticeHeard,
  speakerPointed, fightNear, createCoachTurns,
} = await import('../src/campaign/coach.js');

const STEP = 1 / 60;
/**
 * A scene of one survivor: runs `scene` with the squad's size at 1 (it is read when a run is
 * entered), whatever the game ships, and puts the number back. The rules of a squad of four
 * that walks are in test/campaign-squad.test.js.
 */
function alone(scene) {
  const S = CONFIG.campaign.squad;
  const size = S.size;
  S.size = 1;
  try { return scene(); } finally { S.size = size; }
}

const C = CONFIG.campaign.coach;
const KEY = 'zombie-night:campaign';
const BEST = '{"score":4936,"wave":7}';
const MATERIALS = ['concrete', 'metal', 'wood', 'paint', 'matte', 'glow', 'signGlow', 'signLit', 'signFlicker'];
const HALF = 0.9;               // radians to either side: a view for the rules' own tests
const NORTH = 0;                // the yaw of a player who looks along -z, the way the chapter runs
const ALL = ['take', 'box', 'cap', 'sleeper', 'saved', 'gate', 'speaker'];
// The health a retry begins with at the least is a rule of the road (CONFIG.campaign.rules.resumeHealth); the
// line about it reads it as the checkpoint part's stored() gives it (`floor`).
const FLOOR = CONFIG.campaign.rules.resumeHealth;

function storageStandIn(initial = {}) {
  const data = new Map(Object.entries(initial));
  const touched = new Set();
  let refuse = false;
  return {
    data, touched,
    set refuse(v) { refuse = v; },
    getItem(k) { touched.add(k); return data.has(k) ? data.get(k) : null; },
    setItem(k, v) { touched.add(k); if (refuse) throw new Error('storage is full'); data.set(k, String(v)); },
    removeItem(k) { touched.add(k); data.delete(k); },
  };
}
const stored = (storage) => (storage.data.has(KEY) ? JSON.parse(storage.data.get(KEY)) : null);
/** A storage whose save was taught every line but `open`: a test of those is not told the others on its way. */
const taughtBut = (...open) => storageStandIn({ [KEY]: JSON.stringify({ v: 1, chapters: {}, checkpoint: null, taught: COACH_LINES.filter((id) => !open.includes(id)) }) });

/** A page without a page, as test/campaign-rules.test.js makes one: the real player, guns, horde and parts. */
function stage(options = {}) {
  const storage = options.storage || storageStandIn();
  globalThis.window = { localStorage: storage };
  const materials = {};
  for (const name of MATERIALS) materials[name] = new THREE.MeshBasicMaterial();
  const shared = { materials, lampCount: 6, moon: new THREE.DirectionalLight(), setLamp() {} };
  const arenaWorld = {
    shared, colliders: [], barrelSpots: [], bounds: { minX: -45, maxX: 45, minZ: -45, maxZ: 45 }, playerStart: { x: 0, z: 0, yaw: 0 },
    setVisible() {}, raycast: () => null,
  };
  const events = createEvents();
  const heard = [];
  const emit = events.emit;
  events.emit = (name, payload) => { if (name.startsWith('campaign:')) heard.push({ name, e: payload }); return emit.call(events, name, payload); };
  const rand = mulberry32(options.seed || 1);
  const input = { state: {
    moveX: 0, moveY: 0, lookX: 0, lookY: 0, fire: false, ads: false, sprint: false, use: false, heal: false, jumpPressed: false,
    reloadPressed: false, grenadePressed: false, switchTo: null, switchDelta: 0,
  } };
  const ctx = {
    config: CONFIG, events, scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(75, 16 / 9, 0.05, 300),
    quality: CONFIG.quality.low,
    state: { mode: 'playing' }, debug: { god: true },
    rng: () => rand(),
    world: arenaWorld, nav: { name: 'arena nav' },
    barrels: { name: 'arena barrels', setActive() {}, overlaps: () => false, raycast: () => null, damage() {} },
    pickups: { damageMultiplier: 1, infiniteAmmo: false },
    explode: () => {}, input,
  };
  ctx.arena = { world: arenaWorld, nav: ctx.nav, barrels: ctx.barrels };
  const player = createPlayer(ctx);
  ctx.player = player;
  ctx.zombies = createZombies(ctx);
  const weapons = createWeapons(ctx);
  ctx.weapons = weapons;
  ctx.renderer = { capabilities: { getMaxAnisotropy: () => 1 } };
  ctx.endRun = () => { ctx.state.mode = 'chapterend'; };
  const games = createGames(ctx);
  const campaign = games.register(createCampaign(ctx));
  const start = (payload = {}) => {
    ctx.state.mode = 'playing';
    games.enter('campaign');
    ctx.zombies.reset(); player.reset(); weapons.reset();
    campaign.enter(payload);
  };
  const step = (dt = STEP) => {
    if (ctx.state.mode !== 'playing') return;
    player.update(dt); weapons.update(dt); campaign.step(dt); ctx.zombies.update(dt);
    if (ctx.barrels.update) ctx.barrels.update(dt);
  };
  const run = (seconds) => { for (let i = 0, n = Math.round(seconds / STEP); i < n; i++) step(); };
  const put = (x, z, yaw = NORTH) => { player.pos.set(x, 0, z); player.vel.set(0, 0, 0); player.yaw = yaw; };
  const told = () => heard.filter((h) => h.name === 'campaign:coach').map((h) => h.e.id);
  const coach = () => campaign.snapshot().coach;
  // The screen, as far as the coach asks it: is something else being told (src/hud.js telling())?
  const screen = { busy: false };
  ctx.hud = { telling: () => screen.busy };
  return { ctx, events, heard, player, campaign, part: (name) => campaign.part(name), start, step, run, put, told, coach, storage, screen };
}

// ---- the rule of each occasion -------------------------------------------------------------------------

test('coach: a place is in view within its metres, inside the view\'s angle and with no wall between', () => {
  const eye = { x: 0, z: 0, yaw: NORTH };
  assert.equal(inView(eye, 0, -10, 25, HALF), true, 'straight ahead');
  assert.equal(inView(eye, 0, -25.1, 25, HALF), false, 'too far');
  assert.equal(inView(eye, 0, 10, 25, HALF), false, 'behind');
  assert.equal(inView(eye, -10 * Math.sin(HALF - 0.01), -10 * Math.cos(HALF - 0.01), 25, HALF), true, 'just inside the edge');
  assert.equal(inView(eye, -10 * Math.sin(HALF + 0.01), -10 * Math.cos(HALF + 0.01), 25, HALF), false, 'just outside it');
  assert.equal(inView({ x: 0, z: 0, yaw: Math.PI / 2 }, -10, 0, 25, HALF), true, 'a quarter turn to the left looks along -x');
  assert.equal(inView(eye, 0, -10, 25, HALF, () => false), false, 'a wall between');
  const asked = [];
  assert.equal(inView(eye, 3, -10, 25, HALF, (ax, az, bx, bz) => { asked.push([ax, az, bx, bz]); return true; }), true);
  assert.deepEqual(asked, [[3, -10, 0, 0]], 'the sight test is asked for the body at the place, from the eye');
});

test('coach, take: a thing that lies within 6 m with no wall between is the occasion, whichever way the player looks', () => {
  const eye = { x: 0, z: 0, yaw: NORTH };
  assert.equal(C.take, 6);
  assert.equal(thingNear(eye, [{ x: 0, z: -5.9 }], C.take), true);
  assert.equal(thingNear(eye, [{ x: 0, z: -6.1 }], C.take), false, 'more than 6 m');
  assert.equal(thingNear(eye, [{ x: 0, z: 3 }], C.take), true, 'behind the player: the sentence is a rule, not a pointer');
  assert.equal(thingNear(eye, [{ x: 0, z: -3 }], C.take, () => false), false, 'behind a wall');
  assert.equal(thingNear(eye, [{ x: 0, z: 30 }, { x: 1, z: -2 }], C.take), true, 'any one of them');
  assert.equal(thingNear(eye, [], C.take), false);
  const asked = [];
  thingNear(eye, [{ x: 2, z: -3 }], C.take, (ax, az, bx, bz) => { asked.push([ax, az, bx, bz]); return true; });
  assert.deepEqual(asked, [[2, -3, 0, 0]], 'the sight test is asked for the thing, from the eye');
});

test('coach, take: where a run begins the first room\'s things are the occasion at once, looking at the shutter or away from it', () => {
  for (const yaw of [NORTH, Math.PI, Math.PI / 2]) {
    const s = stage();
    s.start();
    s.player.yaw = yaw;
    s.step();
    assert.equal(s.coach().line, 'take', `looking along ${yaw.toFixed(2)}`);
  }
});

test('coach, take: taken before it was told, the line is learned by doing: never said, and kept as taught', () => {
  const storage = storageStandIn();
  const s = stage({ storage });
  s.start();
  // The screen tells something else (the first-run hint), and the player walks into the table's box meanwhile.
  s.screen.busy = true;
  const box = s.part('items').lying.find((t) => t.kind === 'box' && t.zone === 'shelterA');
  s.run(1);
  assert.deepEqual([s.coach().line, s.coach().waiting], [null, ['take']], 'its occasion is there and it waits for the hint');
  s.put(box.x, box.z + 0.5);
  s.step();
  assert.equal(s.part('survivor').boxes, 1, 'the box is taken');
  assert.deepEqual([s.coach().waiting, s.coach().taught], [['box'], ['take']], 'the line about taking waits no more; the one about the box does');
  assert.deepEqual(stored(storage).taught, ['take'], 'the save keeps it as taught');
  s.screen.busy = false;
  s.run(C.show + C.gap + C.show + 1);
  assert.deepEqual(s.told(), ['box'], 'the screen is free: the box\'s line is said, the one about taking never');
  // The next thing on the road, minutes later, and a later run on the same save: still not said.
  const next = s.part('items').lying.find((t) => t.zone !== 'shelterA');
  assert.ok(next, 'something lies farther on');
  s.put(next.x, next.z + 3);
  s.run(C.show + C.gap + 1);
  // (The Lamp-Snuffer walks this road in some runs, and has a line of its own: test/campaign-three.test.js.)
  assert.deepEqual(s.told().filter((id) => id !== 'lamps'), ['box']);
  const again = stage({ storage });
  again.start();
  again.run(C.show + 1);
  assert.deepEqual(again.told(), [], 'a new page with the same save');
});

test('coach, take: taken while the line is up, nothing changes: it was said, once', () => {
  const s = stage();
  s.start();
  s.step();
  assert.equal(s.coach().line, 'take');
  const box = s.part('items').lying.find((t) => t.kind === 'box' && t.zone === 'shelterA');
  s.put(box.x, box.z + 0.5);
  s.run(1);
  assert.deepEqual([s.coach().line, s.told(), s.coach().taught], ['take', ['take'], ['take']]);
});

test('coach, box: a medicine box that was taken is the occasion; ammunition, a grenade or a gun is not', () => {
  assert.equal(boxTaken({ id: 'a', kind: 'box' }), true);
  for (const kind of ['ammo', 'grenade', 'gun']) assert.equal(boxTaken({ id: 'a', kind }), false, kind);
  assert.equal(boxTaken(null), false);
});

test('coach, cap: health that stands at the cap counts seconds; coming back, struck, healed past it or down, it counts none', () => {
  const at = { health: 25, regenCap: 25, maxHealth: 100, down: false, alive: true };
  let held = 0;
  for (let i = 0; i < 180; i++) held = capSeconds(held, STEP, at);
  assert.ok(Math.abs(held - 3) < 1e-9 && held >= C.cap - 1e-9, `3 s at the cap: ${held}`);
  assert.equal(C.cap, 3);
  assert.equal(capSeconds(held, STEP, { ...at, health: 24.2 }), 0, 'still coming back');
  assert.equal(capSeconds(held, STEP, { ...at, health: 85 }), 0, 'healed past the cap');
  assert.equal(capSeconds(held, STEP, { ...at, down: true, health: 25 }), 0, 'on the ground');
  assert.equal(capSeconds(held, STEP, { ...at, alive: false }), 0, 'dead');
  assert.equal(capSeconds(held, STEP, { health: 100, regenCap: 100, maxHealth: 100, down: false, alive: true }), 0, 'a cap that is no cap (full health) teaches nothing');
});

test('coach, sleeper: a sleeper within 12 m in the middle half of the view, both ways, is the occasion; awake, dead, behind, too far or at the view\'s edge it is not', () => {
  // The game's own view: 75 degrees from top to bottom on a screen of 16 to 9.
  const tanY = Math.tan(CONFIG.player.fov * Math.PI / 360);
  const VIEW = { tanX: tanY * 16 / 9, tanY };
  const eye = { x: 0, y: CONFIG.player.eyeHeight, z: 0, yaw: NORTH, pitch: 0 };
  const z = (over) => ({ alive: true, dormant: true, height: 1.8, pos: { x: 0, z: -10 }, ...over });
  const shown = (list, e = eye, sees) => sleeperShown(e, list, C.sleeper, C.sleeperShare, VIEW, sees);
  assert.deepEqual([C.sleeper, C.sleeperShare, C.sleeperCalm], [12, 0.5, 15], 'the owner\'s numbers (decision E-8)');
  assert.equal(shown([z()]), 10, 'straight ahead: how far it stands');
  assert.equal(shown([z({ dormant: false })]), -1, 'awake');
  assert.equal(shown([z({ alive: false })]), -1, 'dead');
  assert.equal(shown([z({ pos: { x: 0, z: 10 } })]), -1, 'behind');
  assert.equal(shown([z({ pos: { x: 0, z: -12.1 } })]), -1, 'too far');
  assert.ok(Math.abs(shown([z({ pos: { x: 0, z: -11.9 } })]) - 11.9) < 1e-9, 'just near enough');
  // The middle half from side to side: half of half the view's width, as the screen shows it (8 m ahead).
  const edge = 8 * VIEW.tanX * 0.5;
  assert.ok(shown([z({ pos: { x: edge - 0.05, z: -8 } })]) > 0, 'just inside the middle half, to the right');
  assert.equal(shown([z({ pos: { x: edge + 0.05, z: -8 } })]), -1, 'just outside it: on the screen, and not where the eye rests');
  assert.equal(shown([z({ pos: { x: -edge - 0.05, z: -8 } })]), -1, 'and to the left');
  assert.ok(Math.hypot(edge + 0.05, 8) < C.sleeper && Math.atan2(edge + 0.05, 8) < Math.atan(VIEW.tanX), 'that place is near enough and still inside the view');
  // ... and from top to bottom: a player who looks at the sky, or at their feet, is not shown the figure.
  const middle = Math.atan(VIEW.tanY * 0.5);
  const below = Math.atan2(CONFIG.player.eyeHeight - 0.9, 10);       // the middle of its body lies this far under the level
  assert.ok(shown([z()], { ...eye, pitch: middle - below - 0.02 }) > 0, 'looking up as far as the middle half goes');
  assert.equal(shown([z()], { ...eye, pitch: middle - below + 0.02 }), -1, 'looking higher');
  assert.equal(shown([z()], { ...eye, pitch: -middle - below - 0.02 }), -1, 'looking at the ground before it');
  // A quarter turn to the left looks along -x.
  assert.equal(shown([z({ pos: { x: -8, z: 0 } })], { ...eye, yaw: Math.PI / 2 }), 8);
  // A wall between; and of several, the nearest that is shown is the one the sentence is said of.
  assert.equal(shown([z()], eye, () => false), -1, 'behind a wall');
  const asked = [];
  assert.equal(shown([z({ pos: { x: 1, z: -7 } })], eye, (ax, az, bx, bz) => { asked.push([ax, az, bx, bz]); return true; }), Math.hypot(1, 7));
  assert.deepEqual(asked, [[1, -7, 0, 0]], 'the sight test is asked from the sleeper to the eye');
  assert.equal(shown([z({ pos: { x: 0, z: -11 } }), z({ pos: { x: 0, z: -6 } }), z({ dormant: false, pos: { x: 0, z: -3 } })]), 6, 'the nearest sleeper');
  assert.equal(shown([z({ pos: { x: 6 * VIEW.tanX * 0.5 + 0.1, z: -6 } }), z({ pos: { x: 0, z: -11 } })]), 11, 'a nearer one at the edge does not count');
  assert.equal(shown([]), -1);
});

test('coach, gate: the control box in view within 20 m is the occasion while nobody has started the gate', () => {
  const eye = { x: 2, z: -215, yaw: NORTH };
  const at = [5.5, -230.5];
  assert.equal(C.gateBox, 20);
  assert.equal(gateBoxInView(eye, 'idle', at, C.gateBox, HALF), true);
  assert.equal(gateBoxInView(eye, 'running', at, C.gateBox, HALF), false, 'the gate runs');
  assert.equal(gateBoxInView(eye, 'over', at, C.gateBox, HALF), false, 'the gate is open');
  assert.equal(gateBoxInView({ ...eye, z: -205 }, 'idle', at, C.gateBox, HALF), false, 'more than 20 m away');
  assert.equal(gateBoxInView({ ...eye, yaw: Math.PI }, 'idle', at, C.gateBox, HALF), false, 'looking back down the street');
  assert.equal(gateBoxInView(eye, 'idle', at, C.gateBox, HALF, () => false), false, 'behind a wall');
});

test('coach, speaker: a notice is the occasion while the loudspeaker can still be shot out', () => {
  assert.equal(noticeHeard(true, true), true);
  assert.equal(noticeHeard(false, true), false, 'no notice');
  assert.equal(noticeHeard(true, false), false, 'the loudspeaker is out');
  assert.equal(noticeHeard(true, undefined), false, 'no loudspeaker');
});

test('coach, speaker: the line is true only while the screen points at the loudspeaker: the hold runs, it lives, it is within 70 m', () => {
  const within = CONFIG.campaign.hud.bracketWithin;
  assert.equal(within, 70);
  assert.equal(speakerPointed(true, true, 16, within), true);
  assert.equal(speakerPointed(true, true, 70, within), true);
  assert.equal(speakerPointed(true, true, 70.1, within), false, 'too far for the bracket and its arrow');
  assert.equal(speakerPointed(false, true, 16, within), false, 'no hold: nothing points at it');
  assert.equal(speakerPointed(true, false, 16, within), false, 'shot out');
  assert.equal(speakerPointed(undefined, true, 16, within), false);
});

test('coach: a save of the preview that was taught "box-at-gate" has been taught "gate"; every other line goes by its own id', () => {
  assert.deepEqual(COACH_WAS, { gate: 'box-at-gate' });
  const has = (list) => (id) => list.includes(id);
  assert.equal(taughtAs(has(['box-at-gate']), 'gate'), true, 'the old id counts');
  assert.equal(taughtAs(has(['gate']), 'gate'), true);
  assert.equal(taughtAs(has(['box', 'speaker']), 'gate'), false);
  for (const id of ALL) if (id !== 'gate') assert.equal(taughtAs(has(['box-at-gate']), id), false, id);
  for (const id of ALL) assert.equal(taughtAs(has([id]), id), true, id);
});

test('coach: a fight is on at arm\'s length when an infected that is awake stands within 4 m', () => {
  const z = (over) => ({ alive: true, dormant: false, pos: { x: 0, z: -3 }, ...over });
  assert.equal(C.fight, 4);
  assert.equal(fightNear(0, 0, [z()], C.fight), true);
  assert.equal(fightNear(0, 0, [z({ pos: { x: 0, z: -4.1 } })], C.fight), false);
  assert.equal(fightNear(0, 0, [z({ dormant: true })], C.fight), false, 'a sleeper is no fight');
  assert.equal(fightNear(0, 0, [z({ alive: false })], C.fight), false);
});

// ---- whose turn it is ----------------------------------------------------------------------------------

/** The turn-taking alone, with a list of what was taught. */
function turnsOf(taught = []) {
  const list = taught.slice();
  const turns = createCoachTurns(C, (id) => list.includes(id), (id) => list.push(id));
  const none = {};
  /** `seconds` of steps with the same occasions; returns the ids that came up, in order. */
  const run = (seconds, there = none, free = true, still = () => true, covered = false) => {
    const up = [];
    for (let i = 0, n = Math.round(seconds / STEP); i < n; i++) { const id = turns.step(STEP, there, free, still, covered); if (id) up.push(id); }
    return up;
  };
  return { turns, list, run };
}

test('coach: a line comes up at its occasion, stays 6 s and is taught; its occasion again brings nothing', () => {
  const { turns, list, run } = turnsOf();
  assert.deepEqual(run(1), [], 'no occasion, no line');
  assert.deepEqual(run(STEP, { box: true }), ['box']);
  assert.deepEqual([turns.up, list], ['box', ['box']]);
  assert.equal(C.show, 6);
  run(C.show - 0.1);
  assert.equal(turns.up, 'box');
  run(0.2);
  assert.equal(turns.up, null);
  assert.deepEqual(run(30, { box: true }), [], 'once');
  assert.deepEqual(turns.told, ['box']);
});

test('coach: one line at a time: a second waits while the first is up, and comes after a gap', () => {
  const { turns, run } = turnsOf();
  assert.deepEqual(run(STEP, { box: true, speaker: true }), ['box'], 'the first in the list\'s order');
  assert.deepEqual(turns.waiting, ['speaker']);
  assert.deepEqual(run(C.show - 0.1), [], 'the second waits while the first is up');
  assert.deepEqual(run(C.gap - 0.3), [], 'nor in the 4 s after it');
  const up = run(0.6);
  assert.deepEqual(up, ['speaker'], 'and comes when the first has gone and 4 s have passed');
  assert.equal(C.gap, 4);
});

test('coach: while the screen tells something else no line comes up, and the clock of one that is up stands still', () => {
  const { turns, run } = turnsOf();
  // A toast is up when the occasion comes: the line waits for it, and comes with its full time.
  assert.deepEqual(run(2.8, { box: true }, false, () => true, true), []);
  assert.deepEqual(turns.waiting, ['box']);
  assert.deepEqual(run(STEP, {}, true), ['box']);
  // A toast comes while the line is up: the line's seconds are not spent under it.
  run(2);
  const left = turns.left;
  assert.ok(Math.abs(left - (C.show - 2)) < 1e-6, `${left} s left after 2 s`);
  run(5, {}, false, () => true, true);
  assert.deepEqual([turns.up, Math.abs(turns.left - left) < 1e-9], ['box', true], '5 s covered: still up, with what it had left');
  run(left - 0.1);
  assert.equal(turns.up, 'box');
  run(0.2);
  assert.equal(turns.up, null, 'uncovered, it ends when its own 6 s have been seen');
});

test('coach: no line comes up in a fight or on the ground; it comes when that is over', () => {
  const { turns, run } = turnsOf();
  assert.deepEqual(run(5, { cap: true }, false), []);
  assert.deepEqual(turns.waiting, ['cap']);
  assert.deepEqual(run(STEP, {}, true), ['cap'], 'the occasion was there a moment ago: the line is said now');
});

test('coach: a line that has waited 20 s since its occasion was last there is dropped, untold, and has its occasion again', () => {
  const { turns, list, run } = turnsOf();
  assert.equal(C.drop, 20);
  run(STEP, { sleeper: true }, false);
  assert.deepEqual(run(C.drop - 0.5, {}, false), []);
  assert.deepEqual(turns.waiting, ['sleeper'], 'still waiting just before');
  run(1, {}, false);
  assert.deepEqual([turns.waiting, turns.dropped, list], [[], ['sleeper'], []]);
  assert.deepEqual(run(1, {}, true), [], 'dropped: nothing is said late');
  assert.deepEqual(run(STEP, { sleeper: true }, true), ['sleeper'], 'the next occasion is its first told one');
  // While the occasion lasts the count does not run.
  const b = turnsOf();
  b.run(60, { sleeper: true }, false);
  assert.deepEqual([b.turns.waiting, b.turns.dropped], [['sleeper'], []]);
});

test('coach: a line that is no longer true is not said; it waits on, and another that is true goes first', () => {
  const { turns, run } = turnsOf();
  run(STEP, { box: true, cap: true }, true, (id) => id !== 'box');
  assert.equal(turns.up, 'cap', 'the box was used up: its line waits, the next is said');
  assert.deepEqual(turns.waiting, ['box']);
  assert.deepEqual(run(C.show + C.gap + 1, {}, true, (id) => id !== 'box'), []);
  assert.deepEqual(run(STEP, {}, true, () => true), ['box'], 'true again within its 20 s');
});

test('coach: a line the save has as taught is never said, whatever happens', () => {
  const { turns, run } = turnsOf(COACH_LINES);
  const all = Object.fromEntries(COACH_LINES.map((id) => [id, true]));
  assert.deepEqual(run(40, all), []);
  assert.deepEqual([turns.waiting, turns.told], [[], []]);
  // The seven of a run of one in their order, before them the four of a run with companions, after them the bus's and the film's.
  assert.deepEqual(COACH_LINES.filter((id) => !SQUAD_LINES.includes(id)), [...ALL, 'bus', ...FILM_COACH]);
  assert.deepEqual(COACH_LINES, [...SQUAD_LINES, ...ALL, 'bus', ...FILM_COACH]);
});

// ---- a scripted run ------------------------------------------------------------------------------------

/**
 * Brings each of the seven occasions about in a run, in turn, with time for each line to be read:
 * a medicine box seen from 4 m in the first shelter, then taken; health at the cap; a sleeper stood
 * in front of the player; the first checkpoint beyond the start stored; the control box in view
 * from the street before the gate; and, the gate started, a notice of the loudspeaker.
 */
function sevenOccasions(s) {
  const level = s.campaign.chapter.level;
  const wait = C.show + C.gap + 0.5;
  // A medicine box lies in the first shelter: seen from 4 m, and then walked into.
  const box = s.part('items').lying.find((t) => t.kind === 'box' && t.zone === 'shelterA');
  assert.ok(box, 'a medicine box lies in the first shelter');
  s.put(box.x, box.z + 4);
  s.run(wait);
  s.put(box.x, box.z + 0.5);
  s.run(wait);
  // Struck down to 10: health comes back to 25 and stands there. (Where nothing lies in view.)
  s.put(0, 13, Math.PI);
  s.ctx.debug.god = false;
  s.player.damage(s.player.health - 10, null, 'acid');
  s.ctx.debug.god = true;
  s.run(CONFIG.player.regenDelay + 15 / CONFIG.player.regenRate + C.cap + wait);
  // A sleeper, 8 m ahead in the shop's own room.
  const sleeper = s.ctx.zombies.spawn('walker', 0, 9, null, { rise: false, dormant: true });
  assert.ok(sleeper && sleeper.dormant);
  s.put(0, 15.5);
  s.run(wait);
  s.ctx.zombies.reset();
  // The first checkpoint beyond the start is stored.
  const market = level.checkpoints.find((cp) => cp.id !== 'start');
  s.put(0, 13, Math.PI);
  s.events.emit('campaign:checkpoint', { id: market.id, zh: market.zh, en: market.en, time: 80, how: 'passed', stored: true });
  s.run(wait);
  // The street before the gate: the control box stands ahead and to the right.
  const gate = level.events.find((e) => e.kind === 'gate');
  s.put(gate.at[0] - 3.5, gate.at[1] + 15);
  s.run(wait);
  // The gate is started, and the loudspeaker plays a notice.
  if (s.part('gate').snapshot().state === 'idle') assert.equal(s.part('gate').start(), true, 'the gate starts');
  s.events.emit('campaign:notice', { id: 'gate', n: 1, runners: 0, elapsed: 15 });
  s.run(0.5);
  s.ctx.zombies.reset();
  s.run(wait);
  s.ctx.zombies.reset();
}

test('coach: a scripted first run is told each of the seven lines exactly once, in the order of its occasions; the save keeps the list', () => alone(() => {
  const storage = storageStandIn({ 'zombie-night:best': BEST });
  const s = stage({ storage });
  s.start();
  assert.deepEqual(s.coach(), { line: null, args: null, left: 0, lane: false, urgent: false, waiting: [], told: [], dropped: [], taught: [] });
  // Each line is up when its occasion has come, and names what its sentence is filled with.
  const level = s.campaign.chapter.level;
  const box = s.part('items').lying.find((t) => t.kind === 'box' && t.zone === 'shelterA');
  s.put(box.x, box.z + 4);
  s.run(0.2);
  assert.deepEqual([s.coach().line, s.coach().args, s.part('survivor').boxes], ['take', {}, 0], 'the box is seen, not yet taken');
  assert.ok(s.coach().left > C.show - 0.3);
  assert.deepEqual(stored(storage).taught, ['take'], 'taught when it comes up, not when it has gone');
  s.start();
  assert.deepEqual([s.coach().line, s.coach().taught], [null, ['take']], 'a new start: no line is up, and what was taught stays taught');
  sevenOccasions(s);
  assert.deepEqual(s.told(), ALL);
  const hold = level.events.find((e) => e.kind === 'gate').seconds;
  assert.deepEqual(s.heard.filter((h) => h.name === 'campaign:coach').map((h) => h.e.args),
    [{}, {}, { n: 25 }, {}, { n: FLOOR }, { n: hold }, { n: CONFIG.campaign.events.gate.speaker.saves }]);
  assert.equal(hold, 60, 'the sentence says 60 s: the gate\'s own seconds');
  assert.equal(CONFIG.campaign.events.gate.speaker.saves, 15, 'and 15 s less: what shooting the loudspeaker out saves');
  assert.deepEqual(stored(storage).taught, ALL);
  assert.deepEqual(s.coach().taught, ALL, 'a run of one is told the seven, and none of a squad\'s');
  assert.deepEqual(s.coach().dropped, []);
  assert.deepEqual([...storage.touched].sort(), [KEY], 'the campaign\'s key and no other');
  assert.equal(storage.data.get('zombie-night:best'), BEST);

  // A second run on the same page, and one on a new page with the same storage: nothing is said.
  s.start();
  sevenOccasions(s);
  assert.deepEqual(s.told().length, 7, 'the same page again: no line twice');
  const t = stage({ storage });
  t.start();
  assert.deepEqual(t.coach().taught, ALL);
  sevenOccasions(t);
  assert.deepEqual(t.told(), []);

  // A save without the list is told them again: one that lost it, and one that never had it.
  const save = stored(storage);
  delete save.taught;
  storage.data.set(KEY, JSON.stringify(save));
  const u = stage({ storage });
  u.start();
  sevenOccasions(u);
  assert.deepEqual(u.told(), ALL);
  const fresh = stage({ storage: storageStandIn() });
  fresh.start();
  sevenOccasions(fresh);
  assert.deepEqual(fresh.told(), ALL);
}));

test('coach: a save the preview wrote, with its five lines taught, is told the two new ones and not the gate\'s again', () => alone(() => {
  const preview = { v: 1, chapters: {}, checkpoint: null, taught: ['box', 'cap', 'sleeper', 'box-at-gate', 'speaker'] };
  const storage = storageStandIn({ [KEY]: JSON.stringify(preview) });
  const s = stage({ storage });
  s.start();
  assert.deepEqual(s.coach().taught, ['box', 'cap', 'sleeper', 'gate', 'speaker'], 'the old id is the gate\'s line');
  sevenOccasions(s);
  assert.deepEqual(s.told(), ['take', 'saved']);
  assert.deepEqual(stored(storage).taught, ['box', 'cap', 'sleeper', 'box-at-gate', 'speaker', 'take', 'saved'], 'the save keeps what it had and adds the two');
  assert.equal(stored(storage).v, 1);
}));

test('coach: a line waits for a toast, the new-weapon plate or the first-run hint to have gone, and is covered by one that comes', () => {
  const s = stage();
  s.start();
  const box = s.part('items').lying.find((t) => t.kind === 'box' && t.zone === 'shelterA');
  // The screen is telling something (the hint of a first run): the box is in view, and the line waits.
  s.screen.busy = true;
  s.put(box.x, box.z + 4);
  s.run(3);
  assert.deepEqual([s.coach().line, s.coach().waiting, s.told()], [null, ['take'], []]);
  s.screen.busy = false;
  s.step();
  assert.equal(s.coach().line, 'take', 'the screen is free: said now');
  // A toast comes up over it: the line stays the run's line, and its seconds are kept for when it is seen.
  s.run(1);
  const left = s.coach().left;
  s.screen.busy = true;
  s.run(2.8);
  assert.deepEqual([s.coach().line, Math.abs(s.coach().left - left) < 1e-9], ['take', true]);
  s.screen.busy = false;
  s.run(left + 0.1);
  assert.equal(s.coach().line, null);
});

test('coach: a line that is up when the player goes down stands covered, with what it had left', () => alone(() => {
  const s = stage();
  s.start();
  s.run(1);
  assert.equal(s.coach().line, 'take', 'the first room\'s things: said at once on a free screen');
  const left = s.coach().left;
  s.ctx.debug.god = false;
  s.player.damage(s.player.health + 500, null, 'melee');
  s.ctx.debug.god = true;
  assert.equal(s.player.downed, true);
  // Longer on the ground than the line had left: it is still the run's line, and none of its seconds went.
  s.run(left + 2);
  assert.deepEqual([s.coach().line, Math.abs(s.coach().left - left) < 0.05], ['take', true]);
}));

test('coach, saved: the line gives the least health of a retry as the checkpoint part says it, and is not said where nothing is stored', () => {
  const emit = (s) => s.events.emit('campaign:checkpoint', { id: 'market', zh: '农贸市场北门', en: 'Market, north gate', time: 80, how: 'passed', stored: true });
  // The real parts: what is stored says the floor of a start beyond the chapter's start, and that is the rule's 60.
  const s = stage({ storage: taughtBut('saved') });
  s.start();
  s.put(0, 13, Math.PI);
  s.run(0.1);
  assert.equal(FLOOR, 60);
  assert.equal(s.ctx.campaign.stored().floor, FLOOR, 'the checkpoint part gives the rule as `floor`');
  emit(s);
  s.run(0.1);
  assert.deepEqual([s.coach().line, s.coach().args], ['saved', { n: FLOOR }]);
  assert.match(STRINGS.en['campaign.coach.saved'].replace('{n}', FLOOR), /at least 60 health/);
  // It is the checkpoint part's answer that is said (stored().floor), read once, when the checkpoint was stored.
  const u = stage({ storage: taughtBut('saved') });
  u.start();
  u.put(0, 13, Math.PI);
  u.run(0.1);
  const real = u.ctx.campaign.stored;
  let asked = 0;
  u.ctx.campaign.stored = () => { asked += 1; return { ...(real.call(u.ctx.campaign) || {}), floor: 45 }; };
  emit(u);
  u.run(0.1);
  assert.deepEqual([u.coach().line, u.coach().args], ['saved', { n: 45 }]);
  u.run(2);
  assert.equal(asked, 1, 'storage is not read again while the line stands');
  u.ctx.campaign.stored = real;
  // Nothing stored, no line: nothing is promised that the game does not keep.
  const t = stage({ storage: taughtBut('saved') });
  t.start();
  t.put(0, 13, Math.PI);
  t.run(0.1);
  const had = t.ctx.campaign.stored;
  t.ctx.campaign.stored = () => null;
  emit(t);
  t.run(1);
  assert.deepEqual([t.coach().line, t.coach().waiting, t.told()], [null, ['saved'], []]);
  t.ctx.campaign.stored = had;
});

test('coach, speaker: a notice is not spoken of where nothing on the screen points at the loudspeaker', () => {
  const s = stage({ storage: taughtBut('speaker') });
  s.start();
  const gate = s.campaign.chapter.level.events.find((e) => e.kind === 'gate');
  // The gate is not started: no hold, no bracket, no arrow.
  s.put(gate.at[0] - 3.5, gate.at[1] + 15, Math.PI);
  s.events.emit('campaign:notice', { id: 'gate', n: 1, runners: 0, elapsed: 15 });
  s.run(1);
  assert.deepEqual([s.coach().line, s.coach().waiting], [null, ['speaker']]);
  // Started: the hold runs and the loudspeaker is 16 m away.
  assert.equal(s.part('gate').start(), true);
  s.step();
  assert.equal(s.coach().line, 'speaker');
  assert.deepEqual(s.coach().args, { n: 15 });
});

test('coach: with the real level, a wall hides a sleeper and the control box; a fight at arm\'s length and the ground hold a line back', () => {
  const s = stage({ storage: taughtBut('sleeper') });
  s.start();
  const level = s.campaign.chapter.level;
  // A sleeper outside the shop's shutter, which is down: within 12 m and straight ahead, and not seen.
  s.ctx.zombies.spawn('walker', 0, 2, null, { rise: false, dormant: true });
  s.put(0, 13);
  s.run(1);
  assert.deepEqual([s.coach().line, s.coach().waiting], [null, []], 'behind the shutter');
  s.campaign.setDoor('shutterA', 1);
  s.run(0.2);
  assert.equal(s.coach().line, 'sleeper', 'the shutter is up: the one outside is in view');
  // The control box: too far from 30 m down the street, and hidden from beyond the gate wall it stands at.
  const t = stage({ storage: taughtBut('gate') });
  t.start();
  const gate = level.events.find((e) => e.kind === 'gate');
  t.put(gate.at[0], gate.at[1] + 30);
  t.run(1);
  assert.equal(t.coach().line, null, '30 m away: too far');
  t.put(gate.at[0], gate.at[1] - 9.5, Math.PI);
  t.run(0.5);
  assert.deepEqual([t.coach().line, t.coach().waiting], [null, []], 'from the forecourt, looking back: the gate wall stands between');
  // An infected that is awake stands at arm's length: the line waits, and comes when it is gone.
  const fighter = t.ctx.zombies.spawn('walker', gate.at[0] - 3.5 + 2, gate.at[1] + 15, null, { rise: false });
  assert.ok(fighter && !fighter.dormant);
  t.put(gate.at[0] - 3.5, gate.at[1] + 15);
  t.step();
  assert.deepEqual([t.coach().line, t.coach().waiting], [null, ['gate']]);
  t.ctx.zombies.reset();
  t.put(gate.at[0] - 3.5, gate.at[1] + 15);
  t.step();
  assert.equal(t.coach().line, 'gate');
  // The gate is started while the line about the loudspeaker waits on a player who is down: said when they stand.
  const d = stage({ storage: taughtBut('speaker') });
  d.start();
  d.ctx.debug.god = false;
  d.player.damage(d.player.health + 500, null, 'melee');
  d.ctx.debug.god = true;
  assert.equal(d.player.downed, true);
  d.events.emit('campaign:notice', { id: 'gate', n: 1, runners: 0, elapsed: 15 });
  d.run(2);
  assert.deepEqual([d.coach().line, d.coach().waiting], [null, ['speaker']], 'nobody reads on the ground');
});

test('coach, sleeper: in a run the line is said only while the screen shows a sleeper and nothing awake is within 15 m; it tells how far the figure stood', () => {
  const s = stage({ storage: taughtBut('sleeper') });
  s.start();
  s.campaign.setDoor('shutterA', 1);
  const sleeper = () => s.ctx.zombies.spawn('walker', 0, 2, null, { rise: false, dormant: true });
  const quiet = () => assert.deepEqual([s.coach().line, s.coach().waiting], [null, []]);
  assert.ok(sleeper());
  // 13.5 m down the room: in view, straight ahead, and too far to be made out as the one that is meant.
  s.put(0, 15.5);
  s.run(0.5);
  quiet();
  // 11 m, and the view turned so that the figure stands at its side: on the screen, outside the middle half.
  const off = Math.atan(Math.tan(CONFIG.player.fov * Math.PI / 360) * s.ctx.camera.aspect * C.sleeperShare) + 0.06;
  s.put(0, 13, off);
  s.run(0.5);
  quiet();
  // ... or over it: a player who looks up at the banner.
  s.put(0, 13);
  s.player.pitch = 0.6;
  s.run(0.5);
  quiet();
  s.player.pitch = 0;
  // Looking at it, with one that is awake 10 m off (no fight at arm's length, and yet the wrong moment).
  const awake = s.ctx.zombies.spawn('walker', 10, 13, null, { rise: false });
  assert.ok(awake && !awake.dormant);
  s.put(0, 13);
  s.step();
  assert.ok(Math.hypot(awake.pos.x - s.player.pos.x, awake.pos.z - s.player.pos.z) > C.fight);
  quiet();
  // Alone with the sleeper, but the road is in a tide (from its warning on) or the gate is held: the
  // line about the ones that do not move is not for the moment when the others come.
  s.ctx.zombies.reset();
  assert.ok(sleeper());
  assert.deepEqual(['quiet', 'dread', 'lull', 'tide', 'hold', null].map(roadCalm), [true, true, true, false, false, true]);
  const director = s.part('road').director;
  const own = Object.getOwnPropertyDescriptor(director, 'state');
  for (const state of ['tide', 'hold']) {
    Object.defineProperty(director, 'state', { get: () => state, configurable: true });
    s.put(0, 13);
    s.run(0.5);
    quiet();
  }
  Object.defineProperty(director, 'state', own);
  // The road calm again, alone with the sleeper: now.
  s.put(0, 13);
  s.step();
  assert.equal(s.coach().line, 'sleeper');
  const said = s.heard.filter((h) => h.name === 'campaign:coach').map((h) => h.e);
  assert.deepEqual(said, [{ id: 'sleeper', args: {}, metres: 11 }], 'the event says how far the sleeper stood');
});

test('coach: a medicine box taken in a fight and used up in it is not spoken of afterwards', () => alone(() => {
  const s = stage();
  s.start();
  const box = s.part('items').lying.find((t) => t.kind === 'box' && t.zone === 'shelterA');
  s.ctx.debug.god = false;
  s.player.damage(50, null, 'acid');
  s.ctx.debug.god = true;
  assert.ok(s.ctx.zombies.spawn('walker', box.x + 2, box.z + 0.5, null, { rise: false }));
  s.put(box.x, box.z + 0.5);
  s.step();
  assert.deepEqual([s.part('survivor').boxes, s.coach().line, s.coach().waiting], [1, null, ['box']], 'taken with an infected at arm\'s length: the line waits');
  s.ctx.input.state.heal = true;
  s.run(CONFIG.campaign.rules.box.time + 0.2);
  s.ctx.input.state.heal = false;
  assert.equal(s.part('survivor').boxes, 0, 'the box was used');
  s.ctx.zombies.reset();
  s.run(2);
  assert.deepEqual([s.coach().line, s.told()], [null, []], '"you carry one medicine box" would be false now');
  assert.deepEqual(s.coach().waiting, ['box'], 'it waits for a box in the bag, as long as its occasion is not 20 s old');
}));

test('coach: where storage will not keep the list, the page remembers: a retry in a private window is not told again', () => {
  const storage = storageStandIn();
  const s = stage({ storage });
  storage.refuse = true;
  s.start();
  const box = s.part('items').lying.find((t) => t.kind === 'box' && t.zone === 'shelterA');
  s.put(box.x, box.z + 4);
  s.run(0.2);
  assert.equal(s.coach().line, 'take');
  assert.equal(stored(storage), null, 'nothing could be written');
  s.start();
  s.put(box.x, box.z + 4);
  s.run(C.show);
  assert.deepEqual(s.told(), ['take']);
});

test('coach: every line has its words in both languages, and the touch page its own for the medicine box', () => {
  const keys = ['campaign.coach.take', 'campaign.coach.box', 'campaign.coach.touchBox', 'campaign.coach.cap', 'campaign.coach.sleeper', 'campaign.coach.saved', 'campaign.coach.gate', 'campaign.coach.speaker'];
  for (const lang of ['zh', 'en']) for (const key of keys) assert.ok(typeof STRINGS[lang][key] === 'string' && STRINGS[lang][key].length > 0, `${lang} ${key}`);
  assert.match(STRINGS.zh['campaign.coach.box'], /按住 F/);
  assert.match(STRINGS.zh['campaign.coach.touchBox'], /「药」/);
  assert.match(STRINGS.en['campaign.coach.touchBox'], /MED/);
  for (const key of ['campaign.coach.cap', 'campaign.coach.saved', 'campaign.coach.gate', 'campaign.coach.speaker']) for (const lang of ['zh', 'en']) assert.match(STRINGS[lang][key], /\{n\}/, `${lang} ${key} takes its number from the game`);
  // The owner's words, in both languages.
  assert.equal(STRINGS.zh['campaign.coach.take'], '发光的东西 · 走过去就拿到');
  assert.equal(STRINGS.en['campaign.coach.take'], 'Anything that glows: walk into it to take it');
  assert.equal(STRINGS.zh['campaign.coach.gate'], '启动后停不下来 · 要守 {n} 秒');
  assert.equal(STRINGS.en['campaign.coach.speaker'], 'The loudspeaker calls them. Shoot it and you hold out {n} s less');
  // The medicine box's line says the three things a box is for, and the checkpoint's what a retry begins with
  // (owner's decisions E-6 and E-11, the brief's section 5).
  assert.equal(STRINGS.zh['campaign.coach.box'], '药箱只能带一个 · 按住 F 回血 · 倒地时靠它站起来');
  assert.equal(STRINGS.en['campaign.coach.box'], 'One medicine box at a time. Hold F to heal. If you go down, it gets you up');
  assert.equal(STRINGS.zh['campaign.coach.touchBox'], '药箱只能带一个 · 按住「药」回血 · 倒地时靠它站起来');
  assert.equal(STRINGS.en['campaign.coach.touchBox'], 'One medicine box at a time. Hold MED to heal. If you go down, it gets you up');
  assert.equal(STRINGS.zh['campaign.coach.saved'], '没撑住就从这里重来 · 血不低于 {n} · 弹匣装满');
  assert.equal(STRINGS.en['campaign.coach.saved'], 'If the try is lost you start again here: at least {n} health, magazines full');
});

test('the screens: the failed screen says what a retry begins with, and the title how long the part takes (about 5 minutes)', () => {
  assert.equal(STRINGS.zh['campaign.end.from'], '从{name}重来 · 血不低于 {n}，弹匣装满 · 用时回到 {time}');
  assert.equal(STRINGS.en['campaign.end.from'], 'Back at {name} · at least {n} health, magazines full · time back to {time}');
  // Owner's decision E-12: the phone player's median clock is 4.3 to 4.4 minutes, and a person is slower.
  assert.equal(STRINGS.zh['campaign.title.about'], '序章「独行」 · 约 5 分钟 · 路上自动存档');
  assert.equal(STRINGS.en['campaign.title.about'], 'Prologue: Alone · about 5 minutes · autosaves along the way');
});
