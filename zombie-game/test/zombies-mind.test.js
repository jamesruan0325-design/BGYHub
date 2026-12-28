// Infected that think for themselves (src/minds.js, src/zombies.js), run in Node: the real zombie
// system in a small stand-in for the rest of the game, with brains of the test's own. What it pins:
// nobody with a brain is made while that brain is not registered; the brain is asked once a step
// with the tools, and everything in the tools does what src/minds.js says of it; under the ground
// nothing hits it and nothing is drawn of it but its heap; what of a blow counts is the brain's to
// say; and neither its making, its thinking, a hit on it nor its death draws a number of the run's
// random stream or of Math.random, so that whether it is there moves no other draw.
// Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CONFIG } from '../src/config.js';
import { createEvents } from '../src/events.js';
import { createZombies } from '../src/zombies.js';
import { isApart, isShy, isUnder, sparesTrigger } from '../src/minds.js';

const STEP = 1 / 60;
const OWN = CONFIG.campaign.zombies;
const near = (a, b, by) => Math.abs(a - b) <= by;

/** A horde with one survivor at the origin (and more at `others`), and the brains a test hands it. */
function scene(brains = {}, others = []) {
  const events = createEvents();
  const heard = [];
  const emit = events.emit;
  events.emit = (name, payload) => { heard.push(name); return emit.call(events, name, payload); };
  const body = (x, z) => ({
    pos: new THREE.Vector3(x, 0, z), vel: new THREE.Vector3(), alive: true, onGround: true, downed: false,
    radius: CONFIG.player.radius, hits: [], damage(amount) { this.hits.push(amount); return amount; }, knockback() {},
  });
  const ctx = {
    config: CONFIG, events, scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(),
    quality: CONFIG.quality.low, state: { mode: 'playing' }, draws: 0,
    rng: () => { ctx.draws += 1; return 0.5; },
    player: body(0, 0), world: null, nav: null, explode() {},
  };
  ctx.survivors = [ctx.player, ...others.map((p) => body(p[0], p[1]))];
  if (brains) ctx.zombieBrains = brains;
  const zombies = createZombies(ctx);
  ctx.zombies = zombies;
  const run = (seconds) => { for (let i = 0, n = Math.round(seconds / STEP); i < n; i++) zombies.update(STEP); };
  let s = 99;
  const rng = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  const put = (type, x, z) => zombies.spawn(type, x, z, null, { rng });
  const count = (g) => ctx.scene.children[0].children.filter((o) => o.isInstancedMesh)[g].count;
  return { ctx, events, heard, zombies, run, put, count };
}
/** Runs `play` and says how often Math.random was asked meanwhile. */
function drawsOf(play) {
  const was = Math.random;
  let n = 0;
  Math.random = () => { n += 1; return 0.5; };
  try { play(); } finally { Math.random = was; }
  return n;
}
const DOWN = { x: 0, y: -1, z: 0 };
const AHEAD = { x: 0, y: 0, z: -1 };

test('mind: without its brain nobody of the journey\'s three is made, and the horde\'s own have no mind', () => {
  for (const brains of [null, {}]) {
    const s = scene(brains);
    for (const type of ['mole', 'gong', 'snuffer']) assert.equal(s.put(type, 0, -5), null, type);
    const walker = s.zombies.spawn('walker', 0, -5, null, { rise: false });
    assert.equal(walker.mind, null);
    assert.deepEqual([isUnder(walker), isShy(walker), isApart(walker), sparesTrigger(walker)], [false, false, false, false]);
    assert.equal(s.zombies.tools, null, 'and no tool is made');
  }
  // A brain of one is no brain of another.
  const s = scene({ gong: { think() {} } });
  assert.equal(s.put('mole', 0, -5), null);
  assert.ok(s.put('gong', 0, -5));
});

test('mind: the flags of the three definitions: the Gong-Beater is never auto-fired at, is left alone and is not counted; the Mole is not counted; the Lamp-Snuffer is like any other', () => {
  const idle = { think() {} };
  const s = scene({ mole: idle, gong: idle, snuffer: idle });
  const flags = (type) => { const z = s.put(type, 0, -9); return [sparesTrigger(z), isShy(z), isApart(z), isUnder(z)]; };
  assert.deepEqual(flags('gong'), [true, true, true, false]);
  assert.deepEqual(flags('mole'), [false, false, true, false]);
  assert.deepEqual(flags('snuffer'), [false, false, false, false]);
  for (const id of ['mole', 'gong', 'snuffer']) {
    assert.equal(OWN[id].brain, id);
    assert.equal(OWN[id].staggerChance, 0, `${id}: a blow staggers nobody whose brain decides that, and draws no number`);
    assert.equal(CONFIG.zombies[id], undefined, `${id} is no type of the wave game's`);
  }
});

test('mind: the brain is asked once a step with the zombie, the step and the tools; it hunts nobody, and no word is said of its making', () => {
  const asked = [];
  const s = scene({ snuffer: { think(z, dt, tools) { asked.push([z, dt, tools]); } } }, [[4, 0]]);
  const z = s.put('snuffer', 0, -5);
  assert.deepEqual(s.heard, [], 'no zombie:spawn: no earth flies and nothing is heard where it begins');
  assert.equal(z.mind.id, 'snuffer');
  assert.deepEqual(z.mind.own, {});
  s.run(0.5);
  assert.equal(asked.length, 30);
  for (const [who, dt, tools] of asked) assert.ok(who === z && dt === STEP && tools === s.zombies.tools);
  assert.equal(z.prey, -1);
  assert.deepEqual([z.pos.x, z.pos.z], [0, -5], 'and stands where it is while its brain says nothing');
  s.ctx.zombieBrains = {};
  s.run(0.5);
  assert.equal(asked.length, 30, 'a brain that is taken away leaves it standing');
});

test('mind: whether one is there moves no draw of the run: its making, its thinking, a hit, a head shot\'s death and its going draw nothing of ctx.rng or of Math.random', () => {
  const s = scene({
    mole: { think(z, dt, t) { t.toward(z, 0, 20, 3); t.sink(z, 0.9, 1); t.heap(z, 1.8); t.mound(z.pos.x, z.pos.z, 0.7, 2); t.dust(z.pos.x, z.pos.z, 1); t.draw(z); } },
    gong: { think(z, dt, t) { if (!t.acting(z)) t.act(z, 'stroke', 0.2); } },
    snuffer: { think(z, dt, t) { t.leave(z); } },
  });
  let made = null;
  const own = drawsOf(() => {
    made = ['mole', 'gong', 'snuffer'].map((type, i) => s.put(type, i * 4, -8));
    s.run(1);
    s.zombies.damage(made[1], 20, { source: 'bullet', headshot: false, dir: AHEAD, point: made[1].pos });
    s.zombies.damage(made[1], 200, { source: 'bullet', headshot: true, dir: AHEAD, point: made[1].pos });
    s.run(1);
  });
  assert.equal(own, 0, 'Math.random');
  assert.equal(s.ctx.draws, 0, 'the run\'s stream');
  assert.equal(made[1].alive, false);
  assert.equal(made[1].headless, false, 'it keeps its head');
  assert.equal(made[2].mind, null, 'and the third has gone');
  // A walker does draw: the measure measures.
  assert.ok(drawsOf(() => { s.zombies.spawn('walker', 0, -12, null, { rise: false }); }) > 0 && s.ctx.draws > 0);
});

test('mind: two of one kind made with the same stream are the same body, and a stream of its own is what draw() gives', () => {
  const first = scene({ gong: { think() {} } });
  const second = scene({ gong: { think() {} } });
  const a = first.put('gong', 3, -4);
  const b = second.put('gong', 3, -4);
  assert.deepEqual([a.scale, a.speed, a.seedA, a.phase, ...a.col], [b.scale, b.speed, b.seedA, b.phase, ...b.col]);
  assert.equal(first.zombies.tools.draw(a), second.zombies.tools.draw(b));
});

test('tools: toward() and along() walk at the speed that is given and say how far it still is; without them it stands', () => {
  let go = true;
  let left = 0;
  const s = scene({ snuffer: { think(z, dt, t) { if (go) left = t.toward(z, 0, -40, 6.5); } } });
  const z = s.put('snuffer', 0, -10);
  z.yaw = 0; z.fx = 0; z.fz = -1;
  s.run(2);
  assert.ok(near(-z.pos.z, 10 + 13, 1), `2 s at 6.5 m/s: ${(-z.pos.z - 10).toFixed(2)} m`);
  assert.ok(near(left, 40 + z.pos.z, 0.2));
  const at = z.pos.z;
  go = false;
  s.run(1);
  const slid = at - z.pos.z;
  s.run(1);
  assert.ok(slid < 1.5 && near(z.pos.z, at - slid, 0.02), 'it comes to a stand');

  // A field: the direction it gives, its metres; where it knows no way, no step.
  const asked = [];
  const field = { sampleDir(x, zz, out) { asked.push([x, zz]); out.x = 1; out.z = 0; return true; }, distanceTo: () => 7.5 };
  const lost = { sampleDir(x, zz, out) { out.x = 0; out.z = -1; return false; }, distanceTo: () => Infinity };
  let use = field;
  const got = [];
  const f = scene({ mole: { think(m, dt, t) { got.push(t.along(m, use, 4)); } } });
  const m = f.put('mole', 0, -10);
  f.run(1.5);
  assert.ok(m.pos.x > 3.5 && near(m.pos.z, -10, 0.6), `along +x: (${m.pos.x.toFixed(2)}, ${m.pos.z.toFixed(2)})`);
  assert.ok(asked.length === 90 && got.every((v) => v === 7.5));
  use = lost;
  f.run(1);
  const stood = m.pos.x;
  got.length = 0;
  f.run(1);
  assert.ok(near(m.pos.x, stood, 0.03) && near(m.pos.z, -10, 0.6), 'no way: no step');
  assert.ok(got.every((v) => v === Infinity));
});

test('tools: face() turns it without a step and says how much is left; quick() turns it faster; place() puts it down at once', () => {
  let left = null;
  let quick = 1;
  const s = scene({ gong: { think(z, dt, t) { left = t.face(z, 10, z.pos.z); if (quick !== 1) t.quick(z, quick, 1); } } });
  const z = s.put('gong', 0, -10);
  const turnedAfter = (seconds) => { z.yaw = 0; z.fx = 0; z.fz = -1; s.run(seconds); return left; };
  const slow = turnedAfter(0.3);
  quick = 3;
  const fast = turnedAfter(0.3);
  assert.ok(fast < slow - 0.2, `${fast} and ${slow} rad left`);
  s.run(3);
  assert.ok(near(z.yaw, -Math.PI / 2, 0.02) && left < 0.02, 'it faces +x');
  assert.deepEqual([z.pos.x, z.pos.z], [0, -10]);
  s.zombies.tools.place(z, 5, 6, 1);
  assert.deepEqual([z.pos.x, z.pos.z, z.yaw], [5, 6, 1]);
});

test('tools: sink(): it goes down and comes up in the seconds given; whole() is where nothing of it is left above, and there no ray, no blast and no blow finds it', () => {
  let depth = 0;
  let seconds = 1;
  let togo = 0;
  const s = scene({ mole: { think(z, dt, t) { togo = t.sink(z, depth, seconds); } } });
  const z = s.put('mole', 0, -10);
  s.run(0.1);
  assert.equal(z.mind.depth, 0);
  const ray = () => s.zombies.raycast({ x: 0, y: 1.2, z: 0 }, AHEAD, 30);
  assert.ok(ray() && ray().zombie === z);
  depth = 0.8;
  s.run(0.5);
  assert.ok(near(z.mind.depth, 0.4, 0.03) && near(togo, 0.4, 0.03), `half way: ${z.mind.depth}`);
  s.run(0.7);
  assert.equal(z.mind.depth, 0.8);
  assert.equal(togo, 0);
  assert.ok(near(z.bodyTop, z.height - 2 * z.def.headRadius - 0.8, 1e-9), 'what of the body can be hit is lower by as much');
  assert.equal(s.zombies.raycast({ x: 0.36, y: 0.9, z: 0 }, AHEAD, 30), null, 'a round at the height its chest had goes over it');
  assert.ok(s.zombies.raycast({ x: 0.3, y: 0.3, z: 0 }, AHEAD, 30), 'one at what still shows does not');
  assert.equal(isUnder(z), false);

  depth = s.zombies.tools.whole(z);
  seconds = 0.6;
  s.run(0.8);
  assert.equal(isUnder(z), true);
  for (const y of [0.05, 0.3, 1, 1.7]) assert.equal(s.zombies.raycast({ x: 0, y, z: 0 }, AHEAD, 30), null, `a ray at ${y} m`);
  assert.equal(s.zombies.raycast({ x: 0, y: 3, z: -10 }, DOWN, 30), null, 'a ray from above');
  const had = z.health;
  s.zombies.damageRadius({ x: 0, y: 0.1, z: -10 }, 4, 500, { source: 'explosion' });
  s.zombies.damage(z, 500, { source: 'bullet' });
  assert.equal(z.health, had, 'neither a blast over it nor a blow');
  // Up again: it can be hit, and a blast at its side reaches it.
  depth = 0.8;
  s.run(0.8);
  assert.equal(isUnder(z), false);
  s.zombies.damageRadius({ x: 0, y: 0.1, z: -9 }, 4, 100, { source: 'explosion' });
  assert.ok(z.health < had);
});

test('tools: nothing is drawn of one under the ground but its heap; the heap travels with it, and a mound stays', () => {
  const BLOB = 4;
  const HEAD = 2;
  let heap = 0;
  const s = scene({ mole: { think(z, dt, t) { t.sink(z, 9, 0); t.heap(z, heap); } } });
  s.run(0.1);
  assert.equal(s.count(BLOB), 0);
  s.put('mole', 0, -10);
  s.run(0.1);
  assert.deepEqual([s.count(HEAD), s.count(BLOB)], [0, 0], 'nothing');
  heap = 1.8;
  s.run(0.1);
  assert.deepEqual([s.count(HEAD), s.count(BLOB)], [0, 2], 'a hump and the lower one before it');
  s.zombies.tools.mound(1, -8, 0.7, 1);
  s.run(0.3);
  assert.equal(s.count(BLOB), 3);
  s.run(1);
  assert.equal(s.count(BLOB), 2, 'the mound has settled');
  // Its walk is its own: no body holds it up and it pushes none.
  const walker = s.zombies.spawn('walker', 0, -10, null, { rise: false, dormant: true });
  s.run(0.5);
  assert.deepEqual([walker.pos.x, walker.pos.z], [0, -10], 'whoever stands over it is not moved');
});

test('tools: act() plays a motion of its own figure: it lands once, in the step it was told to; Infinity holds until rest(); a motion it does not have is an error', () => {
  const landed = [];
  let t = 0;
  const s = scene({ gong: { think(z, dt, tools) { t += dt; if (tools.landed(z)) landed.push(t); } } });
  const z = s.put('gong', 0, -10);
  const tools = s.zombies.tools;
  tools.act(z, 'stroke', 0.4, 0.2, 0.3);
  assert.equal(tools.acting(z), 'stroke');
  s.run(1.5);
  assert.equal(landed.length, 1);
  assert.ok(near(landed[0], 0.4, STEP * 1.01), `it landed at ${landed[0]}`);
  assert.equal(tools.acting(z), null, 'and is over');
  tools.act(z, 'look', Infinity);
  s.run(5);
  assert.deepEqual([landed.length, tools.acting(z)], [1, 'look'], 'held');
  tools.rest(z);
  s.run(1);
  assert.equal(tools.acting(z), null);
  assert.throws(() => tools.act(z, 'dig', 0.4), /no motion "dig"/);
  for (const [type, names] of [['mole', ['reach', 'hold', 'stun']], ['gong', ['stroke', 'alarm', 'brass', 'look']], ['snuffer', ['hook']]]) {
    const each = scene({ [type]: { think() {} } });
    const who = each.put(type, 0, -10);
    for (const name of names) { each.zombies.tools.act(who, name, 0.3); each.run(0.6); assert.ok(Number.isFinite(who.headY), `${type} ${name}`); }
  }
});

test('mind: harm() says what of a blow counts, with what damage() was told of it; 0 is no blow at all', () => {
  const told = [];
  let answer = (amount) => amount;
  const s = scene({ mole: { think() {}, harm(z, amount, info) { told.push([z, amount, info.source, info.who]); return answer(amount); } } });
  const z = s.put('mole', 0, -10);
  s.zombies.damage(z, 20, { source: 'squad', who: 'zhou', dir: AHEAD, point: z.pos });
  assert.deepEqual(told, [[z, 20, 'squad', 'zhou']]);
  assert.equal(z.health, OWN.mole.health - 20);
  answer = (amount) => amount * 0.5;
  s.zombies.damage(z, 20, { source: 'bullet', dir: AHEAD, point: z.pos });
  assert.equal(z.health, OWN.mole.health - 30, 'half of it');
  answer = () => 0;
  s.heard.length = 0;
  s.zombies.damage(z, 500, { source: 'explosion', dir: AHEAD, point: z.pos });
  assert.equal(z.health, OWN.mole.health - 30);
  assert.ok(!s.heard.includes('zombie:hit'), 'and nobody hears of it');
  answer = (amount) => amount;
  s.zombies.damage(z, 500, { source: 'bullet', dir: AHEAD, point: z.pos });
  assert.equal(z.alive, false);
  assert.ok(s.heard.includes('zombie:killed'), 'its death is told as any other\'s');
});

test('tools: shy() and apart() turn the two answers; leave() takes it away at the end of the step without a body and without a word', () => {
  let leave = false;
  let asked = 0;
  const s = scene({ gong: { think(z, dt, t) { asked += 1; if (leave) t.leave(z); } }, snuffer: { think() {} } });
  const z = s.put('gong', 0, -10);
  const other = s.put('snuffer', 6, -10);
  s.zombies.tools.shy(z, false);
  s.zombies.tools.apart(z, false);
  assert.deepEqual([isShy(z), isApart(z)], [false, false]);
  s.run(0.1);
  leave = true;
  asked = 0;
  s.heard.length = 0;
  s.run(0.5);
  assert.equal(asked, 1);
  assert.deepEqual([z.alive, z.mind, s.zombies.count], [false, null, 1]);
  assert.ok(s.zombies.list[0] === other && other.alive, 'the other stands on');
  assert.deepEqual(s.heard.filter((name) => name.startsWith('zombie:')), []);
  // Its record is handed out again as anybody's.
  const next = s.zombies.spawn('walker', 0, -14, null, { rise: false });
  assert.equal(next.mind, null);
});

test('mind: on the ground it is a body among bodies: it is pushed out of a crowd; the director\'s and the guns\' questions answer false for what is not a zombie of this game', () => {
  const s = scene({ snuffer: { think() {} } });
  const z = s.put('snuffer', 0, -10);
  s.zombies.spawn('walker', 0.1, -10, null, { rise: false, dormant: true });
  s.run(1);
  assert.ok(Math.hypot(z.pos.x, z.pos.z + 10) > 0.1);
  for (const ask of [isUnder, isShy, isApart, sparesTrigger]) assert.equal(ask({ alive: true }), false);
});
