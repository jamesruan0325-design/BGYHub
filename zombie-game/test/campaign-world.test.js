// Scene tests in Node of a chapter's world (src/campaign/levelworld.js), its path fields
// (src/campaign/fields.js), its test bot (src/campaign/bot.js) and of entering and leaving the
// campaign (src/campaign/index.js) as far as that goes without a page: the real modules against a
// stand-in context, with three.js building real geometry and a canvas that draws nothing.
//
// What it pins: the world's colliders are the compiled level's own records, and what the arena's
// builders register for a prop or a lamp post is what the level compiled for it; the sectors and
// the bucket rule; six lights, never more, on the nearest burning lamps and tubes, and no light
// created; every glow one instance and every halo one point, put out lamp by lamp; doors that
// change by step; the town's sign atlas and the dressing, which adds no collider and nothing to
// the scene; the same chapter twice is the same geometry, and no draw from Math.random by name;
// the route field, the survivors' fields and what a moved door does to them; the bot walking the
// whole way; and a visit that leaves the context as it found it. Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CONFIG } from '../src/config.js';
import { createEvents } from '../src/events.js';
import { createGames } from '../src/games.js';
import { compileLevel } from '../src/campaign/level.js';
import { LEVEL, LEVEL_YARD } from '../src/campaign/levels/c1-oldstreet.js';
import { createHash } from 'node:crypto';
import { TOWN_SIGN, SHOP_SIGNS, townSigns, SIGN_WORDS, ARENA_WORDS, arenaInEnglish, putBack } from '../src/campaign/signs.js';
import { setLanguage, getLanguage } from '../src/i18n.js';
import { SIGN, ATLAS_SIZE } from '../src/world.js';
import { createFields } from '../src/campaign/fields.js';
import { createBot } from '../src/campaign/bot.js';
import { mulberry32 } from '../src/mathutil.js';

// The arena's kit and the drums paint textures on a canvas: in Node one that takes every call.
const paint = new Proxy({}, { get: (o, k) => (k in o ? o[k] : () => paint), set: (o, k, v) => { o[k] = v; return true; } });
if (typeof globalThis.document === 'undefined') {
  globalThis.document = { createElement: () => ({ width: 0, height: 0, style: {}, getContext: () => paint }) };
}
const { createLevelWorld } = await import('../src/campaign/levelworld.js');
const { DRESS_USES, SOLID_LOOK_NAMES } = await import('../src/campaign/dress.js');
const { createCampaign, CHAPTERS } = await import('../src/campaign/index.js');

const W = CONFIG.campaign.world;
/**
 * The chapter in its form that ends in the waiting hall (CONFIG.campaign.yard 0): the run is over when the last shutter is down.
 * The form the game ships goes on to the bus: test/campaign-yard.test.js, test/campaign-bus.test.js.
 */
function endsInTheHall(scene) {
  const C = CONFIG.campaign;
  const was = C.yard;
  C.yard = 0;
  try { return scene(); } finally { C.yard = was; }
}
const MATERIALS = ['concrete', 'metal', 'wood', 'paint', 'matte', 'glow', 'signGlow', 'signLit', 'signFlicker'];

/** A horde that only keeps count: what the road part of a run (src/campaign/road.js) asks of src/zombies.js. */
function horde() {
  const list = [];
  return {
    list,
    get count() { return list.length; },
    spawn(type, x, z, mods, opts) {
      const def = CONFIG.zombies[type];
      if (!def) return null;                       // this horde does not know the journey's own three
      // radius, height: what a survivor's own collision reads of a zombie (src/player.js).
      const record = { type, def, alive: true, dormant: !!(opts && opts.dormant), state: 'chase', pos: { x, y: 0, z }, yaw: 0, fx: 0, fz: -1, radius: def.radius, height: def.height };
      list.push(record);
      return record;
    },
    wake(record) { record.dormant = false; return true; },
    remove(record) { const i = list.indexOf(record); if (i < 0) return false; list.splice(i, 1); return true; },
  };
}

/** A context with what a chapter's world asks of the arena: its materials, its moon and its six lights. */
function stage(world = {}) {
  const materials = {};
  for (const name of MATERIALS) materials[name] = new THREE.MeshBasicMaterial();
  const lights = [];
  for (let i = 0; i < 6; i++) lights.push({ x: 0, y: 0, z: 0, intensity: -1, distance: 0, writes: 0 });
  const moon = new THREE.DirectionalLight();
  moon.position.set(-30, 50, 20);
  const shared = {
    materials, lampCount: 6, moon,
    setLamp(i, x, y, z, color, distance, intensity) { Object.assign(lights[i], { x, y, z, distance, intensity }); lights[i].writes += 1; },
  };
  const calls = [];
  const arenaWorld = {
    shared, colliders: [], barrelSpots: [], bounds: { minX: -45, maxX: 45, minZ: -45, maxZ: 45 }, playerStart: { x: 0, z: 0, yaw: 0 },
    setVisible: (on) => calls.push(`arena.world.setVisible(${on})`), raycast: () => null,
  };
  const events = createEvents();
  const player = {
    pos: new THREE.Vector3(), yaw: 0, pitch: 0, radius: CONFIG.player.radius, alive: true,
    reset() { const s = ctx.world.playerStart; this.pos.set(s.x, 0, s.z); this.yaw = s.yaw; this.pitch = 0; this.alive = true; },
  };
  const config = Object.keys(world).length ? { ...CONFIG, campaign: { ...CONFIG.campaign, world: { ...W, ...world } } } : CONFIG;
  const ctx = {
    config, events, scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(),
    renderer: { capabilities: { getMaxAnisotropy: () => 1 } },
    world: arenaWorld, nav: { name: 'arena nav' },
    barrels: { name: 'arena barrels', setActive: (on) => calls.push(`arena.barrels.setActive(${on})`) },
    player, zombies: horde(), explode: () => {}, rng: mulberry32(7),
    input: { state: { moveX: 0, moveY: 0, lookX: 0.3, lookY: 0.2, fire: true, ads: true, sprint: true, use: true, heal: true } },
  };
  ctx.arena = { world: arenaWorld, nav: ctx.nav, barrels: ctx.barrels };
  return { ctx, lights, moon, calls, events, player };
}

const openAll = (level) => { for (const id of Object.keys(level.doors)) level.setDoor(id, level.doors[id].steps); };
const box = (c) => [c.minX, c.maxX, c.minY, c.maxY, c.minZ, c.maxZ].map((v) => Math.round(v * 1000) / 1000);
const meshesOf = (root) => { const list = []; root.traverse((o) => { if (o.isMesh) list.push(o); }); return list; };
const trianglesOf = (mesh) => (mesh.geometry.index ? mesh.geometry.index.count : mesh.geometry.attributes.position.count) / 3;

// ---- the world ------------------------------------------------------------------------------------

test('level world: its colliders are the compiled level\'s own records, and its places are the level\'s', () => {
  const s = stage();
  const level = compileLevel(LEVEL);
  const world = createLevelWorld(s.ctx, level);
  assert.equal(world.colliders.length, level.colliders.length);
  assert.equal(level.colliders.length, 145);
  world.colliders.forEach((c, i) => assert.equal(c, level.colliders[i], `collider ${i} is the level's record itself`));
  assert.notEqual(world.colliders, level.colliders, 'a list of its own: the drums add theirs without the path grid seeing them');
  assert.deepEqual(world.bounds, level.bounds);
  assert.deepEqual(world.playerStart, { x: 0, z: 13, yaw: -Math.PI / 4 });
  assert.deepEqual(world.crateSpots, []);
  assert.deepEqual(world.barrelSpots, level.spots.drum.map((p) => ({ x: p.x, z: p.z })));
  assert.equal(world.barrelSpots.length, 5);
  for (const name of ['raycast', 'update', 'setVisible', 'setDoor', 'setDoorTravel', 'setLamp', 'setSignal', 'dispose']) assert.equal(typeof world[name], 'function', name);
  assert.ok(world.titleShot.radius > 0);
});

test('level world: what the arena\'s builders register for a prop or a lamp post is what the level compiled', () => {
  const s = stage();
  const level = compileLevel(LEVEL);
  const world = createLevelWorld(s.ctx, level);
  assert.equal(world.builderColliders.props.length, level.props.length);
  let compared = 0;
  level.props.forEach((prop, i) => {
    const built = world.builderColliders.props[i].map(box).sort();
    const compiled = prop.colliders.map(box).sort();
    assert.deepEqual(built, compiled, `prop ${i} (${prop.use} at ${prop.x}, ${prop.z})`);
    compared += compiled.length;
  });
  assert.equal(compared, 29);
  level.lamps.forEach((lamp, i) => {
    assert.deepEqual(box(world.builderColliders.lamps[i]), box(lamp.collider), `lamp ${i}`);
  });
  assert.equal(level.lamps.length, 12);
});

test('level world: one group, hidden until shown, with a group for each sector; nothing else enters the scene', () => {
  const s = stage();
  const level = compileLevel(LEVEL);
  const holder = new THREE.Group();
  s.ctx.scene.add(holder);
  const world = createLevelWorld(s.ctx, level, { parent: holder });
  assert.equal(s.ctx.scene.children.length, 1, 'the scene holds the holder alone');
  assert.equal(holder.children.length, 1);
  assert.equal(world.group.parent, holder);
  assert.equal(world.group.visible, false);
  assert.equal(world.sectorGroups.length, level.sectors.length);
  assert.equal(level.sectors.length, 7);
  let lights = 0;
  world.group.traverse((o) => { if (o.isLight) lights += 1; });
  assert.equal(lights, 0, 'a chapter creates no light: it borrows the arena\'s six');
});

test('level world: a material over the triangle limit is one mesh for each sector, any other one for the chapter', () => {
  // The rule is tried at the chapter's own limit, where nothing is cut, and at a limit low enough to cut.
  for (const limit of [W.bucketTriangles, 2500]) {
    const s = stage(limit === W.bucketTriangles ? {} : { bucketTriangles: limit });
    const level = compileLevel(LEVEL);
    const world = createLevelWorld(s.ctx, level);
    const buckets = world.stats.buckets;
    if (limit === 2500) assert.ok(buckets.some((b) => b.split) && buckets.some((b) => !b.split), 'at 2 500 the chapter has buckets of both kinds');
    else assert.ok(buckets.every((b) => !b.split), 'at its own limit no material of chapter 1 is cut by sector');
    for (const b of buckets) {
      assert.ok(!b.key.includes('|'), `${b.key}: what casts a shadow and what does not are one bucket`);
      assert.equal(b.split, b.triangles > limit, b.key);
      const own = world.group.children.filter((o) => o.isMesh && o.name === `level:${b.key}`);
      const perSector = world.sectorGroups.map((g) => g.children.filter((o) => o.isMesh && o.name.startsWith(`level:${b.key}:`)));
      if (b.split) {
        assert.equal(own.length, 0, `${b.key}: no mesh for the chapter`);
        assert.ok(perSector.every((list) => list.length <= 1), `${b.key}: one mesh a sector at most`);
        assert.equal(perSector.flat().reduce((n, m) => n + trianglesOf(m), 0), b.triangles);
      } else {
        assert.equal(own.length, 1, `${b.key}: one mesh for the chapter`);
        assert.equal(perSector.flat().length, 0);
        assert.equal(trianglesOf(own[0]), b.triangles);
      }
    }
    assert.equal(meshesOf(world.group).length, world.stats.meshes);
    assert.equal(world.stats.triangles, buckets.reduce((n, b) => n + b.triangles, 0));
    // The arena's painted signs share the mesh of its lit signs, and the town's atlas is one more material.
    assert.ok(!buckets.some((b) => b.key === 'signLit'), 'no mesh of its own for a painted sign');
    assert.ok(buckets.some((b) => b.key === 'town') && buckets.some((b) => b.key === 'signGlow'));
    // Every solid that is drawn stands in the sector the level put it in: a split mesh stays inside its strip.
    for (const g of world.sectorGroups) {
      const sector = level.sectors[world.sectorGroups.indexOf(g)];
      for (const mesh of g.children.filter((o) => o.isMesh && o.name.startsWith('level:concrete:'))) {
        mesh.geometry.computeBoundingBox();
        const b = mesh.geometry.boundingBox;
        assert.ok(b.min.z >= sector.minZ - 25 && b.max.z <= sector.maxZ + 25, `sector ${sector.index}`);
      }
    }
  }
});

test('level world: the whole chapter is a dozen draw calls and stays inside its triangles', () => {
  const s = stage();
  const world = createLevelWorld(s.ctx, compileLevel(LEVEL));
  // Seven materials, three doors, the glows; the halos are points. A frame has 30 calls and
  // 48 000 triangles to spend, of which the gun in the hand, the sky, the drums and the dust
  // take 13 and about 17 600: what is left is the chapter's.
  assert.ok(world.stats.meshes <= 12, `${world.stats.meshes} meshes in the whole chapter`);
  const drawn = world.stats.triangles + world.stats.doorTriangles + world.stats.glows * 12;
  assert.ok(drawn <= 28000, `${drawn} triangles when every mesh of the chapter is drawn`);
  let points = 0;
  world.group.traverse((o) => { if (o.isPoints) points += 1; });
  assert.equal(points, 1, 'one set of points for all the halos');
});

test('level world: built twice it is the same geometry, whatever Math.random gives in between', () => {
  const build = () => {
    const s = stage();
    const world = createLevelWorld(s.ctx, compileLevel(LEVEL));
    const drawn = meshesOf(world.group);
    world.group.traverse((o) => { if (o.isPoints) drawn.push(o); });
    for (let step = 1; step <= world.level.doors.gate.steps; step++) {
      world.setDoor('gate', step);
      drawn.push({ name: `gate at step ${step}`, geometry: world.group.getObjectByName('level:door:gate').geometry });
    }
    return drawn.map((m) => {
      const p = m.geometry.attributes.position.array;
      const c = m.geometry.attributes.color ? m.geometry.attributes.color.array : [];
      const uv = m.geometry.attributes.uv ? m.geometry.attributes.uv.array : [];
      let sum = 0;
      for (let i = 0; i < p.length; i++) sum += p[i] * ((i % 7) + 1);
      for (let i = 0; i < c.length; i++) sum += c[i] * ((i % 5) + 1);
      for (let i = 0; i < uv.length; i++) sum += uv[i] * ((i % 3) + 1);
      return `${m.name} ${p.length} ${sum.toFixed(3)}`;
    });
  };
  const first = build();
  // three.js draws from Math.random for the id of each object it makes, and that is all the
  // stream is asked for: with another stream altogether, every vertex, colour and texture
  // coordinate comes out the same, because the chapter's own choices are seeded from its id.
  const real = Math.random;
  let asked = 0;
  Math.random = () => { asked += 1; return 0.123; };
  let second;
  try { second = build(); } finally { Math.random = real; }
  assert.ok(asked > 0, 'the stand-in stream was the one in use');
  assert.deepEqual(second, first);
});

test('level world: six lights stand on the six burning lamps nearest the camera, fade before they move, and are never more', () => {
  const s = stage();
  const level = compileLevel(LEVEL);
  const world = createLevelWorld(s.ctx, level);
  const lit = world.lampHeads.map((h, i) => ({ ...h, i })).filter((h) => h.lit);
  const tubes = level.dress.filter((d) => d.use === 'tube').length;
  assert.equal(tubes, 5);
  assert.equal(world.lampHeads.length, 12 + tubes, 'the lamps of the level in their order, then its tubes');
  assert.ok(world.lampHeads.slice(0, 12).every((h) => h.kind === 'lamp') && world.lampHeads.slice(12).every((h) => h.kind === 'tube'));
  assert.equal(lit.length, level.lamps.filter((l) => !l.dead).length + tubes);
  const headAt = (l) => lit.find((h) => h.x === l.x && h.z === l.z);
  const full = (l) => headAt(l) && l.intensity === headAt(l).power;
  const nearest = (z) => lit.slice().sort((a, b) => Math.hypot(a.x, a.z - z) - Math.hypot(b.x, b.z - z)).slice(0, 6).map((h) => `${h.x},${h.z}`).sort();
  const standing = () => s.lights.filter((l) => l.intensity > 0).map((l) => `${l.x},${l.z}`).sort();

  s.ctx.camera.position.set(0, 1.6, 13);
  world.setVisible(true);
  assert.equal(s.lights.length, 6);
  assert.deepEqual(standing(), nearest(13), 'at once and at full strength on entry');
  for (const l of s.lights) if (l.intensity > 0) { assert.equal(l.intensity, headAt(l).power); assert.equal(l.distance, headAt(l).reach); }
  // In the repair shop one of the six is its fluorescent tube, with a tube's reach and power.
  const tube = s.lights.find((l) => l.intensity > 0 && headAt(l).kind === 'tube');
  assert.ok(tube && tube.x === 0 && tube.z === 12.5 && tube.intensity === W.tubePower && tube.distance === W.tubeReach);
  const lamp = s.lights.find((l) => l.intensity > 0 && headAt(l).kind === 'lamp');
  assert.ok(lamp.intensity === W.lampPower && lamp.distance === W.lampReach);

  // Walk the whole way: at no moment more than six, and after a rest always the nearest six.
  let moved = 0;
  let dimmed = 0;
  let before = standing().join(' ');
  for (let z = 13; z >= -277; z -= 0.5) {
    s.ctx.camera.position.set(0, 1.6, z);
    world.update(0.1);
    assert.ok(s.lights.filter((l) => l.intensity > 0).length <= 6);
    if (s.lights.some((l) => l.intensity > 0 && !full(l))) dimmed += 1;
    const now = standing().join(' ');
    if (now !== before) { moved += 1; before = now; }
  }
  assert.ok(moved >= 6, `the lights moved ${moved} times along the way`);
  assert.ok(dimmed > 0, 'a light is dimmed on its way out and in, never switched');
  for (let i = 0; i < 30; i++) world.update(0.1);
  assert.deepEqual(standing(), nearest(-277));

  // A lamp put out gives its light to the next nearest; a dead lamp cannot be lit.
  const gone = nearest(-277)[0];
  const index = lit.find((h) => `${h.x},${h.z}` === gone).i;
  assert.equal(world.setLamp(index, false), true);
  for (let i = 0; i < 30; i++) world.update(0.1);
  assert.ok(!standing().includes(gone));
  assert.equal(standing().length, Math.min(6, lit.length - 1));
  const dead = level.lamps.findIndex((l) => l.dead);
  if (dead >= 0) assert.equal(world.setLamp(dead, true), false);
  assert.equal(world.setLamp(99, true), false);

  // Hidden, it writes to no light: they are the arena's again.
  world.setVisible(false);
  const writes = s.lights.map((l) => l.writes);
  world.update(0.1);
  assert.deepEqual(s.lights.map((l) => l.writes), writes);
});

test('level world: the moon\'s shadow box goes with the camera, light and target by the same step', () => {
  const s = stage();
  const world = createLevelWorld(s.ctx, compileLevel(LEVEL));
  const offset = s.moon.position.clone().sub(s.moon.target.position);
  s.ctx.camera.position.set(3, 1.6, -150.7);
  world.setVisible(true);
  assert.deepEqual(s.moon.target.position.toArray(), [4, 0, -152], `whole steps of ${W.moonStep} m`);
  assert.deepEqual(s.moon.position.clone().sub(s.moon.target.position).toArray(), offset.toArray());
});

test('level world: sectors farther than the level\'s draw distance are not drawn', () => {
  const s = stage();
  const level = compileLevel(LEVEL);
  const world = createLevelWorld(s.ctx, level);
  s.ctx.camera.position.set(0, 1.6, 13);
  world.setVisible(true);
  const shown = () => world.sectorGroups.map((g) => (g.visible ? 1 : 0)).join('');
  const expected = (z) => level.sectors.map((sec) => ((z > sec.maxZ ? z - sec.maxZ : z < sec.minZ ? sec.minZ - z : 0) <= level.drawDistance ? 1 : 0)).join('');
  assert.equal(shown(), expected(13));
  assert.ok(shown().includes('0'), 'from the start the far end is beyond the draw distance');
  s.ctx.camera.position.z = -277;
  world.update(0.016);
  assert.equal(shown(), expected(-277));
  assert.equal(shown()[0], '0', 'from the hall the first sector is not drawn');
});

test('level world: a door moves by step, in the colliders and in what is drawn', () => {
  const s = stage();
  const level = compileLevel(LEVEL);
  const world = createLevelWorld(s.ctx, level);
  const drawn = (id) => world.group.getObjectByName(`level:door:${id}`);
  // The retractable gate: one mesh, a geometry for each of its five steps, drawn back from the middle.
  const gate = level.doors.gate;
  assert.equal(gate.steps, 4);
  const seen = new Set();
  for (let step = 0; step <= gate.steps; step++) {
    assert.equal(world.setDoor('gate', step), gate);
    assert.equal(gate.step, step);
    gate.colliders.forEach((c, i) => assert.equal(c.active, !!gate.boxes[step][i], `gate collider ${i} at step ${step}`));
    const geometry = drawn('gate').geometry;
    seen.add(geometry);
    const p = geometry.attributes.position;
    let inner = Infinity;
    let outer = 0;
    for (let i = 0; i < p.count; i++) { inner = Math.min(inner, Math.abs(p.getX(i))); outer = Math.max(outer, Math.abs(p.getX(i))); }
    const open = (gate.width / 2) * (step / gate.steps);
    // What is drawn leaves the opening free that the colliders leave free; fully open, a leaf is its head, parked at the pillar.
    assert.ok(inner >= Math.min(open, gate.width / 2 - 0.3) - 1e-6, `step ${step}: nothing drawn nearer the middle than ${open} m (${inner.toFixed(2)})`);
    assert.ok(inner <= open + 0.3, `step ${step}: the leaves reach the edge of the opening (${inner.toFixed(2)})`);
    assert.ok(outer <= gate.width / 2 + 0.1, `step ${step}: the leaves stay between the pillars`);
    assert.ok(drawn('gate').visible);
  }
  assert.equal(seen.size, gate.steps + 1, 'a geometry of its own for every step');
  world.setDoor('gate', 0);
  // A roller shutter: its sheet hangs from the lintel; open, a stub of it is left there, blocking nothing.
  const shutter = level.doors.shutterA;
  const sheet = drawn('shutterA');
  world.setDoor('shutterA', 0);
  assert.equal(sheet.position.y, shutter.h);
  assert.equal(sheet.scale.y, shutter.h, 'shut, the sheet reaches the ground');
  assert.equal(shutter.colliders[0].active, true);
  world.setDoor('shutterA', shutter.steps);
  assert.equal(shutter.colliders[0].active, false);
  assert.ok(sheet.visible && sheet.scale.y > 0 && sheet.scale.y < 0.5, 'rolled up');
  // On its way, while the chain is pulled: drawn in between, the colliders as the step has them.
  const stub = sheet.scale.y;
  assert.equal(world.setDoorTravel('shutterA', 0.5), shutter);
  assert.ok(Math.abs(sheet.scale.y - (stub + shutter.h) / 2) < 1e-9);
  assert.equal(shutter.colliders[0].active, false);
  world.setDoor('shutterA', 0);
  world.setDoorTravel('shutterA', 0.25);
  assert.ok(Math.abs(sheet.scale.y - (shutter.h - (shutter.h - stub) * 0.25)) < 1e-9);
  world.setDoor('shutterA', 0);
  assert.equal(sheet.scale.y, shutter.h);
  assert.throws(() => world.setDoorTravel('nowhere', 0.5));
  world.setDoor('shutterA', shutter.steps);
  // A ray along the street passes the gate, shut or open: it is posts and bars, which stop a body and no bullet.
  const from = new THREE.Vector3(0, 1, gate.r[3] + 6);
  const north = new THREE.Vector3(0, 0, -1);
  world.setDoor('gate', 0);
  assert.equal(world.raycast(from, north, 8), null);
  assert.ok(gate.colliders.every((c) => c.active && c.solid && !c.bullets));
  world.setDoor('gate', gate.steps);
  assert.equal(world.raycast(from, north, 8), null);
  // A shutter is a sheet of steel: shut it stops the ray, open it does not.
  const inside = new THREE.Vector3(0, 1, shutter.r[3] + 3);
  world.setDoor('shutterA', 0);
  const hit = world.raycast(inside, north, 30);
  assert.ok(hit && hit.collider === shutter.colliders[0] && Math.abs(hit.dist - 3) < 1e-9);
  world.setDoor('shutterA', shutter.steps);
  const past = world.raycast(inside, north, 5);
  assert.equal(past, null);
  const down = world.raycast(new THREE.Vector3(0, 2, 0), new THREE.Vector3(0, -1, 0), 10);
  assert.ok(down && down.collider === null && Math.abs(down.dist - 2) < 1e-9, 'the ground stops a ray');
});

test('level world: dispose takes it out of the scene and frees its geometry, its sign atlas and nothing of the arena', () => {
  const s = stage();
  const world = createLevelWorld(s.ctx, compileLevel(LEVEL));
  let freed = 0;
  let own = 0;
  let arena = 0;
  const geometries = new Set(meshesOf(world.group).map((m) => m.geometry));
  world.group.traverse((o) => { if (o.isPoints) geometries.add(o.geometry); });
  for (let step = 0; step <= world.level.doors.gate.steps; step++) { world.setDoor('gate', step); geometries.add(world.group.getObjectByName('level:door:gate').geometry); }
  for (const geometry of geometries) geometry.addEventListener('dispose', () => { freed += 1; });
  world.materials.town.addEventListener('dispose', () => { own += 1; });
  world.materials.town.map.addEventListener('dispose', () => { own += 1; });
  for (const name of MATERIALS) s.ctx.arena.world.shared.materials[name].addEventListener('dispose', () => { arena += 1; });
  world.setVisible(true);
  world.dispose();
  assert.equal(s.ctx.scene.children.length, 0);
  assert.equal(world.group.visible, false);
  assert.equal(freed, geometries.size, 'every geometry of the chapter, the gate\'s five steps among them');
  assert.equal(own, 2, 'the town\'s material and its atlas');
  assert.equal(arena, 0, 'the arena\'s materials are the arena\'s');
});

// ---- glows, halos, signs and dressing ---------------------------------------------------------------

test('level world: every glow is one instance of one mesh and every halo one point; setLamp puts out a lamp\'s glass, its halo and its light', () => {
  const s = stage();
  const level = compileLevel(LEVEL);
  const world = createLevelWorld(s.ctx, level);
  const glass = world.group.getObjectByName('level:glows');
  const halos = world.group.getObjectByName('level:halos');
  assert.ok(glass.isInstancedMesh && halos.isPoints);
  assert.equal(glass.material, s.ctx.arena.world.shared.materials.glow, 'in the arena\'s glowing material');
  assert.equal(glass.count, world.glows.length);
  assert.equal(world.stats.glows, world.glows.length);
  assert.equal(halos.geometry.attributes.position.count, world.glows.filter((g) => g.halo).length);
  assert.equal(world.stats.halos, 16, 'twelve lamps, the beacon and three fuse boxes');
  // No lamp post leaves a glowing box of its own in a bucket: a lamp could not be put out.
  assert.ok(!world.stats.buckets.some((b) => b.key === 'glow'));
  const color = new THREE.Color();
  const bright = (i) => { glass.getColorAt(i, color); return color.r + color.g + color.b; };
  const halo = (i) => { const c = halos.geometry.attributes.color; const k = world.glows.slice(0, i + 1).filter((g) => g.halo).length - 1; return c.getX(k) + c.getY(k) + c.getZ(k); };
  // Every lamp and tube of the pool has its glow, and each can be put out and lit again.
  world.lampHeads.forEach((head, i) => {
    if (head.glow < 0) { assert.equal(world.setLamp(i, false), false, 'a dead lamp'); return; }
    const g = world.glows[head.glow];
    assert.ok(Math.abs(g.x - head.x) < 0.01 && Math.abs(g.z - head.z) < 0.01 && Math.abs(g.y - head.y) < 0.2, `light ${i} and its glass are in one place`);
    assert.ok(bright(head.glow) > 3, `light ${i} burns brighter than white`);
    assert.equal(world.setLamp(i, false), true);
    assert.ok(bright(head.glow) < 0.3 && !head.lit && !g.lit, `light ${i} out`);
    if (g.halo) assert.equal(halo(head.glow), 0);
    assert.equal(world.setLamp(i, true), true);
    assert.ok(bright(head.glow) > 3 && head.lit);
    if (g.halo) assert.ok(halo(head.glow) > 1);
  });
  assert.ok(world.lampHeads.filter((h) => h.kind === 'tube').every((h) => !world.glows[h.glow].halo), 'a tube has no halo');
  // The loudspeaker's beacon is dark until it is called for; the gate's button is lit.
  const beacon = world.glows.findIndex((g) => g.id === 'beacon');
  const button = world.glows.findIndex((g) => g.id === 'gateButton');
  const event = level.events.find((e) => e.speaker);
  assert.ok(Math.abs(world.glows[beacon].x - event.speaker.at[0]) < 0.01 && Math.abs(world.glows[beacon].z - event.speaker.at[1]) < 0.01, 'the beacon stands where the level puts the loudspeaker');
  assert.ok(world.glows[beacon].y > event.speaker.height, 'over the horns');
  assert.ok(Math.hypot(world.glows[button].x - event.x, world.glows[button].z - event.z) < 0.3, 'the button is on the control box, where the level puts it');
  assert.ok(bright(beacon) < 0.3 && bright(button) > 1);
  assert.equal(world.setSignal('beacon', true), true);
  assert.ok(bright(beacon) > 3 && halo(beacon) > 0.9);
  assert.equal(world.setSignal('beacon', 0.5), true);
  assert.ok(bright(beacon) > 1 && halo(beacon) < 0.9);
  assert.equal(world.setSignal('beacon', false), true);
  assert.ok(bright(beacon) < 0.3 && halo(beacon) === 0);
  assert.equal(world.setSignal('nothing', true), false);
  // The fuse boxes, drawn last and dark: each with a lamp of its own on the wall the level names, and
  // nothing to walk into.
  const lamps = world.glows.slice(-level.fuses.length);
  assert.deepEqual(lamps.map((g) => [g.id, g.lit]), level.fuses.map((f) => [f.id, false]));
  lamps.forEach((g, i) => {
    const f = level.fuses[i];
    assert.ok(Math.hypot(g.x - f.x, g.z - f.z) < 0.2 && g.y > 1.5 && g.y < 2, `${f.id}: ${g.x}, ${g.y}, ${g.z}`);
    assert.ok(!level.colliders.some((c) => c.minX < f.stand.x + 0.4 && c.maxX > f.stand.x - 0.4 && c.minZ < f.stand.z + 0.4 && c.maxZ > f.stand.z - 0.4), `${f.id}: the ground before it is free`);
    assert.equal(world.setSignal(f.id, true), true);
    assert.equal(world.setSignal(f.id, false), true);
  });
});

test('signs: the town\'s atlas has a region for every sign, inside its 1 024 pixels, and no two overlap', () => {
  const names = Object.keys(TOWN_SIGN);
  assert.ok(names.length >= 40);
  for (const name of names) {
    const [x, y, w, h] = TOWN_SIGN[name];
    assert.ok(Number.isInteger(x) && Number.isInteger(y) && w > 4 && h > 4, name);
    assert.ok(x >= 0 && y >= 0 && x + w <= ATLAS_SIZE && y + h <= ATLAS_SIZE, `${name} lies inside the atlas`);
  }
  for (let i = 0; i < names.length; i++) {
    for (let j = i + 1; j < names.length; j++) {
      const a = TOWN_SIGN[names[i]];
      const b = TOWN_SIGN[names[j]];
      assert.ok(a[0] + a[2] <= b[0] || b[0] + b[2] <= a[0] || a[1] + a[3] <= b[1] || b[1] + b[3] <= a[1], `${names[i]} and ${names[j]} overlap`);
    }
  }
  // Design 2.6's own regions, and a board for every trade a shop row may draw.
  for (const name of ['hall', 'redStar', 'market', 'clinic', 'checkpoint', 'banner', 'plate', 'notice0', 'notice1', 'notice2', 'notice3', 'timetable', 'archName', 'shutter']) assert.ok(TOWN_SIGN[name], name);
  assert.ok(SHOP_SIGNS.length >= 12);
  for (const id of SHOP_SIGNS) assert.ok(TOWN_SIGN[`shop:${id}`], id);
});

test('signs: the atlas is painted region by region; a chapter paints its first room\'s with the build and the rest over the next frames', () => {
  const signs = townSigns();
  const all = Object.keys(TOWN_SIGN).length;
  assert.equal(signs.left, all, 'a painter for every region, and nothing painted yet');
  signs.paint(['shutter', 'banner', 'shutter', 'no such sign']);
  assert.equal(signs.left, all - 2, 'a region is painted once');
  assert.equal(signs.next(5), all - 7);
  assert.equal(signs.next(Infinity), 0);
  assert.equal(signs.next(3), 0);
  // The world: what the build leaves is painted a few regions a frame once the chapter is shown.
  const s = stage();
  const world = createLevelWorld(s.ctx, compileLevel(LEVEL));
  const atlas = world.materials.town.map;
  const built = atlas.version;
  world.update(0.016);
  assert.equal(atlas.version, built, 'hidden, it paints nothing');
  world.setVisible(true);
  let frames = 0;
  let last = atlas.version;
  for (let i = 0; i < 60; i++) { world.update(0.016); if (atlas.version !== last) { frames += 1; last = atlas.version; } }
  assert.equal(frames, Math.ceil((all - 5) / W.signsPerFrame), 'the atlas is sent again once for each frame that painted, then never');
});

// ---- the signs' words on the two pages (owner's decision D-14) ------------------------------------------

/**
 * Runs `fn` with a canvas that writes down every call and every property set of its 2D context,
 * in order: ['call', name, ...arguments] and ['set', name, value]. A gradient is written as the
 * word 'gradient'; its colour stops are calls like any other.
 */
function recorded(fn) {
  const log = [];
  const plain = (v) => (v === g ? 'gradient' : typeof v === 'number' ? Math.round(v * 1000) / 1000 : v);
  const g = new Proxy({}, {
    get: (o, k) => (k in o ? o[k] : (...args) => { log.push(['call', String(k), ...args.map(plain)]); return g; }),
    set: (o, k, v) => { log.push(['set', String(k), plain(v)]); o[k] = v; return true; },
  });
  const real = globalThis.document.createElement;
  globalThis.document.createElement = () => ({ width: 0, height: 0, style: {}, getContext: () => g });
  try { fn(); } finally { globalThis.document.createElement = real; }
  return log;
}

/** The whole atlas in a language, as the calls of each region: {name: [call, ...]}, and every call in order. */
function paintedIn(lang) {
  const log = lang === undefined ? recorded(() => townSigns().next(Infinity)) : recorded(() => townSigns(lang).next(Infinity));
  const names = Object.keys(TOWN_SIGN);
  const byRegion = {};
  let at = null;
  for (const entry of log) {
    if (entry[0] === 'call' && entry[1] === 'translate') {
      const name = names.find((n) => TOWN_SIGN[n][0] === entry[2] && TOWN_SIGN[n][1] === entry[3]);
      if (name) { at = name; byRegion[at] = []; continue; }
    }
    if (at) byRegion[at].push(entry);
  }
  return { log, byRegion };
}

/** Every piece of text a region paints: [string, px of its font], the font read from the last one set. */
function wordsOf(calls) {
  const out = [];
  let px = 0;
  for (const c of calls) {
    if (c[0] === 'set' && c[1] === 'font') px = Number(/ ([\d.]+)px /.exec(c[2])[1]);
    if (c[0] === 'call' && c[1] === 'fillText') out.push([c[2], px]);
  }
  return out;
}
const HAN = /[\u3400-\u9fff]/;

test('signs: the Chinese page is painted call for call as the preview painted it, but for the colour of two crosses, whatever the page was before', () => {
  // The digest of every canvas call of the whole atlas, taken from the tree of the preview
  // (commit b75bf60, src/campaign/signs.js) with this same recorder: 2 996 calls and sets.
  const PREVIEW = { entries: 2996, sha256: '7886be711a7f01f0e9ae31b447c242c98cdbff97c843617ef43dba6b96f80a66' };
  // The cross of the clinic's board and of the medicine box's lid is the green of the box that is carried, where
  // the preview painted a red cross on white (the reserved emblem of a real organisation): two bars each, and
  // nothing else of the atlas has that green. With the preview's red in those four places the digest is the preview's.
  const GREEN = '#1faa55';
  const isCross = (e) => e[0] === 'set' && e[1] === 'fillStyle' && e[2] === GREEN;
  const digest = (log) => createHash('sha256').update(JSON.stringify(log.map((e) => (isCross(e) ? ['set', 'fillStyle', '#c0281f'] : e)))).digest('hex');
  const zh = paintedIn('zh');
  assert.deepEqual(Object.keys(zh.byRegion).filter((name) => zh.byRegion[name].some(isCross)).sort(), ['clinic', 'cross']);
  assert.deepEqual([zh.byRegion.clinic.filter(isCross).length, zh.byRegion.cross.filter(isCross).length, zh.log.filter(isCross).length], [2, 2, 4]);
  for (const name of ['clinic', 'cross']) {
    const calls = zh.byRegion[name];
    const bars = calls.filter((e, i) => e[0] === 'call' && e[1] === 'fillRect' && i > 0 && isCross(calls[i - 1]));
    assert.equal(bars.length, 2, `${name}: each green is the colour of one bar of the cross`);
  }
  assert.ok(!zh.byRegion.clinic.slice(0, 8).some((e) => e[0] === 'set' && e[1] === 'fillStyle' && e[2] === '#c0281f'), 'no red bar is painted on the clinic\'s white before its name');
  assert.deepEqual({ entries: zh.log.length, sha256: digest(zh.log) }, PREVIEW);
  assert.equal(digest(paintedIn(undefined).log), PREVIEW.sha256, 'no language given: the Chinese page');
  assert.equal(digest(paintedIn('fr').log), PREVIEW.sha256, 'a language there is no page for: the Chinese page');
  assert.equal(Object.keys(zh.byRegion).length, Object.keys(TOWN_SIGN).length);
  // Not one Latin letter on it, and no Chinese sign lost a character: the list of both wordings is the atlas's own.
  for (const sign of SIGN_WORDS.filter((x) => !x.atlas)) {
    const said = wordsOf(zh.byRegion[sign.id]).map((x) => x[0]).join('');
    for (const ch of sign.zh.replace(/[\s\/·]/g, '')) assert.ok(said.includes(ch), `${sign.id} says ${ch}`);
  }
  for (const name of Object.keys(zh.byRegion)) for (const [str] of wordsOf(zh.byRegion[name])) assert.ok(!/[A-Za-z]{2}/.test(str), `${name} paints "${str}"`);
});

test('signs: on the English page a name keeps its Chinese over a smaller English line, and a sentence or a notice is in English', () => {
  const zh = paintedIn('zh');
  const en = paintedIn('en');
  const kinds = {};
  for (const sign of SIGN_WORDS.filter((x) => !x.atlas)) (kinds[sign.id] || (kinds[sign.id] = [])).push(sign);
  // Every region that paints a word in Chinese is in the list, with both wordings.
  for (const name of Object.keys(zh.byRegion)) {
    const words = wordsOf(zh.byRegion[name]).filter(([str]) => HAN.test(str));
    assert.equal(words.length > 0, !!kinds[name], `${name} ${words.length ? 'has words and is listed' : 'has no words and is not listed'}`);
  }
  for (const id of Object.keys(kinds)) {
    const said = wordsOf(en.byRegion[id]);
    const text = said.map((x) => x[0]).join(' | ');
    const name = kinds[id].find((x) => x.kind === 'name');
    const notices = kinds[id].filter((x) => x.kind === 'notice');
    if (kinds[id][0].kind === 'kept') {
      assert.deepEqual(en.byRegion[id], zh.byRegion[id], `${id} is the same on both pages`);
      continue;
    }
    if (name) {
      // The Chinese stays, every character of it; the English line is there, and smaller.
      const han = said.filter(([str]) => HAN.test(str));
      for (const ch of name.zh.replace(/[\s·]/g, '')) assert.ok(han.some(([str]) => str.includes(ch)), `${id} keeps ${ch}: ${text}`);
      const line = said.find(([str]) => str === name.en);
      assert.ok(line, `${id} says "${name.en}": ${text}`);
      const hanPx = Math.max(...han.map((x) => x[1]));
      assert.ok(line[1] <= hanPx * 0.62, `${id}: the English line is ${line[1]} px under characters of ${hanPx} px`);
      // What else the board says is a notice: nothing else of it is Chinese.
      for (const [str] of han) assert.ok(name.zh.replace(/\s/g, '').includes(str.replace(/\s/g, '')) || str === '★', `${id} still paints "${str}"`);
    } else {
      for (const [str] of said) assert.ok(!HAN.test(str) || str === '★', `${id} is a notice and still paints "${str}"`);
    }
    for (const notice of notices) {
      // Every word of the English wording is painted (the list joins lines with spaces and strokes).
      for (const word of notice.en.split(/[\s\/]+/).filter((w) => /[A-Za-z0-9]/.test(w))) assert.ok(text.includes(word), `${id} says "${word}": ${text}`);
    }
    assert.ok(said.every(([str]) => str.length > 0));
  }
  // English is plain capitals or plain sentences: no letter outside the Latin alphabet's plain ones.
  for (const sign of SIGN_WORDS) if (sign.kind !== 'kept') assert.match(sign.en, /^[A-Za-z0-9 .,:'&·→—\/-]+$/, sign.id);
  // What has no words is painted the same on both pages.
  for (const name of Object.keys(TOWN_SIGN)) if (!kinds[name]) assert.deepEqual(en.byRegion[name], zh.byRegion[name], name);
  // Nothing new in the atlas: the same regions, the same rectangles.
  assert.deepEqual(Object.keys(en.byRegion).sort(), Object.keys(zh.byRegion).sort());
});

test('signs: an atlas painted over in the other language wipes each region as its turn comes', () => {
  const log = recorded(() => {
    const first = townSigns('zh');
    first.next(Infinity);
    const again = townSigns('en', first.canvas);
    assert.equal(again.canvas, first.canvas);
    assert.deepEqual([first.lang, again.lang, again.left], ['zh', 'en', Object.keys(TOWN_SIGN).length]);
    again.paint(['banner']);
  });
  const wipes = log.filter((c) => c[0] === 'call' && c[1] === 'clearRect');
  assert.deepEqual(wipes, [['call', 'clearRect', 0, 0, TOWN_SIGN.banner[2], TOWN_SIGN.banner[3]]], 'a first painting wipes nothing; a second wipes the region it paints');
  const said = log.filter((c) => c[0] === 'call' && c[1] === 'fillText').map((c) => c[2]);
  assert.deepEqual(said.slice(-1), ['TEMPORARY SHELTER · PLEASE REGISTER']);
});

test('signs: the arena\'s four regions are painted in English and put back exactly; a canvas that keeps its pixels to itself is left alone', () => {
  // A canvas that hands out what it holds: a region read is a token of its rectangle.
  const calls = [];
  const said = [];
  const g = new Proxy({
    getImageData: (x, y, w, h) => ({ data: [x, y, w, h], rect: [x, y, w, h] }),
    putImageData: (pixels, x, y) => { calls.push(['put', pixels.rect, x, y]); },
    fillText: (str) => { said.push(str); },
  }, { get: (o, k) => (k in o ? o[k] : () => g), set: (o, k, v) => { o[k] = v; return true; } });
  const kept = arenaInEnglish(g);
  assert.deepEqual(kept.map((k) => [k.x, k.y, ...k.pixels.rect.slice(2)]), ARENA_WORDS.map((id) => SIGN[id]));
  assert.deepEqual(ARENA_WORDS, SIGN_WORDS.filter((x) => x.atlas === 'arena').map((x) => x.id));
  for (const sign of SIGN_WORDS.filter((x) => x.atlas === 'arena')) assert.ok(said.includes(sign.en), `${sign.id} says "${sign.en}"`);
  // Two English lines as the originality check left them: the sprayed line is nobody else's door writing, and the
  // scale is the market's public one.
  const english = (id) => SIGN_WORDS.find((x) => x.id === id).en;
  assert.equal(english('keepShut'), 'KEEP IT SHUT · THEY ARE OUTSIDE');
  assert.equal(english('scale'), 'PUBLIC SCALE');
  assert.ok(said.every((str) => !HAN.test(str)));
  putBack(g, kept);
  assert.deepEqual(calls, ARENA_WORDS.map((id) => ['put', SIGN[id], SIGN[id][0], SIGN[id][1]]), 'each region has its own pixels back, where they were');
  // No pixels to keep: nothing is painted.
  const mute = [];
  const closed = new Proxy({ fillText: (str) => mute.push(str) }, { get: (o, k) => (k in o ? o[k] : undefined) });
  assert.equal(arenaInEnglish(closed), null);
  assert.deepEqual(mute, []);
});

test('level world: the signs follow the page\'s language at every showing, and the arena has its own signs back when the chapter is hidden', () => {
  const before = getLanguage();
  const real = globalThis.document.createElement;
  try {
    // A town atlas that says what is painted on it, and an arena atlas that hands out its pixels.
    const town = [];
    const townG = new Proxy({ fillText: (str) => town.push(str) }, { get: (o, k) => (k in o ? o[k] : () => townG), set: (o, k, v) => { o[k] = v; return true; } });
    globalThis.document.createElement = () => ({ width: 0, height: 0, style: {}, getContext: () => townG });
    const arena = [];
    const arenaG = new Proxy({
      getImageData: (x, y, w, h) => ({ data: [0], rect: [x, y, w, h] }),
      putImageData: (pixels) => { arena.push(['put', ...pixels.rect]); },
      fillText: (str) => { arena.push(str); },
    }, { get: (o, k) => (k in o ? o[k] : () => arenaG), set: (o, k, v) => { o[k] = v; return true; } });
    const s = stage();
    const map = { image: { getContext: () => arenaG }, needsUpdate: false };
    s.ctx.arena.world.shared.materials.signLit.map = map;
    setLanguage('zh', { remember: false });
    const world = createLevelWorld(s.ctx, compileLevel(LEVEL));
    const atlas = world.materials.town.map;
    assert.ok(town.includes('临时安置点 · 请登记') && !town.some((str) => /SHELTER/.test(str)), 'built on the Chinese page: the first room\'s signs in Chinese');
    world.setVisible(true);
    for (let i = 0; i < 30; i++) world.update(0.016);
    assert.deepEqual(arena, [], 'on the Chinese page the arena\'s atlas is not touched');
    assert.equal(map.needsUpdate, false);
    // The language is changed in the middle of the run: nothing moves until the next showing.
    const said = town.length;
    const version = atlas.version;
    setLanguage('en', { remember: false });
    for (let i = 0; i < 30; i++) world.update(0.016);
    assert.deepEqual([town.length, atlas.version, arena.length], [said, version, 0]);
    // The next start: the first room's signs at once, the rest over the next frames; the arena's four in English.
    world.setVisible(false);
    world.setVisible(true);
    assert.ok(town.slice(said).includes('TEMPORARY SHELTER · PLEASE REGISTER'));
    assert.ok(atlas.version > version);
    assert.ok(!town.slice(said).includes('WAITING HALL'), 'the station\'s name is not of the first room');
    for (let i = 0; i < 30; i++) world.update(0.016);
    assert.ok(town.slice(said).includes('WAITING HALL'));
    // (a sprayed line is three passes of the can: each wording once or three times)
    assert.deepEqual([...new Set(arena.filter((x) => typeof x === 'string'))].sort(), SIGN_WORDS.filter((x) => x.atlas === 'arena').map((x) => x.en).sort());
    assert.equal(map.needsUpdate, true);
    // Shown again without having been hidden (a retry): nothing is painted twice.
    const twice = [town.length, arena.length];
    world.setVisible(true);
    assert.deepEqual([town.length, arena.length], twice);
    // Hidden: the arena has its four regions back; the town's atlas waits as it is.
    map.needsUpdate = false;
    world.setVisible(false);
    assert.deepEqual(arena.slice(twice[1]), ARENA_WORDS.map((id) => ['put', ...SIGN[id]]));
    assert.equal(map.needsUpdate, true);
    assert.equal(town.length, twice[0]);
    // Back on the Chinese page, the next showing paints the Chinese again and leaves the arena alone.
    setLanguage('zh', { remember: false });
    const puts = arena.length;
    world.setVisible(true);
    for (let i = 0; i < 30; i++) world.update(0.016);
    assert.ok(town.slice(twice[0]).includes('临时安置点 · 请登记') && town.slice(twice[0]).includes('候'));
    assert.equal(arena.length, puts);
    // A chapter built on the English page is English from its first frame, and dispose gives the arena its own back.
    setLanguage('en', { remember: false });
    const from = town.length;
    const mark = arena.length;
    const second = createLevelWorld(s.ctx, compileLevel(LEVEL));
    assert.ok(town.slice(from).includes('TEMPORARY SHELTER · PLEASE REGISTER') && !town.slice(from).includes('临时安置点 · 请登记'));
    assert.equal(arena.length, mark, 'not shown yet: the arena is the arena\'s');
    second.setVisible(true);
    assert.ok(arena.length > mark);
    second.dispose();
    assert.deepEqual(arena.slice(-ARENA_WORDS.length), ARENA_WORDS.map((id) => ['put', ...SIGN[id]]));
    world.dispose();
  } finally {
    globalThis.document.createElement = real;
    setLanguage(before, { remember: false });
  }
});

test('dressing: every entry of the level has a builder and a sign, and the shelters hold what a shelter holds', () => {
  const level = compileLevel(LEVEL);
  assert.ok(level.dress.length >= 100);
  for (const d of level.dress) {
    assert.ok(DRESS_USES.includes(d.use), `no dressing "${d.use}"`);
    if (d.use === 'sign') assert.ok(d.atlas === 'arena' ? SIGN[d.id] : TOWN_SIGN[d.id], `no sign "${d.id}"`);
    if (d.use === 'shopRow') for (const id of d.signs || []) assert.ok(id === null || TOWN_SIGN[`shop:${id}`], `no shop "${id}"`);
  }
  // The arena's regions the design says to use again.
  const arena = level.dress.filter((d) => d.use === 'sign' && d.atlas === 'arena').map((d) => d.id);
  for (const id of ['quarantine', 'keepShut', 'survivors']) assert.ok(arena.includes(id), id);
  // The paint on the long container keeps clear of the number at its east end (container() in src/world.js:
  // 2.2 m wide, its middle 1.5 m from the end), and stays on the container.
  const line = level.dress.find((d) => d.use === 'sign' && d.id === 'quarantine');
  const long = level.props.find((p) => p.use === 'container12' && Math.abs(p.z + 1.22 - line.z) < 0.05);
  const half = 12.19 / 2;
  assert.ok(line.x + line.w / 2 < long.x + half - 1.5 - 1.1, 'the paint ends before the number begins');
  assert.ok(line.x - line.w / 2 > long.x - half, 'and begins on the container');
  // Both shelters: a roof, the shutter's frame, a tube, the banner, a table with the flasks, and
  // outside the green plate and the sprayed arrow. The medicine box on that table is the one a
  // survivor can take (an item spot of the level), and no second one is painted beside it.
  const within = (d, zone) => { const z = d.z !== undefined ? d.z : (d.r[1] + d.r[3]) / 2; return z >= zone.minZ - 1 && z <= zone.maxZ + 1; };
  for (const [id, door] of [['shelterA', 'shutterA'], ['shelterB', 'shutterB']]) {
    const zone = level.zones.find((z) => z.id === id);
    const here = level.dress.filter((d) => (d.z !== undefined || d.r) && within(d, zone));
    assert.ok(here.some((d) => d.use === 'roof'), `${id}: a roof`);
    assert.ok(level.dress.some((d) => d.use === 'shutterFrame' && d.door === door), `${id}: the shutter's frame`);
    assert.ok(here.some((d) => d.use === 'tube'), `${id}: a tube`);
    assert.ok(here.some((d) => d.use === 'sign' && d.id === 'banner'), `${id}: the banner`);
    const table = here.find((d) => d.use === 'table' && d.thermos !== undefined);
    assert.ok(table, `${id}: flasks on a table`);
    assert.equal(table.box, undefined, `${id}: no painted medicine box`);
    assert.ok(level.spots.item.some((it) => it.kind === 'box' && it.tier === 'sure' && Math.abs(it.x - table.x) <= table.w / 2 && Math.abs(it.z - table.z) < 0.4), `${id}: the medicine box that lies on it`);
    assert.ok(here.some((d) => d.use === 'sign' && d.id === 'plate'), `${id}: the green plate`);
    assert.ok(here.some((d) => d.use === 'sign' && d.atlas === 'arena' && d.id === 'survivors'), `${id}: the sprayed arrow`);
  }
  // An item or a gun that lies on a table lies on a table that is drawn, and nobody is stopped by it.
  const tables = level.dress.filter((d) => d.use === 'table');
  for (const at of [[-5.5, 9.5], [-4.5, 9.5], [3.5, 9.5], [8, -272.5], [-8, -272.5]]) {
    assert.ok(tables.some((t) => Math.abs(t.x - at[0]) <= (t.w || 1.8) / 2 && Math.abs(t.z - at[1]) < 0.4), `a table at ${at}`);
  }
});

test('solids: every look a solid names can be drawn, and a look nobody names is refused', () => {
  const level = compileLevel(LEVEL);
  for (const solid of level.solids) if (solid.look) assert.ok(SOLID_LOOK_NAMES.includes(solid.look), `no look "${solid.look}"`);
  assert.ok(level.solids.filter((x) => x.look).length >= 30, 'the shelters, the clinic, the market and the checkpoint name theirs');
  // A look the chapter does not place yet is still drawn when a level asks for it: the parked three-wheeler.
  const plain = createLevelWorld(stage().ctx, level).stats.triangles;
  const more = { ...LEVEL, solids: [...LEVEL.solids, { r: [3.75, -80.4, 4.95, -78.1], h: 1.1, kind: 'stall', look: 'trike' }] };
  assert.ok(createLevelWorld(stage().ctx, compileLevel(more)).stats.triangles > plain + 100);
  const wrong = { ...LEVEL, solids: [...LEVEL.solids, { r: [3.75, -80.4, 4.95, -78.1], h: 1.1, kind: 'stall', look: 'spaceship' }] };
  assert.throws(() => createLevelWorld(stage().ctx, compileLevel(wrong)), /no look "spaceship"/);
});

test('dressing: it adds no collider, no light and nothing to the scene; a level without it is the same to walk', () => {
  const s = stage();
  const dressed = compileLevel(LEVEL);
  const bare = compileLevel({ ...LEVEL, dress: [] });
  assert.equal(dressed.colliders.length, bare.colliders.length);
  dressed.colliders.forEach((c, i) => assert.deepEqual(box(c), box(bare.colliders[i])));
  const holder = new THREE.Group();
  s.ctx.scene.add(holder);
  const world = createLevelWorld(s.ctx, dressed, { parent: holder });
  assert.equal(world.colliders.length, dressed.colliders.length);
  assert.equal(s.ctx.scene.children.length, 1);
  let lights = 0;
  world.group.traverse((o) => { if (o.isLight) lights += 1; });
  assert.equal(lights, 0);
  const plain = createLevelWorld(stage().ctx, bare);
  assert.ok(world.stats.triangles > plain.stats.triangles + 5000, 'the dressing is drawn');
  assert.equal(world.stats.meshes, plain.stats.meshes, 'and costs no mesh: it is merged into the buckets the solids and the wrecks are in');
});

test('doors: a shutter\'s chain hangs inside its shelter, and where a person stands to pull it is free ground beside it', () => {
  const level = compileLevel(LEVEL);
  const nav = createFields(level);
  for (const [id, zoneId] of [['shutterA', 'shelterA'], ['shutterB', 'shelterB']]) {
    const door = level.doors[id];
    const chain = door.chain;
    assert.ok(chain, `${id} has a chain`);
    const zone = level.zones.find((z) => z.id === zoneId);
    assert.equal(level.zoneAt(chain.stand.x, chain.stand.z).id, zoneId, `${id}: pulled from inside the shelter`);
    assert.equal(chain.zone, zoneId);
    assert.ok(chain.stand.x > zone.minX && chain.stand.x < zone.maxX && chain.stand.z > zone.minZ && chain.stand.z < zone.maxZ);
    assert.ok(Math.hypot(chain.x - chain.stand.x, chain.z - chain.stand.z) <= 1.2, `${id}: the chain is within reach`);
    // Beside the opening, not in it: the sheet comes down clear of whoever pulls.
    assert.ok(chain.stand.x > door.r[2] + 0.3 || chain.stand.x < door.r[0] - 0.3, `${id}: beside the opening`);
    const r = CONFIG.player.radius;
    for (const c of level.colliders) {
      if (c.active === false) continue;
      const clear = chain.stand.x + r <= c.minX || chain.stand.x - r >= c.maxX || chain.stand.z + r <= c.minZ || chain.stand.z - r >= c.maxZ;
      assert.ok(clear, `${id}: nothing solid where the person stands`);
    }
    assert.ok(Number.isFinite(nav.route.distanceTo(chain.stand.x, chain.stand.z)), `${id}: the place can be walked to`);
  }
  assert.equal(level.doors.gate.chain, null, 'the gate is worked from its control box, which the level\'s event names');
});

// ---- the fields -----------------------------------------------------------------------------------

test('fields: the route field leads from the start to the end with every door open, whatever the doors do', () => {
  const level = compileLevel(LEVEL);            // every door shut
  const fields = createFields(level);
  assert.deepEqual(fields.end, { x: 0, z: -277 });
  assert.ok(Math.abs(fields.route.distanceTo(level.start.x, level.start.z) - level.length) < 0.05, 'the way is the lint\'s 317.8 m');
  assert.ok(Math.abs(fields.metresAt(level.start.x, level.start.z)) < 0.05);
  assert.ok(Math.abs(fields.metresAt(0, -277) - level.length) < 0.05);
  for (const id of Object.keys(level.doors)) assert.equal(level.doors[id].step, 0, `${id} is left as it stood`);
  // Metres grow along the way.
  let last = -1;
  for (const p of level.route.filter((q) => !q.optional)) {
    const m = fields.metresAt(p.x, p.z);
    assert.ok(m > last, `${p.id}: ${m}`);
    last = m;
  }
  assert.equal(fields.metresAt(-29.5, -100) === null || fields.metresAt(-29.5, -100) >= 0, true);
});

test('fields: a survivor\'s field knows the doors as they stand, reaches 72 m of path, and is made again when a door moves', () => {
  const level = compileLevel(LEVEL);
  const fields = createFields(level);
  assert.equal(fields.bySurvivor.length, 1);
  const human = { pos: { x: level.start.x, z: level.start.z } };
  fields.place([human]);
  const field = fields.bySurvivor[0];
  assert.equal(field.reach, CONFIG.campaign.fields.reach);
  // Shut in the repair shop: no path from the street to the survivor.
  assert.equal(Number.isFinite(field.distanceTo(0, -10)), false);
  level.setDoor('shutterA', 1);
  assert.equal(fields.bySurvivor[0], field, 'the grid does not notice by itself');
  assert.equal(Number.isFinite(fields.bySurvivor[0].distanceTo(0, -10)), false);
  fields.onDoorChange();
  assert.notEqual(fields.bySurvivor[0], field, 'a new grid in the same place of the list');
  assert.equal(fields.stats.grids, 1);
  const d = fields.bySurvivor[0].distanceTo(0, -10);
  assert.ok(Math.abs(d - 23) < 1.5, `23 m down the street from the survivor: ${d}`);
  // Beyond the reach a field says nothing; the route field still does.
  assert.equal(Number.isFinite(fields.bySurvivor[0].distanceTo(0, -120)), false);
  assert.ok(Number.isFinite(fields.route.distanceTo(0, -120)));
});

test('fields: one place of the squad has its turn every 0.05 s, so a field is 0.2 s old at most', () => {
  const F = CONFIG.campaign.fields;
  assert.equal(F.turn * F.turns, 0.2);
  const level = compileLevel(LEVEL);
  openAll(level);
  const fields = createFields(level);
  let clock = 0;
  fields.now = () => { clock += 0.25; return clock; };       // every following "costs" a quarter millisecond
  fields.stats.log = [];
  const human = { pos: { x: 0, z: 13 } };
  fields.place([human]);
  assert.equal(fields.stats.rebuilds, 1);
  for (let i = 0; i < 600; i++) { human.pos.z -= 5 / 60; fields.update(1 / 60, [human]); }
  assert.ok(Math.abs(fields.stats.rebuilds - 1 - 50) <= 1, `10 s are 50 followings of one survivor: ${fields.stats.rebuilds - 1}`);
  assert.equal(fields.stats.log.length, fields.stats.rebuilds);
  assert.ok(Math.abs(fields.stats.ms - fields.stats.rebuilds * 0.25) < 1e-9 && fields.stats.max === 0.25);
  assert.ok(fields.bySurvivor[0].distanceTo(human.pos.x, human.pos.z) < 1.5, 'the field has followed the survivor');
  // A long step holds several turns and loses none; a missing survivor loses its turn.
  const before = fields.stats.rebuilds;
  fields.update(1, [human]);
  assert.equal(fields.stats.rebuilds - before, 5);
  fields.update(1, []);
  assert.equal(fields.stats.rebuilds - before, 5);
});

// ---- the bot ---------------------------------------------------------------------------------------

test('bot: it walks the route field from the repair shop into the waiting hall, and touches nothing else', () => {
  const s = stage();
  const level = compileLevel(LEVEL);
  openAll(level);
  const fields = createFields(level);
  const bot = createBot(s.ctx, () => ({ fields, level }));
  const P = s.player;
  P.pos.set(level.start.x, 0, level.start.z);
  bot.reset();
  const st = s.ctx.input.state;
  const speed = CONFIG.player.walkSpeed;
  let walked = 0;
  let steps = 0;
  const hall = level.zones.find((z) => z.id === 'shelterB');
  const inside = () => P.pos.x > hall.minX && P.pos.x < hall.maxX && P.pos.z > hall.minZ + 0.5 && P.pos.z < hall.maxZ - 0.5;
  while (!inside() && steps < 60 * 240) {
    bot.step(1 / 60);
    // The player's own rule: forward is (-sin yaw, -cos yaw), right is (cos yaw, -sin yaw).
    const sin = Math.sin(P.yaw);
    const cos = Math.cos(P.yaw);
    const vx = (cos * st.moveX - sin * st.moveY) * speed;
    const vz = (-sin * st.moveX - cos * st.moveY) * speed;
    P.pos.x += vx / 60;
    P.pos.z += vz / 60;
    walked += Math.hypot(vx, vz) / 60;
    steps += 1;
    assert.equal(fields.route.isWalkable(P.pos.x, P.pos.z), true, `off the walkable ground at ${P.pos.x.toFixed(1)}, ${P.pos.z.toFixed(1)}`);
  }
  assert.ok(inside(), `in the hall after ${(steps / 60).toFixed(1)} s`);
  assert.ok(walked > 280 && walked < level.length, `walked ${walked.toFixed(1)} m of a way of ${level.length} m`);
  assert.equal(bot.stats.stuck, 0);
  assert.deepEqual([st.fire, st.ads, st.sprint, st.use, st.heal, st.lookX, st.lookY], [false, false, false, false, false, 0, 0]);
  // With no chapter it stands still.
  const idle = createBot(s.ctx, () => null);
  st.moveX = 1; st.moveY = 1;
  idle.step(1 / 60);
  assert.deepEqual([st.moveX, st.moveY], [0, 0]);
});

// ---- entering and leaving -------------------------------------------------------------------------

test('campaign: a visit swaps the world, the path field, the drums and the survivors, and leaving puts the arena back', () => {
  const s = stage();
  const ctx = s.ctx;
  const ended = [];
  ctx.endRun = (result) => ended.push(result);
  const games = createGames(ctx);
  const sceneBefore = ctx.scene.children.length;
  const campaign = games.register(createCampaign(ctx));
  assert.equal(ctx.scene.children.length, sceneBefore + 1, 'one empty group, made with the page');
  assert.equal(campaign.group.children.length, 0, 'no chapter is built until the first start');
  assert.equal(campaign.chapter, null);
  assert.deepEqual(campaign.snapshot().state, 'none');
  const waveSurvivors = ctx.survivors;
  assert.deepEqual(waveSurvivors, [s.player]);
  assert.deepEqual(Object.keys(CHAPTERS), ['c1', 'c2'], 'in the order they are played');
  const held = () => [ctx.world, ctx.nav, ctx.barrels, ctx.survivors];
  const arena = held();
  const children = ctx.scene.children.length;

  for (let visit = 1; visit <= 3; visit++) {
    games.enter('campaign');
    campaign.enter({ game: 'campaign' });
    const c = campaign.chapter;
    assert.equal(ctx.world, c.world);
    assert.equal(ctx.nav, c.fields.bySurvivor[0]);
    assert.equal(ctx.barrels, c.barrels);
    assert.notEqual(ctx.survivors, waveSurvivors);
    // The run's list: the player's own object first, then the companions, and a path field for each.
    assert.equal(ctx.survivors.length, CONFIG.campaign.squad.size);
    assert.equal(ctx.survivors[0], s.player);
    assert.deepEqual(ctx.survivors.slice(1).map((b) => b.id), ['zhou', 'hui', 'shitou']);
    assert.equal(ctx.navs, c.fields.bySurvivor);
    assert.equal(ctx.navs.length, ctx.survivors.length);
    assert.equal(c.world.group.visible, true);
    assert.equal(c.barrels.list.length, 5);
    assert.equal(c.world.colliders.length, c.level.colliders.length + 5, 'the drums block in the world\'s list, every visit the same five');
    assert.equal(c.level.colliders.length, compileLevel(LEVEL_YARD).colliders.length, 'the form with the bus yard');
    // Every visit begins shut in: the first shutter down, the gate shut, the hall's open for whoever arrives, and the one to the yard down.
    assert.deepEqual(campaign.snapshot().doors.steps, { shutterA: 0, gate: 0, shutterB: 1, shutterC: 0 });
    assert.equal(ctx.nav.isWalkable(0, 7.25), false, 'and the path field of the visit knows it');
    assert.deepEqual([s.player.pos.x, s.player.pos.z], [0, 13]);
    assert.equal(ctx.scene.children.length, children, 'the scene has the children it had');
    // Under the mode's group: the chapter, built once, and the companions' figures for the length of the run.
    assert.deepEqual(campaign.group.children.map((o) => o.name).filter((n) => n !== 'squad:look').length, 1, 'the chapter is built once');
    assert.equal(campaign.group.children.filter((o) => o.name === 'squad:look').length, 1, 'the figures of this run');
    const snap = campaign.snapshot();
    assert.deepEqual([snap.chapter, snap.state, snap.done, snap.failed, snap.zone, snap.time], ['c1', 'playing', false, false, 'shelterA', 0]);
    assert.ok(snap.metres < 0.05 && snap.progress < 0.001);

    campaign.step(1 / 60);
    games.enter('wave');
    assert.deepEqual(held(), arena, 'the arena\'s world, path field, drums and survivors');
    assert.deepEqual(ctx.survivors, [s.player], 'the wave game\'s list is the player alone');
    assert.equal(ctx.navs, null, 'and no list of fields is left in the context');
    assert.equal(c.world.group.visible, false);
    assert.equal(campaign.snapshot().state, 'none');
    assert.equal(ctx.scene.children.length, children);
    assert.equal(campaign.group.children.length, 1, 'left: the chapter stays, hidden, and nothing of a companion with it');
  }
  assert.deepEqual(s.calls.filter((line) => line.includes('false')).length, 6, 'the arena was hidden and its drums put away three times');
  assert.deepEqual(ended, []);
  assert.throws(() => campaign.enter({ chapter: 'c9' }), /no chapter/);
});

test('campaign: when a door moves in a run, ctx.nav is the grid that knows the door as it stands', () => {
  const s = stage();
  const ctx = s.ctx;
  ctx.endRun = () => {};
  const games = createGames(ctx);
  const campaign = games.register(createCampaign(ctx));
  assert.equal(campaign.setDoor('shutterA', 0), null, 'no chapter is being played: no door to move');
  const arenaNav = ctx.nav;
  games.enter('campaign');
  campaign.enter({});
  const c = campaign.chapter;
  // The middle of each door: open ground while the door is open, closed while it is shut.
  assert.deepEqual(Object.keys(c.level.doors), ['shutterA', 'gate', 'shutterB', 'shutterC']);
  for (const id of Object.keys(c.level.doors)) campaign.setDoor(id, c.level.doors[id].steps);
  for (const id of Object.keys(c.level.doors)) {
    const r = c.level.doors[id].r;
    const x = (r[0] + r[2]) / 2;
    const z = (r[1] + r[3]) / 2;
    const open = c.level.doors[id].steps;
    assert.equal(ctx.nav.isWalkable(x, z), true, `${id} open`);
    // By the campaign's own call.
    const before = ctx.nav;
    assert.equal(campaign.setDoor(id, 0), c.level.doors[id]);
    assert.notEqual(ctx.nav, before, `${id}: a new grid`);
    assert.equal(ctx.nav, c.fields.bySurvivor[0], `${id}: ctx.nav is the fields' grid`);
    assert.equal(ctx.nav.isWalkable(x, z), false, `${id} shut: closed on the grid the infected read`);
    const same = ctx.nav;
    campaign.setDoor(id, 0);
    assert.equal(ctx.nav, same, `${id}: a door that does not move makes no grid`);
    // By the two calls underneath it, as a rule or an event may make them.
    c.world.setDoor(id, open);
    c.fields.onDoorChange();
    assert.equal(ctx.nav, c.fields.bySurvivor[0], `${id}: ctx.nav follows onDoorChange`);
    assert.equal(ctx.nav.isWalkable(x, z), true, `${id} open again`);
  }
  // A step out of range is the nearest step, and counts as a move only if the door moved.
  campaign.setDoor('gate', 1);
  assert.equal(c.level.doors.gate.step, 1);
  assert.deepEqual([ctx.nav.isWalkable(0, -232.5), ctx.nav.isWalkable(-2.5, -232.5), ctx.nav.isWalkable(2.5, -232.5)], [true, false, false], 'a gate at step 1 is open 2 m in the middle');
  campaign.setDoor('gate', 99);
  assert.equal(c.level.doors.gate.step, 4, 'a step out of range is the last step');
  assert.equal(ctx.nav.isWalkable(-2.5, -232.5), true);
  assert.throws(() => campaign.setDoor('portcullis', 1), /no door "portcullis"/);
  // Left: the arena's grid is back, and a door of the hidden chapter does not take its place.
  games.enter('wave');
  assert.equal(ctx.nav, arenaNav);
  c.world.setDoor('shutterA', 0);
  c.fields.onDoorChange();
  assert.equal(ctx.nav, arenaNav, 'the chapter is not being played: the context is the arena\'s');
  assert.equal(campaign.setDoor('shutterA', 1), null);
  // The next visit puts every door where a run begins and hands out the grid that knows it.
  games.enter('campaign');
  campaign.enter({});
  assert.equal(ctx.nav, c.fields.bySurvivor[0]);
  assert.deepEqual([c.level.doors.shutterA.step, c.level.doors.gate.step, c.level.doors.shutterB.step, c.level.doors.shutterC.step], [0, 0, 1, 0]);
  assert.deepEqual([ctx.nav.isWalkable(0, 7.25), ctx.nav.isWalkable(0, -232.5), ctx.nav.isWalkable(0, -270.25)], [false, false, true]);
});

test('campaign: the run follows the player along the way, finishes when the last shutter is pulled down, fails on a death, and ends once', () => endsInTheHall(() => {
  const s = stage();
  const ctx = s.ctx;
  const ended = [];
  ctx.endRun = (result) => ended.push(result);
  const games = createGames(ctx);
  const campaign = games.register(createCampaign(ctx));
  const start = () => { games.enter('campaign'); campaign.enter({}); };
  start();
  const P = s.player;
  assert.equal(campaign.fail(), true, 'a run can be failed by a call');
  assert.equal(campaign.fail(), false, 'and only once');
  assert.equal(campaign.finish(), false);
  assert.deepEqual([ended.length, ended[0].failed, ended[0].done, ended[0].chapter], [1, true, false, 'c1']);
  assert.deepEqual([campaign.snapshot().state, campaign.snapshot().failed], ['failed', true]);

  // Again: along the street the metres and the zone follow.
  start();
  P.pos.set(0, 0, -100);
  campaign.step(1 / 60);
  let snap = campaign.snapshot();
  assert.equal(snap.state, 'playing');
  assert.ok(snap.metres > 100 && snap.metres < 135 && Math.abs(snap.progress - snap.metres / 317.8) < 1e-9, `${snap.metres} m at z -100`);
  assert.equal(snap.zone, campaign.chapter.level.zoneAt(0, -100).id);
  assert.ok(Math.abs(snap.walked - 113) < 1e-9);
  // Inside the hall the run goes on: the chapter is finished by pulling the last shutter down, which takes
  // standing beside its chain (0.4 s and the chain's 3 s; test/campaign-doors.test.js has the rule's cases).
  const hall = campaign.chapter.level.zones.find((z) => z.id === 'shelterB');
  ctx.input.state.use = false;
  P.pos.set(0, 0, hall.maxZ - P.radius - 0.05);
  for (let i = 0; i < 300; i++) campaign.step(1 / 60);
  assert.equal(campaign.snapshot().state, 'playing', 'standing in the hall is not arriving');
  const chain = campaign.chapter.level.doors.shutterB.chain;
  P.pos.set(chain.stand.x, 0, chain.stand.z);
  for (let i = 0; i < 200; i++) campaign.step(1 / 60);
  assert.equal(campaign.snapshot().state, 'playing', '3.3 s at the chain');
  for (let i = 0; i < 10; i++) campaign.step(1 / 60);
  snap = campaign.snapshot();
  assert.deepEqual([snap.state, snap.done, snap.failed, snap.zone], ['done', true, false, 'shelterB']);
  assert.equal(snap.doors.steps.shutterB, 0, 'the shutter is down');
  assert.ok(snap.far > 310 && snap.far <= 317.8);
  assert.deepEqual([ended.length, ended[1].done, ended[1].failed], [2, true, false]);
  campaign.step(1 / 60);
  assert.equal(ended.length, 2, 'a finished run is not finished again');

  // Again: under the pause screen a run does not end; the end is carried out by the first step after it.
  start();
  ctx.state = { mode: 'paused' };
  assert.equal(campaign.finish(), true);
  assert.deepEqual([campaign.snapshot().state, campaign.snapshot().done, ended.length], ['playing', false, 2], 'paused: still being played, no end screen asked for');
  assert.equal(campaign.fail(), true, 'the later word counts');
  ctx.state.mode = 'playing';
  campaign.step(1 / 60);
  assert.deepEqual([campaign.snapshot().state, ended.length, ended[2].failed, ended[2].done], ['failed', 3, true, false]);
  campaign.step(1 / 60);
  assert.equal(ended.length, 3);
  // Paused, then left: nothing ends afterwards.
  start();
  ctx.state.mode = 'paused';
  campaign.fail();
  games.enter('wave');
  ctx.state.mode = 'playing';
  campaign.step(1 / 60);
  assert.deepEqual([campaign.snapshot().state, ended.length], ['none', 3]);
  delete ctx.state;
  ended.pop();

  // Again: a death fails the run at the next step. In the wave game the same event does nothing here.
  start();
  ctx.game = 'campaign';
  s.events.emit('player:died', {});
  assert.equal(campaign.snapshot().state, 'playing', 'not from inside the event');
  campaign.step(1 / 60);
  assert.deepEqual([campaign.snapshot().state, ended.length, ended[2].failed], ['failed', 3, true]);
  games.enter('wave');
  s.events.emit('player:died', {});
  campaign.step(1 / 60);
  assert.equal(ended.length, 3);
}));

test('fields: as many fields as survivors were last placed, each on its survivor, in one list for good', () => {
  const level = compileLevel(LEVEL);
  const fields = createFields(level);
  const list = fields.bySurvivor;
  assert.equal(list.length, 1);
  const start = level.start;
  const four = [{ x: start.x, z: start.z }, { x: start.x - 1.5, z: start.z + 1 }, { pos: { x: start.x + 1.5, z: start.z + 1 } }, { x: start.x, z: start.z + 2 }];
  fields.place(four);
  assert.equal(fields.bySurvivor, list, 'the same list object: whoever was handed it holds the new fields too');
  assert.equal(list.length, 4);
  assert.equal(new Set(list).size, 4, 'four grids of their own');
  four.forEach((s, i) => {
    const p = s.pos || s;
    assert.ok(list[i].distanceTo(p.x, p.z) < 0.6, `field ${i} leads to survivor ${i}`);
    assert.equal(list[i].reach, CONFIG.campaign.fields.reach);
  });
  assert.ok(list[1].distanceTo(start.x, start.z) > 1, 'and not to the first survivor');
  // Each has its turn: four turns of 0.05 s move all four.
  const before = fields.stats.rebuilds;
  for (let i = 0; i < 4; i++) fields.update(CONFIG.campaign.fields.turn, four);
  assert.equal(fields.stats.rebuilds - before, 4);
  // A door that moves makes all four again, in the same list, each on its survivor still.
  const door = Object.keys(level.doors)[0];
  level.setDoor(door, level.doors[door].steps);
  const old = list.slice();
  fields.onDoorChange();
  assert.equal(fields.bySurvivor, list);
  list.forEach((nav, i) => assert.notEqual(nav, old[i]));
  assert.ok(list[3].distanceTo(four[3].x, four[3].z) < 0.6);
  // A run of one again: one field, the first.
  fields.place([four[0]]);
  assert.equal(list.length, 1);
  const alone = fields.stats.rebuilds;
  for (let i = 0; i < 4; i++) fields.update(CONFIG.campaign.fields.turn, [four[0]]);
  assert.equal(fields.stats.rebuilds - alone, 1, 'one turn in four is the only survivor\'s');
});

test('level world: what a chapter had added to it since the runs it is held against moves no number of the page\'s stream: the fuse boxes are built aside', () => {
  const s = stage();
  const drawn = (level) => {
    const page = Math.random;
    let n = 0;
    Math.random = () => { n++; return 0.5; };
    try { createLevelWorld(s.ctx, level); } finally { Math.random = page; }
    return n;
  };
  const level = compileLevel(LEVEL);
  assert.equal(level.fuses.length, 3);
  assert.equal(drawn(level), drawn({ ...level, fuses: [] }));
  assert.equal(typeof Math.random(), 'number', 'and the stream is the page\'s again');
});
