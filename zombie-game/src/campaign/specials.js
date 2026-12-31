// A part of a campaign run (src/campaign/index.js): the journey's own infected, the Mole, the
// Gong-Beater and the Lamp-Snuffer (design 5). It is what the three have in common; what each of
// them is and does is a file of its own in src/campaign/special/.
//
// What the three have in common:
//
//   The switch. CONFIG.campaign.specials.on: at 0, for whoever walks alone, and in a chapter whose
//     level lets none of them come (its `specials`), there is none of them: nothing is made, drawn, drawn for at random, stored, shown or said, and the run is, step
//     for step, the run it was before there were any (owner's decision K-2).
//   Chance. Each has a random stream of its own, begun from what the director drew for the run and
//     the creature's name: so one run has one Gong-Beater's round, and none of the three moves a
//     draw of the road's or of another's. What is random about a creature in a run (its plan: the
//     round, the zone and its lamps, where the Moles come) is drawn when the run is entered.
//   How it comes. Each file says when and where (due() below), and only on a place no survivor sees
//     (src/campaign/spawns.js: seen); then the horde makes it, with that stream. Never more than one
//     of a kind lives, and never more infected than CONFIG.campaign.aliveCap, these three included.
//   How it goes. Killed; or by its own leave (it was let go, it ran home); or left behind: farther
//     behind the player than the road keeps anything, and unseen, it is taken out.
//   Where the road ends for them. When the squad shuts itself in a room on the way (the waiting hall
//     before the bus yard: a checkpoint's `shut`), what is still about of the three stays outside:
//     shut() below takes it out and has each file end what it had going, and from then on none of
//     them comes by its plan. Only what a hold of the level asks for by name does (call() below).
//   What else is another run with them. The hold at the gate: fewer of the horde at once and fewer a
//     notice (`gate` in the same numbers; gateSize in src/campaign/pacing.js). Nothing more.
//   What is kept. The plans as they stand, in the checkpoint (`specials`): a new try meets what was
//     not dead yet. A checkpoint without them, or with plans of another level, gets a fresh draw.
//   What is known. snapshot().specials, a row for each; `log`, one entry for each that was made; and
//     the events 'campaign:special:mole', ':gong' and ':lamp' (src/events.js), which the files emit
//     through `desk.say`. This part says the phase 'dead' for all three.
//
// ---- what a file of src/campaign/special/ gives ----------------------------------------------
//
//   createX(ctx, host, desk) -> {
//     id                     the key of its numbers in CONFIG.campaign.specials, of its definition in
//                            CONFIG.campaign.zombies (its `brain` too), of its row and of its plan
//     event                  its event's last word: 'mole', 'gong', 'lamp'
//     plan(rand, level)      -> what is random about it in this run: small plain data, as it is stored
//     fits(plan, level)      -> whether a stored plan can be one of this level
//     enter(plan)            a run begins with this plan, drawn or stored; it is the file's to change
//     due(facts)             -> null, or {x, z, yaw?}: one is to be made there now. Asked every
//                            `beat` seconds while none of its kind lives and there is room for one
//     made(z, tools, asked)  it stands there. asked: a tool put it there (make() below) and it is no
//                            part of the plan. It begins to think in the same step
//     think(z, dt, tools), harm?(z, amount, info)     the brain (src/minds.js)
//     gone(z, how, asked)    'dead' | 'left' | 'behind'
//     step?(dt)              once a step of the run, whether one lives or not, after due(): for what
//                            outlives it (the lamps that come on again, the runners of an alarm)
//     end?()                 the run is over, and its last picture stays: step() is not called any more
//     leave?()               the run was left: give back what it put on a shared system
//     drop?(chapter)         a chapter goes for good (src/campaign/index.js): nothing of it is kept
//     row()                  -> what its row of the snapshot has besides what this part writes
//     store()                -> its plan as a checkpoint is to keep it now
//     shut?()                the squad has shut itself in (above): what outlives it ends too, a lamp that
//                            is out, somebody who is called. (The living one is taken out by this part.)
//     call?(zone)            a hold asks for one in a zone of its own (call() below): -> whether it will come
//     callOff?()             and wants none any more: one that has not come yet does not come
//     dark?(x, z)            -> whether that place lies in the dark it has made
//   }
//
// ---- the desk: what this part does for them ---------------------------------------------------
//
//   level, world, fields     the chapter being played
//   survivors                the road's records of the survivors, the player first: {x, z, alive, down,
//                            held, health}; index i is host.squad[i] and fields.bySurvivor[i]
//   nameOf(i)                'you' for the player, a companion's id for the others
//   zoneAt(x, z)             a zone's id, or null
//   seen(x, z)               whether any survivor sees a body that stands there
//   near(x, z)               metres of path from there to the nearest survivor; Infinity where no way
//                            leads, and farther than their path fields reach (campaign.fields.reach)
//   hidden(id, side, band)   a place out of everybody's sight, 'ahead' or 'behind', band[0] to band[1]
//                            metres of path from the nearest survivor, or null: from that kind's stream
//   entry(id, side)          the same for one of the level's entry yards: {x, z} or null; side null: one
//                            drawn at random of all that lie right, whichever side they are on
//   random(id)               a number of that kind's stream
//   way(id)                  a path field of its own for that kind: way(id).to(x, z) puts its goal there
//                            and returns it for tools.along(); it knows the doors as they stand
//   say(id, phase, more)     its event: {phase, x, z of the living one, ...more}
//   alive(id)                the living one of a kind, or null
//   other(id)                what is thought for that kind in this run (its file's object), or null where
//                            the run has none: how one of the three asks after another
//
// ---- the three beside one another --------------------------------------------------------------
//
// Each keeps to itself but for this, so that the road says one thing at a time:
//
//   - no Mole sets out while the Gong-Beater walks near the player with its face or its side to them
//     (whoever waits for it to pass is not driven into its light), nor while its alarm rings; one that is
//     still digging when the alarm begins goes (special/mole.js asks near() and rings() of special/gong.js)
//   - a round rings the gong for an alarm only when the player's crosshair was on it: what strays from a
//     fight in front of it does not count (special/gong.js)
//   - in the dark of the Lamp-Snuffer only the horde's hidden places are nearer (road.js), never a Mole's
//
// facts (due): {metres, zone, clock, time, state, resting}: how far the player is on the way and in
// which zone, the chapter's clock, the seconds of the run, the director's state, whether it rests.
import { CONFIG } from '../config.js';
import { mulberry32 } from '../mathutil.js';
import { isUnder } from '../minds.js';
import { createLevelNav } from './level.js';
import { createCull, createSpawns } from './spawns.js';
import { createMole } from './special/mole.js';
import { createGong } from './special/gong.js';
import { createSnuffer } from './special/snuffer.js';

/** The three, a line each. */
const KINDS = [
  createMole,
  createGong,
  createSnuffer,
];

const LOG_MAX = 32;          // entries of the log a run keeps

/** A number that begins a random stream, from any plain values (FNV-1a over what they are written as). */
export function streamSeed(...values) {
  const text = JSON.stringify(values);
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

/**
 * @param {object} ctx   the shared context (events, player, zombies)
 * @param {object} host  the frame of the run (src/campaign/index.js)
 * @returns the part {name: 'specials', enter, leave, step, end, snapshot} and:
 *     on              whether this run has the three
 *     store()         null, or {[id]: plan}: what a checkpoint keeps of them
 *     log             [{id, made, met, end, how, by, x, z, asked}]: for each that was made the run's
 *                     seconds at which it was made, first seen, and gone; how it went; what killed it
 *     alive(id)       the living one of a kind, or null
 *     make(id, x, z)  for tools: one of a kind at a place at once, seen or not, whatever the plan
 *                     says; null when this run has none of them or one of that kind lives. It is no
 *                     part of the plan and is not counted off it
 *     call(id, zone)  a hold of the level wants one of that kind in a zone of its own, now
 *     callOff(id)     and wants none any more, if it has not come yet
 *     dark(x, z)      whether so many lamps are out there that hidden places may be nearer
 * snapshot(): {on, mole, gong, snuffer}; a row is null for a kind this run does not have, and else
 *   {made, met, alive, x, z, left, behind, dead, ...its own}: how many were made and met (in some
 *   survivor's free sight within specials.meet metres), whether one lives and where, how they went
 */
export function createSpecials(ctx, host) {
  const cfg = CONFIG.campaign;
  const S = cfg.specials;
  let D = cfg.director;          // the director's numbers of this run (src/campaign/road.js, table)
  const events = ctx.events;
  const zombies = ctx.zombies;
  const player = ctx.player;

  let chapter = null;
  let road = null;
  let on = false;
  let closed = false;            // the squad has shut itself in a room on the way: none comes by its plan any more
  const called = new Set();      // the kinds a hold has asked for: they come all the same
  let beat = 0;
  const live = new Map();        // id -> {z, mind, asked, entry}: the living one of a kind
  const streams = {};            // id -> its random stream in this run
  const places = {};             // id -> src/campaign/spawns.js over that stream
  const ways = {};               // id -> {nav, grids, x, z, to}
  const tally = {};              // id -> {made, met, dead, left, behind}
  const log = [];
  const facts = { metres: 0, zone: null, clock: 0, time: 0, state: null, resting: true };
  let cull = createCull(D.behind);

  /** The living one of a kind. (One that has just taken its leave is none, though this part hears of it in its next step.) */
  const alive = (id) => { const one = live.get(id); return one && one.z.mind === one.mind ? one.z : null; };

  const desk = {
    get level() { return chapter.level; },
    get world() { return chapter.world; },
    get fields() { return chapter.fields; },
    get survivors() { return road.survivors; },
    nameOf: (i) => (i === 0 ? 'you' : host.squad[i] ? host.squad[i].id : null),
    zoneAt(x, z) { const zone = chapter.level.zoneAt(x, z); return zone ? zone.id : null; },
    seen: (x, z) => road.spawns.seen(x, z, road.survivors),
    near: (x, z) => road.spawns.nearest(x, z, road.survivors),
    hidden: (id, side, band) => places[id].pickHidden(side, band, road.survivors),
    entry: (id, side) => places[id].pickEntry(side, road.survivors, side === null),
    random: (id) => streams[id](),
    way,
    say(id, phase, more) {
      const z = alive(id);
      const kind = kinds.find((k) => k.id === id);
      events.emit(`campaign:special:${kind.event}`, { phase, x: z ? z.pos.x : null, z: z ? z.pos.z : null, ...more });
    },
    alive,
    other: (id) => (ctx.zombieBrains && ctx.zombieBrains[id]) || null,
  };
  const kinds = KINDS.map((make) => make(ctx, host, desk));
  /** Which of them this run has: those the numbers give any of, and the chapter lets come (the level's `specials`). */
  const has = (id) => S[id].count > 0 && (!chapter.level.specials || chapter.level.specials.includes(id));
  const playing = () => kinds.filter((k) => has(k.id));

  /** The path field of a kind: made at its first walk, and again when a door has moved since. */
  function way(id) {
    let w = ways[id];
    if (!w) {
      w = ways[id] = {
        nav: null, grids: -1, x: NaN, z: NaN,
        to(x, z) {
          if (w.nav === null || w.grids !== chapter.fields.stats.grids) {
            w.nav = createLevelNav(chapter.level);
            w.grids = chapter.fields.stats.grids;
            w.x = NaN;
          }
          if (x !== w.x || z !== w.z) { w.nav.updateTarget(x, z); w.x = x; w.z = z; }
          return w.nav;
        },
      };
    }
    return w;
  }

  function forget() {
    live.clear();
    cull.clear();
    log.length = 0;
    closed = false;
    called.clear();
    beat = 0;
    for (const id of Object.keys(ways)) delete ways[id];
  }

  /** Nobody is held. The player's own body is the wave game's too: outside a run with the three it has no such field. */
  function letGo() {
    for (const body of host.squad) body.held = false;
    if (!on) delete player.held;
  }

  function enter(c) {
    chapter = c;
    road = host.part('road');
    on = S.on > 0 && host.squad.length > 1 && !!road && !!road.draws && playing().length > 0;
    D = road && road.table ? road.table : cfg.director;
    cull = createCull(D.behind);
    forget();
    letGo();
    if (!on) { ctx.zombieBrains = undefined; return; }
    const checkpoint = host.part('checkpoint');
    const resume = checkpoint ? checkpoint.resume : null;
    const mine = playing();
    // The plans of the checkpoint are believed all together or not at all: half of them would be a
    // run that never was.
    const kept = resume && resume.specials;
    const stored = kept && mine.every((k) => kept[k.id] && k.fits(kept[k.id], c.level)) ? kept : null;
    // A run that begins in such a room begins with its shutter down.
    closed = !!resume && checkpoint.sealed === true;
    const draws = road.draws;
    const tries = checkpoint ? checkpoint.retries : 0;
    ctx.zombieBrains = {};
    for (const k of mine) {
      const plan = stored ? structuredClone(stored[k.id]) : k.plan(mulberry32(streamSeed(c.id, k.id, 'plan', draws)), c.level);
      // Where hidden places are looked for is not drawn again the same way in the next try.
      streams[k.id] = mulberry32(streamSeed(c.id, k.id, 'run', draws, tries));
      places[k.id] = createSpawns(c.level, c.fields, D, streams[k.id], { sight: road.sight });
      tally[k.id] = { made: 0, met: 0, dead: 0, left: 0, behind: 0 };
      ctx.zombieBrains[k.id] = k;
      k.enter(plan);
    }
  }

  function leave() {
    if (on) for (const k of playing()) if (k.leave) k.leave();
    forget();
    on = false;
    letGo();
    ctx.zombieBrains = undefined;
    chapter = null;
  }

  /** A chapter goes for good: where hidden places are looked for is over its level, and what a file keeps of it is the file's to forget. */
  function drop(c) {
    for (const id of Object.keys(places)) delete places[id];
    for (const k of kinds) if (k.drop) k.drop(c);
  }

  // ---- one comes, one goes ------------------------------------------------------------------------

  function create(k, at, asked) {
    const random = streams[k.id];
    const z = zombies.spawn(k.id, at.x, at.z, undefined, { rise: false, rng: random });
    if (!z) return null;
    if (Number.isFinite(at.yaw)) zombies.tools.place(z, at.x, at.z, at.yaw);
    const entry = { id: k.id, made: host.run.time, met: null, end: null, how: null, by: null, x: at.x, z: at.z, asked };
    if (log.length < LOG_MAX) log.push(entry);
    live.set(k.id, { z, mind: z.mind, asked, entry });
    if (!asked) tally[k.id].made += 1;
    k.made(z, zombies.tools, asked);
    return z;
  }

  function ends(k, how, by) {
    const one = live.get(k.id);
    if (!one) return;
    one.entry.end = host.run.time;
    one.entry.how = how;
    one.entry.by = by;
    if (!one.asked) tally[k.id][how] += 1;
    if (how === 'dead') desk.say(k.id, 'dead', { by });
    live.delete(k.id);
    cull.forget(one.z);
    k.gone(one.z, how, one.asked);
  }

  function make(id, x, z) {
    const k = kinds.find((one) => one.id === id);
    if (!k) throw new Error(`campaign: no special infected "${id}"`);
    if (!on || !has(id) || live.has(id)) return null;
    return create(k, { x, z }, true);
  }

  events.on('zombie:killed', ({ zombie, source, weaponId, headshot }) => {
    if (!on || !zombie.mind) return;
    const k = kinds.find((one) => one.id === zombie.type);
    if (k && live.has(k.id) && live.get(k.id).z === zombie) ends(k, 'dead', { source, weapon: weaponId || null, headshot: !!headshot });
  });

  /** Taken out, as what is left behind is: without a corpse, and nobody has killed it. */
  function takeOut(k, z) {
    const { x, z: zz } = z.pos;
    if (!zombies.remove(z)) return;
    events.emit('campaign:cull', { why: 'behind', type: k.id, x, z: zz, asleep: false });
    ends(k, 'behind', null);
  }

  /**
   * The squad has shut itself in a room on the way. What lives of the three is outside, where nobody
   * sees it any more, and is taken out; one that stands in the room with them stays, and is shot.
   */
  function shut() {
    closed = true;
    called.clear();
    for (const k of playing()) {
      const z = alive(k.id);
      if (z && !desk.seen(z.pos.x, z.pos.z)) takeOut(k, z);
      if (k.shut) k.shut();
    }
  }

  // (The road hears the same: src/campaign/road.js. The place is stored in the step after, with what is left then.)
  events.on('campaign:door', (door) => {
    if (!on || !host.playing || !door || door.open || !chapter) return;
    if (chapter.level.checkpoints.some((cp) => cp.shut && cp.shut === door.id)) shut();
  });

  /** Somebody has had it in free sight, near enough to tell what it is. */
  function meets(z) {
    if (isUnder(z) && !(z.mind.heap > 0)) return false;
    for (const s of road.survivors) {
      if (s.alive === false || Math.hypot(s.x - z.pos.x, s.z - z.pos.z) > S.meet) continue;
      if (road.sight(z.pos.x, z.pos.z, s.x, s.z)) return true;
    }
    return false;
  }

  // ---- the step --------------------------------------------------------------------------------------

  function step(dt) {
    if (!on) return;
    const mine = playing();
    // One that has taken its leave was taken out by the horde at the end of the last step.
    for (const k of mine) if (live.has(k.id) && !alive(k.id)) ends(k, 'left', null);
    beat -= dt;
    if (beat <= 0) {
      beat += S.beat;
      const run = host.run;
      facts.metres = run.metres;
      facts.zone = run.zone;
      facts.clock = run.clock;
      facts.time = run.time;
      facts.state = road.director.state;
      facts.resting = road.director.resting;
      for (const k of mine) {
        const one = live.get(k.id);
        if (!one) {
          const at = zombies.count < cfg.aliveCap && (!closed || called.has(k.id)) ? k.due(facts) : null;
          if (at) create(k, at, false);
          continue;
        }
        const { x, z: zz } = one.z.pos;
        if (one.entry.met === null && meets(one.z)) {
          one.entry.met = run.time;
          if (!one.asked) tally[k.id].met += 1;
        }
        const at = chapter.fields.metresAt(x, zz);
        const behind = at === null ? 0 : run.metres - at;
        if (cull.judge(one.z, S.beat, { behind, seen: behind > D.behind.metres && desk.seen(x, zz), lost: false })) takeOut(k, one.z);
      }
    }
    for (const k of mine) if (k.step) k.step(dt);
  }

  /** The run is over: what a file had begun and would have gone on with step by step is done. */
  function end() {
    if (on) for (const k of playing()) if (k.end) k.end();
  }

  function store() {
    if (!on) return null;
    const plans = {};
    for (const k of playing()) plans[k.id] = k.store();
    return plans;
  }

  function snapshot() {
    const rows = { on };
    for (const k of kinds) {
      if (!on || !has(k.id)) { rows[k.id] = null; continue; }
      const z = alive(k.id);
      rows[k.id] = { ...tally[k.id], alive: !!z, x: z ? z.pos.x : null, z: z ? z.pos.z : null, ...k.row() };
    }
    return rows;
  }

  // ---- what a hold and the road ask (the Lamp-Snuffer's: src/campaign/special/snuffer.js) ------------

  /** One of a kind is wanted in a zone, whatever its plan was: a hold of the level asks. False when this run has none of it. */
  function call(id, zone) {
    const k = on ? playing().find((one) => one.id === id) : null;
    if (!k || !k.call || !k.call(zone)) return false;
    called.add(id);
    return true;
  }

  /** It is wanted no more: one that has not come yet does not come. */
  function callOff(id) {
    const k = on && called.delete(id) ? playing().find((one) => one.id === id) : null;
    if (k && k.callOff) k.callOff();
  }

  /** Does the dark hold at (x, z)? */
  const dark = (x, z) => on && playing().some((k) => !!k.dark && k.dark(x, z));

  return {
    name: 'specials',
    enter, leave, drop, step, end, snapshot, store, make, alive, log, call, callOff, dark,
    get on() { return on; },
  };
}
