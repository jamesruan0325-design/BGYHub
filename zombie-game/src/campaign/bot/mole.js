// A habit of the campaign's bots (src/campaign/bot.js): the Mole (src/campaign/special/mole.js).
//
//   the ring    the ground cracks under its own feet: it runs out of the ring, the way that is open
//               and nearest to the one it was walking
//   held        the Mole has it by the legs: it looks down at it and shoots until it lets go
//   the kick    the Mole has a companion within WITHIN metres and nothing else awake is close: it
//               goes there and stands beside them, which is all a kick asks for. From farther off
//               the Mole is a body to shoot at like any other, and the fight habit has it
//
// The bot knows of the Mole what a player is told in the same moment: that the ground cracks under
// their feet and where the ring's middle is, that they are held, and who else is. What it does about
// it, it does as late as this player does anything (me.reaction). The heap that travels it leaves
// alone: there is nothing to be done about it but to be ready.
import { angleDelta } from '../../mathutil.js';

const WAYS = 16;               // directions it looks at for the way out of the ring
const PROBES = [0.8, 1.6, 2.4, 3.2]; // metres along a way out that must be open ground
const OUT = 0.6;               // metres beyond the ring's reach at which it is content
const NEAR = 5;                // metres: awake infected nearer than this are not run into
const WITHIN = 8;              // metres of path to a companion who is held that it will run for a kick
const BESIDE = 1.2;            // metres from them, or from the Mole, at which it stands (the kick's reach is 1.6)
const RUN_BEYOND = 3;          // metres beyond which it runs there
const CLEAR = 3;               // metres: with something else awake nearer than this nobody goes to kick
const AIM_ERROR = 0.022;       // radians: the same hand as in a fight (src/campaign/bot/fight.js)
const FIRE_WITHIN = 0.05;      // radians: what has you by the legs is not missed by a hair
const TAP_EVERY = 0.19;        // seconds between two pulls of the trigger
const BODY = 0.55;             // share of what stands out of the ground of the Mole at which it is aimed at

export function createMole(ctx, me) {
  const way = { x: 0, z: 0 };
  let ring = null;             // {x, z, reach, at}: the ground is cracking under the bot's own feet since `at`
  let grip = null;             // {whom, at}: the Mole has somebody since `at`
  let out = null;              // the way out of the ring it has picked
  let tapIn = 0;
  let offX = 0;
  let offY = 0;
  if (ctx.events && typeof ctx.events.on === 'function') {
    ctx.events.on('campaign:special:mole', (e) => {
      if (e.phase === 'crack') ring = e.whom === 'you' ? { x: e.x, z: e.z, reach: e.escape, at: me.time } : null;
      else ring = null;
      grip = e.phase === 'hold' ? { whom: e.whom, at: me.time } : null;
      out = null;
    });
  }

  function reset() {
    ring = null;
    grip = null;
    out = null;
    tapIn = 0;
    offX = 0;
    offY = 0;
  }

  function newError() {
    const bell = () => (me.rand() + me.rand() + me.rand() - 1.5) * 2;
    const spread = me.aimError(AIM_ERROR);
    offX = bell() * spread;
    offY = bell() * spread;
  }

  const mole = () => {
    for (const z of ctx.zombies.list) if (z.alive && z.type === 'mole') return z;
    return null;
  };

  /** The way out: open for as far as it takes, not at somebody awake, and as little of a turn as can be. */
  function wayOut() {
    const pos = ctx.player.pos;
    const vel = ctx.player.vel;
    const ground = me.chapter.fields.bySurvivor && me.chapter.fields.bySurvivor[0] ? me.chapter.fields.bySurvivor[0] : me.chapter.fields.route;
    let tx = vel ? vel.x : 0;
    let tz = vel ? vel.z : 0;
    if (Math.hypot(tx, tz) < 0.5) {
      me.chapter.fields.route.sampleDir(pos.x, pos.z, way);
      tx = way.x;
      tz = way.z;
    }
    const len = Math.hypot(tx, tz) || 1;
    let best = null;
    let most = -Infinity;
    for (let k = 0; k < WAYS; k++) {
      const a = (k / WAYS) * Math.PI * 2;
      const x = Math.sin(a);
      const z = Math.cos(a);
      let open = 0;
      while (open < PROBES.length && ground.isWalkable(pos.x + x * PROBES[open], pos.z + z * PROBES[open])) open += 1;
      let worth = open * 2 + (x * tx + z * tz) / len;
      for (const e of me.awake) {
        if (e.d > NEAR) break;
        worth -= Math.max(0, ((e.z.pos.x - pos.x) * x + (e.z.pos.z - pos.z) * z) / Math.max(0.5, e.d)) * 3;
      }
      if (worth > most) { most = worth; best = { x, z }; }
    }
    return best;
  }

  /** The ground cracks under it. */
  function run(dt) {
    const pos = ctx.player.pos;
    if (Math.hypot(pos.x - ring.x, pos.z - ring.z) > ring.reach + OUT) return false;
    if (!out) out = wayOut();
    me.turn(Math.atan2(-out.x, -out.z), 0, dt);
    me.walk(out.x, out.z, true);
    return true;
  }

  /** It is held: down at it, and shoot. */
  function shoot(z, dt) {
    const eye = me.eye;
    const dx = z.pos.x - eye.x;
    const dz = z.pos.z - eye.z;
    const yaw = Math.atan2(-dx, -dz) + offX;
    const pitch = Math.atan2(z.pos.y + z.bodyTop * BODY - eye.y, Math.hypot(dx, dz)) + offY;
    me.turn(yaw, pitch, dt, z);
    const left = Math.hypot(angleDelta(ctx.player.yaw, yaw), pitch - ctx.player.pitch);
    const slot = ctx.weapons.current;
    const loaded = slot && slot.mag > 0 && !slot.reloading;
    if (!loaded || !me.onMark(left, FIRE_WITHIN, z)) return true;
    if (slot.def.auto) me.hold(z);
    else if (tapIn <= 0 && me.pull(z)) { tapIn = TAP_EVERY; newError(); }
    return true;
  }

  /** A companion is held: there, and stand still beside them. */
  function kick(z, dt) {
    const at = ctx.survivors ? ctx.survivors.find((s, i) => i > 0 && s.held) : null;
    if (!at) return false;
    for (const e of me.awake) { if (e.z !== z) { if (e.d < CLEAR) return false; break; } }
    const pos = ctx.player.pos;
    const i = ctx.survivors.indexOf(at);
    const field = ctx.navs ? ctx.navs[i] : null;
    const metres = field ? field.distanceTo(pos.x, pos.z) : Math.hypot(at.pos.x - pos.x, at.pos.z - pos.z);
    if (!(metres <= WITHIN)) return false;
    const d = Math.min(Math.hypot(at.pos.x - pos.x, at.pos.z - pos.z), Math.hypot(z.pos.x - pos.x, z.pos.z - pos.z));
    if (d > BESIDE) me.goTo(at.pos.x, at.pos.z, dt, d > RUN_BEYOND);
    else me.stop();
    return true;
  }

  function step(dt) {
    if (tapIn > 0) tapIn -= dt;
    if (ring && me.time - ring.at >= me.reaction) return run(dt);
    if (!grip || me.time - grip.at < me.reaction || ctx.player.downed) return false;
    const z = mole();
    if (!z) { grip = null; return false; }
    return grip.whom === 'you' ? shoot(z, dt) : kick(z, dt);
  }

  return { name: 'mole', reset, step };
}
