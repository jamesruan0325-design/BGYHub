// Unit tests for the wave director (src/waves.js). Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWaveDirector, summonCount } from '../src/waves.js';
import { CONFIG } from '../src/config.js';
import { mulberry32 } from '../src/mathutil.js';

const W = CONFIG.waves;
const TYPES = ['walker', 'runner', 'spitter', 'brute', 'exploder', 'boss'];
const near = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps;

function baseTotal(n) {
  return Math.min(W.countMax, Math.round(W.countBase + W.countLinear * (n - 1) + W.countQuad * (n - 1) ** 2));
}
function mixWeight(type, n) {
  const m = W.mix[type];
  return n >= m.from ? Math.min(m.max, m.base + m.perWave * (n - m.from)) : 0;
}
/** Tier of the latest boss by wave n, and the share of its full company that boss brings. */
function tierOf(n) {
  return Math.max(1, Math.floor(n / W.bossEvery));
}
function company(n) {
  return Math.min(1, W.bossCompanyBase + W.bossCompanyPerTier * (tierOf(n) - 1));
}

// ---- composeWave --------------------------------------------------------------------------

test('waves: composeWave returns the documented shape and the counts add up (waves 1..40)', () => {
  const d = createWaveDirector(W, mulberry32(1));
  for (let n = 1; n <= 40; n++) {
    const w = d.composeWave(n);
    assert.equal(w.wave, n);
    assert.deepEqual(Object.keys(w.counts).sort(), [...TYPES].sort(), `wave ${n} count keys`);
    let sum = 0;
    for (const t of TYPES) {
      assert.ok(Number.isInteger(w.counts[t]) && w.counts[t] >= 0, `wave ${n} ${t} = ${w.counts[t]}`);
      sum += w.counts[t];
    }
    assert.equal(sum, w.total, `wave ${n}: counts sum to total`);
    assert.equal(typeof w.isBoss, 'boolean');
    for (const key of ['hpMul', 'speedMul', 'damageMul', 'bossHpMul', 'bossCompany', 'spawnInterval', 'concurrent']) {
      assert.ok(Number.isFinite(w[key]) && w[key] > 0, `wave ${n} ${key}`);
    }
    assert.ok(w.bossCompany <= 1, `wave ${n} bossCompany`);
  }
});

test('waves: total follows the count formula; boss waves are scaled by bossCountMul and the boss\'s company', () => {
  const d = createWaveDirector(W, mulberry32(1));
  assert.equal(d.composeWave(1).total, 8);
  assert.equal(d.composeWave(2).total, 12);
  assert.equal(d.composeWave(3).total, 18);     // 8 + 8 + 1.6 = 17.6
  assert.equal(d.composeWave(5).total, 10);     // round(30.4) = 30, × 0.55 = 16.5, × 0.6 (first boss) = 9.9
  assert.equal(d.composeWave(10).total, 42);    // round(76.4) = 76, × 0.55 = 41.8 (full company)
  let previous = 0;
  for (let n = 1; n <= 40; n++) {
    const w = d.composeWave(n);
    if (n % W.bossEvery === 0) {
      assert.equal(w.total, Math.max(2, Math.round(baseTotal(n) * W.bossCountMul * company(n))), `boss wave ${n}`);
    } else {
      assert.equal(w.total, baseTotal(n), `wave ${n}`);
      assert.ok(w.total >= previous, `non-boss totals never shrink (wave ${n})`);
      previous = w.total;
    }
    assert.ok(w.total <= W.countMax);
  }
  assert.equal(d.composeWave(39).total, W.countMax, 'late waves hit the cap');
});

test('waves: exactly one boss on every bossEvery-th wave, none otherwise', () => {
  const d = createWaveDirector(W, mulberry32(1));
  for (let n = 1; n <= 40; n++) {
    const w = d.composeWave(n);
    const boss = n % W.bossEvery === 0;
    assert.equal(w.isBoss, boss, `wave ${n}`);
    assert.equal(w.counts.boss, boss ? 1 : 0, `wave ${n}`);
    if (boss) assert.ok(w.total - 1 >= 1, 'the boss never comes alone');
  }
});

test('waves: types unlock on their `from` wave; waves 1-2 are walkers only', () => {
  const d = createWaveDirector(W, mulberry32(1));
  for (let n = 1; n <= 2; n++) {
    const w = d.composeWave(n);
    assert.equal(w.counts.walker, w.total, `wave ${n} is all walkers`);
  }
  for (let n = 1; n <= 40; n++) {
    const w = d.composeWave(n);
    for (const type of Object.keys(W.mix)) {
      if (n < W.mix[type].from) assert.equal(w.counts[type], 0, `${type} must not appear on wave ${n}`);
      else assert.ok(w.counts[type] >= 1, `${type} should appear on wave ${n} (unlocked on ${W.mix[type].from})`);
    }
  }
  assert.equal(d.composeWave(3).counts.runner, 2);
  assert.equal(d.composeWave(4).counts.spitter, 3);
  assert.equal(d.composeWave(5).counts.brute, 1);
  assert.equal(d.composeWave(6).counts.exploder, 2);
});

test('waves: the mix follows the weights (largest remainder) and brutes are capped', () => {
  const d = createWaveDirector(W, mulberry32(1));
  let capApplied = 0;
  for (let n = 1; n <= 40; n++) {
    const w = d.composeWave(n);
    const regular = w.total - w.counts.boss;
    let weightSum = 0;
    for (const type of Object.keys(W.mix)) weightSum += mixWeight(type, n);
    const share = (type) => (regular * mixWeight(type, n)) / weightSum;
    const cap = W.bruteMaxPerWave(n);
    assert.ok(w.counts.brute <= cap, `wave ${n}: ${w.counts.brute} brutes > cap ${cap}`);
    // Every type is within one zombie of its exact share...
    for (const type of ['runner', 'spitter', 'exploder']) {
      assert.ok(Math.abs(w.counts[type] - share(type)) < 1, `wave ${n} ${type}: ${w.counts[type]} vs share ${share(type)}`);
    }
    // ...except that brutes over the cap are replaced by walkers one for one.
    const uncappedBrutes = Math.abs(w.counts.brute - share('brute')) < 1;
    if (uncappedBrutes) {
      assert.ok(Math.abs(w.counts.walker - share('walker')) < 1, `wave ${n} walkers`);
    } else {
      capApplied++;
      assert.equal(w.counts.brute, cap, `wave ${n}: cap reached`);
      const excess = share('brute') - cap;
      assert.ok(Math.abs(w.counts.walker - (share('walker') + excess)) < 2, `wave ${n}: walkers absorb the excess`);
    }
  }
  assert.ok(capApplied > 0, 'the default tuning should hit the brute cap on some wave (else this test checks nothing)');
});

test('waves: a zero brute cap turns every brute into a walker; unweighted waves fall back to walkers', () => {
  const noBrutes = createWaveDirector({ ...W, bruteMaxPerWave: () => 0 }, mulberry32(1));
  const reference = createWaveDirector(W, mulberry32(1));
  for (let n = 5; n <= 20; n++) {
    const a = noBrutes.composeWave(n);
    const b = reference.composeWave(n);
    assert.equal(a.counts.brute, 0);
    assert.equal(a.total, b.total);
    assert.equal(a.counts.walker, b.counts.walker + b.counts.brute);
  }
  // Nothing has weight before wave 3 in this mix: the wave is filled with walkers anyway.
  const late = createWaveDirector({ ...W, mix: { walker: { from: 3, base: 1, perWave: 0, max: 1 }, runner: { from: 3, base: 1, perWave: 0, max: 1 } } }, mulberry32(1));
  const w1 = late.composeWave(1);
  assert.equal(w1.counts.walker, w1.total);
  assert.equal(w1.counts.runner, 0);
  const w4 = late.composeWave(4);
  assert.equal(w4.counts.walker + w4.counts.runner, w4.total);
  assert.equal(w4.counts.walker, w4.counts.runner, 'equal weights split an even total evenly');
});

test('waves: difficulty multipliers, pacing and concurrency follow CONFIG.waves', () => {
  const d = createWaveDirector(W, mulberry32(1));
  for (let n = 1; n <= 40; n++) {
    const w = d.composeWave(n);
    assert.ok(near(w.hpMul, 1 + W.hpPerWave * (n - 1)), `hpMul wave ${n}`);
    assert.ok(near(w.speedMul, Math.min(W.speedMulMax, 1 + W.speedPerWave * (n - 1))), `speedMul wave ${n}`);
    assert.ok(near(w.damageMul, 1 + W.damagePerWave * (n - 1)), `damageMul wave ${n}`);
    assert.ok(near(w.spawnInterval, Math.max(W.spawnIntervalMin, W.spawnIntervalBase * W.spawnIntervalDecay ** (n - 1))), `interval wave ${n}`);
    const crowd = W.concurrentBase + W.concurrentPerWave * n;
    assert.equal(w.concurrent, w.isBoss ? Math.round(crowd * W.bossConcurrentMul * company(n)) : crowd, `concurrent wave ${n}`);
    assert.equal(w.burst, Math.min(W.spawnBurst, 1 + Math.floor((n - 1) / 3)));
    if (w.isBoss) assert.ok(near(w.bossHpMul, 1 + W.bossHealthPerTier * (n / W.bossEvery - 1)), `bossHpMul wave ${n}`);
    assert.ok(w.bossHpMul >= 1);
  }
  assert.equal(d.composeWave(1).hpMul, 1);
  assert.equal(d.composeWave(1).speedMul, 1);
  assert.equal(d.composeWave(1).spawnInterval, 1.25);
  assert.equal(d.composeWave(40).speedMul, W.speedMulMax);
  assert.equal(d.composeWave(40).spawnInterval, W.spawnIntervalMin);
  assert.ok(near(d.composeWave(5).bossHpMul, 1));
  assert.ok(near(d.composeWave(10).bossHpMul, 1.6));
  assert.ok(near(d.composeWave(15).bossHpMul, 2.2));
  assert.equal(d.composeWave(5).concurrent, 8);      // 20 × 0.67 = 13.4, × 0.6 (first boss) = 8.04
  assert.equal(d.composeWave(10).concurrent, 20);    // 30 × 0.67 = 20.1 (full company)
});

test('waves: a boss wave is thinner than the wave before it, in total and in how many live at once', () => {
  const d = createWaveDirector(W, mulberry32(1));
  for (let n = W.bossEvery; n <= 40; n += W.bossEvery) {
    const boss = d.composeWave(n);
    const before = d.composeWave(n - 1);
    assert.ok(boss.total < before.total, `wave ${n}: ${boss.total} against ${before.total} the wave before`);
    assert.ok(boss.concurrent < before.concurrent, `wave ${n}: ${boss.concurrent} at once against ${before.concurrent} the wave before`);
    // The boss and at least one other still fit.
    assert.ok(boss.concurrent >= 2, `wave ${n}`);
  }
});

test('waves: the first boss brings less company — fewer in all, fewer at once — and later bosses the full one', () => {
  const d = createWaveDirector(W, mulberry32(1));
  // The same rule without the cut: every boss with its full company, as before.
  const full = createWaveDirector({ ...W, bossCompanyBase: 1, bossCompanyPerTier: 0 }, mulberry32(1));
  assert.ok(W.bossCompanyBase > 0 && W.bossCompanyBase < 1, 'the first boss brings part of its company');
  for (let n = 1; n <= 40; n++) {
    const w = d.composeWave(n);
    const f = full.composeWave(n);
    assert.ok(near(w.bossCompany, company(n)), `wave ${n}: company ${w.bossCompany}`);
    assert.equal(f.bossCompany, 1);
    if (tierOf(n) >= 2) {
      // From the second boss on nothing differs: totals, mix, crowd, multipliers.
      assert.equal(w.bossCompany, 1, `wave ${n}`);
      assert.deepEqual(w, f, `wave ${n}`);
    } else if (!w.isBoss) {
      // Waves without a boss do not change either; only the company they would hand a boss does.
      assert.deepEqual({ ...w, bossCompany: 1 }, f, `wave ${n}`);
    }
  }
  // The first boss: fewer in all and at once, by roughly a third or more...
  const first = d.composeWave(W.bossEvery);
  const before = full.composeWave(W.bossEvery);
  assert.deepEqual({ total: first.total, concurrent: first.concurrent }, { total: 10, concurrent: 8 });
  assert.deepEqual({ total: before.total, concurrent: before.concurrent }, { total: 17, concurrent: 13 });
  assert.ok(first.total <= before.total * 0.7 && first.concurrent <= before.concurrent * 0.7);
  // ...and nothing else about the wave changes: same multipliers, same pacing, same boss.
  for (const key of ['hpMul', 'speedMul', 'damageMul', 'bossHpMul', 'spawnInterval', 'burst', 'isBoss']) assert.equal(first[key], before[key], key);
  assert.equal(first.counts.boss, 1);
  // Its company is still a mix of every type unlocked by then (see the unlock test), and it can
  // all be out with the boss at once: the boss does not wait for kills, as the second one does.
  assert.ok(Math.round((first.total - 1) * W.bossAtSpawnFraction) < first.concurrent);
  // The later boss waves are those of the full company (the numbers of the tests above).
  assert.deepEqual([10, 15, 20].map((n) => [d.composeWave(n).total, d.composeWave(n).concurrent]), [[42, 20], [78, 27], [88, 34]]);
});

test('waves: without the company settings every boss brings its full company', () => {
  const { bossCompanyBase, bossCompanyPerTier, ...rest } = W;
  const d = createWaveDirector(rest, mulberry32(1));
  for (let n = 1; n <= 40; n++) assert.equal(d.composeWave(n).bossCompany, 1, `wave ${n}`);
  assert.deepEqual([5, 10].map((n) => [d.composeWave(n).total, d.composeWave(n).concurrent]), [[17, 13], [42, 20]]);
});

test('waves: summonCount scales a summon by the boss\'s company and never raises none', () => {
  // zombies.js summon() raises summonCount(summon.count, the boss's company) at each threshold.
  const { count } = CONFIG.zombies.boss.summon;
  assert.equal(summonCount(count, 1), count);                     // the full company: all of them
  assert.equal(summonCount(3, 0.6), 2);                           // 1.8 rounds to 2
  assert.equal(summonCount(3, 0.5), 2);                           // 1.5 rounds up
  assert.equal(summonCount(3, 0.4), 1);                           // 1.2 rounds down
  assert.equal(summonCount(3, 0.1), 1);                           // never none...
  assert.equal(summonCount(5, 0.5), 3);
  assert.equal(summonCount(0, 0.6), 0);                           // ...but a summon of nobody stays empty
  assert.equal(summonCount(-2, 1), 0);
  // A share outside (0, 1] counts as the full company, as the zombies' spawn() caps it.
  for (const odd of [0, -1, 1.7, NaN, undefined]) assert.equal(summonCount(3, odd), 3, String(odd));
  // Per wave, through composeWave: 2 for the first boss, all 3 from the second on.
  const d = createWaveDirector(W, mulberry32(1));
  assert.deepEqual([5, 10, 15, 20].map((n) => summonCount(count, d.composeWave(n).bossCompany)), [2, 3, 3, 3]);
});

test('tuning: the first boss\'s wave, its summons counted, has a third fewer zombies or more', () => {
  // zombies.js raises summonCount(summon.count, bossCompany) runners at each health threshold.
  const d = createWaveDirector(W, mulberry32(1));
  const full = createWaveDirector({ ...W, bossCompanyBase: 1, bossCompanyPerTier: 0 }, mulberry32(1));
  const { summon } = CONFIG.zombies.boss;
  const raised = (w) => summonCount(summon.count, w.bossCompany) * summon.atHealthFractions.length;
  const first = d.composeWave(W.bossEvery);
  const before = full.composeWave(W.bossEvery);
  assert.equal(raised(first), 4);            // 2 runners at each of the 2 thresholds, instead of 3
  assert.equal(raised(before), 6);
  const now = first.total + raised(first);   // 10 + 4 = 14
  const was = before.total + raised(before); // 17 + 6 = 23
  assert.ok(now <= was * (2 / 3), `${now} against ${was}`);
  // ...while the second boss raises as many as ever.
  assert.equal(raised(d.composeWave(2 * W.bossEvery)), summon.count * summon.atHealthFractions.length);
});

test('waves: composeWave is pure', () => {
  const d = createWaveDirector(W, mulberry32(1));
  const a = d.composeWave(7);
  const b = d.composeWave(7);
  assert.notEqual(a, b);
  assert.notEqual(a.counts, b.counts);
  assert.deepEqual(a, b);
  // It does not use the rng and does not disturb a running director.
  let rngCalls = 0;
  const counted = createWaveDirector(W, () => { rngCalls++; return 0.5; });
  for (let i = 0; i < 200; i++) counted.update(0.05, 0, 48);      // into wave 1
  assert.equal(counted.wave, 1);
  const before = { wave: counted.wave, phase: counted.phase, pending: counted.pending, total: counted.total, calls: rngCalls, mods: { ...counted.modifiers } };
  counted.composeWave(12);
  counted.composeWave(15);
  assert.deepEqual({ wave: counted.wave, phase: counted.phase, pending: counted.pending, total: counted.total, calls: rngCalls, mods: { ...counted.modifiers } }, before);
  // Out-of-range input is treated as wave 1 instead of producing nonsense.
  assert.deepEqual(d.composeWave(0), d.composeWave(1));
  assert.deepEqual(d.composeWave(2.7), d.composeWave(2));
});

// ---- tuning the multipliers act on --------------------------------------------------------

test('tuning: a runner outpaces a walking player from its first wave on and never keeps up with a sprint', () => {
  const d = createWaveDirector(W, mulberry32(1));
  const { speed, speedJitter } = CONFIG.zombies.runner;
  const { walkSpeed, sprintSpeed } = CONFIG.player;
  const slowest = (speed - speedJitter) * d.composeWave(W.mix.runner.from).speedMul;
  // 0.4 m/s faster at the least: a 20 m head start is gone in under a minute, not a stalemate.
  assert.ok(slowest > walkSpeed + 0.4, `the slowest runner of wave ${W.mix.runner.from} does ${slowest} m/s against a walk of ${walkSpeed}`);
  for (let n = 1; n <= 60; n++) {
    const fastest = (speed + speedJitter) * d.composeWave(n).speedMul;
    assert.ok(fastest < sprintSpeed, `wave ${n}: the fastest runner does ${fastest} m/s against a sprint of ${sprintSpeed}`);
  }
});

test('tuning: the boss charge catches a player who backs off from close by, and reaches as far as it may start', () => {
  const { charge } = CONFIG.zombies.boss;
  const reach = charge.speed * charge.duration;
  // The player starts walking away the moment the telegraph begins.
  const fled = CONFIG.player.walkSpeed * (charge.telegraph + charge.duration);
  assert.ok(reach > charge.minRange + fled, `the run covers ${reach} m, a player backing off from minRange is ${charge.minRange + fled} m away`);
  assert.ok(reach >= charge.maxRange, 'a charge started at maxRange can arrive');
  assert.ok(charge.minRange < charge.maxRange);
});

test('tuning: up to wave 7 one hit never kills a full-health player, nor do two different blasts or boss moves in a row', () => {
  const d = createWaveDirector(W, mulberry32(1));
  const Z = CONFIG.zombies;
  const full = CONFIG.player.maxHealth;
  const drum = CONFIG.barrels.damage * CONFIG.barrels.playerDamageMul;      // not scaled by the wave
  assert.ok(CONFIG.grenade.damage * CONFIG.grenade.selfDamageMul < full, 'a grenade at the thrower\'s own feet');
  for (let n = 1; n <= 7; n++) {
    const mul = d.composeWave(n).damageMul;
    for (const type of Object.keys(Z)) assert.ok(Z[type].damage * mul < full, `wave ${n}: a ${type} hit`);
    assert.ok(Z.spitter.spit.damage * mul < full, `wave ${n}: acid`);
    const hits = {
      exploder: Z.exploder.explode.playerDamage * mul,
      drum,
      charge: Z.boss.charge.damage * mul,
      slam: Z.boss.slam.damage * mul,
    };
    const names = Object.keys(hits);
    for (let i = 0; i < names.length; i++) {
      for (let j = i + 1; j < names.length; j++) {
        const sum = hits[names[i]] + hits[names[j]];
        assert.ok(sum < full, `wave ${n}: ${names[i]} then ${names[j]} take ${sum} hp`);
      }
    }
  }
});

test('tuning: the smaller presets hold as many zombies as the wave plan asks for up to waves 7 and 13, and on the first two boss waves', () => {
  const d = createWaveDirector(W, mulberry32(1));
  const { low, medium, high } = CONFIG.quality;
  for (let n = 1; n <= 7; n++) assert.ok(d.composeWave(n).concurrent <= low.maxZombies, `low, wave ${n}`);
  for (let n = 1; n <= 13; n++) assert.ok(d.composeWave(n).concurrent <= medium.maxZombies, `medium, wave ${n}`);
  for (const n of [W.bossEvery, 2 * W.bossEvery]) assert.ok(d.composeWave(n).concurrent <= low.maxZombies, `low, boss wave ${n}`);
  assert.ok(low.maxZombies <= medium.maxZombies && medium.maxZombies <= high.maxZombies);
});

// ---- running the director -----------------------------------------------------------------

/** Calls step() until it returns something truthy; fails the test instead of hanging. */
function until(step, what, limit = 200000) {
  for (let i = 0; i < limit; i++) {
    const value = step();
    if (value) return value;
  }
  return assert.fail(`gave up waiting for ${what}`);
}

/** Tick an idle arena (nothing alive) until the next wave starts; returns that update's result. */
function tickToStart(d, alive = 0, cap = 48) {
  return until(() => { const res = d.update(0.05, alive, cap); return res.started ? res : null; }, 'a wave to start');
}

/**
 * Drive a director against a fake zombie population.
 *  - every spawned zombie lives `life(type)` seconds, then dies;
 *  - `place(type, index)` returning false simulates a failed placement (→ requeue);
 *  - `extraAlive(time)` adds zombies the director did not spawn (boss summons).
 * Stops after `waves` waves were cleared (or `maxTime`). Returns the event log and stats.
 */
function runDirector(d, { waves = 3, dt = 0.05, cap = 48, life = () => 2.5, place = () => true, extraAlive = () => 0, maxTime = 3000 } = {}) {
  const alive = [];               // death times
  const log = [];                 // { t, kind, ... }
  const spawnedByWave = {};       // wave → [types in release order, placed ones only]
  const stats = { maxAlive: 0, maxBatch: 0, requeued: 0, time: 0 };
  let time = 0;
  let cleared = 0;
  let attempt = 0;
  let resultObject = null;
  let spawnsArray = null;
  while (cleared < waves && time < maxTime) {
    time += dt;
    for (let i = alive.length - 1; i >= 0; i--) if (alive[i] <= time) alive.splice(i, 1);
    const outside = extraAlive(time);
    const aliveBefore = alive.length + outside;
    const res = d.update(dt, aliveBefore, cap);

    if (resultObject === null) { resultObject = res; spawnsArray = res.spawns; }
    assert.equal(res, resultObject, 'update() must return the same object every call');
    assert.equal(res.spawns, spawnsArray, 'update() must reuse the spawns array');

    if (res.countdown != null) log.push({ t: time, kind: 'countdown', n: res.countdown, forWave: d.wave + 1, left: d.intermissionLeft });
    if (res.started) {
      log.push({ t: time, kind: 'started', ...res.started });
      spawnedByWave[res.started.wave] = [];
    }
    if (res.spawns.length > 0) {
      const spec = d.composeWave(d.wave);
      const room = Math.min(spec.concurrent, cap) - aliveBefore;
      assert.ok(res.spawns.length <= room, `t=${time.toFixed(2)}: ${res.spawns.length} spawns but room for ${room}`);
      assert.ok(res.spawns.length <= spec.burst, `burst of ${res.spawns.length} > ${spec.burst}`);
      assert.equal(d.phase, 'active');
      log.push({ t: time, kind: 'spawns', wave: d.wave, types: [...res.spawns] });
      stats.maxBatch = Math.max(stats.maxBatch, res.spawns.length);
    }
    // remaining counts what is pending, alive, and handed out in this very call
    assert.equal(d.remaining, d.pending + aliveBefore + res.spawns.length, 'remaining');
    const handedOut = [...res.spawns];
    for (const type of handedOut) {
      if (place(type, attempt++)) {
        alive.push(time + life(type));
        spawnedByWave[d.wave].push(type);
      } else {
        const pendingBefore = d.pending;
        d.requeue(type);
        stats.requeued++;
        assert.equal(d.pending, pendingBefore + 1, 'requeue puts the zombie back');
      }
    }
    if (res.cleared) {
      log.push({ t: time, kind: 'cleared', ...res.cleared });
      cleared++;
    }
    stats.maxAlive = Math.max(stats.maxAlive, alive.length);
  }
  assert.equal(cleared, waves, `the run did not finish: ${cleared} of ${waves} waves cleared after ${maxTime} s`);
  stats.time = time;
  return { log, spawnedByWave, stats };
}

function countTypes(list) {
  const counts = Object.fromEntries(TYPES.map((t) => [t, 0]));
  for (const t of list) counts[t]++;
  return counts;
}

test('waves: a fresh director waits in the first intermission', () => {
  const d = createWaveDirector(W, mulberry32(1));
  assert.equal(d.wave, 0);
  assert.equal(d.phase, 'intermission');
  assert.equal(d.intermissionLeft, W.firstDelay);
  assert.equal(d.total, 0);
  assert.equal(d.pending, 0);
  assert.equal(d.remaining, 0);
  assert.equal(d.isBoss, false);
  assert.deepEqual(d.modifiers, { hpMul: 1, speedMul: 1, damageMul: 1, bossHpMul: 1, bossCompany: 1 });
  // update() works without an explicit start() (the title screen may tick systems early).
  const res = d.update(0.016, 0, 48);
  assert.deepEqual(res.spawns, []);
  assert.equal(res.started, null);
  assert.equal(res.cleared, null);
  assert.equal(res.countdown, null);
  assert.ok(near(d.intermissionLeft, W.firstDelay - 0.016));
});

test('waves: a full run — events in order, exact spawn counts, concurrency respected', () => {
  const d = createWaveDirector(W, mulberry32(11));
  d.start();
  const WAVES = 7;
  const { log, spawnedByWave, stats } = runDirector(d, { waves: WAVES, dt: 0.05, cap: 48, life: (type) => (type === 'boss' ? 6 : 2.5) });

  // Event grammar per wave: countdown 3, 2, 1 → started → spawns... → cleared.
  const events = log.filter((e) => e.kind !== 'spawns').map((e) => (e.kind === 'countdown' ? `c${e.n}` : `${e.kind}${e.wave}`));
  const expected = [];
  for (let n = 1; n <= WAVES; n++) expected.push('c3', 'c2', 'c1', `started${n}`, `cleared${n}`);
  assert.deepEqual(events, expected);

  for (let n = 1; n <= WAVES; n++) {
    const spec = d.composeWave(n);
    const started = log.find((e) => e.kind === 'started' && e.wave === n);
    const cleared = log.find((e) => e.kind === 'cleared' && e.wave === n);
    assert.deepEqual({ wave: started.wave, total: started.total, isBoss: started.isBoss }, { wave: n, total: spec.total, isBoss: spec.isBoss });
    assert.deepEqual({ wave: cleared.wave, intermission: cleared.intermission }, { wave: n, intermission: W.intermission });
    // Exactly the composed zombies were spawned, no more, no less.
    assert.equal(spawnedByWave[n].length, spec.total, `wave ${n} spawned ${spawnedByWave[n].length} of ${spec.total}`);
    assert.deepEqual(countTypes(spawnedByWave[n]), spec.counts, `wave ${n} composition`);
    // All spawns of a wave happen between its start and its clear.
    for (const e of log) {
      if (e.kind === 'spawns' && e.wave === n) assert.ok(e.t >= started.t && e.t < cleared.t);
    }
    // Countdown events announce the coming wave with that many seconds left.
    for (const e of log) {
      if (e.kind === 'countdown' && e.forWave === n) {
        assert.ok(e.left <= e.n && e.left > e.n - 0.051, `countdown ${e.n} reported with ${e.left} s left`);
        assert.ok(near(started.t - e.t, e.n, 0.11), `countdown ${e.n} came ${started.t - e.t} s before wave ${n}`);
      }
    }
  }

  // Timing: first wave after firstDelay; later ones one intermission after the clear.
  const startOf = (n) => log.find((e) => e.kind === 'started' && e.wave === n).t;
  const clearOf = (n) => log.find((e) => e.kind === 'cleared' && e.wave === n).t;
  assert.ok(near(startOf(1), W.firstDelay, 0.051), `wave 1 started at ${startOf(1)}`);
  for (let n = 2; n <= WAVES; n++) assert.ok(near(startOf(n) - clearOf(n - 1), W.intermission, 0.051), `intermission before wave ${n}`);

  // The population never exceeded what the waves allow.
  assert.ok(stats.maxAlive <= d.composeWave(WAVES).concurrent);
  assert.ok(stats.maxBatch <= W.spawnBurst);
  assert.equal(d.wave, WAVES);
  assert.equal(d.phase, 'intermission');
});

test('waves: spawn ticks are paced by spawnInterval and released in bursts', () => {
  const d = createWaveDirector(W, mulberry32(5));
  const dt = 1 / 60;
  // Long-lived zombies and a huge cap: only the wave's own concurrency limit can hold spawns back.
  const { log } = runDirector(d, { waves: 4, dt, cap: 1000, life: () => 4 });
  for (let n = 1; n <= 4; n++) {
    const spec = d.composeWave(n);
    const ticks = log.filter((e) => e.kind === 'spawns' && e.wave === n);
    const started = log.find((e) => e.kind === 'started' && e.wave === n);
    assert.equal(ticks[0].t, started.t, 'the first batch comes out with the wave start');
    let fullSpeedGaps = 0;
    for (let i = 1; i < ticks.length; i++) {
      const gap = ticks[i].t - ticks[i - 1].t;
      assert.ok(gap >= spec.spawnInterval - dt - 1e-9, `wave ${n}: ticks only ${gap} s apart (interval ${spec.spawnInterval})`);
      if (gap <= spec.spawnInterval + dt + 1e-9) fullSpeedGaps++;
    }
    assert.ok(fullSpeedGaps >= Math.min(3, ticks.length - 1), `wave ${n}: spawning should run at the nominal pace while there is room`);
    // No drift: the first few ticks (before the concurrency limit can bite) take k × interval.
    const k = Math.min(4, ticks.length - 1);
    assert.ok(Math.abs(ticks[k].t - ticks[0].t - k * spec.spawnInterval) <= dt + 1e-9, `wave ${n}: pacing drifted`);
    // Bursts: full size while enough zombies are pending and there is room.
    assert.equal(ticks[0].types.length, Math.min(spec.burst, spec.total));
  }
});

test('waves: tick arithmetic is exact — the first interval starts with the wave, overshoot is carried', () => {
  // Binary-exact numbers, so every expectation below is exact. Nothing is alive and the cap
  // is huge: only the timer decides. Wave 1 releases one zombie per tick.
  const batchUpdates = (dt, firstDelay, count) => {
    const cfg = { ...W, firstDelay, spawnIntervalBase: 1, spawnIntervalMin: 1, spawnIntervalDecay: 1 };
    const d = createWaveDirector(cfg, mulberry32(2));
    const seen = [];                    // index of every update that released a batch
    for (let i = 0; seen.length < count && i < 200; i++) {
      if (d.update(dt, 0, 1000).spawns.length > 0) seen.push(i);
    }
    return seen;
  };
  // dt = 0.25: the wave starts in update 1 (0.5 s) and releases its first zombie there; the
  // time step of that update belongs to the break, so the next ticks are exactly 4 updates apart.
  assert.deepEqual(batchUpdates(0.25, 0.5, 4), [1, 5, 9, 13]);
  // dt = 0.375 does not divide the interval: ticks come late by less than one step, and the
  // overshoot is carried over, so the fourth one is exactly three intervals (8 updates) in.
  assert.deepEqual(batchUpdates(0.375, 0.375, 4), [0, 3, 6, 8]);
});

test('waves: the living population never exceeds min(wave concurrency, cap)', () => {
  for (const cap of [4, 24, 48]) {
    const d = createWaveDirector(W, mulberry32(cap));
    // Zombies live long, so the population saturates and spawning has to wait for deaths.
    const { stats, spawnedByWave } = runDirector(d, { waves: 4, dt: 0.05, cap, life: () => 30 });
    const allowed = Math.min(cap, d.composeWave(4).concurrent);
    assert.ok(stats.maxAlive <= allowed, `cap ${cap}: ${stats.maxAlive} alive`);
    assert.equal(stats.maxAlive, allowed, `cap ${cap}: the limit should actually be reached`);
    for (let n = 1; n <= 4; n++) assert.equal(spawnedByWave[n].length, d.composeWave(n).total);
  }
  // Wave 1 alone: its own limit (12) is above its size (8), a cap of 3 is what binds.
  const d = createWaveDirector(W, mulberry32(2));
  const { stats } = runDirector(d, { waves: 1, cap: 3, life: () => 5 });
  assert.equal(stats.maxAlive, 3);
});

test('waves: failed placements are requeued and retried until the wave is complete', () => {
  const d = createWaveDirector(W, mulberry32(21));
  // Every third placement attempt fails.
  const { spawnedByWave, stats, log } = runDirector(d, { waves: 5, place: (type, i) => i % 3 !== 2 });
  assert.ok(stats.requeued > 20);
  for (let n = 1; n <= 5; n++) {
    const spec = d.composeWave(n);
    assert.equal(spawnedByWave[n].length, spec.total, `wave ${n}`);
    assert.deepEqual(countTypes(spawnedByWave[n]), spec.counts, `wave ${n} composition survives requeueing`);
  }
  assert.equal(log.filter((e) => e.kind === 'cleared').length, 5);
});

test('waves: a requeued zombie is the next one out', () => {
  const d = createWaveDirector(W, mulberry32(3));
  // Run into wave 3 (two types in the queue), everything dying one second after it spawned.
  const fake = [];
  let time = 0;
  until(() => {
    time += 0.05;
    for (let i = fake.length - 1; i >= 0; i--) if (fake[i] <= time) fake.splice(i, 1);
    const res = d.update(0.05, fake.length, 48);
    for (let i = 0; i < res.spawns.length; i++) fake.push(time + 1);
    return d.wave === 3 && d.phase === 'active' && d.pending >= 5;
  }, 'wave 3 with zombies still pending');
  // Take the next batch, give one back, and watch it return first.
  const nextBatch = () => until(() => { const res = d.update(0.05, 0, 48); return res.spawns.length > 0 ? res : null; }, 'a spawn tick');
  const returned = nextBatch().spawns[0];
  const pending = d.pending;
  d.requeue(returned);
  assert.equal(d.pending, pending + 1);
  assert.equal(nextBatch().spawns[0], returned);
});

test('waves: requeue ignores calls that cannot belong to a handed-out spawn', () => {
  const d = createWaveDirector(W, mulberry32(3));
  d.requeue('walker');                      // intermission: nothing was handed out
  assert.equal(d.pending, 0);
  const res = tickToStart(d);
  assert.equal(res.spawns.length, 1);
  const pending = d.pending;
  d.requeue(undefined);
  d.requeue(42);
  assert.equal(d.pending, pending);
  d.requeue(res.spawns[0]);
  assert.equal(d.pending, pending + 1);
  d.requeue('walker');                      // more given back than were taken: ignored
  assert.equal(d.pending, pending + 1);
  assert.equal(d.pending, d.total);
});

test('waves: the boss is released once bossAtSpawnFraction of the wave is out', () => {
  for (const seed of [1, 2, 3]) {
    const d = createWaveDirector(W, mulberry32(seed));
    const { spawnedByWave } = runDirector(d, { waves: 10, life: () => 1.5 });
    for (const n of [5, 10]) {
      const order = spawnedByWave[n];
      const spec = d.composeWave(n);
      assert.equal(order.filter((t) => t === 'boss').length, 1, `wave ${n} has one boss`);
      assert.equal(order.indexOf('boss'), Math.round((spec.total - 1) * W.bossAtSpawnFraction), `wave ${n} boss cue (seed ${seed})`);
    }
    for (const n of [1, 2, 3, 4, 6, 7, 8, 9]) assert.equal(spawnedByWave[n].includes('boss'), false);
  }
});

test('waves: the second boss waits for kills — its cue lies beyond what its wave lets live at once', () => {
  const d = createWaveDirector(W, mulberry32(5));
  const n = 2 * W.bossEvery;
  runDirector(d, { waves: n - 1, life: () => 0.5 });
  const spec = d.composeWave(n);
  const cue = Math.round((spec.total - 1) * W.bossAtSpawnFraction);
  assert.ok(cue > spec.concurrent, `cue ${cue}, ${spec.concurrent} alive at once`);
  // Nobody dies: the wave fills up to its own limit and stops there, without the boss.
  let res = tickToStart(d);
  assert.equal(d.wave, n);
  const out = [...res.spawns];
  for (let i = 0; i < 400; i++) {
    res = d.update(0.05, out.length, 48);
    out.push(...res.spawns);
  }
  assert.equal(out.length, spec.concurrent);
  assert.equal(out.includes('boss'), false);
  // Once they die the rest follows, the boss in its place.
  until(() => { res = d.update(0.05, 0, 48); out.push(...res.spawns); return out.includes('boss'); }, 'the boss to come out');
  assert.equal(out.indexOf('boss'), cue);
});

test('waves: the spawn order is shuffled with the injected rng', () => {
  const orderOf = (seed) => {
    const d = createWaveDirector(W, mulberry32(seed));
    return runDirector(d, { waves: 6, life: () => 1 }).spawnedByWave[6];
  };
  const a = orderOf(100);
  const b = orderOf(100);
  const c = orderOf(101);
  assert.deepEqual(a, b, 'same seed, same order');
  assert.notDeepEqual(a, c, 'different seed, different order');
  assert.deepEqual(countTypes(a), countTypes(c));
  // Not simply grouped by type: the first half already contains several types.
  assert.ok(new Set(a.slice(0, a.length / 2)).size >= 3);
});

test('waves: fields track the wave while it runs', () => {
  const d = createWaveDirector(W, mulberry32(8));
  const res = tickToStart(d);
  const spec = d.composeWave(1);
  assert.equal(d.wave, 1);
  assert.equal(d.phase, 'active');
  assert.equal(d.intermissionLeft, 0);
  assert.equal(d.total, spec.total);
  assert.equal(d.isBoss, false);
  assert.equal(d.pending, spec.total - res.spawns.length);
  assert.equal(d.remaining, spec.total, 'zombies handed out this frame still count as remaining');
  // Next frame they are alive: remaining is unchanged, no dip.
  d.update(0.05, res.spawns.length, 48);
  assert.equal(d.remaining, spec.total);

  // Into wave 5 (boss): modifiers follow the wave.
  const run = createWaveDirector(W, mulberry32(8));
  let alive = 0;
  until(() => {
    alive = run.update(0.05, alive, 48).spawns.length;      // everything dies after one frame
    return run.wave === 5 && run.phase === 'active';
  }, 'wave 5');
  const five = run.composeWave(5);
  assert.equal(run.isBoss, true);
  assert.equal(run.total, five.total);
  assert.deepEqual(run.modifiers, { hpMul: five.hpMul, speedMul: five.speedMul, damageMul: five.damageMul, bossHpMul: five.bossHpMul, bossCompany: five.bossCompany });
  assert.ok(five.bossCompany < 1, 'the first boss brings less company, and its summons are told so through the modifiers');
});

test('waves: a wave is not cleared in the update that hands out its last zombies', () => {
  const d = createWaveDirector(W, mulberry32(4));
  // Kill everything instantly: aliveCount is 0 on every call, up to the update with the last batch.
  let res = until(() => { const r = d.update(0.05, 0, 48); return r.spawns.length > 0 && d.pending === 0 ? r : null; }, 'the last batch of wave 1');
  assert.equal(d.pending, 0);
  assert.equal(res.cleared, null, 'the last batch is still on its way');
  assert.equal(d.phase, 'active');
  // The caller now reports them alive, then dead.
  res = d.update(0.05, res.spawns.length, 48);
  assert.equal(res.cleared, null);
  res = d.update(0.05, 0, 48);
  assert.deepEqual(res.cleared, { wave: 1, intermission: W.intermission });
  assert.equal(d.phase, 'intermission');
  assert.equal(d.intermissionLeft, W.intermission);
  assert.equal(d.remaining, 0);
  // ...and exactly once.
  res = d.update(0.05, 0, 48);
  assert.equal(res.cleared, null);
});

test('waves: zombies spawned by others (boss summons) hold spawns back and keep the wave open', () => {
  const d = createWaveDirector(W, mulberry32(6));
  let res = tickToStart(d);
  const spec = d.composeWave(1);
  // The arena is suddenly over the limit: no spawns, however long we wait.
  for (let i = 0; i < 200; i++) {
    res = d.update(0.05, spec.concurrent + 7, 48);
    assert.equal(res.spawns.length, 0);
    assert.equal(res.cleared, null);
  }
  assert.equal(d.remaining, d.pending + spec.concurrent + 7);
  // One below the limit: exactly one comes out, at once (no waiting for another interval).
  res = d.update(0.05, spec.concurrent - 1, 48);
  assert.equal(res.spawns.length, 1);
  // Drain the queue; the wave stays open while outsiders are alive.
  until(() => { d.update(0.05, 0, 48); return d.pending === 0; }, 'the queue to drain');
  res = d.update(0.05, 3, 48);
  assert.equal(res.cleared, null);
  assert.equal(d.remaining, 3);
  res = d.update(0.05, 0, 48);
  assert.ok(res.cleared);
  // Nonsense counts are treated as zero / no cap instead of breaking the run.
  const odd = createWaveDirector(W, mulberry32(6));
  res = until(() => { const r = odd.update(0.05, -3, undefined); return r.started ? r : null; }, 'a wave to start');
  assert.equal(res.spawns.length, 1);
  assert.doesNotThrow(() => odd.update(0.05, NaN, NaN));
});

test('waves: a full run with outsiders coming and going still spawns every wave exactly', () => {
  const d = createWaveDirector(W, mulberry32(15));
  // Up to 9 extra zombies appear and vanish in a 7 s rhythm (runDirector checks the room on every spawn).
  const { spawnedByWave, log } = runDirector(d, { waves: 6, cap: 24, life: () => 3, extraAlive: (t) => Math.max(0, Math.round(9 * Math.sin(t * 0.9))) });
  for (let n = 1; n <= 6; n++) assert.deepEqual(countTypes(spawnedByWave[n]), d.composeWave(n).counts, `wave ${n}`);
  assert.deepEqual(log.filter((e) => e.kind === 'cleared').map((e) => e.wave), [1, 2, 3, 4, 5, 6]);
});

test('waves: dt = 0 freezes the director', () => {
  const d = createWaveDirector(W, mulberry32(9));
  for (let i = 0; i < 50; i++) {
    const res = d.update(0, 0, 48);
    assert.equal(res.countdown, null);
    assert.equal(res.started, null);
  }
  assert.equal(d.intermissionLeft, W.firstDelay);
  // Advance to just after the "3" and freeze: it is not announced twice.
  until(() => d.update(0.05, 0, 48).countdown === 3, 'the countdown to reach 3');
  for (let i = 0; i < 50; i++) assert.equal(d.update(0, 0, 48).countdown, null);
  // Freeze right after a wave started: the opening batch is out, nothing more follows.
  const out = tickToStart(d).spawns.length;
  for (let i = 0; i < 50; i++) assert.equal(d.update(0, out, 48).spawns.length, 0);
  // Negative time steps are ignored as well.
  for (let i = 0; i < 50; i++) assert.equal(d.update(-1, out, 48).spawns.length, 0);
});

test('waves: countdown 3, 2, 1 is reported once each and before the start, even with huge time steps', () => {
  for (const dt of [0.016, 0.05, 0.3, 1, 2, 5, 60]) {
    const d = createWaveDirector(W, mulberry32(1));
    const seen = [];
    let started = null;
    for (let i = 0; i < 100000 && !started; i++) {
      const res = d.update(dt, 0, 48);
      if (res.countdown != null) {
        seen.push(res.countdown);
        assert.equal(res.started, null, 'a countdown number and the start never share an update');
        assert.equal(d.wave, 0);
      }
      started = res.started;
    }
    assert.deepEqual(seen, [3, 2, 1], `dt ${dt}`);
    assert.equal(started.wave, 1);
  }
});

test('waves: short breaks only count down the whole seconds they have', () => {
  const countdowns = (firstDelay) => {
    const d = createWaveDirector({ ...W, firstDelay }, mulberry32(1));
    const seen = [];
    until(() => {
      const res = d.update(0.05, 0, 48);
      if (res.countdown != null) seen.push(res.countdown);
      return res.started;
    }, 'wave 1');
    return seen;
  };
  assert.deepEqual(countdowns(3), [3, 2, 1]);
  assert.deepEqual(countdowns(2.5), [2, 1]);
  assert.deepEqual(countdowns(1), [1]);
  assert.deepEqual(countdowns(0.4), []);
  assert.deepEqual(countdowns(0), []);
});

test('waves: start() in the middle of a wave resets everything', () => {
  const d = createWaveDirector(W, mulberry32(77));
  // Play into wave 3 and stop while zombies are still pending.
  let alive = 0;
  let res = until(() => {
    const r = d.update(0.05, alive, 48);
    alive = r.spawns.length;
    return d.wave === 3 && d.phase === 'active' && d.pending > 0 && d.pending < d.total ? r : null;
  }, 'the middle of wave 3');
  const lastHandedOut = res.spawns[0] || 'walker';
  d.start();
  assert.equal(d.wave, 0);
  assert.equal(d.phase, 'intermission');
  assert.equal(d.intermissionLeft, W.firstDelay);
  assert.equal(d.total, 0);
  assert.equal(d.pending, 0);
  assert.equal(d.remaining, 0);
  assert.equal(d.isBoss, false);
  assert.deepEqual(d.modifiers, { hpMul: 1, speedMul: 1, damageMul: 1, bossHpMul: 1, bossCompany: 1 });
  // A stale requeue from the old run changes nothing.
  d.requeue(lastHandedOut);
  assert.equal(d.pending, 0);

  // The new run is a normal run: countdown again, wave 1 with its exact composition.
  const { log, spawnedByWave } = runDirector(d, { waves: 2 });
  assert.deepEqual(log.filter((e) => e.kind !== 'spawns').map((e) => (e.kind === 'countdown' ? `c${e.n}` : `${e.kind}${e.wave}`)),
    ['c3', 'c2', 'c1', 'started1', 'cleared1', 'c3', 'c2', 'c1', 'started2', 'cleared2']);
  assert.ok(near(log.find((e) => e.kind === 'started').t, W.firstDelay, 0.051));
  assert.deepEqual(countTypes(spawnedByWave[1]), d.composeWave(1).counts);
  assert.deepEqual(countTypes(spawnedByWave[2]), d.composeWave(2).counts);

  // start() during an intermission and twice in a row is just as clean.
  d.start();
  d.start();
  assert.equal(d.wave, 0);
  assert.equal(d.intermissionLeft, W.firstDelay);
  res = d.update(0.05, 0, 48);
  assert.equal(res.started, null);
  assert.deepEqual(res.spawns, []);
});

test('waves: started / cleared payloads are safe to keep; the result object is reused', () => {
  const d = createWaveDirector(W, mulberry32(13));
  const kept = [];
  let first = null;
  let alive = 0;
  until(() => {
    const res = d.update(0.05, alive, 48);
    if (first === null) first = res;
    assert.equal(res, first);
    alive = res.spawns.length;
    if (res.started) kept.push(res.started);
    if (res.cleared) kept.push(res.cleared);
    return d.wave === 3;
  }, 'wave 3');
  assert.deepEqual(kept.map((e) => e.wave), [1, 1, 2, 2, 3]);
  assert.equal(new Set(kept).size, kept.length, 'each event gets its own payload object');
  assert.deepEqual(kept[0], { wave: 1, total: 8, isBoss: false });
  assert.deepEqual(kept[1], { wave: 1, intermission: W.intermission });
});
