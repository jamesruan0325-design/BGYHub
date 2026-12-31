// A habit of the campaign's bots (src/campaign/bot.js) for a chapter that plays before a sheet
// (src/campaign/film.js): it does what the film wants done next, as the objective line says it. The can,
// then the generator; the new reel, then the machine; where a hand is wanted it stands and holds the use
// control. It asks the part and not the level, and everywhere else the way's own field leads on.
//
// And how such a bot walks: round whoever stands in its way, and slowly while the film plays, since one
// that is touched wakes (wayRound(), which `me.walk` goes through). With CONFIG.campaign.bot.clumsy it
// does not: it walks straight on, as somebody does who does not see it coming.
import { CONFIG } from '../../config.js';

const HAND_WITHIN = 1.2;       // m from a thing at which it holds the use control...
const STAND_WITHIN = 0.6;      // ...and at which it stops walking
const ROUND = 3;               // m from one that stands at which the step begins to bend
const CLOSE = 1.4;             // m at which it also steps back from it
const PASSED = 0.35;           // cosine of the angle to the way beyond which one lies behind
const SLOW = 0.5;              // share of the walk past one that stands, while the film plays
const STUCK = [[1.5, 3], [4, 8]];      // who has not got so many metres from a place in so many seconds goes straight:
                                       // it stands before them, or it walks in a ring among them...
const STRAIGHT = 2;            // ...for so long, s: whoever stands there wakes
const HANDS = new Set(['gen', 'table', 'change']);

const filmOf = (ctx) => {
  const film = ctx.campaign && ctx.campaign.part ? ctx.campaign.part('film') : null;
  return film && film.on ? film : null;
};

export function createFilmHabit(ctx, me) {
  function step(dt) {
    const film = filmOf(ctx);
    if (!film || ctx.player.downed) return false;
    const goal = film.goal();
    if (!goal || !goal.thing || !(HANDS.has(goal.id) || goal.id === 'can' || goal.id === 'tin')) return false;
    const left = me.goTo(goal.thing.x, goal.thing.z, dt);
    if (!HANDS.has(goal.id)) return true;
    if (left < STAND_WITHIN) me.stop();
    if (left < HAND_WITHIN) me.use();
    return true;
  }
  return { name: 'film', step };
}

/** How a bot of such a chapter walks: wayRound(wx, wz, dt) -> the step it takes instead, {x, z, slow}. */
export function createWayRound(ctx) {
  const out = { x: 0, z: 0, slow: false };
  const marks = STUCK.map(([metres, seconds]) => ({ metres, seconds, x: 0, z: 0, still: 0 }));
  let straight = 0;

  function wayRound(wx, wz, dt) {
    out.x = wx;
    out.z = wz;
    out.slow = false;
    const film = filmOf(ctx);
    if (!film || film.core.state === 'over' || (CONFIG.campaign.bot && CONFIG.campaign.bot.clumsy)) return out;
    const p = ctx.player.pos;
    if (straight > 0) straight -= dt;
    for (const m of marks) {
      if (straight > 0 || Math.hypot(p.x - m.x, p.z - m.z) > m.metres) { m.x = p.x; m.z = p.z; m.still = 0; } else m.still += dt;
    }
    if (straight > 0) return out;
    if (marks.some((m) => m.still > m.seconds)) straight = STRAIGHT;
    let ax = 0;
    let az = 0;
    for (const z of ctx.zombies.list) {
      if (!z.alive || !z.dormant) continue;
      const dx = p.x - z.pos.x;
      const dz = p.z - z.pos.z;
      const d = Math.hypot(dx, dz);
      if (d > ROUND || d < 1e-3 || (dx * wx + dz * wz) / d > PASSED) continue;
      // To the side one is on already, the more the nearer; and at arm's length away from it as well.
      let sx = -wz;
      let sz = wx;
      if (sx * dx + sz * dz < 0) { sx = -sx; sz = -sz; }
      const k = (ROUND - d) / 1.6;
      ax += sx * k + (d < CLOSE ? dx / d : 0);
      az += sz * k + (d < CLOSE ? dz / d : 0);
    }
    if (ax === 0 && az === 0) return out;
    const x = wx + ax;
    const z = wz + az;
    const l = Math.hypot(x, z);
    if (l > 1e-3) { out.x = x / l; out.z = z / l; }
    out.slow = film.core.plays;
    return out;
  }

  return {
    wayRound,
    reset() { straight = 0; for (const m of marks) { m.x = m.z = m.still = 0; } },
    share: SLOW,
  };
}
