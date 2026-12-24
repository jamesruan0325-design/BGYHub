// A habit of the shooter bot (src/campaign/bot.js): the gate's loudspeaker. Shot out, the
// loudspeaker takes fifteen seconds off the gate's time and calls no more runners. Whether a
// player knows that is not for a bot to decide, so the habit is a switch with a number,
// CONFIG.campaign.bot.speaker, and it is off (0) in the game as it ships: above 0, the bot
// shoots the loudspeaker out once the hold has run that many seconds, when it can see it and
// nothing awake is close.
import { angleDelta } from '../../mathutil.js';
import { CONFIG } from '../../config.js';

const CLEAR = 6;               // metres: with something awake nearer than this the fight comes first
const AIM_ERROR = 0.012;       // radians, one standard deviation: a still mark, a standing shooter
const FIRE_WITHIN = 0.01;      // radians: the trigger is pulled when the view is this near the point aimed at
const TAP_EVERY = 0.25;        // seconds between two pulls of the trigger

export function createSpeaker(ctx, me) {
  const ray = { x: 0, y: 0, z: 0 };
  let tapIn = 0;
  let offX = 0;
  let offY = 0;

  function newError() {
    const bell = () => (me.rand() + me.rand() + me.rand() - 1.5) * 2;
    const spread = me.aimError(AIM_ERROR);
    offX = bell() * spread;
    offY = bell() * spread;
  }

  function reset() {
    tapIn = 0;
    offX = 0;
    offY = 0;
  }

  function step(dt) {
    if (tapIn > 0) tapIn -= dt;
    const after = CONFIG.campaign.bot ? CONFIG.campaign.bot.speaker : 0;
    if (!(after > 0)) return false;
    const gate = ctx.campaign && ctx.campaign.part ? ctx.campaign.part('gate') : null;
    const clock = gate ? gate.clock : null;
    const target = gate ? gate.speaker : null;
    if (!clock || !target || !target.alive || !clock.hold || clock.elapsed < after) return false;
    if (me.awake.length > 0 && me.awake[0].d < CLEAR) return false;
    const slot = ctx.weapons.current;
    if (!slot || slot.mag <= 0 || slot.reloading) return false;
    // Only when nothing stands between the eye and it.
    const eye = me.eye;
    const dx = target.x - eye.x;
    const dy = target.y - eye.y;
    const dz = target.z - eye.z;
    const d = Math.hypot(dx, dy, dz);
    if (d < 0.5) return false;
    ray.x = dx / d; ray.y = dy / d; ray.z = dz / d;
    const wall = ctx.world.raycast(eye, ray, d);
    if (wall && wall.dist < d - 0.4) return false;

    const yaw = Math.atan2(-dx, -dz) + offX;
    const pitch = Math.atan2(dy, Math.hypot(dx, dz)) + offY;
    me.turn(yaw, pitch, dt, target);
    const left = Math.hypot(angleDelta(ctx.player.yaw, yaw), pitch - ctx.player.pitch);
    if (me.onMark(left, FIRE_WITHIN, target) && tapIn <= 0 && me.pull(target)) {
      tapIn = TAP_EVERY;
      newError();
    }
    return true;
  }

  return { name: 'speaker', reset, step };
}
