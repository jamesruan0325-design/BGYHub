// A part of a campaign run (src/campaign/index.js): what the player is to do next, and which
// way that lies. The play HUD's objective line shows it (src/hud.js); nothing is drawn here.
//
// The goal is decided by one pure function, goalOf(facts), from five things: the doors (is the
// first shutter up, is the last one still up, has it come down), the zone the survivor stands
// in, the gate's event, the survivor (beyond the gate, dead), and what still lies on the tables
// of the room the run begins in. Its rows, in the order they are tried:
//
//   none    the last shutter is down, or the survivor is dead: nothing is left to do
//   north   the shutter behind the squad is down and the way goes on (a chapter with the bus
//           yard): the room's other shutter        "Raise the other shutter"
//   bus     that one is up                                    "To the Route 13 bus · 24 m"
//           and once its door has been worked (goalAtBus), in the bus's own words:
//     engine  it is being started                             "Hold out · Engine 2/5 · 0:12"
//     wheel   a try waits for whoever is to drive             "Cover Lao Zhou to the wheel"
//     driver  the same, and they lie on the ground            "Lift Lao Zhou first"
//     back    the clock waits for the player                  "Back to the bus · Engine 2/5"
//     door    the engine runs                                 "Engine running · Door 0:03"
//     board   the door stands open                            "Door open · Get on"
//   gear    behind the first shutter, things on the tables    "Take what is on the tables"
//   raise   behind the first shutter, the tables empty        "Raise the shutter"
//   hold    the gate's hold, before the opening counts        "Hold · Gate 1/4 · 0:44"
//   pass    the hold, from the step at which passing ends it  "Get through the gate · 0:29"
//   close   in the last shelter with its shutter up           "Pull the shutter down"
//   end     beyond the gate, or the gate's hold is over       "To the waiting hall · 40 m"
//   start   where the control box stands, the gate untouched  "Start the gate"
//   go      anywhere else on the road                         "To Town arch · 66 m"
//
// A chapter that plays before a sheet (src/campaign/film.js) has rows of its own beside these: what the
// film wants done next, 'c2.' and the word film.goal() answers with (FILM_GOALS). While it wants something
// that is the goal, but for the chain inside the chapter's last room, which is `close` as everywhere.
//
// The place a line names is the next named place of the level's route that lies ahead (a point
// of level.route with a name that is not optional: an optional point is a place to visit, not a
// place the way leads through). A place counts as reached `arrive` metres before it, so that no
// line reads "0 m", and as ahead again only `back` metres farther back, so that a player who
// stands on the threshold does not see the line change with every step.
//
// What leaves this part: 'campaign:goal' {id, key, place, from} when the goal or its place has
// changed (src/events.js), and snapshot(), which campaign.snapshot() carries as `guide`:
//
//   id       the row above
//   key      the line's key in src/lang/campaign.js, or null for 'none'
//   args     the numbers the line shows: {n} whole metres for 'go', 'end' and 'bus'; {step, steps,
//            seconds} for 'hold' and 'engine' (to the next try), {step, steps} for 'back', {who} (a
//            companion's id) for 'wheel' and 'driver'; {seconds} for 'pass' and 'door' (whole seconds left on the gate's clock;
//            the HUD writes them as m:ss); {} otherwise
//   place    {id, zh, en}: the next named place ahead (the last one when none is ahead), or null
//   metres   metres of the way from the player to that place (0 when it is not ahead)
//   bearing  which way to go, as the yaw of a view that looks that way (the measure of
//            player.yaw: 0 looks along -z, a positive angle turns left). It is the way's own
//            direction where the player stands (the route field, every door open), or the
//            straight line to the goal's own thing (the chain's standing place, the control box)
//            within `straight` metres of it. null: nowhere to go ('none', and 'hold', where the
//            thing to do is to stay)
//   way      the way's own direction where the player stands, in the same measure, whatever the
//            goal is (a tide comes from ahead or from behind along it); null where no path leads
//            to the chapter's end
//   target   {x, z, id, mark} of the goal's own thing, or null when the goal has none: x, z where
//            the hand must go (the chain's standing place, the control box); id: the id the use
//            part knows the thing by (its prompt carries it); mark {x, y, z}: the point of the
//            thing itself that a mark on the screen stands on (the chain's loop beside the
//            shutter, the box's button). For 'gear' the thing is the first of what is left on
//            the tables, as the items part lists it (its snapshot's `gear.left`: the gun first,
//            then the nearest to the start): x, z where it lies, id the items part's id of it,
//            and the mark `markThing` metres over what it lies on. When it is taken the next of
//            the list is the thing; when the list is empty the goal is the chain's.
//
// The part creates no three.js object and takes no random draw.
import { CONFIG } from '../config.js';

/** The rows of the objective line: the key of each in src/lang/campaign.js. */
export const GOALS = {
  none: null,
  gear: 'campaign.goal.gear',
  raise: 'campaign.goal.raise',
  go: 'campaign.goal.go',
  start: 'campaign.goal.start',
  hold: 'campaign.goal.hold',
  pass: 'campaign.goal.pass',
  end: 'campaign.goal.end.',          // and the chapter's id: the line names the chapter's last shelter
  close: 'campaign.goal.close',
  north: 'campaign.goal.north',
  bus: 'campaign.goal.bus',
  // The bus itself, once somebody has laid a hand on its door (src/campaign/bus.js).
  engine: 'campaign.goal.engine',     // its tries, counted as the gate's steps are
  wheel: 'campaign.goal.wheel',       // a try waits for whoever is to drive
  driver: 'campaign.goal.driver',     // and they lie on the ground
  back: 'campaign.goal.back',         // the clock waits: the player is too far away
  door: 'campaign.goal.door',         // the engine runs, the door is about to open
  board: 'campaign.goal.board',
};

/** What a chapter's film wants of the player (src/campaign/film.js, goal()), and the key of each line. */
export const FILM_GOALS = Object.fromEntries(
  ['start', 'can', 'gen', 'tin', 'table', 'change', 'leader', 'door', 'break', 'over', 'in'].map((id) => [`c2.${id}`, `campaign.goal.c2.${id}`]),
);

/**
 * The same for the end of a chapter with the yard, from what the bus says of itself (its snapshot).
 * @param {{state: string, waits: string|null, caught: boolean, needs?: string|null}} bus
 *   needs: who has to be lifted before anybody can start it
 * @param {boolean} down  whoever is to drive lies on the ground
 * @returns {string|null} a key of GOALS; null while the way to the bus is what there is to say
 */
export function goalAtBus(bus, down) {
  if (!bus || bus.state === 'none') return null;
  if (bus.state === 'waiting') return bus.needs ? 'driver' : null;
  if (bus.state === 'open') return 'board';
  if (bus.state === 'leaving' || bus.state === 'left') return 'none';
  if (bus.waits === 'far') return 'back';
  if (bus.caught) return 'door';
  if (bus.waits === 'wheel') return down ? 'driver' : 'wheel';
  return 'engine';
}

/**
 * What the player is to do next.
 * @param {{
 *   opened: boolean, gear: boolean, lastUp: boolean, closed: boolean,
 *   atGate: boolean, inEnd: boolean,
 *   gate: 'none'|'idle'|'running'|'over', hold: boolean, passable: boolean,
 *   beyond: boolean, dead: boolean, onward?: 'shut'|'open'|null,
 * }} facts
 *   The doors: `opened`, the first shutter is up or the run began beyond it; `lastUp`, the last
 *   shutter stands open; `closed`, it has come down. `onward`: null in a chapter that ends with
 *   it; else how the other shutter of its room stands, the one the way goes on by. `gear`: something still lies on the tables
 *   of the room behind the first shutter (owner's decision E-5). The zone: `atGate`, the survivor is in the
 *   zone the gate's control box stands in; `inEnd`, in the shelter the way ends in. The gate:
 *   its clock's state ('none' in a chapter without one), `hold` while the hold is on, `passable`
 *   from the step at which passing ends the hold. The survivor: `beyond` the gate; `dead`.
 * @returns {'none'|'gear'|'raise'|'go'|'start'|'hold'|'pass'|'end'|'close'|'north'|'bus'} a key of GOALS
 */
export function goalOf(facts) {
  if (facts.dead) return 'none';
  if (facts.closed) return facts.onward === 'shut' ? 'north' : facts.onward === 'open' ? 'bus' : 'none';
  if (!facts.opened) return facts.gear ? 'gear' : 'raise';
  if (facts.hold) return facts.passable ? 'pass' : 'hold';
  if (facts.inEnd && facts.lastUp) return 'close';
  // A gate whose clock runs without a hold has been passed: its leaves only finish their way.
  if (facts.gate !== 'none' && (facts.beyond || facts.gate === 'over' || facts.gate === 'running')) return 'end';
  if (facts.gate === 'idle' && facts.atGate) return 'start';
  return 'go';
}

/** The rows that stand beside the bus. */
const AT_BUS = new Set(['engine', 'wheel', 'driver', 'back', 'door', 'board']);

/**
 * Which named place is the next one ahead.
 * @param {Array<{metres: number}>} places  the named places in the order of the way
 * @param {number} metres   metres of the way behind the player
 * @param {number} held     the index this function gave last (-1: none yet)
 * @param {number} arrive   a place counts as reached this many metres before it
 * @param {number} back     and as ahead again only this many metres farther back
 * @returns {number} an index into `places` (the last one when none is ahead), -1 when there are none
 */
export function placeAhead(places, metres, held, arrive, back) {
  const last = places.length - 1;
  if (last < 0) return -1;
  let ahead = last;
  for (let i = 0; i <= last; i++) if (places[i].metres - metres > arrive) { ahead = i; break; }
  if (held < 0 || held <= ahead) return ahead;
  // The player has come back towards a place that was reached: it is named again only when
  // they are clearly short of it.
  let clearly = last;
  for (let i = 0; i <= last; i++) if (places[i].metres - metres > arrive + back) { clearly = i; break; }
  return Math.min(held, clearly);
}

/** The yaw of a view that looks along (dx, dz): the measure of player.yaw. */
export function yawAlong(dx, dz) {
  return Math.atan2(-dx, -dz);
}

/**
 * @param {object} ctx   the shared context (events, player)
 * @param {object} host  the frame of the run; the parts 'doors', 'gate', 'survivor' and 'items' are asked
 * @returns the part {name: 'guide', build, enter, leave, drop, step, snapshot}
 */
export function createGuide(ctx, host) {
  const H = CONFIG.campaign.hud;
  const G = CONFIG.campaign.events.gate;
  const events = ctx.events;
  const player = ctx.player;
  const byChapter = new Map();        // chapter -> what build() worked out for it
  let now = null;                     // that, for the chapter being played
  let film = null;                    // what its film wants in this step, or null
  let placeIndex = -1;                // the named place ahead, an index into now.places
  let goal = 'none';                  // what step() decided last
  let told = false;                   // 'campaign:goal' has been said in this run, and with what:
  let toldGoal = 'none';
  let toldPlace = null;
  let inside = false;                 // the survivor is in the chapter's last room (now.out)
  const facts = {
    opened: false, gear: false, lastUp: false, closed: false, atGate: false, inEnd: false,
    gate: 'none', hold: false, passable: false, beyond: false, dead: false, onward: null,
  };
  const dir = { x: 0, z: 0 };         // scratch of the route field's answer
  // The thing of the goal 'gear': the first of what is left on the tables, read anew each step.
  const driverThing = { x: 0, z: 0, id: null, mark: { x: 0, y: H.markThing, z: 0 } };       // whoever is to drive, on the ground
  const gearThing = { x: 0, z: 0, id: null, mark: { x: 0, y: 0, z: 0 } };

  function build(chapter) {
    const level = chapter.level;
    const required = level.route.filter((p) => !p.optional);
    const end = required[required.length - 1];
    const doors = host.part('doors');
    const chains = doors && doors.chains ? doors.chains(chapter) : [];
    const first = chains.find((c) => c.role === 'open' && c.zone === level.start.zone) || null;
    const last = chains.find((c) => c.role === 'close') || null;
    // Where the way goes on beyond the room of that shutter: the room's other one, and the bus.
    const north = last && last.zone !== end.zone ? chains.find((c) => c.role === 'open' && c.zone === last.zone) || null : null;
    const bus = level.events.find((e) => e.kind === 'bus') || null;
    // The shutter of the chapter's last room, where that is not the first that comes down behind the squad.
    const out = last ? chains.find((c) => c.role === 'close' && c !== last && c.zone === end.zone) || null : null;
    const event = level.events.find((e) => e.kind === 'gate' && e.door && level.doors[e.door]) || null;
    const places = required.filter((p) => p.zh && p.en).map((p) => ({ id: p.id, zh: p.zh, en: p.en, metres: p.metres, zone: p.zone }));
    // The place of the goal 'end': the room with the last shutter, the last named place in it.
    const endZone = last ? last.zone : end.zone;
    let endPlace = places.length - 1;
    for (let i = 0; i < places.length; i++) if (places[i].zone === endZone) endPlace = i;
    byChapter.set(chapter, {
      chapter,
      places,
      endPlace,
      startZone: level.start.zone,
      endZone,
      gateZone: event ? event.zone : null,
      first: first ? { door: level.doors[first.id], thing: thingAt(first.stand, first.id, first.x, H.markChain, first.z) } : null,
      last: last ? { door: level.doors[last.id], thing: thingAt(last.stand, last.id, last.x, H.markChain, last.z) } : null,
      north: north ? { door: level.doors[north.id], thing: thingAt(north.stand, north.id, north.x, H.markChain, north.z) } : null,
      out: out ? { door: level.doors[out.id], zone: out.zone, thing: thingAt(out.stand, out.id, out.x, H.markChain, out.z) } : null,
      bus: bus ? thingAt(bus, bus.id, bus.x, H.markBox, bus.z) : null,
      box: event ? thingAt(event, event.id, event.x, H.markBox, event.z) : null,
    });
  }

  /** A goal's own thing: where the hand goes, the use part's id of it, and the point a mark stands on. */
  function thingAt(hand, id, x, y, z) {
    return { x: hand.x, z: hand.z, id, mark: { x, y, z } };
  }

  /** The facts of this moment, read where they live: nothing is copied and nothing is made. */
  function read() {
    const run = host.run;
    const zone = run.zone;
    // The doors' own rule (src/campaign/doors.js): the road is open when the first shutter is
    // up, when the run began beyond it, and in a chapter that has none.
    facts.opened = !now.first || now.first.door.step > 0 || zone !== now.startZone;
    // What lies on the tables is asked only while the shutter is down: the items part lists it as `gear`
    // (null in a chapter that has no such room), the gun first.
    facts.gear = false;
    if (!facts.opened) {
      const items = host.part('items');
      const gear = items ? items.snapshot().gear : null;
      if (gear && gear.left.length > 0) {
        const next = gear.left[0];
        const lies = items.lying.find((t) => t.id === next.id);
        facts.gear = true;
        gearThing.x = next.x;
        gearThing.z = next.z;
        gearThing.id = next.id;
        gearThing.mark.x = next.x;
        gearThing.mark.y = (lies ? lies.y : 0) + H.markThing;
        gearThing.mark.z = next.z;
      }
    }
    facts.lastUp = !!now.last && now.last.door.step > 0;
    facts.closed = !!now.last && now.last.door.step === 0;
    facts.onward = now.north ? (now.north.door.step > 0 ? 'open' : 'shut') : null;
    facts.atGate = now.gateZone !== null && zone === now.gateZone;
    facts.inEnd = zone === now.endZone;
    const gate = host.part('gate');
    const clock = gate ? gate.clock : null;
    facts.gate = clock ? clock.state : 'none';
    facts.hold = !!clock && clock.hold === true;
    facts.passable = !!clock && clock.step >= G.passFrom;
    const side = gate ? gate.side : null;
    facts.beyond = !!side && ((side.alongX ? player.pos.z : player.pos.x) - side.edge) * side.sign >= (player.radius || 0);
    facts.dead = run.failed || player.alive === false;
    return facts;
  }

  /** The bus of this chapter as it says itself, or null; and whether whoever is to drive it lies on the ground. */
  const busNow = () => { const bus = now && now.bus ? host.part('bus') : null; return bus ? bus.snapshot() : null; };
  const driverOf = (bus) => { const id = bus ? bus.driver || bus.needs : null; return id ? host.squad.find((b) => b.id === id) || null : null; };

  function decide() {
    goal = goalOf(read());
    // A room on the way with no bus behind it: the way goes on.
    if (goal === 'bus' && !now.bus) goal = 'go';
    const part = host.part('film');
    film = part && goal !== 'none' ? part.goal() : null;
    inside = goal !== 'none' && !!now.out && host.run.zone === now.out.zone;
    if (inside) goal = now.out.door.step > 0 ? 'close' : 'none';
    else if (film) goal = `c2.${film.id}`;
    if (goal === 'bus') {
      const bus = busNow();
      const who = driverOf(bus);
      goal = goalAtBus(bus, !!who && who.alive !== false && !!who.downed) || goal;
    }
    placeIndex = goal === 'end' ? now.endPlace
      : goal === 'bus' || AT_BUS.has(goal) ? now.places.length - 1
      : placeAhead(now.places, host.run.metres, placeIndex, H.arrive, H.back);
  }

  function enter(chapter) {
    now = byChapter.get(chapter) || null;
    placeIndex = -1;
    goal = 'none';
    told = false;
    if (now) decide();
  }

  function leave() {
    now = null;
    film = null;
    inside = false;
    goal = 'none';
    placeIndex = -1;
    told = false;
  }

  function keyOf(id) {
    if (id === 'none') return null;
    return id === 'end' ? GOALS.end + now.chapter.id : GOALS[id] || FILM_GOALS[id];
  }

  function step() {
    if (!now) return;
    const before = goal;
    decide();
    const place = placeIndex >= 0 ? now.places[placeIndex].id : null;
    if (told && goal === toldGoal && place === toldPlace) return;
    const first = !told;
    told = true;
    toldGoal = goal;
    toldPlace = place;
    events.emit('campaign:goal', { id: goal, key: keyOf(goal), place, from: first ? null : before });
  }

  /** The goal's own thing: where the hand must go. */
  function thingOf(id) {
    if (id === 'gear') return gearThing;
    if (id === 'raise') return now.first ? now.first.thing : null;
    if (id === 'close') return inside ? now.out.thing : now.last ? now.last.thing : null;
    if (FILM_GOALS[id]) return film ? film.thing : null;
    if (id === 'north') return now.north ? now.north.thing : null;
    if (id === 'bus' || id === 'back' || id === 'board') return now.bus;
    if (id === 'driver') {
      const who = driverOf(busNow());
      if (!who) return null;
      driverThing.x = driverThing.mark.x = who.pos.x;
      driverThing.z = driverThing.mark.z = who.pos.z;
      driverThing.id = `mate:${who.id}`;
      return driverThing;
    }
    if (id === 'start') return now.box;
    return null;
  }

  function snapshot() {
    if (!now) return { id: 'none', key: null, args: {}, place: null, metres: 0, bearing: null, way: null, target: null };
    const id = goal;
    const place = placeIndex >= 0 ? now.places[placeIndex] : null;
    const metres = place ? Math.max(0, place.metres - host.run.metres) : 0;
    const thing = thingOf(id);
    const clock = id === 'hold' || id === 'pass' ? host.part('gate').clock : null;
    const seconds = clock ? Math.max(0, Math.ceil(clock.seconds - clock.elapsed - 1e-6)) : 0;
    let args;
    const bus = AT_BUS.has(id) ? busNow() : null;
    if (id === 'go' || id === 'end' || id === 'bus') args = { n: Math.max(1, Math.round(metres)) };
    else if (id === 'engine') args = { step: bus.n, steps: bus.of, seconds: Math.max(0, Math.ceil(bus.next - 1e-6)) };
    else if (id === 'back') args = { step: bus.n, steps: bus.of };
    else if (id === 'door') args = { seconds: Math.max(0, Math.ceil(bus.next - 1e-6)) };
    else if (id === 'wheel' || id === 'driver') args = { who: bus.driver || bus.needs };
    else if (id === 'hold') args = { step: clock.step, steps: G.steps, seconds };
    else if (id === 'pass') args = { seconds };
    else if (FILM_GOALS[id] && film) args = { n: Math.max(1, Math.round(film.n)) };
    else args = {};

    const px = player.pos.x;
    const pz = player.pos.z;
    const way = now.chapter.fields.route.sampleDir(px, pz, dir) && (dir.x !== 0 || dir.z !== 0) ? yawAlong(dir.x, dir.z) : null;
    let bearing = null;
    if (id !== 'none' && id !== 'hold' && id !== 'engine' && id !== 'wheel' && id !== 'door') {
      const dx = thing ? thing.x - px : 0;
      const dz = thing ? thing.z - pz : 0;
      // (What the film wants is gone straight to over open ground; the way to the storehouse is not.)
      if (thing && (FILM_GOALS[id] ? film.direct : dx * dx + dz * dz <= H.straight * H.straight)) {
        if (dx !== 0 || dz !== 0) bearing = yawAlong(dx, dz);
      } else {
        bearing = way;
      }
    }
    return {
      id, key: keyOf(id), args,
      place: place ? { id: place.id, zh: place.zh, en: place.en } : null,
      metres, bearing, way,
      target: thing ? { x: thing.x, z: thing.z, id: thing.id, mark: { x: thing.mark.x, y: thing.mark.y, z: thing.mark.z } } : null,
    };
  }

  return { name: 'guide', build, enter, leave, drop: (chapter) => byChapter.delete(chapter), step, snapshot };
}
