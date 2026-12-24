// Scene tests of what the second game mode asks of the arena (src/world.js), run in Node with a
// canvas that draws nothing. What it pins: the building kit takes its random source as a
// parameter and draws from nothing else, and with none passed it is Math.random as before; the kit
// and the prop builders are exported and build into a kit of the caller's; everything of the arena
// that is drawn hangs under one group, with the lights, the sky and the dust left in the scene in
// the order they always had; setVisible(false) hides the arena and stops its lamps' flicker, so
// that another world may place the six point lights; setVisible(true) puts lights, moon, fog and
// background back as the arena had them. Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CONFIG } from '../src/config.js';
import { createEvents } from '../src/events.js';

const paint = new Proxy({}, { get: (o, k) => (k in o ? o[k] : () => paint), set: (o, k, v) => { o[k] = v; return true; } });
if (typeof globalThis.document === 'undefined') {
  globalThis.document = { createElement: () => ({ width: 0, height: 0, style: {}, getContext: () => paint }) };
}
const World = await import('../src/world.js');

/** Run `fn` and count the calls it makes to Math.random (three.js draws four for each object's id). */
function countingMathRandom(fn) {
  const real = Math.random;
  let calls = 0;
  Math.random = () => { calls += 1; return real(); };
  try { fn(); } finally { Math.random = real; }
  return calls;
}

function arena(quality = CONFIG.quality.low) {
  const scene = new THREE.Scene();
  const ctx = {
    scene, config: CONFIG, quality, isTouch: false, events: createEvents(), camera: new THREE.PerspectiveCamera(),
    renderer: { capabilities: { getMaxAnisotropy: () => 1 }, shadowMap: {}, getDrawingBufferSize: (v) => v.set(1280, 720) },
  };
  const world = World.createWorld(ctx);
  return { scene, ctx, world };
}

test('world: the kit draws from the random source it is given, and from Math.random when given none', () => {
  let own = 0;
  const source = () => { own += 1; return 0.25; };
  const build = (kit) => { kit.box('concrete', 0, 0.5, 0, 2, 1, 3, 0x808080); kit.box('metal', 4, 0.5, 0, 1, 1, 1, 0x808080); };

  const given = World.createKit(source);
  const withSource = countingMathRandom(() => build(given));
  assert.ok(own > 0, 'the passed source is drawn from');
  const drawn = own;

  const plain = World.createKit();
  const without = countingMathRandom(() => build(plain));
  assert.equal(own, drawn, 'a kit with no source leaves another kit\'s source alone');
  assert.equal(without - withSource, drawn, `the same draws come from Math.random instead: ${without} against ${withSource}`);

  // The same source gives the same boxes, another source other texture offsets.
  const uvOf = (kit) => Array.from(kit.buckets.get('concrete')[0].attributes.uv.array);
  const again = World.createKit(() => 0.25);
  build(again);
  const other = World.createKit(() => 0.75);
  build(other);
  assert.deepEqual(uvOf(again), uvOf(given));
  assert.notDeepEqual(uvOf(other), uvOf(given));
});

test('world: the prop builders are exported and build into the caller\'s kit', () => {
  for (const name of ['createKit', 'barrierLine', 'carWreck', 'pickupWreck', 'busWreck', 'tankerTruck', 'container', 'dumpster',
    'tyreStack', 'palletStack', 'crate', 'trafficCone', 'deadTree', 'lampPost', 'fitShadowCamera']) {
    assert.equal(typeof World[name], 'function', `world.js exports ${name}`);
  }
  let n = 0;
  const rnd = () => { n = (n * 9301 + 49297) % 233280; return n / 233280; };
  const k = World.createKit(rnd);
  World.carWreck(k, 10, 2, 0.3, 0x5a6b7c, 'sedan', rnd);
  World.busWreck(k, 30, -3, 0.1);
  World.container(k, 50, 6, 0, 6, 0x7a4a3a);
  World.lampPost(k, 20, 9, 0, -1, false);
  World.trafficCone(k, 12, 1, rnd);
  assert.ok(k.buckets.size > 0, 'geometry was built');
  assert.ok(k.colliders.length >= 3, `the big props block: ${k.colliders.length} colliders`);
  const bus = k.colliders.filter((c) => c.minX < 30 && 30 < c.maxX && c.minZ < -3 && -3 < c.maxZ);
  assert.ok(bus.length >= 1, 'a collider stands where the bus was put');
  const group = new THREE.Group();
  k.finish(group, { concrete: new THREE.MeshBasicMaterial(), metal: new THREE.MeshBasicMaterial(), wood: new THREE.MeshBasicMaterial(),
    paint: new THREE.MeshBasicMaterial(), matte: new THREE.MeshBasicMaterial(), glow: new THREE.MeshBasicMaterial(),
    rubber: new THREE.MeshBasicMaterial(), glass: new THREE.MeshBasicMaterial(), sign: new THREE.MeshBasicMaterial(), wire: new THREE.MeshBasicMaterial() });
  assert.ok(group.children.length > 0, 'and it is merged into meshes under the group that was passed');
});

test('world: what is drawn of the arena hangs under one group; lights, sky and dust stay in the scene', () => {
  const { scene, world } = arena();
  assert.equal(world.group.name, 'arena');
  assert.equal(world.group.parent, scene);
  const kinds = scene.children.map((c) => (c === world.group ? 'arena' : c.isLight ? c.type : c.name || c.type));
  assert.deepEqual(kinds, [
    'arena', 'HemisphereLight', 'DirectionalLight', 'Object3D',
    'PointLight', 'PointLight', 'PointLight', 'PointLight', 'PointLight', 'PointLight',
    'world:sky', 'world:dust',
  ]);
  let meshes = 0;
  let lights = 0;
  world.group.traverse((o) => { if (o.isMesh || o.isSprite || o.isPoints) meshes += 1; if (o.isLight) lights += 1; });
  assert.ok(meshes > 10, `the arena's meshes: ${meshes}`);
  assert.equal(lights, 0, 'no light under the group: a hidden group would put it out');
  assert.equal(world.shared.lampCount, 6);
  assert.ok(world.shared.moon.isDirectionalLight);
  assert.ok(world.shared.materials.concrete && world.shared.glowTexture);
});

test('world: hidden, the arena leaves its lamps alone; shown again, lights, moon, fog and background are its own', () => {
  const { scene, world } = arena();
  world.update(0);
  const lights = scene.children.filter((c) => c.isLight);
  const moon = world.shared.moon;
  const look = () => JSON.stringify({
    lights: lights.map((l) => [l.type, l.position.toArray(), l.intensity, l.color.getHex(), l.distance]),
    target: moon.target.position.toArray(),
    box: [moon.shadow.camera.left, moon.shadow.camera.right, moon.shadow.camera.top, moon.shadow.camera.bottom, moon.shadow.camera.far],
    fog: [scene.fog.color.getHex(), scene.fog.density, scene.background.getHex()],
  });
  const home = look();

  world.setVisible(false);
  assert.equal(world.group.visible, false);
  // Another world takes the lights, the moon and the fog for itself.
  for (let i = 0; i < world.shared.lampCount; i++) world.shared.setLamp(i, 100 + 10 * i, 5, 2, 0xff0000, 30, i === 5 ? 0 : 77);
  moon.position.set(140, 60, 20);
  moon.target.position.set(120, 0, 0);
  World.fitShadowCamera(moon, 30, 12);
  scene.fog.color.setHex(0x112233);
  scene.fog.density = 0.05;
  scene.background.setHex(0x445566);
  const taken = look();
  assert.notEqual(taken, home);
  for (let i = 0; i < 300; i++) world.update(1 / 60);
  assert.equal(look(), taken, 'five seconds of frames: the hidden arena wrote to no light');
  assert.equal(world.shared.setLamp(9, 0, 0, 0, 0xffffff, 1, 1), undefined, 'a lamp that is not there is passed over');

  world.setVisible(true);
  assert.equal(world.group.visible, true);
  const back = JSON.parse(look());
  const was = JSON.parse(home);
  assert.deepEqual(back.fog, was.fog);
  assert.deepEqual(back.target, was.target);
  assert.deepEqual(back.box, was.box);
  // Place, colour and reach of every light are the arena's again; three of the intensities flicker
  // with the time, which went on while the arena was away, so those are compared within their swing.
  for (let i = 0; i < was.lights.length; i++) {
    const [type, position, intensity, color, distance] = back.lights[i];
    assert.deepEqual([type, position, color, distance], [was.lights[i][0], was.lights[i][1], was.lights[i][3], was.lights[i][4]], `light ${i}`);
    assert.ok(intensity > 0 && Math.abs(intensity - was.lights[i][2]) <= 0.5 * was.lights[i][2] + 1e-9, `light ${i}: intensity ${intensity}, was ${was.lights[i][2]}`);
  }
});

test('world: a world that is never hidden updates as it always did', () => {
  const a = arena();
  const lights = a.scene.children.filter((c) => c.isPointLight);
  const seen = new Set();
  for (let i = 0; i < 600; i++) { a.world.update(1 / 60); seen.add(lights.map((l) => l.intensity.toFixed(3)).join()); }
  assert.ok(seen.size > 50, `the lamps flicker: ${seen.size} different frames of light in 10 s`);
});
