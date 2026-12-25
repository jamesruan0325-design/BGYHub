// Tests in Node of what the objective line of a campaign run says (src/campaign/guide.js): the
// pure function that decides the goal, as a table of cases with every row of the owner's table in
// the order a chapter comes past them and the changes between them; which named place is "ahead";
// and the part in the real campaign with the real chapter, walked from the first shelter to the
// last by a player whom the test puts where it wants them.
//
// What it pins: the eight goals and what changes one into the next; that a line never reads
// "0 m" and does not flicker on a threshold; the numbers each line is given; that the arrow points
// straight at a chain or the control box within 30 m and along the way anywhere else; that
// 'campaign:goal' is said once for every change; and that every line exists in both languages
// with the parameters the part gives it.
// Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CONFIG } from '../src/config.js';
import { createEvents } from '../src/events.js';
import { createGames } from '../src/games.js';
import { createZombies } from '../src/zombies.js';
import { mulberry32 } from '../src/mathutil.js';
import { stringTables } from '../src/i18n.js';
import { GOALS, goalOf, placeAhead, yawAlong } from '../src/campaign/guide.js';

// The arena's kit and the drums paint textures on a canvas: in Node one that takes every call.
const paint = new Proxy({}, { get: (o, k) => (k in o ? o[k] : () => paint), set: (o, k, v) => { o[k] = v; return true; } });
if (typeof globalThis.document === 'undefined') {
  globalThis.document = { createElement: () => ({ width: 0, height: 0, style: {}, getContext: () => paint }) };
}
const { createCampaign, PARTS } = await import('../src/campaign/index.js');

const STEP = 1 / 60;
const H = CONFIG.campaign.hud;
const G = CONFIG.campaign.events.gate;
const MATERIALS = ['concrete', 'metal', 'wood', 'paint', 'matte', 'glow', 'signGlow', 'signLit', 'signFlicker'];

// ---- the goal: a table of cases -----------------------------------------------------------------------

/** The facts of a moment: a chapter with a gate, the player shut in the first shelter, and what a case changes. */
const facts = (change) => ({
  opened: false, lastUp: true, closed: false, atGate: false, inEnd: false,
  gate: 'idle', hold: false, passable: false, beyond: false, dead: false, ...change,
});

test('goal: the rows of the objective table, in the order a chapter comes past them', () => {
  const road = { opened: true };
  const rows = [
    // what has just changed                                   the facts                                                        the goal
    ['shut in the first shelter',                              {},                                                              'raise'],
    ['the first shutter is up',                                road,                                                            'go'],
    ['into the zone of the control box',                       { ...road, atGate: true },                                       'start'],
    ['back out of it, the gate untouched',                     road,                                                            'go'],
    ['the control box was used: the hold is on',               { ...road, atGate: true, gate: 'running', hold: true },          'hold'],
    ['the hold is the hold wherever the player runs to',       { ...road, gate: 'running', hold: true },                        'hold'],
    ['the step at which passing ends the hold',                { ...road, atGate: true, gate: 'running', hold: true, passable: true }, 'pass'],
    ['through: the hold ended, the leaves still slide',        { ...road, gate: 'running', passable: true, beyond: true },      'end'],
    ['the time ran out with the player before the gate',       { ...road, atGate: true, gate: 'over', passable: true },         'end'],
    ['the gate open, the player beyond it',                    { ...road, gate: 'over', passable: true, beyond: true },         'end'],
    ['inside the last shelter, its shutter up',                { ...road, gate: 'over', passable: true, beyond: true, inEnd: true }, 'close'],
    ['the last shutter is down',                               { ...road, gate: 'over', passable: true, beyond: true, inEnd: true, lastUp: false, closed: true }, 'none'],
  ];
  for (const [what, change, goal] of rows) assert.equal(goalOf(facts(change)), goal, what);
  // Every row of the owner's table is in the list, and nothing else but the end of it all.
  assert.deepEqual([...new Set(rows.map((r) => r[2]))], ['raise', 'go', 'start', 'hold', 'pass', 'end', 'close', 'none']);
  assert.deepEqual(Object.keys(GOALS).sort(), ['close', 'end', 'go', 'hold', 'none', 'pass', 'raise', 'start']);
});

test('goal: what each fact decides, one at a time', () => {
  const road = { opened: true };
  // The dead have no goal, whatever else holds; nor has a chapter whose last shutter is down.
  for (const change of [{}, road, { ...road, hold: true, gate: 'running' }, { ...road, inEnd: true }]) {
    assert.equal(goalOf(facts({ ...change, dead: true })), 'none');
    assert.equal(goalOf(facts({ ...change, closed: true })), 'none');
  }
  // Behind the first shutter nothing else is asked.
  assert.equal(goalOf(facts({ atGate: true, inEnd: true, beyond: true, gate: 'over' })), 'raise');
  // The hold comes before the place: a player who is in the hall while it lasts still holds.
  assert.equal(goalOf(facts({ ...road, gate: 'running', hold: true, inEnd: true })), 'hold');
  assert.equal(goalOf(facts({ ...road, gate: 'running', hold: true, passable: true, inEnd: true })), 'pass');
  // The control box is the goal only in its own zone, only before it was used, and never from beyond the gate.
  assert.equal(goalOf(facts({ ...road, atGate: true, gate: 'idle' })), 'start');
  assert.equal(goalOf(facts({ ...road, atGate: true, gate: 'idle', beyond: true })), 'end');
  assert.equal(goalOf(facts({ ...road, atGate: true, gate: 'over' })), 'end');
  // A chapter without a gate has the road and its two shutters.
  assert.equal(goalOf(facts({ ...road, gate: 'none', atGate: false })), 'go');
  assert.equal(goalOf(facts({ ...road, gate: 'none', beyond: true })), 'go');
  assert.equal(goalOf(facts({ ...road, gate: 'none', inEnd: true })), 'close');
  // In the last shelter with its shutter already down and nothing said of it: the road's own line.
  assert.equal(goalOf(facts({ ...road, gate: 'none', inEnd: true, lastUp: false })), 'go');
});

test('place: the next named place ahead, reached a little before it and not given back on its threshold', () => {
  const places = [{ metres: 0 }, { metres: 74 }, { metres: 146 }, { metres: 318 }];
  const ahead = (metres, held = -1) => placeAhead(places, metres, held, 4, 3);
  assert.equal(placeAhead([], 10, -1, 4, 3), -1, 'a level with no named place');
  assert.equal(ahead(0), 1, 'at the start the first place ahead is the second of the list');
  assert.equal(ahead(69.9), 1);
  assert.equal(ahead(70), 2, 'four metres short of it the place is reached: no line reads "0 m"');
  assert.equal(ahead(74), 2);
  assert.equal(ahead(141.9), 2);
  assert.equal(ahead(142), 3);
  assert.equal(ahead(318), 3, 'with nothing ahead the last place stays');
  assert.equal(ahead(400), 3);
  // Walking back: the place that was reached is named again only three metres farther back.
  assert.equal(ahead(69.5, 2), 2, 'half a metre back over the threshold changes nothing');
  assert.equal(ahead(67.1, 2), 2);
  assert.equal(ahead(66.9, 2), 1);
  assert.equal(ahead(69.5, 1), 1, 'and coming forward the threshold is where it was');
  assert.equal(ahead(70, 1), 2);
  assert.equal(ahead(10, 3), 1, 'a long way back (a start at a checkpoint) is simply where the player is');
  // No sequence of small steps around a threshold changes the line more than once each way.
  let held = ahead(60);
  let changes = 0;
  for (const metres of [69.8, 70.1, 69.7, 70.3, 69.9, 70.2, 68, 70, 67.5, 69.9, 70.05]) {
    const next = ahead(metres, held);
    if (next !== held) changes += 1;
    held = next;
  }
  assert.equal(changes, 1);
});

test('bearing: the yaw of a view that looks along a direction, in the measure of the player\'s own', () => {
  // The player looks along -z at yaw 0, and a positive yaw turns left (towards -x).
  assert.ok(Math.abs(yawAlong(0, -1)) < 1e-12);
  assert.ok(Math.abs(yawAlong(-1, 0) - Math.PI / 2) < 1e-12);
  assert.ok(Math.abs(yawAlong(1, 0) + Math.PI / 2) < 1e-12);
  assert.ok(Math.abs(Math.abs(yawAlong(0, 1)) - Math.PI) < 1e-12);
  for (const yaw of [-2.5, -1, 0.3, 1.2, 3]) {
    assert.ok(Math.abs(yawAlong(-Math.sin(yaw), -Math.cos(yaw)) - yaw) < 1e-12, `the facing of yaw ${yaw} reads back as ${yaw}`);
  }
});

// ---- the lines ---------------------------------------------------------------------------------------------

test('lines: every goal has its line in both languages, with the parameters the part gives it', () => {
  const { zh, en } = stringTables();
  const named = (text) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
  // What snapshot().guide.args carries for each goal, with `seconds` shown as {time} and the
  // place's name added by the HUD.
  const given = {
    raise: [], go: ['n', 'place'], start: [], hold: ['step', 'steps', 'time'], pass: ['time'], end: ['n'], close: [],
  };
  for (const [id, params] of Object.entries(given)) {
    const key = id === 'end' ? `${GOALS.end}c1` : GOALS[id];
    assert.equal(typeof zh[key], 'string', `${key} (zh)`);
    assert.equal(typeof en[key], 'string', `${key} (en)`);
    assert.deepEqual(named(zh[key]), params, `${key} (zh)`);
    assert.deepEqual(named(en[key]), params, `${key} (en)`);
    assert.doesNotMatch(en[key], /[\u3400-\u9fff]/, `${key} (en) holds Chinese`);
  }
  assert.equal(GOALS.none, null);
  // The owner's words.
  assert.equal(zh['campaign.goal.go'], '去{place} · {n} 米');
  assert.equal(en['campaign.goal.go'], 'To {place} · {n} m');
  assert.equal(zh['campaign.goal.hold'], '守住 · 伸缩门 {step}/{steps} · {time}');
  assert.equal(en['campaign.goal.pass'], 'Get through the gate · {time}');
  assert.equal(en['campaign.goal.end.c1'], 'To the waiting hall · {n} m');
});

// ---- the part in a run -----------------------------------------------------------------------------------

/**
 * A page without a page: the campaign registered, the real horde, a player who stands where the
 * test puts them, and every 'campaign:goal' collected in `goals`.
 */
function stage() {
  const materials = {};
  for (const name of MATERIALS) materials[name] = new THREE.MeshBasicMaterial();
  const shared = { materials, lampCount: 6, moon: new THREE.DirectionalLight(), setLamp() {} };
  const arenaWorld = {
    shared, colliders: [], barrelSpots: [], bounds: { minX: -45, maxX: 45, minZ: -45, maxZ: 45 }, playerStart: { x: 0, z: 0, yaw: 0 },
    setVisible() {}, raycast: () => null,
  };
  const events = createEvents();
  const goals = [];
  events.on('campaign:goal', (e) => goals.push(e));
  const rand = mulberry32(1);
  const player = {
    pos: new THREE.Vector3(), yaw: 0, pitch: 0, radius: CONFIG.player.radius, alive: true, health: 100, maxHealth: 100, downed: false,
    reset() { const s = ctx.world.playerStart; this.pos.set(s.x, 0, s.z); this.yaw = s.yaw; this.pitch = 0; this.alive = true; this.health = 100; },
    damage(amount) { return amount; },
    knockback() {},
    getEyePosition(out) { out.x = this.pos.x; out.y = this.pos.y + CONFIG.player.eyeHeight; out.z = this.pos.z; return out; },
  };
  const ctx = {
    config: CONFIG, events, scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(),
    renderer: { capabilities: { getMaxAnisotropy: () => 1 } }, quality: CONFIG.quality.low,
    state: { mode: 'playing' },
    rng: () => rand(),
    world: arenaWorld, nav: { name: 'arena nav' },
    barrels: { name: 'arena barrels', setActive() {}, reset() {}, overlaps: () => false },
    player, explode: () => {},
    input: { state: { moveX: 0, moveY: 0, lookX: 0, lookY: 0, fire: false, ads: false, sprint: false, use: false, heal: false, reloadPressed: false } },
    weapons: { current: { id: 'pistol', mag: 12, reserve: Infinity, reloading: false, def: CONFIG.weapons.pistol } },
    debug: { noSpawn: true },
  };
  ctx.arena = { world: arenaWorld, nav: ctx.nav, barrels: ctx.barrels };
  ctx.zombies = createZombies(ctx);
  ctx.endRun = () => {};
  const games = createGames(ctx);
  const campaign = games.register(createCampaign(ctx, PARTS));
  const start = (payload = {}) => { ctx.zombies.reset(); games.enter('campaign'); campaign.enter(payload); };
  const step = (dt = STEP) => { campaign.step(dt); ctx.zombies.update(dt); };
  const runUntil = (until, most) => {
    for (let i = 0, n = Math.round(most / STEP); i < n; i++) { step(); if (until()) return (i + 1) * STEP; }
    return -1;
  };
  const guide = () => campaign.snapshot().guide;
  /** Put the player somewhere and let one step see it. */
  const stand = (x, z) => { player.pos.set(x, 0, z); step(); return guide(); };
  return { ctx, events, goals, player, campaign, start, step, runUntil, guide, stand, st: ctx.input.state };
}

const turn = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

test('part: guide stands in the list after every part it reads and before tidy, and says nothing with no chapter', () => {
  const s = stage();
  const names = s.campaign.parts.map((p) => p.name);
  assert.ok(names.indexOf('guide') < names.indexOf('tidy'), 'tidy is last');
  for (const read of ['doors', 'gate', 'survivor']) assert.ok(names.indexOf('guide') > names.indexOf(read), `after ${read}`);
  assert.deepEqual(s.campaign.snapshot().guide, { id: 'none', key: null, args: {}, place: null, metres: 0, bearing: null, way: null, target: null });
});

test('part: a chapter from the first shelter to the last, line by line', () => {
  const s = stage();
  s.start();
  const level = s.campaign.chapter.level;
  const chainA = level.doors.shutterA.chain;
  const chainB = level.doors.shutterB.chain;
  const box = level.events.find((e) => e.kind === 'gate');
  const place = (id) => level.route.find((p) => p.id === id);

  // Shut in: the goal is the chain, and the arrow points straight at where a hand reaches it.
  let g = s.guide();
  assert.deepEqual([g.id, g.key, g.args], ['raise', 'campaign.goal.raise', {}]);
  // ... and the target names the thing for the HUD's mark: the use part's id of it (the prompt of the chain
  // carries the same), and the point of the chain itself, beside the shutter and above a hand's height.
  assert.deepEqual(g.target, { x: chainA.stand.x, z: chainA.stand.z, id: 'shutterA', mark: { x: chainA.x, y: H.markChain, z: chainA.z } });
  assert.ok(H.markChain > 0.95 && H.markChain < level.doors.shutterA.h, 'the mark stands on the chain\'s loop (0.95 m to the top of the shutter)');
  assert.ok(turn(g.bearing, yawAlong(chainA.stand.x - s.player.pos.x, chainA.stand.z - s.player.pos.z)) < 1e-9);
  assert.deepEqual(g.place, { id: 'arch', zh: '镇口牌坊', en: 'Town arch' }, 'the place ahead is known before the road is');
  s.step();
  assert.deepEqual(s.goals, [{ id: 'raise', key: 'campaign.goal.raise', place: 'arch', from: null }], 'the first step says the first goal');

  // The chain is worked by standing beside it: the road.
  s.player.pos.set(chainA.stand.x, 0, chainA.stand.z);
  assert.ok(s.runUntil(() => s.guide().id === 'go', 5) > 0, 'the shutter goes up');
  g = s.stand(0, 0);
  assert.equal(g.key, 'campaign.goal.go');
  assert.equal(g.place.id, 'arch');
  assert.ok(Math.abs(g.metres - (place('arch').metres - s.campaign.snapshot().metres)) < 1e-9);
  assert.deepEqual(g.args, { n: Math.round(g.metres) });
  assert.equal(g.target, null);
  assert.ok(turn(g.bearing, 0) < 0.2, `on the county road the way goes north: ${g.bearing}`);
  assert.deepEqual(s.goals[1], { id: 'go', key: 'campaign.goal.go', place: 'arch', from: 'raise' });

  // The places of the way, each named until it is reached. The clinic is a place to visit, not one the way leads to.
  const named = [];
  for (const p of level.route) {
    if (p.optional || p.id === 'shelterA') continue;
    if (p.metres > place('bridgeS').metres) break;
    g = s.stand(p.x, p.z);
    assert.equal(g.id, 'go');
    named.push(g.place.id);
  }
  assert.deepEqual(named, ['arch', 'marketIn', 'bridgeS', 'bridgeS', 'gate'], 'standing on each point of the way as far as the bridge');
  // Coming back from beyond it, a place is ahead again a little farther back than where it was reached.
  g = s.stand(place('arch').x, place('arch').z + H.arrive + 1);
  assert.equal(g.place.id, 'marketIn');
  g = s.stand(place('arch').x, place('arch').z + H.arrive + H.back + 1);
  assert.deepEqual([g.place.id, g.args.n], ['arch', H.arrive + H.back + 1], 'a line never reads less than the metres at which a place counts as reached');

  // The checkpoint: the control box, straight at it.
  g = s.stand(0, box.z + 12);
  assert.deepEqual([g.id, g.key, g.args], ['start', 'campaign.goal.start', {}]);
  assert.deepEqual(g.target, { x: box.x, z: box.z, id: box.id, mark: { x: box.x, y: H.markBox, z: box.z } });
  assert.equal(box.id, 'gate', 'the id the gate\'s prompt carries');
  assert.ok(turn(g.bearing, yawAlong(box.x - 0, -12)) < 1e-9);
  assert.equal(g.place.id, 'gate');
  // Out on the bridge again the line is the road's.
  g = s.stand(0, -190);
  assert.deepEqual([g.id, g.place.id], ['go', 'gate']);

  // The hold: the counter.
  s.player.pos.set(box.x, 0, box.z + 1);
  s.st.use = true;
  assert.ok(s.runUntil(() => s.guide().id === 'hold', 3) > 0, 'the control box starts the gate');
  s.st.use = false;
  g = s.guide();
  assert.deepEqual([g.key, g.args.step, g.args.steps, g.bearing, g.target], ['campaign.goal.hold', 0, G.steps, null, null]);
  assert.equal(typeof g.way, 'number', 'the way has its direction while the goal has none: a tide comes from ahead or behind along it');
  assert.ok(g.args.seconds === 60 || g.args.seconds === 59, `whole seconds left: ${g.args.seconds}`);
  assert.ok(s.runUntil(() => s.guide().args.step === 1, G.stepTime + 1) > 0);
  g = s.guide();
  assert.deepEqual([g.id, g.args.step, g.args.seconds], ['hold', 1, 45]);
  // From the step at which passing ends the hold, the line says to go through, and the arrow is back.
  assert.ok(s.runUntil(() => s.guide().id === 'pass', G.stepTime + 1) > 0);
  g = s.guide();
  assert.deepEqual([g.key, g.args], ['campaign.goal.pass', { seconds: 30 }]);
  assert.equal(typeof g.bearing, 'number');
  const gateSnap = s.campaign.snapshot().gate;
  assert.equal(gateSnap.passable, true);

  // Through the gate: the hold ends, and the rest of the way is to the hall.
  assert.ok(s.runUntil(() => s.campaign.snapshot().gate.door >= G.passFrom, 5) > 0, 'the leaves arrive at the step');
  g = s.stand(0, level.doors.gate.r[1] - 2);
  assert.equal(s.campaign.snapshot().gate.hold, false);
  assert.deepEqual([g.id, g.key, g.place.id], ['end', 'campaign.goal.end.c1', 'shelterB']);
  assert.ok(Math.abs(g.metres - (level.length - s.campaign.snapshot().metres)) < 1e-9);
  assert.deepEqual(g.args, { n: Math.round(g.metres) });
  assert.ok(turn(g.bearing, 0) < 0.3, 'across the forecourt the way goes north');

  // In the hall: the chain, straight at it. Pulled down, the chapter is finished and nothing is left to say.
  g = s.stand(0, chainB.stand.z - 3);
  assert.deepEqual([g.id, g.key], ['close', 'campaign.goal.close']);
  assert.deepEqual(g.target, { x: chainB.stand.x, z: chainB.stand.z, id: 'shutterB', mark: { x: chainB.x, y: H.markChain, z: chainB.z } });
  assert.ok(turn(g.bearing, yawAlong(chainB.stand.x, 3)) < 1e-9);
  s.player.pos.set(chainB.stand.x, 0, chainB.stand.z);
  assert.ok(s.runUntil(() => s.campaign.snapshot().state === 'done', 5) > 0, 'the last shutter comes down');

  // What was said on the way: every change once, each with what it came from.
  const said = s.goals.map((e) => `${e.from}>${e.id}@${e.place}`);
  assert.equal(new Set(said).size >= 8, true);
  for (let i = 1; i < s.goals.length; i++) {
    const a = s.goals[i - 1];
    const b = s.goals[i];
    assert.ok(a.id !== b.id || a.place !== b.place, `event ${i} repeats the one before it: ${said[i]}`);
    assert.equal(b.from, a.id);
    assert.equal(b.key, b.id === 'end' ? 'campaign.goal.end.c1' : GOALS[b.id]);
  }
  assert.deepEqual(s.goals.map((e) => e.id).filter((id, i, all) => id !== all[i - 1]),
    ['raise', 'go', 'start', 'go', 'start', 'hold', 'pass', 'end', 'close']);
});

test('part: within thirty metres the arrow points at the goal\'s own thing, farther off along the way', () => {
  const s = stage();
  s.start();
  const level = s.campaign.chapter.level;
  const box = level.events.find((e) => e.kind === 'gate');
  const chainA = level.doors.shutterA.chain;
  s.player.pos.set(chainA.stand.x, 0, chainA.stand.z);
  assert.ok(s.runUntil(() => s.guide().id === 'go', 5) > 0);
  // The far corner of the checkpoint's zone is more than thirty metres from the box.
  const zone = level.zones.find((z) => z.id === box.zone);
  const far = { x: zone.r[0] + 3, z: zone.r[3] - 1.5 };
  assert.ok(Math.hypot(box.x - far.x, box.z - far.z) > H.straight);
  let g = s.stand(far.x, far.z);
  assert.equal(g.id, 'start');
  const route = s.campaign.chapter.fields.route;
  const dir = { x: 0, z: 0 };
  assert.equal(route.sampleDir(far.x, far.z, dir), true);
  assert.ok(turn(g.bearing, yawAlong(dir.x, dir.z)) < 1e-9, 'the way\'s own direction');
  assert.equal(g.way, g.bearing);
  assert.ok(turn(g.bearing, yawAlong(box.x - far.x, box.z - far.z)) > 0.05, 'which is not the straight line here');
  const nearX = box.x - 10;
  g = s.stand(nearX, box.z + 10);
  assert.ok(turn(g.bearing, yawAlong(10, -10)) < 1e-9, 'the straight line');
});

test('part: a run that is left says nothing, and the next one begins with its first goal again', () => {
  const s = stage();
  s.start();
  s.step();
  s.campaign.leave();
  assert.equal(s.campaign.snapshot().guide.id, 'none');
  s.goals.length = 0;
  s.start();
  s.step();
  assert.deepEqual(s.goals, [{ id: 'raise', key: 'campaign.goal.raise', place: 'arch', from: null }]);
});
