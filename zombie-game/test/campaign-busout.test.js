// Tests in Node of how a chapter that ends at the Route 13 bus is seen off (src/campaign/busout.js): the
// way the bus drives and how long it takes, past everything that stands in the yard; when the scene
// begins and what is settled before its first picture; who is in front of the bus and who lies in
// its way; the press that ends it; the still picture for a system that asks for less motion; and
// that the next run finds the yard as it was. And what the result says of who is on the bus.
// Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/config.js';
import { compileLevel } from '../src/campaign/level.js';
import { LEVEL_YARD } from '../src/campaign/levels/c1-oldstreet.js';
import { STRINGS } from '../src/lang/campaign.js';
import { noLead, storageStandIn, NORTH, STEP } from '../tools/lib/squad-stage.js';
import { yard, hall } from '../tools/lib/yard-stage.js';

const { createWay, metresAt, under } = await import('../src/campaign/busout.js');
const B = CONFIG.campaign.bus;
const W = B.leave;
const inYard = (name, scene) => test(name, () => yard(() => noLead(scene)));
const HOME = { x: 0, z: -312, ry: 0 };
const camera = () => ({ position: { x: 0, y: 0, z: 0, set(x, y, z) { this.x = x; this.y = y; this.z = z; } }, fov: 75, aspect: 16 / 9, looks: null, lookAt(x, y, z) { this.looks = [x, y, z]; }, updateProjectionMatrix() {} });

/** The corners of the bus, and points along its sides, at a place of its way. */
function edge(p) {
  const out = [];
  for (let lx = -5.75; lx <= 5.7501; lx += 0.575) for (const lz of [-1.275, 1.275]) out.push([p.x + lx * Math.cos(p.ry) + lz * Math.sin(p.ry), p.z - lx * Math.sin(p.ry) + lz * Math.cos(p.ry)]);
  return out;
}

/** A run with everybody on their feet by the door, up to the step in which the bus leaves. */
function left({ down = [], dead = [], ...how } = {}) {
  const s = hall(how).go().to('open');
  s.mates().forEach((m, i) => { m.pos.x = 1 + i * 2; m.pos.z = -308; });
  s.stand();
  for (const id of dead) { s.fell(s.mate(id)); s.rec(id).bar = 0.01; }
  if (dead.length) s.run(0.2);
  down.forEach(([id, x, z]) => { s.mate(id).pos.x = x; s.mate(id).pos.z = z; s.fell(s.mate(id)); });
  s.put(4.4, -309.4, NORTH);
  s.use();
  assert.ok(s.until(() => s.ended.length > 0, 10) < Infinity, 'it leaves');
  return { ...s, scene: s.campaign.scene(), way: s.part('bus').scene.way, camera: camera() };
}

// ---- the way -------------------------------------------------------------------------------------------------

test('way: from where the bus stands, a quarter turn to the left and out by the middle of the gap; it never jumps, and its rear axle never goes sideways', () => {
  const way = createWay(HOME, W);
  const a = way.at(0, {});
  assert.deepEqual([a.x, a.z, a.ry].map((v) => Math.round(v * 1000) / 1000 + 0), [0, -312, 0]);
  let last = way.at(0, {});
  for (let s = 0.1; s <= W.metres; s += 0.1) {
    const p = way.at(s, {});
    assert.ok(Math.hypot(p.x - last.x, p.z - last.z) < 0.25, `a jump at ${s.toFixed(1)}`);
    assert.ok(p.ry >= last.ry - 1e-9 && p.ry - last.ry < 0.03, `the turn at ${s.toFixed(1)}`);
    const rear = (q) => [q.x - 3.45 * Math.cos(q.ry), q.z + 3.45 * Math.sin(q.ry)];
    const [rx, rz] = rear(p); const [qx, qz] = rear(last);
    const aside = (rx - qx) * Math.sin(p.ry) + (rz - qz) * Math.cos(p.ry);
    assert.ok(Math.abs(aside) < 0.01, `the rear axle slides ${aside.toFixed(3)} m at ${s.toFixed(1)}`);
    last = { ...p };
  }
  const end = way.at(W.metres, {});
  assert.ok(Math.abs(end.ry - Math.PI / 2) < 1e-6, 'it looks north');
  assert.ok(Math.abs(end.x - 2.7) < 0.35, `${end.x}: the middle of the gap is at 2.7`);
});

test('way: the bus touches no wall, no wreck, no booth and no barrier of the yard, only the pole across the gap, which it takes after the scene', () => {
  const level = compileLevel(LEVEL_YARD);
  const way = createWay(HOME, W);
  const all = level.colliders.filter((c) => c.solid && c.active !== false && c.tag !== 'bus' && c.minZ < -285);
  assert.ok(all.length > 15);
  // The dead buses carry the same tag: the one that leaves is known by where it stands.
  const others = level.colliders.filter((c) => c.tag === 'bus' && !(c.minX < 0 && c.maxX > 0));
  assert.ok(others.length >= 2);
  const met = new Set();
  for (let s = 0; s <= W.metres; s += 0.1) {
    for (const [x, z] of edge(way.at(s, {}))) {
      for (const c of [...all, ...others]) if (x > c.minX && x < c.maxX && z > c.minZ && z < c.maxZ) met.add(`${c.minX},${c.minZ},${c.maxX},${c.maxZ}@${s.toFixed(0)}`);
    }
  }
  const pole = LEVEL_YARD.solids.find((s) => s.look === 'roadPole');
  assert.ok(pole, 'the gap has its pole');
  const [x0, z0, x1, z1] = pole.r;
  assert.ok(met.size > 0);
  for (const m of met) assert.ok(m.startsWith(`${x0},${z0},${x1},${z1}@`), `it drives through ${m}`);
  const driven = metresAt(W.time - W.rolls, W);
  for (const [, z] of edge(way.at(driven, {}))) assert.ok(z > z1, 'at the end of the scene the pole is still ahead of it');
  for (const [x] of edge(way.at(W.metres, {}))) assert.ok(x > x0 + 0.5 && x < x1 - 0.5, 'and it fits the gap with half a metre to each side');
});

test('way: the metres grow without a step or a halt, slowly through the bend and faster after it; the scene ends with the bus in the way out', () => {
  let s = 0; let v = 0;
  for (let t = 0; t <= W.time; t += STEP) {
    const now = metresAt(t, W);
    const speed = (now - s) / STEP;
    assert.ok(now >= s, 'never back');
    assert.ok(Math.abs(speed - v) < 0.2, `the speed steps from ${v.toFixed(2)} to ${speed.toFixed(2)} at ${t.toFixed(2)}`);
    s = now; v = speed;
  }
  assert.deepEqual([metresAt(0, W), metresAt(-1, W)], [0, 0]);
  const end = createWay(HOME, W).at(metresAt(W.time - W.rolls, W), {});
  assert.ok(end.z - 5.75 < -328 - 2, `its nose is out of the yard: ${(end.z - 5.75).toFixed(1)}`);
  assert.ok(W.time >= 4 && W.time <= 6, 'four to six seconds');
  assert.equal(W.skip, 0.5);
});

// ---- the scene -----------------------------------------------------------------------------------------------

inYard('light: the bus tells by its lamps alone how far it is: dark, lit within, its lamps on, its corners flashing', () => {
  const s = hall().go();
  const seen = () => { const { cabin, lights, warning } = s.world(); return [cabin, lights, warning]; };
  assert.deepEqual(seen(), [false, false, false], 'nobody has touched it');
  s.to('trying');
  s.run(B.tryTime + 0.2);
  assert.deepEqual(seen(), [true, false, false], 'somebody is at the wheel');
  s.to('caught');
  s.run(0.2);
  assert.deepEqual(seen(), [true, true, false], 'the engine runs');
  s.to('open');
  s.step();
  assert.deepEqual(seen(), [true, true, true], 'the door is open');
  s.to('leaving');
  assert.deepEqual(seen(), [true, true, true], 'and is, for whoever is on the way');
  assert.ok(s.until(() => s.ended.length > 0, 10) < Infinity);
  s.campaign.scene().step(STEP, camera());
  assert.deepEqual(seen(), [true, true, false], 'it folds shut');
});

inYard('scene: the run is over and stored before the first picture; the result stands, whatever the scene does or if nobody looks at it', () => {
  const s = left();
  assert.equal(s.ended.length, 1);
  assert.deepEqual([s.ended[0].done, s.ended[0].view, [...s.ended[0].aboard].sort(), s.ended[0].left], [true, 'bus', ['hui', 'shitou', 'you', 'zhou'], []]);
  const kept = JSON.parse(s.storage.getItem('zombie-night:campaign'));
  assert.deepEqual([kept.chapters.c1.done, kept.chapters.c1.end, kept.chapters.c1.lamps, kept.checkpoint], [true, 'bus', 4, null]);
  assert.ok(s.scene && s.scene.on);
  const before = JSON.stringify([s.ended[0], s.campaign.snapshot().clock, s.campaign.snapshot().metres, s.of('campaign:bus').length]);
  let n = 0;
  while (s.scene.step(STEP, s.camera)) { n += 1; assert.ok(n < 60 * 7, 'it ends'); }
  assert.ok(Math.abs(n * STEP - W.time) < 0.05, `${(n * STEP).toFixed(2)} s`);
  assert.equal(JSON.stringify([s.ended[0], s.campaign.snapshot().clock, s.campaign.snapshot().metres, s.of('campaign:bus').length]), before);
  assert.equal(s.campaign.scene(), null, 'over');
});

inYard('scene: a run that fails has none, nor has one that ends anywhere but at the bus', () => {
  const s = hall().go().to('trying');
  s.campaign.fail();
  assert.deepEqual([s.ended.length, s.campaign.scene()], [1, null]);
  const d = hall().go();
  d.campaign.finish();
  assert.deepEqual([d.ended[0].done, d.campaign.scene()], [true, null]);
});

inYard('scene: the door folds before the player\'s eyes, then the yard sees the bus roll out with its lamps on; the picture never passes a wall and never jumps but at the one cut', () => {
  const s = left();
  const bus = s.campaign.chapter.world.bus;
  const cuts = [];
  let last = null;
  let door = 1;
  for (let t = 0; s.scene.step(STEP, s.camera); t += STEP) {
    const { x, y, z } = s.camera.position;
    const [lx, , lz] = s.camera.looks;
    const yaw = Math.atan2(lx - x, lz - z);
    assert.ok(bus.state.door <= door + 1e-9, 'the door only shuts');
    door = bus.state.door;
    assert.deepEqual([bus.state.lights, bus.state.cabin, bus.state.board], [true, true, null]);
    if (last) {
      const jump = Math.hypot(x - last.x, z - last.z);
      if (jump > 0.5) cuts.push(t); else assert.ok(Math.abs(Math.atan2(Math.sin(yaw - last.yaw), Math.cos(yaw - last.yaw))) < 0.05, `the view whirls at ${t.toFixed(2)}`);
    }
    last = { x, z, yaw };
    if (t > W.inside + 0.1) assert.equal(s.ctx.world.colliders.some((c) => c.solid && c.active && x > c.minX && x < c.maxX && z > c.minZ && z < c.maxZ && y < c.maxY), false, 'the eye is in the open');
  }
  assert.equal(cuts.length, 1, 'one cut');
  assert.ok(Math.abs(cuts[0] - W.inside) < 0.05);
  assert.ok(B.slide <= W.inside, 'the door is shut before it');
  assert.equal(door, 0);
});

inYard('scene: whoever looks far aside of the door as the bus leaves is not whirled round to it: the first picture has it, from whichever way they looked', () => {
  const s = left();
  for (const turn of [0, 0.5, 1, 1.5, 2, 2.5, 3]) {
    s.player.yaw = NORTH + turn * Math.PI / 2;
    // The scene begins with the step after the run is over: once more, from this way of looking.
    s.part('bus').scene.begin();
    let last = null;
    for (let t = 0; t < W.inside - 0.05 && s.scene.step(STEP, s.camera); t += STEP) {
      const [lx, , lz] = s.camera.looks;
      const yaw = Math.atan2(lx - s.camera.position.x, lz - s.camera.position.z);
      if (last !== null) assert.ok(Math.abs(Math.atan2(Math.sin(yaw - last), Math.cos(yaw - last))) < 0.05, `${turn} quarter turns aside: the view whirls at ${t.toFixed(2)}`);
      last = yaw;
    }
  }
});

inYard('scene: a press in the first half second does nothing, any press after it ends the scene; then the bus is out on the ring road and goes on by itself', () => {
  const s = left();
  const bus = s.campaign.chapter.world.bus;
  for (let t = 0; t < W.skip - 0.1; t += STEP) s.scene.step(STEP, s.camera);
  assert.equal(s.scene.skip(), false);
  assert.equal(s.scene.step(STEP, s.camera), true, 'it goes on');
  s.scene.step(0.2, s.camera);
  assert.equal(s.scene.skip(), true);
  assert.equal(s.scene.step(STEP, s.camera), false);
  s.scene.settle();
  const z = bus.state.z;
  assert.ok(z < -344 - 5.75, `${z}: past the map's edge`);
  assert.equal(bus.state.door, 0);
  for (let i = 0; i < 60; i++) bus.update(STEP);
  assert.ok(Math.abs(bus.state.z - (z - W.away)) < 0.01);
});

inYard('scene: never shown (a page that draws nothing), the end screen finds the bus on the ring road all the same', () => {
  const s = left();
  const bus = s.campaign.chapter.world.bus;
  s.scene.settle();
  assert.ok(bus.state.z < -350);
  assert.equal(s.campaign.scene(), null);
});

inYard('scene: whoever stands before the nose goes down under it, whoever is beside it is pushed aside, none is ever inside it; they run after it', () => {
  const s = left();
  for (const z of [...s.ctx.zombies.list]) s.ctx.zombies.remove(z);
  const make = (x, z, speedMul = 1) => s.spawnOne('walker', x, z, { speedMul }, { rise: false });
  const way = s.way;
  const p = way.at(7, {});
  const ahead = make(p.x + 6.4 * Math.cos(p.ry), p.z - 6.4 * Math.sin(p.ry), 0.001);      // where the nose comes round
  const beside = make(1, -310.2);
  const behind = make(-9, -309);
  const from = behind.pos.x;
  while (s.scene.step(STEP, s.camera)) {
    const bus = s.campaign.chapter.world.bus.state;
    for (const z of s.ctx.zombies.list) if (z.alive) assert.equal(under(bus, z.pos.x, z.pos.z, z.radius * 0.9), false, `one stands in the bus at ${z.pos.x.toFixed(1)}, ${z.pos.z.toFixed(1)}`);
    s.ctx.zombies.update(STEP);
  }
  assert.deepEqual([ahead.alive, beside.alive, behind.alive], [false, true, true]);
  assert.ok(Math.hypot(behind.pos.x - from, 0) > 1, 'they follow it');
});

inYard('scene: a companion who is left lies clear of the wheels from the first picture on, the infected have eyes for the bus alone, and the result names them', () => {
  // On the bus's way, north of where it stands.
  const s = left({ down: [['hui', 3.4, -319]] });
  assert.deepEqual([[...s.ended[0].aboard].sort(), s.ended[0].left], [['shitou', 'you', 'zhou'], ['hui']]);
  const hui = s.mate('hui');
  const at = [hui.pos.x, hui.pos.z];
  assert.ok(Math.hypot(at[0] - 3.4, at[1] - -319) < 6, 'near where they fell');
  const bus = s.campaign.chapter.world.bus.state;
  const health = hui.health;
  const near = s.spawnOne('walker', at[0] - 2.5, at[1], {}, { rise: false });
  while (s.scene.step(STEP, s.camera)) {
    assert.equal(under(bus, hui.pos.x, hui.pos.z, 0.8), false);
    s.ctx.zombies.update(STEP);
  }
  assert.deepEqual([[hui.pos.x, hui.pos.z], hui.health], [at, health]);
  assert.notEqual(near.prey, 2, 'nobody hunts them');
});

inYard('scene: whoever\'s system asks for less motion sees one still picture of the bus on its way out, and it stands on the ring road after it', () => {
  const s = hall().go().to('open');
  s.mates().forEach((m, i) => { m.pos.x = 1 + i * 2; m.pos.z = -308; });
  s.put(4.4, -309.4, NORTH);
  globalThis.window.matchMedia = (q) => ({ matches: /reduce/.test(q) });
  s.use();
  s.until(() => s.ended.length > 0, 10);
  const scene = s.campaign.scene();
  const cam = camera();
  const bus = s.campaign.chapter.world.bus;
  assert.equal(scene.still, true);
  let first = null;
  let t = 0;
  for (; scene.step(STEP, cam); t += STEP) {
    const now = JSON.stringify([cam.position, cam.looks, cam.fov, bus.state]);
    if (first === null) first = now; else assert.equal(now, first, 'nothing of it moves');
  }
  assert.ok(Math.abs(t - W.still) < 0.05);
  assert.ok(bus.state.ry > 1.4 && bus.state.shake === 0);
  scene.settle();
  const { z } = bus.state;
  bus.update(1);
  assert.equal(bus.state.z, z);
});

inYard('scene: the next run finds the bus in its place, shut and dark, and its collider with it, however far the scene had come', () => {
  for (const seconds of [0, 0.3, 3, 9]) {
    const s = left();
    const { level, world } = s.campaign.chapter;
    const all = level.props.filter((q) => /[bB]us/.test(q.use)).length;
    const solid = () => level.colliders.filter((c) => c.tag === 'bus' && c.solid && c.active).length;
    assert.equal(solid(), all - 1, 'where it stood is open ground');
    for (let t = 0; t < seconds && s.scene.step(STEP, s.camera); t += STEP);
    if (seconds > 6) s.scene.settle();
    s.start();
    assert.equal(solid(), all);
    const { x, z, ry, door, lights, cabin, shake, gone } = world.bus.state;
    assert.deepEqual([x, z, ry, door, lights, cabin, shake, gone], [0, -312, 0, 0, false, false, 0, false]);
    assert.equal(s.campaign.scene(), null);
    assert.deepEqual(s.mates().map((m) => [m.alive, m.aboard === true]), [[true, false], [true, false], [true, false]]);
  }
});

inYard('scene: left on the end screen while the bus still rolls away, the next run has it standing', () => {
  const s = left();
  s.scene.settle();
  const { world } = s.campaign.chapter;
  for (let i = 0; i < 30; i++) world.bus.update(STEP);
  s.start();
  for (let i = 0; i < 120; i++) world.bus.update(STEP);
  const { x, z, ry } = world.bus.state;
  assert.deepEqual([x, z, ry], [HOME.x, HOME.z, HOME.ry]);
});

// ---- what the screens say of it ---------------------------------------------------------------------------------

test('result: the words of a chapter that ends on the bus, in both languages; nobody is called left behind', () => {
  for (const lang of ['zh', 'en']) {
    const t = STRINGS[lang];
    for (const key of ['campaign.squad.end.away', 'campaign.squad.end.aboard', 'campaign.squad.end.left', 'campaign.squad.title.aboutBus', 'campaign.squad.title.doneBus']) assert.ok(t[key], `${lang} ${key}`);
    assert.match(t['campaign.squad.end.left'], /\{who\}/);
    assert.match(t['campaign.squad.title.doneBus'], /\{n\}.*\{time\}/);
    for (const key of Object.keys(t)) if (/end\.(away|aboard|left)/.test(key)) assert.doesNotMatch(t[key], /behind|abandon|fail|抛下|丢下|没救|失败/i);
  }
});
