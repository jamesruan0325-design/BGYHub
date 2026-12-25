// Things of a chapter that a shot can find, beside its drums (the gate's loudspeaker is the first).
//
// A bullet finds a drum because the weapons ask the drum set of the place that is on
// (ctx.barrels.raycast, then ctx.barrels.damage), and a blast because main.js asks it too
// (ctx.barrels.damageRadius). A chapter's target takes the same road: withTargets() gives the
// chapter a drum set that answers for its targets as well, and nothing in the weapons, the blasts
// or the wave game is told about it. In the arena the drum set is the released one.
//
// A target is a box in the air with health. It has no `pos`: the weapons tell a drum's own
// collider from a wall by that field, and a target has no collider of its own in the world.
//
// A target may be easier to find than its box (owner's decision E-7: the loudspeaker on a touch
// page, while its gate is held). Whoever adds it gives it two answers of its own:
//   wide(origin, dir, maxDist)  the distance along a ray at which its second shape is met, or
//                               -1; a ray finds the target where it meets the nearer of the box
//                               and that shape
//   least()                     the least one shot takes from it now, or 0: none
// The second shape here is a square on the screen (squareOn, rayThroughSquare below): the square
// the HUD draws its bracket as, so that what the bracket encloses is what a shot finds. It is
// taken on the screen and not as a larger box in the world because the bracket's least size is a
// size on the screen: a box that is 44 CSS pixels from the far end of the gate's yard would be
// some eight metres across, would reach down to the heads in the yard and take the shots meant
// for them, and whoever stands at the control box would stand inside it. And a box in the world
// is seen at an angle, so its outline is never the bracket's square.
import { explosionFalloff, rayAABB } from '../mathutil.js';
import * as THREE from 'three';

/**
 * A direction of the world as a camera has it, x to the right, y up, z toward the eye: worked
 * out from the camera's turn as it stands (nothing of the camera is written, and nothing is
 * made). Returns `out`.
 */
function turned(camera, dx, dy, dz, out) {
  const q = camera.quaternion;
  const x2 = q.x + q.x; const y2 = q.y + q.y; const z2 = q.z + q.z;
  const xx = q.x * x2; const xy = q.x * y2; const xz = q.x * z2;
  const yy = q.y * y2; const yz = q.y * z2; const zz = q.z * z2;
  const wx = q.w * x2; const wy = q.w * y2; const wz = q.w * z2;
  out.x = (1 - (yy + zz)) * dx + (xy + wz) * dy + (xz - wy) * dz;
  out.y = (xy - wz) * dx + (1 - (xx + zz)) * dy + (yz + wx) * dz;
  out.z = (xz + wy) * dx + (yz - wx) * dy + (1 - (xx + yy)) * dz;
  return out;
}
const seen = { x: 0, y: 0, z: 0 };
const from = { x: 0, y: 0, z: 0 };

/**
 * The square a mark of the screen stands as on a thing of the world: the loudspeaker's bracket.
 * Where the bracket is the target the HUD draws it from this very square (src/hud.js showMark
 * asks the gate part for it), so what is drawn and what takes a shot are one set of numbers;
 * tools/hudfit.mjs holds the drawing against it in a page. The sum is the HUD's own for any mark
 * (its `project`), with the camera's place and turn read as they stand.
 *
 * @param {object} camera  a three.js perspective camera: position, quaternion, projectionMatrix
 * @param {number} halfW   half the page's width, CSS pixels
 * @param {number} halfH   half its height
 * @param {{x, y, z}} at   the point of the world the mark stands on
 * @param {{size, min, max}} B  the mark is `size` metres across where it stands, and never
 *   smaller than `min` or larger than `max` CSS pixels
 * @param {object} out     written: {x, y} the middle, in whole CSS pixels; `size` its side, an
 *   even number of them; `depth` the metres the point lies before the eye (0.5 or less: it is
 *   beside or behind the eye, and no mark stands)
 */
export function squareOn(camera, halfW, halfH, at, B, out) {
  const p = camera.projectionMatrix.elements;
  const c = camera.position;
  turned(camera, at.x - c.x, at.y - c.y, at.z - c.z, seen);
  const w = seen.z < -0.05 ? -seen.z : 0.05;
  out.x = Math.round(halfW * (1 + (p[0] * seen.x + p[8] * seen.z) / w));
  out.y = Math.round(halfH * (1 - (p[5] * seen.y + p[9] * seen.z) / w));
  out.depth = -seen.z;
  out.size = Math.round(Math.min(B.max, Math.max(B.min, B.size * (p[5] * halfH / w))) / 2) * 2;
  return out;
}

/**
 * Does a ray pass through that square, as the screen shows the two? The distance along the ray
 * (`dir` a unit vector) at which it is as far before the eye as the square's thing; -1 when it
 * passes outside the square, points out of the picture, or no square stands.
 */
export function rayThroughSquare(camera, halfW, halfH, square, origin, dir) {
  if (!(square.depth > 0.5)) return -1;
  const p = camera.projectionMatrix.elements;
  const c = camera.position;
  turned(camera, origin.x - c.x, origin.y - c.y, origin.z - c.z, from);
  turned(camera, dir.x, dir.y, dir.z, seen);
  if (!(seen.z < -1e-6)) return -1;
  const t = (-square.depth - from.z) / seen.z;
  if (!(t > 0)) return -1;
  const x = from.x + seen.x * t;
  const y = from.y + seen.y * t;
  const sx = halfW * (1 + (p[0] * x - p[8] * square.depth) / square.depth);
  const sy = halfH * (1 - (p[5] * y - p[9] * square.depth) / square.depth);
  const half = square.size / 2;
  return Math.abs(sx - square.x) <= half && Math.abs(sy - square.y) <= half ? t : -1;
}

/**
 * @param {object} drums  a drum set of src/barrels.js: {list, reset, update, raycast, damage,
 *   damageRadius, overlaps, setActive}
 * @returns the same set (every other field is the drums' own, live) with
 *   targets                the targets, in the order they were added
 *   addTarget({id, kind, box {minX, maxX, minY, maxY, minZ, maxZ}, health, hit?(target, amount),
 *     wide?(origin, dir, maxDist), least?()})
 *     -> the target {id, kind, box, x, y, z, full, health, alive, reset()}: `hit` is called after
 *     every shot or blast that hurt it, with what it took; `alive` is false once its health is gone;
 *     `wide` and `least` are the two answers of a target that is easier to find than its box (above)
 *   shotOver()             a shot has been resolved, all its pellets: what the next pellet does to
 *                          a target with a `least` belongs to the next shot
 *   and raycast, damage, damageRadius, reset and setActive that know the targets.
 */
export function withTargets(drums) {
  const targets = [];
  const hit = { dist: 0, point: new THREE.Vector3(), normal: new THREE.Vector3(), barrel: null };
  const normal = { x: 0, y: 0, z: 0 };
  let active = false;

  function addTarget(spec) {
    const b = spec.box;
    const target = {
      id: spec.id, kind: spec.kind || 'target', box: b, target: true,
      x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2, z: (b.minZ + b.maxZ) / 2,
      full: spec.health, health: spec.health, alive: true, hit: spec.hit || null,
      wide: spec.wide || null, least: spec.least || null,
      pellets: 0,              // what the pellets of the shot being resolved would have taken by themselves
      taken: 0,                // what that shot has taken so far
      reset() { target.health = target.full; target.alive = true; target.pellets = 0; target.taken = 0; },
    };
    targets.push(target);
    return target;
  }

  /**
   * Something hurt a target. Where the target says the least one shot takes (`least`), a shot
   * takes that much or what its pellets come to together, whichever is more: the first pellet
   * brings the shot up to the least, and a later one of the same shot adds only what goes beyond
   * it. `whole`: this harm is a shot by itself (a blast).
   */
  function hurt(target, amount, whole) {
    if (!active || !target.alive || !(amount > 0)) return;
    const least = target.least ? target.least() : 0;
    let take = amount;
    if (least > 0) {
      if (whole) {
        take = Math.max(amount, least);
      } else {
        target.pellets += amount;
        const due = Math.max(target.pellets, least);
        take = due - target.taken;
        target.taken = due;
        if (!(take > 0)) return;
      }
    }
    target.health = Math.max(0, target.health - take);
    if (target.health <= 0) target.alive = false;
    if (target.hit) target.hit(target, take);
  }

  function shotOver() {
    for (let i = 0; i < targets.length; i++) { targets[i].pellets = 0; targets[i].taken = 0; }
  }

  /** The nearest standing drum or target on the ray. The result is reused by the next call. */
  function raycast(origin, dir, maxDist) {
    const drum = drums.raycast(origin, dir, maxDist);
    if (!active) return drum;
    let best = drum ? drum.dist : maxDist;
    let found = null;
    for (let i = 0; i < targets.length; i++) {
      const target = targets[i];
      if (!target.alive) continue;
      let t = rayAABB(origin.x, origin.y, origin.z, dir.x, dir.y, dir.z, target.box, best, normal);
      // Its other shape, where it has one now: the nearer of the two is where the ray finds it.
      let flat = false;
      if (target.wide) {
        const w = target.wide(origin, dir, best);
        if (w >= 0 && w <= best && (t < 0 || w < t)) { t = w; flat = true; }
      }
      if (t < 0 || t > best) continue;
      best = t;
      found = target;
      if (flat) hit.normal.copy(dir).negate();
      else hit.normal.set(normal.x, normal.y, normal.z);
    }
    if (!found) return drum;
    hit.barrel = found;
    hit.dist = best;
    hit.point.copy(dir).multiplyScalar(best).add(origin);
    if (best <= 0) hit.normal.copy(dir).negate();
    return hit;
  }

  function damage(thing, amount) {
    if (thing && thing.target === true) hurt(thing, amount);
    else drums.damage(thing, amount);
  }

  /** A blast: the drums as ever; a target takes what a body at its nearest point would. */
  function damageRadius(position, radius, amount) {
    drums.damageRadius(position, radius, amount);
    if (!active || !position || !(radius > 0) || !(amount > 0)) return;
    for (let i = 0; i < targets.length; i++) {
      const target = targets[i];
      if (!target.alive) continue;
      const b = target.box;
      const dx = Math.max(b.minX - position.x, 0, position.x - b.maxX);
      const dy = Math.max(b.minY - position.y, 0, position.y - b.maxY);
      const dz = Math.max(b.minZ - position.z, 0, position.z - b.maxZ);
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (d < radius) hurt(target, amount * explosionFalloff(d, radius), true);
    }
  }

  function reset() {
    drums.reset();
    for (const target of targets) target.reset();
  }

  function setActive(on) {
    active = !!on;
    drums.setActive(on);
  }

  const set = Object.create(drums);
  return Object.assign(set, { targets, addTarget, raycast, damage, damageRadius, reset, setActive, shotOver });
}
