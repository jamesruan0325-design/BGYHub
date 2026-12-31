// A habit of the campaign's bots (src/campaign/bot.js): the chains of the shutters. A shutter is
// worked by standing still beside its chain for three seconds (src/campaign/use.js): the bot
// walks to the place where one stands to pull it, and stands; where standing does not work the
// chain it holds the use control, as the prompt says. It does so for a shutter that is
// shut and in its way out of the shelter it stands in, and for the last shutter once it is
// inside the hall, which finishes the chapter. (Where the way goes on beyond the hall it is the
// hall's south shutter that comes down first, and then the north one goes up: the chains stand in
// that order in the level's list.)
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
      // One without power does not move (src/campaign/film.js).
      const film = ctx.campaign.part('film');
      if (film && film.refuses(chain.id)) continue;
      const left = me.goTo(chain.stand.x, chain.stand.z, dt);
      if (left <= STAND_WITHIN) {
        me.stop();
        // A chain that standing does not work (the first room's while a thing of the room lies
        // untaken: the idle bot, which goes for nothing, leaves the west table as it is) is worked
        // as its prompt says, by the use control, held.
        const use = ctx.campaign.part('use');
        const now = use && use.snapshot ? use.snapshot() : null;
        if (now && now.id === chain.id && !now.still && !now.blocked) me.use();
      }
      return true;
    }
    return false;
  }

  return { name: 'chain', reset, step };
}
