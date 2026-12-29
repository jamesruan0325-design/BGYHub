// A habit of the campaign's bots that fight (src/campaign/bot.js): the fuse box of a street whose
// lamps the Lamp-Snuffer has put out. The box's own small lamp blinks and the radar has its mark
// (src/hud.js, showBox), so the bot knows where it is as a player does: from the map, when the box
// is near. It lets the thing sink in first, and goes when nothing presses: nobody awake near, and
// nobody to shoot at (the habit of fighting comes before this one, so while the Lamp-Snuffer itself
// is in sight that is what the bot does). Then it walks there and stands still beside it until the
// switch is thrown (src/campaign/use.js). A detour of more than WITHIN metres it leaves: the dark
// costs less. In the bus yard (src/campaign/bus.js) nobody passes by, they hold it for a minute and a
// half: there the box is worth the way across, until the engine runs.
const WITHIN = 22;             // metres of the way to a box for which it turns aside
const IN_HOLD = 40;            // and to the box of the yard it holds
const SINK_IN = 8;             // it goes this many times its own reaction after a box is wanted: 2.4 s with the mouse, 3.6 s with the thumbs, 8 s for a newcomer
const CLEAR = 14;              // metres: with somebody awake nearer than this it does not go, and leaves off
const STAND_WITHIN = 0.35;     // metres from the standing place at which it stops walking
const GIVE_UP = 20;            // seconds spent on one box after which it is left alone for the run

export function createFuse(ctx, me) {
  let wanted = null;           // the id of the box that is wanted
  let since = 0;               // seconds it has been
  let going = 0;               // seconds spent on it
  const left = new Set();

  function reset() {
    wanted = null;
    since = 0;
    going = 0;
    left.clear();
  }

  function step(dt) {
    const three = ctx.campaign && ctx.campaign.part ? ctx.campaign.part('specials') : null;
    const row = three ? three.snapshot().snuffer : null;
    const box = row ? row.box : null;
    if (!box) { wanted = null; return false; }
    if (box.id !== wanted) { wanted = box.id; since = 0; going = 0; }
    since += dt;
    if (left.has(box.id) || since < SINK_IN * me.reaction || ctx.player.downed) return false;
    for (const e of me.awake) if (e.d < CLEAR) return false;
    const { stand } = me.chapter.level.fuses.find((f) => f.id === box.id);
    const bus = ctx.campaign.part('bus');
    const held = !!bus && !!bus.hold && bus.place.zone === box.zone;
    if (held && bus.clock.caught) return false;
    const { pos } = ctx.player;
    const field = me.chapter.fields.bySurvivor ? me.chapter.fields.bySurvivor[0] : null;
    const metres = field ? field.distanceTo(stand.x, stand.z) : Math.hypot(stand.x - pos.x, stand.z - pos.z);
    if (!(metres <= (held ? IN_HOLD : WITHIN))) return false;
    going += dt;
    if (going > GIVE_UP) { left.add(box.id); return false; }
    if (Math.hypot(stand.x - pos.x, stand.z - pos.z) <= STAND_WITHIN) me.stop();
    else me.goTo(stand.x, stand.z, dt);
    return true;
  }

  return { name: 'fuse', reset, step };
}
