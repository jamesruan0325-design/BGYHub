// Tests in Node of how the chapter ends at the Route 13 bus (src/campaign/bus.js), with the yard on:
// the clock of the event and what makes it wait; who takes the wheel, on their feet, on the ground,
// dead, alone; what happens to whoever drives and to the player meanwhile; what the director is
// asked for; the companions' places; getting in, and who is left; and that a lost try, a reload of
// the page, a menu and a new run find the bus as it stood before anybody touched it, whatever the
// event was doing. The run is the real campaign (tools/lib/squad-stage.js); without a horde where
// the scene is about the rules.
// Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/config.js';
import { mulberry32 } from '../src/mathutil.js';
import { compileLevel } from '../src/campaign/level.js';
import { LEVEL_YARD } from '../src/campaign/levels/c1-oldstreet.js';
import { createPacing } from '../src/campaign/pacing.js';
import { STRINGS } from '../src/lang/campaign.js';
import { alone, noLead, storageStandIn, NORTH, STEP } from '../tools/lib/squad-stage.js';
import { yard, hall } from '../tools/lib/yard-stage.js';

const { DRIVERS, createBusClock, resetBusClock, stepBus, busNext, busHold } = await import('../src/campaign/bus.js');
const { goalAtBus, GOALS } = await import('../src/campaign/guide.js');
const { plateOf, namesOf } = await import('../src/hud.js');
const { setLanguage, getLanguage } = await import('../src/i18n.js');
const C = CONFIG.campaign;
const R = C.rules;
const B = C.bus;

const inYard = (name, scene) => test(name, () => yard(() => noLead(scene)));

const FRESH = { door: 0, cabin: false, lights: false, shake: 0, board: null };
/** The bus and all that hangs on the event as they are before anybody has touched the door. */
function untouched(s, why) {
  const b = s.bus();
  assert.deepEqual([b.state, b.n, b.t, b.caught, b.waits, b.driver, b.wheel, b.aboard], ['waiting', 0, 0, false, null, null, false, []], why);
  const w = s.world();
  for (const k of Object.keys(FRESH)) if (k in w) assert.deepEqual(w[k], FRESH[k], `${why}: ${k}`);
  assert.deepEqual([s.part('bus').hold, s.part('bus').posts, s.part('bus').safe], [null, null, false], why);
  assert.equal(s.mates().length, 3);
  for (const m of s.mates()) assert.deepEqual([m.alive, !!m.aboard, !!m.downed], [true, false, false], `${why}: ${m.id}`);
}

// ---- the clock -------------------------------------------------------------------------------------------

test('clock: the tries fall at their seconds and the door at its own, at every rate of steps; a step of no length changes nothing', () => {
  for (const dt of [1 / 240, 1 / 60, 1 / 25]) {
    const c = createBusClock();
    c.state = 'seat';
    const seen = [];
    for (let t = 0; t < 100; t += dt) {
      const before = { ...c };
      assert.deepEqual({ ...stepBus(B, c, 0, true, true) }, { try: 0, caught: false, door: false });
      assert.deepEqual([c.t, c.n], [before.t, before.n]);
      const r = stepBus(B, c, dt, true, true);
      if (r.try) seen.push([r.try, c.t, r.caught]);
      if (r.door) seen.push(['door', c.t, true]);
    }
    assert.deepEqual(seen.map((x) => [x[0], x[2]]), [[1, false], [2, false], [3, false], [4, false], [5, true], ['door', true]]);
    [...B.tries, B.open].forEach((at, i) => assert.ok(seen[i][1] - at > -1e-6 && seen[i][1] - at <= dt + 1e-6, `${seen[i][0]} at ${seen[i][1]} for ${at}`));
    assert.equal(c.state, 'open');
  }
  // What the brief asks of the numbers themselves.
  assert.deepEqual([B.tries, B.open], [[5, 25, 45, 65, 85], 88]);
});

test('clock: with nobody at the wheel it waits at the next try and not before; far from the bus it stands; once the engine runs neither stops it', () => {
  const run = (c, seconds, hand, near) => { let tries = 0; for (let i = 0; i < seconds * 60; i++) if (stepBus(B, c, STEP, hand, near).try) tries += 1; return tries; };
  const c = createBusClock();
  c.state = 'seat';
  assert.equal(run(c, 20, false, true), 0);
  assert.deepEqual([c.state, c.t, c.waits, busNext(B, c)], ['seat', 5, 'wheel', 0]);
  assert.equal(run(c, 0.1, true, true), 1, 'a hand is there: at once');
  assert.deepEqual([c.state, c.n, c.waits], ['trying', 1, null]);
  assert.equal(run(c, 30, true, false), 0);
  assert.deepEqual([c.waits, Math.abs(c.t - 5) < 0.2], ['far', true]);
  run(c, 10, true, true);
  assert.ok(Math.abs(busNext(B, c) - 10) < 0.2);
  run(c, 71, true, true);
  assert.deepEqual([c.caught, c.state], [true, 'trying']);
  run(c, 5, false, false);
  assert.equal(c.state, 'open', 'the engine runs: nobody has to be there');
  resetBusClock(c);
  assert.deepEqual(c, createBusClock());
  assert.equal(run(c, 10, true, true), 0);
  assert.equal(c.t, 0, 'before the hand at the door there is no clock');
});

test('hold: what the director is asked for: the crowd between its two numbers, runners at a try that fails and none at the one that catches, one big one, less once the door is open, a share of it for one who is alone', () => {
  const c = createBusClock();
  c.state = 'trying';
  const at = (n, t, more = {}) => ({ ...busHold(B, Object.assign(c, { n, t, state: 'trying', caught: n === 5 }, more), false, {}) });
  const H = B.hold;
  assert.deepEqual([at(0, 0).rise, at(3, B.open / 2).rise, at(5, 500).rise], [0, 0.5, 1]);
  assert.deepEqual([0, 1, 2, 3, 4, 5].map((n) => at(n, 10).notices), [0, 1, 2, 3, 4, 4]);
  assert.deepEqual([0, 3, 4, 5].map((n) => at(n, 10).big), [0, 0, 1, 1].map((v) => (H.brute > 0 ? v * (H.brute === 4 ? 1 : 0) : 0)));
  assert.deepEqual([at(1, 10).awake, at(1, 10).refill, at(1, 10).runners, at(1, 10).perNotice, at(1, 10).noticeSide, at(1, 10).sides], [H.awake, H.refill, H.runners, H.perTry, 'entry', { entry: 1 }]);
  // The howl calls them: a stream after a try, nobody in the last seconds before the next.
  const { breath } = H;
  assert.ok(breath >= 5 && breath <= 12, `${breath} s to breathe`);
  assert.deepEqual([0.1, 20 - breath - 0.1, 20 - breath + 0.1, 19.9].map((s) => at(2, B.tries[1] + s).refill), [H.refill, H.refill, 0, 0]);
  assert.deepEqual([at(2, B.tries[2] - 1, { waits: 'far' }).refill, at(2, B.tries[2], { waits: 'wheel' }).refill], [H.refill, 0], 'not for one who has gone away; for the lift of whoever is to drive');
  c.waits = null;
  const open = at(5, 100, { state: 'open' });
  assert.deepEqual([open.refill, open.runners], [H.openRefill, 0]);
  assert.ok(H.openRefill <= H.refill / 2 + 0.5, 'about half');
  const solo = busHold(B, Object.assign(c, { n: 1, t: 1, state: 'trying' }), true, {});
  assert.deepEqual([solo.awake, solo.perNotice], [H.awake.map((v) => Math.round(v * H.solo)), Math.round(H.perTry * H.solo)]);
});

test('hold: the director makes them where the level says and nowhere else, its runners at each failed try, and one big one in the whole hold where the numbers ask for one', () => {
  // The numbers of the game, which ask for no big one, and a hold that asks for one at the fourth try.
  for (const N of [B, { ...B, hold: { ...B.hold, brute: 4, perTry: 4 } }]) {
    const level = compileLevel(LEVEL_YARD);
    let n = 3;
    const pacing = createPacing(C, () => { n = (n * 16807 + 11) % 2147483647; return (n % 1000) / 1000; });
    pacing.reset({ level, metres: 329 });
    const c = createBusClock();
    c.state = 'seat';
    const hold = {};
    const seen = { runners: {}, big: [], side: new Set(), refill: 0 };
    for (let i = 0; i < 88 * 60; i++) {
      stepBus(N, c, STEP, true, true);
      const orders = pacing.update(STEP, { metres: 350, zone: level.zoneAt(4, -309), survivors: [{ id: 'human', x: 4, z: -309, health: 100, down: false, dead: false }], alive: 6, awake: 6, pending: 0, close: 0, ammo: 1, spare: true, shutter: i === 0, sealed: false, hold: busHold(N, c, false, hold) });
      for (const o of orders) {
        if (o.kind !== 'spawn') continue;
        if (o.why === 'notice') { assert.equal(o.type, 'runner'); seen.runners[c.n] = (seen.runners[c.n] || 0) + 1; }
        if (o.why === 'big') seen.big.push([c.n, o.type]);
        if (o.why === 'hold') seen.refill += 1;
        seen.side.add(o.side);
      }
    }
    assert.deepEqual(seen.runners, N.hold.perTry ? { 1: N.hold.perTry, 2: N.hold.perTry, 3: N.hold.perTry, 4: N.hold.perTry } : {});
    assert.deepEqual(seen.big, N.hold.brute ? [[N.hold.brute, 'brute']] : []);
    assert.deepEqual([...seen.side], ['entry']);
    assert.ok(seen.refill > 0);
  }
});

inYard('hold: what lies in the yard in every run is seen from the bus\'s door and is reached; the pockets\' hidden places are seen from nowhere round the bus', () => {
  const s = hall().go();
  s.step();
  const level = s.campaign.chapter.level;
  const eye = { x: 0, y: 1.6, z: 0 };
  const clear = (from, to, y) => {
    eye.x = from.x; eye.z = from.z;
    const dx = to.x - from.x; const dy = y - eye.y; const dz = to.z - from.z; const d = Math.hypot(dx, dy, dz);
    const hit = s.ctx.world.raycast(eye, { x: dx / d, y: dy / d, z: dz / d }, d, 'lamp');
    return !hit || hit.dist >= d - 0.05;
  };
  const sure = level.spots.item.filter((i) => i.zone === 'yard' && i.tier === 'sure');
  assert.equal(sure.length, 5);
  const field = s.campaign.chapter.fields.bySurvivor[0];
  field.updateTarget(4.4, -309.4);
  for (const i of sure) {
    assert.ok(clear({ x: 4.4, z: -309 }, i, 0.6), `the ${i.kind} at ${i.x}, ${i.z} is seen from the door`);
    assert.ok(field.distanceTo(i.x, i.z) < 16, `and is ${field.distanceTo(i.x, i.z)} m away`);
  }
  const round = [[4.4, -309], [4, -306], [-4, -306], [8, -306], [-8, -316], [-2.6, -307.4], [8.2, -308.2], [0, -300]];
  for (const e of level.spots.entry.filter((p) => p.zone === 'yard')) {
    // The pockets' from nowhere there; those on the way out, thirty metres off, stand behind the bus for whoever is at its door.
    for (const [x, z] of e.z < -330 ? round.slice(0, 1) : round) assert.equal(clear({ x, z }, e, 1.2), false, `${e.x}, ${e.z} from ${x}, ${z}`);
  }
});

// ---- who drives ------------------------------------------------------------------------------------------

inYard('wheel: the door says who will drive; the hand on it for a second sends them, standing beside it never; they run to it and are in; they are in nobody\'s list then and lose nothing by it', () => {
  const s = hall().go();
  s.run(6);
  assert.deepEqual([s.snap().use.id, s.snap().use.verb, s.snap().use.who, s.snap().use.progress, s.bus().state], ['bus', 'campaign.use.start', 'zhou', 0, 'waiting'], 'six seconds beside it start nothing');
  s.use(0.5);
  s.step();
  assert.equal(s.bus().state, 'waiting', 'half a second is not enough');
  s.use(undefined, 'zhou');
  assert.deepEqual([s.bus().state, s.bus().driver, s.bus().wheel, s.phases()], ['seat', 'zhou', false, ['seat']]);
  assert.equal(s.snap().use.id, null, 'the door asks for nothing more');
  const t = s.until(() => s.bus().wheel, 10);
  assert.ok(t > 1.5 && t < 6, `seventeen metres: in after ${t} s`);
  const zhou = s.mate('zhou');
  assert.deepEqual([zhou.alive, zhou.aboard, s.rec('zhou').down, s.rec('zhou').dead], [false, true, false, false]);
  assert.deepEqual([s.row('zhou').aboard, s.row('zhou').dead, s.row('zhou').doing, s.row('hui').aboard], [true, false, 'aboard', false]);
  const health = zhou.health;
  assert.equal(zhou.damage(50, zhou.pos, 'acid'), 0);
  assert.equal(zhou.health, health, 'nothing harms them');
  assert.deepEqual(s.busEvents().at(-1), { phase: 'board', n: 0, of: 5, who: 'zhou', x: s.busEvents()[0].x, z: s.busEvents()[0].z });
  // Nobody hunts them, and they fire nothing.
  const z = s.spawnOne('walker', 4.4, -306, { hpMul: 50, speedMul: 0.001 }, { rise: false });
  const shots = s.of('campaign:squad:fire').length;
  s.run(3);
  assert.notEqual(z.target, zhou);
  assert.equal(s.row('zhou').hunters, 0);
  assert.equal(s.of('campaign:squad:fire').slice(shots).some((e) => e.who === 'zhou'), false);
  assert.ok(s.of('campaign:squad:fire').length > shots, 'the others do');
});

inYard('wheel: who is to drive lies on the ground: the door names them and starts nothing; once they are lifted it does', () => {
  const s = hall().go();
  s.fell(s.mate('zhou'));
  s.step();
  assert.equal(s.row('zhou').down, true);
  // (Beside somebody on the ground standing still would lift them: the hand is on the door for this.)
  s.st.use = true;
  s.run(1.5);
  s.st.use = false;
  assert.deepEqual([s.bus().state, s.snap().use.blocked, s.snap().use.who, s.of('campaign:use').at(-1).refused], ['waiting', 'campaign.use.driver', 'zhou', 'driver']);
  for (const lang of ['zh', 'en']) assert.match(STRINGS[lang]['campaign.use.driver'], /\{who\}/);
  assert.ok(s.until(() => !s.row('zhou').down, 30) < Infinity, 'somebody lifts them');
  s.stand();
  s.use(undefined, 'zhou');
  assert.deepEqual([s.bus().state, s.bus().driver], ['seat', 'zhou']);
});

inYard('wheel: the next in the order drives for one who is dead; with nobody left the player turns the key and the same clock runs with the seat empty', () => {
  const kill = (s, ids) => { for (const id of ids) { s.fell(s.mate(id)); s.rec(id).bar = 0.01; } s.run(0.2); for (const id of ids) assert.equal(s.row(id).dead, true, id); };
  for (let k = 0; k <= DRIVERS.length; k++) {
    const s = hall().go();
    kill(s, DRIVERS.slice(0, k));
    s.stand();
    s.step();
    const next = DRIVERS[k] || null;
    assert.deepEqual([s.snap().use.who, s.snap().use.verb], [next, next ? 'campaign.use.start' : 'campaign.use.key']);
    s.use(undefined, next);
    assert.deepEqual([s.bus().driver, s.busEvents()[0].who, s.bus().state], [next, next, next ? 'seat' : 'trying']);
    s.until(() => s.bus().n === 1, 12);
    assert.ok(Math.abs(s.bus().t - 5) < 0.1, `the first try at ${s.bus().t}`);
  }
});

test('wheel: a player who walks alone starts it, holds and leaves with it', () => yard(() => alone(() => {
  const s = hall();
  s.go();
  s.use();
  assert.deepEqual([s.bus().state, s.bus().driver, s.bus().wheel], ['trying', null, true]);
  assert.ok(Math.abs(s.until(() => s.bus().state === 'open', 100) - (B.open - 0.05)) < 0.2);
  s.use();
  s.run(B.board.min + 0.1);
  assert.deepEqual([s.ended.length, s.ended[0].aboard, s.ended[0].left], [1, ['you'], []]);
})));

inYard('wheel: who drives goes down on the way: the clock waits at the try, and goes on when they are lifted and in; who dies on the way is followed by the next', () => {
  const s = hall().go();
  s.use(undefined, 'zhou');
  s.fell(s.mate('zhou'));
  s.step();
  assert.deepEqual([s.bus().driver, s.row('zhou').down], ['zhou', true]);
  // Nobody lifts for now: the scene is the waiting.
  const delay = C.squad.liftFriendDelay;
  C.squad.liftFriendDelay = 1e9;
  try {
    s.run(9);
    assert.deepEqual([s.bus().state, s.bus().n, s.bus().waits, s.bus().t], ['seat', 0, 'wheel', 5]);
    assert.deepEqual([s.snap().guide.id, s.snap().guide.args], ['driver', { who: 'zhou' }]);
  } finally { C.squad.liftFriendDelay = delay; }
  assert.ok(s.until(() => s.bus().n === 1, 60) < Infinity, 'lifted, in, and the key turns');
  assert.equal(s.bus().driver, 'zhou');

  const d = hall().go();
  d.use(undefined, 'zhou');
  d.fell(d.mate('zhou'));
  d.rec('zhou').bar = 0.01;
  d.run(0.3);
  assert.equal(d.bus().driver, 'hui');
  assert.deepEqual(d.busEvents().slice(0, 2).map((e) => [e.phase, e.who]), [['seat', 'zhou'], ['seat', 'hui']]);
  assert.ok(d.until(() => d.bus().wheel, 10) < Infinity);
});

inYard('wheel: whoever the way takes too long is taken aboard at the first moment the player does not see them', () => {
  const s = hall().go();
  s.use(undefined, 'zhou');
  const zhou = s.mate('zhou');
  // Held up in front of the player's eyes, ten metres to the west.
  const held = (x, z) => { zhou.pos.x = x; zhou.pos.z = z; };
  s.put(4.4, -309.4, Math.PI / 2);
  for (let t = 0; t < B.seat.late + 3; t += STEP) { held(-6, -309.4); s.step(); }
  assert.equal(s.bus().wheel, false, 'in full view nobody vanishes');
  s.player.yaw = -Math.PI / 2;
  for (let t = 0; t < 0.5; t += STEP) { held(-6, -309.4); s.step(); }
  assert.deepEqual([s.bus().wheel, s.bus().aboard], [true, ['zhou']]);
});

inYard('wheel: the player on the ground: the engine is not left for them while another can come; when nobody else can, who drives gets out, lifts them, and goes back; the clock waits meanwhile', () => {
  const s = hall().go().to('trying');
  s.fell(s.player);
  s.run(1);
  assert.deepEqual([s.player.downed, s.bus().wheel], [true, true], 'two others are on their feet');
  assert.ok(s.until(() => !s.player.downed, 20) < Infinity);
  s.run(R.stand.grace + 0.2);

  s.stand();
  for (const id of ['hui', 'shitou']) { s.fell(s.mate(id)); s.rec(id).bar = 0.01; }
  s.run(0.2);
  s.fell(s.player);
  s.step();
  s.step();
  assert.deepEqual([s.bus().wheel, s.bus().state, s.mate('zhou').alive, s.mate('zhou').aboard, s.busEvents().at(-1).phase], [false, 'seat', true, false, 'seat']);
  const n = s.bus().n;
  assert.ok(s.until(() => !s.player.downed, 20) < Infinity, 'lifted by who drives');
  assert.ok(s.until(() => s.bus().wheel, 10) < Infinity, 'and back at the wheel');
  assert.ok(s.until(() => s.bus().n > n, 30) < Infinity);
  assert.equal(s.ended.length, 0);
});

inYard('wheel: two who lie on the ground lift nobody: who drives gets out for the player as if they were dead', () => {
  const s = hall().go().to('trying');
  const delay = C.squad.liftFriendDelay;
  C.squad.liftFriendDelay = 1e9;
  try {
    s.stand();
    for (const id of ['hui', 'shitou']) { s.fell(s.mate(id)); s.rec(id).bar = 100; }
    s.fell(s.player);
    s.run(0.2);
    assert.deepEqual([s.bus().wheel, s.bus().state, s.mate('zhou').aboard], [false, 'seat', false]);
    assert.ok(s.until(() => !s.player.downed, 20) < Infinity, 'lifted by who drives');
  } finally { C.squad.liftFriendDelay = delay; }
});

inYard('wheel: whoever goes back to it and has begun to lift somebody ends the lift first', () => {
  // Out for the player, who is up again: on the way back who drives has a hand on a friend.
  const s = hall().go().to('trying');
  s.stand();
  for (const id of ['hui', 'shitou']) { s.fell(s.mate(id)); s.rec(id).bar = 100; }
  s.fell(s.player);
  assert.ok(s.until(() => !s.player.downed, 20) < Infinity);
  const zhou = s.mate('zhou');
  assert.equal(s.bus().wheel, false);
  const hui = s.mate('hui');
  const place = s.part('bus').place;
  const squad = s.part('squad');
  const lifts = squad.lifts;
  squad.lifts = (id) => (id === 'zhou' ? true : lifts(id));
  for (let t = 0; t < 1; t += STEP) { zhou.pos.x = place.x; zhou.pos.z = place.z; s.step(); }
  assert.deepEqual([s.bus().wheel, zhou.aboard, hui.downed], [false, false, true], 'at the door, and not in: their hands are full');
  squad.lifts = lifts;
  assert.ok(s.until(() => s.bus().wheel, 15) < Infinity, 'then they are');
});

inYard('wheel: with the engine running nobody goes back to it before everybody gets in', () => {
  const s = hall().go().to('caught');
  for (const id of ['hui', 'shitou']) { s.fell(s.mate(id)); s.rec(id).bar = 0.01; }
  s.run(0.2);
  s.fell(s.player);
  assert.ok(s.until(() => !s.player.downed, 20) < Infinity);
  assert.ok(s.until(() => s.bus().state === 'open', 20) < Infinity, 'the clock does not wait for them any more');
  s.run(4);
  assert.deepEqual([s.bus().wheel, s.mate('zhou').alive], [false, true]);
  s.stand();
  s.use();
  assert.ok(s.until(() => s.ended.length > 0, 8) < Infinity);
  assert.deepEqual([s.ended[0].aboard, s.ended[0].left], [['you', 'zhou'], ['hui', 'shitou']]);
});

// ---- the player in the hall ------------------------------------------------------------------------------

inYard('hiding: in the hall, at the end of the west pocket and on the ring road the clock stands and the goal says to come back; on the porch, at the fuse box and beside the bus it runs', () => {
  const s = hall().go().to('trying');
  const runs = (x, z) => { s.put(x, z, NORTH); s.step(); const t = s.bus().t; s.run(1); return [Math.round(s.bus().t - t), s.bus().waits, s.snap().guide.id]; };
  for (const [x, z] of [[0, -279], [2.5, -284], [-25, -310], [0, -339]]) assert.deepEqual(runs(x, z), [0, 'far', 'back'], `${x}, ${z}`);
  assert.ok(Math.hypot(2.5 - 4.4, -284 + 310.4) < B.near, 'the hall is no farther off than the porch: it is another place');
  assert.deepEqual(runs(2.5, -291), [1, null, 'engine'], 'on the porch');
  const { stand } = s.campaign.chapter.level.fuses.find((f) => f.zone === 'yard');
  assert.deepEqual(runs(stand.x, stand.z), [1, null, 'engine'], 'at the fuse box');
  assert.ok(s.part('bus').by(stand.x, stand.z) && s.part('squad') !== null);
  assert.deepEqual(runs(-6, -316), [1, null, 'engine'], 'behind the bus');
  // Nothing is lost by it: what was counted stays counted.
  const { t, n } = s.bus();
  runs(0, -279);
  assert.deepEqual([s.bus().n, Math.round(s.bus().t - t)], [n, 0]);
});

// ---- the companions ----------------------------------------------------------------------------------------

inYard('places: from the hand on the door the two who do not drive stand round the bus, not in the player\'s way at the door; in the hall they are with the player again', () => {
  const s = hall().go().to('trying');
  s.stand();
  s.run(6);
  const posts = s.part('bus').posts;
  assert.deepEqual([posts.x, posts.z], [s.busEvents()[0].x, s.busEvents()[0].z]);
  const near = (id, { x, z }) => Math.hypot(s.mate(id).pos.x - x, s.mate(id).pos.z - z);
  assert.ok(near('hui', posts.left) < 1.6 || near('hui', posts.right) < 1.6, `hui at ${s.mate('hui').pos.x}, ${s.mate('hui').pos.z}`);
  assert.ok(near('shitou', posts.right) < 1.6 || near('shitou', posts.left) < 1.6, `shitou at ${s.mate('shitou').pos.x}, ${s.mate('shitou').pos.z}`);
  for (const id of ['hui', 'shitou']) assert.ok(Math.hypot(s.mate(id).pos.x - posts.x, s.mate(id).pos.z - posts.z) > 1.8, 'and leave the door free');
  s.put(0, -279, NORTH);
  s.run(9);
  for (const id of ['hui', 'shitou']) assert.ok(Math.hypot(s.mate(id).pos.x, s.mate(id).pos.z + 279) < 12, `${id} came along`);
});

inYard('places: wherever in the yard the player stands while the clock runs, the two keep the bus; they are not called to the wall of the hall or to the far corner, nor put down beside a player in the west of the yard', () => {
  // The wall by the fuse box is 23 and 27 m from their places; the corner behind the bus is out of their sight; the
  // west of the yard is farther from one of them than squad.placeBeyond, at which a companion is put down.
  for (const [x, z] of [[-7.5, -286], [-15.5, -326], [-21.5, -316]]) {
    const s = hall().go().to('trying');
    s.stand();
    s.run(4);
    const placed = () => s.part('squad').tally().map((m) => m.placed);
    const was = placed();
    s.put(x, z, NORTH);
    const { t } = s.bus();
    s.run(9);
    assert.ok(s.bus().t > t + 8.9 && s.bus().waits === null, `${x}, ${z}: the clock runs there`);
    assert.deepEqual(placed(), was, `${x}, ${z}: nobody is put down at their side`);
    const { posts } = s.part('bus');
    for (const id of ['hui', 'shitou']) {
      const { pos } = s.mate(id);
      const metres = Math.min(...[posts.left, posts.right].map((p) => Math.hypot(pos.x - p.x, pos.z - p.z)));
      assert.ok(metres < 1.6, `${id} at ${pos.x.toFixed(1)}, ${pos.z.toFixed(1)} with the player at ${x}, ${z}`);
    }
  }
});

test('places: to stand at the wall by the fuse box and do nothing is no way through the hold', () => yard(() => noLead(() => {
  // The horde of the road, and a player who has the bus started, stands there and fires nothing.
  let fell = 0;
  const random = Math.random;
  try {
    for (const seed of [1, 2, 3]) {
      Math.random = mulberry32(seed + 2000);          // the horde draws from here; seeded so that a run repeats
      const s = hall({ horde: true, seed }).go();
      s.use();
      s.ctx.debug.god = false;
      s.put(-7.5, -286, NORTH);
      for (let i = 0; i < 95 * 60 && s.ended.length === 0 && s.bus().state !== 'open' && !s.player.downed; i++) s.step();
      if (s.player.downed || s.ended.length > 0) fell += 1;
    }
  } finally { Math.random = random; }
  assert.ok(fell >= 2, `down in ${fell} of 3`);
})));

// ---- getting in ------------------------------------------------------------------------------------------

inYard('door: the engine catches, the bus lights up and the door opens by the clock; the prompt then says to get in, and names who lies on the ground', () => {
  const s = hall().go().to('caught');
  assert.deepEqual([s.world().lights, s.world().door, s.snap().use.id], [true, 0, null]);
  s.to('open');
  s.stand();
  s.run(1);
  assert.deepEqual([s.world().door, s.world().cabin, s.world().board], [1, true, null]);
  assert.deepEqual([s.snap().use.verb, s.snap().use.who, s.snap().guide.id], ['campaign.use.bus', null, 'board']);
  s.mate('hui').pos.x = -20;
  s.fell(s.mate('hui'));
  s.step();
  s.step();
  assert.deepEqual([s.snap().use.verb, s.snap().use.who, s.of('campaign:use').at(-1).who], ['campaign.use.without', 'hui', 'hui']);
  assert.deepEqual(s.phases(), ['seat', 'board', 'try', 'try', 'try', 'try', 'try', 'catch', 'door'], 'and nothing else was said');
});

inYard('leaving: two seconds at least, six at most: who stands by the door is in, who runs gets in, who lies on the ground is left; nothing harms the player; the result says who left', () => {
  // Everybody at the door.
  const s = hall().go().to('open');
  s.stand();
  s.run(2);
  s.use();
  assert.equal(s.bus().state, 'leaving');
  const t = s.until(() => s.ended.length > 0, 10);
  assert.ok(t >= B.board.min - 0.1 && t <= B.board.max, `${t} s`);
  assert.deepEqual([s.ended[0].view, s.ended[0].done, [...s.ended[0].aboard].sort(), s.ended[0].left], ['bus', true, ['hui', 'shitou', 'you', 'zhou'], []]);
  assert.deepEqual(s.phases().slice(-4).sort(), ['board', 'board', 'board', 'leave'].sort());

  // One far off on their feet, one on the ground.
  const f = hall().go().to('open');
  f.mate('hui').pos.x = -25; f.mate('hui').pos.z = -309;
  f.mate('shitou').pos.x = 25; f.mate('shitou').pos.z = -306;
  f.fell(f.mate('shitou'));
  f.stand = null;
  f.put(4.4, -309.4, NORTH);
  f.use();
  f.ctx.debug.god = false;
  const health = f.player.health;
  assert.equal(f.player.damage(40, f.player.pos, 'melee'), 0);
  assert.equal(f.player.health, health);
  f.ctx.debug.god = true;
  const u = f.until(() => f.ended.length > 0, 10);
  assert.ok(u > B.board.min && u <= B.board.max + 0.1, `${u} s`);
  assert.deepEqual([[...f.ended[0].aboard].sort(), f.ended[0].left], [['hui', 'you', 'zhou'], ['shitou']]);
  assert.equal(f.ended[0].arrived.includes('shitou'), false);
});

inYard('leaving: whoever falls while the hand is on the open door is not left by that hand: the prompt names them and the ring begins again from nothing', () => {
  for (const when of [0.3, 0.9]) {
    const s = hall().go().to('open');
    s.stand();
    s.run(0.2);
    s.put(4.4, -309.4, NORTH);
    const hui = s.mate('hui');
    s.st.use = true;
    s.run(when);
    assert.deepEqual([s.snap().use.verb, s.snap().use.who, Math.abs(s.snap().use.progress - when / R.eventUseTime) < 0.05], ['campaign.use.bus', null, true]);
    const rings = s.of('campaign:ring').length;
    hui.pos.x = 8; hui.pos.z = -305.5;
    s.fell(hui);
    s.step();
    s.step();
    assert.deepEqual([s.snap().use.verb, s.snap().use.who], ['campaign.use.without', 'hui']);
    assert.ok(s.snap().use.progress < 0.05, `from nothing: ${s.snap().use.progress}`);
    assert.deepEqual(s.of('campaign:ring').slice(rings).map((e) => e.state), ['break', 'begin']);
    s.run(R.eventUseTime - 0.1);
    assert.equal(s.bus().state, 'open', 'the whole time to read the name');
    // Held on all the same, it is the player's word: the bus leaves without them.
    s.run(0.2);
    s.st.use = false;
    assert.equal(s.bus().state, 'leaving');
  }
});

inYard('leaving: from inside nothing is in reach: whoever lies right before the door is not offered to be lifted, by standing still or by the hand', () => {
  for (const held of [false, true]) {
    const s = hall().go().to('open');
    s.stand();
    s.put(4.4, -309.4, NORTH);
    s.use();
    assert.equal(s.bus().state, 'leaving');
    const { place } = s.part('bus');
    const [hui, shitou] = [s.mate('hui'), s.mate('shitou')];
    hui.pos.x = place.x + 0.8; hui.pos.z = place.z + 0.6;
    s.fell(hui);
    s.st.use = held;
    const rings = s.of('campaign:ring').length;
    // (One on their feet far off keeps the bus for its six seconds: long enough for a lift.)
    for (let i = 0; i < 60 * (B.board.max + 1) && s.ended.length === 0; i++) {
      if (!shitou.aboard) { shitou.pos.x = -14; shitou.pos.z = -300; }
      assert.deepEqual([s.snap().use.id, s.snap().use.progress], [null, 0]);
      s.step();
    }
    s.st.use = false;
    assert.equal(s.of('campaign:ring').length, rings);
    assert.deepEqual([[...s.ended[0].aboard].sort(), s.ended[0].left], [['shitou', 'you', 'zhou'], ['hui']]);
  }
});

inYard('leaving: after six seconds whoever is on their feet is counted in, however far off they were held up', () => {
  const s = hall().go().to('open');
  for (const m of s.mates()) if (m.alive) { m.pos.x = -14; m.pos.z = -309; }
  s.put(4.4, -309.4, NORTH);
  s.use();
  const hui = s.mate('hui');
  let t = 0;
  for (; t < B.board.max + 1 && s.ended.length === 0; t += STEP) { if (!hui.aboard) { hui.pos.x = -14; hui.pos.z = -300; } s.step(); }
  assert.ok(t > B.board.max - 0.2, `it waited ${t.toFixed(1)} s for them`);
  assert.deepEqual([[...s.ended[0].aboard].sort(), s.ended[0].left], [['hui', 'shitou', 'you', 'zhou'], []]);
});

inYard('leaving: a lift that is under way when the player gets in is ended, and both are in', () => {
  const delay = C.squad.liftFriendDelay;
  C.squad.liftFriendDelay = 0;
  try {
    const s = hall().go().to('open');
    const [hui, shitou] = [s.mate('hui'), s.mate('shitou')];
    s.put(2.6, -309.6, NORTH);
    hui.pos.x = 6.2; hui.pos.z = -309.5;
    s.fell(hui);
    const keep = () => { shitou.pos.x = 5.4; shitou.pos.z = -309.5; };
    for (let t = 0; t < 8 && !s.part('squad').lifts('shitou'); t += STEP) { keep(); s.step(); }
    assert.equal(s.part('squad').lifts('shitou'), true, 'they kneel by the door, near enough to be in');
    s.put(3.1, -309.6, NORTH);
    s.use();
    assert.equal(s.bus().state, 'leaving');
    assert.ok(s.until(() => s.ended.length > 0, 10) < Infinity);
    assert.deepEqual([[...s.ended[0].aboard].sort(), s.ended[0].left], [['hui', 'shitou', 'you', 'zhou'], []]);
  } finally { C.squad.liftFriendDelay = delay; }
});

inYard('leaving: the player who is in stays at the door, whatever the keys say, and sees the bus from inside', () => {
  const s = hall().go().to('open');
  s.stand();
  s.mate('hui').pos.x = -20;
  s.use();
  s.keys(1, 1, true);
  s.run(1);
  s.keys(0, 0);
  const { place } = s.part('bus');
  assert.ok(Math.hypot(s.player.pos.x - place.x, s.player.pos.z - place.z) < 1);
  const eye = s.ctx.camera.position;
  const seat = s.campaign.chapter.level.events.find((e) => e.kind === 'bus').seat;
  assert.ok(Math.hypot(eye.x - seat.x, eye.z - seat.z) < 0.3 && eye.z < place.z, 'behind the door');
});

// ---- what the player reads --------------------------------------------------------------------------------

test('the objective at the bus: a row for each state, and what each waits for comes before the count', () => {
  const bus = (more) => ({ state: 'trying', caught: false, waits: null, ...more });
  const rows = [
    [null, false, null], [bus({ state: 'none' }), false, null], [bus({ state: 'waiting' }), false, null],
    [bus({ state: 'seat' }), false, 'engine'], [bus({}), false, 'engine'], [bus({}), true, 'engine'],
    [bus({ state: 'seat', waits: 'wheel' }), false, 'wheel'], [bus({ state: 'seat', waits: 'wheel' }), true, 'driver'],
    [bus({ waits: 'far' }), false, 'back'], [bus({ state: 'seat', waits: 'far' }), true, 'back'],
    [bus({ caught: true }), false, 'door'], [bus({ state: 'open', caught: true }), false, 'board'],
    [bus({ state: 'leaving', caught: true }), false, 'none'], [bus({ state: 'left', caught: true }), false, 'none'],
  ];
  for (const [b, down, goal] of rows) assert.equal(goalAtBus(b, down), goal, JSON.stringify([b, down]));
  // Every line and prompt is there in both languages, with what it is given.
  const lines = {
    'campaign.goal.engine': ['step', 'steps', 'time'], 'campaign.goal.wheel': ['who'], 'campaign.goal.driver': ['who'], 'campaign.goal.back': [], 'campaign.goal.door': ['time'], 'campaign.goal.board': [],
    'campaign.use.start': ['who'], 'campaign.use.key': [], 'campaign.use.driver': ['who'], 'campaign.use.bus': [], 'campaign.use.without': ['who'], 'campaign.squad.plate.aboard': [],
  };
  for (const lang of ['zh', 'en']) for (const [key, params] of Object.entries(lines)) {
    const text = STRINGS[lang][key];
    assert.ok(text, `${lang} ${key}`);
    assert.deepEqual([...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort(), [...params].sort(), `${lang} ${key}: ${text}`);
    assert.ok(text.split(/[·:，,.。]/).filter((c) => c.trim()).length <= (key.includes('goal') ? 3 : 2), `${lang} ${key}: ${text}`);
  }
  for (const id of ['engine', 'wheel', 'driver', 'back', 'door', 'board']) assert.equal(GOALS[id], `campaign.goal.${id}`);
});

test('the plate of whoever is in the bus says so, and keeps no bar, no box and no seconds; several names are joined in the page\'s way', () => {
  const mate = { id: 'zhou', health: 70, down: false, dead: false, aboard: true, bar: 0, barMax: 0, boxes: 1 };
  assert.deepEqual(plateOf(mate, 100, 0.5), { box: false, secs: -1, state: 'aboard', fill: 0 });
  assert.equal(plateOf({ ...mate, aboard: false }, 100, 0.5).state, 'up');
  const was = getLanguage();
  try {
    setLanguage('zh');
    assert.deepEqual([namesOf('hui,shitou'), namesOf('zhou'), namesOf(null)], ['阿慧、石头', '老周', '']);
    setLanguage('en');
    assert.match(namesOf('hui,shitou'), /^\S.*, \S/);
  } finally { setLanguage(was); }
});

// ---- nothing is left behind -------------------------------------------------------------------------------

const STATES = ['waiting', 'seat', 'trying', 'caught', 'open', 'leaving'];

inYard('a lost try: started again in the hall with everybody back and the bus as it stood, whatever the event was doing', () => {
  for (const state of STATES) {
    const s = hall().go().to(state);
    assert.equal(s.campaign.fail(), true, state);
    s.start({ resume: true });
    s.step();
    untouched(s, `after ${state}`);
    assert.deepEqual([s.snap().zone, s.snap().checkpoint.reached, s.snap().doors.steps.shutterB, s.snap().doors.steps.shutterC], ['shelterB', 'hall', 0, 0]);
    assert.equal(s.part('road').snapshot().resting, true);
    // And it can be started again.
    s.go();
    s.use(undefined, 'zhou');
    assert.equal(s.bus().state, 'seat', `again after ${state}`);
  }
});

inYard('a menu, a new run, a page opened again: the same', () => {
  for (const state of STATES) {
    const s = hall().go().to(state);
    s.games.enter('wave');
    assert.equal(s.campaign.snapshot().bus.state, 'none', 'no run, no event');
    assert.deepEqual({ ...s.campaign.part('bus') }.hold, null);
    s.start();
    s.step();
    untouched(s, `a new run after ${state}`);
    const again = hall({ storage: s.storage });
    untouched(again, `the page opened again after ${state}`);
  }
});

inYard('the way from the hall to the hand on the door is a walk of at most twenty seconds', () => {
  const s = hall();
  const c = s.campaign.chapter.level.doors.shutterC;
  let t = s.walkTo(c.chain.stand.x, c.chain.stand.z, { max: 20 });
  t += s.walkTo(c.chain.stand.x, c.chain.stand.z, { max: 1 });
  s.st.use = true; s.run(R.chainTime + 0.1); s.st.use = false;
  const { place } = s.part('bus');
  let walked = 0;
  while (Math.hypot(s.player.pos.x - place.x, s.player.pos.z - place.z) > R.useRange && walked < 30) { s.along(STEP); walked += STEP; }
  assert.ok(t + walked <= 20, `${t.toFixed(1)} s to the chain, ${walked.toFixed(1)} s to the bus`);
});

// ---- what comes on top ------------------------------------------------------------------------------------

inYard('the Lamp-Snuffer is asked for once, in the yard, at its second of the clock, and is not wanted any more once the engine has caught', () => {
  const s = hall().go().to('seat');
  const specials = s.part('specials');
  const { call, callOff } = specials;
  const calls = [];
  specials.call = (...a) => { calls.push(['call', ...a, Math.round(s.bus().t)]); return true; };
  specials.callOff = (...a) => { calls.push(['off', a[0], Math.round(s.bus().t)]); };
  try { s.until(() => s.bus().state === 'open', 100); } finally { Object.assign(specials, { call, callOff }); }
  assert.deepEqual(calls, [['call', 'snuffer', 'yard', B.snuffer], ['off', 'snuffer', B.tries.at(-1)]]);
  assert.ok(s.campaign.chapter.level.dig.never.includes('yard'), 'no Mole under the yard');
});

inYard('the hold as it is played: nobody is made in anybody\'s view, all of them come from the level\'s places, the runners at the tries that fail', () => {
  const s = hall({ horde: true, seed: 5 });
  s.ctx.debug.god = true;
  s.go();
  s.use();
  const from = s.heard.length;
  // By the world itself and not by the picks' own test: a free line from an eye to the middle of a body.
  const eye = { x: 0, y: 1.6, z: 0 };
  const inSight = [];
  const triedAt = [];
  s.ctx.events.on('campaign:bus', (e) => { if (e.phase === 'try') triedAt.push([e.n, s.bus().t]); });
  const calls = [];
  s.ctx.events.on('campaign:spawn', (e) => {
    if (e.why === 'notice') calls.push(s.bus().n);
    for (const b of s.ctx.survivors) {
      if (!b.alive) continue;
      eye.x = b.pos.x; eye.z = b.pos.z;
      const dx = e.x - eye.x; const dy = 0.9 - eye.y; const dz = e.z - eye.z; const d = Math.hypot(dx, dy, dz);
      const hit = s.ctx.world.raycast(eye, { x: dx / d, y: dy / d, z: dz / d }, d, 'lamp');
      if (!hit || hit.dist >= d - 0.05) inSight.push([b.id, e.x, e.z]);
    }
  });
  // The player stands at the bus and does nothing; who falls is stood up again, so that the clock runs through.
  s.until(() => {
    for (const m of s.mates()) if (m.alive) m.health = m.maxHealth;
    return s.bus().state === 'open';
  }, 150);
  assert.equal(s.bus().state, 'open');
  const made = s.heard.slice(from).filter((h) => h.name === 'campaign:spawn').map((h) => h.e);
  assert.ok(made.length > 20, `${made.length}`);
  assert.deepEqual([...new Set(made.map((e) => e.via))], ['entry']);
  const entries = s.campaign.chapter.level.spots.entry.filter((e) => e.zone === 'yard');
  for (const e of made) assert.ok(entries.some((p) => Math.hypot(p.x - e.x, p.z - e.z) < 3.5), `${e.x}, ${e.z}`);
  assert.deepEqual(inSight, []);
  assert.equal(triedAt.length, B.tries.length);
  assert.deepEqual([...new Set(calls)], [1, 2, 3, 4], 'a try that fails calls runners, the one that catches none');
  for (const n of [1, 2, 3, 4]) assert.ok(calls.filter((c) => c === n).length <= B.hold.perTry);
  assert.equal(made.filter((e) => e.type === 'brute').length, B.hold.brute ? 1 : 0);
});
