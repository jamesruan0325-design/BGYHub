// Unit tests for score / combo / run statistics (src/score.js). Run: node --test test/
import test from 'node:test';
import assert from 'node:assert/strict';
import { createScore } from '../src/score.js';
import { CONFIG, ZOMBIE_TYPES } from '../src/config.js';

const cfg = CONFIG.score;
const near = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps;

function kill(score, time, extra = {}) {
  return score.onKill({ type: 'walker', baseScore: 100, headshot: false, source: 'bullet', time, ...extra });
}

test('score: starts empty with a stat slot for every zombie type', () => {
  const s = createScore(cfg);
  assert.equal(s.score, 0);
  assert.equal(s.combo, 0);
  assert.equal(s.multiplier, 1);
  assert.deepEqual(s.stats, {
    kills: 0, headshots: 0, shots: 0, hits: 0, damageTaken: 0, bestCombo: 0, grenadeKills: 0,
    byType: { walker: 0, runner: 0, spitter: 0, brute: 0, exploder: 0, boss: 0 },
  });
  assert.deepEqual(Object.keys(s.stats.byType), ZOMBIE_TYPES);
  assert.equal(s.comboTimeLeft(0), 0);
  assert.equal(s.update(0), 0);
  assert.equal(s.accuracy(), 0);
});

test('score: a single kill scores its base value at 1x', () => {
  const s = createScore(cfg);
  const r = kill(s, 10);
  assert.deepEqual(r, { points: 100, combo: 1, multiplier: 1 });
  assert.equal(s.score, 100);
  assert.equal(s.combo, 1);
  assert.equal(s.stats.kills, 1);
  assert.equal(s.stats.bestCombo, 1);
});

test('score: kills inside the combo window chain and raise the multiplier', () => {
  const s = createScore(cfg);
  kill(s, 1);
  let r = kill(s, 1 + cfg.comboWindow - 0.1);
  assert.equal(r.combo, 2);
  assert.ok(near(r.multiplier, 1 + cfg.comboStep));
  assert.equal(r.points, 110);
  // The window restarts with every kill, and a kill exactly at its end still counts.
  r = kill(s, 1 + cfg.comboWindow - 0.1 + cfg.comboWindow);
  assert.equal(r.combo, 3);
  assert.ok(near(r.multiplier, 1 + 2 * cfg.comboStep));
  assert.equal(r.points, 120);
  assert.equal(s.score, 100 + 110 + 120);
  // A hair too late: the chain starts over at 1x.
  r = kill(s, s.comboExpiresAt + 0.001);
  assert.deepEqual(r, { points: 100, combo: 1, multiplier: 1 });
  assert.equal(s.stats.bestCombo, 3);
  assert.equal(s.stats.kills, 4);
});

test('score: the multiplier is capped at 1 + comboMaxSteps × comboStep', () => {
  const s = createScore(cfg);
  const cap = 1 + cfg.comboMaxSteps * cfg.comboStep;
  assert.ok(near(cap, 3));
  let last;
  let expectedScore = 0;
  for (let i = 1; i <= 40; i++) {
    last = kill(s, i * 0.5);
    const mult = 1 + Math.min(i - 1, cfg.comboMaxSteps) * cfg.comboStep;
    assert.equal(last.combo, i);
    assert.ok(near(last.multiplier, mult), `kill ${i}: multiplier ${last.multiplier}`);
    assert.ok(last.multiplier <= cap + 1e-9);
    assert.equal(last.points, Math.round(100 * mult));
    expectedScore += last.points;
  }
  assert.ok(near(last.multiplier, cap));
  assert.equal(last.points, 300);
  assert.equal(s.score, expectedScore);
  assert.equal(s.stats.bestCombo, 40, 'the combo counter itself keeps growing');
  // The cap is reached exactly at combo comboMaxSteps + 1.
  const t = createScore(cfg);
  let r;
  for (let i = 0; i < cfg.comboMaxSteps; i++) r = kill(t, i * 0.1);
  assert.ok(r.multiplier < cap - 1e-9);
  r = kill(t, 2.5);
  assert.ok(near(r.multiplier, cap));
});

test('score: headshots multiply the base score, on top of the combo', () => {
  const s = createScore(cfg);
  let r = kill(s, 0, { headshot: true });
  assert.equal(r.points, Math.round(100 * cfg.headshotMul));
  assert.equal(r.points, 150);
  r = kill(s, 1, { headshot: true, baseScore: 150, type: 'runner' });
  assert.equal(r.points, Math.round(150 * cfg.headshotMul * (1 + cfg.comboStep)));   // 247.5 → 248
  assert.equal(r.points, 248);
  r = kill(s, 2, { baseScore: 175, type: 'exploder' });
  assert.equal(r.points, Math.round(175 * (1 + 2 * cfg.comboStep)));                 // 210
  assert.equal(s.stats.headshots, 2);
  assert.equal(s.score, 150 + 248 + 210);
  assert.ok(Number.isInteger(s.score), 'points are whole numbers');
});

test('score: statistics by type and source', () => {
  const s = createScore(cfg);
  kill(s, 0, { type: 'walker' });
  kill(s, 1, { type: 'walker', source: 'explosion' });
  kill(s, 2, { type: 'brute', baseScore: 500, source: 'explosion' });
  kill(s, 3, { type: 'boss', baseScore: 3000, headshot: true });
  assert.doesNotThrow(() => kill(s, 4, { type: 'unicorn' }), 'unknown types are tolerated');
  assert.equal(s.stats.kills, 5);
  assert.equal(s.stats.grenadeKills, 2);
  assert.equal(s.stats.headshots, 1);
  assert.deepEqual(s.stats.byType, { walker: 2, runner: 0, spitter: 0, brute: 1, exploder: 0, boss: 1 });
  assert.equal('unicorn' in s.stats.byType, false);
});

test('score: wave clear bonus scales with the wave; flawless adds a flat bonus', () => {
  const s = createScore(cfg);
  assert.deepEqual(s.onWaveClear(1, false), { bonus: cfg.waveClearBonus });
  assert.deepEqual(s.onWaveClear(3, false), { bonus: 3 * cfg.waveClearBonus });
  assert.deepEqual(s.onWaveClear(3, true), { bonus: 3 * cfg.waveClearBonus + cfg.flawlessBonus });
  assert.equal(s.score, 200 + 600 + 900);
  // The bonus is not multiplied by the combo and does not touch it.
  kill(s, 0);
  kill(s, 1);
  const before = s.score;
  assert.deepEqual(s.onWaveClear(10, true), { bonus: 2300 });
  assert.equal(s.score, before + 2300);
  assert.equal(s.combo, 2);
  assert.equal(s.stats.kills, 2);
});

test('score: update() reports the chain that just ended, exactly once', () => {
  const s = createScore(cfg);
  assert.equal(s.update(5), 0, 'nothing to end');
  kill(s, 10);
  kill(s, 11);
  kill(s, 12);
  assert.equal(s.update(12), 0);
  assert.equal(s.update(12 + cfg.comboWindow - 0.01), 0);
  assert.equal(s.update(12 + cfg.comboWindow), 0, 'the window is inclusive, matching onKill');
  assert.equal(s.combo, 3);
  assert.equal(s.update(12 + cfg.comboWindow + 0.01), 3, 'the ended chain length is returned');
  assert.equal(s.combo, 0);
  assert.equal(s.multiplier, 1);
  assert.equal(s.update(12 + cfg.comboWindow + 0.02), 0, 'only once');
  assert.equal(s.update(100), 0);
  // The next kill starts a new chain; the best chain is remembered.
  const r = kill(s, 100);
  assert.deepEqual(r, { points: 100, combo: 1, multiplier: 1 });
  assert.equal(s.stats.bestCombo, 3);
  // A single kill is a chain of one.
  assert.equal(s.update(100 + cfg.comboWindow + 1), 1);
});

test('score: comboTimeLeft counts down the window', () => {
  const s = createScore(cfg);
  assert.equal(s.comboTimeLeft(3), 0);
  kill(s, 20);
  assert.equal(s.comboTimeLeft(20), cfg.comboWindow);
  assert.ok(near(s.comboTimeLeft(21.5), cfg.comboWindow - 1.5));
  assert.equal(s.comboTimeLeft(20 + cfg.comboWindow), 0);
  assert.equal(s.comboTimeLeft(99), 0, 'never negative');
  kill(s, 22);
  assert.ok(near(s.comboTimeLeft(23), cfg.comboWindow - 1), 'a new kill refills the window');
  s.update(22 + cfg.comboWindow + 1);
  assert.equal(s.comboTimeLeft(22 + cfg.comboWindow + 1), 0);
});

test('score: accuracy is hits / shots, 0 without shots, never above 1', () => {
  const s = createScore(cfg);
  assert.equal(s.accuracy(), 0);
  s.stats.shots = 8;
  assert.equal(s.accuracy(), 0);
  s.stats.hits = 2;
  assert.equal(s.accuracy(), 0.25);
  s.stats.hits = 8;
  assert.equal(s.accuracy(), 1);
  s.stats.hits = 11;
  assert.equal(s.accuracy(), 1);
});

test('score: reset() clears the score, the combo and the statistics', () => {
  const s = createScore(cfg);
  kill(s, 1, { headshot: true });
  kill(s, 2, { source: 'explosion', type: 'runner' });
  s.onWaveClear(2, true);
  s.stats.shots = 10;
  s.stats.hits = 4;
  s.stats.damageTaken = 55;
  const oldStats = s.stats;
  s.reset();
  assert.equal(s.score, 0);
  assert.equal(s.combo, 0);
  assert.equal(s.multiplier, 1);
  assert.equal(s.comboExpiresAt, 0);
  assert.notEqual(s.stats, oldStats, 'the stats object is replaced, not shared with the last run');
  assert.deepEqual(s.stats, createScore(cfg).stats);
  assert.equal(s.update(0), 0);
  assert.equal(s.accuracy(), 0);
  // A new run starts its clock at 0 again: the first kill is a fresh chain.
  assert.deepEqual(kill(s, 0), { points: 100, combo: 1, multiplier: 1 });
});

test('score: two score keepers do not share state', () => {
  const a = createScore(cfg);
  const b = createScore(cfg);
  kill(a, 0);
  assert.equal(b.score, 0);
  assert.equal(b.stats.kills, 0);
  assert.equal(b.stats.byType.walker, 0);
});
