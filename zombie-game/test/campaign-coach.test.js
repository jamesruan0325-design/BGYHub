// The coach lines of a campaign run (src/campaign/coach.js; owner's decision B-21): the rule of
// each of the five occasions, the turn-taking of the lines, and, with the real player, guns, horde
// and parts in Node against a stand-in for window.localStorage, a scripted first run that is told
// each line exactly once, a second run on the same storage that is told none, and a save without
// the list that is told them again.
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
  COACH_LINES, inView, boxTaken, capSeconds, sleeperInView, gateBoxInView, noticeHeard, fightNear, createCoachTurns,
} = await import('../src/campaign/coach.js');

const STEP = 1 / 60;
const C = CONFIG.campaign.coach;
const KEY = 'zombie-night:campaign';
const BEST = '{"score":4936,"wave":7}';
const MATERIALS = ['concrete', 'metal', 'wood', 'paint', 'matte', 'glow', 'signGlow', 'signLit', 'signFlicker'];
const HALF = 0.9;               // radians to either side: a view for the rules' own tests
const NORTH = 0;                // the yaw of a player who looks along -z, the way the chapter runs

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
  return { ctx, events, heard, player, campaign, part: (name) => campaign.part(name), start, step, run, put, told, coach, storage };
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

test('coach, sleeper: an infected that sleeps in view within 25 m is the occasion; one that is awake, dead, behind or too far is not', () => {
  const eye = { x: 0, z: 0, yaw: NORTH };
  const z = (over) => ({ alive: true, dormant: true, pos: { x: 0, z: -20 }, ...over });
  assert.equal(C.sleeper, 25);
  assert.equal(sleeperInView(eye, [z()], C.sleeper, HALF), true);
  assert.equal(sleeperInView(eye, [z({ dormant: false })], C.sleeper, HALF), false, 'awake');
  assert.equal(sleeperInView(eye, [z({ alive: false })], C.sleeper, HALF), false, 'dead');
  assert.equal(sleeperInView(eye, [z({ pos: { x: 0, z: 20 } })], C.sleeper, HALF), false, 'behind');
  assert.equal(sleeperInView(eye, [z({ pos: { x: 0, z: -26 } })], C.sleeper, HALF), false, 'too far');
  assert.equal(sleeperInView(eye, [z()], C.sleeper, HALF, () => false), false, 'behind a wall');
  assert.equal(sleeperInView(eye, [z({ dormant: false }), z({ pos: { x: 2, z: -8 } })], C.sleeper, HALF), true, 'any one of them');
  assert.equal(sleeperInView(eye, [], C.sleeper, HALF), false);
});

test('coach, box-at-gate: the control box in view within 20 m is the occasion while nobody has started the gate', () => {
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
  const run = (seconds, there = none, free = true, still = () => true) => {
    const up = [];
    for (let i = 0, n = Math.round(seconds / STEP); i < n; i++) { const id = turns.step(STEP, there, free, still); if (id) up.push(id); }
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
  const up = run(C.gap + 0.3);
  assert.deepEqual(up, ['speaker'], 'and comes when the first has gone and a moment has passed');
  assert.ok(C.gap > 0);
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
  assert.deepEqual(COACH_LINES, ['box', 'cap', 'sleeper', 'box-at-gate', 'speaker']);
});

// ---- a scripted run ------------------------------------------------------------------------------------

/**
 * Brings each of the five occasions about in a run, in turn, with time for each line to be read:
 * a box taken in the first shelter, health at the cap, a sleeper stood in front of the player, the
 * control box in view from the street before the gate, and a notice of the loudspeaker.
 */
function fiveOccasions(s) {
  const level = s.campaign.chapter.level;
  // A medicine box lies in the first shelter.
  const box = s.part('items').lying.find((t) => t.kind === 'box' && t.zone === 'shelterA');
  assert.ok(box, 'a medicine box lies in the first shelter');
  s.put(box.x, box.z + 0.5);
  s.run(C.show + C.gap + 0.5);
  // Struck down to 10: health comes back to 25 and stands there.
  s.put(0, 13);
  s.ctx.debug.god = false;
  s.player.damage(s.player.health - 10, null, 'acid');
  s.ctx.debug.god = true;
  s.run(CONFIG.player.regenDelay + 15 / CONFIG.player.regenRate + C.cap + C.show + C.gap + 1);
  // A sleeper, 8 m ahead in the shop's own room.
  const sleeper = s.ctx.zombies.spawn('walker', 0, 9, null, { rise: false, dormant: true });
  assert.ok(sleeper && sleeper.dormant);
  s.put(0, 15.5);
  s.run(C.show + C.gap + 0.5);
  s.ctx.zombies.reset();
  // The street before the gate: the control box stands ahead and to the right.
  const gate = level.events.find((e) => e.kind === 'gate');
  s.put(gate.at[0] - 3.5, gate.at[1] + 15);
  s.run(C.show + C.gap + 0.5);
  // The loudspeaker's notice.
  s.events.emit('campaign:notice', { id: 'gate', n: 1, runners: 0, elapsed: 15 });
  s.run(C.show + C.gap + 0.5);
}

test('coach: a scripted first run is told each of the five lines exactly once, in the order of its occasions; the save keeps the list', () => {
  const storage = storageStandIn({ 'zombie-night:best': BEST });
  const s = stage({ storage });
  s.start();
  assert.deepEqual(s.coach(), { line: null, args: null, left: 0, waiting: [], told: [], dropped: [], taught: [] });
  // Each line is up when its occasion has come, and names what its sentence is filled with.
  const level = s.campaign.chapter.level;
  const box = s.part('items').lying.find((t) => t.kind === 'box' && t.zone === 'shelterA');
  s.put(box.x, box.z + 0.5);
  s.run(0.2);
  assert.deepEqual([s.coach().line, s.coach().args, s.part('survivor').boxes], ['box', {}, 1]);
  assert.ok(s.coach().left > C.show - 0.3);
  assert.deepEqual(stored(storage).taught, ['box'], 'taught when it comes up, not when it has gone');
  s.start();
  assert.deepEqual([s.coach().line, s.coach().taught], [null, ['box']], 'a new start: no line is up, and what was taught stays taught');
  fiveOccasions(s);
  assert.deepEqual(s.told(), ['box', 'cap', 'sleeper', 'box-at-gate', 'speaker']);
  assert.deepEqual(s.heard.filter((h) => h.name === 'campaign:coach').map((h) => h.e.args), [{}, { n: 25 }, {}, { n: level.events.find((e) => e.kind === 'gate').seconds }, {}]);
  assert.equal(level.events.find((e) => e.kind === 'gate').seconds, 60, 'the sentence says 60 s: the gate\'s own seconds');
  assert.deepEqual(stored(storage).taught, ['box', 'cap', 'sleeper', 'box-at-gate', 'speaker']);
  assert.deepEqual(s.coach().taught, COACH_LINES);
  assert.deepEqual(s.coach().dropped, []);
  assert.deepEqual([...storage.touched].sort(), [KEY], 'the campaign\'s key and no other');
  assert.equal(storage.data.get('zombie-night:best'), BEST);

  // A second run on the same page, and one on a new page with the same storage: nothing is said.
  s.start();
  fiveOccasions(s);
  assert.deepEqual(s.told().length, 5, 'the same page again: no line twice');
  const t = stage({ storage });
  t.start();
  assert.deepEqual(t.coach().taught, COACH_LINES);
  fiveOccasions(t);
  assert.deepEqual(t.told(), []);

  // A save without the list is told them again: one that lost it, and one that never had it.
  const save = stored(storage);
  delete save.taught;
  storage.data.set(KEY, JSON.stringify(save));
  const u = stage({ storage });
  u.start();
  fiveOccasions(u);
  assert.deepEqual(u.told(), ['box', 'cap', 'sleeper', 'box-at-gate', 'speaker']);
  const fresh = stage({ storage: storageStandIn() });
  fresh.start();
  fiveOccasions(fresh);
  assert.deepEqual(fresh.told(), ['box', 'cap', 'sleeper', 'box-at-gate', 'speaker']);
});

test('coach: with the real level, a wall hides a sleeper and the control box; a fight at arm\'s length and the ground hold a line back', () => {
  const s = stage();
  s.start();
  const level = s.campaign.chapter.level;
  // A sleeper outside the shop's shutter, which is down: within 25 m and straight ahead, and not seen.
  s.ctx.zombies.spawn('walker', 0, 2, null, { rise: false, dormant: true });
  s.put(0, 13);
  s.run(1);
  assert.deepEqual([s.coach().line, s.coach().waiting], [null, []], 'behind the shutter');
  s.campaign.setDoor('shutterA', 1);
  s.run(0.2);
  assert.equal(s.coach().line, 'sleeper', 'the shutter is up: the one outside is in view');
  // The control box: too far from 30 m down the street, and hidden from beyond the gate wall it stands at.
  const t = stage();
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
  assert.deepEqual([t.coach().line, t.coach().waiting], [null, ['box-at-gate']]);
  t.ctx.zombies.reset();
  t.put(gate.at[0] - 3.5, gate.at[1] + 15);
  t.step();
  assert.equal(t.coach().line, 'box-at-gate');
  // The gate is started while the line about the loudspeaker waits on a player who is down: said when they stand.
  const d = stage();
  d.start();
  d.ctx.debug.god = false;
  d.player.damage(d.player.health + 500, null, 'melee');
  d.ctx.debug.god = true;
  assert.equal(d.player.downed, true);
  d.events.emit('campaign:notice', { id: 'gate', n: 1, runners: 0, elapsed: 15 });
  d.run(2);
  assert.deepEqual([d.coach().line, d.coach().waiting], [null, ['speaker']], 'nobody reads on the ground');
});

test('coach: a medicine box taken in a fight and used up in it is not spoken of afterwards', () => {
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
});

test('coach: where storage will not keep the list, the page remembers: a retry in a private window is not told again', () => {
  const storage = storageStandIn();
  const s = stage({ storage });
  storage.refuse = true;
  s.start();
  s.events.emit('campaign:notice', { id: 'gate', n: 1, runners: 0, elapsed: 15 });
  s.run(0.2);
  assert.equal(s.coach().line, 'speaker');
  assert.equal(stored(storage), null, 'nothing could be written');
  s.start();
  s.events.emit('campaign:notice', { id: 'gate', n: 1, runners: 0, elapsed: 15 });
  s.run(C.show);
  assert.deepEqual(s.told(), ['speaker']);
});

test('coach: every line has its words in both languages, and the touch page its own for the medicine box', () => {
  const keys = ['campaign.coach.box', 'campaign.coach.touchBox', 'campaign.coach.cap', 'campaign.coach.sleeper', 'campaign.coach.gate', 'campaign.coach.speaker'];
  for (const lang of ['zh', 'en']) for (const key of keys) assert.ok(typeof STRINGS[lang][key] === 'string' && STRINGS[lang][key].length > 0, `${lang} ${key}`);
  assert.match(STRINGS.zh['campaign.coach.box'], /按住 F/);
  assert.match(STRINGS.zh['campaign.coach.touchBox'], /「药」/);
  assert.match(STRINGS.en['campaign.coach.touchBox'], /MED/);
  for (const key of ['campaign.coach.cap', 'campaign.coach.gate']) for (const lang of ['zh', 'en']) assert.match(STRINGS[lang][key], /\{n\}/, `${lang} ${key} takes its number from the game`);
});
