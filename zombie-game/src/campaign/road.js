// A part of a campaign run (src/campaign/index.js): the road, which is everything that walks on
// it. It owns, for one run, the director (src/campaign/pacing.js), the places its orders land on
// and the Standers (src/campaign/spawns.js), and the rule for what is left behind; it feeds the
// director what it has to know (design 3.1) and turns what the director orders into infected.
//
// The one rule above the others is rule 5 of the design: nothing appears in view. An ordered
// zombie is created on a cell no survivor can see, standing, with no climb out of the ground; one
// that finds no such cell waits. A Stander is created asleep while its spot is hidden, or not at
// all. There is no fallback that puts anything in the open, and a stuck zombie is never sent
// underground to come up beside the player as the wave game does it (see refuseReEmerge below).
//
// Each step, in the order src/campaign/pacing.js and spawns.js were built for (the frame has
// moved the path fields to their survivors just before):
//
//   1. the survivors' records are brought up to date (place, health)
//   2. gaugeThreat(): how many awake infected press each survivor, and how many stand close
//   3. pacing.update(): the director's orders for this step
//   4. spawns.take(): its spawn orders join the queue; the other orders leave as events
//   5. spawns.update(): what found a hidden place is created there
//   6. the Standers: spots that can be filled unseen are filled (every standerBeat seconds),
//      and those asleep look, listen and wake
//   7. what is left behind is taken out (every cullBeat seconds)
//
// What leaves this part for the HUD, the sound and the tools (src/events.js): 'campaign:state',
// 'campaign:tide', 'campaign:spawn', 'campaign:stander', 'campaign:wake', 'campaign:cull',
// 'campaign:item'; and snapshot(), which campaign.snapshot() carries as `road` (its `director`
// holds what the tools count of the first tide and of the Dreads that pass).
//
// The run's random draws all come from the page's one stream (ctx.rng), through the director and
// the spawn picks, so a run with a seeded stream repeats. The director's own draw (which gun,
// which Standers, which items) is `draws`, plain data a checkpoint can store and hand back.
import { CONFIG } from '../config.js';
import { createPacing, directorOf, gaugeThreat } from './pacing.js';
import {
  createSpawns, createStanders, createCull, createEyeSight, stepStanders, wakeStander, wakeByShot, wakeByAlarm,
  standerFacing, turnStander,
} from './spawns.js';
import { createBodySight } from './sight.js';
import { isApart } from '../minds.js';
import { fileOf } from './filmwalk.js';

// How an ordered zombie and a Stander come into the world (src/zombies.js): on their feet at
// once. The objects are shared by every call; the horde only reads them.
const STANDS = { rise: false };
const STANDS_ASLEEP = { rise: false, dormant: true };
const EARSHOT = 10;      // m: who is as near as that to a survivor is not taken away, seen or not
const CALLED_OFF = ['tide', 'stuck'].map((why) => ({ kind: 'drop', why }));      // calm(): who of the queue does not come any more
const STANDS_WATCHING = { rise: false, dormant: true, quiet: true };      // before a sheet: it has stood there all along

/**
 * @param {object} ctx   the shared context (events, player, zombies, rng, isTouch)
 * @param {object} host  the frame of the run (src/campaign/index.js): run, chapter, playing
 * @returns the part {name: 'road', build, enter, leave, drop, step, snapshot} and, for the parts and
 *   tools that work with it:
 *     director   the director itself (src/campaign/pacing.js): state, strain, tides, draws
 *     table      the director's numbers of this run: CONFIG.campaign.director, with the level's own
 *                laid over it where it has some (directorOf() in src/campaign/pacing.js)
 *     draws      the run's draws, plain data for a checkpoint (null before the first run)
 *     spawns     the places of the chapter being played (src/campaign/spawns.js): seen(), pending
 *     sight      (ax, az, bx, bz) -> whether a body at one place is seen from the other
 *     survivors  the survivors as the director reads them, the player first: {x, z, alive, down, held, health, ...}
 *     sleepers   the Standers that stand asleep now: [{index, type, x, z, dirX, dirZ, zombie}]
 *     alarm      (x, z, radius) -> how many Standers woke: an alarm rings there
 *     tide, calm, wake   for the film of a chapter that has one (src/campaign/film.js): a tide of its own
 *                size is ordered, or called off; one that stands is woken, and no neighbour with it
 *     makeRoom   and those that nobody sees and nobody is near to are taken out until so many are left
 */
export function createRoad(ctx, host) {
  const cfg = CONFIG.campaign;
  let D = cfg.director;               // the director's numbers of this run: the chapter's own are laid over the table
  let told = cfg;                     // the campaign's numbers with that table in them, for whoever takes them whole
  const R = cfg.road;
  const events = ctx.events;
  const zombies = ctx.zombies;
  const player = ctx.player;
  // The page's stream, looked up at each draw: a harness that seeds it after the page has
  // started is followed, and the wave game draws from the same one in its own runs.
  const rng = () => ctx.rng();

  const pacing = createPacing(cfg, rng);
  let cull = createCull(D.behind);
  let still = cull;                   // the same for those that stand; before a sheet they have numbers of their own (CONFIG.campaign.film.behind)
  const byChapter = new Map();        // chapter id -> {table, spawns, eye, zones}
  let chapter = null;                 // the chapter of the run this part is working for
  let spawns = null;
  let eye = null;                     // sight at the height of the eye, for a Stander's view
  let wide = null;                    // sight of any part of a body, for whether a place is hidden
  let zones = null;                   // zone id -> the level's zone record
  let standers = null;

  // The survivors as the director and the spawn picks read them: one plain record for each body
  // of host.squad, index for index (enter() makes the list as long as the squad).
  const survivors = [{ x: 0, z: 0, alive: true, down: false, held: false, health: 0, near: 0, hunt: 0 }];
  const views = [];                   // the horde as the director counts it: {x, z, type, awake}
  let viewCount = 0;
  const sleepers = [];
  const human = [null];           // the player's record of `survivors`, alone: whom a sleeping Stander notices
  const marks = new Map();            // zombie -> where it stood when it was last seen to get on
  let shutter = false;                // a shutter has opened since the last step
  let sealed = false;                 // the squad stands in a room on the way, its shutter down behind them (level.checkpoints, `shut`)
  let alarmed = false;                // an alarm has rung since the last step (alarm() below)
  let ordered = null;                 // a tide of its own size has been ordered since then (tide() below)...
  let calmed = false;                 // ...or called off (calm())
  let standerTimer = 0;
  let cullTimer = 0;
  let patched = null;                 // the path grid whose pickSpawn has been replaced

  const stats = {
    mostAlive: 0, spawned: 0, standing: 0, skipped: 0, refused: 0, reEmerge: 0, stuckSeconds: 0,
    types: { walker: 0, runner: 0, spitter: 0, exploder: 0 },
    woke: { near: 0, view: 0, hurt: 0, shot: 0, chain: 0 },
    removed: { behind: 0, lost: 0, stuck: 0 },
    states: { rest: 0, quiet: 0, dread: 0, tide: 0, lull: 0, hold: 0 },
  };
  const awakeNow = { awake: 0, alive: 0 };

  // A chapter that plays before a sheet (src/campaign/film.js): there the Standers watch it, and what wakes
  // one, or turns it, is the film's to say, not the lamp's, the player's nearness or a neighbour's.
  const film = () => { const part = host.part('film'); return part && part.on ? part : null; };

  const pathMetres = (i, z) => chapter.fields.bySurvivor[i].distanceTo(z.x, z.z);

  // The lamps that somebody put out (src/campaign/special/snuffer.js). Where so many are out that the
  // dark holds, a hidden place may be nearer; and a Stander looks at the nearest lamp that burns.
  const dark = (x, z) => { const three = host.part('specials'); return !!three && three.dark(x, z); };
  // (The bus's hold comes by the yard's entries alone, and there it is these that may be used from nearer. The
  // gate's, whose street ends at a shut gate, is not asked.)
  const darkEntry = (x, z) => { const bus = host.part('bus'); return !!bus && !!bus.hold && dark(x, z); };
  const burns = (i) => { const heads = chapter.world.lampHeads; return !heads || !heads[i] || heads[i].lit; };

  // The wave game sends a hopelessly stuck zombie underground and lets it climb out near the
  // player (reEmerge in src/zombies.js, through the path grid's pickSpawn). On the road that
  // would be a body rising in the open, so a chapter's grid answers "nowhere": the zombie stays
  // where it is, and the rule for what is stuck (judgeAll below) deals with it out of sight.
  const nowhere = () => { stats.reEmerge += 1; return null; };
  function refuseReEmerge() {
    const nav = ctx.nav;
    if (nav === patched || !nav) return;
    nav.pickSpawn = nowhere;
    patched = nav;
    // Beside a squad a zombie asks the field of its own prey: every survivor's grid answers the same.
    const navs = host.squad.length > 1 && chapter ? chapter.fields.bySurvivor : null;
    if (navs) for (const other of navs) other.pickSpawn = nowhere;
  }

  function build(c) {
    const zoneMap = {};
    for (const zone of c.level.zones) zoneMap[zone.id] = zone;
    const sight = createEyeSight(c.level);
    // "Seen", for a place where somebody is about to stand, is any part of the body (see
    // src/campaign/sight.js; the middle alone let a shoulder show round a corner, 1 of 36 in the
    // first measured run), or a free line over the path grid, which sees over what is low.
    const body = createBodySight(c.level, R.body);
    const wide = (ax, az, bx, bz) => c.fields.bySurvivor[0].hasLineOfSight(ax, az, bx, bz) || body(ax, az, bx, bz);
    const table = directorOf(c.level, cfg.director);
    byChapter.set(c.id, { table, spawns: createSpawns(c.level, c.fields, table, rng, { sight: wide, dark, darkEntry }), eye: sight, wide, zones: zoneMap });
  }

  function enter(c) {
    chapter = c;
    const own = byChapter.get(c.id);
    D = own.table;
    told = D === cfg.director ? cfg : { ...cfg, director: D };
    spawns = own.spawns;
    eye = own.eye;
    wide = own.wide;
    zones = own.zones;
    // The director's draw is the first thing a run takes from the stream: the guns, the Standers,
    // the luck items, in that order (pacing.reset). A start at a checkpoint (the part
    // `checkpoint`, which has entered already) draws nothing: it has the draws of the run that
    // was stored, the Standers behind it are not made again, and the `need` spots the director
    // had settled by then stay settled. Only a start in the first shelter rests until a shutter
    // goes up.
    const checkpoint = host.part('checkpoint');
    const resume = checkpoint ? checkpoint.resume : null;
    // One record for each survivor of this run.
    survivors.length = 1;
    while (survivors.length < host.squad.length) survivors.push({ x: 0, z: 0, alive: true, down: false, held: false, health: 0, near: 0, hunt: 0 });
    // The director's sizes and the first table's gun are those of a survivor alone while one
    // walks alone, and while the companions are stand-ins that do not fight (host.solo).
    const solo = host.solo !== undefined ? !!host.solo : host.squad.length <= 1;
    const reset = { level: c.level, director: D, solo, touch: !!ctx.isTouch, metres: host.run.metres, shelter: true };
    if (resume) {
      const settled = resume.taken.slice();
      c.level.spots.item.forEach((spot, k) => {
        if (spot.tier === 'need' && spot.metres !== null && spot.metres - host.run.metres <= D.items.needWithin && !settled.includes(k)) settled.push(k);
      });
      reset.draws = resume.draws;
      reset.taken = settled;
      reset.shelter = host.run.zone === c.level.start.zone || checkpoint.sealed === true;
    }
    sealed = !!resume && checkpoint.sealed === true;
    const draws = pacing.reset(reset);
    spawns.clear();
    // (Where a few of them walk to a film, they do in every run, and the run has no more of them for that.)
    standers = createStanders(c.level, fileOf(draws.standers, c.level.film ? c.level.film.walk : null, D.standers.sure), D.standers, resume ? { from: host.run.metres, lit: burns } : { lit: burns });
    cull = createCull(D.behind);
    still = c.level.film ? createCull(cfg.film.behind) : cull;
    sleepers.length = 0;
    marks.clear();
    shutter = false;
    alarmed = false;
    ordered = null;
    calmed = false;
    standerTimer = 0;
    cullTimer = R.cullBeat;
    patched = null;
    stats.mostAlive = stats.spawned = stats.standing = stats.skipped = stats.refused = stats.reEmerge = stats.stuckSeconds = 0;
    for (const k of Object.keys(stats.types)) stats.types[k] = 0;
    for (const k of Object.keys(stats.woke)) stats.woke[k] = 0;
    for (const k of Object.keys(stats.removed)) stats.removed[k] = 0;
    for (const k of Object.keys(stats.states)) stats.states[k] = 0;
    mirror();
    refuseReEmerge();
  }

  function leave() {
    // main.js resets the horde before the next run of either game; the records go with it.
    chapter = null;
    sleepers.length = 0;
    marks.clear();
    cull.clear();
    still.clear();
    patched = null;
  }

  /** The chapter goes for good: its places, its sight tests and its zones are not kept. */
  function drop(c) {
    byChapter.delete(c.id);
    spawns = null;
    eye = null;
    wide = null;
    zones = null;
    standers = null;
    pacing.forget();
  }

  /** The survivors as the director and the spawn picks read them: plain records, the human first. */
  function mirror() {
    const s = survivors[0];
    s.x = player.pos.x;
    s.z = player.pos.z;
    s.alive = !!player.alive;
    s.health = player.health;
    // Being held is the Mole's doing (src/campaign/special/mole.js): `held` on the player's own body.
    s.down = !!player.downed;
    s.held = player.held === true;
    // The companions: where each body stands and how it is.
    for (let i = 1; i < survivors.length; i++) {
      const b = host.squad[i];
      const m = survivors[i];
      if (!b) { m.alive = false; continue; }
      m.x = b.pos.x;
      m.z = b.pos.z;
      m.alive = b.alive !== false;
      m.health = b.health;
      m.down = !!b.downed;
      m.held = b.held === true;
    }
  }

  /**
   * The horde as plain records, and how many of it are awake. Standers are alive and not awake, and
   * so is one of the journey's own that the director is not to count (isApart() in src/minds.js).
   */
  function count() {
    const list = zombies.list;
    let awake = 0;
    viewCount = list.length;
    for (let i = 0; i < list.length; i++) {
      const z = list[i];
      if (views.length <= i) views.push({ x: 0, z: 0, type: '', awake: false });
      const v = views[i];
      v.x = z.pos.x;
      v.z = z.pos.z;
      v.type = z.type;
      v.awake = !!z.alive && !z.dormant && !isApart(z);
      if (v.awake) awake++;
    }
    views.length = viewCount;
    awakeNow.awake = awake;
    awakeNow.alive = list.length;
    if (list.length > stats.mostAlive) stats.mostAlive = list.length;
  }

  // ---- the director's orders become infected -----------------------------------------------------

  /** One ordered zombie, on the hidden place the picks found for it. */
  function create(s) {
    // The prologue's cast is four (owner's decision B-4): a type outside it comes as a walker.
    let type = s.type;
    // (But for the one big one an event of the level calls by its name: src/campaign/pacing.js, hold.big.)
    if (!R.types.includes(type) && s.why !== 'big') { type = 'walker'; stats.refused += 1; }
    if (zombies.count >= cfg.aliveCap) { stats.refused += 1; return; }
    // No wave modifiers: health, speed and damage are the type's own (design 5.1).
    const z = zombies.spawn(type, s.x, s.z, undefined, STANDS);
    if (!z) { stats.refused += 1; return; }
    stats.spawned += 1;
    stats.types[type] = (stats.types[type] || 0) + 1;
    const plays = film();
    if (plays) plays.came(z, s.why);
    events.emit('campaign:spawn', { type, x: s.x, z: s.z, side: s.side, why: s.why, via: s.via });
  }

  function obey(orders) {
    for (const o of orders) {
      if (o.kind === 'warn') {
        const tide = pacing.tides[pacing.tides.length - 1];
        events.emit('campaign:tide', {
          index: tide.index, side: o.side, seconds: o.seconds, total: tide.total,
          metres: tide.metres, progress: tide.progress, strain: tide.strainBefore,
        });
      } else if (o.kind === 'state') {
        events.emit('campaign:state', { state: o.state, from: o.from, why: o.why, time: host.run.time, metres: host.run.metres });
      } else if (o.kind === 'item') {
        // Nothing lies on the road yet: the rules stage lays the box or the ammunition on the spot.
        events.emit('campaign:item', { spot: o.spot, item: o.item });
      }
    }
  }

  // ---- the Standers --------------------------------------------------------------------------------

  const unseen = (x, z) => spawns.seen(x, z, survivors);

  function placeStanders() {
    const room = cfg.aliveCap - zombies.count - spawns.pending;
    const plan = standers.plan(host.run.metres, unseen, sleepers.length, room);
    const plays = film();
    stats.skipped += plan.skip.length;
    for (const s of plan.create) {
      const z = zombies.spawn(s.type, s.x, s.z, undefined, plays ? STANDS_WATCHING : STANDS_ASLEEP);
      if (!z) continue;
      // It looks at its lamp, not at whoever comes: the horde faces a new body toward the player.
      z.yaw = s.yaw;
      z.fx = s.dirX;
      z.fz = s.dirZ;
      if (plays) plays.seat(z, s.index);
      sleepers.push({ index: s.index, type: s.type, x: s.x, z: s.z, dirX: s.dirX, dirZ: s.dirZ, awake: false, zombie: z });
      stats.standing += 1;
      stats.types[s.type] += 1;
      events.emit('campaign:stander', { index: s.index, type: s.type, x: s.x, z: s.z, zone: s.zone, lamp: s.lamp });
    }
  }

  /** A Stander has woken (the record says why): it hunts from now on. */
  function rouse(record) {
    const i = sleepers.indexOf(record);
    if (i >= 0) sleepers.splice(i, 1);
    stats.woke[record.woke] = (stats.woke[record.woke] || 0) + 1;
    zombies.wake(record.zombie);        // nothing happens if a blow has woken it already
    events.emit('campaign:wake', { why: record.woke, index: record.index, type: record.type, x: record.x, z: record.z });
  }

  /**
   * An alarm rings at a place (the Gong-Beater's: src/campaign/special/gong.js): every Stander within
   * `radius` metres of it wakes at once, and the director hears of it in its next step, which is a
   * tide where none runs and no event holds. Returns how many woke.
   */
  function alarm(x, z, radius) {
    if (!chapter || !host.playing) return 0;
    alarmed = true;
    const woken = wakeByAlarm(D.standers.wake, sleepers, x, z, radius);
    for (const record of woken) rouse(record);
    return woken.length;
  }

  // A lamp went out or came on again: those that stand asleep turn, slowly, to the nearest that burns
  // now. (What they see turns with them: one that comes round to the player wakes as any other does.)
  events.on('campaign:special:lamp', ({ phase }) => {
    if (!chapter || (phase !== 'out' && phase !== 'lit')) return;
    for (const record of sleepers) record.turnTo = standerFacing(chapter.level, record.x, record.z, burns).yaw;
  });

  function turnSleepers(dt) {
    for (const record of sleepers) {
      if (record.turnTo === undefined) continue;
      const { yaw, there } = turnStander(record, record.turnTo, cfg.specials.snuffer.turn * dt);
      if (there) delete record.turnTo;
      record.zombie.yaw = yaw;
      record.zombie.fx = record.dirX;
      record.zombie.fz = record.dirZ;
    }
  }

  /**
   * A tide of its own size is ordered (src/campaign/film.js): {n, runners, most, warn}, as inputs.tide of
   * src/campaign/pacing.js. The director hears of it in its next step.
   */
  function tide(order) { if (chapter && host.playing) ordered = order; }
  /**
   * It is called off: whoever still waits for a place does not come. (The director lets go of a tide that is
   * nearly spent before the film is light again, and its last one or two wait on in the queue.)
   */
  function calm() { if (chapter && host.playing) calmed = true; }

  /** The film sets one free, or somebody has woken it (`why`): no neighbour of it hears of that. */
  function wake(zombie, why) {
    const record = sleeperOf(zombie);
    if (record) {
      record.woke = why;
      record.x = zombie.pos.x;         // it may have walked
      record.z = zombie.pos.z;
      rouse(record);
      return;
    }
    if (!zombies.wake(zombie)) return;
    stats.woke[why] = (stats.woke[why] || 0) + 1;
    events.emit('campaign:wake', { why, index: null, type: zombie.type, x: zombie.pos.x, z: zombie.pos.z });
  }

  const sleeperOf = (zombie) => sleepers.find((record) => record.zombie === zombie) || null;

  // A blow wakes a Stander by itself (src/zombies.js); here its neighbours hear of it.
  events.on('zombie:wake', ({ zombie, hurt }) => {
    if (!chapter || !hurt) return;
    const record = sleeperOf(zombie);
    const plays = film();
    if (plays) {
      if (record) sleepers.splice(sleepers.indexOf(record), 1);
      stats.woke.hurt += 1;
      plays.hurt(zombie);
      return;
    }
    if (record && wakeStander(D.standers.wake, sleepers, record, 'hurt')) rouse(record);
  });
  // One that is killed in its sleep falls without a sound: its neighbours sleep on (design 3.4
  // names being hurt, a shot near, and a neighbour that woke; a body that drops is none of them).
  events.on('zombie:killed', ({ zombie }) => {
    if (!chapter) return;
    const i = sleepers.findIndex((record) => record.zombie === zombie);
    if (i >= 0) sleepers.splice(i, 1);
    marks.delete(zombie);
    cull.forget(zombie);
    still.forget(zombie);
  });
  // A shot is heard from where the gun is: the player's, and a companion's as well (a shot or a
  // burst of theirs is told with the place of its gun).
  events.on('weapon:fire', ({ muzzle }) => {
    if (!chapter || !host.playing || sleepers.length === 0 || !muzzle || film()) return;
    for (const record of wakeByShot(D.standers.wake, sleepers, muzzle.x, muzzle.z)) rouse(record);
  });
  events.on('campaign:squad:fire', (e) => {
    if (!chapter || !host.playing || sleepers.length === 0 || !e || film()) return;
    for (const record of wakeByShot(D.standers.wake, sleepers, e.x, e.z)) rouse(record);
  });
  // The horde hands its records out again: a body that is new has no history here.
  events.on('zombie:spawn', ({ zombie }) => {
    if (!chapter) return;
    marks.delete(zombie);
    cull.forget(zombie);
    still.forget(zombie);
  });
  // The director rests until a shutter goes up (design 3.3). The doors say when: 'campaign:door'
  // (src/campaign/doors.js, when the chain of the first shutter has been worked). In a room on
  // the way (the waiting hall before the bus yard) it rests again: from the step its shutter came
  // down in, or from the start of a run that begins there, until the room's other shutter goes up.
  // That the chapter's first one stood open when such a run began (`resumed`) wakes nobody.
  events.on('campaign:door', (door) => {
    if (!host.playing || !chapter || !door || door.kind !== 'shutter') return;
    if (!door.open) { if (chapter.level.checkpoints.some((cp) => cp.shut && cp.shut === door.id)) sealed = true; return; }
    if (sealed && door.resumed) return;
    if (pacing.resting) shutter = true;
    sealed = false;
  });

  // ---- what is left behind, lost or stuck -----------------------------------------------------------

  function takeOut(z, why) {
    const asleep = !!z.dormant;
    const type = z.type;
    const x = z.pos.x;
    const zz = z.pos.z;
    if (!zombies.remove(z)) return;
    const i = sleepers.findIndex((record) => record.zombie === z);
    if (i >= 0) sleepers.splice(i, 1);
    marks.delete(z);
    cull.forget(z);
    still.forget(z);
    stats.removed[why] += 1;
    events.emit('campaign:cull', { why, type, x, z: zz, asleep });
  }

  /**
   * Hunting without moving: an awake zombie on its way (not at its prey, not a lobber that has
   * its prey in range) which has got on less than `moved` metres in `window` seconds. Returns the
   * seconds it has now been stuck.
   */
  function stuckFor(z, dt) {
    const S = R.stuck;
    // How far it is from whom it hunts (the player, where one walks alone).
    const prey = (z.prey > 0 && host.squad[z.prey]) || player;
    const dx = z.pos.x - prey.pos.x;
    const dz = z.pos.z - prey.pos.z;
    const d = Math.hypot(dx, dz);
    const waits = z.dormant || z.state !== 'chase' || d < S.near || (z.def.spit && d <= z.def.spit.maxRange);
    let m = marks.get(z);
    if (!m) { m = { x: z.pos.x, z: z.pos.z, still: 0, stuck: 0 }; marks.set(z, m); }
    if (waits || Math.hypot(z.pos.x - m.x, z.pos.z - m.z) >= S.moved) {
      m.x = z.pos.x;
      m.z = z.pos.z;
      m.still = 0;
      m.stuck = 0;
      return 0;
    }
    m.still += dt;
    if (m.still < S.window) return 0;
    m.stuck += dt;
    stats.stuckSeconds += dt;
    return m.stuck;
  }

  /** No survivor's field knows a way from there to its survivor. */
  function noWayToAnybody(fields, x, zz) {
    for (let i = 0; i < survivors.length; i++) {
      if (!fields.bySurvivor[i] || (i > 0 && survivors[i].alive === false)) continue;
      if (Number.isFinite(fields.bySurvivor[i].distanceTo(x, zz))) return false;
    }
    return true;
  }

  function judgeAll(dt) {
    const fields = chapter.fields;
    const list = zombies.list;
    // Behind is behind the player: the companions keep to the player, and a companion who has
    // fallen back must not have what follows them taken out from behind their back.
    const rear = host.run.metres;
    const plays = film();
    for (let i = list.length - 1; i >= 0; i--) {
      const z = list[i];
      // The journey's own three are made and taken away by their own part (src/campaign/specials.js).
      if (!z.alive || z.mind) continue;
      const x = z.pos.x;
      const zz = z.pos.z;
      const seen = spawns.seen(x, zz, survivors);
      const at = fields.metresAt(x, zz);
      // A Stander stands where no path field reaches yet; only a hunter can have lost its way.
      const lost = !z.dormant && !seen && noWayToAnybody(fields, x, zz);
      const stuck = stuckFor(z, dt);
      if ((z.dormant ? still : cull).judge(z, dt, { behind: at === null ? 0 : rear - at, seen, lost })) {
        takeOut(z, lost ? 'lost' : 'behind');
      } else if (stuck >= R.stuck.after && !seen) {
        // It has stood against something for that long and nobody watches: it is taken out, and
        // one of its kind is ordered again from a hidden place on the side it was on. While a film plays
        // nobody comes (calm() above calls off who still waits then): what the player had woken is gone.
        const side = at !== null && at < rear ? 'behind' : 'ahead';
        const type = z.type;
        takeOut(z, 'stuck');
        if (!plays || !plays.core.plays) spawns.take([{ kind: 'spawn', type, side, why: 'stuck' }]);
      }
    }
  }

  /**
   * Makes room for an audience (src/campaign/film.js): of those that no survivor can see, and that are not
   * within EARSHOT of one, the farthest back goes first, until no more than `most` are alive. Whoever
   * `spare` says yes to is left alone: the audience itself.
   */
  function makeRoom(most, spare) {
    if (!chapter || zombies.count <= most) return;
    const at = (z) => { const m = chapter.fields.metresAt(z.pos.x, z.pos.z); return m === null ? -1 : m; };
    const by = (z) => survivors.some((s) => s.alive !== false && Math.hypot(s.x - z.pos.x, s.z - z.pos.z) < EARSHOT);
    const unseen = zombies.list.filter((z) => z.alive && !z.mind && !spare(z) && !by(z) && !spawns.seen(z.pos.x, z.pos.z, survivors)).sort((a, b) => at(a) - at(b));
    for (const z of unseen) { if (zombies.count <= most) return; takeOut(z, 'behind'); }
  }

  // ---- the step --------------------------------------------------------------------------------------

  function step(dt) {
    const c = chapter;
    if (!c) return;
    const run = host.run;
    const gate = host.part('gate');     // the gate's event says when the director holds (src/campaign/events.js)
    const bus = host.part('bus');       // and at the end of a chapter with the yard the bus's (src/campaign/bus.js)
    refuseReEmerge();
    mirror();
    count();
    const close = gaugeThreat(told, survivors, views, pathMetres);
    const items = host.part('items');
    const survivor = host.part('survivor');
    const orders = pacing.update(dt, {
      survivors,
      metres: run.metres,
      clock: run.clock,
      zone: zones[run.zone] || null,
      awake: awakeNow.awake,
      alive: awakeNow.alive,
      pending: spawns.pending,
      close,
      // What the director fills a `need` spot by (design 3.6): the reserve of the guns carried
      // as a share of the most they hold, and whether a medicine box is carried or still lies
      // where the director put one.
      ammo: items ? items.ammoShare() : 1,
      spare: (!!survivor && survivor.boxes > 0) || (!!items && items.boxWaiting),
      shutter,
      sealed,
      hold: (gate && gate.hold) || (bus && bus.hold) || null,
      alarm: alarmed,
      tide: ordered,
      calm: calmed,
    });
    if (calmed) spawns.take(CALLED_OFF);
    shutter = false;
    alarmed = false;
    ordered = null;
    calmed = false;
    stats.states[pacing.resting ? 'rest' : pacing.state] += dt;
    spawns.take(orders);
    obey(orders);
    for (const s of spawns.update(dt, survivors)) create(s);

    standerTimer -= dt;
    if (standerTimer <= 0) {
      standerTimer += R.standerBeat;
      placeStanders();
    }
    // A Stander sleeps until the PLAYER comes near it or into its view (owner's decision H-6): a
    // companion's nearness and a companion in its view wake nobody. Harm, a shot near it
    // (anybody's) and a neighbour that woke do, as before.
    if (sleepers.length > 0) {
      turnSleepers(dt);
      human[0] = survivors[0];
      if (!film()) for (const record of stepStanders(D.standers.wake, dt, sleepers, human, eye)) rouse(record);
    }

    cullTimer -= dt;
    if (cullTimer <= 0) {
      cullTimer += R.cullBeat;
      judgeAll(R.cullBeat);
    }
    if (zombies.count > stats.mostAlive) stats.mostAlive = zombies.count;
  }

  function snapshot() {
    const p = pacing.snapshot();
    let awake = 0;
    for (const z of zombies.list) if (z.alive && !z.dormant && !isApart(z)) awake++;
    return {
      state: p.state, resting: p.resting, strain: p.strain, stateTime: p.stateTime, dwell: p.dwell,
      alive: zombies.count, awake, asleep: sleepers.length, pending: spawns ? spawns.pending : 0,
      mostAlive: stats.mostAlive, spawned: stats.spawned, standing: stats.standing, skipped: stats.skipped,
      waiting: standers ? standers.waiting : 0, refused: stats.refused, reEmerge: stats.reEmerge,
      stuckSeconds: stats.stuckSeconds,
      types: { ...stats.types }, woke: { ...stats.woke }, removed: { ...stats.removed }, states: { ...stats.states },
      picks: spawns ? { ...spawns.stats } : null,
      tides: p.tides,
      // The two rules beside the states (src/campaign/pacing.js): Dreads that passed without a
      // tide, where and when the first tide was warned, whether the dwell rule let it come
      // before the first steps were done, and whether this run's first tide is one that waits
      // (a run from a checkpoint beyond the start is not held).
      director: { passes: p.passes, firstTide: p.firstTide, breaks: p.breaks, held: p.held },
    };
  }

  return {
    name: 'road',
    build, enter, leave, drop, step, snapshot, alarm, tide, calm, wake, makeRoom,
    director: pacing,
    get table() { return D; },
    sleepers,
    survivors,
    get spawns() { return spawns; },
    get sight() { return wide; },
    get draws() { return pacing.draws; },
  };
}
