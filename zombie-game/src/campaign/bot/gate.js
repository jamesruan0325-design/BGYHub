// A habit of the campaign's bots (src/campaign/bot.js): the gate. Coming to the checkpoint with
// the gate shut, the bot walks to the control box and holds the use control until the gate
// starts. While the gate opens it stands at the hold spot nearest to it, with the wall at its
// back and its eyes on the ground the town comes over; the fight habit has the step whenever
// there is something to shoot. It goes through when the gate lets it (from the step at which the hold
// may end, with the leaves arrived) and it is wise: nothing awake within a few metres of its
// back. A bot that does not fight gains nothing by waiting, and goes as soon as the gate lets it.
//
// It needs the run it plays in (ctx.campaign and its part 'gate'); a bot that is only handed a
// level finds no gate to work and walks on.
import { CONFIG } from '../../config.js';

const APPROACH = 16;           // metres of the way before the control box at which the errand begins
const USE_WITHIN = 1.15;       // metres from the control box at which it stops and holds the use control
const SPOT_WITHIN = 0.5;       // metres from the hold spot at which it stops walking
const WISE_CLEAR = 8;          // metres: with something awake nearer than this it does not turn its back to go through
const LINE_UP_BEFORE = 1.3;    // metres before the gate at which it lines up with the middle of the opening
const LINE_UP_WITHIN = 0.45;   // metres off the middle line that still count as lined up
const BEYOND = 2.5;            // metres beyond the gate it walks to before the way's own field leads again

export function createGate(ctx, me) {
  const dir = { x: 0, z: 0 };
  let spot = null;             // the hold spot it has taken

  function reset() {
    spot = null;
  }

  /**
   * Through the opening. The route's field takes every door for open and would lead a body
   * standing to one side straight into a leaf: the bot lines up before the middle of the gate
   * and walks through it, straight.
   */
  function pass(side, door, dt) {
    const pos = ctx.player.pos;
    const alongX = side.alongX;
    const mid = alongX ? (door.r[0] + door.r[2]) / 2 : (door.r[1] + door.r[3]) / 2;
    const near = side.sign < 0 ? (alongX ? door.r[3] : door.r[2]) : (alongX ? door.r[1] : door.r[0]);   // the face on this side
    const along = alongX ? pos.x : pos.z;
    const across = alongX ? pos.z : pos.x;
    const before = near - side.sign * LINE_UP_BEFORE;
    const lined = Math.abs(along - mid) <= LINE_UP_WITHIN;
    if (!lined && (across - near) * side.sign < 0) {
      // Still on this side and off the line: to the place before the middle of the opening.
      me.goTo(alongX ? mid : before, alongX ? before : mid, dt);
      return true;
    }
    const tx = alongX ? mid : side.edge + side.sign * BEYOND;
    const tz = alongX ? side.edge + side.sign * BEYOND : mid;
    const d = Math.hypot(tx - pos.x, tz - pos.z) || 1;
    dir.x = (tx - pos.x) / d;
    dir.z = (tz - pos.z) / d;
    me.turn(Math.atan2(-dir.x, -dir.z), 0, dt);
    me.walk(dir.x, dir.z);
    return true;
  }

  function step(dt) {
    const gate = ctx.campaign && ctx.campaign.part ? ctx.campaign.part('gate') : null;
    const clock = gate ? gate.clock : null;
    if (!clock) return false;
    // On the ground nobody works the control box, and nobody holds a spot: the way and the box of
    // medicine are all there is (the walk, the fight and the take habits).
    if (ctx.player.downed) return false;
    const G = CONFIG.campaign.events.gate;
    const level = me.chapter.level;
    const event = level.events.find((e) => e.kind === 'gate');
    const door = event ? level.doors[event.door] : null;
    if (!door || door.step >= door.steps) return false;
    const fields = me.chapter.fields;
    const pos = ctx.player.pos;
    const here = fields.metresAt(pos.x, pos.z);
    const doorAt = fields.metresAt((door.r[0] + door.r[2]) / 2, (door.r[1] + door.r[3]) / 2);
    if (here === null || doorAt === null || here < event.metres - APPROACH) return false;
    const side = gate.side;
    const beyond = side ? ((side.alongX ? pos.z : pos.x) - side.edge) * side.sign : here - doorAt;
    if (beyond > BEYOND - 0.5) return false;             // through already: the way goes on

    if (clock.state === 'idle') {
      const left = me.goTo(event.x, event.z, dt);
      if (left <= USE_WITHIN) me.stop();
      // The hand goes to the box a step before the feet have stopped: the ring needs reach, not rest.
      if (left <= CONFIG.campaign.rules.useRange - 0.1) me.use();
      return true;
    }

    const through = clock.step >= G.passFrom && door.step >= G.passFrom;
    const wise = me.kind === 'idle' || !clock.hold || me.awake.length === 0 || me.awake[0].d > WISE_CLEAR;
    if (through && wise) return pass(gate.side, door, dt);

    // Hold: the spot nearest to where it stood when the gate started, looking back down the road.
    if (!spot) {
      let best = Infinity;
      for (const s of level.spots.hold) {
        const d = Math.hypot(s.x - pos.x, s.z - pos.z);
        if (d < best) { best = d; spot = s; }
      }
      if (!spot) spot = { x: pos.x, z: pos.z };
    }
    const left = me.goTo(spot.x, spot.z, dt);
    if (left <= SPOT_WITHIN) {
      me.stop();
      // The eyes on the ground it holds: the middle of the place, where the town comes in.
      const zone = level.zones.find((z) => z.id === event.zone);
      if (zone) {
        dir.x = (zone.minX + zone.maxX) / 2 - pos.x;
        dir.z = (zone.minZ + zone.maxZ) / 2 - pos.z;
        if (Math.hypot(dir.x, dir.z) > 1) me.turn(Math.atan2(-dir.x, -dir.z), 0, dt);
      }
    }
    return true;
  }

  return { name: 'gate', reset, step };
}
