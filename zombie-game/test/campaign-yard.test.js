// Tests in Node of the chapter's form with the bus yard behind the waiting hall (level version 3:
// CONFIG.campaign.yard, LEVEL_YARD of src/campaign/levels/c1-oldstreet.js), and of what it adds to
// the parts of a run. The level is asked directly; its world and the Route 13 bus are built with
// three.js's real geometry and a canvas that counts what is painted; the run is the real campaign
// with the player's real body (tools/lib/squad-stage.js).
//
// What it pins: the switch decides which form a page plays, and the form without the yard has
// nothing of it; the yard's lint, its way, its places; the two sides of the hall that are never
// drawn together; the bus's door, lamps, board and engine, and that each call does nothing twice;
// the yard's signs, in what the town's own leave free; in the hall between: the way in shuts and
// ends nothing, the place is stored, the director rests, the other shutter waits for the first,
// whoever was left on the ground outside is back; a start from the hall; a checkpoint that was
// stored before the yard was there; the goals; and the door of the bus, which starts the last event
// by the use control and never by standing still (the event itself: test/campaign-bus.test.js).
// Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { CONFIG } from '../src/config.js';
import { createEvents } from '../src/events.js';
import { createLevelNav, compileLevel, lintLevel } from '../src/campaign/level.js';
import { LEVEL, LEVEL_YARD } from '../src/campaign/levels/c1-oldstreet.js';
import { TOWN_SIGN, YARD_SIGN, SIGN_WORDS, townSigns } from '../src/campaign/signs.js';
import { createPacing } from '../src/campaign/pacing.js';
import { drawsFit } from '../src/campaign/checkpoint.js';
import { STRINGS } from '../src/lang/campaign.js';
import { ATLAS_SIZE } from '../src/world.js';
import { stage, withSquad, alone, noLead, storageStandIn, NORTH, STEP } from '../tools/lib/squad-stage.js';

const { createLevelWorld } = await import('../src/campaign/levelworld.js');
const { BUS_DOOR, BUS_WORDS, leavesAt } = await import('../src/campaign/routebus.js');
const save = await import('../src/campaign/save.js');
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

const C = CONFIG.campaign;
const R = C.rules;

/** Runs `scene` with the yard on (it is read when a page first plays the chapter), and puts the switch back. */
function yard(scene, on = 1) {
  const was = C.yard;
  C.yard = on;
  try { return scene(); } finally { C.yard = was; }
}

// ---- the level ------------------------------------------------------------------------------------------

test('yard level: the game ships with it; the form without the yard has nothing of it, and what it lists is in the other form in its order', () => {
  assert.equal(C.yard, 1);
  for (const id of ['yard']) assert.equal(LEVEL.zones.some((z) => z.id === id), false);
  assert.deepEqual(LEVEL.doors.map((d) => d.id), ['shutterA', 'gate', 'shutterB']);
  assert.deepEqual(LEVEL_YARD.doors.map((d) => d.id), ['shutterA', 'gate', 'shutterB', 'shutterC']);
  assert.deepEqual([LEVEL.passage, LEVEL.paceTo, LEVEL.grown], [undefined, undefined, undefined]);
  assert.equal(LEVEL.events.some((e) => e.kind === 'bus'), false);
  // What a stored checkpoint knows by its place in a list keeps its place.
  for (const list of ['item', 'weapon', 'dormant', 'drum', 'hold', 'entry']) {
    assert.deepEqual(LEVEL_YARD.spots[list].slice(0, LEVEL.spots[list].length), LEVEL.spots[list], list);
  }
  assert.deepEqual(LEVEL_YARD.route.slice(0, LEVEL.route.length), LEVEL.route);
  assert.deepEqual(LEVEL_YARD.lamps.slice(0, LEVEL.lamps.length), LEVEL.lamps);
  assert.deepEqual(LEVEL_YARD.checkpoints.slice(0, LEVEL.checkpoints.length), LEVEL.checkpoints);
  // Of the old solids two give way: the hall's back wall and the ground behind it.
  assert.equal(LEVEL.solids.filter((s) => !LEVEL_YARD.solids.includes(s)).length, 2);
});

test('yard level: the lint passes, with the numbers of the design or better', () => {
  const { errors, stats } = lintLevel(LEVEL_YARD);
  assert.deepEqual(errors, []);
  assert.deepEqual([stats.pinch, stats.unreachable, stats.noZone, stats.narrow], [0, 0, 0, 0]);
  assert.deepEqual([stats.fewAhead, stats.fewBehind], [0, 0], 'eight hidden places to come from, everywhere on the way');
  assert.ok(stats.minAhead >= 8 && stats.minBehind >= 8, `${stats.minAhead}, ${stats.minBehind}`);
  assert.ok(stats.shortCut.worstLeg < 3 && stats.shortCut.entryDetour > 12);
  const level = compileLevel(LEVEL_YARD);
  assert.ok(level.length > 350 && level.length < 355, `${level.length} m`);
  assert.deepEqual(level.legs.slice(-3).map((l) => [l.from, l.to, Math.round(l.metres * 10) / 10]), [['shutterB', 'shelterB', 9], ['shelterB', 'shutterC', 11.8], ['shutterC', 'busDoor', 23.2]]);
  // How far along a run is, for the director, is measured to the hall, as in the other form.
  // (The two differ by the metre the way bends sooner on the forecourt, toward the shutter in the hall's corner.)
  assert.ok(Math.abs(level.paceLength - compileLevel(LEVEL).length) < 1, `${level.paceLength}`);
  assert.equal(compileLevel(LEVEL).paceLength, compileLevel(LEVEL).length);
});

test('yard level: what the finale stands on: the zone, two walled pockets with one 3 m gap each, the way out, holds, entries, lamps with their fuse, the bus\'s door', () => {
  const level = compileLevel(LEVEL_YARD);
  const z = level.zones.find((k) => k.id === 'yard');
  assert.deepEqual([z.mood, z.zh, z.en], ['hold', '发车场', 'Bus yard']);
  const open = (x, y) => level.grid && level.zoneAt(x, y) && level.zoneAt(x, y).id === 'yard';
  for (const [x, y] of [[-25.5, -310], [25.5, -306], [0, -340], [0, -300], [15, -300], [-15, -320]]) assert.ok(open(x, y), `${x}, ${y}`);
  const inYard = (list) => list.filter((p) => p.zone === 'yard');
  assert.deepEqual([inYard(level.spots.hold).length, inYard(level.spots.entry).length, inYard(level.spots.item).length, inYard(level.lamps).length], [4, 7, 7, 4]);
  // What lies there for the hold is there in every run: ammunition twice, medicine, grenades.
  const sure = inYard(level.spots.item).filter((i) => i.tier === 'sure').map((i) => i.kind).sort();
  assert.deepEqual(sure, ['ammo', 'ammo', 'box', 'grenade', 'grenade']);
  assert.ok(inYard(level.lamps).every((l) => !l.dead));
  const nav = createLevelNav(level);
  assert.ok(inYard(level.lamps).every((l) => nav.isWalkable(l.stand.x, l.stand.z)), 'somebody can stand under each of the four');
  assert.deepEqual(level.fuses.map((f) => f.id), [...compileLevel(LEVEL).fuses.map((f) => f.id), 'yardFuse']);
  const fuse = level.fuses.at(-1);
  assert.deepEqual([fuse.zone, nav.isWalkable(fuse.stand.x, fuse.stand.z), level.zoneAt(fuse.stand.x, fuse.stand.z).id], ['yard', true, 'yard']);
  assert.deepEqual(level.snuff.map((s) => s.zone), compileLevel(LEVEL).snuff.map((s) => s.zone), 'the draw of a run is the same in both forms');
  const bus = level.events.find((e) => e.kind === 'bus');
  const end = level.route[level.route.length - 1];
  assert.deepEqual([bus.id, bus.zone, end.id, end.zone], ['bus', 'yard', 'busDoor', 'yard']);
  assert.ok(Math.hypot(bus.x - end.x, bus.z - end.z) <= R.useRange + 0.05, 'the hand reaches the door from where the way ends');
  const hall = level.checkpoints.find((cp) => cp.id === 'hall');
  assert.deepEqual([hall.shut, hall.zone, hall.spawn.length, hall.door], ['shutterB', 'shelterB', 4, null]);
  assert.ok(hall.spawn.every((p) => level.zoneAt(p.x, p.z).id === 'shelterB'));
});

test('yard level: a passage, a `shut` and a `paceTo` that make no sense are refused by the compiler', () => {
  const bad = (change) => () => compileLevel({ ...LEVEL_YARD, ...change });
  assert.throws(bad({ passage: { south: 'shutterB', north: 'nobody', z: -269 } }), /nobody/);
  assert.throws(bad({ passage: { south: 'shutterC', north: 'shutterB', z: -269 } }), /passage/);
  assert.throws(bad({ passage: { south: 'shutterB', north: 'shutterC', z: -275 } }), /passage/);
  assert.throws(bad({ passage: { south: 'shutterB', north: 'shutterC' } }), /passage/);
  assert.throws(bad({ paceTo: 'nowhere' }), /nowhere/);
  const cps = (shut) => LEVEL_YARD.checkpoints.map((cp) => (cp.id === 'hall' ? { ...cp, shut } : cp));
  assert.throws(bad({ checkpoints: cps('nobody') }), /nobody/);
  assert.throws(bad({ checkpoints: cps('gate') }), /no chain in its room/);
  assert.throws(bad({ checkpoints: cps('shutterA') }), /no chain in its room/);
  // The strips are cut once more where the hall begins; without a passage they are as ever.
  const level = compileLevel(LEVEL_YARD);
  assert.deepEqual(level.sectors.map((s) => s.maxZ), [20, -24, -68, -112, -156, -200, -244, -269, -288, -332]);
  assert.equal(level.sectors.at(-1).minZ, -344);
  assert.deepEqual([level.sectorAt(20), level.sectorAt(-243.9), level.sectorAt(-268.9), level.sectorAt(-269.1), level.sectorAt(-285), level.sectorAt(-288.1), level.sectorAt(-999)], [0, 5, 6, 7, 7, 8, 9]);
  assert.deepEqual(level.passage, { south: 'shutterB', north: 'shutterC', sector: 7 });
  assert.equal(compileLevel(LEVEL).passage, null);
});

test('yard level: tools/level-view.mjs prints the form it is asked for', () => {
  const view = (...more) => spawnSync(process.execPath, [path.join(ROOT, 'tools/level-view.mjs'), 'c1-oldstreet', ...more], { encoding: 'utf8' });
  const out = view('--yard');
  assert.equal(out.status, 0, out.stderr);
  assert.match(out.stdout, /60 x 364 m, 10 sectors, 11 zones/);
  assert.match(out.stdout, /doors 4, props 23, lamps 16/);
  assert.match(out.stdout, /lint: passed/);
});

// ---- the world ------------------------------------------------------------------------------------------

const MATERIALS = ['concrete', 'metal', 'wood', 'paint', 'matte', 'glow', 'signGlow', 'signLit', 'signFlicker'];

/** The chapter's world by itself, on six lights that write down where they stand. */
function worldOf(data) {
  const materials = {};
  for (const name of MATERIALS) materials[name] = new THREE.MeshBasicMaterial();
  const lights = Array.from({ length: 6 }, () => ({}));
  const shared = { materials, lampCount: 6, moon: new THREE.DirectionalLight(), setLamp(i, x, y, z, color, distance, intensity) { lights[i] = { x, y, z, color, distance, intensity }; } };
  const ctx = {
    config: CONFIG, events: createEvents(), scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(),
    renderer: { capabilities: { getMaxAnisotropy: () => 1 } }, world: { shared },
  };
  ctx.arena = { world: ctx.world };
  const level = compileLevel(data);
  const world = createLevelWorld(ctx, level);
  world.setVisible(true);
  /** What is drawn with the camera at (x, z) looking anywhere: the names of the visible meshes. */
  const drawn = (x, z) => {
    ctx.camera.position.set(x, 1.6, z);
    world.update(STEP);
    const names = [];
    ctx.scene.traverseVisible((o) => { if (o.isMesh || o.isPoints) names.push(o.name); });
    return names;
  };
  return { ctx, level, world, lights, drawn };
}
const box = (c) => [c.minX, c.maxX, c.minY, c.maxY, c.minZ, c.maxZ].map((v) => Math.round(v * 1000) / 1000);

test('yard world: what the builders register is what the level compiled, the Route 13 bus among them; the other form has no bus', () => {
  const { level, world } = worldOf(LEVEL_YARD);
  level.props.forEach((prop, i) => {
    assert.deepEqual(world.builderColliders.props[i].map(box).sort(), prop.colliders.map(box).sort(), `prop ${i} (${prop.use})`);
  });
  assert.equal(level.props.filter((p) => p.use === 'routeBus').length, 1);
  assert.ok(world.bus);
  const old = worldOf(LEVEL);
  assert.equal(old.world.bus, null);
  assert.equal(old.world.group.children.some((g) => g.name.startsWith('side:')), false, 'and one mesh a material, as ever');
});

test('yard world: the street and the yard are never drawn together: which of the two depends on where the eye is and on the hall\'s shutters', () => {
  const { level, world, drawn } = worldOf(LEVEL_YARD);
  const sides = (x, z) => {
    const names = drawn(x, z);
    return [names.some((n) => n.endsWith(':south')), names.some((n) => n.endsWith(':north')), names.includes('level:routebus:body')];
  };
  const street = [true, false, false];
  const yardSide = [false, true, true];
  const shut = (b, c) => { world.setDoor('shutterB', b); world.setDoor('shutterC', c); };
  shut(1, 0);
  assert.deepEqual(sides(0, -250), street, 'on the forecourt');
  assert.deepEqual(sides(0, -277), street, 'in the hall, the way in open');
  shut(0, 0);
  assert.deepEqual(sides(0, -277), [false, true, false], 'in the hall, both down: the yard\'s side holds the hall, and is the smaller; nothing that stands in the yard is there');
  assert.ok(drawn(0, -277).includes('level:door:shutterC') && !drawn(0, -277).includes('level:door:gate'));
  // The other shutter shows the yard from the first hand's breadth it is off the ground.
  world.setDoorTravel('shutterC', 0.02);
  assert.deepEqual(sides(0, -277), yardSide, 'it is going up');
  world.setDoorTravel('shutterC', 0);
  assert.deepEqual(sides(0, -277), [false, true, false], 'let go: down again');
  shut(0, 1);
  assert.deepEqual(sides(0, -277), yardSide, 'in the hall, the way on open');
  assert.deepEqual(sides(4, -305), yardSide, 'in the yard');
  shut(0, 0);
  assert.deepEqual(sides(4, -305), yardSide, 'in the yard with the hall shut');
  // Never both up in a run; were they, both sides would be there.
  shut(1, 1);
  assert.deepEqual(sides(0, -250), [true, true, true]);
  assert.deepEqual(sides(4, -305), [true, true, true]);
  assert.deepEqual(sides(0, -277), [true, true, true]);
  // The hall's own sector is in both, and nothing of the forecourt is in the yard's.
  const reach = (side) => { const b = new THREE.Box3(); world.group.getObjectByName(`side:${side}`).children.forEach((m) => { m.geometry.computeBoundingBox(); b.union(m.geometry.boundingBox); }); return b; };
  const sector = level.sectors[level.passage.sector];
  assert.ok(reach('north').max.z <= sector.maxZ + 3, `the yard's side begins at ${reach('north').max.z.toFixed(1)}`);
  assert.ok(reach('south').min.z >= sector.minZ - 0.6, `the street's side ends at ${reach('south').min.z.toFixed(1)}`);
});

test('yard world: what the yard\'s side costs: under 11 000 triangles with the bus, and three calls more than a material\'s one', () => {
  const { world } = worldOf(LEVEL_YARD);
  const tri = (m) => (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3;
  const north = world.group.getObjectByName('side:north').children;
  const sum = north.reduce((n, m) => n + tri(m), 0) + world.bus.triangles;
  assert.ok(sum < 11000, `${sum} triangles`);
  assert.ok(north.length <= 7, `${north.length} meshes`);
  assert.equal(world.bus.meshes, 2);
  assert.equal(world.bus.triangles, world.bus.group.children.reduce((n, m) => n + tri(m), 0));
});

// ---- the Route 13 bus -------------------------------------------------------------------------------------

/** The corners of the door's leaves, in the bus's own frame: the last corners of its body. */
function leaves(bus) {
  const p = bus.group.children[0].geometry.attributes.position;
  const range = p.updateRanges[p.updateRanges.length - 1];
  const list = [];
  for (let i = range.start / 3; i < (range.start + range.count) / 3; i++) list.push([p.getX(i), p.getY(i), p.getZ(i)]);
  return list;
}
const extent = (list, axis) => [Math.min(...list.map((v) => v[axis])), Math.max(...list.map((v) => v[axis]))];

test('bus: its door is four leaves that fold to its posts: shut they close the opening, open they leave it free; nothing else of the body moves', () => {
  const { world } = worldOf(LEVEL_YARD);
  const { bus } = world;
  const p = bus.group.children[0].geometry.attributes.position;
  const shut = leaves(bus);
  assert.ok(extent(shut, 0)[0] >= BUS_DOOR.x0 - 0.01 && extent(shut, 0)[1] <= BUS_DOOR.x1 + 0.01);
  assert.ok(extent(shut, 2)[1] - extent(shut, 2)[0] < 0.06, 'all four in the plane of the side');
  const covered = shut.length / 4;
  for (let k = 0; k < 4; k++) assert.equal(shut.slice(k * covered, (k + 1) * covered).length, covered);
  const first = (p.updateRanges.at(-1).start) / 3;
  const rest = Array.from(p.array.slice(0, first * 3));
  const version = p.version;
  bus.setDoor(1);
  assert.ok(p.version > version, 'the leaves were written');
  assert.deepEqual(Array.from(p.array.slice(0, first * 3)), rest, 'and nothing but the leaves');
  const open = leaves(bus);
  const middle = (BUS_DOOR.x0 + BUS_DOOR.x1) / 2;
  assert.ok(open.every(([x]) => Math.abs(x - middle) > 0.42), 'the middle of the opening is free: 0.84 m at least');
  assert.ok(extent(open, 2)[1] < 1.33, 'and nothing stands out of the bus\'s side');
  // Half way is between the two; the same again writes nothing; out of range is the nearest end.
  bus.setDoor(0.5);
  assert.ok(leaves(bus).some(([x]) => Math.abs(x - middle) < 0.3));
  const was = p.version;
  bus.setDoor(0.5);
  assert.equal(p.version, was);
  bus.setDoor(7);
  assert.equal(bus.state.door, 1);
  bus.setDoor(-1);
  assert.deepEqual([bus.state.door, leaves(bus)], [0, shut]);
  // The second leaf of a pair hangs on the first.
  for (const t of [0, 0.3, 0.8, 1]) {
    const [a, b, c, d] = leavesAt(t);
    const w = (BUS_DOOR.x1 - BUS_DOOR.x0) / 4;
    assert.ok(Math.abs(Math.hypot(b.x - a.x, b.z - a.z) - w) < 1e-9 && Math.abs(Math.hypot(d.x - c.x, d.z - c.z) - w) < 1e-9, `at ${t}`);
  }
});

test('bus: its lamps are out until it is told; they are places of the pool of six lights, and no light is made; reset puts out what was lit', () => {
  const { ctx, world, lights, drawn } = worldOf(LEVEL_YARD);
  const { bus } = world;
  let made = 0;
  ctx.scene.traverse((o) => { if (o.isLight) made += 1; });
  assert.equal(made, 0);
  const heads = world.lampHeads;
  assert.deepEqual([bus.heads.cabin, bus.heads.ahead], [heads.length - 2, heads.length - 1], 'after the level\'s lamps and tubes');
  assert.deepEqual(heads.slice(-2).map((h) => [h.kind, h.lit]), [['bus', false], ['bus', false]]);
  assert.equal(heads.slice(0, -2).some((h) => h.kind === 'bus'), false);
  const at = (h) => lights.some((l) => l.x === h.x && l.z === h.z && l.intensity > 0);
  world.setDoor('shutterB', 0); world.setDoor('shutterC', 1);
  const wait = () => { for (let i = 0; i < 180; i++) drawn(4.4, -307); };
  wait();
  assert.equal(at(heads.at(-1)) || at(heads.at(-2)), false, 'dark: no light stands there');
  bus.setLights(true);
  bus.setCabin(true);
  wait();
  assert.ok(at(heads.at(-1)) && at(heads.at(-2)), 'lit: the pool\'s lights came');
  assert.ok(heads.at(-1).x > 6 + 1.5, 'the headlamps\' light stands ahead of the nose, which looks east');
  const lit = () => world.glows.slice(-9, -4).map((g) => g.lit);
  assert.deepEqual(lit(), [true, true, true, true, true], 'the strip inside, two headlamps, two tail lamps');
  bus.setLights(false);
  assert.deepEqual(lit(), [true, false, false, false, false]);
  // The four at its corners: they flash while the door is open, and each stands out past the side and past the end.
  const four = world.glows.slice(-4);
  assert.ok(four.every((g) => !g.lit));
  for (const g of four) assert.ok(Math.abs(g.x) + g.sx / 2 > 5.75 + 0.03 && Math.abs(g.z + 312) + g.sz / 2 > 1.275 + 0.03, `${g.x}, ${g.z}`);
  bus.setWarning(true);
  assert.ok(four.every((g) => g.lit), 'lit at once');
  let flashes = 0; let burnt = 0;
  for (let i = 0, was = true; i < 540; i++) { bus.update(1 / 60); assert.equal(new Set(four.map((g) => g.lit)).size, 1); if (four[0].lit && !was) flashes += 1; was = four[0].lit; burnt += was ? 1 : 0; }
  assert.ok(flashes === 9 || flashes === 10, `in 9 seconds they came on again ${flashes} times: slower than three a second, which nobody who is sensitive to flashing should have to see`);
  assert.ok(burnt > 270 && burnt < 330, `${burnt} of 540 frames`);
  bus.setWarning(false);
  assert.ok(four.every((g) => !g.lit));
  bus.update(1);
  assert.ok(four.every((g) => !g.lit), 'and stay out');
  bus.setLights(true);
  bus.setWarning(true);
  bus.setShake(1);
  bus.setBoard('发动中 1/5');
  bus.setDoor(1);
  const stood = { glows: world.glows.slice(-9).map((g) => [g.x, g.y, g.z, g.ry]), heads: heads.slice(-2).map((h) => [h.x, h.y, h.z]) };
  bus.place(3, -330, Math.PI / 2);
  bus.reset();
  assert.deepEqual(bus.state, { door: 0, lights: false, cabin: false, warning: false, shake: 0, board: null, x: 0, z: -312, ry: 0, gone: false });
  assert.deepEqual({ glows: world.glows.slice(-9).map((g) => [g.x, g.y, g.z, g.ry]), heads: heads.slice(-2).map((h) => [h.x, h.y, h.z]) }, stood, 'and every lamp of it is back in its place');
  assert.deepEqual(lit(), [false, false, false, false, false]);
  assert.ok(four.every((g) => !g.lit));
});

test('bus: put somewhere else it takes all of its lamps along, and what the pool stands on; rolling by itself it goes straight on, and is gone, dark and not drawn, at the end of it', () => {
  const { world, drawn } = worldOf(LEVEL_YARD);
  const { bus } = world;
  world.setDoor('shutterB', 0); world.setDoor('shutterC', 1);
  bus.setLights(true);
  bus.setCabin(true);
  // On the bus's own frame: how far along it and how far aside each lamp is, wherever it stands.
  const own = (o) => {
    const { x, z, ry } = bus.state;
    const dx = o.x - x; const dz = o.z - z;
    return [dx * Math.cos(ry) - dz * Math.sin(ry), dx * Math.sin(ry) + dz * Math.cos(ry)].map((v) => Math.round(v * 1000) / 1000 + 0);
  };
  const lamps = () => [...world.glows.slice(-9), ...world.lampHeads.slice(-2)].map(own);
  const before = lamps();
  bus.place(2.8, -340, Math.PI / 2, 0.03);
  assert.deepEqual(lamps(), before);
  assert.ok(world.lampHeads.at(-1).z < -340 - 5.75, 'the light ahead is ahead of a nose that looks north');
  bus.roll(5, 10);
  for (let i = 0; i < 60; i++) drawn(0, -338);
  assert.ok(Math.abs(bus.state.z - -345) < 0.15 && Math.abs(bus.state.x - 2.8) < 1e-9, `${bus.state.x}, ${bus.state.z}`);
  assert.deepEqual(lamps(), before);
  assert.equal(bus.state.gone, false);
  for (let i = 0; i < 90; i++) drawn(0, -338);
  assert.deepEqual([bus.state.gone, bus.group.visible, bus.state.lights, bus.state.cabin], [true, false, false, false]);
  bus.reset();
  assert.deepEqual([bus.state.gone, bus.group.visible, bus.state.x, bus.state.z], [false, true, 0, -312]);
});

test('bus: the board is painted once a change and not again; other words, a count, and its own words in the page\'s language', () => {
  const written = [];
  const kept = globalThis.document.createElement;
  // A canvas that writes down the words painted on it.
  const spy = () => {
    const g = new Proxy({}, { get: (o, k) => (k in o ? o[k] : (...a) => { if (k === 'fillText') written.push(a[0]); return g; }), set: (o, k, v) => { o[k] = v; return true; } });
    return { width: 0, height: 0, style: {}, getContext: () => g };
  };
  globalThis.document.createElement = spy;
  let bus;
  try { ({ bus } = worldOf(LEVEL_YARD).world); } finally { globalThis.document.createElement = kept; }
  bus.speak('zh');
  const texture = bus.group.children[1].material.map;
  const said = (call) => { written.length = 0; const v = texture.version; call(); return [written.slice(), texture.version > v]; };
  assert.deepEqual(said(() => bus.setBoard('发动中 1/5')), [['发动中 1/5'], true]);
  assert.deepEqual(said(() => bus.setBoard('发动中 1/5')), [[], false], 'the same words again cost nothing');
  assert.deepEqual(said(() => bus.setBoard('发动中 2/5')), [['发动中 2/5'], true]);
  assert.deepEqual(said(() => bus.speak('zh')), [[], false]);
  assert.deepEqual(said(() => bus.setBoard(null)), [[BUS_WORDS.board.zh], true]);
  assert.deepEqual(said(() => bus.speak('en'))[0].slice(0, 2), [BUS_WORDS.board.en, BUS_WORDS.side.en]);
  assert.deepEqual(said(() => bus.speak('zh'))[0].slice(0, 2), [BUS_WORDS.board.zh, BUS_WORDS.side.zh]);
  assert.equal(said(() => bus.setCabin(true))[1], true, 'the windows are lit');
  assert.equal(said(() => bus.setCabin(true))[1], false);
  for (const w of Object.values(BUS_WORDS)) assert.ok(w.zh && w.en);
});

test('bus: the engine shakes it by about a centimetre and never by a step of a paused game; still, it stands where it stood', () => {
  const { world, ctx } = worldOf(LEVEL_YARD);
  const { bus } = world;
  ctx.camera.position.set(0, 1.6, -300);
  const home = bus.group.matrix.toArray();
  for (let i = 0; i < 30; i++) world.update(STEP);
  assert.deepEqual(bus.group.matrix.toArray(), home);
  bus.setShake(1);
  let most = 0;
  for (let i = 0; i < 120; i++) { world.update(STEP); most = Math.max(most, Math.abs(bus.group.position.y)); }
  assert.ok(most > 0.004 && most < 0.015, `${most} m`);
  const now = bus.group.matrix.toArray();
  world.update(0);
  assert.deepEqual(bus.group.matrix.toArray(), now);
  assert.notDeepEqual(now, home);
  bus.setShake(0);
  assert.deepEqual(bus.group.matrix.toArray(), home);
  // Thrown away with the chapter.
  world.dispose();
  assert.equal(bus.group.parent, null);
});

test('yard signs: they lie in what the town\'s signs leave free, are painted only for the yard, and everything on them has words in both languages', () => {
  const rects = Object.entries({ ...TOWN_SIGN, ...YARD_SIGN });
  for (const [id, [x, y, w, h]] of Object.entries(YARD_SIGN)) {
    assert.ok(x >= 0 && y >= 0 && x + w <= ATLAS_SIZE && y + h <= ATLAS_SIZE, id);
    for (const [other, [a, b, c, d]] of rects) {
      if (other === id) continue;
      assert.ok(x + w <= a || a + c <= x || y + h <= b || b + d <= y, `${id} lies over ${other}`);
    }
  }
  const count = (more) => { const s = townSigns('zh', null, more); let n = 0; while (s.next(1) > 0) n += 1; return n; };
  assert.equal(count({ yard: true }) - count({}), Object.keys(YARD_SIGN).length);
  const words = SIGN_WORDS.filter((w) => w.atlas === 'yard');
  assert.deepEqual(words.map((w) => w.id).sort(), Object.keys(YARD_SIGN).filter((id) => !id.startsWith('bay')).sort());
  for (const w of words) assert.ok(w.zh && w.en, w.id);
});

// ---- the hall between, in a run -----------------------------------------------------------------------------

const near = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
/**
 * The run in the waiting hall with its way in still open, everybody inside: it was started again
 * north of the gate, so what lies behind is behind it.
 */
function atTheHall({ storage = storageStandIn() } = {}) {
  const s = stage({ guns: true, horde: false, storage });
  s.start();
  const v = JSON.parse(storage.getItem(save.SAVE_KEY));
  Object.assign(v.checkpoint, { id: 'beyond', doors: { shutterA: 1, gate: 4, shutterB: 1 } });
  storage.setItem(save.SAVE_KEY, JSON.stringify(v));
  s.start({ resume: true });
  const level = s.campaign.chapter.level;
  s.put(0, -274, NORTH);
  inside(s);
  s.step();
  return { ...s, level, a: level.doors.shutterA, b: level.doors.shutterB, c: level.doors.shutterC, snap: () => s.campaign.snapshot(), part: (id) => s.campaign.part(id) };
}
const inside = (s) => s.mates().forEach((m, i) => { m.pos.x = -3 + i * 3; m.pos.z = -279; });
/** Work the chain of a shutter by the use control, from where whoever pulls it stands. */
function pull(s, door, seconds = R.chainTime + 0.2) {
  s.put(door.chain.stand.x, door.chain.stand.z, NORTH);
  s.st.use = true;
  s.run(seconds);
  s.st.use = false;
}

test('hall: the way in shuts behind the squad and ends nothing: the place is stored in the next step, the director rests, the goal is the other shutter', () => yard(() => noLead(() => {
  const storage = storageStandIn();
  const s = atTheHall({ storage });
  assert.deepEqual([s.b.step, s.c.step], [1, 0]);
  assert.equal(s.snap().guide.id, 'close');
  // The other shutter refuses while the way in stands open, and says what to do.
  pull(s, s.c, 4);
  assert.deepEqual([s.snap().use.id, s.snap().use.blocked, s.snap().use.progress, s.c.step], ['shutterC', 'campaign.use.south', 0, 0]);
  assert.equal(s.of('campaign:use').at(-1).refused, 'south');
  for (const lang of ['zh', 'en']) assert.ok(STRINGS[lang]['campaign.use.south'] && STRINGS[lang]['campaign.use.bus']);
  inside(s);
  assert.equal(JSON.parse(storage.getItem(save.SAVE_KEY)).checkpoint.id !== 'hall', true, 'standing in the hall stores nothing');
  assert.equal(s.part('road').snapshot().resting, false);
  pull(s, s.b);
  assert.equal(s.b.step, 0, 'the way in is down');
  assert.deepEqual([s.snap().state, s.ended.length], ['playing', 0], 'and the chapter goes on');
  assert.deepEqual([s.snap().doors.closed, s.snap().guide.id], [true, 'north']);
  assert.equal(s.snap().guide.key, 'campaign.goal.north');
  const cp = JSON.parse(storage.getItem(save.SAVE_KEY)).checkpoint;
  assert.deepEqual([cp.id, cp.doors.shutterB, cp.doors.shutterC], ['hall', 0, 0]);
  assert.deepEqual(s.of('campaign:checkpoint').at(-1).how, 'passed');
  assert.equal(s.part('road').snapshot().resting, true, 'a quiet room');
  s.run(40);
  assert.equal(s.part('road').snapshot().resting, true, 'for as long as they stay');
  // Up goes the other one: the road's clockwork wakes, the bus is the goal.
  pull(s, s.c);
  assert.deepEqual([s.b.step, s.c.step], [0, 1]);
  s.step();
  assert.equal(s.part('road').snapshot().resting, false);
  assert.equal(s.snap().guide.id, 'bus');
  assert.equal(s.snap().guide.place.id, 'busDoor');
})));

test('hall: the way in refuses while somebody on their feet is outside, exactly as in the form that ends there', () => yard(() => noLead(() => {
  const s = atTheHall();
  s.mates()[0].pos.x = 0; s.mates()[0].pos.z = -262;
  s.put(s.b.chain.stand.x, s.b.chain.stand.z, NORTH);
  s.st.use = true;
  s.step();
  assert.equal(s.snap().use.blocked, 'campaign.use.outside');
})));

test('hall: whoever lay on the ground outside when the way in came down is with the squad again, as the dead are; whoever lies inside is still lifted by hand', () => yard(() => noLead(() => withSquad({ liftFriendDelay: 1e9 }, () => {
  const s = atTheHall();
  s.ctx.debug.god = false;
  const [zhou, hui, shitou] = s.mates();
  const fell = (b, x, z) => { b.pos.x = x; b.pos.z = z; b.damage(5000, b.pos, 'acid'); };
  fell(zhou, 0, -262);
  fell(hui, 4, -279);
  s.step();
  assert.deepEqual([zhou.downed, hui.downed, shitou.downed], [true, true, false]);
  pull(s, s.b);
  assert.equal(s.b.step, 0);
  s.step();
  assert.deepEqual([zhou.downed, zhou.alive, hui.downed], [false, true, true]);
  assert.equal(s.level.zoneAt(zhou.pos.x, zhou.pos.z).id, 'shelterB', 'in the hall');
  assert.deepEqual(s.of('campaign:squad:back').map((e) => [e.who, e.at]), [['zhou', 'hall']]);
}))));

test('hall: a start from it: four stand in the room, both its shutters down, the gate behind them open, nothing woken; the other shutter wakes the road', () => yard(() => noLead(() => {
  const storage = storageStandIn();
  const first = atTheHall({ storage });
  pull(first, first.b);
  first.step();
  // Whatever the save says of the way in: a start in the room finds it down.
  const kept = JSON.parse(storage.getItem(save.SAVE_KEY));
  kept.checkpoint.doors.shutterB = 1;
  storage.setItem(save.SAVE_KEY, JSON.stringify(kept));
  const s = stage({ guns: true, horde: false, storage });
  s.start({ resume: true });
  const level = s.campaign.chapter.level;
  const step = (id) => level.doors[id].step;
  assert.deepEqual([step('shutterA'), step('gate'), step('shutterB'), step('shutterC')], [1, level.doors.gate.steps, 0, 0]);
  const spawn = level.checkpoints.find((cp) => cp.id === 'hall').spawn;
  assert.ok(near(s.player.pos, spawn[0]) < 0.1);
  for (const b of s.mates()) assert.equal(level.zoneAt(b.pos.x, b.pos.z).id, 'shelterB', b.id);
  const road = () => s.campaign.part('road').snapshot();
  s.run(20);
  assert.deepEqual([road().resting, s.campaign.snapshot().guide.id, s.campaign.snapshot().doors.closed], [true, 'north', true]);
  assert.equal(s.of('campaign:checkpoint').at(-1).how, 'resume');
  assert.ok(s.campaign.snapshot().clock > first.campaign.snapshot().clock - 1, 'the clock goes on from the stored one');
  pull(s, level.doors.shutterC);
  s.step();
  assert.deepEqual([step('shutterC'), road().resting, s.campaign.snapshot().guide.id], [1, false, 'bus']);
})));

test('hall: a checkpoint that was stored before the yard was there goes on in it, with nothing at the new places; a list of any other length does not', () => {
  const storage = storageStandIn();
  yard(() => {
    const s = stage({ guns: true, horde: false, storage });
    s.start(); s.open();
    const market = s.campaign.chapter.level.checkpoints.find((cp) => cp.id === 'market');
    s.put(market.spawn[2].x, market.spawn[2].z, NORTH);
    s.step();
  }, 0);
  const kept = JSON.parse(storage.getItem(save.SAVE_KEY)).checkpoint;
  assert.deepEqual([kept.id, kept.draws.items.length], ['market', LEVEL.spots.item.length]);
  yard(() => {
    const s = stage({ guns: true, horde: false, storage });
    assert.ok(s.campaign.part('checkpoint').offer ? s.campaign.part('checkpoint').offer() !== undefined : true);
    s.start({ resume: true });
    assert.ok(Math.abs(s.player.pos.z - -161.5) < 6, `at ${s.player.pos.z}`);
    assert.equal(s.campaign.part('items').lying.some((t) => t.zone === 'yard'), false);
  });
  const n = { guns: LEVEL_YARD.spots.weapon.length, items: LEVEL_YARD.spots.item.length, standers: LEVEL_YARD.spots.dormant.length };
  const draws = (items) => ({ guns: new Array(n.guns).fill(null), items: new Array(items).fill(null), standers: new Array(n.standers).fill(null) });
  const fit = (items, grown) => drawsFit(draws(items), LEVEL_YARD.spots, grown);
  assert.deepEqual([fit(n.items, LEVEL_YARD.grown), fit(LEVEL.spots.item.length, LEVEL_YARD.grown), fit(n.items - 1, LEVEL_YARD.grown), fit(LEVEL.spots.item.length), fit(0, LEVEL_YARD.grown)], [true, true, false, false, false]);
});

test('bus door: the use control held for a second starts the bus and ends nothing; the chapter ends when it leaves with who is in, and the last picture is of it (test/campaign-bus.test.js has the event)', () => yard(() => noLead(() => {
  const s = atTheHall();
  pull(s, s.b);
  pull(s, s.c);
  const { bus } = s.campaign.chapter.world;
  assert.equal(s.snap().bus.state, 'waiting');
  s.put(4.4, -309, NORTH);
  s.mates().forEach((m, i) => { m.pos.x = 1 + i * 3; m.pos.z = -306; });
  s.run(6);
  assert.deepEqual([s.snap().use.id, s.snap().use.verb, s.snap().use.progress, s.snap().state], ['bus', 'campaign.use.start', 0, 'playing'], 'six seconds beside it');
  assert.equal(bus.state.door, 0);
  s.st.use = true;
  s.run(R.eventUseTime + 0.1);
  s.st.use = false;
  assert.deepEqual([s.ended.length, s.snap().state], [0, 'playing']);
  s.run(C.bus.open + 1);
  assert.deepEqual([s.snap().bus.state, bus.state.door, bus.state.cabin, bus.state.lights], ['open', 1, true, true]);
  s.put(4.4, -309, NORTH);
  s.st.use = true;
  s.run(R.eventUseTime + C.bus.board.max + 0.2);
  assert.equal(s.ended.length, 1);
  const end = s.ended[0];
  assert.deepEqual([end.done, end.view, end.chapter, end.checkpoint], [true, 'bus', 'c1', 'hall']);
  assert.deepEqual([...end.arrived].sort(), ['hui', 'shitou', 'you', 'zhou']);
  const views = s.campaign.chapter.level.endView;
  assert.equal(s.campaign.endView(end), views.bus, 'the screen looks after the bus');
  assert.equal(s.campaign.endView({ ...end, view: undefined }), views.done, 'and at the hall for a run that was ended without it');
  assert.equal(s.campaign.endView({ ...end, chapter: 'c9' }), null, 'a chapter that is not loaded has none');
  assert.ok(views.bus.eye[2] < s.campaign.chapter.level.bounds.minZ && views.done.eye[2] > s.campaign.chapter.level.bounds.minZ);
  // A new try finds it as it stood.
  s.start({ resume: true });
  assert.deepEqual([bus.state.door, bus.state.cabin, s.campaign.snapshot().bus.state], [0, false, 'waiting']);
})));

test('bus door: without the yard the chapter ends in the hall as it did, and the part says there is no bus', () => yard(() => noLead(() => {
  const s = stage({ guns: true, horde: false });
  s.start(); s.open();
  const level = s.campaign.chapter.level;
  assert.equal(s.campaign.snapshot().bus.state, 'none');
  s.campaign.setDoor('gate', level.doors.gate.steps);
  s.put(0, -274, NORTH);
  inside(s);
  s.step();
  pull(s, level.doors.shutterB);
  assert.equal(s.ended.length, 1);
  assert.deepEqual([s.ended[0].done, s.ended[0].view], [true, undefined]);
}), 0));

test('yard: a bot walks it from the hall to the bus, starts it, stands by it until the door opens, gets in and finishes the chapter', () => yard(() => alone(() => {
  const storage = storageStandIn();
  const first = atTheHall({ storage });
  pull(first, first.b);
  first.step();
  const s = stage({ guns: true, horde: false, storage });
  s.start({ resume: true });
  s.campaign.botKind = 'idle';
  let t = 0;
  while (s.ended.length === 0 && t < 60 + C.bus.open) { s.campaign.bot(STEP); s.step(); t += STEP; }
  assert.equal(s.ended.length, 1, `at ${s.player.pos.x.toFixed(1)}, ${s.player.pos.z.toFixed(1)} after ${t.toFixed(0)} s`);
  assert.equal(s.ended[0].view, 'bus');
})));

// ---- the director's rest --------------------------------------------------------------------------------------

test('director: a shelter that has shut ends what runs and rests; a tide is dropped with the reason; the next shutter starts it again', () => {
  const level = compileLevel(LEVEL_YARD);
  const input = (more) => ({ metres: 0, zone: 'oldstreet', survivors: [{ id: 'human', x: 0, z: 0, health: 100, down: false, dead: false }], alive: 0, awake: 0, ammo: 1, spare: true, shutter: false, sealed: false, hold: null, ...more });
  let n = 0;
  const pacing = createPacing(C, () => { n = (n * 16807 + 11) % 2147483647; return (n % 1000) / 1000; });
  pacing.reset({ level, metres: 0 });
  pacing.update(STEP, input({ shutter: true }));
  assert.equal(pacing.resting, false);
  let t = 0;
  let metres = 0;
  while (pacing.state !== 'tide' && t < 300) { metres = Math.min(200, metres + 3 * STEP); pacing.update(STEP, input({ metres })); t += STEP; }
  assert.equal(pacing.state, 'tide', `after ${t.toFixed(0)} s`);
  const orders = pacing.update(STEP, input({ metres: 340, zone: 'shelterB', sealed: true }));
  assert.ok(orders.some((o) => o.kind === 'drop' && o.why === 'tide'));
  assert.equal(pacing.resting, true);
  for (let i = 0; i < 60 * 60; i++) assert.equal(pacing.update(STEP, input({ metres: 340, zone: 'shelterB', sealed: true })).length, 0);
  pacing.update(STEP, input({ metres: 340, zone: 'shelterB', shutter: true }));
  assert.equal(pacing.resting, false);
});

test('director: how far along a run is, is measured to the hall in both forms, and stands at its end in the yard', () => {
  const at = (data, metres) => {
    const level = compileLevel(data);
    const pacing = createPacing(C, () => 0.5);
    pacing.reset({ level, metres });
    return pacing.progress;
  };
  for (const metres of [0, 100, 250]) assert.ok(Math.abs(at(LEVEL_YARD, metres) - at(LEVEL, metres)) < 0.003, `${metres} m`);
  assert.equal(at(LEVEL_YARD, 330), 1);
});
