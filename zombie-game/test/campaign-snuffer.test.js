// The Lamp-Snuffer (src/campaign/special/snuffer.js) with everything that hangs on it: a lamp under
// its hook and after it, whom it runs round, the fuse boxes and the lamps that come on again, the
// dark rule of the hidden places (src/campaign/spawns.js), the Standers whose lamp goes out
// (src/campaign/road.js), what is said and shown of it (src/campaign/squadtalk.js, coach.js, src/hud.js),
// what is heard (sound.js), what the bots make of it (bot/fuse.js, bot/fight.js), and a zone of four
// lamps in a hold. How it is planned, made and lost sight of, as the other two are, is tested in
// test/campaign-specials.test.js. The stage is tools/lib/squad-stage.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CONFIG } from '../src/config.js';
import { mulberry32 } from '../src/mathutil.js';
import { stringTables, t, getLanguage, setLanguage } from '../src/i18n.js';
import { stage, withSquad, storageStandIn, STEP } from '../tools/lib/squad-stage.js';

const { stutter, kindle } = await import('../src/campaign/special/snuffer.js');
const { dipLevel } = await import('../src/campaign/omens.js');
const { createSpawns, turnStander, standerFacing } = await import('../src/campaign/spawns.js');
const { LINES, LINE_KEY, lampLine } = await import('../src/campaign/squadtalk.js');
const { coachKey, boxOnRadar } = await import('../src/hud.js');
const save = await import('../src/campaign/save.js');

const N = CONFIG.campaign.specials.snuffer;
const R = CONFIG.campaign.rules;
const D = CONFIG.campaign.director;

/** Runs `scene` without the Mole and the Gong-Beater, with companions who do not fire unless `armed`. */
function only(scene, { armed = 0 } = {}) {
  const { mole, gong } = CONFIG.campaign.specials;
  const was = [mole.count, gong.count];
  mole.count = 0;
  gong.count = 0;
  try { return armed ? scene() : withSquad({ armed: 0 }, scene); } finally { [mole.count, gong.count] = was; }
}

/**
 * The road with nobody on it but whom the test makes, the first shutter up, the four of them at
 * `at`, and the six lights as the arena would have them. `lamps`: the Lamp-Snuffer's, in the order
 * it goes to them. `sleepers`: the road's Standers stand there too.
 */
function street({ zone = 'road', lamps = [0, 1, 2], at = [0, -30], sleepers = false, ...options } = {}) {
  const s = stage({ horde: false, seed: 4521, ...options });
  s.lights = Array.from({ length: 6 }, () => ({ x: 0, z: 0, intensity: 0 }));
  s.ctx.arena.world.shared.setLamp = (i, x, y, z, color, reach, intensity) => { Object.assign(s.lights[i], { x, y, z, intensity }); };
  s.ctx.zombies.spawn = (type, x, z, mods, how) => (CONFIG.campaign.zombies[type] || (sleepers && how && how.dormant) ? s.spawnOne(type, x, z, mods, how) : null);
  // The page draws the world after every step: only then do the lights of the pool move.
  const { step } = s.campaign;
  s.campaign.step = (dt) => { step.call(s.campaign, dt); s.world.update(dt); };
  s.specials = s.campaign.part('specials');
  s.row = () => s.campaign.snapshot().specials.snuffer;
  s.stand = (x, z) => { s.player.pos.set(x, 0, z); s.mates().forEach((m, i) => m.pos.set(x + (i - 1) * 1.5, 0, z + 2)); s.campaign.chapter.fields.place([s.player, ...s.mates()]); s.run(0.05); };
  /** The plan as the test wants it: this zone, these lamps in this order. (`done`: nobody comes but whom the test makes.) */
  s.plan = (id, lamps, { out = [], done = true } = {}) => s.ctx.zombieBrains.snuffer.enter({ zone: id, lamps, out, done });
  s.begin = (payload = {}) => {
    s.start(payload);
    s.level = s.campaign.chapter.level;
    s.world = s.campaign.chapter.world;
    s.glass = s.world.group.getObjectByName('level:glows');
    s.halos = s.world.group.getObjectByName('level:halos');
  };
  /** How bright a lamp is: its glass, its halo and the pooled light that stands on it. */
  const color = new THREE.Color();
  s.shine = (i) => {
    const head = s.world.lampHeads[i];
    s.glass.getColorAt(head.glow, color);
    const c = s.halos.geometry.attributes.color;
    const k = s.world.glows.slice(0, head.glow + 1).filter((g) => g.halo).length - 1;
    const light = s.lights.filter((l) => Math.hypot(l.x - head.x, l.z - head.z) < 0.1).reduce((a, l) => a + l.intensity, 0);
    return { glass: color.r + color.g + color.b, halo: c.getX(k) + c.getY(k) + c.getZ(k), light, lit: head.lit, flicker: head.flicker };
  };
  /** One is made there, whatever the companions' guns make of it. */
  s.make = (x, z) => { const one = s.specials.make('snuffer', x, z); one.health = 1e6; return one; };
  /** Runs until `is()`; the seconds it took. */
  s.until = (is, max = 30) => { for (let n = 0; n < max / STEP; n++) { if (is()) return n * STEP; s.step(); } return Infinity; };
  s.told = (phase) => s.of('campaign:special:lamp').filter((e) => e.phase === phase);
  s.begin();
  s.campaign.setDoor('shutterA', 1);
  s.events.emit('campaign:door', { id: 'shutterA', kind: 'shutter', open: true });
  s.plan(zone, lamps);
  s.stand(...at);
  return s;
}
const boxOf = (s, zone) => s.level.fuses.find((f) => f.zone === zone);
/** Whether the small lamp of a box burns now. */
const burns = (s, f) => s.world.glows.find((g) => g.id === f.id).lit;

// ---- a lamp under the hook, and out ----------------------------------------------------------------------

test('a strike: 1.5 s under the hook, and the lamp is out: its glass, its halo and the light of the pool on it; the next one burns on', () => only(() => {
  const s = street({ at: [-4, -14] });
  s.run(1);                                         // the lights of the pool stand where they belong
  const before = s.shine(0);
  assert.ok(before.glass > 3 && before.halo > 1 && before.light > 100, `it burns: ${JSON.stringify(before)}`);
  const other = s.shine(1).glass;
  const z = s.make(-6, -8);
  assert.ok(s.until(() => s.told('strike').length === 1) < 4);
  assert.deepEqual([s.told('strike')[0].zone, s.told('strike')[0].lamp], ['road', 0]);
  // Under the hook the lamp jumps between light and dark, with all that hangs on it, and it still burns.
  const steps = [];
  const took = s.until(() => { const now = s.shine(0); steps.push(now); return s.told('out').length === 1; });
  assert.ok(Math.abs(took - N.strike) < 0.05, `${took.toFixed(3)} s`);
  const under = steps.slice(1, -1);
  assert.ok(under.every((k) => k.lit) && under.every((k) => Math.abs(k.glass - before.glass * k.flicker) < before.glass * 0.35 + 0.3));
  assert.ok(Math.min(...under.map((k) => k.light)) < before.light * 0.15 && Math.min(...under.map((k) => k.halo)) < before.halo * 0.2, 'nearly dark in between');
  assert.ok(under[Math.floor(under.length * 0.85)].light > before.light * 0.9, 'and bright once more before the end');
  assert.deepEqual([s.told('out')[0].zone, s.told('out')[0].lamp], ['road', 0]);
  s.run(1.2);                                       // the pool lets go of it
  assert.deepEqual([s.shine(0).lit, s.shine(0).halo, s.shine(0).light], [false, 0, 0]);
  assert.ok(s.shine(0).glass < 0.3);
  assert.equal(s.shine(1).glass, other, 'the lamp it has not been to burns as before');
  assert.deepEqual(s.row().out, [0]);
  assert.equal(z.mind.own.lamp, 1, 'and it is on its way there');
}));

test('a lamp under the hook is no lamp that dips: four times dark with hard edges, one lamp; the dips before a tide are two and smooth, and each leaves the other what is its own', () => only(() => {
  const at = (f) => Array.from({ length: 151 }, (_, i) => f(i / 100));
  const jumps = (list) => list.slice(1).map((v, i) => Math.abs(v - list[i]));
  const darks = (list) => list.filter((v, i) => i > 0 && v < 0.5 && list[i - 1] >= 0.5).length;
  const hook = at((x) => stutter(x, 1.5));
  const dip = at((x) => dipLevel(CONFIG.campaign.sound.dip, (x / 1.5) * D.tide.warning, D.tide.warning));
  assert.equal(hook[0], 1);
  assert.equal(stutter(1.5, 1.5), 0);
  assert.ok(Math.max(...jumps(hook)) >= 0.7 && Math.max(...jumps(dip)) < 0.35, `hook ${Math.max(...jumps(hook))}, dip ${Math.max(...jumps(dip)).toFixed(2)}`);
  assert.ok(darks(hook) >= 4 && darks(dip) <= 2, `${darks(hook)} and ${darks(dip)}`);
  assert.ok(darks(hook) / 1.5 < 3, 'fewer than three times a second');
  assert.ok(kindle(0) > 0 && kindle(0.45) === 1);
  // Both on one lamp: multiplied, and neither ends the other.
  const s = street({ at: [-4, -14] });
  const full = s.shine(0).glass;
  s.world.setLampFlicker(0, 0.5);
  s.world.setLampLevel(0, 0.5);
  assert.ok(s.shine(0).glass < full * 0.6);
  s.world.setLampLevel(0, 1);
  assert.equal(s.world.lampHeads[0].flicker, 0.5);
  s.world.setLampFlicker(0, 1);
  assert.equal(s.shine(0).glass, full);
}));

test('killed at a lamp it leaves that lamp burning as it was; pushed away from one it comes back and begins again', () => only(() => {
  const s = street({ at: [-4, -14] });
  const full = s.shine(0).glass;
  let z = s.make(-7, -8);
  s.until(() => s.told('strike').length === 1);
  s.run(0.8);
  z.pos.set(-4, 0, -8);
  s.run(0.1);
  assert.equal(s.shine(0).glass, full, 'the hook is off it');
  s.until(() => s.told('strike').length === 2);
  s.run(0.8);
  assert.equal(s.told('out').length, 0);
  z.health = 1;
  s.ctx.zombies.damage(z, 50, { source: 'bullet', headshot: false, point: z.pos.clone(), dir: { x: 0, y: 0, z: -1 } });
  s.run(3);
  assert.deepEqual([s.shine(0).lit, s.shine(0).glass, s.told('out').length, s.told('dead').length, s.row().alive], [true, full, 0, 1, false]);
}));

test('at most three lamps, also in a zone of more; then it goes', () => only(() => {
  const s = street({ at: [0, -30] });
  s.level.lamps[3].zone = 'road';                  // a made-up zone of four
  s.plan('road', [0, 1, 2, 3]);
  s.make(-6, -8);
  assert.ok(s.until(() => s.row().alive === false, 90) < 90);
  assert.deepEqual(s.told('out').map((e) => e.lamp), [0, 1, 2]);
  assert.equal(s.shine(3).lit, true);
  // A new try with two of them out already: one more, and it goes.
  s.run(0.1);
  s.plan('road', [0, 1, 2, 3], { out: [0, 1] });
  s.make(-6, -8);
  assert.ok(s.until(() => s.row().alive === false, 90) < 90);
  assert.deepEqual(s.told('out').map((e) => e.lamp), [0, 1, 2, 2]);
  assert.equal(s.shine(3).lit, true);
}));

// ---- it hurts nobody --------------------------------------------------------------------------------------

test('it runs round whoever stands in its way, on either side, and hurts and pushes nobody', () => only(() => {
  for (const wide of [0, 0.4, -0.4]) {
    const s = street({ at: [0, -20], lamps: [1, 2, 0] });
    s.mates().forEach((m, i) => m.pos.set(-8 + i, 0, 0));
    s.ctx.debug.god = false;
    // On the straight line from where it is made to the lamp.
    const from = [-6, -31];
    const to = s.level.lamps[1].stand;
    s.player.pos.set(2, 0, -31 + wide);
    s.run(0.2);
    const stood = [s.player.pos.x, s.player.pos.z];
    s.make(...from);
    let least = Infinity;
    const z = s.specials.alive('snuffer');
    const took = s.until(() => { least = Math.min(least, Math.hypot(z.pos.x - s.player.pos.x, z.pos.z - s.player.pos.z)); return s.told('strike').length === 1; }, 10);
    assert.ok(took < (to.x - from[0]) / z.def.speed + 1.5, `${took.toFixed(2)} s for ${(to.x - from[0]).toFixed(1)} m`);
    assert.ok(least > 0.7 && least < 2, `it passed the player at ${least.toFixed(2)} m`);
    assert.deepEqual([s.player.pos.x, s.player.pos.z], stood, 'who has not moved');
    s.run(4);
    assert.deepEqual([s.player.health, s.of('player:hurt').length, s.of('campaign:squad:hurt').length], [100, 0, 0]);
  }
}));

// ---- the fuse box -----------------------------------------------------------------------------------------

test('the fuse box: nothing to anybody while the lamps burn; with one out it is in reach, its small lamp blinks, and it is where the row says', () => only(() => {
  const s = street();
  const f = boxOf(s, 'road');
  s.put(f.stand.x, f.stand.z);
  s.run(1);
  assert.equal(s.campaign.snapshot().use.id, null);
  assert.equal(s.row().box, null);
  const steady = [];
  s.run(2, () => steady.push(burns(s, f)));
  assert.ok(steady.every(Boolean), 'its small lamp burns');
  s.plan('road', [0, 1, 2], { out: [2] });
  s.put(f.stand.x + 4, f.stand.z);
  const blinks = [];
  s.run(3, () => blinks.push(burns(s, f)));
  assert.equal(blinks.filter((on, i) => i > 0 && on && !blinks[i - 1]).length, 3, 'it blinks once a second');
  assert.deepEqual(s.row().box, { id: f.id, x: f.x, z: f.z, zone: 'road', out: 1 });
  assert.equal(s.campaign.snapshot().use.id, null, 'four metres off it is not in reach');
  s.put(f.stand.x, f.stand.z);
  s.run(0.1);
  const use = s.campaign.snapshot().use;
  assert.deepEqual([use.id, use.kind, use.verb, use.time, use.still, use.blocked], [f.id, 'fuse', 'campaign.use.fuse', R.fuseTime, true, null]);
  assert.equal(R.fuseTime, 4);
  // The boxes of the other zones are no use to anybody.
  const other = boxOf(s, 'oldstreet');
  s.put(other.stand.x, other.stand.z);
  s.run(0.2);
  assert.equal(s.campaign.snapshot().use.id, null);
}));

test('the fuse box works in four seconds, by standing still or with USE; then the lamps come on one after another, the nearest first', () => only(() => {
  for (const how of ['still', 'use']) {
    const s = street();
    const f = boxOf(s, 'road');
    s.plan('road', [0, 1, 2], { out: [0, 1, 2] });
    s.put(f.stand.x, f.stand.z);
    s.st.use = how === 'use';
    const took = s.until(() => s.told('lit').length > 0, 10);
    // Standing still has to be noticed first.
    assert.ok(took >= R.fuseTime - 0.05 && took < R.fuseTime + (how === 'use' ? 0.2 : 1.2), `${how}: ${took.toFixed(2)} s`);
    assert.equal(s.row().box, null, 'nobody is sent there any more');
    s.st.use = false;
    s.run(3 * N.relight + 1);
    const lit = s.told('lit');
    assert.equal(lit.length, 3);
    const far = lit.map((e) => Math.hypot(s.level.lamps[e.lamp].x - f.x, s.level.lamps[e.lamp].z - f.z));
    assert.deepEqual(far, far.slice().sort((a, b) => a - b), 'from the box outward');
    assert.deepEqual(lit.map((e) => [e.zone, e.x, e.z]), lit.map((e) => ['road', s.level.lamps[e.lamp].x, s.level.lamps[e.lamp].z]));
    for (const i of [0, 1, 2]) assert.deepEqual([s.shine(i).lit, s.shine(i).flicker], [true, 1]);
    assert.deepEqual(s.row().out, []);
    assert.equal(s.campaign.snapshot().use.id, null, 'and the box is a box again');
    assert.equal(burns(s, f), true);
  }
}));

test('one lamp after another: `relight` seconds lie between them', () => only(() => {
  const s = street();
  const f = boxOf(s, 'road');
  s.plan('road', [0, 1, 2], { out: [0, 1, 2] });
  s.put(f.stand.x, f.stand.z);
  const at = [];
  let clock = 0;
  s.run(8, () => { clock += STEP; while (at.length < s.told('lit').length) at.push(clock); });
  assert.equal(at.length, 3);
  for (let i = 1; i < 3; i++) assert.ok(Math.abs(at[i] - at[i - 1] - N.relight) < 0.03, `${at.map((v) => v.toFixed(2))}`);
}));

test('the companions do not work the box: one stands at it for ten seconds and the lamps stay out', () => only(() => {
  const s = street({ at: [0, -20] });
  const f = boxOf(s, 'road');
  s.plan('road', [0, 1, 2], { out: [0, 1] });
  s.run(10, () => s.mates()[0].pos.set(f.stand.x, 0, f.stand.z));
  assert.equal(s.told('lit').length, 0);
  assert.deepEqual(s.row().out, [0, 1]);
}));

test('while it lives the box can be worked all the same, and it puts out again what it has not been to', () => only(() => {
  const s = street({ at: [-9, -34], lamps: [0, 1, 2] });
  s.make(-6, -8);
  const f = boxOf(s, 'road');
  s.until(() => s.told('out').length === 1);
  s.put(f.stand.x, f.stand.z);
  s.st.use = true;
  s.until(() => s.told('lit').length > 0, 12);
  s.st.use = false;
  s.until(() => s.row().alive === false, 60);
  s.run(3);
  assert.equal(new Set(s.told('out').map((e) => e.lamp)).size, 3, 'each lamp it goes to once');
  assert.equal(s.told('out').length, 3);
  assert.equal(s.shine(0).lit, true);
}));

// ---- the dark ---------------------------------------------------------------------------------------------

test('the dark rule: with two lamps of a zone out hidden places there count from 9 m, elsewhere and with one out from 14 m; it is over when the zone is lit again', () => only(() => {
  const s = street({ at: [0, -20] });
  const dark = (x, z) => s.specials.dark(x, z);
  assert.equal(N.dark, 2);
  assert.deepEqual([D.spawn.darkBandMin, D.spawn.band[0]], [9, 14]);
  s.plan('road', [0, 1, 2], { out: [1] });
  assert.equal(dark(0, -30), false);
  s.plan('road', [0, 1, 2], { out: [1, 2] });
  assert.deepEqual([dark(0, -30), dark(0, -90), dark(0, -200)], [true, false, false]);
  const f = boxOf(s, 'road');
  s.put(f.stand.x, f.stand.z);
  s.run(7);
  assert.equal(s.told('lit').length, 2);
  assert.equal(dark(0, -30), false, 'lit again');
}));

test('the dark rule in the picker: places from 9 m only where it is dark, never in anybody\'s view, and the numbers drawn are the same', () => only(() => {
  const s = street();
  s.campaign.setDoor('gate', s.level.doors.gate.steps);
  s.stand(0, -250);
  const { level } = s;
  const { fields } = s.campaign.chapter;
  const { survivors } = s.campaign.part('road');
  const draw = (dark) => {
    let drawn = 0;
    const rng = mulberry32(4522);
    const spawns = createSpawns(level, fields, D, () => { drawn += 1; return rng(); }, { sight: s.campaign.part('road').sight, dark });
    const found = [];
    for (let n = 0; n < 1500; n++) for (const side of ['ahead', 'behind']) {
      const p = spawns.pickHidden(side, D.spawn.band, survivors);
      if (p) found.push({ x: p.x, z: p.z, d: spawns.nearest(p.x, p.z, survivors), zone: level.zoneAt(p.x, p.z).id, seen: spawns.seen(p.x, p.z, survivors) });
    }
    return { drawn, found };
  };
  const lit = draw(() => false);
  assert.ok(lit.found.length > 20 && lit.found.every((p) => p.d >= D.spawn.band[0] - 1e-6));
  const black = draw((x, z) => level.zoneAt(x, z).id === 'forecourt');
  const near = black.found.filter((p) => p.d < D.spawn.band[0]);
  assert.ok(near.length > 0, 'the dark is used');
  assert.ok(near.every((p) => p.zone === 'forecourt' && p.d >= D.spawn.darkBandMin - 1e-6), `${Math.min(...near.map((p) => p.d))}`);
  assert.ok(black.found.every((p) => !p.seen), 'and nobody is made in view');
  assert.ok(black.found.length > lit.found.length);
  const none = draw(undefined);
  assert.deepEqual([none.found, none.drawn], [lit.found, lit.drawn]);
}));

test('a Stander whose lamp goes out turns to the nearest that burns, slowly, and back when it is lit again; asleep it stays', () => only(() => {
  // By itself: never more than its turn, and the short way round.
  const facing = (yaw) => ({ dirX: -Math.sin(yaw), dirZ: -Math.cos(yaw) });
  const one = facing(3);
  let { yaw, there } = turnStander(one, -3, 0.1);
  assert.ok(Math.abs(yaw - 3.1) < 1e-9 && !there, `${yaw}`);
  assert.ok(Math.abs(one.dirX + Math.sin(yaw)) < 1e-9 && Math.abs(one.dirZ + Math.cos(yaw)) < 1e-9, 'its look goes with it');
  ({ yaw, there } = turnStander(facing(1), 1.05, 0.1));
  assert.deepEqual([yaw, there], [1.05, true]);
  const s = street({ at: [0, 2], sleepers: true });
  s.run(1);
  const list = s.campaign.part('road').sleepers;
  assert.ok(list.length > 0, 'some stand on the first metres');
  const lit = (i) => s.world.lampHeads[i].lit;
  const at = (r) => standerFacing(s.level, r.x, r.z, lit).yaw;
  const angle = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
  const mine = list.filter((r) => r.z > -75 && r.z < 0);
  assert.ok(mine.length > 0);
  const first = new Map(mine.map((r) => [r, r.zombie.yaw]));
  const events = (phase, lamp) => s.events.emit('campaign:special:lamp', { phase, zone: 'road', lamp });
  for (const i of [0, 1, 2]) { s.world.setLamp(i, false); events('out', i); }
  const turning = mine.filter((r) => angle(at(r), first.get(r)) > 0.4);
  assert.ok(turning.length > 0, 'the nearest lamp that burns lies another way for some');
  s.run(0.5);
  for (const r of turning) if (list.includes(r)) assert.ok(angle(r.zombie.yaw, first.get(r)) <= N.turn * 0.5 + 0.05, 'slowly');
  s.run(4);
  for (const r of turning) if (list.includes(r)) assert.ok(angle(r.zombie.yaw, at(r)) < 0.02 && r.zombie.dormant, 'it looks there, asleep');
  for (const i of [0, 1, 2]) { s.world.setLamp(i, true); events('lit', i); }
  s.run(4.5);
  for (const r of turning) if (list.includes(r)) assert.ok(angle(r.zombie.yaw, first.get(r)) < 0.02, 'and back');
}));

// ---- a hold that asks for one ----------------------------------------------------------------------------

test('a hold with a zone of four lamps: asked for, it comes at once by an entry of that zone, puts out all of them, and the box of that zone lights them again', () => only(() => {
  const s = street({ at: [2, -238], zone: 'forecourt', lamps: [10, 11], guns: false });
  // A made-up yard: the zone behind the gate, with two lamps more.
  for (const [i, x, z] of [[8, -10, -252], [9, 10, -252]]) Object.assign(s.level.lamps[i], { zone: 'forecourt', x, z, stand: { x, z: z + 0.95 } });
  s.campaign.setDoor('gate', s.level.doors.gate.steps);
  s.plan('road', [0, 1, 2], { out: [1], done: true });
  assert.equal(s.specials.call('snuffer', 'shelterA'), false, 'a zone without a lamp has no use for one');
  assert.equal(s.specials.call('mole', 'forecourt'), false, 'and nobody else is asked');
  assert.equal(s.specials.call('snuffer', 'forecourt'), true);
  const took = s.until(() => s.row().alive, 10);
  assert.ok(took < 3, `${took.toFixed(1)} s`);
  assert.ok(s.level.spots.entry.some((e) => e.zone === 'forecourt' && Math.hypot(e.x - s.row().x, e.z - s.row().z) < 2.5), `made at ${s.row().x}, ${s.row().z}`);
  s.specials.alive('snuffer').health = 1e6;
  assert.equal(s.row().zone, 'forecourt');
  assert.equal(s.row().lamps.length, 4);
  assert.ok(s.until(() => s.row().alive === false, 90) < 90);
  const out = s.told('out').map((e) => e.lamp);
  assert.equal(out.length, 4, 'the road\'s three are the road\'s');
  assert.equal(new Set(out).size, 4);
  assert.ok(out.every((i) => [8, 9, 10, 11].includes(i)));
  assert.ok(s.specials.dark(0, -255) && !s.specials.dark(0, -30), 'that zone is dark');
  s.run(0.1);
  assert.equal(s.row().done, true, 'and nobody comes a second time');
  const f = boxOf(s, 'forecourt');
  s.put(f.stand.x, f.stand.z);
  s.run(8);
  assert.deepEqual(s.told('lit').map((e) => e.lamp).sort(), out.slice().sort());
  assert.deepEqual(s.row().out, [1], 'the lamp of the other zone stays out: its box is another');
}));

test('a hold that asks while the chapter\'s own one is alive gets it when that one is gone', () => only(() => {
  const s = street({ at: [0, -62] });               // (an entry of the next zone is near enough from here)
  const z = s.make(-6, -56);
  assert.equal(s.specials.call('snuffer', 'oldstreet'), true);
  s.run(0.5);
  assert.equal(s.row().zone, 'road');
  s.ctx.zombies.damage(z, 1e7, { source: 'bullet', headshot: false, point: z.pos.clone(), dir: { x: 0, y: 0, z: -1 } });
  s.run(6);
  assert.equal(s.row().zone, 'oldstreet');
  assert.equal(s.row().alive, true);
}));

// ---- nothing of it stays behind ---------------------------------------------------------------------------

test('a lost try, a run left and the pause leave no lamp out or flickering and no box blinking; a checkpoint keeps what is out and puts it out again', () => only(() => {
  const storage = storageStandIn();
  const s = street({ at: [-4, -14], guns: true, storage });
  const lights = () => s.level.lamps.map((l, i) => (l.dead ? 'dead' : `${s.world.lampHeads[i].lit} ${s.world.lampHeads[i].flicker}`));
  const whole = lights();
  s.make(-7, -8);
  s.until(() => s.told('out').length === 1);
  s.until(() => s.told('strike').length === 2);
  s.run(0.7);
  assert.notDeepEqual(lights(), whole);
  // The page stands still: nothing steps, nothing changes.
  const held = lights();
  assert.deepEqual(lights(), held);
  // Another try of the same page from the start.
  s.begin();
  assert.deepEqual(lights(), whole, 'begun again');
  assert.deepEqual([s.row().out, s.row().box, s.row().alive], [[], null, false]);
  // Out at a checkpoint, and on from there: out again.
  s.campaign.setDoor('shutterA', 1);
  s.plan('road', [2, 0, 1], { out: [2, 0], done: false });
  s.run(0.1);
  s.campaign.part('checkpoint').write('market');
  assert.deepEqual(save.readCheckpoint().specials.snuffer, { zone: 'road', lamps: [2, 0, 1], out: [2, 0], done: false });
  s.start({ resume: true });
  assert.deepEqual(s.row().out, [2, 0]);
  assert.deepEqual([0, 1, 2].map((i) => s.shine(i).lit), [false, true, false]);
  assert.ok(s.row().box && s.row().box.id === boxOf(s, 'road').id);
  // Left: the next chapter that is played in this world finds it as it was built.
  s.campaign.leave();
  assert.deepEqual(lights(), whole, 'left');
  assert.ok(s.level.fuses.every((f) => !burns(s, f)));
}));

// ---- what is said, shown and heard -------------------------------------------------------------------------

test('the line: the first lamp of a zone that goes out is called with where its box is from where the player looks then; the ones after it are not', () => only(() => {
  const eye = { x: 0, z: 0, yaw: 0 };              // looking along -z
  assert.deepEqual([[0, -10], [0, 10], [-10, 0], [10, 0]].map(([x, z]) => lampLine(eye, x, z)), ['lampAhead', 'lampBehind', 'lampLeft', 'lampRight']);
  assert.deepEqual([[0, -10], [-10, 0]].map(([x, z]) => lampLine({ ...eye, yaw: Math.PI / 2 }, x, z)), ['lampRight', 'lampAhead'], 'turned to the left');
  for (const [yaw, side] of [[Math.PI / 2, 'lampAhead'], [-Math.PI / 2, 'lampBehind']]) {
    const s = street({ at: [-2, -35.5] });
    s.player.yaw = yaw;                             // the box stands in the west
    s.make(-6, -8);
    s.until(() => s.told('out').length === 1);
    assert.deepEqual(s.of('campaign:squad:say').filter((e) => /lamp/.test(e.key)), []);
    s.run(4.5);
    s.until(() => s.row().alive === false, 60);
    s.run(6);
    assert.equal(s.told('out').length, 3);
    assert.deepEqual(s.of('campaign:squad:say').filter((e) => /lamp/.test(e.key)), [{ who: 'hui', key: LINE_KEY + side, about: null }]);
    // Long after, when the line might be said again: the second lamp of a zone with one out already is not called.
    s.run(31);
    s.plan('road', [0, 1, 2], { out: [0] });
    s.make(-6, -8);
    s.until(() => s.told('out').length === 4);
    s.run(6);
    assert.equal(s.of('campaign:squad:say').filter((e) => /lamp/.test(e.key)).length, 1);
  }
  // Far off it is nobody's trouble.
  const far = street({ at: [0, -100] });
  far.make(-6, -8);
  far.until(() => far.told('out').length === 1);
  far.run(8);
  assert.deepEqual(far.of('campaign:squad:say').filter((e) => /lamp/.test(e.key)), []);
}));

test('the radar has the box that is wanted, near enough to go there; and none in a run without the three', () => only(() => {
  const s = street();
  const f = boxOf(s, 'road');
  assert.equal(boxOnRadar(s.row(), f.x, f.z, N.tell), null, 'all lamps burn');
  s.plan('road', [0, 1, 2], { out: [0] });
  assert.equal(boxOnRadar(s.row(), f.x + N.tell - 1, f.z, N.tell).id, f.id);
  assert.equal(boxOnRadar(s.row(), f.x + N.tell + 1, f.z, N.tell), null);
  assert.equal(boxOnRadar(null, 0, 0, N.tell), null);
}));

test('the words: the prompt, the first-time line and the companions\' four wordings are in both languages, short enough for their places', () => {
  const tables = stringTables();
  const was = getLanguage();
  try {
    for (const lang of ['zh', 'en']) {
      setLanguage(lang);
      for (const key of ['campaign.use.fuse', coachKey('lamps', false, true)]) assert.ok(tables[lang][key].length > 0, `${lang} ${key}`);
      assert.equal(coachKey('lamps', false, true), coachKey('lamps', true, true), 'no key and no button in it: one sentence for both hands');
      assert.ok(tables[lang]['campaign.coach.lamps'].length <= (lang === 'zh' ? 40 : 92), `${lang}: ${tables[lang]['campaign.coach.lamps'].length}`);
      const lines = Object.keys(LINES).filter((name) => name.startsWith('lamp')).map((name) => t(LINE_KEY + name, { who: 'X' }));
      assert.equal(new Set(lines).size, 4);
    }
  } finally { setLanguage(was); }
});

test('the first-time line: said once when it is at a lamp near the player, not when that is far away; and it is over when there is nothing to do any more', () => only(() => {
  const s = street({ at: [-4, -14] });
  const z = s.make(-6, -8);
  s.until(() => s.told('strike').length === 1);
  s.run(1);
  s.until(() => s.of('campaign:coach').some((e) => e.id === 'lamps'), 12);
  assert.equal(s.of('campaign:coach').filter((e) => e.id === 'lamps').length, 1);
  assert.ok(z);
  s.run(40);
  assert.equal(s.of('campaign:coach').filter((e) => e.id === 'lamps').length, 1, 'once');
  const far = street({ at: [0, -100] });
  far.make(-6, -8);
  far.run(20);
  assert.equal(far.of('campaign:coach').filter((e) => e.id === 'lamps').length, 0);
}));

test('it is heard from where it is: the hook on a lamp as long as it is there, the lamp that breaks, the box while it is worked, and every lamp that comes on', () => only(() => {
  const s = street({ at: [-4, -14] });
  s.campaign.leave();
  const heard = [];
  let next = 1;
  const road = {
    stats: {}, open() {}, close() {}, bed: () => true, holdHeart() {}, follow() {}, count: () => 0,
    cue(id, params, pos) { const one = { id, seconds: params && params.seconds, pos: pos && { ...pos }, n: next++, stopped: null }; heard.push(one); return one; },
    stop(one) { one.stopped = s.campaign.snapshot().time; },
  };
  s.ctx.audio = { road };
  s.begin();
  s.campaign.setDoor('shutterA', 1);
  s.plan('road', [0, 1, 2]);
  s.stand(-4, -14);
  const of = (id) => heard.filter((h) => h.id === id);
  const at = (one, i) => { const l = s.level.lamps[i]; assert.deepEqual([one.pos.x, one.pos.z], [l.x, l.z]); };
  s.make(-6, -8);
  s.until(() => s.told('strike').length === 1);
  s.run(0.1);
  assert.deepEqual([of('lampHook').length, of('lampHook')[0].seconds], [1, N.strike]);
  at(of('lampHook')[0], 0);
  s.until(() => s.told('out').length === 1);
  assert.equal(of('lampOut').length, 1);
  at(of('lampOut')[0], 0);
  // Shot down under the second lamp: the hook is silent at once, and no lamp breaks.
  s.until(() => s.told('strike').length === 2);
  s.run(0.5);
  const z = s.specials.alive('snuffer');
  s.ctx.zombies.damage(z, 1e7, { source: 'bullet', headshot: false, point: z.pos.clone(), dir: { x: 0, y: 0, z: -1 } });
  s.run(0.1);
  assert.notEqual(of('lampHook')[1].stopped, null);
  s.run(2);
  assert.equal(of('lampOut').length, 1);
  // The box: as long as it is worked, and what comes after it.
  const f = boxOf(s, 'road');
  s.put(f.stand.x, f.stand.z);
  s.st.use = true;
  s.until(() => of('fuseWork').length === 1, 3);
  assert.deepEqual([of('fuseWork')[0].seconds, of('fuseWork')[0].pos.x, of('fuseWork')[0].pos.z], [R.fuseTime, f.x, f.z]);
  s.run(1);
  s.st.use = false;
  s.put(f.stand.x + 5, f.stand.z);
  s.run(0.5);
  assert.notEqual(of('fuseWork')[0].stopped, null, 'left: silent');
  assert.equal(of('fuseOn').length, 0);
  s.put(f.stand.x, f.stand.z);
  s.run(7);
  assert.deepEqual([of('fuseOn').length, of('lampLit').length], [1, 1]);
  at(of('lampLit')[0], 0);
}));

test('the companions shoot at it before the crowd of walkers and after who has a survivor down', async () => {
  const { ruleOf } = await import('../src/campaign/squadguns.js');
  const S = CONFIG.campaign.squad;
  const me = { x: 0, z: 0, reach: 30 };
  const human = { x: 0, z: 0, yaw: Math.PI, alive: true, down: false, reloading: false };
  const it = { x: 0, z: -12, speed: 6.5, spits: false, snuffs: true };
  assert.equal(ruleOf(S, me, human, it), 3);
  assert.notEqual(ruleOf(S, me, human, { ...it, snuffs: false }), 3);
});

test('in play: with a walker nearer than it, the companions\' first rounds are at it', () => only(() => {
  const s = street({ at: [0, -30] });
  s.plan('road', [0, 1, 2]);
  const walker = s.spawnOne('walker', 1, -37);
  walker.health = 1e6;
  const one = s.make(-1, -40);
  s.run(3);
  const at = s.of('campaign:squad:fire').map((e) => e.target);
  assert.ok(at.length > 5, `${at.length} rounds`);
  assert.deepEqual([...new Set(at.slice(0, 5))], [one.id]);
}, { armed: 1 }));

// ---- the bots --------------------------------------------------------------------------------------------

test('the bots that fight go to the box once nothing presses, and light the zone; not at once, not with it still about, not from far off; the one that only walks never', () => only(() => {
  const play = ({ kind = 'shooter', reaction = 0, at = [0, 0], alive = false, seconds = 25 }) => {
    const bot = CONFIG.campaign.bot;
    const was = bot.reaction;
    bot.reaction = reaction;
    try {
      const s = street({ at, guns: true });
      s.ctx.campaign = s.campaign;
      s.campaign.botKind = kind;
      s.plan('road', [0, 1, 2], { out: [0, 1] });
      if (alive) s.ctx.zombieBrains.snuffer.think = () => {};
      if (alive) s.make(...alive);
      let went = null;
      const from = s.campaign.snapshot().time;
      for (let i = 0; i < seconds / STEP; i++) {
        s.campaign.bot(STEP);
        s.step();
        if (went === null && s.campaign.botStats.habit === 'fuse') went = s.campaign.snapshot().time - from;
      }
      return { lit: s.told('lit').length, went };
    } finally { bot.reaction = was; }
  };
  const quick = play({});
  assert.equal(quick.lit, 2, 'the zone is lit again');
  const slow = play({ reaction: 1 });
  assert.equal(slow.lit, 2);
  assert.ok(slow.went > quick.went + 4, `${slow.went} and ${quick.went}: the newcomer goes later`);
  assert.notEqual(play({ at: [0, -28], seconds: 4 }).went, null);
  assert.equal(play({ at: [0, -28], seconds: 4, alive: [2, -46] }).went, null, 'it is in sight still, sixteen metres off');
  assert.equal(play({ at: [0, -75] }).went, null, 'too far to turn back for');
  assert.equal(play({ kind: 'idle' }).went, null);
}));
