// A habit of the shooter bot (src/campaign/bot.js): keeping the gun loaded. It never takes the
// step, it only presses the reload key: at once when the magazine is empty, and in a calm moment
// when it is half used.
const CALM_BEYOND = 15;        // metres: with nothing awake nearer than this the moment is calm
const TOP_UP_BELOW = 0.5;      // share of the magazine under which a calm moment is used to reload

export function createReload(ctx, me) {
  let asked = false;             // the key is down for a reload that has not begun yet

  function step() {
    const slot = ctx.weapons && ctx.weapons.current;
    if (!slot || slot.reloading || !(slot.reserve > 0) || slot.mag >= slot.def.magSize) { asked = false; return false; }
    const calm = me.awake.length === 0 || me.awake[0].d > CALM_BEYOND;
    if (slot.mag <= 0 || (calm && slot.mag <= slot.def.magSize * TOP_UP_BELOW)) {
      me.reload();
      if (!asked) me.stats.reloads += 1;
      asked = true;
    }
    return false;
  }
  return { name: 'reload', step, reset() { asked = false; } };
}
