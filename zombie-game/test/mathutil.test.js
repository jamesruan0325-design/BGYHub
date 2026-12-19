// Unit tests for the pure helpers in src/mathutil.js. Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TAU, clamp, clamp01, lerp, invLerp, smoothstep, damp, wrapAngle, angleDelta,
  mulberry32, randRange, randInt, pick, weightedPick, explosionFalloff, damageFalloff,
  rayAABB, raySphere, rayCylinderY, circleIntersectsAABB, resolveCircleAABB, segmentNearAABB,
  blastCoverHeight, blastSheltered, segmentHitsAABB, givesWay, holdsUp,
} from '../src/mathutil.js';
import { CONFIG } from '../src/config.js';

const near = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps;
const S = Math.SQRT1_2;

/** rng stub that replays the given values (then repeats the last one). */
function seq(...values) {
  let i = 0;
  return () => values[Math.min(i++, values.length - 1)];
}

// ---- scalars ------------------------------------------------------------------------------

test('mathutil: TAU, clamp, clamp01', () => {
  assert.equal(TAU, Math.PI * 2);
  assert.equal(clamp(5, 0, 3), 3);
  assert.equal(clamp(-1, 0, 3), 0);
  assert.equal(clamp(2, 0, 3), 2);
  assert.equal(clamp(0, 0, 3), 0);
  assert.equal(clamp(3, 0, 3), 3);
  assert.equal(clamp(-7, -5, -2), -5);
  assert.equal(clamp01(-0.2), 0);
  assert.equal(clamp01(1.2), 1);
  assert.equal(clamp01(0.4), 0.4);
});

test('mathutil: lerp, invLerp, smoothstep', () => {
  assert.equal(lerp(2, 6, 0), 2);
  assert.equal(lerp(2, 6, 1), 6);
  assert.equal(lerp(2, 6, 0.25), 3);
  assert.equal(lerp(2, 6, 2), 10, 'lerp extrapolates');
  assert.equal(lerp(6, 2, 0.5), 4);

  assert.equal(invLerp(2, 6, 3), 0.25);
  assert.equal(invLerp(2, 6, 2), 0);
  assert.equal(invLerp(2, 6, 6), 1);
  assert.equal(invLerp(2, 6, 8), 1.5, 'invLerp does not clamp');
  assert.equal(invLerp(4, 4, 9), 0, 'degenerate range is 0, not NaN');
  for (const t of [0, 0.1, 0.5, 0.9, 1]) assert.ok(near(invLerp(-3, 7, lerp(-3, 7, t)), t));

  assert.equal(smoothstep(0, 1, 0), 0);
  assert.equal(smoothstep(0, 1, 1), 1);
  assert.equal(smoothstep(0, 1, 0.5), 0.5);
  assert.equal(smoothstep(0, 1, -3), 0);
  assert.equal(smoothstep(0, 1, 4), 1);
  assert.ok(near(smoothstep(2, 4, 2.5), 0.15625));
  assert.equal(smoothstep(4, 2, 4), 0, 'reversed edges run the other way');
  assert.equal(smoothstep(4, 2, 2), 1);
  assert.equal(smoothstep(3, 3, 5), 0, 'degenerate range does not produce NaN');
  let prev = 0;
  for (let v = 0; v <= 1.0001; v += 0.05) { const s = smoothstep(0, 1, v); assert.ok(s >= prev - 1e-12); prev = s; }
});

test('mathutil: damp approaches the target independently of the frame rate', () => {
  assert.equal(damp(3, 10, 5, 0), 3, 'dt = 0 changes nothing');
  assert.equal(damp(3, 10, 0, 0.5), 3, 'lambda = 0 changes nothing');
  assert.ok(near(damp(0, 10, 5, 0.1), 10 * (1 - Math.exp(-0.5))));
  assert.ok(near(damp(10, 0, 2, 0.25), 10 * Math.exp(-0.5)));
  // one 0.1 s step = two 0.05 s steps = ten 0.01 s steps
  const one = damp(2, 9, 7, 0.1);
  const two = damp(damp(2, 9, 7, 0.05), 9, 7, 0.05);
  let ten = 2;
  for (let i = 0; i < 10; i++) ten = damp(ten, 9, 7, 0.01);
  assert.ok(near(one, two, 1e-12) && near(one, ten, 1e-12));
  assert.ok(near(damp(0, 10, 1000, 1), 10), 'a huge lambda snaps to the target');
  const v = damp(0, 10, 3, 0.016);
  assert.ok(v > 0 && v < 10, 'never overshoots');
});

test('mathutil: wrapAngle maps to (-PI, PI]', () => {
  assert.equal(wrapAngle(0), 0);
  assert.ok(near(wrapAngle(1), 1));
  assert.ok(near(wrapAngle(-1), -1));
  assert.equal(wrapAngle(Math.PI), Math.PI);
  assert.equal(wrapAngle(-Math.PI), Math.PI, '-PI is the same direction as PI and maps to the closed end');
  assert.ok(near(wrapAngle(3 * Math.PI / 2), -Math.PI / 2));
  assert.ok(near(wrapAngle(-3 * Math.PI / 2), Math.PI / 2));
  assert.ok(near(wrapAngle(TAU), 0));
  assert.ok(near(wrapAngle(-TAU), 0));
  assert.ok(near(wrapAngle(5 * TAU + 0.3), 0.3));
  assert.ok(near(wrapAngle(-5 * TAU - 0.3), -0.3));
  const rng = mulberry32(3);
  for (let i = 0; i < 2000; i++) {
    const a = (rng() - 0.5) * 200;
    const w = wrapAngle(a);
    assert.ok(w > -Math.PI && w <= Math.PI, `${a} → ${w}`);
    assert.ok(near(Math.sin(w), Math.sin(a), 1e-9) && near(Math.cos(w), Math.cos(a), 1e-9), 'same direction');
  }
});

test('mathutil: angleDelta is the shortest signed turn', () => {
  assert.ok(near(angleDelta(0.1, 0.3), 0.2));
  assert.ok(near(angleDelta(0.3, 0.1), -0.2));
  assert.ok(near(angleDelta(3, -3), TAU - 6), 'across the ±PI seam: a small positive turn');
  assert.ok(near(angleDelta(-3, 3), 6 - TAU));
  assert.ok(near(angleDelta(0, Math.PI), Math.PI));
  assert.ok(near(angleDelta(10 * TAU + 1, 1.5), 0.5), 'unwrapped inputs are fine');
  const rng = mulberry32(4);
  for (let i = 0; i < 1000; i++) {
    const from = (rng() - 0.5) * 50;
    const to = (rng() - 0.5) * 50;
    const d = angleDelta(from, to);
    assert.ok(Math.abs(d) <= Math.PI + 1e-12);
    assert.ok(near(Math.sin(from + d), Math.sin(to), 1e-9) && near(Math.cos(from + d), Math.cos(to), 1e-9));
  }
});

// ---- randomness ---------------------------------------------------------------------------

test('mathutil: mulberry32 is deterministic and uniform in [0, 1)', () => {
  // Golden values (checked against an independent BigInt implementation of the algorithm).
  const one = mulberry32(1);
  assert.deepEqual([one(), one(), one()], [0.6270739405881613, 0.002735721180215478, 0.5274470399599522]);
  const zero = mulberry32(0);
  assert.deepEqual([zero(), zero()], [0.26642920868471265, 0.0003297457005828619]);

  const a = mulberry32(987654321);
  const b = mulberry32(987654321);
  const c = mulberry32(987654322);
  let same = 0;
  let sum = 0;
  const buckets = new Array(10).fill(0);
  for (let i = 0; i < 20000; i++) {
    const v = a();
    assert.equal(v, b());
    if (v === c()) same++;
    assert.ok(v >= 0 && v < 1);
    sum += v;
    buckets[Math.floor(v * 10)]++;
  }
  assert.ok(same < 5, 'neighbouring seeds give unrelated streams');
  assert.ok(Math.abs(sum / 20000 - 0.5) < 0.01);
  for (const n of buckets) assert.ok(n > 1800 && n < 2200, `bucket of ${n}`);
  // Seeds are taken modulo 2^32.
  assert.equal(mulberry32(-1)(), mulberry32(0xffffffff)());
  assert.equal(mulberry32(2 ** 32 + 5)(), mulberry32(5)());
});

test('mathutil: randRange, randInt, pick', () => {
  assert.equal(randRange(seq(0), 2, 5), 2);
  assert.equal(randRange(seq(0.5), 2, 5), 3.5);
  assert.ok(randRange(seq(0.999999), 2, 5) < 5);
  assert.equal(randRange(seq(0.25), 5, 1), 4, 'reversed bounds interpolate downwards');

  assert.equal(randInt(seq(0), 3, 6), 3);
  assert.equal(randInt(seq(0.999999), 3, 6), 6, 'upper bound is inclusive');
  assert.equal(randInt(seq(0.5), 7, 7), 7);
  const rng = mulberry32(9);
  const seen = new Set();
  for (let i = 0; i < 500; i++) {
    const v = randInt(rng, -2, 2);
    assert.ok(Number.isInteger(v) && v >= -2 && v <= 2);
    seen.add(v);
  }
  assert.equal(seen.size, 5);

  const arr = ['a', 'b', 'c', 'd'];
  assert.equal(pick(seq(0), arr), 'a');
  assert.equal(pick(seq(0.49), arr), 'b');
  assert.equal(pick(seq(0.5), arr), 'c');
  assert.equal(pick(seq(0.999999), arr), 'd');
  assert.equal(pick(seq(0.3), ['only']), 'only');
});

test('mathutil: weightedPick honours weights and ignores non-positive ones', () => {
  const table = { a: 1, b: 3 };
  assert.equal(weightedPick(seq(0), table), 'a');
  assert.equal(weightedPick(seq(0.24), table), 'a');
  assert.equal(weightedPick(seq(0.26), table), 'b');
  assert.equal(weightedPick(seq(0.999999), table), 'b');

  assert.equal(weightedPick(seq(0.5), {}), null);
  assert.equal(weightedPick(seq(0.5), { a: 0, b: -2 }), null);
  assert.equal(weightedPick(seq(0), { a: 0, b: 2, c: -1 }), 'b');
  assert.equal(weightedPick(seq(0.999999), { a: 2, b: 0, c: -5 }), 'a', 'trailing dead entries are never returned');
  assert.equal(weightedPick(seq(0.5), { a: NaN, b: 1 }), 'b');

  const rng = mulberry32(77);
  const counts = { ammo: 0, health: 0, grenade: 0, double: 0, infinite: 0 };
  const drop = CONFIG.pickups.dropTable;
  const total = Object.values(drop).reduce((s, w) => s + w, 0);
  const N = 40000;
  for (let i = 0; i < N; i++) counts[weightedPick(rng, drop)]++;
  for (const k of Object.keys(drop)) assert.ok(Math.abs(counts[k] / N - drop[k] / total) < 0.012, `${k}: ${counts[k] / N}`);
});

// ---- damage curves ------------------------------------------------------------------------

test('mathutil: explosionFalloff is 1 at the centre, 0.15 at the rim, 0 outside', () => {
  assert.equal(explosionFalloff(0, 6), 1);
  assert.ok(near(explosionFalloff(3, 6), 0.575));
  assert.ok(near(explosionFalloff(5.999999, 6), 0.15, 1e-6));
  assert.equal(explosionFalloff(6, 6), 0, 'the rim itself is outside');
  assert.equal(explosionFalloff(9, 6), 0);
  assert.equal(explosionFalloff(0, 0), 0, 'a zero radius never damages (and never divides by zero)');
  let prev = 1;
  for (let d = 0; d < 6; d += 0.25) { const f = explosionFalloff(d, 6); assert.ok(f <= prev && f >= 0.15); prev = f; }
});

test('mathutil: damageFalloff ramps from 1 to falloffMin between falloffStart and falloffEnd', () => {
  const def = { falloffStart: 10, falloffEnd: 30, falloffMin: 0.5 };
  assert.equal(damageFalloff(def, 0), 1);
  assert.equal(damageFalloff(def, 10), 1);
  assert.ok(near(damageFalloff(def, 15), 0.875));
  assert.ok(near(damageFalloff(def, 20), 0.75));
  assert.equal(damageFalloff(def, 30), 0.5);
  assert.equal(damageFalloff(def, 500), 0.5);
  for (const id of CONFIG.weaponOrder) {
    const w = CONFIG.weapons[id];
    assert.equal(damageFalloff(w, w.falloffStart), 1, id);
    assert.equal(damageFalloff(w, w.falloffEnd), w.falloffMin, id);
    const mid = damageFalloff(w, (w.falloffStart + w.falloffEnd) / 2);
    assert.ok(near(mid, (1 + w.falloffMin) / 2), id);
  }
});

// ---- ray vs box ---------------------------------------------------------------------------

const BOX = { minX: 1, maxX: 3, minY: 0, maxY: 2, minZ: -1, maxZ: 1 };

test('mathutil: rayAABB hits each face and reports the face normal', () => {
  const n = { x: 9, y: 9, z: 9 };
  assert.equal(rayAABB(-2, 1, 0, 1, 0, 0, BOX, Infinity, n), 3);
  assert.deepEqual(n, { x: -1, y: 0, z: 0 });
  assert.equal(rayAABB(6, 1, 0, -1, 0, 0, BOX, Infinity, n), 3);
  assert.deepEqual(n, { x: 1, y: 0, z: 0 });
  assert.equal(rayAABB(2, 5, 0, 0, -1, 0, BOX, Infinity, n), 3);
  assert.deepEqual(n, { x: 0, y: 1, z: 0 });
  assert.equal(rayAABB(2, -3, 0, 0, 1, 0, BOX, Infinity, n), 3);
  assert.deepEqual(n, { x: 0, y: -1, z: 0 });
  assert.equal(rayAABB(2, 1, -4, 0, 0, 1, BOX, Infinity, n), 3);
  assert.deepEqual(n, { x: 0, y: 0, z: -1 });
  assert.equal(rayAABB(2, 1, 4, 0, 0, -1, BOX, Infinity, n), 3);
  assert.deepEqual(n, { x: 0, y: 0, z: 1 });
  // The normal argument is optional.
  assert.equal(rayAABB(-2, 1, 0, 1, 0, 0, BOX), 3);
  assert.equal(rayAABB(-2, 1, 0, 1, 0, 0, BOX, 10, null), 3);
});

test('mathutil: rayAABB with oblique rays picks the face that is entered last', () => {
  const n = { x: 0, y: 0, z: 0 };
  // Crosses z = -1 first (still left of the box), then enters through the x = 1 face.
  assert.ok(near(rayAABB(0, 1, -1.5, S, 0, S, BOX, Infinity, n), Math.SQRT2));
  assert.deepEqual(n, { x: -1, y: 0, z: 0 });
  // Crosses x = 1 first (still in front of the box), then enters through the z = 1 face.
  assert.ok(near(rayAABB(0, 1, 2.5, S, 0, -S, BOX, Infinity, n), 1.5 * Math.SQRT2));
  assert.deepEqual(n, { x: 0, y: 0, z: 1 });
  // Same direction from further away passes the far corner without touching.
  assert.equal(rayAABB(0, 1, 5, S, 0, -S, BOX), -1);
  // Steep ray from above lands on the top face.
  const len = Math.hypot(1, -4, 0.5);
  const t = rayAABB(1.5, 6, -0.5, 1 / len, -4 / len, 0.5 / len, BOX, Infinity, n);
  assert.ok(near(t, len));
  assert.deepEqual(n, { x: 0, y: 1, z: 0 });
});

test('mathutil: rayAABB misses — parallel outside a slab, pointing away, box behind', () => {
  assert.equal(rayAABB(-2, 5, 0, 1, 0, 0, BOX), -1, 'parallel above the box');
  assert.equal(rayAABB(-2, 1, 3, 1, 0, 0, BOX), -1, 'parallel beside the box');
  assert.equal(rayAABB(-2, -0.001, 0, 1, 0, 0, BOX), -1, 'parallel just below');
  assert.equal(rayAABB(-2, 1, 0, -1, 0, 0, BOX), -1, 'pointing away');
  assert.equal(rayAABB(5, 1, 0, 1, 0, 0, BOX), -1, 'box behind the origin');
  assert.equal(rayAABB(2, 3, 0, 0, 1, 0, BOX), -1, 'above, going up');
});

test('mathutil: rayAABB grazing — rays in a face plane or along an edge count as hits', () => {
  const n = { x: 0, y: 0, z: 0 };
  assert.equal(rayAABB(-2, 2, 0, 1, 0, 0, BOX, Infinity, n), 3, 'sliding along the top face');
  assert.deepEqual(n, { x: -1, y: 0, z: 0 });
  assert.equal(rayAABB(-2, 1, 1, 1, 0, 0, BOX), 3, 'sliding along the z = 1 face');
  assert.equal(rayAABB(-2, 2, 1, 1, 0, 0, BOX), 3, 'along the top edge');
  assert.equal(rayAABB(-2, 2.0001, 0, 1, 0, 0, BOX), -1, 'a hair above the top');
  assert.equal(rayAABB(-2, 1, 1.0001, 1, 0, 0, BOX), -1, 'a hair beside');
  // Through the corner (1, y, -1) exactly: both slabs are entered at the same time.
  assert.ok(near(rayAABB(0, 1, -2, S, 0, S, BOX), Math.SQRT2));
});

test('mathutil: rayAABB from inside reports t = 0 and a normal facing back along the ray', () => {
  const n = { x: 0, y: 0, z: 0 };
  assert.equal(rayAABB(2, 1, 0, 1, 0, 0, BOX, Infinity, n), 0);
  assert.deepEqual(n, { x: -1, y: -0, z: -0 });
  assert.equal(rayAABB(2, 1, 0, 0, S, S, BOX, Infinity, n), 0);
  assert.ok(near(n.x, 0) && near(n.y, -S) && near(n.z, -S));
  assert.equal(rayAABB(2, 1, 0, 0, 1, 0, BOX, 0, n), 0, 'even with maxDist 0');
  // Starting exactly on a face and heading in is also "inside".
  assert.equal(rayAABB(1, 1, 0, 1, 0, 0, BOX), 0);
});

test('mathutil: rayAABB respects maxDist', () => {
  assert.equal(rayAABB(-2, 1, 0, 1, 0, 0, BOX, 2.999), -1);
  assert.equal(rayAABB(-2, 1, 0, 1, 0, 0, BOX, 3), 3, 'a hit exactly at maxDist counts');
  assert.equal(rayAABB(-2, 1, 0, 1, 0, 0, BOX, 3.001), 3);
  assert.equal(rayAABB(-2, 1, 0, 1, 0, 0, BOX, 0), -1);
});

test('mathutil: rayAABB hit points lie on the reported face (random rays)', () => {
  const rng = mulberry32(2025);
  const n = { x: 0, y: 0, z: 0 };
  let hits = 0;
  for (let i = 0; i < 3000; i++) {
    // From a shell around the box toward a random point in or near it.
    const ang = rng() * TAU;
    const ox = 2 + Math.cos(ang) * (4 + rng() * 6);
    const oz = Math.sin(ang) * (4 + rng() * 6);
    const oy = -3 + rng() * 8;
    const tx = 0.5 + rng() * 3;
    const ty = -0.5 + rng() * 3;
    const tz = -1.5 + rng() * 3;
    const len = Math.hypot(tx - ox, ty - oy, tz - oz);
    const dx = (tx - ox) / len;
    const dy = (ty - oy) / len;
    const dz = (tz - oz) / len;
    const t = rayAABB(ox, oy, oz, dx, dy, dz, BOX, Infinity, n);
    const inside = tx > BOX.minX && tx < BOX.maxX && ty > BOX.minY && ty < BOX.maxY && tz > BOX.minZ && tz < BOX.maxZ;
    if (inside) assert.ok(t >= 0 && t < len, 'a ray aimed into the box must hit before reaching its aim point');
    if (t < 0) continue;
    hits++;
    const px = ox + dx * t;
    const py = oy + dy * t;
    const pz = oz + dz * t;
    const e = 1e-9;
    assert.ok(px >= BOX.minX - e && px <= BOX.maxX + e && py >= BOX.minY - e && py <= BOX.maxY + e && pz >= BOX.minZ - e && pz <= BOX.maxZ + e);
    assert.equal(Math.abs(n.x) + Math.abs(n.y) + Math.abs(n.z), 1, 'axis-aligned unit normal');
    assert.ok(n.x * dx + n.y * dy + n.z * dz < 0, 'the normal faces the ray');
    if (n.x) assert.ok(near(px, n.x < 0 ? BOX.minX : BOX.maxX));
    if (n.y) assert.ok(near(py, n.y < 0 ? BOX.minY : BOX.maxY));
    if (n.z) assert.ok(near(pz, n.z < 0 ? BOX.minZ : BOX.maxZ));
  }
  assert.ok(hits > 1000);
});

// ---- ray vs sphere ------------------------------------------------------------------------

test('mathutil: raySphere hits, misses and edge cases', () => {
  // sphere centre (1, 2, 3), radius 2
  assert.equal(raySphere(-5, 2, 3, 1, 0, 0, 1, 2, 3, 2), 4);
  assert.equal(raySphere(1, 9, 3, 0, -1, 0, 1, 2, 3, 2), 5);
  assert.equal(raySphere(1, 2, 3, 1, 0, 0, 1, 2, 3, 2), 0, 'origin at the centre');
  assert.equal(raySphere(2.5, 2, 3, 0, 0, 1, 1, 2, 3, 2), 0, 'origin inside');
  assert.equal(raySphere(-1, 2, 3, -1, 0, 0, 1, 2, 3, 2), 0, 'origin on the surface');
  assert.equal(raySphere(-5, 2, 3, -1, 0, 0, 1, 2, 3, 2), -1, 'pointing away');
  assert.equal(raySphere(5, 2, 3, 1, 0, 0, 1, 2, 3, 2), -1, 'sphere behind');
  assert.equal(raySphere(-5, 4.5, 3, 1, 0, 0, 1, 2, 3, 2), -1, 'passing above');
  assert.equal(raySphere(-5, 4, 3, 1, 0, 0, 1, 2, 3, 2), 6, 'tangent rays graze the sphere');
  assert.equal(raySphere(-5, 4.0001, 3, 1, 0, 0, 1, 2, 3, 2), -1);
  assert.equal(raySphere(-5, 2, 3, 1, 0, 0, 1, 2, 3, 2, 3.999), -1, 'beyond maxDist');
  assert.equal(raySphere(-5, 2, 3, 1, 0, 0, 1, 2, 3, 2, 4), 4, 'exactly at maxDist');
  assert.equal(raySphere(-5, 2, 3, 1, 0, 0, 1, 2, 3, 0), 6, 'a zero radius is a point: only a dead-centre ray hits it');
  assert.equal(raySphere(-5, 2.001, 3, 1, 0, 0, 1, 2, 3, 0), -1);
});

test('mathutil: raySphere hit points lie on the sphere (random rays)', () => {
  const rng = mulberry32(31);
  let hits = 0;
  for (let i = 0; i < 2000; i++) {
    const ox = (rng() - 0.5) * 20;
    const oy = (rng() - 0.5) * 20;
    const oz = (rng() - 0.5) * 20;
    if (Math.hypot(ox, oy, oz) < 3.1) continue;
    const tx = (rng() - 0.5) * 8;
    const ty = (rng() - 0.5) * 8;
    const tz = (rng() - 0.5) * 8;
    const len = Math.hypot(tx - ox, ty - oy, tz - oz);
    const dx = (tx - ox) / len;
    const dy = (ty - oy) / len;
    const dz = (tz - oz) / len;
    const t = raySphere(ox, oy, oz, dx, dy, dz, 0, 0, 0, 3);
    // Closest approach of the full ray to the centre decides hit or miss.
    const along = -(ox * dx + oy * dy + oz * dz);
    const closest = Math.hypot(ox + dx * along, oy + dy * along, oz + dz * along);
    if (along > 0 && closest < 3 - 1e-6) {
      assert.ok(t > 0);
      assert.ok(near(Math.hypot(ox + dx * t, oy + dy * t, oz + dz * t), 3, 1e-7));
      assert.ok(t <= along, 'the first intersection is reported');
      hits++;
    } else if (closest > 3 + 1e-6 || along < 0) {
      assert.equal(t, -1);
    }
  }
  assert.ok(hits > 300);
});

// ---- ray vs upright cylinder --------------------------------------------------------------

// cylinder: axis through (0, 0), radius 1, from y = 0 to y = 2
const cyl = (ox, oy, oz, dx, dy, dz, maxDist) => rayCylinderY(ox, oy, oz, dx, dy, dz, 0, 0, 1, 0, 2, maxDist);

test('mathutil: rayCylinderY side hits', () => {
  assert.equal(cyl(-5, 1, 0, 1, 0, 0), 4);
  assert.equal(cyl(0, 1, 6, 0, 0, -1), 5);
  assert.equal(cyl(-5, 3, 0, 1, 0, 0), -1, 'passing over the top');
  assert.equal(cyl(-5, -0.5, 0, 1, 0, 0), -1, 'passing under the bottom');
  assert.equal(cyl(-5, 2, 0, 1, 0, 0), 4, 'skimming the top rim still hits');
  assert.equal(cyl(-5, 0, 0, 1, 0, 0), 4, 'skimming the bottom rim still hits');
  assert.equal(cyl(-5, 1, 0, -1, 0, 0), -1, 'pointing away');
  assert.equal(cyl(5, 1, 0, 1, 0, 0), -1, 'cylinder behind');
  assert.equal(cyl(-5, 1, 1, 1, 0, 0), 5, 'tangent rays graze the side');
  assert.equal(cyl(-5, 1, 1.001, 1, 0, 0), -1);
  // Oblique descent into the side wall.
  assert.ok(near(cyl(-3, 3, 0, S, -S, 0), 2 * Math.SQRT2));
  // Oblique climb into the side wall.
  assert.ok(near(cyl(-3, -1, 0, S, S, 0), 2 * Math.SQRT2));
  // A cylinder elsewhere in the world.
  assert.equal(rayCylinderY(10, 1, -10, 0, 0, 1, 10, -4, 1, 0, 2), 5);
  assert.equal(rayCylinderY(10, 1, -10, 0, 0, 1, 12.5, -4, 1, 0, 2), -1);
});

test('mathutil: rayCylinderY caps', () => {
  assert.equal(cyl(0.3, 5, 0.2, 0, -1, 0), 3, 'straight down onto the top cap');
  assert.equal(cyl(0, -3, 0, 0, 1, 0), 3, 'straight up into the bottom cap');
  assert.equal(cyl(2, 5, 0, 0, -1, 0), -1, 'vertical ray outside the radius');
  assert.equal(cyl(0.3, 5, 0.2, 0, 1, 0), -1, 'above the cap, going up');
  assert.equal(cyl(0.3, -5, 0.2, 0, -1, 0), -1, 'below the cap, going down');
  // Oblique from above and outside: enters the radius above the top, then meets the top cap.
  assert.ok(near(cyl(-3, 5, 0, S, -S, 0), 3 * Math.SQRT2));
  // Oblique from below and outside: meets the bottom cap.
  assert.ok(near(cyl(-3, -3, 0, S, S, 0), 3 * Math.SQRT2));
  // Too steep/too far: crosses the cap plane outside the radius.
  assert.equal(cyl(-3, 7, 0, S, -S, 0), -1);
  // Above the cylinder, inside its radius, flying level: never touches it.
  assert.equal(cyl(0, 3, 0, 1, 0, 0), -1);
  // Inside the radius above the top, descending at an angle: lands on the cap.
  const len = Math.hypot(0.2, -1);
  assert.ok(near(cyl(0, 3, 0, 0.2 / len, -1 / len, 0), len));
});

test('mathutil: rayCylinderY from inside and maxDist', () => {
  assert.equal(cyl(0, 1, 0, 1, 0, 0), 0);
  assert.equal(cyl(0.5, 0.1, -0.5, 0, 1, 0), 0);
  assert.equal(cyl(1, 2, 0, 0, 0, 1), 0, 'on the rim counts as inside');
  assert.equal(cyl(-5, 1, 0, 1, 0, 0, 3.5), -1);
  assert.equal(cyl(-5, 1, 0, 1, 0, 0, 4), 4);
  assert.equal(cyl(0.3, 5, 0.2, 0, -1, 0, 2.9), -1, 'cap hit beyond maxDist');
  assert.equal(cyl(0.3, 5, 0.2, 0, -1, 0, 3), 3);
});

test('mathutil: rayCylinderY agrees with a brute-force march (random rays)', () => {
  const rng = mulberry32(64);
  let hits = 0;
  let misses = 0;
  for (let i = 0; i < 1500; i++) {
    const ang = rng() * TAU;
    const ox = Math.cos(ang) * (2 + rng() * 5);
    const oz = Math.sin(ang) * (2 + rng() * 5);
    const oy = -3 + rng() * 8;
    const tx = (rng() - 0.5) * 3;
    const ty = -1 + rng() * 4;
    const tz = (rng() - 0.5) * 3;
    const len = Math.hypot(tx - ox, ty - oy, tz - oz);
    const dx = (tx - ox) / len;
    const dy = (ty - oy) / len;
    const dz = (tz - oz) / len;
    const t = cyl(ox, oy, oz, dx, dy, dz);
    // March along the ray in 2 mm steps and find the first sample inside the solid cylinder.
    let marched = -1;
    for (let s = 0; s < 20; s += 0.002) {
      const x = ox + dx * s;
      const y = oy + dy * s;
      const z = oz + dz * s;
      if (x * x + z * z <= 1 && y >= 0 && y <= 2) { marched = s; break; }
    }
    if (marched >= 0) {
      assert.ok(t >= 0, `missed a cylinder the ray passes through (ray ${i})`);
      assert.ok(t <= marched + 1e-9 && t >= marched - 0.0021, `hit at ${t}, march found ${marched}`);
      hits++;
    } else if (t >= 0) {
      // The march can step over a sliver; the analytic point must still be on the surface.
      const x = ox + dx * t;
      const y = oy + dy * t;
      const z = oz + dz * t;
      assert.ok(x * x + z * z <= 1 + 1e-9 && y >= -1e-9 && y <= 2 + 1e-9);
    } else {
      misses++;
    }
  }
  assert.ok(hits > 300 && misses > 100, `${hits} hits, ${misses} misses`);
});

// ---- circle vs box (XZ plane) -------------------------------------------------------------

const FLAT = { minX: 0, maxX: 2, minZ: 0, maxZ: 2 };
// segmentNearAABB reads its segment and margin from an array.
const segNear = (x0, z0, x1, z1, margin, box) => segmentNearAABB(Float64Array.of(x0, z0, x1, z1, margin), box);

test('mathutil: circleIntersectsAABB', () => {
  assert.equal(circleIntersectsAABB(1, 1, 0.1, FLAT), true, 'centre inside');
  assert.equal(circleIntersectsAABB(-0.3, 1, 0.5, FLAT), true, 'overlapping an edge');
  assert.equal(circleIntersectsAABB(-0.5, 1, 0.5, FLAT), false, 'touching is not intersecting');
  assert.equal(circleIntersectsAABB(-0.6, 1, 0.5, FLAT), false);
  assert.equal(circleIntersectsAABB(-0.5, -0.5, 0.8, FLAT), true, 'overlapping a corner');
  assert.equal(circleIntersectsAABB(-0.5, -0.5, 0.7, FLAT), false, 'inside the corner square but outside the rounded corner');
  assert.equal(circleIntersectsAABB(2.4, 2.4, 0.5, FLAT), false);
  assert.equal(circleIntersectsAABB(1, 2.2, 0.5, FLAT), true);
  assert.equal(circleIntersectsAABB(0, 0, 0, FLAT), false, 'a zero radius never intersects');
});

test('mathutil: segmentNearAABB with no margin is true only for a segment that reaches into the box', () => {
  assert.equal(segNear(-1, 1, 3, 1, 0, FLAT), true, 'straight through');
  assert.equal(segNear(3, 1, -1, 1, 0, FLAT), true, 'and back');
  assert.equal(segNear(-1, -0.5, 1, 3, 0, FLAT), true, 'aslant through two faces');
  assert.equal(segNear(-1, 1, 0.5, 1, 0, FLAT), true, 'ends inside');
  assert.equal(segNear(0.5, 1, 1.5, 1.2, 0, FLAT), true, 'lies inside');
  assert.equal(segNear(1, 1, 1, 1, 0, FLAT), true, 'a point inside');
  assert.equal(segNear(-1, 1.5, 1.4, -1, 0, FLAT), true, 'cuts a corner off');
  assert.equal(segNear(-1, 1, -0.1, 1, 0, FLAT), false, 'stops short of it');
  assert.equal(segNear(-1, 3, 3, 3, 0, FLAT), false, 'passes beside it');
  assert.equal(segNear(-1, 0.5, 0.4, -1, 0, FLAT), false, 'passes the corner outside');
  // Bodies stand and walk right at a prop: running along a face, ending on one and touching
  // a corner are not crossing.
  assert.equal(segNear(-1, 0, 3, 0, 0, FLAT), false, 'along a face');
  assert.equal(segNear(0, -1, 0, 3, 0, FLAT), false, 'along another');
  assert.equal(segNear(-1, 1, 0, 1, 0, FLAT), false, 'ends on a face');
  assert.equal(segNear(-1, 1, 1, -1, 0, FLAT), false, 'touches a corner');
  assert.equal(segNear(-2, -2, -2, -2, 0, FLAT), false, 'a point outside');
});

test('mathutil: segmentNearAABB with a margin also counts a segment that passes closer than that', () => {
  // Beside a face, 0.3 m off.
  assert.equal(segNear(-1, -0.3, 3, -0.3, 0.31, FLAT), true);
  assert.equal(segNear(-1, -0.3, 3, -0.3, 0.3, FLAT), false, 'exactly the margin away is clear');
  assert.equal(segNear(-1, -0.3, 3, -0.3, 0.29, FLAT), false);
  assert.equal(segNear(2.3, 5, 2.3, -5, 0.31, FLAT), true);
  assert.equal(segNear(2.3, 5, 2.3, -5, 0.29, FLAT), false);
  // An end of the segment near a face: prey that leans on a prop, 0.41 m from it.
  assert.equal(segNear(-3, 1, -0.41, 1, 0.3, FLAT), false);
  assert.equal(segNear(-3, 1, -0.41, 1, 0.45, FLAT), true);
  assert.equal(segNear(-0.41, 1, -3, 1, 0.45, FLAT), true, 'either end');
  // Past a corner: the line x + z = -0.5 comes within 0.354 m of the corner at the origin.
  assert.equal(segNear(-2, 1.5, 1.5, -2, 0.36, FLAT), true);
  assert.equal(segNear(-2, 1.5, 1.5, -2, 0.35, FLAT), false);
  assert.equal(segNear(1.5, -2, -2, 1.5, 0.36, FLAT), true);
  // ...and the same past the far corner, at (2, 2).
  assert.equal(segNear(4, 0.5, 0.5, 4, 0.36, FLAT), true);
  assert.equal(segNear(4, 0.5, 0.5, 4, 0.35, FLAT), false);
  // A segment that ends before it gets there does not count, however it points.
  assert.equal(segNear(-3, 1, -1, 1, 0.3, FLAT), false);
  assert.equal(segNear(-2, -2, -0.5, -0.5, 0.3, FLAT), false);
  assert.equal(segNear(-2, -2, -0.2, -0.2, 0.3, FLAT), true);
  // Crossing counts whatever the margin.
  assert.equal(segNear(-1, 1, 3, 1, 0.3, FLAT), true);
  assert.equal(segNear(1, 1, 1, 1, 0.3, FLAT), true);
});

test('mathutil: segmentNearAABB agrees with the distance from sampled points of the segment', () => {
  const rng = mulberry32(77);
  const b = { minX: -0.8, maxX: 1.3, minZ: 0.2, maxZ: 0.82 };
  let nearCount = 0;
  let clearCount = 0;
  for (let i = 0; i < 4000; i++) {
    const x0 = randRange(rng, -4, 4);
    const z0 = randRange(rng, -4, 4);
    const x1 = randRange(rng, -4, 4);
    const z1 = randRange(rng, -4, 4);
    const margin = i % 5 === 0 ? 0 : randRange(rng, 0.05, 1.2);
    let best = Infinity;
    let inside = false;
    for (let k = 0; k <= 2000; k++) {
      const x = x0 + ((x1 - x0) * k) / 2000;
      const z = z0 + ((z1 - z0) * k) / 2000;
      const ex = x - clamp(x, b.minX, b.maxX);
      const ez = z - clamp(z, b.minZ, b.maxZ);
      best = Math.min(best, Math.hypot(ex, ez));
      if (x > b.minX + 0.01 && x < b.maxX - 0.01 && z > b.minZ + 0.01 && z < b.maxZ - 0.01) inside = true;
    }
    // Leave out what the sampling cannot decide: within a step of the margin, or grazing.
    if (Math.abs(best - margin) < 0.01 || (best < 0.01 && !inside)) continue;
    const expected = inside || best < margin;
    assert.equal(segNear(x0, z0, x1, z1, margin, b), expected, `segment ${x0},${z0} - ${x1},${z1} margin ${margin}: nearest ${best}`);
    assert.equal(segNear(x1, z1, x0, z0, margin, b), expected, 'the same from the other end');
    if (expected) nearCount++; else clearCount++;
  }
  assert.ok(nearCount > 500 && clearCount > 500, `${nearCount} near, ${clearCount} clear`);
});

test('mathutil: segmentHitsAABB is true for a sight line with two ends against a box', () => {
  const box = { minX: -1, minY: 0, minZ: -1, maxX: 1, maxY: 2, maxZ: 1 };
  // Straight through, either way round.
  assert.equal(segmentHitsAABB(-5, 1, 0, 5, 1, 0, box), true);
  assert.equal(segmentHitsAABB(5, 1, 0, -5, 1, 0, box), true);
  // It ends short of the box, or starts beyond it: a ray would hit, the segment does not.
  assert.equal(segmentHitsAABB(-5, 1, 0, -1.5, 1, 0, box), false);
  assert.equal(segmentHitsAABB(1.5, 1, 0, 5, 1, 0, box), false);
  // An end inside the box, and a segment that lies wholly inside it.
  assert.equal(segmentHitsAABB(-5, 1, 0, 0, 1, 0, box), true);
  assert.equal(segmentHitsAABB(-0.5, 0.5, -0.5, 0.5, 1.5, 0.5, box), true);
  // Over the top: from eye height to a chest beyond a box lower than both.
  assert.equal(segmentHitsAABB(-5, 2.5, 0, 5, 2.2, 0, box), false);
  // Down across the top edge it is caught.
  assert.equal(segmentHitsAABB(-5, 3, 0, 5, 0.5, 0, box), true);
  // Past the side, parallel to a face (no extent along x or y), and along a face (touching counts).
  assert.equal(segmentHitsAABB(1.2, 1, -5, 1.2, 1, 5, box), false);
  assert.equal(segmentHitsAABB(1, 1, -5, 1, 1, 5, box), true);
  // Diagonally past a corner, and diagonally through it.
  assert.equal(segmentHitsAABB(-3, 1, 0, 0, 1, 3, box), false);
  assert.equal(segmentHitsAABB(-2, 1, 0, 0, 1, 2, box), true);
  assert.equal(segmentHitsAABB(-1.5, 1, 0, 0, 1, 1.5, box), true);
  // A segment of no length is a point test.
  assert.equal(segmentHitsAABB(0, 1, 0, 0, 1, 0, box), true);
  assert.equal(segmentHitsAABB(3, 1, 0, 3, 1, 0, box), false);
});

test('mathutil: givesWay makes exactly one of two zombies in each other\'s way give way', () => {
  const band = 0.75;
  // The one with the longer path to the prey gives way.
  assert.equal(givesWay(12, 10, 1, 2, band), true);
  assert.equal(givesWay(10, 12, 1, 2, band), false);
  assert.equal(givesWay(10, 12, 2, 1, band), false);
  // Level within the band: the later arrival (the higher id) does, whichever is asked first.
  assert.equal(givesWay(10.5, 10, 1, 2, band), false);
  assert.equal(givesWay(10, 10.5, 2, 1, band), true);
  assert.equal(givesWay(10, 10, 7, 3, band), true);
  assert.equal(givesWay(10, 10, 3, 7, band), false);
  // Never both and never neither, on either side of the band and on its edge.
  for (const [pa, pb] of [[10, 10], [10, 10.75], [10.75, 10], [10, 10.76], [3, 40], [40, 3], [0, 0]]) {
    for (const [ia, ib] of [[1, 2], [2, 1], [5, 900]]) {
      assert.notEqual(givesWay(pa, pb, ia, ib, band), givesWay(pb, pa, ib, ia, band), `paths ${pa} / ${pb}, ids ${ia} / ${ib}`);
    }
  }
});

test('mathutil: holdsUp lets a light body be shoved aside, except where it waits for a place at the prey', () => {
  const walker = CONFIG.zombies.walker.radius ** 2;
  const runner = CONFIG.zombies.runner.radius ** 2;
  const brute = CONFIG.zombies.brute.radius ** 2;
  const boss = CONFIG.zombies.boss.radius ** 2;
  // Out in the field the old mass rule: half the mass or more holds a zombie up.
  assert.equal(holdsUp(walker, walker, 0, 0), true);
  assert.equal(holdsUp(walker, runner, 0, 0), true);
  assert.equal(holdsUp(brute, walker, 0, 0), false);
  assert.equal(holdsUp(boss, brute, 0, 0), false);
  assert.equal(holdsUp(walker, brute, 0, 0), true);
  assert.equal(holdsUp(1, 0.5, 0, 0), true);
  assert.equal(holdsUp(1, 0.49, 0, 0), false);
  // The front rank at the prey is still shouldered aside by the big ones...
  assert.equal(holdsUp(brute, walker, 1, 0), false);
  assert.equal(holdsUp(boss, runner, 1, 0), false);
  assert.equal(holdsUp(brute, walker, 1, 3), false);
  for (const place of [2, 3, 12]) {
    // ...nobody on its way comes barging into the queue behind it, however deep...
    assert.equal(holdsUp(brute, walker, place, 0), true);
    assert.equal(holdsUp(boss, walker, place, 0), true);
    assert.equal(holdsUp(walker, walker, place, 0), true);
    // ...and a big one that has joined the queue shoulders its way through it to the front,
    // while bodies of about its own mass still hold it up there.
    assert.equal(holdsUp(brute, walker, place, place + 1), false);
    assert.equal(holdsUp(boss, runner, place, 2), false);
    assert.equal(holdsUp(walker, walker, place, place + 1), true);
    assert.equal(holdsUp(brute, brute, place, place + 1), true);
  }
});

test('mathutil: resolveCircleAABB leaves separate circles alone', () => {
  const pos = { x: -0.6, z: 1 };
  const n = { x: 7, z: 7 };
  assert.equal(resolveCircleAABB(pos, 0.5, FLAT, n), false);
  assert.deepEqual(pos, { x: -0.6, z: 1 });
  assert.deepEqual(n, { x: 7, z: 7 }, 'outNormal is untouched when nothing moved');
  assert.equal(resolveCircleAABB({ x: -0.5, z: 1 }, 0.5, FLAT), false, 'touching needs no push');
  assert.equal(resolveCircleAABB({ x: -0.4, z: -0.4 }, 0.5, FLAT), false, 'near a corner but outside its rounding');
});

test('mathutil: resolveCircleAABB pushes out along the edge normal', () => {
  const n = { x: 0, z: 0 };
  let pos = { x: -0.2, z: 1 };
  assert.equal(resolveCircleAABB(pos, 0.5, FLAT, n), true);
  assert.ok(near(pos.x, -0.5) && near(pos.z, 1));
  assert.deepEqual(n, { x: -1, z: 0 });

  pos = { x: 2.3, z: 0.4 };
  assert.equal(resolveCircleAABB(pos, 0.5, FLAT, n), true);
  assert.ok(near(pos.x, 2.5) && near(pos.z, 0.4));
  assert.deepEqual(n, { x: 1, z: 0 });

  pos = { x: 1.7, z: -0.1 };
  assert.equal(resolveCircleAABB(pos, 0.5, FLAT, n), true);
  assert.ok(near(pos.x, 1.7) && near(pos.z, -0.5));
  assert.deepEqual(n, { x: 0, z: -1 });

  pos = { x: 1, z: 2.4 };
  assert.equal(resolveCircleAABB(pos, 0.5, FLAT, n), true);
  assert.ok(near(pos.x, 1) && near(pos.z, 2.5));
  assert.deepEqual(n, { x: 0, z: 1 });

  // Works on Vector3-like objects and leaves y alone; the normal is optional.
  const v = { x: -0.2, y: 1.66, z: 1 };
  assert.equal(resolveCircleAABB(v, 0.5, FLAT), true);
  assert.deepEqual(v, { x: -0.5, y: 1.66, z: 1 });
});

test('mathutil: resolveCircleAABB pushes out of a corner along the diagonal', () => {
  const n = { x: 0, z: 0 };
  const pos = { x: -0.3, z: -0.3 };
  assert.equal(resolveCircleAABB(pos, 0.5, FLAT, n), true);
  assert.ok(near(pos.x, -0.5 * S) && near(pos.z, -0.5 * S));
  assert.ok(near(n.x, -S) && near(n.z, -S));
  assert.ok(near(Math.hypot(pos.x, pos.z), 0.5), 'ends exactly one radius from the corner');

  const far = { x: 2.3, z: 2.1 };
  assert.equal(resolveCircleAABB(far, 0.5, FLAT, n), true);
  const len = Math.hypot(0.3, 0.1);
  assert.ok(near(n.x, 0.3 / len) && near(n.z, 0.1 / len));
  assert.ok(near(far.x, 2 + (0.3 / len) * 0.5) && near(far.z, 2 + (0.1 / len) * 0.5));
});

test('mathutil: resolveCircleAABB with the centre inside the box leaves through the nearest face', () => {
  const n = { x: 0, z: 0 };
  let pos = { x: 0.3, z: 1 };
  assert.equal(resolveCircleAABB(pos, 0.5, FLAT, n), true);
  assert.deepEqual(pos, { x: -0.5, z: 1 });
  assert.deepEqual(n, { x: -1, z: 0 });

  pos = { x: 1.8, z: 1 };
  assert.equal(resolveCircleAABB(pos, 0.5, FLAT, n), true);
  assert.deepEqual(pos, { x: 2.5, z: 1 });
  assert.deepEqual(n, { x: 1, z: 0 });

  pos = { x: 1, z: 0.2 };
  assert.equal(resolveCircleAABB(pos, 0.5, FLAT, n), true);
  assert.deepEqual(pos, { x: 1, z: -0.5 });
  assert.deepEqual(n, { x: 0, z: -1 });

  pos = { x: 1.1, z: 1.9 };
  assert.equal(resolveCircleAABB(pos, 0.5, FLAT, n), true);
  assert.deepEqual(pos, { x: 1.1, z: 2.5 });
  assert.deepEqual(n, { x: 0, z: 1 });

  // Centre exactly on a face, and dead centre (all faces tie): still a clean axis push.
  pos = { x: 0, z: 1 };
  assert.equal(resolveCircleAABB(pos, 0.5, FLAT, n), true);
  assert.deepEqual(pos, { x: -0.5, z: 1 });
  pos = { x: 1, z: 1 };
  assert.equal(resolveCircleAABB(pos, 0.5, FLAT, n), true);
  assert.equal(Math.abs(n.x) + Math.abs(n.z), 1);
  assert.ok(Number.isFinite(pos.x) && Number.isFinite(pos.z));
});

test('mathutil: resolveCircleAABB always ends clear of the box with a unit normal (random)', () => {
  const rng = mulberry32(808);
  const n = { x: 0, z: 0 };
  let moved = 0;
  for (let i = 0; i < 4000; i++) {
    const radius = 0.2 + rng() * 0.9;
    const pos = { x: -1.5 + rng() * 5, z: -1.5 + rng() * 5 };
    const before = { ...pos };
    const hit = circleIntersectsAABB(pos.x, pos.z, radius, FLAT);
    const res = resolveCircleAABB(pos, radius, FLAT, n);
    assert.equal(res, hit, 'moves exactly the circles that intersect');
    if (!res) { assert.deepEqual(pos, before); continue; }
    moved++;
    assert.ok(near(Math.hypot(n.x, n.z), 1), 'unit normal');
    // Distance from the box is now the radius (within rounding).
    const cx = clamp(pos.x, FLAT.minX, FLAT.maxX);
    const cz = clamp(pos.z, FLAT.minZ, FLAT.maxZ);
    assert.ok(near(Math.hypot(pos.x - cx, pos.z - cz), radius, 1e-9));
    // The push went along the reported normal.
    const mx = pos.x - before.x;
    const mz = pos.z - before.z;
    const ml = Math.hypot(mx, mz);
    if (ml > 1e-9) assert.ok(near(mx / ml, n.x, 1e-6) && near(mz / ml, n.z, 1e-6));
  }
  assert.ok(moved > 1000);
});

// ---- cover from explosions ----------------------------------------------------------------

/**
 * A stand-in for the game world: the ground plane and a few boxes, the nearest hit winning, as
 * world.raycast() answers. It remembers the skipTag of every call.
 */
function stubWorld(boxes = []) {
  const world = {
    skipTags: [],
    raycast(origin, dir, maxDist, skipTag) {
      world.skipTags.push(skipTag);
      let best = maxDist;
      let found = false;
      if (dir.y < -1e-6 && origin.y >= 0) {
        const t = -origin.y / dir.y;
        if (t <= best) { best = t; found = true; }
      }
      for (const box of boxes) {
        if (skipTag && box.tag === skipTag) continue;
        const t = rayAABB(origin.x, origin.y, origin.z, dir.x, dir.y, dir.z, box, best);
        if (t < 0 || t > best) continue;
        best = t;
        found = true;
      }
      return found ? { dist: best } : null;
    },
  };
  return world;
}

const slab = (minX, maxX, minZ, maxZ, minY, maxY, tag = 'container') => ({ minX, maxX, minY, maxY, minZ, maxZ, tag });
const coverFrom = { x: 0, y: 0, z: 0 };
const coverDir = { x: 0, y: 0, z: 0 };
const BLAST_Y = 0.12;                       // a grenade lying on the ground at the origin
const BODY = {                              // the player standing 4 m east of it
  x: 4, z: 0, radius: CONFIG.player.radius, midY: CONFIG.player.eyeHeight / 2, topY: CONFIG.player.eyeHeight,
};
const WALL = slab(1.8, 2.2, -3, 3, 0, 2.6);

const coverHeight = (world, y = BLAST_Y) => blastCoverHeight(world, 0, y, 0, coverFrom, coverDir);

/** Is `body` sheltered from the blast at the origin, judged the way ctx.explode judges it? */
function shelteredBy(boxes, body = BODY) {
  const world = stubWorld(boxes);
  return blastSheltered(world, 0, coverHeight(world), 0, body.x, body.z, body.radius, body.midY, body.topY, coverFrom, coverDir);
}

test('mathutil: blast cover: nothing shelters on open ground', () => {
  const world = stubWorld();
  assert.ok(near(coverHeight(world), BLAST_Y + 0.3), 'cover is judged from 0.3 m above the blast');
  assert.equal(shelteredBy([]), false);
  assert.equal(shelteredBy([slab(1.8, 2.2, 5, 11, 0, 2.6)]), false, 'a wall off to one side is no cover');
  assert.equal(shelteredBy([slab(5.8, 6.2, -3, 3, 0, 2.6)]), false, 'nor is one behind the body');
});

test('mathutil: blast cover: a full wall shelters, on six lines', () => {
  assert.equal(shelteredBy([WALL]), true);
  const world = stubWorld([WALL]);
  const fromY = coverHeight(world);
  world.skipTags.length = 0;
  assert.equal(blastSheltered(world, 0, fromY, 0, BODY.x, BODY.z, BODY.radius, BODY.midY, BODY.topY, coverFrom, coverDir), true);
  assert.equal(world.skipTags.length, 6, 'middle and top of the body, down its centre and along both edges');
  // The lines go to the body's top: a wall they clear is no cover, however near the body stands.
  assert.equal(shelteredBy([slab(3.0, 3.4, -3, 3, 0, 0.86)]), false);
  assert.equal(shelteredBy([slab(0.3, 0.7, -3, 3, 0, 0.86)]), true, 'the same wall close to the blast cuts them all');
  // ... and to its middle: a beam those lines pass under is no cover either.
  assert.equal(shelteredBy([slab(1.8, 2.2, -3, 3, 0.8, 2.6)]), false);
});

test('mathutil: blast cover: a post narrower than the body does not shelter', () => {
  assert.equal(shelteredBy([slab(1.85, 2.15, -0.15, 0.15, 0, 7)]), false);
  assert.equal(shelteredBy([slab(1.8, 2.2, -3, 0.2, 0, 2.6)]), false, 'nor a wall that ends short of one edge');
  const pylon = slab(1.75, 2.25, -0.8, 0.8, 0, 7);
  assert.equal(shelteredBy([pylon]), true, 'a pylon wider than the body does');
  const boss = CONFIG.zombies.boss;
  assert.ok(boss.radius > 0.8);
  assert.equal(shelteredBy([pylon], { x: 4, z: 0, radius: boss.radius, midY: boss.height / 2, topY: boss.height }), false,
    'the same pylon is narrower than the boss');
});

test('mathutil: blast cover: a gap narrower than the body does not shelter', () => {
  const left = slab(1.8, 2.2, -3, -0.3, 0, 2.6);
  const right = slab(1.8, 2.2, 0.3, 3, 0, 2.6);
  assert.equal(shelteredBy([left, right]), false);
  assert.equal(shelteredBy([left, right, slab(1.8, 2.2, -0.3, 0.3, 0, 2.6)]), true, 'the gap filled in');
});

test('mathutil: blast cover: a low kerb beside the blast does not shelter', () => {
  // From the grenade's own height every line to the body would run into this kerb.
  const kerb = slab(0.15, 0.45, -3, 3, 0, 0.25);
  const world = stubWorld([kerb]);
  assert.ok(near(coverHeight(world), BLAST_Y + 0.3), 'a kerb beside the blast is no ceiling');
  assert.equal(blastSheltered(world, 0, BLAST_Y, 0, BODY.x, BODY.z, BODY.radius, BODY.midY, BODY.topY, coverFrom, coverDir), true);
  assert.equal(shelteredBy([kerb]), false);
});

test('mathutil: blast cover: under a ceiling within 0.3 m the height stops halfway to it', () => {
  // A shelf 0.2 m above the blast, too short to reach between the blast and the body.
  const shelf = slab(-0.2, 0.2, -1, 1, BLAST_Y + 0.2, 0.6);
  assert.ok(near(coverHeight(stubWorld([shelf])), BLAST_Y + 0.1));
  assert.equal(shelteredBy([shelf]), false, 'the lines start under the shelf, not inside it');
  assert.equal(shelteredBy([shelf, WALL]), true);
  assert.ok(near(coverHeight(stubWorld([slab(-0.2, 0.2, -1, 1, BLAST_Y + 0.3, 0.6)])), BLAST_Y + 0.15), 'a ceiling exactly 0.3 m up counts');
  assert.ok(near(coverHeight(stubWorld([slab(-0.2, 0.2, -1, 1, BLAST_Y + 0.5, 0.9)])), BLAST_Y + 0.3), 'one higher up does not');
});

test('mathutil: blast cover: a blast that starts inside a collider leaves no cover', () => {
  const around = slab(-0.5, 0.5, -0.5, 0.5, 0, 2);
  assert.ok(Number.isNaN(coverHeight(stubWorld([around]))));
  assert.equal(shelteredBy([around]), false);
  assert.equal(shelteredBy([around, WALL]), false, 'not even a wall that would shelter from a blast in the open');
  const world = stubWorld([WALL]);
  assert.equal(blastSheltered(world, 0, NaN, 0, BODY.x, BODY.z, BODY.radius, BODY.midY, BODY.topY, coverFrom, coverDir), false);
});

test('mathutil: blast cover: drums are no cover, the tag is passed to every ray', () => {
  const drum = slab(1.5, 2.5, -1, 1, 0, 2, 'barrel');
  assert.equal(shelteredBy([drum]), false);
  assert.equal(shelteredBy([{ ...drum, tag: 'container' }]), true, 'the same box as part of the world');
  assert.ok(near(coverHeight(stubWorld([slab(-0.4, 0.4, -0.4, 0.4, BLAST_Y + 0.1, 1, 'barrel')])), BLAST_Y + 0.3), 'nor a ceiling');
  const world = stubWorld([WALL]);
  const fromY = coverHeight(world);
  blastSheltered(world, 0, fromY, 0, BODY.x, BODY.z, BODY.radius, BODY.midY, BODY.topY, coverFrom, coverDir);
  assert.equal(world.skipTags.length, 7);
  assert.ok(world.skipTags.every((tag) => tag === 'barrel'));
});

// Everything above has the blast at the origin and the body due east of it, where the z terms and
// the blast's own position drop out of the arithmetic. Below, the same scenes are set down
// elsewhere and the other way round: the answer may depend on nothing but how blast, body and
// cover lie to each other.

/**
 * Where a scene drawn with the blast at the origin and the body to the east ends up: mirrored
 * across the line between the two if `mirror`, turned by `quarter` quarter turns, then moved so
 * that the blast is at (x, z).
 */
function placement(quarter, mirror, x, z) {
  const point = (px, pz) => {
    const qz = mirror ? -pz : pz;
    const [tx, tz] = quarter === 0 ? [px, qz] : quarter === 1 ? [-qz, px] : quarter === 2 ? [-px, -qz] : [qz, -px];
    return [x + tx, z + tz];
  };
  const box = (b) => {
    const [ax, az] = point(b.minX, b.minZ);
    const [bx, bz] = point(b.maxX, b.maxZ);
    return { ...b, minX: Math.min(ax, bx), maxX: Math.max(ax, bx), minZ: Math.min(az, bz), maxZ: Math.max(az, bz) };
  };
  return { x, z, point, box, label: `blast at (${x}, ${z}), ${quarter} quarter turn(s)${mirror ? ', mirrored' : ''}` };
}

/** shelteredBy() for the same boxes and body after `place` has moved them and the blast. */
function shelteredAt(place, boxes, body = BODY) {
  const world = stubWorld(boxes.map(place.box));
  const [tx, tz] = place.point(body.x, body.z);
  const fromY = blastCoverHeight(world, place.x, BLAST_Y, place.z, coverFrom, coverDir);
  return blastSheltered(world, place.x, fromY, place.z, tx, tz, body.radius, body.midY, body.topY, coverFrom, coverDir);
}

test('mathutil: blast cover: the answer does not depend on where the blast is or which way the body lies', () => {
  const boss = CONFIG.zombies.boss;
  const pylon = slab(1.75, 2.25, -0.8, 0.8, 0, 7);
  const gapLeft = slab(1.8, 2.2, -3, -0.3, 0, 2.6);
  const gapRight = slab(1.8, 2.2, 0.3, 3, 0, 2.6);
  const scenes = [
    ['open ground', [], false],
    ['a full wall', [WALL], true],
    ['a wall off to one side', [slab(1.8, 2.2, 5, 11, 0, 2.6)], false],
    ['a wall behind the body', [slab(5.8, 6.2, -3, 3, 0, 2.6)], false],
    ['a low wall near the body', [slab(3.0, 3.4, -3, 3, 0, 0.86)], false],
    ['the same low wall near the blast', [slab(0.3, 0.7, -3, 3, 0, 0.86)], true],
    ['a beam the lines pass under', [slab(1.8, 2.2, -3, 3, 0.8, 2.6)], false],
    ['a post narrower than the body', [slab(1.85, 2.15, -0.15, 0.15, 0, 7)], false],
    ['a wall that ends short of one edge', [slab(1.8, 2.2, -3, 0.2, 0, 2.6)], false],
    ['a pylon wider than the body', [pylon], true],
    ['the same pylon and the boss', [pylon], false, { x: 4, z: 0, radius: boss.radius, midY: boss.height / 2, topY: boss.height }],
    ['a pylon only just wider than the body', [slab(1.75, 2.25, -0.5, 0.5, 0, 7)], true],
    ['a gap narrower than the body', [gapLeft, gapRight], false],
    ['the gap filled in', [gapLeft, gapRight, slab(1.8, 2.2, -0.3, 0.3, 0, 2.6)], true],
    ['a low kerb beside the blast', [slab(0.15, 0.45, -3, 3, 0, 0.25)], false],
    ['a drum', [slab(1.5, 2.5, -1, 1, 0, 2, 'barrel')], false],
    ['a blast inside a collider, behind a wall', [slab(-0.5, 0.5, -0.5, 0.5, 0, 2), WALL], false],
  ];
  let placements = 0;
  for (const [x, z] of [[0, 0], [17.5, -9.25], [-31, 22]]) {
    for (let quarter = 0; quarter < 4; quarter++) {
      for (const mirror of [false, true]) {
        const place = placement(quarter, mirror, x, z);
        placements += 1;
        for (const [name, boxes, want, body] of scenes) {
          assert.equal(shelteredAt(place, boxes, body), want, `${name}, ${place.label}`);
        }
      }
    }
  }
  assert.equal(placements, 24);
});

test('mathutil: blast cover: on a diagonal a wall has to hide both edges of the body', () => {
  // The body 3 m along x and 3 m back along z from the blast, then in the other three quarters.
  // The line down its centre crosses a wall that stands 1.5 m along x at z = -1.5, and the two
  // edge lines cross it 0.57 m to either side of that.
  const body = { ...BODY, x: 3, z: -3 };
  const scenes = [
    ['a wall across all of it', slab(1.3, 1.7, -4, 1, 0, 3), true],
    ['a wall that ends on the centre line, one edge in sight', slab(1.3, 1.7, -1.5, 1, 0, 3), false],
    ['one that begins there, the other edge in sight', slab(1.3, 1.7, -4, -1.5, 0, 3), false],
    ['a wall that ends between centre line and edge', slab(1.3, 1.7, -1.8, 1, 0, 3), false],
    ['a post on the centre line', slab(1.4, 1.6, -1.6, -1.4, 0, 7), false],
    ['a wall behind the body', slab(4.3, 4.7, -6, 0, 0, 3), false],
    ['a wall across the mirrored diagonal', slab(1.3, 1.7, 0.5, 4, 0, 3), false],
  ];
  for (const [x, z] of [[0, 0], [10, 10], [-23.5, 41]]) {
    for (let quarter = 0; quarter < 4; quarter++) {
      const place = placement(quarter, false, x, z);
      for (const [name, wall, want] of scenes) {
        assert.equal(shelteredAt(place, [wall], body), want, `${name}, ${place.label}`);
      }
    }
  }
});

test('mathutil: blast cover: six lines side by side, from beside the blast to the body', () => {
  // A world that is cover everywhere and remembers every line it was asked about.
  const lines = [];
  const world = {
    raycast(origin, dir, maxDist) {
      lines.push({ from: { ...origin }, dir: { ...dir }, reach: maxDist });
      return { dist: 0 };
    },
  };
  const radius = 0.5;
  const fromY = 0.42;
  for (const [x, z, tx, tz] of [[0, 0, 4, 0], [7, -3, 7, -8], [-12, 5, -15, 9], [20, 30, 28, 24], [3, 3, 3.6, 2.7]]) {
    lines.length = 0;
    assert.equal(blastSheltered(world, x, fromY, z, tx, tz, radius, 0.9, 1.8, coverFrom, coverDir), true);
    assert.equal(lines.length, 6);
    // Unit vector across the line from blast to body: the edge lines are one radius to either side.
    const flat = Math.hypot(tx - x, tz - z);
    const ax = (tz - z) / flat;
    const az = -(tx - x) / flat;
    const wanted = [];
    for (const endY of [0.9, 1.8]) for (const side of [-1, 0, 1]) wanted.push({ side, endY });
    for (const line of lines) {
      assert.ok(near(Math.hypot(line.dir.x, line.dir.y, line.dir.z), 1, 1e-12), 'unit direction');
      assert.ok(near(line.from.y, fromY), 'every line starts at the height cover is judged from');
      const side = (line.from.x - x) * ax + (line.from.z - z) * az;
      const endY = line.from.y + line.dir.y * line.reach;
      const at = wanted.findIndex((w) => near(side, w.side * radius, 1e-9) && near(endY, w.endY, 1e-9));
      assert.ok(at >= 0, `a line ${side.toFixed(3)} m beside the blast to a height of ${endY.toFixed(3)} m is not one of the six`);
      wanted.splice(at, 1);
      // It starts squarely beside the blast and ends as far beside the body's axis.
      assert.ok(near(line.from.x, x + ax * side, 1e-9) && near(line.from.z, z + az * side, 1e-9));
      assert.ok(near(line.from.x + line.dir.x * line.reach, tx + ax * side, 1e-9));
      assert.ok(near(line.from.z + line.dir.z * line.reach, tz + az * side, 1e-9));
    }
    assert.equal(wanted.length, 0);
  }
});
