// USE and the stand-still ring (design 6.3), and the part of a campaign run that works them
// (src/campaign/index.js).
//
// A thing in reach is worked for its time in one of two ways. The explicit one is the use control,
// held (E on a keyboard, a button on touch). The other needs no control at all: the player stands
// still beside the thing, and a ring fills. That second way is rule 7 of the design ("rescue needs
// no button"): on a phone both thumbs stay on the sticks. A thing that cannot be undone (the
// gate's control box) is not started by standing still.
//
// The rule, with the numbers of CONFIG.campaign.rules:
//
//   in reach        within useRange (1.6 m) of the thing. Looking at it is not needed
//   which thing     when several are in reach, the order of the design's table (USE_ORDER), then
//                   the nearest
//   by the control  the ring fills while the use control is held
//   by standing     the ring begins when the ground speed has been under still.speed (0.5 m/s) for
//                   still.delay (0.4 s), and fills until the player has moved still.leave (1.0 m)
//                   from where they stood when it began. Aiming and firing are not asked about.
//                   A thing says in every step whether standing works it (`still`): the first
//                   shutter's chain does not while a thing of its room lies untaken
//                   (src/campaign/doors.js), so that nobody raises it by reading the screen
//   one ring        the two ways fill the same ring: letting go of the control while standing
//                   still, or pressing it during a ring begun by standing, empties nothing
//   broken          a ring that nothing fills in a step is empty again; so is every ring after a
//                   pause (resetRing)
//
// The decision is stepRing(), a pure function over plain records, with its table of cases in
// test/campaign-doors.test.js. The part below feeds it the things the other parts offer (the
// shutters' chains, the gate's control box) and tells them when their time is up.
//
// What leaves this part for the HUD and the sound (src/events.js): 'campaign:use' when the thing
// in reach changes (the prompt and its verb), 'campaign:ring' when a ring begins, breaks or is
// full; and snapshot(), which campaign.snapshot() carries as `use`, with the ring's progress.
import { CONFIG } from '../config.js';

/** The kinds of thing, in the order of the design's table: the first in reach is the one worked. */
export const USE_ORDER = ['kick', 'lift', 'fuse', 'chain', 'event'];

/** Seconds of slack on a thing's time, so that 180 steps of a sixtieth are three seconds. */
const TIME_SLACK = 1e-9;

/** A ring with nothing in it: {id, by, seconds, stillFor, x, z}. */
export function createRing() {
  return { id: null, by: null, seconds: 0, stillFor: 0, x: 0, z: 0 };
}

/** Empty the ring, and the count of how long the player has stood still (a pause, a new run). */
export function resetRing(ring) {
  ring.id = null;
  ring.by = null;
  ring.seconds = 0;
  ring.stillFor = 0;
  return ring;
}

/**
 * The thing in reach of a body at (x, z): of those within `rules.useRange`, the first by
 * USE_ORDER, then the nearest, then the earlier in the list. Null when none is.
 * @param {{useRange: number}} rules
 * @param {Array<{id: string, kind: string, x: number, z: number}>} things
 */
export function inReach(rules, things, x, z) {
  let best = null;
  let bestRank = Infinity;
  let bestD = Infinity;
  for (const thing of things) {
    const d = Math.hypot(thing.x - x, thing.z - z);
    if (d > rules.useRange) continue;
    let rank = USE_ORDER.indexOf(thing.kind);
    if (rank < 0) rank = USE_ORDER.length;
    if (rank < bestRank || (rank === bestRank && d < bestD)) { best = thing; bestRank = rank; bestD = d; }
  }
  return best;
}

/**
 * One step of the ring.
 *
 * @param {object} rules   CONFIG.campaign.rules: useRange and still {speed, delay, leave} are read
 * @param {object} ring    a ring of createRing(); it is written
 * @param {Array<{id: string, kind: string, x: number, z: number, time: number, still: boolean,
 *                blocked?: string|null}>} things
 *   what can be worked now. time: seconds it takes. still: standing beside it works it.
 *   blocked: a reason why it cannot be worked now (it is in reach, and the ring stays empty)
 * @param {{x: number, z: number, speed: number, use: boolean}} me  the player: place, ground
 *   speed in metres a second, and whether the use control is held
 * @param {number} dt
 * @returns {{thing: object|null, by: null|'use'|'still', progress: number, done: object|null}}
 *   thing: what is in reach (null: nothing). by: what fills the ring in this step. progress: 0
 *   to 1. done: the thing whose time is up in this step, once; the ring is empty again after it.
 *   The object is reused by the next call.
 */
export function stepRing(rules, ring, things, me, dt) {
  const S = rules.still;
  out.thing = null;
  out.by = null;
  out.progress = 0;
  out.done = null;
  if (!(dt > 0)) dt = 0;
  // How long the body has stood still counts everywhere, so that somebody who was standing when
  // a thing came into reach need not stand a second time.
  ring.stillFor = me.speed < S.speed ? ring.stillFor + dt : 0;

  const thing = inReach(rules, things, me.x, me.z);
  out.thing = thing;
  const id = thing ? thing.id : null;
  if (id !== ring.id) { ring.id = id; ring.by = null; ring.seconds = 0; }
  if (!thing || thing.blocked) { ring.by = null; ring.seconds = 0; return out; }

  let by = null;
  if (me.use) {
    by = 'use';
  } else if (thing.still) {
    if (ring.by === 'still') {
      // Begun: it goes on until the body has left the place where it began.
      if (Math.hypot(me.x - ring.x, me.z - ring.z) < S.leave) by = 'still';
      else ring.stillFor = 0;
    } else if (ring.stillFor >= S.delay) {
      by = 'still';
      ring.x = me.x;
      ring.z = me.z;
    }
  }
  if (!by) { ring.by = null; ring.seconds = 0; return out; }
  ring.by = by;
  ring.seconds += dt;
  out.by = by;
  if (ring.seconds >= thing.time - TIME_SLACK) {
    out.progress = 1;
    out.done = thing;
    ring.by = null;
    ring.seconds = 0;
    return out;
  }
  out.progress = thing.time > 0 ? ring.seconds / thing.time : 1;
  return out;
}
const out = { thing: null, by: null, progress: 0, done: null };

/**
 * The part: what is in reach of the player, and the ring.
 *
 * @param {object} ctx   the shared context (events, player, input)
 * @param {object} host  the frame of the run (src/campaign/index.js)
 * @returns the part {name: 'use', enter, leave, step, snapshot} and, for the other parts:
 *   offer(thing)   make a thing known, once, at any time before the run that needs it. A thing is
 *     {id, kind (one of USE_ORDER), x, z, time, still, verb, on(), blocked?(), work?(progress, by), done()}:
 *       still     standing beside it works it; read in every step, so a thing may answer with a getter
 *       verb      the key of the words on the prompt ('campaign.use.…', src/lang/campaign.js)
 *       on()      true while the thing can be in reach at all (a chain of a door that is still to
 *                 be worked); asked every step of a run
 *       blocked() null, or the key of the reason it cannot be worked now; asked while in reach
 *       work(progress, by)   called every step with the ring's progress on this thing, 0 when the
 *                 ring is empty or has broken: a shutter is seen to move by it
 *       done()    its time is up: do it. Called once for every full ring
 *   Snapshot `use`: {id, kind, verb, time, still, blocked, refused, by, progress, speed}
 *   (blocked: the key of the string that says why the thing refuses, refused: its short name, as
 *   'outside' or 'doorway' at the last shutter and 'gear' at the first while the room's gun lies
 *   untaken; both null when it does not refuse): the thing in reach (id null when none) and how
 *   the ring stands.
 */
export function createUse(ctx, host) {
  const rules = CONFIG.campaign.rules;
  const events = ctx.events;
  const player = ctx.player;
  const offered = [];             // every thing that was offered, in the order of the offers
  const now = [];                 // the plain records of those that are on in this step
  const records = new Map();      // thing -> its plain record, kept so that a step allocates nothing
  const ring = createRing();
  const me = { x: 0, z: 0, speed: 0, use: false };
  const shown = { id: null, blocked: null, still: false };      // what the last 'campaign:use' said
  const state = { id: null, kind: null, verb: null, time: 0, still: false, blocked: null, refused: null, by: null, progress: 0, speed: 0 };
  /** The short name of a refusal: the last word of its key ('campaign.use.outside' is 'outside'), or null. */
  const refusal = (key) => (typeof key === 'string' && key ? key.slice(key.lastIndexOf('.') + 1) : null);
  let working = null;             // the thing whose ring is filling
  let lastX = 0;
  let lastZ = 0;

  function offer(thing) {
    if (!thing || !thing.id || typeof thing.done !== 'function') throw new Error('use: a thing needs an id and done()');
    if (!USE_ORDER.includes(thing.kind)) throw new Error(`use: "${thing.id}" has the kind "${thing.kind}"; it must be one of ${USE_ORDER.join(', ')}`);
    offered.push(thing);
    records.set(thing, { id: thing.id, kind: thing.kind, x: thing.x, z: thing.z, time: thing.time, still: !!thing.still, blocked: null, thing });
    return thing;
  }

  /** The ring on `working` is empty again: tell the thing and whoever draws or sounds it. */
  function stop(why) {
    if (!working) return;
    if (working.work) working.work(0, null);
    events.emit('campaign:ring', { id: working.id, kind: working.kind, by: state.by, state: why, progress: state.progress });
    working = null;
  }

  /** What is in reach, for the prompt: said when it changes, and kept for the snapshot. */
  function show(thing, blocked) {
    const still = thing ? !!thing.still : false;
    if ((thing ? thing.id : null) !== shown.id || blocked !== shown.blocked || still !== shown.still) {
      shown.id = thing ? thing.id : null;
      shown.blocked = blocked;
      shown.still = still;
      events.emit('campaign:use', thing
        ? { id: thing.id, kind: thing.kind, verb: thing.verb || null, time: thing.time, still: !!thing.still, blocked, refused: refusal(blocked) }
        : { id: null, kind: null, verb: null, time: 0, still: false, blocked: null, refused: null });
    }
    state.id = thing ? thing.id : null;
    state.kind = thing ? thing.kind : null;
    state.verb = thing ? thing.verb || null : null;
    state.time = thing ? thing.time : 0;
    state.still = thing ? !!thing.still : false;
    state.blocked = blocked;
    state.refused = refusal(blocked);
  }

  function clear() {
    resetRing(ring);
    working = null;
    shown.id = null;
    shown.blocked = null;
    shown.still = false;
    state.id = null; state.kind = null; state.verb = null; state.time = 0; state.still = false;
    state.blocked = null; state.refused = null; state.by = null; state.progress = 0; state.speed = 0;
  }

  function enter() {
    clear();
    lastX = player.pos.x;
    lastZ = player.pos.z;
  }

  function leave() {
    clear();
  }

  // A ring in progress starts again from zero after a pause (design 6.6): whoever comes back to
  // the game finds nothing half done by a hand that was not on the controls.
  events.on('game:pause', () => {
    if (!host.playing) return;
    stop('break');
    resetRing(ring);
    state.by = null;
    state.progress = 0;
  });

  function step(dt) {
    const x = player.pos.x;
    const z = player.pos.z;
    me.x = x;
    me.z = z;
    me.speed = dt > 0 ? Math.hypot(x - lastX, z - lastZ) / dt : 0;
    lastX = x;
    lastZ = z;
    // Somebody on the ground works nothing; neither does somebody dead.
    const able = !!player.alive && !player.downed;
    me.use = able && !!(ctx.input && ctx.input.state && ctx.input.state.use);

    now.length = 0;
    if (able) {
      for (const thing of offered) {
        if (!thing.on()) continue;
        const record = records.get(thing);
        record.x = thing.x;
        record.z = thing.z;
        record.time = thing.time;
        record.still = !!thing.still;
        record.blocked = null;
        now.push(record);
      }
    }
    // Only the thing in reach is asked why it might refuse.
    const near = inReach(rules, now, x, z);
    if (near && near.thing.blocked) near.blocked = near.thing.blocked() || null;

    const r = stepRing(rules, ring, now, me, dt);
    const thing = r.thing ? r.thing.thing : null;
    const blocked = r.thing ? r.thing.blocked : null;
    state.speed = me.speed;

    // The ring on the thing it was filling on has ended one way or another.
    const filling = r.by && !r.done ? thing : null;
    if (working && working !== filling && !(r.done && r.done.thing === working)) stop('break');

    show(thing, blocked);
    state.by = r.by;
    state.progress = r.progress;

    if (filling) {
      if (working !== filling) {
        working = filling;
        events.emit('campaign:ring', { id: filling.id, kind: filling.kind, by: r.by, state: 'begin', progress: r.progress });
      }
      if (filling.work) filling.work(r.progress, r.by);
    }
    if (r.done) {
      const done = r.done.thing;
      working = null;
      events.emit('campaign:ring', { id: done.id, kind: done.kind, by: r.by, state: 'done', progress: 1 });
      state.by = null;
      state.progress = 0;
      done.done();
      // What is done is mostly nothing to use any more: the prompt goes with it, in the same step.
      if (!done.on()) show(null, null);
    }
  }

  function snapshot() {
    return { ...state };
  }

  return { name: 'use', enter, leave, step, snapshot, offer, ring };
}
