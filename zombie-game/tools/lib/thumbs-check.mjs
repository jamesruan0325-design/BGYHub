// What a person's two thumbs can do, held against a list of touch events.
//
// The phone player (botKind 'thumbs', src/campaign/bot/thumbs.js) plays through touch events. This
// reads the events as they arrived at the page's touch layer and says where they go beyond what
// the owner allows a thumb (brief of workflow B2, section 4). It knows nothing of the bot: the
// numbers below are the owner's, written here a second time on purpose, so that a change of the
// bot's own constants shows up as a breach or as a failing test, not as a quiet new limit.
//
// A touch event is [seconds, type, role, identifier, x, y]: `type` one of touchstart, touchmove,
// touchend, touchcancel; `role` the control it began on (the data-tc of the layer's element: move,
// look, fire, reload, swap, use, med, ...); the identifier is the thumb (0 the left, 1 the right).

/** The owner's limits. */
export const OWNER = {
  reaction: 0.45,     // seconds before a thing that is there is acted on
  dragMax: 240,       // px, the longest drag of the view
  dragSpeed: 1000,    // px a second, the fastest
  dragRest: 0.12,     // seconds between two drags
  travel: 0.15,       // seconds between two controls
  presses: 4,         // presses a second, one thumb
  aimError: 0.05,     // radians, one standard deviation, drawn for every drag
};

const SLACK_T = 1e-3;   // seconds: times are stored to a tenth of a millisecond
const SLACK_PX = 0.05;  // px: places are stored to a hundredth

/**
 * @param {Array} touches  the events, in the order they arrived
 * @param {number} frame   seconds between two frames of the page that was played (speeds are read frame to frame)
 * @returns {contacts, drags, presses, longestDrag, fastest, shortestRest, shortestTravel, mostPresses, breaches: [string]}
 */
export function checkTouches(touches, frame = 1 / 60) {
  const breaches = [];
  const say = (text) => { if (breaches.length < 200) breaches.push(text); };
  const open = new Map();          // identifier -> the contact that is down
  const byThumb = new Map();       // identifier -> its contacts, in order
  let contacts = 0;

  for (const [t, type, role, id, x, y] of touches || []) {
    const c = open.get(id);
    if (type === 'touchstart') {
      // One thumb is in one place at a time.
      if (c) say(`${t.toFixed(3)} s: thumb ${id} came down on "${role}" while it was still down on "${c.role}"`);
      const made = { id, role, t0: t, t1: t, x0: x, y0: y, x, y, tm: t, length: 0, fastest: 0, moves: 0 };
      open.set(id, made);
      if (!byThumb.has(id)) byThumb.set(id, []);
      byThumb.get(id).push(made);
      contacts += 1;
      continue;
    }
    if (!c) { say(`${t.toFixed(3)} s: a ${type} of thumb ${id} that was not down`); continue; }
    const step = Math.hypot(x - c.x, y - c.y);
    if (type === 'touchmove') {
      const dt = Math.max(frame, t - c.tm);
      c.length += step;
      c.fastest = Math.max(c.fastest, step / dt);
      c.moves += 1;
      c.x = x; c.y = y; c.tm = t;
    } else {
      if (step > SLACK_PX) say(`${t.toFixed(3)} s: thumb ${id} left the glass ${step.toFixed(1)} px from where it last was`);
      c.t1 = t;
      open.delete(id);
    }
  }

  const out = { contacts, drags: 0, presses: 0, longestDrag: 0, fastest: 0, shortestRest: Infinity, shortestTravel: Infinity, mostPresses: 0, breaches };
  for (const [id, list] of byThumb) {
    let lastDrag = null;
    const pressTimes = [];
    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      const at = `${c.t0.toFixed(3)} s`;
      // No thumb moves on the glass faster than the fastest drag, whatever it is on.
      out.fastest = Math.max(out.fastest, c.fastest);
      if (c.fastest > OWNER.dragSpeed + 1) say(`${at}: thumb ${id} on "${c.role}" moved at ${c.fastest.toFixed(0)} px a second`);
      if (c.role === 'look') {
        out.drags += 1;
        out.longestDrag = Math.max(out.longestDrag, c.length);
        if (c.length > OWNER.dragMax + SLACK_PX) say(`${at}: a drag of ${c.length.toFixed(1)} px`);
        if (lastDrag) {
          const rest = c.t0 - lastDrag.t1;
          out.shortestRest = Math.min(out.shortestRest, rest);
          if (rest < OWNER.dragRest - SLACK_T) say(`${at}: a drag ${rest.toFixed(3)} s after the one before`);
        }
        lastDrag = c;
      } else if (c.role !== 'move') {
        out.presses += 1;
        pressTimes.push(c.t0);
        // A button is pressed, not dragged on.
        if (c.length > SLACK_PX) say(`${at}: thumb ${id} moved ${c.length.toFixed(1)} px on the button "${c.role}"`);
      }
      const before = list[i - 1];
      if (before && before.role !== c.role) {
        const travel = c.t0 - before.t1;
        out.shortestTravel = Math.min(out.shortestTravel, travel);
        if (travel < OWNER.travel - SLACK_T) say(`${at}: thumb ${id} was on "${c.role}" ${travel.toFixed(3)} s after it left "${before.role}"`);
      }
    }
    // No more than so many presses in any second: the press and the one `presses` later are a second apart.
    for (let i = 0; i + OWNER.presses < pressTimes.length; i++) {
      const span = pressTimes[i + OWNER.presses] - pressTimes[i];
      if (span < 1 - SLACK_T) say(`${pressTimes[i].toFixed(3)} s: thumb ${id} pressed ${OWNER.presses + 1} times in ${span.toFixed(3)} s`);
    }
    for (let i = 0, j = 0; i < pressTimes.length; i++) {
      while (pressTimes[i] - pressTimes[j] >= 1 - SLACK_T) j += 1;
      out.mostPresses = Math.max(out.mostPresses, i - j + 1);
    }
  }
  for (const key of ['longestDrag', 'fastest', 'shortestRest', 'shortestTravel']) out[key] = Number.isFinite(out[key]) ? +out[key].toFixed(3) : null;
  return out;
}

/** Mean and standard deviation of a list of numbers: {n, mean, sd}. */
export function spread(values) {
  const n = values.length;
  if (!n) return { n: 0, mean: 0, sd: 0 };
  const mean = values.reduce((a, b) => a + b, 0) / n;
  const sd = Math.sqrt(values.reduce((a, b) => a + (b - mean) * (b - mean), 0) / n);
  return { n, mean, sd };
}

/**
 * The two limits that cannot be read from the glass, from what the phone player wrote down of
 * every drag (botStats.thumbs): how long the zombie a drag was for had been there to notice, and
 * the error it drew for the drag.
 * @returns {reactions, soonest, errors, errorSd: [yaw, pitch], breaches: [string]}
 */
export function checkNotes(notes) {
  const breaches = [];
  const reactions = (notes && notes.reactions) || [];
  const errors = (notes && notes.errors) || [];
  const soonest = reactions.length ? Math.min(...reactions) : null;
  if (soonest !== null && soonest < OWNER.reaction - SLACK_T) breaches.push(`a drag toward a zombie that had been there for ${soonest.toFixed(3)} s`);
  const sx = spread(errors.map((e) => e[0]));
  const sy = spread(errors.map((e) => e[1]));
  // With a few hundred drags the spread of a sample lies within a tenth of the true one.
  if (errors.length >= 200) {
    for (const [name, s] of [['yaw', sx], ['pitch', sy]]) {
      if (Math.abs(s.sd - OWNER.aimError) > OWNER.aimError * 0.15) breaches.push(`the aiming error in ${name} has a spread of ${s.sd.toFixed(4)} rad over ${s.n} drags`);
      if (Math.abs(s.mean) > OWNER.aimError * 0.25) breaches.push(`the aiming error in ${name} leans ${s.mean.toFixed(4)} rad to one side over ${s.n} drags`);
    }
  }
  return { reactions: reactions.length, soonest, errors: errors.length, errorSd: [+sx.sd.toFixed(4), +sy.sd.toFixed(4)], breaches };
}
