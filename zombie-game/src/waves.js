// Wave director: decides what every wave is made of and paces its spawns.
// Pure logic (no three.js, no DOM) so it runs and is unit-tested in Node.

const COUNTDOWN_FROM = 3;   // the last whole seconds of every break are announced: 3, 2, 1

/**
 * How many zombies one summon of a boss raises: the summon's `count` scaled by the company that
 * boss brings (composeWave's bossCompany, which the director hands to the boss in its modifiers).
 * A boss with less company raises fewer, but a summon that raises anything raises at least one.
 * Here, not in the zombies, so the rule is pinned by the tests in Node like the rest of the wave.
 * @param {number} count    CONFIG.zombies.<boss>.summon.count
 * @param {number} company  share of the full company, in (0, 1]; anything else counts as 1
 */
export function summonCount(count, company) {
  if (!(count > 0)) return 0;
  const share = company > 0 ? Math.min(1, company) : 1;
  return Math.max(1, Math.round(count * share));
}

/**
 * @param {object} cfg  CONFIG.waves
 * @param {() => number} rng  returns floats in [0, 1); used to shuffle the spawn order
 */
export function createWaveDirector(cfg, rng = Math.random) {
  const mixTypes = Object.keys(cfg.mix);
  // Type that absorbs whatever the brute cap takes away (and a wave on which no type has weight yet).
  const fillerType = mixTypes.includes('walker') ? 'walker' : mixTypes[0];
  const fractions = new Float64Array(mixTypes.length);   // composeWave scratch

  function mixWeight(type, n) {
    const m = cfg.mix[type];
    return n >= m.from ? Math.min(m.max, m.base + m.perWave * (n - m.from)) : 0;
  }

  /** Share of the full company the boss of this tier brings, in (0, 1]; 1 without the setting. */
  function bossCompany(tier) {
    const base = cfg.bossCompanyBase > 0 ? cfg.bossCompanyBase : 1;
    const perTier = cfg.bossCompanyPerTier > 0 ? cfg.bossCompanyPerTier : 0;
    return Math.min(1, base + perTier * (tier - 1));
  }

  /**
   * Composition and difficulty of wave n (1-based). Pure: the same n always gives the same,
   * freshly created description.
   */
  function composeWave(n) {
    const wave = n >= 1 ? Math.floor(n) : 1;
    const k = wave - 1;
    const isBoss = cfg.bossEvery > 0 && wave % cfg.bossEvery === 0;
    // Bosses grow per appearance; between boss waves the tier of the latest boss applies.
    const tier = cfg.bossEvery > 0 ? Math.max(1, Math.floor(wave / cfg.bossEvery)) : 1;
    const company = bossCompany(tier);

    let total = Math.max(1, Math.min(cfg.countMax, Math.round(cfg.countBase + cfg.countLinear * k + cfg.countQuad * k * k)));
    // Boss waves are thinner, but the boss never comes alone. The boss is part of `total`.
    if (isBoss) total = Math.max(2, Math.round(total * cfg.bossCountMul * company));
    const regular = isBoss ? total - 1 : total;

    // Split the regular zombies by weight with the largest-remainder method: floor every
    // share, then hand the seats still free to the largest fractional parts, so the counts
    // always add up exactly.
    const counts = {};
    let weightSum = 0;
    for (let i = 0; i < mixTypes.length; i++) weightSum += mixWeight(mixTypes[i], wave);
    let seated = 0;
    for (let i = 0; i < mixTypes.length; i++) {
      const share = weightSum > 0 ? (regular * mixWeight(mixTypes[i], wave)) / weightSum : 0;
      const whole = Math.floor(share);
      counts[mixTypes[i]] = whole;
      fractions[i] = share - whole;
      seated += whole;
    }
    if (weightSum > 0) {
      for (; seated < regular; seated++) {
        let pick = 0;
        for (let i = 1; i < mixTypes.length; i++) if (fractions[i] > fractions[pick]) pick = i;
        counts[mixTypes[pick]] += 1;
        fractions[pick] = -1;
      }
    } else {
      counts[fillerType] = regular;
    }

    if ('brute' in counts && typeof cfg.bruteMaxPerWave === 'function') {
      const excess = counts.brute - Math.max(0, cfg.bruteMaxPerWave(wave));
      if (excess > 0) {
        counts.brute -= excess;
        counts[fillerType] += excess;
      }
    }
    counts.boss = isBoss ? 1 : 0;

    const concurrent = cfg.concurrentBase + cfg.concurrentPerWave * wave;
    return {
      wave,
      total,
      counts,
      isBoss,
      hpMul: 1 + cfg.hpPerWave * k,
      speedMul: Math.min(cfg.speedMulMax, 1 + cfg.speedPerWave * k),
      damageMul: 1 + cfg.damagePerWave * k,
      bossHpMul: 1 + cfg.bossHealthPerTier * (tier - 1),
      // How much of its company the boss brings (the zombies' summon() raises this share too).
      bossCompany: company,
      spawnInterval: Math.max(cfg.spawnIntervalMin, cfg.spawnIntervalBase * Math.pow(cfg.spawnIntervalDecay, k)),
      // Around a boss fewer are alive at once as well, not only fewer in all.
      concurrent: isBoss ? Math.max(1, Math.round(concurrent * cfg.bossConcurrentMul * company)) : concurrent,
      burst: Math.min(cfg.spawnBurst, 1 + Math.floor(k / 3)),
    };
  }

  // ---- run state --------------------------------------------------------------------------
  const queue = [];           // spawn order of the current wave; entries before `head` are out
  let head = 0;
  // Spawn pacing of the current wave. An object rather than closure variables because the
  // timer changes every frame: engines box a fractional number assigned to a closure variable
  // anew each time (garbage), but overwrite an object's number field in place.
  const pace = {
    timer: 0,                 // seconds until the next spawn tick
    interval: 0,              // seconds between spawn ticks
    burst: 1,                 // zombies released per tick
    concurrent: 0,            // the wave's own limit on living zombies
  };
  let nextCountdown = 0;      // next number to announce during a break (0: all announced)
  let inFlight = 0;           // handed out by the last update(), not yet part of aliveCount
  let lastAlive = 0;

  const result = { spawns: [], started: null, cleared: null, countdown: null };

  const director = {
    wave: 0,
    phase: 'intermission',
    intermissionLeft: 0,
    total: 0,
    pending: 0,
    remaining: 0,
    isBoss: false,
    modifiers: { hpMul: 1, speedMul: 1, damageMul: 1, bossHpMul: 1, bossCompany: 1 },
    composeWave,
    start,
    update,
    requeue,
  };

  function syncCounts() {
    director.pending = queue.length - head;
    // Zombies handed out this frame are counted until they show up in aliveCount, so the
    // HUD's "remaining" does not dip for a frame at every spawn tick.
    director.remaining = director.pending + lastAlive + inFlight;
  }

  function beginBreak(seconds) {
    director.phase = 'intermission';
    director.intermissionLeft = seconds > 0 ? seconds : 0;
    nextCountdown = Math.min(COUNTDOWN_FROM, Math.floor(director.intermissionLeft));
  }

  /** Reset to before wave 1; the first wave begins after cfg.firstDelay. */
  function start() {
    director.wave = 0;
    director.total = 0;
    director.isBoss = false;
    const m = director.modifiers;
    m.hpMul = 1; m.speedMul = 1; m.damageMul = 1; m.bossHpMul = 1; m.bossCompany = 1;
    queue.length = 0;
    head = 0;
    inFlight = 0;
    lastAlive = 0;
    result.spawns.length = 0;
    result.started = null;
    result.cleared = null;
    result.countdown = null;
    beginBreak(cfg.firstDelay);
    syncCounts();
  }

  function beginWave() {
    const spec = composeWave(director.wave + 1);
    director.wave = spec.wave;
    director.phase = 'active';
    director.intermissionLeft = 0;
    director.total = spec.total;
    director.isBoss = spec.isBoss;
    const m = director.modifiers;
    m.hpMul = spec.hpMul; m.speedMul = spec.speedMul; m.damageMul = spec.damageMul; m.bossHpMul = spec.bossHpMul;
    m.bossCompany = spec.bossCompany;
    pace.interval = spec.spawnInterval;
    pace.burst = spec.burst;
    pace.concurrent = spec.concurrent;
    pace.timer = 0;           // the first batch comes out with the wave announcement

    // Spawn order: the regular zombies shuffled (Fisher–Yates), then the boss slipped in at its cue.
    queue.length = 0;
    head = 0;
    for (let t = 0; t < mixTypes.length; t++) {
      for (let c = spec.counts[mixTypes[t]]; c > 0; c--) queue.push(mixTypes[t]);
    }
    for (let i = queue.length - 1; i > 0; i--) {
      const j = Math.min(i, Math.floor(rng() * (i + 1)));
      const tmp = queue[i];
      queue[i] = queue[j];
      queue[j] = tmp;
    }
    if (spec.isBoss) {
      const cue = Math.min(queue.length, Math.round(queue.length * cfg.bossAtSpawnFraction));
      queue.splice(cue, 0, 'boss');
    }
    return spec;
  }

  /**
   * Advance by dt seconds.
   * @param {number} dt
   * @param {number} aliveCount     zombies alive right now (may include ones spawned by others)
   * @param {number} concurrentCap  hard limit on living zombies (quality setting)
   * @returns the shared result object: { spawns, started, cleared, countdown } — reused by
   *   every call (started/cleared, when set, are fresh objects that are safe to keep).
   */
  function update(dt, aliveCount, concurrentCap) {
    const step = dt > 0 ? dt : 0;
    const alive = aliveCount > 0 ? Math.floor(aliveCount) : 0;
    const spawns = result.spawns;
    // Emptied by popping: `length = 0` makes V8 drop the array's storage, and the next batch
    // would have to allocate it again.
    while (spawns.length > 0) spawns.pop();
    result.started = null;
    result.cleared = null;
    result.countdown = null;
    lastAlive = alive;
    inFlight = 0;

    let startedNow = false;
    if (director.phase === 'intermission') {
      director.intermissionLeft = Math.max(0, director.intermissionLeft - step);
      if (nextCountdown > 0 && director.intermissionLeft <= nextCountdown) {
        // One number per call, and the wave waits until all of them were announced, so every
        // number is reported exactly once and in order even with a very long time step.
        result.countdown = nextCountdown;
        nextCountdown -= 1;
      } else if (director.intermissionLeft <= 0) {
        const spec = beginWave();
        result.started = { wave: spec.wave, total: spec.total, isBoss: spec.isBoss };
        startedNow = true;
      }
    }

    if (director.phase === 'active') {
      if (!startedNow) pace.timer -= step;
      if (head < queue.length) {
        if (pace.timer <= 0) {
          const cap = concurrentCap >= 0 ? Math.min(pace.concurrent, concurrentCap) : pace.concurrent;
          const batch = Math.min(pace.burst, queue.length - head, cap - alive);
          if (batch > 0) {
            for (let i = 0; i < batch; i++) spawns.push(queue[head++]);
            inFlight = batch;
            // Keep the overshoot so the pace does not depend on the frame rate, but never
            // bank more than one tick.
            pace.timer = Math.max(0, pace.timer + pace.interval);
          } else {
            pace.timer = 0;   // the arena is full: release as soon as there is room
          }
        }
      } else if (alive === 0) {
        // Everything is out and dead. The update that hands out the last batch never gets
        // here, and by the next one those zombies are alive (or were given back through
        // requeue() and are pending again).
        result.cleared = { wave: director.wave, intermission: cfg.intermission };
        beginBreak(cfg.intermission);
      }
    }

    syncCounts();
    return result;
  }

  /** A spawn handed out by update() could not be placed: put it back at the front of the line. */
  function requeue(type) {
    if (director.phase !== 'active' || head === 0 || typeof type !== 'string') return;
    queue[--head] = type;
    if (inFlight > 0) inFlight -= 1;
    syncCounts();
  }

  start();
  return director;
}
