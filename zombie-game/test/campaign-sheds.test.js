// The greenhouses whose lamps still burn, and who stands in them, in Node (src/campaign/shedlook.js; the tunnels
// themselves in countryside.js, the sounds in filmsound.js). What it pins: whoever comes out of the first maize sees
// a lit one before them; everybody in them looks to where the sheet is while it plays, stirs when it is about to
// fail, turns to the player in the dark, each in their own time, and two or three lay their hands on the film; what goes through
// the film leaves a hole, whoever is hit sinks and is told of once, a blast tears it; nobody of it is one of the horde,
// nothing of it asks the run for a random number, and with the chapter it is gone.
// Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { NORTH, STEP, stage, withSquad } from '../tools/lib/squad-stage.js';

const { LEVEL } = await import('../src/campaign/levels/c2-willow.js');
const { LEVEL: TOWN } = await import('../src/campaign/levels/c1-oldstreet.js');
const { compileLevel } = await import('../src/campaign/level.js');
const { createEvents } = await import('../src/events.js');
const { ARCH, LIT, createShedLook, drawChart, meetFilm, shedsOf } = await import('../src/campaign/shedlook.js');

const level = compileLevel(LEVEL);
const PLAY = { film: 'play' };
const TELL = { film: 'tell' };
const DARK = { film: 'dark' };
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/** The lit tunnels alone, with somebody before them: no run, no page. */
function look({ at = [8.5, -68], calm = false, pins = true } = {}) {
  const events = createEvents();
  const heard = [];
  events.on('campaign:film', (e) => heard.push(e));
  const pos = new THREE.Vector3(at[0], 1.6, at[1]);
  const ctx = { events, camera: { position: pos }, player: { pos } };
  const made = { shedA: { level: 0, lit: false }, shedB: { level: 0, lit: false } };
  const sheds = createShedLook(ctx, { level, world: { pin: (id) => (pins ? made[id] : null) } }, { calm });
  const cues = [];
  sheds.onCue = (id, params, where) => cues.push({ id, ...params, ...where });
  sheds.begin();
  sheds.step(0, PLAY);
  return {
    sheds, events, heard, cues, pos, lights: Object.values(made), people: () => sheds.snapshot().people,
    run(seconds, film) { for (let i = 0; i < Math.round(seconds / STEP); i++) sheds.step(STEP, film); },
    /** A round from where the player stands to a place. */
    shoot(x, y, z, kind = 'world', source) { events.emit('weapon:trace', { from: pos.clone(), to: new THREE.Vector3(x, y, z), kind, normal: null, weaponId: 'pistol', ...(source ? { source, who: 'hui' } : {}) }); },
  };
}
/** Toward where somebody looks, in the world: their turn is told from the way out of the film. */
function gaze(p, sheds = shedsOf(level)) {
  const face = sheds[p.shed].faces.find((f) => f.name === p.face);
  const [c, s] = [Math.cos(p.turn), Math.sin(p.turn)];
  return [face.n[0] * c + face.r[0] * s, face.n[1] * c + face.r[1] * s];
}
const sides = (p) => p.face === 'east' || p.face === 'west';
/** The point of a tunnel's film at a place on it. */
const spot = (sheds, p, up) => { const f = sheds[p.shed].faces.find((q) => q.name === p.face); return [f.at[0] + f.r[0] * p.along, up, f.at[1] + f.r[1] * p.along]; };
/** Where a round ends that is aimed from `eye` at somebody on a long side, as high as their chest: in the tunnel's straight side, a hand's breadth before the film. */
function chest(sheds, p, eye) {
  const [x, y, z] = spot(sheds, p, 1.2);
  const to = p.face === 'east' ? 1 : -1;
  const film = x - to * 0.096;
  const k = (x - eye.x) / (film - eye.x);
  return [x, eye.y + (y - eye.y) * k, eye.z + (z - eye.z) * k];
}

test('five of the twelve burn, and whoever steps out of the first maize has one before them, whichever way they came', () => {
  const all = LEVEL.solids.filter((s) => s.look === 'shed' || s.look === LIT);
  assert.equal(all.length, 12);
  const sheds = shedsOf(level);
  assert.equal(sheds.length, 5);
  // The last row of the first maize: between its pieces one comes out.
  const row = LEVEL.solids.filter((s) => s.look === 'crop' && s.r[1] === -57).map((s) => [s.r[0], s.r[2]]).sort((a, b) => a[0] - b[0]);
  const gaps = [];
  let x = LEVEL.bounds.minX;
  for (const [a, b] of [...row, [LEVEL.bounds.maxX, 0]]) { if (a > x + 1) gaps.push([x, a]); x = Math.max(x, b); }
  assert.ok(gaps.length >= 2);
  for (const [a, b] of gaps) {
    const ends = sheds.map((s) => s.faces.find((f) => f.name === 'south')).filter((f) => f.at[1] > -64 && f.at[0] + f.half > a - 1 && f.at[0] - f.half < b + 1);
    assert.equal(ends.length, 1, `out of the maize at ${a}..${b} one lit end is seen`);
  }
  // And the shortest way goes along the film of some of them.
  const lanes = (s) => s.faces.filter((f) => f.bend).map((f) => f.at[0]);
  assert.ok(sheds.filter((s) => lanes(s).some((side) => Math.abs(side - 8.5) < 2 || Math.abs(side - 14.5) < 2)).length >= 3);
});

test('while it plays everybody in them looks to the sheet: along a side they are seen from the side, looking north, and at an end too one sees a chin and no back', () => {
  const { people, sheds } = look();
  assert.ok(people().length >= 40, `${people().length} stand in them`);
  assert.equal(sheds.shades, people().length);
  for (const p of people()) {
    const [, z] = gaze(p);
    if (sides(p)) assert.ok(z < -0.93, `${p.face} ${p.turn}`);
    assert.ok(Math.abs(Math.abs(p.turn) - Math.PI / 2) < 0.4, 'nobody shows a back or a face: one could not tell one from the other');
  }
  // All who stand at one end look the same way.
  for (const shed of [0, 1, 2, 3, 4]) for (const face of ['south', 'north']) assert.equal(new Set(people().filter((p) => p.shed === shed && p.face === face).map((p) => Math.sign(p.turn))).size, 1);
  // They sway, the film does not: its light is the same in every second, and there is no clock in it.
  const skin = sheds.group.getObjectByName('sheds:film');
  assert.deepEqual(Object.keys(skin.material.uniforms).filter((k) => !/^fog/.test(k)), ['uPicture']);
});

test('an outline seen from the side has a chin before it and one seen from the front has none: that is how one tells where somebody looks', () => {
  const { data, width } = drawChart();
  const [W, H] = [64, 128];
  const inside = (who, pose, i, j) => data[(who * H + j) * width + pose * W + i] < 128;
  /** How far somebody reaches to the left and to the right of their feet, in points, over a stretch of their height. */
  const reach = (who, pose, from, to) => {
    let [l, r] = [0, 0];
    for (let j = Math.round(from / 1.98 * H); j < to / 1.98 * H; j++) for (let i = 0; i < W; i++) if (inside(who, pose, i, j)) { l = Math.max(l, 32 - i); r = Math.max(r, i - 31); }
    return [l, r];
  };
  /** How much of a head is not the same on the other side of its middle, as a share. */
  const askew = (who, pose) => {
    const from = Math.round(1.53 / 1.98 * H);
    let [l, r, all, odd] = [W, 0, 0, 0];
    for (let j = from; j < H; j++) for (let i = 0; i < W; i++) if (inside(who, pose, i, j)) { l = Math.min(l, i); r = Math.max(r, i); }
    for (let j = from; j < H; j++) for (let i = l; i <= r; i++) { const a = inside(who, pose, i, j); if (a) all += 1; if (a && !inside(who, pose, l + r - i, j)) odd += 1; }
    return odd / all;
  };
  for (let who = 0; who < 5; who++) {
    assert.ok(askew(who, 0) < 0.06, `who ${who} face on: ${askew(who, 0)}`);
    for (const pose of [3, 5]) assert.ok(askew(who, pose) > 0.08, `who ${who} from the side: ${askew(who, pose)}`);
    // Their hands hang before them, and their feet point there.
    for (const [low, high] of [[0.72, 0.84], [0, 0.07]]) { const [back, ahead] = reach(who, 3, low, high); assert.ok(ahead > back, `who ${who}: ${back} ${ahead}`); }
    // And whoever lays their hands on the film has them beside their head.
    const [hl, hr] = reach(who, 6, 1.35, 1.45);
    assert.ok(hl > 14 && hr > 14, `who ${who} with hands: ${hl} ${hr}`);
  }
});

test('the tell stirs them and turns nobody; in the dark each turns to the player in their own time; light turns them back', () => {
  const t = look();
  const before = t.people();
  t.run(1.5, TELL);
  const stirred = t.people().filter((p, i) => Math.abs(p.turn - before[i].turn) > 0.05);
  assert.ok(stirred.length > before.length / 2, `${stirred.length} of ${before.length} stir`);
  assert.ok(t.people().every((p, i) => Math.abs(wrap(p.turn - before[i].turn)) < 0.5));
  // Near the player, who stands between two of the tunnels: how long until each has turned.
  const near = (p) => Math.hypot(p.x - t.pos.x, p.z - t.pos.z) < 14;
  const at = (p) => { const [x, z] = gaze(p); const d = Math.hypot(t.pos.x - p.x, t.pos.z - p.z); return (x * (t.pos.x - p.x) + z * (t.pos.z - p.z)) / d; };
  const when = new Map();
  const starts = new Map();
  const then = t.people();
  for (let i = 0; i < 8 / STEP; i++) { t.sheds.step(STEP, DARK); t.people().forEach((p, n) => { if (!starts.has(n) && Math.abs(wrap(p.turn - then[n].turn)) > 0.05) starts.set(n, i * STEP); if (!when.has(n) && (at(p) > 0.95 || p.lays)) when.set(n, i * STEP); }); }
  const turned = t.people().map((p, n) => [p, n]).filter(([p]) => near(p));
  assert.ok(turned.length > 6);
  for (const [p, n] of turned) assert.ok(when.has(n) && (at(p) > 0.9 || p.lays || p.hands > 0), `${p.face} ${p.along.toFixed(1)}`);
  const times = turned.map(([, n]) => when.get(n)).sort((a, b) => a - b);
  assert.ok(times[times.length - 1] - times[0] > 1, `from ${times[0]} to ${times[times.length - 1]} s`);
  const first = turned.map(([, n]) => starts.get(n)).sort((a, b) => a - b);
  assert.ok(first[first.length - 1] - first[0] > 1, `they begin from ${first[0]} to ${first[first.length - 1]} s`);
  assert.ok(turned.every(([p]) => p.close === 1 || Math.hypot(p.x - t.pos.x, p.z - t.pos.z) > 13), 'and they came up to the film');
  // The player walks on to the other end of the lane: they follow.
  t.pos.z = -75.5;
  t.run(4, DARK);
  for (const p of t.people()) if (near(p) && !p.lays && !p.hands) assert.ok(at(p) > 0.9, `${p.face} ${p.along}`);
  t.run(7, PLAY);
  t.people().forEach((p, i) => assert.ok(Math.abs(wrap(p.turn - before[i].turn)) < 0.02 && p.close === 0 && p.hands === 0));
});

test('two or three lay their hands on the film, near the player and face on, and are heard; with the light the hands are gone', () => {
  const t = look({ at: [14.5, -85] });
  t.run(9, DARK);
  const hands = t.people().filter((p) => p.hands > 0);
  assert.ok(hands.length >= 2 && hands.length <= 3, `${hands.length}`);
  for (const p of hands) { assert.ok(Math.hypot(p.x - t.pos.x, p.z - t.pos.z) < 11); assert.ok(Math.abs(p.turn) < 0.3); }
  const taps = t.cues.filter((c) => c.id === 'shedHands');
  assert.ok(taps.length >= 4 && taps.length < 30, `${taps.length} taps in 9 s`);
  for (const c of taps) assert.ok(c.n >= 2 && Math.hypot(c.x - t.pos.x, c.z - t.pos.z) < 11);
  assert.equal(t.cues.filter((c) => c.id === 'shedTurn').length, 1);
  t.cues.length = 0;
  t.run(3, PLAY);
  assert.equal(t.people().filter((p) => p.hands > 0).length, 0);
  assert.equal(t.sheds.snapshot().hands, 0);
  assert.deepEqual(t.cues.map((c) => c.id), ['shedTurn'], 'and while it plays nobody is heard but for their turning back');
  // Far from everybody nobody is heard at all.
  const far = look({ at: [0, 40] });
  far.run(6, DARK);
  assert.equal(far.cues.length, 0);
});

test('a round through the film leaves a hole where it went through; whoever it meets sinks, once, and is told of; the next beside them is a hole and no more', () => {
  const t = look();
  const sheds = shedsOf(level);
  const p = t.people().find((q) => q.shed === 1 && q.face === 'east' && Math.abs(q.z - t.pos.z) < 6);
  const n = t.people().findIndex((q) => q.x === p.x && q.z === p.z);
  // Aimed at their chest: the round ends at the tunnel's straight side, which is before the film.
  const [x, y, z] = chest(sheds, p, t.pos);
  t.shoot(x, y, z);
  let s = t.sheds.snapshot();
  assert.equal(s.holes, 1);
  assert.equal(s.standing, s.shades - 1);
  assert.equal(t.people()[n].down, true);
  assert.deepEqual(t.heard, [{ phase: 'shed', n: 1, why: 'shot' }]);
  t.shoot(x, y, z);
  assert.equal(t.sheds.snapshot().holes, 2);
  assert.equal(t.heard.length, 1);
  // A companion's round is a round.
  const other = t.people().find((q) => q.shed === 1 && q.face === 'east' && !q.down);
  t.shoot(...chest(sheds, other, t.pos), 'world', 'squad');
  assert.equal(t.heard.length, 2);
  // Between two of them there is film alone.
  const along = t.people().filter((q) => q.shed === 1 && q.face === 'east').map((q) => q.along).sort((a, b) => a - b);
  let gap = [0, 0];
  for (let i = 1; i < along.length; i++) if (along[i] - along[i - 1] > gap[1]) gap = [(along[i] + along[i - 1]) / 2, along[i] - along[i - 1]];
  t.shoot(...chest(sheds, { ...p, along: gap[0] }, t.pos));
  assert.equal(t.sheds.snapshot().holes, 4);
  assert.equal(t.heard.length, 2);
  // What ends in somebody before the film, in the ground, or in a dark tunnel, leaves none.
  t.shoot(7.6, 1.2, -68, 'zombie');
  t.shoot(7.4, 0, -70);
  t.shoot(10, 1.2, -68);
  t.shoot(8.5, 30, -40, 'none');
  s = t.sheds.snapshot();
  assert.equal(s.holes, 4);
  // They stay down for this try, whatever the film does, and stand again in the next.
  t.run(6, DARK);
  t.run(2, PLAY);
  assert.equal(t.sheds.snapshot().standing, s.shades - 2);
  t.sheds.begin();
  t.sheds.step(0, PLAY);
  assert.equal(t.sheds.snapshot().standing, s.shades);
  assert.equal(t.sheds.snapshot().holes, 0);
});

test('a hole lies on the film: the place where a line meets a tunnel is on its bend, wherever the line comes from', () => {
  const shed = shedsOf(level)[1];
  let met = 0;
  for (let i = 0; i < 400; i++) {
    const a = (i * 2.399) % (Math.PI * 2);
    const from = [shed.x + Math.cos(a) * 12, 0.4 + (i % 7), shed.z + Math.sin(a) * 15];
    const to = [shed.x + ((i % 9) - 4) * 0.6, 0.3 + (i % 5) * 0.5, shed.z + ((i % 11) - 5) * 1.2];
    const d = to.map((v, k) => v - from[k]);
    const far = Math.hypot(...d);
    const hit = meetFilm(shed, from, d.map((v) => v / far), far);
    assert.ok(hit, `line ${i} goes in`);
    met += 1;
    const across = Math.abs(hit.x - shed.x);
    if (hit.face.bend) {
      let least = Infinity;
      for (let j = 0; j + 1 < ARCH.length; j++) {
        const [[ax, ay], [bx, by]] = [ARCH[j], ARCH[j + 1]];
        const k = Math.min(1, Math.max(0, ((across - ax) * (bx - ax) + (hit.y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2)));
        least = Math.min(least, Math.hypot(across - ax - (bx - ax) * k, hit.y - ay - (by - ay) * k));
      }
      assert.ok(least < 1e-6, `${least}`);
    } else assert.ok(Math.abs(hit.z - hit.face.at[1]) < 1e-9);
  }
  assert.equal(met, 400);
  assert.equal(meetFilm(shed, [shed.x + 9, 1, shed.z], [0, 0, 1], 50), null, 'and one that goes by meets none');
});

test('a blast before the film tears it and lays whoever was behind it; far from it nothing happens; nobody comes out', () => {
  const t = look();
  t.events.emit('explosion', { position: new THREE.Vector3(8.4, 0.2, -68), radius: 6, source: 'grenade' });
  const s = t.sheds.snapshot();
  assert.ok(s.holes >= 8, `${s.holes}`);
  const down = t.people().filter((p) => p.down);
  assert.ok(down.length >= 1 && down.length <= 4, `${down.length}`);
  for (const p of down) assert.ok(p.shed === 1 && p.face === 'east' && Math.hypot(p.x - 8.4, p.z + 68) < 6);
  assert.equal(t.heard.length, down.length);
  assert.ok(t.heard.every((e) => e.phase === 'shed' && e.why === 'blast'));
  t.events.emit('explosion', { position: new THREE.Vector3(8.4, 0.2, -40), radius: 6, source: 'grenade' });
  assert.equal(t.sheds.snapshot().holes, s.holes);
});

test('the light before the film goes along with whoever walks there, comes and goes slowly, and is out where no lit tunnel is near', () => {
  const t = look({ at: [14.5, -82] });
  assert.ok(t.lights.every((l) => l.lit && l.level > 0.9), 'between two lit ones both lights stand there');
  assert.ok(Math.abs(t.lights[0].x - t.lights[1].x) > 3);
  for (const l of t.lights) assert.ok(Math.abs(l.z + 82) < 0.01);
  const was = t.lights.map((l) => l.level);
  let jump = 0;
  for (let i = 0; i < 300; i++) {
    t.pos.z -= 0.08;
    t.sheds.step(STEP, i % 120 < 60 ? PLAY : DARK);
    t.lights.forEach((l, k) => { jump = Math.max(jump, Math.abs(l.level - was[k])); was[k] = l.level; });
  }
  assert.ok(jump <= 1.6 * STEP + 1e-9, `${jump}: no less than 0.6 s from light to dark`);
  t.pos.z = -130;
  t.run(2, PLAY);
  assert.ok(t.lights.every((l) => !l.lit && l.level === 0), 'so the pool has them again');
  // Somebody who is suddenly there: it comes up, and does not flash.
  t.pos.z = -85;
  let steps = 0;
  while (t.lights[0].level < 0.95 && steps < 600) { t.run(STEP, PLAY); steps += 1; }
  assert.ok(steps * STEP > 0.55 && steps * STEP < 1.5, `${steps * STEP} s until it is there`);
  t.sheds.end();
  assert.ok(t.lights.every((l) => !l.lit));
});

test('who asked for less motion sees nobody sway; they turn all the same', () => {
  const t = look({ calm: true });
  const marks = t.sheds.group.getObjectByName('sheds:marks');
  t.run(5, DARK);
  assert.equal(marks.material.uniforms.uTime.value, 0);
  assert.equal(Math.max(...marks.geometry.attributes.aSway.array.filter((_, i) => i % 3 === 2)), 0);
  assert.ok(t.sheds.snapshot().turned > 6);
});

test('in the game: they are nobody of the horde, nothing of them asks for a random number of the run, the sounds hear them, and with the chapter they are gone', () => {
  withSquad({ size: 2, armed: true }, () => {
    const s = stage({ seed: 7461 });
    s.start({ chapter: 'c2' });
    const { world } = s.campaign.chapter;
    const { sheds } = world;
    assert.ok(sheds && sheds.shades > 0);
    assert.ok(typeof sheds.onCue === 'function', 'the sound part has asked to be told');
    s.put(8.5, -66, NORTH);
    s.step();
    const alive = s.ctx.zombies.list.length;
    const colliders = s.campaign.chapter.level.solids.length;
    const was = Math.random;
    let n = 0;
    Math.random = () => { n += 1; return was(); };
    try {
      for (let i = 0; i < 600; i++) sheds.step(STEP, i < 120 ? PLAY : i < 200 ? TELL : i < 500 ? DARK : PLAY);
      s.events.emit('explosion', { position: new THREE.Vector3(7.8, 0.2, -67), radius: 6, source: 'none' });
    } finally { Math.random = was; }
    assert.equal(n, 0);
    assert.ok(sheds.snapshot().holes > 0);
    assert.ok(s.of('campaign:film').some((e) => e.phase === 'shed'));
    assert.equal(s.ctx.zombies.list.length, alive);
    assert.equal(s.campaign.chapter.level.solids.length, colliders);
    // Another try finds them on their feet.
    s.start({ chapter: 'c2' });
    assert.equal(s.campaign.chapter.world.sheds.snapshot().holes, 0);
    // In the town there are none.
    s.start({ chapter: 'c1' });
    assert.ok(!s.campaign.chapter.world.sheds);
    assert.equal(sheds.onCue, null);
    const holes = sheds.snapshot().holes;
    s.events.emit('weapon:trace', { from: new THREE.Vector3(8.5, 1.6, -68), to: new THREE.Vector3(7, 1.2, -68), kind: 'world', normal: null, weaponId: 'pistol' });
    assert.equal(sheds.snapshot().holes, holes, 'and what was dropped hears nothing any more');
  });
  assert.equal(createShedLook({}, { level: compileLevel(TOWN), world: {} }), null);
});
