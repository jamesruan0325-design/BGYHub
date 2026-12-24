// Which of the two games a run plays, and the one place where the second is made known.
//
// 'wave' is the released game: waves in the arena, a score, a best. 'campaign' is the journey
// (src/campaign/), in a build that holds one. The two never run together. Each has a world, a path
// field and oil drums of its own, and the context holds those of the game that is on: every system
// reads ctx.world, ctx.nav and ctx.barrels at each use, so swapping the three swaps the place.
//
// A campaign makes itself known with register(). The object it hands over is the contract of
// src/campaign/index.js:
//   enter(options)  start a run. Called on every start of a campaign run, after main.js has shown
//                   no arena (see enter() below) and reset every shared system. It puts its own
//                   world, path field and drums into ctx.world, ctx.nav and ctx.barrels, places the
//                   player and sets what it wants of the shared systems (a checkpoint's weapons,
//                   player.regenCap, player.floor). `options` is the payload of the start, as given.
//   leave()         the run is left for the wave game or the title: hide the level and give back
//                   whatever it set on shared systems. The arena's three are put back here.
//   step(dt)        one simulation step of a run, in the place of the wave game's director.
//   bot(dt)         optional: the test bot's frame (debug.bot), in the place of the wave game's bot.
// Until one is registered a start that asks for the campaign is refused: nothing changes, and one
// warning is written to the console.

export const GAMES = ['wave', 'campaign'];

/**
 * @param {object} ctx  the shared context, with the arena's world, nav and barrels in place. This
 *   writes ctx.game ('wave'), ctx.campaign (null) and ctx.arena (the arena's three, for good).
 * @param {{warn?: (message: string) => void}} [options]  where a refusal is written (console.warn)
 */
export function createGames(ctx, options = {}) {
  const warn = options.warn || ((message) => console.warn(message));
  const arena = { world: ctx.world, nav: ctx.nav, barrels: ctx.barrels };
  ctx.game = 'wave';
  ctx.campaign = null;
  ctx.arena = arena;

  /** Make the campaign known. Throws on an object that could not be run. */
  function register(campaign) {
    for (const name of ['enter', 'leave', 'step']) {
      if (!campaign || typeof campaign[name] !== 'function') throw new TypeError(`games: a campaign needs ${name}()`);
    }
    ctx.campaign = campaign;
    return campaign;
  }

  /**
   * The game a start asks for: 'wave' with no payload, with one that names no game, or with
   * game 'wave'; 'campaign' when one is registered. Null, after one warning, for a game this
   * build cannot play: the caller then changes nothing.
   */
  function wanted(payload) {
    const game = payload && payload.game !== undefined && payload.game !== null ? payload.game : 'wave';
    if (game === 'wave') return 'wave';
    if (game === 'campaign' && ctx.campaign) return 'campaign';
    warn(game === 'campaign'
      ? '[game] start refused: this build holds no campaign'
      : `[game] start refused: no game called ${JSON.stringify(game)}`);
    return null;
  }

  /**
   * Show the place of `game` and name it in ctx.game. The same game again changes nothing at all,
   * so a page that only ever plays waves never comes past the first line.
   * Into the campaign: the arena is hidden and its drums are put away; the level itself comes with
   * the campaign's enter(), which the caller calls once the shared systems are reset.
   * Back to the wave game: the campaign leaves, and the arena's world, path field and drums are in
   * the context again, shown and standing as they were.
   */
  function enter(game) {
    if (game === ctx.game) return;
    if (game === 'campaign') {
      if (!ctx.campaign) throw new Error('games: no campaign is registered');
      arena.world.setVisible(false);
      arena.barrels.setActive(false);
      ctx.game = 'campaign';
      return;
    }
    ctx.campaign.leave();
    ctx.world = arena.world;
    ctx.nav = arena.nav;
    ctx.barrels = arena.barrels;
    arena.world.setVisible(true);
    arena.barrels.setActive(true);
    ctx.game = 'wave';
  }

  return { arena, register, wanted, enter };
}
