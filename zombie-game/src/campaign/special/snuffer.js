// The Lamp-Snuffer (design 5.2, owner's decisions K-5 and K-9): it runs from lamp to lamp of one zone
// with its hook and puts them out, and hurts nobody. What this file gives and what it is given is
// written in src/campaign/specials.js; its tools in src/minds.js; its numbers are
// CONFIG.campaign.specials.snuffer and CONFIG.campaign.zombies.snuffer. The fuse boxes of the level
// are this file's too: they are of no use to anybody while every lamp burns.
//
// Its plan: {zone, lamps, out, done}: one of the level's `snuff` zones, the lamps of it in the order it
// goes to them (indices of the level's lamps), the lamps that are out now, and whether it is over with
// (it was killed, or it has run home). It is made when the player is within `within` metres of its
// zone's first lamp, on a hidden place ahead from which a way leads to its lamps; when the player
// is past the last lamp before there was one, it does not come.
//
// A hold may ask for one in a zone of its own (call() below; the bus's: src/campaign/bus.js), whatever
// became of the one on the way. It goes for all the lamps of that zone, not for `lamps` of them: when
// nobody stops it, what the hold is about is the last lit thing there. Where the zone has entries of
// its own it comes by one of them, as everybody does in that hold, and by nothing else: with no
// survivor's eye on the place, director.spawn.entryClear metres from all of them, and a way from there to the
// lamps. While none is like that it waits, and when the hold wants it no more (callOff()) before
// one was, it does not come.
//
// What it does. It runs to a lamp and works at it with the hook for `strike` seconds. That lamp stutters
// meanwhile (stutter() below), and is out when the hook comes down. After `lamps` lamps, or when no
// lamp of its zone burns, it runs to the entry yard that is farthest from everybody and is gone when
// nobody sees it. It hunts nobody and strikes nobody; whoever stands in its way is run round, and a
// lamp it cannot get at in LATE seconds is left. Killed at a lamp, it leaves that lamp burning.
//
// What the player sees of it is made of what is there already: the lamp's glass, its halo and the
// pool's light on it (world.setLamp, setLampFlicker), and the figure. A lamp under the hook cannot be
// taken for the dips before a tide (src/campaign/omens.js): those are smooth, and every lamp around
// makes them at once; this is one lamp, in hard jumps, with somebody under it.
//
// The dark. With `dark` lamps of a zone out, hidden places in it may be used from
// director.spawn.darkBandMin metres (dark() below, read by src/campaign/road.js). It is over when
// fewer are out. In a hold whose infected come by fixed entries the rule is the same for those: no new
// place is opened, and each of them may be used by somebody who stands that near to it unseen.
//
// Beyond the room the squad shuts itself in (shut() below) nothing of a street's dark is left: its lamps
// burn, its box is wanted by nobody, and nothing of it is stored.
//
// The fuse box of a zone can be worked while a lamp of its zone is out: rules.fuseTime seconds, by
// standing still beside it or with USE (src/campaign/use.js). Then the lamps come on again one after
// another, `relight` seconds apart, the nearest to the box first. Each box has a small lamp of its own
// that burns; while there is something for it to do it blinks, once a second, so that it is found in
// the dark. row().box says where it is while it is wanted: the radar's mark and the companions'
// line are made from it.
//
// A chapter's world is kept between runs. So every start puts on again what an earlier run of this
// page left dark, and then puts out what its plan says; and leaving puts everything on.
import { CONFIG } from '../../config.js';

const THERE = 0.3;           // metres from the place before a lamp (its `stand`) at which it is there
const CLOSE = 1.2;           // metres from it within which it walks straight at it, at SLOW
const SLOW = 3;              // metres a second there
const LATE = 4;              // seconds without getting nearer after which it lets a lamp be
const GAIN = 0.25;           // metres nearer that count as getting on
const ROUND = { ahead: 3, wide: 0.95, beside: 1.3 };   // it goes round whoever stands within `ahead` metres on its way and less than `wide` to a side of it, at `beside` metres
const PUSHED = 0.6;          // metres beyond its reach at which it has lost the lamp it was at
const BLINK = { every: 1, on: 0.55, strength: 1.6 };   // the small lamp of a box that is wanted: seconds from one flash to the next, seconds it burns, how bright (1: as it burns else)

/**
 * How bright a lamp burns `t` seconds into a strike of `seconds`: steps of light with hard edges,
 * [share of the strike, level], and out at the end. Four times dark in a strike of 1.5 s: under
 * three a second.
 */
const STUTTER = [[0, 1], [0.1, 0.2], [0.2, 0.9], [0.36, 0.1], [0.46, 0.65], [0.62, 0.12], [0.68, 0.45], [0.8, 1], [0.92, 0.25]];
export function stutter(t, seconds) {
  if (!(seconds > 0) || t >= seconds) return 0;
  let level = 1;
  for (const [share, value] of STUTTER) if (t >= share * seconds) level = value;
  return level;
}

/** The same for one that comes on again, by the seconds since its switch: it catches at the second try. */
const KINDLE = [[0, 0.45], [0.09, 0.1], [0.2, 0.6], [0.32, 0.8], [0.45, 1]];
const KINDLED = 0.45;
export function kindle(t) {
  let level = 0;
  for (const [at, value] of KINDLE) if (t >= at) level = value;
  return level;
}

/** The lamps of a zone that burn when a chapter begins. */
const lampsOf = (level, zone) => level.lamps.map((l, i) => (l.zone === zone && !l.dead ? i : -1)).filter((i) => i >= 0);

export function createSnuffer(ctx, host, desk) {
  const N = CONFIG.campaign.specials.snuffer;
  const R = CONFIG.campaign.rules;
  const offered = new WeakSet();  // the levels whose fuse boxes the part `use` knows
  const heading = { x: 0, z: 0 };
  const beside = { x: 0, z: 0 };
  let plan = null;               // null while no run with the three is on
  let first = 0;                 // metres of the way to the first and to the last lamp of its zone
  let last = 0;
  let called = false;            // a hold has asked for it: it does not wait for the player to come near
  let later = null;              // the zone a hold has asked for while one was alive: taken when that one is gone
  let world = null;              // the world whose lamps `mine` are
  const mine = new Set();        // the lamps that were put out here and not put on again
  let struck = -1;               // the lamp under the hook, or -1
  const coming = [];             // lamps that are coming on: {lamp, t}
  const relit = [];              // the boxes that were worked: {zone, lamps still to come on, wait}
  let blink = 0;
  let worked = null;             // the box somebody is at now
  const shown = new Map();       // a box's id -> how bright its small lamp was painted last

  const before = (i) => desk.level.lamps[i].stand;
  const zoneOf = (i) => desk.level.lamps[i].zone;
  const outIn = (zone) => { let n = 0; for (const i of plan.out) if (zoneOf(i) === zone) n++; return n; };
  const relighting = (zone) => relit.some((r) => r.zone === zone);

  // ---- the lamps -----------------------------------------------------------------------------------

  function putOut(i) {
    world.setLamp(i, false);
    world.setLampFlicker(i, 1);
    mine.add(i);
    if (!plan.out.includes(i)) plan.out.push(i);
  }

  function putOn(i) {
    world.setLamp(i, true);
    mine.delete(i);
    const at = plan ? plan.out.indexOf(i) : -1;
    if (at >= 0) plan.out.splice(at, 1);
  }

  /** The hook is off the lamp it was at: that one burns as before, if it burns. */
  function letGo() {
    if (struck >= 0 && world) world.setLampFlicker(struck, 1);
    struck = -1;
  }

  /** Every lamp this file ever put out burns, and none of them flickers. */
  function restore() {
    letGo();
    if (world) {
      for (const one of coming) world.setLampFlicker(one.lamp, 1);
      for (const i of [...mine]) world.setLamp(i, true);
    }
    mine.clear();
    coming.length = 0;
    relit.length = 0;
    worked = null;
  }

  // ---- the fuse boxes --------------------------------------------------------------------------------

  function signal(id, strength) {
    if (shown.get(id) === strength) return;
    shown.set(id, strength);
    world.setSignal(id, strength);
  }

  /** A box is worked: the lamps of its zone come on again, the nearest to it first. */
  function relight(f) {
    const lamps = plan.out.filter((i) => zoneOf(i) === f.zone);
    const far = (i) => Math.hypot(desk.level.lamps[i].x - f.x, desk.level.lamps[i].z - f.z);
    lamps.sort((a, b) => far(a) - far(b));
    relit.push({ zone: f.zone, lamps, wait: 0 });
  }

  /** The boxes of this level as things to use: made known once, whatever runs are played in it. */
  function offer(level) {
    const use = host.part('use');
    if (!use || offered.has(level)) return;
    offered.add(level);
    for (const f of level.fuses) {
      use.offer({
        id: f.id, kind: 'fuse', x: f.x, z: f.z, time: R.fuseTime, still: true, verb: 'campaign.use.fuse',
        on: () => plan !== null && desk.level === level && outIn(f.zone) > 0 && !relighting(f.zone),
        work: (progress) => { worked = progress > 0 ? f.id : null; },
        done: () => { worked = null; relight(f); },
      }, host.chapter);
    }
  }

  /** The box that is wanted, the nearest to the player where two zones are dark, or null (to whoever sits in the bus none is). */
  function wanted() {
    const you = desk.survivors[0];
    const bus = host.part('bus');
    if (bus && bus.safe) return null;
    let best = null;
    let bestD = Infinity;
    for (const f of desk.level.fuses) {
      const out = outIn(f.zone);
      if (out === 0 || relighting(f.zone)) continue;
      const d = Math.hypot(f.x - you.x, f.z - you.z);
      if (d < bestD) { bestD = d; best = { id: f.id, x: f.x, z: f.z, zone: f.zone, out }; }
    }
    return best;
  }

  // ---- its way ---------------------------------------------------------------------------------------

  /** Is this open ground that a way leads to from its goal? */
  const open = (field, x, z) => field.isWalkable(x, z) && Number.isFinite(field.distanceTo(x, z));

  /** Somebody stands in its way: the place beside them that it makes for (`beside`), or null. */
  function round(z, field) {
    const own = z.mind.own;
    if (!field.sampleDir(z.pos.x, z.pos.z, heading) || (heading.x === 0 && heading.z === 0)) return null;
    let who = -1;
    let least = ROUND.ahead;
    let side = 1;
    const list = desk.survivors;
    for (let i = 0; i < list.length; i++) {
      const s = list[i];
      if (s.alive === false) continue;
      const dx = s.x - z.pos.x;
      const dz = s.z - z.pos.z;
      const ahead = dx * heading.x + dz * heading.z;
      const aside = dz * heading.x - dx * heading.z;
      if (ahead <= 0 || ahead >= least || Math.abs(aside) >= ROUND.wide) continue;
      least = ahead;
      who = i;
      side = aside > 0 ? -1 : 1;
    }
    if (who < 0) { own.round = -1; return null; }
    // The side it has begun to pass somebody on is the side it passes them on.
    if (own.round === who) side = own.side;
    for (let k = 0; k < 2; k++, side = -side) {
      beside.x = list[who].x - heading.z * side * ROUND.beside;
      beside.z = list[who].z + heading.x * side * ROUND.beside;
      if (!open(field, beside.x, beside.z)) continue;
      own.round = who;
      own.side = side;
      return beside;
    }
    return null;
  }

  /** A step toward a place, round whoever stands in the way. The metres that are left; own.late counts the seconds it has not got on. */
  function go(z, dt, tools, to) {
    const own = z.mind.own;
    const field = desk.way('snuffer').to(to.x, to.z);
    const by = round(z, field);
    let left;
    if (by) {
      tools.toward(z, by.x, by.z, z.def.speed);
      left = field.distanceTo(z.pos.x, z.pos.z);
    } else if (Math.hypot(to.x - z.pos.x, to.z - z.pos.z) > CLOSE) left = tools.along(z, field, z.def.speed);
    else left = tools.toward(z, to.x, to.z, SLOW);
    if (left < own.least - GAIN) { own.least = left; own.late = 0; } else own.late += dt;
    return left;
  }

  const somebodyAt = (x, z) => desk.survivors.some((s) => s.alive !== false && Math.hypot(s.x - x, s.z - z) < 1);

  /** How many lamps it puts out before it goes home: all of the zone of a hold that asked for it. */
  const most = () => (called ? plan.lamps.length : N.lamps);

  /**
   * Where one that was called comes from: an entry of the zone's own, any that lies right now, or null.
   * Undefined where the zone has none.
   */
  function byEntry() {
    const own = (x, z) => desk.zoneAt(x, z) === plan.zone;
    if (!desk.level.spots.entry.some((e) => own(e.x, e.z))) return undefined;
    const at = desk.entry('snuffer', null);
    return at && own(at.x, at.z) ? at : null;
  }

  /** The next lamp of its plan that burns and that it has not been to; without one, or with all it may put out, home. */
  function next(z) {
    const own = z.mind.own;
    own.least = Infinity;
    own.late = 0;
    const lamp = own.turn < most() ? plan.lamps.find((i) => !own.been.includes(i) && !plan.out.includes(i)) : undefined;
    own.phase = lamp === undefined ? 'home' : 'run';
    if (lamp !== undefined) own.lamp = lamp;
  }

  /**
   * The entry yard with the longest way from every survivor, of those a way leads to from where it
   * stands (one behind a shut gate is no way out). With no such yard: the place it stands on.
   */
  function home(z) {
    const ways = desk.way('snuffer').to(z.pos.x, z.pos.z);
    let best = { x: z.pos.x, z: z.pos.z };
    let bestD = -1;
    for (const e of desk.level.spots.entry) {
      if (!Number.isFinite(ways.distanceTo(e.x, e.z))) continue;
      // (Farther than the survivors' fields reach, CONFIG.campaign.fields.reach, is far enough.)
      const d = desk.near(e.x, e.z);
      const far = Number.isFinite(d) ? d : 1e6;
      if (far > bestD) { bestD = far; best = e; }
    }
    return best;
  }

  /** Where its zone lies on the way: read once for a plan. */
  function measure() {
    const at = plan.lamps.map((i) => { const s = before(i); return desk.fields.metresAt(s.x, s.z); }).filter((m) => m !== null);
    first = at.length ? Math.min(...at) : Infinity;
    last = at.length ? Math.max(...at) : -Infinity;
  }

  function shuffled(lamps, rand) {
    for (let i = lamps.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [lamps[i], lamps[j]] = [lamps[j], lamps[i]];
    }
    return lamps;
  }

  return {
    id: 'snuffer',
    event: 'lamp',

    plan(rand, level) {
      const zone = level.snuff[Math.floor(rand() * level.snuff.length)];
      return { zone: zone ? zone.zone : null, lamps: zone ? shuffled(zone.lamps.slice(), rand) : [], out: [], done: false };
    },
    fits: (p, level) => level.snuff.some((s) => s.zone === p.zone && s.lamps.length === p.lamps.length && p.lamps.every((i) => s.lamps.includes(i)) && p.out.every((i) => s.lamps.includes(i))),
    enter(p) {
      restore();                 // what an earlier run in this world left dark
      plan = p;
      world = desk.world;
      called = false;
      later = null;
      blink = 0;
      measure();
      offer(desk.level);
      for (const i of plan.out) putOut(i);
      // Every fuse box has a small lamp of its own that burns while there is somebody to need one.
      shown.clear();
      for (const f of desk.level.fuses) signal(f.id, 1);
    },
    /** The lamps that were about to come on again burn, all at once. */
    end() {
      for (const r of relit) for (const i of r.lamps) putOn(i);
      relit.length = 0;
      for (const one of coming) world.setLampFlicker(one.lamp, 1);
      coming.length = 0;
    },
    leave() {
      restore();
      for (const f of desk.level.fuses) world.setSignal(f.id, false);
      shown.clear();
      plan = null;
    },
    /** The chapter goes for good, with its lamps and its fuse boxes (which the part `use` forgets with it). */
    drop() { world = null; },
    store: () => ({ zone: plan.zone, lamps: plan.lamps.slice(), out: plan.out.slice(), done: plan.done }),
    row() {
      const z = desk.alive('snuffer');
      return { zone: plan.zone, lamps: plan.lamps.slice(), out: plan.out.slice(), done: plan.done, lamp: z ? z.mind.own.lamp : null, box: wanted() };
    },

    /** The squad has shut itself in a room and goes on from there: no lamp behind it is out any more, and no plan is left. */
    shut() {
      restore();
      plan.out.length = 0;
      plan.done = true;
      called = false;
      later = null;
    },

    /** The hold wants none any more. One that is there already goes about its business. */
    callOff() {
      later = null;
      if (called && !desk.alive('snuffer')) plan.done = true;
    },

    /**
     * A hold wants one in a zone of its own: from now on that is its plan, or from when the living
     * one is gone. The lamps that are out elsewhere stay out, and their box works them. False where
     * there is no lamp to put out.
     */
    call(zone) {
      const lamps = lampsOf(desk.level, zone);
      if (lamps.length === 0) return false;
      later = desk.alive('snuffer') ? zone : null;
      if (later) return true;
      plan.zone = zone;
      plan.lamps = shuffled(lamps, () => desk.random('snuffer'));
      plan.done = false;
      called = true;
      measure();
      return true;
    },

    dark: (x, z) => plan !== null && plan.out.length >= N.dark && outIn(desk.zoneAt(x, z)) >= N.dark,

    due(facts) {
      if (plan.done || facts.resting || !plan.lamps.some((i) => !plan.out.includes(i))) return null;
      if (!called && (facts.metres < first - N.within || facts.metres > last)) return null;
      const way = called ? byEntry() : undefined;
      const at = way !== undefined ? way : desk.hidden('snuffer', 'ahead', N.band) || (called && desk.hidden('snuffer', 'behind', N.band)) || desk.entry('snuffer', 'ahead');
      // It must be able to run there: a zone behind a shut gate has to wait until the gate moves.
      const to = before(plan.lamps.find((i) => !plan.out.includes(i)));
      return at && Number.isFinite(desk.way('snuffer').to(to.x, to.z).distanceTo(at.x, at.z)) ? at : null;
    },

    made(z) {
      const own = z.mind.own;
      own.been = [];             // the lamps it has been to
      own.turn = plan.lamps.filter((i) => plan.out.includes(i)).length;   // the lamps it has put out: in a new try, those that were out when it began
      own.lamp = plan.lamps.length ? plan.lamps[0] : null;
      own.home = null;
      own.round = -1;            // whom it is running round
      own.side = 1;
      own.t = 0;
      next(z);
    },

    think(z, dt, tools) {
      const own = z.mind.own;
      if (own.phase === 'home') {
        if (own.home === null) own.home = home(z);
        const left = go(z, dt, tools, own.home);
        if (!(left > 1) || left === Infinity || own.late > LATE || desk.near(z.pos.x, z.pos.z) > N.band[1]) {
          if (!desk.seen(z.pos.x, z.pos.z)) tools.leave(z);
        }
        return;
      }
      const post = desk.level.lamps[own.lamp];
      const off = Math.hypot(post.x - z.pos.x, post.z - z.pos.z);
      if (own.phase === 'run') {
        const to = before(own.lamp);
        const left = go(z, dt, tools, to);
        // Somebody who stands on the place before the lamp is in nobody's way: the hook is long.
        if (left <= THERE || (off <= N.reach + PUSHED && left <= CLOSE && somebodyAt(to.x, to.z))) {
          own.phase = 'strike';
          own.t = 0;
          struck = own.lamp;
          tools.act(z, 'hook', N.strike);
          desk.say('snuffer', 'strike', { zone: zoneOf(own.lamp), lamp: own.lamp });
        } else if (own.late > LATE) { own.been.push(own.lamp); next(z); }
        return;
      }
      tools.face(z, post.x, post.z);
      own.t += dt;
      if (tools.landed(z)) {
        struck = -1;
        putOut(own.lamp);
        own.been.push(own.lamp);
        own.turn += 1;
        desk.say('snuffer', 'out', { zone: zoneOf(own.lamp), lamp: own.lamp });
        next(z);
      } else if (off > N.reach + PUSHED * 2) {
        tools.rest(z);           // pushed away from it: it comes back and begins again
        letGo();
        next(z);
      } else world.setLampFlicker(own.lamp, stutter(own.t, N.strike));
    },

    /** The lamps that come on again and the small lamps of the boxes: they need nobody who lives. */
    step(dt) {
      for (let k = relit.length - 1; k >= 0; k--) {
        const r = relit[k];
        r.wait -= dt;
        if (r.wait > 1e-9) continue;
        r.wait += N.relight;
        const lamp = r.lamps.shift();
        if (lamp !== undefined) {
          putOn(lamp);
          coming.push({ lamp, t: 0 });
          world.setLampFlicker(lamp, kindle(0));
          const at = desk.level.lamps[lamp];
          desk.say('snuffer', 'lit', { x: at.x, z: at.z, zone: r.zone, lamp, by: 'you' });
        }
        if (r.lamps.length === 0) relit.splice(k, 1);
      }
      for (let k = coming.length - 1; k >= 0; k--) {
        const one = coming[k];
        one.t += dt;
        if (one.lamp !== struck) world.setLampFlicker(one.lamp, kindle(one.t));
        if (one.t >= KINDLED || one.lamp === struck) coming.splice(k, 1);
      }
      blink = (blink + dt) % BLINK.every;
      for (const f of desk.level.fuses) {
        const calls = f.id !== worked && outIn(f.zone) > 0 && !relighting(f.zone);
        signal(f.id, !calls ? 1 : blink < BLINK.on ? BLINK.strength : 0);
      }
    },

    gone(z, how, asked) {
      letGo();
      if (how !== 'behind' && !asked) plan.done = true;
      if (later) this.call(later);
    },
  };
}
