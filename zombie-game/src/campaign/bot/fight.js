// A habit of the shooter bot (src/campaign/bot.js): fighting what is awake. It takes the step
// while an awake zombie it has noticed is near enough to matter: it stands and shoots at what it
// can see, backs away from what has come close, and never shoots a Burster that is close enough
// to take it along.
//
// Its numbers are a person's. It picks the zombie that will reach it first, aims for the head of
// one that walks and for the chest of one that runs, and its aim is off by a little that is drawn
// again for every shot: so it misses, more often the farther the target.
//
// While the Route 13 bus is being started it does not give way along the street, back into the
// hall it came from: it has ground to stay on (groundOf in src/campaign/bot/bus.js), steps aside
// there, and walks back to it with its gun on what comes.
import { angleDelta } from '../../mathutil.js';
import { sparesTrigger } from '../../minds.js';
import { groundOf } from './bus.js';

export const ENGAGE_RANGE = 22; // metres: nearer than this an awake zombie in sight is shot at; farther off the bot walks on
const BACK_OFF = 6;            // metres: nearer than this it backs away while it shoots
const BACK_OFF_EMPTY = 11;     // the same while the gun is being reloaded
const BURSTER_CLEAR = 7;       // metres: a Burster is shot only from farther off than its blast reaches (4.6 m)
const AIM_ERROR = 0.022;       // radians, one standard deviation of where a shot is aimed (about 22 cm at 10 m)
const FIRE_WITHIN = 0.012;     // radians: the trigger is pulled when the view is this near the point aimed at
const TAP_EVERY = 0.19;        // seconds between two pulls of the trigger (a little over five a second)
const BURST = 0.45;            // seconds the trigger of an automatic is held before the finger comes up
const BURST_PAUSE = 0.18;      // seconds between two bursts: the view comes back down
const BURST_WITHIN = 0.03;     // radians: a burst goes on while the view is this near the point aimed at
const HEAD_BELOW_SPEED = 3;    // metres a second: slower than this a zombie's head is aimed at, faster its chest
const CHEST = 0.72;            // share of a zombie's height at which its chest is
const INTO_CROWD = -0.4;       // how far a way back to its ground may point into the crowd (the cosine) before it steps aside instead
const PROBE = 1.2;             // metres ahead that must be open ground for a step back
const RINGING = 3;             // seconds: the Gong-Beater that has rung (it calls others as long as it lives) is shot before all that needs longer than this to come

export function createFight(ctx, me) {
  const head = { x: 0, y: 0, z: 0, set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; } };
  const way = { x: 0, z: 0 };
  let target = null;
  let offX = 0;                // where this shot is aimed, as an angle off the true point
  let offY = 0;
  let tapIn = 0;
  let burst = 0;               // seconds the trigger of an automatic has been down
  let side = 1;

  function reset() {
    target = null;
    tapIn = 0;
    burst = 0;
    side = 1;
    newError();
  }

  /** A new aiming error: two draws from a bell curve (the sum of three even draws is near enough). */
  function newError() {
    const bell = () => (me.rand() + me.rand() + me.rand() - 1.5) * 2;
    const spread = me.aimError(AIM_ERROR);
    offX = bell() * spread;
    offY = bell() * spread;
  }

  /** The Lamp-Snuffer comes at nobody: it is shot at when nobody else is there to shoot at, and nobody backs away from it. */
  const harmless = (entry) => entry.z.type === 'snuffer';

  /** Seconds until this zombie is on the bot, which is what makes it the one to shoot first. */
  function urgency(entry) {
    const z = entry.z;
    if (sparesTrigger(z)) return RINGING;
    // One that lobs hurts from where it stands: it counts as if it ran.
    const speed = z.def.spit ? 6 : Math.max(0.5, z.speed);
    if (harmless(entry)) return 1000 + entry.d;
    return entry.d / speed;
  }

  /** The legs' step back to the ground it holds, when it is off it and the way does not lead into the crowd it steps away from. */
  function backTo(ground, awayX, awayZ) {
    const pos = ctx.player.pos;
    if (Math.hypot(pos.x - ground.x, pos.z - ground.z) <= ground.within) return false;
    const to = me.wayTo(ground.x, ground.z);
    if ((to.x === 0 && to.z === 0) || to.x * awayX + to.z * awayZ < INTO_CROWD) return false;
    me.walk(to.x, to.z);
    return true;
  }

  /** A step away from the crowd, along the street if the street leads away from it; with `ground` to hold, on that ground. */
  function backOff(dt, awayX, awayZ, ground = null) {
    const pos = ctx.player.pos;
    const nav = me.chapter.fields.route;
    // The route knows the way with every door open; where a body can step now is asked of the
    // grid that knows the doors as they stand, so that nobody backs into a shut gate.
    const open = me.chapter.fields.bySurvivor && me.chapter.fields.bySurvivor[0] ? me.chapter.fields.bySurvivor[0] : nav;
    nav.sampleDir(pos.x, pos.z, way);
    // The way on, or the way back: whichever leads away. A person backs along the street they
    // know, not into a wall.
    const dot = way.x * awayX + way.z * awayZ;
    const tries = [];
    // (From ground that is held nobody leaves along the street.)
    if (!ground && dot > 0.3) tries.push([way.x, way.z]);
    else if (!ground && dot < -0.3) tries.push([-way.x, -way.z]);
    tries.push([awayX, awayZ]);
    // Blocked both ways: along the wall, one side and then the other.
    tries.push([-awayZ * side, awayX * side], [awayZ * side, -awayX * side]);
    for (const [x, z] of tries) {
      // Two probes, the nearer at half the reach: a cell of the grid is a metre wide, so a wall
      // as thin as a gate's leaf is not stepped over by the farther one.
      if (!open.isWalkable(pos.x + x * PROBE * 0.5, pos.z + z * PROBE * 0.5) || !open.isWalkable(pos.x + x * PROBE, pos.z + z * PROBE)) continue;
      if (ground && Math.hypot(pos.x + x * PROBE - ground.x, pos.z + z * PROBE - ground.z) > Math.max(ground.within, Math.hypot(pos.x - ground.x, pos.z - ground.z))) continue;
      me.walk(x, z);
      me.stats.backed += 1;
      return;
    }
    side = -side;
  }

  function step(dt) {
    if (tapIn > 0) tapIn -= dt;
    const awake = me.awake;
    if (awake.length === 0) { target = null; return false; }
    const player = ctx.player;
    const slot = ctx.weapons.current;
    const loaded = slot && slot.mag > 0 && !slot.reloading;

    // Whom to shoot: of those in sight within range, the one that will be here first. A Burster
    // close by is left alone: shot there, it takes the shooter with it.
    let best = null;
    let bestT = Infinity;
    for (const e of awake) {
      if (!e.seen || e.d > ENGAGE_RANGE) continue;
      if (e.z.def.explode && e.d < BURSTER_CLEAR) continue;
      const t = urgency(e);
      if (t < bestT) { bestT = t; best = e; }
    }
    const nearest = awake.find((e) => !harmless(e)) || awake[0];
    const keep = loaded ? BACK_OFF : BACK_OFF_EMPTY;
    const crowded = !harmless(nearest) && (nearest.d < keep || (nearest.z.def.explode && nearest.d < BURSTER_CLEAR + 2));
    // Nothing to shoot and nothing close (one is heard behind a wall, or seen far off): walk on.
    if (!best && !crowded) { target = null; return false; }

    // ---- the legs: away from what is close, otherwise stand ----
    const ground = groundOf(ctx, me);
    let ax = 0;
    let az = 0;
    if (crowded) {
      for (const e of awake) {
        if (e.d > keep + 3) break;
        if (harmless(e)) continue;
        const w = 1 / Math.max(0.5, e.d);
        ax += (player.pos.x - e.z.pos.x) * w;
        az += (player.pos.z - e.z.pos.z) * w;
      }
      const len = Math.hypot(ax, az);
      if (len > 1e-6) { ax /= len; az /= len; }
      if (len > 1e-6 && !(ground && backTo(ground, ax, az))) backOff(dt, ax, az, ground);
    } else if (ground) backTo(ground, 0, 0);

    // ---- the eyes and the trigger ----
    const aimAt = best || nearest;
    if (aimAt.z !== target) { target = aimAt.z; newError(); }
    ctx.zombies.getHeadPosition(target, head);
    const eye = me.eye;
    const dx = head.x - eye.x;
    const dz = head.z - eye.z;
    const flat = Math.hypot(dx, dz);
    // (Of one that stands in the ground, the Mole, there is no chest to aim at.)
    const sunk = target.mind && target.mind.depth > 0;
    const aimY = sunk || target.speed < HEAD_BELOW_SPEED ? head.y : target.pos.y + target.height * CHEST;
    const yaw = Math.atan2(-dx, -dz) + offX;
    const pitch = Math.atan2(aimY - eye.y, flat) + offY;
    me.turn(yaw, pitch, dt, target);
    const left = Math.hypot(angleDelta(player.yaw, yaw), pitch - player.pitch);
    if (slot && slot.def.auto) {
      // An automatic is fired in bursts: begun as carefully as a single round, held while the
      // view stays near the mark, and broken off for a moment before the next.
      const within = burst > 0 ? BURST_WITHIN : FIRE_WITHIN;
      if (best && loaded && me.onMark(left, within, target) && tapIn <= 0 && burst < BURST) {
        me.hold(target);
        burst += dt;
      } else if (burst > 0) {
        burst = 0;
        tapIn = BURST_PAUSE;
        newError();
      }
    } else {
      burst = 0;
      if (best && loaded && me.onMark(left, FIRE_WITHIN, target) && tapIn <= 0 && me.pull(target)) {
        tapIn = TAP_EVERY;
        newError();
      }
    }
    return true;
  }

  return { name: 'fight', reset, step };
}
