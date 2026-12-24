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
import { explosionFalloff, rayAABB } from '../mathutil.js';
import * as THREE from 'three';

/**
 * @param {object} drums  a drum set of src/barrels.js: {list, reset, update, raycast, damage,
 *   damageRadius, overlaps, setActive}
 * @returns the same set (every other field is the drums' own, live) with
 *   targets                the targets, in the order they were added
 *   addTarget({id, kind, box {minX, maxX, minY, maxY, minZ, maxZ}, health, hit?(target, amount)})
 *     -> the target {id, kind, box, x, y, z, full, health, alive, reset()}: `hit` is called after
 *     every shot or blast that hurt it, with what it took; `alive` is false once its health is gone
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
      reset() { target.health = target.full; target.alive = true; },
    };
    targets.push(target);
    return target;
  }

  function hurt(target, amount) {
    if (!active || !target.alive || !(amount > 0)) return;
    target.health = Math.max(0, target.health - amount);
    if (target.health <= 0) target.alive = false;
    if (target.hit) target.hit(target, amount);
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
      const t = rayAABB(origin.x, origin.y, origin.z, dir.x, dir.y, dir.z, target.box, best, normal);
      if (t < 0 || t > best) continue;
      best = t;
      found = target;
      hit.normal.set(normal.x, normal.y, normal.z);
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
      if (d < radius) hurt(target, amount * explosionFalloff(d, radius));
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
  return Object.assign(set, { targets, addTarget, raycast, damage, damageRadius, reset, setActive });
}
