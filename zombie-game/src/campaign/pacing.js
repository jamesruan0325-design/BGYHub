// The director of a campaign chapter: it reads how hard the squad is pressed and how far it has
// come, and orders infected in five states that never keep time. Pure logic (no three.js, no
// DOM): it sees the game only through the numbers handed to update(), and it places nothing
// itself. Where an order lands is the business of src/campaign/spawns.js.
//
// The five states, with the names the design and the tools use:
//
//   quiet  静  nothing is ordered; the Standers ahead are the stretch's work
//   dread  压  one wanderer at a time, from ahead more often than from behind
//   tide   潮  a warning, then pulses until the tide's total is out
//   lull   息  nothing is ordered until the squad has had its rest
//   hold   守  an event runs (the gate): the count of awake infected is kept at a rising target
//
// Two rules stand beside the states. The first tide of a run that begins at the chapter's start
// waits for the player's first steps (tide.firstAfter: so many metres of the way and so many
// seconds on the chapter's clock); until then the first Dread goes on. And a Dread that would
// turn into a tide now and then passes instead (dread.pass): it ends in a Quiet with no warning,
// so that the tides do not come round like a clock. Never twice without a tide between.
//
// Every number is read from the `director` key of the config passed in (CONFIG.campaign), with the
// chapter's own laid over it where its level has some (directorOf below), and every random draw
// from the generator passed in, so a run can be repeated from its seed.
import { clamp, clamp01, lerp } from '../mathutil.js';
import { drawStanders } from './spawns.js';

export const STATES = ['quiet', 'dread', 'tide', 'lull', 'hold'];

/** What a luck spot holds when the level names no kind for it: a hand grenade, the one thing no other spot gives. */
const LUCK_KIND = 'grenade';

/**
 * The director's numbers for a level: the shared table with the level's own (`director`,
 * src/campaign/level.js) laid over it, name by name and as deep as they go; a list is replaced
 * whole. The shared table is not written to, and what of it the level does not name is the very
 * same object in both. A level without numbers of its own has the shared table itself.
 */
export function directorOf(level, shared) {
  return level && level.director ? laidOver(shared, level.director) : shared;
}

function laidOver(table, own) {
  const out = { ...table };
  for (const key of Object.keys(own)) {
    const value = own[key];
    out[key] = value !== null && typeof value === 'object' && !Array.isArray(value) ? laidOver(table[key], value) : value;
  }
  return out;
}

/**
 * The share of strain a zombie of this type puts on a survivor it stands near (walker 1, brute 4).
 * A type the table does not name is one of the campaign's own infected and weighs `special`.
 */
export function strainWeight(cfg, type) {
  const weights = cfg.director.strain.weights;
  return weights[type] > 0 ? weights[type] : weights.special;
}

/**
 * Counts what the director needs to know about the infected around the survivors, so that the
 * caller does not have to know the director's distances. Writes `near` (the summed weight of
 * awake infected within 7 m) and `hunt` (how many awake infected are within 25 m of path) into
 * each living survivor's record and returns `close`: how many awake infected stand within 14 m
 * of some survivor, which is what keeps a Lull from starting.
 *
 * @param {object} cfg  CONFIG.campaign
 * @param {Array<{x:number, z:number, alive?:boolean}>} survivors
 * @param {Iterable<{x:number, z:number, type:string, awake:boolean}>} zombies  the awake flag is
 *   false for a Stander that has not woken and for a body that is no longer alive
 * @param {(survivorIndex:number, zombie:object) => number} pathMetres  metres of path between the two
 * @returns {number} close
 */
export function gaugeThreat(cfg, survivors, zombies, pathMetres) {
  const S = cfg.director.strain;
  const within = cfg.director.lull.notWhile.within;
  for (let i = 0; i < survivors.length; i++) { survivors[i].near = 0; survivors[i].hunt = 0; }
  let close = 0;
  for (const z of zombies) {
    if (!z.awake) continue;
    const weight = strainWeight(cfg, z.type);
    let nearest = Infinity;
    for (let i = 0; i < survivors.length; i++) {
      const s = survivors[i];
      if (s.alive === false) continue;
      const d = Math.hypot(z.x - s.x, z.z - s.z);
      if (d < nearest) nearest = d;
      if (d <= S.near.range) s.near += weight;
      // The straight line is never longer than the path: nothing farther than this is asked for its path.
      if (d <= S.hunt.range && pathMetres(i, z) <= S.hunt.range) s.hunt += 1;
    }
    if (nearest <= within) close++;
  }
  return close;
}

/**
 * The numbers of the gate's hold: a survivor's alone, or the squad's. In a run with the three special
 * infected (CONFIG.campaign.specials.on) those that `specials.gate` names take the place of the squad's.
 */
export function gateSize(cfg, solo) {
  const G = cfg.events.gate;
  if (solo) return G.solo;
  const S = cfg.specials;
  return S && S.on && S.gate ? { ...G.squad, ...S.gate } : G.squad;
}

/**
 * What the director has to know about the gate event while it runs (design 3.5): pass the result
 * as `inputs.hold`. Infected come from the bridge side (behind the squad) for `bridgeShare` of
 * the refills and from the side yards for the rest; once the gate stands wide enough to pass,
 * the forecourt beyond it (ahead) takes half of the yards' share. `runners` of a refill run: the
 * gate's own share (events.gate.solo.runners, .squad.runners), not the tide's.
 *
 * @param {object} cfg  CONFIG.campaign
 * @param {object} event
 * @param {boolean} event.solo      one survivor (milestone 1) or the squad
 * @param {number} event.step       the gate's step, 0 (shut) to gate.steps (open)
 * @param {number} event.elapsed    seconds since the control box was used
 * @param {number} event.seconds    seconds the event lasts in all
 * @param {number} event.notices    loudspeaker notices played so far; it stops growing when the speaker is shot
 */
export function gateHold(cfg, event) {
  const G = cfg.events.gate;
  const size = gateSize(cfg, event.solo);
  const yards = 1 - G.bridgeShare;
  const open = event.step >= G.passFrom;
  return {
    id: 'gate',
    rise: event.seconds > 0 ? clamp01(event.elapsed / event.seconds) : 1,
    awake: size.awake,
    refill: size.refill,
    runners: size.runners,
    sides: { behind: G.bridgeShare, entry: open ? yards / 2 : yards, ahead: open ? yards / 2 : 0 },
    notices: event.notices || 0,
    perNotice: size.notice,
    noticeSide: 'behind',
  };
}

/**
 * @param {object} cfg  CONFIG.campaign: `director`, `aliveCap` and `touch.tideMul` are read
 * @param {() => number} rng  the run's random stream, floats in [0, 1)
 * @returns {{reset: Function, update: Function, snapshot: Function, state: string, strain: number,
 *            strains: number[], progress: number, draws: object | null, tides: object[], time: number}}
 *
 *   reset(info) -> draws
 *     info.level     the compiled level (its length and its item, weapon and dormant spots are read)
 *     info.director  the numbers this run goes by, where the caller has laid the level's over the
 *                    shared table already (directorOf); left out, it is done here
 *     info.solo      true (the default): one survivor, the solo sizes; false: the squad's
 *     info.touch     true on the touch page: tide totals are multiplied by cfg.touch.tideMul
 *     info.metres    where the leader stands, in metres of the way (a checkpoint's `metres`); default 0
 *     info.shelter   true (the default): the director rests until a shutter opens, and the
 *                    run's first tide waits for tide.firstAfter. false, for a start in the open
 *                    (a restart at a checkpoint beyond the start): a Quiet begins at once, and
 *                    nothing holds the first tide back
 *     info.draws     the draws of an earlier reset, from the save: nothing is drawn again
 *     info.taken     indices of item spots already taken: they are never filled
 *     Returns the run's draws, plain data that can be stored:
 *       guns      one gun id per weapon spot
 *       standers  per dormant spot: null, 'walker' or 'runner'
 *       items     per item spot: 'box' | 'ammo' | 'grenade' for a spot that is filled from the
 *                 start, null for one that is empty or that waits for a need
 *
 *   update(dt, inputs) -> orders
 *     inputs.survivors  [{alive, down, held, health, near, hunt}], the human first; `near` and
 *                       `hunt` as gaugeThreat() writes them
 *     inputs.metres     metres of the way behind the leading survivor
 *     inputs.clock      the chapter's clock, seconds (it starts with the first shutter). Left out,
 *                       the director counts the seconds since it stopped resting, which is the
 *                       same clock one step ahead
 *     inputs.zone       the leading survivor's zone record (its id, mood and rush are read), or null
 *     inputs.awake      infected that are awake;  inputs.alive: all that are alive, Standers included
 *     inputs.pending    spawn orders that still wait for a place (spawns.pending)
 *     inputs.close      awake infected within 14 m of a survivor (gaugeThreat's result)
 *     inputs.ammo       the human's reserve as a share of its most, 0 to 1
 *     inputs.spare      true while somebody carries a medicine box
 *     inputs.shutter    true in the one update in which a shutter has opened
 *     inputs.sealed     true while the squad stands in a shelter on the way, both its shutters down:
 *                       the director rests from that step on, until a shutter opens
 *     inputs.hold       null, or the running event as gateHold() describes it
 *     inputs.alarm      true in the one update after an alarm has rung (the Gong-Beater's): a Quiet,
 *                       a Dread or a Lull becomes a tide at once. A tide that runs and an event's hold
 *                       go on as they are, and before the player's first steps (tide.firstAfter) there
 *                       is none either
 *     inputs.tide       null, or in the one update in which somebody orders a tide of a size of its own
 *                       (the film's: src/campaign/film.js) {n, runners, most, warn}: so many in all, that
 *                       share of them runners, given up `most` seconds after its warning at the latest, and
 *                       warned `warn` seconds before the first of them. It begins where an alarm's would
 *     inputs.calm       true in the one update in which whoever ordered it calls it off: a tide that runs is
 *                       over at once, and whoever of it still waits for a place does not come
 *     Returns the orders of this step. The list is reused: read it before the next update.
 *       {kind: 'spawn', type, side: 'ahead' | 'behind' | 'entry', why: 'dread' | 'tide' | 'hold' | 'notice' | 'big'}
 *       {kind: 'warn', side, seconds}       a tide's first pulse comes from `side` in `seconds`
 *       {kind: 'drop', why}                 orders of that kind that still wait are given up
 *       {kind: 'item', spot, item}          put a 'box' or 'ammo' on item spot number `spot`
 *       {kind: 'state', state, from, why}   the state changed; why 'pass': a Dread ended in a
 *                                           Quiet where its tide would have begun (dread.pass);
 *                                           'alarm': an alarm called the tide (inputs.alarm);
 *                                           'film': it was ordered (inputs.tide); 'calm': called off
 *
 *   snapshot() carries, beside the states' own numbers: `passes` (Dreads that passed in this
 *   run), `firstTide` ({clock, metres} of the first tide's warning, or null while there has been
 *   none), `breaks` (1 when that tide was warned before tide.firstAfter because the squad had
 *   gained no ground for quiet.dwell seconds, the one thing that may break the rule; else 0) and
 *   `held` (this run began in the first shelter, so its first tide is one that waits).
 */
export function createPacing(cfg, rng) {
  let D = cfg.director;       // the numbers of this run: a level's own are laid over the table at reset()
  let S = D.strain;
  const orders = [];
  const strains = [];
  const lastHealth = [];
  const wasDown = [];
  const wasHeld = [];
  const calmFor = [];
  const tides = [];

  let solo = true;
  let tideMul = 1;
  let length = 1;
  let itemSpots = [];
  let itemState = [];         // per item spot: true once the director has decided about it
  let draws = null;

  let time = 0;
  let state = 'quiet';
  let stateTime = 0;
  let stateLength = 0;
  let resting = true;         // before the first shutter opens: no clock runs and nothing is ordered
  let ebbing = false;         // the fight is over for the director, but too many stand close for a Lull
  let ebbWhy = '';
  let team = 0;
  let progress = 0;
  let metres = 0;
  let dwell = 0;
  let dwellMark = 0;
  let zoneId;                 // undefined until the leader's zone has been seen once
  let rushPending = false;
  let downInFight = false;
  let spawnTimer = 0;
  // The tide in work.
  let tide = null;
  let tideTypes = [];
  let pulseTimer = 0;
  let longest = 0;            // s after which it is given up
  let lastSide = null;
  let sameSide = 0;
  let mercyTime = 0;
  // The hold in work.
  let refillTimer = 0;
  let holdPauses = 0;
  let pauseLeft = 0;
  let noticesSeen = 0;
  let bigSeen = 0;            // the big ones an event has called that were ordered (hold.big)
  let owed = 0;
  // The first tide's wait, and the Dreads that pass.
  let clock = 0;              // the chapter's clock as the director knows it
  let firstHeld = false;      // this run began at the chapter's start: its first tide waits (tide.firstAfter)
  let firstTide = null;       // {clock, metres} of the first tide's warning
  let breaks = 0;             // first tides warned before tide.firstAfter, by the dwell rule
  let passCount = 0;
  let passedLast = false;     // a Dread has passed and no tide has begun since: the next one does not pass

  const draw = (range) => range[0] + (range[1] - range[0]) * rng();
  // Two numbers a squad may have of its own (owner's decision I-14): how many of its tides run, and
  // the strain that ends one. Where the configuration names none, and always for a survivor alone,
  // the shared number holds.
  const ofTide = (name) => (!solo && Number.isFinite(D.tide.squad[name]) ? D.tide.squad[name] : D.tide[name]);

  function setState(next, why) {
    orders.push({ kind: 'state', state: next, from: state, why });
    state = next;
    stateTime = 0;
    ebbing = false;
    mercyTime = 0;
  }

  function toQuiet(why, range) {
    setState('quiet', why);
    stateLength = draw(range);
    rushPending = false;
  }

  function toDread(why) {
    setState('dread', why);
    stateLength = draw(D.dread.length);
    spawnTimer = draw(D.dread.every);
    downInFight = false;
  }

  function nextSide() {
    // Never the same side three times running: after two from one side the third is the other.
    let side = rng() < 0.5 ? 'ahead' : 'behind';
    if (sameSide >= 2 && side === lastSide) side = side === 'ahead' ? 'behind' : 'ahead';
    sameSide = side === lastSide ? sameSide + 1 : 1;
    lastSide = side;
    return side;
  }

  function toTide(why, order = null) {
    setState('tide', why);
    downInFight = false;
    const size = solo ? D.tide.solo : D.tide.squad;
    const total = order ? order.n : Math.max(0, Math.round((size.base + size.perProgress * progress) * tideMul));
    const warn = order ? order.warn : D.tide.warn;
    // Who is in it: runners among the walkers, and from set points of the way one who lobs
    // (two for a squad) and one who bursts. They take places in the total; they are not added to it.
    tideTypes = [];
    const runners = order ? order.runners : ofTide('runners');
    for (let i = 0; i < total; i++) tideTypes.push(rng() < runners ? 'runner' : 'walker');
    const specials = [];
    if (progress >= D.tide.spitterFrom) for (let i = 0; i < (solo ? 1 : 2); i++) specials.push('spitter');
    if (progress >= D.tide.exploderFrom) specials.push('exploder');
    const free = tideTypes.map((_, i) => i);
    for (const type of specials) {
      if (free.length === 0) break;
      const k = Math.min(free.length - 1, Math.floor(rng() * free.length));
      tideTypes[free[k]] = type;
      free.splice(k, 1);
    }
    lastSide = null;
    sameSide = 0;
    const side = nextSide();
    pulseTimer = warn;
    longest = order ? order.most : D.tide.maxTime;
    passedLast = false;
    if (tides.length === 0) {
      firstTide = { clock, metres };
      if (early()) breaks += 1;                 // tooSoon() let it through: the dwell rule broke the wait
    }
    tide = {
      index: tides.length, at: time, clock, metres, progress, total, out: 0, pulses: 0, firstSide: side, nextSide: side,
      strainBefore: team, strainPeak: team, end: null, seconds: null,
    };
    tides.push(tide);
    orders.push({ kind: 'warn', side, seconds: warn });
  }

  /** A first tide that began now would begin before the player's first steps (tide.firstAfter). */
  function early() {
    const F = D.tide.firstAfter;
    return firstHeld && tides.length === 0 && !!F && (metres < F.metres || clock < F.clock);
  }

  /**
   * The Dread goes on in the place of its tide: the first tide of a run is not warned before
   * the player has gone tide.firstAfter.metres of the way and tide.firstAfter.clock seconds are
   * on the chapter's clock. One rule alone breaks this, the one for a squad that gains no ground
   * (quiet.dwell seconds without quiet.dwellMetres): nobody waits the horde out in a doorway.
   */
  function tooSoon() {
    return early() && dwell < D.quiet.dwell;
  }

  /**
   * A Dread that would turn into a tide passes instead, with the chance dread.pass, and never
   * twice without a tide between. The draw is made only where the chance is above nought, so a
   * run with the rule switched off takes from the stream exactly what it took before the rule.
   */
  function passes() {
    const chance = D.dread.pass;
    if (!(chance > 0) || passedLast) return false;
    return rng() < chance;
  }

  /** The Dread ends in a Quiet: no warning, no pulse, and no wanderer that still waited for a place. */
  function pass() {
    passedLast = true;
    passCount += 1;
    orders.push({ kind: 'drop', why: 'dread' });
    toQuiet('pass', D.quiet.length);
  }

  /** The fight is over. A Lull begins as soon as the crowd around the squad lets it. */
  function ebb(why, dropWhy) {
    ebbing = true;
    if (dropWhy) orders.push({ kind: 'drop', why: dropWhy });
    if (tide && tide.end === null) { tide.end = why; tide.seconds = time - tide.at; }
    ebbWhy = why;
  }

  function toLull(why) {
    setState('lull', why);
    stateLength = draw(downInFight ? D.lull.afterDown : D.lull.length);
    tide = null;
  }

  function spawn(type, side, why) {
    orders.push({ kind: 'spawn', type, side, why });
  }

  // ---- strain ----------------------------------------------------------------------------------
  function measure(dt, survivors) {
    let human = 0;
    let mates = 0;
    let mateCount = 0;
    for (let i = 0; i < survivors.length; i++) {
      const s = survivors[i];
      if (strains.length <= i) { strains.push(0); lastHealth.push(s.health); wasDown.push(!!s.down); wasHeld.push(!!s.held); calmFor.push(0); }
      if (s.alive === false) { strains[i] = 0; lastHealth[i] = s.health; continue; }
      let v = strains[i];
      const lost = lastHealth[i] - s.health;
      const near = s.near > 0 ? s.near : 0;
      const hunt = s.hunt > 0 ? s.hunt : 0;
      if (lost > 0) v += S.perHealth * lost;
      v += S.near.perWeight * near * dt;
      v += Math.min(S.hunt.max, S.hunt.each * hunt) * dt;
      if (s.down && !wasDown[i]) { v += S.down; downInFight = true; }
      if (s.held && !wasHeld[i]) v += S.held;
      // Strain falls fast only once nothing has been near and nothing has hurt for a moment.
      calmFor[i] = near > 0 || lost > 0 ? 0 : calmFor[i] + dt;
      v -= (calmFor[i] >= S.calmAfter ? S.calmRate : S.slowRate) * dt;
      strains[i] = clamp(v, 0, 100);
      lastHealth[i] = s.health;
      wasDown[i] = !!s.down;
      wasHeld[i] = !!s.held;
      if (i === 0) human = strains[i]; else { mates += strains[i]; mateCount++; }
    }
    team = mateCount > 0 ? S.humanShare * human + (1 - S.humanShare) * (mates / mateCount) : human;
  }

  // ---- items that appear when they are needed ---------------------------------------------------
  function fillNeeds(inputs) {
    const I = D.items;
    for (let k = 0; k < itemSpots.length; k++) {
      if (itemState[k]) continue;
      const spot = itemSpots[k];
      if (spot.metres === null || spot.metres - metres > I.needWithin) continue;
      itemState[k] = true;
      let hurt = false;
      for (const s of inputs.survivors) if (s.alive !== false && s.health < I.boxBelow) hurt = true;
      const wantBox = hurt && !inputs.spare;
      const wantAmmo = inputs.ammo < I.ammoBelow;
      let item = null;
      if (wantBox && spot.kind !== 'ammo') item = 'box';
      else if (wantAmmo && spot.kind !== 'box') item = 'ammo';
      if (item) orders.push({ kind: 'item', spot: k, item });
    }
  }

  // ---- the states ------------------------------------------------------------------------------
  function stepTide(dt, inputs, room) {
    const T = D.tide;
    if (team > tide.strainPeak) tide.strainPeak = team;
    if (ebbing) return;
    mercyTime = team >= ofTide('mercy') ? mercyTime + dt : 0;
    pulseTimer -= dt;
    while (pulseTimer <= 0 && tide.out < tide.total) {
      // A pulse waits while the level is full, and sends no more than there is room for.
      if (room <= 0) { pulseTimer = 0; break; }
      const size = solo ? T.solo.pulse : T.squad.pulse;
      const tight = inputs.zone && inputs.zone.mood === 'tight';
      const count = Math.min(Math.max(1, size - (tight ? T.tightLess : 0)), tide.total - tide.out, room);
      const side = tide.nextSide;
      for (let i = 0; i < count; i++) spawn(tideTypes[tide.out + i], side, 'tide');
      tide.out += count;
      tide.pulses++;
      room -= count;
      pulseTimer += T.pulseEvery;
      if (tide.out < tide.total) tide.nextSide = nextSide();
    }
    const waiting = inputs.pending + (orders.length ? countSpawns() : 0);
    if (mercyTime >= T.mercyFor) ebb('mercy', 'tide');
    else if (stateTime >= longest) ebb('time', 'tide');
    else if (tide.out >= tide.total && inputs.awake + waiting <= T.endAwake) ebb('spent', null);
  }

  function countSpawns() {
    let n = 0;
    for (const o of orders) if (o.kind === 'spawn') n++;
    return n;
  }

  function holdSide(sides) {
    let total = 0;
    for (const k in sides) if (sides[k] > 0) total += sides[k];
    let r = rng() * total;
    let last = 'behind';
    for (const k in sides) {
      if (!(sides[k] > 0)) continue;
      last = k;
      r -= sides[k];
      if (r < 0) return k;
    }
    return last;
  }

  function stepHold(dt, inputs, room) {
    const H = D.hold;
    const hold = inputs.hold;
    if (ebbing) return;
    if (pauseLeft > 0) {
      pauseLeft -= dt;
    } else {
      mercyTime = team >= H.mercy ? mercyTime + dt : 0;
      if (mercyTime >= H.mercyFor && holdPauses < H.mercyMax) { holdPauses++; pauseLeft = H.mercyOff; mercyTime = 0; }
    }
    if (hold.notices > noticesSeen) { owed += (hold.notices - noticesSeen) * hold.perNotice; noticesSeen = hold.notices; }
    refillTimer -= dt;
    const due = refillTimer <= 0;
    if (due) refillTimer += H.refillEvery;
    if (pauseLeft > 0) return;
    // What a notice calls up comes whatever the count; it only waits for room in the level.
    while (owed > 0 && room > 0) { spawn('runner', hold.noticeSide || holdSide(hold.sides), 'notice'); owed--; room--; }
    // One big one, where an event calls it (the bus's: src/campaign/bus.js): once, whatever the count.
    if (hold.big > bigSeen && room > 0) { bigSeen = hold.big; spawn('brute', hold.noticeSide || holdSide(hold.sides), 'big'); room--; }
    if (!due) return;
    const target = Math.round(lerp(hold.awake[0], hold.awake[1], clamp01(hold.rise)));
    const count = Math.min(hold.refill, target - inputs.awake - inputs.pending - countSpawns(), room);
    // Who refills: the event's own share of runners; an event that names none has the tide's.
    const runners = Number.isFinite(hold.runners) ? hold.runners : D.tide.runners;
    for (let i = 0; i < count; i++) spawn(rng() < runners ? 'runner' : 'walker', holdSide(hold.sides), 'hold');
  }

  function update(dt, inputs) {
    orders.length = 0;
    if (!(dt > 0)) return orders;       // a paused frame: nothing runs
    time += dt;
    measure(dt, inputs.survivors);

    metres = Number.isFinite(inputs.metres) ? inputs.metres : metres;
    progress = clamp01(metres / length);
    if (metres >= dwellMark + D.quiet.dwellMetres) { dwellMark = metres; dwell = 0; } else if (!resting) dwell += dt;
    const zone = inputs.zone || null;
    // Standing in a zone when the run begins is not entering it.
    const entered = zone && zoneId !== undefined && zone.id !== zoneId;
    zoneId = zone ? zone.id : null;

    fillNeeds(inputs);

    if (inputs.shutter) {
      // A shutter has gone up: whatever ran is over, and the street outside is quiet for a while.
      if (state === 'tide' || state === 'hold' || state === 'dread') orders.push({ kind: 'drop', why: state });
      if (tide && tide.end === null) { tide.end = 'shutter'; tide.seconds = time - tide.at; }
      tide = null;
      resting = false;
      dwell = 0;
      dwellMark = metres;
      toQuiet('shutter', D.quiet.afterShutter);
    }
    if (inputs.sealed && !resting) {
      // A shelter on the way has shut behind the squad: whatever ran is over, and the director
      // rests as it does before a chapter's first shutter, until another one goes up.
      if (state === 'tide' || state === 'hold' || state === 'dread') orders.push({ kind: 'drop', why: state });
      if (tide && tide.end === null) { tide.end = 'shelter'; tide.seconds = time - tide.at; }
      tide = null;
      toQuiet('shelter', D.quiet.length);
      resting = true;
    }
    if (resting) return orders;
    clock = Number.isFinite(inputs.clock) ? inputs.clock : clock + dt;

    if (inputs.hold && (state !== 'hold' || ebbing)) {
      if (state === 'tide' || state === 'dread') orders.push({ kind: 'drop', why: state });
      if (tide && tide.end === null) { tide.end = 'hold'; tide.seconds = time - tide.at; }
      tide = null;
      setState('hold', inputs.hold.id || 'event');
      downInFight = false;
      refillTimer = 0;
      holdPauses = 0;
      pauseLeft = 0;
      noticesSeen = 0;
      bigSeen = 0;
      owed = 0;
    } else if (!inputs.hold && state === 'hold' && !ebbing) {
      ebb('over', 'hold');
    }
    // The rule for a squad that gains no ground (a Quiet ends when dwell reaches quiet.dwell) is
    // for a squad that dawdles, not for one an event keeps in its place. While a hold runs the
    // dwell clock stands at nought, and it counts on from the place where the hold ended;
    // without this the 60 s at the gate used the clock up, and the Quiet after the hold's Lull
    // ended in the step it began.
    if (state === 'hold' && !ebbing) { dwell = 0; dwellMark = metres; }

    // An alarm: the street comes, whatever the director had in mind. Never a second tide in a first.
    if (inputs.alarm && (state === 'quiet' || state === 'dread' || state === 'lull') && !early()) {
      if (state === 'dread') orders.push({ kind: 'drop', why: 'dread' });
      toTide('alarm');
    }
    if (inputs.tide && (state === 'quiet' || state === 'dread' || state === 'lull')) {
      if (state === 'dread') orders.push({ kind: 'drop', why: 'dread' });
      toTide('film', inputs.tide);
    }
    if (inputs.calm && state === 'tide') {
      orders.push({ kind: 'drop', why: 'tide' });
      if (tide && tide.end === null) { tide.end = 'calm'; tide.seconds = time - tide.at; }
      tide = null;
      toQuiet('calm', D.quiet.length);
    }

    stateTime += dt;
    const room = cfg.aliveCap - inputs.alive - inputs.pending;

    if (state === 'quiet') {
      const Q = D.quiet;
      if (entered && zone.rush) rushPending = true;
      if (dwell >= Q.dwell) toDread('dwell');
      else if (rushPending && stateTime >= Q.rushAfter) toDread('rush');
      else if (stateTime >= stateLength && team < Q.strainBelow) toDread('time');
    } else if (state === 'dread') {
      const R = D.dread;
      if (!ebbing) {
        spawnTimer -= dt;
        if (spawnTimer <= 0) {
          if (inputs.awake + inputs.pending < R.awakeBelow && room > 0) {
            // Two draws for every wanderer, in this order: what it is, then where it comes from.
            const type = rng() < R.runners ? 'runner' : 'walker';
            spawn(type, rng() < R.ahead ? 'ahead' : 'behind', 'dread');
          }
          spawnTimer = draw(R.every);
        }
        if (stateTime >= stateLength || team >= R.toTide) {
          // Pressed that hard already, the squad gets its rest instead of the tide. Otherwise the
          // tide begins, unless it would be the run's first and comes too soon (the Dread goes
          // on), or this Dread passes. A hold never comes here: its state is its own.
          if (team >= R.mercy) ebb('mercy', 'dread');
          else if (tooSoon()) { /* wanderers go on coming; the tide waits */ }
          else if (passes()) pass();
          else toTide(team >= R.toTide ? 'strain' : 'time');
        }
      }
    } else if (state === 'tide') {
      stepTide(dt, inputs, room);
    } else if (state === 'lull') {
      if (stateTime >= stateLength && inputs.awake <= D.lull.endAwake) toQuiet('rested', D.quiet.length);
    } else if (state === 'hold') {
      if (inputs.hold) stepHold(dt, inputs, room);
    }

    // A Lull does not begin while the squad still stands in a crowd: a rest that kills is no rest.
    if (ebbing && inputs.close <= D.lull.notWhile.count) toLull(ebbWhy);
    return orders;
  }

  function reset(info = {}) {
    const level = info.level;
    D = info.director || directorOf(level, cfg.director);
    S = D.strain;
    solo = info.solo !== false;
    tideMul = info.touch ? cfg.touch.tideMul : 1;
    // How far along a run is, 0 to 1, is measured against the way the numbers were set on
    // (level.paceLength: the whole of it, unless the level goes on beyond).
    length = level && level.paceLength > 0 ? level.paceLength : level && level.length > 0 ? level.length : 1;
    itemSpots = level ? level.spots.item : [];
    metres = Number.isFinite(info.metres) ? info.metres : 0;
    progress = clamp01(metres / length);

    if (info.draws) {
      draws = { guns: info.draws.guns.slice(), standers: info.draws.standers.slice(), items: info.draws.items.slice() };
    } else if (level) {
      // The run's variety, drawn in one fixed order: the guns, the Standers, the luck items.
      // A spot with a gun for somebody alone (`alone`, src/campaign/level.js) lays that one in a
      // solo run. Its draw is made all the same, so that every later draw of a run is the one
      // the same stream gave before the spot had such a gun, and a squad's run is not another.
      const guns = level.spots.weapon.map((w) => {
        const drawn = w.pick.length > 1 ? w.pick[Math.min(w.pick.length - 1, Math.floor(rng() * w.pick.length))] : w.pick[0];
        return solo && w.alone ? w.alone : drawn;
      });
      const standers = drawStanders(level.spots.dormant.length, D.standers, rng);
      const items = itemSpots.map((it) => {
        if (it.tier === 'sure') return it.kind || 'ammo';
        if (it.tier === 'luck') return rng() < D.items.luck ? (it.kind || LUCK_KIND) : null;
        return null;
      });
      draws = { guns, standers, items };
    } else {
      draws = { guns: [], standers: [], items: [] };
    }
    const taken = new Set(info.taken || []);
    // Only a `need` spot is still open; the others were settled by the draw.
    itemState = itemSpots.map((it, k) => it.tier !== 'need' || taken.has(k));

    orders.length = 0;
    strains.length = 0;
    lastHealth.length = 0;
    wasDown.length = 0;
    wasHeld.length = 0;
    calmFor.length = 0;
    tides.length = 0;
    time = 0;
    team = 0;
    state = 'quiet';
    stateTime = 0;
    stateLength = 0;
    ebbing = false;
    dwell = 0;
    dwellMark = metres;
    zoneId = undefined;
    rushPending = false;
    downInFight = false;
    tide = null;
    mercyTime = 0;
    owed = 0;
    clock = 0;
    firstTide = null;
    breaks = 0;
    passCount = 0;
    passedLast = false;
    resting = info.shelter !== false;
    firstHeld = resting;
    if (!resting) stateLength = draw(D.quiet.afterShutter);
    return draws;
  }

  /** The level of the last reset goes for good (src/campaign/index.js, drop()): its spots are not kept. */
  function forget() {
    itemSpots = [];
    itemState = [];
    draws = null;
  }

  /** The director's numbers for tools, the HUD's debug line and the harness: a new plain object. */
  function snapshot() {
    return {
      state, time, stateTime, stateLength, resting, ebbing, strain: team, strains: strains.slice(),
      progress, metres, dwell, solo, clock,
      passes: passCount, firstTide: firstTide ? { ...firstTide } : null, breaks, held: firstHeld,
      tide: tide ? { ...tide } : null,
      tides: tides.map((t) => ({ ...t })),
      hold: state === 'hold' ? { pauses: holdPauses, pauseLeft: Math.max(0, pauseLeft), owed } : null,
    };
  }

  return {
    reset, update, snapshot, forget,
    get state() { return state; },
    /** Team strain, 0 to 100. */
    get strain() { return team; },
    /** Strain of each survivor, the human first. */
    get strains() { return strains; },
    get progress() { return progress; },
    get draws() { return draws; },
    /** Every tide of the run so far: {index, at, clock, metres, progress, total, out, pulses, firstSide, strainBefore, strainPeak, end, seconds}. */
    get tides() { return tides; },
    get time() { return time; },
    get resting() { return resting; },
  };
}
