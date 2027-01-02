// How the village of a chapter is drawn: the looks of its solids and the builders of its dressing, beside
// those of the town (src/campaign/dress.js, which lists them with its own and says what `env`, a look
// and a builder are). First of all the threshing ground: cement, long benches, cribs full of maize cobs,
// the machine on its table, the cloth's poles and ropes, the lamps that lead to the storehouse, and the
// storehouse's front.
//
// Everything stands in the arena's materials and in the one of the village's sheet of signs
// (src/campaign/villagesigns.js), so all of it together is as many draw calls as there are materials. Only
// what moves or comes and goes is made elsewhere (src/campaign/filmlook.js), and what glows is an instance
// of the chapter's one glowing mesh, with a name by which filmlook.js lights it and puts it out.
import * as THREE from 'three';
import { TINT } from '../world.js';
import { CLOTH } from './cloth.js';
import { VILLAGE_SIGN } from './villagesigns.js';

const V = VILLAGE_SIGN;
const shade = (hex, f) => new THREE.Color(hex).multiplyScalar(f).getHex();
const LOESS = [0xb39a72, 0xa88f6a, 0xbaa480, 0x9f8c70];      // walls of rammed earth and mud brick
const PLANK = [0x9a7a50, 0x86683f, 0xa88a60, 0x7a6446];
const BAMBOO = 0xb8a562;
const BAMBOO_OLD = 0x93834c;
const WIRE = 0x121416;
const LAMP_WARM = 0xffc070;
/** How far before its pole a bulb of the way hangs. */
export const WAY_ARM = 0.4;

/** How high the tin of the new reel lies on the three-wheeler in either yard, and how far that is beside where one stands to take it. */
export const TIN_UP = 0.94;
export const TIN_ASIDE = 1.2;

/** Where things of the machine are, from the middle of its table's top edge: filmlook.js puts the reels on it. */
export const MACHINE = {
  lens: 1.42,                            // height of the lens
  askew: -0.7,                           // how far the plane of the reels is turned away from the light's way: from behind one sees that they are wheels
  reels: [[0.17, 1.88, -0.2, 0.3], [0.17, 1.33, 0.4, 0.26]],     // x, height, z of each hub, and its size: the full one above, before (2.2 m high, no higher: from the road one sees the cloth over it); the one that fills, behind
};

/** A flat piece of the village's sheet, face up. */
function lay(k, rect, w, d, x, y, z, ry = 0, o = {}) { k.sign('town', rect, w, d, x, y, z, ry, { ...o, rx: -Math.PI / 2 }); }

/** One upright face of repeated picture, `wide` metres of it to a piece: from (x, z) along `ry`, len metres long. */
function face(k, rect, wide, len, high, x, y, z, ry, o = {}) {
  const n = Math.max(1, Math.round(len / wide));
  const step = len / n;
  const c = Math.cos(ry);
  const s = Math.sin(ry);
  for (let i = 0; i < n; i++) {
    const at = -len / 2 + step * (i + 0.5);
    k.sign('town', rect, step, high, x + at * c, y + high / 2, z - at * s, ry, o);
  }
}

/** A string between two points that hangs through a little. */
function rope(k, a, b, sag, thick = 0.012, tint = WIRE) {
  const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2 - sag, (a[2] + b[2]) / 2];
  k.beam('matte', thick, thick, ...a, ...m, tint, { seg: 3 });
  k.beam('matte', thick, thick, ...m, ...b, tint, { seg: 3 });
}

/** A long bench of the village kind: a plank on four legs that stand apart. */
function bench(k, x, z, len, high, tint, ry = 0) {
  const f = k.at(x, z, ry);
  f.box('wood', len, 0.045, 0.24, 0, high - 0.045, 0, tint, { cast: true });
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) f.box('wood', 0.045, high - 0.04, 0.05, sx * (len / 2 - 0.13), 0, sz * 0.1, shade(tint, 0.7), { rx: -sz * 0.16, rz: sx * 0.12 });
    f.box('wood', 0.035, 0.035, 0.2, sx * (len / 2 - 0.15), high * 0.45, 0, shade(tint, 0.6));
  }
}

const SACKS = [0xb8ae92, 0xa89c7e, 0xc4b898];
/** How high one sits on the sacks in the storehouse, in metres (src/campaign/levels/c2-willow.js, `store`). */
export const SEAT = 0.44;

/** A small bulb under a tin shade that hangs from a wire at (x, y, z); `id`: the glow's name. */
function bulb(env, k, x, y, z, id, power = 1) {
  k.cyl('paint', 0.03, 0.15, 0.09, x, y + 0.04, z, 0x2f4a40, { seg: 8, open: true });
  k.cyl('matte', 0.02, 0.02, 0.09, x, y + 0.1, z, 0x1b1c1e, { seg: 5 });
  return env.glow({ id, x, y, z, sx: 0.085, sy: 0.11, sz: 0.085, color: LAMP_WARM, gain: 3.4 * power, halo: true, lit: false });
}

/** A storm lantern without its flame, round (x, y, z). */
function storm(k, x, y, z) {
  k.cyl('paint', 0.075, 0.085, 0.08, x, y - 0.17, z, 0x7a2f22, { seg: 8 });
  k.cyl('paint', 0.03, 0.075, 0.09, x, y + 0.1, z, 0x7a2f22, { seg: 8 });
  for (const sx of [-0.085, 0.085]) k.beam('paint', 0.007, 0.007, x + sx, y - 0.12, z, x + sx * 0.5, y + 0.4, z, 0x2b3034, { seg: 3 });
}

/** Red paper on hoops, on a string and with a tassel, round (x, y, z): a lantern when it does not burn, too. */
function paper(k, x, y, z) {
  for (const up of [-0.17, 0.15]) k.cyl('matte', 0.1, 0.1, 0.03, x, y + up, z, 0xb88a3c, { seg: 6 });
  for (const [up, r] of [[-0.13, 0.15], [-0.06, 0.175], [0.01, 0.175], [0.08, 0.15]]) k.cyl('matte', r, r, 0.042, x, y + up, z, 0xc24a34, { seg: 8 });
  k.cyl('matte', 0.008, 0.008, 0.14, x, y + 0.17, z, WIRE, { seg: 3 });
  k.cyl('matte', 0.012, 0.03, 0.15, x, y - 0.31, z, 0xc99a36, { seg: 5 });
}

/** A pole of bamboo, with its knots. */
function bamboo(k, x, z, high, lean = 0) {
  k.beam('matte', 0.045, 0.032, x, 0, z, x + lean, high, z, BAMBOO, { seg: 6, cast: true });
  for (let y = 0.5; y < high; y += 0.62) k.cyl('matte', 0.047, 0.047, 0.025, x + (lean * y) / high, y, z, BAMBOO_OLD, { seg: 6 });
}

export const VILLAGE_LOOKS = {
  /**
   * A crib of maize cobs, as every threshing ground has them in October: posts and rails, and the cobs
   * thrown in between them, heaped a little over the edge.
   */
  cobs(env, k, s) {
    const [x0, z0, x1, z1] = s.r;
    const w = x1 - x0;
    const d = z1 - z0;
    const cx = (x0 + x1) / 2;
    const cz = (z0 + z1) / 2;
    const inset = 0.07;
    const side = s.h - 0.16;
    const high = 0.26;
    k.box('matte', w - 0.3, side, d - 0.3, cx, 0, cz, 0x2c1c0b);
    for (const [ry, z] of [[0, z1 - inset], [Math.PI, z0 + inset]]) face(k, V.cobs, 2.4, w - inset * 2, side, cx, 0.02, z, ry);
    for (const [ry, x] of [[Math.PI / 2, x1 - inset], [-Math.PI / 2, x0 + inset]]) face(k, V.cobs, 2.4, d - inset * 2, side, x, 0.02, cz, ry, { u: [0, 0.6] });
    // The heap: two slopes that meet over the middle.
    const half = (d - inset * 2) / 2;
    const slope = Math.hypot(half, high);
    const pitch = Math.atan2(high, half);
    const n = Math.max(1, Math.round((w - inset * 2) / 2.4));
    const step = (w - inset * 2) / n;
    for (let i = 0; i < n; i++) {
      const x = x0 + inset + step * (i + 0.5);
      const up = high * (0.8 + env.rand() * 0.4);
      k.sign('town', V.cobs, step, slope, x, side + 0.02 + high / 2, cz + half / 2, 0, { rx: -Math.PI / 2 + pitch, tint: 0xffffff });
      k.sign('town', V.cobs, step, slope, x, side + 0.02 + high / 2, cz - half / 2, Math.PI, { rx: -Math.PI / 2 + pitch, tint: 0xf2ead8 });
      // Some that lie on the heap and on the ground before it.
      for (let c = 0; c < 2; c++) k.rod('matte', 0.032, 0.2, env.rand() < 0.5 ? 'x' : 'z', x + (env.rand() - 0.5) * step, side + up * 0.72, cz + (env.rand() - 0.5) * 0.5, env.rand() < 0.8 ? 0xe2a834 : 0xb0602a, { seg: 5 });
      if (env.rand() < 0.6) k.rod('matte', 0.032, 0.19, 'x', x + env.rand() - 0.5, 0.035, z1 + 0.12 + env.rand() * 0.2, 0xe2a834, { seg: 5, ry: env.rand() * 3 });
    }
    // A board at either end holds the heap in: without it one looks under the slopes from there.
    for (const x of [x0 + 0.05, x1 - 0.05]) k.box('wood', 0.04, high * 1.25, d - 0.08, x, side, cz, shade(PLANK[2], 0.8));
    const posts = Math.max(1, Math.round(w / 2.6));
    for (let i = 0; i <= posts; i++) {
      const x = x0 + 0.05 + ((w - 0.1) * i) / posts;
      for (const z of [z0 + 0.05, z1 - 0.05]) k.box('wood', 0.09, s.h + 0.02 + env.rand() * 0.06, 0.09, x, 0, z, shade(PLANK[i % 4], 0.8), { cast: true });
    }
    for (const y of [0.26, 0.64]) for (const z of [z0 + 0.03, z1 - 0.03]) k.box('wood', w, 0.07, 0.045, cx, y, z, shade(PLANK[1], 0.9));
    for (const y of [0.26, 0.64]) for (const x of [x0 + 0.03, x1 - 0.03]) k.box('wood', 0.045, 0.07, d, x, y, cz, shade(PLANK[0], 0.85));
  },

  /** A row of long benches, each brought by somebody, none of them quite in line. What was left on them is still there. */
  bench(env, k, s) {
    const [x0, z0, x1, z1] = s.r;
    const n = Math.max(1, Math.round((x1 - x0) / 1.62));
    const step = (x1 - x0) / n;
    const cz = (z0 + z1) / 2;
    for (let i = 0; i < n; i++) {
      const x = x0 + step * (i + 0.5);
      const z = cz + (env.rand() - 0.5) * 0.18;
      const tint = env.rand() < 0.16 ? 0x7a3a2c : env.pick(PLANK);
      bench(k, x, z, step - 0.14 - env.rand() * 0.14, s.h, tint, (env.rand() - 0.5) * 0.1);
      const what = env.rand();
      const lx = x + (env.rand() - 0.5) * 0.7;
      if (what < 0.14) k.cyl('paint', 0.045, 0.04, 0.09, lx, s.h, z, 0xd8dcd8, { seg: 8 });                          // an enamel mug
      else if (what < 0.26) k.box('matte', 0.42, 0.1, 0.24, lx, s.h, z, env.pick([0x2c4a6e, 0x6e2c2c, 0x4a5638]), { taper: [0.8, 0.8] });      // a padded coat, folded
      else if (what < 0.34) k.cyl('matte', 0.02, 0.17, 0.1, lx, s.h, z, 0xc2a868, { seg: 10 });                      // a bamboo hat
      else if (what < 0.4) k.box('matte', 0.2, 0.14, 0.16, lx, s.h, z, 0xb89a5a, { taper: [0.6, 0.6] });            // a bag of seeds
    }
  },

  /** The machine's table: a teacher's desk from the school, and what stands under it. */
  projector(env, k, s) {
    const [x0, z0, x1, z1] = s.r;
    const w = x1 - x0;
    const d = z1 - z0;
    const cx = (x0 + x1) / 2;
    const cz = (z0 + z1) / 2;
    k.box('wood', w, 0.05, d, cx, s.h - 0.05, cz, 0xa98656, { cast: true });
    k.box('wood', w - 0.12, 0.16, d - 0.12, cx, s.h - 0.21, cz, 0x86683f);
    for (const x of [x0 + 0.08, x1 - 0.08]) for (const z of [z0 + 0.08, z1 - 0.08]) k.box('wood', 0.075, s.h - 0.05, 0.075, x, 0, z, 0x7a5e38, { cast: true });
    k.box('wood', w - 0.2, 0.05, 0.05, cx, 0.2, z1 - 0.08, 0x7a5e38);
    // The amplifier's case under it, its dial still lit, and the box the reels came in.
    k.box('paint', 0.5, 0.36, 0.34, x0 + 0.42, 0, cz + 0.12, 0x35473f, { cast: true });
    k.sign('town', V.dial, 0.44, 0.3, x0 + 0.42, 0.18, cz + 0.12 + 0.176, 0, { gain: 1.6 });
    k.box('wood', 0.62, 0.32, 0.46, x1 - 0.5, 0, cz + 0.1, 0x6e7a4a, { cast: true });
    for (const x of [x1 - 0.72, x1 - 0.28]) k.box('paint', 0.04, 0.33, 0.47, x, 0, cz + 0.1, 0x8d918c);
  },

  /**
   * What the cloth hangs on: two tall poles and a bar across, the ropes that hold them, the lacing round the
   * cloth's edge, bricks tied to its foot, and a horn on each pole. The cloth itself is the film's.
   */
  sheet(env, k, s) {
    const cx = (s.r[0] + s.r[2]) / 2;
    const cz = (s.r[1] + s.r[3]) / 2;
    const half = CLOTH.w / 2;
    const top = CLOTH.y + CLOTH.h;
    const px = half + 0.34;
    const wood = 0x8d7448;
    for (const side of [-1, 1]) {
      const x = cx + side * px;
      k.beam('matte', 0.1, 0.07, x, 0, cz, x, top + 0.75, cz, wood, { seg: 7, cast: true });
      k.box('matte', 0.5, 0.16, 0.5, x, 0, cz, 0x6c6a62, { taper: [0.7, 0.7] });
      // Ropes to stakes: outward, and back over the lane behind the cloth.
      for (const [dx, dz] of [[2.6, 0.4], [1.1, -2.9]]) {
        rope(k, [x, top + 0.45, cz], [x + side * dx, 0.12, cz + dz], 0.12, 0.014, 0x8a7c5a);
        k.box('wood', 0.06, 0.34, 0.06, x + side * dx, -0.04, cz + dz, 0x6e5636, { rz: side * 0.3 });
      }
      // The horn: a mouth toward the ground, and its wire down the pole.
      const hy = top - 0.55;
      k.box('paint', 0.1, 0.16, 0.24, x + side * 0.12, hy - 0.08, cz + 0.1, 0x4f565c);
      k.beam('paint', 0.05, 0.12, x + side * 0.12, hy, cz + 0.16, x + side * 0.16, hy - 0.03, cz + 0.5, 0x9aa39c, { seg: 10 });
      k.beam('paint', 0.12, 0.3, x + side * 0.16, hy - 0.03, cz + 0.5, x + side * 0.18, hy - 0.05, cz + 0.72, 0xb4bdb6, { seg: 10, cast: true });
      k.cyl('matte', 0.27, 0.27, 0.015, x + side * 0.18, hy - 0.05, cz + 0.715, 0x15181a, { seg: 10, rx: Math.PI / 2 });
      // The lacing at the side, from ring to ring round the pole.
      for (let y = CLOTH.y + 0.25; y < top; y += 0.95) k.beam('matte', 0.012, 0.012, cx + side * (half - 0.05), y, cz + 0.17, x, y + 0.16, cz, 0xb9ab84, { seg: 3 });
    }
    k.beam('matte', 0.06, 0.06, cx - px - 0.3, top + 0.42, cz, cx + px + 0.3, top + 0.42, cz, wood, { seg: 6, cast: true });
    for (let i = 0; i <= 14; i++) {
      const x = cx - half + 0.12 + ((CLOTH.w - 0.24) * i) / 14;
      k.beam('matte', 0.012, 0.012, x, top - 0.06, cz + 0.17, x + 0.12, top + 0.42, cz, 0xb9ab84, { seg: 3 });
      if (i % 2) continue;
      k.beam('matte', 0.01, 0.01, x, CLOTH.y + 0.05, cz + 0.17, x, 0.18, cz + 0.1, 0xb9ab84, { seg: 3 });
      k.box('concrete', 0.24, 0.1, 0.12, x, 0.02, cz + 0.1, 0x8a5a44, { ry: env.rand() * 2 });
    }
  },

  /** A rick of straw: a loaf, thatched over, with a hollow where somebody has pulled at it. */
  straw(env, k, s) {
    const [x0, z0, x1, z1] = s.r;
    const w = x1 - x0;
    const d = z1 - z0;
    const cx = (x0 + x1) / 2;
    const cz = (z0 + z1) / 2;
    const wall = s.h * 0.56;
    k.box('matte', w - 0.3, s.h * 0.85, d - 0.3, cx, 0, cz, 0x6a5228, { taper: [0.66, 0.3] });
    for (const [ry, len, x, z] of [[0, w, cx, z1], [Math.PI, w, cx, z0], [Math.PI / 2, d, x1, cz], [-Math.PI / 2, d, x0, cz]]) {
      const n = Math.max(1, Math.round(len / 1.7));
      for (let i = 0; i < n; i++) {
        const at = -len / 2 + (len / n) * (i + 0.5);
        const px = x + at * Math.cos(ry);
        const pz = z - at * Math.sin(ry);
        k.sign('town', V.straw, len / n + 0.02, wall + 0.1, px - Math.sin(ry) * 0.04, (wall + 0.1) / 2, pz - Math.cos(ry) * 0.04, ry, { rx: -0.05, tint: shade(0xf4ecdc, 0.86 + env.rand() * 0.2) });
      }
    }
    // The thatch: four slopes to a ridge.
    const rise = s.h - wall;
    const deep = d / 2 + 0.15;
    const pitch = Math.atan2(rise, deep);
    const long = Math.hypot(rise, deep);
    for (const [ry, z] of [[0, 1], [Math.PI, -1]]) {
      const n = 3;
      for (let i = 0; i < n; i++) k.sign('town', V.straw, (w + 0.2) / n, long, cx + (i - 1) * ((w + 0.2) / n) * (z > 0 ? 1 : -1), wall + rise / 2, cz + (z * deep) / 2, ry, { rx: -Math.PI / 2 + pitch, tint: 0xd8c8a4 });
    }
    for (const side of [-1, 1]) k.box('matte', 0.14, rise * 0.96, d * 0.9, cx + side * (w / 2 - 0.06), wall, cz, 0xa58a50, { taper: [1, 0.06] });
    // Its two gables are straw as well, each in two halves under the slopes.
    for (const side of [-1, 1]) for (const half of [-1, 1]) k.sign('town', V.straw, deep, rise, cx + side * (w / 2 + 0.03), wall + rise / 2, cz - side * half * deep / 2, side * Math.PI / 2, { top: half < 0 ? [1, 1] : [0, 0], tint: 0xe0d2b2 });
    k.rod('matte', 0.14, w - 0.4, 'x', cx, s.h - 0.06, cz, 0x9a8048, { seg: 6 });
  },

  /** A wall of rammed earth under a cap of tiles. */
  mudWall(env, k, s) {
    const [x0, z0, x1, z1] = s.r;
    const w = x1 - x0;
    const d = z1 - z0;
    const tint = env.pick(LOESS);
    k.box('concrete', w, s.h - 0.08, d, (x0 + x1) / 2, 0, (z0 + z1) / 2, tint, { bottom: shade(tint, 0.55), cast: true });
    const alongX = w >= d;
    k.box('concrete', w + (alongX ? 0.06 : 0.3), 0.2, d + (alongX ? 0.3 : 0.06), (x0 + x1) / 2, s.h - 0.1, (z0 + z1) / 2, 0x4c504e, { taper: alongX ? [1, 0.2] : [0.2, 1], uv: 1.1 });
  },

  /** Ground nobody enters: a farm behind its wall, the roofs of its house over it. No window is lit. */
  farm(env, k, s) {
    const [x0, z0, x1, z1] = s.r;
    const w = x1 - x0;
    const d = z1 - z0;
    VILLAGE_LOOKS.mudWall(env, k, s);
    if (Math.min(w, d) < 7.5) return;
    const n = Math.max(1, Math.min(2, Math.floor(Math.max(w, d) / 13)));
    for (let i = 0; i < n; i++) {
      const alongX = w >= d;
      const span = (alongX ? w : d) / n;
      const bw = alongX ? span - 3 : w - 2.4;
      const bd = alongX ? d - 2.4 : span - 3;
      const cx = alongX ? x0 + span * (i + 0.5) : (x0 + x1) / 2;
      const cz = alongX ? (z0 + z1) / 2 : z0 + span * (i + 0.5);
      const bh = s.h + 0.7 + env.rand() * 0.8;
      const tint = shade(env.pick(LOESS), 0.85);
      k.box('concrete', bw, bh, bd, cx, 0, cz, tint, { cast: true });
      const ridgeX = bw >= bd;
      const rise = 1.5 + env.rand() * 0.4;
      k.box('concrete', bw + 0.8, rise, bd + 0.8, cx, bh, cz, 0x3d413f, { taper: ridgeX ? [1, 0.05] : [0.05, 1], cast: true, uv: 1.2 });
      k.box('concrete', ridgeX ? bw + 0.9 : 0.26, 0.2, ridgeX ? 0.26 : bd + 0.9, cx, bh + rise - 0.1, cz, 0x2e3130);
      k.box('concrete', 0.5, 0.9, 0.5, cx + (ridgeX ? bw * 0.3 : 0), bh + rise - 0.5, cz + (ridgeX ? 0 : bd * 0.3), 0x7a5a48);
    }
  },

  /** The storehouse: brick once whitewashed, a foot of dark plaster, a pier every few metres, eaves of tile. */
  store(env, k, s) {
    const [x0, z0, x1, z1] = s.r;
    const w = x1 - x0;
    const d = z1 - z0;
    const cx = (x0 + x1) / 2;
    const cz = (z0 + z1) / 2;
    if (d > 1.5) { k.box('concrete', w, s.h, d, cx, 0, cz, 0x8f8676, { bottom: 0x57513f, cast: true }); return; }
    k.box('matte', w - 0.02, s.h, d - 0.06, cx, 0, cz, 0x5c574b, { cast: true });
    for (let y = 0.9; y < s.h - 0.1; y += 2.55) face(k, V.brick, 2.55, w, Math.min(2.55, s.h - y), cx, y, z1, 0, { tint: 0xe8e2d2 });
    face(k, V.brick, 2.55, w, 0.92, cx, 0, z1 + 0.04, 0, { tint: 0x8c867a });
    k.box('concrete', w, 0.05, 0.1, cx, 0.9, z1, 0xb0aa98);
    const n = Math.max(1, Math.round(w / 5));
    for (let i = 0; i <= n; i++) {
      const x = Math.min(x1 - 0.25, Math.max(x0 + 0.25, x0 + (w * i) / n));
      k.box('concrete', 0.5, s.h - 0.25, d + 0.36, x, 0, cz, 0xd8ceb6, { bottom: 0x8a8270, cast: true });
      for (const y of [0, (s.h - 0.25) / 2]) k.sign('town', V.brick, 0.5, (s.h - 0.25) / 2, x, y + (s.h - 0.25) / 4, z1 + 0.185, 0, { tint: 0xb8b2a4, u: [0, 0.2] });
    }
    for (let i = 0; i < n; i++) {                          // small windows high up under the eaves, barred
      const x = x0 + (w * (i + 0.5)) / n;
      k.box('concrete', 1.36, 0.12, 0.2, x, s.h - 1.75, z1 + 0.06, 0x77705f);
      k.sign('town', V.windowDark, 1.2, 0.8, x, s.h - 1.2, z1 + 0.03, 0, { tint: 0x9aa3ad, u: [0.05, 0.95] });
      for (const bx of [-0.36, 0, 0.36]) k.box('paint', 0.03, 0.8, 0.03, x + bx, s.h - 1.6, z1 + 0.06, 0x2b3034);
    }
    k.box('concrete', w + 0.2, 0.16, d + 1.0, cx, s.h, cz, 0x4f4a40, { cast: true });
    face(k, V.tiles, 2.2, w, 1.5, cx, s.h + 0.1, z1 + 0.28, 0, { rx: -0.9 });
  },

  /**
   * The set that makes the village's current: a one-cylinder diesel on its skids with a flywheel at each side,
   * the dynamo it drives by a belt, a board with a small lamp (`set`: green, amber, red; the film's).
   */
  diesel(env, k, s) {
    const cx = (s.r[0] + s.r[2]) / 2;
    const cz = (s.r[1] + s.r[3]) / 2;
    const f = k.at(cx, cz, Math.PI / 2);
    const red = 0x9c3024;
    for (const sz of [-0.3, 0.3]) f.box('wood', 1.96, 0.12, 0.14, 0, 0, sz, 0x5e4a30, { cast: true });
    f.box('paint', 0.62, 0.46, 0.46, -0.3, 0.12, 0, red, { bottom: shade(red, 0.5), cast: true });
    f.box('paint', 0.36, 0.34, 0.36, -0.25, 0.58, 0, red, { cast: true });                    // the hopper of its cooling water
    f.box('matte', 0.26, 0.02, 0.26, -0.25, 0.91, 0, 0x18242c);
    f.cyl('paint', 0.035, 0.035, 0.62, -0.03, 0.58, 0.12, 0x5a4a40, { seg: 6 });                  // the exhaust
    for (const sz of [-0.33, 0.33]) f.rod('paint', 0.34, 0.07, 'z', -0.37, 0.46, sz, 0x3a4246, { seg: 16 });
    for (const sz of [-0.375, 0.375]) f.rod('paint', 0.07, 0.05, 'z', -0.37, 0.46, sz, 0xc9a23a, { seg: 8 });
    f.rod('paint', 0.22, 0.5, 'x', 0.58, 0.36, 0, 0x4a6a7a, { seg: 10 });                         // the dynamo
    f.box('paint', 0.3, 0.12, 0.3, 0.58, 0.1, 0, 0x2b3034);
    f.box('matte', 0.86, 0.012, 0.07, 0.1, 0.66, -0.37, 0x1b1c1e, { rz: -0.16 });                 // the belt
    f.box('matte', 0.86, 0.012, 0.07, 0.1, 0.2, -0.37, 0x1b1c1e, { rz: 0.08 });
    // The board stands behind the set, its front to whoever works at it.
    for (const sx of [-0.2, 0.2]) f.box('paint', 0.05, 1.0, 0.05, sx + 0.1, 0.05, 0.62, 0x3f4649);
    f.box('paint', 0.56, 0.42, 0.1, 0.1, 0.96, 0.62, 0x6f767b, { cast: true });
    f.sign('town', V.dial, 0.42, 0.32, 0.1, 1.17, 0.565, Math.PI, { gain: 1.3 });
    // (0.1, 0.62) of this turned frame, a little before the board's top edge.
    env.glow({ id: 'set', x: cx + 0.54, y: 1.46, z: cz - 0.1, sx: 0.09, sy: 0.09, sz: 0.09, color: 0xffffff, gain: 2.4, halo: true });
  },

  /** A heap of maize that nobody has shelled: a cone of cobs in a corner. */
  heap(env, k, s) {
    const [x0, z0, x1, z1] = s.r;
    const [x, z] = [(x0 + x1) / 2, (z0 + z1) / 2];
    const r = Math.min(x1 - x0, z1 - z0) / 2 + 0.12;
    const n = 7;
    const slope = Math.hypot(r, s.h);
    k.cyl('matte', r * 0.1, r * 0.97, s.h * 0.98, x, 0, z, 0xb07a24, { seg: n * 2, cast: true });
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      k.sign('town', V.cobs, 2 * r * Math.tan(Math.PI / n) * 0.62, slope * 0.86, x + Math.sin(a) * r * 0.56, s.h * 0.45, z + Math.cos(a) * r * 0.56, a, { rx: -Math.PI / 2 + Math.atan2(s.h, r), u: [0, 0.6] });
    }
  },

  /** Sacks of grain along a wall: one row lying before the pile, as high as one sits, and the pile behind it to lean on. */
  sacks(env, k, s) {
    const [x0, z0, x1, z1] = s.r;
    const n = Math.max(1, Math.round((x1 - x0) / 0.94));
    const wide = (x1 - x0) / n;
    const back = z0 + (z1 - z0) * 0.44;
    const sack = (x, y, z, w, h, d) => {
      const tint = env.pick(SACKS);
      const o = { taper: [0.9, 0.84], ry: (env.rand() - 0.5) * 0.09, cast: true };
      k.box('matte', w, h * 0.56, d, x, y, z, tint, { ry: o.ry, bottom: shade(tint, 0.55), cast: true });
      k.box('matte', w, h * 0.46, d, x, y + h * 0.56, z, tint, o);
      // The knot of its string at one end.
      if (y > 0.4 || env.rand() < 0.5) k.box('matte', 0.09, h * 0.5, 0.1, x + w * 0.49, y + h * 0.3, z, shade(tint, 0.8), { taper: [1.2, 1.1] });
    };
    for (let i = 0; i < n; i++) {
      const x = x0 + wide * (i + 0.5);
      sack(x + (env.rand() - 0.5) * 0.06, 0, (back + z1) / 2, wide * 0.97, SEAT, z1 - back - 0.02);
      const high = [2, 3, 3, 2][i % 4];
      for (let y = 0; y < high; y++) sack(x + (y % 2) * 0.16 - 0.06, y * 0.33, (z0 + back) / 2, wide * 0.96, 0.34, back - z0);
    }
  },

  /** A bin of planks, full of shelled maize. */
  bin(env, k, s) {
    const [x0, z0, x1, z1] = s.r;
    const [x, z] = [(x0 + x1) / 2, (z0 + z1) / 2];
    k.box('wood', x1 - x0, s.h, z1 - z0, x, 0, z, 0x86683f);
    k.box('matte', x1 - x0 - 0.2, 0.18, z1 - z0 - 0.2, x, s.h - 0.06, z, 0xe2a834, { taper: [0.5, 0.8] });
  },

  /** A cargo three-wheeler against the wall, with a crate on it that the tin of the new reel may lie on (TIN_UP), and sacks in what is left of the corner. */
  cart(env, k, s) {
    const [x0, z0, x1, z1] = s.r;
    const f = k.at((x0 + x1) / 2, z0 + 1.1, s.r[0] < 0 ? -Math.PI / 2 : Math.PI / 2);
    for (const [dx, y, dz] of [[-0.34, 0, 0.5], [0.34, 0, 0.45], [-0.3, 0, 1.15], [0.32, 0, 1.2], [0, 0.36, 0.55], [0.05, 0.36, 1.2]]) if (z0 + 2.2 + dz + 0.3 < z1) k.box('matte', 0.64, 0.4, 0.62, (x0 + x1) / 2 + dx, y, z0 + 2.2 + dz, env.pick(SACKS), { taper: [0.84, 0.8], ry: (env.rand() - 0.5) * 0.3, cast: true });
    const body = s.r[0] < 0 ? 0x2f6a5a : 0x8a3a2a;
    f.box('paint', 1.5, 0.05, 1.0, -0.35, 0.56, 0, 0x3a4144, { cast: true });
    for (const z of [-0.5, 0.5]) f.box('paint', 1.5, 0.3, 0.035, -0.35, 0.6, z, body, { bottom: shade(body, 0.6), cast: true });
    f.box('paint', 0.035, 0.3, 1.0, 0.4, 0.6, 0, body);
    for (const x of [-0.9, -0.2]) f.box('paint', 0.04, 0.3, 1.04, x, 0.6, 0, shade(body, 0.7));
    f.box('paint', 1.7, 0.07, 0.1, 0.1, 0.44, 0, 0x23282b);
    f.box('wood', 0.72, TIN_UP - 0.61, 0.72, 0, 0.61, 0.08, 0xa88a60, { cast: true });
    f.box('matte', 0.5, 0.3, 0.6, -0.78, 0.61, 0.1, 0xb8ae92, { taper: [0.84, 0.8] });
    f.box('matte', 0.3, 0.08, 0.24, 0.66, 0.82, 0, 0x1b1c1e);
    f.beam('paint', 0.025, 0.025, 0.66, 0.44, 0, 0.66, 0.82, 0, 0x23282b, { seg: 5 });
    f.beam('paint', 0.025, 0.025, 1.2, 0.3, 0, 1.0, 1.06, 0, 0x23282b, { seg: 5 });
    f.beam('paint', 0.018, 0.018, 0.98, 1.05, -0.3, 0.98, 1.05, 0.3, 0x8d918c, { seg: 5 });
    f.rod('matte', 0.3, 0.05, 'z', 1.2, 0.3, 0, TINT.rubber, { seg: 12 });
    for (const z of [-0.46, 0.46]) f.rod('matte', 0.3, 0.05, 'z', -0.5, 0.3, z * 1.2, TINT.rubber, { seg: 12 });
  },
};

export const VILLAGE_DRESS = {
  /** Which sheet of signs hangs in this chapter: read by the level world, which paints it. {of: 'village'} */
  signs() {},

  /** The threshing ground's floor: {r}: slabs of cement, 4 m each. The plain ground is cut out from under it (`paving`, mat null). */
  slabs(env, d) {
    const [x0, z0, x1, z1] = d.r;
    const nx = Math.max(1, Math.round((x1 - x0) / 4));
    const nz = Math.max(1, Math.round((z1 - z0) / 4));
    const w = (x1 - x0) / nx;
    const h = (z1 - z0) / nz;
    for (let i = 0; i < nx; i++) {
      for (let j = 0; j < nz; j++) {
        const z = z0 + h * (j + 0.5);
        // Turned and turned over, so that no two neighbours have the same cracks; a shade lighter where it is swept.
        const turn = Math.floor(env.rand() * 2) * Math.PI;
        const light = 0.86 + env.rand() * 0.16;
        lay(env.kitAt(z), V.floor, w, h, x0 + w * (i + 0.5), 0, z, turn, { tint: shade(d.tint || 0xffffff, light), u: env.rand() < 0.5 ? [1, 0] : [0, 1] });
      }
    }
  },

  /** Letters on a wall, a board or a poster: {id, x, y, z, w, h, face, gain?, tint?, board?} on the village's sheet. */
  writing(env, d) {
    const f = env.frame(d.x, d.z, d.face);
    if (!V[d.id]) throw new Error(`level ${env.level.id}: nothing "${d.id}" on the village's walls`);
    if (d.board) f.box('wood', d.w + 0.12, d.h + 0.12, 0.05, 0, d.y - d.h / 2 - 0.06, 0.03, 0x6e5636, { cast: true });
    f.sign('town', V[d.id], d.w, d.h, 0, d.y, d.board ? 0.065 : 0.03, 0, { gain: d.gain, tint: d.tint, rz: d.tilt || 0 });
  },

  /** Stools and small chairs that people brought: {at: [[x, z, kind?], ...]}: 0 a stool, 1 a bamboo chair, 2 a crate stood on end. */
  stools(env, d) {
    for (const [x, z, kind = 0] of d.at) {
      const k = env.kitAt(z);
      const ry = (env.rand() - 0.5) * 0.9;
      const f = k.at(x, z, ry);
      const tint = env.pick(PLANK);
      if (kind === 2) { f.box('wood', 0.34, 0.42, 0.3, 0, 0, 0, tint, { cast: true }); continue; }
      f.box('wood', 0.32, 0.035, 0.3, 0, 0.36, 0, tint, { cast: true });
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) f.box('wood', 0.035, 0.36, 0.035, sx * 0.12, 0, sz * 0.11, shade(tint, 0.7));
      if (kind === 1) {
        for (const sx of [-1, 1]) f.box('matte', 0.03, 0.46, 0.03, sx * 0.13, 0.38, 0.13, BAMBOO_OLD);
        for (const y of [0.54, 0.7]) f.box('matte', 0.3, 0.05, 0.02, 0, y, 0.13, BAMBOO);
      }
    }
  },

  /**
   * The machine on its table: {x, z}: the lamp house with the light in its slits, the body, the lens, the two
   * arms for the reels (which turn, and are the film's), a stack of tins, and
   * a bulb to see one's hands by, on the side away from the way that comes next.
   */
  machine(env, d) {
    const k = env.kitAt(d.z);
    const f = k.at(d.x, d.z, 0);
    const T = 1;                                           // the table's top
    const green = 0x6f8276;
    f.box('paint', 0.62, 0.05, 0.86, 0, T, 0, 0x2b3034);
    f.box('paint', 0.26, 0.46, 0.42, 0, T + 0.05, -0.16, green, { bottom: shade(green, 0.7), cast: true });       // the body, the gate in it
    f.box('paint', 0.34, 0.5, 0.36, -0.02, T + 0.05, 0.26, shade(green, 0.86), { bottom: shade(green, 0.55), cast: true });    // the lamp house, toward whoever works it
    f.box('paint', 0.38, 0.03, 0.4, -0.02, T + 0.55, 0.26, 0x3a4440);
    f.cyl('paint', 0.07, 0.08, 0.2, -0.02, T + 0.58, 0.26, 0x3a4440, { seg: 8, cast: true });                 // its chimney
    f.cyl('paint', 0.11, 0.11, 0.025, -0.02, T + 0.8, 0.26, 0x3a4440, { seg: 8 });
    for (const [lx, lz, ry] of [[-0.02, 0.442, 0], [-0.194, 0.26, -Math.PI / 2], [0.154, 0.26, Math.PI / 2]]) f.sign('town', V.vents, 0.27, 0.27, lx, T + 0.3, lz, ry, { gain: 2.6 });
    // The lens: a barrel with a brass ring.
    f.cyl('paint', 0.075, 0.075, 0.2, 0, MACHINE.lens, -0.36, 0x9aa4a8, { seg: 10, rx: -Math.PI / 2 });
    f.cyl('paint', 0.092, 0.092, 0.05, 0, MACHINE.lens, -0.55, 0xc9a23a, { seg: 10, rx: -Math.PI / 2 });
    // The arms, turned like the reels they carry.
    const arm = k.at(d.x, d.z, MACHINE.askew);
    const [[ux, uy, uz], [vx, vy, vz]] = MACHINE.reels;
    arm.beam('paint', 0.03, 0.022, ux - 0.07, T + 0.45, -0.08, ux - 0.07, uy, uz, 0x4a5650, { seg: 6, cast: true });
    arm.beam('paint', 0.03, 0.022, vx - 0.07, T + 0.12, 0.1, vx - 0.07, vy, vz, 0x4a5650, { seg: 6 });
    // The film on its way: down from the full reel, through the gate, to the one that fills.
    arm.beam('matte', 0.008, 0.008, ux, uy - 0.24, uz + 0.1, ux - 0.06, T + 0.42, -0.16, 0x17120e, { seg: 3 });
    arm.beam('matte', 0.008, 0.008, ux - 0.06, T + 0.14, -0.1, vx, vy - 0.2, vz - 0.12, 0x17120e, { seg: 3 });
    // Beside it: tins, one open; an enamel mug; the splicer; a lamp on a bent arm.
    for (let i = 0; i < 3; i++) f.cyl('paint', 0.2, 0.2, 0.05, -0.62, T + i * 0.052, 0.12, i === 1 ? 0x8d918c : 0xa7b0b2, { seg: 14 });
    k.sign('town', V.lid, 0.4, 0.4, d.x - 0.62, T + 0.16, d.z + 0.12, 0.3, { rx: -Math.PI / 2 });
    f.cyl('paint', 0.045, 0.04, 0.09, 0.44, T, 0.36, 0xd8dcd8, { seg: 8 });
    f.box('paint', 0.22, 0.05, 0.12, 0.56, T, 0.02, 0x8d918c);
    f.beam('paint', 0.014, 0.014, 0.8, T, 0.3, 0.8, T + 0.62, 0.24, 0x2b3034, { seg: 5 });
    f.beam('paint', 0.014, 0.014, 0.8, T + 0.62, 0.24, 0.62, T + 0.74, 0.16, 0x2b3034, { seg: 5 });
    bulb(env, k, d.x + 0.6, T + 0.62, d.z + 0.15, 'desk', 0.8);
    env.pin('desk', { x: d.x + 0.5, y: T + 0.72, z: d.z + 0.3, color: LAMP_WARM, reach: 6, power: 9, within: 26 });
  },

  /** The cable on the ground: {at: [[x, z], ...]}. */
  cable(env, d) {
    for (let i = 1; i < d.at.length; i++) {
      const [ax, az] = d.at[i - 1];
      const [bx, bz] = d.at[i];
      env.kitAt((az + bz) / 2).beam('matte', 0.02, 0.02, ax, 0.02, az, bx, 0.02, bz, WIRE, { seg: 3 });
    }
  },

  /**
   * The lamps from the machine to the storehouse: {from: [x, z], at: [[x, z], ...], path: [[x, z], ...]}: at each
   * place a bamboo pole with a paper lantern; where the way is long, poles that only carry the wire, which goes
   * along `path` from the machine on, with a bare bulb at each of them and one halfway to the first lantern. None is
   * higher than 2.2 m, so that they are under the picture for whoever stands before it. The lanterns are `way0`,
   * `way1`..., and the bulbs before each have its name: which of them burn is the film's, and those that do lead to it.
   */
  lampWay(env, d) {
    const high = 2.15;
    const lamp = new Set(d.at.map(String));
    d.at.forEach(([x, z], i) => {
      const k = env.kitAt(z);
      bamboo(k, x, z, high, 0.03);
      k.beam('matte', 0.018, 0.014, x + 0.03, high - 0.12, z, x + 0.03, high - 0.02, z - WAY_ARM, BAMBOO, { seg: 5 });
      const [lx, ly, lz] = [x + 0.03, high - 0.33, z - WAY_ARM];
      paper(k, lx, ly, lz);
      env.glow({ id: `way${i}`, x: lx, y: ly, z: lz, sx: 0.22, sy: 0.3, sz: 0.22, ry: 0.6, color: LAMP_WARM, out: 0x5a2c22, gain: 2.6, halo: true, lit: false });
    });
    const y = (p) => (p === d.path[0] ? 1.1 : high - 0.05);
    const bare = (x, up, z, i) => env.glow({ id: `way${i}`, x, y: up - 0.09, z, sx: 0.07, sy: 0.1, sz: 0.07, color: LAMP_WARM, gain: 3.4, halo: true, lit: false });
    let next = 0;
    d.path.forEach((p, i) => {
      if (!i) return;
      const a = d.path[i - 1];
      if (i === 1) bare((a[0] + p[0]) / 2, (y(a) + y(p)) / 2, (a[1] + p[1]) / 2, 0);
      if (lamp.has(String(p))) next += 1;
      else {
        bamboo(env.kitAt(p[1]), p[0], p[1], high, i % 2 ? -0.03 : 0.03);
        if (next < d.at.length) bare(p[0], high, p[1], next);
      }
      rope(env.kitAt((a[1] + p[1]) / 2), [a[0], y(a), a[1]], [p[0], y(p), p[1]], 0.08 + Math.abs(a[0] - p[0]) * 0.012);
    });
  },

  /**
   * The lanterns somebody hung in the maize for whoever came over the fields to see the film: {at: [[x, z], ...]}:
   * at each place a bamboo pole at the edge of the maize, high enough to be seen over it, with the paper lantern of
   * the way to the storehouse on an arm toward the south. A candle burns in it, whatever becomes of the current.
   */
  fieldLamps(env, d) {
    const high = 3.35;
    d.at.forEach(([x, z], i) => {
      const k = env.kitAt(z);
      bamboo(k, x, z, high, 0.05);
      const [lx, ly, lz] = [x + 0.05, high - 0.33, z + WAY_ARM];
      k.beam('matte', 0.018, 0.014, lx, high - 0.12, z, lx, high - 0.02, lz, BAMBOO, { seg: 5 });
      paper(k, lx, ly, lz);
      env.glow({ id: `field${i}`, x: lx, y: ly, z: lz, sx: 0.22, sy: 0.3, sz: 0.22, ry: 0.6, color: LAMP_WARM, out: 0x5a2c22, gain: 2.6, halo: true });
      env.pin(`field${i}`, { x: lx, y: ly - 0.5, z: lz + 0.5, color: LAMP_WARM, reach: 12, power: 26, level: 1, within: 26 });
    });
  },

  /**
   * The two lights that are the cloth's: {x, z, half}: far behind it and well apart, so that they fall off as the
   * light of a wide thing does, edge whoever stands before it at both sides, and do not touch the front of the
   * storehouse, which looks the other way.
   */
  clothLight(env, d) {
    for (const side of [-1, 1]) env.pin(side < 0 ? 'clothW' : 'clothE', { x: d.x + side * d.half, y: 14, z: d.z, color: 0xf2efe2, reach: 110, power: 1, within: 85 });
  },

  /** One light that goes where the next thing to reach is: to a lamp of the way, to the storehouse's door. {} */
  guideLight(env) { env.pin('guide', { x: 0, y: 2.4, z: 0, color: LAMP_WARM, reach: 13, power: 30, within: 40 }); },

  /**
   * What belongs to the storehouse's door: {door, z, top}: the lintel and the wall over the opening, the box the
   * shutter rolls into, a step worn hollow, and the line of light under it (`sill`, dark until the end).
   */
  storeDoor(env, d) {
    const door = env.level.doors[d.door];
    const [x0, z0, x1, z1] = door.r;
    const cx = (x0 + x1) / 2;
    const w = x1 - x0;
    const front = d.z;
    const k = env.kitAt(front);
    k.box('concrete', w, d.top - door.h, 0.94, cx, door.h, front - 0.5, 0xc8bfa8, { cast: true });
    face(k, V.brick, 2.55, w, d.top - door.h - 0.3, cx, door.h + 0.3, front + 0.005, 0, { tint: 0xe8e2d2 });
    k.box('concrete', w + 0.7, 0.32, 0.4, cx, door.h, front + 0.02, 0xd8ceb6, { cast: true });
    for (const sx of [-1, 1]) {
      k.box('concrete', 0.34, door.h, 0.4, cx + sx * (w / 2 + 0.17), 0, front + 0.02, 0xd8ceb6, { bottom: 0x8a8270, cast: true });
      k.box('paint', 0.08, door.h, 0.12, cx + sx * (w / 2 - 0.04), 0, z1 + 0.05, 0x4f565c);
    }
    k.box('concrete', w + 0.3, 0.05, 0.9, cx, 0, front + 0.25, 0x8a8474);
    env.glow({ id: 'sill', x: cx, y: 0.075, z: z1 + 0.04, sx: w - 0.24, sy: 0.05, sz: 0.03, color: 0xffb860, gain: 2.6, lit: false });
    if (!door.chain) return;
    const c = env.frame(door.chain.x, door.chain.z, 'n');
    c.box('paint', 0.16, 0.16, 0.1, 0, door.h + 0.02, 0.05, 0x3f4649);
    for (const sx of [-0.05, 0.05]) c.beam('paint', 0.012, 0.012, sx, door.h + 0.06, 0.08, sx, 0.95, 0.08, TINT.chrome, { seg: 4 });
  },

  /**
   * The storehouse from inside: {r}: its rectangle: a roof on beams, and a bulb before the middle (`room`), which is what
   * lies under the door. {scales: [x, z, face]}: what the grain is weighed on, against a wall.
   * {oil: [x, y, z]}: an oil lamp on a wire from a beam, before those who sit on the sacks. Nobody has lit it: its flame is the glow
   * `oil` and its light the pin `oil`, and both are out until somebody says otherwise (`setGlow`, and the pin's `lit` and `level`).
   */
  storeRoom(env, d) {
    const [x0, z0, x1, z1] = d.r;
    const [x, z] = [(x0 + x1) / 2 - 1, (z0 + z1) / 2 + 2];
    const k = env.kitAt(z0);
    k.box('concrete', x1 - x0, 0.2, z1 - z0, (x0 + x1) / 2, 5.2, (z0 + z1) / 2, 0x4a4438);
    for (let at = x0 + 2; at < x1; at += 3.6) k.box('wood', 0.2, 0.26, z1 - z0, at, 4.94, (z0 + z1) / 2, 0x6e5636);
    k.beam('matte', 0.008, 0.008, x, 5.2, z, x, 3.5, z, WIRE, { seg: 3 });
    bulb(env, k, x, 3.35, z, 'room', 1.4);
    if (d.scales) {
      const [sx, sz, face] = d.scales;
      const f = env.frame(sx, sz, face);
      const iron = 0x3a5a4c;
      f.box('paint', 0.56, 0.15, 0.74, 0, 0, 0.44, iron, { bottom: shade(iron, 0.5), cast: true });
      f.box('wood', 0.52, 0.025, 0.62, 0, 0.15, 0.48, 0x86683f);
      f.box('paint', 0.14, 1.0, 0.09, 0, 0.12, 0.1, iron, { cast: true });
      f.box('paint', 0.62, 0.1, 0.05, 0.04, 1.12, 0.1, iron);
      f.box('paint', 0.54, 0.022, 0.03, 0.06, 1.16, 0.135, 0xc9b26a);       // the beam with its marks, and the weight that slides on it
      f.box('paint', 0.05, 0.07, 0.05, 0.12, 1.135, 0.14, 0x9aa19c);
      for (const [lx, r] of [[0.3, 0.05], [0.3, 0.065]]) f.cyl('paint', r, r, 0.03, lx, r === 0.05 ? 0.9 : 0.86, 0.1, 0x2b3034, { seg: 9 });
      f.beam('paint', 0.007, 0.007, 0.3, 1.12, 0.1, 0.3, 0.9, 0.1, 0x2b3034, { seg: 3 });
    }
    if (d.oil) {
      const [ox, oy, oz] = d.oil;
      k.beam('matte', 0.007, 0.007, ox, 5.0, oz, ox, oy + 0.42, oz, WIRE, { seg: 3 });
      storm(k, ox, oy, oz);
      env.glow({ id: 'oil', x: ox, y: oy, z: oz, sx: 0.08, sy: 0.17, sz: 0.08, color: 0xffa040, gain: 2.6, halo: true, lit: false });
      env.pin('oil', { x: ox, y: oy + 0.05, z: oz, color: 0xffa850, reach: 15, power: 24, level: 0, lit: false, within: 30 });
    }
  },

  /** A storm lantern on a hook in a wall: {x, z, y, face, id}: it burns by itself, whatever becomes of the current. */
  lantern(env, d) {
    const f = env.frame(d.x, d.z, d.face);
    const [x, z] = f.world(0, 0.28);
    f.beam('paint', 0.012, 0.012, 0, d.y + 0.42, 0, 0, d.y + 0.42, 0.28, 0x2b3034, { seg: 4 });
    storm(f, 0, d.y, 0.28);
    env.glow({ id: d.id, x, y: d.y, z, sx: 0.08, sy: 0.17, sz: 0.08, color: 0xffa040, gain: 2.6, halo: true });
    env.pin(d.id, { x: x, y: d.y + 0.05, z, color: 0xffa850, reach: 10, power: 9, level: 1, within: 20 });
  },

  /** Strings of maize and chilli under an eave: {x, z, y, face, n}. */
  strings(env, d) {
    const f = env.frame(d.x, d.z, d.face);
    for (let i = 0; i < d.n; i++) f.sign('town', V.strings, 1.15, 1.15 + env.rand() * 0.2, (i - (d.n - 1) / 2) * 1.2, d.y, 0.12, 0, {});
    f.box('wood', d.n * 1.2, 0.05, 0.05, 0, d.y + 0.6, 0.1, 0x6e5636);
  },

  /**
   * Tools of the threshing ground against a wall: {x, z, face, what: ['shovel' | 'fork' | 'broom' | 'sieve' | 'mat' | 'basket' | 'roller' | 'sacks']}:
   * side by side, in the order they are named.
   */
  tools(env, d) {
    const f = env.frame(d.x, d.z, d.face);
    const wood = 0x9a7f52;
    d.what.forEach((what, i) => {
      const lx = (i - (d.what.length - 1) / 2) * (d.apart || 0.75);
      const lean = 0.28;
      if (what === 'shovel' || what === 'fork' || what === 'broom') {
        f.beam('wood', 0.018, 0.018, lx, 0, lean + 0.12, lx, 1.72, 0.05, wood, { seg: 5, cast: true });
        if (what === 'shovel') f.box('wood', 0.3, 0.4, 0.02, lx, 0.02, lean + 0.12, 0xb09058, { rx: -0.16 });
        else if (what === 'fork') for (const sx of [-0.12, 0, 0.12]) f.beam('wood', 0.012, 0.008, lx, 1.5, 0.1, lx + sx, 2.0, 0.04, wood, { seg: 4 });
        else f.box('matte', 0.5, 0.42, 0.09, lx, 0, lean + 0.1, 0xb59a5c, { taper: [0.24, 0.6], rx: -0.14 });
      } else if (what === 'sieve') f.cyl('matte', 0.42, 0.42, 0.09, lx, 0.44, 0.2, 0xb59a5c, { seg: 14, rx: Math.PI / 2 - 0.22 });
      else if (what === 'mat') { f.rod('matte', 0.13, 1.5, 'x', lx, 0.13, 0.3, 0xa58a50, { seg: 8 }); f.sign('town', V.mat, 1.3, 1.5, lx + 0.1, 0.78, 0.13, 0, { rx: -0.1 }); } else if (what === 'basket') {
        f.cyl('matte', 0.34, 0.24, 0.36, lx, 0, 0.45, 0x9a8450, { seg: 9, cast: true });
        f.cyl('matte', 0.31, 0.31, 0.04, lx, 0.33, 0.45, 0xe2a834, { seg: 9 });
      } else if (what === 'roller') {
        f.rod('concrete', 0.3, 0.95, 'x', lx, 0.3, 0.55, 0xa8a496, { seg: 10 });
        for (const sx of [-0.56, 0.56]) f.box('wood', 0.07, 0.09, 0.9, lx + sx, 0.26, 0.8, 0x7a6446);
      } else if (what === 'sacks') {
        for (const [sx, sy, sz] of [[-0.36, 0, 0.4], [0.36, 0, 0.42], [0, 0.34, 0.38]]) f.box('matte', 0.66, 0.36, 0.44, lx + sx, sy, sz, env.rand() < 0.5 ? 0xb8ae92 : 0xa89c7e, { taper: [0.86, 0.74], cast: true });
      }
    });
  },
};
