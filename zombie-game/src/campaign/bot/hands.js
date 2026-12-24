// A habit of the shooter bot (src/campaign/bot.js): which gun is in the hand. It never takes the
// step, it only presses a number key, as a person who has found a gun would: the long gun for
// the street, the shotgun for what has come close, the scoped rifle for a sleeper far off, and
// the pistol when the others have run dry. It does not juggle: a gun stays in the hand for a
// while unless it is empty.
const CLOSE = 7;               // metres: nearer than this an awake zombie is shotgun work
const STAY = 2.5;              // seconds a gun stays in the hand before another is asked for, unless it has no round left
const THINK_EVERY = 0.4;       // seconds between two thoughts about it

const FOR_THE_STREET = ['rifle', 'smg', 'pistol', 'shotgun', 'sniper'];
const UP_CLOSE = ['shotgun', 'smg', 'rifle', 'pistol', 'sniper'];
const FOR_A_SLEEPER = ['sniper', 'rifle', 'pistol', 'smg', 'shotgun'];

export function createHands(ctx, me) {
  let held = 0;                // seconds the gun in the hand has been there
  let thinkIn = 0;

  function reset() {
    held = 0;
    thinkIn = 0;
  }

  function step(dt) {
    const weapons = ctx.weapons;
    if (!weapons || !Array.isArray(weapons.slots) || ctx.player.downed) return false;
    held += dt;
    thinkIn -= dt;
    if (thinkIn > 0) return false;
    thinkIn = THINK_EVERY;
    const now = weapons.current;
    const rounds = (slot) => slot.mag > 0 || slot.reserve > 0;
    const dry = !rounds(now);
    if (!dry && (held < STAY || now.reloading)) return false;
    const order = me.awake.length > 0 ? (me.awake[0].d < CLOSE ? UP_CLOSE : FOR_THE_STREET)
      : me.asleep.length > 0 ? FOR_A_SLEEPER : FOR_THE_STREET;
    for (const id of order) {
      const index = weapons.slots.findIndex((slot) => slot.id === id);
      const slot = weapons.slots[index];
      if (!slot || !slot.unlocked || !rounds(slot)) continue;
      if (slot !== now) { me.gun(index); held = 0; me.stats.swaps += 1; }
      break;
    }
    return false;
  }

  return { name: 'hands', step, reset };
}
