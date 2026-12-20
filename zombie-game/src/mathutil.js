// Small pure helpers shared by every system. No three.js imports: plain numbers and
// {x,y,z}-shaped objects only, so everything here runs (and is unit-tested) in Node.

export const TAU = Math.PI * 2;

export function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
export function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
export function lerp(a, b, t) { return a + (b - a) * t; }
export function invLerp(a, b, v) { return a === b ? 0 : (v - a) / (b - a); }
export function smoothstep(a, b, v) { const t = clamp01(invLerp(a, b, v)); return t * t * (3 - 2 * t); }

/** Frame-rate independent exponential approach: larger lambda = snappier. */
export function damp(current, target, lambda, dt) {
  return lerp(current, target, 1 - Math.exp(-lambda * dt));
}

/** Wrap an angle to (-PI, PI]. */
export function wrapAngle(a) {
  a = (a + Math.PI) % TAU;
  if (a <= 0) a += TAU;
  return a - Math.PI;
}

/** Shortest signed rotation that takes angle `from` to angle `to`. */
export function angleDelta(from, to) { return wrapAngle(to - from); }

/** Deterministic PRNG; returns a function giving floats in [0, 1). */
export function mulberry32(seed) {
  let s = seed >>> 0;
  return function rng() {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function randRange(rng, lo, hi) { return lo + (hi - lo) * rng(); }
export function randInt(rng, lo, hiInclusive) { return lo + Math.floor(rng() * (hiInclusive - lo + 1)); }
export function pick(rng, arr) { return arr[Math.floor(rng() * arr.length)]; }

/**
 * Pick a key from a { key: weight } table (weights <= 0 are ignored).
 * Returns null when no key has positive weight.
 */
export function weightedPick(rng, table) {
  let total = 0;
  for (const k in table) if (table[k] > 0) total += table[k];
  if (total <= 0) return null;
  let r = rng() * total;
  let last = null;
  for (const k in table) {
    const w = table[k];
    if (!(w > 0)) continue;
    last = k;
    r -= w;
    if (r < 0) return k;
  }
  return last;
}

/** Damage multiplier of an explosion at distance d from its centre: 1 at 0, 0.15 at the rim, 0 outside. */
export function explosionFalloff(d, radius) {
  if (d >= radius) return 0;
  return 1 - 0.85 * (d / radius);
}

/** Bullet damage multiplier over distance for a weapon def (see CONFIG.weapons). */
export function damageFalloff(def, dist) {
  if (dist <= def.falloffStart) return 1;
  if (dist >= def.falloffEnd) return def.falloffMin;
  return lerp(1, def.falloffMin, (dist - def.falloffStart) / (def.falloffEnd - def.falloffStart));
}

// ---------------------------------------------------------------------------------------
// Weapon rules that need no scene (see CONFIG.weapons).
// ---------------------------------------------------------------------------------------

/**
 * Share of a round's damage taken by the k-th zombie it passes through (k = 0: the first one hit).
 * A gun with `pierce` goes through that many, each after the first taking `pierceFalloff` of what
 * the one before it took; any other gun stops in the first. 0 for a zombie the round never reaches.
 */
export function pierceDamageMul(def, k) {
  const count = def.pierce > 1 ? Math.floor(def.pierce) : 1;
  if (!(k >= 0) || k >= count) return 0;
  return k === 0 ? 1 : Math.pow(def.pierceFalloff, k);
}

/**
 * Reserve rounds that an ammo pickup (`fraction` = CONFIG.pickups.ammoFraction) or a supply crate
 * (1: a full reserve) gives a gun, before its reserve is capped at reserveMax: at least one.
 * `ammoShareMul` scales the share for a gun whose rounds are worth far more than another's.
 */
export function weaponAmmoShare(def, fraction) {
  const mul = def.ammoShareMul > 0 ? def.ammoShareMul : 1;
  return Math.max(1, Math.round(Math.min(1, fraction * mul) * def.reserveMax));
}

/**
 * What a mouse move turns the view by with `def` aimed `ads` of the way (0 hip … 1 aimed), as a share
 * of what it turns at the hip, where the field of view is `fov` degrees: 1 for a gun without
 * `adsLookZoom`; for one with it, the sights' magnification undone, tan(adsFov/2) / tan(fov/2) aimed.
 */
export function adsLookScale(def, fov, ads) {
  if (!def || !def.adsLookZoom || !(ads > 0) || !(def.adsFov > 0) || !(fov > 0)) return 1;
  const zoom = Math.tan(def.adsFov * Math.PI / 360) / Math.tan(fov * Math.PI / 360);
  return lerp(1, zoom, clamp01(ads));
}

/** A launcher shell goes off on contact only once it is `armDistance` from where it left the gun. */
export function shellArmed(shell, fromMuzzle) {
  return fromMuzzle >= shell.armDistance;
}

/** Peak damage a launcher shell's blast deals the shooter, by the hand grenade's rule (CONFIG.grenade.selfDamageMul). */
export function shellSelfDamage(def) {
  return def.damage * def.shell.selfDamageMul;
}

/**
 * Shells that can be in the air at once: each lives at most `life` (armed, meeting nothing) or
 * `fuse` after an early contact, and the gun fires at most rpm/60 a second.
 */
export function shellPoolSize(def) {
  return Math.ceil((def.shell.life + def.shell.fuse) * def.rpm / 60) + 1;
}

/**
 * Height of a launcher shell over the line it was aimed along, `dist` metres out along that line
 * (horizontal aim): the lift raises it first, gravity brings it down.
 */
export function shellRise(shell, dist) {
  const t = dist / shell.speed;
  return shell.lift * t - 0.5 * shell.gravity * t * t;
}

/**
 * Pitch (radians up) to aim a launcher shell so that its arc passes `dy` metres above the muzzle
 * `dist` metres away over the ground. Solved by a few corrections of the straight line; NaN when
 * the shell cannot reach (never for the distances it is used at).
 */
export function shellAimPitch(shell, dist, dy) {
  let pitch = Math.atan2(dy, dist);
  for (let i = 0; i < 6; i++) {
    const vx = shell.speed * Math.cos(pitch);
    if (!(vx > 1e-6)) return NaN;
    const t = dist / vx;
    const y = (shell.speed * Math.sin(pitch) + shell.lift) * t - 0.5 * shell.gravity * t * t;
    pitch += Math.atan2(dy - y, dist);
  }
  return pitch;
}

// ---------------------------------------------------------------------------------------
// Ray casts. Rays are origin (ox,oy,oz) + t * direction (dx,dy,dz), direction normalised.
// Each returns the hit distance t >= 0, or -1 when the ray misses (or the hit is past maxDist).
// ---------------------------------------------------------------------------------------

/**
 * Ray vs axis-aligned box {minX,minY,minZ,maxX,maxY,maxZ}.
 * A ray starting inside the box reports t = 0. When `outNormal` ({x,y,z}) is given it
 * receives the surface normal of the face that was entered.
 */
export function rayAABB(ox, oy, oz, dx, dy, dz, box, maxDist = Infinity, outNormal = null) {
  let tmin = 0;
  let tmax = maxDist;
  let axis = -1;
  let sign = 0;

  // X slab
  if (Math.abs(dx) < 1e-9) {
    if (ox < box.minX || ox > box.maxX) return -1;
  } else {
    const inv = 1 / dx;
    let t1 = (box.minX - ox) * inv;
    let t2 = (box.maxX - ox) * inv;
    let s = -1;
    if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; s = 1; }
    if (t1 > tmin) { tmin = t1; axis = 0; sign = s; }
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return -1;
  }
  // Y slab
  if (Math.abs(dy) < 1e-9) {
    if (oy < box.minY || oy > box.maxY) return -1;
  } else {
    const inv = 1 / dy;
    let t1 = (box.minY - oy) * inv;
    let t2 = (box.maxY - oy) * inv;
    let s = -1;
    if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; s = 1; }
    if (t1 > tmin) { tmin = t1; axis = 1; sign = s; }
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return -1;
  }
  // Z slab
  if (Math.abs(dz) < 1e-9) {
    if (oz < box.minZ || oz > box.maxZ) return -1;
  } else {
    const inv = 1 / dz;
    let t1 = (box.minZ - oz) * inv;
    let t2 = (box.maxZ - oz) * inv;
    let s = -1;
    if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; s = 1; }
    if (t1 > tmin) { tmin = t1; axis = 2; sign = s; }
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return -1;
  }

  if (outNormal) {
    outNormal.x = axis === 0 ? sign : 0;
    outNormal.y = axis === 1 ? sign : 0;
    outNormal.z = axis === 2 ? sign : 0;
    if (axis === -1) { // started inside: point the normal back along the ray
      outNormal.x = -dx; outNormal.y = -dy; outNormal.z = -dz;
    }
  }
  return tmin;
}

/** Ray vs sphere. A ray starting inside the sphere reports t = 0. */
export function raySphere(ox, oy, oz, dx, dy, dz, cx, cy, cz, r, maxDist = Infinity) {
  const lx = ox - cx;
  const ly = oy - cy;
  const lz = oz - cz;
  const c = lx * lx + ly * ly + lz * lz - r * r;
  if (c <= 0) return 0;
  const b = lx * dx + ly * dy + lz * dz;
  if (b > 0) return -1;
  const disc = b * b - c;
  if (disc < 0) return -1;
  const t = -b - Math.sqrt(disc);
  return t >= 0 && t <= maxDist ? t : -1;
}

/**
 * Ray vs an upright finite cylinder (axis parallel to Y through (cx, cz), from y0 to y1,
 * flat caps included). A ray starting inside reports t = 0.
 */
export function rayCylinderY(ox, oy, oz, dx, dy, dz, cx, cz, r, y0, y1, maxDist = Infinity) {
  const lx = ox - cx;
  const lz = oz - cz;
  const inside2D = lx * lx + lz * lz <= r * r;
  if (inside2D && oy >= y0 && oy <= y1) return 0;

  let best = -1;

  // Side wall.
  const a = dx * dx + dz * dz;
  if (a > 1e-12 && !inside2D) {
    const b = lx * dx + lz * dz;
    const c = lx * lx + lz * lz - r * r;
    const disc = b * b - a * c;
    if (disc >= 0) {
      const t = (-b - Math.sqrt(disc)) / a;
      if (t >= 0) {
        const y = oy + dy * t;
        if (y >= y0 && y <= y1) best = t;
      }
    }
  }

  // Caps (only the one facing the ray can be entered from outside).
  if (Math.abs(dy) > 1e-9) {
    const capY = dy < 0 ? y1 : y0;
    const t = (capY - oy) / dy;
    if (t >= 0 && (best < 0 || t < best)) {
      const px = lx + dx * t;
      const pz = lz + dz * t;
      if (px * px + pz * pz <= r * r) best = t;
    }
  }

  return best >= 0 && best <= maxDist ? best : -1;
}

// ---------------------------------------------------------------------------------------
// Cover from an explosion, the same rule for every body. `world` is anything with the game
// world's raycast(origin, dir, maxDist, skipTag); `from` and `dir` are scratch {x,y,z} objects.
// ---------------------------------------------------------------------------------------

const BLAST_LIFT = 0.3;           // m above its centre that cover is judged from: a kerb beside a grenade on the ground shelters nobody
const BLAST_IGNORES = 'barrel';   // drums are no cover: they go up with the blast

/**
 * The height that cover from a blast centred on (x, y, z) is judged from: lifted, but not into a
 * ceiling. NaN for a blast that starts inside a collider, which nothing shelters from.
 */
export function blastCoverHeight(world, x, y, z, from, dir) {
  from.x = x; from.y = y; from.z = z;
  dir.x = 0; dir.y = 1; dir.z = 0;
  const roof = world.raycast(from, dir, BLAST_LIFT, BLAST_IGNORES);
  if (!roof) return y + BLAST_LIFT;
  return roof.dist > 0 ? y + roof.dist * 0.5 : NaN;
}

/**
 * True when the world shelters an upright body at (tx, tz) from a blast judged from (x, fromY, z),
 * fromY being that blast's blastCoverHeight: the lines to the body's middle and to its top, down
 * its centre and along both of its edges, are all cut by something that stops a bullet. The lines
 * run side by side, as from a fireball as wide as the body: a lamp post or a trunk leaves the
 * edges in sight and a gap narrower than the body leaves the centre in sight, so neither shelters.
 */
export function blastSheltered(world, x, fromY, z, tx, tz, radius, midY, topY, from, dir) {
  if (!(fromY === fromY)) return false;     // NaN: this blast leaves no cover
  const dx = tx - x;
  const dz = tz - z;
  const flat = Math.sqrt(dx * dx + dz * dz);
  const edge = flat > 1e-3 ? radius / flat : 0;
  for (let i = 0; i < 6; i++) {
    const side = ((i % 3) - 1) * edge;
    const dy = (i < 3 ? topY : midY) - fromY;
    const reach = Math.sqrt(flat * flat + dy * dy);
    if (reach < 1e-3) return false;
    from.x = x + dz * side; from.y = fromY; from.z = z - dx * side;
    dir.x = dx / reach; dir.y = dy / reach; dir.z = dz / reach;
    if (!world.raycast(from, dir, reach, BLAST_IGNORES)) return false;
  }
  return true;
}

/**
 * True when the straight segment from (x0, y0, z0) to (x1, y1, z1) meets a box
 * {minX,minY,minZ,maxX,maxY,maxZ}. Touching a face counts. For sight lines: rayAABB wants a
 * normalised direction, a sight line has two ends.
 */
export function segmentHitsAABB(x0, y0, z0, x1, y1, z1, box) {
  let near = 0;
  let far = 1;
  let d = x1 - x0;
  if (Math.abs(d) < 1e-9) {
    if (x0 < box.minX || x0 > box.maxX) return false;
  } else {
    const a = (box.minX - x0) / d;
    const b = (box.maxX - x0) / d;
    near = Math.max(near, Math.min(a, b));
    far = Math.min(far, Math.max(a, b));
    if (near > far) return false;
  }
  d = y1 - y0;
  if (Math.abs(d) < 1e-9) {
    if (y0 < box.minY || y0 > box.maxY) return false;
  } else {
    const a = (box.minY - y0) / d;
    const b = (box.maxY - y0) / d;
    near = Math.max(near, Math.min(a, b));
    far = Math.min(far, Math.max(a, b));
    if (near > far) return false;
  }
  d = z1 - z0;
  if (Math.abs(d) < 1e-9) {
    if (z0 < box.minZ || z0 > box.maxZ) return false;
  } else {
    const a = (box.minZ - z0) / d;
    const b = (box.maxZ - z0) / d;
    near = Math.max(near, Math.min(a, b));
    far = Math.min(far, Math.max(a, b));
    if (near > far) return false;
  }
  return true;
}

/**
 * Whether a body holds up a zombie that walks into it. `mass` is the zombie's, `other` the
 * body's; `place` is where the body stands in the queue at the prey (1: at the prey itself, 2
 * and on: waiting behind it, 0: not in it) and `own` where the zombie stands in it. A body of
 * less than half the zombie's mass is shoved aside, except one waiting in that queue while the
 * zombie is still on its way: nobody comes barging into the queue at full tilt. Once a big one
 * has joined the queue it shoulders its way through to the front, and the front rank itself
 * is always shouldered aside by the big ones.
 */
export function holdsUp(mass, other, place, own) {
  return other >= mass * 0.5 || (place > 1 && own === 0);
}

/**
 * Right of way between two walkers that are in each other's way: true when the first is the
 * one behind, which gives way. `pathA` and `pathB` are their path distances to where both are
 * going. Within `band` of each other they count as level and the later comer (the higher id)
 * gives way, so that two bodies side by side do not swap roles with every step. For any two
 * different ids exactly one of givesWay(a, b) and givesWay(b, a) is true.
 */
export function givesWay(pathA, pathB, idA, idB, band) {
  if (pathA > pathB + band) return true;
  if (pathB > pathA + band) return false;
  return idA > idB;
}

// ---------------------------------------------------------------------------------------
// 2D (XZ-plane) collision of circles against axis-aligned boxes {minX,maxX,minZ,maxZ}.
// ---------------------------------------------------------------------------------------

export function circleIntersectsAABB(x, z, radius, box) {
  const nx = clamp(x, box.minX, box.maxX);
  const nz = clamp(z, box.minZ, box.maxZ);
  const ddx = x - nx;
  const ddz = z - nz;
  return ddx * ddx + ddz * ddz < radius * radius;
}

/**
 * True when the segment (x0, z0)-(x1, z1) comes closer than `margin` to a box's footprint, or
 * crosses it: a body of that radius walking the segment would run into the box. With a margin
 * of zero only a segment that reaches into the box counts. The five numbers are read from `s`
 * = [x0, z0, x1, z1, margin] (a Float64Array in per-frame code): a fractional number handed
 * to a function is boxed on the heap, an array of them is not.
 */
export function segmentNearAABB(s, box) {
  const x0 = s[0];
  const z0 = s[1];
  const x1 = s[2];
  const z1 = s[3];
  const margin = s[4];
  const minX = box.minX;
  const maxX = box.maxX;
  const minZ = box.minZ;
  const maxZ = box.maxZ;
  const dx = x1 - x0;
  const dz = z1 - z0;
  if ((dx < 0 ? x0 : x1) + margin <= minX || (dx < 0 ? x1 : x0) - margin >= maxX
    || (dz < 0 ? z0 : z1) + margin <= minZ || (dz < 0 ? z1 : z0) - margin >= maxZ) return false;
  // Crossing: the slab test, on the stretch of the segment (as fractions of it) inside the box.
  let near = 0;
  let far = 1;
  let cross = true;
  if (dx !== 0) {
    const a = (minX - x0) / dx;
    const b = (maxX - x0) / dx;
    near = Math.max(near, Math.min(a, b));
    far = Math.min(far, Math.max(a, b));
  } else if (x0 <= minX || x0 >= maxX) cross = false;
  if (dz !== 0) {
    const a = (minZ - z0) / dz;
    const b = (maxZ - z0) / dz;
    near = Math.max(near, Math.min(a, b));
    far = Math.min(far, Math.max(a, b));
  } else if (z0 <= minZ || z0 >= maxZ) cross = false;
  if (cross && near < far) return true;
  if (!(margin > 0)) return false;
  // Not crossing: the two are nearest each other at an end of the segment or at a corner of
  // the box.
  const m2 = margin * margin;
  let ex = x0 - clamp(x0, minX, maxX);
  let ez = z0 - clamp(z0, minZ, maxZ);
  if (ex * ex + ez * ez < m2) return true;
  ex = x1 - clamp(x1, minX, maxX);
  ez = z1 - clamp(z1, minZ, maxZ);
  if (ex * ex + ez * ez < m2) return true;
  const len2 = dx * dx + dz * dz;
  if (len2 < 1e-12) return false;
  for (let k = 0; k < 4; k++) {
    const cx = (k & 1 ? maxX : minX) - x0;
    const cz = (k & 2 ? maxZ : minZ) - z0;
    const t = clamp01((cx * dx + cz * dz) / len2);
    ex = cx - dx * t;
    ez = cz - dz * t;
    if (ex * ex + ez * ez < m2) return true;
  }
  return false;
}

/**
 * Push a circle out of a box. `pos` is any object with numeric x and z (a Vector3 works);
 * it is moved in place. Returns true when it had to be moved. When `outNormal` ({x,z}) is
 * given it receives the push direction (unit length).
 */
export function resolveCircleAABB(pos, radius, box, outNormal = null) {
  const nx = clamp(pos.x, box.minX, box.maxX);
  const nz = clamp(pos.z, box.minZ, box.maxZ);
  let ddx = pos.x - nx;
  let ddz = pos.z - nz;
  const d2 = ddx * ddx + ddz * ddz;
  if (d2 >= radius * radius) return false;

  if (d2 > 1e-10) {
    // Centre outside the box: push along the vector from the nearest point.
    const d = Math.sqrt(d2);
    ddx /= d; ddz /= d;
    pos.x = nx + ddx * radius;
    pos.z = nz + ddz * radius;
    if (outNormal) { outNormal.x = ddx; outNormal.z = ddz; }
    return true;
  }

  // Centre inside the box: leave through the nearest face.
  const left = pos.x - box.minX;
  const right = box.maxX - pos.x;
  const back = pos.z - box.minZ;
  const front = box.maxZ - pos.z;
  const m = Math.min(left, right, back, front);
  let px = 0;
  let pz = 0;
  if (m === left) { pos.x = box.minX - radius; px = -1; }
  else if (m === right) { pos.x = box.maxX + radius; px = 1; }
  else if (m === back) { pos.z = box.minZ - radius; pz = -1; }
  else { pos.z = box.maxZ + radius; pz = 1; }
  if (outNormal) { outNormal.x = px; outNormal.z = pz; }
  return true;
}
