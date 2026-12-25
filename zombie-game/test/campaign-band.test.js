// Tests of the arithmetic of tools/campaign-band.mjs: the list of seeds, a rate with its standard
// error, the coefficient of variation, and the rows of the pacing bands worked out from the JSON of
// runs (made up here; a real run needs a browser).
// Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { seedList, rate, mean, median, variation, rowOf, bands, table, tideBands, variety, firstTides, passed, gapsVariation, passPlaces, byStartGun, settingsOf, LIMITS } from '../tools/campaign-band.mjs';
import { parseSet, fateCounts, tideRows, summarise } from '../tools/campaign-sim.mjs';
import { CONFIG } from '../src/config.js';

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

test('band: the first-try rate is told for each start gun, and the first line says how the pages were set', () => {
  const drawn = (seed, gun, state, more) => rowOf({ ...run({ seed, state }), draws: { guns: [gun, 'rifle'], standers: ['walker'] }, ...more });
  const rows = [
    drawn(1, 'shotgun', 'failed', { preset: 'low', ratio: 1.5, render: 0 }),
    drawn(2, 'shotgun', 'done', { preset: 'low', ratio: 1.5, render: 0 }),
    drawn(3, 'smg', 'done', { preset: 'low', ratio: 1.5, render: 0 }),
    drawn(4, 'smg', 'done', { preset: 'low', ratio: 1.5, render: 0 }),
    // Arrived, but at its second try: not at the first.
    { ...drawn(5, 'smg', 'done', { preset: 'low', ratio: 1.5, render: 0 }), tries: 2 },
  ];
  const g = byStartGun(rows);
  assert.deepEqual([g.shotgun.k, g.shotgun.n, g.smg.k, g.smg.n], [1, 2, 2, 3]);
  assert.deepEqual(bands(rows).completesByGun, g);
  const lines = table(rows, 'thumbs');
  assert.equal(lines[0], 'bot thumbs: 5 runs; picture preset low, pixel ratio 1.5, undrawn (a seed gives this run with these settings only)');
  assert.match(lines.join('\n'), /the same, by the gun at the start\s+shotgun 50\.0 % ± 35\.4 \(1 of 2\); smg 66\.7 % ± 27\.2 \(2 of 3\)/);
  // Runs on two presets, one of them drawn: the line names both and says so.
  assert.equal(settingsOf([...rows, drawn(6, 'smg', 'done', { preset: 'high', ratio: 1, render: 6 })]), 'picture preset high and low, pixel ratio 1 and 1.5, some drawn, some undrawn');
  // A run that does not say how its page was set (an older file) leaves the first line as it was, and one without draws has no row by gun.
  const old = [run({ seed: 1 })].map(rowOf);
  assert.equal(table(old, 'shooter')[0], 'bot shooter: 1 runs');
  assert.doesNotMatch(table(old, 'shooter').join('\n'), /by the gun at the start/);
});

// ---- the director's two rules beside the states ------------------------------------------------------------

/**
 * A run as the harness writes it since the two rules: `first` is [clock, metres] of the first
 * tide's warning (null: no tide), `rules` the numbers the page ran with (the game's when left out).
 */
function ruled({ seed = 1, first = [44, 96], breaks = 0, held = true, passes = 0, tides = 2, rules = { pass: 0.25, firstAfter: { metres: 45, clock: 40 } }, attempts, state = 'done' } = {}) {
  const r = run({ page: 'touch', seed, state, tides: Array.from({ length: tides }, (_, i) => [30 + 50 * i, 0, 30]) });
  Object.assign(r.director, { passes, firstTide: first ? { clock: first[0], metres: first[1] } : null, breaks, held });
  r.start = { rules };
  if (attempts) { r.attempts = attempts; r.tries = attempts.length + 1; r.retries = 3; }
  return r;
}

test('band: the wait the table judges by is the game\'s own', () => {
  assert.deepEqual(LIMITS.firstAfter, CONFIG.campaign.director.tide.firstAfter);
  assert.equal(LIMITS.unmet, 20);
});

test('harness: the director\'s summary carries the two rules from the road part\'s snapshot, and nulls for a page from before them', () => {
  const road = { states: { rest: 5, quiet: 30, dread: 40, tide: 20, lull: 10 }, tides: [], director: { passes: 2, firstTide: { clock: 41.5, metres: 88 }, breaks: 0, held: true } };
  const d = summarise({ end: { road } });
  assert.deepEqual([d.passes, d.firstTide, d.breaks, d.held], [2, { clock: 41.5, metres: 88 }, 0, true]);
  const old = summarise({ end: { road: { states: road.states, tides: [] } } });
  assert.deepEqual([old.passes, old.firstTide, old.breaks, old.held], [null, null, null, null]);
  // The row keeps them, and the numbers the page ran with.
  const row = rowOf(ruled({ passes: 1, first: [52, 110] }));
  assert.deepEqual([row.passes, row.firstTide, row.breaks, row.held, row.rules.firstAfter], [1, { clock: 52, metres: 110 }, 0, true, { metres: 45, clock: 40 }]);
  const before = rowOf(run({ seed: 9 }));
  assert.deepEqual([before.passes, before.firstTide, before.held, before.rules], [null, null, null, null]);
});

test('band: no tide in the first steps: first tides warned before the wait, the dwell rule\'s breaks counted apart', () => {
  const rows = [
    ruled({ seed: 1, first: [40, 96] }),                     // on the dot: not early
    ruled({ seed: 2, first: [75.1, 12], breaks: 1 }),        // before 45 m, by the dwell rule
    ruled({ seed: 3, first: [39.9, 96] }),                   // before 40 s with no break: a fault
    ruled({ seed: 4, first: [60, 44.9] }),                   // before 45 m with no break: a fault
    ruled({ seed: 5, first: null, tides: 0 }),               // held, and no tide in the run
    ruled({ seed: 6, first: [12, 190], held: false }),       // from a checkpoint beyond the start: not held
    run({ page: 'touch', seed: 7 }),                         // a page that does not tell
  ].map(rowOf);
  const f = firstTides(rows);
  assert.deepEqual([f.tries, f.n, f.early, f.breaks, f.free, f.unknown], [5, 4, 2, 1, 1, 1]);
  assert.deepEqual(f.against, { metres: 45, clock: 40 });
  assert.equal(f.mixed, false);
  assert.deepEqual(f.list.map((x) => [x.seed, x.dwell]), [[2, true], [3, false], [4, false]]);
  // Where and when: the mean and the standard deviation over the four first tides of held tries.
  assert.ok(Math.abs(f.clock.mean - (40 + 75.1 + 39.9 + 60) / 4) < 1e-9);
  assert.ok(Math.abs(f.metre.mean - (96 + 12 + 96 + 44.9) / 4) < 1e-9);
  assert.ok(Math.abs(f.metre.sd - mean([96, 12, 96, 44.9]).sd) < 1e-12 && f.metre.sd > 40);
  const text = table(rows, 'thumbs').join('\n');
  assert.match(text, /no tide in the first steps\s+2 of 4 first tides !; by the dwell rule, counted apart: 1 {2}\(warned before the 45 m and 40 s the runs were held to; 5 tries from the start, 1 from a checkpoint beyond it and not held\)/);
  assert.match(text, /in the first steps: touch seed 2\s+the first tide was warned with 75\.1 s on the clock at 12\.0 m, by the dwell rule/);
  assert.match(text, /the first tide, where and when\s+on the clock 53\.8 s, standard deviation 17\.\d s; along the way 62\.2 m, standard deviation 41\.\d m \(n 4\)/);
  assert.doesNotMatch(text, /the same against the game's wait/);
  // Nothing early: no mark, and the bands say 0.
  const fine = [ruled({ seed: 1 }), ruled({ seed: 2, first: [61, 130] })].map(rowOf);
  assert.deepEqual([bands(fine).firstTide.early, bands(fine).firstTide.breaks, bands(fine).firstTide.n], [0, 0, 2]);
  assert.match(table(fine, 'thumbs').join('\n'), /no tide in the first steps\s+0 of 2 first tides; by the dwell rule, counted apart: 0 /);
  // A table of runs from before the rule has no such row.
  assert.doesNotMatch(table([run({ seed: 1 })].map(rowOf), 'shooter').join('\n'), /no tide in the first steps/);
});

test('band: runs with the wait switched off are judged by their own nought, and counted against the game\'s 45 m and 40 s beside it', () => {
  const off = { pass: 0, firstAfter: { metres: 0, clock: 0 } };
  const rows = [
    ruled({ seed: 1, first: [31, 73], rules: off }),
    ruled({ seed: 2, first: [45, 107], rules: off }),
    ruled({ seed: 3, first: [36, 41], rules: off }),
  ].map(rowOf);
  const b = bands(rows);
  assert.deepEqual([b.firstTide.early, b.firstTide.n, b.firstTide.against], [0, 3, { metres: 0, clock: 0 }]);
  assert.deepEqual([b.firstTideGame.early, b.firstTideGame.n, b.firstTideGame.against], [2, 3, { metres: 45, clock: 40 }]);
  const text = table(rows, 'thumbs').join('\n');
  assert.match(text, /no tide in the first steps\s+0 of 3 first tides; by the dwell rule, counted apart: 0 {2}\(warned before the 0 m and 0 s the runs were held to/);
  assert.match(text, /the same against the game's wait\s+2 of 3 first tides !; by the dwell rule, counted apart: 0 {2}\(warned before 45 m or 40 s; these runs were not held to it\)/);
  // Runs held to different waits: the table says so.
  const mixed = firstTides([rows[0], rowOf(ruled({ seed: 4 }))]);
  assert.equal(mixed.mixed, true);
});

test('band: a run with retries: every try from the start is counted, a try from a checkpoint beyond it is not held', () => {
  const failed = (first, held, breaks = 0) => ({ metres: 150, zone: 'market', clock: 90, death: { state: 'tide' }, again: { metres: held ? 0 : 131 }, passes: 1, firstTide: first ? { clock: first[0], metres: first[1] } : null, breaks, held });
  const rows = [
    // The first try from the start, the second from the market's checkpoint (not held), then arrived.
    ruled({ seed: 1, first: [14, 150], held: false, attempts: [failed([48, 100], true), failed([20, 140], false)] }),
    // Died before the first checkpoint: the second try is from the start again, and held.
    ruled({ seed: 2, first: [41, 95], attempts: [failed([75.2, 30], true, 1)] }),
  ].map(rowOf);
  const f = firstTides(rows);
  assert.deepEqual([f.tries, f.n, f.early, f.breaks, f.free], [3, 3, 0, 1, 2]);
  assert.deepEqual(rows[0].attempts.map((a) => [a.held, a.passes]), [[true, 1], [false, 1]]);
});

test('band: the Dreads that passed: how many a run, and their share of the Dreads that ended in a tide or passed', () => {
  const rows = [ruled({ seed: 1, passes: 1, tides: 2 }), ruled({ seed: 2, passes: 0, tides: 3 }), ruled({ seed: 3, passes: 2, tides: 2 }), run({ page: 'touch', seed: 4 })].map(rowOf);
  const p = passed(rows);
  assert.deepEqual([p.runs, p.total, p.share.k, p.share.n], [3, 3, 3, 10]);
  assert.equal(p.perRun.mean, 1);
  const text = table(rows, 'thumbs').join('\n');
  assert.match(text, /Dreads that passed without a tide\s+1\.00 ± 0\.58 \(n 3\) a run; 30\.0 % ± 14\.5 \(3 of 10\) of the Dreads that ended in a tide or passed/);
  assert.match(text, /tides in a run\s+1\.75 ± 0\.63 \(n 4\)/);
  // A table of runs from before the rule does not speak of it.
  assert.doesNotMatch(table([run({ seed: 1 })].map(rowOf), 'shooter').join('\n'), /Dreads that passed/);
});

test('band: the gaps\' variation comes with an error drawn from the runs, the same every time; where the passed Dreads fell', () => {
  // Twelve runs: every third has one long gap, the others two short ones.
  const rows = [];
  for (let i = 0; i < 12; i++) rows.push(rowOf(ruled({ seed: i + 1, tides: i % 3 === 0 ? 2 : 3 })));
  for (let i = 0; i < 12; i++) rows[i].gaps = i % 3 === 0 ? [130 + i] : [70 + i, 95 - i];
  const g = gapsVariation(rows);
  assert.equal(g.n, 20);
  assert.ok(Math.abs(g.cv - variation(rows.flatMap((r) => r.gaps))) < 1e-12);
  assert.ok(g.se > 0.01 && g.se < 0.1, `a standard error of ${g.se}`);
  assert.deepEqual(gapsVariation(rows), g, 'the draws are seeded: the same table gives the same error');
  assert.deepEqual(bands(rows).gaps, g);
  // More runs of the same kind: the error falls about with the root of their number.
  const four = [...rows, ...rows, ...rows, ...rows];
  assert.ok(gapsVariation(four).se < 0.7 * g.se);
  // Fewer than two gaps: no variation and no error.
  assert.deepEqual(gapsVariation([rows[0]]), { n: 1, cv: null, mean: rows[0].gaps[0], se: null });
  assert.match(table(rows, 'thumbs').join('\n'), /not a clock: gaps between tides\s+20 gaps pooled, coefficient of variation 0\.\d\d ± 0\.\d\d, mean gap/);

  // Where a passed Dread fell is read from the run's events.
  const state = (t, why) => [t, 'campaign:state', { state: why === 'pass' ? 'quiet' : 'tide', why }];
  const tide = (t) => [t, 'campaign:tide', { index: 0 }];
  const r = ruled({ seed: 1, passes: 3, tides: 2 });
  r.events = [state(20, 'pass'), tide(50), state(80, 'pass'), tide(130), state(170, 'pass')];
  assert.deepEqual(passPlaces(r), { before: 1, between: 1, after: 1 });
  const none = ruled({ seed: 2, passes: 1, tides: 0 });
  none.events = [state(33, 'pass')];
  assert.deepEqual(passPlaces(none), { before: 1, between: 0, after: 0 }, 'a run with no tide: its passes are before the first');
  assert.equal(passPlaces(ruled({ seed: 3 })), null, 'a run that tells no events');
  const p = passed([r, none].map(rowOf));
  assert.deepEqual(p.where, { before: 2, between: 1, after: 1 });
  assert.match(table([r, none].map(rowOf), 'thumbs').join('\n'), /where the passed Dreads fell\s+before the run's first tide 2, between two tides 1, after its last tide 1 /);
  // Rows that tell no events have no such line.
  assert.equal(passed([ruled({ seed: 3, passes: 1 })].map(rowOf)).where, null);
});

test('band: tides of which nobody came within 3 m are marked when they are more than one in five', () => {
  const tide = (near3) => ({ index: 0, at: 30, metres: 100, total: 8, made: 8, near3, near10: near3, first10: 5, first3: 9, lift: 25, end: 'spent', seconds: 20, rest: 21, gone: 30 });
  const row = (list) => ({ ...rowOf(ruled({ seed: 1 })), tideRows: list });
  const over = table([row([tide(0), tide(3), tide(2), tide(1)])], 'thumbs').join('\n');
  assert.match(over, /tides of which nobody came so near\s+25\.0 % ± 21\.7 \(1 of 4\) ! \(at most 20 %, the phone player\)/);
  const under = table([row([tide(0), tide(3), tide(2), tide(1), tide(4)])], 'thumbs').join('\n');
  assert.match(under, /tides of which nobody came so near\s+20\.0 % ± 17\.9 \(1 of 5\) \(at most 20 %, the phone player\)/);
});
