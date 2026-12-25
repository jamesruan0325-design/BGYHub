// A habit of the shooter bot (src/campaign/bot.js): the gate's loudspeaker. Shot out, the
// loudspeaker takes fifteen seconds off the gate's time and calls no more runners. Whether a
// player knows that is not for a bot to decide, so the habit is a switch with a number,
// CONFIG.campaign.bot.speaker, and it is off (0) in the game as it ships: above 0, the bot
// shoots the loudspeaker out once the hold has run that many seconds, when it can see it and
// nothing awake is close.
//
// The phone player needs no switch (owner's decision E-7): it does what the screen has told it.
// Once the line about the loudspeaker has been said to it (the coach part's list: in this run,
// and it has had time to read it; or in an earlier one of this save), while the hold runs and
// nothing awake is within its fighting distance, it puts the crosshair into the loudspeaker's
// bracket with a drag of its thumb, as it puts it on a body, and the page's auto-fire does the
// rest: no thumb goes to the fire button for it while auto-fire is on.
import { angleDelta } from '../../mathutil.js';
import { CONFIG } from '../../config.js';
import { ENGAGE_RANGE } from './fight.js';

const CLEAR = 6;               // metres: with something awake nearer than this the fight comes first
const ASK_EVERY = 0.5;         // seconds between two looks at what the screen has told so far (the phone player)
const READ = 1.5;              // seconds a person needs to read the line before they act on it
const AIM_ERROR = 0.012;       // radians, one standard deviation: a still mark, a standing shooter
const FIRE_WITHIN = 0.01;      // radians: the trigger is pulled when the view is this near the point aimed at
const TAP_EVERY = 0.25;        // seconds between two pulls of the trigger

export function createSpeaker(ctx, me) {
  const ray = { x: 0, y: 0, z: 0 };
  let tapIn = 0;
  let offX = 0;
  let offY = 0;
  let askIn = 0;               // seconds until the coach part is asked again
  let told = null;             // the bot's time at which the line was said to it (long ago, when the save knew it as the run began); null: not yet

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
    askIn = 0;
    told = null;
  }

  /**
   * Has the phone player been told that the loudspeaker can be shot out, and had the time to read it?
   * The coach part keeps what the save was taught and what this run has said (its snapshot's `taught`).
   */
  function knows(dt) {
    if (told === null) {
      askIn -= dt;
      if (askIn > 0) return false;
      askIn = ASK_EVERY;
      const coach = ctx.campaign && ctx.campaign.part ? ctx.campaign.part('coach') : null;
      const taught = coach && coach.snapshot ? coach.snapshot().taught : null;
      if (!taught || !taught.includes('speaker')) return false;
      // Known before the first look of this run: the save had it. Otherwise it has just been said.
      told = me.time <= ASK_EVERY ? -READ : me.time;
    }
    return me.time - told >= READ;
  }

  function step(dt) {
    if (tapIn > 0) tapIn -= dt;
    const after = CONFIG.campaign.bot ? CONFIG.campaign.bot.speaker : 0;
    const thumbs = !(after > 0) && me.kind === 'thumbs';
    if (!(after > 0) && !thumbs) return false;
    // What the screen has said is asked about from the run's first step on, so that a line said
    // before this run (the save's) is told from one said in it.
    const read = thumbs ? knows(dt) : true;
    const gate = ctx.campaign && ctx.campaign.part ? ctx.campaign.part('gate') : null;
    const clock = gate ? gate.clock : null;
    const target = gate ? gate.speaker : null;
    if (!clock || !target || !target.alive || !clock.hold || !read) return false;
    if (thumbs) {
      // On the ground there is the way and the box of medicine, and nothing else.
      if (ctx.player.downed) return false;
      if (me.awake.length > 0 && me.awake[0].d < ENGAGE_RANGE) return false;
    } else {
      if (clock.elapsed < after) return false;
      if (me.awake.length > 0 && me.awake[0].d < CLEAR) return false;
    }
    const slot = ctx.weapons.current;
    if (!slot || slot.mag <= 0 || slot.reloading) return false;
    // A shell finds no loudspeaker (it flies through where it hangs), and the page's auto-fire throws none at it.
    if (thumbs && slot.def && slot.def.shell) return false;
    // Only when nothing stands between the eye and it. The phone player looks where the bracket stands.
    const eye = me.eye;
    const at = thumbs && gate.mark ? gate.mark : target;
    const dx = at.x - eye.x;
    const dy = at.y - eye.y;
    const dz = at.z - eye.z;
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
