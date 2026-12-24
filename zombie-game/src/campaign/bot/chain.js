// A habit of the campaign's bots (src/campaign/bot.js): the chains of the shutters. A shutter is
// worked by standing still beside its chain for three seconds (src/campaign/use.js): the bot
// walks to the place where one stands to pull it, and stands. It does so for a shutter that is
// shut and in its way out of the shelter it stands in, and for the last shutter once it is
// inside the hall, which finishes the chapter.
//
// It needs the run it plays in (ctx.campaign and its part 'doors'); a bot that is only handed a
// level has no chain to work and walks on.
const STAND_WITHIN = 0.35;     // metres from the standing place at which it stops walking

export function createChain(ctx, me) {
  let chains = null;           // the chapter's chains, asked once a run
  let level = null;

  function reset() {
    chains = null;
    level = null;
  }

  function step(dt) {
    const doors = ctx.campaign && ctx.campaign.part ? ctx.campaign.part('doors') : null;
    if (!doors || !doors.chains) return false;
    // On the ground nobody works a chain (src/campaign/use.js): crawling to one would be for nothing.
    if (ctx.player.downed) return false;
    if (!chains || level !== me.chapter.level) { chains = doors.chains(); level = me.chapter.level; }
    const pos = ctx.player.pos;
    const zone = level.zoneAt(pos.x, pos.z);
    if (!zone) return false;
    for (const chain of chains) {
      if (chain.zone !== zone.id) continue;
      const open = level.doors[chain.id].step > 0;
      // Shut and to be opened, or open and to be pulled down behind it.
      if (chain.role === 'open' ? open : !open) continue;
      const left = me.goTo(chain.stand.x, chain.stand.z, dt);
      if (left <= STAND_WITHIN) me.stop();
      return true;
    }
    return false;
  }

  return { name: 'chain', reset, step };
}
