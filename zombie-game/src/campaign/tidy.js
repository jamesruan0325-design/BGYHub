// A part of a campaign run (src/campaign/index.js): what a run leaves on things it shares with the
// wave game and that nobody else gives back. Today that is the play HUD: a run with a fight in it
// uses the hit marker, the reload tip, the low-health layer and the damage arcs, and the HUD keeps
// their last content behind an opacity of nothing. The wave game after a visit must find the HUD
// a page that has seen no run has, so the run asks the HUD to put those parts back when it is
// left (hud.freshPlay, which only a campaign run calls).
//
// It stands last in the list of parts: the others have let go of what they held by then. A stage
// that makes a run use another piece of the play HUD (a banner, the new-weapon plate) adds that
// piece to hud.freshPlay.

/**
 * @param {object} ctx  the shared context (hud, once main.js has made it)
 * @returns the part {name: 'tidy', leave}
 */
export function createTidy(ctx) {
  function leave() {
    if (ctx.hud && typeof ctx.hud.freshPlay === 'function') ctx.hud.freshPlay();
  }
  return { name: 'tidy', leave };
}
