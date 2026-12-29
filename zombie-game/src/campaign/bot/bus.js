// Two habits of the campaign's bots (src/campaign/bot.js): the bus at the end of the yard
// (src/campaign/bus.js), as a person deals with it.
//
//   bus     it walks to the door, waits there until the squad is by it and nobody lies on the
//           ground, and holds the use control: the bus is being started. Then it holds: at the
//           hold spot nearest the door, the bus at its back, its eyes going from one side of the
//           yard to the other; the fight, the lift, and what lies about have the step before it.
//           When the door is open and somebody still lies on the ground it stays a while for
//           them. A bot that does not fight waits for nobody and stands at the door throughout
//   board   the door is open, and nobody is left to wait for: it goes to the door and gets in,
//           whatever is about. Before the fight in the list, because with the door open nobody
//           stays for one more infected
//
// They need the run they play in (ctx.campaign and its part 'bus'); a bot that is only handed a
// level, and a chapter that has no such bus, know no door to work, and the bot walks on.
import { CONFIG } from '../../config.js';

const USE_WITHIN = 1.15;       // metres from the door's leaves at which it stops walking
const SPOT_WITHIN = 0.6;       // metres from the hold spot at which it stops walking
const TOGETHER = 15;           // metres from the door within which a companion is by it
const WAIT_TOGETHER = 20;      // seconds it waits at the door for the squad before it begins anyway
const LOOK_EVERY = 1.6;        // seconds it looks one way before it looks the next
const WAIT_FRIEND = 25;        // seconds with the door open that it stays for somebody on the ground
const HURT = 30;               // health under which it does not stay
const KEEP_WITHIN = 13;        // metres from the door that it lets itself be pushed in a fight
const FRIEND_WITHIN = 22;      // metres from it at which somebody on the ground can still be gone back for

/** The event of the bus of the chapter being played with the part that runs it, or null; in the yard only, unless `anywhere`. */
function busOf(ctx, me, anywhere = false) {
  const part = ctx.campaign && ctx.campaign.part ? ctx.campaign.part('bus') : null;
  const event = part && part.clock && me.chapter && me.chapter.level.events ? me.chapter.level.events.find((e) => e.kind === 'bus') : null;
  if (!event) return null;
  if (!anywhere) {
    const pos = ctx.player.pos;
    const zone = me.chapter.level.zoneAt(pos.x, pos.z);
    if (!zone || zone.id !== event.zone) return null;
  }
  return { event, state: part.clock.state };
}

/**
 * While the bus is being started and while it stands open: the ground a person fights from,
 * {x, z, within}: they let themselves be pushed `within` metres from its door and no farther, and
 * when something has taken them farther they come back. Null at any other time (the fight then
 * gives way along the street, as everywhere else). Reused by the next call.
 */
export function groundOf(ctx, me) {
  const bus = busOf(ctx, me, true);
  if (!bus || bus.state === 'waiting' || bus.state === 'leaving' || bus.state === 'left') return null;
  ground.x = bus.event.x;
  ground.z = bus.event.z + 1;
  ground.within = KEEP_WITHIN;
  return ground;
}
const ground = { x: 0, z: 0, within: 0 };

/** The companions of the run (their bodies), without those who are dead or in the bus. */
function about(ctx) {
  return ctx.survivors ? ctx.survivors.slice(1).filter((b) => b.alive !== false) : [];
}

/** To the door, and the hand on it. */
function work(ctx, me, event, dt) {
  const left = me.goTo(event.x, event.z, dt);
  if (left <= USE_WITHIN) me.stop();
  // The hand goes to the door a step before the feet have stopped: the ring needs reach, not rest.
  if (left <= CONFIG.campaign.rules.useRange - 0.1) me.use();
  return true;
}

/** Would it stay for somebody on the ground now? `open`: seconds the door has stood open. */
function staysFor(ctx, me, open) {
  if (me.kind === 'idle' || open > WAIT_FRIEND || ctx.player.health < HURT) return false;
  const p = ctx.player.pos;
  return about(ctx).some((b) => b.downed && Math.hypot(b.pos.x - p.x, b.pos.z - p.z) <= FRIEND_WITHIN);
}

export function createBusHabit(ctx, me) {
  let waited = 0;
  let spot = null;             // the hold spot it has taken
  let look = 0;

  function reset() {
    waited = 0;
    spot = null;
    look = 0;
  }

  /** The hold spot nearest the door. */
  function spotBy(event) {
    let best = Infinity;
    for (const s of me.chapter.level.spots.hold) {
      const d = Math.hypot(s.x - event.x, s.z - event.z);
      if (d < best) { best = d; spot = s; }
    }
    if (!spot) spot = event;
  }

  /** At its place: the eyes go round the ways in, one side, the bus, the other side. */
  function watch(dt) {
    me.stop();
    look += dt;
    const turn = Math.floor(look / LOOK_EVERY) % 4;
    me.turn(turn === 0 ? Math.PI / 2 : turn === 2 ? -Math.PI / 2 : 0, 0, dt);
  }

  function step(dt) {
    if (ctx.player.downed) return false;          // on the ground nobody works a door (src/campaign/use.js)
    // (Before it is begun the bus is a thing of the yard: the way leads there. Once it is begun it
    // is what the bot goes back to, from wherever the fight or a friend has taken it.)
    const bus = busOf(ctx, me, true);
    if (!bus) return false;
    const { event, state } = bus;
    if (state === 'left' || state === 'leaving' || (state === 'waiting' && !busOf(ctx, me))) return false;
    if (state === 'waiting') {
      const squad = about(ctx);
      const ready = me.kind === 'idle' || squad.every((b) => !b.downed && Math.hypot(b.pos.x - event.x, b.pos.z - event.z) <= TOGETHER);
      if (Math.hypot(ctx.player.pos.x - event.x, ctx.player.pos.z - event.z) <= 3 && !ready) waited += dt;
      if (ready || waited > WAIT_TOGETHER) return work(ctx, me, event, dt);
      if (me.goTo(event.x, event.z, dt) <= 2) watch(dt);
      return true;
    }
    if (me.kind === 'idle') {
      if (state === 'open') return work(ctx, me, event, dt);
      if (me.goTo(event.x, event.z, dt) <= USE_WITHIN) me.stop();
      return true;
    }
    if (!spot) spotBy(event);
    if (me.goTo(spot.x, spot.z, dt) <= SPOT_WITHIN) watch(dt);
    return true;
  }

  return { name: 'bus', reset, step };
}

export function createBoard(ctx, me) {
  let open = 0;
  function step(dt) {
    if (ctx.player.downed) return false;
    const bus = busOf(ctx, me, true);
    if (!bus || bus.state !== 'open') return false;
    open += dt;
    if (staysFor(ctx, me, open)) return false;
    return work(ctx, me, bus.event, dt);
  }
  return { name: 'board', reset() { open = 0; }, step };
}
