// Whether any part of a body can be seen: the test behind rule 5 of the design, "nothing appears
// in view", as the road (src/campaign/road.js) applies it to a place where somebody is about to
// stand. Pure logic over the level's colliders; no three.js.
//
// A line from an eye to the middle of a body says too little: a shoulder shows round a corner
// while the middle is still behind it, and a slit between two houses shows a strip of somebody
// whose middle and both edges are covered. So the body is taken as it looks from the eye: a
// stroke `half` metres to each side of its middle, across the line of sight, at the height of
// the eye. Every wall that stands between covers one unbroken piece of that stroke (a wall is a
// box and a box throws one shadow); the body is hidden when the pieces together cover all of it.
import { CONFIG } from '../config.js';

const SAMPLES = 9;             // places along the stroke where each wall is first tried
const HALVINGS = 12;           // how often the end of a covered piece is narrowed down
const SLIT = 0.001;            // metres: a gap between two covered pieces narrower than this is no gap

/** True when the straight line from (px, pz) to (qx, qz) touches the box, seen from above. */
function crosses(c, px, pz, qx, qz) {
  const dx = qx - px;
  const dz = qz - pz;
  let near = 0;
  let far = 1;
  if (dx !== 0) {
    let t1 = (c.minX - px) / dx;
    let t2 = (c.maxX - px) / dx;
    if (t1 > t2) { const t = t1; t1 = t2; t2 = t; }
    if (t1 > near) near = t1;
    if (t2 < far) far = t2;
  } else if (px < c.minX || px > c.maxX) return false;
  if (near > far) return false;
  if (dz !== 0) {
    let t1 = (c.minZ - pz) / dz;
    let t2 = (c.maxZ - pz) / dz;
    if (t1 > t2) { const t = t1; t1 = t2; t2 = t; }
    if (t1 > near) near = t1;
    if (t2 < far) far = t2;
  } else if (pz < c.minZ || pz > c.maxZ) return false;
  return near <= far;
}

/**
 * @param {object} level  a compiled level (src/campaign/level.js): `colliders`, read at each call,
 *   so a door that has moved counts as it stands
 * @param {number} half   half the width of a body, in metres
 * @returns {(ax: number, az: number, bx: number, bz: number) => boolean}  true when an eye at
 *   (bx, bz) sees any part of a body standing at (ax, az)
 */
export function createBodySight(level, half) {
  const eye = CONFIG.player.eyeHeight;
  const from = [];
  const to = [];

  return function seesBody(ax, az, bx, bz) {
    const dx = bx - ax;
    const dz = bz - az;
    const d = Math.hypot(dx, dz);
    if (d < 1e-6) return true;
    const nx = -dz / d;
    const nz = dx / d;
    const at = (k) => -half + (2 * half * k) / (SAMPLES - 1);
    // The three corners of what is looked through: the eye and the two ends of the stroke.
    const x1 = ax - nx * half; const z1 = az - nz * half;
    const x2 = ax + nx * half; const z2 = az + nz * half;
    const minX = Math.min(bx, x1, x2); const maxX = Math.max(bx, x1, x2);
    const minZ = Math.min(bz, z1, z2); const maxZ = Math.max(bz, z1, z2);
    let n = 0;
    for (const c of level.colliders) {
      // What stops no bullet hides nobody: a gate of posts is looked through. Neither does a lamp
      // post, which is as thin as an arm (owner's decision B-15).
      if (!c.solid || c.bullets === false || c.active === false || c.tag === 'lamp' || c.minY >= eye || c.maxY <= eye) continue;
      if (c.maxX < minX || c.minX > maxX || c.maxZ < minZ || c.minZ > maxZ) continue;
      let first = -1;
      let last = -1;
      for (let k = 0; k < SAMPLES; k++) {
        const t = at(k);
        if (crosses(c, ax + nx * t, az + nz * t, bx, bz)) { if (first < 0) first = k; last = k; }
      }
      if (first < 0) continue;          // a wall thinner than the tries are apart covers nothing: the safe side
      let lo = at(first);
      let hi = at(last);
      if (first > 0) {
        let open = at(first - 1);
        for (let i = 0; i < HALVINGS; i++) {
          const m = (open + lo) / 2;
          if (crosses(c, ax + nx * m, az + nz * m, bx, bz)) lo = m; else open = m;
        }
      }
      if (last < SAMPLES - 1) {
        let open = at(last + 1);
        for (let i = 0; i < HALVINGS; i++) {
          const m = (open + hi) / 2;
          if (crosses(c, ax + nx * m, az + nz * m, bx, bz)) hi = m; else open = m;
        }
      }
      from[n] = lo;
      to[n] = hi;
      n += 1;
    }
    // Do the covered pieces, laid end to end, reach from one edge of the body to the other?
    let reach = -half;
    for (let grown = true; grown && reach < half - SLIT;) {
      grown = false;
      for (let i = 0; i < n; i++) {
        if (from[i] <= reach + SLIT && to[i] > reach) { reach = to[i]; grown = true; }
      }
    }
    return reach < half - SLIT;
  };
}
