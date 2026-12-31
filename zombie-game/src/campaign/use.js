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
//                   the nearest. While its ring runs, the one it runs for comes before a nearer one
//                   of its kind: two companions who lie side by side crawl, and push each other,
//                   and the lift must not change hands (and begin again) every time they do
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
//   somebody new    a thing may name people (`who`: at the bus's open door those who would be left
//                   behind). When it names somebody it did not name before, its ring begins again
//                   from nothing: whoever holds the control has the whole time to read the name,
//                   and nobody is left behind who fell while it ran. A name less changes nothing
//
// The decision is stepRing(), a pure function over plain records, with its table of cases in
// test/campaign-doors.test.js. The part below feeds it the things the other parts offer (the
// shutters' chains, the gate's control box) and tells them when their time is up.
//
// What leaves this part for the HUD and the sound (src/events.js): 'campaign:use' when the thing
// in reach changes (the prompt and its verb), 'campaign:ring' when a ring begins, breaks or is
// full; and snapshot(), which campaign.snapshot() carries as `use`, with the ring's progress.
import { CONFIG } from '../config.js';

/**
 * The kinds of thing, in the order of the design's table: the first in reach is the one worked.
 * 'mate' is the table's "lift": a companion on the ground (src/campaign/squadlife.js).
 */
export const USE_ORDER = ['kick', 'mate', 'fuse', 'chain', 'event'];

/** Seconds of slack on a thing's time, so that 180 steps of a sixtieth are three seconds. */
const TIME_SLACK = 1e-9;

/** A ring with nothing in it: {id, who, by, seconds, stillFor, x, z}. who: whom its thing named in the last step. */
export function createRing() {
  return { id: null, who: null, by: null, seconds: 0, stillFor: 0, x: 0, z: 0 };
}

/** Does `who` (ids, 'hui,shitou', or null) name somebody `was` did not? */
export function namesNew(was, who) {
  if (!who || who === was) return false;
  return !was || who.split(',').some((id) => !was.split(',').includes(id));
}

/** Empty the ring, and the count of how long the player has stood still (a pause, a new run). */
export function resetRing(ring) {
  ring.id = null;
  ring.who = null;
  ring.by = null;
  ring.seconds = 0;
  ring.stillFor = 0;
  return ring;
}

/**
 * The thing in reach of a body at (x, z): of those within `rules.useRange`, the first by
 * USE_ORDER, then the one whose ring runs, then the nearest, then the earlier in the list. Null
 * when none is.
 * @param {{useRange: number}} rules
 * @param {Array<{id: string, kind: string, x: number, z: number}>} things
 * @param {{id: string|null, by: string|null}} [ring]  the ring, when one may be running
 */
export function inReach(rules, things, x, z, ring) {
  const held = ring && ring.by ? ring.id : null;
  let best = null;
  let bestRank = Infinity;
  let bestD = Infinity;
  for (const thing of things) {
    let d = Math.hypot(thing.x - x, thing.z - z);
    if (d > rules.useRange) continue;
    if (held !== null && thing.id === held) d = -1;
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
 *   blocked: a reason why it cannot be worked now (it is in reach, and the ring stays empty).
 *   inert: it is only named (another control works it), and the ring stays empty.
 *   who: whom it names, ids with commas between them: somebody new empties the ring
 *   begun: seconds of its time that are done before the ring begins on it
 * @param {{x: number, z: number, speed: number, use: boolean}} me  the player: place, ground
 *   speed in metres a second, and whether the use control is held
 * @param {number} dt
 * @returns {{thing: object|null, by: null|'use'|'still', progress: number, done: object|null, again: boolean}}
 *   thing: what is in reach (null: nothing). by: what fills the ring in this step. progress: 0
 *   to 1. done: the thing whose time is up in this step, once; the ring is empty again after it.
 *   again: the ring that ran was emptied because its thing names somebody new, and may fill in this step.
 *   The object is reused by the next call.
 */
export function stepRing(rules, ring, things, me, dt) {
  const S = rules.still;
  out.thing = null;
  out.by = null;
  out.progress = 0;
  out.done = null;
  out.again = false;
  if (!(dt > 0)) dt = 0;
  // How long the body has stood still counts everywhere, so that somebody who was standing when
  // a thing came into reach need not stand a second time.
  ring.stillFor = me.speed < S.speed ? ring.stillFor + dt : 0;

  const thing = inReach(rules, things, me.x, me.z, ring);
  out.thing = thing;
  const id = thing ? thing.id : null;
  const who = (thing && thing.who) || null;
  if (id !== ring.id) { ring.id = id; ring.by = null; ring.seconds = 0; }
  else if (ring.seconds > 0 && namesNew(ring.who, who)) { ring.seconds = 0; out.again = true; }
  ring.who = who;
  if (!thing || thing.blocked || thing.inert) { ring.by = null; ring.seconds = 0; return out; }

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
  if (ring.by === null && thing.begun > 0) ring.seconds = Math.min(thing.begun, thing.time);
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
const out = { thing: null, by: null, progress: 0, done: null, again: false };

/**
 * The part: what is in reach of the player, and the ring.
 *
 * @param {object} ctx   the shared context (events, player, input)
 * @param {object} host  the frame of the run (src/campaign/index.js)
 * @returns the part {name: 'use', enter, leave, drop, step, snapshot} and, for the other parts:
 *   offer(thing, chapter?)   make a thing known, once, at any time before the run that needs it.
 *     chapter: the one it belongs to, and is forgotten with (drop()); a thing that is offered
 *     without one, as a companion is, stays for as long as the page does. A thing is
 *     {id, kind (one of USE_ORDER), x, z, time, still, verb, on(), blocked?(), work?(progress, by), done()}:
 *       still     standing beside it works it; read in every step, so a thing may answer with a getter
 *       verb      the key of the words on the prompt ('campaign.use.…', src/lang/campaign.js)
 *       on()      true while the thing can be in reach at all (a chain of a door that is still to
 *                 be worked); asked every step of a run
 *       blocked() null, or the key of the reason it cannot be worked now; asked while in reach
 *       work(progress, by)   called every step with the ring's progress on this thing, 0 when the
 *                 ring is empty or has broken: a shutter is seen to move by it
 *       begun     seconds of its time that a hand has worked already: a ring that begins on it goes on from
 *                 there (the film's own two things, which one may let go of: src/campaign/film.js); 0 without
 *       done()    its time is up: do it. Called once for every full ring
 *     A companion (kind 'mate', src/campaign/squadlife.js) also has `who`, its id, which the
 *     prompt names, and `inert`, read in every step: true while it is on its feet and only named
 *     as the one the medicine box would go to (verb 'give'), which USE does not work. Something
 *     inert is in reach only when nothing that can be worked is: it never stands before a chain.
 *   Snapshot `use`: {id, kind, verb, time, still, blocked, refused, by, progress, speed, who}
 *   (who: the companion's id for a thing of kind 'mate'; at the bus's door (src/campaign/bus.js) the one
 *   who is to drive, or with it open the ids of those who lie on the ground, 'hui,shitou'; else null)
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
  const owners = new Map();       // thing -> the chapter it belongs to, for those that belong to one
  const ring = createRing();
  const me = { x: 0, z: 0, speed: 0, use: false };
  const shown = { id: null, blocked: null, still: false, verb: null, who: null };      // what the last 'campaign:use' said
  const state = { id: null, kind: null, verb: null, time: 0, still: false, blocked: null, refused: null, by: null, progress: 0, speed: 0, who: null };
  const idle = [];                // the records of things that are on in this step and only named
  /** The short name of a refusal: its key without the part they share ('campaign.use.outside' is 'outside', 'campaign.use.c2.noTin' is 'c2.noTin'), or null. */
  const refusal = (key) => (typeof key === 'string' && key ? key.slice(key.startsWith('campaign.use.') ? 'campaign.use.'.length : key.lastIndexOf('.') + 1) : null);
  let working = null;             // the thing whose ring is filling
  let lastX = 0;
  let lastZ = 0;

  function offer(thing, chapter = null) {
    if (!thing || !thing.id || typeof thing.done !== 'function') throw new Error('use: a thing needs an id and done()');
    if (!USE_ORDER.includes(thing.kind)) throw new Error(`use: "${thing.id}" has the kind "${thing.kind}"; it must be one of ${USE_ORDER.join(', ')}`);
    offered.push(thing);
    records.set(thing, { id: thing.id, kind: thing.kind, x: thing.x, z: thing.z, time: thing.time, still: !!thing.still, blocked: null, inert: false, who: null, begun: 0, thing });
    if (chapter) owners.set(thing, chapter);
    return thing;
  }

  /** A chapter goes for good, and with it every thing that was offered for it. */
  function drop(chapter) {
    for (let i = offered.length - 1; i >= 0; i--) {
      const thing = offered[i];
      if (owners.get(thing) !== chapter) continue;
      offered.splice(i, 1);
      records.delete(thing);
      owners.delete(thing);
    }
    // The lists of the last step hold records of them, and so does what stepRing() answered last.
    now.length = 0;
    idle.length = 0;
    working = null;
    out.thing = null;
    out.done = null;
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
    const still = thing ? !!thing.still && !thing.inert : false;
    const verb = thing ? thing.verb || null : null;
    // (A thing's verb changes only on a companion: on the ground they are lifted, on their feet handed a box.)
    if ((thing ? thing.id : null) !== shown.id || blocked !== shown.blocked || still !== shown.still || (thing && thing.who && verb !== shown.verb)
      || (thing && thing.kind === 'event' && (thing.who || null) !== shown.who)) {      // (and at the bus: whom its door names)
      shown.id = thing ? thing.id : null;
      shown.blocked = blocked;
      shown.still = still;
      shown.verb = verb;
      shown.who = thing ? thing.who || null : null;
      const said = thing
        ? { id: thing.id, kind: thing.kind, verb, time: thing.inert ? 0 : thing.time, still, blocked, refused: refusal(blocked) }
        : { id: null, kind: null, verb: null, time: 0, still: false, blocked: null, refused: null };
      if (thing && thing.who) said.who = thing.who;
      events.emit('campaign:use', said);
    }
    state.id = thing ? thing.id : null;
    state.kind = thing ? thing.kind : null;
    state.verb = thing ? thing.verb || null : null;
    state.time = thing ? (thing.inert ? 0 : thing.time) : 0;
    state.still = still;
    state.who = thing && thing.who ? thing.who : null;
    state.blocked = blocked;
    state.refused = refusal(blocked);
  }

  function clear() {
    resetRing(ring);
    working = null;
    shown.id = null;
    shown.blocked = null;
    shown.still = false;
    shown.verb = null;
    shown.who = null;
    state.who = null;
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
    // Somebody on the ground works nothing; neither does somebody dead, nor the player who is in the bus
    // (src/campaign/bus.js): whoever lies before its door cannot be lifted from in there.
    const bus = host.part('bus');
    const able = !!player.alive && !player.downed && !(bus && bus.safe);
    me.use = able && !!(ctx.input && ctx.input.state && ctx.input.state.use);

    now.length = 0;
    idle.length = 0;
    if (able) {
      for (const thing of offered) {
        if (!thing.on()) continue;
        const record = records.get(thing);
        record.x = thing.x;
        record.z = thing.z;
        record.time = thing.time;
        record.still = !!thing.still;
        record.blocked = null;
        record.inert = !!thing.inert;
        record.begun = thing.begun || 0;
        (record.inert ? idle : now).push(record);
      }
      // What is only named is in reach when nothing that can be worked is.
      if (idle.length > 0 && !inReach(rules, now, x, z)) for (const record of idle) now.push(record);
    }
    // Only the thing in reach is asked why it might refuse, and whom it names.
    const near = inReach(rules, now, x, z, ring);
    if (near && near.thing.blocked) near.blocked = near.thing.blocked() || null;
    if (near) near.who = near.thing.who || null;

    const r = stepRing(rules, ring, now, me, dt);
    const thing = r.thing ? r.thing.thing : null;
    const blocked = r.thing ? r.thing.blocked : null;
    state.speed = me.speed;

    // The ring on the thing it was filling on has ended one way or another.
    const filling = r.by && !r.done ? thing : null;
    if (working && (r.again || (working !== filling && !(r.done && r.done.thing === working)))) stop('break');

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

  return { name: 'use', enter, leave, drop, step, snapshot, offer, ring };
}
