// A habit of the shooter bot (src/campaign/bot.js): taking what lies on the road. A thing lies
// in a pool of light of its own colour; a person who sees one a few metres from their way, and
// has room for it, steps over and takes it. It goes for nothing it has not seen, nothing it has
// no room for, and nothing while there is somebody to fight (the fight habit is tried first).
// What it has seen once it remembers: the box at the other end of the table is not forgotten
// while it picks up the gun. On the ground it crawls for a medicine box and for nothing else.
// The things of the chapter's first room it need not see: the first objective names them and its
// mark stands on each in turn (the items part's `gear`, src/campaign/guide.js), and a person who
// follows the mark finds them whichever way the first view looks.
//
// Taking itself is the game's: whoever walks over a thing takes it (src/campaign/items.js),
// which is all the idle bot ever does.
const NOTICE = 10;             // metres at which a pool of light on the ground is made out
const CLOSE_BY = 3;            // metres: this near a thing is noticed whichever way the bot looks
const VIEW_HALF_ANGLE = 0.93;  // radians either side of where it looks (the same as for the infected)
const GIVE_UP = 6;             // seconds of walking toward a thing before it is left alone for good
const LOOK_EVERY = 0.2;        // seconds between two looks for things

export function createTake(ctx, me) {
  const origin = { x: 0, y: 0, z: 0 };
  const ray = { x: 0, y: 0, z: 0 };
  const left = new Set();      // ids of things it gave up on
  const known = new Set();     // ids of things it has seen lying
  let goal = null;
  let going = 0;
  let lookIn = 0;

  function reset() {
    left.clear();
    known.clear();
    goal = null;
    going = 0;
    lookIn = 0;
  }

  /** Nothing between the eye and the thing. */
  function sees(thing) {
    const eye = me.eye;
    const dx = thing.x - eye.x;
    const dy = thing.y + 0.15 - eye.y;
    const dz = thing.z - eye.z;
    const d = Math.hypot(dx, dy, dz);
    if (d < 1e-3) return true;
    origin.x = eye.x; origin.y = eye.y; origin.z = eye.z;
    ray.x = dx / d; ray.y = dy / d; ray.z = dz / d;
    const hit = ctx.world.raycast(origin, ray, d);
    return !hit || hit.dist >= d - 0.05;
  }

  function look(items) {
    const p = ctx.player;
    const fx = -Math.sin(p.yaw);
    const fz = -Math.cos(p.yaw);
    const cosView = Math.cos(VIEW_HALF_ANGLE);
    let best = null;
    let bestD = Infinity;
    // What the first objective tells of (null beyond the first room, or where a chapter marks nothing).
    const told = items.gear ? items.gear.left : null;
    for (const thing of items.lying) {
      if (left.has(thing.id)) continue;
      if (p.downed && thing.kind !== 'box') continue;
      const dx = thing.x - p.pos.x;
      const dz = thing.z - p.pos.z;
      const d = Math.hypot(dx, dz);
      if (d > NOTICE) continue;
      if (!known.has(thing.id)) {
        let marked = false;
        if (told) for (let i = 0; i < told.length; i++) if (told[i].id === thing.id) { marked = true; break; }
        if (!marked) {
          if (d > CLOSE_BY && (dx * fx + dz * fz) / d < cosView) continue;
          if (!sees(thing)) continue;
        }
        known.add(thing.id);
      }
      if (d >= bestD || !items.roomFor(thing)) continue;
      best = thing;
      bestD = d;
    }
    return best;
  }

  function step(dt) {
    const items = ctx.campaign && ctx.campaign.part ? ctx.campaign.part('items') : null;
    if (!items) return false;
    if (goal && !items.lying.includes(goal)) { goal = null; me.stats.took += 1; }
    if (goal && !items.roomFor(goal)) goal = null;
    // Gone down on the way to a gun or to ammunition: on the ground only a medicine box is worth the crawl.
    if (goal && ctx.player.downed && goal.kind !== 'box') goal = null;
    lookIn -= dt;
    if (!goal && lookIn <= 0) {
      lookIn = LOOK_EVERY;
      goal = look(items);
      going = 0;
    }
    if (!goal) return false;
    going += dt;
    if (going > GIVE_UP) { left.add(goal.id); goal = null; return false; }
    const pos = ctx.player.pos;
    const dx = goal.x - pos.x;
    const dz = goal.z - pos.z;
    const d = Math.hypot(dx, dz);
    if (d < 1e-3) return true;
    me.turn(Math.atan2(-dx, -dz), 0, dt);
    me.walk(dx / d, dz / d);
    return true;
  }

  /** Another habit had the step (a fight): the thing is looked for again afterwards. */
  function rest() {
    goal = null;
    going = 0;
  }

  return { name: 'take', reset, step, rest };
}
