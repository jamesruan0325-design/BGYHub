// The arithmetic of tools/lib/specials-count.mjs: what a run file says of the journey's three
// infected of its own, and the rows 22, 24, 26 and 27 of the band table. The records are made up
// here, in the form tools/campaign-sim.mjs collects them in the page.
import test from 'node:test';
import assert from 'node:assert/strict';
import { specialsOf, specialsAmong, specialsLines, ALARM_TAIL, SPECIAL_LIMITS } from '../tools/lib/specials-count.mjs';
import { rowOf, table, bands } from '../tools/campaign-band.mjs';

const made = (id, t, more = {}) => ({ try: t, id, made: 10, met: 12, end: null, how: null, by: null, x: 1, z: -90, asked: false, away: 20, inView: false, edgeInView: false, ...more });
const none = () => ({ made: [], events: [], hurts: [], downs: [], near: [], ends: [{ try: 1, time: 200, failed: false }] });

test('the block: nothing collected is no block; a run whose three did nothing yet has zeros', () => {
  assert.equal(specialsOf(null), null);
  const b = specialsOf(none());
  assert.deepEqual([b.made, b.met, b.inView, b.near], [[], [], 0, []]);
  assert.deepEqual(b.mole, { cracks: 0, missed: 0, holds: [] });
  assert.deepEqual(b.gong, { strokes: 0, brass: 0, looks: 0, calms: 0, alarms: [] });
  assert.deepEqual(b.lamp, { strikes: 0, out: [], lit: [], relit: [] });
});

test('the block: met are the kinds some survivor had in sight, in any try, but not one that a tool had put there', () => {
  const raw = none();
  raw.made = [made('mole', 1), made('gong', 1, { met: null }), made('snuffer', 1, { asked: true }), made('gong', 2, { met: 80, inView: true })];
  const b = specialsOf(raw);
  assert.deepEqual(b.met, ['mole', 'gong']);
  assert.equal(b.inView, 1);
});

test('a hold runs from its event to the next free or the Mole\'s death; the player\'s harm in it is the Mole\'s own, a companion\'s is all of it; a try that ends closes it', () => {
  const raw = none();
  raw.ends = [{ try: 1, time: 60, failed: true }, { try: 2, time: 100, failed: false }];
  raw.events = [
    [1, 20, 'mole', { phase: 'crack', whom: 'you' }], [1, 20.7, 'mole', { phase: 'miss', whom: 'you' }],
    [1, 30, 'mole', { phase: 'crack', whom: 'you' }], [1, 30.7, 'mole', { phase: 'hold', whom: 'you' }], [1, 32.7, 'mole', { phase: 'free', whom: 'you', by: 'kick' }],
    [1, 58, 'mole', { phase: 'hold', whom: 'hui' }],
    [2, 10, 'mole', { phase: 'hold', whom: 'zhou' }], [2, 14, 'mole', { phase: 'dead', by: { source: 'bullet' } }],
  ];
  raw.hurts = [[1, 31, 'you', 6, 'mole'], [1, 32, 'you', 6, 'mole'], [1, 32, 'you', 20, 'melee'], [1, 33, 'you', 9, 'mole'], [2, 11, 'zhou', 4, ''], [2, 11, 'you', 6, 'mole'], [1, 11, 'zhou', 4, '']];
  const { mole } = specialsOf(raw);
  assert.deepEqual([mole.cracks, mole.missed], [2, 1]);
  assert.deepEqual(mole.holds, [
    { try: 1, at: 30.7, whom: 'you', seconds: 2, harm: 12, by: 'kick' },
    { try: 1, at: 58, whom: 'hui', seconds: 2, harm: 0, by: 'the try ended' },
    { try: 2, at: 10, whom: 'zhou', seconds: 4, harm: 4, by: 'killed' },
  ]);
});

test('an alarm costs what is lost until the Gong-Beater is silent and a while after; a try that fails in that time is lost to it', () => {
  const raw = none();
  raw.ends = [{ try: 1, time: 100, failed: true }, { try: 2, time: 300, failed: false }];
  raw.made = [made('gong', 1, { end: 70, how: 'dead' }), made('gong', 2, { end: 120, how: 'behind' })];
  raw.events = [
    [1, 40, 'gong', { phase: 'stroke', x: 0, z: -90 }], [1, 42, 'gong', { phase: 'look', x: 0, z: -90 }], [1, 43, 'gong', { phase: 'calm', x: 0, z: -90 }], [1, 48, 'gong', { phase: 'look', x: 0, z: -90 }],
    [1, 49, 'gong', { phase: 'brass', x: 0, z: -90 }],
    [1, 50, 'gong', { phase: 'alarm', by: 'seen', x: 0, z: -90 }], [2, 60, 'gong', { phase: 'alarm', by: 'brass', x: 0, z: -90 }],
  ];
  raw.hurts = [[1, 49, 'you', 5, 'melee'], [1, 55, 'you', 10, 'melee'], [1, 99, 'hui', 7, ''], [2, 290, 'you', 3, 'melee'], [2, 331, 'you', 50, 'melee']];
  raw.downs = [[1, 99, 'you'], [1, 45, 'hui']];
  const { gong } = specialsOf(raw);
  assert.deepEqual([gong.strokes, gong.brass, gong.looks, gong.calms], [1, 1, 2, 1]);
  assert.equal(ALARM_TAIL, 30);
  assert.deepEqual(gong.alarms, [
    { try: 1, at: 50, by: 'seen', x: 0, z: -90, silent: 20, harm: 17, downs: 1, lost: true },
    { try: 2, at: 60, by: 'brass', x: 0, z: -90, silent: null, harm: 3, downs: 0, lost: false },
  ]);
});

test('an alarm whose Gong-Beater is left behind alive costs what is lost until the player is too far off to be called on, and a while after', () => {
  const raw = none();
  raw.ends = [{ try: 1, time: 300, failed: true }, { try: 2, time: 90, failed: true }];
  raw.made = [made('gong', 1, { end: null }), made('gong', 2, { end: null })];
  raw.events = [[1, 50, 'gong', { phase: 'alarm', by: 'seen', x: 0, z: -90 }], [2, 60, 'gong', { phase: 'alarm', by: 'seen', x: 0, z: -90 }]];
  raw.hurts = [[1, 60, 'you', 10, 'melee'], [1, 99, 'hui', 7, ''], [1, 101, 'you', 30, 'melee'], [1, 299, 'you', 50, 'melee'], [2, 80, 'you', 90, 'melee']];
  raw.downs = [[1, 98, 'hui'], [1, 299, 'you'], [2, 81, 'you']];
  raw.left = [[1, 70]];
  const { gong } = specialsOf(raw);
  assert.deepEqual(gong.alarms, [
    { try: 1, at: 50, by: 'seen', x: 0, z: -90, silent: null, harm: 17, downs: 1, lost: false },
    { try: 2, at: 60, by: 'seen', x: 0, z: -90, silent: null, harm: 90, downs: 1, lost: true },
  ]);
});

test('the lamps: strikes, those that went out, and each zone that was lit again once a try', () => {
  const raw = none();
  raw.events = [
    [1, 20, 'lamp', { phase: 'strike', zone: 'road', lamp: 0 }], [1, 21.5, 'lamp', { phase: 'out', zone: 'road', lamp: 0 }],
    [1, 24, 'lamp', { phase: 'out', zone: 'road', lamp: 2 }], [1, 40, 'lamp', { phase: 'lit', zone: 'road', lamp: 0, by: 'you' }], [1, 40.5, 'lamp', { phase: 'lit', zone: 'road', lamp: 2, by: 'you' }],
  ];
  const { lamp } = specialsOf(raw);
  assert.equal(lamp.strikes, 1);
  assert.deepEqual(lamp.out.map((o) => o.lamp), [0, 2]);
  assert.deepEqual(lamp.relit, [{ try: 1, zone: 'road', at: 40 }]);
});

// ---- the rows ------------------------------------------------------------------------------------------------

const row = (specials, more = {}) => ({ bot: 'newcomer', done: true, specials, ...more });
/** A block with these holds, alarms and near places. */
const block = ({ met = [], holds = [], cracks = 0, missed = 0, alarms = [], strokes = 0, near = [], out = 0, snuffers = 1, failed = 0 } = {}) => ({
  made: [...new Array(snuffers)].map(() => made('snuffer', 1, { how: 'dead', end: 30 })), met, inView: 0,
  mole: { cracks, missed, holds: holds.map(([whom, seconds, harm, by]) => ({ try: 1, at: 1, whom, seconds, harm, by })) },
  gong: { strokes, brass: 0, alarms: alarms.map(([by, harm, lost]) => ({ try: 1, at: 1, by, harm, downs: 0, lost, silent: 5 })) },
  lamp: { strikes: out, out: new Array(out).fill({}), lit: [], relit: [] }, near,
  tries: [...new Array(failed).fill({ failed: true }), { failed: false }],
});

test('the rows: no run with the block, no row; runs whose three did nothing yet are told and judged by nothing they cannot show', () => {
  assert.deepEqual(specialsLines(specialsAmong([row(null), row(null)])), []);
  const b = specialsAmong([row(block({ met: ['mole', 'gong'] })), row(block({ met: ['gong'] }))]);
  assert.deepEqual([b.mole.ok, b.gong.ok, b.lamp.ok], [null, null, null]);
  assert.equal(b.met.share.share, 50);
  assert.equal(b.met.ok, false, 'one of two arriving runs met two of them');
  const lines = specialsLines(b);
  assert.deepEqual(lines.map((l) => /^ {2}(\d\d) /.exec(l)[1]), ['22', '24', '26', '27']);
  assert.ok(!lines[0].endsWith('!') && !lines[1].endsWith('!') && !lines[2].endsWith('!'));
  assert.match(lines[3], /at least 2 of them met in 50\.0 % ± 35\.4 \(1 of 2\) of the runs that arrived \(at least 70 %\) !/);
});

test('row 22: the share of runs the player was held in, the median hold and what it cost, each against its limit', () => {
  assert.deepEqual(SPECIAL_LIMITS.mole, { heldShare: 50, hold: 3, health: 25 });
  const good = [row(block({ met: ['mole'], cracks: 3, missed: 1, holds: [['you', 2, 12, 'kick'], ['hui', 3, 8, 'shot']] })), row(block({ met: ['mole'], cracks: 1, missed: 1 }))];
  const g = specialsAmong(good).mole;
  assert.deepEqual([g.held.share, g.yours, g.theirs, g.seconds, g.health, g.avoided.k, g.avoided.n, g.ok], [50, 1, 1, 2.5, 12, 2, 4, true]);
  assert.deepEqual(g.by, { kick: 1, shot: 1 });
  const bad = (holds) => specialsAmong([row(block({ holds })), row(block())]).mole.ok;
  assert.equal(bad([['you', 3.5, 12, 'kick']]), false, 'too long');
  assert.equal(bad([['you', 2, 26, 'kick']]), false, 'too dear');
  assert.equal(specialsAmong([row(block({ holds: [['you', 2, 1, 'kick']] }))]).mole.ok, false, 'held in every run');
  assert.equal(specialsAmong([row(block({ holds: [['you', 2, 1, 'kick']] }), { bot: 'shooter' })]).mole.ok, true, 'the share is the newcomer\'s');
});

test('row 24: an alarm in 15 to 60 % of the newcomer\'s runs, and no more than one lost try in five to it', () => {
  const quiet = () => row(block({ strokes: 9 }));
  const loud = (lost = false, failed = 0) => row(block({ strokes: 9, alarms: [['seen', 30, lost]], failed }));
  assert.equal(specialsAmong([loud(), quiet(), quiet()]).gong.ok, true);
  assert.equal(specialsAmong([loud(), loud(), quiet()]).gong.ok, false, 'two of three');
  assert.equal(specialsAmong([quiet(), quiet()]).gong.ok, false, 'none, though it beat its gong');
  assert.equal(specialsAmong([loud(true, 1), quiet(), quiet()]).gong.ok, false, 'the one lost try was lost to it');
  assert.equal(specialsAmong([loud(true, 5), quiet(), quiet()]).gong.ok, true, 'one of five');
  assert.equal(specialsAmong([{ ...loud(), bot: 'shooter' }]).gong.ok, null, 'told for any other bot');
});

test('row 26: every infected made nearer than the band stands in a dark zone; row 27 counts the runs that arrived', () => {
  const near = (dark) => ({ try: 1, time: 5, type: 'walker', x: 0, z: 0, away: 10, zone: 'road', dark });
  assert.equal(specialsAmong([row(block({ near: [near(true), near(true)], out: 2 }))]).lamp.ok, true);
  const b = specialsAmong([row(block({ near: [near(true), near(false)], out: 2 }))]);
  assert.deepEqual([b.lamp.ok, b.lamp.near, b.lamp.bright, b.lamp.outEach], [false, 2, 1, 2]);
  const met = specialsAmong([row(block({ met: ['mole', 'snuffer'] })), row(block({ met: [] }), { done: false })]).met;
  assert.deepEqual([met.share.share, met.share.n, met.ok], [100, 1, true]);
});

test('row 26 tells of the bus yard\'s own Lamp-Snuffer apart from the road\'s: how many came, what they did, and how long it took them', () => {
  const run = (yard) => {
    const raw = none();
    raw.made = [made('snuffer', 1, { zone: 'oldstreet', how: 'dead', end: 30 }), ...yard.map(([t, more]) => made('snuffer', t, { zone: 'yard', made: 230, ...more }))];
    raw.events = [[1, 20, 'lamp', { phase: 'out', zone: 'oldstreet', lamp: 0 }]];
    return raw;
  };
  const none26 = specialsAmong([row(specialsOf(run([])))]);
  assert.equal(none26.lamp.yard, null);
  assert.doesNotMatch(specialsLines(none26)[2], /bus yard/);
  const one = run([[1, { met: 233, how: 'dead', end: 250 }], [2, { met: null, how: 'left', end: 270 }]]);
  one.events.push([1, 240, 'lamp', { phase: 'out', zone: 'yard', lamp: 12 }], [1, 246, 'lamp', { phase: 'out', zone: 'yard', lamp: 13 }], [1, 255, 'lamp', { phase: 'lit', zone: 'yard', lamp: 12 }]);
  for (const [i, at] of [240, 246, 252, 258].entries()) one.events.push([2, at, 'lamp', { phase: 'out', zone: 'yard', lamp: 12 + i }]);
  const b = specialsAmong([row(specialsOf(one))]);
  assert.deepEqual(b.lamp.yard, { n: 2, met: 1, killed: 1, lit: 1, out: { 2: 1, 4: 1 }, last: 22 });
  assert.match(specialsLines(b)[2], /in the bus yard 2 came, 1 seen, 1 killed, lamps out: 2 in 1, 4 in 1, the last a median 22\.0 s after it came; lit again in 1/);
});

test('the band table has the four rows of runs that have the block, and none for an older run file', () => {
  const file = (specials) => ({
    page: 'desktop', seed: 4401, bot: 'shooter', end: { state: 'done', metres: 312, zone: 'shelterB', clock: 200, time: 210, health: 50, road: { mostAlive: 12, stuckSeconds: 0 } },
    director: { shares: { quiet: 0.3, dread: 0.4, tide: 0.2, lull: 0.1, hold: 0 }, tides: [], outside: 199 }, created: [], inView: 0, edgeInView: 0, kills: [], hurts: [], death: null,
    worst: { calls: { calls: 40 }, triangles: { triangles: 30000 } }, fields: { meanMs: 0.2, maxMs: 0.6 }, stuck: { seconds: 0 }, errors: [], waveGame: {}, ...(specials ? { specials } : null),
  });
  const withThem = [rowOf(file(specialsOf({ ...none(), made: [made('mole', 1), made('gong', 1)] })))];
  assert.equal(bands(withThem).specials.runs, 1);
  const text = (rows) => table(rows, 'shooter').join('\n');
  for (const n of [22, 24, 26, 27]) assert.match(text(withThem), new RegExp(`^ {2}${n} the `, 'm'));
  assert.doesNotMatch(text([rowOf(file(null))]), /^ {2}2[2467] the /m);
});
