// Holding and turning (src/zombies.js: hold, watch, turn, look, alert), in Node with the real zombie
// system and a small stand-in for the rest of the game: one that hunts stands where it is and keeps
// nothing of what it was about; it is held at once, or as soon as the blow or the stagger it is in is
// over; its foot stays in the air and then it turns; one that is woken hunts as any other; and nobody
// who was never asked to stand has any of it. With walls, a squad and guns: tools/film-scenes.mjs.
// Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CONFIG } from '../src/config.js';
import { createEvents } from '../src/events.js';
import { createZombies } from '../src/zombies.js';
import { angleDelta } from '../src/mathutil.js';

const STEP = 1 / 60;

function scene(places = [[0, 0]]) {
  const events = createEvents();
  const survivors = places.map(([x, z]) => ({
    pos: new THREE.Vector3(x, 0, z), vel: new THREE.Vector3(), alive: true, onGround: true, downed: false,
    radius: CONFIG.player.radius, hits: 0, damage() { this.hits++; return 1; }, knockback() {},
  }));
  const said = [];
  for (const name of ['zombie:wake', 'zombie:attack', 'zombie:groan']) events.on(name, (e) => said.push({ name, hurt: e.hurt }));
  const ctx = {
    config: CONFIG, events, scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(), quality: CONFIG.quality.low,
    state: { mode: 'playing' }, draws: 0, rng: () => { ctx.draws++; return 0.5; }, player: survivors[0], survivors, world: null, nav: null, explode() {},
  };
  const zombies = createZombies(ctx);
  ctx.zombies = zombies;
  const run = (seconds, each) => { for (let i = 0, n = Math.round(seconds / STEP); i < n; i++) { if (each) each(i * STEP); zombies.update(STEP); } };
  const put = (type, x, z, opts = { rise: false }) => zombies.spawn(type, x, z, null, opts);
  return { ctx, zombies, survivors, run, put, said };
}
const yawTo = (z, x, zz) => Math.atan2(-(x - z.pos.x), -(zz - z.pos.z));
const off = (z, x, zz) => Math.abs(angleDelta(z.yaw, yawTo(z, x, zz)));
const NOTHING = { wantMove: false, slides: false, goes: false, atPrey: false, queue: 0, press: 0, sidestep: 0, blocked: false, vel: 0, kvx: 0, kvz: 0,
  stuckN: 0, stuckHeld: 0, stuckPush: 0, stuckT: 0, queued: false, jammed: false, turned: false, waits: false, still: false, veer: 0, side: 0, place: 0, acting: false };

test('hold: one that hunts stands where it is, and keeps nothing of what it was about', () => {
  for (const places of [[[0, 0]], [[0, 0], [2, 1], [-2, 1], [0, 3]]]) {
    const s = scene(places);
    const z = s.put('runner', 0, -20);
    s.run(1);
    Object.assign(z, { stuckN: 3, stuckHeld: 2, stuckPush: 1, sidestep: 1.3, queue: 1, kvx: 2, blocked: true });
    assert.equal(s.zombies.hold(z), true);
    for (const [key, value] of Object.entries(NOTHING)) assert.equal(z[key], value, key);
    assert.equal(z.dormant, true);
    assert.equal(z.prey, places.length > 1 ? -1 : 0);
    const { x, z: zz } = z.pos;
    s.run(5);
    assert.ok(Math.hypot(z.pos.x - x, z.pos.z - zz) < 1e-6, 'it does not move');
    assert.equal(s.survivors.reduce((n, b) => n + b.hits, 0), 0);
    assert.equal(s.zombies.hold(z), true, 'and stands when it is asked again');
  }
});

test('hold: its step stays in the air for 0.4 s, and then it stands on both feet', () => {
  const s = scene();
  const z = s.put('walker', 0, -12);
  s.run(1.5);
  const { move, phase, aggro } = z;
  assert.ok(move > 0.5, 'it was walking');
  s.zombies.hold(z);
  const seen = [];
  s.run(0.38, () => seen.push([z.move, z.phase]));
  assert.ok(seen.slice(1).every(([m, p]) => m === move && Math.abs(p - phase) < 1e-9), 'the legs are as they were caught');
  assert.equal(z.aggro, aggro, 'and so are the arms');
  assert.ok(z.stance.foot > 0);
  s.run(1.1);
  assert.equal(z.stance.foot, 0);
  assert.ok(z.move < 0.01, `it stands: ${z.move}`);
  assert.equal(z.stance.hang, 1, 'its arms hang');
  assert.ok(z.stance.up > 0.98, 'its chin is up');
  const quick = s.put('walker', 4, -12);
  s.run(0.5);
  s.zombies.hold(quick, 0.1);
  s.run(0.15);
  assert.equal(quick.stance.foot, 0, 'for as long as whoever holds it says');
});

test('hold: not in the middle of a blow, and then at once', () => {
  const s = scene();
  const z = s.put('walker', 0, -1.6);
  let waited = 0;
  s.run(3, () => {
    if (z.state === 'attack' && waited === 0) waited = 1;
    if (waited === 1 && s.zombies.hold(z)) { waited = 2; assert.ok(z.act !== 0 && z.actW > 0.2, `its arms are still up, and sink: ${z.actW}`); }
    else if (waited === 1) assert.equal(z.dormant, false);
  });
  assert.equal(waited, 2, 'it was held when the blow was over');
  const hits = s.survivors[0].hits;
  assert.equal(hits, 1, 'the blow it was in fell');
  s.run(5);
  assert.equal(s.survivors[0].hits, hits, 'and none after it');
  assert.equal(z.act, 0, 'its arms are down');
});

test('hold: not in a stagger, and within a second in any case', () => {
  for (const type of ['walker', 'runner', 'spitter']) {
    const s = scene();
    const z = s.put(type, 0, -9);
    s.run(1);
    z.state = 'stagger';
    z.stateT = 0;
    assert.equal(s.zombies.hold(z), false);
    let steps = 0;
    while (!s.zombies.hold(z)) { s.run(STEP); steps++; assert.ok(steps < 60, type); }
    assert.ok(steps * STEP >= CONFIG.zombie.staggerTime - 2 * STEP);
  }
});

test('hold: one that climbs out of the ground is held at once, and stands when it is up', () => {
  const s = scene();
  const z = s.put('walker', 0, -8, {});
  s.run(0.3);
  assert.equal(z.state, 'rising');
  assert.equal(s.zombies.hold(z), true);
  s.zombies.turn(z, 0, -100, 0, 0.5, true);
  s.run(CONFIG.zombie.riseTime + 0.1);
  assert.notEqual(z.state, 'rising');
  assert.ok(z.pos.z === -8 && z.bodyTop > 1);
  s.run(1);
  assert.ok(off(z, 0, -100) < 1e-6, 'and turns then');
  assert.equal(s.said.length, 0);
});

test('hold: the dead, a boss and a creature with a brain are not', () => {
  const s = scene();
  const z = s.put('walker', 0, -8);
  s.zombies.damage(z, 1e6, { source: 'squad' });
  assert.equal(s.zombies.hold(z), false, 'dead in the same step');
  assert.equal(s.zombies.hold(null), false);
  const boss = Object.keys(CONFIG.zombies).find((k) => CONFIG.zombies[k].boss);
  const b = s.put(boss, 0, -20);
  assert.equal(s.zombies.hold(b), false);
  assert.equal(b.dormant, false);
  const minded = { alive: true, mind: {}, def: {}, state: 'chase', dormant: false };
  assert.deepEqual([s.zombies.hold(minded), minded.dormant], [false, false]);
});

test('hold: a record that is used again has nothing of it', () => {
  const s = scene();
  const z = s.put('walker', 0, -8);
  s.zombies.hold(z);
  const { id } = z;
  assert.ok(z.stance);
  s.zombies.remove(z);
  assert.equal(z.stance, null);
  const again = [0, 1, 2].map((i) => s.put('walker', i * 3, -12)).find((q) => q === z);
  assert.ok(again && again.id !== id && again.stance === null && !again.dormant);
});

test('turn: after its wait, in its time, the head first', () => {
  const s = scene();
  const z = s.put('walker', 0, -8, { rise: false, dormant: true });
  s.zombies.watch(z, 0, -100);
  assert.ok(off(z, 0, -100) < 1e-9 && z.stance.hang === 1);
  assert.equal(s.zombies.alert(z), false);
  assert.equal(s.zombies.turn(z, 0, 0, 0.5, 0.7), true);
  const yaw = z.yaw;
  s.run(0.48);
  assert.equal(z.yaw, yaw, 'it waits');
  assert.equal(s.zombies.alert(z), false);
  s.run(0.15);
  assert.equal(s.zombies.alert(z), true, 'it has eyes for somebody');
  assert.ok(Math.abs(z.stance.head) > 0.3 && Math.abs(angleDelta(yaw, z.yaw)) < 0.7, `the head is ahead: ${z.stance.head}`);
  s.run(0.6);
  assert.ok(off(z, 0, 0) < 1e-6, 'it has turned');
  assert.ok(Math.abs(z.fx + Math.sin(z.yaw)) < 1e-9 && Math.abs(z.fz + Math.cos(z.yaw)) < 1e-9);
  assert.ok(z.pos.x === 0 && z.pos.z === -8 && z.dormant);
  s.run(1);
  assert.ok(Math.abs(z.stance.head) < 0.01 && z.stance.up < 0.01);
  s.zombies.turn(z, 0, -100, 0, 0.3, true);
  assert.equal(s.zombies.alert(z), false, 'and none any more when it turns back to what it watches');
});

test('turn: one that was held turns when its foot is down', () => {
  const s = scene();
  const z = s.put('walker', 0, -12);
  s.run(1);
  s.zombies.hold(z);
  s.zombies.turn(z, 0, -100, 0.2, 0.5, true);
  const yaw = z.yaw;
  s.run(0.58);
  assert.equal(z.yaw, yaw);
  s.run(0.55);
  assert.ok(off(z, 0, -100) < 1e-6);
  const awake = s.put('walker', 5, -12);
  assert.equal(s.zombies.turn(awake, 0, 0), false, 'one that hunts turns by itself');
});

test('walk: one that is held in its step, waits to turn or turns is not sent on before it has done so', () => {
  const s = scene();
  const z = s.put('walker', 0, -12);
  s.run(1);
  s.zombies.hold(z);
  s.zombies.turn(z, 0, -100, 0.2, 0.5, true);
  const { x, z: zz } = z.pos;
  let sent = null;
  s.run(3, (t) => {
    const may = s.zombies.walk(z, 0, 1, 0, -100);
    if (may && sent === null) { sent = t; assert.ok(off(z, 0, -100) < 1e-6 && z.stance.foot <= 0, 'its foot is down and it has turned'); }
    if (sent === null) assert.deepEqual([z.pos.x, z.pos.z, z.stance.pace], [x, zz, 0], `it has not moved after ${t} s`);
  });
  assert.ok(sent > 0.4 + 0.2 + 0.5 - 2 * STEP && sent < 1.3, `sent on after ${sent} s`);
  assert.ok(zz - z.pos.z > 1, 'and then it walks');
  s.zombies.turn(z, 0, 0, 0, 0.6, true);
  assert.equal(s.zombies.walk(z, 0, 1, 0, -100), false, 'nor one that walked and is turned again');
});

test('shift: a step aside in the turn, and not without one', () => {
  const s = scene();
  const z = s.put('walker', 0, -12);
  s.run(1);
  s.zombies.hold(z);
  assert.equal(s.zombies.shift(z, 0.5, 0), false, 'no turn has been asked of it');
  s.zombies.turn(z, 0, -100, 0, 0.6, true);
  assert.equal(s.zombies.shift(z, 0.5, -0.1), true);
  const { x, z: zz } = z.pos;
  s.run(0.38);
  assert.deepEqual([z.pos.x, z.pos.z], [x, zz], 'its foot is in the air');
  s.run(0.3);
  assert.ok(z.pos.x > x + 0.1 && z.move > 0.1, 'it steps');
  s.run(1);
  assert.ok(Math.hypot(z.pos.x - x - 0.5, z.pos.z - zz + 0.1) < 1e-6, 'so far and no farther');
  s.zombies.turn(z, 0, 0, 0, 0.4);
  s.run(1);
  assert.ok(Math.hypot(z.pos.x - x - 0.5, z.pos.z - zz + 0.1) < 1e-6, 'the next turn is on the spot again');
});

test('look: the head comes round by its share, and goes back', () => {
  const s = scene();
  const z = s.put('walker', 0, -8, { rise: false, dormant: true });
  assert.equal(s.zombies.look(z, 1, -8, 1), false, 'a sleeper that watches nothing');
  s.zombies.watch(z, 0, -100);
  s.zombies.look(z, 5, -8, 0.5);
  s.run(1);
  assert.ok(Math.abs(z.stance.head + 1.35 / 2) < 0.01, `to its right: ${z.stance.head}`);
  s.zombies.look(z, 5, -8, 0);
  s.run(1);
  assert.ok(Math.abs(z.stance.head) < 0.01);
  assert.equal(z.yaw, yawTo(z, 0, -100));
});

test('watch: one that watches is not eased away from whoever stands behind it, alone or in a squad', () => {
  for (const places of [[[0, 0]], [[0, 0], [20, 0]]]) {
    const s = scene(places);
    const z = s.put('walker', 0, -6, { rise: false, dormant: true });
    s.zombies.watch(z, 0, -100);
    s.survivors[0].pos.z = -5.2;
    s.run(2);
    assert.deepEqual([z.pos.x, z.pos.z], [0, -6], `${places.length}: it may be touched for as long as anybody likes`);
    s.survivors[0].pos.z = -5.4;
    s.run(1);
    assert.ok(z.pos.z < -6.1, 'but a body that comes nearer than two bodies are pushes it');
  }
});

test('wake: one that was held and turned hunts as any other', () => {
  const s = scene();
  const z = s.put('walker', 0, -10, { rise: false, dormant: true });
  const twin = s.put('walker', 6, -10);
  s.zombies.watch(z, 0, -100);
  s.zombies.turn(z, 0, 0, 0, 0.4);
  s.run(0.5);
  z.speed = twin.speed;
  s.zombies.wake(z);
  const from = z.pos.z;
  s.run(0.4);
  assert.ok(z.stance && z.stance.hang < 1, 'its arms come up');
  s.run(0.2);
  assert.equal(z.stance, null);
  s.run(1);
  assert.ok(z.pos.z - from > 1.3, `it comes: ${z.pos.z - from} m in 1.6 s`);
  assert.deepEqual(s.said.filter((e) => e.name === 'zombie:wake'), [{ name: 'zombie:wake', hurt: false }]);
});

test('wake: a blow wakes one that was held, in the air or not', () => {
  for (const wait of [0.1, 2]) {
    const s = scene();
    const z = s.put('walker', 0, -12);
    s.run(1);
    s.zombies.hold(z);
    s.run(wait);
    s.zombies.damage(z, 5, { source: 'bullet' });
    assert.equal(z.dormant, false);
    assert.deepEqual(s.said.map((e) => [e.name, e.hurt]), [['zombie:wake', true]]);
    s.run(1);
    assert.equal(z.stance, null);
    assert.ok(z.move > 0.5);
  }
});

test('hold: a crowd around its prey stands, strikes no more, and nobody walks sideways afterwards', () => {
  const s = scene();
  const all = [];
  for (let i = 0; i < 14; i++) all.push(s.put(i % 4 === 3 ? 'runner' : 'walker', Math.sin(i) * 9, Math.cos(i) * 9));
  s.run(5);
  const wait = new Set(all);
  let last = 0;
  s.run(1, (t) => { for (const z of [...wait]) if (s.zombies.hold(z)) { wait.delete(z); last = t; } });
  assert.equal(wait.size, 0, `the last one stood after ${last} s`);
  s.run(1);
  const places = all.map((z) => [z.pos.x, z.pos.z]);
  const hits = s.survivors[0].hits;
  s.run(9);
  all.forEach((z, i) => assert.ok(Math.hypot(z.pos.x - places[i][0], z.pos.z - places[i][1]) < 0.02));
  assert.equal(s.survivors[0].hits, hits);
  s.survivors[0].pos.set(0, 0, 12);
  for (const z of all) s.zombies.wake(z);
  s.run(STEP);
  assert.ok(all.every((z) => z.sidestep === 0 && z.stuckN === 0));
  s.run(2);
  assert.ok(all.filter((z) => z.pos.z > 2).length >= 7, 'they come');
});

test('hold: whoever was never asked to stand has nothing of it, and it draws no number', () => {
  const s = scene();
  const z = s.put('walker', 0, -10);
  const sleeper = s.put('walker', 9, -10, { rise: false, dormant: true });
  s.run(4);
  assert.deepEqual([z.stance, sleeper.stance], [null, null]);
  const real = Math.random;
  const { draws } = s.ctx;
  Math.random = () => { throw new Error('Math.random'); };
  try {
    s.zombies.hold(z);
    s.zombies.watch(sleeper, 0, 0);
    s.zombies.turn(z, 3, 3, 0.1, 0.4);
    s.zombies.look(sleeper, 1, 1, 0.5);
    s.run(1);
  } finally { Math.random = real; }
  assert.equal(s.ctx.draws, draws);
});
