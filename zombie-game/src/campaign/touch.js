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
//       told what a press would do (the verb the event carries)
//   MED shows while a medicine box is carried, standing or on the ground
//
// On a page without touch controls the input layer does nothing with any of it.
export function createTouch(ctx, host) {
  let on = false;              // a run is being played or has ended and was not left yet
  let use = null;              // the verb of the thing in reach, true when it names none, null when nothing is
  let heal = false;            // a medicine box is carried

  function show() {
    const input = ctx.input;
    if (input && typeof input.holdButtons === 'function') input.holdButtons(on ? { use, heal } : null);
  }

  function carried() {
    const survivor = host.part('survivor');
    return !!survivor && survivor.boxes > 0;
  }

  ctx.events.on('campaign:use', (e) => {
    if (!host.playing) return;
    use = e && e.id ? (e.verb || true) : null;
    show();
  });

  return {
    name: 'touch',
    enter() {
      on = true;
      use = null;
      heal = carried();
      show();
    },
    leave() {
      on = false;
      use = null;
      heal = false;
      show();
    },
    step() {
      const now = carried();
      if (now === heal) return;
      heal = now;
      show();
    },
    snapshot() { return { use: !!use, heal }; },
  };
}
