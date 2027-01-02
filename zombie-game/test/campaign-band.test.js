// Tests of the arithmetic of tools/campaign-band.mjs: the list of seeds, a rate with its standard
// error, the coefficient of variation, and the rows of the pacing bands worked out from the JSON of
// runs (made up here; a real run needs a browser).
// Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { disturbedOf, seedList, rate, mean, median, variation, rowOf, bands, table, tideBands, variety, firstTides, passed, gapsVariation, passPlaces, byStartGun, settingsOf, tuningOf, NEWCOMER, careAmong, huntedEvenly, squadWalk, squadFight, companyVisible, drawBudget, atDoors, LIMITS, CHAPTER_LIMITS, limitsOf, chapterOf, runFile } from '../tools/campaign-band.mjs';
import { parseSet, fateCounts, huntedShares, tideRows, summarise, BUDGET } from '../tools/campaign-sim.mjs';
import { CONFIG } from '../src/config.js';
import { LEVEL as C2 } from '../src/campaign/levels/c2-willow.js';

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
  assert.match(lines[3], new RegExp(`${LIMITS.drawCalls + 1}!`));
  assert.equal(bands(rows).inView, 1);
});

test('band: hunted evenly: each survivor\'s share of the zombie-seconds, pooled and run by run, against 15 to 40 %', () => {
  assert.deepEqual(LIMITS.hunted, [15, 40]);
  // A run's shares.
  assert.deepEqual(huntedShares({ you: 50, zhou: 25, hui: 15, shitou: 10 }), { you: 50, zhou: 25, hui: 15, shitou: 10 });
  assert.deepEqual(huntedShares({ you: 30, zhou: 10 }), { you: 75, zhou: 25 });
  assert.equal(huntedShares({ you: 0, zhou: 0 }), null, 'nobody was hunted: no shares');
  assert.equal(huntedShares(undefined), null);
  // Three runs with a squad, one of a survivor alone and one in which nothing hunted.
  const squadRun = (seed, hunted) => ({ ...run({ seed }), hunted });
  const rows = [
    squadRun(1, { you: 100, zhou: 100, hui: 100, shitou: 100 }),         // 25 % each: inside
    squadRun(2, { you: 80, zhou: 40, hui: 40, shitou: 40 }),             // 40, 20, 20, 20: inside, at the edge
    squadRun(3, { you: 180, zhou: 60, hui: 40, shitou: 20 }),            // 60, 20, 13.3, 6.7: outside
    squadRun(4, { you: 55 }),                                            // alone: not a row of this band
    squadRun(5, { you: 0, zhou: 0, hui: 0, shitou: 0 }),
    run({ seed: 6 }),                                                    // a run file from before there was a squad
  ].map(rowOf);
  assert.deepEqual(rows.map((r) => r.hunted && Object.keys(r.hunted).length), [4, 4, 4, null, 4, null]);
  const h = huntedEvenly(rows);
  assert.deepEqual([h.runs, h.seconds], [3, 900]);
  assert.deepEqual(h.pooled, { you: 40, zhou: (200 / 900) * 100, hui: 20, shitou: (160 / 900) * 100 });
  assert.deepEqual([h.inside.k, h.inside.n], [2, 3]);
  assert.equal(h.even, true, 'every pooled share lies in the band, though one run does not');
  assert.ok(Math.abs(h.perRun.you.mean - (25 + 40 + 60) / 3) < 1e-9);
  assert.ok(h.perRun.you.se > 0);
  const text = table(rows, 'shooter').join('\n');
  assert.match(text, /hunted evenly \(each 15 to 40 %\)\s+you 40\.0 %, zhou 22\.2 %, hui 20\.0 %, shitou 17\.8 % of 900 zombie-seconds in 3 runs; run by run you 41\.7 ± 10\.1/);
  assert.match(text, /runs with every share inside: 66\.7 % ± 27\.2 \(2 of 3\)/);
  assert.match(text, /created in view\s+0 of 180 .*\(from the eye of any survivor\)/);
  // A survivor outside the band is marked.
  const uneven = [squadRun(1, { you: 300, zhou: 50, hui: 30, shitou: 20 })].map(rowOf);
  assert.equal(huntedEvenly(uneven).even, false);
  assert.match(table(uneven, 'shooter').join('\n'), /zombie-seconds in 1 runs !/);
  // Runs of a survivor alone have no such row.
  const solo = [run({ seed: 1 }), squadRun(2, { you: 10 })].map(rowOf);
  assert.deepEqual([huntedEvenly(solo).runs, huntedEvenly(solo).even], [0, null]);
  assert.doesNotMatch(table(solo, 'shooter').join('\n'), /hunted evenly/);
});

/** What makes a run of the mouse player a newcomer's (owner's decision I-15): the two switches of the test bots, as a run file keeps them. */
const NEW = { bot: 'shooter', set: [['campaign.bot.reaction', 1], ['campaign.bot.aimError', 0.08]] };

test('band: the newcomer is the mouse player with a second\'s reaction and 0.08 rad of aiming error, told by the run file\'s own settings', () => {
  assert.equal(NEWCOMER, 'campaign.bot.reaction=1,campaign.bot.aimError=0.08');
  for (const key of ['reaction', 'aimError']) assert.equal(CONFIG.campaign.bot[key], 0, 'a switch the game has at 0');
  assert.equal(rowOf({ ...run({ seed: 1 }), ...NEW }).bot, 'newcomer');
  assert.equal(rowOf({ ...run({ seed: 1 }), ...NEW, set: [['campaign.squad.damageMul', 0.5], ...NEW.set] }).bot, 'newcomer', 'beside an experiment');
  assert.equal(rowOf({ ...run({ seed: 1 }), bot: 'shooter' }).bot, 'shooter');
  assert.equal(rowOf({ ...run({ seed: 1 }), bot: 'shooter', set: [NEW.set[1]] }).bot, 'shooter', 'one of the two is not the newcomer');
  assert.equal(rowOf({ ...run({ seed: 1 }), bot: 'shooter', set: [NEW.set[0], ['campaign.bot.aimError', 0.05]] }).bot, 'shooter');
  assert.equal(rowOf({ ...run({ seed: 1 }), bot: 'thumbs', set: NEW.set }).bot, 'thumbs', 'the numbers do not reach the thumbs');
});

test('band: the companions\' guns: rounds at an infected that was the player\'s own (row 10, must be 0), the companions\' share of the kills (row 12, 35 to 60 %, the newcomer\'s), and how row 15 is read', () => {
  assert.deepEqual([LIMITS.friendsKills, LIMITS.voices], [[35, 60], { all: 24, free: 8 }]);
  const mate = (id, guns = {}, tool = {}, fight = 20) => ({
    id, slot: 'rear', seconds: { slot: 70, sprint: 9, placed: 1, fight }, placed: 0, why: { far: 0, lost: 0 }, farthest: 10, shortened: 0,
    lane: 1, walled: 0, close: 0.5, crowd: 0.25, nearest: 0.8, off: 0.5, poses: 50, briefest: 0.35,
    guns: { shots: 40, hits: 20, kills: 3, damage: 500, cone: 0, held: 1, spared: 2, bursts: 12, reloads: 2, ...guns },
    tool: { lane: 2, solid: 0, close: 0.5, crowd: 0.25, nearest: 0.8, collides: 0, placedInView: 0, rounds: 40, hits: 20, own: 0, cone: 0, past: 0, asleep: 0, ...tool }, track: [],
  });
  const kills = (bullet, squad) => [...new Array(bullet).fill([1, 'walker', 0, 'bullet', 0]), ...new Array(squad).fill([1, 'walker', 0, 'squad', 0])];
  const squadRun = (seed, mates, bullet, squad, more = {}) => ({ ...run({ seed }), kills: kills(bullet, squad), killsBy: { bullet, squad }, squadAsleep: 0, squad: [{ id: 'you', slot: null, track: [] }, ...mates], ...more });
  const rows = [
    squadRun(1, [mate('zhou'), mate('hui'), mate('shitou')], 11, 9),
    squadRun(2, [mate('zhou', { kills: 5 }), mate('hui', { kills: 0, shots: 10, hits: 4, damage: 100 }), mate('shitou')], 12, 8),
    run({ seed: 3 }),                                                    // a run of one
  ].map(rowOf);
  const f = squadFight(rows);
  assert.deepEqual([f.runs, f.rounds, f.hits, f.kills, f.damage, f.cone, f.coneTool, f.held, f.past, f.asleep], [2, 210, 104, 17, 2600, 0, 0, 6, 0, 0]);
  assert.deepEqual([f.ownTool, f.hitsTool, f.spared], [0, 120, 12]);
  assert.deepEqual([f.share.pooled, f.share.judged, f.share.ok, f.share.perRun.mean, f.killsBy], [42.5, false, null, 42.5, { bullet: 23, squad: 17 }]);
  assert.deepEqual(f.byId.hui, { rounds: 50, hits: 24, kills: 3, damage: 600, seconds: 40 });
  assert.equal(f.seconds.mean, 60);
  const text = table(rows, 'shooter').join('\n');
  assert.match(text, /the crosshair is yours \(0\)\s+0 rounds of a companion at, or striking, an infected inside the player's aim outside the exceptions, by the game's count; 0 by the tool's own test at every round, of 210 rounds in 2 runs; by the body struck alone 0 of 120 hits; beside it, allowed: 0 rounds inside the aim at an infected that was at a companion \(nobody's own\), by the game's count, 0 by the tool's\n/);
  assert.match(text, /strength \(friends' kills 35 to 60 %\)\s+42\.5 % of all kills \(told: the band is the newcomer's\); run by run 42\.50 ± 2\.50 \(n 2\) %; kills by source \{"bullet":23,"squad":17\}; zhou 8 kills, 80 rounds, 40 hits, 1000 damage in 40 s of fighting; hui 3 kills/);
  assert.match(text, /companions' fire\s+fighting 60\.00 ± 0\.00 \(n 2\) s a run, the three together; rounds held back for a survivor in the line 6, for one asleep or the player's own first on the line 12; fired past a survivor \(the tool\) 0; at one asleep, or one killed asleep 0\n/);
  assert.match(text, /sound \(at most 24 voices, 8 never theirs\)\s+not read here: a run of this tool has no sound system\. Read by npm test/);
  assert.match(text, /companions' walk\s+in their place 70\.0 %, fighting 20\.0 %, sprinting 9\.0 %, lost 1\.0 %/);
  // A round in the player's aim is marked, whoever counted it; so is a share outside the band, a round past a survivor, one asleep.
  const inAim = table([squadRun(1, [mate('zhou', { cone: 2 }), mate('hui'), mate('shitou')], 10, 10)].map(rowOf), 'shooter').join('\n');
  assert.match(inAim, /the crosshair is yours \(0\)\s+2 rounds .* 0 by the tool's own test at every round, of 120 rounds in 1 runs; by the body struck alone 0 of 60 hits !/);
  // A round that struck an infected that was the player's own, its target being another's: the tool's count by the body struck marks the row by itself.
  const struck = [squadRun(1, [mate('zhou'), mate('hui', {}, { own: 3 }), mate('shitou')], 10, 10)].map(rowOf);
  assert.deepEqual([squadFight(struck).cone, squadFight(struck).coneTool, squadFight(struck).ownTool, squadFight(struck).hitsTool], [0, 0, 3, 60]);
  assert.match(table(struck, 'shooter').join('\n'), /the crosshair is yours \(0\)\s+0 rounds .* 0 by the tool's own test at every round, of 120 rounds in 1 runs; by the body struck alone 3 of 60 hits !/);
  // A run file written before the tool counted by the body struck has neither count: read as 0 of 0, not as a fault.
  const old = [squadRun(1, [mate('zhou', { spared: undefined }, { own: undefined, hits: undefined })], 10, 10)].map(rowOf);
  assert.deepEqual([squadFight(old).ownTool, squadFight(old).hitsTool, squadFight(old).spared], [0, 0, 0]);
  const byTool = [squadRun(1, [mate('zhou', {}, { cone: 1, past: 3, asleep: 1 }), mate('hui'), mate('shitou')], 18, 2, { squadAsleep: 1, ...NEW })].map(rowOf);
  assert.deepEqual([squadFight(byTool).cone, squadFight(byTool).coneTool, squadFight(byTool).past, squadFight(byTool).asleep, squadFight(byTool).share.ok], [0, 1, 3, 2, false]);
  const marked = table(byTool, 'shooter').join('\n');
  assert.match(marked, /0 rounds .* 1 by the tool's own test at every round, of 120 rounds in 1 runs; by the body struck alone 0 of 60 hits !/);
  assert.match(marked, /strength \(friends' kills 35 to 60 %\)\s+10\.0 % of all kills !;/);
  assert.match(marked, /fired past a survivor \(the tool\) 3 !; at one asleep, or one killed asleep 2 !/);
  // Beside row 11 (which ends where a lift starts): how many downs ended on their feet by a lift, and after how long.
  const care = (human) => ({ mates: {}, human: { downs: 0, downsWith: 0, lifted: {}, waits: [], unlifted: 0, lifts: 0, gave: 0, boxesGot: 0, ...human }, lost: [], brought: 0 });
  const lifted = table([
    squadRun(1, [mate('zhou')], 10, 10, { care: care({ downs: 3, downsWith: 3, lifted: { hui: 1, shitou: 1 }, waits: [0.3, 0.5, 0.4], stood: [3.6, 8], begun: 9, broken: 6 }) }),
    squadRun(2, [mate('zhou')], 10, 10, { care: care({ downs: 1, downsWith: 1, lifted: { hui: 1 }, waits: [1], stood: [5], begun: 1, broken: 0 }) }),
  ].map(rowOf), 'shooter').join('\n');
  assert.match(lifted, /lifted to standing \(at least 80 %\)\s+75\.0 % ± 21\.7 \(3 of 4\) of the player's falls with a companion on their feet ended standing !; on their feet by a lift after median 5\.00 s, p90 8\.00 s, longest 8\.00 s \(n 3\); lifts of the player begun 10, taken back by a blow 0 times, broken 6\n/);
  const unkept = table([squadRun(1, [mate('zhou')], 10, 10, { care: care({ downs: 1, downsWith: 1, lifted: { hui: 1 }, waits: [1] }) })].map(rowOf), 'shooter').join('\n');
  assert.match(unkept, /lifted to standing \(at least 80 %\)\s+100\.0 % ± 0\.0 \(1 of 1\) of the player's falls with a companion on their feet ended standing; lifts of the player begun 0, taken back by a blow 0 times, broken 0\n/, 'a run file from before the harness kept the seconds is read by its lifts');
  const inside = (bullet, squad, who = NEW) => { const { judged, ok } = squadFight([squadRun(1, [mate('zhou')], bullet, squad, who)].map(rowOf)).share; return [judged, ok]; };
  assert.deepEqual(inside(16, 9), [true, true], '36 %: inside');
  assert.deepEqual(inside(8, 12), [true, true], '60 %: the edge is inside');
  assert.deepEqual(inside(7, 13), [true, false], '65 %: outside');
  assert.deepEqual(inside(14, 6), [true, false], '30 %: outside');
  for (const bot of ['shooter', 'thumbs', 'idle']) assert.deepEqual(inside(14, 6, { bot }), [false, null], `${bot}: told`);
  // A table in which one run is another player's is nobody's row.
  assert.equal(squadFight([squadRun(1, [mate('zhou')], 14, 6, NEW), squadRun(2, [mate('zhou')], 14, 6)].map(rowOf)).share.judged, false);
  // Runs without companions' guns (a run of one, a run file from before they fought) have no such rows.
  const before = [{ ...run({ seed: 1 }), squad: [{ id: 'you', slot: null, track: [] }, { ...mate('zhou'), guns: undefined }] }].map(rowOf);
  assert.equal(squadFight(before).runs, 0);
  assert.doesNotMatch(table(before, 'shooter').join('\n'), /the crosshair is yours|strength \(friends/);
  assert.doesNotMatch(table([run({ seed: 1 })].map(rowOf), 'shooter').join('\n'), /the crosshair is yours|strength \(friends|sound \(at most/);
});

test('band: the companions\' walk: frames in the player\'s way, placings and why, seconds in the line of fire, in a solid, nearer than they keep', () => {
  const mate = (id, more = {}) => ({
    id, slot: 'rear', seconds: { slot: 90, sprint: 9, placed: 1 }, placed: 0, why: { far: 0, lost: 0 }, farthest: 10, shortened: 0,
    lane: 1, walled: 0, close: 0.5, crowd: 0.25, nearest: 0.8, off: 0.5, poses: 50, briefest: 0.35,
    tool: { lane: 2, solid: 0, close: 0.5, crowd: 0.25, nearest: 0.8, collides: 0, placedInView: 0 }, track: [[0, 1, 2, 0]], ...more,
  });
  const squadRun = (seed, mates) => ({ ...run({ seed }), squad: [{ id: 'you', slot: null, track: [[0, 0, 0, 0]] }, ...mates] });
  const rows = [
    squadRun(1, [mate('zhou'), mate('hui'), mate('shitou')]),
    squadRun(2, [mate('zhou', { placed: 2, why: { far: 1, lost: 1 }, farthest: 33, nearest: 0.4, lane: 4 }), mate('hui'), mate('shitou')]),
    run({ seed: 3 }),                                                    // a run of one: no companions
  ].map(rowOf);
  assert.deepEqual(rows.map((r) => r.mates.length), [3, 3, 0]);
  assert.equal(rows[0].mates[0].track, undefined, 'a row carries the counts, not the tracks');
  const q = squadWalk(rows);
  assert.deepEqual([q.runs, q.shortened, q.placed, q.why, q.inView, q.walled, q.solid], [2, 0, 2, { far: 1, lost: 1 }, 0, 0, 0]);
  assert.deepEqual([q.perRun.mean, q.lane.mean, q.laneTool.mean, q.close.mean, q.crowd.mean], [1, 4.5, 6, 1.5, 0.75]);
  assert.deepEqual([q.nearest, q.farthest], [0.4, 33]);
  assert.deepEqual([q.seconds.slot, q.seconds.sprint, q.seconds.placed], [90, 9, 1]);
  assert.deepEqual(q.byId.zhou, { shortened: 0, placed: 2, lane: 5, close: 1, farthest: 33 });
  const text = table(rows, 'shooter').join('\n');
  assert.match(text, /never in the way\s+0 frames in which a companion shortened the player's step, in 2 runs\n/);
  assert.match(text, /companions put back\s+2 in 2 runs \(1\.00 ± 1\.00.*\): 1 farther than the way allows, 1 with no way; in a survivor's view 0\n/);
  assert.match(text, /companions in the line of fire\s+4\.50 ± 1\.50.* s a run \(the tool's own test: 6\.00 ± 0\.00.* s\)/);
  assert.match(text, /companions in a solid or shut out\s+0\.00 s in 2 runs \(the tool, in a solid: 0\.00 s\)\n/);
  assert.match(text, /companions nearer than they keep\s+the player 1\.50 ± 0\.00.* s a run \(the nearest 0\.40 m\); another companion 0\.75/);
  // The figures' poses: 50 changes in 100 s each, the shortest kept 0.35 s; under 0.3 s it is marked.
  assert.equal(LIMITS.pose, 0.3);
  assert.deepEqual([q.poses.mean, q.poses.n, q.briefest], [0.5, 6, 0.35]);
  assert.match(text, /companions' poses\s+0\.50 ± 0\.00 \(n 6\) changes a second, each figure; the shortest a pose was kept 0\.35 s \(no pose under 0\.3 s\)\n/);
  const twitch = [squadRun(1, [mate('zhou', { poses: 150, briefest: 0.017 }), mate('hui'), mate('shitou')])].map(rowOf);
  assert.deepEqual([squadWalk(twitch).briefest, +squadWalk(twitch).poses.mean.toFixed(3)], [0.017, 0.833]);
  assert.match(table(twitch, 'shooter').join('\n'), /companions' poses\s+0\.83 ± 0\.33 \(n 3\) changes a second, each figure; the shortest a pose was kept 0\.02 s \(no pose under 0\.3 s\) !/);
  // A run file written before the figures' poses were counted has no such line; one in which no pose ended says so.
  const old = [squadRun(1, [mate('zhou', { poses: undefined, briefest: undefined })])].map(rowOf);
  assert.doesNotMatch(table(old, 'shooter').join('\n'), /companions' poses/);
  const still = [squadRun(1, [mate('zhou', { poses: 0, briefest: null })])].map(rowOf);
  assert.match(table(still, 'shooter').join('\n'), /companions' poses\s+0\.00 ± 0\.00 \(n 1\) changes a second, each figure; the shortest a pose was kept not told/);
  // A frame in the way, a placing in view and a second in a wall are each marked.
  const bad = [squadRun(1, [mate('zhou', { shortened: 3, walled: 0.5, placed: 1, why: { far: 1, lost: 0 }, tool: { lane: 0, solid: 0.5, close: 0, crowd: 0, nearest: 1, collides: 3, placedInView: 1 } })])].map(rowOf);
  const marked = table(bad, 'shooter').join('\n');
  assert.match(marked, /never in the way\s+3 frames .* in 1 runs !/);
  assert.match(marked, /in a survivor's view 1 !/);
  assert.match(marked, /companions in a solid or shut out\s+0\.50 s in 1 runs \(the tool, in a solid: 0\.50 s\) !/);
  // Runs of a survivor alone have no such rows.
  assert.equal(squadWalk([run({ seed: 1 })].map(rowOf)).runs, 0);
  assert.doesNotMatch(table([run({ seed: 1 })].map(rowOf), 'shooter').join('\n'), /never in the way|companions/);
});

test('band: company is visible: the frames of Quiet with a lamp in the picture, pooled and run by run, against 60 %; a placing in the player\'s picture is marked', () => {
  assert.equal(LIMITS.company, 60);
  const company = (frames, seen, ray, picture = null) => ({ frames, seen, ray, by: { zhou: { seen: 0, ray: 0 }, hui: { seen: Math.round(seen / 4), ray: 0 }, shitou: { seen, ray } }, lamps: { chest: Math.round(seen / 4), back: seen - Math.round(seen / 4) }, picture });
  const rows = [
    { ...run({ seed: 1 }), company: company(1000, 800, 700), placings: [[12, 'zhou', 1, 2, 0, 1.5]] },
    { ...run({ seed: 2 }), company: company(3000, 1200, 1000, { frames: 500, seen: 200, ray: 180, lit: 170, rayLit: 170, rayDark: 10, hidLit: 0 }), placings: [] },
    { ...run({ seed: 3 }), company: null, placings: [] },                 // a run in which the road was never quiet
    run({ seed: 4 }),                                                     // a run file from before the measure
  ].map(rowOf);
  const c = companyVisible(rows);
  assert.deepEqual([c.runs, c.frames, c.seen, c.ray], [2, 4000, 50, 42.5]);
  assert.ok(Math.abs(c.perRun.seen.mean - 60) < 1e-9 && Math.abs(c.perRun.ray.mean - (70 + 1000 / 30) / 2) < 1e-9 && c.perRun.seen.n === 2);
  assert.deepEqual(c.byId, { zhou: 0, hui: 12.5, shitou: 50 });
  assert.deepEqual([c.lamps, c.placed, c.inSight, c.ok], [{ chest: 500, back: 1500 }, 1, 0, false]);
  assert.deepEqual([c.picture.frames, c.picture.lit, c.picture.ray, c.picture.lamps], [500, 34, 36, { rayLit: 170, rayDark: 10, hidLit: 0 }]);
  const text = table(rows, 'shooter').join('\n');
  assert.match(text, /company is visible \(at least 60 %\)\s+50\.0 % of 4000 frames of Quiet with the player walking forward, in 2 runs !/);
  assert.match(text, /the same in the picture\s+of 500 drawn frames a lamp's own colour was where a lamp should be in 34\.0 % \(the free line said 36\.0 %\); lamps called free and shown 170, called free and not shown 10, called hidden and shown 0/);
  // At the target or over it: not marked. A placing in the player's picture: counted and marked.
  const good = [{ ...run({ seed: 1 }), company: company(1000, 600, 600), placings: [[12, 'zhou', 1, 2, 1, 0.02], [30, 'hui', 1, 2, 0, null]] }].map(rowOf);
  const g = companyVisible(good);
  assert.deepEqual([g.seen, g.ok, g.placed, g.inSight, g.picture], [60, true, 2, 1, null]);
  assert.doesNotMatch(table(good, 'shooter').join('\n'), /in 1 runs !/);
  // Runs that never looked for it have no such row.
  assert.equal(companyVisible([run({ seed: 1 })].map(rowOf)).runs, 0);
});

test('band: a drawn frame is held against the limit of its run, 48 and 78 000 for one, 54 and 87 000 for four, whoever is in the picture', () => {
  assert.deepEqual(BUDGET, { calls: 48, triangles: 78000, callsEach: 2, trianglesEach: 3000 });
  assert.deepEqual([BUDGET.calls, BUDGET.triangles], [LIMITS.drawCalls, LIMITS.triangles]);
  assert.deepEqual([BUDGET.calls + 3 * BUDGET.callsEach, BUDGET.triangles + 3 * BUDGET.trianglesEach], [54, 87000]);
  const spot = (calls, triangles, mates, alive) => ({ time: 1, x: 0, z: 0, zone: 'market', calls, triangles, alive, mates });
  const budget = (over, by, spare) => ({ limits: BUDGET, over, by, nearest: spare });
  const frames = (n, calls, triangles, m) => ({ frames: n, calls: spot(calls, triangles, m, 20), triangles: spot(calls, triangles, m, 20), limit: { calls: 54, triangles: 87000 } });
  const rows = [
    { ...run({ seed: 1, calls: 50 }), budget: budget({ calls: 0, triangles: 0 }, { 0: frames(100, 49, 79000, 0), 3: frames(40, 50, 72000, 3) }, { calls: { spare: 4, ...spot(50, 72000, 3, 22) }, triangles: { spare: 8000, ...spot(49, 79000, 0, 22) } }) },
    { ...run({ seed: 2, calls: 56 }), budget: budget({ calls: 2, triangles: 0 }, { 0: frames(60, 56, 61000, 0), 1: frames(10, 47, 65000, 1) }, { calls: { spare: -2, ...spot(56, 61000, 0, 24) }, triangles: { spare: 22000, ...spot(47, 65000, 1, 24) } }), frameCost: { n: 70, median: 2, p95: 5, max: 9 }, cpu: 4 },
    run({ seed: 3 }),
  ].map(rowOf);
  const d = drawBudget(rows);
  assert.deepEqual([d.runs, d.frames, d.over], [2, 210, { calls: 2, triangles: 0 }]);
  assert.deepEqual(d.by[0], { frames: 160, calls: 56, triangles: 79000, limit: { calls: 54, triangles: 87000 } });
  assert.deepEqual(d.by[3], { frames: 40, calls: 50, triangles: 72000, limit: { calls: 54, triangles: 87000 } });
  assert.deepEqual([d.spare.calls.spare, d.spare.calls.seed, d.spare.triangles.spare, d.spare.triangles.seed], [-2, 2, 8000, 1]);
  const lines = table(rows, 'shooter');
  // 50 draw calls are inside the limit of a run of four, 56 are over it.
  assert.doesNotMatch(lines[3], /50!/);
  assert.match(lines[4], /56!/);
  assert.match(lines.join('\n'), /a drawn frame, by companions drawn\s+0: most 56 draw calls of 54, 79000 triangles of 87000 \(160 frames\); 1: .*; 3: most 50 draw calls of 54, 72000 triangles of 87000 \(40 frames\); frames over their limit: 2 by draw calls, 0 by triangles !/);
  assert.match(lines.join('\n'), /the frame's script \(told, cpu x4\)\s+median 2\.00 ± 0\.00 ms, 95th percentile 5\.00/);
  // A run file from before the frames said how many were drawn is held against 48 and 78 000, as it was.
  assert.match(table([run({ calls: 49 })].map(rowOf), 'shooter')[3], /49!/);
  assert.equal(drawBudget([run({ seed: 1 })].map(rowOf)).runs, 0);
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

// ---- the rows of the rescue (brief 10.3) and the table's head ---------------------------------------

/** A run beside a squad with what the rows of the rescue read: the player's falls, each companion's, and who played. */
function careRun(seed, bot, human = {}, mates = {}, more = {}) {
  const one = (over) => ({ downs: 0, deaths: 0, liftsGiven: 0, liftsTaken: 0, boxesGiven: 0, boxesUsed: 0, boxesTaken: 0, boxesGot: 0, back: 0, secondsDown: 0, harm: 0, blows: 0, broken: 0, eased: 0, ...over });
  return {
    ...run({ seed }), bot,
    care: {
      mates: { zhou: one(mates.zhou), hui: one(mates.hui), shitou: one(mates.shitou) },
      human: { downs: 0, downsWith: 0, lifted: {}, waits: [], stood: [], begun: 0, broken: 0, eased: 0, ownEased: 0, unlifted: 0, lifts: 0, gave: 0, boxesGot: 0, ...human },
      lost: [], brought: 0, lifts: { begun: 0, eased: 0, broken: 0, done: 0 },
    },
    ...more,
  };
}
const TUNING = { size: 4, damageMul: null, tide: { base: 18, perProgress: 8, pulse: 6, runners: 0.6, mercy: 95 }, gate: { awake: [10, 16], refill: 4, notice: 3, runners: 0.35 }, teammateDamageMul: 0.5, blowBack: 0.5, guard: 0.5, onMate: 2, sleeperPatience: 6 };

test('band: row 11 is not judged with fewer than 15 downs, and the table says so', () => {
  assert.equal(LIMITS.rescue.minDowns, 15);
  const few = [careRun(1, 'thumbs', { downs: 3, downsWith: 3, waits: [1, 2, 30], stood: [4, 5], lifted: { hui: 2 } })].map(rowOf);
  assert.deepEqual([careAmong(few).rescue.judged, careAmong(few).rescue.ok], [false, null]);
  const text = table(few, 'thumbs').join('\n');
  assert.match(text, /rescue \(median <= 6 s, p90 <= 12 s\)\s+median 2\.00 s, p90 30\.00 s, longest 30\.00 s over 3 times the player went down with a companion on their feet and a lift began \(NOT JUDGED: 3 such downs, the row needs 15\); /);
  assert.doesNotMatch(text, /a lift began !/, 'a row that is not judged is not marked as failed');
  // Fifteen downs over the runs together: judged, and marked when it is over.
  const many = [1, 2, 3].map((k) => careRun(k, 'thumbs', { downs: 5, downsWith: 5, waits: [1, 2, 3, 4, 20], stood: [3, 4, 5, 6], lifted: { hui: 4 } })).map(rowOf);
  assert.deepEqual([careAmong(many).rescue.n, careAmong(many).rescue.judged, careAmong(many).rescue.ok], [15, true, false]);
  assert.match(table(many, 'thumbs').join('\n'), /over 15 times the player went down with a companion on their feet and a lift began !; /);
  const quick = [1, 2, 3].map((k) => careRun(k, 'thumbs', { downs: 5, downsWith: 5, waits: [1, 2, 3, 4, 5], stood: [3, 4, 5, 6, 7], lifted: { hui: 5 } })).map(rowOf);
  assert.match(table(quick, 'thumbs').join('\n'), /over 15 times the player went down with a companion on their feet and a lift began; /);
  // Nobody ever down: said, and not judged.
  assert.match(table([careRun(1, 'thumbs')].map(rowOf), 'thumbs').join('\n'), /rescue \(median <= 6 s, p90 <= 12 s\)\s+the player never went down with a companion on their feet and a lift begun \(NOT JUDGED: 0 such downs, the row needs 15\)/);
});

test('band: row 17, the runs in which the player goes down: 30 to 60 % for the newcomer, told for any other bot', () => {
  assert.deepEqual(LIMITS.humanDown, [30, 60]);
  const runs = (bot, fell, n) => Array.from({ length: n }, (_, k) => careRun(k + 1, bot, k < fell ? { downs: 2, downsWith: 2 } : {}, {}, bot === 'newcomer' ? NEW : {})).map(rowOf);
  const judge = (bot, fell, n) => { const b = bands(runs(bot, fell, n)); return [b.row17.k, b.row17.n, b.row17.judged, b.row17.ok]; };
  assert.deepEqual(judge('newcomer', 5, 12), [5, 12, true, true], '41.7 %');
  assert.deepEqual(judge('newcomer', 3, 12), [3, 12, true, false], '25 %: under');
  assert.deepEqual(judge('newcomer', 8, 12), [8, 12, true, false], '66.7 %: over');
  assert.deepEqual(judge('newcomer', 6, 20), [6, 20, true, true], '30 %: the edge is inside');
  assert.deepEqual(judge('newcomer', 6, 10), [6, 10, true, true], '60 %: the edge is inside');
  assert.deepEqual(judge('shooter', 0, 12), [0, 12, false, null], 'the mouse player: told');
  assert.deepEqual(judge('thumbs', 5, 12), [5, 12, false, null], 'the phone player: told');
  assert.deepEqual(judge('idle', 12, 12), [12, 12, false, null]);
  assert.match(table(runs('newcomer', 5, 10), 'newcomer').join('\n'), /the player goes down \(30 to 60 % of runs\)\s+50\.0 % ± 15\.8 \(5 of 10\)\n/);
  assert.match(table(runs('newcomer', 1, 12), 'newcomer').join('\n'), /the player goes down \(30 to 60 % of runs\)\s+8\.3 % ± 8\.0 \(1 of 12\) !\n/);
  assert.match(table(runs('thumbs', 1, 12), 'thumbs').join('\n'), /the player goes down \(30 to 60 % of runs\)\s+8\.3 % ± 8\.0 \(1 of 12\) \(told: the target is the newcomer's\)\n/);
  // The runs are counted over all tries of a run: a fall in a try that failed counts, though the last try's own count is 0.
  const retried = [careRun(1, 'shooter', { downs: 1, downsWith: 1 }, {}, NEW)].map(rowOf);
  assert.equal(retried[0].downs, 0);
  assert.deepEqual([bands(retried).row17.k, bands(retried).row17.n], [1, 1]);
  // A table of runs by two bots is nobody's row.
  assert.equal(bands([...runs('newcomer', 3, 6), ...runs('shooter', 0, 6)]).row17.judged, false);
  // Runs of one have no such row.
  assert.doesNotMatch(table([run({ seed: 1 })].map(rowOf), 'thumbs').join('\n'), /the player goes down/);
});

test('band: row 18, the runs of the newcomer in which a companion goes down: at least 20 %, told for any other bot', () => {
  assert.equal(LIMITS.mateDown, 20);
  const runs = (bot, fell, n) => Array.from({ length: n }, (_, k) => careRun(k + 1, bot, {}, k < fell ? { hui: { downs: 1 } } : {}, bot === 'newcomer' ? NEW : {})).map(rowOf);
  const judge = (bot, fell, n) => { const b = bands(runs(bot, fell, n)); return [b.row18.k, b.row18.n, b.row18.judged, b.row18.ok]; };
  assert.deepEqual(judge('newcomer', 2, 10), [2, 10, true, true], '20 %: the edge is inside');
  assert.deepEqual(judge('newcomer', 1, 10), [1, 10, true, false]);
  assert.deepEqual(judge('thumbs', 5, 10), [5, 10, false, null]);
  assert.deepEqual(judge('idle', 0, 10), [0, 10, false, null]);
  assert.match(table(runs('newcomer', 1, 10), 'newcomer').join('\n'), /a companion goes down \(20 % or more\)\s+10\.0 % ± 9\.5 \(1 of 10\) of runs ! \(under what is aimed at\)\n/);
  assert.match(table(runs('newcomer', 3, 10), 'newcomer').join('\n'), /a companion goes down \(20 % or more\)\s+30\.0 % ± 14\.5 \(3 of 10\) of runs\n/);
  assert.match(table(runs('idle', 3, 10), 'idle').join('\n'), /a companion goes down \(20 % or more\)\s+30\.0 % ± 14\.5 \(3 of 10\) of runs \(told: the aim is the newcomer's\)\n/);
  // Two companions down in one run is one run.
  assert.equal(bands([careRun(1, 'shooter', {}, { hui: { downs: 2 }, zhou: { downs: 1 } }), careRun(2, 'shooter')].map(rowOf)).row18.k, 1);
});

test('band: row 19, of the player\'s falls with a companion on their feet those that end standing: at least 80 %, with the seconds to standing', () => {
  assert.equal(LIMITS.stood, 80);
  const of = (downsWith, stood, more = {}) => careAmong([careRun(1, 'thumbs', { downs: downsWith + 1, downsWith, stood, lifted: { hui: stood.length }, ...more })].map(rowOf));
  assert.deepEqual([of(5, [3, 4, 5, 6]).stoodUp.k, of(5, [3, 4, 5, 6]).stoodUp.n, of(5, [3, 4, 5, 6]).stoodUp.share, of(5, [3, 4, 5, 6]).stoodUp.ok], [4, 5, 80, true], '4 of 5: the edge is inside');
  assert.deepEqual([of(5, [3, 4, 5]).stoodUp.share, of(5, [3, 4, 5]).stoodUp.ok], [60, false]);
  assert.deepEqual([of(0, []).stoodUp.share, of(0, []).stoodUp.ok], [null, null], 'no such fall: nothing to judge');
  // A fall with nobody on their feet is not of this row, whoever lifted the player later.
  assert.deepEqual([of(2, [4, 5], { lifted: { hui: 3 } }).stoodUp.k, of(2, [4, 5], { lifted: { hui: 3 } }).stoodUp.n], [2, 2]);
  // The seconds: median and 90th percentile of the times to standing.
  const c = of(10, [3, 3, 4, 4, 5, 5, 6, 7, 8, 20]);
  assert.deepEqual([c.standing.n, c.standing.median, c.standing.p90, c.standing.worst], [10, 5, 8, 20]);
  const text = table([careRun(1, 'thumbs', { downs: 5, downsWith: 5, stood: [3, 4, 5], lifted: { hui: 3 }, begun: 7, eased: 4, broken: 1 })].map(rowOf), 'thumbs').join('\n');
  assert.match(text, /lifted to standing \(at least 80 %\)\s+60\.0 % ± 21\.9 \(3 of 5\) of the player's falls with a companion on their feet ended standing !; on their feet by a lift after median 4\.00 s, p90 5\.00 s, longest 5\.00 s \(n 3\); lifts of the player begun 7, taken back by a blow 4 times, broken 1\n/);
  assert.match(table([careRun(1, 'thumbs')].map(rowOf), 'thumbs').join('\n'), /lifted to standing \(at least 80 %\)\s+the player never fell with a companion on their feet; lifts of the player begun 0, taken back by a blow 0 times, broken 0\n/);
});

test('band: row 20, a companion dies: the runs with a death, and how many stood again at a checkpoint', () => {
  const rows = [
    careRun(1, 'thumbs', {}, { hui: { downs: 2, deaths: 1, back: 1 }, zhou: { downs: 1, deaths: 1 } }),
    careRun(2, 'thumbs', {}, { shitou: { downs: 1 } }),
    careRun(3, 'thumbs'),
    careRun(4, 'thumbs', {}, { hui: { downs: 1, deaths: 1, back: 1 } }),
  ].map(rowOf);
  const d = careAmong(rows).deaths;
  assert.deepEqual([d.runs.k, d.runs.n, d.dead, d.back], [2, 4, 3, 2]);
  assert.match(table(rows, 'thumbs').join('\n'), /a companion dies \(told\)\s+runs with a death 50\.0 % ± 25\.0 \(2 of 4\); 3 died, 2 stood again at a checkpoint\n/);
  assert.match(table([careRun(1, 'thumbs')].map(rowOf), 'thumbs').join('\n'), /a companion dies \(told\)\s+runs with a death 0\.0 % ± 0\.0 \(0 of 1\); 0 died, 0 stood again at a checkpoint\n/);
});

test('band: beside row 10, the rounds inside the player\'s aim at an infected that was at a companion are told apart and mark nothing', () => {
  const mate = (id, guns = {}, tool = {}) => ({
    id, slot: 'rear', seconds: { slot: 70, sprint: 9, placed: 1, fight: 20 }, placed: 0, why: { far: 0, lost: 0 }, farthest: 10, shortened: 0, lane: 1, walled: 0, close: 0.5, crowd: 0.25, nearest: 0.8, off: 0.5, poses: 50, briefest: 0.35,
    guns: { shots: 40, hits: 20, kills: 3, damage: 500, cone: 0, mate: 0, held: 1, spared: 2, bursts: 12, reloads: 2, ...guns },
    tool: { lane: 2, solid: 0, close: 0.5, crowd: 0.25, nearest: 0.8, collides: 0, placedInView: 0, rounds: 40, hits: 20, own: 0, cone: 0, mate: 0, past: 0, asleep: 0, ...tool }, track: [],
  });
  const withGuns = (mates) => [{ ...run({ seed: 1 }), kills: [], killsBy: { bullet: 0, squad: 0 }, squad: [{ id: 'you', slot: null, track: [] }, ...mates] }].map(rowOf);
  const rows = withGuns([mate('zhou', { mate: 4 }, { mate: 5 }), mate('hui', { mate: 2 }, { mate: 2 }), mate('shitou')]);
  const f = squadFight(rows);
  assert.deepEqual([f.mate, f.mateTool, f.cone, f.coneTool, f.ownTool], [6, 7, 0, 0, 0]);
  assert.match(table(rows, 'shooter').join('\n'), /the crosshair is yours \(0\)\s+0 rounds .* by the body struck alone 0 of 60 hits; beside it, allowed: 6 rounds inside the aim at an infected that was at a companion \(nobody's own\), by the game's count, 7 by the tool's\n/);
  // A round into the cone is still marked, with allowed rounds beside it.
  assert.match(table(withGuns([mate('zhou', { mate: 4, cone: 1 })]), 'shooter').join('\n'), /the crosshair is yours \(0\)\s+1 rounds .* hits !; beside it, allowed: 4 rounds/);
  // A run file from before the rule has no such count: 0.
  const old = withGuns([mate('zhou', { mate: undefined }, { mate: undefined })]);
  assert.deepEqual([squadFight(old).mate, squadFight(old).mateTool], [0, 0]);
});

test('band: the table\'s head says the numbers of the game the runs were made with, read from the run files; runs of two tunings are said to be mixed', () => {
  const tuned = (seed, over = {}) => ({ ...careRun(seed, 'thumbs'), start: { tuning: { ...TUNING, ...over } } });
  const rows = [tuned(1), tuned(2)].map(rowOf);
  assert.deepEqual(rows[0].tuning, TUNING);
  const words = 'squad.size 4, squad.damageMul none, tide.squad 18 + 8p, pulse 6, runners 0.6, mercy 95, gate.squad awake 10 to 16, refill 4, notice 3, runners 0.35, teammateDamageMul 0.5, lift.blowBack 0.5, lift.guard 0.5, fight.onMate 2, bot.sleeperPatience 6';
  assert.deepEqual(tuningOf(rows), { text: words, sets: [{ words, runs: 2 }], untold: 0 });
  assert.equal(table(rows, 'thumbs')[1], `the game's numbers in these runs: ${words}`);
  // Another number in one run: both sets are named with their runs, and the line says the table is not one.
  const other = [tuned(1), tuned(2), tuned(3, { blowBack: 3, damageMul: 0.8, tide: { base: 24, perProgress: 10, pulse: 8 } })].map(rowOf);
  const t = tuningOf(other);
  assert.equal(t.sets.length, 2);
  assert.deepEqual(t.sets.map((x) => x.runs), [2, 1]);
  assert.match(t.text, /^MIXED, these runs are not one table: \[2 runs: squad\.size 4, squad\.damageMul none, tide\.squad 18 \+ 8p, pulse 6, .*lift\.blowBack 0\.5, .*\] \[1 runs: squad\.size 4, squad\.damageMul 0\.8, tide\.squad 24 \+ 10p, pulse 8, .*lift\.blowBack 3, .*\]$/);
  assert.match(table(other, 'thumbs')[1], /^the game's numbers in these runs: MIXED/);
  // Each number alone makes another set.
  for (const over of [{ size: 1 }, { damageMul: 1 }, { tide: { ...TUNING.tide, base: 14 } }, { tide: { ...TUNING.tide, perProgress: 6 } }, { tide: { ...TUNING.tide, pulse: 5 } }, { tide: { ...TUNING.tide, runners: 0.45 } }, { tide: { ...TUNING.tide, mercy: 85 } }, { gate: { ...TUNING.gate, awake: [8, 12] } }, { gate: { ...TUNING.gate, refill: 3 } }, { gate: { ...TUNING.gate, notice: 4 } }, { gate: { ...TUNING.gate, runners: 0.5 } }, { teammateDamageMul: 0.4 }, { blowBack: 0.25 }, { guard: 1 }, { onMate: 0 }, { sleeperPatience: 0 }]) {
    assert.equal(tuningOf([tuned(1), tuned(2, over)].map(rowOf)).sets.length, 2, JSON.stringify(over));
  }
  // A run file from before the harness wrote them: said, and counted beside those that say.
  const old = [careRun(1, 'thumbs')].map(rowOf);
  assert.equal(table(old, 'thumbs')[1], 'the game\'s numbers in these runs: not told by these run files (made before the harness wrote them)');
  assert.match(tuningOf([tuned(1), careRun(2, 'thumbs')].map(rowOf)).text, /^MIXED, these runs are not one table: \[1 runs: .*\] \[1 runs: not told\]$/);
});

test('band: at the doors: the seconds waited for a companion at each, companions put beside the player, the line of fire in the gate\'s hold and outside it, and how the tries after the first began', () => {
  const door = (refused, behind, longest) => ({ refused, behind, longest });
  const stand = (seconds, opening, box) => ({ seconds, opening, still: 0, box, lane: 0 });
  const stood = (over = {}) => ({ health: 100, downs: 0, boxes: 2, dead: false, down: false, mag: 30, ...over });
  const again = (squad) => ({ metres: 112, reached: 'market', you: { health: 60, downs: 0, boxes: 1 }, squad, kept: null });
  const failed = (squad) => ({ metres: 150, zone: 'market', clock: 80, death: null, again: again(squad) });
  const of = (seed, doors, attempts = []) => ({ ...run({ seed }), doors, attempts, tries: attempts.length + 1 });
  const rows = [
    of(1, { waits: { shutterB: door(1, 1, 1), gate: door(0, 2, 2) }, brought: [[90, 'hui', 'gate']], hold: { seconds: 60, lane: 3 }, road: { seconds: 200, lane: 4 }, stands: { hui: stand(60, 3, 6), zhou: stand(20, 0, 0) } }),
    of(2, { waits: { shutterB: door(3, 4, 2.5) }, brought: [], hold: { seconds: 60, lane: 1 }, road: { seconds: 100, lane: 2 }, stands: { hui: stand(40, 1, 0) } }, [failed({ zhou: stood(), hui: stood({ health: 60 }) }), failed({ zhou: stood(), hui: stood({ dead: true }) })]),
    run({ seed: 3 }),
  ].map(rowOf);
  assert.equal(rows[2].doors, null, 'a run of one, or a run file from before the tool counted them');
  assert.deepEqual(rows[1].attempts.map((a) => [a.start.at, a.start.you.health, a.start.squad.hui.health]), [['market', 60, 60], ['market', 60, 100]]);
  const d = atDoors(rows);
  assert.deepEqual([d.runs, d.brought], [2, 1]);
  assert.deepEqual(d.waits, { shutterB: { n: 2, refused: { median: 2, max: 3 }, behind: { median: 2.5, max: 4 }, longest: 2.5 }, gate: { n: 1, refused: { median: 0, max: 0 }, behind: { median: 2, max: 2 }, longest: 2 } });
  assert.deepEqual([d.hold, d.road], [{ seconds: 120, perMinute: 2 }, { seconds: 300, perMinute: 1.2 }]);
  assert.deepEqual(d.stands, { hui: { seconds: 100, opening: 4, box: 6 }, zhou: { seconds: 20, opening: 0, box: 0 } });
  assert.deepEqual(d.starts, { n: 2, whole: 1 });
  const text = table(rows, 'shooter').join('\n');
  assert.match(text, /waited at a door for a companion\s+shutterB: refused median 2\.00 s, most 3\.00 s; somebody behind median 2\.50 s, longest 2\.50 s \(n 2\); gate: refused median 0\.00 s, most 0\.00 s; somebody behind median 2\.00 s, longest 2\.00 s \(n 1\); put beside the player 1\n/);
  assert.match(text, /the three in the line of fire\s+in the gate's hold 2\.00 s a minute \(of 120 s\), on the way outside it 1\.20 s a minute \(of 300 s\)\n/);
  assert.match(text, /in the gate's hold\s+hui in the gateway 4\.0 %, by the control box 6\.0 %, zhou in the gateway 0\.0 %, by the control box 0\.0 % of its seconds\n/);
  assert.match(text, /tries after the first\s+2, begun with everybody on their feet 1 !\n/);
  assert.doesNotMatch(table([run({ seed: 3 })].map(rowOf), 'shooter').join('\n'), /waited at a door|the three in the line of fire/);
});

// ---- another chapter ------------------------------------------------------------------------------------

test('band: the runs of another chapter have files of their own and are read against its own limits; the first chapter\'s keep their names and theirs', () => {
  assert.equal(runFile({ bot: 'thumbs', page: 'touch', seed: 989 }), 'thumbs-touch-s989.json');
  assert.equal(runFile({ bot: 'newcomer', page: 'desktop', seed: 3, retries: 3 }), 'newcomer-desktop-s3-r3.json');
  assert.equal(runFile({ bot: 'thumbs', page: 'touch', seed: 989, chapter: 'c2' }), 'thumbs-touch-c2-s989.json');
  assert.equal(runFile({ bot: 'newcomer', page: 'desktop', seed: 3, chapter: 'c2', retries: 3 }), 'newcomer-desktop-c2-s3-r3.json');
  assert.deepEqual(limitsOf('c1'), LIMITS);
  assert.equal(limitsOf('c2').hunted, LIMITS.hunted, 'what the chapter does not name holds for it too');
  assert.deepEqual(limitsOf('c2').firstAfter, C2.director.tide.firstAfter, 'the wait of its first tide is the level\'s own');
  assert.equal(chapterOf([rowOf(run()), rowOf({ ...run(), chapter: 'c1' })]), 'c1', 'a run file that names none is of the first');
  assert.throws(() => bands([rowOf(run()), rowOf({ ...run(), chapter: 'c2' })]), /more than one chapter in one table: c1, c2/);
});

test('band: chapter 2: how many arrive at the first try, within the retries, and the phone player\'s clock are judged by its own numbers, and by others for a run of one; the first chapter\'s table has none of these lines', () => {
  const arrive = CHAPTER_LIMITS.c2;
  const of = (bot, times, lost, more = {}) => [...times.map((time) => run({ time })), ...Array.from({ length: lost }, () => run({ state: 'failed', time: 60, death: { state: 'tide', zone: 'ground' } }))]
    .map((r, i) => rowOf({ ...r, seed: i + 1, page: bot === 'thumbs' ? 'touch' : 'desktop', bot: bot === 'newcomer' ? 'shooter' : bot, set: bot === 'newcomer' ? NEWCOMER.split(',').map((kv) => [kv.split('=')[0], Number(kv.split('=')[1])]) : [], chapter: 'c2', ...more }));
  const line = (rows, bot, what) => table(rows, bot).find((l) => l.startsWith(`  ${what}`)) || null;
  const good = of('thumbs', [290, 310, 330], 0);
  assert.match(line(good, 'thumbs', 'arrive at the first try'), /100\.0 % ± 0\.0 \(3 of 3\) \(at least 85 %\)$/);
  assert.match(line(good, 'thumbs', 'clock of finished first tries'), /median 310\.0 s \(300 to 440 s\)$/);
  assert.match(table(good, 'thumbs')[0], /3 runs of chapter c2/);
  assert.match(line(of('thumbs', [200, 220, 230], 1), 'thumbs', 'arrive at the first try'), /\(3 of 4\) ! /);
  assert.match(line(of('thumbs', [200, 220, 230], 1), 'thumbs', 'clock of finished first tries'), /median 220\.0 s ! /);
  assert.match(line(of('thumbs', [450], 0), 'thumbs', 'clock of finished first tries'), /median 450\.0 s ! /);
  assert.match(line(of('newcomer', [300, 300, 300], 1), 'newcomer', 'arrive at the first try'), /\(3 of 4\) \(at least 65 %\)$/);
  assert.equal(line(of('newcomer', [300], 0), 'newcomer', 'clock of finished'), null, 'the clock is the phone player\'s');
  // Within the retries: only where there were any.
  assert.equal(line(good, 'thumbs', 'arrive within'), null);
  assert.match(line(of('newcomer', [300, 300, 300], 1, { retries: 3 }), 'newcomer', 'arrive within the retries'), new RegExp(`\\(3 of 4\\) ! \\(at least ${arrive.retries.newcomer} %\\)$`));
  // Alone.
  const alone = { start: { tuning: { size: 1, damageMul: 1, tide: null, gate: null } } };
  assert.match(line(of('thumbs', [200, 200], 1, alone), 'thumbs', 'arrive at the first try, alone'), /\(2 of 3\) ! \(at least 85 %\)$/);
  assert.equal(line(of('thumbs', [200, 200], 1, alone), 'thumbs', 'clock of finished'), null);
  assert.equal(line(of('newcomer', [200, 200], 1, alone), 'newcomer', 'arrive at the first try'), null, 'told as ever, and not judged');
  // A tide of which nobody came near is told and not judged there.
  const far = [{ total: 5, made: 5, near3: 0, near10: 1, lift: 1, first10: 5, first3: null, seconds: 20, rest: 20, gone: 20, end: 'spent' }];
  const tide = (chapter) => table([rowOf({ ...run(), chapter, tides: far })], 'thumbs').find((l) => l.includes('of which nobody came so near'));
  assert.match(tide('c1'), / ! \(at most 20 %, the phone player\)/);
  assert.match(tide('c2'), /\(1 of 1\) \(told\)/);
  // The first chapter's table has none of it.
  const first = table([run(), run({ state: 'failed', death: { state: 'tide' } })].map(rowOf), 'shooter').join('\n');
  assert.doesNotMatch(first, /arrive at|arrive within|clock of finished|of chapter/);
});

test('band: how many of the audience the player disturbed: over the runs that arrived and know it, each by name; a chapter without a film has no such row', () => {
  const row = (seed, disturbed, more = {}) => { const r = { ...run({ seed, ...more }), chapter: 'c2' }; r.end.film = { disturbed, woke: { touch: 1 } }; return rowOf(r); };
  const rows = [row(7, 0), row(8, 12), row(9, 4), row(10, null), row(11, 30, { state: 'failed', death: { state: 'tide' } }), rowOf(run({ seed: 12 }))];
  assert.deepEqual(rows.map((r) => r.disturbed), [0, 12, 4, null, 30, null]);
  assert.deepEqual(rows[0].wokeBy, { touch: 1 });
  const d = disturbedOf(rows);
  assert.deepEqual([d.n, d.median, d.least, d.most, d.none.k, d.none.n], [3, 4, 0, 12, 1, 3]);
  const text = table([row(7, 0), row(8, 12)], 'thumbs').join('\n');
  assert.match(text, /disturbed by the player  median 6, 0 to 12 in 2 runs that arrived; none at all in 50\.0 %/);
  assert.match(text, /desktop 7: 0, desktop 8: 12/);
  assert.equal(disturbedOf([rowOf(run())]), null);
  assert.doesNotMatch(table([rowOf(run())], 'shooter').join('\n'), /audience/);
});
