// How the country between Route 13 and Willow Bend is drawn: the looks of its solids and the builders of its
// dressing, beside those of the town (src/campaign/dress.js, which lists them with its own and says what `env`,
// a look and a builder are) and of the village (src/campaign/village.js). First of all what is not in a town:
// maize that stands, a man and a half high, in rows one walks between.
//
// A row is cards. Each is a picture of three plants on nothing (src/campaign/fieldpaint.js), 1.33 m wide; they
// stand along the row's edge turned to and fro like a folding screen, so that who looks along the edge
// sees plants one behind the other and who looks at it sees leaves before leaves; and an arm's length behind
// them hangs one dark sheet of stalks: one looks into the row, and not through it. All of it, the reeds of the
// ponds too, is one piece of geometry to a sector in the one material of the village's sheet.
//
// The leaves are lit as if they looked up: a row is no wall, and neither of its sides is dark because the moon
// is behind it. What makes one side brighter is the light over the threshing ground (src/campaign/levelworld.js).
import * as THREE from 'three';
import { ATLAS_SIZE, TINT, TUBE_WHITE } from '../world.js';
import { ARCH, LIT, SHED_PINS } from './shedlook.js';
import { VILLAGE_SIGN } from './villagesigns.js';

const V = VILLAGE_SIGN;
const shade = (hex, f) => new THREE.Color(hex).multiplyScalar(f).getHex();

const POLE = 0x7a6c56;
const WIRE = 0x121416;
const PLANK = [0x9a7a50, 0x86683f, 0xa88a60, 0x7a6446];
const BRICKS = [0x8a6a56, 0x7f6350, 0x94745e];

function file(k, mat, geometry) {
  if (!k.buckets.has(mat)) k.buckets.set(mat, []);
  k.buckets.get(mat).push(geometry);
}

/**
 * One piece with four corners: the upper left and right as one sees them, then the lower right and left. look: {mat, tint, tile}: its picture lies
 * in world metres, `tile` of them to a picture; or `rect` of the village's sheet, with `u` [from, to] of its width.
 */
export function slope(k, look, at) {
  const geom = new THREE.PlaneGeometry(1, 1);
  const { position, uv } = geom.attributes;
  const tone = new Float32Array(12);
  const c = new THREE.Color(look.tint === undefined ? 0xffffff : look.tint);
  [0, 1, 3, 2].forEach((from, i) => {
    const [x, y, z] = at[from];
    position.setXYZ(i, x, y, z);
    if (look.rect) {
      const [rx, ry, rw, rh] = look.rect;
      const [u0, u1] = look.u || [0, 1];
      uv.setXY(i, (rx + 1.5 + (rw - 3) * (i % 2 ? u1 : u0)) / ATLAS_SIZE, 1 - (i < 2 ? ry + 1.5 : ry + rh - 1.5) / ATLAS_SIZE);
    } else uv.setXY(i, (x + y) / (look.tile || 2), (z - y) / (look.tile || 2));
    c.toArray(tone, i * 3);
  });
  geom.setAttribute('color', new THREE.BufferAttribute(tone, 3));
  geom.computeVertexNormals();
  file(k, look.mat, geom);
}

/** A stand of plants: how far apart the cards of its edge are, how far in they stand and the dark sheet hangs, and the light they give back. */
const STANDS = {
  crop: { cards: ['maize', 'maize2'], wide: 1.36, high: 2.72, apart: 1.12, inset: 0.34, deep: 1.0, dark: 2.45, tint: 0xffffff, inside: 0xffffff },
  reed: { cards: ['reeds'], wide: 1.36, high: 2.72, apart: 0.86, inset: 0.3, deep: 0.62, dark: 1.62, tint: 0xd2c6a8, inside: 0xc8c8b4 },
};

/** What stands before the straight edge of a dark sheet: m from the edge to the middle of the nearest of them; each [how deep in the stand, as a share of where the sheet hangs; m on from there]; their light. */
const EDGE = { over: 0.16, at: [[0.94, 0], [0.72, 0.42]], light: 0.8 };

/**
 * Upright cards in one geometry. Each: {x, y, z, w, h, ry, rect, tint, flip?, lean?}: its foot's middle, the way it looks
 * (as `sign`), its picture; lean: how far its top is out over its foot, in metres.
 */
function cards(k, list, up = 0.86) {
  if (!list.length) return;
  const n = list.length;
  const at = new Float32Array(n * 12);
  const looks = new Float32Array(n * 12);
  const uv = new Float32Array(n * 8);
  const tone = new Float32Array(n * 12);
  const index = new Uint16Array(n * 6);
  const c = new THREE.Color();
  list.forEach((q, i) => {
    const [cs, sn] = [Math.cos(q.ry), Math.sin(q.ry)];
    const [rx, ry, rw, rh] = q.rect;
    c.set(q.tint === undefined ? 0xffffff : q.tint);
    for (let v = 0; v < 4; v++) {                       // left and right above, left and right below
      const side = v % 2 ? 0.5 : -0.5;
      const top = v < 2 ? 1 : 0;
      const o = i * 12 + v * 3;
      const lean = top * (q.lean || 0);
      at[o] = q.x + side * q.w * cs + sn * lean;
      at[o + 1] = q.y + top * q.h;
      at[o + 2] = q.z - side * q.w * sn + cs * lean;
      looks[o] = sn * (1 - up); looks[o + 1] = up; looks[o + 2] = cs * (1 - up);
      const u = (side > 0) !== !!q.flip ? rx + rw - 1.5 : rx + 1.5;
      uv[i * 8 + v * 2] = u / ATLAS_SIZE;
      uv[i * 8 + v * 2 + 1] = 1 - (top ? ry + 1.5 : ry + rh - 1.5) / ATLAS_SIZE;
      tone[o] = c.r; tone[o + 1] = c.g; tone[o + 2] = c.b;
    }
    index.set([0, 2, 1, 2, 3, 1].map((v) => v + i * 4), i * 6);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(at, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(looks, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.BufferAttribute(tone, 3));
  g.setIndex(new THREE.BufferAttribute(index, 1));
  file(k, 'town', g);
}

/**
 * The edge of a stand of plants, from (ax, az) to (bx, bz), who looks at it stands to the left of that way. free: which of
 * its two ends is a corner of the stand: there the dark sheet stops behind the plants of the other side.
 */
function edge(env, k, what, ax, az, bx, bz, high = 1, wet = 0, free = [false, false]) {
  const S = STANDS[what];
  const len = Math.hypot(bx - ax, bz - az);
  const [ux, uz] = [(bx - ax) / len, (bz - az) / len];
  const [ox, oz] = [uz, -ux];                             // out of the stand
  const ry = Math.atan2(ox, oz);
  const list = [];
  const [from, to] = free.map((is) => (is ? Math.min(S.inset + 0.24, len * 0.4) : 0));
  const dark = len - from - to;
  const sheets = Math.max(1, Math.round(dark / 2.1));
  for (let i = 0; i < sheets; i++) {
    const s = from + (dark / sheets) * (i + 0.5);
    list.push({ x: ax + ux * s - ox * S.deep, y: -0.02 - wet, z: az + uz * s - oz * S.deep, w: dark / sheets + 0.02, h: S.dark * high + wet, ry, rect: V.inside, tint: S.inside, flip: i % 2 > 0 });
  }
  // Where it ends it is a board with a straight edge, and whoever walks close by the corner sees past the plants to it: leaves
  // stand before that edge and reach over it.
  free.forEach((is, i) => {
    if (!is || dark <= 0) return;
    const s = i ? len - to - EDGE.over : from + EDGE.over;
    const wide = Math.min(S.wide, 2 * ((i ? to : from) + EDGE.over - 0.02));          // and not out of the stand
    for (const [deep, along] of EDGE.at) {
      if (along > dark / 2) continue;
      const t = s + (i ? -along : along);
      list.push({ x: ax + ux * t - ox * deep * S.deep, y: -0.04 - wet, z: az + uz * t - oz * deep * S.deep, w: wide, h: S.high * high * 0.96 + wet * 0.5, ry: ry + (i ? 0.5 : -0.5) * along, rect: V[S.cards[i % S.cards.length]], flip: i > 0, tint: shade(S.tint, EDGE.light) });
    }
  });
  const n = Math.max(1, Math.round(len / S.apart));
  let way = env.rand() < 0.5 ? 1 : -1;
  for (let i = 0; i < n; i++) {
    const s = Math.min(len - 0.2, Math.max(0.2, (len / n) * (i + 0.5) + (env.rand() - 0.5) * 0.3));
    const inset = S.inset + env.rand() * 0.2;
    // Patches of a field stand a little higher and greener than others.
    const [x, z] = [ax + ux * s - ox * inset, az + uz * s - oz * inset];
    const patch = Math.sin(x * 0.19 + z * 0.13) * Math.sin(z * 0.23 - x * 0.07);
    const tall = high * (0.95 + patch * 0.05 + (env.rand() - 0.5) * 0.1);
    const light = 0.84 + env.rand() * 0.26;
    way = env.rand() < 0.8 ? -way : way;
    list.push({
      x, y: -0.04 - wet, z, w: S.wide, h: S.high * tall + wet * 0.5, ry: ry + way * (0.26 + env.rand() * 0.36), rect: V[env.pick(S.cards)], flip: env.rand() < 0.5,
      tint: new THREE.Color(S.tint).multiply(new THREE.Color(light * (1 - patch * 0.07), light, light * (0.92 - patch * 0.08))).getHex(), lean: (env.rand() - 0.35) * 0.16,
    });
  }
  cards(k, list);
}

/** All the sides of a stand that somebody may see: not those at the edge of the map, nor one that another stand of the kind joins on to. */
function stand(what) {
  return (env, k, s) => {
    const [x0, z0, x1, z1] = s.r;
    const B = env.level.bounds;
    const joined = (x, z) => x <= B.minX || x >= B.maxX || z <= B.minZ || z >= B.maxZ
      || env.level.solids.some((q) => q !== s && q.look === s.look && x > q.r[0] && x < q.r[2] && z > q.r[1] && z < q.r[3]);
    const [cx, cz] = [(x0 + x1) / 2, (z0 + z1) / 2];
    const high = s.h / (what === 'crop' ? 2.4 : 2.1);
    const wet = what === 'reed' ? 0.7 : 0;               // reeds stand in the water, not beside it
    const [n, e, so, w] = [joined(cx, z0 - 0.1), joined(x1 + 0.1, cz), joined(cx, z1 + 0.1), joined(x0 - 0.1, cz)].map((is) => !is);
    if (so) edge(env, k, what, x1, z1, x0, z1, high, wet, [e, w]);
    if (n) edge(env, k, what, x0, z0, x1, z0, high, wet, [w, e]);
    if (e) edge(env, k, what, x1, z0, x1, z1, high, wet, [n, so]);
    if (w) edge(env, k, what, x0, z1, x0, z0, high, wet, [so, n]);
  };
}

/** The picture of a poplar: `h` high, seen from the way `ry` looks; `all`: from every side. */
function poplar(env, k, x, z, h, ry, all) {
  const from = h * 0.2;
  k.beam('matte', 0.17, 0.05, x, 0, z, x + (env.rand() - 0.5) * 0.3, h * 0.86, z, 0x6f695a, { seg: 5, cast: true });
  if (all) k.cyl('matte', 0.176, 0.185, 1.15, x, 0, z, 0xc6c4b6, { seg: 7 });               // whitewashed against what climbs up in winter
  const list = [];
  const n = 3;
  const step = (h - from) / (n - 0.5);
  for (let i = 0; i < n; i++) {
    const w = h * (0.3 - i * 0.045) * (0.9 + env.rand() * 0.2);
    const base = { x, y: from + step * (i - 0.12), z, w, h: step * 1.35, rect: V.poplar, tint: shade(0xf0ead8, 0.74 + env.rand() * 0.2) };
    const turn = ry + (env.rand() - 0.5) * 0.6;
    for (const t of all ? [0, Math.PI / 2, Math.PI, -Math.PI / 2] : [0]) list.push({ ...base, ry: turn + t, flip: env.rand() < 0.5 });
  }
  cards(k, list, 0.6);
}

/** A string or a cable between two points, that hangs through. */
function wire(k, a, b, sag, thick = 0.014) {
  const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2 - sag, (a[2] + b[2]) / 2];
  k.beam('matte', thick, thick, ...a, ...m, WIRE, { seg: 3 });
  k.beam('matte', thick, thick, ...m, ...b, WIRE, { seg: 3 });
}

/** A roof of corrugated tin over the rectangle r: dark from above, its waves seen from below. `n`: how many sheets of it lie side by side. */
function tin(k, r, y, n) {
  const [x0, z0, x1, z1] = r;
  k.box('concrete', x1 - x0, 0.09, z1 - z0, (x0 + x1) / 2, y + 0.01, (z0 + z1) / 2, 0x4a5050, { cast: true });
  for (let i = 0; i < n; i++) {
    const [a, b] = [x0 + ((x1 - x0) * i) / n, x0 + ((x1 - x0) * (i + 1)) / n];
    const look = { mat: 'town', rect: V.shutterOld, tint: i % 3 === 1 ? 0x8c8278 : 0x7a8080 };
    slope(k, look, [[a, y, z1], [b, y, z1], [b, y, z0], [a, y, z0]]);
  }
}

/** The film of a dark tunnel: over its hoops, and across either end. */
function film(k, { cx, wide, z0, z1, hoops, point, tone }) {
  const bays = hoops.length - 1;
  const n = ARCH.length - 1;
  const at = [];
  const uv = [];
  const [fx, fy, fw, fh] = V.film;
  for (let i = 0; i < bays; i++) {
    for (const side of [-1, 1]) {
      for (let j = 0; j < n; j++) {
        const [a, b] = side > 0 ? [hoops[i], hoops[i + 1]] : [hoops[i + 1], hoops[i]];
        const corner = (hoop, m, u) => { at.push(...point(ARCH[m], hoop, side)); uv.push((fx + 1.5 + (fw - 3) * u) / ATLAS_SIZE, 1 - (fy + fh - 1.5 - ((fh - 3) * m) / n) / ATLAS_SIZE); };
        const [u0, u1] = [(i % 2) / 2, (i % 2) / 2 + 0.5];
        for (const [hoop, m, u] of [[a, j, u0], [b, j, u1], [b, j + 1, u1], [a, j, u0], [b, j + 1, u1], [a, j + 1, u0]]) corner(hoop, m, u);
      }
    }
  }
  const count = at.length / 3;
  const skin = new THREE.BufferGeometry();
  skin.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  // Round, not in edges: every corner looks out from the tunnel's axis.
  const looks = new Float32Array(count * 3);
  const tones = new Float32Array(count * 3);
  const c = new THREE.Color(shade(0xd2dad6, tone));
  for (let i = 0; i < count; i++) {
    const v = new THREE.Vector3((at[i * 3] - cx) * 0.8, at[i * 3 + 1] * 0.9 + 0.3, 0).normalize();
    v.toArray(looks, i * 3);
    c.toArray(tones, i * 3);
  }
  skin.setAttribute('normal', new THREE.BufferAttribute(looks, 3));
  skin.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  skin.setAttribute('color', new THREE.BufferAttribute(tones, 3));
  skin.setIndex(new THREE.BufferAttribute(Uint16Array.from({ length: count }, (_, i) => i), 1));
  file(k, 'town', skin);
  for (const [end, z] of [[1, z1], [-1, z0]]) {
    // The wall: film in strips from side to side under the hoop, and before the middle of it the slats and the door.
    const row = [...ARCH.map(([x, y]) => [-x, y]), ...ARCH.slice(0, -1).reverse()].map(([x, y]) => [cx + x * wide * end, y - 0.02]);
    const mid = [cx, 0.9];
    for (let j = 0; j + 1 < row.length; j++) {
      const [l, r] = [row[j], row[j + 1]];
      slope(k, { mat: 'town', rect: V.film, u: [0.08, 0.4], tint: 0x8d9794 }, [[l[0], l[1], z], [r[0], r[1], z], [mid[0], mid[1], z], [mid[0], mid[1] - 0.001, z]]);
    }
    slope(k, { mat: 'town', rect: V.film, u: [0.1, 0.42], tint: 0x8d9794 }, [[mid[0], mid[1], z], [mid[0], mid[1] - 0.001, z], [row[row.length - 1][0], 0, z], [row[0][0], 0, z]]);
    k.sign('town', V.shedEnd, 3.1, 2.62, cx, 1.31, z + end * 0.03, end > 0 ? 0 : Math.PI, { tint: 0xe6e2d6 });
    k.beam('matte', 0.05, 0.05, cx - 3.4 * wide, 2.06, z + end * 0.04, cx + 3.4 * wide, 2.06, z + end * 0.04, 0x8a7a4c, { seg: 4 });
  }
}

/**
 * A tunnel of plastic film over bent bamboo, a little lower between one hoop and the next: mud thrown against its foot,
 * straw mats rolled up along its crown for the frost, at either end a wall of film with a door of slats. lit: without its film.
 */
function tunnel(env, k, s, lit) {
  const B = env.level.bounds;
  const [z0, z1] = [s.r[1], s.r[3]];
  // One that the map's side cuts is drawn whole.
  const x0 = s.r[0] <= B.minX ? s.r[2] - 8 : s.r[0];
  const x1 = s.r[2] >= B.maxX ? s.r[0] + 8 : s.r[2];
  const cx = (x0 + x1) / 2;
  const wide = (x1 - x0) / 8;
  const bays = 6;
  const hoops = Array.from({ length: bays + 1 }, (_, i) => ({ z: z1 + ((z0 - z1) * i) / bays, up: i % bays ? 0.95 + env.rand() * 0.05 : 1, out: (env.rand() - 0.5) * 0.08 }));
  const point = ([x, y], hoop, side) => [cx + side * x * wide + (y > 1.5 ? hoop.out : 0), y * hoop.up, hoop.z];
  const tone = 0.86 + env.rand() * 0.2;
  if (!lit) film(k, { cx, wide, z0, z1, hoops, point, tone });
  // The mud, and the mats: two rolls and what is between them.
  for (const side of [-1, 1]) {
    const [low, high] = [cx + side * (x1 - x0) * 0.516, cx + side * (x1 - x0) * 0.474];
    const [a, b] = side > 0 ? [z1, z0] : [z0, z1];
    slope(k, { mat: 'earth', tint: 0x9c8d74, tile: 1.7 }, [[high, 0.34, a], [high, 0.3, b], [low, 0, b], [low, 0, a]]);
  }
  for (let i = 0; i < 2; i++) {
    const len = (z1 - z0) * (0.4 + env.rand() * 0.06);
    const z = z1 - (z1 - z0) * (0.26 + i * 0.48);
    k.rod('matte', 0.24, len, 'z', cx + (env.rand() - 0.5) * 0.3, 3.16, z, shade(0xa58a50, 0.8 + env.rand() * 0.25), { seg: 7, cast: true });
    for (const t of [-0.3, 0.3]) k.beam('matte', 0.012, 0.012, cx + 0.25, 3.2, z + len * t, cx + 3.55 * wide, 2.02, z + len * t, 0x8a7c5a, { seg: 3 });
  }
}

export const FIELD_LOOKS = {
  crop: stand('crop'),
  reed: stand('reed'),

  /** A tunnel of plastic film in which no light burns. */
  shed: (env, k, s) => tunnel(env, k, s, false),
  /** One whose lamps burn. Its film, and who is behind it, are drawn by src/campaign/shedlook.js; the two lights that fall out of such tunnels are pinned here. */
  [LIT](env, k, s) {
    tunnel(env, k, s, true);
    if (env.level.solids.find((o) => o.look === LIT) === s) for (const id of SHED_PINS) env.pin(id, { x: s.r[0], y: 1.5, z: s.r[1], lit: false, color: 0xe07cff, reach: 9.5, power: 24 });
  },

  /** What the machine station keeps behind its walls: brick, a coping, the low roofs of its stores. Nobody goes in there. */
  depot(env, k, s) {
    const [x0, z0, x1, z1] = s.r;
    const [w, d] = [x1 - x0, z1 - z0];
    const [cx, cz] = [(x0 + x1) / 2, (z0 + z1) / 2];
    const tint = env.pick(BRICKS);
    k.box('concrete', w, s.h - 0.1, d, cx, 0, cz, tint, { bottom: shade(tint, 0.5), cast: true, uv: 1.3 });
    k.box('concrete', w + 0.1, 0.12, d + 0.1, cx, s.h - 0.1, cz, 0x6d6a60);
    if (Math.min(w, d) < 7) return;
    const n = Math.max(1, Math.round(d / 14));
    for (let i = 0; i < n; i++) {
      const [bw, bd] = [w - 3.4, d / n - 2.6];
      const z = z0 + (d / n) * (i + 0.5);
      const up = s.h + 0.5 + env.rand() * 0.9;
      k.box('concrete', bw, up, bd, cx + 0.6, 0, z, shade(tint, 0.8), { cast: true, uv: 1.3 });
      k.box('concrete', bw + 0.7, 1.1, bd + 0.7, cx + 0.6, up, z, 0x454a4a, { taper: [1, 0.06], cast: true, uv: 1.2 });
    }
  },

  /**
   * Where the tractor stands, or stood: a deep bay under a tin roof, open toward the yard but for a gate of bars that is
   * chained up. There is nothing in it but the marks of where it was.
   */
  tractorShed(env, k, s) {
    const [x0, z0, x1, z1] = s.r;
    const cx = (x0 + x1) / 2;
    const [w, deep] = [x1 - x0, 5.4];
    const back = z1 - deep;
    const wall = { mat: 'concrete', tint: 0x6b5a4a, tile: 1.3 };
    const dark = { mat: 'concrete', tint: 0x3c332b, tile: 1.3 };
    k.box('concrete', w, s.h, back - z0, cx, 0, (z0 + back) / 2, BRICKS[0], { bottom: shade(BRICKS[0], 0.5), cast: true, uv: 1.3 });
    slope(k, dark, [[x0 + 0.4, s.h, back + 0.02], [x1 - 0.4, s.h, back + 0.02], [x1 - 0.4, 0, back + 0.02], [x0 + 0.4, 0, back + 0.02]]);
    slope(k, dark, [[x0 + 0.4, s.h, z1], [x0 + 0.4, s.h, back], [x0 + 0.4, 0, back], [x0 + 0.4, 0, z1]]);
    slope(k, dark, [[x1 - 0.4, s.h, back], [x1 - 0.4, s.h, z1], [x1 - 0.4, 0, z1], [x1 - 0.4, 0, back]]);
    for (const x of [x0 + 0.2, cx, x1 - 0.2]) k.box('concrete', 0.42, s.h, 0.42, x, 0, z1 - 0.21, wall.tint, { bottom: 0x3a3028, cast: true, uv: 1.3 });
    tin(k, [x0 - 0.45, back - 0.4, x1 + 0.45, z1 + 0.6], s.h + 0.1, 3);
    k.box('wood', w, 0.22, 0.16, cx, s.h - 0.12, z1 - 0.2, 0x6e5636);
    // Oil where its engine dripped, its two tracks out of the gate, a tyre against the wall, a hook with nothing on it.
    for (const [x, r] of [[cx - 2.6, 0.62], [cx - 2.0, 0.34]]) k.cyl('matte', r, r, 0.006, x, 0.006, back + 2.6, 0x0d0c0a, { seg: 9 });
    k.cyl('matte', 0.62, 0.62, 0.34, x1 - 1.6, 0.6, back + 0.4, TINT.rubber, { seg: 14, rx: Math.PI / 2 - 0.2 });
    k.cyl('paint', 0.26, 0.26, 0.36, x1 - 1.6, 0.6, back + 0.41, 0xb0552c, { seg: 10, rx: Math.PI / 2 - 0.2 });
    k.beam('paint', 0.02, 0.02, cx + 1.8, s.h, back + 1.8, cx + 1.8, 1.7, back + 1.8, 0x3f4649, { seg: 4 });
    for (const [a, b] of [[x0 + 0.42, cx - 0.21], [cx + 0.21, x1 - 0.42]]) {
      for (const half of [0, 1]) { const len = (b - a) / 2; k.sign('town', V.bars, len - 0.04, 1.85, a + len * (half + 0.5), 0.97, z1 - 0.12, 0, { tint: 0xc4ccd0 }); }
      k.box('paint', 0.1, 0.16, 0.1, (a + b) / 2, 0.92, z1 - 0.08, 0xc9a23a);
    }
  },
};

export const FIELD_DRESS = {
  /** What the plain ground of a chapter is, read by the level world, which lays it: {mat: 'earth', tint, tile, beyond: metres it runs on past the map's sides}. */
  land() {},

  /** Plants that stand across the end of a way, so that the way ends: {what: 'crop' | 'reed', from: [x, z], to: [x, z], high?}: who looks at them stands to the left of from-to. */
  hedge(env, d) { edge(env, env.kitAt((d.from[1] + d.to[1]) / 2), d.what || 'crop', d.from[0], d.from[1], d.to[0], d.to[1], d.high || 1); },

  /** Poplars in a row: {from: [x, z], to: [x, z], every, h, seen?: [x, z]}: seen from every side, or, far off, from that one place and around it. */
  poplars(env, d) {
    const [ax, az] = d.from;
    const [bx, bz] = d.to;
    const len = Math.hypot(bx - ax, bz - az);
    const n = Math.max(1, Math.round(len / d.every));
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const [x, z] = [ax + (bx - ax) * t + (env.rand() - 0.5) * 0.8, az + (bz - az) * t];
      poplar(env, env.kitAt(z), x, z, d.h * (0.84 + env.rand() * 0.3), d.seen ? Math.atan2(d.seen[0] - x, d.seen[1] - z) : 0, !d.seen);
    }
  },

  /** Grass along an edge: {from: [x, z], to: [x, z], h?}: who looks at it stands to the left of from-to. */
  grass(env, d) {
    const [ax, az] = d.from;
    const [bx, bz] = d.to;
    const len = Math.hypot(bx - ax, bz - az);
    const n = Math.max(1, Math.round(len / 3.6));
    const ry = Math.atan2(bz - az, -(bx - ax));
    const by = new Map();
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n;
      const [x, z] = [ax + (bx - ax) * t, az + (bz - az) * t];
      const k = env.kitAt(z);
      if (!by.has(k)) by.set(k, []);
      by.get(k).push({ x, y: -0.06, z, w: len / n + 0.03, h: (d.h || 0.5) * (0.8 + env.rand() * 0.45), ry, rect: V.grass, flip: env.rand() < 0.5, tint: shade(0xe2dcc4, 0.7 + env.rand() * 0.25), lean: 0.12 });
    }
    for (const [k, list] of by) cards(k, list);
  },

  /** What a wheel that did not turn has left on the road: {at: [[x, z], ...], w?}: a dark strip, a hair above it. */
  skid(env, d) {
    const w = (d.w || 0.2) / 2;
    for (let i = 1; i < d.at.length; i++) {
      const [[ax, az], [bx, bz]] = [d.at[i - 1], d.at[i]];
      const len = Math.hypot(bx - ax, bz - az);
      const [nx, nz] = [((bz - az) / len) * w, (-(bx - ax) / len) * w];
      slope(env.kitAt(az), { mat: 'matte', tint: d.tint || 0x16181a }, [[bx + nx, 0.014, bz + nz], [bx - nx, 0.014, bz - nz], [ax - nx, 0.014, az - nz], [ax + nx, 0.014, az + nz]]);
    }
  },

  /** Paint on the road: {at: [[x0, z0, x1, z1], ...], tint?}. */
  marks(env, d) { for (const [x0, z0, x1, z1] of d.at) slope(env.kitAt(z0), { mat: 'matte', tint: d.tint || 0x7e7f7a }, [[x0, 0.01, z0], [x1, 0.01, z0], [x1, 0.01, z1], [x0, 0.01, z1]]); },

  /** A kilometre stone: {x, z, face}. */
  stone(env, d) {
    const f = env.frame(d.x, d.z, d.face);
    f.box('concrete', 0.46, 0.72, 0.2, 0, 0, 0, 0xc4c3ba, { bottom: 0x6d6a5e, taper: [0.94, 0.9], cast: true });
    f.sign('town', V.stone, 0.42, 0.52, 0, 0.42, 0.106, 0, { rx: -0.015 });
  },

  /** Posts along a road's edge, red and white: {at: [[x, z, lean?], ...]}. */
  posts(env, d) {
    for (const [x, z, lean = 0] of d.at) {
      const k = env.kitAt(z);
      const o = { rz: lean, cast: true };
      k.box('concrete', 0.13, 0.95, 0.13, x, -0.08, z, 0xc9c8c0, { ...o, bottom: 0x7a7668 });
      const [sx, sy] = [-Math.sin(lean), Math.cos(lean)];
      k.box('paint', 0.142, 0.2, 0.142, x + sx * 0.56, -0.08 + sy * 0.56, z, 0xa63022, o);
    }
  },

  /** A load of straw that has come off its trailer and lies across the way: {x, z, face, wide}: who looks at it stands before `face`. */
  bales(env, d) {
    const f = env.frame(d.x, d.z, d.face);
    const [bw, bh] = [1.5, 0.72];
    const n = Math.round(d.wide / bw);
    for (let row = 0; row < 3; row++) {
      for (let i = 0; i < n - row; i++) {
        if (row && env.rand() < 0.22) continue;
        const lx = (i - (n - row - 1) / 2) * bw + (env.rand() - 0.5) * 0.3;
        const lz = -row * 0.28 + (env.rand() - 0.5) * 0.4;
        const ry = (env.rand() - 0.5) * 0.36;
        const o = { ry, rz: (env.rand() - 0.5) * 0.14 };
        const tint = shade(0xffffff, 0.72 + env.rand() * 0.26);
        f.box('matte', bw - 0.06, bh, 0.9, lx, row * bh * 0.94, lz, 0x8d7440, { ...o, cast: true });
        f.sign('town', V.straw, bw - 0.05, bh, lx + Math.sin(ry) * 0.46, row * bh * 0.94 + bh / 2, lz + Math.cos(ry) * 0.46, ry, { tint, rz: o.rz });
      }
    }
    // The trailer behind it, on its side: its bed, and a wheel in the air.
    f.box('wood', d.wide * 0.72, 2.1, 0.12, 0.6, 0.2, -1.7, 0x6e5636, { rx: -0.12, cast: true });
    for (const sx of [-1.4, 1.9]) f.cyl('matte', 0.52, 0.52, 0.26, sx, 1.5, -1.45, TINT.rubber, { seg: 12, rx: Math.PI / 2 });
    for (const sx of [-1.4, 1.9]) f.cyl('paint', 0.2, 0.2, 0.28, sx, 1.5, -1.44, 0x5b6468, { seg: 8, rx: Math.PI / 2 });
  },

  /** A pole that lies across the way with its wires: {foot: [x, z], head: [x, z]}. */
  felled(env, d) {
    const [ax, az] = d.foot;
    const [bx, bz] = d.head;
    const k = env.kitAt((az + bz) / 2);
    k.cyl('concrete', 0.13, 0.17, 0.62, ax, 0, az, 0x8d8a80, { seg: 7, rz: 0.12 });
    k.beam('concrete', 0.17, 0.11, ax + 0.4, 0.4, az + 0.5, bx, 0.22, bz, 0xc2beb0, { seg: 7, cast: true });
    k.beam('paint', 0.05, 0.05, bx - 0.9, 0.12, bz - 0.7, bx + 0.8, 0.75, bz - 0.5, 0x3f4649, { seg: 4 });
    for (const [t, y] of [[-0.8, 0.2], [0, 0.5], [0.7, 0.76]]) k.cyl('paint', 0.04, 0.06, 0.12, bx + t, y, bz - 0.6, 0xb9c0c2, { seg: 6 });
    let [x, y, z] = [bx - 0.8, 0.26, bz - 0.6];
    for (let i = 0; i < 5; i++) { const [nx, ny, nz] = [x - 1.6 - env.rand() * 1.6, 0.03 + env.rand() * 0.14, z + (env.rand() - 0.35) * 2.4]; k.beam('matte', 0.014, 0.014, x, y, z, nx, ny, nz, WIRE, { seg: 3 }); [x, y, z] = [nx, ny, nz]; }
  },

  /** A crossing over water, r its ground: kerbs of concrete along its two sides, and under each the end of a pipe. {r, h?} */
  crossing(env, d) {
    const [x0, z0, x1, z1] = d.r;
    const k = env.kitAt((z0 + z1) / 2);
    const h = d.h || 0.14;
    for (const [x, out] of [[x0, -1], [x1, 1]]) {
      k.box('concrete', 0.32, h + 0.3, z1 - z0 + 0.6, x + out * 0.1, -0.3, (z0 + z1) / 2, 0x97948a, { bottom: 0x4a4a42, cast: true });
      k.rod('concrete', 0.3, 0.1, 'x', x + out * 0.34, -0.5, (z0 + z1) / 2, 0x7b786e, { seg: 10 });
      k.rod('matte', 0.24, 0.12, 'x', x + out * 0.35, -0.5, (z0 + z1) / 2, 0x070808, { seg: 10 });
    }
  },

  /**
   * Water that stands in a way: {at: [[x, z, r], ...]}: the same water as the ponds', so that it shows the lamp and the moon. Round it the
   * earth is wet: as dark as mud at its edge, and the ground's own a step farther out, or the water would be a hole with a hard rim.
   */
  puddles(env, d) {
    const n = 26;
    const land = env.land;
    const dry = new THREE.Color(land.tint);
    for (const [x, z, r] of d.at) {
      const edge = Array.from({ length: n + 1 }, (_, i) => {
        const a = (i % n) * (Math.PI * 2 / n);
        const f = r * (0.72 + 0.17 * Math.sin(a * 2 + x) * Math.cos(a + z) + 0.07 * Math.sin(a * 5 + z) + 0.04 * Math.sin(a * 9 + x));
        return [Math.cos(a) * f * 1.35, Math.sin(a) * f * 0.8];
      });
      const g = new THREE.CircleGeometry(1, n);
      const p = g.attributes.position;
      p.setXYZ(0, x, 0.02, z);
      edge.forEach(([ex, ez], i) => p.setXYZ(i + 1, x + ex, 0.02, z - ez));
      const { normal } = g.attributes;
      for (let i = 0; i < normal.count; i++) normal.setXYZ(i, 0, 1, 0);
      g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(p.count * 3).fill(1), 3));
      file(env.kitAt(z), 'water', g);
      // The mud: two rings, from a little under the water's edge outward. [m out, its light]
      const mud = new THREE.PlaneGeometry(1, 1, n, 2);
      const [at, uv, up] = [mud.attributes.position, mud.attributes.uv, mud.attributes.normal];
      const tone = new Float32Array(at.count * 3);
      [[-0.06 * r, 0.3], [0.16 * r, 0.52], [0.62 * r, 1]].forEach(([out, light], row) => edge.forEach(([ex, ez], i) => {
        const far = 1 + out / Math.hypot(ex, ez);
        const k = row * (n + 1) + i;
        const [px, pz] = [x + ex * far, z - ez * far];
        at.setXYZ(k, px, 0.011, pz);
        uv.setXY(k, px / land.tile, pz / land.tile);
        up.setXYZ(k, 0, 1, 0);
        tone.set([dry.r * light, dry.g * light, dry.b * light], k * 3);
      }));
      mud.setAttribute('color', new THREE.BufferAttribute(tone, 3));
      file(env.kitAt(z), land.mat, mud);
    }
  },

  /** A cable from pole to pole: {from: [x, y, z], at: [[x, z, h], ...], to?: [x, y, z]}: thin poles of wood, an arm and a cup of white china on each. */
  line(env, d) {
    let last = d.from;
    for (const [x, z, h] of d.at) {
      const k = env.kitAt(z);
      k.cyl('matte', 0.07, 0.11, h + 0.7, x, -0.7, z, POLE, { seg: 5, cast: true });
      k.box('matte', 0.7, 0.07, 0.07, x, h - 0.32, z, POLE);
      k.cyl('paint', 0.04, 0.05, 0.1, x - 0.28, h - 0.25, z, 0xc9cfcf, { seg: 5 });
      const top = [x - 0.28, h - 0.16, z];
      wire(k, last, top, Math.hypot(top[0] - last[0], top[2] - last[2]) * 0.03);
      last = top;
    }
    if (d.to) wire(env.kitAt(d.to[2]), last, d.to, 0.3);
  },

  /** What a fish pond has: {feeders: [[x, z], ...], sluice?: [x, z, face], punt?: [x, z, turn]}. */
  pond(env, d) {
    const low = -0.6;                                      // the water (the level's `land`)
    for (const [x, z] of d.feeders || []) {
      // A drum of feed on a frame of pipes that floats, its spout over the water.
      const k = env.kitAt(z);
      for (const sx of [-0.6, 0.6]) k.rod('paint', 0.17, 1.7, 'z', x + sx, low + 0.06, z, 0x2f5c8a, { seg: 7 });
      for (const [sx, sz] of [[-0.5, -0.5], [0.5, -0.5], [-0.5, 0.5], [0.5, 0.5]]) k.beam('paint', 0.025, 0.025, x + sx, low + 0.1, z + sz, x + sx * 0.6, low + 0.95, z + sz * 0.6, 0x5b6468, { seg: 4 });
      k.cyl('paint', 0.44, 0.44, 0.5, x, low + 1.15, z, 0x8f9a98, { seg: 9, cast: true });
      k.cyl('paint', 0.44, 0.1, 0.3, x, low + 0.85, z, 0x7d8886, { seg: 9 });
      k.cyl('paint', 0.02, 0.48, 0.16, x, low + 1.65, z, 0x2f5c8a, { seg: 9 });
    }
    if (d.sluice) {
      const [x, z, side] = d.sluice;
      const f = env.frame(x, z, side);
      for (const sx of [-0.62, 0.62]) f.box('concrete', 0.24, 2.0, 0.34, sx, low - 0.4, 0, 0x8d897c, { bottom: 0x4a4a3e, cast: true });
      f.box('concrete', 1.5, 0.2, 0.42, 0, 0.98 + low + 0.6, 0, 0x9a968a, { cast: true });
      f.box('wood', 1.0, 0.9, 0.08, 0, low - 0.1, 0, 0x5e4a30);
      f.beam('paint', 0.025, 0.025, 0, low + 0.7, 0, 0, 1.55, 0, 0x8d918c, { seg: 5 });
      f.cyl('paint', 0.26, 0.26, 0.03, 0, 1.3, 0, 0xa63022, { seg: 12 });
      f.cyl('matte', 0.2, 0.2, 0.034, 0, 1.299, 0, 0x101214, { seg: 12 });
      for (const t of [0, 1.57]) f.box('paint', 0.46, 0.03, 0.03, 0, 1.3, 0, 0xa63022, { ry: t });
    }
    if (d.punt) {
      const [x, z, turn] = d.punt;
      const f = env.kitAt(z).at(x, z, turn);
      const wood = 0x6a5236;
      f.box('wood', 3.2, 0.06, 0.9, 0, low - 0.02, 0, 0x4a3a26);
      for (const sz of [-0.46, 0.46]) f.box('wood', 3.3, 0.3, 0.05, 0, low, sz, wood, { cast: true });
      for (const [sx, lean] of [[-1.75, 0.5], [1.75, -0.5]]) f.box('wood', 0.06, 0.38, 0.94, sx, low, 0, wood, { rz: lean });
      for (const sx of [-0.6, 0.7]) f.box('wood', 0.22, 0.04, 0.9, sx, low + 0.24, 0, PLANK[1]);
      f.beam('matte', 0.022, 0.018, -1.5, low + 0.3, 0.2, 2.3, low + 0.5, -0.3, 0xb8a562, { seg: 5 });
    }
  },

  /** A willow: {x, z, h}: a thick crooked trunk that forks, and its hair down on all sides. */
  willow(env, d) {
    const k = env.kitAt(d.z);
    const bark = 0x5b5142;
    const { x, z, h } = d;
    k.beam('matte', 0.42, 0.3, x, -0.7, z, x - 0.4, h * 0.34, z + 0.1, bark, { seg: 7, cast: true });
    const arms = [[-1.9, 0.86, 0.4], [1.3, 0.92, -0.5], [0.1, 1, 1.4], [-0.5, 0.95, -1.6]];
    const list = [];
    for (const [ax, up, az] of arms) {
      k.beam('matte', 0.24, 0.07, x - 0.4, h * 0.33, z + 0.1, x + ax, h * up, z + az, bark, { seg: 5, cast: true });
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + env.rand();
        const out = 0.9 + env.rand() * 0.8;
        const high = h * (0.5 + env.rand() * 0.16);
        const card = { x: x + ax + Math.sin(a) * out, y: h * up - high + 0.4, z: z + az + Math.cos(a) * out, w: 2.5, h: high, rect: V.willow, tint: shade(0xe6e4c8, 0.6 + env.rand() * 0.3) };
        list.push({ ...card, ry: a }, { ...card, ry: a + Math.PI, flip: true });
      }
    }
    cards(k, list, 0.7);
  },

  /** The gate of a farm in its wall: {x, z, face}: two leaves with their gods, red paper round them, a step, a little roof. */
  gate(env, d) {
    const f = env.frame(d.x, d.z, d.face);
    f.sign('town', V.gate, 2.3, 2.12, 0, 1.07, 0.05, 0, { gain: 1.25 });
    for (const sx of [-1.16, 1.16]) f.box('concrete', 0.24, 2.16, 0.18, sx, 0, 0.06, 0x8f8066, { bottom: 0x4f4636, cast: true });
    f.box('concrete', 2.0, 0.1, 0.5, 0, 0, 0.2, 0x8a8474);
    f.box('concrete', 2.9, 0.16, 0.8, 0, 2.12, 0.2, 0x3d413f, { taper: [1, 0.3], cast: true, uv: 1.1 });
  },

  /** Cobs thrown down along a wall, no higher than one steps over: {x, z, face, w}. */
  cobPile(env, d) {
    const f = env.frame(d.x, d.z, d.face);
    const n = Math.max(1, Math.round(d.w / 1.5));
    for (let i = 0; i < n; i++) {
      const lx = (i - (n - 1) / 2) * (d.w / n);
      const up = 0.44 * (0.8 + env.rand() * 0.3);
      f.sign('town', V.cobs, d.w / n + 0.02, Math.hypot(0.62, up), lx, up / 2, 0.33, 0, { rx: -Math.atan2(0.62, up), u: [0, 0.62] });
    }
    for (const s of [-1, 1]) f.box('wood', 0.06, 0.3, 0.66, (s * d.w) / 2, 0, 0.33, PLANK[1], { cast: true });
    for (let i = 0; i < 4; i++) f.rod('matte', 0.032, 0.19, 'x', (env.rand() - 0.5) * d.w, 0.035, 0.75 + env.rand() * 0.25, 0xe2a834, { seg: 5, ry: env.rand() * 3 });
  },

  /**
   * The station's workshop from inside: {r, h}: tin on light trusses over it, and two tubes that burn while the set outside
   * runs (`fed`: src/campaign/filmlook.js); on its floor the pit under where a machine is mended, boarded over.
   */
  hall(env, d) {
    const [x0, z0, x1, z1] = d.r;
    const [cx, cz] = [(x0 + x1) / 2, (z0 + z1) / 2];
    const k = env.kitAt(cz);
    tin(k, [x0 - 0.4, z0 - 0.4, x1 + 0.4, z1 + 0.4], d.h, 6);
    for (let i = 0; i < 4; i++) {
      const z = z0 + ((z1 - z0) * (i + 0.5)) / 4;
      k.box('paint', x1 - x0, 0.1, 0.1, cx, d.h - 0.72, z, 0x4c3a30);
      k.box('paint', x1 - x0, 0.1, 0.1, cx, d.h - 0.1, z, 0x4c3a30);
      for (let j = 0; j < 6; j++) { const a = x0 + ((x1 - x0) * j) / 6; const b = a + (x1 - x0) / 6; const up = j % 2 ? [-0.1, -0.68] : [-0.68, -0.1]; k.beam('paint', 0.045, 0.045, a, d.h + up[0], z, b, d.h + up[1], z, 0x4c3a30, { seg: 4 }); }
    }
    for (const x of [cx - 4.6, cx + 4.6]) {
      k.box('paint', 1.66, 0.07, 0.16, x, d.h - 0.95, cz, 0xc9cdc8);
      for (const sx of [-0.6, 0.6]) k.beam('paint', 0.008, 0.008, x + sx, d.h - 0.88, cz, x + sx, d.h - 0.72, cz, 0x3f4649, { seg: 3 });
      env.light({ x, y: d.h - 1.0, z: cz, sx: 1.5, sy: 0.05, sz: 0.07, color: TUBE_WHITE, gain: 3, kind: 'tube', reach: 15, power: 46, fed: true });
    }
    for (let i = 0; i < 7; i++) k.box('wood', 0.62, 0.05, 1.5, cx - 2.2 + i * 0.66, 0, cz - 0.6, shade(env.pick(PLANK), 0.8), { ry: (env.rand() - 0.5) * 0.05 });
    // What has been taken apart and laid out along the wall.
    for (let i = 0; i < 5; i++) k.cyl('paint', 0.17 + env.rand() * 0.1, 0.17 + env.rand() * 0.1, 0.08, x1 - 0.7 - env.rand() * 0.5, i * 0.085, z0 + 3.4, i % 2 ? 0x59605f : 0x7a5a44, { seg: 10 });
    for (const [z, r] of [[z0 + 5.2, 0.55], [z0 + 6.5, 0.42]]) k.cyl('matte', r, r, 0.24, x1 - 0.42, r - 0.06, z, TINT.rubber, { seg: 13, rz: Math.PI / 2 - 0.2 });
  },
};
