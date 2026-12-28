// A part of a campaign run (src/campaign/index.js): the two held buttons of the touch controls,
// 用 / USE and 药 / MED. A person on a phone has no E and no F; without these two the gate cannot
// be started and a medicine box cannot be used.
//
// The buttons themselves are the input layer's (src/input.js, holdButtons): a finger on one makes
// input.state.use or input.state.heal true, as the key does. This part only says when they are
// there. They are made when a run begins and taken out of the page when it is left, so a page
// that plays waves has the touch layer the released game has, before a visit and after it.
//
//   USE shows while something is in reach ('campaign:use' carries an id), and a screen reader is
//       told what a press would do (the verb the event carries; for a companion in reach, to lift
//       them or to give them medicine). It also shows while a player
//       who is down with no medicine box to crawl to is offered the way out of the try (the
//       survivor part's snapshot: reach.giveUp.offered): holding it gives the try up
//   MED shows while a medicine box is carried, standing or on the ground; while the box would go to a
//       companion under the aim (the survivor part's boxFor) a screen reader is told so
//
// One thing more is the touch page's alone (owner's decision E-7): its auto-fire takes the gate's
// loudspeaker while the hold runs. For the length of a run this part hands the input layer the
// gate part's answer (src/campaign/events.js, sight()): how far along the crosshair a shot would
// find the loudspeaker now, or -1. The layer asks it only while no infected is under the
// crosshair, and looks for walls and for the infected on the way itself (src/input.js,
// autoFireAt). When the run is left the layer is told to ask nothing, as on a page that never
// played one.
//
// On a page without touch controls the input layer does nothing with any of it.
const GIVE_UP = 'campaign.down.touchGiveUp';      // what a screen reader is told the button does then
// A companion in reach is named by what is done for them ('campaign:use' with kind 'mate' and the verb
// 'lift' or 'give'): the button's name for a screen reader, which the prompt on the screen says with their name.
// The two verbs are two buttons': a companion on the ground is lifted with USE; the medicine box goes to a
// companion under the aim with MED (USE does not work a gift, so it is not put up for one).
// The Mole that has a companion by the legs is kicked off with USE (kind 'kick').
const MATE = { lift: 'campaign.squad.touch.lift', give: 'campaign.squad.touch.give', kick: 'campaign.squad.touch.kick' };

/**
 * What the USE button is named for the thing in reach, from the event that says it ('campaign:use'):
 * a key of the string table, true when the thing names nothing, null when nothing is in reach that USE works.
 */
export function useName(e) {
  if (!e || !e.id) return null;
  if (e.kind === 'mate') return e.verb === 'lift' ? MATE.lift : null;
  if (e.kind === 'kick') return MATE.kick;
  return e.verb || true;
}

/**
 * What the MED button is: false with no box, and false while the box waits (`waits`: the player is on the
 * ground and a companion is on their feet: the rules refuse the box then, and a button that does nothing is
 * not put up); the key of its name while the box would go to a companion (`boxFor`: their id, the survivor
 * part's); true for the player's own.
 */
export function healName(boxes, boxFor, waits) {
  if (!(boxes > 0) || waits === true) return false;
  return boxFor ? MATE.give : true;
}

export function createTouch(ctx, host) {
  let on = false;              // a run is being played or has ended and was not left yet
  let use = null;              // the verb of the thing in reach, true when it names none, null when nothing is
  let heal = false;            // a medicine box is carried: true, or the key of the button's name while it would go to a companion
  let give = false;            // down, and the way out of the try is offered

  /** What the page's auto-fire is answered while a run is on: the gate's loudspeaker, where the gate part says it is found. */
  function loudspeaker(eye, aim) {
    const gate = host.part('gate');
    return gate && typeof gate.sight === 'function' ? gate.sight(eye, aim) : -1;
  }

  function aimAt(find) {
    const input = ctx.input;
    if (input && typeof input.autoFireAt === 'function') input.autoFireAt(find);
  }

  function show() {
    const input = ctx.input;
    if (input && typeof input.holdButtons === 'function') input.holdButtons(on ? { use: give ? GIVE_UP : use, heal } : null);
  }

  /** Asked only of a player who is down: standing, the survivor part is not asked for its snapshot. */
  function offered() {
    const survivor = host.part('survivor');
    if (!survivor || survivor.down !== true || typeof survivor.snapshot !== 'function') return false;
    const reach = survivor.snapshot().reach;
    return !!(reach && reach.giveUp && reach.giveUp.offered === true);
  }

  function carried() {
    const survivor = host.part('survivor');
    return survivor ? healName(survivor.boxes, survivor.boxFor, survivor.boxWaits) : false;
  }

  ctx.events.on('campaign:use', (e) => {
    if (!host.playing) return;
    use = useName(e);
    show();
  });

  return {
    name: 'touch',
    enter() {
      on = true;
      use = null;
      heal = carried();
      give = false;
      show();
      aimAt(loudspeaker);
    },
    leave() {
      on = false;
      use = null;
      heal = false;
      give = false;
      show();
      aimAt(null);
    },
    step() {
      const now = carried();
      const way = offered();
      if (now === heal && way === give) return;
      heal = now;
      give = way;
      show();
    },
    snapshot() { return { use: give || !!use, heal: !!heal }; },
  };
}
