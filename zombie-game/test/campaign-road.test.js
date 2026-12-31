// Tests in Node of the frame of a campaign run and its parts (src/campaign/index.js), of the road
// part (src/campaign/road.js) and of the bots (src/campaign/bot.js): the real campaign, the real
// chapter and the real horde (src/zombies.js) against a stand-in for the rest of the game, with a
// canvas that draws nothing and a player the test moves by hand.
//
// What it pins: the parts are called in list order and a part that ends the run ends the step;
// the order of calls inside the road's step; the director rests until the stand-in shutter; an
// ordered zombie is created standing on a place the player's eye cannot reach, with its type's own
// numbers; Standers are created asleep, facing their lamp, and wake by each cause of design 3.4;
// what is left behind is removed without an event of the horde; over whole walks the types follow
// the way, no Butcher and no Horde King ever come, never more than 24 are alive, and the same seed
// gives the same run; in the wave game the road does nothing; the bots keep their limits.
// Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CONFIG } from '../src/config.js';
import { createEvents } from '../src/events.js';
import { createGames } from '../src/games.js';
import { createZombies } from '../src/zombies.js';
import { mulberry32 } from '../src/mathutil.js';
import { standerFacing } from '../src/campaign/spawns.js';

// The arena's kit and the drums paint textures on a canvas: in Node one that takes every call.
const paint = new Proxy({}, { get: (o, k) => (k in o ? o[k] : () => paint), set: (o, k, v) => { o[k] = v; return true; } });
if (typeof globalThis.document === 'undefined') {
  globalThis.document = { createElement: () => ({ width: 0, height: 0, style: {}, getContext: () => paint }) };
}
const { createCampaign, PARTS } = await import('../src/campaign/index.js');
const { createBot, HABITS, BOT_KINDS } = await import('../src/campaign/bot.js');

const STEP = 1 / 60;
const D = CONFIG.campaign.director;
// What is tested here is the road's own director. The one of the journey's infected that calls a tide
// by itself stays away: what its alarm does to the road is in test/campaign-gong.test.js.
CONFIG.campaign.specials.gong.count = 0;

/**
 * A scene of one survivor: runs `scene` with the squad's size at 1 (it is read when a run is
 * entered), whatever the game ships, and puts the number back.
 */
function alone(scene) {
  const S = CONFIG.campaign.squad;
  const size = S.size;
  S.size = 1;
  try { return scene(); } finally { S.size = size; }
}
/** Runs `scene` with companions whose guns reach nowhere: they walk, and shoot nobody. */
function gunless(scene) {
  const S = CONFIG.campaign.squad;
  const hit = S.hit;
  S.hit = [[0, 0]];
  try { return scene(); } finally { S.hit = hit; }
}
/**
 * The chapter in its form that ends in the waiting hall (CONFIG.campaign.yard 0): a whole walk here ends behind the last shutter.
 * The form the game ships goes on to the bus: test/campaign-yard.test.js, test/campaign-bus.test.js.
 */
function endsInTheHall(scene) {
  const C = CONFIG.campaign;
  const was = C.yard;
  C.yard = 0;
  try { return scene(); } finally { C.yard = was; }
}
const MATERIALS = ['concrete', 'metal', 'wood', 'paint', 'matte', 'glow', 'signGlow', 'signLit', 'signFlicker'];
const CAMPAIGN_EVENTS = ['campaign:door', 'campaign:state', 'campaign:tide', 'campaign:spawn', 'campaign:stander', 'campaign:wake', 'campaign:cull', 'campaign:item',
  'campaign:gate', 'campaign:notice', 'campaign:speaker'];
const HORDE_EVENTS = ['zombie:spawn', 'zombie:killed', 'zombie:wake', 'zombie:hit'];

/**
 * A page without a page: the campaign registered, the real horde, a player who stands where the
 * test puts them, and every campaign event and horde event collected in `heard`.
 * @param {{seed?: number, parts?: Function[], god?: boolean}} [options]
 */
function stage(options = {}) {
  const materials = {};
  for (const name of MATERIALS) materials[name] = new THREE.MeshBasicMaterial();
  const shared = { materials, lampCount: 6, moon: new THREE.DirectionalLight(), setLamp() {} };
  const arenaWorld = {
    shared, colliders: [], barrelSpots: [], bounds: { minX: -45, maxX: 45, minZ: -45, maxZ: 45 }, playerStart: { x: 0, z: 0, yaw: 0 },
    setVisible() {}, raycast: () => null,
  };
  const events = createEvents();
  const heard = [];
  for (const name of [...CAMPAIGN_EVENTS, ...HORDE_EVENTS]) events.on(name, (e) => heard.push({ name, e, time: campaign ? campaign.snapshot().time : 0 }));
  const rand = mulberry32(options.seed || 1);
  const player = {
    pos: new THREE.Vector3(), yaw: 0, pitch: 0, radius: CONFIG.player.radius, alive: true, health: 100, maxHealth: 100, downed: false,
    hits: 0,
    reset() { const s = ctx.world.playerStart; this.pos.set(s.x, 0, s.z); this.yaw = s.yaw; this.pitch = 0; this.alive = true; this.health = 100; },
    damage(amount) { this.hits += 1; if (!options.god) this.health = Math.max(1, this.health - amount); return amount; },
    knockback() {},
    getEyePosition(out) { out.x = this.pos.x; out.y = this.pos.y + CONFIG.player.eyeHeight; out.z = this.pos.z; return out; },
  };
  const ctx = {
    config: CONFIG, events, scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(),
    renderer: { capabilities: { getMaxAnisotropy: () => 1 } }, quality: CONFIG.quality.low,
    state: { mode: 'playing' }, draws: 0,
    rng: () => { ctx.draws += 1; return rand(); },
    world: arenaWorld, nav: { name: 'arena nav' },
    barrels: { name: 'arena barrels', setActive() {}, overlaps: () => false },
    player, explode: () => {},
    input: { state: { moveX: 0, moveY: 0, lookX: 0, lookY: 0, fire: false, ads: false, sprint: false, use: false, heal: false, reloadPressed: false } },
  };
  ctx.arena = { world: arenaWorld, nav: ctx.nav, barrels: ctx.barrels };
  ctx.zombies = createZombies(ctx);
  ctx.endRun = (result) => { ended.push(result); };
  const ended = [];
  const games = createGames(ctx);
  let campaign = null;
  campaign = games.register(createCampaign(ctx, options.parts || PARTS));
  const start = () => { ctx.zombies.reset(); games.enter('campaign'); campaign.enter({}); };
  /** One step of the game as main.js makes it: the campaign, then the horde. */
  const step = (dt = STEP) => { campaign.step(dt); ctx.zombies.update(dt); };
  const run = (seconds) => { for (let i = 0, n = Math.round(seconds / STEP); i < n; i++) step(); };
  const names = (prefix = '') => heard.filter((h) => h.name.startsWith(prefix)).map((h) => h.name);
  const of = (name) => heard.filter((h) => h.name === name).map((h) => h.e);
  return { ctx, events, heard, names, of, player, games, campaign, start, step, run, ended, road: () => campaign.part('road') };
}

/**
 * Runs `fn` with numbers of the director's two later rules changed, and puts them back after:
 * `pass` (dread.pass) and `firstAfter` (tide.firstAfter). RULES_OFF is the director before them.
 */
const RULES_OFF = { pass: 0, firstAfter: { metres: 0, clock: 0 } };
function withDirector(numbers, fn) {
  const pass = D.dread.pass;
  const first = { ...D.tide.firstAfter };
  try {
    if (numbers.pass !== undefined) D.dread.pass = numbers.pass;
    if (numbers.firstAfter) Object.assign(D.tide.firstAfter, numbers.firstAfter);
    return fn();
  } finally {
    D.dread.pass = pass;
    Object.assign(D.tide.firstAfter, first);
  }
}

/** The same for a body standing there: its middle or either edge, `half` metres to each side as seen from the eye. */
function bodyInView(ctx, x, z, half, P = ctx.player.pos) {
  const d = Math.hypot(x - P.x, z - P.z) || 1;
  const sx = (-(z - P.z) / d) * half;
  const sz = ((x - P.x) / d) * half;
  return inView(ctx, x, z, P) || inView(ctx, x + sx, z + sz, P) || inView(ctx, x - sx, z - sz, P);
}

/**
 * The harness's own test of "in view": the world's raycast, level at eye height, from the eye to
 * the place. The eye is the player's unless `P` is somebody else's place.
 */
function inView(ctx, x, z, P = ctx.player.pos) {
  const eye = new THREE.Vector3(P.x, CONFIG.player.eyeHeight, P.z);
  const d = Math.hypot(x - P.x, z - P.z);
  if (d < 0.05) return true;
  const dir = new THREE.Vector3((x - P.x) / d, 0, (z - P.z) / d);
  const hit = ctx.world.raycast(eye, dir, d);
  return !hit || hit.dist >= d - 0.02;
}

// ---- the frame and its parts --------------------------------------------------------------------------

test('parts: called in list order; built once, entered at every start, stepped after the run has followed the player, left once', () => {
  const log = [];
  const make = (name, extra = {}) => (ctx, host) => ({
    name,
    build(chapter) { log.push(`${name}.build(${chapter.id})`); },
    enter(chapter, payload) { log.push(`${name}.enter(${chapter.id},${payload.tag},${host.run.state},${host.run.zone})`); },
    leave() { log.push(`${name}.leave`); },
    step(dt) { log.push(`${name}.step(${host.run.time.toFixed(3)})`); if (extra.step) extra.step(host, dt); },
    snapshot() { return { is: name, playing: host.playing }; },
  });
  let endNow = false;
  const s = stage({ parts: [make('a'), make('b', { step: (host) => { if (endNow) host.finish(); } }), make('c')] });
  assert.deepEqual(s.campaign.parts.map((p) => p.name), ['a', 'b', 'c']);
  assert.equal(s.campaign.part('b').name, 'b');
  assert.equal(s.campaign.part('nobody'), null);
  assert.deepEqual(log, [], 'a part does nothing until a chapter is built');

  s.games.enter('campaign');
  s.campaign.enter({ tag: 1 });
  assert.deepEqual(log, ['a.build(c1)', 'b.build(c1)', 'c.build(c1)', 'a.enter(c1,1,playing,shelterA)', 'b.enter(c1,1,playing,shelterA)', 'c.enter(c1,1,playing,shelterA)']);
  log.length = 0;
  s.campaign.step(0.25);
  assert.deepEqual(log, ['a.step(0.250)', 'b.step(0.250)', 'c.step(0.250)'], 'the run\'s clock has moved before the parts step');
  const snap = s.campaign.snapshot();
  assert.deepEqual([snap.a, snap.b, snap.c], [{ is: 'a', playing: true }, { is: 'b', playing: true }, { is: 'c', playing: true }]);
  assert.equal(snap.state, 'playing');

  // A part that ends the run ends the step: the parts after it are not called.
  log.length = 0;
  endNow = true;
  s.campaign.step(0.25);
  assert.deepEqual(log, ['a.step(0.500)', 'b.step(0.500)']);
  assert.deepEqual([s.campaign.snapshot().state, s.ended.length, s.ended[0].done], ['done', 1, true]);
  assert.equal(s.campaign.snapshot().a.playing, false);
  log.length = 0;
  s.campaign.step(0.25);
  assert.deepEqual(log, [], 'no part steps in a run that has ended');

  // The second start builds nothing; leaving calls every part once.
  endNow = false;
  s.campaign.enter({ tag: 2 });
  assert.deepEqual(log, ['a.enter(c1,2,playing,shelterA)', 'b.enter(c1,2,playing,shelterA)', 'c.enter(c1,2,playing,shelterA)']);
  log.length = 0;
  s.games.enter('wave');
  assert.deepEqual(log, ['a.leave', 'b.leave', 'c.leave']);
  s.campaign.step(0.25);
  assert.deepEqual(log, ['a.leave', 'b.leave', 'c.leave']);
});

test('parts: an end asked for from inside an event is carried out before anything else in the next step', () => {
  const log = [];
  let hostOf = null;
  const s = stage({ parts: [(ctx, host) => { hostOf = host; return { name: 'p', step() { log.push('step'); } }; }] });
  hostOf.endAtNextStep('failed');
  assert.equal(s.campaign.snapshot().state, 'none', 'no run: nothing to end');
  s.start();
  s.campaign.step(STEP);
  hostOf.endAtNextStep('failed');
  assert.equal(s.campaign.snapshot().state, 'playing');
  s.campaign.step(STEP);
  assert.deepEqual([s.campaign.snapshot().state, s.campaign.snapshot().failed, log.length], ['failed', true, 1], 'the part did not step in the step that ended the run');
});

test('parts: the list of a run is checkpoint, use, doors, gate, bus, squad, film, road, specials, items, survivor, touch, guide, omens, sound, coach, squadtalk, squadblip, tidy; leaving asks the HUD for a fresh play HUD, once', () => {
  const s = stage();
  assert.deepEqual(s.campaign.parts.map((p) => p.name), ['checkpoint', 'use', 'doors', 'gate', 'bus', 'squad', 'film', 'road', 'specials', 'items', 'survivor', 'touch', 'guide', 'omens', 'sound', 'coach', 'squadtalk', 'squadblip', 'tidy']);
  assert.equal(s.campaign.botKind, 'shooter');
  let asked = 0;
  s.start();
  s.games.enter('wave');                         // no HUD yet (main.js makes it after the campaign): nothing to ask
  s.ctx.hud = { freshPlay() { asked += 1; } };
  s.start();
  s.run(0.5);
  assert.equal(asked, 0, 'not while the run is on');
  s.games.enter('wave');
  assert.equal(asked, 1);
});

// ---- the road: order of calls ---------------------------------------------------------------------------

test('road: in a step the fields follow first, then the director is asked with the threat gauged, then its orders are placed', () => {
  const s = stage();
  s.start();
  const road = s.road();
  const c = s.campaign.chapter;
  const log = [];
  const wrap = (object, name, label, note) => {
    const real = object[name];
    object[name] = (...args) => { log.push(note ? `${label}${note(...args)}` : label); return real.apply(object, args); };
  };
  wrap(c.fields, 'update', 'fields.update');
  wrap(road.director, 'update', 'director.update', (dt, inputs) => `(hunt ${inputs.survivors[0].hunt}, near ${inputs.survivors[0].near}, awake ${inputs.awake}, alive ${inputs.alive}, close ${inputs.close}, at ${inputs.survivors[0].z}, pending ${inputs.pending})`);
  wrap(road.spawns, 'take', 'spawns.take');
  wrap(road.spawns, 'update', 'spawns.update');
  wrap(s.ctx.zombies, 'spawn', 'zombies.spawn', (type, x, z, mods, opts) => `(${opts.dormant ? 'asleep' : 'awake'})`);
  wrap(s.ctx.zombies, 'remove', 'zombies.remove');
  // The first step of a run: the Standers near the start are placed, after the orders had their turn.
  s.campaign.step(STEP);
  assert.deepEqual(log.slice(0, 4), ['fields.update', 'director.update(hunt 0, near 0, awake 0, alive 0, close 0, at 13, pending 0)', 'spawns.take', 'spawns.update']);
  assert.ok(log.length > 4 && log.slice(4).every((line) => line === 'zombies.spawn(asleep)'), log.slice(4).join(' '));

  // One awake walker 5 m from the player and one asleep beside it: the director hears of the first
  // only, counted in the step it is asked (the path field has followed the player by then).
  s.player.pos.set(0, 0, -20);
  s.ctx.zombies.spawn('walker', 0, -25, undefined, { rise: false });
  s.ctx.zombies.spawn('walker', 3, -24, undefined, { rise: false, dormant: true });
  for (let i = 0; i < 15; i++) s.campaign.step(STEP);
  const alive = s.ctx.zombies.count;
  // (Which lamps the Lamp-Snuffer goes for is the seed's: where it is on its way already, it is awake too.)
  const awake = 1 + (s.campaign.part('specials').alive('snuffer') ? 1 : 0);
  log.length = 0;
  s.campaign.step(STEP);
  assert.deepEqual(log.slice(0, 4), ['fields.update', `director.update(hunt 1, near 1, awake ${awake}, alive ${alive}, close 1, at -20, pending 0)`, 'spawns.take', 'spawns.update']);

  // A cull beat: the removal is the last thing in its step, after the orders and the Standers.
  s.player.pos.set(0, 0, -250);
  const far = s.ctx.zombies.spawn('walker', 0, -20, undefined, { rise: false });
  for (let i = 0; i < 60 * 12 && s.ctx.zombies.list.includes(far); i++) { log.length = 0; s.campaign.step(STEP); }
  assert.equal(s.ctx.zombies.list.includes(far), false);
  assert.equal(log[log.length - 1], 'zombies.remove');
  assert.deepEqual([log[0], log[2], log[3]], ['fields.update', 'spawns.take', 'spawns.update']);
  assert.ok(log.indexOf('zombies.remove') > log.lastIndexOf('zombies.spawn(asleep)'));
});

// ---- the road: the first shutter ---------------------------------------------------------------------------

test('road: the director rests in the first shelter until the chain of its shutter has been worked, and starts in that step', () => {
  const s = stage();
  s.start();
  const road = s.road();
  s.run(5);
  assert.equal(road.director.resting, true, 'five seconds inside: it rests');
  assert.deepEqual(s.names('campaign:door'), []);
  assert.deepEqual(s.names('campaign:state'), []);
  assert.equal(s.campaign.snapshot().road.resting, true);
  assert.equal(s.campaign.snapshot().road.spawned, 0);
  // At the threshold, with the shutter down: still nothing.
  s.player.pos.set(0, 0, 7.6);
  s.run(1);
  assert.equal(road.director.resting, true, 'the shutter is down');
  // Beside the chain, standing: 0.4 s and the chain's 3 s later the shutter is up (test/campaign-doors.test.js).
  const chain = s.campaign.chapter.level.doors.shutterA.chain;
  s.player.pos.set(chain.stand.x, 0, chain.stand.z);
  s.run(3.3);
  assert.equal(road.director.resting, true, 'the chain is not yet pulled through');
  assert.deepEqual(s.of('campaign:door'), []);
  s.run(0.2);
  assert.deepEqual(s.of('campaign:door'), [{ id: 'shutterA', kind: 'shutter', step: 1, open: true }]);
  assert.equal(road.director.resting, false, 'the same step: the doors are called before the road');
  const states = s.of('campaign:state');
  assert.deepEqual([states.length, states[0].state, states[0].why], [1, 'quiet', 'shutter']);
  assert.equal(s.campaign.snapshot().doors.opened, true);
  // Out, back inside and out again: reported once, and the director does not start over.
  s.player.pos.set(0, 0, 5);
  s.run(1);
  s.player.pos.set(0, 0, 13);
  s.run(1);
  s.player.pos.set(0, 0, 5);
  s.run(1);
  assert.equal(s.of('campaign:door').length, 1);
  assert.equal(s.of('campaign:state').length, 1);
  assert.equal(road.director.resting, false, 'a shelter is no way to switch the director off');
  // A door event that is no opening shutter starts nothing; one in the next run does again.
  s.start();
  s.events.emit('campaign:door', { id: 'gate', kind: 'gate', step: 2, open: true });
  s.events.emit('campaign:door', { id: 'shutterA', kind: 'shutter', step: 0, open: false });
  s.step();
  assert.equal(road.director.resting, true);
  s.events.emit('campaign:door', { id: 'shutterA', kind: 'shutter', step: 1, open: true });
  s.step();
  assert.equal(road.director.resting, false, 'the real doors need only send the event');
});

// ---- the road: ordered zombies ----------------------------------------------------------------------------

test('road: what the director orders is created standing on a place the eye cannot reach, with its type\'s own numbers', () => {
  const s = stage({ seed: 11, god: true });
  s.start();
  const road = s.road();
  const created = [];
  s.events.on('zombie:spawn', ({ zombie }) => {
    created.push({ type: zombie.type, health: zombie.maxHealth, asleep: zombie.dormant, seen: bodyInView(s.ctx, zombie.pos.x, zombie.pos.z, zombie.radius), at: `${zombie.pos.x}, ${zombie.pos.z}`, state: zombie.state, d: Math.hypot(zombie.pos.x - s.player.pos.x, zombie.pos.z - s.player.pos.z) });
  });
  // Stand on the county road, then on Old Street, and let the director work.
  // The director of this script is the one without the first tide's wait and without Dreads
  // that pass: three stands of 90 s are to bring tides, and where their bodies land is the test.
  withDirector(RULES_OFF, () => {
    for (const [x, z, seconds] of [[0, -30, 90], [0, -100, 90], [14, -140, 90]]) {
      s.player.pos.set(x, 0, z);
      s.run(seconds);
    }
  });
  const ordered = created.filter((c) => !c.asleep);
  assert.ok(ordered.length >= 10, `${ordered.length} ordered zombies in 270 s`);
  assert.equal(s.of('campaign:spawn').length, ordered.length);
  for (const c of created) {
    assert.equal(c.seen, false, `${c.type} created in view at ${c.at}`);
    assert.equal(c.state, 'chase', 'on its feet at once: no climb out of the ground');
    assert.equal(c.health, CONFIG.zombies[c.type].health, 'no wave modifier');
  }
  for (const c of ordered) assert.ok(c.d >= 10, `ordered ${c.d.toFixed(1)} m away`);
  for (const e of s.of('campaign:spawn')) {
    assert.ok(['ahead', 'behind'].includes(e.side) && ['dread', 'tide', 'stuck'].includes(e.why) && ['cell', 'entry'].includes(e.via), JSON.stringify(e));
  }
  // A tide's warning went out 3 s before its first zombie, with the side it comes from.
  const tides = s.heard.filter((h) => h.name === 'campaign:tide');
  assert.ok(tides.length >= 1, 'a tide in 270 s');
  for (const t of tides) {
    assert.equal(t.e.seconds, D.tide.warn);
    assert.ok(['ahead', 'behind'].includes(t.e.side));
    const first = s.heard.find((h) => h.name === 'campaign:spawn' && h.e.why === 'tide' && h.time >= t.time);
    if (first) assert.ok(first.time - t.time >= D.tide.warn - 2 * STEP, `the first of the tide ${(first.time - t.time).toFixed(2)} s after its warning`);
  }
  assert.deepEqual(road.snapshot().tides.map((t) => t.index), tides.map((t) => t.e.index));
  // Every change of the director's state left as an event, each from the state before it.
  const states = s.of('campaign:state');
  assert.ok(states.length >= 4);
  for (let i = 1; i < states.length; i++) assert.equal(states[i].from, states[i - 1].state);
  assert.equal(road.snapshot().refused, 0);
});

test('sight: a body is seen when any part of it shows: a shoulder round a corner, a strip through a slit', async () => {
  const { createBodySight } = await import('../src/campaign/sight.js');
  const box = (minX, maxX, minZ, maxZ, more = {}) => ({ minX, maxX, minZ, maxZ, minY: 0, maxY: 3, solid: true, active: true, ...more });
  const level = { colliders: [box(-5, 0, -1, 1)] };
  const sees = createBodySight(level, 0.5);
  // An eye at (0, 10) looks south at a body 10 m beyond a wall that ends at x 0.
  assert.equal(sees(-3, -10, 0, 10), false, 'well behind the wall');
  assert.equal(sees(3, -10, 0, 10), true, 'in the open');
  assert.equal(sees(-0.3, -10, 0, 10), true, 'its middle is covered, its shoulder is not');
  assert.equal(sees(-0.7, -10, 0, 10), false, 'all of it is covered');
  // A second wall leaves a slit 0.2 m wide: a strip of a body behind it shows, though the middle
  // and both edges are covered.
  level.colliders.push(box(0.2, 5, -1, 1));
  assert.equal(sees(0.2, -10, 0.1, 10), true, 'a strip through the slit');
  assert.equal(sees(3, -10, 0, 10), false, 'behind the second wall');
  // The slit closed: two walls that meet leave nothing to see through.
  level.colliders[1] = box(0, 5, -1, 1);
  assert.equal(sees(0, -10, 0, 10), false, 'two walls that meet');
  // What is lower than the eye, or switched off, covers nothing.
  level.colliders = [box(-5, 5, -1, 1, { maxY: 1.2 })];
  assert.equal(sees(0, -10, 0, 10), true, 'over a low wall');
  level.colliders = [box(-5, 5, -1, 1, { active: false })];
  assert.equal(sees(0, -10, 0, 10), true, 'through an open door');

  // In the real chapter: wherever the test says "hidden", no line from the eye to any point of
  // the body is free (40 points across it, by the world's own raycast).
  const s = stage();
  s.start();
  const real = createBodySight(s.campaign.chapter.level, 0.5);
  const rand = mulberry32(99);
  const nav = s.campaign.chapter.fields.route;
  let hidden = 0;
  let shown = 0;
  for (let i = 0; i < 3000; i++) {
    const ax = -30 + rand() * 60; const az = -280 + rand() * 300;
    const bx = ax + (rand() - 0.5) * 80; const bz = az + (rand() - 0.5) * 80;
    if (!nav.isWalkable(ax, az) || !nav.isWalkable(bx, bz)) continue;
    if (real(ax, az, bx, bz)) { shown += 1; continue; }
    hidden += 1;
    s.player.pos.set(bx, 0, bz);
    const d = Math.hypot(bx - ax, bz - az);
    for (let k = 0; k <= 40; k++) {
      const t = -0.5 + k / 40;
      const x = ax + (-(bz - az) / d) * t; const z = az + ((bx - ax) / d) * t;
      assert.equal(inView(s.ctx, x, z), false, `a body at (${ax.toFixed(2)}, ${az.toFixed(2)}) is called hidden from (${bx.toFixed(2)}, ${bz.toFixed(2)}), but a point ${t.toFixed(3)} m off its middle is in view`);
    }
  }
  assert.ok(hidden > 150 && shown > 100, `${hidden} hidden and ${shown} shown of the pairs tried`);
});

// ---- the road: Standers -----------------------------------------------------------------------------------

/** True where a body can stand clear of every wall: the place and half a metre to each side are open ground. */
function open(s, x, z) {
  const nav = s.campaign.chapter.fields.route;
  return nav.isWalkable(x, z) && nav.isWalkable(x + 0.5, z) && nav.isWalkable(x - 0.5, z) && nav.isWalkable(x, z + 0.5) && nav.isWalkable(x, z - 0.5);
}

/** A run in which the player stands at (x, z) with the director switched on and every nearby Stander placed. */
function withStanders(x, z, seed = 3) {
  const s = stage({ seed, god: true });
  s.start();
  s.player.pos.set(x, 0, z);
  s.step();
  return s;
}

test('road: Standers are created asleep on their spots, hidden from the player, each facing its nearest burning lamp', () => {
  const s = withStanders(0, -5);
  const level = s.campaign.chapter.level;
  const made = s.of('campaign:stander');
  assert.ok(made.length >= 3 && made.length <= D.standers.max, `${made.length} Standers within 80 m of the way`);
  const road = s.road();
  assert.equal(road.sleepers.length, made.length);
  for (const st of road.sleepers) {
    const spot = level.spots.dormant[st.index];
    assert.deepEqual([st.x, st.z], [spot.x, spot.z]);
    assert.equal(road.draws.standers[st.index], st.type, 'the director\'s draw says which spots are taken, and by what');
    assert.ok(Math.abs(spot.metres - s.campaign.snapshot().metres) <= D.standers.create);
    const z = st.zombie;
    assert.deepEqual([z.alive, z.dormant, z.state, z.type], [true, true, 'chase', st.type]);
    assert.equal(inView(s.ctx, st.x, st.z), false, 'created out of sight');
    const face = standerFacing(level, spot.x, spot.z);
    assert.ok(face.lamp >= 0);
    assert.ok(Math.abs(z.yaw - face.yaw) < 1e-9 && Math.abs(z.fx - face.dirX) < 1e-9 && Math.abs(z.fz - face.dirZ) < 1e-9, 'it looks at its lamp');
  }
  // They stand: a second of the horde's time moves none of them and wakes none.
  const before = road.sleepers.map((st) => [st.zombie.pos.x, st.zombie.pos.z, st.zombie.yaw]);
  for (let i = 0; i < 60; i++) s.ctx.zombies.update(STEP);
  assert.deepEqual(road.sleepers.map((st) => [st.zombie.pos.x, st.zombie.pos.z, st.zombie.yaw]), before);
  assert.equal(s.campaign.snapshot().road.asleep, made.length);
  assert.equal(s.campaign.snapshot().road.awake, 0);
});

test('road: a Stander wakes when a survivor is very near, or in its view with nothing in between', () => alone(() => {
  const s = withStanders(0, -5);
  const road = s.road();
  const wake = D.standers.wake;
  const st = road.sleepers[0];
  // Behind it, just outside the near radius: it sleeps. A step nearer: it wakes.
  s.player.pos.set(st.x - st.dirX * (wake.near + 0.3), 0, st.z - st.dirZ * (wake.near + 0.3));
  s.step();
  assert.equal(st.zombie.dormant, true, 'behind its back at 4.3 m');
  s.player.pos.set(st.x - st.dirX * (wake.near - 0.3), 0, st.z - st.dirZ * (wake.near - 0.3));
  s.step();
  assert.equal(st.zombie.dormant, false);
  assert.deepEqual(s.of('campaign:wake').map((e) => [e.why, e.index]), [['near', st.index]]);
  assert.equal(s.of('zombie:wake').length, 1);
  assert.equal(road.sleepers.includes(st), false);

  // In front of another, inside 10 m and inside its 120 degrees: it wakes by sight; at the same
  // distance to its side, outside the 120 degrees, it does not. The test looks for a Stander with
  // open ground on both places and nobody else near them.
  let done = false;
  const stations = [[0, -62], [-3, -128], [20, -160], [0, -200], [0, -234]];
  for (let k = 0; k < 40 && !done; k++) {
    const t = withStanders(stations[k % stations.length][0], stations[k % stations.length][1], 5 + k);
    const road2 = t.road();
    for (const a of road2.sleepers) {
      const r = 6;
      const x = a.x + a.dirX * r;
      const z = a.z + a.dirZ * r;
      const ang = (100 * Math.PI) / 180;
      const sx = a.x + (a.dirX * Math.cos(ang) - a.dirZ * Math.sin(ang)) * r;
      const sz = a.z + (a.dirZ * Math.cos(ang) + a.dirX * Math.sin(ang)) * r;
      if (!open(t, x, z) || !open(t, sx, sz)) continue;
      const alone = (px, pz) => road2.sleepers.every((o) => o === a || Math.hypot(o.x - px, o.z - pz) > wake.view + 0.5);
      if (!alone(x, z) || !alone(sx, sz)) continue;
      t.player.pos.set(sx, 0, sz);
      if (!inView(t.ctx, a.x, a.z)) continue;
      t.player.pos.set(x, 0, z);
      if (!inView(t.ctx, a.x, a.z)) continue;
      t.player.pos.set(sx, 0, sz);
      t.step();
      assert.equal(a.zombie.dormant, true, 'beside it at 6 m, outside its 120 degrees: it sleeps');
      t.player.pos.set(x, 0, z);
      t.step();
      assert.equal(a.zombie.dormant, false, 'in its view at 6 m');
      assert.deepEqual(t.of('campaign:wake').map((e) => [e.why, e.index]), [['view', a.index]]);
      done = true;
      break;
    }
  }
  assert.ok(done, 'a Stander with open ground in front of it and beside it was found');
}));

test('road: a Stander does not see through a wall', () => alone(() => {
  // For every Stander near the start of Old Street the test looks for a place inside its view
  // distance that the eye cannot reach, turns the Stander to face that place (to take the angle
  // out of it), and puts the player there: it sleeps on.
  const s = withStanders(0, -62, 7);
  const road = s.road();
  const wake = D.standers.wake;
  let tested = 0;
  for (const st of road.sleepers.slice()) {
    for (let a = 0; a < 16; a++) {
      const ang = (a / 16) * Math.PI * 2;
      const x = st.x + Math.cos(ang) * (wake.view - 1);
      const z = st.z + Math.sin(ang) * (wake.view - 1);
      if (!open(s, x, z)) continue;
      if (road.sleepers.some((o) => o !== st && Math.hypot(o.x - x, o.z - z) <= wake.view + 0.5)) continue;
      s.player.pos.set(x, 0, z);
      if (inView(s.ctx, st.x, st.z)) continue;
      st.dirX = Math.cos(ang);
      st.dirZ = Math.sin(ang);
      s.step();
      assert.equal(st.zombie.dormant, true, `Stander ${st.index} sleeps: a wall stands between it and (${x.toFixed(1)}, ${z.toFixed(1)})`);
      tested += 1;
      break;
    }
  }
  assert.ok(tested >= 1, 'at least one Stander had a hidden place inside its view distance');
  assert.deepEqual(s.of('campaign:wake'), []);
}));

test('road: a Stander that is hurt wakes, and its neighbours within 5 m wake 0.4 s after it', () => {
  // Spots 19 and 20, at (-11, -97) and (-9, -94), stand 3.6 m apart in the clinic's yard. A seed is
  // looked for in which both are taken.
  let s = null;
  for (let seed = 1; seed < 60 && !s; seed++) {
    const t = stage({ seed, god: true });
    t.start();
    const drawn = t.road().draws.standers;
    if (drawn[19] && drawn[20]) s = t;
  }
  assert.ok(s, 'a seed with both spots taken');
  s.player.pos.set(0, 0, -62);
  s.step();
  const road = s.road();
  const a = road.sleepers.find((st) => st.index === 19);
  const b = road.sleepers.find((st) => st.index === 20);
  assert.ok(a && b, 'both stand');
  const others = road.sleepers.filter((st) => st !== a && st !== b && Math.hypot(st.x - a.x, st.z - a.z) > D.standers.wake.chain && Math.hypot(st.x - b.x, st.z - b.z) > D.standers.wake.chain);
  // A blow that does not kill: the horde wakes it and says so; the road starts the chain.
  s.ctx.zombies.damage(a.zombie, 10, { source: 'bullet' });
  assert.equal(a.zombie.dormant, false);
  assert.deepEqual(s.of('campaign:wake').map((e) => [e.why, e.index]), [['hurt', 19]]);
  assert.equal(b.zombie.dormant, true, 'the neighbour sleeps on for a moment');
  s.run(D.standers.wake.chainDelay - 0.1);
  assert.equal(b.zombie.dormant, true, '0.3 s later it still sleeps');
  s.run(0.15);
  assert.equal(b.zombie.dormant, false, '0.45 s later it is awake');
  assert.deepEqual(s.of('campaign:wake').map((e) => [e.why, e.index]), [['hurt', 19], ['chain', 20]]);
  for (const st of others) assert.equal(st.zombie.dormant, true, `Stander ${st.index}, farther than 5 m, sleeps`);
  assert.deepEqual(s.campaign.snapshot().road.woke, { near: 0, view: 0, hurt: 1, shot: 0, chain: 1 });
});

test('road: a shot within 12 m of a Stander wakes it, one farther off does not; a Stander killed in its sleep wakes nobody', () => {
  const s = withStanders(0, -5);
  const road = s.road();
  const st = road.sleepers[0];
  const far = D.standers.wake.shot + 0.5;
  s.events.emit('weapon:fire', { weaponId: 'pistol', muzzle: new THREE.Vector3(st.x + far, 1.5, st.z), dir: new THREE.Vector3(), hitZombie: false });
  assert.equal(st.zombie.dormant, true, 'a shot 12.5 m away');
  const near = D.standers.wake.shot - 0.5;
  s.events.emit('weapon:fire', { weaponId: 'pistol', muzzle: new THREE.Vector3(st.x + near, 1.5, st.z), dir: new THREE.Vector3(), hitZombie: false });
  assert.equal(st.zombie.dormant, false, 'a shot 11.5 m away');
  const woke = s.of('campaign:wake');
  assert.ok(woke.length >= 1 && woke.every((e) => e.why === 'shot') && woke.some((e) => e.index === st.index));
  for (const other of road.sleepers) assert.ok(Math.hypot(other.x - (st.x + near), other.z - st.z) > D.standers.wake.shot, 'whoever still sleeps stood farther from the shot');

  // Killed outright in its sleep: no wake event of the horde, no chain, and the record is gone.
  const t = withStanders(0, -5, 4);
  const road2 = t.road();
  const victim = road2.sleepers[0];
  const count = road2.sleepers.length;
  t.ctx.zombies.damage(victim.zombie, 1000, { source: 'bullet', headshot: true });
  assert.equal(victim.zombie.alive, false);
  assert.equal(road2.sleepers.length, count - 1);
  t.run(1);
  assert.deepEqual(t.of('campaign:wake'), []);
  assert.deepEqual(t.of('zombie:wake'), []);
  assert.equal(road2.sleepers.length >= count - 1, true);
});

// ---- the road: left behind --------------------------------------------------------------------------------

test('road: what is left behind is removed without a trace: 60 m behind and unseen for 10 s, or with no way to anybody for 2 s', () => {
  const s = stage({ seed: 2, god: true });
  s.start();
  // The player stands in the market's north door; the director is left resting so that nothing
  // else walks (the test never crosses the shelter's threshold).
  s.player.pos.set(18, 0, -161);
  s.run(0.3);
  const fields = s.campaign.chapter.fields;
  const here = s.campaign.snapshot().metres;
  const lost = s.ctx.zombies.spawn('walker', 0, -30, undefined, { rise: false });          // beyond the path field's 72 m
  const sleeper = s.ctx.zombies.spawn('walker', -5, -33, undefined, { rise: false, dormant: true });
  const behind = s.ctx.zombies.spawn('walker', 1, -101, undefined, { rise: false, dormant: true });
  const near = s.ctx.zombies.spawn('walker', 12, -124, undefined, { rise: false, dormant: true });
  const back = (z) => here - fields.metresAt(z.pos.x, z.pos.z);
  assert.ok(!Number.isFinite(fields.bySurvivor[0].distanceTo(0, -30)), 'no path field reaches the first');
  assert.ok(back(behind) > 62 && fields.bySurvivor[0].distanceTo(1, -101) < 72, `the third is ${back(behind).toFixed(0)} m behind, inside the path field`);
  assert.ok(back(near) < 58, `the fourth is ${back(near).toFixed(0)} m behind`);
  s.heard.length = 0;
  const pass = (seconds) => { for (let i = 0, n = Math.round(seconds * 60); i < n; i++) s.campaign.step(STEP); };
  pass(1.4);
  assert.equal(s.ctx.zombies.list.includes(lost), true, '1.4 s: the lost one is still there');
  pass(1.2);
  assert.equal(s.ctx.zombies.list.includes(lost), false, '2.6 s: it is gone');
  assert.deepEqual(s.of('campaign:cull').map((e) => [e.why, e.type, e.asleep]), [['lost', 'walker', false]]);
  pass(D.behind.unseen - 2.6 - 1);
  assert.ok(s.ctx.zombies.list.includes(behind) && s.ctx.zombies.list.includes(sleeper), 'nine seconds: the two far behind are still there');
  pass(2);
  assert.equal(s.ctx.zombies.list.includes(behind), false, 'the one 60 m behind is gone');
  assert.equal(s.ctx.zombies.list.includes(sleeper), false, 'and so is the one still farther back');
  assert.equal(s.ctx.zombies.list.includes(near), true, 'the one nearer than 60 m is not');
  const mine = s.of('campaign:cull').filter((e) => (e.x === -5 && e.z === -33) || (e.x === 1 && e.z === -101));
  assert.deepEqual(mine.map((e) => [e.why, e.asleep]), [['behind', true], ['behind', true]]);
  assert.deepEqual(s.names('zombie:killed'), [], 'no death, no corpse, no event of the horde');
  assert.equal(s.campaign.snapshot().road.removed.lost, 1);
  assert.equal(s.campaign.snapshot().road.removed.behind, s.of('campaign:cull').length - 1);

  // In sight, however far behind, it stays: the long straight of the county road.
  const t = stage({ seed: 2, god: true });
  t.start();
  t.player.pos.set(0, 0, -58);
  t.campaign.step(STEP);                         // a run that is beyond the first shutter has it open
  const seen = t.ctx.zombies.spawn('walker', 0, 12, undefined, { rise: false, dormant: true });
  assert.equal(inView(t.ctx, 0, 12), true, 'the shop is in view down the road');
  for (let i = 0; i < 60 * (D.behind.unseen + 3); i++) t.campaign.step(STEP);
  assert.equal(t.ctx.zombies.list.includes(seen), true);
});

// (The companions' guns reach nowhere here: one of them has a line to the runner the test holds, and would shoot it.)
test('road: a zombie that hunts without moving, unseen, is taken out and one of its kind is ordered again from a hidden place', () => gunless(() => {
  const R = CONFIG.campaign.road.stuck;
  const s = stage({ seed: 2, god: true });
  s.start();
  s.player.pos.set(0, 0, -100);
  s.run(0.3);
  // A runner the test holds in the west back lane, 30 m of path away, behind the houses.
  const held = s.ctx.zombies.spawn('runner', -19, -112, undefined, { rise: false });
  assert.equal(inView(s.ctx, -19, -112), false);
  s.heard.length = 0;
  // (The horde hands the record out again to the next zombie, so "gone" is read from the event.)
  const gone = () => s.of('campaign:cull').length > 0;
  const pass = (seconds) => { for (let i = 0, n = Math.round(seconds * 60); i < n; i++) { if (!gone()) held.pos.set(-19, 0, -112); s.campaign.step(STEP); } };
  pass(R.window + R.after - 1);
  assert.equal(gone(), false, 'seven seconds: still there');
  assert.ok(s.campaign.snapshot().road.stuckSeconds >= R.after - 1.6, `${s.campaign.snapshot().road.stuckSeconds} zombie-seconds counted as stuck`);
  pass(1.6);
  assert.deepEqual(s.of('campaign:cull').map((e) => [e.why, e.type, e.x, e.z]), [['stuck', 'runner', -19, -112]], 'gone after two seconds of standing and six more');
  s.run(8);                       // the horde moves again: the new one runs to its prey
  const again = s.of('campaign:spawn');
  assert.deepEqual(again.map((e) => [e.type, e.why]), [['runner', 'stuck']], 'a runner again, placed like any ordered zombie');
  assert.deepEqual(s.names('zombie:killed'), []);
  // One the player can see is left where it is, however long it stands.
  const t = stage({ seed: 2, god: true });
  t.start();
  t.player.pos.set(0, 0, -100);
  t.run(0.3);
  const watched = t.ctx.zombies.spawn('walker', 0, -120, undefined, { rise: false });
  assert.equal(inView(t.ctx, 0, -120), true);
  for (let i = 0; i < 60 * 12; i++) { watched.pos.set(0, 0, -120); t.campaign.step(STEP); }
  assert.equal(t.ctx.zombies.list.includes(watched), true);
  assert.deepEqual(t.of('campaign:cull').filter((e) => e.why === 'stuck'), []);
}));

// ---- whole walks ---------------------------------------------------------------------------------------------

/**
 * A walk of the whole chapter in Node: a player who follows the route field at `speed` and, twice a
 * second, kills the nearest awake zombie within 10 m. What shuts the way is worked as a person
 * works it: the first shutter's chain by standing beside it, the gate's control box with the use
 * control and a wait at the box until the gate may be passed, the last shutter's chain from
 * inside. Returns what the run sent and counted.
 */
function walk(seed, { speed = 2.2, max = 420, watch = null, each = null } = {}) {
  const random = Math.random;
  Math.random = mulberry32(seed + 1000);          // the horde's looks draw from here; seeded so that a walk repeats
  try {
    const s = stage({ seed, god: true });
    s.start();
    if (watch) watch(s);                           // a test's own listeners, on before the first step
    const c = s.campaign.chapter;
    const dir = { x: 0, z: 0 };
    const log = [];
    let most = 0;
    let killIn = 0;
    const cast = new Set();
    let seen = 0;
    let seenByMate = 0;
    s.events.on('zombie:spawn', ({ zombie }) => {
      cast.add(zombie.type);
      if (bodyInView(s.ctx, zombie.pos.x, zombie.pos.z, zombie.radius)) seen += 1;
      // The same from where each companion stands.
      for (const mate of s.ctx.survivors.slice(1)) {
        if (bodyInView(s.ctx, zombie.pos.x, zombie.pos.z, zombie.radius, mate.pos)) seenByMate += 1;
      }
    });
    for (const name of CAMPAIGN_EVENTS) {
      s.events.on(name, (e) => log.push(`${s.campaign.snapshot().time.toFixed(3)} ${name} ${JSON.stringify(e)} p=${s.campaign.snapshot().progress.toFixed(4)}`));
    }
    let steps = 0;
    const doors = c.level.doors;
    const box = c.level.events.find((e) => e.kind === 'gate');
    const gate = s.campaign.part('gate');
    const hall = c.level.zones.find((z) => z.id === doors.shutterB.chain.zone);
    const P = s.player.pos;
    /** Straight to a place at the walk's speed; true when the body is there. */
    const to = (x, z) => {
      const d = Math.hypot(x - P.x, z - P.z);
      if (d < 0.05) return true;
      const k = Math.min(1, (speed * STEP) / d);
      P.x += (x - P.x) * k;
      P.z += (z - P.z) * k;
      return false;
    };
    while (s.campaign.snapshot().state === 'playing' && steps < max * 60) {
      s.ctx.input.state.use = false;
      const G = CONFIG.campaign.events.gate;
      if (doors.shutterA.step === 0) {
        to(doors.shutterA.chain.stand.x, doors.shutterA.chain.stand.z);            // and stand there
      } else if (gate.clock.state === 'idle' && c.fields.metresAt(P.x, P.z) > box.metres - 8) {
        if (to(box.x, box.z + 1)) s.ctx.input.state.use = true;
      } else if (doors.gate.step < G.passFrom && P.z > -232 && c.fields.metresAt(P.x, P.z) > box.metres - 8) {
        to(box.x, box.z + 1);                                                      // waiting by the box
      } else if (P.z < hall.maxZ - 0.5 && P.z > hall.minZ) {
        to(doors.shutterB.chain.stand.x, doors.shutterB.chain.stand.z);
      } else if (doors.gate.step < doors.gate.steps && P.z > -234 && P.z < -229 && Math.abs(P.x) > 0.2) {
        to(0, P.z);                                                                // to the middle of the opening
      } else {
        c.fields.route.sampleDir(P.x, P.z, dir);
        P.x += dir.x * speed * STEP;
        P.z += dir.z * speed * STEP;
      }
      s.step();
      steps += 1;
      if (each) each(s);
      if (s.ctx.zombies.count > most) most = s.ctx.zombies.count;
      killIn -= STEP;
      if (killIn <= 0) {
        killIn = 0.5;
        let best = null;
        let bestD = 10;
        for (const z of s.ctx.zombies.list) {
          const d = Math.hypot(z.pos.x - s.player.pos.x, z.pos.z - s.player.pos.z);
          if (z.alive && !z.dormant && d < bestD) { bestD = d; best = z; }
        }
        if (best) s.ctx.zombies.damage(best, 1000, { source: 'bullet' });
      }
    }
    return { log, most, cast, seen, seenByMate, snap: s.campaign.snapshot(), tally: s.campaign.part('squad').tally(), draws: s.ctx.draws, seconds: steps / 60 };
  } finally {
    Math.random = random;
  }
}

test('road: over whole walks the cast is four types by the way, never a Butcher or a Horde King, never more than 24 alive', () => alone(() => endsInTheHall(() => {
  const T = D.tide;
  const types = new Set();
  let tides = 0;
  for (const seed of [1, 2, 3]) {
    const w = walk(seed);
    assert.equal(w.snap.state, 'done', `seed ${seed}: arrived after ${w.seconds.toFixed(0)} s`);
    assert.ok(w.most <= CONFIG.campaign.aliveCap, `seed ${seed}: ${w.most} alive at once`);
    assert.equal(w.seen, 0, `seed ${seed}: bodies created with their middle or an edge in view`);
    assert.equal(w.snap.road.mostAlive, w.most);
    assert.equal(w.snap.road.refused, 0);
    for (const type of w.cast) {
      types.add(type);
      assert.ok(CONFIG.campaign.road.types.includes(type), `seed ${seed}: a ${type} on the road`);
    }
    for (const line of w.log) {
      const m = / campaign:spawn (\{.*\}) p=([\d.]+)$/.exec(line);
      if (!m) continue;
      const e = JSON.parse(m[1]);
      const p = Number(m[2]);
      if (e.type === 'spitter') assert.ok(p >= T.spitterFrom, `seed ${seed}: a Lobber at progress ${p}`);
      if (e.type === 'exploder') assert.ok(p >= T.exploderFrom, `seed ${seed}: a Burster at progress ${p}`);
      if (e.why === 'dread') assert.ok(['walker', 'runner'].includes(e.type));
    }
    tides += w.snap.road.tides.length;
    // One Lobber and one Burster a tide at most.
    for (const t of w.snap.road.tides) assert.ok(t.total >= T.solo.base && t.total <= T.solo.base + T.solo.perProgress);
    assert.ok(w.snap.road.standing >= 10 && w.snap.road.standing <= 47, `seed ${seed}: ${w.snap.road.standing} Standers stood`);
  }
  assert.ok(tides >= 3, `${tides} tides in three walks`);
  assert.ok(!types.has('brute') && !types.has('boss'));
  assert.ok(types.has('walker') && types.has('runner'), 'walkers and runners came');
})));

// ---- the squad on whole walks (its own rules are in test/campaign-squad.test.js) ------------------------

test('squad: over whole walks the companions come along on their own feet: nobody stands in a solid or is put anywhere, nothing is created in view of one, and all four are hunted', () => endsInTheHall(() => {
  const hunted = [0, 0, 0, 0];
  let seen = 0;
  let created = 0;
  for (const seed of [1, 2, 3]) {
    let checks = 0;
    let far = 0;
    let calm = 0;
    const w = walk(seed, {
      watch(s) { s.events.on('zombie:spawn', () => { created += 1; }); },
      each(s) {
        const P = s.player.pos;
        // Who lies on the ground is left where they lie, and somebody goes back for them: how far
        // the companions keep up is read while nobody has been down for 3 s, and of the living.
        calm = s.ctx.survivors.some((b) => b.alive && b.downed) ? 0 : calm + STEP;
        for (const b of s.ctx.survivors.slice(1)) {
          if (b.alive && calm > 3) far = Math.max(far, Math.hypot(b.pos.x - P.x, b.pos.z - P.z));
          for (const c of s.campaign.chapter.level.colliders) {
            assert.ok(!(c.solid && c.active !== false && b.pos.x > c.minX && b.pos.x < c.maxX && b.pos.z > c.minZ && b.pos.z < c.maxZ), `${b.id} at (${b.pos.x.toFixed(2)}, ${b.pos.z.toFixed(2)}) is in a solid`);
          }
          checks += 1;
        }
      },
    });
    assert.equal(w.snap.state, 'done', `seed ${seed}: arrived, everybody through the gate and inside the hall`);
    assert.equal(w.seen, 0, `seed ${seed}: bodies created in the player's view`);
    seen += w.seenByMate;
    assert.ok(checks > 1000);
    assert.ok(far < CONFIG.campaign.squad.sprintBeyond, `seed ${seed}: the farthest a companion was from the player: ${far.toFixed(1)} m`);
    assert.deepEqual(w.snap.squad.map((m) => m.id), ['you', 'zhou', 'hui', 'shitou']);
    w.snap.squad.forEach((m, i) => { hunted[i] += m.hunted; });
    assert.deepEqual(w.tally.map((t) => [t.placed, t.shortened, t.walled]), [[0, 0, 0], [0, 0, 0], [0, 0, 0]], `seed ${seed}`);
  }
  assert.ok(created > 100, `${created} bodies created in three walks`);
  assert.equal(seen, 0, 'bodies created with their middle or an edge in a companion\'s view');
  const all = hunted.reduce((a, b) => a + b, 0);
  assert.ok(all > 100, `${all.toFixed(0)} zombie-seconds of hunting`);
  for (let i = 0; i < 4; i++) assert.ok(hunted[i] / all > 0.05, `survivor ${i} was hunted ${(100 * hunted[i] / all).toFixed(0)} % of the zombie-seconds`);
}));

test('road: the same seed gives the same run, event for event; another seed gives another', () => {
  const a = walk(5, { max: 200 });
  const b = walk(5, { max: 200 });
  assert.ok(a.log.length > 40, `${a.log.length} campaign events`);
  assert.deepEqual(b.log, a.log);
  assert.equal(b.draws, a.draws, 'and drew as many numbers from the run\'s stream');
  assert.deepEqual(b.snap.road, a.snap.road);
  const c = walk(6, { max: 200 });
  assert.notDeepEqual(c.log, a.log);
});

// ---- the first tide's wait, and the Dreads that pass (src/campaign/pacing.js) -----------------------------------

/** A walk with numbers of the director's two rules changed for it (withDirector). */
const walkWith = (seed, numbers, options) => withDirector(numbers, () => walk(seed, options));

test('road: the first tide of a walk is warned after 45 m and 40 s of the chapter\'s clock, and the snapshot says where and when', () => {
  const F = D.tide.firstAfter;
  assert.deepEqual(F, { metres: 45, clock: 40 });
  for (const seed of [1, 2, 3]) {
    let warned = null;
    const w = walkWith(seed, { pass: 0 }, {
      max: 200,
      watch: (s) => s.events.on('campaign:tide', (e) => { if (!warned) { const c = s.campaign.snapshot(); warned = { clock: c.clock, time: c.time, metres: e.metres }; } }),
    });
    const told = w.snap.road.director;
    assert.ok(warned, `seed ${seed}: a tide in 200 s`);
    // The walk is 2.2 m a second, so the 45 m are behind it long before the 40 s: the clock is what it waits for.
    assert.ok(warned.metres >= F.metres && warned.clock >= F.clock - 1e-9, `seed ${seed}: warned at ${warned.metres.toFixed(1)} m with ${warned.clock.toFixed(2)} s on the clock`);
    assert.ok(warned.time > warned.clock + 3, 'the clock is the chapter\'s, which the shutter started, not the seconds since the run was entered');
    assert.ok(Math.abs(told.firstTide.clock - warned.clock) < 1e-9 && Math.abs(told.firstTide.metres - warned.metres) < 1e-9, JSON.stringify(told.firstTide));
    assert.equal(told.breaks, 0);
    assert.equal(told.passes, 0);
    assert.equal(w.snap.road.tides[0].clock, told.firstTide.clock);
  }
  // With the wait switched off the same walks are warned sooner in at least one of three.
  let sooner = 0;
  for (const seed of [1, 2, 3]) {
    const w = walkWith(seed, { pass: 0, firstAfter: { metres: 0, clock: 0 } }, { max: 200 });
    if (w.snap.road.director.firstTide.clock < F.clock) sooner += 1;
    assert.equal(w.snap.road.director.breaks, 0);
  }
  assert.ok(sooner >= 1, `${sooner} of three walks were warned before 40 s without the rule`);
});

test('road: a Dread that passes is told as the state\'s change with why "pass"; no tide is sent for it, and the snapshot counts it', () => {
  // The chance at 1: the first Dread of a walk passes, the second is a tide, the third passes.
  const w = walkWith(4, { pass: 1 }, { max: 240 });
  const events = w.log.map((line) => { const m = /^([\d.]+) (campaign:\w+) (\{.*\}) p=/.exec(line); return { time: Number(m[1]), name: m[2], e: JSON.parse(m[3]) }; });
  const state = events.filter((x) => x.name === 'campaign:state');
  const passed = state.filter((x) => x.e.why === 'pass');
  assert.ok(passed.length >= 1, `${passed.length} Dreads passed`);
  assert.equal(w.snap.road.director.passes, passed.length);
  for (const x of passed) assert.deepEqual([x.e.state, x.e.from], ['quiet', 'dread']);
  // The first Dread's end: the state's change, and nothing a tide sends, until the next Dread.
  const first = state.findIndex((x) => x.e.from === 'dread');
  assert.equal(state[first].e.why, 'pass');
  const until = state[first + 1].time;
  const between = events.filter((x) => x.time >= state[first].time && x.time < until);
  assert.deepEqual(between.filter((x) => x.name === 'campaign:tide'), []);
  assert.deepEqual(between.filter((x) => x.name === 'campaign:spawn' && x.e.why === 'tide'), []);
  assert.deepEqual(between.filter((x) => x.name === 'campaign:state').map((x) => x.e.state), ['quiet']);
  // One warning for every tide of the walk, and a tide for every state 'tide'.
  assert.equal(events.filter((x) => x.name === 'campaign:tide').length, w.snap.road.tides.length);
  assert.equal(state.filter((x) => x.e.state === 'tide').length, w.snap.road.tides.length);
  // Never twice running: between two Dreads that passed there is a tide.
  const ends = state.filter((x) => x.e.from === 'dread' && (x.e.state === 'tide' || x.e.why === 'pass')).map((x) => x.e.why === 'pass');
  for (let i = 1; i < ends.length; i++) assert.ok(!(ends[i] && ends[i - 1]), 'two Dreads passed running');
  // The lamps dip for a warning and for nothing else (src/campaign/omens.js counts its warnings).
  assert.equal(w.snap.omens.warnings, w.snap.road.tides.length);
});

test('road: with both rules off a walk draws from the run\'s stream what it drew before there were rules; with the chance on, more', () => {
  const a = walkWith(5, RULES_OFF, { max: 200 });
  const b = walkWith(5, RULES_OFF, { max: 200 });
  assert.deepEqual(b.log, a.log);
  assert.equal(b.draws, a.draws);
  assert.deepEqual(a.snap.road.director.passes, 0);
  const on = walkWith(5, { pass: 0.25, firstAfter: { metres: 0, clock: 0 } }, { max: 200 });
  assert.notEqual(on.draws, a.draws, 'the question whether a Dread passes is one draw');
});

// ---- the wave game ---------------------------------------------------------------------------------------------

test('road: outside a campaign run its listeners do nothing and draw nothing', () => {
  const s = stage();
  const z = s.ctx.zombies.spawn('walker', 3, 3, undefined, { rise: false, dormant: true });
  s.ctx.draws = 0;
  s.heard.length = 0;
  s.events.emit('weapon:fire', { weaponId: 'pistol', muzzle: new THREE.Vector3(3, 1.5, 4), dir: new THREE.Vector3(), hitZombie: false });
  s.events.emit('campaign:door', { id: 'shutterA', kind: 'shutter', step: 1, open: true });
  s.events.emit('player:died', {});
  s.campaign.step(STEP);
  assert.equal(z.dormant, true);
  assert.equal(s.ctx.draws, 0);
  assert.deepEqual(s.names('campaign:'), ['campaign:door'], 'only the event the test sent itself');
  assert.equal(s.campaign.snapshot().state, 'none');
  // After a visit the same holds: the road has let go of the chapter.
  s.start();
  s.run(1);
  s.games.enter('wave');
  s.ctx.zombies.reset();
  const again = s.ctx.zombies.spawn('walker', 3, 3, undefined, { rise: false, dormant: true });
  s.ctx.draws = 0;
  s.heard.length = 0;
  s.events.emit('weapon:fire', { weaponId: 'pistol', muzzle: new THREE.Vector3(3, 1.5, 4), dir: new THREE.Vector3(), hitZombie: false });
  assert.equal(s.ctx.draws, 0);
  s.ctx.zombies.damage(again, 5, { source: 'bullet' });       // the horde wakes it and says so; the road is not listening
  assert.equal(again.dormant, false);
  assert.deepEqual(s.names('campaign:'), []);
});

test('road: a chapter\'s path grid refuses to send a stuck zombie underground', () => {
  const s = stage();
  const arenaNav = s.ctx.nav;
  s.start();
  s.step();
  assert.equal(s.ctx.nav.pickSpawn(0, 0, {}), null);
  assert.equal(s.campaign.snapshot().road.reEmerge, 1);
  // A door moves: the grid is a new one, and it refuses as well.
  s.campaign.setDoor('gate', 0);
  s.step();
  assert.equal(s.ctx.nav.pickSpawn(0, 0, {}), null);
  s.games.enter('wave');
  assert.equal(s.ctx.nav, arenaNav, 'the arena\'s grid is its own, untouched');
  assert.equal(arenaNav.pickSpawn, undefined);
});

// ---- the bots ----------------------------------------------------------------------------------------------------

/** A bot in a run of the stage, with a gun that is always loaded. */
function withBot(kind, seed = 1) {
  const s = stage({ seed, god: true });
  s.ctx.weapons = { current: { id: 'pistol', mag: 12, reserve: Infinity, reloading: false, def: CONFIG.weapons.pistol } };
  s.start();
  s.campaign.botKind = kind;
  const st = s.ctx.input.state;
  const tick = () => { s.campaign.bot(STEP); const fired = st.fire; s.step(); return fired; };
  return { ...s, st, tick };
}

test('bot: the kinds are shooter, idle and thumbs; every bot walks, only the idle bot has no trigger', () => {
  assert.deepEqual(BOT_KINDS, ['shooter', 'idle', 'thumbs']);
  // The phone player has the shooter's habits, every one, in the same order.
  assert.deepEqual(HABITS.filter((h) => h.bots.includes('thumbs')), HABITS.filter((h) => h.bots.includes('shooter')));
  assert.ok(HABITS.every((h) => h.bots.every((b) => BOT_KINDS.includes(b)) && typeof h.make === 'function'));
  const names = (kind) => {
    const s = stage();
    const bot = createBot(s.ctx, () => null, () => kind);
    return HABITS.filter((h) => h.bots.includes(kind)).length + (bot ? 0 : 1);
  };
  assert.equal(names('idle'), 6, 'lying still for a lift, what the film wants, the chains, the gate, the bus at the end of the yard, the way');
  assert.ok(names('shooter') >= 7);
  assert.deepEqual(HABITS.filter((h) => h.bots.includes('idle')).map((h) => h.make({}, {}).name), ['lie', 'film', 'chain', 'gate', 'bus', 'walk']);
  assert.deepEqual(HABITS.filter((h) => !h.bots.includes('idle')).map((h) => h.make({}, { rand: () => 0.5 }).name), ['reload', 'medicine', 'hands', 'mole', 'speaker', 'board', 'gong', 'fight', 'careful', 'lift', 'fuse', 'take']);
  // The order they are tried in: a companion on the ground comes after the fight and before
  // anything that lies near; a thing that lies near comes before a chain and the gate. Out of the
  // Gong-Beater's light comes before a fight that is not at arm's length.
  assert.deepEqual(HABITS.map((h) => h.make({}, { rand: () => 0.5 }).name), ['reload', 'medicine', 'hands', 'mole', 'speaker', 'board', 'gong', 'fight', 'careful', 'lie', 'lift', 'fuse', 'take', 'film', 'chain', 'gate', 'bus', 'walk']);
});

test('bot: the idle bot walks past an awake zombie and never fires; the shooter stops and shoots it', () => {
  for (const kind of ['idle', 'shooter']) {
    const s = withBot(kind);
    s.player.pos.set(0, 0, -20);
    s.player.yaw = 0;                                   // looking north, the way the road runs
    s.ctx.zombies.spawn('walker', 0, -32, undefined, { rise: false });
    let fired = 0;
    let turnedMost = 0;
    let moved = 0;
    let lastYaw = s.player.yaw;
    for (let i = 0; i < 90; i++) {
      const before = s.player.pos.z;
      if (s.tick()) fired += 1;
      // The stand-in player does not walk by itself: the controls are read as main.js's player would.
      const sin = Math.sin(s.player.yaw);
      const cos = Math.cos(s.player.yaw);
      s.player.pos.x += (cos * s.st.moveX - sin * s.st.moveY) * CONFIG.player.walkSpeed * STEP;
      s.player.pos.z += (-sin * s.st.moveX - cos * s.st.moveY) * CONFIG.player.walkSpeed * STEP;
      moved += Math.abs(s.player.pos.z - before);
      turnedMost = Math.max(turnedMost, Math.abs(s.player.yaw - lastYaw) / STEP);
      lastYaw = s.player.yaw;
    }
    assert.ok(turnedMost <= 4.5 + 1e-6, `${kind}: the view turned at ${turnedMost.toFixed(2)} rad/s at most`);
    if (kind === 'idle') {
      assert.equal(fired, 0, 'the idle bot never fires');
      assert.ok(moved > 5, 'and walks on');
      assert.equal(s.campaign.botStats.shots, 0);
    } else {
      assert.ok(fired >= 2 && fired <= 8, `the shooter pulled the trigger ${fired} times in 1.5 s`);
      assert.equal(s.campaign.botStats.shots, fired);
      assert.equal(s.campaign.botStats.habit, 'fight');
      assert.ok(moved < 4, `and stood to shoot after its reaction time (moved ${moved.toFixed(1)} m)`);
    }
  }
});

test('bot: the shooter does not fire at what it cannot see, and never two steps running', () => {
  const s = withBot('shooter');
  // A walker behind the west row of Old Street's houses, 15 m away through the wall.
  s.player.pos.set(0, 0, -100);
  s.player.yaw = Math.PI / 2;                            // looking west, at the wall
  const hidden = s.ctx.zombies.spawn('walker', -19, -100, undefined, { rise: false, dormant: true });
  hidden.dormant = false;                               // awake, and held where it is by the test
  let fired = 0;
  let last = false;
  for (let i = 0; i < 120; i++) {
    hidden.pos.set(-19, 0, -100);
    const f = s.tick();
    assert.ok(!(f && last), 'a pull lasts one step, and the finger comes up before the next');
    last = f;
    if (f) fired += 1;
  }
  assert.equal(inView(s.ctx, -19, -100), false);
  assert.equal(fired, 0);
});

/**
 * The careful habit alone, with what it asks of a bot answered by the test: one sleeper 20 m up the
 * road in plain view, a loaded gun in the hand. `crosshair()`: does the mark lie under the sights in
 * this step; `finger()`: does a round leave when the habit pulls. Steps of 1/60 s.
 */
async function carefulAlone(crosshair, finger) {
  const { createCareful } = await import('../src/campaign/bot/careful.js');
  const sleeper = (id, z) => ({ id, pos: { x: 0, y: 0, z } });
  const one = sleeper(1, -20);
  const pulls = [];
  const me = {
    asleep: [{ z: one, d: 20, seen: true }], chapter: { fields: { metresAt: (x, z) => -z } },
    eye: { x: 0, y: 1.6, z: 0 }, stats: { sniped: 0, gaveUp: 0 }, time: 0,
    sights() {}, turn() {}, rand: () => 0.5, aimError: (own) => own,
    onMark: () => crosshair(), pull: (mark) => { const out = finger(); pulls.push([mark.id, out]); return out; },
  };
  const ctx = {
    weapons: { current: { mag: 5, reloading: false } }, player: { pos: { x: 0, y: 0, z: 0 }, yaw: 0, pitch: 0 },
    zombies: { getHeadPosition: (z, out) => out.set(z.pos.x, 1.6, z.pos.z) },
  };
  const habit = createCareful(ctx, me);
  /** Steps for `seconds`; the steps the habit took (it stood and aimed). */
  const run = (seconds) => { let took = 0; for (let i = 0; i < Math.round(seconds * 60); i++) if (habit.step(1 / 60)) took += 1; return took; };
  return { habit, me, one, sleeper, pulls, run };
}

test('bot: a sleeper aimed at for sleeperPatience seconds with no round fired at it is left for the try, and the way goes on; a round at it begins the count again; a new try forgets; 0 never gives one up', async () => {
  const B = CONFIG.campaign.bot;
  assert.equal(B.sleeperPatience, 6);
  const careful = HABITS.find((h) => h.make.name === 'createCareful');
  assert.deepEqual(careful.bots, ['shooter', 'thumbs'], 'the mouse player and the phone player have the same habit');
  // The crosshair never comes to lie on it (a head over a car's roof, for a thumb): 6 s, and no longer.
  let s = await carefulAlone(() => false, () => true);
  assert.equal(s.run(5.9), 354, 'it stands and aims for the first 5.9 s');
  assert.equal(s.me.stats.gaveUp, 0);
  assert.equal(s.run(0.2), 5, 'and at 6 s it gives the step away');
  assert.deepEqual([s.me.stats.gaveUp, s.me.stats.sniped, s.pulls.length], [1, 0, 0]);
  assert.equal(s.run(30), 0, 'that one is left for the rest of the try');
  assert.equal(s.me.stats.gaveUp, 1, 'and given up once');
  // Another sleeper is still its to try, for its own 6 s.
  const two = s.sleeper(2, -22);
  s.me.asleep = [{ z: s.one, d: 20, seen: true }, { z: two, d: 22, seen: true }];
  assert.equal(s.run(7), 359);
  assert.equal(s.me.stats.gaveUp, 2);
  // A new try: both are tried again.
  s.habit.reset();
  assert.equal(s.run(1), 60);
  // On the mark, but the round does not leave (the thumb is not on the button): no round was fired at it, so it is left as well.
  s = await carefulAlone(() => true, () => false);
  assert.equal(s.run(8), 359);
  assert.ok(s.pulls.length > 0 && s.pulls.every((p) => p[1] === false));
  assert.deepEqual([s.me.stats.gaveUp, s.me.stats.sniped], [1, 0]);
  // Rounds leave for it: each begins the count again, and it is never left (a round every 0.6 s for a minute).
  s = await carefulAlone(() => true, () => true);
  assert.equal(s.run(60), 3600);
  assert.ok(s.me.stats.sniped > 50, `${s.me.stats.sniped} rounds`);
  assert.equal(s.me.stats.gaveUp, 0);
  // One round after 5 s of aiming, then nothing: 6 s more from that round, not 1.
  let on = false;
  s = await carefulAlone(() => on, () => true);
  assert.equal(s.run(5), 300);
  on = true;
  assert.equal(s.run(0.5), 30);
  assert.equal(s.me.stats.sniped, 1);
  on = false;
  assert.equal(s.run(5.5), 330, 'still aiming 5.5 s after the round');
  const more = s.run(1);
  assert.ok(more >= 24 && more <= 29, `and given up 6 s after the round, not 6 s after the first look: ${more} steps more`);
  assert.equal(s.me.stats.gaveUp, 1);
  // The seconds are those it aimed at that one: time away (a fight) does not count, and what was aimed before does.
  s = await carefulAlone(() => false, () => true);
  assert.equal(s.run(4), 240);
  const list = s.me.asleep;
  s.me.asleep = [];
  assert.equal(s.run(20), 0);
  s.me.asleep = list;
  assert.equal(s.run(1.9), 114);
  assert.equal(s.run(0.3), 5);
  assert.equal(s.me.stats.gaveUp, 1);
  // With 0 the bot of the prologue: it never gives one up.
  B.sleeperPatience = 0;
  try {
    s = await carefulAlone(() => false, () => true);
    assert.equal(s.run(120), 7200);
    assert.equal(s.me.stats.gaveUp, 0);
  } finally { B.sleeperPatience = 6; }
  // And with 2.5: after 2.5 s.
  B.sleeperPatience = 2.5;
  try {
    s = await carefulAlone(() => false, () => true);
    assert.equal(s.run(4), 149);
    assert.equal(s.me.stats.gaveUp, 1);
  } finally { B.sleeperPatience = 6; }
});

test('bot: the shooter stops for a Stander it sees ahead, raises the sights and fires single rounds at its head', () => {
  const s = withBot('shooter', 3);
  s.player.pos.set(0, 0, -5);
  s.step();
  const road = s.road();
  // A Stander of the test's own, asleep in the middle of the road 18 m ahead, in plain view.
  const z = s.ctx.zombies.spawn('walker', 0, -40, undefined, { rise: false, dormant: true });
  s.player.pos.set(0, 0, -22);
  s.player.yaw = 0;
  let fired = 0;
  let aimed = 0;
  let moved = 0;
  for (let i = 0; i < 150; i++) {
    if (s.tick()) fired += 1;
    if (s.st.ads) aimed += 1;
    moved += Math.hypot(s.st.moveX, s.st.moveY);
    if (fired === 1) break;
  }
  assert.equal(fired, 1, 'one round');
  assert.ok(aimed >= 20, `the sights were up for ${aimed} steps before it`);
  assert.equal(s.campaign.botStats.sniped, 1);
  assert.equal(s.campaign.botStats.habit, 'careful');
  // Where it aimed: within a head's width of the head, at 18 m.
  const head = new THREE.Vector3();
  s.ctx.zombies.getHeadPosition(z, head);
  const eye = s.player.getEyePosition(new THREE.Vector3());
  const want = Math.atan2(-(head.x - eye.x), -(head.z - eye.z));
  assert.ok(Math.abs(s.player.yaw - want) < 0.03, `aim off by ${Math.abs(s.player.yaw - want).toFixed(4)} rad`);
  assert.ok(road.sleepers.length >= 0);
});
