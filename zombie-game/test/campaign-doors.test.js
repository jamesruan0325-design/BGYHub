// Tests in Node of what shuts and opens a chapter's way: USE and the stand-still ring
// (src/campaign/use.js), the shutters (src/campaign/doors.js), the gate's clock and its event
// (src/campaign/events.js), the loudspeaker as a target (src/campaign/targets.js), and the bots'
// habits for all of them (src/campaign/bot/). The pure functions are asked directly, with tables
// of cases; the parts run in the real campaign, with the real chapter and the real horde, against
// a stand-in for the rest of the game: a canvas that draws nothing and a player whom the test
// moves by hand or by the controls a bot writes.
//
// What it pins: what is in reach, which thing first, when the ring begins, breaks and is full;
// a chain takes three seconds, the control box one second of the use control and never starts by
// standing still; the first shutter is shut until its chain is worked, and opening it starts the
// chapter's clock and the director in the same step; the last shutter refuses while the player
// is outside, and closing it finishes the chapter; the gate's four steps, its notices, the hold
// that never ends before step 2, the clock that only a step of the run moves; the loudspeaker's
// 60 health, its 15 seconds, once, and no notice after; and both bots through the whole chapter.
// Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CONFIG } from '../src/config.js';
import { createEvents } from '../src/events.js';
import { createGames } from '../src/games.js';
import { createZombies } from '../src/zombies.js';
import { mulberry32 } from '../src/mathutil.js';
import { USE_ORDER, createRing, inReach, namesNew, resetRing, stepRing } from '../src/campaign/use.js';
import { createGateClock, gateRemaining, silenceSpeaker, startGate, stepGateClock } from '../src/campaign/events.js';
import { withTargets, squareOn, rayThroughSquare } from '../src/campaign/targets.js';
import { compileLevel } from '../src/campaign/level.js';
import { LEVEL } from '../src/campaign/levels/c1-oldstreet.js';
import { createPacing, gateHold } from '../src/campaign/pacing.js';
import { STRINGS } from '../src/lang/campaign.js';

// The arena's kit and the drums paint textures on a canvas: in Node one that takes every call.
const paint = new Proxy({}, { get: (o, k) => (k in o ? o[k] : () => paint), set: (o, k, v) => { o[k] = v; return true; } });
if (typeof globalThis.document === 'undefined') {
  globalThis.document = { createElement: () => ({ width: 0, height: 0, style: {}, getContext: () => paint }) };
}
const { createCampaign, PARTS } = await import('../src/campaign/index.js');

const STEP = 1 / 60;
const R = CONFIG.campaign.rules;

/**
 * A scene of one survivor: runs `scene` with the squad's size at 1 (it is read when a run is
 * entered), whatever the game ships, and puts the number back.
 */
function alone(scene) {
  const S = CONFIG.campaign.squad;
  const size = S.size;
  S.size = 1;
  try { return scene(); } finally { S.size = size; }
}
/**
 * The chapter in its form that ends in the waiting hall (CONFIG.campaign.yard 0): what a last shutter does when the
 * chapter ends behind it. The form the game ships goes on to the bus: test/campaign-yard.test.js, test/campaign-bus.test.js.
 */
function endsInTheHall(scene) {
  const C = CONFIG.campaign;
  const was = C.yard;
  C.yard = 0;
  try { return scene(); } finally { C.yard = was; }
}
const G = CONFIG.campaign.events.gate;
const MATERIALS = ['concrete', 'metal', 'wood', 'paint', 'matte', 'glow', 'signGlow', 'signLit', 'signFlicker'];
const HEARD = ['campaign:door', 'campaign:use', 'campaign:ring', 'campaign:gate', 'campaign:notice', 'campaign:speaker', 'campaign:state', 'campaign:spawn'];
const near = (a, b, slack = 2 * STEP) => Math.abs(a - b) <= slack + 1e-9;

// ---- the ring: a table of cases -----------------------------------------------------------------------

const CHAIN = { id: 'chain', kind: 'chain', x: 0, z: 0, time: R.chainTime, still: true };
const BOX = { id: 'box', kind: 'event', x: 0, z: 0, time: R.eventUseTime, still: false };

/**
 * Play a script against the ring: `moves` is a list of [seconds, {x, z, use, vx, things}], each
 * held for its seconds; vx walks the body along x at that many metres a second. Returns what
 * happened: when things were done, how the ring stood at the end, and its greatest progress.
 */
function play(things, moves, ring = createRing()) {
  const me = { x: 0, z: 0, speed: 0, use: false };
  const done = [];
  let t = 0;
  let last = null;
  let most = 0;
  let began = null;
  for (const [seconds, m] of moves) {
    if (m.x !== undefined) me.x = m.x;
    if (m.z !== undefined) me.z = m.z;
    if (m.things) things = m.things;
    me.use = !!m.use;
    if (m.reset) resetRing(ring);
    for (let i = 0, n = Math.round(seconds / STEP); i < n; i++) {
      me.speed = Math.abs(m.vx || 0);
      me.x += (m.vx || 0) * STEP;
      t += STEP;
      const r = stepRing(R, ring, things, me, STEP);
      if (r.by && began === null) began = t;
      if (!r.by) began = r.done ? began : null;
      if (r.done) done.push([r.done.id, Math.round(t * 1000) / 1000, r.by]);
      most = Math.max(most, r.progress);
      last = { thing: r.thing ? r.thing.id : null, by: r.by, progress: r.progress };
    }
  }
  return { done, last, most, began, ring };
}

test('ring: the numbers are the design\'s, and the kinds are in the order of its table', () => {
  assert.deepEqual([R.useRange, R.still.speed, R.still.delay, R.still.leave, R.chainTime, R.eventUseTime], [1.6, 0.5, 0.4, 1.0, 3, 1]);
  // ('mate' is the design's "lift": a companion on the ground.)
  assert.deepEqual(USE_ORDER, ['kick', 'mate', 'fuse', 'chain', 'event']);
});

test('ring: what is in reach is what lies within 1.6 m, wherever the body looks', () => {
  const rows = [
    // x of the body, z, in reach?
    [0, 0, true], [1.6, 0, true], [0, -1.6, true], [1.13, 1.13, true],
    [1.61, 0, false], [1.14, 1.14, false], [0, 5, false],
  ];
  for (const [x, z, expected] of rows) {
    assert.equal(inReach(R, [CHAIN], x, z) === CHAIN, expected, `a body at ${x}, ${z}`);
    // The decision has no input for where the body looks or what its hands do with a gun.
    const r = stepRing(R, createRing(), [CHAIN], { x, z, speed: 0, use: true, yaw: 2, aiming: true, firing: true }, STEP);
    assert.equal(r.thing === CHAIN, expected);
  }
  assert.equal(inReach(R, [], 0, 0), null);
});

test('ring: when several things are in reach the first is the table\'s, then the nearest', () => {
  const at = (kind, x, id = kind) => ({ id, kind, x, z: 0, time: 1, still: true });
  const rows = [
    // the things, the one that is worked
    [[at('chain', 0.2), at('mate', 1.5)], 'mate'],
    [[at('mate', 0.1), at('kick', 1.5)], 'kick'],
    [[at('chain', 0.1), at('fuse', 1.2)], 'fuse'],
    [[at('event', 0.1), at('chain', 1.4)], 'chain'],
    [[at('event', 0.3), at('fuse', 1.0), at('mate', 1.2), at('kick', 1.5), at('chain', 0.5)], 'kick'],
    [[at('chain', 1.0, 'far'), at('chain', 0.4, 'near')], 'near'],
    [[at('chain', 0.4, 'first'), at('chain', -0.4, 'second')], 'first'],
    [[at('mate', 1.7), at('chain', 1.0)], 'chain'],                       // a lift out of reach does not count
    [[at('nonsense', 0.1), at('event', 1.0)], 'event'],                   // a kind the table does not have comes last
  ];
  for (const [things, expected] of rows) {
    assert.equal(inReach(R, things, 0, 0).id, expected, things.map((t) => `${t.id}@${t.x}`).join(' '));
  }
});

test('ring: while it runs, the one it runs for stays the one in reach though another of its kind comes nearer; one of an earlier kind still takes it; let go, the nearest is', () => {
  const at = (id, x, kind = 'mate') => ({ id, kind, x, z: 0, time: R.liftTime, still: true });
  const held = { x: 0, z: 0, use: true };
  // Two who lie side by side and change places every step, as two who crawl and push each other do.
  const ring = createRing();
  const me = { x: 0, z: 0, speed: 0, use: true };
  const names = new Set();
  let done = null;
  for (let i = 0; i < 200 && !done; i++) {
    const r = stepRing(R, ring, i % 2 ? [at('a', 1.1), at('b', 1.0)] : [at('a', 1.0), at('b', 1.1)], me, STEP);
    names.add(r.thing.id);
    if (r.done) done = [r.done.id, i + 1];
  }
  assert.deepEqual([...names], ['a'], 'one name from the first step to the last');
  assert.deepEqual(done, ['a', 180], 'and the ring is full after its 3 s');
  const rows = [
    ['the other comes nearer: it goes on', [[1, { ...held, things: [at('a', 1.0), at('b', 1.2)] }], [2.1, { ...held, things: [at('a', 1.0), at('b', 0.2)] }]], [['a', 3, 'use']]],
    ['by standing too', [[1.4, { x: 0, z: 0, things: [at('a', 1.0), at('b', 1.2)] }], [2.1, { things: [at('a', 1.0), at('b', 0.2)] }]], [['a', 3.4, 'still']]],
    ['out of reach it is let go: the other from nothing', [[1, { ...held, things: [at('a', 1.0), at('b', 1.2)] }], [3.1, { ...held, things: [at('a', 1.7), at('b', 0.2)] }]], [['b', 4, 'use']]],
    ['one who has to be kicked free comes before it', [[1, { ...held, things: [at('a', 0.4)] }], [3.1, { ...held, things: [at('a', 0.4), at('k', 1.5, 'kick')] }]], [['k', 4, 'use']]],
    ['let go for a moment: the nearest', [[1, { x: 0, z: 0, use: true, vx: 0, things: [at('a', 1.0), at('b', 1.2)] }], [STEP, { x: 0, vx: 1, things: [at('a', 1.0), at('b', 0.2)] }], [3.1, { ...held, vx: 0 }]], [['b', 4.017, 'use']]],
  ];
  for (const [name, moves, expected] of rows) {
    const r = play([], moves);
    assert.equal(r.done.length, expected.length, `${name}: ${JSON.stringify(r.done)}`);
    expected.forEach(([id, t, by], i) => assert.ok(r.done[i][0] === id && r.done[i][2] === by && near(r.done[i][1], t, 2 * STEP), `${name}: ${JSON.stringify(r.done)}`));
  }
  assert.equal(inReach(R, [at('a', 1.0), at('b', 0.2)], 0, 0, { id: 'a', by: null }).id, 'b', 'an empty ring holds nobody');
});

test('ring: a table of cases for how the ring begins, fills, breaks and is full', () => {
  const still = { x: 1, z: 0 };
  const rows = [
    { name: 'standing still beside a chain: it begins after 0.4 s and is full 3 s later',
      moves: [[4, still]], done: [['chain', 3.4, 'still']] },
    { name: 'the use control held at a chain: no wait, 3 s',
      moves: [[4, { ...still, use: true }]], done: [['chain', 3, 'use'], ] , also: (r) => assert.ok(r.last.by === 'use' && r.last.progress > 0.3, 'held on, a second ring is filling') },
    { name: 'the use control held at the control box: 1 s',
      things: [BOX], moves: [[1.5, { ...still, use: true }]], done: [['box', 1, 'use']] },
    { name: 'standing still at the control box never starts it',
      things: [BOX], moves: [[20, still]], done: [], last: { thing: 'box', by: null, progress: 0 }, most: 0 },
    { name: 'walking past a chain at 2 m/s: in reach for a while, and no ring',
      moves: [[2, { x: -2, z: 0.5, vx: 2 }]], done: [], most: 0 },
    { name: 'at exactly 0.5 m/s the body is not standing still',
      moves: [[3, { x: -0.7, z: 0.5, vx: 0.5 }]], done: [], most: 0 },
    { name: 'creeping at 0.3 m/s: 3 s are 0.9 m, less than the metre that breaks it',
      moves: [[4, { x: -0.6, z: 0.3, vx: 0.3 }]], done: [['chain', 3.4, 'still']] },
    { name: 'creeping at 0.45 m/s: a metre from where it began the ring breaks, and begins again',
      moves: [[2.7, { x: -1.2, z: 0.3, vx: 0.45 }]], done: [], also: (r) => assert.ok(r.most > 0.7 && r.most < 0.76 && r.last.progress < 0.1, `it got to ${r.most.toFixed(2)} and stands at ${r.last.progress.toFixed(2)}`) },
    { name: 'the use control let go at 0.9 s of the control box: empty again, and a whole second more',
      things: [BOX], moves: [[0.9, { ...still, use: true }], [0.2, still], [1.1, { ...still, use: true }]], done: [['box', 2.1, 'use']] },
    { name: 'the use control let go at a chain while standing: the two ways fill one ring, and it goes on',
      moves: [[2, { ...still, use: true }], [1.2, still]], done: [['chain', 3, 'still']] },
    { name: 'the use control pressed during a ring begun by standing: it goes on',
      moves: [[2, still], [1.6, { ...still, use: true }]], done: [['chain', 3.4, 'use']] },
    { name: 'stepping out of reach empties the ring',
      moves: [[2, still], [0.5, { x: 3, z: 0 }], [2, still]], done: [], also: (r) => assert.ok(r.last.progress > 0.5 && r.last.progress < 0.7) },
    { name: 'who was standing when the thing came into reach need not stand a second time',
      things: [], moves: [[1, still], [3.1, { ...still, things: [CHAIN] }]], done: [['chain', 4, 'still']] },
    { name: 'a thing that refuses is in reach and its ring stays empty, by the control and by standing',
      things: [{ ...CHAIN, blocked: 'outside' }], moves: [[5, { ...still, use: true }], [5, still]], done: [], last: { thing: 'chain', by: null, progress: 0 }, most: 0 },
    { name: 'a thing that stops refusing is worked from zero',
      things: [{ ...CHAIN, blocked: 'outside' }], moves: [[5, still], [3.1, { ...still, things: [CHAIN] }]], done: [['chain', 8, 'still']] },
    { name: 'a thing of an earlier kind coming into reach takes the ring, from zero',
      moves: [[2, still], [3.2, { ...still, things: [CHAIN, { id: 'friend', kind: 'mate', x: 0, z: 1, time: R.liftTime, still: true }] }]], done: [['friend', 5, 'still']] },
    { name: 'after a pause the ring starts from zero, and so does the standing',
      moves: [[2, still], [3.3, { ...still, reset: true }], [0.2, still]], done: [['chain', 5.4, 'still']] },
    { name: 'a full ring is empty again: a thing that stays is worked a second time',
      moves: [[7, still]], done: [['chain', 3.4, 'still'], ['chain', 6.4, 'still']] },
  ];
  for (const row of rows) {
    const r = play(row.things || [CHAIN], row.moves);
    assert.equal(r.done.length, row.done.length, `${row.name}: ${JSON.stringify(r.done)}`);
    row.done.forEach(([id, at, by], i) => {
      assert.equal(r.done[i][0], id, row.name);
      assert.ok(near(r.done[i][1], at), `${row.name}: done at ${r.done[i][1]} s, expected ${at}`);
      assert.equal(r.done[i][2], by, row.name);
    });
    if (row.last) assert.deepEqual(r.last, row.last, row.name);
    if (row.most !== undefined) assert.equal(r.most, row.most, row.name);
    if (row.also) row.also(r);
  }
  // A step of no time moves nothing.
  const ring = createRing();
  const me = { x: 1, z: 0, speed: 0, use: true };
  stepRing(R, ring, [BOX], me, 0.5);
  assert.equal(stepRing(R, ring, [BOX], me, 0).progress, 0.5);
  assert.equal(stepRing(R, ring, [BOX], me, -1).progress, 0.5);
});

test('ring: a thing that names somebody new while its ring runs begins it again from nothing; a name less, the same names or none change nothing', () => {
  const news = [[null, null, false], [null, 'hui', true], ['hui', 'hui', false], ['hui', null, false], ['hui', 'hui,shitou', true], ['hui,shitou', 'shitou', false], ['hui', 'shitou', true], ['hui,shitou', 'shitou,hui', false]];
  for (const [was, who, expected] of news) assert.equal(namesNew(was, who), expected, `${was} -> ${who}`);
  const me = { x: 0, z: 0, speed: 0, use: true };
  const named = (who) => [{ ...BOX, who }];
  /** Held for half its time under one name, then under the other until it is done: the seconds after the change. */
  const after = (was, who) => {
    const ring = createRing();
    for (let i = 0; i < 30; i++) stepRing(R, ring, named(was), me, STEP);
    let again = 0;
    for (let i = 1; i < 200; i++) {
      const r = stepRing(R, ring, named(who), me, STEP);
      again += r.again ? 1 : 0;
      if (r.done) return [again, i];
    }
    return null;
  };
  const whole = Math.round(R.eventUseTime / STEP);
  for (const [was, who, expected] of news) assert.deepEqual(after(was, who), expected ? [1, whole] : [0, whole - 30], `${was} -> ${who}`);
  // Two things that name different people are two rings, as they were.
  const ring = createRing();
  stepRing(R, ring, [{ id: 'a', kind: 'mate', x: 1, z: 0, time: 3, still: true, who: 'hui' }], me, 1);
  const r = stepRing(R, ring, [{ id: 'b', kind: 'mate', x: 1, z: 0, time: 3, still: true, who: 'shitou' }], me, STEP);
  assert.deepEqual([r.thing.id, r.again, Math.abs(r.progress - STEP / 3) < 1e-9], ['b', false, true]);
});

// ---- the gate's clock ------------------------------------------------------------------------------------

/** Run a clock for `seconds` in steps of a sixtieth; `on(t, ticked)` hears every step. */
function runClock(clock, seconds, beyond, on) {
  for (let i = 0, n = Math.round(seconds / STEP); i < n; i++) {
    const t = stepGateClock(G, clock, STEP, typeof beyond === 'function' ? beyond(clock) : beyond);
    if (on) on(clock, t);
  }
}

test('gate clock: the numbers are the design\'s', () => {
  assert.deepEqual([G.steps, G.stepTime, G.stepWidth, G.passFrom, G.noticeEvery, G.speaker.health, G.speaker.saves], [4, 15, 2, 2, 15, 60, 15]);
  assert.ok(G.slide > 0 && G.slide <= 2, 'the leaves slide for a second or two');
});

test('gate clock: nothing moves it before the control box is used, and it starts once', () => {
  const clock = createGateClock(60);
  runClock(clock, 30, true);
  assert.deepEqual([clock.state, clock.elapsed, clock.step, clock.hold, gateRemaining(clock)], ['idle', 0, 0, false, 60]);
  assert.equal(startGate(clock), true);
  assert.deepEqual([clock.state, clock.hold], ['running', true]);
  assert.equal(startGate(clock), false, 'it cannot be started twice');
  runClock(clock, 70, false);
  assert.equal(startGate(clock), false, 'nor again when it stands open');
});

test('gate clock: four steps of 15 s, a notice at 15, 30 and 45 s, and the hold ends when the time is up', () => {
  const clock = createGateClock(60);
  startGate(clock);
  const log = [];
  runClock(clock, 70, false, (c, t) => {
    if (t.step) log.push(['step', t.step, Math.round(c.elapsed * 100) / 100]);
    if (t.notice) log.push(['notice', t.notice, Math.round(c.elapsed * 100) / 100]);
    if (t.ended) log.push(['end', t.ended, Math.round(c.elapsed * 100) / 100]);
    if (t.open) log.push(['open', c.step, Math.round(c.elapsed * 100) / 100]);
  });
  assert.deepEqual(log, [
    ['step', 1, 15], ['notice', 1, 15], ['step', 2, 30], ['notice', 2, 30], ['step', 3, 45], ['notice', 3, 45],
    ['step', 4, 60], ['end', 'time', 60], ['open', 4, 60],
  ]);
  assert.deepEqual([clock.state, clock.hold, clock.ended, clock.elapsed, gateRemaining(clock), clock.notices], ['over', false, 'time', 60, 0, 3]);
});

test('gate clock: the hold never ends before step 2, whoever is beyond the gate; from step 2 on it ends at once', () => {
  // Beyond the gate from the first moment: the hold lasts until step 2 begins.
  const clock = createGateClock(60);
  startGate(clock);
  let ended = null;
  runClock(clock, 60, true, (c, t) => {
    if (t.ended && ended === null) ended = [t.ended, c.elapsed, c.step];
    if (c.elapsed < G.passFrom * G.stepTime - 1e-6) assert.equal(c.hold, true, `at ${c.elapsed.toFixed(2)} s the hold is on`);
  });
  assert.deepEqual([ended[0], ended[2]], ['passed', 2]);
  assert.ok(near(ended[1], 30, STEP), `it ended at ${ended[1]} s`);
  // The motor runs on to the last step, with no notice after the hold.
  assert.deepEqual([clock.state, clock.step, clock.notices, clock.ended], ['over', 4, 1, 'passed']);

  // Every moment of going beyond, in steps of half a second: the end is never before 30 s, and at once after it.
  for (let at = 0; at < 60; at += 0.5) {
    const c = createGateClock(60);
    startGate(c);
    let endedAt = null;
    let why = null;
    runClock(c, 61, (k) => k.elapsed >= at, (k, t) => { if (t.ended && endedAt === null) { endedAt = k.elapsed; why = t.ended; } });
    const expected = Math.max(at, G.passFrom * G.stepTime);
    assert.ok(endedAt >= G.passFrom * G.stepTime - 1e-6, `beyond at ${at} s: the hold ended at ${endedAt} s`);
    assert.ok(near(endedAt, expected, 2 * STEP), `beyond at ${at} s: ended at ${endedAt}, expected ${expected}`);
    assert.equal(why, 'passed');
  }
  // Coming back does not start the hold again.
  const back = createGateClock(60);
  startGate(back);
  runClock(back, 31, true);
  runClock(back, 10, false);
  assert.deepEqual([back.hold, back.ended, back.notices], [false, 'passed', 1]);
});

test('gate clock: only a step moves it: a pause of any length in step 2 changes the remaining time by nothing', () => {
  const clock = createGateClock(60);
  startGate(clock);
  runClock(clock, 36, false);
  assert.equal(clock.step, 2);
  const before = gateRemaining(clock);
  assert.ok(near(before, 24, STEP));
  // A paused game steps nothing (main.js); a step of no time, or of a time that is not one, is no step either.
  for (const dt of [0, -1, NaN]) stepGateClock(G, clock, dt, false);
  assert.equal(gateRemaining(clock), before);
  runClock(clock, 5, false);
  assert.ok(near(gateRemaining(clock), before - 5, 1e-9), 'five seconds of steps are five seconds');
  // A long frame is no more than its time.
  stepGateClock(G, clock, 0.25, false);
  assert.ok(near(gateRemaining(clock), before - 5.25, 1e-9));
});

test('gate clock: the loudspeaker shot out takes 15 s off the remaining time, once, and no notice follows', () => {
  const clock = createGateClock(60);
  startGate(clock);
  runClock(clock, 20, false);
  assert.deepEqual([clock.step, clock.notices], [1, 1]);
  const before = gateRemaining(clock);
  assert.equal(silenceSpeaker(G, clock), 15);
  assert.ok(near(gateRemaining(clock), before - 15, 1e-9));
  assert.equal(silenceSpeaker(G, clock), 0, 'once');
  assert.ok(near(gateRemaining(clock), before - 15, 1e-9));
  // The clock has jumped over 30 s: step 2 begins at the next step, and the notice of 30 s is not played.
  const t = stepGateClock(G, clock, STEP, false);
  assert.deepEqual([t.step, t.notice, clock.step], [2, 0, 2]);
  let notices = 0;
  let endedAt = 0;
  let ran = 20 + STEP;
  runClock(clock, 40, false, (c, k) => { ran += STEP; if (k.notice) notices += 1; if (k.ended) endedAt = ran; });
  assert.equal(notices, 0);
  assert.equal(clock.notices, 1);
  assert.ok(near(endedAt, 45, 2 * STEP), `the hold ended ${endedAt} s after the start`);
  assert.equal(clock.saved, 15);

  // Late: no more is taken off than is left.
  const late = createGateClock(60);
  startGate(late);
  runClock(late, 50, false);
  assert.ok(near(silenceSpeaker(G, late), 10, STEP));
  assert.equal(gateRemaining(late), 0);
  // Before the start: the gate starts with the seconds gone, at its first step.
  const early = createGateClock(60);
  assert.equal(silenceSpeaker(G, early), 15);
  assert.deepEqual([early.state, gateRemaining(early)], ['idle', 45]);
  runClock(early, 5, false);
  assert.equal(gateRemaining(early), 45, 'still idle');
  startGate(early);
  assert.equal(stepGateClock(G, early, STEP, false).step, 1);
  // After the gate stands open: nothing to save.
  const over = createGateClock(60);
  startGate(over);
  runClock(over, 61, false);
  assert.equal(silenceSpeaker(G, over), 0);
});

// ---- the targets -------------------------------------------------------------------------------------------

test('targets: a drum set that answers for a target too: the nearer wins, 60 health, blasts by distance, reset', () => {
  const calls = [];
  const drumHit = { dist: 0, point: new THREE.Vector3(), normal: new THREE.Vector3(), barrel: { pos: { x: 0, z: 5 } } };
  let drumAt = null;
  const drums = {
    list: [1, 2, 3],
    reset() { calls.push('reset'); },
    update() { calls.push('update'); },
    raycast(origin, dir, max) { if (drumAt === null || drumAt > max) return null; drumHit.dist = drumAt; return drumHit; },
    damage(b, amount) { calls.push(`damage ${amount}`); },
    damageRadius(p, r, a) { calls.push(`radius ${r} ${a}`); },
    overlaps: () => 'drums.overlaps',
    setActive(on) { calls.push(`active ${on}`); },
  };
  const set = withTargets(drums);
  const hits = [];
  const target = set.addTarget({ id: 'horn', kind: 'speaker', box: { minX: -1, maxX: 1, minY: 5, maxY: 6, minZ: 9, maxZ: 10 }, health: 60, hit: (t, amount) => hits.push([amount, t.health, t.alive]) });
  assert.equal(set.list, drums.list, 'what it does not answer itself is the drums\' own');
  assert.equal(set.overlaps(), 'drums.overlaps');
  set.update();
  assert.deepEqual([target.pos, target.x, target.y, target.z, target.health, target.alive], [undefined, 0, 5.5, 9.5, 60, true]);

  const eye = new THREE.Vector3(0, 1.66, 0);
  const up = new THREE.Vector3(0, 5.5 - 1.66, 9).normalize();
  // Put away with the drums: nothing is found.
  assert.equal(set.raycast(eye, up, 50), null);
  set.damage(target, 30);
  assert.equal(target.health, 60);
  set.setActive(true);
  const found = set.raycast(eye, up, 50);
  assert.equal(found.barrel, target);
  assert.ok(Math.abs(found.dist - Math.hypot(5.5 - 1.66, 9)) < 0.01 && Math.abs(found.point.z - 9) < 1e-6 && found.normal.z === -1);
  assert.equal(set.raycast(eye, up, 5), null, 'beyond the range of the shot');
  assert.equal(set.raycast(eye, new THREE.Vector3(0, 0, 1), 50), null, 'a level shot passes under it');
  // A drum on the same line: the nearer of the two is what the shot finds.
  drumAt = 4;
  assert.equal(set.raycast(eye, up, 50), drumHit);
  drumAt = 30;
  assert.equal(set.raycast(eye, up, 50).barrel, target);
  drumAt = null;

  set.damage(target, 34);
  set.damage(target, 25.9);
  assert.deepEqual([target.health > 0, target.alive], [true, true], '59.9 of 60');
  set.damage(drumHit.barrel, 34);
  assert.equal(calls.includes('damage 34'), true, 'a drum\'s damage goes to the drums');
  set.damage(target, 0.2);
  assert.deepEqual([target.health, target.alive], [0, false]);
  set.damage(target, 50);
  assert.equal(hits.length, 3, 'what is out takes no more');
  assert.deepEqual(hits[2].slice(1), [0, false]);
  assert.equal(set.raycast(eye, up, 50), null, 'and stops no shot');

  set.reset();
  assert.deepEqual([target.health, target.alive, calls.includes('reset')], [60, true, true]);
  // A blast 3.5 m under it with a radius of 7: 1 - 0.85 x 3.5 / 7 of its damage; the drums hear of every blast.
  set.damageRadius({ x: 0, y: 1.5, z: 9.5 }, 7, 100);
  assert.ok(Math.abs(target.health - (60 - 57.5)) < 1e-9, `${target.health}`);
  set.damageRadius({ x: 0, y: 1.5, z: 20 }, 7, 100);
  assert.ok(Math.abs(target.health - 2.5) < 1e-9, 'out of the blast');
  assert.equal(calls.filter((c) => c.startsWith('radius')).length, 2);
});

test('targets (E-7): a target with a second shape is found where the nearer of the two is met; with a least, a shot takes the least or what its pellets come to, once; a blast is a shot by itself', () => {
  const drums = { list: [], reset() {}, update() {}, raycast: () => null, damage() {}, damageRadius() {}, overlaps: () => false, setActive() {} };
  const set = withTargets(drums);
  let wideAt = -1;
  let least = 0;
  const asked = [];
  const hits = [];
  const target = set.addTarget({
    id: 'horn', kind: 'speaker', box: { minX: -1, maxX: 1, minY: 5, maxY: 6, minZ: 9, maxZ: 10 }, health: 60,
    hit: (t, amount) => hits.push(amount),
    wide: (origin, dir, maxDist) => { asked.push(maxDist); return wideAt >= 0 && wideAt <= maxDist ? wideAt : -1; },
    least: () => least,
  });
  set.setActive(true);
  const eye = new THREE.Vector3(0, 1.66, 0);
  const up = new THREE.Vector3(0, 5.5 - 1.66, 9).normalize();
  const level = new THREE.Vector3(0, 0, 1);
  const boxAt = Math.hypot(5.5 - 1.66, 9);

  // No second shape just now: the box, as ever.
  assert.ok(Math.abs(set.raycast(eye, up, 50).dist - boxAt) < 0.01);
  assert.equal(set.raycast(eye, level, 50), null);
  // The second shape where the box is not: found there, facing the shot.
  wideAt = 7;
  const flat = set.raycast(eye, level, 50);
  assert.deepEqual([flat.barrel, flat.dist, flat.point.z, flat.normal.z], [target, 7, 7, -1]);
  assert.equal(set.raycast(eye, level, 6.9), null, 'beyond the range of the shot');
  // Both on one line: the nearer.
  assert.equal(set.raycast(eye, up, 50).dist, 7);
  wideAt = 30;
  const boxed = set.raycast(eye, up, 50);
  assert.ok(Math.abs(boxed.dist - boxAt) < 0.01 && boxed.normal.z === -1, 'the box is nearer: its own face');
  assert.ok(asked.every((max) => max <= 50), 'the shape is asked no farther than the shot reaches');

  // Without a least a shot takes what it gives (a mouse page).
  for (let i = 0; i < 9; i++) set.damage(target, 2);
  set.shotOver();
  assert.deepEqual([target.health, hits.length], [42, 9]);
  target.reset();
  hits.length = 0;

  // A least of 20. Nine weak pellets of one cartridge: 20, once.
  least = 20;
  for (let i = 0; i < 9; i++) set.damage(target, 2);
  assert.deepEqual([target.health, hits], [40, [20]], 'nine pellets of 2 are one shot: the least, not nine times it');
  set.shotOver();
  // Nine stronger ones, 36 together: the shot takes 36, the first pellet 20 of it.
  for (let i = 0; i < 9; i++) set.damage(target, 4);
  assert.equal(target.health, 4);
  assert.deepEqual(hits.slice(1), [20, 4, 4, 4, 4]);
  set.shotOver();
  // The third shot, of anything, puts it out; what is out takes no more.
  set.damage(target, 0.5);
  assert.deepEqual([target.health, target.alive, hits[hits.length - 1]], [0, false, 20]);
  set.damage(target, 50);
  assert.equal(hits.length, 7);

  // Three shots of the weakest thing are enough, and two are not.
  target.reset();
  for (let shot = 1; shot <= 3; shot++) {
    set.damage(target, 0.01);
    set.shotOver();
    assert.deepEqual([target.health, target.alive], [60 - 20 * shot, shot < 3]);
  }
  // A blast is a shot by itself, and leaves the tally of a shot alone.
  target.reset();
  set.damage(target, 1);                                       // a shot's first pellet: 20
  set.damageRadius({ x: 0, y: 1.5, z: 9.5 }, 7, 10);           // 5.75 by distance: the least
  assert.equal(target.health, 20);
  set.damage(target, 1);                                       // the same shot's second pellet: nothing more
  assert.equal(target.health, 20);
  set.damageRadius({ x: 0, y: 1.5, z: 9.5 }, 7, 60);           // 34.5 by distance: more than the least
  assert.deepEqual([target.health, target.alive], [0, false]);
  // The tally of a shot does not outlive a reset.
  target.reset();
  set.damage(target, 1);
  assert.equal(target.health, 40);
});

test('targets (E-7): the square a mark stands as on the screen is the camera\'s own picture of it, 44 px at least; a ray is in it or out of it to the half pixel', () => {
  const W = 844; const H = 390;
  const camera = new THREE.PerspectiveCamera(75, W / H, 0.05, 300);
  camera.rotation.order = 'YXZ';
  const B = { size: 1.5, min: 44, max: 64 };
  const at = { x: 9, y: 5.5, z: -229 };
  const sq = { x: 0, y: 0, size: 0, depth: 0 };
  const cases = [
    // where the eye is, and how far off the mark the view is turned (yaw, pitch; radians)
    [[5.5, 1.66, -229.4], 0.05, -0.2], [[-6, 1.66, -229], -0.1, 0.02], [[0, 1.66, -215], 0.3, 0.1], [[-13, 1.66, -203], 0, 0], [[13, 0.55, -202], -0.2, -0.05],
  ];
  for (const [eye, offYaw, offPitch] of cases) {
    const dx = at.x - eye[0]; const dy = at.y - eye[1]; const dz = at.z - eye[2];
    camera.position.set(eye[0], eye[1], eye[2]);
    camera.rotation.set(Math.atan2(dy, Math.hypot(dx, dz)) + offPitch, Math.atan2(-dx, -dz) + offYaw, 0.01);
    camera.updateMatrixWorld();
    squareOn(camera, W / 2, H / 2, at, B, sq);
    // The camera's own projection of the point.
    const ndc = new THREE.Vector3(at.x, at.y, at.z).project(camera);
    const depth = -new THREE.Vector3(at.x, at.y, at.z).applyMatrix4(camera.matrixWorldInverse).z;
    assert.deepEqual([sq.x, sq.y], [Math.round((ndc.x + 1) * W / 2), Math.round((1 - ndc.y) * H / 2)], `seen from ${eye}`);
    assert.ok(Math.abs(sq.depth - depth) < 1e-9);
    const metre = camera.projectionMatrix.elements[5] * (H / 2) / depth;
    assert.equal(sq.size, Math.round(Math.min(64, Math.max(44, 1.5 * metre)) / 2) * 2);
    assert.ok(sq.size >= 44 && sq.size <= 64 && sq.size % 2 === 0, `${sq.size} px`);

    // A ray from the eye through a point of the screen: in the square up to its edge, out of it beyond.
    const through = (px, py) => {
      const far = new THREE.Vector3((px / (W / 2)) - 1, 1 - (py / (H / 2)), 0.5).unproject(camera);
      return rayThroughSquare(camera, W / 2, H / 2, sq, camera.position, far.sub(camera.position).normalize());
    };
    const half = sq.size / 2;
    for (const [sx, sy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1]]) {
      const inside = through(sq.x + sx * (half - 0.5), sq.y + sy * (half - 0.5));
      assert.ok(inside > 0, `half a pixel inside, ${sx} ${sy}, from ${eye}`);
      // Where the ray is taken to be: as far before the eye as the thing.
      const point = camera.position.clone().add(new THREE.Vector3((sq.x + sx * (half - 0.5)) / (W / 2) - 1, 1 - (sq.y + sy * (half - 0.5)) / (H / 2), 0.5).unproject(camera).sub(camera.position).normalize().multiplyScalar(inside));
      assert.ok(Math.abs(-point.applyMatrix4(camera.matrixWorldInverse).z - depth) < 1e-6);
      assert.equal(through(sq.x + sx * (half + 0.5), sq.y + sy * (half + 0.5)), -1, `half a pixel outside, ${sx} ${sy}, from ${eye}`);
    }
    // A ray from another place than the eye (a gun's own eye, a hand's breadth off): the screen's picture of it still decides.
    const off = camera.position.clone().add(new THREE.Vector3(0.05, -0.03, 0.02));
    const toMark = new THREE.Vector3(at.x, at.y, at.z).sub(off).normalize();
    assert.ok(rayThroughSquare(camera, W / 2, H / 2, sq, off, toMark) > 0);
    assert.equal(rayThroughSquare(camera, W / 2, H / 2, sq, off, toMark.clone().negate()), -1, 'a ray that points away finds nothing');
  }
  // Nearer than the largest bracket is across, the size stays at the largest; a thing beside or behind the eye has no square.
  camera.position.set(9, 1.66, -227);
  camera.rotation.set(1.1, 0, 0);
  squareOn(camera, W / 2, H / 2, at, B, sq);
  assert.equal(sq.size, 64);
  camera.rotation.set(0, Math.PI, 0);
  squareOn(camera, W / 2, H / 2, at, B, sq);
  assert.ok(sq.depth <= 0.5);
  assert.equal(rayThroughSquare(camera, W / 2, H / 2, sq, camera.position, new THREE.Vector3(0, 0, 1)), -1);
  // Nothing of the camera was written by any of it (the matrices are the test's own doing above).
  const before = [camera.position.toArray(), camera.quaternion.toArray(), camera.matrixWorld.toArray(), camera.projectionMatrix.toArray()];
  squareOn(camera, W / 2, H / 2, at, B, sq);
  rayThroughSquare(camera, W / 2, H / 2, sq, camera.position, new THREE.Vector3(0, 0, -1));
  assert.deepEqual([camera.position.toArray(), camera.quaternion.toArray(), camera.matrixWorld.toArray(), camera.projectionMatrix.toArray()], before);
});

// ---- the parts in a run ------------------------------------------------------------------------------------

/**
 * A page without a page: the campaign registered, the real horde, a player who stands where the
 * test puts them, and the campaign's events collected in `heard` with the run's time.
 */
function stage(options = {}) {
  const materials = {};
  for (const name of MATERIALS) materials[name] = new THREE.MeshBasicMaterial();
  const shared = { materials, lampCount: 6, moon: new THREE.DirectionalLight(), setLamp() {} };
  const arenaWorld = {
    shared, colliders: [], barrelSpots: [], bounds: { minX: -45, maxX: 45, minZ: -45, maxZ: 45 }, playerStart: { x: 0, z: 0, yaw: 0 },
    setVisible() {}, raycast: () => null,
  };
  const events = createEvents();
  const heard = [];
  for (const name of HEARD) events.on(name, (e) => heard.push({ name, e, time: campaign ? campaign.snapshot().time : 0 }));
  const rand = mulberry32(options.seed || 1);
  const player = {
    pos: new THREE.Vector3(), yaw: 0, pitch: 0, radius: CONFIG.player.radius, alive: true, health: 100, maxHealth: 100, downed: false,
    reset() { const s = ctx.world.playerStart; this.pos.set(s.x, 0, s.z); this.yaw = s.yaw; this.pitch = 0; this.alive = true; this.health = 100; },
    damage(amount) { return amount; },
    knockback() {},
    getEyePosition(out) { out.x = this.pos.x; out.y = this.pos.y + CONFIG.player.eyeHeight; out.z = this.pos.z; return out; },
  };
  const ctx = {
    config: CONFIG, events, scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(),
    renderer: { capabilities: { getMaxAnisotropy: () => 1 } }, quality: CONFIG.quality.low,
    state: { mode: 'playing' },
    rng: () => rand(),
    world: arenaWorld, nav: { name: 'arena nav' },
    barrels: { name: 'arena barrels', setActive() {}, reset() {}, overlaps: () => false },
    player, explode: () => {},
    input: { state: { moveX: 0, moveY: 0, lookX: 0, lookY: 0, fire: false, ads: false, sprint: false, use: false, heal: false, reloadPressed: false } },
    weapons: { current: { id: 'pistol', mag: 12, reserve: Infinity, reloading: false, def: CONFIG.weapons.pistol } },
  };
  ctx.arena = { world: arenaWorld, nav: ctx.nav, barrels: ctx.barrels };
  ctx.zombies = createZombies(ctx);
  const ended = [];
  ctx.endRun = (result) => { ended.push(result); };
  const games = createGames(ctx);
  let campaign = null;
  campaign = games.register(createCampaign(ctx, PARTS));
  const start = (payload = {}) => { ctx.zombies.reset(); games.enter('campaign'); campaign.enter(payload); };
  /** One step of the game as main.js makes it: the campaign, then the horde. */
  const step = (dt = STEP) => { campaign.step(dt); ctx.zombies.update(dt); };
  const run = (seconds) => { for (let i = 0, n = Math.round(seconds / STEP); i < n; i++) step(); };
  /** Step until `until()` holds; returns the seconds it took, or -1 after `most` seconds. */
  const runUntil = (until, most) => {
    for (let i = 0, n = Math.round(most / STEP); i < n; i++) { step(); if (until()) return (i + 1) * STEP; }
    return -1;
  };
  const of = (name) => heard.filter((h) => h.name === name).map((h) => h.e);
  const at = (name, pick = () => true) => heard.filter((h) => h.name === name && pick(h.e)).map((h) => Math.round(h.time * 1000) / 1000);
  const snap = () => campaign.snapshot();
  const st = ctx.input.state;
  return { ctx, events, heard, of, at, player, games, campaign, start, step, run, runUntil, ended, snap, st };
}

/** The place a run's things stand at, from the level. */
function places(s) {
  const level = s.campaign.chapter.level;
  const a = level.doors.shutterA.chain;
  const b = level.doors.shutterB.chain;
  const box = level.events.find((e) => e.kind === 'gate');
  return { level, a, b, box, hall: level.zones.find((z) => z.id === 'shelterB'), shop: level.zones.find((z) => z.id === 'shelterA') };
}

/** Open the first shutter by its chain, standing, and return the stage. */
function onTheRoad(options) {
  const s = stage(options);
  s.start();
  const p = places(s);
  s.player.pos.set(p.a.stand.x, 0, p.a.stand.z);
  assert.ok(s.runUntil(() => s.snap().doors.opened, 5) > 0, 'the first shutter opens');
  return s;
}

/** The same, with the player at the gate's control box and the gate started by the use control. */
function atTheGate(options) {
  const s = onTheRoad(options);
  const p = places(s);
  s.player.pos.set(p.box.x, 0, p.box.z + 1);
  s.st.use = true;
  assert.ok(s.runUntil(() => s.snap().gate.state === 'running', 3) > 0, 'the gate starts');
  s.st.use = false;
  return s;
}

test('parts: the list of a run is checkpoint, use, doors, gate, bus, squad, film, road, specials, items, survivor, touch, guide, omens, sound, coach, squadtalk, squadblip, tidy', () => {
  const s = stage();
  assert.deepEqual(s.campaign.parts.map((p) => p.name), ['checkpoint', 'use', 'doors', 'gate', 'bus', 'squad', 'film', 'road', 'specials', 'items', 'survivor', 'touch', 'guide', 'omens', 'sound', 'coach', 'squadtalk', 'squadblip', 'tidy']);
  assert.deepEqual(s.snap().gate, { id: null, state: 'none' }, 'no chapter yet');
});

test('doors: a chapter begins shut in: shutter A down, the gate shut, shutter B open; the director rests and the clock stands', () => {
  const s = stage();
  s.start();
  assert.deepEqual(s.snap().doors, { steps: { shutterA: 0, gate: 0, shutterB: 1, shutterC: 0 }, opened: false, closed: false, working: null });
  s.run(8);
  const snap = s.snap();
  assert.deepEqual([snap.doors.opened, snap.road.resting, snap.clock, snap.use.id], [false, true, 0, null]);
  assert.ok(near(snap.time, 8, 1e-6), 'the run\'s own time goes on');
  assert.deepEqual(s.of('campaign:door'), []);
  assert.equal(s.ctx.nav.isWalkable(0, 7.25), false, 'shut on the grid the infected read');
  // Standers of the first stretch are placed while the shutter is still down.
  assert.ok(snap.road.standing > 0, `${snap.road.standing} Standers stand outside`);
});

test('doors: the chain of the first shutter takes 3 s standing still (after 0.4 s) or by the use control; the shutter is seen to move; opening starts the clock and the director in the same step', () => {
  for (const by of ['still', 'use']) {
    const s = stage();
    s.start();
    const p = places(s);
    const mesh = s.campaign.chapter.world.group.getObjectByName('level:door:shutterA');
    const shut = mesh.scale.y;
    assert.ok(Math.abs(shut - 3) < 1e-9, 'drawn down to the ground');
    s.run(1);
    s.player.pos.set(p.a.stand.x, 0, p.a.stand.z);
    s.st.use = by === 'use';
    s.step();                                   // the step in which the body arrives: it has moved
    assert.deepEqual([s.snap().use.id, s.snap().use.kind, s.snap().use.verb, s.snap().use.time, s.snap().use.still], ['shutterA', 'chain', 'campaign.use.open', 3, true]);
    assert.deepEqual(s.of('campaign:use'), [{ id: 'shutterA', kind: 'chain', verb: 'campaign.use.open', time: 3, still: true, blocked: null, refused: null }]);
    const t0 = s.snap().time;
    // Half way: the ring is half full and the shutter is half way up; nothing is open yet.
    s.run(by === 'use' ? 1.5 - STEP : 1.9);
    let snap = s.snap();
    assert.ok(Math.abs(snap.use.progress - 0.5) < 0.02 && snap.use.by === by, `${by}: the ring at ${snap.use.progress}`);
    assert.equal(snap.doors.working, 'shutterA');
    assert.ok(Math.abs(mesh.scale.y - (0.3 + 2.7 * (1 - snap.use.progress))) < 1e-6, `the sheet is ${mesh.scale.y} m long`);
    assert.deepEqual([snap.doors.steps.shutterA, snap.road.resting, snap.clock], [0, true, 0]);
    const took = s.runUntil(() => s.snap().doors.opened, 3);
    const total = s.snap().time - t0;
    assert.ok(took > 0 && near(total, by === 'use' ? 3 - STEP : 3.4, 2 * STEP), `${by}: open after ${total.toFixed(3)} s`);
    snap = s.snap();
    assert.deepEqual(s.of('campaign:door'), [{ id: 'shutterA', kind: 'shutter', step: 1, open: true }]);
    assert.deepEqual([snap.doors.steps.shutterA, snap.doors.working, snap.road.resting, snap.road.state], [1, null, false, 'quiet'], 'the director starts in the step the shutter opens');
    assert.ok(Math.abs(mesh.scale.y - 0.3) < 1e-9, 'a stub under the lintel');
    assert.equal(s.ctx.nav.isWalkable(0, 7.25), true);
    assert.deepEqual(s.of('campaign:ring').map((e) => [e.id, e.by, e.state]), [['shutterA', by, 'begin'], ['shutterA', by, 'done']]);
    assert.equal(snap.use.id, null, 'an open shutter\'s chain is nothing to use');
    // The chapter's clock counts from the opening.
    s.run(2);
    assert.ok(near(s.snap().clock, 2 + (snap.clock || 0), 1e-6) && s.snap().clock < s.snap().time - 3.9, `clock ${s.snap().clock}, time ${s.snap().time}`);
    assert.equal(s.of('campaign:door').length, 1);
    s.st.use = false;
  }
});

test('doors: this stage has no guns, so its first room keeps nobody in: no list, and the chain is any chain (with guns: test/campaign-rules.test.js)', () => {
  const s = stage();
  s.start();
  assert.equal(typeof s.ctx.weapons.unlock, 'undefined', 'nothing here could take a gun');
  assert.ok(s.campaign.part('items').lying.some((t) => t.kind === 'gun' && t.zone === 'shelterA'), 'the gun lies on its table all the same');
  assert.deepEqual([s.snap().items.gear, s.campaign.part('items').gear], [null, null]);
  const p = places(s);
  s.player.pos.set(p.a.stand.x, 0, p.a.stand.z);
  s.step();
  assert.deepEqual(s.of('campaign:use').map((e) => [e.id, e.blocked, e.refused]), [['shutterA', null, null]]);
});

test('doors: a chain let go half way lets the shutter fall back; a pause empties the ring', () => {
  const s = stage();
  s.start();
  const p = places(s);
  const mesh = s.campaign.chapter.world.group.getObjectByName('level:door:shutterA');
  s.player.pos.set(p.a.stand.x, 0, p.a.stand.z);
  s.run(2);
  assert.ok(mesh.scale.y < 2.2 && s.snap().use.progress > 0.4);
  s.player.pos.set(0, 0, 13);
  s.step();
  assert.deepEqual([mesh.scale.y, s.snap().use.id, s.snap().doors.working, s.snap().doors.opened], [3, null, null, false]);
  assert.deepEqual(s.of('campaign:ring').map((e) => e.state), ['begin', 'break']);
  // Again, and the game is paused at 2 s: main.js steps nothing while paused, and the ring is empty afterwards.
  s.player.pos.set(p.a.stand.x, 0, p.a.stand.z);
  s.run(2);
  assert.ok(s.snap().use.progress > 0.4);
  s.events.emit('game:pause', {});
  assert.deepEqual([s.snap().use.progress, s.snap().use.by, mesh.scale.y], [0, null, 3]);
  s.events.emit('game:resume', {});
  const took = s.runUntil(() => s.snap().doors.opened, 5);
  assert.ok(near(took, 3.4, 2 * STEP), `after the pause the chain takes its whole time again: ${took}`);
});

test('doors: a run that begins beyond the first shutter has it open, the clock running and the director awake', () => {
  // By what a checkpoint stored.
  const s = stage();
  s.start({ resume: { doors: { shutterA: 1, gate: 0, shutterB: 1 } } });
  assert.equal(s.snap().doors.steps.shutterA, 1);
  s.step();
  assert.deepEqual(s.of('campaign:door'), [{ id: 'shutterA', kind: 'shutter', step: 1, open: true, resumed: true }]);
  assert.deepEqual([s.snap().doors.opened, s.snap().road.resting], [true, false]);
  s.run(1);
  assert.ok(near(s.snap().clock, 1, 1e-6), 'the clock counts from the step after the one that started it');
  // By where the player stands, whatever was stored: at the market's north door.
  const t = stage();
  t.start();
  t.step();
  assert.equal(t.snap().doors.opened, false);
  t.player.pos.set(18, 0, -161.5);
  t.step();
  assert.deepEqual(t.of('campaign:door'), [{ id: 'shutterA', kind: 'shutter', step: 1, open: true, resumed: true }]);
  assert.deepEqual([t.snap().doors.steps.shutterA, t.snap().doors.opened, t.snap().road.resting], [1, true, false]);
  t.run(3);
  assert.equal(t.of('campaign:door').length, 1, 'said once');
  // The next run from the start is shut in again.
  t.start();
  t.run(1);
  assert.deepEqual([t.snap().doors.steps.shutterA, t.snap().doors.opened, t.snap().road.resting, t.snap().clock], [0, false, true, 0]);
});

test('doors: the last shutter refuses while the player is not inside ("step further inside"); pulled down from inside in 3 s it finishes the chapter', () => endsInTheHall(() => alone(() => {
  const s = onTheRoad();
  const p = places(s);
  const r = s.player.radius;
  const mesh = s.campaign.chapter.world.group.getObjectByName('level:door:shutterB');
  assert.ok(Math.abs(mesh.scale.y - 0.3) < 1e-9, 'it stands open');
  // On the forecourt, in reach of the chain through the opening: the chain refuses, by standing and by the control.
  s.player.pos.set(p.b.x - 1, 0, p.hall.maxZ + 0.9);
  assert.ok(Math.hypot(s.player.pos.x - p.b.x, s.player.pos.z - p.b.z) < R.useRange);
  s.run(4);
  // Alone, nobody else is outside: what it says is where to stand (owner's decision D-9).
  assert.deepEqual([s.snap().use.id, s.snap().use.verb, s.snap().use.blocked, s.snap().use.refused, s.snap().use.progress], ['shutterB', 'campaign.use.close', 'campaign.use.doorway', 'doorway', 0]);
  assert.deepEqual(s.of('campaign:use').pop(), { id: 'shutterB', kind: 'chain', verb: 'campaign.use.close', time: 3, still: true, blocked: 'campaign.use.doorway', refused: 'doorway' });
  s.st.use = true;
  s.run(4);
  assert.deepEqual([s.snap().use.progress, s.snap().doors.steps.shutterB, s.snap().state], [0, 1, 'playing']);
  s.st.use = false;
  // In the doorway the body is not inside yet.
  s.player.pos.set(p.b.x - 1, 0, p.hall.maxZ - r + 0.05);
  s.run(4);
  assert.deepEqual([s.snap().use.blocked, s.snap().use.refused, s.snap().state, s.snap().doors.closed], ['campaign.use.doorway', 'doorway', 'playing', false]);
  assert.deepEqual(s.of('campaign:ring').filter((e) => e.id === 'shutterB'), []);
  // Inside: the chain works. Half way the shutter is half way down.
  s.player.pos.set(p.b.stand.x, 0, p.b.stand.z);
  s.step();
  assert.deepEqual([s.snap().use.blocked, s.snap().use.refused], [null, null]);
  assert.deepEqual(s.of('campaign:use').pop(), { id: 'shutterB', kind: 'chain', verb: 'campaign.use.close', time: 3, still: true, blocked: null, refused: null });
  const t0 = s.snap().time;
  s.run(1.9);
  assert.ok(Math.abs(s.snap().use.progress - 0.5) < 0.02);
  assert.ok(Math.abs(mesh.scale.y - (0.3 + 2.7 * s.snap().use.progress)) < 1e-6, `the sheet is ${mesh.scale.y} m long`);
  // Stepping out again half way: it goes back up, and nothing is finished.
  s.player.pos.set(p.b.x - 1, 0, p.hall.maxZ + 0.9);
  s.run(0.5);
  assert.deepEqual([Math.abs(mesh.scale.y - 0.3) < 1e-9, s.snap().state], [true, 'playing']);
  s.player.pos.set(p.b.stand.x, 0, p.b.stand.z);
  const took = s.runUntil(() => s.snap().state !== 'playing', 5);
  assert.ok(near(took, 3.4, 2 * STEP), `down after ${took} s`);
  const snap = s.snap();
  assert.deepEqual([snap.state, snap.done, snap.failed, snap.doors.closed, snap.doors.steps.shutterB], ['done', true, false, true, 0]);
  assert.deepEqual(s.of('campaign:door').pop(), { id: 'shutterB', kind: 'shutter', step: 0, open: false });
  assert.ok(Math.abs(mesh.scale.y - 3) < 1e-9, 'drawn down');
  assert.deepEqual([s.ended.length, s.ended[0].done, s.ended[0].chapter], [1, true, 'c1']);
  assert.ok(Math.abs(s.ended[0].time - snap.clock) < 1e-9 && snap.clock < snap.time, 'the time of the result is the chapter\'s clock');
  assert.ok(snap.time - t0 > 3, 'not before the chain\'s three seconds');
  s.run(1);
  assert.equal(s.ended.length, 1);
  // Standing inside the hall away from the chain finishes nothing.
  const t = onTheRoad();
  t.player.pos.set(0, 0, -277);
  t.run(6);
  assert.deepEqual([t.snap().state, t.snap().zone, t.snap().use.id], ['playing', 'shelterB', null]);
})));

test('doors: the last shutter says "not everyone is inside" only when another living survivor is still outside', () => alone(() => {
  const s = onTheRoad();
  const p = places(s);
  const r = s.player.radius;
  const squad = s.ctx.survivors;
  assert.deepEqual(squad, [s.player], 'the squad of a run is the list the game shares');
  // A second survivor, as milestone 2 will have them, standing on the forecourt.
  const mate = { id: 'mate', pos: new THREE.Vector3(p.b.x - 1, 0, p.hall.maxZ + 4), radius: r, alive: true, health: 100, maxHealth: 100, downed: false };
  squad.push(mate);
  try {
    // The player inside at the chain, the other outside: the chain refuses, and says who is missing.
    s.player.pos.set(p.b.stand.x, 0, p.b.stand.z);
    s.run(1);
    assert.deepEqual([s.snap().use.id, s.snap().use.blocked, s.snap().use.refused, s.snap().use.progress], ['shutterB', 'campaign.use.outside', 'outside', 0]);
    // Both outside: still the other one counts first.
    s.player.pos.set(p.b.x - 1, 0, p.hall.maxZ + 0.9);
    s.run(0.5);
    assert.deepEqual([s.snap().use.blocked, s.snap().use.refused], ['campaign.use.outside', 'outside']);
    // The other is in, the player in the doorway: now it is the player who has to step in.
    mate.pos.set(p.b.x - 3, 0, p.hall.maxZ - 3);
    s.player.pos.set(p.b.x - 1, 0, p.hall.maxZ - r + 0.05);
    s.run(0.5);
    assert.deepEqual([s.snap().use.blocked, s.snap().use.refused], ['campaign.use.doorway', 'doorway']);
    // A survivor who is dead keeps nobody out.
    mate.pos.set(p.b.x - 1, 0, p.hall.maxZ + 4);
    mate.alive = false;
    s.player.pos.set(p.b.stand.x, 0, p.b.stand.z);
    s.run(0.5);
    assert.deepEqual([s.snap().use.blocked, s.snap().use.refused, s.snap().state], [null, null, 'playing']);
  } finally {
    squad.length = 1;
  }
  // Both keys are strings of both languages, and neither is the other's.
  const zh = STRINGS.zh;
  const en = STRINGS.en;
  assert.deepEqual([zh['campaign.use.doorway'], en['campaign.use.doorway']], ['再往里走一步', 'Step further inside']);
  assert.ok(zh['campaign.use.outside'] && en['campaign.use.outside'] && zh['campaign.use.outside'] !== zh['campaign.use.doorway']);
  assert.ok(!/[\u3400-\u9fff]/.test(en['campaign.use.doorway']), 'no Chinese in the English line');
}));

test('gate: the refills of its hold take their share of runners from the gate\'s own numbers, not from the tide\'s', () => {
  assert.deepEqual([G.solo.runners, G.squad.runners], [0.35, 0.5]);
  const level = compileLevel(LEVEL, { doors: 'open' });
  const road = level.zones.find((z) => z.id === 'checkpoint');
  /** The share of runners among the refills of 150 holds of 60 s, with the tide's share set to `tide`. */
  const share = (tide, solo, hold) => {
    const cfg = structuredClone(CONFIG.campaign);
    cfg.director.tide.runners = tide;
    const count = { runner: 0, walker: 0 };
    for (let seed = 1; seed <= 150; seed++) {
      const pacing = createPacing(cfg, mulberry32(seed));
      pacing.reset({ level, shelter: false });
      for (let t = 0.05; t < 60; t += 0.05) {
        const event = { solo, step: Math.floor(t / 15), elapsed: t, seconds: 60, notices: 0 };
        const inputs = {
          survivors: [{ alive: true, down: false, held: false, health: 100, near: 0, hunt: 0 }], metres: 230, zone: { id: road.id, mood: road.mood, rush: false },
          awake: 0, alive: 0, pending: 0, close: 0, ammo: 1, spare: false, shutter: false, hold: hold(gateHold(cfg, event)),
        };
        for (const o of pacing.update(0.05, inputs)) if (o.kind === 'spawn' && o.why === 'hold') count[o.type] += 1;
      }
    }
    return { share: count.runner / (count.runner + count.walker), n: count.runner + count.walker };
  };
  const asIs = (h) => h;
  // Whatever the tide's share is, the gate's refills run at the gate's.
  for (const tide of [0, 0.45, 1]) {
    const solo = share(tide, true, asIs);
    assert.ok(solo.n > 5000, `${solo.n} refills counted`);
    assert.ok(Math.abs(solo.share - 0.35) < 0.02, `tide ${tide}: ${solo.share} of ${solo.n} refills run`);
  }
  const squad = share(1, false, asIs);
  assert.ok(Math.abs(squad.share - 0.5) < 0.02, `a squad: ${squad.share} of ${squad.n}`);
  // The number is the one that is read: another value moves the share with it.
  const more = share(0, true, (h) => ({ ...h, runners: 0.8 }));
  assert.ok(Math.abs(more.share - 0.8) < 0.02, `0.8 asked: ${more.share}`);
  // A hold that names no share of its own (an event of a later chapter) has the tide's.
  const none = share(1, true, (h) => { const { runners, ...rest } = h; return rest; });
  assert.equal(none.share, 1);
  // What the hold tells the director carries the number.
  assert.equal(gateHold(CONFIG.campaign, { solo: true, step: 0, elapsed: 0, seconds: 60, notices: 0 }).runners, 0.35);
  assert.equal(gateHold(CONFIG.campaign, { solo: false, step: 0, elapsed: 0, seconds: 60, notices: 0 }).runners, 0.5);
});

test('gate: a squad of four that meets the three special infected is told of the runners a notice of its own brings, and the director of as many', () => {
  const S = CONFIG.campaign.specials;
  const own = S.gate.notice;
  const on = S.on;
  // (Its own number and the squad's may be the same in the end; the rule is tried with one that is not.)
  try {
    for (const [is, wanted] of [[1, G.squad.notice + 4], [0, G.squad.notice]]) {
      S.gate.notice = G.squad.notice + 4;
      S.on = is;
      const s = atTheGate({ seed: 3 });
      assert.equal(s.campaign.part('gate').hold.perNotice, wanted, `on: ${is}`);
      s.run(15.2);
      assert.deepEqual(s.of('campaign:notice').map((e) => [e.n, e.runners]), [[1, wanted]], `on: ${is}`);
    }
  } finally { S.gate.notice = own; S.on = on; }
});

test('gate: standing still never starts it; one second of the use control does, once, and the director holds', () => {
  const s = onTheRoad();
  const p = places(s);
  s.player.pos.set(p.box.x, 0, p.box.z + 1);
  s.run(6);
  let snap = s.snap();
  assert.deepEqual([snap.use.id, snap.use.kind, snap.use.verb, snap.use.still, snap.use.time, snap.use.progress, snap.use.by], ['gate', 'event', 'campaign.use.gate', false, 1, 0, null]);
  assert.deepEqual([snap.gate.state, snap.gate.hold, snap.gate.step, snap.gate.remaining, snap.gate.seconds], ['idle', false, 0, 60, 60]);
  assert.deepEqual(s.of('campaign:gate'), []);
  // The use control, let go too early, then held.
  s.st.use = true;
  s.run(0.9);
  assert.ok(s.snap().use.progress > 0.85 && s.snap().gate.state === 'idle');
  s.st.use = false;
  s.run(0.2);
  assert.equal(s.snap().use.progress, 0);
  s.st.use = true;
  const took = s.runUntil(() => s.snap().gate.state === 'running', 2);
  assert.ok(near(took, 1, STEP), `started after ${took} s of the control`);
  const started = s.of('campaign:gate');
  assert.deepEqual(started.map((e) => [e.id, e.state, e.step, e.steps, e.seconds]), [['gate', 'start', 0, 4, 60]]);
  snap = s.snap();
  assert.deepEqual([snap.gate.hold, snap.use.id, snap.road.state], [true, null, 'hold'], 'the director holds from the step the gate starts; the box is nothing to use any more');
  assert.equal(s.of('campaign:state').pop().state, 'hold');
  // Held on for ten more seconds: it does not start again.
  s.run(10);
  assert.equal(s.of('campaign:gate').filter((e) => e.state === 'start').length, 1);
  assert.equal(s.campaign.part('gate').start(), false);
});

test('gate: four steps of 15 s; the leaves slide for 1.5 s and then the opening is 2 m wider; a notice every 15 s; the time up ends the hold', () => alone(() => {
  const s = atTheGate({ seed: 3 });
  const c = s.campaign.chapter;
  const mesh = c.world.group.getObjectByName('level:door:gate');
  const shutGeometry = mesh.geometry;
  const t0 = s.at('campaign:gate', (e) => e.state === 'start')[0];
  // The first fifteen seconds: shut, the hold on.
  s.run(14);
  assert.deepEqual([s.snap().gate.step, s.snap().gate.door, s.snap().gate.sliding, mesh.geometry === shutGeometry], [0, 0, false, true]);
  assert.equal(s.ctx.nav.isWalkable(0, -232.5), false);
  // Into the slide of step 1: the clock's step is 1, the leaves are between, and nobody can walk through yet.
  s.run(1.8);
  let snap = s.snap();
  assert.deepEqual([snap.gate.step, snap.gate.door, snap.gate.sliding, snap.doors.steps.gate], [1, 0, true, 0]);
  assert.equal(s.ctx.nav.isWalkable(0, -232.5), false);
  const sliding = mesh.geometry;
  assert.notEqual(sliding, shutGeometry, 'drawn between two steps');
  const xs = (geometry) => { const a = geometry.attributes.position.array; let most = -Infinity; for (let i = 0; i < a.length; i += 3) if (a[i] < 0) most = Math.max(most, a[i]); return most; };
  assert.ok(xs(sliding) < -0.1 && xs(sliding) > -1, `the west leaf's free end is at ${xs(sliding).toFixed(2)}, on its way from 0 to -1`);
  s.run(1);
  snap = s.snap();
  assert.deepEqual([snap.gate.step, snap.gate.door, snap.gate.sliding, snap.doors.steps.gate, snap.gate.passable], [1, 1, false, 1, false]);
  assert.deepEqual([s.ctx.nav.isWalkable(0, -232.5), s.ctx.nav.isWalkable(-2.5, -232.5)], [true, false], 'open 2 m in the middle, on the grid the infected read');
  assert.ok(Math.abs(xs(mesh.geometry) + 1) < 0.05, 'and drawn so');
  s.run(60);
  const steps = s.at('campaign:gate', (e) => e.state === 'step').map((t) => t - t0);
  const doors = s.heard.filter((h) => h.name === 'campaign:door' && h.e.id === 'gate').map((h) => [h.e.step, h.e.open, h.time - t0]);
  const notices = s.heard.filter((h) => h.name === 'campaign:notice').map((h) => [h.e.n, h.e.runners, h.time - t0]);
  const end = s.heard.filter((h) => h.name === 'campaign:gate' && h.e.state === 'end').map((h) => [h.e.why, h.time - t0]);
  const open = s.at('campaign:gate', (e) => e.state === 'open').map((t) => t - t0);
  assert.equal(steps.length, 4);
  steps.forEach((t, i) => assert.ok(near(t, 15 * (i + 1)), `step ${i + 1} began ${t.toFixed(3)} s after the start`));
  assert.deepEqual(doors.map((d) => d.slice(0, 2)), [[1, true], [2, true], [3, true], [4, true]]);
  doors.forEach((d, i) => assert.ok(near(d[2], 15 * (i + 1) + G.slide), `the leaves arrived at step ${i + 1} ${d[2].toFixed(3)} s after the start`));
  assert.deepEqual(notices.map((n) => n.slice(0, 2)), [[1, 2], [2, 2], [3, 2]]);
  notices.forEach((n, i) => assert.ok(near(n[2], 15 * (i + 1))));
  assert.equal(end.length, 1);
  assert.ok(end[0][0] === 'time' && near(end[0][1], 60), `the hold ended by ${end[0][0]} after ${end[0][1]} s`);
  assert.ok(open.length === 1 && near(open[0], 60 + G.slide));
  snap = s.snap();
  assert.deepEqual([snap.gate.state, snap.gate.hold, snap.gate.step, snap.gate.door, snap.gate.remaining, snap.gate.ended, snap.gate.notices], ['over', false, 4, 4, 0, 'time', 3]);
  assert.equal(s.ctx.nav.isWalkable(-3.5, -232.5), true, 'open from pillar to pillar');
  // The director held all the while. Afterwards it orders nothing more and takes a Lull, at once or as soon as
  // no more than four stand close (pacing.js).
  const states = s.heard.filter((h) => h.name === 'campaign:state' && h.time >= t0 - STEP).map((h) => h.e.state);
  assert.equal(states[0], 'hold');
  const director = () => s.campaign.part('road').director.snapshot();
  assert.ok(director().state === 'lull' || director().ebbing || states.includes('lull'), `after the hold: ${states.slice(1).join(', ')} (${director().state})`);
  const holdSpawns = s.heard.filter((h) => h.name === 'campaign:spawn' && (h.e.why === 'hold' || h.e.why === 'notice'));
  assert.ok(holdSpawns.length > 0 && holdSpawns.every((h) => h.time - t0 <= 60 + 8), 'the hold\'s orders stop with the hold (what was ordered may still be on its way to a place)');
  for (const z of s.ctx.zombies.list.slice()) s.ctx.zombies.damage(z, 10000, { source: 'bullet' });
  s.run(2);
  assert.ok(s.of('campaign:state').some((e) => e.state === 'lull' && e.from === 'hold'), 'with the ground clear the Lull begins');
  // Notice runners came, never more than the notices called.
  const called = s.of('campaign:spawn').filter((e) => e.why === 'notice').length;
  assert.ok(called > 0 && called <= 6, `${called} runners came by the notices`);
}));

test('gate: the hold does not end before step 2 for a player who slips through the first opening; from step 2 it ends at once', () => alone(() => {
  const s = atTheGate();
  const t0 = s.at('campaign:gate', (e) => e.state === 'start')[0];
  s.run(17);
  assert.equal(s.snap().gate.door, 1);
  // Through the 2 m of step 1, and on to the forecourt.
  s.player.pos.set(0, 0, -240);
  s.run(11);
  assert.deepEqual([s.snap().gate.hold, s.snap().gate.step, s.snap().road.state], [true, 1, 'hold']);
  s.run(3);
  const end = s.heard.filter((h) => h.name === 'campaign:gate' && h.e.state === 'end');
  assert.equal(end.length, 1);
  assert.deepEqual([end[0].e.why, end[0].e.step], ['passed', 2]);
  assert.ok(near(end[0].time - t0, 30), `the hold ended ${(end[0].time - t0).toFixed(3)} s after the start`);
  assert.deepEqual([s.snap().gate.hold, s.snap().gate.state, s.snap().gate.ended], [false, 'running', 'passed']);
  const director = s.campaign.part('road').director.snapshot();
  assert.ok(director.state === 'lull' || director.ebbing, `the director has left the hold (${director.state})`);
  // The motor runs on: the gate stands open at the end of its time, and no notice was played after the hold.
  s.run(32);
  assert.deepEqual([s.snap().gate.state, s.snap().gate.door, s.snap().gate.notices], ['over', 4, 1]);
  // Standing right behind the leaves is not "beyond": the whole body must be past the gate.
  const t = atTheGate();
  t.run(31.6);
  assert.equal(t.snap().gate.door, 2);
  t.player.pos.set(0, 0, -232.8 - t.player.radius + 0.05);
  t.run(1);
  assert.equal(t.snap().gate.hold, true);
  t.player.pos.set(0, 0, -232.8 - t.player.radius - 0.05);
  t.step();
  assert.equal(t.snap().gate.hold, false);
}));

test('gate: a 5 s pause in step 2 changes the remaining time by nothing, and the ring, the slide and the notices wait with it', () => {
  const s = atTheGate();
  s.run(33);
  assert.equal(s.snap().gate.step, 2);
  const before = s.snap();
  // main.js: pause() sends game:pause and stepPlaying() is not called until resume(). Real time goes by.
  s.events.emit('game:pause', {});
  s.ctx.state.mode = 'paused';
  const wall = Date.now();
  while (Date.now() - wall < 30) { /* real time passes; nothing steps */ }
  const paused = s.snap();
  assert.equal(paused.gate.remaining, before.gate.remaining);
  assert.equal(paused.gate.elapsed, before.gate.elapsed);
  assert.equal(paused.clock, before.clock);
  s.ctx.state.mode = 'playing';
  s.events.emit('game:resume', {});
  s.step();
  assert.ok(Math.abs(s.snap().gate.remaining - (before.gate.remaining - STEP)) < 1e-9, 'one step later, one step less');
  assert.ok(Math.abs(before.gate.remaining - (60 - 33)) < 3 * STEP);
});

test('gate: the loudspeaker is found by a shot the way a drum is; 60 health; out, it saves 15 s once and no runner is called after', () => alone(() => {
  const s = atTheGate({ seed: 5 });
  const c = s.campaign.chapter;
  const gate = s.campaign.part('gate');
  const speaker = gate.speaker;
  assert.equal(s.ctx.barrels, c.barrels, 'the context\'s drum set is the chapter\'s');
  assert.equal(c.barrels.list.length, 5, 'with its five drums');
  assert.deepEqual([speaker.kind, speaker.health, speaker.alive, speaker.pos], ['speaker', 60, true, undefined]);
  assert.deepEqual(s.snap().gate.speaker, { alive: true, health: 60, wide: false }, 'a mouse page: the target is its box');
  // A small mark 5.5 m up the pole at (9, -229).
  const b = speaker.box;
  assert.ok(b.minY > 5 && b.maxY < 6 && b.maxX - b.minX < 2.5 && b.maxZ - b.minZ < 1 && Math.abs(speaker.x - 9) < 1e-9 && speaker.y > 5.3 && speaker.y < 5.7, JSON.stringify(b));

  // From the hold spot beside the control box, as the weapons ask: the wall first, then the drum set.
  s.player.pos.set(6, 0, -229);
  const eye = s.player.getEyePosition(new THREE.Vector3());
  const dir = new THREE.Vector3(speaker.x - eye.x, speaker.y - eye.y, speaker.z - eye.z);
  const range = dir.length();
  dir.normalize();
  const wall = s.ctx.world.raycast(eye, dir, 60);
  const found = s.ctx.barrels.raycast(eye, dir, 60);
  assert.equal(found.barrel, speaker);
  assert.ok(found.dist < range && (!wall || wall.dist > found.dist), 'nothing of the world stands before it');
  // A shot along the road passes under it; one at a drum finds the drum.
  assert.equal(s.ctx.barrels.raycast(eye, new THREE.Vector3(0, 0, 1), 60), null);
  // A mouse page (E-7 leaves it as it was): the hold runs and the loudspeaker plays, and the target is its box and
  // nothing more: a shot that passes a metre beside the box finds nothing, nothing is answered for an auto-fire,
  // and a shot takes what the gun gives (here and below: 0.5, 34, 25.5, 34), however little.
  assert.deepEqual([s.snap().gate.hold, gate.wide, gate.square({}), gate.sight(eye, dir)], [true, false, false, -1]);
  const beside = new THREE.Vector3(speaker.x - eye.x, speaker.y - eye.y, b.maxZ + 1 - eye.z).normalize();
  assert.equal(s.ctx.barrels.raycast(eye, beside, 60), null, 'a metre beside the box');
  s.ctx.barrels.damage(found.barrel, 0.5);
  s.events.emit('weapon:fire', { weaponId: 'pistol' });
  assert.equal(speaker.health, 59.5, 'no least on a mouse page');
  speaker.reset();
  s.heard.splice(0, s.heard.length, ...s.heard.filter((h) => h.name !== 'campaign:speaker'));

  s.run(16);                                             // into step 1: one notice has been played
  assert.equal(s.snap().gate.notices, 1);
  const before = s.snap().gate.remaining;
  s.ctx.barrels.damage(found.barrel, 34);
  assert.deepEqual([speaker.health, speaker.alive, s.snap().gate.remaining], [26, true, before]);
  assert.deepEqual(s.of('campaign:speaker').map((e) => [e.state, e.health, e.saved]), [['hit', 26, 0]]);
  s.ctx.barrels.damage(found.barrel, 25.5);
  assert.equal(speaker.alive, true, '59.5 of 60');
  s.ctx.barrels.damage(found.barrel, 34);
  assert.deepEqual([speaker.health, speaker.alive], [0, false]);
  assert.ok(Math.abs(s.snap().gate.remaining - (before - 15)) < 1e-9, '15 s off the remaining time');
  assert.deepEqual(s.of('campaign:speaker').pop(), { id: 'gate', state: 'out', health: 0, saved: 15, amount: 34 });
  assert.deepEqual(s.snap().gate.speaker, { alive: false, health: 0, wide: false });
  s.ctx.barrels.damage(found.barrel, 34);
  assert.equal(s.ctx.barrels.raycast(eye, dir, 60), null, 'what is out stops no shot');
  assert.ok(Math.abs(s.snap().gate.remaining - (before - 15)) < 1e-9, 'once');
  assert.equal(s.of('campaign:speaker').length, 3);

  // The clock jumped from 16 to 31 s: step 2 begins at the next step; the hold ends at 45 s; no notice any more.
  const t0 = s.at('campaign:gate', (e) => e.state === 'start')[0];
  const callsBefore = s.heard.length;
  s.run(40);
  const steps = s.heard.filter((h) => h.name === 'campaign:gate' && h.e.state === 'step').map((h) => [h.e.step, Math.round(h.time - t0)]);
  assert.deepEqual(steps, [[1, 15], [2, 16], [3, 30], [4, 45]]);
  const end = s.heard.find((h) => h.name === 'campaign:gate' && h.e.state === 'end');
  assert.ok(end.e.why === 'time' && near(end.time - t0, 45), `the hold ended after ${end.time - t0} s`);
  assert.equal(s.of('campaign:notice').length, 1, 'the one before it was shot out');
  const later = s.heard.slice(callsBefore).filter((h) => h.name === 'campaign:spawn' && h.e.why === 'notice').length;
  const owed = 2 - s.heard.slice(0, callsBefore).filter((h) => h.name === 'campaign:spawn' && h.e.why === 'notice').length;
  assert.ok(later <= owed, `${later} runners after the loudspeaker went out; the one notice played still owed ${owed}`);
  assert.equal(s.snap().gate.saved, 15);

  // The next run: the loudspeaker plays again, with all its health.
  s.start();
  assert.deepEqual([speaker.health, speaker.alive, s.snap().gate.state, s.snap().gate.remaining, s.snap().gate.saved], [60, true, 'idle', 60, 0]);
  // A blast under the pole hurts it by distance; left for the wave game, its drum set does not answer.
  s.ctx.barrels.damageRadius({ x: 9, y: 2, z: -229 }, 7, 60);
  assert.ok(speaker.health < 60 && speaker.health > 20, `${speaker.health}`);
  s.games.enter('wave');
  assert.equal(s.ctx.barrels.name, 'arena barrels');
  assert.equal(c.barrels.raycast(eye, dir, 60), null, 'put away with the chapter');
  assert.deepEqual(s.snap().gate, { id: null, state: 'none' });
}));

test('gate: failing and finishing work in every state of the doors: shut in, on the road, in the hold, with the gate half open', () => {
  const cases = [
    ['shut in', (s) => { s.start(); s.run(2); }],
    ['in the hold', () => atTheGate()],
    ['gate sliding', () => { const s = atTheGate(); s.run(15.5); assert.equal(s.snap().gate.sliding, true); return s; }],
  ];
  for (const [name, make] of cases) {
    for (const how of ['fail', 'finish']) {
      let s = stage();
      const made = make(s);
      if (made) s = made;
      assert.equal(s.campaign[how](), true, `${name}: ${how}`);
      const snap = s.snap();
      assert.deepEqual([snap.state, snap.done, snap.failed], how === 'fail' ? ['failed', false, true] : ['done', true, false], name);
      s.run(1);
      assert.equal(s.ended.length, 1, name);
      // And the next run begins as a first one does.
      s.start();
      assert.deepEqual([s.snap().doors.steps, s.snap().gate.state, s.snap().gate.sliding, s.snap().use.id], [{ shutterA: 0, gate: 0, shutterB: 1, shutterC: 0 }, 'idle', false, null], name);
    }
  }
});

test('wave game: with no campaign run on, the parts hear nothing and move nothing', () => {
  const s = stage();
  s.events.emit('game:pause', {});
  s.events.emit('game:resume', {});
  s.st.use = true;
  s.campaign.step(STEP);
  assert.deepEqual(s.heard, []);
  assert.equal(s.campaign.part('gate').start(), false);
  assert.equal(s.ctx.barrels.name, 'arena barrels');
  // After a visit: the same.
  s.start();
  s.run(0.5);
  s.games.enter('wave');
  s.heard.length = 0;
  s.events.emit('game:pause', {});
  s.campaign.step(STEP);
  assert.deepEqual(s.heard, []);
  assert.equal(s.campaign.part('gate').start(), false);
});

// ---- the bots ----------------------------------------------------------------------------------------------

/**
 * A bot plays a run of the stage: the controls it writes move the stand-in player as main.js's
 * player would walk (no wall stops this body: the bot's own paths must keep it on open ground).
 */
function botRun(kind, { seed = 1, most = 400, set = null } = {}) {
  const random = Math.random;
  Math.random = mulberry32(seed + 2000);          // the horde's looks draw from here; seeded so that a run repeats
  const speakerWas = CONFIG.campaign.bot.speaker;
  if (set) CONFIG.campaign.bot.speaker = set.speaker;
  try {
    const s = stage({ seed });
    s.start();
    s.campaign.botKind = kind;
    const level = s.campaign.chapter.level;
    const ground = s.campaign.chapter.fields.route;
    const log = { fired: 0, used: [], offGround: 0, habits: new Set(), walkedInto: 0, beyond: null };
    let steps = 0;
    while (s.snap().state === 'playing' && steps < most * 60) {
      s.campaign.bot(STEP);
      if (s.st.fire) {
        log.fired += 1;
        // The stand-in for the weapons (src/weapons.js, tracePellet): a pistol round goes where the view points
        // and strikes the nearest of a zombie, the world and what the drum set answers for.
        const def = CONFIG.weapons.pistol;
        const eye = s.player.getEyePosition(new THREE.Vector3());
        const cp = Math.cos(s.player.pitch);
        const dir = new THREE.Vector3(-Math.sin(s.player.yaw) * cp, Math.sin(s.player.pitch), -Math.cos(s.player.yaw) * cp);
        let best = def.range;
        let zombie = null;
        let headshot = false;
        let thing = null;
        let hit = s.ctx.zombies.raycast(eye, dir, def.range);
        if (hit && hit.dist < best) { best = hit.dist; zombie = hit.zombie; headshot = !!hit.headshot; }
        hit = s.ctx.world.raycast(eye, dir, def.range);
        if (hit && hit.dist < best) { best = hit.dist; zombie = null; }
        hit = s.ctx.barrels.raycast(eye, dir, def.range);
        if (hit && hit.dist < best) { best = hit.dist; zombie = null; thing = hit.barrel; }
        s.events.emit('weapon:fire', { weaponId: 'pistol', muzzle: eye, dir, hitZombie: !!zombie });
        if (zombie) s.ctx.zombies.damage(zombie, def.damage * (headshot ? def.headshotMul : 1), { source: 'bullet', headshot, weaponId: 'pistol' });
        else if (thing) s.ctx.barrels.damage(thing, def.damage);
      }
      if (s.st.use) log.used.push([Math.round(s.player.pos.x * 10) / 10, Math.round(s.player.pos.z * 10) / 10]);
      log.habits.add(s.campaign.botStats.habit);
      const sin = Math.sin(s.player.yaw);
      const cos = Math.cos(s.player.yaw);
      const speed = CONFIG.player.walkSpeed;
      const nx = s.player.pos.x + (cos * s.st.moveX - sin * s.st.moveY) * speed * STEP;
      const nz = s.player.pos.z + (-sin * s.st.moveX - cos * s.st.moveY) * speed * STEP;
      // What the real player's body does at a shut door: it stops, or slides along it.
      const shut = (x, z) => Object.values(level.doors).some((d) => d.colliders.some((c) => c.active && x > c.minX - 0.3 && x < c.maxX + 0.3 && z > c.minZ - 0.3 && z < c.maxZ + 0.3));
      const P = s.player.pos;
      if (!shut(nx, nz)) { P.x = nx; P.z = nz; }
      else {
        log.walkedInto += 1;
        if (!shut(nx, P.z)) P.x = nx;
        else if (!shut(P.x, nz)) P.z = nz;
      }
      if (!ground.isWalkable(s.player.pos.x, s.player.pos.z)) log.offGround += 1;
      s.step();
      steps += 1;
      if (log.beyond === null && s.player.pos.z < -233) log.beyond = s.snap().time;
    }
    return { s, log, seconds: steps / 60 };
  } finally {
    Math.random = random;
    CONFIG.campaign.bot.speaker = speakerWas;
  }
}

test('gate: its leaves stop a body and hide nobody; a shutter does both', async () => {
  const { compileLevel } = await import('../src/campaign/level.js');
  const { LEVEL } = await import('../src/campaign/levels/c1-oldstreet.js');
  const { createEyeSight } = await import('../src/campaign/spawns.js');
  const { createBodySight } = await import('../src/campaign/sight.js');
  const level = compileLevel(LEVEL);
  const eye = createEyeSight(level);
  const body = createBodySight(level, CONFIG.campaign.road.body);
  // Shut, the gate stands across the street at z -232.5: from the checkpoint the forecourt is seen through it.
  assert.equal(level.doors.gate.step, 0);
  assert.ok(level.doors.gate.colliders.every((c) => c.active && c.solid && c.bullets === false && c.maxY > CONFIG.player.eyeHeight));
  assert.equal(eye(0, -240, 0, -225), true);
  assert.equal(body(1, -245, 0, -225), true);
  // The wall beside the gate hides, as it did.
  assert.equal(eye(8, -240, 8, -225), false);
  assert.equal(body(8, -240, 8, -225), false);
  // The first shutter is a sheet: shut, the road is not seen from the shop; open, it is.
  assert.equal(eye(0, 0, 0, 10), false);
  assert.equal(body(0, 0, 0, 10), false);
  level.setDoor('shutterA', 1);
  assert.equal(eye(0, 0, 0, 10), true);
  assert.equal(body(0, 0, 0, 10), true);
});

test('bot: the idle bot works the first chain within seconds, starts the gate with the use control, goes through at step 2 and pulls the last shutter, and never fires', () => endsInTheHall(() => {
  const { s, log, seconds } = botRun('idle');
  const snap = s.snap();
  assert.equal(snap.state, 'done', `the chapter was finished after ${seconds.toFixed(0)} s (at ${snap.metres.toFixed(0)} m, ${snap.zone})`);
  assert.equal(log.fired, 0);
  const doorAt = (id, step) => s.heard.find((h) => h.name === 'campaign:door' && h.e.id === id && h.e.step === step);
  const firstOpen = doorAt('shutterA', 1);
  assert.ok(firstOpen.time < 8 && !firstOpen.e.resumed, `the first shutter was up after ${firstOpen.time.toFixed(1)} s, by its chain`);
  // (Standing still beside a companion on the ground lifts them too: whoever fell in the hold is not of this test.)
  assert.deepEqual(s.of('campaign:ring').filter((e) => e.state === 'done' && !e.id.startsWith('mate:')).map((e) => [e.id, e.by]), [['shutterA', 'still'], ['gate', 'use'], ['shutterB', 'still']]);
  // The use control was held at the control box and nowhere else.
  assert.ok(log.used.length >= 60 && log.used.length < 150, `${log.used.length} steps of the use control`);
  for (const [x, z] of log.used) assert.ok(Math.hypot(x - 5.5, z + 230.5) <= R.useRange + 0.1, `use held at ${x}, ${z}`);
  // It held until the gate let it through, and went right after step 2. The hold ends when the last of the four
  // has passed: whoever lies on the ground then keeps it on until they are up and through.
  const t0 = s.at('campaign:gate', (e) => e.state === 'start')[0];
  const end = s.heard.find((h) => h.name === 'campaign:gate' && h.e.state === 'end');
  assert.equal(end.e.why, 'passed');
  assert.ok(log.beyond - t0 >= 30 && log.beyond - t0 < 30 + G.slide + 3, `through ${(log.beyond - t0).toFixed(1)} s after the start`);
  assert.ok(end.time >= log.beyond && end.time - t0 < G.steps * G.stepTime, `the hold was over ${(end.time - t0).toFixed(1)} s after the start`);
  assert.equal(log.walkedInto, 0, 'it never walked into a shut door');
  assert.equal(log.offGround, 0, 'and never left the open ground');
  for (const habit of ['chain', 'gate', 'walk']) assert.ok(log.habits.has(habit), `the habit ${habit} had steps`);
  assert.deepEqual(doorAt('shutterB', 0).e, { id: 'shutterB', kind: 'shutter', step: 0, open: false });
}));

test('bot: the shooter does the same, fighting; it leaves the loudspeaker alone unless its number says otherwise', () => endsInTheHall(() => {
  const { s, log, seconds } = botRun('shooter', { seed: 2 });
  assert.equal(s.snap().state, 'done', `finished after ${seconds.toFixed(0)} s (at ${s.snap().metres.toFixed(0)} m, ${s.snap().zone})`);
  // (The fuse box of a street whose lamps are out is on nobody's way: test/campaign-snuffer.test.js.)
  assert.deepEqual(s.of('campaign:ring').filter((e) => e.state === 'done' && e.kind !== 'fuse').map((e) => e.id), ['shutterA', 'gate', 'shutterB']);
  assert.equal(CONFIG.campaign.bot.speaker, 0, 'off as the game ships');
  assert.deepEqual(s.of('campaign:speaker'), []);
  assert.equal(log.habits.has('speaker'), false);
  // Backing away from a crowd through the half-open gate it may brush the end of a leaf and slide along it, as
  // a person does; it is never held there (the walking habits alone never touch a door: the idle bot above).
  // How long it slides is the run's: over seeds 1 to 10 it was 0 steps in seven runs and 18, 36 and 162 in
  // the others (0 in eight, 38 and 85 in the others, before the companions' waiting places were moved; this
  // seed had 0 then).
  assert.ok(log.walkedInto < 240, `${log.walkedInto} steps against a door`);
  const end = s.heard.find((h) => h.name === 'campaign:gate' && h.e.state === 'end');
  const t0 = s.at('campaign:gate', (e) => e.state === 'start')[0];
  assert.ok(end.time - t0 >= 30 - 2 * STEP, `the hold lasted ${(end.time - t0).toFixed(1)} s`);

  // With the number at 2: two seconds into the hold it shoots the loudspeaker out, and the gate may be passed 15 s sooner.
  const on = botRun('shooter', { seed: 2, set: { speaker: 2 } });
  assert.equal(on.s.snap().state, 'done');
  const out = on.s.heard.find((h) => h.name === 'campaign:speaker' && h.e.state === 'out');
  const start = on.s.at('campaign:gate', (e) => e.state === 'start')[0];
  assert.ok(out && out.time - start >= 2 && out.time - start < 12, `the loudspeaker was out ${out ? (out.time - start).toFixed(1) : '?'} s into the hold`);
  assert.equal(out.e.saved, 15);
  assert.ok(on.log.habits.has('speaker'));
  assert.equal(on.s.of('campaign:notice').length, 0, 'before the first notice: none was played');
  // (Read at the gate itself, not at the bot's walking through it: when it goes is a matter of its fight.)
  const opened = (run, from) => run.heard.find((h) => h.name === 'campaign:door' && h.e.id === 'gate' && h.e.step === G.passFrom).time - from;
  assert.ok(Math.abs(opened(s, t0) - opened(on.s, start) - out.e.saved) < 0.1, `the gate could be passed after ${opened(on.s, start).toFixed(1)} s against ${opened(s, t0).toFixed(1)} s`);
}));
