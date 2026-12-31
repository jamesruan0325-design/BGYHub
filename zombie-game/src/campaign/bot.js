// The campaign's test bots (window.__game.debug.bot = true during a campaign run). The harness
// (tools/campaign-sim.mjs) and the proof rig drive chapters with them.
//
// Which bot plays is window.__game.campaign.botKind (owner's decisions B-11 and B-19):
//
//   'shooter'  a practised mouse player: walks the route, fights what is awake and in sight, keeps
//              its distance, reloads, deals with Standers on its way as a careful person would,
//              steps aside for what lies near its way, holds the gun that suits the moment and
//              uses its medicine (the default)
//   'idle'     walks the route and never fires. It takes what it walks over, as anybody does,
//              and never uses medicine
//   'thumbs'   a phone player with two thumbs: the shooter's habits, played through the touch
//              controls and nothing else (src/campaign/bot/thumbs.js). Only on a page that has
//              touch controls; on any other it does nothing at all. A try that failed it takes
//              up again itself, as a person does: two seconds on the failed screen, then a thumb
//              on its first button (owner's decision D-22), for as long as debug.bot is on
//
// All work what the way is shut by: the chains of the shutters (standing still beside them), the
// gate's control box (the use control, held), the hold at the gate, the last shutter, and in a
// chapter that goes on to the bus yard the room's other shutter and the door of the bus, by which
// they then hold until it opens (src/campaign/bot/bus.js). One that is
// down does what a person on the ground can: it crawls, shoots with the pistol and uses its box;
// it does not make for a chain or the control box (owner's decision B-24). Beside companions
// who can lift, it lies still for them instead and keeps its box; and the shooter and the phone
// player go to a companion who is on the ground and stand beside them (src/campaign/bot/mates.js).
//
// A bot has a BODY: the hands the habits' wishes go through. The shooter and the idle bot have
// the keys and the mouse (createKeys below): they write ctx.input.state before the player moves
// and turn the player's view, no faster than a wrist does. The phone player has two thumbs,
// which write nothing and turn nothing: every wish becomes touch events on the page's own
// controls. A habit never touches the controls itself; it asks `me`.
//
// A bot is a LIST OF HABITS, each in a file of its own under src/campaign/bot/, tried in the
// order of HABITS below at every step. A stage that teaches the bots something adds a file and
// one line.
//
//   A habit is what its factory returns: createX(ctx, me) -> {
//     name,
//     reset?()        a run begins
//     rest?()         a habit tried before it took this step
//     step(dt)        true: the habit has decided what the body does in this step, and the
//                     habits after it are not tried. false: it had nothing to do, or only did
//                     something on the side (pressed reload), and the next habit is tried
//   }
//   `me` is the body and the senses the habits share (see createBot below): what the bot has
//   noticed, where it looks, how it turns and walks. A habit reads the game through `me` and
//   works the controls through it, so every habit has the limits of the body that plays:
//     turn(yaw, pitch, dt, mark?)  the view toward a direction (mark: the zombie or thing aimed at)
//     walk(wx, wz, sprint?)        the legs, in a direction of the world;  stop(): stand
//     pull(mark?), hold(mark?)     the trigger: one press, or held for this step
//     onMark(left, within, mark?)  is the view on what it aims at (`left`: what turn() returned)
//     aimError(own)                the spread of a habit's own aiming error, in radians
//     reload(), gun(index), sights(), use(), heal()   the other controls, for this step
//
// A bot is a player with human limits: it sees only what is in its field of view and not behind
// a wall, hears what is close, notices a thing a moment after it could, turns at a finite rate
// and misses. Those limits are the numbers below; each habit's own numbers are at the top of its
// file. They describe a person and are never tuned to make a band pass.
import { angleDelta, clamp, mulberry32 } from '../mathutil.js';
import { createLevelNav } from './level.js';
import { createReload } from './bot/reload.js';
import { createMedicine } from './bot/medicine.js';
import { createHands } from './bot/hands.js';
import { createSpeaker } from './bot/speaker.js';
import { createFight } from './bot/fight.js';
import { createCareful } from './bot/careful.js';
import { createTake } from './bot/take.js';
import { createChain } from './bot/chain.js';
import { createGate } from './bot/gate.js';
import { createBoard, createBusHabit } from './bot/bus.js';
import { createWalk } from './bot/walk.js';
import { createLie, createLift } from './bot/mates.js';
import { createMole } from './bot/mole.js';
import { createGong } from './bot/gong.js';
import { createFuse } from './bot/fuse.js';
import { createFilmHabit, createWayRound } from './bot/film.js';
import { createThumbs, LIMITS as THUMBS } from './bot/thumbs.js';
import { CONFIG } from '../config.js';
import { isShy, isUnder } from '../minds.js';

/** The habits in the order they are tried, and which bots have each. */
export const HABITS = [
  { make: createReload, bots: ['shooter', 'thumbs'] },
  { make: createMedicine, bots: ['shooter', 'thumbs'] },
  { make: createHands, bots: ['shooter', 'thumbs'] },
  // The ground cracks under its feet, or the Mole has it or a companion by the legs: before any fight.
  { make: createMole, bots: ['shooter', 'thumbs'] },
  { make: createSpeaker, bots: ['shooter', 'thumbs'] },
  // The bus stands open (src/campaign/bot/bus.js): it gets in, and does not stay for one more infected.
  { make: createBoard, bots: ['shooter', 'thumbs'] },
  // Out of the Gong-Beater's light, and behind it when it has gone by (nothing awake at arm's length).
  { make: createGong, bots: ['shooter', 'thumbs'] },
  { make: createFight, bots: ['shooter', 'thumbs'] },
  { make: createCareful, bots: ['shooter', 'thumbs'] },
  // Beside companions (src/campaign/bot/mates.js): on the ground it waits for the one who comes;
  // on its feet it goes to one of them who is on the ground, when nothing awake is near.
  { make: createLie, bots: ['shooter', 'idle', 'thumbs'] },
  { make: createLift, bots: ['shooter', 'thumbs'] },
  // The street is lit again before anything is looked for in it (src/campaign/bot/fuse.js).
  { make: createFuse, bots: ['shooter', 'thumbs'] },
  // A thing that lies near comes before a chain or the gate: the table is emptied before the
  // shutter goes up, and the errand is over in a few seconds either way.
  { make: createTake, bots: ['shooter', 'thumbs'] },
  // What the film of a chapter that plays before a sheet wants done (src/campaign/bot/film.js): before a
  // chain, since its shutters do not move while the generator stands still.
  { make: createFilmHabit, bots: ['shooter', 'idle', 'thumbs'] },
  { make: createChain, bots: ['shooter', 'idle', 'thumbs'] },
  { make: createGate, bots: ['shooter', 'idle', 'thumbs'] },
  { make: createBusHabit, bots: ['shooter', 'idle', 'thumbs'] },
  { make: createWalk, bots: ['shooter', 'idle', 'thumbs'] },
];
export const BOT_KINDS = ['shooter', 'idle', 'thumbs'];

const SENSE_BEAT = 0.1;        // seconds between two looks around: nobody takes in a street every frame
const VIEW_HALF_ANGLE = 0.93;  // radians either side of where it looks: the page's picture is about 107 degrees wide
const SEE_RANGE = 40;          // metres at which a body is made out at night
const HEAR_RANGE = 7;          // metres at which an awake zombie is heard, wherever it is
const REACTION = 0.3;          // seconds between a thing being there to notice and the bot acting on it (the mouse player)
const FORGET = 1.5;            // seconds a zombie that went out of sight is still reckoned with
const TURN_RATE = 4.5;         // radians a second: as fast as the view comes round
const TURN_GAIN = 12;          // 1/s: how eagerly it closes the last of an angle (no overshoot)

/**
 * The keys and the mouse: the body of the shooter and of the idle bot. It writes ctx.input.state
 * before the player moves and turns the player's view itself, at a wrist's rate.
 */
function createKeys(ctx, stats) {
  let pulled = false;          // the trigger was pulled in this step
  let pulledBefore = false;    // and in the step before

  return {
    reset() {
      pulled = false;
      pulledBefore = false;
    },
    /** A step begins: every key is up and the mouse lies still until a habit says otherwise. */
    begin() {
      const st = ctx.input.state;
      // The finger is up unless a habit pulls in this step; a pull lasts one step.
      pulledBefore = pulled;
      pulled = false;
      st.fire = false;
      st.ads = false;
      st.sprint = false;
      st.use = false;
      st.heal = false;
      st.moveX = 0;
      st.moveY = 0;
      // The touch page's aim help writes a pull into the look values (src/input.js); this body aims by
      // itself, and left in, the pull would make the same seed play differently on the two pages.
      st.lookX = 0;
      st.lookY = 0;
    },
    end() {},
    /** Nobody plays (no chapter, or the player is dead): the keys were let go in begin(). */
    idle() {},
    turn(yaw, pitch, dt) {
      const p = ctx.player;
      const dy = angleDelta(p.yaw, yaw);
      const dp = pitch - p.pitch;
      const most = TURN_RATE * dt;
      const k = Math.min(1, TURN_GAIN * dt);
      const sy = clamp(dy * k, -most, most);
      const sp = clamp(dp * k, -most, most);
      p.yaw += sy;
      p.pitch = clamp(p.pitch + sp, -1.5, 1.5);
      return Math.hypot(dy - sy, dp - sp);
    },
    walk(wx, wz, sprint) {
      // The player's own rule: forward is (-sin yaw, -cos yaw), right is (cos yaw, -sin yaw).
      const sin = Math.sin(ctx.player.yaw);
      const cos = Math.cos(ctx.player.yaw);
      const st = ctx.input.state;
      st.moveX = wx * cos - wz * sin;
      st.moveY = -wx * sin - wz * cos;
      st.sprint = !!sprint;
    },
    stop() {
      ctx.input.state.moveX = 0;
      ctx.input.state.moveY = 0;
    },
    /** One pull of the trigger: a semi-automatic fires on the press, so the finger comes up in between. */
    pull() {
      if (pulled || pulledBefore) return false;
      ctx.input.state.fire = true;
      pulled = true;
      stats.shots += 1;
      return true;
    },
    /** The trigger held down for this step: what an automatic is fired with. A new press counts as one pull. */
    hold() {
      ctx.input.state.fire = true;
      if (!pulled && !pulledBefore) stats.shots += 1;
      pulled = true;
      return true;
    },
    onMark(left, within) { return left <= within; },
    aimError(own) { return own; },
    reload() { ctx.input.state.reloadPressed = true; },
    gun(index) { ctx.input.state.switchTo = index; },
    sights() { ctx.input.state.ads = true; },
    use() { ctx.input.state.use = true; },
    heal() { ctx.input.state.heal = true; },
  };
}

/**
 * @param {object} ctx  the shared context (input, player, zombies, world, weapons, rng)
 * @param {() => ({fields: object, level: object} | null)} chapter  the chapter being played, or null
 * @param {() => string} [kind]  which bot plays now ('shooter' when absent or unknown)
 * @returns {{step: (dt: number) => void, reset: () => void, stats: object, me: object}}
 *   step   one simulation step, before the player moves. reset: a run begins.
 *   stats  {stuck, shots, sniped, gaveUp, backed, reloads, heals, swaps, took, habit, seconds, thumbs}:
 *          how often it found itself not getting on and stepped aside, trigger pulls, shots at
 *          sleeping Standers, steps spent backing off, reloads asked for, medicine boxes it began
 *          to use, guns it changed to, things it went for and got, the name of the habit that had
 *          the last step, the seconds each habit had the step ('' when none had), and what the
 *          phone player's thumbs did (src/campaign/bot/thumbs.js; empty for the other bots)
 */
export function createBot(ctx, chapter, kind = () => 'shooter') {
  const stats = { stuck: 0, shots: 0, sniped: 0, gaveUp: 0, backed: 0, reloads: 0, heals: 0, swaps: 0, took: 0, habit: '', seconds: {}, thumbs: {} };
  const origin = { x: 0, y: 0, z: 0, set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; } };
  const ray = { x: 0, y: 0, z: 0 };
  const head = { x: 0, y: 0, z: 0, set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; } };
  const memory = new Map();    // zombie -> {first, last}: when it was first and last there to notice
  const way = { x: 0, z: 0 };
  let errands = null;          // the path grid of goTo(), made at the first errand of a run
  let errandsOf = null;        // the level it was made for
  let rand = mulberry32(1);
  let seeded = false;
  let clock = 0;
  let senseIn = 0;
  // The two bodies. Which one plays is decided at every step, with the kind of bot.
  const keys = createKeys(ctx, stats);
  let body = keys;

  // The body and the senses, shared by the habits.
  const me = {
    ctx, stats,
    /** The chapter being played: {fields, level}. */
    chapter: null,
    /** Which bot plays: 'shooter' | 'idle'. */
    kind: 'shooter',
    /** Seconds this bot has played in this run. */
    get time() { return clock; },
    /** The bot's own random numbers (its misses): never the game's stream once the run is under way. */
    rand: () => rand(),
    /** Awake infected the bot has noticed and reacted to, the nearest first: {z, d, seen}. */
    awake: [],
    /** Sleeping Standers it has noticed, the nearest first: {z, d, seen}. */
    asleep: [],
    /** Those it has noticed that are to be left alone (the journey's Gong-Beater before its alarm): {z, d, seen}. */
    shy: [],
    /** Seconds between a thing being there to notice and this player acting on it. */
    reaction: REACTION,
    /** The eye, in the world. */
    eye: origin,

    /** True when nothing stands between the eye and the zombie's head. */
    sees(z) {
      ctx.zombies.getHeadPosition(z, head);
      const dx = head.x - origin.x;
      const dy = head.y - origin.y;
      const dz = head.z - origin.z;
      const d = Math.hypot(dx, dy, dz);
      if (d < 1e-3) return true;
      ray.x = dx / d; ray.y = dy / d; ray.z = dz / d;
      const hit = ctx.world.raycast(origin, ray, d);
      return !hit || hit.dist >= d - 0.05;
    },

    /**
     * Turn the view toward a yaw and a pitch, no faster than the body can. Returns the angle that
     * is still left, in radians. `mark`: the zombie or the thing the view is being put on, when
     * it is one; a direction to look along has none.
     */
    turn(yaw, pitch, dt, mark = null) { return body.turn(yaw, pitch, dt, mark); },

    /**
     * Walk in a direction of the world (a unit vector), whichever way the view points. Before a sheet
     * the step bends round whoever stands in it (src/campaign/bot/film.js).
     */
    walk(wx, wz, sprint = false) {
      const to = round.wayRound(wx, wz, stepped);
      const k = to.slow ? round.share : 1;
      body.walk(to.x * k, to.z * k, sprint && !to.slow);
    },

    /** Stand: whatever the legs were asked for in this step is taken back. */
    stop() { body.stop(); },

    /**
     * Walk toward a place of the chapter that is not on the way (a chain, a control box, a spot
     * to hold), round what stands between, looking where it goes. Returns the metres still to
     * go in a straight line; the caller stops when that is little enough.
     */
    goTo(x, z, dt, sprint = false) {
      const pos = ctx.player.pos;
      const to = me.wayTo(x, z);
      if (to.x !== 0 || to.z !== 0) {
        me.turn(Math.atan2(-to.x, -to.z), 0, dt);
        me.walk(to.x, to.z, sprint);
      }
      return Math.hypot(x - pos.x, z - pos.z);
    },

    /** The direction of the next step on the way to such a place, (0, 0) when there is none. Reused by the next call. */
    wayTo(x, z) {
      // A grid of its own, with the doors as they stand at the first errand of a run. Every
      // errand lies on the bot's side of whatever is shut then.
      if (!errands || errandsOf !== me.chapter.level) {
        errands = createLevelNav(me.chapter.level);
        errandsOf = me.chapter.level;
      }
      errands.updateTarget(x, z);
      errands.sampleDir(ctx.player.pos.x, ctx.player.pos.z, way);
      return way;
    },

    /**
     * One pull of the trigger at `mark` (the zombie or thing aimed at). True when the press was
     * made in this step. The phone player's gun fires by itself at what is awake under its
     * crosshair: its thumb goes to the fire button only for what that will not shoot.
     */
    pull(mark = null) { return body.pull(mark); },

    /** The trigger held down for this step: what an automatic is fired with. A new press counts as one pull. */
    hold(mark = null) { return body.hold(mark); },

    /**
     * Is the view on what it aims at? `left` is the angle turn() said is left and `within` how
     * near the hand of a mouse player gets before it fires; a thumb cannot hold a line that fine
     * and takes the crosshair lying on the mark's body for it.
     */
    onMark(left, within, mark = null) { return body.onMark(left, within, mark); },

    /**
     * The spread (one standard deviation, radians) of the aiming error a habit draws for a shot
     * of its own, given the habit's own number for a mouse player. The phone player's error is
     * in every drag of its thumb, so its habits draw none on top. CONFIG.campaign.bot.aimError
     * above 0 puts that number in the place of every habit's own: a switch for measuring.
     */
    aimError(own) {
      const forced = CONFIG.campaign.bot ? CONFIG.campaign.bot.aimError : 0;
      return forced > 0 && body === keys ? forced : body.aimError(own);
    },

    /** The reload control, pressed in this step. */
    reload() { body.reload(); },
    /** The gun of slot `index` is asked for. */
    gun(index) { body.gun(index); },
    /** The sights are up in this step (where the body has a control for them). */
    sights() { body.sights(); },
    /** The use control is held in this step. */
    use() { body.use(); },
    /** The medicine control is held in this step. */
    heal() { body.heal(); },
  };
  const round = createWayRound(ctx);
  let stepped = 0;             // s of the step under way
  const thumbs = createThumbs(ctx, me);
  // A try the phone player played has failed: its thumb presses the failed screen's first button.
  // The other bots have no hand for a screen: whoever drives them starts the next try.
  const playing = () => !!(ctx.debug && ctx.debug.bot) && body === thumbs && kind() === 'thumbs';
  if (ctx.events && typeof ctx.events.on === 'function') {
    ctx.events.on('campaign:end', (result) => { if (result && result.failed && playing()) thumbs.failed(playing); });
  }

  const lists = {};
  for (const name of BOT_KINDS) lists[name] = HABITS.filter((h) => h.bots.includes(name));
  const made = new Map();
  for (const h of HABITS) made.set(h, h.make(ctx, me));
  const habitsOf = (name) => (lists[name] || lists.shooter).map((h) => made.get(h));

  function reset() {
    stats.stuck = stats.shots = stats.sniped = stats.gaveUp = stats.backed = stats.reloads = stats.heals = stats.swaps = stats.took = 0;
    stats.habit = '';
    stats.seconds = {};
    stats.thumbs = {};
    memory.clear();
    me.awake.length = 0;
    me.asleep.length = 0;
    me.shy.length = 0;
    clock = 0;
    senseIn = 0;
    seeded = false;
    keys.reset();
    thumbs.reset();
    round.reset();
    errands = null;
    for (const habit of made.values()) if (habit.reset) habit.reset();
  }

  /** What the bot knows of the infected now: seen in its field of view, or heard close by. */
  function sense() {
    const p = ctx.player;
    // How long a thing is there before the bot acts on it: the phone player's own number, the
    // mouse player's, or CONFIG.campaign.bot.reaction when a measurement sets one for the keys.
    const forced = CONFIG.campaign.bot ? CONFIG.campaign.bot.reaction : 0;
    const reaction = body === thumbs ? THUMBS.REACTION : forced > 0 ? forced : REACTION;
    me.reaction = reaction;
    const list = ctx.zombies ? ctx.zombies.list : [];
    const fx = -Math.sin(p.yaw);
    const fz = -Math.cos(p.yaw);
    const cosView = Math.cos(VIEW_HALF_ANGLE);
    me.awake.length = 0;
    me.asleep.length = 0;
    me.shy.length = 0;
    for (let i = 0; i < list.length; i++) {
      const z = list[i];
      if (!z.alive || isUnder(z)) continue;
      const dx = z.pos.x - p.pos.x;
      const dz = z.pos.z - p.pos.z;
      const d = Math.hypot(dx, dz);
      const inCone = d < 1e-3 || (dx * fx + dz * fz) / d >= cosView;
      const seen = d <= SEE_RANGE && inCone && me.sees(z);
      const heard = !z.dormant && d <= HEAR_RANGE;
      let m = memory.get(z);
      if (seen || heard) {
        if (!m) { m = { first: clock, last: clock }; memory.set(z, m); }
        m.last = clock;
      }
      if (!m) continue;
      if (clock - m.last > FORGET) { memory.delete(z); continue; }
      if (clock - m.first < reaction) continue;
      (z.dormant ? me.asleep : isShy(z) ? me.shy : me.awake).push({ z, d, seen, since: clock - m.first });
    }
    for (const z of memory.keys()) if (!z.alive) memory.delete(z);
    me.awake.sort((a, b) => a.d - b.d);
    me.asleep.sort((a, b) => a.d - b.d);
  }

  function step(dt) {
    const player = ctx.player;
    const c = chapter();
    stepped = dt;
    me.chapter = c;
    me.kind = lists[kind()] ? kind() : 'shooter';
    const now = me.kind === 'thumbs' ? thumbs : keys;
    // A body that is put down lets go of what it held.
    if (now !== body) { body.idle(dt); body = now; }
    body.begin(dt);
    if (!c || !player.alive) { body.idle(dt); return; }
    if (!seeded) {
      // One draw from the run's stream sets the bot's own: the same seed, the same misses.
      seeded = true;
      rand = mulberry32(Math.floor((ctx.rng ? ctx.rng() : 0.5) * 4294967296) >>> 0);
    }
    clock += dt;
    if (player.getEyePosition) player.getEyePosition(origin);
    else { origin.x = player.pos.x; origin.y = player.pos.y + 1.66; origin.z = player.pos.z; }
    senseIn -= dt;
    if (senseIn <= 0) { senseIn += SENSE_BEAT; sense(); }

    const habits = habitsOf(me.kind);
    let taken = false;
    for (const habit of habits) {
      // A habit that does not get the step is told so, if it wants to know (rest).
      if (taken) { if (habit.rest) habit.rest(); continue; }
      if (habit.step(dt)) { stats.habit = habit.name; taken = true; }
    }
    if (!taken) stats.habit = '';
    stats.seconds[stats.habit] = (stats.seconds[stats.habit] || 0) + dt;
    // The wishes of this step are the body's to carry out now (the thumbs move; the keys have been written).
    body.end(dt);
  }

  return { step, reset, stats, me };
}
