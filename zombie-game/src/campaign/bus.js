// A part of a campaign run (src/campaign/index.js): the Route 13 bus in the yard behind the
// waiting hall, and the event the chapter ends with (design 2.7, 3.5): it is started, its starter
// motor fails four times and catches at the fifth, its door opens, and whoever can gets in.
//
// The level says that there is a bus: an event of the kind 'bus', whose place is where the hand
// goes to its front door. A chapter without one (the form that ends in the waiting hall,
// CONFIG.campaign.yard 0) has no such event, and this part then does nothing at all. The numbers
// are CONFIG.campaign.bus.
//
//   waiting   the bus stands dark. USE at its front door, held, begins it (never standing still)
//   seat      somebody has to get to the wheel: the first who lives, in the order DRIVERS. They run
//             to the door, and are in. Whoever lies on the ground drives nothing: at the door USE
//             then says who has to be lifted first; and when it happens on the way, the key waits
//   trying    a hand is at the key: it is turned at each of `tries`, and the last one catches.
//             When no companion lives the player has turned the key and left it turned: the same
//             clock, with nobody at the wheel
//   open      the engine runs and the door stands open. There is no hurry but the yard's
//   leaving   the player is in. Those on their feet have board.max seconds to follow
//   left      the bus leaves: the run is over and its result fixed (depart(), end()), and what is
//             still to be seen of it is the scene of src/campaign/busout.js
//
// The clock (stepBus, a pure function with its table of cases in test/campaign-bus.test.js) counts
// from the hand at the door in the game's own seconds. It waits in two cases, and only until the
// engine runs: at a try whose moment has come while nobody is at the wheel, and for as long as the
// player is not by the bus (by() below): farther than `near` metres from the door, or in the hall. That
// second rule is why the hall is no hiding place: nothing is lost there, and nothing is won. The fuse
// box on the hall's outer wall is within it: whoever lights the yard again does not stop the clock.
//
// Who drives is not in the yard: nothing hunts them, nothing harms them, they fire nothing. In
// the squad's list their body is `aboard` and not `alive` (src/campaign/squad.js, board()), which
// every rule that asks who is about already reads as "not here"; their record among the survivors
// stays that of somebody on their feet. One case brings them out again: the player lies on the
// ground and nobody else could come. Then they get out, lift the player, and go back.
//
// The infected come by the director's hold, as at the gate (src/campaign/pacing.js); what this
// event asks of it is `hold`. And from the second `snuffer` of the clock on it asks for the Lamp-Snuffer
// (src/campaign/specials.js: call), once a start, whatever became of the one on the way: it goes for the
// yard's four lamps, and hurts nobody. When the engine has caught before there was a fair place for it
// to come from, it is not asked for any more.
//
// What leaves this part: 'campaign:bus' {phase, n, of, who, x, z} (src/events.js) and snapshot():
// {state, n, of, t, next, caught, waits, driver, wheel, aboard, needs}; and in the result of a run that ends
// here `view: 'bus'`, `aboard` and `left`, the ids of who left with it and who did not.
import { CONFIG } from '../config.js';
import { getLanguage } from '../i18n.js';
import { createBusOut } from './busout.js';

const VERB_START = 'campaign.use.start';
const VERB_START_ALONE = 'campaign.use.key';
const VERB_BOARD = 'campaign.use.bus';
const VERB_BOARD_WITHOUT = 'campaign.use.without';
const REFUSE_DRIVER = 'campaign.use.driver';

/** Who takes the wheel, the first of them who lives: the one who knows this bus, then the others. */
export const DRIVERS = ['zhou', 'hui', 'shitou'];

/** What the board over the windscreen says while the engine will not start: {n} of {of} tries. */
export const BOARD_WORDS = {
  zh: (n, of) => `发动中 ${n}/${of}`,
  en: (n, of) => `START ${n}/${of}`,
};

const SLACK = 1e-9;            // seconds of slack, so that sixty steps of a sixtieth are a second
const DOOR_FOR_SEAT = 3.5;     // metres from the door at which it opens for whoever is to drive
const DIPS = [0.05, 0.25, 0.4, 0.5, 0.75, 1.25];   // seconds of a failing try at which the lamp inside goes off, on, off, ...
const SHAKE_TRY = 2;           // how hard a failing try shakes the bus, and what the running engine does
const SHAKE_RUNS = 0.8;

/** The event's record before anybody has touched the door. */
export function createBusClock() {
  return resetBusClock({});
}

export function resetBusClock(c) {
  c.state = 'waiting';
  c.t = 0;                     // seconds since the hand at the door
  c.n = 0;                     // tries made
  c.caught = false;            // the engine runs
  c.in = 0;                    // seconds since the player got in
  c.waits = null;              // why the clock stands: null | 'wheel' | 'far'
  return c;
}

/** Seconds to the next try, or to the door's opening once the engine runs. */
export function busNext(B, c) {
  const at = c.caught ? B.open : B.tries[c.n];
  return Math.max(0, at - c.t);
}

/**
 * One step of the clock.
 * @param {object} B    CONFIG.campaign.bus
 * @param {object} c    a record of createBusClock(); it is written
 * @param {number} dt
 * @param {boolean} hand  somebody is at the wheel, or nobody is needed there
 * @param {boolean} near  the player is by the bus (by() of the part)
 * @returns {{try: number, caught: boolean, door: boolean}} what happened in this step: the number of
 *   the try that was made (0: none), whether it caught, whether the door opens. Reused by the next call
 */
export function stepBus(B, c, dt, hand, near) {
  ticked.try = 0;
  ticked.caught = false;
  ticked.door = false;
  if (c.state === 'leaving') { if (dt > 0) c.in += dt; return ticked; }
  if (c.state !== 'seat' && c.state !== 'trying') return ticked;
  c.state = hand ? 'trying' : 'seat';
  c.waits = null;
  if (!(dt > 0)) return ticked;
  if (!c.caught) {
    if (!near) { c.waits = 'far'; return ticked; }
    const at = B.tries[c.n];
    c.t += dt;
    if (c.t < at - SLACK) return ticked;
    if (!hand) { c.t = at; c.waits = 'wheel'; return ticked; }
    c.n += 1;
    ticked.try = c.n;
    if (c.n >= B.tries.length) { c.caught = true; ticked.caught = true; }
    return ticked;
  }
  c.t += dt;
  if (c.t >= B.open - SLACK) { c.state = 'open'; ticked.door = true; }
  return ticked;
}
const ticked = { try: 0, caught: false, door: false };

/**
 * What the director has to know while the event runs, in the form of gateHold (src/campaign/pacing.js).
 * Written into `hold`. With the door open fewer come: the crowd stays, the refill is openRefill.
 * @param {object} B      CONFIG.campaign.bus
 * @param {object} c      the clock's record
 * @param {boolean} solo  the numbers of a survivor alone (B.hold.solo of the crowd)
 */
export function busHold(B, c, solo, hold = {}) {
  const H = B.hold;
  const share = solo ? H.solo : 1;
  const open = c.state === 'open' || c.state === 'leaving';
  hold.id = 'bus';
  hold.rise = Math.min(1, c.t / B.open);
  hold.awake = hold.awake || [0, 0];
  hold.awake[0] = Math.round(H.awake[0] * share);
  hold.awake[1] = Math.round(H.awake[1] * share);
  // The starter motor's howl is what calls them: they come after a try, and in the last `breath`
  // seconds before the next nobody is sent, so that there is a moment to reload, to lift somebody
  // and to look round. (Not for a player who has gone away from the bus: the clock waits for them.)
  const calm = !c.caught && c.waits !== 'far' && busNext(B, c) <= H.breath + SLACK;
  hold.refill = open || c.caught ? H.openRefill : calm ? 0 : H.refill;
  hold.runners = open ? 0 : H.runners;
  hold.sides = ENTRY;
  // A try calls runners; the one that catches calls none: the door is about to open.
  hold.notices = Math.min(c.n, B.tries.length - 1);
  hold.perNotice = Math.round(H.perTry * share);
  hold.noticeSide = 'entry';
  hold.big = H.brute > 0 && c.n >= H.brute ? 1 : 0;
  return hold;
}
const ENTRY = Object.freeze({ entry: 1 });

/**
 * @param {object} ctx   the shared context
 * @param {object} host  the frame of the run; the part 'use' must stand before this one in the list
 * @returns the part {name: 'bus', build, enter, leave, step, end, snapshot} and, for other parts:
 *   hold        what the director is to do now (pacing.js, `inputs.hold`), or null
 *   clock       the event's record (read it), or null in a chapter without a bus
 *   posts       while the engine will not start and with the door open: {left, right, x, z}: the
 *               level's places for the companions' slots, and the door they stand round; else null
 *   wanted(id)  where a companion has to run now, as an errand of src/campaign/squad.js ({x, z, run,
 *               ...}): to the door, to drive or to get in; or null
 *   driver      who is to drive or drives: a companion's id; null: nobody has begun, or nobody can
 *   aboard      the ids of who is in, the player 'you' among them
 *   place       {x, z} of the door, or null
 *   by(x, z)    whether that place is by the bus: in the yard, within B.near metres of the door
 */
export function createBusDoor(ctx, host) {
  const B = CONFIG.campaign.bus;
  const R = CONFIG.campaign.rules;
  const events = ctx.events;
  const player = ctx.player;
  const byChapter = new Map();        // chapter -> {event, stand, errands}, for a chapter that has a bus
  let now = null;                     // that of the chapter being played, or null
  const clock = createBusClock();
  const hold = {};
  let driver = null;                  // the companion who is to drive, or drives
  let alone = false;                  // nobody could: the player left the key turned
  let onWay = 0;                      // seconds the driver has been on the way to the door
  let door = 0;                       // how far the front door is folded back, and
  let since = Infinity;               // the seconds since the last try that failed
  let asked = false;                  // the Lamp-Snuffer was asked for
  const aboard = [];
  let left = null;                    // who was left, once the bus has gone

  const out = createBusOut(ctx, host);  // the scene the run ends with

  const world = () => (host.chapter ? host.chapter.world.bus : null);
  const squad = () => host.part('squad');
  const bodyOf = (id) => host.squad.find((b) => b.id === id) || null;
  const lives = (b) => !!b && (b.aboard === true || b.alive !== false);
  const stands = (b) => !!b && b.alive !== false && !b.downed;

  /** The first who lives in the order of DRIVERS, or null. */
  function firstDriver() {
    for (const id of DRIVERS) if (lives(bodyOf(id))) return id;
    return null;
  }

  /** Whoever would take the wheel lies on the ground: their id, or null. */
  function needed() {
    const id = firstDriver();
    const b = bodyOf(id);
    return b && b.downed ? id : null;
  }

  /** The companions who lie on the ground now, by id, in the squad's order. */
  function lying() {
    let ids = '';
    for (let i = 1; i < host.squad.length; i++) {
      const b = host.squad[i];
      if (b.alive !== false && b.downed) ids += (ids ? ',' : '') + b.id;
    }
    return ids;
  }

  function tell(phase, who) {
    events.emit('campaign:bus', { phase, n: clock.n, of: B.tries.length, who: who || null, x: now.event.x, z: now.event.z });
  }

  function build(chapter) {
    const event = chapter.level.events.find((e) => e.kind === 'bus') || null;
    if (!event) return;
    // Where a companion runs to: before the door, on ground the path grids know.
    const posts = { ...event.posts, x: event.x, z: event.z };
    const errand = () => ({ x: 0, z: 0, k: -1, run: true, body: null, door: true });
    byChapter.set(chapter, { event, posts, errands: { zhou: errand(), hui: errand(), shitou: errand() } });
    const use = host.part('use');
    if (!use) return;
    use.offer({
      id: event.id, kind: 'event', x: event.x, z: event.z, time: R.eventUseTime, still: false,
      get verb() {
        if (clock.state === 'open') return lying() ? VERB_BOARD_WITHOUT : VERB_BOARD;
        return firstDriver() ? VERB_START : VERB_START_ALONE;
      },
      // Whom the prompt names: who is to drive; with the door open, whoever still lies on the ground.
      get who() { return (clock.state === 'open' ? lying() : firstDriver()) || null; },
      on: () => host.chapter === chapter && host.playing && (clock.state === 'waiting' || clock.state === 'open'),
      blocked() {
        if (clock.state !== 'waiting') return null;
        return needed() ? REFUSE_DRIVER : null;
      },
      done() { if (clock.state === 'open') getIn(); else start(); },
    }, chapter);
  }

  function clear() {
    resetBusClock(clock);
    driver = null;
    alone = false;
    onWay = 0;
    door = 0;
    since = Infinity;
    asked = false;
    aboard.length = 0;
    left = null;
  }

  function enter(chapter) {
    now = byChapter.get(chapter) || null;
    clear();
    out.drop();
    if (now && chapter.world.bus) chapter.world.bus.reset();
  }

  function leave() {
    out.drop();
    if (now && host.chapter && host.chapter.world.bus) host.chapter.world.bus.reset();
    clear();
    now = null;
  }

  /** The hand at the door: somebody is sent to the wheel. */
  function start() {
    clock.state = 'seat';
    send(firstDriver());
  }

  /** The wheel is `id`'s from now on (null: nobody is left who could, and the key is left turned). */
  function send(id) {
    driver = id;
    alone = id === null;
    onWay = 0;
    if (alone) clock.state = clock.state === 'seat' ? 'trying' : clock.state;
    tell('seat', id);
  }

  const seated = () => alone || aboard.includes(driver);

  /** A companion is in: out of the yard, and in the list of who leaves. */
  function takeIn(id) {
    if (aboard.includes(id) || !squad().board(id)) return;
    aboard.push(id);
    onWay = 0;
    tell('board', id);
  }

  /** The player lies on the ground, and nobody but this companion could come. */
  function onlyOne(id) {
    if (!player.downed || !player.alive) return false;
    for (let i = 1; i < host.squad.length; i++) if (host.squad[i].id !== id && stands(host.squad[i])) return false;
    return true;
  }

  /** Who drives gets out again: they stand before the door, and lift by the squad's own rules. */
  function getOut() {
    const i = aboard.indexOf(driver);
    if (i < 0 || !squad().alight(driver, now.event.x, standZ())) return;
    aboard.splice(i, 1);
    onWay = 0;
    if (clock.state === 'trying') clock.state = 'seat';
    tell('seat', driver);
  }

  /** The z of the ground before the door: a step off its leaves, on the side the hand goes to it from. */
  function standZ() { return now.event.z + 0.9; }

  const metresTo = (b) => Math.hypot(b.pos.x - now.event.x, b.pos.z - now.event.z);

  function wanted(id) {
    if (!now || !host.playing) return null;
    const b = bodyOf(id);
    if (!stands(b)) return null;
    const leaving = clock.state === 'leaving';
    const drives = id === driver && !clock.caught && (clock.state === 'seat' || clock.state === 'trying') && !onlyOne(id);
    if (!leaving && !drives) return null;
    const e = now.errands[id];
    if (!e) return null;
    e.x = now.event.x;
    e.z = standZ();
    // Nobody walks through a player who stands at the door: whoever is to drive goes by their side.
    if (!leaving && Math.hypot(player.pos.x - e.x, player.pos.z - e.z) < 1.5) e.x += b.pos.x < player.pos.x ? -1.4 : 1.4;
    e.body = leaving ? player : null;
    return e;
  }

  // ---- the end ----------------------------------------------------------------------------------

  /** USE at the open door: the player is in, and the last seconds run. */
  function getIn() {
    clock.state = 'leaving';
    clock.in = 0;
    aboard.push('you');
    player.yaw = (now.event.seat.yaw * Math.PI) / 180;
    player.pitch = 0;
    tell('board', 'you');
  }

  /**
   * The player is in: their body stands before the open door, where nothing harms it
   * (src/campaign/survivor.js asks `safe`), and their eyes are inside, free to look about.
   */
  function keepIn() {
    player.pos.x = now.event.x;
    player.pos.z = standZ();
    player.vel.set(0, 0, 0);
    if (!ctx.camera || !ctx.camera.position) return;
    const seat = now.event.seat;
    ctx.camera.position.set(seat.x, seat.y + CONFIG.player.eyeHeight, seat.z);
  }

  /**
   * The bus leaves: the run ends here, with the result (end() below), before anything of the way out is
   * seen. The scene is begun there and stepped by main.js, so that no picture stands between the
   * player and what they have won, and a page that draws nothing ends in the same step as ever.
   */
  function depart() {
    clock.state = 'left';
    left = [];
    for (let i = 1; i < host.squad.length; i++) if (!aboard.includes(host.squad[i].id)) left.push(host.squad[i].id);
    tell('leave', driver);
    host.finish();
  }

  function stepLeaving() {
    keepIn();
    let waits = false;
    for (let i = 1; i < host.squad.length; i++) {
      const b = host.squad[i];
      if (aboard.includes(b.id)) continue;
      if (stands(b)) {
        // (A lift that has begun is finished, for as long as the bus waits at all.)
        if (clock.in >= B.board.max - SLACK || (metresTo(b) <= B.seat.reach && !squad().lifts(b.id))) takeIn(b.id);
        else waits = true;
      }
    }
    if (clock.in >= B.board.min - SLACK && (!waits || clock.in >= B.board.max - SLACK)) depart();
  }

  // ---- the step ---------------------------------------------------------------------------------

  function step(dt) {
    if (!now) return;
    if (clock.state !== 'waiting' && clock.state !== 'left') {
      if (clock.state !== 'leaving') wheel(dt);
      const r = stepBus(B, clock, dt, seated(), by(player.pos.x, player.pos.z));
      since += dt;
      if (r.try) {
        since = 0;
        tell('try', driver);
        if (r.caught) { tell('catch', driver); askSnuffer('callOff'); }
      }
      if (r.door) tell('door', driver);
      if (!asked && !clock.caught && clock.t >= B.snuffer) { asked = true; askSnuffer('call'); }
    }
    draw(dt);
    if (clock.state === 'leaving') stepLeaving();
  }

  /** Is a place by the bus: in the yard, and not farther from the door than its porch? */
  function by(x, z) {
    if (Math.hypot(x - now.event.x, z - now.event.z) > B.near) return false;
    const zone = host.chapter.level.zoneAt(x, z);
    return !!zone && zone.id === now.event.zone;
  }

  /** Who is at the wheel, or on the way to it. */
  function wheel(dt) {
    if (!alone && !lives(bodyOf(driver))) send(firstDriver());
    if (alone) return;
    if (aboard.includes(driver)) { if (onlyOne(driver)) getOut(); return; }
    if (clock.state === 'open' || clock.caught) return;      // the engine runs: they stay with the others until all get in
    const b = bodyOf(driver);
    if (!wanted(driver) || squad().lifts(driver)) return;     // (a lift they have begun comes first)
    onWay += dt;
    if (metresTo(b) <= B.seat.reach || (onWay >= B.seat.late && !squad().inView(b.pos.x, b.pos.z))) takeIn(driver);
  }

  /** The Lamp-Snuffer is wanted in the yard ('call'), or is no more ('callOff'). A run that has none of the three answers no. */
  function askSnuffer(what) {
    const specials = host.part('specials');
    if (specials) specials[what]('snuffer', now.event.zone);
  }

  /** The bus as the event has it: its door, its lamps, the engine's shake, the words on its board. */
  function draw(dt) {
    const bus = world();
    if (!bus) return;
    const runs = clock.state !== 'waiting';
    const b = driver && !aboard.includes(driver) && clock.state === 'seat' ? bodyOf(driver) : null;
    const want = clock.state === 'open' || clock.state === 'leaving' || clock.state === 'left' || (b && stands(b) && metresTo(b) < DOOR_FOR_SEAT) ? 1 : 0;
    const by = dt / B.slide;
    door = want > door ? Math.min(want, door + by) : Math.max(want, door - by);
    bus.setDoor(door);
    const trying = runs && !clock.caught && since < B.tryTime;
    let lit = runs && (seated() || clock.caught);
    if (trying) for (const s of DIPS) if (since >= s) lit = !lit;
    bus.setCabin(lit);
    bus.setLights(clock.caught);
    bus.setWarning(clock.state === 'open' || clock.state === 'leaving');
    bus.setShake(clock.caught ? SHAKE_RUNS : trying ? SHAKE_TRY * (1 - since / B.tryTime) : 0);
    const words = BOARD_WORDS[getLanguage() === 'en' ? 'en' : 'zh'];
    bus.setBoard(runs && !clock.caught ? words(clock.n, B.tries.length) : null);
  }

  /** The chapter was finished at the bus: the last picture is of it, and the result says who left with it. */
  function end(result) {
    if (!now) return;
    if (!result.done) return;
    result.view = 'bus';
    if (left === null) return;
    result.aboard = aboard.slice();
    result.left = left.slice();
    out.begin();
  }

  function snapshot() {
    if (!now) return { state: 'none', n: 0, of: 0, t: 0, next: 0, caught: false, waits: null, driver: null, wheel: false, aboard: [] };
    const running = clock.state === 'seat' || clock.state === 'trying';
    return {
      state: clock.state, n: clock.n, of: B.tries.length, t: clock.t, next: running ? busNext(B, clock) : 0,
      caught: clock.caught, waits: clock.waits, driver, wheel: clock.state !== 'waiting' && seated(), aboard: aboard.slice(),
      // Who has to be lifted before anybody can start it (the door says so too, REFUSE_DRIVER).
      needs: clock.state === 'waiting' ? needed() : null,
    };
  }

  return {
    name: 'bus',
    build, enter, leave, step, end, snapshot, wanted, by,
    drop(chapter) { byChapter.delete(chapter); out.forget(); },
    scene: out,
    get clock() { return now ? clock : null; },
    get seat() { return now ? now.event.seat : null; },
    get hold() { return now && clock.state !== 'waiting' && clock.state !== 'left' ? busHold(B, clock, !!host.solo, hold) : null; },
    get posts() { return now && (clock.state === 'seat' || clock.state === 'trying' || clock.state === 'open') ? now.posts : null; },
    get driver() { return driver; },
    get aboard() { return aboard; },
    get left() { return left; },
    /** Nothing harms the player: they are in. */
    get safe() { return clock.state === 'leaving' || clock.state === 'left'; },
    get place() { return now ? now.event : null; },
  };
}
