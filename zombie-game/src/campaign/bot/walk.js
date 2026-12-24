// A habit of the campaign's bots (src/campaign/bot.js): walking the way. It goes where the
// chapter's route field points, from wherever it stands to the end, and looks where it goes.
// Every bot has it, and it is the last habit tried: what a bot does when nothing else asks for
// the step.
const STUCK_AFTER = 1.2;       // seconds without getting on before it tries a step to the side
const STUCK_MOVED = 0.4;       // metres it must have moved in that time not to count as stuck
const SIDE_STEP_TIME = 0.5;    // seconds of stepping to the side

export function createWalk(ctx, me) {
  const dir = { x: 0, z: 0 };
  let markX = 0;
  let markZ = 0;
  let markTime = 0;
  let side = 0;                // -1 or 1 while it steps aside, else 0
  let sideLeft = 0;
  let sideNext = 1;

  function reset() {
    const p = ctx.player.pos;
    markX = p.x;
    markZ = p.z;
    markTime = 0;
    side = 0;
    sideLeft = 0;
    sideNext = 1;
  }

  function step(dt) {
    const pos = ctx.player.pos;
    me.chapter.fields.route.sampleDir(pos.x, pos.z, dir);
    if (dir.x === 0 && dir.z === 0) return true;       // standing on the end of the way
    me.turn(Math.atan2(-dir.x, -dir.z), 0, dt);
    // The body goes exactly where the field points, whichever way the view has got to so far.
    let wx = dir.x;
    let wz = dir.z;

    // ---- not getting on: a step to the side, one way and then the other ----
    markTime += dt;
    if (markTime >= STUCK_AFTER) {
      if (Math.hypot(pos.x - markX, pos.z - markZ) < STUCK_MOVED && side === 0) {
        side = sideNext;
        sideNext = -sideNext;
        sideLeft = SIDE_STEP_TIME;
        me.stats.stuck += 1;
      }
      markX = pos.x;
      markZ = pos.z;
      markTime = 0;
    }
    if (side !== 0) {
      wx = -dir.z * side;
      wz = dir.x * side;
      sideLeft -= dt;
      if (sideLeft <= 0) side = 0;
    }
    me.walk(wx, wz);
    return true;
  }

  /** Another habit had the step: standing still to shoot is not being stuck. */
  function rest() {
    const p = ctx.player.pos;
    markX = p.x;
    markZ = p.z;
    markTime = 0;
  }

  return { name: 'walk', reset, step, rest };
}
