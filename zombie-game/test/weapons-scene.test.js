// Scene tests of the later guns' rules in the weapon system itself (src/weapons.js), not only as pure
// helpers: the weapon system runs in Node against a small stand-in for the rest of the game (a player
// that stands still, a world with at most one wall, zombies that stand where a test puts them and are
// found by the game's own ray cast, src/zombies.js). What it pins: a sniper round passes through three
// zombies in a line, each taking pierceDamageMul of the round, and stops at a wall; a launcher shell
// goes off on a zombie only once armed, near the gun it glances off and goes off on its fuse; an armed
// shell that meets the ground or a prop goes off there at once; the blast
// goes through ctx.explode credited to the launcher, double damage doubles it on zombies and not on
// the shooter; a launcher fires no bullet; a dry gun never falls back to the launcher; game over
// clears the shells in the air. Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CONFIG } from '../src/config.js';
import { createEvents } from '../src/events.js';
import { pierceDamageMul, shellSelfDamage } from '../src/mathutil.js';

// The view-models paint a few textures on canvases: in Node a canvas that takes every call and draws nothing.
const paint = new Proxy({}, { get: (o, k) => (k in o ? o[k] : () => paint), set: (o, k, v) => { o[k] = v; return true; } });
if (typeof globalThis.document === 'undefined') {
  globalThis.document = { createElement: () => ({ width: 0, height: 0, style: {}, getContext: () => paint }) };
}
const { createWeapons } = await import('../src/weapons.js');
const { createZombies } = await import('../src/zombies.js');

const EYE = 1.0;          // the stand-in player's eye height: level rays meet a body, not a head
const STEP = 1 / 60;
const W = CONFIG.weapons;

/**
 * A weapon system in a stand-in game. The player stands at the origin looking down −z. Zombies are
 * records with just what the game's ray cast reads; `hits` collects every zombies.damage call,
 * `blasts` every ctx.explode call (its options copied).
 */
function scene() {
  const events = createEvents();
  const zombieSystem = createZombies({ config: CONFIG, events, scene: new THREE.Scene(), rng: () => 0.5, quality: CONFIG.quality.low });
  const hits = [];
  const blasts = [];
  const world = { colliders: [], bounds: null, wall: Infinity, raycast: null };
  const wallHit = { dist: 0, point: new THREE.Vector3(), normal: new THREE.Vector3(0, 0, 1), collider: null };
  // A wall across the line of fire `wall` metres ahead, as far as the ray cast goes (the shells' sweep does not see it).
  world.raycast = (origin, dir, maxDist) => {
    if (!(dir.z < -1e-6) || !Number.isFinite(world.wall)) return null;
    const t = (origin.z + world.wall) / -dir.z;
    if (t < 0 || t > maxDist) return null;
    wallHit.dist = t;
    wallHit.point.copy(origin).addScaledVector(dir, t);
    return wallHit;
  };
  const input = { state: { fire: false, ads: false, switchTo: null, switchDelta: 0, reloadPressed: false, grenadePressed: false, lookX: 0, lookY: 0 } };
  const ctx = {
    config: CONFIG, events, scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(75, 16 / 9, 0.05, 300),
    rng: () => 0,       // every round straight down the middle of its cone
    input, world,
    player: {
      alive: true, onGround: true, moveAmount: 0, sprinting: false, pos: new THREE.Vector3(),
      getEyePosition: (v) => v.set(0, EYE, 0),
      getAimDirection: (v) => v.set(0, 0, -1),
      addViewKick() {},
    },
    zombies: {
      list: zombieSystem.list,
      raycast: zombieSystem.raycast,
      damage: (z, amount, info) => { hits.push({ z, amount, weaponId: info.weaponId }); },
      getHeadPosition: zombieSystem.getHeadPosition,
    },
    barrels: { raycast: () => null, damage() {} },
    pickups: { damageMultiplier: 1, infiniteAmmo: false },
    explode: (position, options) => { blasts.push({ position: position.clone(), ...options }); },
  };
  const weapons = createWeapons(ctx);
  ctx.weapons = weapons;

  /** A zombie of `type` standing `dist` metres ahead (and `side` to the right), with just what the ray cast reads. */
  function zombie(type, dist, side = 0) {
    const def = CONFIG.zombies[type];
    const z = {
      type, def, alive: true, pos: new THREE.Vector3(side, 0, -dist), radius: def.radius, height: def.height,
      boundR: def.height * 0.62 + def.radius, bodyTop: def.height - 2 * def.headRadius,
      headX: side, headY: def.height - def.headRadius, headZ: -dist,
    };
    zombieSystem.list.push(z);
    return z;
  }

  /** Run the weapons for `seconds` with the input as given (one-frame keys are cleared after the first frame). */
  function run(seconds, st = {}) {
    Object.assign(input.state, { fire: false, ads: false, switchTo: null }, st);
    const frames = Math.round(seconds / STEP);
    for (let i = 0; i < frames; i++) {
      weapons.update(STEP);
      input.state.switchTo = null;
    }
  }

  /** Take up gun `id` (unlocked), raised and ready to fire. */
  function take(id) {
    weapons.unlock(id);
    run(CONFIG.switchTime + 0.2, { switchTo: CONFIG.weaponOrder.indexOf(id) });
    assert.equal(weapons.current.id, id);
  }

  return { ctx, weapons, events, hits, blasts, world, zombie, run, take };
}

// ---- piercing ----------------------------------------------------------------------------------

test('weapons scene: a sniper round passes through three zombies in a line, each taking less, and no fourth', () => {
  const s = scene();
  const zs = [10, 12, 14, 16].map((d) => s.zombie('walker', d));
  s.take('sniper');
  s.run(STEP, { fire: true });
  assert.deepEqual(s.hits.map((h) => zs.indexOf(h.z)), [0, 1, 2], 'the three nearest, nearest first');
  s.hits.forEach((h, k) => {
    assert.ok(Math.abs(h.amount - W.sniper.damage * pierceDamageMul(W.sniper, k)) < 1e-9, `zombie ${k + 1}: ${h.amount}`);
    assert.equal(h.weaponId, 'sniper');
  });
  assert.ok(Math.abs(s.hits[1].amount - 140) < 1e-9 && Math.abs(s.hits[2].amount - 98) < 1e-9, '200, 140, 98');
});

test('weapons scene: a sniper round stops at a wall; any other gun stops in the first zombie', () => {
  const s = scene();
  s.zombie('walker', 10);
  s.zombie('walker', 12);
  s.world.wall = 11;
  s.take('sniper');
  s.run(STEP, { fire: true });
  assert.equal(s.hits.length, 1, 'the zombie behind the wall is not reached');
  assert.equal(s.hits[0].amount, W.sniper.damage);

  const r = scene();
  r.zombie('walker', 10);
  r.zombie('walker', 12);
  r.take('rifle');
  r.run(STEP, { fire: true });
  assert.equal(r.hits.length, 1, 'a rifle round stops in the first');
});

// ---- the launcher -----------------------------------------------------------------------------------

test('weapons scene: a launcher shell goes off on a zombie well beyond its arming distance, through ctx.explode', () => {
  const s = scene();
  s.zombie('walker', 10);
  s.take('launcher');
  s.run(STEP, { fire: true });
  assert.equal(s.hits.length, 0, 'the launcher fires no bullet');
  s.run(1);
  assert.equal(s.blasts.length, 1, 'one blast');
  const b = s.blasts[0];
  assert.equal(b.source, 'launcher');
  assert.equal(b.weaponId, 'launcher');
  assert.equal(b.radius, W.launcher.shell.radius);
  assert.equal(b.damage, W.launcher.damage);
  assert.equal(b.playerDamage, shellSelfDamage(W.launcher));
  assert.ok(Math.abs(-b.position.z - (10 - CONFIG.zombies.walker.radius)) < 0.3, `on the zombie's body: ${(-b.position.z).toFixed(2)} m out`);
});

test('weapons scene: a shell that meets a zombie before it is armed glances off and goes off on its fuse', () => {
  const s = scene();
  s.zombie('walker', 2);
  s.take('launcher');
  s.run(STEP, { fire: true });
  s.run(W.launcher.shell.fuse - 0.1);
  assert.equal(s.blasts.length, 0, 'no blast on contact 2 m out');
  s.run(0.3);
  assert.equal(s.blasts.length, 1, 'the fuse sets it off');
  assert.ok(-s.blasts[0].position.z < W.launcher.shell.armDistance, 'it dropped near the zombie, short of the arming distance');
});

test('weapons scene: an armed shell that meets the ground goes off there at once, not on a fuse', () => {
  const s = scene();
  s.take('launcher');
  s.run(STEP, { fire: true });
  // Fired level from 1 m up, the arc comes down about 17 m out a little over half a second later. A shell
  // that fused there instead would bounce on and go off a whole fuse later.
  s.run(0.75);
  assert.equal(s.blasts.length, 1, 'gone off on landing');
  const b = s.blasts[0];
  assert.ok(b.position.y < 0.2, `on the ground: ${b.position.y.toFixed(2)} m up`);
  assert.ok(-b.position.z > W.launcher.shell.armDistance, `armed: ${(-b.position.z).toFixed(1)} m out`);
  assert.ok(0.5 + W.launcher.shell.fuse > 0.75, 'a shell fused on landing (half a second in at the earliest) would still be on its fuse');
});

test('weapons scene: an armed shell that meets a prop goes off on it at once', () => {
  const s = scene();
  // A box 9 m ahead, as tall as a car, across the line of fire.
  s.world.colliders.push({ minX: -2, maxX: 2, minY: 0, maxY: 1.6, minZ: -10, maxZ: -9, bullets: true, active: true });
  s.take('launcher');
  s.run(STEP, { fire: true });
  s.run(0.45);
  assert.equal(s.blasts.length, 1, 'gone off on the prop');
  const b = s.blasts[0];
  assert.ok(Math.abs(-b.position.z - 9) < 0.2, `on its face: ${(-b.position.z).toFixed(2)} m out`);
});

test('weapons scene: double damage doubles a shell on zombies, not on the shooter', () => {
  const s = scene();
  s.zombie('walker', 10);
  s.ctx.pickups.damageMultiplier = 2;
  s.take('launcher');
  s.run(STEP, { fire: true });
  s.run(1);
  assert.equal(s.blasts.length, 1);
  assert.equal(s.blasts[0].damage, 2 * W.launcher.damage);
  assert.equal(s.blasts[0].playerDamage, shellSelfDamage(W.launcher));
});

test('weapons scene: game over clears the shells in the air', () => {
  const s = scene();
  s.take('launcher');
  s.run(STEP, { fire: true });
  assert.equal(s.weapons.shellsInFlight.filter((g) => g.active).length, 1);
  s.events.emit('game:over', { stats: {} });
  assert.equal(s.weapons.shellsInFlight.filter((g) => g.active).length, 0);
  s.run(W.launcher.shell.life + 1);
  assert.equal(s.blasts.length, 0, 'nothing goes off after the run is over');
});

test('weapons scene: a gun that is completely dry falls back to a loaded gun, never to the launcher', () => {
  const s = scene();
  s.weapons.unlock('launcher');
  s.take('smg');
  const smg = s.weapons.current;
  smg.mag = 0;
  smg.reserve = 0;
  s.run(1, { fire: true });
  assert.notEqual(s.weapons.current.id, 'launcher');
  assert.equal(s.weapons.current.id, 'pistol', 'the pistol, which is never dry');
  assert.equal(s.blasts.length, 0);
});

test('weapons scene: dying with the scope up lets its zoom go; a gun with plain sights keeps it as before', () => {
  for (const [id, after] of [['sniper', 0], ['rifle', 1]]) {
    const s = scene();
    s.take(id);
    s.run(0.6, { ads: true });
    assert.equal(s.weapons.adsAmount, 1, `${id}: aimed`);
    s.ctx.player.alive = false;
    s.run(0.6, { ads: true });
    assert.equal(s.weapons.adsAmount, after, `${id}: ${after ? 'still aimed' : 'zoom gone'} 0.6 s after death`);
  }
});
