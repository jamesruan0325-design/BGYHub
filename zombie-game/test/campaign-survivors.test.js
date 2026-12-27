// The rules of staying alive in the campaign (src/campaign/survivors.js), each as a table of
// cases on plain records: the health floor and going down; the bars 40, 25 and 12 s; what a hit
// costs on the ground; the lift to 25; the medicine box (+60, a friend first, one step of the
// bar back); the alone rule; death; and when the chapter is lost. Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/config.js';
import { createSurvivorRules } from '../src/campaign/survivors.js';

const R = CONFIG.campaign.rules;
const rules = createSurvivorRules(R);
const human = (more) => rules.makeSurvivor({ id: 'human', human: true, ...more });
const mate = (id, more) => rules.makeSurvivor({ id, human: false, ...more });
/** Runs the bars for `seconds` in steps of a sixtieth and returns everything that changed. */
function run(list, seconds) {
  const changes = [];
  for (let i = 0, n = Math.round(seconds * 60); i < n; i++) changes.push(...rules.update(1 / 60, list));
  return changes;
}

test('the numbers are the design\'s (6.1, 6.2)', () => {
  assert.deepEqual(R.downBars, [40, 25, 12]);
  assert.equal(R.downHitCost, 1.5);
  assert.equal(R.liftHealth, 25);
  assert.equal(R.regenCap, 25);
  assert.equal(R.liftTime, 3);
  assert.equal(R.useRange, 1.6);
  assert.deepEqual(R.box, { heal: 60, time: 3, carry: 1, friendBelow: 60, friendCone: 30 });
});

test('the health floor: damage stops at 1 and the survivor goes down, alive', () => {
  const cases = [
    // health, damage -> health after, down, dealt
    [100, 30, 70, false, 30],
    [100, 99, 1, true, 99],
    [100, 100, 1, true, 99],
    [100, 5000, 1, true, 99],
    [25, 24, 1, true, 24],
    [25, 23.5, 1.5, false, 23.5],
    [2, 1, 1, true, 1],
    [50, 0, 50, false, 0],
    [50, -10, 50, false, 0],
  ];
  for (const [health, amount, after, down, dealt] of cases) {
    const s = human({ health });
    const r = rules.hurt(s, amount);
    assert.equal(s.health, after, `${health} - ${amount}`);
    assert.equal(s.down, down, `${health} - ${amount}: down`);
    assert.equal(r.down, down);
    assert.equal(r.dealt, dealt);
    assert.equal(s.dead, false, 'going down is not dying');
  }
});

test('the bar: 40 s the first time down, 25 the second, 12 the third and every time after', () => {
  const s = human();
  const m = mate('laozhou', { x: 1 });
  const bars = [];
  for (let k = 0; k < 6; k++) {
    rules.hurt(s, 500);
    bars.push(s.bar);
    assert.equal(s.barMax, s.bar);
    assert.equal(rules.lift(m, s), true);
  }
  assert.deepEqual(bars, [40, 25, 12, 12, 12, 12]);
  assert.equal(s.downs, 6);
});

test('an empty bar is death, to the second', () => {
  for (const [downs, bar] of [[0, 40], [1, 25], [2, 12], [7, 12]]) {
    const s = human({ downs });
    rules.goDown(s);
    assert.deepEqual(run([s], bar - 0.1), [], `${bar} s bar, 0.1 s before its end`);
    assert.equal(s.dead, false);
    assert.ok(Math.abs(s.bar - 0.1) < 1e-6);
    const changes = run([s], 0.2);
    assert.equal(changes.length, 1);
    assert.equal(changes[0].kind, 'dead');
    assert.equal(changes[0].survivor, s);
    assert.deepEqual([s.dead, s.down, s.health, s.bar], [true, false, 0, 0]);
    assert.deepEqual(run([s], 5), [], 'the dead die once');
  }
});

test('a bar does not run while the game is paused (dt 0) or for a survivor on their feet', () => {
  const s = human();
  rules.goDown(s);
  rules.update(0, [s]);
  rules.update(-1, [s]);
  rules.update(NaN, [s]);
  assert.equal(s.bar, 40);
  const up = human({ health: 3 });
  run([up], 100);
  assert.equal(up.dead, false);
});

test('a hit taken while down costs 1.5 s of the bar and no health', () => {
  const cases = [
    // bar before, hits -> bar after
    [40, 1, 38.5],
    [40, 4, 34],
    [12, 8, 0],
    [1, 1, 0],
  ];
  for (const [bar, hits, after] of cases) {
    const s = human();
    rules.goDown(s);
    s.bar = bar;
    let cost = 0;
    for (let i = 0; i < hits; i++) cost += rules.hurt(s, 30).cost;
    assert.equal(s.bar, after, `${bar} s, ${hits} hits`);
    assert.equal(cost, bar - after);
    assert.equal(s.health, 1);
    assert.equal(s.downs, 1, 'a hit on the ground is not going down again');
  }
  // The hits bring the end forward: 12 s less 4 hits is 6 s.
  const s = human({ downs: 2 });
  rules.goDown(s);
  for (let i = 0; i < 4; i++) rules.hurt(s, 10);
  assert.deepEqual(run([s], 5.9), []);
  assert.equal(run([s], 0.2).length, 1);
  // Standing, a hit costs health and no bar.
  const up = human();
  assert.equal(rules.hitWhileDown(up), 0);
});

test('the lift: within 1.6 m, by somebody standing, to 25 health', () => {
  const cases = [
    // lifter {x, down, dead}, distance, expected
    [{}, 1.6, true],
    [{}, 1.0, true],
    [{}, 1.61, false],
    [{ down: true }, 1, false],
    [{ dead: true }, 1, false],
  ];
  for (const [by, distance, expected] of cases) {
    const s = human();
    rules.goDown(s);
    const m = mate('xiaoman', { x: distance, ...by });
    assert.equal(rules.canLift(m, s), expected, JSON.stringify([by, distance]));
    assert.equal(rules.lift(m, s), expected);
    assert.equal(s.down, !expected);
    assert.equal(s.health, expected ? 25 : 1);
    if (expected) assert.equal(s.bar, 0);
  }
  const s = human({ health: 80 });
  const m = mate('xiaoman', { x: 1 });
  assert.equal(rules.lift(m, s), false, 'nobody lifts a survivor who stands');
  assert.equal(s.health, 80);
  rules.goDown(s);
  assert.equal(rules.lift(s, s), false, 'nobody lifts themself');
});

test('lifting takes 3 s of holding, starts again when let go, and stops the bar from killing only when it is done', () => {
  const s = human();
  const m = mate('shitou', { x: 1 });
  rules.goDown(s);
  let r;
  for (let i = 0; i < 179; i++) r = rules.work(m, 'lift', [s, m], 1 / 60, s);
  assert.equal(r.done, false);
  assert.ok(r.progress > 0.99 && r.progress < 1);
  assert.equal(s.down, true);
  rules.stop(m);                                   // let go (or the game paused): the ring is empty again
  r = rules.work(m, 'lift', [s, m], 1 / 60, s);
  assert.ok(r.progress < 0.01);
  for (let i = 0; i < 180 && !r.done; i++) r = rules.work(m, 'lift', [s, m], 1 / 60, s);
  assert.equal(r.done, true);
  assert.equal(r.result, true);
  assert.deepEqual([s.down, s.health], [false, 25]);
  // Stepping out of reach empties the ring too.
  rules.goDown(s);
  for (let i = 0; i < 100; i++) rules.work(m, 'lift', [s, m], 1 / 60, s);
  m.x = 3;
  assert.equal(rules.work(m, 'lift', [s, m], 1 / 60, s).progress, 0);
  assert.equal(m.act, null);
});

test('the medicine box: +60, never above the most, and it is spent', () => {
  const cases = [
    // health -> health after
    [10, 70],
    [39, 99],
    [41, 100],
    [99, 100],
  ];
  for (const [health, after] of cases) {
    const s = human({ health, boxes: 1 });
    const r = rules.useBox(s, [s]);
    assert.equal(r.target, s);
    assert.equal(s.health, after, `${health} + 60`);
    assert.equal(r.healed, after - health);
    assert.equal(s.boxes, 0);
  }
  const full = human({ health: 100, boxes: 1 });
  assert.equal(rules.useBox(full, [full]), null, 'a box is not spent at full health');
  assert.equal(full.boxes, 1);
  const none = human({ health: 10, boxes: 0 });
  assert.equal(rules.useBox(none, [none]), null, 'no box, no healing');
  assert.equal(none.health, 10);
});

test('the friend rule: a friend under 60 health within 1.6 m and within 30 degrees of the aim gets the box', () => {
  const deg = (d) => (d * Math.PI) / 180;
  // The user stands at the origin and aims along -Z (yaw 0). A friend at `angle` degrees off the aim, `dist` away.
  const at = (angle, dist) => ({ x: Math.sin(deg(angle)) * dist, z: -Math.cos(deg(angle)) * dist });
  const cases = [
    // friend health, angle off the aim, distance, user health -> who is healed
    [59, 0, 1.0, 100, 'friend'],
    [59, 29, 1.5, 100, 'friend'],
    [59, -29, 1.5, 100, 'friend'],
    [59, 30, 1.6, 100, 'friend'],
    [59, 31, 1.0, 100, null],            // outside the cone, and the user needs nothing
    [59, 31, 1.0, 40, 'self'],
    [59, 0, 1.7, 40, 'self'],            // too far
    [60, 0, 1.0, 40, 'self'],            // 60 is not under 60
    [60, 0, 1.0, 100, null],
    [59, 180, 1.0, 40, 'self'],          // behind the user
    [59, 0, 1.0, 60, 'friend'],          // the friend comes first when they are worse off
    [59, 0, 1.0, 59, 'self'],            // not when they are as well off as the user
    [59, 0, 1.0, 10, 'self'],            // nor when they are better off
    [1, 0, 1.0, 2, 'friend'],            // whoever lies on the ground (1 health) is worse off
  ];
  for (const [fh, angle, dist, uh, who] of cases) {
    const u = human({ health: uh, boxes: 1 });
    const f = mate('xiaoman', { health: fh, ...at(angle, dist) });
    const target = rules.boxTarget(u, [u, f]);
    assert.equal(target === f ? 'friend' : target === u ? 'self' : null, who, JSON.stringify([fh, angle, dist, uh]));
    const r = rules.useBox(u, [u, f]);
    if (who === 'friend') {
      assert.equal(f.health, Math.min(100, fh + 60));
      assert.equal(u.health, uh);
      assert.equal(u.boxes, 0);
    } else if (who === null) {
      assert.equal(r, null);
      assert.equal(u.boxes, 1);
    }
  }
  // The aim turns with the user: yaw a quarter turn looks along -X.
  const u = human({ health: 100, boxes: 1, yaw: Math.PI / 2 });
  const f = mate('xiaoman', { health: 30, x: -1, z: 0 });
  assert.equal(rules.boxTarget(u, [u, f]), f);
  u.yaw = -Math.PI / 2;
  assert.equal(rules.boxTarget(u, [u, f]), null);
  // Of two friends in the cone, the one nearer the aim.
  const a = mate('a', { health: 30, ...at(20, 1) });
  const b = mate('b', { health: 30, ...at(-5, 1.2) });
  u.yaw = 0;
  assert.equal(rules.boxTarget(u, [u, a, b]), b);
  // A dead friend gets nothing.
  b.dead = true;
  assert.equal(rules.boxTarget(u, [u, a, b]), a);
});

test('a box gives the bar one step back: 12 to 25, 25 to 40, and never past the first', () => {
  const cases = [
    // downs before -> downs after, the next bar
    [0, 0, 40],
    [1, 0, 40],
    [2, 1, 25],
    // From the third fall on the bar is the last one, 12 s: a box makes the next 25 s, however often they fell.
    [3, 1, 25],
    [5, 1, 25],
  ];
  for (const [downs, after, bar] of cases) {
    const s = human({ health: 30, boxes: 1, downs });
    const r = rules.useBox(s, [s]);
    assert.equal(s.downs, after, `downs ${downs}`);
    assert.equal(r.bar, bar);
    rules.goDown(s);
    assert.equal(s.bar, bar, `the next time down after ${downs} downs and a box`);
  }
  // Two times down, then a box: the third bar is 25 s again, not 12.
  const s = human({ boxes: 1 });
  const m = mate('laozhou', { x: 1 });
  rules.hurt(s, 500); rules.lift(m, s);
  rules.hurt(s, 500); rules.lift(m, s);
  rules.useBox(s, [s, m]);
  rules.hurt(s, 500);
  assert.equal(s.bar, 25);
  // Three times down (40, 25, 12), then a box: the fourth bar is 25 s, not 12 again; after it the next would be 12, and a second box makes it 25 once more.
  const t = human({ boxes: 2, carry: 2 });
  const bars = [];
  for (let i = 0; i < 3; i++) { rules.hurt(t, 500); bars.push(t.bar); rules.lift(m, t); }
  rules.useBox(t, [t, m]);
  rules.hurt(t, 500); bars.push(t.bar); rules.lift(m, t);
  rules.useBox(t, [t, m]);
  rules.hurt(t, 500); bars.push(t.bar);
  assert.deepEqual(bars, [40, 25, 12, 25, 25]);
  // A box used on a friend steps the friend's bar back, not the user's.
  const u = human({ health: 100, boxes: 1, downs: 2 });
  const f = mate('xiaoman', { health: 30, downs: 2, z: -1 });
  rules.useBox(u, [u, f]);
  assert.deepEqual([u.downs, f.downs], [2, 1]);
});

test('the alone rule: on the ground a survivor may use their own box only when nobody is left standing', () => {
  const cases = [
    // the others, as [down, dead] -> may the downed human use their own box?
    [[], true],                                   // milestone 1: a list of one
    [[[false, false]], false],                    // a teammate stands: they do the lifting
    [[[true, false]], true],
    [[[false, true]], true],
    [[[true, false], [false, true], [true, false]], true],
    [[[true, false], [false, false], [false, true]], false],
  ];
  for (const [others, may] of cases) {
    const s = human({ boxes: 1 });
    const list = [s, ...others.map(([down, dead], i) => mate(`m${i}`, { x: 10 + i, down, dead }))];
    rules.goDown(s);
    assert.equal(rules.alone(s, list), may, JSON.stringify(others));
    assert.equal(rules.boxTarget(s, list), may ? s : null);
    const r = rules.useBox(s, list);
    if (may) {
      assert.deepEqual([r.target, r.stood, s.down, s.health, s.boxes], [s, true, false, 25, 0], 'up with 25 health, not 61');
    } else {
      assert.equal(r, null);
      assert.deepEqual([s.down, s.boxes], [true, 1]);
    }
  }
  // Without a box the alone rule gives nothing: the bar runs out.
  const s = human({ boxes: 0 });
  rules.goDown(s);
  assert.equal(rules.useBox(s, [s]), null);
  assert.equal(run([s], 40.1).length, 1);
  assert.equal(s.dead, true);
  // The own box takes 3 s of holding like any other.
  const t = human({ boxes: 1 });
  rules.goDown(t);
  let r;
  for (let i = 0; i < 179; i++) r = rules.work(t, 'box', [t], 1 / 60);
  assert.equal(r.done, false);
  assert.equal(t.down, true);
  r = rules.work(t, 'box', [t], 1 / 60);
  r = r.done ? r : rules.work(t, 'box', [t], 1 / 60);
  assert.equal(r.done, true);
  assert.deepEqual([t.down, t.health, t.boxes], [false, 25, 0]);
});

test('alone, the own box on the ground is the lift nobody gives: it gives no step of the bar back', () => {
  // Alone the only way up is the own box. If it stepped the bar back as a box used for its
  // medicine does, a survivor who is alone would have the first bar every time.
  const s = human({ boxes: 1 });
  const bars = [];
  for (let i = 0; i < 4; i++) {
    rules.goDown(s);
    bars.push(s.bar);
    const r = rules.useBox(s, [s]);
    assert.deepEqual([r.stood, s.health, s.down], [true, 25, false]);
    s.boxes = 1;                                  // another one found on the way
  }
  assert.deepEqual(bars, [40, 25, 12, 12], 'the first, the second, the third and every later time down');
  // On their feet again, a box used for its medicine gives the step back as ever: from the last bar to the one before it.
  assert.equal(s.downs, 4);
  const r = rules.useBox(s, [s]);
  assert.deepEqual([s.downs, s.health, r.bar], [1, 85, 25]);
});

test('canTreat: a box of theirs, on their feet, for somebody else who is hurt and within reach; how hurt they are themselves is not asked', () => {
  const pair = (u, f) => [human({ health: 50, boxes: 1, ...u }), mate('xiaoman', { health: 55, z: -1, ...f })];
  const cases = [
    [{}, {}, true], [{ health: 5 }, {}, true], [{ yaw: Math.PI }, {}, true], [{}, { z: -1.6 }, true],
    [{}, { z: -1.7 }, false], [{}, { health: 60 }, false], [{}, { dead: true }, false],
    [{ boxes: 0 }, {}, false], [{ down: true }, {}, false], [{ dead: true }, {}, false],
  ];
  for (const [u, f, may] of cases) assert.equal(rules.canTreat(...pair(u, f)), may, JSON.stringify([u, f]));
  const [u] = pair({}, {});
  assert.equal(rules.canTreat(u, u), false, 'oneself is another matter (boxTarget)');
  // One who is worse off themselves gives their box all the same, when it is meant for the other (src/campaign/squadlife.js, bring).
  const [g, f] = pair({ health: 12 }, { health: 35 });
  assert.equal(rules.boxTarget(g, [g, f]), g);
  assert.equal(rules.useBox(g, [g, f], f).target, f);
  assert.deepEqual([g.health, f.health, g.boxes], [12, 95, 0]);
});

test('a box used on a friend who is down puts them on their feet', () => {
  const u = human({ health: 100, boxes: 1 });
  const f = mate('xiaoman', { z: -1 });
  rules.goDown(f);
  const r = rules.useBox(u, [u, f]);
  assert.deepEqual([r.target, r.stood, f.down, f.health, u.boxes], [f, true, false, 61, 0]);
});

test('a hold of the box keeps whom it began for, whoever steps under the aim, and the box goes to them; it begins again for another only when they can no longer take it', () => {
  const hold = (u, list, steps) => { let r; for (let i = 0; i < steps; i++) r = rules.work(u, 'box', list, 1 / 60); return r; };
  // The user's own, at 20 health: a hurt friend steps under the aim two seconds in, and stays.
  const u = human({ health: 20, boxes: 1 });
  const f = mate('xiaoman', { health: 15, x: 5, z: 0 });
  assert.equal(rules.heldFor(u), null, 'nothing is held yet');
  assert.equal(hold(u, [u, f], 120).target, u);
  f.x = 0; f.z = -1;
  assert.equal(rules.boxTarget(u, [u, f]), f, 'a hold that began now would be theirs');
  let r = hold(u, [u, f], 1);
  assert.deepEqual([r.target, rules.heldFor(u)], [u, u]);
  assert.ok(r.progress > 0.66, `the ring goes on: ${r.progress}`);
  for (let i = 0; i < 60 && !r.done; i++) r = hold(u, [u, f], 1);
  assert.deepEqual([r.done, r.result.target, u.health, f.health, u.boxes], [true, u, 80, 15, 0]);
  // Theirs: the user turns away from them, and another who is hurt stands under the aim: it is theirs still.
  const v = human({ health: 40, boxes: 2 });
  const g = mate('gou', { health: 30, x: 0, z: -1 });
  const h = mate('he', { health: 10, x: 1, z: 0 });
  assert.equal(hold(v, [v, g, h], 60).target, g);
  v.yaw = -Math.PI / 2;
  assert.equal(rules.boxTarget(v, [v, g, h]), h);
  r = hold(v, [v, g, h], 121);
  assert.deepEqual([r.done, r.result && r.result.target, g.health, h.health, v.health, v.boxes], [true, g, 90, 10, 40, 1]);
  // They can no longer take it: out of reach, at 60 health, dead. The 3 s begin again for whom it is now.
  for (const [why, gone] of [['beyond 1.6 m', (s) => { s.z = -1.7; }], ['at 60 health', (s) => { s.health = 60; }], ['dead', (s) => { s.dead = true; }]]) {
    const w = human({ health: 50, boxes: 1 });
    const k = mate('ke', { health: 30, x: 0, z: -1 });
    assert.equal(hold(w, [w, k], 120).target, k);
    gone(k);
    r = hold(w, [w, k], 1);
    assert.equal(r.target, w, why);
    assert.ok(r.progress < 0.01, `${why}: ${r.progress}`);
    assert.equal(w.boxes, 1, `${why}: nothing was spent`);
  }
  // The user's own is over at full health; let go, it begins anew for whom the aim is on.
  const y = human({ health: 50, boxes: 1 });
  const m = mate('mu', { health: 30, x: 5, z: 0 });
  hold(y, [y, m], 60);
  y.health = 100;
  assert.equal(hold(y, [y, m], 1).target, null);
  y.health = 50;
  hold(y, [y, m], 60);
  rules.stop(y);
  m.x = 0; m.z = -1;
  assert.equal(hold(y, [y, m], 1).target, m);
});

test('dead, and the chapter failed', () => {
  const squad = (flags) => flags.map(([down, dead], i) => (i === 0 ? human({ down, dead }) : mate(`m${i}`, { down, dead })));
  const cases = [
    // survivors as [down, dead], the human first -> failed
    [[[false, false]], null],
    [[[true, false]], null],                                        // alone and down: the bar runs, the pistol works
    [[[false, true]], 'dead'],
    [[[false, false], [true, false], [true, false], [true, false]], null],
    [[[true, false], [true, false], [true, false], [false, false]], null],
    [[[true, false], [true, false], [true, false], [true, false]], 'allDown'],
    [[[true, false], [true, false]], 'allDown'],
    [[[true, false], [false, true], [false, true], [false, true]], null],   // the others dead: the alone rule, not the end
    [[[false, true], [false, false], [false, false], [false, false]], 'dead'],
    [[[false, false], [false, true], [false, true], [false, true]], null],
  ];
  for (const [flags, expected] of cases) assert.equal(rules.failed(squad(flags)), expected, JSON.stringify(flags));
  // Solo, the whole way down: floor, bar, death, failed.
  const s = human();
  const list = [s];
  rules.hurt(s, 100);
  assert.equal(rules.failed(list), null);
  run(list, 39.9);
  assert.equal(rules.failed(list), null);
  run(list, 0.2);
  assert.equal(rules.failed(list), 'dead');
  assert.deepEqual(rules.hurt(s, 50), { dealt: 0, down: false, cost: 0 }, 'the dead take no damage');
});

test('carrying: one box, or as many as the survivor\'s `carry`', () => {
  const s = human();
  assert.equal(rules.takeBox(s), true);
  assert.equal(rules.takeBox(s), false);
  assert.equal(s.boxes, 1);
  const strong = mate('shitou', { carry: 2 });
  assert.deepEqual([rules.takeBox(strong), rules.takeBox(strong), rules.takeBox(strong), strong.boxes], [true, true, false, 2]);
  assert.equal(rules.takeBox(human({ dead: true })), false);
});

test('a shelter gives everybody\'s bar back whole: the next fall is the first; it stands nobody up, gives no health, and leaves a bar that runs as it is', () => {
  const s = human({ downs: 3, health: 40 });
  const dead = mate('hui', { dead: true, health: 0, downs: 2 });
  const lying = mate('zhou', { downs: 1 });
  rules.goDown(lying);
  assert.deepEqual([lying.downs, lying.bar], [2, 25]);
  rules.update(5, [lying]);
  rules.shelter([s, dead, lying]);
  assert.deepEqual([s.downs, s.health, s.down], [0, 40, false]);
  assert.deepEqual([dead.dead, dead.health, dead.downs], [true, 0, 0]);
  assert.deepEqual([lying.down, lying.health, lying.downs, lying.bar, lying.barMax], [true, 1, 0, 20, 25]);
  rules.goDown(s);
  assert.equal(s.bar, 40);
  lying.x = s.x; lying.z = s.z;
  s.down = false;
  assert.equal(rules.lift(s, lying), true);
  rules.goDown(lying);
  assert.equal(lying.bar, 40, 'and theirs, once they have been lifted');
});

test('a checkpoint: what is stored is plain data, and a restart gives at least 60 health, on the feet, and the dead back', () => {
  const s = human({ health: 12.4, downs: 2, boxes: 1 });
  const m = mate('xiaoman', { health: 0, dead: true, downs: 1, boxes: 0 });
  const stored = rules.store([s, m]);
  assert.deepEqual(stored, [
    { id: 'human', health: 12, downs: 2, boxes: 1, dead: false },
    { id: 'xiaoman', health: 0, downs: 1, boxes: 0, dead: true },
  ]);
  assert.deepEqual(JSON.parse(JSON.stringify(stored)), stored);
  // Later the run is lost: both are restored into fresh records.
  const a = human({ health: 1, down: true, bar: 3, downs: 3, boxes: 0 });
  const b = mate('xiaoman', { dead: true, health: 0 });
  rules.restore([a, b], stored);
  assert.deepEqual([a.health, a.downs, a.boxes, a.down, a.dead, a.bar], [60, 2, 1, false, false, 0]);
  assert.deepEqual([b.health, b.downs, b.boxes, b.down, b.dead], [60, 1, 0, false, false]);
  assert.equal(CONFIG.campaign.rules.resumeHealth, 60);
  // What was stored of one who lay on the ground (1 health, the bar running) restores the same way:
  // standing, with the least a start gives, and the times down that pick the next bar as they were.
  const lying = human({ health: 1, down: true, bar: 17, downs: 2, boxes: 0 });
  const kept = rules.store([lying]);
  assert.deepEqual(kept, [{ id: 'human', health: 1, downs: 2, boxes: 0, dead: false }]);
  const up = human();
  rules.restore([up], kept);
  assert.deepEqual([up.health, up.down, up.bar, up.downs], [60, false, 0, 2]);
  rules.goDown(up);
  assert.equal(up.bar, 12, 'the third time down: the third bar');
  const healthy = human();
  rules.restore([healthy], [{ id: 'human', health: 88, downs: 0, boxes: 5, dead: false }]);
  assert.deepEqual([healthy.health, healthy.boxes], [88, 1], 'health above 60 is kept; boxes are cut to what can be carried');
  // The caller may name another least: all there is (the chapter's start), or less.
  rules.restore([healthy], [{ id: 'human', health: 30, downs: 0, boxes: 0, dead: false }], Infinity);
  assert.equal(healthy.health, 100);
  rules.restore([healthy], [{ id: 'human', health: 30, downs: 0, boxes: 0, dead: false }], 25);
  assert.equal(healthy.health, 30);
  rules.restore([healthy], null);
  assert.deepEqual([healthy.health, healthy.downs, healthy.boxes], [100, 0, 0], 'without data: a fresh survivor');
});
