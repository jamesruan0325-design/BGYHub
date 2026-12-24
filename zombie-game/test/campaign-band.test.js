// Tests of the arithmetic of tools/campaign-band.mjs: the list of seeds, a rate with its standard
// error, the coefficient of variation, and the rows of the pacing bands worked out from the JSON of
// runs (made up here; a real run needs a browser).
// Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { seedList, rate, mean, median, variation, rowOf, bands, table, tideBands, variety, LIMITS } from '../tools/campaign-band.mjs';
import { parseSet, fateCounts, tideRows } from '../tools/campaign-sim.mjs';

/** The JSON of a run, as tools/campaign-sim.mjs writes it, with only what the table reads. */
function run({ page = 'desktop', seed = 1, state = 'done', time = 100, tides = [], shares = { quiet: 0.3, dread: 0.4, tide: 0.2, lull: 0.1, hold: 0 }, inView = 0, death = null, calls = 40 } = {}) {
  return {
    page, seed, bot: 'shooter',
    // A run's time is the chapter's clock (B-18); the seconds since the run was entered are a few more, and are not it.
    end: { state, metres: state === 'done' ? 312 : 150, zone: state === 'done' ? 'shelterB' : 'market', clock: time, time: time + 7.5, health: 50, road: { mostAlive: 12, stuckSeconds: 0 } },
    director: { shares, tides: tides.map(([at, before, peak], index) => ({ index, at, strainBefore: before, strainPeak: peak })), outside: time - 1 },
    created: new Array(30).fill(0), inView, edgeInView: inView, kills: [], hurts: [[1, 10, 90, 'melee']], death,
    worst: { calls: { calls }, triangles: { triangles: 30000 } }, fields: { meanMs: 0.2, maxMs: 0.6 },
    stuck: { seconds: 1.5 }, errors: [], waveGame: {},
  };
}

test('band: a list of seeds is ranges and single numbers', () => {
  assert.deepEqual(seedList('1-3'), [1, 2, 3]);
  assert.deepEqual(seedList('1-2,7, 9'), [1, 2, 7, 9]);
  assert.deepEqual(seedList('4'), [4]);
  assert.deepEqual(seedList(''), []);
});

test('band: a rate carries its standard error; a mean, a median and a coefficient of variation are what the books say', () => {
  const r = rate(9, 12);
  assert.equal(r.share, 75);
  assert.ok(Math.abs(r.se - 12.5) < 1e-9, 'sqrt(0.75 * 0.25 / 12) = 0.125');
  assert.equal(r.text, '75.0 % ± 12.5 (9 of 12)');
  assert.deepEqual([rate(0, 0).share, rate(0, 0).text], [null, '0 of 0']);
  assert.equal(rate(6, 6).se, 0, 'six of six says nothing about its own error: the report must say so in words');
  const m = mean([2, 4, 4, 4, 5, 5, 7, 9]);
  assert.equal(m.mean, 5);
  assert.ok(Math.abs(m.sd - Math.sqrt(32 / 7)) < 1e-12);
  assert.ok(Math.abs(m.se - Math.sqrt(32 / 7 / 8)) < 1e-12);
  assert.equal(median([5, 1, 9]), 5);
  assert.equal(median([4, 1, 9, 6]), 5);
  assert.equal(median([]), null);
  assert.equal(variation([10]), null);
  assert.equal(variation([10, 10, 10]), 0);
  assert.ok(Math.abs(variation([10, 20, 30]) - 0.5) < 1e-12);
});

test('band: the rows of the pacing bands from a handful of runs', () => {
  const rows = [
    run({ seed: 1, time: 100, tides: [[20, 0, 30], [50, 5, 20], [95, 10, 45]] }),
    run({ seed: 2, time: 140, tides: [[30, 0, 25], [60, 0, 10]] }),
    run({ seed: 3, state: 'failed', time: 60, tides: [[25, 0, 60]], death: { state: 'tide' } }),
    run({ page: 'touch', seed: 1, time: 120, tides: [] }),
    run({ page: 'touch', seed: 2, state: 'failed', time: 80, death: { state: 'lull' } }),
    run({ page: 'touch', seed: 3, state: 'playing', time: 900 }),
  ].map(rowOf);
  assert.deepEqual(rows.map((r) => r.how), ['arrived', 'arrived', 'died', 'arrived', 'died', 'ran out of time']);
  const b = bands(rows);
  assert.deepEqual([b.completes.desktop.k, b.completes.desktop.n, b.completes.touch.k, b.completes.touch.n, b.completes.all.k], [2, 3, 1, 3, 3]);
  assert.ok(Math.abs(b.pagesApart.points + 33.333) < 0.01, 'touch is 33 points under desktop');
  assert.ok(Math.abs(b.pagesApart.se - Math.hypot(b.completes.desktop.se, b.completes.touch.se)) < 1e-12);
  assert.equal(b.medianTime, 120, 'of the three completed runs: 100, 120, 140');
  // Gaps between tide starts, pooled: 30 and 45 from the first run, 30 from the second.
  assert.equal(b.gaps.n, 3);
  assert.ok(Math.abs(b.gaps.cv - variation([30, 45, 30])) < 1e-12);
  assert.deepEqual([b.gapsPerRun.k, b.gapsPerRun.n], [1, 1], 'one run had three tides; its two gaps vary by more than a quarter');
  // Lifts of strain: 30, 15, 35, 25, 10, 60 -> four of six reach 20.
  assert.deepEqual([b.lifts.k, b.lifts.n], [4, 6]);
  assert.ok(Math.abs(b.calm.pooled - 40) < 1e-9, 'Quiet 30 % and Lull 10 % of every run');
  assert.deepEqual([b.deathsInLull.k, b.deathsInLull.n], [1, 2]);
  assert.deepEqual(b.deathStates, { tide: 1, lull: 1 });
  assert.deepEqual([b.created, b.inView, b.errors], [180, 0, 0]);
  const text = table(rows, 'shooter').join('\n');
  assert.match(text, /completes without a retry, desktop\s+66\.7 % ± 27\.2 \(2 of 3\)/);
  assert.match(text, /created in view\s+0 of 180/);
});

test('band: a run over a limit is marked in the table, and one creature in view is counted', () => {
  const rows = [run({ calls: LIMITS.drawCalls + 1, inView: 1 })].map(rowOf);
  const lines = table(rows, 'shooter');
  assert.match(lines[2], new RegExp(`${LIMITS.drawCalls + 1}!`));
  assert.equal(bands(rows).inView, 1);
});

test('harness: an experiment is a list of numbers by name; the fates of the creatures are counted by why they were made', () => {
  assert.deepEqual(parseSet(''), []);
  assert.deepEqual(parseSet('campaign.director.tide.runners=0.5, campaign.aliveCap=30'), [['campaign.director.tide.runners', 0.5], ['campaign.aliveCap', 30]]);
  assert.throws(() => parseSet('campaign.aliveCap'), /name=number/);
  assert.throws(() => parseSet('campaign.aliveCap=many'), /name=number/);
  const fates = [
    ['tide', 'walker', 40, 'killed', 44, 12.5, 12.5, null],
    ['tide', 'runner', 40, 'killed', 43, 2.1, 2.1, null],
    ['tide', 'walker', 41, 'removed, lost', 60, 80, 20, null],
    ['stander', 'walker', 3, 'killed asleep', 20, 18, 18, null],
    ['stander', 'walker', 5, 'there at the end', null, null, 30, null],
  ];
  assert.deepEqual(fateCounts(fates), {
    tide: { made: 3, near: 1, killed: 2, 'removed, lost': 1 },
    stander: { made: 2, near: 0, 'killed asleep': 1, 'there at the end': 1 },
  });
  const rows = [run({ seed: 1 })].map((r) => rowOf({ ...r, fates }));
  const b = bands(rows);
  assert.deepEqual(b.fates.tide, { made: 3, near: 1, killed: 2, 'removed, lost': 1 });
  assert.match(table(rows, 'shooter').join('\n'), /made for "tide"\s+3: killed 2, removed, lost 1; came within 3 m of the player: 33\.3 %/);
});

test('harness: a tide\'s row is made of its own creatures: those created after its warning and before the next one', () => {
  // [why, type, made, fate, time of it, metres then, nearest, woke, first within 10 m, first within 3 m]
  const fates = [
    ['dread', 'walker', 30, 'killed', 35, 9, 9, null, 34, null],
    ['tide', 'walker', 43, 'killed', 52, 6, 6, null, 50, null],
    ['tide', 'runner', 43, 'killed', 55, 1.2, 1.2, null, 49.5, 53],
    ['tide', 'walker', 45.5, 'removed, behind', 70, 62, 20, null, null, null],
    ['tide', 'walker', 103, 'there at the end', null, null, 30, null, null, null],
    ['tide', 'runner', 103, 'killed', 110, 14, 14, null, null, null],
  ];
  const res = {
    events: [
      [40, 'campaign:tide', { index: 0, side: 'ahead' }], [61, 'campaign:state', { state: 'lull', from: 'tide' }],
      [80, 'campaign:state', { state: 'quiet', from: 'lull' }], [100, 'campaign:tide', { index: 1, side: 'behind' }],
    ],
    director: { tides: [
      { index: 0, at: 40.1, metres: 20, total: 4, out: 3, strainBefore: 5, strainPeak: 47.5, end: 'spent', seconds: 20 },
      { index: 1, at: 100.1, metres: 150, total: 9, out: 2, strainBefore: 0, strainPeak: 3, end: null, seconds: null },
    ] },
    fates,
  };
  const rows = tideRows(res);
  assert.deepEqual(rows[0], {
    index: 0, at: 40, metres: 20, side: 'ahead', total: 4, out: 3, made: 3, runners: 1, near10: 2, near3: 1, first10: 9.5, first3: 13,
    strainBefore: 5, strainPeak: 47.5, lift: 42.5, end: 'spent', seconds: 20, rest: 21, gone: 30, killed: 2, removed: 1, left: 0,
  });
  // The second tide: nobody of it came near, one of it was still there when the run ended, and no Lull followed.
  assert.deepEqual([rows[1].made, rows[1].near10, rows[1].near3, rows[1].first10, rows[1].lift, rows[1].end, rows[1].rest, rows[1].gone, rows[1].left],
    [2, 0, 0, null, 3, null, null, null, 1]);
  assert.deepEqual(tideRows({ events: [], director: { tides: [] }, fates }), []);

  // The band tool's reading of them: one tide of two reached the player, one of two lifted strain by 20, one never ended.
  const t = tideBands([{ tideRows: rows }]);
  assert.deepEqual([t.n, t.own, t.unmet.k, t.unmet.n, t.lifts.k, t.unended.k, t.near3Share.k, t.near3Share.n], [2, 2, 1, 2, 1, 1, 1, 5]);
  assert.deepEqual(t.ends, { spent: 1, run: 1 });
  assert.deepEqual([t.first10.n, t.first10.median, t.first10.never.k, t.seconds.median, t.rest.median, t.gone.median], [1, 9.5, 1, 20, 21, 30]);
  // A tide the gate's hold cut off is counted, and told apart where a tide is judged.
  const cut = tideBands([{ tideRows: [rows[0], { ...rows[1], end: 'hold', seconds: 4 }] }]);
  assert.deepEqual([cut.n, cut.own, cut.unmetOwn.k, cut.unmetOwn.n, cut.liftsOwn.k, cut.liftsOwn.n, cut.unended.k], [2, 1, 0, 1, 1, 1, 0]);
});

test('band: a player who retries: arrived at the first try, arrived within the retries, and where each try failed', () => {
  const tried = (seed, tries, state) => ({
    ...run({ page: 'touch', seed, state, time: 200, death: state === 'failed' ? { state: 'hold', zone: 'checkpoint', metres: 268, down: { zone: 'checkpoint', metres: 267.5, state: 'hold' } } : null }),
    retries: 3, tries,
    attempts: Array.from({ length: tries - 1 }, () => ({ metres: 270, zone: 'checkpoint', clock: 190, death: { state: 'hold', down: { zone: 'checkpoint', metres: 266 } }, again: { metres: 188 } })),
  });
  const rows = [tried(1, 1, 'done'), tried(2, 3, 'done'), tried(3, 4, 'failed'), tried(4, 1, 'done')].map((r) => rowOf({ ...r, end: { ...r.end, checkpoint: { retries: r.tries - 1 } } }));
  assert.deepEqual(rows.map((r) => [r.tries, r.ownRetries]), [[1, 0], [3, 2], [4, 3], [1, 0]]);
  const b = bands(rows);
  assert.deepEqual([b.completes.all.k, b.completes.all.n], [2, 4], 'two arrived at the first try');
  assert.deepEqual([b.withRetries.k, b.withRetries.n, b.retries], [3, 4, 3], 'three arrived within three retries');
  assert.deepEqual(b.tries, { 1: 2, 3: 1, never: 1 });
  assert.equal(b.failedTries.length, 6, 'two tries of seed 2 and all four of seed 3');
  assert.deepEqual(b.failedTries[0], { page: 'touch', seed: 2, try: 1, zone: 'checkpoint', metres: 266, state: 'hold' });
  const text = table(rows, 'thumbs').join('\n');
  assert.match(text, /completes without a retry, touch\s+50\.0 % ± 25\.0 \(2 of 4\)/);
  assert.match(text, /completes with up to 3 retries\s+75\.0 % ± 21\.7 \(3 of 4\); tries it took: 1: 2, 3: 1, never arrived: 1/);
  // A table without retries does not speak of them, and a run without the field took one try.
  const plain = [run({ seed: 1 }), run({ seed: 2, state: 'failed', death: { state: 'tide' } })].map(rowOf);
  assert.deepEqual([plain[0].tries, bands(plain).retries, bands(plain).completes.all.k], [1, 0, 1]);
  assert.doesNotMatch(table(plain, 'shooter').join('\n'), /retries  /);
});

test('band: the variety row: the gun at the start, the overlap of two runs\' Stander sets, where each tide begins', () => {
  const drawn = (seed, gun, standers, tides) => rowOf({ ...run({ seed, tides }), draws: { guns: [gun, 'rifle'], standers } });
  const rows = [
    drawn(1, 'shotgun', ['walker', null, 'walker', 'runner'], [[20, 0, 30]]),
    drawn(2, 'smg', ['walker', 'walker', null, 'walker'], [[30, 0, 30], [90, 0, 30]]),
    drawn(3, 'smg', [null, null, null, 'walker'], []),
  ];
  // run() gives every tide of a made-up run no place along the way: put the places in.
  rows[0].tideMetres = [40];
  rows[1].tideMetres = [100, 250];
  rows[2].tideMetres = [];
  const v = variety(rows);
  assert.deepEqual(v.guns, { shotgun: 1, smg: 2 });
  // Sets {0, 2, 3}, {0, 1, 3}, {3}: shared 2 of a mean size 3; 1 of 2; 1 of 2.
  assert.equal(v.pairs, 3);
  assert.ok(Math.abs(v.overlap - (2 / 3 + 1 / 2 + 1 / 2) / 3) < 1e-12);
  assert.ok(Math.abs(v.jaccard - (2 / 4 + 1 / 3 + 1 / 3) / 3) < 1e-12);
  assert.ok(Math.abs(v.standing.mean - 7 / 3) < 1e-12);
  assert.deepEqual(v.starts.map((x) => [x.tide, x.n]), [[1, 2], [2, 1]]);
  assert.ok(Math.abs(v.starts[0].sd - Math.sqrt(1800)) < 1e-9, 'the first tide began at 40 m and at 100 m');
  assert.equal(v.starts[1].sd, null, 'one second tide has no spread');
  assert.match(table(rows, 'shooter').join('\n'), /the gun at the start\s+shotgun 1, smg 2/);
});
