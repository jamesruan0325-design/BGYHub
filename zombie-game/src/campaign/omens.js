// A part of a campaign run (src/campaign/index.js): what is seen before a tide (design 7.5: "lamps
// within 60 m dip twice"). When the director warns of a tide ('campaign:tide'), every burning lamp
// and tube within CONFIG.campaign.sound.dip.reach metres of the player dips twice in the
// warning's seconds, as a town's lamps do when something heavy is switched on down the line: the
// glass of the head, its halo, and the light of the pool that stands on it.
//
// Nothing is made for it. A dip is a number between 0 and 1 that the chapter's world keeps for
// each lamp (world.setLampLevel, src/campaign/levelworld.js) and multiplies into colours and a
// light's power that are written anyway: no light, mesh or material is created, and a frame
// draws what it drew. The level is not the lamp's switch: a lamp that is out for another reason
// (world.setLamp) stays out through a dip and after it.
//
// Every lamp is at its full level again when the warning's seconds are over, when the run ends,
// when it is left, and at every start: the chapter stays loaded between runs, so a start puts
// back whatever an earlier run may have left.
//
// The part listens to nothing until a run begins and to nothing after it is left.
import { CONFIG } from '../config.js';

/**
 * How bright the lamps are `t` seconds into a warning of `seconds`: 1, except inside a dip.
 * Pure: the shape of CONFIG.campaign.sound.dip and nothing else.
 * @param {{at: number[], width: number, depth: number, fall: number, rise: number}} dip
 */
export function dipLevel(dip, t, seconds) {
  if (!(seconds > 0) || t < 0 || t >= seconds) return 1;
  const length = dip.width * seconds;
  let level = 1;
  for (const share of dip.at) {
    const x = (t - share * seconds) / length;          // 0 to 1 across this dip
    if (x <= 0 || x >= 1) continue;
    let here = dip.depth;
    if (x < dip.fall) here = 1 - (1 - dip.depth) * (x / dip.fall);
    else if (x > 1 - dip.rise) here = dip.depth + (1 - dip.depth) * ((x - (1 - dip.rise)) / dip.rise);
    if (here < level) level = here;
  }
  return level;
}

/**
 * @param {object} ctx   the shared context (events, player)
 * @param {object} host  the frame of the run (src/campaign/index.js)
 * @returns the part {name: 'omens', enter, leave, step, end, snapshot}. snapshot():
 *   {dipping, lamps, level, warnings}: a warning's dip is running; how many lamps it holds; how
 *   bright they are now (1 outside a dip); warnings seen in this run
 */
export function createOmens(ctx, host) {
  const D = CONFIG.campaign.sound.dip;
  const events = ctx.events;
  const held = [];                // indexes into world.lampHeads of the lamps this warning dips
  let world = null;
  let off = null;                 // takes the listener off the bus again
  let clock = -1;                 // seconds into the warning; below 0: no warning runs
  let seconds = 0;
  let level = 1;
  let warnings = 0;

  /** Every lamp of the chapter burns at its full level, whoever dipped it and whenever. */
  function restore() {
    if (world) {
      const heads = world.lampHeads;
      for (let i = 0; i < heads.length; i++) if (heads[i].level !== 1) world.setLampLevel(i, 1);
    }
    held.length = 0;
    clock = -1;
    level = 1;
  }

  function warned(tide) {
    if (!host.playing || !world || !(tide && tide.seconds > 0)) return;
    restore();                    // a warning inside a warning starts the dips again from full
    const p = ctx.player.pos;
    const heads = world.lampHeads;
    for (let i = 0; i < heads.length; i++) {
      const L = heads[i];
      if (L.lit && L.glow >= 0 && Math.hypot(L.x - p.x, L.z - p.z) <= D.reach) held.push(i);
    }
    clock = 0;
    seconds = tide.seconds;
    warnings += 1;
  }

  function enter(chapter) {
    if (off) off();
    world = chapter.world;
    restore();
    warnings = 0;
    off = events.on('campaign:tide', warned);
  }

  function leave() {
    if (off) off();
    off = null;
    restore();
    world = null;
  }

  function step(dt) {
    if (clock < 0) return;
    clock += dt;
    if (clock >= seconds) { restore(); return; }
    const now = dipLevel(D, clock, seconds);
    if (now === level) return;
    level = now;
    for (let i = 0; i < held.length; i++) world.setLampLevel(held[i], now);
  }

  function snapshot() {
    return { dipping: clock >= 0, lamps: held.length, level, warnings };
  }

  return { name: 'omens', enter, leave, step, end: restore, snapshot };
}
