// Two habits of the campaign's bots (src/campaign/bot.js) for a run with companions who can be
// harmed (src/campaign/squadlife.js). They teach the bots what the rules among four ask of a
// player, and nothing about shooting.
//
//   lie    on the ground with a companion on their feet, it stays where it lies: somebody comes,
//          and whoever crawls on along the way is harder to reach. It goes on shooting (the
//          fight comes before this habit) and does not hold its box, which is not the way up
//          while somebody can lift (src/campaign/bot/medicine.js). Every bot has it
//   lift   a companion is on the ground within WITHIN metres of path and nothing awake is
//          within CLEAR metres: it goes to them and stands beside them until they are up.
//          Standing still fills the ring (design 6.3), so the keys and the thumbs do it alike,
//          with no control. The idle bot, which goes for nothing, does not have it
const CLEAR = 6;               // metres: with an awake infected nearer than this nobody kneels down
const WITHIN = 15;             // metres of path to a companion on the ground that it will walk
const BESIDE = 1.1;            // metres from them at which it stands (the ring's reach is 1.6)
const RUN_BEYOND = 4;          // metres beyond which it runs to them

/** True when a companion of the run is on their feet (the rules' records: none while the squad cannot be harmed). */
export function somebodyStands(ctx) {
  const survivor = ctx.campaign && ctx.campaign.part ? ctx.campaign.part('survivor') : null;
  const records = survivor && survivor.records ? survivor.records : null;
  if (!records) return false;
  for (let i = 1; i < records.length; i++) if (!records[i].down && !records[i].dead) return true;
  return false;
}

export function createLie(ctx, me) {
  function step() {
    if (!ctx.player.downed || !somebodyStands(ctx)) return false;
    me.stop();
    return true;
  }
  return { name: 'lie', step };
}

export function createLift(ctx, me) {
  function step(dt) {
    const squad = ctx.survivors;
    const p = ctx.player;
    if (!squad || squad.length < 2 || !p.alive || p.downed) return false;
    const survivor = ctx.campaign && ctx.campaign.part ? ctx.campaign.part('survivor') : null;
    if (!survivor || !survivor.records || survivor.records.length < 2) return false;
    if (me.awake.length > 0 && me.awake[0].d < CLEAR) return false;
    let best = null;
    let least = WITHIN;
    for (let k = 1; k < squad.length; k++) {
      const b = squad[k];
      if (b.alive === false || !b.downed) continue;
      const field = ctx.navs ? ctx.navs[k] : null;
      const metres = field ? field.distanceTo(p.pos.x, p.pos.z) : Math.hypot(b.pos.x - p.pos.x, b.pos.z - p.pos.z);
      if (metres <= least) { least = metres; best = b; }
    }
    if (!best) return false;
    const d = Math.hypot(best.pos.x - p.pos.x, best.pos.z - p.pos.z);
    if (d > BESIDE) me.goTo(best.pos.x, best.pos.z, dt, d > RUN_BEYOND);
    else me.stop();
    return true;
  }
  return { name: 'lift', step };
}
