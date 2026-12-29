// The gate's hold beside companions (src/campaign/squad.js, holdHere; the places are level data,
// an event's `posts`): while the gate opens the town comes up the road behind the squad, so the
// companions stand on the gate's side of the player and not before the gun, two of them at the
// places the level gives (at the wall's ends beside the opening; on the way that goes on to the bus,
// which is the form these scenes play, the left one before the opening), and everybody falls in
// behind when the player goes through.
// The stage is tools/lib/squad-stage.js, with nobody else on the road. Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/config.js';
import { stage, withSquad, noLead, storageStandIn, STEP, NORTH, SOUTH } from '../tools/lib/squad-stage.js';
import { compileLevel, lintLevel } from '../src/campaign/level.js';
import { LEVEL, LEVEL_YARD } from '../src/campaign/levels/c1-oldstreet.js';

const S = CONFIG.campaign.squad;
const G = CONFIG.campaign.events.gate;
const P = CONFIG.player;

/** Four in the checkpoint's yard, the player at a hold spot (x, z) looking back down the road; the gate shut and nobody about. */
function yard(x = 6, z = -229) {
  const s = stage({ horde: false, guns: true });
  s.start();
  s.open();
  s.put(x, z, SOUTH);
  s.run(2);
  const level = s.campaign.chapter.level;
  const gate = s.campaign.part('gate');
  const event = level.events.find((e) => e.kind === 'gate');
  const at = (id) => s.mate(id).pos;
  const off = (id, p) => Math.hypot(at(id).x - p.x, at(id).z - p.z);
  const goal = (id) => s.squad().goals().find((g) => g.id === id);
  /** Is that body ahead of the gun: on the side the player looks to. */
  const ahead = (id) => (at(id).x - s.player.pos.x) * -Math.sin(s.player.yaw) + (at(id).z - s.player.pos.z) * -Math.cos(s.player.yaw);
  return { ...s, level, gate, event, at, off, goal, ahead };
}

test('posts: where the chapter ends in the waiting hall the two places are at the wall\'s ends beside the opening, clear of the way through, of the leaves and of the control box; a level names no other slot, and the lint holds each to open ground', () => {
  const level = compileLevel(LEVEL);
  const event = level.events.find((e) => e.kind === 'gate');
  const r = level.doors.gate.r;
  assert.deepEqual(Object.keys(event.posts), ['left', 'right']);
  const { left, right } = event.posts;
  // Walking up the road (along -Z) the left is the west.
  assert.ok(left.x < r[0] - P.radius && right.x > r[2] + P.radius, 'one on each side of the opening');
  for (const p of [left, right]) {
    const beside = Math.max(r[0] - p.x, p.x - r[2]);
    assert.ok(beside < 4, `${beside} m from the opening`);
    assert.ok(p.z > r[3] + 1 && p.z < r[3] + 2, 'just before the wall');
    assert.ok(Math.hypot(p.x - event.x, p.z - event.z) > S.clear, 'not where the player works the box');
  }
  assert.throws(() => compileLevel({ ...LEVEL, events: LEVEL.events.map((e) => ({ ...e, posts: { rear: [0, -229] } })) }), /has a post "rear"/);
  assert.throws(() => compileLevel({ ...LEVEL, events: LEVEL.events.map((e) => ({ ...e, posts: { left: [0] } })) }), /post "left"/);
  const walled = lintLevel({ ...LEVEL, events: LEVEL.events.map((e) => ({ ...e, posts: { ...e.posts, left: [-6, -232.5] } })) });
  assert.ok(walled.errors.some((e) => e.includes('left post of event "gate"')), 'a post in the wall is found');
  assert.equal(compileLevel({ ...LEVEL, events: LEVEL.events.map(({ posts, ...e }) => e) }).events[0].posts.left, undefined, 'and a level may have none');
});

test('posts: on the way that goes on to the bus the left one stands before the opening, among the others, so that whoever falls there has somebody near; clear of the leaves and of the control box, and the right one where it was', () => noLead(() => {
  const s = yard();
  assert.ok(s.level.events.some((e) => e.kind === 'bus'), 'the form these scenes play');
  const { left, right } = s.event.posts;
  const r = s.level.doors.gate.r;
  assert.ok(left.x > r[0] + 2 && left.x < r[2] - 2 && left.z > r[3] + 1 + P.radius && left.z < r[3] + 3, `${left.x}, ${left.z}`);
  assert.ok(Math.hypot(left.x - s.event.x, left.z - s.event.z) > S.clear + 1);
  const old = compileLevel(LEVEL).events.find((e) => e.kind === 'gate').posts;
  assert.deepEqual(right, old.right);
  s.gate.start();
  s.run(8);
  // The player works at the box: nobody is farther from them than a few steps, and each has another nearer than that.
  const all = [s.player.pos, s.at('zhou'), s.at('hui'), s.at('shitou')];
  const far = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
  assert.ok(far(s.at('hui'), left) < 0.5);
  for (const p of all) {
    assert.ok(far(p, s.player.pos) < 5.5, `${far(p, s.player.pos).toFixed(1)} m from the player`);
    assert.ok(Math.min(...all.filter((q) => q !== p).map((q) => far(p, q))) < 4, 'and somebody nearer');
  }
}));

test('hold: when the control box is worked two go to the level\'s places and the third behind the player; nobody stands before the gun, in the way through or at the box', () => noLead(() => {
  const s = yard();
  // On the road the slots lie behind somebody who walks north: before the gun of one who looks back south.
  assert.ok(['zhou', 'hui', 'shitou'].filter((id) => s.ahead(id) > 0.5).length >= 2, 'before the hold they stand as on the road');
  assert.ok(s.off('hui', s.event.posts.left) > 5);
  assert.equal(s.gate.start(), true);
  s.run(6);
  assert.ok(s.off('hui', s.event.posts.left) < 0.5, `hui is ${s.off('hui', s.event.posts.left).toFixed(2)} m from her place`);
  assert.ok(s.off('shitou', s.event.posts.right) < 0.5, `shitou is ${s.off('shitou', s.event.posts.right).toFixed(2)} m from theirs`);
  assert.ok(Math.hypot(s.at('zhou').x - s.player.pos.x, s.at('zhou').z - s.player.pos.z) < S.slots.rear + 0.5, 'zhou keeps by the player');
  const r = s.level.doors.gate.r;
  s.run(6, () => {
    for (const id of ['zhou', 'hui', 'shitou']) {
      const p = s.at(id);
      assert.ok(s.ahead(id) < 0.3, `${id} is ${s.ahead(id).toFixed(2)} m before the gun`);
      assert.ok(p.x < r[0] - P.radius || p.x > r[2] + P.radius || p.z > r[3] + 1, `${id} stands in the way through`);
      assert.ok(Math.hypot(p.x - s.event.x, p.z - s.event.z) > S.clear - 0.1, `${id} stands at the control box`);
    }
  });
  // With nobody to look at they look where the town comes from.
  for (const f of s.squad().figures()) assert.ok(-Math.cos(f.yaw) > 0.9, `${f.id} looks ${(f.yaw * 180 / Math.PI).toFixed(0)} degrees`);
}));

test('hold: a player who holds the middle of the yard has the third between them and the gate; one who goes farther than hold.within takes their companions along, and they go back with them', () => noLead(() => {
  const s = yard(0, -222);
  s.gate.start();
  s.run(6);
  assert.ok(s.off('hui', s.event.posts.left) < 0.5 && s.off('shitou', s.event.posts.right) < 0.5);
  assert.ok(s.at('zhou').z < s.player.pos.z - 1.5 && Math.abs(s.at('zhou').x) < 1.5, `zhou at ${s.at('zhou').x.toFixed(1)}, ${s.at('zhou').z.toFixed(1)}`);
  // Down to the bridge, 27 m from the posts.
  for (const [x, z] of [[-3, -221], [-3, -212], [4, -211], [2, -203.5]]) s.walkTo(x, z, { max: 6 });
  assert.ok(s.player.pos.z > -205, `the player came to z ${s.player.pos.z.toFixed(1)}`);
  s.player.yaw = SOUTH;
  s.run(4);
  for (const id of ['hui', 'shitou']) {
    const d = Math.hypot(s.at(id).x - s.player.pos.x, s.at(id).z - s.player.pos.z);
    assert.ok(d < 5, `${id} is ${d.toFixed(1)} m from the player`);
    assert.ok(s.ahead(id) < 0.3, `${id} came along on the gate's side`);
  }
  for (const [x, z] of [[4, -211], [-3, -212], [-3, -221]]) s.walkTo(x, z, { max: 6 });
  s.player.yaw = SOUTH;
  s.run(6);
  assert.ok(s.off('hui', s.event.posts.left) < 0.5 && s.off('shitou', s.event.posts.right) < 0.5, 'back at their places');
}));

test('hold: whoever is before the gun when it begins comes behind it round the player\'s other side from the aim, not through the line of fire; a player who works at a post\'s side has nobody pushed against them', () => noLead(() => {
  // Beside the control box, as one stands who has worked it: 老周 is a metre before the gun and 0.85 m beside the aim.
  const s = yard(5.9, -229.1);
  s.gate.start();
  let before = 0;
  s.run(5, () => { if (s.ahead('zhou') > 0.3) before += STEP; });
  assert.ok(before < 1.5, `zhou was before the gun for ${before.toFixed(1)} s`);
  assert.ok(Math.hypot(s.at('zhou').x - s.goal('zhou').x, s.at('zhou').z - s.goal('zhou').z) < 0.5, 'and stands at their place');
  // 0.9 m from the east post there is no room for two.
  s.put(s.event.posts.right.x + 0.7, s.event.posts.right.z + 0.5, SOUTH);
  s.run(4);
  assert.notDeepEqual([s.goal('shitou').x, s.goal('shitou').z], [s.event.posts.right.x, s.event.posts.right.z]);
  for (const id of ['zhou', 'hui', 'shitou']) assert.ok(Math.hypot(s.at(id).x - s.player.pos.x, s.at(id).z - s.player.pos.z) > S.keep - 0.05, `${id} keeps off the player`);
}));

test('hold: a place that stands still is walked to as such: a player who walks away across the yard does not carry the two along', () => noLead(() => {
  const s = yard(-4, -226);
  s.gate.start();
  const there = { hui: null, shitou: null };
  let t = 0;
  s.walkTo(12, -226, { max: 5, each: () => {
    t += STEP;
    if (there.hui === null && s.off('hui', s.event.posts.left) < 0.3) there.hui = t;
    if (there.shitou === null && s.off('shitou', s.event.posts.right) < 0.3) there.shitou = t;
  } });
  assert.ok(there.hui !== null && there.hui < 1.5, `hui was at her place after ${there.hui} s of the player's walk`);
  assert.ok(there.shitou !== null && there.shitou < 2.5, `shitou was at theirs after ${there.shitou} s`);
}));

test('hold: a post that is not free is not taken: with the player on it the companion keeps its slot; a step to and fro at the edge of hold.within does not call anybody off', () => noLead(() => {
  const s = yard();
  s.gate.start();
  s.run(5);
  const post = s.event.posts.right;
  s.put(post.x, post.z, SOUTH);
  s.run(3);
  const d = Math.hypot(s.at('shitou').x - post.x, s.at('shitou').z - post.z);
  assert.ok(d > S.keep && d < 4, `shitou stands ${d.toFixed(2)} m from the player on their place`);
  // The west post, from the edge of its reach: there at first, then half a metre farther and back again.
  const left = s.event.posts.left;
  const x = left.x; const z = left.z + S.hold.within - 0.2;
  s.put(x, z, SOUTH);
  s.run(8);
  assert.ok(s.off('hui', left) < 0.5, `hui is ${s.off('hui', left).toFixed(2)} m from her place`);
  for (const by of [0.6, -0.6, 1.3]) { s.put(x, z + by, SOUTH); s.run(1); assert.deepEqual([s.goal('hui').x, s.goal('hui').z], [left.x, left.z], `${by} m`); }
  s.put(x, z + 2.4, SOUTH);
  s.run(0.5);
  assert.notDeepEqual([s.goal('hui').x, s.goal('hui').z], [left.x, left.z], 'two metres farther she is called off');
}));

test('hold: once passing counts and the player stands before the opening the posts are given up: everybody goes through behind them, and passing ends the hold', () => noLead(() => {
  const s = yard();
  s.gate.start();
  // Before that step a player before the opening goes nowhere, and nobody is called off.
  s.run(G.stepTime + G.slide + 0.5);
  s.walkTo(0, -230.8, { max: 6 });
  s.player.yaw = NORTH;
  s.run(1);
  assert.equal(s.gate.clock.step, 1);
  assert.ok(s.off('hui', s.event.posts.left) < 0.6, 'in step 1 she keeps her place');
  s.walkTo(6, -229, { max: 6 });
  s.player.yaw = SOUTH;
  while (s.gate.clock.step < G.passFrom || s.campaign.snapshot().gate.door < G.passFrom) s.step();
  s.run(0.5);
  assert.ok(s.off('hui', s.event.posts.left) < 0.5 && s.off('shitou', s.event.posts.right) < 0.5, 'and in step 2, for as long as the player stays where they were');
  s.walkTo(0, -230.8, { max: 6 });
  s.player.yaw = NORTH;
  s.run(0.1);
  for (const [id, slot] of [['hui', 'left'], ['shitou', 'right']]) {
    const post = s.event.posts[slot];
    assert.ok(Math.hypot(s.goal(id).x - post.x, s.goal(id).z - post.z) > 1, `${id} is called off before the player has gone through`);
  }
  s.walkTo(0, -236, { max: 6 });
  let waited = 0;
  while (s.gate.clock.hold && waited < 10) { s.step(); waited += STEP; }
  assert.deepEqual([s.gate.clock.ended, s.gate.through()], ['passed', true]);
  assert.ok(waited < 3, `the player waited ${waited.toFixed(2)} s beyond the gate`);
  assert.equal(s.of('campaign:squad:placed').length, 0, 'nobody had to be put there');
  // Beyond the gate they walk as on the road again: behind somebody who goes north.
  s.run(2);
  s.player.yaw = NORTH;
  s.run(2);
  for (const id of ['zhou', 'hui', 'shitou']) assert.ok(s.at(id).z > s.player.pos.z - 0.3, `${id} walks behind`);
}));

test('line of fire: a player in a corner who aims along the wall a companion stands at: with no room on its own side nor behind the gun it steps through to the other side, and does not stay before the gun', () => noLead(() => {
  const s = yard(12.4, -230.9);
  s.gate.start();
  s.run(6);
  s.walkTo(13.8, -230.9, { max: 2 });
  s.player.yaw = Math.PI / 2;               // west, along the gate wall
  s.at('shitou').set(7.9, 0, -231.6);
  const was = s.squad().tally().find((t) => t.id === 'shitou').lane;
  s.run(4);
  const inLane = s.squad().tally().find((t) => t.id === 'shitou').lane - was;
  assert.ok(inLane < 0.6, `${inLane.toFixed(2)} s in the line of fire`);
}));

test('hold: with the gate open wide enough nobody\'s place is in the gateway or beyond it, wherever in the yard the player stands and looks; whoever is in the gateway or beyond comes back to their place', () => noLead(() => {
  const s = yard();
  s.gate.start();
  while (s.gate.clock.step < G.passFrom || s.campaign.snapshot().gate.door < G.passFrom) s.step();
  const face = s.level.doors.gate.r[3];
  let read = 0;
  for (let x = -12; x <= 12; x += 4) {
    for (const z of [-230.8, -228, -224]) {
      for (let k = 0; k < 6; k++) {
        s.put(x, z, (k * Math.PI) / 3);
        s.run(0.1);
        const passing = Math.abs(x) < 4 && z - face < S.hold.passing;
        if (passing) continue;
        for (const g of s.squad().goals()) { read += 1; assert.ok(g.z - face >= P.radius - 1e-9, `${g.id}'s place is at ${g.x.toFixed(1)}, ${g.z.toFixed(1)} with the player at ${x}, ${z} looking ${k * 60} degrees`); }
      }
    }
  }
  assert.ok(read > 200, `${read} places read`);
  // 阿慧 stands in the gateway, and then beyond it: back by the way she came, not on up the road.
  s.put(6, -229, SOUTH);
  s.run(3);
  for (const from of [[1.5, -232.4], [2, -237]]) {
    s.at('hui').set(from[0], 0, from[1]);
    let north = 0;
    s.run(5, () => { north = Math.min(north, s.at('hui').z); });
    assert.ok(north > from[1] - 0.6, `from ${from.join(', ')} she went to z ${north.toFixed(1)}`);
    assert.ok(s.off('hui', s.event.posts.left) < 0.5, `from ${from.join(', ')} she is ${s.off('hui', s.event.posts.left).toFixed(1)} m from her place`);
  }
}));

test('hold: after it, and in a try that begins while the last one\'s hold ran, the slots are the road\'s; without posts of the level, or with hold.within 0, the companions stand on the gate\'s side by the player', () => noLead(() => {
  const s = yard();
  s.gate.start();
  s.run(6);
  assert.ok(s.off('hui', s.event.posts.left) < 0.5);
  s.start();
  s.open();
  s.put(6, -229, SOUTH);
  s.run(3);
  assert.equal(s.gate.clock.state, 'idle');
  assert.ok(s.off('hui', s.event.posts.left) > 5, 'no hold: no post');
  // The clock runs out with the player in the yard: the hold is over and the road leads on.
  s.gate.start();
  s.run(G.steps * G.stepTime + 3);
  assert.equal(s.gate.clock.hold, false);
  assert.ok(['zhou', 'hui', 'shitou'].filter((id) => s.ahead(id) > 0.5).length >= 2, 'behind somebody who will walk north');
  withSquad({ hold: { ...S.hold, within: 0 } }, () => {
    const t = yard(0, -222);
    t.gate.start();
    t.run(5);
    for (const id of ['zhou', 'hui', 'shitou']) {
      assert.ok(t.ahead(id) < 0.3, `${id} before the gun`);
      assert.ok(Math.hypot(t.at(id).x - t.player.pos.x, t.at(id).z - t.player.pos.z) < S.slots.rear + 0.5, `${id} by the player`);
    }
  });
}));

test('hold: a try lost while the gate opened: the next one begins at the market\'s door with everybody where any start from there has them', () => noLead(() => {
  const s = stage({ horde: false, guns: true, storage: storageStandIn() });
  s.start();
  s.open();
  s.put(17, -162, NORTH);
  s.run(0.5);
  const where = () => s.mates().map((b) => [b.id, +b.pos.x.toFixed(6), +b.pos.z.toFixed(6)]);
  s.campaign.fail();
  s.start({ resume: true });
  const quiet = where();
  assert.equal(s.campaign.snapshot().checkpoint.reached, 'market');
  s.put(6, -229, SOUTH);
  s.run(1);
  assert.equal(s.campaign.part('gate').start(), true);
  s.run(4);
  s.campaign.fail();
  s.start({ resume: true });
  assert.deepEqual(where(), quiet);
}));
