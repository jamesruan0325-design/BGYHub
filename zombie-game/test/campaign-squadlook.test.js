// Scene tests in Node of how the three companions are drawn (src/campaign/squadlook.js): the real
// module with three.js building real geometry, and no page.
//
// What it pins: what three companions add to a frame is inside the design's budget (6 draw calls,
// 9 000 triangles, no light) and stats() tells it truly; every pose is finite and is not another
// pose; who walks is upright and whose gun is where it should be; the lamp and the muzzle are
// where the figure is and turn with it; set() allocates nothing (measured in a process of its
// own, on the heap's size) and draws no random number;
// dispose() leaves nothing in the scene and frees every geometry and material; the three are told
// apart by their parts, their colours and their lamps; the same build twice is the same geometry
// whatever Math.random gives; and the block of numbers in the config is whole. Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import v8 from 'node:v8';
import vm from 'node:vm';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { CONFIG } from '../src/config.js';
import { createEvents } from '../src/events.js';
import { createSquadLook, SQUAD_IDS, SQUAD_POSES, SQUAD_BONES } from '../src/campaign/squadlook.js';

const LOOK = CONFIG.campaign.squadLook;
/** The design's budget for three companions with guns in view (design.md, section 9). */
const BUDGET = { drawCalls: 6, triangles: 9000 };
const DRAWN = SQUAD_POSES.filter((p) => p !== 'away');
const SPEED = { walk: 5.2, sprint: 7.9, down: 0.8 };

/** A state for set(): somebody at the origin, facing -Z, at second 100, the pose taken at once. */
function stateOf(pose, more = {}) {
  return { x: 0, y: 0, z: 0, yaw: 0, pose, speed: SPEED[pose] || 0, aim: 0, t: 100, firing: false, lamp: true, snap: true, ...more };
}

/** Where a point of a bone's space is in the world: row-major 3 x 4 matrices, as the shader reads them. */
function throughBone(bones, bone, x, y, z) {
  const o = bone * 12;
  return {
    x: bones[o] * x + bones[o + 1] * y + bones[o + 2] * z + bones[o + 3],
    y: bones[o + 4] * x + bones[o + 5] * y + bones[o + 6] * z + bones[o + 7],
    z: bones[o + 8] * x + bones[o + 9] * y + bones[o + 10] * z + bones[o + 11],
  };
}

/** Every vertex of a figure where the shader puts it. */
function worldVertices(figure) {
  const p = figure.mesh.geometry.attributes.position.array;
  const b = figure.mesh.geometry.attributes.squadBone.array;
  const out = [];
  for (let i = 0; i < b.length; i++) out.push(throughBone(figure.bones, b[i], p[i * 3], p[i * 3 + 1], p[i * 3 + 2]));
  return out;
}

function boxOf(points) {
  const box = { minX: Infinity, minY: Infinity, minZ: Infinity, maxX: -Infinity, maxY: -Infinity, maxZ: -Infinity };
  for (const p of points) {
    box.minX = Math.min(box.minX, p.x); box.maxX = Math.max(box.maxX, p.x);
    box.minY = Math.min(box.minY, p.y); box.maxY = Math.max(box.maxY, p.y);
    box.minZ = Math.min(box.minZ, p.z); box.maxZ = Math.max(box.maxZ, p.z);
  }
  return box;
}

const BONE = { root: 0, pelvis: 1, chest: 2, head: 3, armL: 4, foreL: 5, armR: 6, foreR: 7, legL: 8, shinL: 9, legR: 10, shinR: 11, gun: 12 };

test('squad look: three companions are inside the budget, and stats() tells what is in the scene', (t) => {
  const scene = new THREE.Scene();
  const look = createSquadLook(scene);
  for (let i = 0; i < 3; i++) look.set(i, stateOf('walk', { x: i * 2 }));
  const stats = look.stats();
  t.diagnostic(`three companions: ${stats.drawCalls} draw calls, ${stats.triangles} triangles (${stats.figures.map((f) => `${f.id} ${f.triangles}`).join(', ')}), ${stats.points} points, ${stats.lights} lights, ${stats.textures} textures; the budget is ${BUDGET.drawCalls} and ${BUDGET.triangles}`);
  assert.ok(stats.drawCalls <= BUDGET.drawCalls, `${stats.drawCalls} draw calls`);
  assert.ok(stats.triangles <= BUDGET.triangles, `${stats.triangles} triangles`);
  assert.equal(stats.lights, 0);
  assert.equal(stats.textures, 0);

  // What is really there: every drawable thing under the scene is one draw call when in view.
  let meshes = 0; let points = 0; let triangles = 0; let lights = 0; let textures = 0; let dots = 0;
  scene.traverse((o) => {
    if (o.isLight) lights += 1;
    if (o.isMesh) { meshes += 1; assert.equal(o.geometry.index, null); triangles += o.geometry.attributes.position.count / 3; }
    if (o.isPoints) { points += 1; dots += o.geometry.attributes.position.count; }
    if (o.isInstancedMesh || o.isSkinnedMesh || o.isLine || o.isSprite) assert.fail(`${o.type} is not what a companion is drawn with`);
    const material = o.material;
    if (material) {
      for (const key of Object.keys(material)) if (material[key] && material[key].isTexture) textures += 1;
      for (const u of Object.values(material.uniforms || {})) if (u.value && u.value.isTexture) textures += 1;
    }
  });
  assert.equal(meshes, 3, 'one mesh a companion: body, clothes and gun together');
  assert.equal(points, 1, 'one set of points for every lamp and every muzzle flash');
  assert.equal(stats.drawCalls, meshes + points);
  assert.equal(stats.triangles, triangles);
  assert.equal(stats.points, dots);
  assert.equal(dots, 9, 'a chest lamp, a back lamp and a muzzle flash each');
  assert.equal(lights, 0, 'a lamp is a glow, not a light');
  assert.equal(textures, 0);
  assert.equal(look.figures.reduce((n, f) => n + f.triangles, 0), stats.triangles);
  for (const f of stats.figures) assert.ok(f.triangles > 400 && f.triangles < 3000, `${f.id}: ${f.triangles} triangles`);

  // The glows are no part of the lit world: unlit, outside the fog, writing no depth; added to the
  // picture at the rim and covering it in the middle (colour + what is behind * (1 - cover)).
  const glow = look.glows.material;
  assert.equal(glow.blending, THREE.CustomBlending);
  assert.deepEqual([glow.blendSrc, glow.blendDst, glow.blendEquation], [THREE.OneFactor, THREE.OneMinusSrcAlphaFactor, THREE.AddEquation]);
  assert.equal(glow.transparent, true);
  assert.equal(glow.fog, false);
  assert.equal(glow.depthWrite, false);
  assert.equal(glow.depthTest, true, 'a wall hides a lamp');
  assert.equal(glow.toneMapped, false);
  assert.equal(glow.lights, false);
  // One program for the three bodies, and each with its own bones.
  const keys = new Set(look.figures.map((f) => f.mesh.material.customProgramCacheKey()));
  assert.equal(keys.size, 1);
  assert.equal(new Set(look.figures.map((f) => f.bones)).size, 3);
  for (const f of look.figures) assert.equal(f.bones.length, SQUAD_BONES * 12);
  look.dispose();
});

test('squad look: every pose is finite, and no pose is another', () => {
  const scene = new THREE.Scene();
  const look = createSquadLook(scene);
  for (let i = 0; i < 3; i++) {
    const taken = {};
    for (const pose of DRAWN) {
      look.set(i, stateOf(pose));
      // 'fire' is the aim with the gun kicked back: the shot's frame.
      const f = look.figures[i];
      assert.ok(f.mesh.visible, `${f.id} ${pose}: drawn`);
      assert.ok(f.bones.every(Number.isFinite), `${f.id} ${pose}: finite bones`);
      const m = look.muzzle(i, new THREE.Vector3());
      const l = look.lampPlace(i, new THREE.Vector3());
      assert.ok([m.x, m.y, m.z, l.x, l.y, l.z].every(Number.isFinite), `${f.id} ${pose}: finite places`);
      // Every bone is a turn and the figure's size, nothing sheared or flattened.
      for (let b = 0; b < SQUAD_BONES; b++) {
        const o = b * 12;
        for (const [p, q, r] of [[0, 4, 8], [1, 5, 9], [2, 6, 10]]) {
          const length = Math.hypot(f.bones[o + p], f.bones[o + q], f.bones[o + r]);
          assert.ok(Math.abs(length - f.scale) < 1e-4, `${f.id} ${pose}: bone ${b} has a column ${length} long`);
        }
      }
      taken[pose] = Float32Array.from(f.bones);
    }
    for (let a = 0; a < DRAWN.length; a++) {
      for (let b = a + 1; b < DRAWN.length; b++) {
        let far = 0;
        for (let k = 0; k < taken[DRAWN[a]].length; k++) far = Math.max(far, Math.abs(taken[DRAWN[a]][k] - taken[DRAWN[b]][k]));
        assert.ok(far > 0.02, `${look.figures[i].id}: ${DRAWN[a]} and ${DRAWN[b]} differ by ${far.toFixed(4)} at most`);
      }
    }
  }
  // A name the module does not know stands, and does not throw.
  look.set(0, stateOf('stand'));
  const stand = Float32Array.from(look.figures[0].bones);
  look.set(0, stateOf('dancing'));
  assert.deepEqual(Float32Array.from(look.figures[0].bones), stand);
  look.dispose();
});

test('squad look: who stands or walks is upright with the feet on the ground, who is down is low, who is dead lies flat', () => {
  const scene = new THREE.Scene();
  const look = createSquadLook(scene);
  for (let i = 0; i < 3; i++) {
    const f = look.figures[i];
    const tall = 1.75 * f.scale;
    const shape = {};
    for (const pose of DRAWN) {
      look.set(i, stateOf(pose, { x: 10, z: -20, yaw: 0.7 }));
      const all = worldVertices(f);
      // The body without the gun: what stands on the ground.
      const gun = f.mesh.geometry.attributes.squadBone.array;
      const body = all.filter((p, k) => gun[k] !== BONE.gun);
      shape[pose] = { box: boxOf(body), whole: boxOf(all), chestUp: f.bones[BONE.chest * 12 + 5] / f.scale, head: throughBone(f.bones, BONE.head, 0, 0.14, 0) };
      // Everything of a figure is inside the sphere the camera is asked about.
      const sphere = f.mesh.geometry.boundingSphere;
      for (const p of all) {
        const d = Math.hypot(p.x - sphere.center.x, p.y - sphere.center.y, p.z - sphere.center.z);
        assert.ok(d <= sphere.radius, `${f.id} ${pose}: a vertex ${d.toFixed(2)} m from the middle of a sphere of ${sphere.radius} m`);
      }
      assert.ok(Math.hypot(shape[pose].head.x - 10, shape[pose].head.z + 20) < 1.2, `${f.id} ${pose}: the head is over where they stand`);
      assert.ok(shape[pose].whole.minY > -0.06, `${f.id} ${pose}: nothing is under the ground (${shape[pose].whole.minY.toFixed(3)})`);
    }
    for (const pose of ['stand', 'walk', 'sprint', 'aim', 'fire', 'reload']) {
      const s = shape[pose];
      assert.ok(s.box.maxY > tall * 0.9 && s.box.maxY < tall * 1.12, `${f.id} ${pose}: ${s.box.maxY.toFixed(2)} m tall`);
      assert.ok(Math.abs(s.box.minY) < 0.06, `${f.id} ${pose}: the lower foot is on the ground (${s.box.minY.toFixed(3)})`);
      // Upright: the infected walk bent; a companion's chest is within 25 degrees of the vertical.
      assert.ok(s.chestUp > Math.cos(25 * Math.PI / 180), `${f.id} ${pose}: the chest is ${(Math.acos(s.chestUp) * 180 / Math.PI).toFixed(0)} degrees off the vertical`);
    }
    assert.ok(shape.kneel.box.maxY < tall * 0.8 && shape.kneel.box.maxY > tall * 0.5, `${f.id} kneels: ${shape.kneel.box.maxY.toFixed(2)} m`);
    assert.ok(Math.abs(shape.kneel.box.minY) < 0.06);
    assert.ok(shape.down.head.y < 0.75 && shape.down.head.y > 0.2, `${f.id} down: the head is up off the ground, ${shape.down.head.y.toFixed(2)} m`);
    assert.ok(shape.down.chestUp < 0.5, `${f.id} down: lying, not standing`);
    assert.ok(shape.dead.head.y < 0.4, `${f.id} dead: the head is on the ground`);
    // On the back; who carries a box on the back lies on the face, the box uppermost.
    assert.ok(shape.dead.box.maxY < (f.id === 'shitou' ? 0.9 : 0.6), `${f.id} dead: flat, ${shape.dead.box.maxY.toFixed(2)} m at the highest`);
    assert.ok(shape.dead.chestUp < 0.2, `${f.id} dead: lying`);
    const facing = f.bones[BONE.chest * 12 + 6] / f.scale;          // the y of the chest's own +Z, its back
    assert.ok(f.id === 'shitou' ? facing > 0.9 : facing < -0.9, `${f.id} dead: ${f.id === 'shitou' ? 'the back' : 'the chest'} is uppermost`);
    // Who lies is centred on where they stood: as long as a person, and not all to one side.
    for (const pose of ['down', 'dead']) {
      const along = shape[pose].box;
      const reach = Math.max(along.maxX - along.minX, along.maxZ - along.minZ);
      assert.ok(reach > 1.3 && reach < 2.6, `${f.id} ${pose}: ${reach.toFixed(2)} m long on the ground`);
      assert.ok(Math.hypot((along.minX + along.maxX) / 2 - 10, (along.minZ + along.maxZ) / 2 + 20) < 0.6, `${f.id} ${pose}: lies where they stood`);
    }
  }
  look.dispose();
});

test('squad look: a kick is a knee that comes up and a heel that goes down, twice, the second as the work is done; the other foot stays', () => {
  const scene = new THREE.Scene();
  const look = createSquadLook(scene);
  for (let i = 0; i < 3; i++) {
    const f = look.figures[i];
    const foot = (bone) => throughBone(f.bones, bone, 0, -0.43, 0);
    const heights = [];
    for (let k = 0; k < 50; k++) {
      look.set(i, stateOf('kick', { work: k / 50 }));
      heights.push(foot(BONE.shinR).y);
      assert.ok(Math.abs(foot(BONE.shinL).y) < 0.12 * f.scale, `${f.id}: the other foot is ${foot(BONE.shinL).y.toFixed(2)} m up`);
    }
    const downs = heights.filter((h, k) => k > 0 && h < 0.35 && heights[k - 1] >= 0.35).length;
    assert.equal(downs, 2, `${f.id}: ${heights.map((h) => h.toFixed(2)).join(' ')}`);
    assert.ok(Math.max(...heights) > 0.42 && heights[49] < 0.3, `${f.id}: up to ${Math.max(...heights).toFixed(2)} m, and ${heights[49].toFixed(2)} at the end`);
    assert.ok(foot(BONE.shinR).z < -0.45, `${f.id}: the heel goes down before them, ${(-foot(BONE.shinR).z).toFixed(2)} m`);
  }
  look.dispose();
});

test('squad look: the gun is in the hands, its muzzle ahead, and the aim and the turn move it', () => {
  const scene = new THREE.Scene();
  const look = createSquadLook(scene);
  const m = new THREE.Vector3();
  const lamp = new THREE.Vector3();
  const lengths = [];
  for (let i = 0; i < 3; i++) {
    const f = look.figures[i];
    const grip = () => throughBone(f.bones, BONE.gun, 0, 0, 0);
    const hand = (fore) => throughBone(f.bones, fore, 0, -0.33, 0);          // the end of a forearm with its palm
    for (const pose of ['stand', 'walk', 'sprint', 'aim', 'fire', 'reload']) {
      look.set(i, stateOf(pose));
      const g = grip(); const r = hand(BONE.foreR);
      assert.ok(Math.hypot(g.x - r.x, g.y - r.y, g.z - r.z) < 0.03 * f.scale + 0.01, `${f.id} ${pose}: the right hand is on the grip`);
    }
    for (const pose of ['stand', 'walk', 'sprint', 'aim', 'fire']) {
      look.set(i, stateOf(pose));
      const fore = throughBone(f.bones, BONE.gun, f.fore[0], f.fore[1], f.fore[2]); const l = hand(BONE.foreL);
      assert.ok(Math.hypot(fore.x - l.x, fore.y - l.y, fore.z - l.z) < 0.06, `${f.id} ${pose}: the left hand is on the fore-end (${Math.hypot(fore.x - l.x, fore.y - l.y, fore.z - l.z).toFixed(3)} m off)`);
    }
    // Aiming: the muzzle is ahead (-Z at yaw 0), level, and the barrel points where they face.
    look.set(i, stateOf('aim'));
    look.muzzle(i, m);
    const g = grip();
    const barrel = Math.hypot(m.x - g.x, m.y - g.y, m.z - g.z);
    lengths.push(barrel);
    assert.ok(m.z < -0.5, `${f.id} aims: the muzzle is ${(-m.z).toFixed(2)} m ahead`);
    assert.ok((g.z - m.z) / barrel > 0.97, `${f.id} aims: the barrel points ahead`);
    if (f.id === 'hui') assert.ok(m.y > 0.8 && m.y < 1.25, `the shotgun is held low: ${m.y.toFixed(2)} m`);
    else assert.ok(m.y > 1.35 * f.scale && m.y < 1.7 * f.scale, `${f.id}: the gun is at the shoulder: ${m.y.toFixed(2)} m`);
    const level = m.y;
    // The aim's pitch lifts and lowers the muzzle.
    look.set(i, stateOf('aim', { aim: 0.4 }));
    assert.ok(look.muzzle(i, m).y > level + 0.15, `${f.id}: aiming up lifts the muzzle`);
    look.set(i, stateOf('aim', { aim: -0.4 }));
    assert.ok(look.muzzle(i, m).y < level - 0.15, `${f.id}: aiming down lowers it`);
    // A pose that does not aim takes no pitch.
    look.set(i, stateOf('stand'));
    const calm = Float32Array.from(f.bones);
    look.set(i, stateOf('stand', { aim: 0.4 }));
    assert.deepEqual(Float32Array.from(f.bones), calm);
    // A shot: the gun comes back and a flash stands at the muzzle, then both are gone.
    look.set(i, stateOf('aim'));
    const still = look.muzzle(i, new THREE.Vector3());
    const rgb = look.glows.geometry.attributes.glow.array;
    assert.equal(rgb[i * 9 + 6], 0, 'no flash before a shot');
    look.set(i, stateOf('aim', { firing: true, snap: false, t: 100.016 }));
    const kicked = look.muzzle(i, new THREE.Vector3());
    assert.ok(kicked.z > still.z + 0.02, `${f.id}: the gun kicks back (${(kicked.z - still.z).toFixed(3)} m)`);
    assert.ok(rgb[i * 9 + 6] > 1, 'a flash at the muzzle');
    const at = look.glows.geometry.attributes.position.array;
    assert.ok(Math.hypot(at[i * 9 + 6] - kicked.x, at[i * 9 + 7] - kicked.y, at[i * 9 + 8] - kicked.z) < 1e-5, 'the flash is at the muzzle');
    look.set(i, stateOf('aim', { snap: false, t: 100.6 - 0.2 }));
    assert.equal(rgb[i * 9 + 6], 0, 'the flash is over');
    assert.ok(Math.abs(look.muzzle(i, m).z - still.z) < 0.003, 'and the gun is back');
    // Turned a quarter to the left (yaw +90 degrees faces -X), the muzzle and the lamp go round with them.
    look.set(i, stateOf('aim', { x: 3, z: 4 }));
    const ahead = look.muzzle(i, new THREE.Vector3());
    const chest = look.lampPlace(i, new THREE.Vector3());
    look.set(i, stateOf('aim', { x: 3, z: 4, yaw: Math.PI / 2 }));
    look.muzzle(i, m); look.lampPlace(i, lamp);
    assert.ok(Math.abs((m.x - 3) - (ahead.z - 4)) < 1e-4 && Math.abs((m.z - 4) + (ahead.x - 3)) < 1e-4 && Math.abs(m.y - ahead.y) < 1e-4, `${f.id}: the muzzle turns with them`);
    assert.ok(Math.abs((lamp.x - 3) - (chest.z - 4)) < 1e-4 && Math.abs((lamp.z - 4) + (chest.x - 3)) < 1e-4, `${f.id}: the lamp turns with them`);
    // The lamp is on the chest, in front; the back lamp behind.
    look.set(i, stateOf('stand'));
    look.lampPlace(i, lamp);
    assert.ok(lamp.y > 1.1 * f.scale && lamp.y < 1.5 * f.scale && lamp.z < -0.1 && Math.abs(lamp.x) < 0.2, `${f.id}: the lamp is on the chest`);
    assert.ok(Math.hypot(at[i * 9] - lamp.x, at[i * 9 + 1] - lamp.y, at[i * 9 + 2] - lamp.z) < 1e-5, 'lampPlace() is where the glow is drawn');
    assert.ok(at[i * 9 + 5] > 0.1, `${f.id}: the second lamp is on the back`);
    // The ground they stand on lifts all of them.
    look.set(i, stateOf('stand', { y: 2.5 }));
    assert.ok(Math.abs(look.lampPlace(i, new THREE.Vector3()).y - lamp.y - 2.5) < 1e-5);
  }
  assert.ok(lengths[0] > lengths[2] + 0.3 && lengths[1] > lengths[2] + 0.3, `a rifle and a shotgun are longer than a sub-machine gun (${lengths.map((l) => l.toFixed(2)).join(', ')})`);
  look.dispose();
});

test('squad look: a pose passes into the next over a few frames, a stride follows the ground covered, and time that jumps snaps', () => {
  const scene = new THREE.Scene();
  const look = createSquadLook(scene);
  const f = look.figures[0];
  const farFrom = (a) => { let far = 0; for (let k = 0; k < a.length; k++) far = Math.max(far, Math.abs(a[k] - f.bones[k])); return far; };
  look.set(0, stateOf('stand'));
  const stand = Float32Array.from(f.bones);
  look.set(0, stateOf('kneel'));
  const kneel = Float32Array.from(f.bones);
  // From standing to kneeling in steps of a sixtieth: part of the way after one, there after a second and a half.
  look.set(0, stateOf('stand'));
  look.set(0, stateOf('kneel', { snap: false, t: 100 + 1 / 60 }));
  assert.ok(farFrom(stand) > 0.01 && farFrom(kneel) > 0.2, 'one frame on, the pose is between the two');
  for (let k = 2; k <= 90; k++) look.set(0, stateOf('kneel', { snap: false, t: 100 + k / 60 }));
  const blended = Float32Array.from(f.bones);
  look.set(0, stateOf('kneel', { t: 101.5 }));
  assert.ok(farFrom(blended) < 0.01, `a second and a half on they kneel (${farFrom(blended).toFixed(4)} off)`);
  // A call long after the last, or with a clock that went back, takes its pose at once: the same
  // bones as a call that says so.
  const late = 101.5 + LOOK.snap + 0.1;
  look.set(0, stateOf('stand', { snap: false, t: late }));
  const afterGap = Float32Array.from(f.bones);
  look.set(0, stateOf('stand', { t: late }));
  assert.ok(farFrom(afterGap) < 1e-6, 'after a gap the pose is taken at once');
  look.set(0, stateOf('kneel', { snap: false, t: 50 }));
  const wentBack = Float32Array.from(f.bones);
  look.set(0, stateOf('kneel', { t: 50 }));
  assert.ok(farFrom(wentBack) < 1e-6, 'and when the clock went back');
  // Within the gap it is not: a pose asked for a little later is still on its way.
  look.set(0, stateOf('stand', { t: 60 }));
  look.set(0, stateOf('kneel', { snap: false, t: 60 + LOOK.snap - 0.4 }));
  const onTheWay = Float32Array.from(f.bones);
  look.set(0, stateOf('kneel', { t: 60 + LOOK.snap - 0.4 }));
  assert.ok(farFrom(onTheWay) > 0.05, 'a pose asked for a tenth of a second later is on its way');
  // Walking: the legs' cycle comes round after stride.base + stride.perSpeed * speed metres.
  const speed = 5.2;
  const cycle = (LOOK.stride.base + LOOK.stride.perSpeed * speed) / speed;
  const steps = 240;
  look.set(0, stateOf('walk', { speed }));
  const first = Float32Array.from(f.bones);
  let widest = 0;
  for (let k = 1; k <= steps; k++) {
    look.set(0, stateOf('walk', { speed, snap: false, t: 100 + cycle * k / steps }));
    if (k === steps / 2) assert.ok(farFrom(first) > 0.1, 'half a cycle on, the other leg is ahead');
    widest = Math.max(widest, farFrom(first));
  }
  assert.ok(farFrom(first) < 0.02, `a whole cycle on, the same step again (${farFrom(first).toFixed(4)})`);
  assert.ok(widest > 0.3, 'and the legs moved in between');
  // Standing still with speed 0 in the pose 'walk': no stride.
  look.set(0, stateOf('walk', { speed: 0 }));
  const still = Float32Array.from(f.bones);
  for (let k = 1; k <= 30; k++) look.set(0, stateOf('walk', { speed: 0, snap: false, t: 100 + k / 60 }));
  assert.ok(farFrom(still) < 1e-6);
  look.dispose();
});

test('squad look: away and show(false) draw nothing, a lamp can be put out, and the glows are bounded by who is drawn', () => {
  const scene = new THREE.Scene();
  const look = createSquadLook(scene);
  const rgb = look.glows.geometry.attributes.glow.array;
  const lit = (i) => rgb[i * 9] + rgb[i * 9 + 1] + rgb[i * 9 + 2];
  assert.ok(look.figures.every((f) => !f.mesh.visible) && !look.glows.visible, 'nothing is drawn before the first set()');
  for (let i = 0; i < 3; i++) look.set(i, stateOf('stand', { x: i * 10 }));
  assert.ok(look.figures.every((f) => f.mesh.visible) && look.glows.visible);
  for (let i = 0; i < 3; i++) {
    assert.ok(lit(i) > 0.5, 'the lamp is lit');
    const c = new THREE.Color(LOOK.colours[SQUAD_IDS[i]]);
    const peak = Math.max(c.r, c.g, c.b);
    const most = Math.max(rgb[i * 9], rgb[i * 9 + 1], rgb[i * 9 + 2]);
    for (const [k, v] of [c.r, c.g, c.b].entries()) assert.ok(Math.abs(rgb[i * 9 + k] / most - v / peak) < 1e-4, 'in their own colour');
    assert.ok(rgb[i * 9 + 3] + rgb[i * 9 + 4] + rgb[i * 9 + 5] > 0.5, 'and the one on the back');
  }
  // Everybody's lamp is inside the sphere the points are culled by.
  const sphere = look.glows.geometry.boundingSphere;
  const at = look.glows.geometry.attributes.position.array;
  for (let k = 0; k < 27; k += 3) assert.ok(Math.hypot(at[k] - sphere.center.x, at[k + 1] - sphere.center.y, at[k + 2] - sphere.center.z) <= sphere.radius);
  // A lamp put out, dimmed, lit again.
  const full = lit(1);
  look.set(1, stateOf('stand', { x: 10, lamp: false }));
  assert.equal(lit(1), 0);
  assert.ok(look.figures[1].mesh.visible, 'the figure is still drawn');
  look.set(1, stateOf('stand', { x: 10, lamp: 0.5 }));
  assert.ok(Math.abs(lit(1) - full / 2) < 1e-4);
  const noLamp = stateOf('stand', { x: 10 }); delete noLamp.lamp;
  look.set(1, noLamp);
  assert.ok(Math.abs(lit(1) - full) < 1e-6, 'a state that says nothing of the lamp has it lit');
  // Away.
  look.set(1, stateOf('away'));
  assert.equal(look.figures[1].mesh.visible, false);
  assert.equal(lit(1), 0, 'no lamp where nobody is');
  for (let k = 0; k < 9; k++) assert.equal(rgb[9 + k], 0);
  assert.ok(look.glows.visible, 'the other two are still there');
  look.set(1, stateOf('stand', { x: 10, snap: false, t: 100.016 }));
  assert.ok(look.figures[1].mesh.visible && lit(1) > 0.5, 'back again');
  // show(false) hides whatever set() says, until show(true).
  assert.ok(Math.abs(sphere.center.x - 10) < 1e-6 && Math.abs(sphere.radius - (10 + LOOK.cull)) < 1e-6, 'the sphere is round the three');
  look.show(2, false);
  assert.equal(look.figures[2].mesh.visible, false);
  assert.ok(Math.abs(sphere.center.x - 5) < 1e-6 && Math.abs(sphere.radius - (5 + LOOK.cull)) < 1e-6, 'and then round the two that are left');
  look.set(2, stateOf('walk', { x: 20 }));
  assert.equal(look.figures[2].mesh.visible, false);
  assert.equal(lit(2), 0);
  look.show(2, true);
  look.set(2, stateOf('walk', { x: 20 }));
  assert.ok(look.figures[2].mesh.visible && lit(2) > 0.5);
  // All away: the points are not drawn either.
  for (let i = 0; i < 3; i++) look.set(i, stateOf('away'));
  assert.equal(look.glows.visible, false);
  // Nobody at a number that is not there.
  assert.doesNotThrow(() => { look.set(7, stateOf('stand')); look.show(7, true); });
  assert.deepEqual(look.muzzle(7, { x: 1, y: 2, z: 3 }), { x: 1, y: 2, z: 3 });
  look.dispose();
});

/** Frames of a run for three: every pose in turn, shots now and then, the clock going on. `time` is a Float64Array of one. */
function runFrames(look, states, time, out, n) {
  for (let k = 0; k < n; k++) {
    time[0] += 1 / 60;        // in an array: a number kept in a variable of a closure is made anew at every change
    const clock = time[0];
    for (let i = 0; i < 3; i++) {
      const s = states[i];
      s.pose = DRAWN[(k >> 5) % DRAWN.length];
      s.t = clock; s.x = i * 2 + clock * 0.37; s.z = -clock * 1.1; s.yaw = clock * 0.21 + i; s.speed = (k % 7) * 1.1; s.aim = ((k % 11) - 5) * 0.07;
      s.firing = k % 9 === 0; s.lamp = k % 13 !== 0;
      look.set(i, s);
      look.muzzle(i, out);
      look.lampPlace(i, out);
    }
  }
}

/**
 * How much the heap grows in 1 000 frames of set() for three. Run in a process of its own (this
 * file, started with SQUADLOOK_HEAP=1): what the engine has learnt of set() is then what a run
 * teaches it, one caller with states of one shape, and not what the other tests here showed it.
 */
function measureHeap() {
  v8.setFlagsFromString('--expose-gc');
  const collect = vm.runInNewContext('gc');
  const look = createSquadLook(new THREE.Scene());
  const out = new THREE.Vector3();
  const time = new Float64Array([100]);
  const states = [0, 1, 2].map((i) => stateOf('stand', { x: i * 2, snap: false }));
  // The least growth of eight tries: the first tries after a forced collection run code that is compiled anew.
  const leastGrowth = (work) => {
    let least = Infinity;
    for (let attempt = 0; attempt < 8; attempt++) {
      collect();
      const from = process.memoryUsage().heapUsed;
      work();
      const grown = process.memoryUsage().heapUsed - from;
      if (grown < least) least = grown;
    }
    return least;
  };
  runFrames(look, states, time, out, 20000);
  const idle = leastGrowth(() => {});
  const grown = leastGrowth(() => runFrames(look, states, time, out, 1000));
  // That the measure sees an allocation: one number made anew a frame.
  let boxed = 100;
  const seen = leastGrowth(() => { for (let k = 0; k < 1000; k++) { boxed += 1 / 60; states[0].t = boxed; look.set(0, states[0]); } });
  // And what states of many shapes cost: six shapes at the one place set() reads them.
  const shapes = [{ a: 0 }, { b: 0 }, { c: 0 }, { d: 0 }, { e: 0 }, { f: 0 }].map((o) => Object.assign(o, stateOf('walk', { snap: false })));
  const mix = (n) => { for (let k = 0; k < n; k++) { time[0] += 1 / 60; const st = shapes[k % 6]; st.t = time[0]; st.x = time[0] * 0.37; st.yaw = time[0] * 0.2; st.speed = 5.2 + (k % 3) * 0.1; look.set(0, st); } };
  mix(20000);
  const mixed = leastGrowth(() => mix(1000));
  look.dispose();
  return { idle, grown, seen, mixed };
}
if (process.env.SQUADLOOK_HEAP === '1') {
  console.log(`HEAP ${JSON.stringify(measureHeap())}`);
  process.exit(0);
}

test('squad look: set() allocates nothing and asks for no random number', (t) => {
  const scene = new THREE.Scene();
  const look = createSquadLook(scene);
  const out = new THREE.Vector3();
  const states = [0, 1, 2].map((i) => stateOf('stand', { x: i * 2, snap: false }));
  const time = new Float64Array([100]);
  // The same objects before and after: nothing is made anew, and no random number is asked for.
  const kept = () => [look.glows.geometry.attributes.position.array, look.glows.geometry.attributes.glow.array, look.glows.geometry.boundingSphere,
    ...look.figures.flatMap((f) => [f.bones, f.mesh.geometry, f.mesh.geometry.boundingSphere, f.mesh.geometry.boundingSphere.center, f.mesh.material, f.mesh.geometry.attributes.position.array])];
  const before = kept();
  const children = look.group.children.length;
  const real = Math.random;
  let asked = 0;
  Math.random = () => { asked += 1; return 0.5; };
  try { runFrames(look, states, time, out, 3000); } finally { Math.random = real; }
  assert.equal(asked, 0, 'set() draws no random number');
  const after = kept();
  for (let k = 0; k < before.length; k++) assert.equal(after[k], before[k]);
  assert.equal(look.group.children.length, children);
  look.dispose();

  // The heap: 1 000 frames (3 000 calls of set(), 6 000 of the two places) may not grow it. One
  // number boxed in a call would be 16 bytes a call, 48 000 bytes here; asking for the heap's
  // size costs a few hundred bytes itself (`idle`).
  const env = { ...process.env, SQUADLOOK_HEAP: '1' };
  delete env.NODE_TEST_CONTEXT;
  const child = spawnSync(process.execPath, [fileURLToPath(import.meta.url)], { encoding: 'utf8', env, timeout: 120000 });
  const line = (child.stdout || '').split('\n').find((l) => l.startsWith('HEAP '));
  assert.ok(line, `the measuring process said: ${child.stdout} ${child.stderr}`);
  const heap = JSON.parse(line.slice(5));
  t.diagnostic(`1 000 frames of set() for three, with muzzle() and lampPlace(): the heap grew by ${heap.grown} bytes (asking for its size alone: ${heap.idle}); 1 000 numbers made anew are seen as ${heap.seen} bytes; 1 000 calls with states of six shapes: ${heap.mixed} bytes`);
  assert.ok(heap.grown <= heap.idle + 512, `1 000 frames of set() grew the heap by ${heap.grown} bytes`);
  assert.ok(heap.seen > 12000, `the measure sees an allocation: 1 000 numbers made anew are ${heap.seen} bytes`);
});

test('squad look: dispose() leaves nothing in the scene and frees everything; built again it is the same and leaks nothing', () => {
  const scene = new THREE.Scene();
  const other = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
  scene.add(other);
  const events = createEvents();
  let listening = 0;
  const on = events.on.bind(events);
  events.on = (name, fn) => { listening += 1; const off = on(name, fn); return () => { listening -= 1; off(); }; };
  const quality = { shadows: true };
  const ctx = { scene, config: CONFIG, quality, events };

  const build = () => {
    const look = createSquadLook(ctx);
    for (let i = 0; i < 3; i++) look.set(i, stateOf('walk', { x: i * 2 }));
    return look;
  };
  const first = build();
  assert.equal(scene.children.length, 2, 'one group in the scene');
  assert.equal(listening, 1, 'it follows the picture quality');
  // Shadows as the quality says, and again when it changes.
  assert.ok(first.figures.every((f) => f.mesh.castShadow && f.mesh.customDepthMaterial), 'they cast shadows where the quality has shadows');
  quality.shadows = false; events.emit('quality:change', { quality });
  assert.ok(first.figures.every((f) => !f.mesh.castShadow));
  quality.shadows = true; events.emit('quality:change', { quality });
  assert.ok(first.figures.every((f) => f.mesh.castShadow));
  const firstStats = first.stats();

  const freed = { geometry: 0, material: 0 };
  const owned = new Set();
  first.group.traverse((o) => {
    if (o.geometry) owned.add(o.geometry);
    if (o.material) owned.add(o.material);
    if (o.customDepthMaterial) owned.add(o.customDepthMaterial);
  });
  assert.equal(owned.size, 4 + 4 + 3, 'four geometries, four materials, three depth materials');
  for (const thing of owned) thing.addEventListener('dispose', () => { freed[thing.isBufferGeometry ? 'geometry' : 'material'] += 1; });
  let otherFreed = 0;
  other.geometry.addEventListener('dispose', () => { otherFreed += 1; });

  first.dispose();
  assert.deepEqual(freed, { geometry: 4, material: 7 }, 'every geometry and every material is freed');
  assert.deepEqual(scene.children, [other], 'nothing of the look is left in the scene');
  assert.equal(first.group.parent, null);
  assert.equal(first.group.children.length, 0);
  assert.equal(listening, 0, 'it no longer listens');
  assert.equal(otherFreed, 0, 'and nothing else was touched');
  // A dead look takes calls and does nothing.
  assert.doesNotThrow(() => { first.set(0, stateOf('stand')); first.show(0, true); first.dispose(); quality.shadows = false; events.emit('quality:change', { quality }); });
  assert.deepEqual(freed, { geometry: 4, material: 7 }, 'a second dispose() frees nothing twice');
  assert.equal(scene.children.length, 1);
  quality.shadows = true;

  // A second visit to the chapter.
  for (let round = 0; round < 3; round++) {
    const again = build();
    assert.deepEqual(again.stats(), firstStats);
    assert.equal(scene.children.length, 2);
    assert.equal(listening, 1);
    again.dispose();
    assert.equal(scene.children.length, 1);
    assert.equal(listening, 0);
  }

  // Given a parent of its own, it hangs there; given the shadows, it does not ask the quality.
  const room = new THREE.Group();
  scene.add(room);
  const inRoom = createSquadLook(ctx, { parent: room, shadows: false });
  assert.equal(inRoom.group.parent, room);
  assert.equal(listening, 0);
  assert.ok(inRoom.figures.every((f) => !f.mesh.castShadow));
  inRoom.shadows(true);
  assert.ok(inRoom.figures.every((f) => f.mesh.castShadow));
  inRoom.dispose();
  assert.equal(room.children.length, 0);
});

/** The mean colour of a figure's triangles, and of those of some of its parts. */
function colourOf(figure) {
  const c = figure.mesh.geometry.attributes.color.array;
  const sum = [0, 0, 0];
  for (let k = 0; k < c.length; k += 3) { sum[0] += c[k]; sum[1] += c[k + 1]; sum[2] += c[k + 2]; }
  return sum.map((v) => v / (c.length / 3));
}
const apart = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

test('squad look: the three are told apart by their parts, their colours, their guns and their lamps', (t) => {
  const scene = new THREE.Scene();
  const look = createSquadLook(scene);
  assert.deepEqual(look.ids, ['zhou', 'hui', 'shitou'], 'the order the game knows them by');
  assert.deepEqual(look.figures.map((f) => f.id), SQUAD_IDS);
  assert.deepEqual(look.figures.map((f) => f.gun), ['rifle', 'shotgun', 'smg']);
  // What only one of them wears.
  const OWN = { zhou: ['flat cap', 'cap brim', 'long coat', 'collar'], hui: ['bun', 'mask', 'jacket hem'], shitou: ['helmet', 'delivery box', 'box lid', 'box strap'] };
  for (const f of look.figures) {
    for (const part of OWN[f.id]) assert.ok(f.parts.includes(part), `${f.id} has a ${part}`);
    for (const [id, parts] of Object.entries(OWN)) {
      if (id === f.id) continue;
      for (const part of parts) assert.ok(!f.parts.includes(part), `${f.id} has no ${part}: that is ${id}'s`);
    }
    // What every one of them has: a body, a gun with a barrel, a lamp before and behind.
    for (const part of ['head', 'chest', 'hips', 'thigh', 'shin', 'shoe', 'upper arm', 'forearm', 'hand', 'barrel', 'lamp', 'back lamp']) assert.ok(f.parts.includes(part), `${f.id} has a ${part}`);
  }
  // Their lamps: amber, mint, cyan, far from one another.
  const lamps = SQUAD_IDS.map((id) => { const c = new THREE.Color(LOOK.colours[id]); const hsl = c.getHSL({}, THREE.SRGBColorSpace); return { rgb: [c.r, c.g, c.b], hue: hsl.h * 360, s: hsl.s }; });
  t.diagnostic(`lamp hues: ${lamps.map((l, i) => `${SQUAD_IDS[i]} ${l.hue.toFixed(0)}`).join(', ')} degrees`);
  assert.ok(lamps[0].hue > 25 && lamps[0].hue < 50, 'amber');
  assert.ok(lamps[1].hue > 135 && lamps[1].hue < 170, 'mint');
  assert.ok(lamps[2].hue > 180 && lamps[2].hue < 205, 'cyan');
  for (const l of lamps) assert.ok(l.s > 0.8, 'a lamp is a clear colour');
  for (let a = 0; a < 3; a++) for (let b = a + 1; b < 3; b++) assert.ok(apart(lamps[a].rgb, lamps[b].rgb) > 0.4);
  assert.deepEqual(look.figures.map((f) => f.colour), SQUAD_IDS.map((id) => LOOK.colours[id]));
  // Their clothes: the mean colours of the three figures are far apart too, and so are their shapes.
  const means = look.figures.map(colourOf);
  for (let a = 0; a < 3; a++) for (let b = a + 1; b < 3; b++) assert.ok(apart(means[a], means[b]) > 0.12, `${SQUAD_IDS[a]} and ${SQUAD_IDS[b]} are ${apart(means[a], means[b]).toFixed(3)} apart in colour`);
  for (let i = 0; i < 3; i++) look.set(i, stateOf('stand'));
  const boxes = look.figures.map((f) => boxOf(worldVertices(f).filter((p, k) => f.mesh.geometry.attributes.squadBone.array[k] !== BONE.gun)));
  // 石头's box stands out behind the back; 老周's coat hangs to the knee; 阿慧 is the shortest.
  assert.ok(boxes[2].maxZ > boxes[0].maxZ + 0.2 && boxes[2].maxZ > boxes[1].maxZ + 0.2, 'the delivery box is behind the back');
  assert.ok(boxes[1].maxY < boxes[0].maxY - 0.05 && boxes[1].maxY < boxes[2].maxY - 0.05);
  const coat = [];
  const zhou = look.figures[0];
  const all = worldVertices(zhou);
  const tint = zhou.mesh.geometry.attributes.color.array;
  for (let k = 0; k < all.length; k++) if (tint[k * 3] > tint[k * 3 + 2] * 1.6 && tint[k * 3] > 0.15 && all[k].y < 0.9) coat.push(all[k].y);
  assert.ok(coat.length > 50 && Math.min(...coat) < 0.6 && Math.min(...coat) > 0.35, `the coat hangs to the knee (${Math.min(...coat).toFixed(2)} m)`);
  look.dispose();

  // A look of some of them, in an order of its own.
  const two = createSquadLook(scene, { ids: ['shitou', 'zhou'] });
  assert.deepEqual(two.figures.map((f) => f.id), ['shitou', 'zhou']);
  assert.equal(two.stats().drawCalls, 3);
  assert.equal(two.glows.geometry.attributes.position.count, 6);
  two.dispose();
  assert.throws(() => createSquadLook(scene, { ids: ['nobody'] }), /nobody/);
  assert.equal(scene.children.length, 0, 'a look that was not built left nothing');
});

test('squad look: built twice it is the same geometry, whatever Math.random gives, and the module names no Math.random', () => {
  const build = () => {
    const scene = new THREE.Scene();
    const look = createSquadLook(scene);
    for (let i = 0; i < 3; i++) look.set(i, stateOf('sprint', { x: i * 2, yaw: 0.4 }));
    const out = look.figures.map((f) => {
      const g = f.mesh.geometry;
      return { id: f.id, parts: f.parts, position: Array.from(g.attributes.position.array), colour: Array.from(g.attributes.color.array), bone: Array.from(g.attributes.squadBone.array), bones: Array.from(f.bones) };
    });
    out.push({ glows: Array.from(look.glows.geometry.attributes.position.array), rgb: Array.from(look.glows.geometry.attributes.glow.array), across: Array.from(look.glows.geometry.attributes.across.array) });
    look.dispose();
    return out;
  };
  const first = build();
  // three.js draws from Math.random for the id of each object it makes; nothing of a figure comes from it.
  const real = Math.random;
  let asked = 0;
  Math.random = () => { asked += 1; return (asked * 0.618) % 1; };
  let second;
  try { second = build(); } finally { Math.random = real; }
  assert.ok(asked > 0, 'the stand-in stream was the one in use');
  assert.deepEqual(second, first);
  // Every vertex hangs on a bone the shader has, and the shader is told of that many.
  for (const f of first.slice(0, 3)) {
    assert.ok(f.bone.every((b) => Number.isInteger(b) && b >= 0 && b < SQUAD_BONES));
    assert.equal(f.position.length, f.bone.length * 3);
    assert.equal(f.colour.length, f.position.length);
    assert.ok(f.position.every(Number.isFinite) && f.colour.every((c) => c >= 0 && c <= 1.2));
  }
  // By name: the code, without its comments.
  const source = fs.readFileSync(new URL('../src/campaign/squadlook.js', import.meta.url), 'utf8');
  const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  assert.ok(code.length > 10000 && code.includes('createSquadLook'));
  assert.ok(!/Math\s*\.\s*random/.test(code) && !/\brandom\s*\(/.test(code), 'no Math.random in the code');
  assert.ok(!/\bDate\b|performance\s*\./.test(code), 'and no clock but the one set() is told');
  assert.ok(!/new THREE\.(Point|Spot|Directional|Hemisphere|Ambient|RectArea)Light/.test(code), 'and no light');
  assert.ok(!/Texture\b/.test(code), 'and no texture');
});

test('squad look: the block of numbers in the config is whole, and a look can be given numbers of its own', () => {
  assert.deepEqual(Object.keys(LOOK.colours), SQUAD_IDS);
  for (const key of ['size', 'back', 'flash', 'minPx', 'maxPx', 'gain', 'backGain', 'flashGain', 'bias', 'flashTime']) assert.ok(LOOK.lamp[key] > 0, `lamp.${key}`);
  for (const key of ['floor', 'rim', 'blend', 'snap', 'walkFull', 'cull']) assert.ok(LOOK[key] > 0, key);
  for (const key of ['time', 'back', 'rise', 'rock']) assert.ok(LOOK.recoil[key] > 0, `recoil.${key}`);
  for (const key of ['base', 'perSpeed', 'crawl']) assert.ok(LOOK.stride[key] > 0, `stride.${key}`);
  assert.ok(LOOK.lamp.minPx >= 2, 'a lamp far away is never less than two pixels');
  // The block sits directly after the squad's own in CONFIG.campaign.
  const keys = Object.keys(CONFIG.campaign);
  assert.equal(keys[keys.indexOf('squad') + 1], 'squadLook');
  // Numbers of its own: other lamp colours and a larger glow.
  const scene = new THREE.Scene();
  const own = { ...LOOK, colours: { zhou: 0xff0000, hui: 0x00ff00, shitou: 0x0000ff }, lamp: { ...LOOK.lamp, size: 1, gain: 1 } };
  const look = createSquadLook(scene, { config: own });
  look.set(0, stateOf('stand'));
  const rgb = look.glows.geometry.attributes.glow.array;
  assert.deepEqual([rgb[0], rgb[1], rgb[2]], [1, 0, 0]);
  assert.equal(look.glows.geometry.attributes.across.array[0], 1);
  assert.equal(look.glows.material.uniforms.uMinPx.value, LOOK.lamp.minPx);
  // The size of a glow on the screen follows the drawing buffer the renderer has.
  look.glows.onBeforeRender({ getDrawingBufferSize: (v) => v.set(1266, 585), getPixelRatio: () => 1.5 });
  assert.equal(look.glows.material.uniforms.uHeight.value, 585);
  assert.equal(look.glows.material.uniforms.uMinPx.value, LOOK.lamp.minPx * 1.5);
  assert.equal(look.glows.material.uniforms.uMaxPx.value, LOOK.lamp.maxPx * 1.5);
  // A context's own config is the one used.
  const viaCtx = createSquadLook({ scene, config: { campaign: { squadLook: own } } });
  assert.equal(viaCtx.figures[2].colour, 0x0000ff);
  viaCtx.dispose();
  look.dispose();
  assert.equal(scene.children.length, 0);
});
