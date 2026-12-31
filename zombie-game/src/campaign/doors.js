// A part of a campaign run (src/campaign/index.js): the shutters (design 2.7).
//
// A shelter has a roller shutter with a hand chain inside, beside the opening. A chain is worked
// for CONFIG.campaign.rules.chainTime (3 s) by the use control or by standing still beside it
// (src/campaign/use.js), and the shutter is seen to move for as long as the chain is worked.
//
//   the shutter of the shelter a chapter starts in   is shut when a chapter begins from its start.
//       It opens only when the player works its chain. Opening it starts the chapter's clock and
//       wakes the director, which rests until then (src/campaign/road.js hears 'campaign:door').
//       Its chain refuses while the room's found gun lies untaken (owner's decision E-5: nobody
//       leaves the first room without the gun), and says so. Which gun that is, the level says
//       and the items part knows (src/campaign/items.js, `gear`); with the gun taken, in a
//       chapter that marks none and in a run that began beyond the room, the chain is any chain.
//       And while any thing of the room lies untaken, standing still does not work it: only the
//       use control does, held, so that the shutter is not raised by somebody who reads the screen.
//   the shutter of the shelter at the end of the way  stands open. It closes only from inside:
//       every living survivor must stand inside the shelter, or the chain refuses and says why.
//       Closing it finishes the chapter. The one that opens by itself at the end of a film
//       (`lateDoor`) keeps how far its chain was pulled: whoever lets go to shoot goes on where they
//       were. What is seen of it slips back to head height while nobody pulls, for they still
//       come in under it, and is down where it was as soon as a hand is on the chain again.
//   the shutter a checkpoint names (`shut`: the waiting hall's, where the way goes on to the bus
//       yard)   is worked by the same rule, and stays down. It ends nothing: the checkpoint part
//       stores the place when it is down (src/campaign/checkpoint.js), the director rests
//       (src/campaign/road.js), and the room's other shutter can be opened.
//   any other shutter with a chain                    opens by its chain and stays open. One that
//       hangs in the room of a `shut` shutter refuses until that one is down: the street never
//       comes in at one door while the squad leaves by the other.
//
// The gate is a door too, but nobody's hand moves it: its event does (src/campaign/events.js).
// At the start of a run this part only puts it where the run begins, shut.
//
// A run that does not begin at the chapter's start (a checkpoint) brings the doors as they stood:
// enter() reads the stored checkpoint's `doors`, {door id: step}, from the part `checkpoint`
// (which has entered before this one), or from `payload.resume.doors` when a caller hands the
// steps in itself. And whatever is stored, a run whose player is outside the first
// shelter while its shutter has never been worked has that shutter open, the clock running and
// the director awake: nobody is put on the road in front of a town that sleeps for ever.
//
// What leaves this part: 'campaign:door' {id, kind, step, open, resumed?} whenever a shutter has
// moved (src/events.js), and snapshot(): {steps {id: step}, opened, closed, working}. `closed`:
// the shutter that is pulled down behind the squad is down.
import { CONFIG } from '../config.js';

/** The words on the prompt of a chain, and why a chain refuses (keys of src/lang/campaign.js). */
const VERB_OPEN = 'campaign.use.open';
const VERB_CLOSE = 'campaign.use.close';
const WHY_OUTSIDE = 'campaign.use.outside';       // somebody else is still on the road
const WHY_DOORWAY = 'campaign.use.doorway';       // the one who pulls stands in the way of the shutter
const WHY_GEAR = 'campaign.use.gear';             // the first room's gun still lies on its table
const WHY_SOUTH = 'campaign.use.south';           // the room's other shutter still stands open
/** How far down a shutter that keeps its share hangs while nobody pulls: its lower edge at 1.8 m. And shares of its way it is seen to run in a second. */
const HANGS = 1 / 3;
const SLIPS = 3;
/** The door of a level's film (src/campaign/film.js): it is shut until the film is over, and opens by itself. */
const lateDoor = (level, id) => !!level.film && level.film.door === id;

/**
 * @param {object} ctx   the shared context (events, player)
 * @param {object} host  the frame of the run; the part 'use' must stand before this one in the list
 * @returns the part {name: 'doors', build, enter, leave, step, snapshot} and, for other parts
 *   and tools: `chains(chapter?)`, the chains of a chapter as [{id, role: 'open'|'close', x, z,
 *   stand {x, z}, zone}] (the chapter being played when none is named)
 */
export function createDoors(ctx, host) {
  const rules = CONFIG.campaign.rules;
  const events = ctx.events;
  const player = ctx.player;
  const byChapter = new Map();        // chapter -> its chains
  let current = [];                   // the chains of the chapter being played
  let first = null;                   // the chain of the shutter the chapter starts behind, or null
  let opened = false;                 // that shutter has gone up in this run (or stood open when it began)
  let closed = false;                 // the shutter behind the squad has come down: the chapter is finished, or goes on beyond the room
  let working = null;                 // id of the shutter whose chain is being worked

  /** True when the whole body of that survivor is inside the zone. */
  function inside(zone, s) {
    const r = s.radius || player.radius || 0;
    const p = s.pos;
    return !(p.x < zone.minX + r || p.x > zone.maxX - r || p.z < zone.minZ + r || p.z > zone.maxZ - r);
  }

  /**
   * Why the last shutter cannot come down yet, as a key of the string table, or null when it can:
   * every living survivor must be inside, the whole body. Somebody else out there is "outside"
   * (owner's decision D-9: only then); the one at the chain not far enough in is told to step in.
   */
  function whyNot(zone) {
    if (!zone) return WHY_OUTSIDE;
    let doorway = false;
    for (const s of host.squad) {
      // A stand-in holds nobody up (src/campaign/squad.js): it is not asked to be inside. Neither
      // is a companion who is on the ground or dead: whoever is not on their feet is left (H-5).
      if (s.alive === false || s.standIn || (s.downed && s.pos !== player.pos) || inside(zone, s)) continue;
      if (s.pos !== player.pos) return WHY_OUTSIDE;
      doorway = true;
    }
    return doorway ? WHY_DOORWAY : null;
  }

  /**
   * Why the first shutter cannot go up yet, as a key of the string table, or null when it can:
   * the room's found gun lies untaken (E-5). The items part says so; nothing is measured here.
   */
  function whyNotYet() {
    const items = host.part('items');
    const gear = items ? items.gear : null;
    return gear && gear.gun ? WHY_GEAR : null;
  }

  /** Why a shutter's motor does not run: the generator of its yard stands still (src/campaign/film.js), or null. */
  function noPower(id) {
    const film = host.part('film');
    return film ? film.refuses(id) : null;
  }

  /** Does a thing of the first room still lie untaken (the items part's own list)? */
  function roomLeft() {
    const items = host.part('items');
    const gear = items ? items.gear : null;
    return !!gear && gear.left.length > 0;
  }

  function moved(door, more) {
    events.emit('campaign:door', { id: door.id, kind: door.kind, step: door.step, open: door.step > 0, ...more });
  }

  /** The first shutter is up: the chapter's clock runs and the director hears of it. */
  function wake(chain, more) {
    opened = true;
    if (chain.door.step === 0) host.setDoor(chain.id, chain.door.steps);
    host.startClock();
    moved(chain.door, more);
  }

  function build(chapter) {
    const level = chapter.level;
    const use = host.part('use');
    const route = level.route.filter((p) => !p.optional);
    const endZone = route.length ? route[route.length - 1].zone : null;
    // The shutters that are pulled down behind the squad and open the way on: the checkpoints name them.
    const shuts = level.checkpoints.map((cp) => cp.shut).filter((id) => id);
    const chains = [];
    for (const id of Object.keys(level.doors)) {
      const door = level.doors[id];
      if (door.kind !== 'shutter' || !door.chain) continue;
      const zone = level.zones.find((z) => z.id === door.chain.zone) || null;
      const last = !!zone && zone.id === endZone;
      const role = last || shuts.includes(id) ? 'close' : 'open';
      // The shutter that must be down before this one goes up: the one of the same room.
      const before = role === 'open' && zone ? shuts.map((k) => level.doors[k]).find((d) => d.chain.zone === zone.id) || null : null;
      const chain = { id, role, last, door, zone, x: door.chain.x, z: door.chain.z, stand: door.chain.stand, start: !!zone && zone.id === level.start.zone && role === 'open', kept: 0, seen: 0 };
      const mine = () => host.chapter === chapter && host.playing;
      const keeps = last && lateDoor(level, id);
      const show = (progress) => {
        working = progress > 0 ? id : working === id ? null : working;
        if (!keeps) chapter.world.setDoorTravel(id, progress);
        else if (progress > 0) chain.kept = progress;                // (it is drawn by hang(), each step)
      };
      chain.thing = role === 'open' ? {
        id, kind: 'chain', x: chain.x, z: chain.z, time: rules.chainTime, verb: VERB_OPEN,
        // Standing still works a chain. The chain of the shelter the chapter starts in is the one
        // exception, while a thing of its room lies untaken: its standing place is a step from the
        // gun's table, and a player who stood there reading the objective had the shutter up and
        // walked out without the medicine box. Until the room is empty that chain is worked by the
        // use control alone, held; whoever means to leave the rest behind still can.
        get still() { return !(chain.start && roomLeft()); },
        on: () => mine() && door.step === 0,
        // The chain of the shelter the chapter starts in has a reason to refuse, and so has one
        // that hangs in a room whose way in still stands open.
        blocked: chain.start ? whyNotYet : before ? () => noPower(id) || (before.step > 0 ? WHY_SOUTH : null) : undefined,
        work: show,
        done() {
          working = null;
          if (chain === first && !opened) { wake(chain); return; }
          host.setDoor(id, door.steps);
          moved(door);
        },
      } : {
        id, kind: 'chain', x: chain.x, z: chain.z, time: rules.chainTime, still: true, verb: VERB_CLOSE,
        get begun() { return chain.kept * rules.chainTime; },
        // (The last one of a chapter with a room on the way is still to be pulled when that room's is down.)
        on: () => mine() && door.step > 0 && (last || !closed),
        blocked: () => noPower(id) || whyNot(zone),
        work: show,
        done() {
          working = null;
          closed = true;
          host.setDoor(id, 0);
          moved(door);
          if (last) host.finish();
        },
      };
      if (use) use.offer(chain.thing, chapter);
      chains.push(chain);
    }
    byChapter.set(chapter, chains);
  }

  function enter(chapter, payload) {
    const level = chapter.level;
    current = byChapter.get(chapter) || [];
    first = current.find((c) => c.start) || null;
    working = null;
    for (const chain of current) chain.kept = chain.seen = 0;
    const checkpoint = host.part('checkpoint');
    const kept = checkpoint && checkpoint.resume ? checkpoint.resume.doors : null;
    const stored = kept || (payload && payload.resume && typeof payload.resume === 'object' && payload.resume.doors);
    for (const id of Object.keys(level.doors)) {
      const door = level.doors[id];
      const chain = current.find((c) => c.id === id);
      // From the start: the last shutter stands open for whoever arrives, everything else is shut.
      let step = chain && chain.role === 'close' && !lateDoor(level, id) ? door.steps : 0;
      if (stored && Number.isInteger(stored[id])) step = Math.min(door.steps, Math.max(0, stored[id]));
      host.setDoor(id, step);
      chapter.world.setDoorTravel(id, 0);
    }
    // A run that begins at the checkpoint behind that shutter finds it down.
    closed = current.some((c) => c.role === 'close' && c.door.step === 0 && !lateDoor(level, c.id));
    // A chapter with no shutter to leave by is on the road from its first step.
    opened = false;
  }

  function leave() {
    if (working && host.chapter) host.chapter.world.setDoorTravel(working, 0);
    working = null;
    current = [];
    first = null;
  }

  /** The shutter that keeps its share is drawn where the hand has it, or hanging where they still come in under it. */
  function hang(dt) {
    for (const chain of current) {
      if (chain.kept === 0 || chain.door.step === 0) continue;
      const to = working === chain.id ? chain.kept : Math.min(chain.kept, HANGS);
      if (to === chain.seen) continue;
      chain.seen = to > chain.seen ? Math.min(to, chain.seen + SLIPS * dt) : Math.max(to, chain.seen - SLIPS * dt);
      host.chapter.world.setDoorTravel(chain.id, chain.seen);
    }
  }

  function step(dt) {
    hang(dt);
    if (opened) return;
    // The road is open without a hand on the chain: a run that begins beyond the shutter, or with
    // the shutter up, or in a chapter that has none.
    const level = host.chapter.level;
    if (!first) { opened = true; host.startClock(); events.emit('campaign:door', { id: null, kind: 'shutter', step: 1, open: true, resumed: true }); return; }
    if (first.door.step > 0 || host.run.zone !== level.start.zone) wake(first, { resumed: true });
  }

  function snapshot() {
    const doors = host.chapter ? host.chapter.level.doors : {};
    const steps = {};
    for (const id of Object.keys(doors)) steps[id] = doors[id].step;
    return { steps, opened, closed, working };
  }

  function chains(chapter) {
    const list = chapter ? byChapter.get(chapter) || [] : current;
    return list.map((c) => ({ id: c.id, role: c.role, x: c.x, z: c.z, stand: c.stand, zone: c.zone ? c.zone.id : null }));
  }

  return { name: 'doors', build, enter, leave, drop: (chapter) => byChapter.delete(chapter), step, snapshot, chains };
}
