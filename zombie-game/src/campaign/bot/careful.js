// A habit of the shooter bot (src/campaign/bot.js): Standers on the way. A Stander sleeps until
// somebody comes into its view or very near, until it is hurt, until a shot is fired within 12 m
// of it, or until a neighbour wakes. A careful person who sees one standing ahead under its lamp
// stops while it is still far, takes aim at the head with the sights up, and fires one round: a
// walker that takes it in the head falls without waking the others. A round that misses, or one
// that hits the body, wakes it, and then the fight habit has the step.
//
// It leaves alone what stands behind it, and what it has not seen.
import { angleDelta } from '../../mathutil.js';

const SNIPE_RANGE = 24;        // metres: farther off the head is too small a mark at night
const AHEAD_SLACK = 3;         // metres of the way a Stander may lie behind the bot and still be "on the way"
const SETTLE = 0.45;           // seconds the sights are held on the mark before the round goes
const AIM_ERROR = 0.007;       // radians, one standard deviation, standing still with the sights up
const FIRE_WITHIN = 0.006;     // radians: the round goes when the view is this near the point aimed at
const BETWEEN = 0.6;           // seconds after a round before the next: it looks what the round did

export function createCareful(ctx, me) {
  const head = { x: 0, y: 0, z: 0, set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; } };
  let target = null;
  let held = 0;
  let waitFor = 0;
  let offX = 0;
  let offY = 0;

  function reset() {
    target = null;
    held = 0;
    waitFor = 0;
  }

  function newError() {
    const bell = () => (me.rand() + me.rand() + me.rand() - 1.5) * 2;
    const spread = me.aimError(AIM_ERROR);
    offX = bell() * spread;
    offY = bell() * spread;
  }

  function step(dt) {
    if (waitFor > 0) waitFor -= dt;
    if (me.asleep.length === 0) { target = null; return false; }
    const slot = ctx.weapons.current;
    if (!slot || slot.mag <= 0 || slot.reloading) return false;
    const fields = me.chapter.fields;
    const pos = ctx.player.pos;
    const mine = fields.metresAt(pos.x, pos.z);
    let pick = null;
    for (const e of me.asleep) {
      if (!e.seen || e.d > SNIPE_RANGE) continue;
      const at = fields.metresAt(e.z.pos.x, e.z.pos.z);
      if (mine !== null && at !== null && at < mine - AHEAD_SLACK) continue;
      pick = e;
      break;
    }
    if (!pick) { target = null; return false; }
    if (pick.z !== target) { target = pick.z; held = 0; newError(); }

    // Stand still, sights up, on the head.
    me.sights();
    ctx.zombies.getHeadPosition(target, head);
    const eye = me.eye;
    const dx = head.x - eye.x;
    const dz = head.z - eye.z;
    const yaw = Math.atan2(-dx, -dz) + offX;
    const pitch = Math.atan2(head.y - eye.y, Math.hypot(dx, dz)) + offY;
    me.turn(yaw, pitch, dt, target);
    const left = Math.hypot(angleDelta(ctx.player.yaw, yaw), pitch - ctx.player.pitch);
    held = me.onMark(left, FIRE_WITHIN, target) ? held + dt : 0;
    if (held >= SETTLE && waitFor <= 0 && me.pull(target)) {
      me.stats.sniped += 1;
      waitFor = BETWEEN;
      held = 0;
      newError();
    }
    return true;
  }

  return { name: 'careful', reset, step };
}
