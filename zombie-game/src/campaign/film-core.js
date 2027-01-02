// The film of chapter 2 as a clock and a set of counts: when it plays, when it says that it is about to
// stop, how long it is dark, how many of those who have turned may set out and when, how many come late,
// what is left of the reel, and what the hand at the generator and at the machine has done. The law in one
// line: while it plays they watch, when it stops they come.
//
// Pure: no three.js, no DOM, no clock but the seconds handed to step(), and every draw from the generator
// passed in. The part `film` (src/campaign/film.js) reads the game into the plain values step() takes and
// does in the game what step() answers. A moment does not depend on how the time is cut: a step is walked
// from one deadline to the next, so that steps of 1/240, 1/60 and 1/20 s give the same moments, and a step
// of no length (a pause) changes nothing.
//
// The way through the chapter, as `state`:
//
//   road     the film plays far off; darks begin at their metres, each with its tide, and one is the
//            generator's (`gen`: off, dies, dead, runs)
//   tail     on the threshing ground: the reel has so many seconds left, the new one lies in a yard
//   change   dark: the reel is changed by hand
//   leader   dark, the sheet half lit: 5 4 3 2 1
//   last     the last reel, with its breaks
//   white    the end of the film, and no sound
//   over     they have all turned; the door goes up by itself
//
// and the film itself, as `film`: 'play', 'tell' (it still plays and is about to stop), 'dark', 'white'.
//
// Every number is CONFIG.campaign.film with the metres of the level laid into it (filmRule() below), handed
// in as `rule`; the letters (L7, R2, C6 ...) are the names of the rules there.
import { clamp, clamp01, lerp } from '../mathutil.js';
import { FIRST, SEEN, TITLE, beginsAt, goesOn, reelsOf } from './filmscenes.js';

const EPS = 1e-9;                 // s: two moments nearer than this are one
const PUMPS = [0.12, 0.52];       // where in the tell the two pumps of the light begin, as shares of it...
const PUMP_WIDE = 0.3;            // ...how long each is...
const PUMP_DEEP = 0.3;            // ...and how much of the light it takes at its deepest
const TELL_LOW = 0.55;            // the light left at the end of the tell, when the picture has browned
const DOOR = ['line', 'hand', 'open'];      // what the storehouse door shows, one after the other
const NOTHING = Object.freeze([]);          // the answer of a step in which nothing happened
const GAZE = 2 / 3;               // share of the sheet's half width that those who stand to its sides look at

/**
 * The rules of the film on a level's ground: CONFIG.campaign.film with the metres of the level's film
 * ({darks, until, seats, breaks, keeper}, src/campaign/levels/c2-willow.js) where they belong. Neither is changed.
 */
export function filmRule(film, metres) {
  return {
    ...film,
    road: { ...film.road, until: metres.until, darks: film.road.darks.map((d, i) => ({ at: metres.darks[i], ...d })) },
    seats: { ...film.seats, from: metres.seats },
    last: { ...film.last, breaks: metres.breaks, keeper: metres.keeper },
  };
}

/** What step() is told of the game, as it is where nothing goes on. A caller fills one object and hands it in again. */
export function filmInputs() {
  return {
    metres: 0,        // the player's place along the way
    yard: false,      // the player is in the generator's yard
    line: false,      // the player is on the threshing ground
    chain: false,     // the player has a hand on a chain in the generator's yard
    sealed: false,    // the squad is in a room between two shutters
    quiet: true,      // the director has no tide under way
    spent: false,     // the tide of this dark is over
    feet: 1,          // survivors on their feet
    mates: 0,         // companions among them
    alive: 0,         // infected in the chapter
    hunting: 0,       // those of them that hunt
    ready: 0,         // those that have turned, are near enough and may set out
    can: null,        // who stands at the can: null, 'you' or 'mate' (a companion)
    tin: null,        // who has the tin: null, 'you', or 'mate' when a companion has it at the table
    hand: null,       // whose hand is on the generator or on the machine: null, 'you' or 'mate'
    door: false,      // the player is before the storehouse
  };
}

/** The darks of the road as this run has them (R1, R3): [{at, n, runners, most}]. One draw each. */
export function drawDarks(rule, rand, solo) {
  return rule.darks.map((d) => ({
    at: d.at + (rand() * 2 - 1) * rule.jitter, n: solo ? Math.round(d.n * rule.solo) : d.n, runners: d.runners, most: d.most,
  }));
}

/** Who sits where (A1): `n` of `seats` places, each once, a share of them runners: [{seat, type}]. */
export function drawSeats(rule, seats, n, rand) {
  const free = Array.from({ length: seats }, (_, i) => i);
  const taken = [];
  while (taken.length < n && free.length > 0) {
    const seat = free.splice(Math.min(free.length - 1, Math.floor(rand() * free.length)), 1)[0];
    taken.push({ seat, type: rand() < rule.runners ? 'runner' : 'walker' });
  }
  return taken;
}

/** How one of them turns to a survivor in the dark (L7): after `wait`, in `time`; done when the first may set out. */
export function drawTurn(rule, rand) {
  const wait = rand() * rule.turn.wait;
  return { wait, time: rule.turn.time - wait };
}

/** How far into the ground one that comes late goes before the light holds it, in metres: not all of them bar the way in (D13). */
export function drawDepth(rule, rand) {
  return rand() * rule.late.deep;
}

/** How long one that is held takes to turn back to the sheet (L9), once its foot is down. */
export function drawReturn(rule, rand) {
  return lerp(rule.held.turn[0], rule.held.turn[1], rand());
}

/**
 * The place on the sheet that somebody at x looks at: straight ahead before it, and from the sides
 * the nearer part of it, so that nobody under it looks along it. sheet: {x, z, half}, half its width.
 */
export function gazeAt(sheet, x) {
  return { x: clamp(x, sheet.x - sheet.half * GAZE, sheet.x + sheet.half * GAZE), z: sheet.z };
}

/**
 * The metres along x by which one that is held at x in an opening of the maize that reaches from `from` to `to`
 * steps aside as it turns back: nothing beyond `mid` metres from the middle; else away from the middle,
 * by a step at the most and not into the row (`body` is its radius). Two that stand side by side leave a way between them.
 */
export function stepAside(rule, x, from, to, body) {
  const off = x - (from + to) / 2;
  if (Math.abs(off) > rule.held.mid) return 0;
  const room = (to - from) / 2 - body - 0.05;
  const way = Math.min(rule.held.aside, Math.max(0, room - Math.abs(off)));
  return off < 0 ? -way : way;
}

/** How far the head of one has come round to a player `d` metres away (L3): 0 from `shows` on, 1 at `near`. */
export function headShare(touch, d) {
  return clamp01((touch.shows - d) / (touch.shows - touch.near));
}

/** For how long the player has been touching one (L3), `held` before this step; it wakes when that reaches touch.hold. */
export function touchFor(touch, held, d, dt) {
  return d <= touch.near ? held + dt : 0;
}

/**
 * The player's shots among backs (L4). heard(t, x, z, backs, blast): whom the shot or blast at (x, z) at
 * the time `t` turns, of `backs` ({x, z}), the nearest first. A shot soon after one that counted is part of it.
 */
export function createShots(rule) {
  let last = -Infinity;
  return {
    reset() { last = -Infinity; },
    heard(t, x, z, backs, blast = false) {
      if (!blast) {
        if (t - last < rule.together - EPS) return [];
        last = t;
      }
      const near = [];
      for (const b of backs) {
        const d = Math.hypot(b.x - x, b.z - z);
        if (d <= rule.reach) near.push({ d, b });
      }
      near.sort((p, q) => p.d - q.d);
      return (blast ? near : near.slice(0, rule.heads)).map((e) => e.b);
    },
  };
}

/** The light of the film in its tell, `u` of it over: it sinks, and pumps twice. */
export function tellLight(u) {
  let light = lerp(1, TELL_LOW, clamp01(u));
  for (const at of PUMPS) {
    const k = (u - at) / PUMP_WIDE;
    if (k > 0 && k < 1) light -= PUMP_DEEP * (1 - Math.abs(2 * k - 1));
  }
  return light;
}

/**
 * The film of one try.
 *
 * step(dt, now) takes the seconds that go by and what is true at their beginning (filmInputs()) and
 * answers with what happened in them, in order: [{phase, at, ...}], `at` in seconds on the film's own clock.
 * The phases, with what each says beside that:
 *
 *   tell    kind ('road', 'gen', 'tail', 'break'), seconds, tide ({n, runners, most} or null: the tide to call now)
 *   dark    kind ('road', 'gen', 'own': the player's hand stopped it, 'ran': it ran out, 'break')
 *   light   kind: of the dark it ends
 *   gen     the generator coughs, and its tell follows; in a tell or a dark that is on already, that one is its own from here on
 *   tide    tide: the generator's, in a dark that was the road's: as many as are missing of it, once the road's is over
 *   can     by                            power   by ('you', 'mate', 'itself')
 *   seats   n: fill so many places now    line    yard: which tin it is, counted from 0
 *   tin     by                            hand    what ('set', 'reel'), by: for the first time
 *   help    what ('can', 'set', 'tin', 'reel'): a companion is to do it
 *   leader  n                             reel    by: the last reel runs
 *   splice  a break is mended             keeper  whoever minds the machine leaves it
 *   over    the film has ended            turn    all of them turn, and nobody holds them any more
 *   door    share ('line', 'hand', 'open')
 *   free    one of those who have turned sets out
 *   late, more   types: ['walker', 'runner', ...]: they come in (late: during the reel; more: after the end, and
 *           sides: ['entry', 'behind', ...]: by the yards, or from where the squad came)
 *
 * @param {object} rule  filmRule(CONFIG.campaign.film, the level's metres)
 * @param {{rand: () => number, solo?: boolean, from?: number, power?: boolean, tins?: number, programme?: string[]}} options
 *   solo: the run began with one survivor. from: the metre this try starts at, whose darks behind it are
 *   over. power: the generator runs already. tins: how many places the new reel may lie in. programme: what
 *   its two reels show between the walkers and the wolves (src/campaign/filmscenes.js). Creating it
 *   draws the darks, the breaks and the tin, always in that order and so often.
 */
export function createFilmCore(rule, { rand, solo = false, from = 0, power = false, tins = 2, programme = FIRST }) {
  const darks = drawDarks(rule.road, rand, solo);
  const breaks = rule.last.breaks.map((m) => m + (rand() * 2 - 1) * rule.last.jitter);
  const yard = Math.min(tins - 1, Math.floor(rand() * tins));

  const reels = reelsOf(programme);
  let round = reels.road;      // the scenes of the reel that is on
  let reel = beginsAt(round, 'fire');   // the second of it at which it was last light: a run begins with a shot over the maize
  let lit = 0;                 // ...and when that was

  let t = 0;
  let state = 'road';
  let film = 'play';
  let kind = null;            // of the tell or the dark that is on
  let since = Infinity;       // s the film has been as it is; it has played for ever when the chapter begins
  let lasts = 0;              // s the tell that is on lasts, or the longest a dark of the road may...
  let long = 0;               // ...and that, while its tell is on
  let next = 0;               // the first dark of the road that has not been
  while (next < darks.length && darks[next].at < from) next++;
  let gen = power ? 'runs' : 'off';
  const genTide = solo ? Math.round(rule.gen.n * rule.road.solo) : rule.gen.n;
  let owed = false;           // its tide has still to come
  let can = 'lies';           // 'lies', 'carried', 'in'
  let inHand = false;         // and it is the player who carries it
  let tin = 'lies';
  let hand = 0;               // s of the hand's work at the generator or the machine
  let touched = false;        // and whether it has begun
  let whose = null;           // the last hand there
  let idle = 0;               // s without one, where one is wanted
  let asked = null;           // what a companion was asked to do
  let wait = 0;               // s since then
  let left = 0;               // s of the reel's tail
  let ran = 0;                // s of the last reel
  let over = 0;               // s since they all turned
  let counted = 0;            // numbers of the leader, breaks and steps of the door that have been
  let broken = 0;
  let spliced = false;        // the last reel has been mended once
  let gone = false;           // the machine is minded by nobody any more
  let seated = false;
  let budget = 0;             // how many may still be set free in this dark
  let freeIn = 0;
  let lateIn = 0;
  let late = 0;
  let moreIn = 0;
  let more = 0;
  let glowFrom = 1;           // the light as it was when it last began to change, what it changes to, and when
  let glowTo = 1;
  let glowAt = -Infinity;
  let hunting = 0;            // now.hunting, now.ready and now.alive with what this step has done to them
  let ready = 0;
  let alive = 0;
  let metres = 0;             // now.metres
  let out = NOTHING;

  function say(phase, rest) {
    if (out === NOTHING) out = [];
    out.push({ phase, at: t, ...rest });
  }
  const past = (seconds, of) => seconds >= of - EPS;
  const beat = (seconds) => Math.max(seconds, 0.05);          // (a rule set to 0 must not stop the time)
  const free = () => film === 'dark' || state === 'over';
  const feet = (now) => Math.max(1, now.feet);
  const types = (n, runners) => Array.from({ length: n }, () => (rand() < runners ? 'runner' : 'walker'));

  /** The light begins to change to `to`, from what it is. */
  function shine(to) {
    glowFrom = light();
    glowTo = to;
    glowAt = t;
  }
  /** The film changes: everything that is counted from there begins. */
  function turnTo(to, of) {
    shine(to === 'dark' ? 0 : 1);
    film = to;
    kind = of;
    since = 0;
  }
  function tell(of, seconds, tide) {
    turnTo('tell', of);
    lasts = seconds;
    long = tide ? tide.most : 0;
    say('tell', { kind: of, seconds, tide });
  }
  function dark(of, total) {
    turnTo('dark', of);
    reel = goesOn(round, reel + t - lit, state === 'last' ? 0 : SEEN);
    lasts = long;
    budget = total;
    freeIn = rule.turn.time;
    say('dark', { kind: of });
  }
  function play() {
    const of = kind;
    turnTo('play', null);
    lit = t;
    say('light', { kind: of });
  }
  function handOff() { hand = 0; touched = false; whose = null; idle = 0; asked = null; wait = 0; }
  function ask(what) { asked = what; wait = 0; say('help', { what }); }

  /** The hand that works now: a real one, or that of a companion who was waited for long enough. */
  function working(now) {
    if (now.hand) return now.hand;
    return asked === 'reel' && past(wait, rule.change.wait) && now.mates > 0 ? 'mate' : null;
  }
  /** The first moment of a hand, and every moment of it: nobody else is needed. */
  function atWork(now, what) {
    const by = working(now);
    if (!by) return false;
    whose = by;
    idle = 0;
    if (by === 'you') asked = null;
    if (touched) return false;
    touched = true;
    say('hand', { what, by });
    return true;
  }

  // ---- what happens at a moment, state by state: true when something did ------------------------------

  function onRoad(now) {
    const R = rule.road;
    if (now.line) {                                      // B3: the road's darks are over
      if (film !== 'play') play();
      state = 'tail';
      left = rule.tail.left;
      handOff();
      say('line', { yard });
      return true;
    }
    if (film === 'play') {
      if (!seated && now.metres >= rule.seats.from) {    // A1
        seated = true;
        say('seats', { n: clamp(rule.seats.alive - alive, 0, rule.seats.n) });
        return true;
      }
      // A hand on the chain makes it cough sooner, but never so soon that there were less than `after` of light.
      if (gen === 'off' && now.yard && now.quiet && (past(since, rule.gen.after) || (now.chain && past(since, rule.gen.after - rule.tell.road)))) {      // G1
        gen = 'dies';
        say('gen');
        tell('gen', rule.tell.road, { n: genTide, runners: rule.gen.runners, most: rule.gen.most });
        return true;
      }
      if (now.metres >= R.until) next = darks.length;    // R7
      if (next < darks.length && now.metres >= darks[next].at && past(since, R.gap) && now.quiet && !now.sealed
        && (next < R.power || gen === 'runs')) {         // R1, R4
        const d = darks[next++];
        tell('road', rule.tell.road, { n: d.n, runners: d.runners, most: d.most });
        return true;
      }
      return false;
    }
    // G1 in the dark: whoever comes into the yard while the film has stopped, or is about to, finds the set dying or
    // dead. The dark that is on becomes the generator's; it does not end and begin again. In the tell the road's tide
    // is all there is of it; in the dark the generator's own follows when that one is over (atGenerator).
    if (kind === 'road' && gen === 'off' && now.yard) {
      gen = film === 'tell' ? 'dies' : 'dead';
      owed = film === 'dark';
      kind = 'gen';
      say('gen');
      return true;
    }
    if (film === 'tell') {
      if (kind === 'gen' && takeCan(now)) return true;
      if (!past(since, lasts)) return false;
      if (kind === 'gen') { gen = 'dead'; handOff(); }
      dark(kind, Infinity);
      return true;
    }
    if (kind === 'gen') return atGenerator(now);
    // R2. And whoever gets to where the audience sits before the dark is over has them in the light:
    // the first dark they meet is the player's own.
    if (past(since, R.least) && (now.spent || past(since, lasts) || now.metres >= rule.seats.from)) { play(); return true; }
    return false;
  }

  /** The can, from the first cough on: G2. */
  function takeCan(now) {
    if (can !== 'lies' || !now.can) return false;
    can = 'carried';
    inHand = now.can === 'you';
    idle = 0;
    if (inHand) asked = null;
    say('can', { by: now.can });
    return true;
  }

  function atGenerator(now) {
    if (takeCan(now)) return true;
    // No dark is without them. Whoever has the can by then has had their share of it.
    if (owed && (now.quiet || can !== 'lies')) {
      owed = false;
      const n = can === 'lies' ? genTide - hunting : 0;
      if (n > 0) say('tide', { tide: { n, runners: rule.gen.runners, most: rule.gen.most } });
      return true;
    }
    if (can === 'carried' && atWork(now, 'set')) return true;
    if (past(hand, rule.gen.time) || past(since, rule.gen.most)) {       // G3, G4
      const by = past(hand, rule.gen.time) ? whose : 'itself';
      can = 'in';
      gen = 'runs';
      // R4: whoever was quick to the machine has had the generator's dark in the place of one of the road's that was
      // still to come. That one comes no more: it would begin in the second in which the station is open again, on
      // those who set out along the dyke just then, and nobody would see them walk.
      next = Math.max(next, rule.road.power);
      asked = null;
      say('power', { by });
      play();
      return true;
    }
    if (!asked && past(idle, rule.gen.help) && now.mates > 0) { ask(can === 'lies' ? 'can' : 'set'); return true; }
    if (asked === 'can' && can === 'carried') { ask('set'); return true; }
    return false;
  }

  /** The tin, wherever it lies: B4, C8. */
  function takeTin(now) {
    if (tin !== 'lies') return false;
    const by = now.tin || (asked === 'tin' && past(wait, rule.change.wait) && now.mates > 0 ? 'mate' : null);
    if (!by) return false;
    tin = 'carried';
    idle = by === 'mate' ? rule.change.help : 0;         // whoever has carried it to the table goes on with it
    asked = null;
    say('tin', { by });
    return true;
  }

  function onTail(now) {
    if (takeTin(now)) return true;
    const own = tin === 'carried' && now.hand === 'you';                 // B5
    if (own || past(0, left)) {
      state = 'change';
      idle = 0;
      lateIn = rule.turn.time;
      if (own) atWork(now, 'reel');
      dark(own ? 'own' : 'ran', rule.change.total * feet(now));
      return true;
    }
    if (film === 'play' && past(rule.tell.ground, left)) { tell('tail', left, null); return true; }
    return false;
  }

  function onChange(now) {
    const C = rule.change;
    if (takeTin(now)) return true;
    if (tin === 'carried') {
      if (atWork(now, 'reel')) return true;
      if (past(hand, C.time)) {                          // C9
        tin = 'in';
        asked = null;
        state = 'leader';
        counted = 0;
        over = 0;
        shine(C.lit);
        return onLeader();
      }
      if (asked !== 'reel' && past(idle, C.help) && now.mates > 0) { ask('reel'); return true; }
    } else if (!asked && past(since, C.helpTin) && now.mates > 0) { ask('tin'); return true; }
    return false;
  }

  function onLeader() {
    const L = rule.change.leader;
    if (counted < L && past(over, counted)) {
      say('leader', { n: L - counted, by: whose });
      counted++;
      return true;
    }
    if (!past(over, L)) return false;
    state = 'last';
    round = reels.last;
    reel = -TITLE;
    ran = 0;
    say('reel', { by: whose });
    return mended();
  }

  /** Light again in the last reel: what broke, or would have, at a metre passed in the dark is behind. */
  function mended() {
    while (broken < breaks.length && metres >= breaks[broken]) broken++;
    play();
    return true;
  }

  /** Nobody is there any more to mend it: it does not break again. (To a squad of one it breaks and catches by itself.) */
  function leave() {
    gone = true;
    if (!solo) broken = breaks.length;
    say('keeper');
  }

  function onLast(now) {
    const D = rule.last;
    // D14: whoever minds the machine leaves it when the player has gone on, and not before they have mended what
    // breaks on the way there; behind the last place where it breaks there is nothing to wait for.
    if (!gone && film === 'play' && now.metres >= D.keeper && (spliced || broken >= breaks.length)) { leave(); return true; }
    if (film === 'dark') {
      if (!past(since, D.dark)) return false;
      spliced = true;
      say('splice');
      return mended();
    }
    if (now.door || past(ran, D.most)) {                 // D11, E16
      if (!gone) leave();
      state = 'white';
      turnTo('white', null);
      say('over');
      return true;
    }
    if (film === 'tell') {
      if (!past(since, lasts)) return false;
      dark('break', D.total * feet(now));
      return true;
    }
    if (broken < breaks.length && past(since, D.least - rule.tell.ground) && (now.metres >= breaks[broken] || past(since, D.clock))) {   // D12
      broken++;
      tell('break', rule.tell.ground, null);
      return true;
    }
    return false;
  }

  function onWhite() {
    if (!past(since, rule.over.silence)) return false;
    state = 'over';
    over = 0;
    counted = 0;
    budget = Infinity;
    freeIn = rule.turn.time;
    moreIn = rule.turn.time;
    say('turn');
    return true;
  }

  function onOver() {
    if (counted >= DOOR.length || !past(over, rule.over.door[counted])) return false;                    // E18
    say('door', { share: DOOR[counted++] });
    return true;
  }

  // ---- who sets out, and who comes: true when somebody did ---------------------------------------------

  function setOut(now) {
    if (!free() || freeIn > EPS) return false;
    const F = state === 'over' ? rule.over : rule.free;                  // L8, C6, D12, E17
    freeIn = beat(F.every);
    if (budget < 1 || ready < 1 || hunting >= F.per * feet(now)) return true;
    budget -= 1;
    ready -= 1;
    hunting += 1;
    say('free');
    return true;
  }

  function comeLate() {
    const L = rule.late;                                                 // C6, D13
    const reel = ((state === 'change' || state === 'leader') && tin !== 'lies') || (state === 'last' && film !== 'dark');
    if (!reel || lateIn > EPS) return false;
    const n = Math.min(solo ? 1 : L.pair, (solo ? L.solo : L.n) - late, L.room - alive);
    if (n < 1) return false;
    late += n;
    alive += n;
    lateIn = beat(L.every);
    say('late', { types: types(n, L.runners) });
    return true;
  }

  function comeMore(now) {
    if (state !== 'over' || moreIn > EPS) return false;                  // E17
    const O = rule.over;
    const k = clamp(now.feet, 1, O.n.length) - 1;
    const n = Math.min(O.n[k], O.total[k] - more, rule.seats.alive - alive);
    moreIn = beat(O.pulse);
    if (n < 1) return true;
    more += n;
    alive += n;
    say('more', { types: types(n, O.runners), sides: Array.from({ length: n }, () => (rand() < O.behind ? 'behind' : 'entry')) });
    return true;
  }

  const ON = { road: onRoad, tail: onTail, change: onChange, leader: onLeader, last: onLast, white: onWhite, over: onOver };

  /** Seconds to the next moment at which something may happen by itself. */
  function ahead(now) {
    let soon = Infinity;
    const at = (seconds) => { if (seconds > EPS && seconds < soon) soon = seconds; };
    const D = rule.last;
    if (film === 'tell') at(lasts - since);
    if (state === 'road') {
      if (film === 'play') { at(rule.gen.after - rule.tell.road - since); at(rule.gen.after - since); at(rule.road.gap - since); }
      if (film === 'dark' && kind === 'gen') { at(rule.gen.most - since); at(rule.gen.help - idle); at(rule.gen.time - hand); }
      if (film === 'dark' && kind !== 'gen') { at(rule.road.least - since); at(lasts - since); }
    } else if (state === 'tail') { at(left); at(left - rule.tell.ground); } else if (state === 'change') {
      const C = rule.change;
      at(C.helpTin - since); at(C.help - idle); at(C.time - hand);
      if (asked) at(C.wait - wait);
    } else if (state === 'leader') at(counted - over);
    else if (state === 'last') { at(D.most - ran); at(film === 'dark' ? D.dark - since : D.least - rule.tell.ground - since); at(D.clock - since); } else if (state === 'white') at(rule.over.silence - since);
    else if (counted < DOOR.length) at(rule.over.door[counted] - over);
    if (free()) at(freeIn);
    if (state === 'over') at(moreIn);
    at(lateIn);
    return soon;
  }

  /** So many seconds go by in which nothing happens. */
  function pass(dt, now) {
    t += dt;
    since += dt;
    if (state === 'tail') left -= dt;
    const wanted = state === 'change' ? tin === 'carried' : film === 'dark' && kind === 'gen';
    if (wanted) {
      if (working(now) && (state === 'change' || can === 'carried')) hand += dt;
      else if (state === 'change' || !inHand) idle += dt;          // (while the player has the can nobody else can fill the set)
    }
    if (asked) wait += dt;
    if (state === 'leader' || state === 'over') over += dt;
    if (state === 'last') ran += dt;
    if (free()) freeIn -= dt;
    if (lateIn > 0) lateIn = Math.max(0, lateIn - dt);
    if (state === 'over') moreIn -= dt;
  }

  function step(dt, now) {
    out = NOTHING;
    if (!(dt > 0)) return out;
    hunting = now.hunting;
    ready = now.ready;
    alive = now.alive;
    metres = now.metres;
    let togo = dt;
    for (;;) {
      while (ON[state](now) || setOut(now) || comeLate() || comeMore(now));
      if (togo <= EPS) return out;
      const go = Math.min(togo, ahead(now));
      pass(go, now);
      togo -= go;
    }
  }

  /** The one number everything asks: how much light the film gives now, 0 to 1. */
  function light() {
    if (film === 'tell') return tellLight(since / lasts);
    return lerp(glowFrom, glowTo, clamp01((t - glowAt) / rule.fade));
  }

  /** Everything as plain values, for the HUD, the bots and the tests. */
  function snapshot() {
    return {
      state, film, kind, plays: film === 'play' || film === 'tell', light: light(), clock: t, since,
      // (`white`: what was left of it when it ended.)
      left: state === 'tail' ? Math.max(0, left) : state === 'last' || state === 'white' ? Math.max(0, rule.last.most - ran) : null,
      of: state === 'tail' ? rule.tail.left : state === 'last' || state === 'white' ? rule.last.most : null,
      gen, can, tin, yard, hand: clamp01(hand / (state === 'road' ? rule.gen.time : rule.change.time)),
      number: state === 'leader' ? rule.change.leader - counted + 1 : null, asked, seated, keeping: state === 'leader' || (state === 'last' && !gone),
      door: state === 'over' && counted > 0 ? DOOR[counted - 1] : null, budget: free() ? budget : 0, late, more, next, broken,
      // What is on the sheet is counted from these (onSheet of src/campaign/filmscenes.js): `from`, s of the round `round`.
      programme, round, from: reel,
    };
  }

  return {
    step, snapshot,
    get state() { return state; },
    get film() { return film; },
    /** Whether they watch: it plays, though it may be about to stop. */
    get plays() { return film === 'play' || film === 'tell'; },
    get light() { return light(); },
    get darks() { return darks.map((d) => ({ ...d })); },
    get breaks() { return breaks.slice(); },
    get yard() { return yard; },
  };
}
