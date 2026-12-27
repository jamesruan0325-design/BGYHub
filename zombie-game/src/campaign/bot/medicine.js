// A habit of the shooter bot (src/campaign/bot.js): the medicine box. It never takes the step,
// it only holds the heal control, as a careful person would: in a calm moment, when the box
// would not be wasted; in a fight only when the next blow may be the last; and on the ground,
// alone, at once, because nothing else gets it up (with a companion on their feet the box is
// not the way up, and it is kept: src/campaign/survivors.js). Once it has begun it holds on
// until the box is used: letting go would throw the seconds away.
import { somebodyStands } from './mates.js';

const HEAL_BELOW = 40;         // health at or under which a box gives all of its 60: a careful person waits for that
const CALM_BEYOND = 15;        // metres: with nothing awake nearer than this the moment is calm
const LAST_RESORT = 15;        // health at or under which the box is used in the middle of a fight

export function createMedicine(ctx, me) {
  let holding = false;

  function step() {
    const survivor = ctx.campaign && ctx.campaign.part ? ctx.campaign.part('survivor') : null;
    const player = ctx.player;
    if (!survivor || survivor.boxes <= 0 || (!survivor.down && player.health >= player.maxHealth)) { holding = false; return false; }
    if (survivor.down && somebodyStands(ctx)) { holding = false; return false; }
    if (!holding) {
      const calm = me.awake.length === 0 || me.awake[0].d > CALM_BEYOND;
      holding = survivor.down || (calm ? player.health <= HEAL_BELOW : player.health <= LAST_RESORT);
      if (holding) me.stats.heals += 1;
    }
    if (holding) me.heal();
    return false;
  }

  return { name: 'medicine', step, reset() { holding = false; } };
}
