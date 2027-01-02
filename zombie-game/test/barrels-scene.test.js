// Scene tests of the oil drums (src/barrels.js) in Node, for what the second game mode asks of
// them: each world of the game has drums of its own, so the world is passed in, and a set of drums
// can be put away while another world is played in. What it pins: createBarrels(ctx, world) stands
// its drums at that world's barrelSpots and blocks with colliders in that world's list, not in the
// world the context holds; with no world passed it is the context's world, as it always was; a set
// that is put away is not drawn, blocks nothing, is met by no ray and no blast and is not restocked,
// and comes back as it stood. Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CONFIG } from '../src/config.js';
import { createEvents } from '../src/events.js';

// The drums paint their texture on a canvas: in Node a canvas that takes every call and draws nothing.
const paint = new Proxy({}, { get: (o, k) => (k in o ? o[k] : () => paint), set: (o, k, v) => { o[k] = v; return true; } });
if (typeof globalThis.document === 'undefined') {
  globalThis.document = { createElement: () => ({ width: 0, height: 0, style: {}, getContext: () => paint }) };
}
const { createBarrels } = await import('../src/barrels.js');

const STEP = 1 / 60;
const DOWN_THE_ROAD = [{ x: 40, z: -3 }, { x: 52, z: 4 }, { x: 53.2, z: 4.3 }];
const IN_THE_ARENA = [{ x: -8, z: 12 }, { x: 9, z: -14 }];

const worldOf = (barrelSpots) => ({ barrelSpots, colliders: [], raycast: () => null });

function scene() {
  const events = createEvents();
  const blasts = [];
  const ctx = {
    config: CONFIG, events, scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(),
    renderer: { capabilities: { getMaxAnisotropy: () => 1 } },      // all the drum texture asks of it
    world: worldOf(IN_THE_ARENA),
    player: { alive: true, pos: new THREE.Vector3(0, 0, 0) },
    zombies: { list: [] },
    explode: (position, options) => { blasts.push({ x: position.x, z: position.z, ...options }); },
  };
  return { ctx, events, blasts };
}

const spotsOf = (barrels) => barrels.list.map((b) => ({ x: b.pos.x, z: b.pos.z }));
const blocking = (world) => world.colliders.filter((c) => c.active !== false).length;

test('barrels: the drums stand in the world that is passed in, not in the one the context holds', () => {
  const s = scene();
  const road = worldOf(DOWN_THE_ROAD);
  const barrels = createBarrels(s.ctx, road);
  barrels.reset();
  assert.deepEqual(spotsOf(barrels), DOWN_THE_ROAD);
  assert.equal(road.colliders.length, 3, 'one collider for each drum, in the passed world\'s list');
  assert.equal(blocking(road), 3);
  assert.equal(s.ctx.world.colliders.length, 0, 'nothing is put into the context\'s world');
  for (const c of road.colliders) assert.ok(DOWN_THE_ROAD.some((p) => c.minX < p.x && p.x < c.maxX && c.minZ < p.z && p.z < c.maxZ));
  // They are there to be shot and to block a spawn.
  const hit = barrels.raycast(new THREE.Vector3(30, 0.6, -3), new THREE.Vector3(1, 0, 0), 60);
  assert.ok(hit && hit.barrel === barrels.list[0], 'a ray along the road meets the first drum');
  assert.equal(barrels.overlaps(40.2, -3.1, 0.5), true);
  assert.equal(barrels.overlaps(-8, 12, 0.5), false, 'no drum at an arena spot');
});

test('barrels: with no world passed it is the context\'s world, as before', () => {
  const s = scene();
  const barrels = createBarrels(s.ctx);
  barrels.reset();
  assert.deepEqual(spotsOf(barrels), IN_THE_ARENA);
  assert.equal(s.ctx.world.colliders.length, 2);
});

test('barrels: two sets, one for each world, do not touch each other', () => {
  const s = scene();
  const road = worldOf(DOWN_THE_ROAD);
  const arenaDrums = createBarrels(s.ctx);
  const roadDrums = createBarrels(s.ctx, road);
  arenaDrums.reset();
  roadDrums.reset();
  roadDrums.damage(roadDrums.list[0], 1e4);
  for (let i = 0; i < 120; i++) { arenaDrums.update(STEP); roadDrums.update(STEP); }
  assert.equal(roadDrums.list[0].alive, false);
  assert.ok(s.blasts.length >= 1 && Math.abs(s.blasts[0].x - 40) < 1e-9, 'the road\'s drum went off where it stood');
  assert.ok(arenaDrums.list.every((b) => b.alive), 'the arena\'s drums stand');
  assert.equal(blocking(s.ctx.world), 2);
  assert.equal(blocking(road), 2, 'the burst drum blocks nothing any more');
});

test('barrels: a set that is put away is not drawn, blocks nothing, is met by no ray or blast, and is not restocked', () => {
  const s = scene();
  const road = worldOf(DOWN_THE_ROAD);
  const barrels = createBarrels(s.ctx, road);
  barrels.reset();
  const drawn = () => s.ctx.scene.children.filter((o) => o.isInstancedMesh && o.visible).length;
  const flames = () => barrels.list.filter((b) => b.flame.visible).length;
  // One drum is burst and one is hurt (it burns) before the set is put away.
  barrels.damage(barrels.list[0], 1e4);
  for (let i = 0; i < 120; i++) barrels.update(STEP);
  barrels.damage(barrels.list[1], CONFIG.barrels.health * 0.5);
  barrels.update(STEP);
  assert.equal(barrels.list[0].alive, false);
  assert.equal(flames(), 1, 'the hurt drum burns');
  assert.equal(drawn(), 1);
  const health = barrels.list.map((b) => b.health);
  const blastsBefore = s.blasts.length;

  barrels.setActive(false);
  assert.equal(drawn(), 0, 'not drawn');
  assert.equal(flames(), 0, 'no flame left in the air');
  assert.equal(blocking(road), 0, 'blocks nothing');
  assert.equal(barrels.raycast(new THREE.Vector3(45, 0.6, 4), new THREE.Vector3(1, 0, 0), 60), null, 'no ray meets a drum');
  assert.equal(barrels.overlaps(52, 4, 0.5), false);
  barrels.damage(barrels.list[1], 1e4);
  barrels.damageRadius(new THREE.Vector3(52, 0.6, 4), 8, 1e4);
  s.events.emit('wave:clear', { wave: CONFIG.barrels.respawnEveryWaves });
  for (let i = 0; i < 240; i++) barrels.update(STEP);
  assert.deepEqual(barrels.list.map((b) => b.health), health, 'no blow reaches a drum that is away');
  assert.equal(barrels.list[0].alive, false, 'and none is restocked');
  assert.equal(s.blasts.length, blastsBefore, 'nothing goes off');

  barrels.setActive(true);
  assert.equal(drawn(), 1);
  assert.equal(blocking(road), 2, 'the drums that stand block again; the burst one does not');
  assert.equal(flames(), 1, 'the hurt drum burns again');
  assert.deepEqual(barrels.list.map((b) => b.health), health, 'as they stood');
  const hit = barrels.raycast(new THREE.Vector3(45, 0.6, 4), new THREE.Vector3(1, 0, 0), 60);
  assert.ok(hit && hit.barrel === barrels.list[1]);

  // reset() while away stands every drum up, still away; brought back, all of them block.
  barrels.setActive(false);
  barrels.reset();
  assert.equal(blocking(road), 0);
  assert.ok(barrels.list.every((b) => b.alive));
  barrels.setActive(true);
  assert.equal(blocking(road), 3);
});

test('barrels: all sets of a page wear one picture, and a set that goes gives back what is its own and leaves the picture', () => {
  const s = scene();
  const meshes = (group) => group.children.filter((o) => o.name === 'barrels');
  const [here, road, again] = [new THREE.Group(), new THREE.Group(), new THREE.Group()];
  createBarrels(s.ctx, s.ctx.world, here);
  const gone = createBarrels(s.ctx, worldOf(DOWN_THE_ROAD), road);
  const [drums] = meshes(road);
  const pictureOf = (group) => meshes(group)[0].material.map.source;      // the renderer keeps one of these once, however many textures show it
  assert.equal(pictureOf(road), pictureOf(here), 'one picture, not one a set');
  const lost = [];
  for (const [name, one] of [['paint', drums.material.map], ['geometry', drums.geometry], ['material', drums.material], ['mesh', drums]]) one.addEventListener('dispose', () => lost.push(name));
  gone.dispose();
  assert.deepEqual(lost.sort(), ['geometry', 'material', 'mesh'], 'a paint that is given back is put on the card again by the next shadow, for good');
  createBarrels(s.ctx, worldOf(DOWN_THE_ROAD), again);
  assert.equal(pictureOf(again), pictureOf(here));
  const [one, two] = [here, again].map((group) => meshes(group)[0].material.map);
  assert.deepEqual([two.colorSpace, two.anisotropy, two.version > 0], [one.colorSpace, one.anisotropy, true], 'and it looks the same');
  const other = scene();
  const elsewhere = new THREE.Group();
  createBarrels(other.ctx, other.ctx.world, elsewhere);
  assert.notEqual(pictureOf(elsewhere), pictureOf(here), 'another renderer has its own');
});

test('barrels: every set draws as many random numbers as the first: a run with a seed is the same run whatever was played before', () => {
  const s = scene();
  const random = Math.random;
  const drawn = [];
  for (let i = 0; i < 3; i++) {
    let n = 0;
    Math.random = () => { n += 1; return random(); };
    try { createBarrels(s.ctx, worldOf(DOWN_THE_ROAD), new THREE.Group()); } finally { Math.random = random; }
    drawn.push(n);
  }
  assert.ok(drawn[0] > 0);
  assert.deepEqual(drawn, [drawn[0], drawn[0], drawn[0]]);
});
