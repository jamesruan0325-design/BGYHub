// How a chapter's town is drawn: the look of every solid of a level, and the builders of its
// dressing, the things with no collider that a level lists under `dress` (a roof, a signboard, a
// banner, the fronts of a row of shop-houses, the wires over a street).
//
// Everything here goes through the building kit of the sector it stands in (src/world.js), in the
// arena's materials and the one material of the town's sign atlas (src/campaign/signs.js), before
// the level world merges the kits' buckets: a builder adds triangles and never a draw call. No
// builder makes a light, adds to the scene, or draws from Math.random: every choice comes from
// `env.rand`, the chapter's seeded generator, so the town is the same on every visit.
//
// A builder is `(env, entry)`. `env` is what the level world hands out:
//   level, rand, pick(list)       the compiled level, the seeded generator, a seeded choice
//   kitAt(z)                      the kit of the sector that holds z
//   frame(x, z, face)             a kit frame at (x, z) facing 'n' | 'e' | 's' | 'w': local +z points
//                                 out of the face and local +x to the right of somebody looking at it
//   glow({x, y, z, sx, sy, sz, ry, color, gain, id, halo})   a glowing box of the chapter's one
//                                 instanced mesh (and a halo point); returns its index
//   light({...glow, reach, power, kind, fed})   a glow that the pool of six lights may stand on; fed: it hangs on
//                                 the chapter's generator (src/campaign/filmlook.js)
//   pin(id, {x, y, z, color, reach, power, within})   a light of the pool kept for one thing, without a glass
import * as THREE from 'three';
import { SODIUM, TUBE_WHITE, TINT, SIGN, carWreck, tyreStack, trafficCone, container, crate } from '../world.js';
import { TOWN_SIGN, YARD_SIGN, SHOP_SIGNS } from './signs.js';
import { VILLAGE_DRESS, VILLAGE_LOOKS } from './village.js';
import { FIELD_DRESS, FIELD_LOOKS } from './countryside.js';

const T = TOWN_SIGN;
const RY = { s: 0, e: Math.PI / 2, n: Math.PI, w: -Math.PI / 2 };
const shade = (hex, f) => new THREE.Color(hex).multiplyScalar(f).getHex();

const PLASTER = [0xb5ad9a, 0xa7a08e, 0xc2b8a0, 0x9fa39c, 0xb09a84, 0x8f8a7e];
const FACADE = [0xb8ab94, 0xa89a86, 0x9c9488, 0xb39e86, 0x8f9a98, 0xa9a08a];
const ROOF_TILE = [0x3a3f42, 0x4a3a34, 0x34403c];
const SHUTTER_TINTS = [0xffffff, 0xc9d2d6, 0xd8c9a8, 0xb9c8b4, 0xd2b0a8];
const AWNING_TINTS = [0x8a2f28, 0x2f5c8a, 0x2f6a48, 0x8a7a3a];
const STONE = 0x9d998c;
const STEEL = 0xb4babd;
const RED_COLUMN = 0x8f2a22;
const STATION_WALL = 0xbcb59e;         // the bus station's own: cream over a blue-green skirt, as its buses are
const STATION_SKIRT = 0x3a6f69;

// ---------------------------------------------------------------------------------------
// The ground: paving. A level's dress entries {use: 'paving', r, tint, tile} are cut out of
// the plain ground and laid in its place, so no two surfaces share a height.
// ---------------------------------------------------------------------------------------

/** The plain ground of a chapter: concrete, in metres of texture per tile. */
export const GROUND = { mat: 'concrete', tint: 0x74777a, tile: 4 };
export const pavingsOf = (level) => level.dress.filter((d) => d.use === 'paving');

// ---------------------------------------------------------------------------------------
// Solids
// ---------------------------------------------------------------------------------------

/** The look of a solid that names none, by its kind. */
const DEFAULT_LOOK = { out: 'plot', wall: 'wall', building: 'house', stall: 'counter', rail: 'parapet' };

/** A plain wall with a coping stone along its top. */
function wallBox(k, s, tint, coping = 0x6e6b62) {
  const [x0, z0, x1, z1] = s.r;
  const w = x1 - x0;
  const d = z1 - z0;
  k.box('concrete', w, s.h, d, (x0 + x1) / 2, 0, (z0 + z1) / 2, tint, { bottom: shade(tint, 0.58), cast: true });
  if (coping !== null) k.box('concrete', w + 0.14, 0.1, d + 0.14, (x0 + x1) / 2, s.h, (z0 + z1) / 2, coping);
}

/** A wall of the bus station: a cream wall with a coping and a blue-green skirt a metre high. */
function stationWall(k, s) {
  const [x0, z0, x1, z1] = s.r;
  wallBox(k, s, STATION_WALL, 0x77746a);
  k.box('concrete', x1 - x0 + 0.05, 1.0, z1 - z0 + 0.05, (x0 + x1) / 2, 0, (z0 + z1) / 2, STATION_SKIRT, { bottom: shade(STATION_SKIRT, 0.45) });
}

const SOLID_LOOKS = {
  /**
   * Ground nobody enters: a compound behind its wall, and over the wall the roofs of the houses
   * that stand in it, one of them now and then with a lit window.
   */
  plot(env, k, s) {
    const [x0, z0, x1, z1] = s.r;
    const w = x1 - x0;
    const d = z1 - z0;
    wallBox(k, s, env.pick(PLASTER));
    if (Math.min(w, d) < 9) return;
    const count = Math.min(3, Math.max(1, Math.floor((w * d) / 260)));
    for (let i = 0; i < count; i++) {
      const alongX = w >= d;
      const span = (alongX ? w : d) / count;
      const bw = Math.min(alongX ? span - 3 : w - 5, 7 + env.rand() * 5);
      const bd = Math.min(alongX ? d - 5 : span - 3, 6 + env.rand() * 4);
      const cx = alongX ? x0 + span * (i + 0.5) : (x0 + x1) / 2;
      const cz = alongX ? (z0 + z1) / 2 : z0 + span * (i + 0.5);
      const bh = s.h + 1.6 + env.rand() * 3.2;
      const tint = shade(env.pick(FACADE), 0.8);
      k.box('concrete', bw, bh, bd, cx, 0, cz, tint, { cast: true });
      const ridgeAlongX = bw >= bd;
      k.box('concrete', bw + 0.6, 1.5, bd + 0.6, cx, bh, cz, env.pick(ROOF_TILE), { taper: ridgeAlongX ? [1, 0.06] : [0.06, 1], cast: true, uv: 1.3 });
      // Windows toward the middle of the strip, where the road is: now and then somebody's light is on.
      const face = cx < 0 ? 'e' : 'w';
      const f = k.at(cx + (cx < 0 ? bw / 2 : -bw / 2), cz, RY[face]);
      const windows = Math.max(1, Math.floor(bd / 2.6));
      for (let wi = 0; wi < windows; wi++) {
        const lit = env.rand() < 0.16;
        f.sign('town', lit ? T.windowCurtain : T.windowDark, 0.9, 1.3, (wi - (windows - 1) / 2) * (bd / windows), s.h + 0.95, 0.03, 0, lit ? { gain: 2.4 } : { tint: 0x8f98a2 });
      }
    }
  },
  wall(env, k, s) { wallBox(k, s, 0xaaa69a); },
  shopWall(env, k, s) { wallBox(k, s, 0xb9b4a2, null); },
  hallWall(env, k, s) { wallBox(k, s, 0xc7ba94, null); },
  marketWall(env, k, s) { wallBox(k, s, 0x94705c, 0x5e5a54); },
  townWall(env, k, s) {
    // The wall the town arch stands in: plaster under a row of dark roof tiles.
    wallBox(k, s, 0xb9ad98, null);
    const [x0, z0, x1, z1] = s.r;
    k.box('concrete', x1 - x0, 0.45, z1 - z0 + 0.7, (x0 + x1) / 2, s.h, (z0 + z1) / 2, 0x33403c, { taper: [1, 0.2], uv: 1.1 });
  },
  gateWall(env, k, s) { wallBox(k, s, 0xb3b0a6, 0x55595c); },
  clinicWall(env, k, s) { wallBox(k, s, 0xc6c8c0, null); },
  house(env, k, s) {
    const [x0, z0, x1, z1] = s.r;
    const tint = env.pick(FACADE);
    k.box('concrete', x1 - x0, s.h, z1 - z0, (x0 + x1) / 2, 0, (z0 + z1) / 2, tint, { bottom: shade(tint, 0.6), cast: true });
    k.box('concrete', x1 - x0 + 0.5, 0.16, z1 - z0 + 0.5, (x0 + x1) / 2, s.h, (z0 + z1) / 2, 0x4a4d4e);
  },
  /** A market counter: a concrete bench with a tiled top. */
  counter(env, k, s) {
    const [x0, z0, x1, z1] = s.r;
    k.box('concrete', x1 - x0 - 0.12, s.h - 0.06, z1 - z0 - 0.12, (x0 + x1) / 2, 0, (z0 + z1) / 2, 0xaaa79b, { bottom: 0x6c6a62, cast: true });
    k.box('paint', x1 - x0, 0.06, z1 - z0, (x0 + x1) / 2, s.h - 0.06, (z0 + z1) / 2, 0xc9cec9);
  },
  clinicCounter(env, k, s) {
    const [x0, z0, x1, z1] = s.r;
    k.box('paint', x1 - x0, s.h - 0.05, z1 - z0, (x0 + x1) / 2, 0, (z0 + z1) / 2, 0xd3d6d0, { bottom: 0x8d918c, cast: true });
    k.box('paint', x1 - x0 + 0.06, 0.05, z1 - z0 + 0.06, (x0 + x1) / 2, s.h - 0.05, (z0 + z1) / 2, 0x3f6f5c);
  },
  workbench(env, k, s) {
    const [x0, z0, x1, z1] = s.r;
    const cx = (x0 + x1) / 2;
    const cz = (z0 + z1) / 2;
    k.box('paint', x1 - x0 - 0.1, s.h - 0.07, z1 - z0 - 0.1, cx, 0, cz, 0x3f4a4f, { bottom: 0x23292c, cast: true });
    k.box('wood', x1 - x0, 0.07, z1 - z0, cx, s.h - 0.07, cz, TINT.wood);
    k.box('paint', 0.26, 0.2, 0.2, x1 - 0.5, s.h, cz - 0.15, 0x2f5488);                       // a vice at the bench's end
    k.box('paint', 0.5, 0.24, 0.26, x0 + 0.6, s.h, cz + 0.1, TINT.red);                      // a tool box
    k.cyl('paint', 0.09, 0.09, 0.26, cx, s.h, cz, 0x6f767b, { seg: 7 });                     // a can of oil
  },
  /** A car stripped and left on bricks: the arena's own wreck. Its collider is the solid's. */
  carOnBlocks(env, k, s) {
    const [x0, z0, x1, z1] = s.r;
    const alongZ = z1 - z0 > x1 - x0;
    const sub = { ...k, collide: () => {}, at: (x, z, ry) => ({ ...k.at(x, z, ry), collide: () => {} }) };
    carWreck(sub, (x0 + x1) / 2, (z0 + z1) / 2, alongZ ? Math.PI / 2 : 0, 0x6f8aa0, 'blocks', env.rand);
  },
  /** A row of moulded seats on a steel rail, backs to the north: a waiting hall's bench. */
  seats(env, k, s) {
    const [x0, z0, x1, z1] = s.r;
    const cz = (z0 + z1) / 2;
    k.box('paint', x1 - x0 - 0.2, 0.08, 0.1, (x0 + x1) / 2, 0.3, cz, 0x6f767b, { cast: true });
    const n = Math.max(1, Math.round((x1 - x0) / 0.62));
    const step = (x1 - x0) / n;
    for (let i = 0; i < n; i++) {
      const x = x0 + step * (i + 0.5);
      const tint = i % 4 === 3 ? 0xc7742a : 0x2f6f9a;
      k.box('paint', step - 0.1, 0.07, z1 - z0 - 0.4, x, 0.4, cz + 0.08, tint);
      k.box('paint', step - 0.1, 0.5, 0.07, x, 0.42, cz - (z1 - z0) / 2 + 0.2, tint, { rx: -0.16 });
    }
    for (const x of [x0 + 0.3, x1 - 0.3]) k.box('paint', 0.08, 0.3, z1 - z0 - 0.3, x, 0, cz, 0x4f565c);
  },
  /** A stone parapet: a low wall, a cap, and a post with a cap of its own every few metres. */
  parapet(env, k, s) {
    const [x0, z0, x1, z1] = s.r;
    const w = x1 - x0;
    const d = z1 - z0;
    const cx = (x0 + x1) / 2;
    const cz = (z0 + z1) / 2;
    k.box('concrete', w, 0.82, d, cx, 0, cz, STONE, { bottom: shade(STONE, 0.6), cast: true, uv: 1.6 });
    k.box('concrete', w + 0.1, 0.12, d + 0.1, cx, 0.82, cz, shade(STONE, 1.12), { uv: 1.6 });
    const alongX = w >= d;
    const len = alongX ? w : d;
    const n = Math.max(1, Math.round(len / 3.2));
    for (let i = 0; i <= n; i++) {
      const t = -len / 2 + (len * i) / n;
      const px = alongX ? cx + t : cx;
      const pz = alongX ? cz : cz + t;
      k.box('concrete', 0.4, 1.18, 0.4, px, 0, pz, shade(STONE, 1.05), { uv: 1.6 });
      k.box('concrete', 0.3, 0.22, 0.3, px, 1.18, pz, shade(STONE, 1.15), { taper: [0.35, 0.35] });
    }
  },
  /** A relief tent: blue sheet over a frame, a white band, its flap tied shut. */
  tent(env, k, s) {
    const [x0, z0, x1, z1] = s.r;
    const cx = (x0 + x1) / 2;
    const cz = (z0 + z1) / 2;
    k.box('matte', x1 - x0, s.h - 0.9, z1 - z0, cx, 0, cz, 0x2f5c8a, { bottom: 0x1c3550, cast: true });
    k.box('matte', x1 - x0 + 0.04, 0.26, z1 - z0 + 0.04, cx, 0.9, cz, 0xd2d4d0);
    k.box('matte', x1 - x0 + 0.2, 0.9, z1 - z0 + 0.2, cx, s.h - 0.9, cz, 0x2a5380, { taper: [0.12, 1], cast: true });
  },
  /** The checkpoint's booth: a small cabin with a window band and a flat roof that overhangs. */
  booth(env, k, s) {
    const [x0, z0, x1, z1] = s.r;
    const cx = (x0 + x1) / 2;
    const cz = (z0 + z1) / 2;
    const w = x1 - x0;
    const d = z1 - z0;
    k.box('paint', w, s.h - 0.2, d, cx, 0, cz, 0xc9cdc8, { bottom: 0x7d8280, cast: true });
    k.box('paint', w + 0.04, 0.5, d + 0.04, cx, 0.3, cz, 0x2f5488);
    k.box('paint', w + 0.02, 0.95, d + 0.02, cx, 1.05, cz, TINT.glass);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.box('paint', 0.16, 1.0, 0.16, cx + sx * (w / 2 - 0.05), 1.03, cz + sz * (d / 2 - 0.05), 0xc9cdc8);
    k.box('paint', w + 0.7, 0.2, d + 0.7, cx, s.h - 0.2, cz, 0x4a4f52, { cast: true });
  },
  /** A kiosk or a weighing booth: plastered, a dark hatch toward `s.face`, a roof slab. */
  kiosk(env, k, s) {
    const [x0, z0, x1, z1] = s.r;
    const cx = (x0 + x1) / 2;
    const cz = (z0 + z1) / 2;
    k.box('concrete', x1 - x0, s.h - 0.18, z1 - z0, cx, 0, cz, 0xb8b2a0, { bottom: 0x77736a, cast: true });
    k.box('paint', x1 - x0 + 0.6, 0.18, z1 - z0 + 0.6, cx, s.h - 0.18, cz, 0x3f4649, { cast: true });
  },
  /** The notice wall: a wall under a small tiled roof. Its notices are dress. */
  noticeWall(env, k, s) {
    const [x0, z0, x1, z1] = s.r;
    const cx = (x0 + x1) / 2;
    const cz = (z0 + z1) / 2;
    k.box('concrete', x1 - x0, s.h, z1 - z0, cx, 0, cz, 0xb9b4a2, { bottom: 0x6f6c62, cast: true });
    k.box('concrete', x1 - x0 + 0.5, 0.36, z1 - z0 + 0.9, cx, s.h, cz, 0x3a3f42, { taper: [1, 0.15], uv: 1.1, cast: true });
  },
  /** Containers stacked two high across the end of a street; what lies behind them is their bulk. */
  containerWall(env, k, s) {
    const [x0, z0, x1, z1] = s.r;
    k.box('concrete', x1 - x0, s.h - 0.1, z1 - z0 - 2.5, (x0 + x1) / 2, 0, (z0 + z1) / 2 - 1.25, 0x8f8a7e, { bottom: 0x55524b, cast: true });
    const tints = [0x7a4a2c, 0x2c6e73, 0x55626a, 0x8f6a44, 0x35568a, 0x9a4630];
    const quiet = { ...k, collide: () => {} };
    for (let tier = 0; tier < 2; tier++) {
      for (let x = x1 - 6.1 - tier * 2.4; x > x0 + 4; x -= 12.25) {
        container(quiet, x, z1 - 1.24, tier ? Math.PI : 0, 12.19, tints[Math.floor(env.rand() * tints.length)], tier * 2.59, false);
      }
    }
  },
  /** The end of a stack of containers, seen from its side: two boxes of sheet steel, one on the other. */
  stack(env, k, s) {
    const [x0, z0, x1, z1] = s.r;
    const each = s.h / 2;
    for (let tier = 0; tier < 2; tier++) {
      const tint = tier ? 0x2c6e73 : 0x8f6a44;
      k.box('metal', x1 - x0, each, z1 - z0, (x0 + x1) / 2, tier * each, (z0 + z1) / 2, tint, { bottom: shade(tint, 0.55), cast: true });
    }
  },
  /**
   * What stands round the bus yard: the station's wall, and behind the larger plots one long
   * workshop with a low roof, a window or two in its gable toward the yard.
   */
  yardPlot(env, k, s) {
    const [x0, z0, x1, z1] = s.r;
    const w = x1 - x0;
    const d = z1 - z0;
    stationWall(k, s);
    if (Math.min(w, d) < 8 || w * d < 120) return;
    const cx = (x0 + x1) / 2;
    const cz = (z0 + z1) / 2;
    const bw = w - 3.4;
    const bd = d - 4;
    const h = s.h + 1.5 + env.rand() * 1.6;
    const tint = shade(env.pick(FACADE), 0.72);
    k.box('concrete', bw, h, bd, cx, 0, cz, tint, { cast: true });
    k.box('concrete', bw + 0.5, 1.2, bd + 0.5, cx, h, cz, env.pick(ROOF_TILE), { taper: bw >= bd ? [1, 0.06] : [0.06, 1], cast: true, uv: 1.3 });
    const face = Math.abs(cx) > 14 ? (cx < 0 ? 'e' : 'w') : 's';
    const f = face === 's' ? k.at(cx, cz + bd / 2, RY.s) : k.at(cx + (cx < 0 ? bw / 2 : -bw / 2), cz, RY[face]);
    const lit = env.rand() < 0.3;
    for (const i of [-1, 1]) f.sign('town', lit && i > 0 ? T.windowCurtain : T.windowDark, 1.0, 1.1, i * 2.4, s.h + 0.85, 0.03, 0, lit && i > 0 ? { gain: 2 } : { tint: 0x8f98a2 });
  },
  /** The low wall before a pocket of the yard. */
  yardWall(env, k, s) { stationWall(k, s); },
  /** The station's luggage carts, pushed together along a wall: a flat bed on two wheels, a bow to push by, and what was left on them. */
  handcarts(env, k, s) {
    const [x0, z0, x1, z1] = s.r;
    const n = Math.max(1, Math.round((x1 - x0) / 1.5));
    const step = (x1 - x0) / n;
    const cz = (z0 + z1) / 2;
    const deep = z1 - z0 - 0.12;
    for (let i = 0; i < n; i++) {
      const x = x0 + step * (i + 0.5);
      const w = step - 0.24;
      k.box('paint', w, 0.07, deep, x, 0.38, cz, i % 2 ? 0x2f5c8a : 0xb58a2c, { cast: true });
      for (const sx of [-1, 1]) {
        k.rod('matte', 0.19, 0.07, 'x', x + sx * (w / 2 - 0.05), 0.19, cz + 0.1, TINT.rubber, { seg: 8 });
        k.beam('paint', 0.02, 0.02, x + sx * (w / 2 - 0.06), 0.42, z0 + 0.12, x + sx * (w / 2 - 0.06), 1.0, z0 + 0.04, STEEL, { seg: 4 });
      }
      k.box('paint', w - 0.1, 0.04, 0.04, x, 0.96, z0 + 0.05, STEEL);
      // What people had with them when the buses stopped: a woven sack, a case, a carton.
      const what = env.rand();
      if (what < 0.4) k.box('matte', 0.62, 0.42, 0.5, x, 0.45, cz, env.rand() < 0.5 ? 0xa3423a : 0x3c6a96, { taper: [0.84, 0.8], ry: env.rand() * 0.5, cast: true });
      else if (what < 0.75) k.box('paint', 0.56, 0.36, 0.3, x - 0.1, 0.45, cz, 0x4a3426, { ry: env.rand() * 0.6, cast: true });
      else if (what < 0.9) k.box('wood', 0.5, 0.4, 0.44, x + 0.1, 0.45, cz, 0xa08a62, { ry: env.rand() * 0.4, cast: true });
    }
  },
  /** What the ring road was closed with: concrete blocks end to end, striped along the top, and sandbags before them. */
  roadblock(env, k, s) {
    const [x0, z0, x1, z1] = s.r;
    const n = Math.max(1, Math.round((x1 - x0) / 3));
    const step = (x1 - x0) / n;
    const cz = (z0 + z1) / 2;
    for (let i = 0; i < n; i++) {
      const x = x0 + step * (i + 0.5);
      k.box('concrete', step - 0.08, s.h, z1 - z0, x, 0, cz, 0xa3a096, { taper: [1, 0.42], bottom: 0x5d5b54, cast: true });
      for (let j = 0; j < 4; j++) k.box('paint', step / 4 - 0.06, 0.16, 0.03, x + (j - 1.5) * (step / 4), s.h * 0.66, z1 - 0.27, j % 2 ? 0xd2d4d0 : 0xb3261e, { rx: -0.32 });
    }
  },
  /** The gap a road was closed at so that a vehicle could still be let through: a striped pole across two trestles, the red board that means no entry under it. */
  roadPole(env, k, s) {
    const [x0, z0, x1, z1] = s.r;
    const cz = (z0 + z1) / 2;
    const n = 8;
    const step = (x1 - x0) / n;
    for (let i = 0; i < n; i++) k.box('paint', step, 0.11, 0.09, x0 + step * (i + 0.5), s.h - 0.13, cz, i % 2 ? 0xd2d4d0 : 0xb3261e, { cast: true });
    for (const x of [x0 + 0.5, x1 - 0.5]) {
      for (const [sx, sz] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) k.beam('paint', 0.045, 0.045, x + sx * 0.28, 0, cz + sz * 0.3, x, s.h - 0.12, cz, 0xc9a23a, { seg: 4 });
    }
    k.box('paint', 1.1, 0.34, 0.03, (x0 + x1) / 2, s.h - 0.42, z1 - 0.42, 0xb3261e, { cast: true });
    k.box('paint', 0.8, 0.09, 0.035, (x0 + x1) / 2, s.h - 0.295, z1 - 0.42, 0xd2d4d0);
  },
  /** A cargo three-wheeler, parked: a box on two wheels behind a saddle, a handlebar and a front wheel. */
  trike(env, k, s) {
    const [x0, z0, x1, z1] = s.r;
    const alongZ = z1 - z0 > x1 - x0;
    const f = k.at((x0 + x1) / 2, (z0 + z1) / 2, alongZ ? Math.PI / 2 : 0);
    const body = 0x2f6a8a;
    f.box('paint', 1.35, 0.5, 0.98, -0.5, 0.42, 0, body, { bottom: shade(body, 0.6), cast: true });
    f.box('paint', 1.25, 0.04, 0.9, -0.5, 0.5, 0, 0x23282b);
    f.box('paint', 1.5, 0.12, 0.5, 0.1, 0.32, 0, 0x2b3034);
    f.box('matte', 0.4, 0.1, 0.3, 0.25, 0.72, 0, 0x1b1c1e);
    f.beam('paint', 0.035, 0.035, 0.95, 0.3, 0, 0.7, 1.0, 0, 0x2b3034, { seg: 5 });
    f.box('paint', 0.05, 0.05, 0.6, 0.7, 0.98, 0, 0x2b3034);
    f.box('paint', 0.3, 0.26, 0.4, 0.86, 0.62, 0, body);
    f.rod('matte', 0.24, 0.1, 'z', 0.98, 0.24, 0, TINT.rubber, { seg: 10 });
    for (const sz of [-0.52, 0.52]) f.rod('matte', 0.24, 0.12, 'z', -0.62, 0.24, sz, TINT.rubber, { seg: 10 });
    f.box('wood', 0.5, 0.36, 0.5, -0.7, 0.54, 0.1, TINT.wood);
  },
};

// The village's own (src/campaign/village.js) and those of the fields before it (src/campaign/countryside.js).
Object.assign(SOLID_LOOKS, VILLAGE_LOOKS, FIELD_LOOKS);

/** The looks a solid of a level may name. */
export const SOLID_LOOK_NAMES = Object.keys(SOLID_LOOKS);

/** Draw one solid of a level in the kit of its sector. Water is the level world's own. */
export function drawSolid(env, s) {
  if (s.kind === 'water') return;
  const name = s.look || DEFAULT_LOOK[s.kind];
  const look = SOLID_LOOKS[name];
  if (!look) throw new Error(`level ${env.level.id}: no look "${name}" for a solid`);
  look(env, env.kitOf(s.sector), s);
}

// ---------------------------------------------------------------------------------------
// Dressing
// ---------------------------------------------------------------------------------------

/** A flat sheet of the town's atlas on the ground or a table top, face up. */
function lay(k, rect, w, d, x, y, z, ry = 0, o = {}) {
  k.sign('town', rect, w, d, x, y, z, ry, { ...o, rx: -Math.PI / 2 });
}

/** A folding table: a thin top on two bent steel legs. */
function foldingTable(f, lx, lz, w, d) {
  f.box('paint', w, 0.04, d, lx, 0.72, lz, 0xb9b4a6, { cast: true });
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) f.box('paint', 0.03, 0.72, 0.03, lx + sx * (w / 2 - 0.2), 0, lz + sz * (d / 2 - 0.06), 0x6f767b);
    f.box('paint', 0.03, 0.03, d - 0.1, lx + sx * (w / 2 - 0.2), 0.3, lz, 0x6f767b);
  }
}

/** A thermos flask, the kind with a handle and a cork, standing at (lx, y, lz). */
function thermos(f, lx, y, lz, tint) {
  f.cyl('paint', 0.075, 0.085, 0.3, lx, y, lz, tint, { seg: 8 });
  f.cyl('paint', 0.04, 0.07, 0.07, lx, y + 0.3, lz, 0xc9cdc8, { seg: 8 });
  f.box('paint', 0.02, 0.18, 0.05, lx + 0.1, y + 0.08, lz, 0xc9cdc8);
}

const DRESS = {
  paving() {},                 // the level world lays it with the ground

  /** A flat roof: {r, y, t?, tint?, under?}: a slab of thickness t on the rectangle, its bottom at y. */
  roof(env, d) {
    const [x0, z0, x1, z1] = d.r;
    const k = env.kitAt((z0 + z1) / 2);
    k.box('concrete', x1 - x0, d.t || 0.22, z1 - z0, (x0 + x1) / 2, d.y, (z0 + z1) / 2, d.tint || 0x7d7c76, { cast: true });
  },

  /** A box of any material: {mat, r, y, h, tint, bottom?}: for a lintel, a step, a kerb. */
  block(env, d) {
    const [x0, z0, x1, z1] = d.r;
    env.kitAt((z0 + z1) / 2).box(d.mat || 'concrete', x1 - x0, d.h, z1 - z0, (x0 + x1) / 2, d.y || 0, (z0 + z1) / 2, d.tint, { cast: true, bottom: d.bottom });
  },

  /** One sign: {atlas: 'town' | 'arena' | 'yard', id, x, y, z, w, h, face, gain?, tint?, board?}. */
  sign(env, d) {
    const f = env.frame(d.x, d.z, d.face);
    const rect = d.atlas === 'arena' ? SIGN[d.id] : d.atlas === 'yard' ? YARD_SIGN[d.id] : T[d.id];
    if (!rect) throw new Error(`level ${env.level.id}: no sign "${d.id}"`);
    if (d.board) f.box('paint', d.w + 0.16, d.h + 0.16, d.board, 0, d.y - d.h / 2 - 0.08, d.board / 2, d.boardTint || 0x24282b, { cast: true });
    f.sign(d.atlas === 'arena' ? 'signLit' : 'town', rect, d.w, d.h, 0, d.y, (d.board || 0) + 0.025, 0, { gain: d.gain, tint: d.tint });
  },

  /**
   * What stands round a roller shutter: {door, top, inside}: the wall over the opening up to
   * `top`, the box the sheet rolls into, the two guide rails, and beside it on the `inside` face
   * the hand chain, hanging in a loop from its wheel (the door's own `chain` says where).
   */
  shutterFrame(env, d) {
    const door = env.level.doors[d.door];
    const [x0, z0, x1, z1] = door.r;
    const f = env.frame((x0 + x1) / 2, (z0 + z1) / 2, d.inside);
    const w = x1 - x0;
    f.box('concrete', w, d.top - door.h, d.wall || 0.5, 0, door.h, 0, d.tint || 0xb9b4a2, { cast: true });
    f.box('paint', w + 0.3, 0.42, 0.4, 0, door.h - 0.06, 0.42, 0x5f676b, { cast: true });
    for (const sx of [-1, 1]) f.box('paint', 0.1, door.h, 0.14, sx * (w / 2 + 0.02), 0, 0.02, 0x4f565c);
    if (!door.chain) return;
    const c = env.frame(door.chain.x, door.chain.z, d.inside);
    c.box('paint', 0.16, 0.16, 0.1, 0, door.h + 0.02, 0.05, 0x3f4649);
    for (const sx of [-0.05, 0.05]) c.beam('paint', 0.012, 0.012, sx, door.h + 0.06, 0.08, sx, 0.95, 0.08, TINT.chrome, { seg: 4 });
    c.beam('paint', 0.012, 0.012, -0.05, 0.95, 0.08, 0.05, 0.95, 0.08, TINT.chrome, { seg: 4 });
  },

  /** A fluorescent tube in its fitting: {x, z, y, axis: 'x' | 'z', len?, power?, reach?}. Lit from the pool of six. */
  tube(env, d) {
    const len = d.len || 1.5;
    const alongX = d.axis !== 'z';
    const k = env.kitAt(d.z);
    k.box('paint', alongX ? len + 0.14 : 0.16, 0.07, alongX ? 0.16 : len + 0.14, d.x, d.y, d.z, 0xc9cdc8);
    if (d.drop) for (const s of [-1, 1]) k.beam('paint', 0.008, 0.008, d.x + (alongX ? s * len * 0.4 : 0), d.y + 0.07, d.z + (alongX ? 0 : s * len * 0.4), d.x + (alongX ? s * len * 0.4 : 0), d.y + d.drop, d.z + (alongX ? 0 : s * len * 0.4), 0x3f4649, { seg: 3 });
    env.light({
      x: d.x, y: d.y - 0.04, z: d.z, sx: alongX ? len : 0.07, sy: 0.05, sz: alongX ? 0.07 : len, color: TUBE_WHITE, gain: 3.2,
      kind: 'tube', reach: d.reach, power: d.power,
    });
  },

  /**
   * The front of a row of shop-houses: {x, z, len, face, h, signs?, floors?, upperOnly?, low?}.
   * (x, z) is the middle of the face at ground level and len its length. Street level: a pier
   * between every two shops, a shutter or a door, a board with the trade over it, an awning here
   * and there. Above: a ledge, two windows to a shop and floor, an air-conditioner box on some.
   */
  shopRow(env, d) {
    const f = env.frame(d.x, d.z, d.face);
    const rand = env.rand;
    const L = d.len;
    const n = Math.max(1, Math.round(L / (d.bay || 4.3)));
    const bw = L / n;
    const ground = d.low ? Math.min(d.h, 3.0) : 3.4;
    const pier = 0x6f6c64;
    const signs = d.signs ? d.signs.slice() : [];
    if (!d.upperOnly) for (let i = 0; i <= n; i++) f.box('concrete', 0.3, ground, 0.16, -L / 2 + bw * i, 0, 0.08, pier, { bottom: 0x4a4843 });
    f.box('concrete', L, 0.14, 0.42, 0, ground, 0.21, shade(pier, 0.9));
    for (let i = 0; i < n; i++) {
      const lx = -L / 2 + bw * (i + 0.5);
      if (!d.upperOnly) {
        const kind = rand();
        if (kind < 0.72) {
          f.sign('town', rand() < 0.4 ? T.shutterOld : T.shutter, bw - 0.7, ground - 0.9, lx, (ground - 0.9) / 2, 0.03, 0, { tint: env.pick(SHUTTER_TINTS) });
        } else {
          f.sign('town', T.door, 1.7, 2.2, lx - 0.4, 1.1, 0.03, 0);
          f.sign('town', T.windowDark, 0.9, 1.2, lx + 1.2, 1.6, 0.03, 0, { tint: 0x9aa3ad });
        }
        const id = signs.length ? signs.shift() : (rand() < 0.35 ? null : env.pick(SHOP_SIGNS));
        if (id) {
          const w = Math.min(bw - 0.9, 2.9);
          const lit = rand() < 0.22;
          f.box('paint', w + 0.14, w / 4 + 0.14, 0.16, lx, ground - 0.84, 0.1, 0x24282b, { cast: true });
          f.sign('town', T[`shop:${id}`], w, w / 4, lx, ground - 0.84 + (w / 4 + 0.14) / 2, 0.19, 0, lit ? { gain: 2.6 } : {});
        }
        if (rand() < 0.3) f.box('matte', bw - 0.8, 0.05, 1.25, lx, ground - 1.0, 0.7, env.pick(AWNING_TINTS), { rx: 0.3, cast: true });
        if (rand() < 0.3) {                                // a plastic stool left by the door
          const sx = lx + (rand() - 0.5) * (bw - 1.6);
          f.box('paint', 0.3, 0.44, 0.3, sx, 0, 0.45 + rand() * 0.3, rand() < 0.5 ? 0xa32b22 : 0x2f5c8a, { taper: [0.72, 0.72], ry: rand() });
        }
      }
      const floors = d.floors || Math.max(1, Math.floor((d.h - ground) / 2.9));
      for (let fl = 0; fl < floors && !d.low; fl++) {
        const y0 = ground + 0.5 + fl * 3.0;
        if (y0 + 1.6 > d.h + 0.2) break;
        for (const s of [-1, 1]) {
          const lit = rand() < 0.1;
          f.sign('town', lit ? env.pick([T.windowLit, T.windowCurtain]) : T.windowDark, 1.0, 1.5, lx + s * bw * 0.24, y0 + 0.75, 0.03, 0, lit ? { gain: 2.2 } : { tint: 0x9aa3ad });
        }
        if (rand() < 0.35) {
          f.box('paint', 0.82, 0.56, 0.3, lx, y0 - 0.34, 0.2, 0xb9bdb8, { cast: true });
          f.box('matte', 0.5, 0.42, 0.02, lx - 0.08, y0 - 0.27, 0.36, 0x1b1c1e);
        }
        if (rand() < 0.18) f.box('concrete', bw * 0.5, 0.1, 0.7, lx, y0 - 0.12, 0.35, shade(pier, 1.1));   // a balcony slab
      }
      // Some houses have a third floor set back from the street: the roof line is not one line.
      if (!d.low && !d.flat && rand() < 0.38) {
        const tint = env.pick(FACADE);
        f.box('concrete', bw - 0.3, 2.7, 6, lx, d.h, -3.4, tint, { cast: true });
        f.box('concrete', bw, 0.14, 6.4, lx, d.h + 2.7, -3.4, 0x4a4d4e);
        f.sign('town', rand() < 0.15 ? T.windowCurtain : T.windowDark, 1.0, 1.4, lx, d.h + 1.3, -0.37, 0, { tint: 0x9aa3ad });
      }
    }
  },

  /** Wires over a street: {from: [x, y, z], to: [x, y, z], count?, sag?}. */
  wires(env, d) {
    const [ax, ay, az] = d.from;
    const [bx, by, bz] = d.to;
    const k = env.kitAt((az + bz) / 2);
    const n = d.count || 2;
    for (let i = 0; i < n; i++) {
      const off = i * 0.16;
      const sag = (d.sag || 0.5) * (0.7 + env.rand() * 0.6);
      const mx = (ax + bx) / 2;
      const mz = (az + bz) / 2;
      const my = (ay + by) / 2 - sag;
      k.beam('matte', 0.012, 0.012, ax, ay - off, az, mx, my - off, mz, 0x121416, { seg: 3 });
      k.beam('matte', 0.012, 0.012, mx, my - off, mz, bx, by - off, bz, 0x121416, { seg: 3 });
    }
  },

  /** A pole of the power line: {x, z, h?}: a concrete pole with a cross-arm; wires are their own entries. */
  pole(env, d) {
    const k = env.kitAt(d.z);
    const h = d.h || 8;
    k.cyl('concrete', 0.1, 0.15, h, d.x, 0, d.z, 0x8d8a80, { seg: 6, cast: true });
    k.box('paint', d.axis === 'x' ? 1.5 : 0.1, 0.1, d.axis === 'x' ? 0.1 : 1.5, d.x, h - 0.5, d.z, 0x3f4649);
    if (d.box) k.box('paint', 0.5, 0.7, 0.4, d.x, h - 2.2, d.z, 0x6f767b);
  },

  /**
   * The town arch, 牌坊: {x0, x1, z, h}: a red column on a stone foot at each side of the mouth,
   * two beams across with painted panels and the town's name between them on both faces, three
   * tiled roofs with a gold edge, the middle one highest, and a red lantern under each end.
   */
  arch(env, d) {
    const k = env.kitAt(d.z);
    const span = d.x1 - d.x0;
    const cx = (d.x0 + d.x1) / 2;
    const beam = 0x7a241d;
    const tile = 0x3f7a66;
    const gold = 0xc9a23a;
    for (const x of [d.x0 - 0.55, d.x1 + 0.55]) {
      k.box('concrete', 1.4, 1.0, 3.0, x, 0, d.z, 0xa9a59a, { taper: [0.86, 0.92] });
      k.box('paint', 1.0, d.h + 2.3, 2.5, x, 1.0, d.z, RED_COLUMN, { bottom: shade(RED_COLUMN, 0.6), cast: true });
      k.box('paint', 1.1, 0.14, 2.6, x, 1.0, d.z, gold);
    }
    k.box('paint', span + 2.6, 0.7, 1.5, cx, d.h, d.z, beam, { cast: true });
    k.box('paint', span + 2.6, 0.5, 1.3, cx, d.h + 2.5, d.z, beam, { cast: true });
    k.box('paint', span + 0.2, 1.8, 0.5, cx, d.h + 0.7, d.z, 0x5e1c17);                      // the board the panels are painted on
    k.box('paint', 5.6, 1.8, 0.9, cx, d.h + 0.7, d.z, 0x10233c);
    for (const face of ['s', 'n']) {
      const f = k.at(cx, d.z, RY[face]);
      f.sign('town', T.archName, 5.1, 1.7, 0, d.h + 1.6, 0.47, 0, { gain: 2.3 });
      for (const sx of [-1, 1]) {
        for (let i = 0; i < 2; i++) f.box('paint', 1.45, 1.3, 0.04, sx * (3.85 + i * 1.7), d.h + 0.95, 0.25, i ? 0x1f6a52 : 0x1f4f8a);
        f.box('paint', span + 2.7, 0.1, 0.06, 0, d.h + 0.6, 0.75, gold);
      }
    }
    // The roofs: tiles over a gold eave, the corners of each turned up.
    const roof = (x, w, y, deep, rise) => {
      k.box('paint', w + 0.5, 0.1, deep + 0.3, x, y - 0.1, d.z, gold);
      k.box('concrete', w + 0.3, rise, deep, x, y, d.z, tile, { taper: [0.86, 0.1], uv: 0.8, cast: true });
      k.box('paint', w * 0.86, 0.16, 0.22, x, y + rise - 0.04, d.z, gold);
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) k.box('concrete', 0.7, 0.14, 0.5, x + sx * (w / 2 + 0.3), y + 0.08, d.z + sz * (deep / 2 - 0.2), tile, { rz: sx * 0.5 });
      }
    };
    roof(cx, span * 0.5, d.h + 3.75, 3.6, 0.95);
    k.box('paint', span * 0.4, 0.75, 1.0, cx, d.h + 3.0, d.z, beam);
    for (const sx of [-1, 1]) roof(cx + sx * (span / 2 - 1.3), span * 0.3, d.h + 3.0, 3.2, 0.75);
    for (const sx of [-1, 1]) {
      const x = cx + sx * (span / 2 - 1.4);
      k.box('paint', 0.03, 0.5, 0.03, x, d.h - 0.5, d.z, 0x1b1c1e);
      k.box('paint', 0.3, 0.08, 0.3, x, d.h - 0.58, d.z, gold);
      k.box('paint', 0.3, 0.08, 0.3, x, d.h - 1.3, d.z, gold);
      env.glow({ x, y: d.h - 0.9, z: d.z, sx: 0.52, sy: 0.64, sz: 0.52, color: 0xff3a1e, gain: 1.3 });
    }
  },

  /** Sandbags heaped against something: {x, z, len, axis, rows?}. */
  sandbags(env, d) {
    const k = env.kitAt(d.z);
    const alongX = d.axis !== 'z';
    for (let row = 0; row < (d.rows || 2); row++) {
      const n = Math.floor(d.len / 0.7) - row;
      for (let i = 0; i < n; i++) {
        const t = (i - (n - 1) / 2) * 0.7;
        const tint = env.rand() < 0.5 ? 0x8a8064 : 0x7a7460;
        k.box('matte', alongX ? 0.66 : 0.4, 0.24, alongX ? 0.4 : 0.66, d.x + (alongX ? t : 0), row * 0.23, d.z + (alongX ? 0 : t), tint, { taper: [0.86, 0.86], ry: (env.rand() - 0.5) * 0.2 });
      }
    }
  },

  /** Red and white plastic barriers, the kind filled with water, in a row: {x, z, axis, count}. */
  waterBarriers(env, d) {
    const k = env.kitAt(d.z);
    const alongX = d.axis !== 'z';
    for (let i = 0; i < d.count; i++) {
      const t = (i - (d.count - 1) / 2) * 1.5;
      const tint = i % 2 ? 0xd2d4d0 : 0xb3261e;
      k.box('paint', alongX ? 1.42 : 0.42, 0.82, alongX ? 0.42 : 1.42, d.x + (alongX ? t : 0), 0, d.z + (alongX ? 0 : t), tint, { taper: alongX ? [1, 0.55] : [0.55, 1], bottom: shade(tint, 0.6), cast: true });
    }
  },

  /** Traffic cones: {at: [[x, z], ...]}. */
  cones(env, d) { for (const [x, z] of d.at) trafficCone(env.kitAt(z), x, z, env.rand); },

  /** Tyres stacked: {at: [[x, z, count], ...]}. */
  tyres(env, d) { for (const [x, z, n] of d.at) tyreStack(env.kitAt(z), x, z, n, env.rand); },

  /** A trolley jack: {x, z, face}. */
  jack(env, d) {
    const f = env.frame(d.x, d.z, d.face);
    f.box('paint', 0.3, 0.14, 0.7, 0, 0.05, 0, TINT.red, { cast: true });
    f.cyl('paint', 0.07, 0.07, 0.05, 0, 0.19, -0.2, 0x6f767b, { seg: 8 });
    f.beam('paint', 0.018, 0.018, 0, 0.16, 0.3, 0, 0.85, 0.85, 0x2b3034, { seg: 4 });
    for (const sx of [-0.17, 0.17]) f.rod('matte', 0.05, 0.04, 'x', sx, 0.05, -0.28, TINT.rubber, { seg: 6 });
  },

  /**
   * A shelter's table: {x, z, face, w?, d?, roster?, thermos?, box?}: a folding table, and on it
   * the register, a thermos or two, a household medicine box.
   */
  table(env, d) {
    const f = env.frame(d.x, d.z, d.face);
    const w = d.w || 1.8;
    const dep = d.d || 0.7;
    foldingTable(f, 0, 0, w, dep);
    if (d.roster !== undefined) {
      const [rx, rz] = f.world(d.roster, 0.05);
      lay(env.kitAt(d.z), T.roster, 0.5, 0.36, rx, 0.765, rz, RY[d.face]);
    }
    if (d.thermos !== undefined) {
      thermos(f, d.thermos, 0.76, -0.1, 0xa32b22);
      thermos(f, d.thermos + 0.22, 0.76, 0.08, 0x2f6a48);
      f.cyl('paint', 0.04, 0.035, 0.09, d.thermos - 0.2, 0.76, 0.1, 0xd2d4d0, { seg: 7 });      // an enamel mug
    }
    if (d.box !== undefined) {
      f.box('paint', 0.36, 0.22, 0.24, d.box, 0.76, 0, 0xdcdad2, { cast: true });
      f.sign('town', T.cross, 0.2, 0.2, d.box, 0.87, 0.125, 0);
      f.box('paint', 0.12, 0.03, 0.03, d.box, 0.98, 0, 0x8d918c);
    }
  },

  /** Crates, baskets and covered heaps on the market's counters: {counters: [[x0, z0, x1, z1], ...]}. */
  goods(env, d) {
    for (const r of d.counters) {
      const k = env.kitAt((r[1] + r[3]) / 2);
      const cx = (r[0] + r[2]) / 2;
      let z = r[1] + 0.6;
      while (z < r[3] - 0.6) {
        const what = env.rand();
        if (what < 0.3) {
          crate(k, cx + (env.rand() - 0.5) * 0.3, 1.0, z + 0.3, 0.55, (env.rand() - 0.5) * 0.4, env.rand() < 0.5 ? TINT.wood : TINT.woodDark);
          z += 0.9;
        } else if (what < 0.55) {
          // A heap under a woven sheet, tied down.
          const len = 1.3 + env.rand() * 0.9;
          k.box('matte', 1.3, 0.4 + env.rand() * 0.2, len, cx, 1.0, z + len / 2, env.rand() < 0.5 ? 0x2f5c8a : 0x8a2f28, { taper: [0.7, 0.8], cast: true });
          z += len + 0.3;
        } else if (what < 0.75) {
          k.cyl('wood', 0.3, 0.24, 0.24, cx + (env.rand() - 0.5) * 0.4, 1.0, z + 0.3, 0x9a8458, { seg: 8 });   // a basket
          z += 0.8;
        } else {
          z += 0.9 + env.rand();
        }
      }
    }
  },

  /** A sheet of the woven red, white and blue cloth, lying flat: {x, y, z, w, d}. */
  sheet(env, d) { lay(env.kitAt(d.z), T.stripes, d.w, d.d, d.x, d.y, d.z); },

  /**
   * The market's roof: {r, y, posts: [[x, z], ...]}: two pitches of sheet steel that meet over
   * the middle aisle, on steel posts (which stand on the counters, so nobody walks through one).
   */
  marketRoof(env, d) {
    const [x0, z0, x1, z1] = d.r;
    const k = env.kitAt((z0 + z1) / 2);
    const cx = (x0 + x1) / 2;
    const half = (x1 - x0) / 2;
    const rise = 1.1;
    const pitch = Math.atan2(rise, half);
    const slope = Math.hypot(half, rise);
    for (const s of [-1, 1]) {
      k.box('metal', slope + 0.5, 0.06, z1 - z0 + 1.2, cx + s * half / 2, d.y + rise / 2, (z0 + z1) / 2, 0x6f8a96, { rz: s * pitch, cast: true });
    }
    for (const [x, z] of d.posts) {
      const top = d.y + rise * (1 - Math.abs(x - cx) / half);
      k.box('paint', 0.12, top - 1, 0.12, x, 1, z, 0x4f565c, { cast: true });
    }
    const rows = Array.from(new Set(d.posts.map((p) => p[1]))).sort((a, b) => a - b);
    for (const z of rows) {
      for (const s of [-1, 1]) k.beam('paint', 0.05, 0.05, cx, d.y + rise - 0.1, z, cx + s * half, d.y - 0.1, z, 0x4f565c, { seg: 4 });
    }
  },

  /** A platform scale: {x, z, face}. */
  scale(env, d) {
    const f = env.frame(d.x, d.z, d.face);
    f.box('paint', 0.6, 0.12, 0.8, 0, 0, 0, 0x3c5a48, { cast: true });
    f.box('paint', 0.07, 1.1, 0.07, 0, 0.12, -0.34, 0x3c5a48);
    f.cyl('paint', 0.2, 0.2, 0.08, 0, 1.2, -0.34, 0xd2d4d0, { seg: 10, rx: Math.PI / 2 });
  },

  /** A stone step or kerb line across a street: handled by `block`. A row of bollards: {at: [[x, z]...]}. */
  bollards(env, d) {
    for (const [x, z] of d.at) {
      const k = env.kitAt(z);
      k.cyl('concrete', 0.14, 0.17, 0.75, x, 0, z, STONE, { seg: 7, cast: true });
      k.cyl('concrete', 0.17, 0.14, 0.1, x, 0.75, z, shade(STONE, 1.15), { seg: 7 });
    }
  },

  /**
   * What stands round the retractable gate: {door, top}: a pillar with a cap at each end of
   * the wall, and the rail in the ground that the gate's wheels run on.
   */
  gateFrame(env, d) {
    const door = env.level.doors[d.door];
    const [x0, z0, x1, z1] = door.r;
    const cz = (z0 + z1) / 2;
    const k = env.kitAt(cz);
    for (const x of [x0 - 0.45, x1 + 0.45]) {
      k.box('concrete', 0.9, d.top, 1.3, x, 0, cz, 0xa9a59a, { bottom: 0x6c6a62, cast: true });
      k.box('concrete', 1.1, 0.16, 1.5, x, d.top, cz, 0x55595c);
      k.cyl('paint', 0.16, 0.16, 0.24, x, d.top + 0.16, cz, 0x8d918c, { seg: 8 });
    }
    k.box('paint', x1 - x0, 0.03, 0.08, (x0 + x1) / 2, 0, cz, 0x6f767b);
  },

  /** The gate's control box on its post: {x, z, face}: a steel box with one lit button. */
  controlBox(env, d) {
    const f = env.frame(d.x, d.z, d.face);
    f.box('paint', 0.1, 1.05, 0.1, 0, 0, 0, 0x4f565c, { cast: true });
    f.box('paint', 0.36, 0.46, 0.2, 0, 1.0, 0, 0xc9a23a, { cast: true });
    f.box('paint', 0.4, 0.04, 0.26, 0, 1.46, 0, 0x4f565c);
    f.box('matte', 0.12, 0.12, 0.02, 0, 1.28, 0.105, 0x1b1c1e);
    const [x, z] = f.world(0, 0.12);
    env.glow({ id: 'gateButton', x, y: 1.3, z, sx: 0.07, sy: 0.07, sz: 0.04, ry: RY[d.face], color: 0x39e06a, gain: 3 });
  },

  /**
   * A fuse box on its wall: {id, x, z, face} (the level's `fuses`): a grey steel cabinet with its
   * door, a lever at the side, the pipe its cables come down in, and over it a small lamp of its own,
   * the signal by the box's id, dark until somebody lights it (src/campaign/specials.js).
   */
  fuseBox(env, d) {
    const f = env.frame(d.x, d.z, d.face);
    f.box('paint', 0.46, 0.62, 0.17, 0, 1.05, 0.085, 0x8d9499, { cast: true });
    f.box('paint', 0.5, 0.05, 0.22, 0, 1.67, 0.1, 0x6d7479);              // its rain lip
    f.box('paint', 0.38, 0.5, 0.02, 0, 1.11, 0.175, 0xa3aaae);            // the door
    f.box('paint', 0.16, 0.13, 0.012, 0, 1.4, 0.188, 0xc9a23a);           // the plate on it
    f.box('matte', 0.03, 0.09, 0.03, -0.13, 1.3, 0.19, 0x2b3034);         // the lock
    f.box('matte', 0.06, 0.12, 0.06, 0.26, 1.24, 0.1, 0x2b3034);          // the lever's block ...
    f.box('paint', 0.035, 0.26, 0.035, 0.285, 1.3, 0.12, 0xa83226, { rx: -0.5 });      // ... and the lever, up
    f.box('metal', 0.06, 0.44, 0.06, -0.12, 1.72, 0.04, 0x6d7479);        // the pipe up the wall (a yard wall ends at 2.2 m)
    const [x, z] = f.world(0.1, 0.12);
    env.glow({ id: d.id, x, y: 1.76, z, sx: 0.09, sy: 0.09, sz: 0.09, ry: RY[d.face], color: 0xffb23c, gain: 3, halo: true, lit: false });
  },

  /**
   * The loudspeaker: {x, z, height}: a pole, two horn speakers at `height` turned toward the
   * town, and over them a beacon that the gate's event lights.
   */
  speaker(env, d) {
    const k = env.kitAt(d.z);
    const h = d.height;
    k.box('concrete', 0.4, 0.2, 0.4, d.x, 0, d.z, TINT.concrete);
    k.cyl('paint', 0.06, 0.09, h + 0.5, d.x, 0.2, d.z, 0x8d918c, { seg: 7, cast: true });
    k.box('paint', 0.9, 0.06, 0.06, d.x, h + 0.25, d.z, 0x4f565c);
    for (const [dx, dz] of [[-0.75, 0.55], [0.7, 0.6]]) {
      const ox = d.x + Math.sign(dx) * 0.35;
      k.beam('paint', 0.05, 0.27, ox, h + 0.05, d.z, ox + dx * 0.8, h - 0.05, d.z + dz * 0.8, 0xb9bdb8, { seg: 9, cast: true });
      k.box('paint', 0.14, 0.2, 0.14, ox, h - 0.02, d.z, 0x4f565c);
    }
    k.cyl('paint', 0.07, 0.07, 0.08, d.x, h + 0.7, d.z, 0x2b3034, { seg: 7 });
    env.glow({ id: 'beacon', x: d.x, y: h + 0.78, z: d.z, sx: 0.16, sy: 0.14, sz: 0.16, color: 0xff3a22, gain: 4, halo: true, lit: false });
  },

  /** A bus stop: {x, z, face}: a shelter roof on two posts, a bench, the stop's plate, the route's lit board. */
  busStop(env, d) {
    const f = env.frame(d.x, d.z, d.face);
    for (const sx of [-1.7, 1.7]) f.box('paint', 0.1, 2.5, 0.1, sx, 0, -0.5, 0x4f565c, { cast: true });
    f.box('paint', 4.0, 0.08, 1.5, 0, 2.5, 0.05, 0x2f5c8a, { rx: 0.08, cast: true });
    f.box('paint', 3.4, 1.5, 0.04, 0, 0.7, -0.52, 0x2a3138);
    f.box('paint', 2.6, 0.06, 0.4, 0, 0.44, -0.2, 0x8d918c);
    for (const sx of [-1.1, 1.1]) f.box('paint', 0.06, 0.44, 0.36, sx, 0, -0.2, 0x4f565c);
    f.sign('signGlow', SIGN.busDest, 1.9, 0.46, 0, 2.2, 0.12, 0, { tint: 0xa0a0a0 });
    f.box('paint', 0.07, 2.7, 0.07, 2.5, 0, 0.3, 0x8d918c, { cast: true });
    f.box('paint', 0.62, 0.62, 0.05, 2.5, 2.1, 0.3, 0x24282b);
    f.sign('town', T.stop, 0.56, 0.56, 2.5, 2.41, 0.33, 0);
    f.sign('town', T.stop, 0.56, 0.56, 2.5, 2.41, 0.27, Math.PI);
  },

  /**
   * The station's name on its roof: {x, z, y, w, h, face}: three lit characters, each standing
   * alone on a steel frame, tall enough to be read from the bridge through the fog.
   */
  roofSign(env, d) {
    const f = env.frame(d.x, d.z, d.face);
    for (let i = -2; i <= 2; i++) f.box('paint', 0.1, d.h + 0.5, 0.1, i * d.w * 0.22, d.y - 0.4, -0.3, 0x3f4649);
    for (const y of [d.y + 0.1, d.y + d.h - 0.2]) f.box('paint', d.w, 0.07, 0.07, 0, y, -0.2, 0x3f4649);
    f.sign('town', T.hall, d.w, d.h, 0, d.y + d.h / 2, 0, 0, { gain: d.gain || 4 });
  },

  /** A porch roof over a door: {x, z, face, w, d, y}: a slab on two thin posts. */
  canopy(env, d) {
    const f = env.frame(d.x, d.z, d.face);
    f.box('concrete', d.w, 0.2, d.d, 0, d.y, d.d / 2, 0xa9a59a, { cast: true });
    f.box('paint', d.w + 0.06, 0.3, 0.06, 0, d.y - 0.05, d.d, 0xa32b22);
    for (const sx of [-1, 1]) f.box('paint', 0.14, d.y, 0.14, sx * (d.w / 2 - 0.2), 0, d.d - 0.2, 0x8d918c, { cast: true });
  },

  /** A row of seats along a wall: {x, z, face, len}: the hall's own, without a collider, hard against the wall. */
  wallSeats(env, d) {
    const f = env.frame(d.x, d.z, d.face);
    const n = Math.round(d.len / 0.62);
    f.box('paint', d.len, 0.07, 0.08, 0, 0.3, 0.28, 0x6f767b);
    for (let i = 0; i < n; i++) {
      const lx = (i - (n - 1) / 2) * 0.62;
      const tint = i % 5 === 2 ? 0xc7742a : 0x2f6f9a;
      f.box('paint', 0.52, 0.07, 0.44, lx, 0.4, 0.28, tint);
      f.box('paint', 0.52, 0.48, 0.06, lx, 0.42, 0.05, tint);
    }
  },

  /** A ticket window in a wall: {x, z, face}: a sill, a hatch with bars, the words over it. */
  ticketWindow(env, d) {
    const f = env.frame(d.x, d.z, d.face);
    for (const sx of [-1.3, 1.3]) {
      f.box('paint', 1.5, 1.3, 0.06, sx, 1.05, 0.03, 0x1a2026);
      f.sign('town', T.windowDark, 1.3, 1.1, sx, 1.7, 0.07, 0, { tint: 0xb0b8c0 });
      f.box('concrete', 1.7, 0.08, 0.34, sx, 1.0, 0.17, 0xc9cdc8);
    }
    f.sign('town', T.ticket, 2.8, 0.8, 0, 2.95, 0.03, 0, { gain: 1.4 });
  },

  /** Shelves of boxes behind a counter: {x, z, face, w}. */
  shelves(env, d) {
    const f = env.frame(d.x, d.z, d.face);
    f.box('wood', d.w, 2.1, 0.3, 0, 0.2, 0.15, 0x9a8a70, { cast: true });
    for (let row = 0; row < 3; row++) {
      for (let lx = -d.w / 2 + 0.25; lx < d.w / 2 - 0.2; lx += 0.3 + env.rand() * 0.25) {
        if (env.rand() < 0.25) continue;
        f.box('paint', 0.2, 0.24 + env.rand() * 0.14, 0.12, lx, 0.72 + row * 0.55, 0.36, env.pick([0xdcdad2, 0x3f6f5c, 0xb3261e, 0x2f5488, 0xd9c23a]));
      }
      f.box('paint', d.w, 0.04, 0.2, 0, 0.68 + row * 0.55, 0.36, 0x6f6c64);
    }
  },

  /**
   * The bays of a bus yard: {bays: [[x, number]], z0, z1, w, at}: a white line along each side of
   * every bay from z0 to z1, and its number on the ground at z `at`, read from the south.
   */
  bays(env, d) {
    const lines = new Set();
    for (const [x] of d.bays) for (const s of [-1, 1]) lines.add(x + (s * d.w) / 2);
    const k = env.kitAt((d.z0 + d.z1) / 2);
    for (const x of lines) k.box('matte', 0.13, 0.012, d.z1 - d.z0, x, 0.004, (d.z0 + d.z1) / 2, 0x9f9d92);
    for (const [x, n] of d.bays) lay(env.kitAt(d.at), YARD_SIGN[`bay${n}`], 0.95, 1.9, x, 0.014, d.at, 0);
  },

  /** A place on the ground to stand and wait: {r, tint?}: an outline and slanting bars inside it. */
  waitHere(env, d) {
    const [x0, z0, x1, z1] = d.r;
    const k = env.kitAt((z0 + z1) / 2);
    const tint = d.tint || 0xb8982c;
    const t = 0.12;
    for (const z of [z0, z1]) k.box('matte', x1 - x0, 0.012, t, (x0 + x1) / 2, 0.004, z, tint);
    for (const x of [x0, x1]) k.box('matte', t, 0.012, z1 - z0, x, 0.004, (z0 + z1) / 2, tint);
    const n = Math.floor((x1 - x0) / 0.9);
    for (let i = 0; i < n; i++) k.box('matte', 0.1, 0.01, (z1 - z0) * 0.86, x0 + ((x1 - x0) / n) * (i + 0.5), 0.004, (z0 + z1) / 2, tint, { ry: 0.5 });
  },

  /** What people set down when no bus came: {at: [[x, z], ...]}: woven sacks, suitcases and cartons, by a wall or a bench. */
  luggage(env, d) {
    for (const [x, z] of d.at) {
      const k = env.kitAt(z);
      const what = env.rand();
      const ry = (env.rand() - 0.5) * 1.4;
      if (what < 0.45) k.box('matte', 0.66, 0.44, 0.46, x, 0, z, env.pick([0xa3423a, 0x3c6a96, 0x8a8a84]), { taper: [0.82, 0.78], ry, cast: true });
      else if (what < 0.8) k.box('paint', 0.62, 0.42, 0.22, x, 0, z, env.pick([0x4a3426, 0x2b3a4a, 0x5a2a26]), { ry, cast: true });
      else k.box('wood', 0.5, 0.4, 0.4, x, 0, z, 0xa08a62, { ry, cast: true });
    }
  },

  /**
   * A rain shelter against a wall: {x, z, face, w, d, y}: a sheet roof held from the wall by two
   * struts, so that nobody walks through a post; under it the timetable, and the stop's plate on
   * its pole at one end.
   */
  busShelter(env, d) {
    const f = env.frame(d.x, d.z, d.face);
    f.box('paint', d.w, 0.07, d.d, 0, d.y, d.d / 2, 0x2f5c8a, { rx: -0.1, cast: true });
    f.box('paint', d.w + 0.06, 0.2, 0.05, 0, d.y - 0.02, d.d, 0xd2d4d0, { cast: true });
    for (const sx of [-1, 1]) f.beam('paint', 0.035, 0.035, sx * (d.w / 2 - 0.5), d.y - 0.9, 0.02, sx * (d.w / 2 - 0.5), d.y - 0.02, d.d - 0.3, STEEL, { seg: 5 });
    f.box('paint', 2.3, 1.86, 0.05, 0, 0.98, 0.025, 0x24282b);
    f.sign('town', T.timetable, 2.14, 1.71, 0, 1.91, 0.07, 0, { gain: 1.15 });
    const px = d.w / 2 + 0.35;
    f.box('paint', 0.07, 2.7, 0.07, px, 0, 0.3, 0x8d918c, { cast: true });
    f.box('paint', 0.62, 0.62, 0.05, px, 2.1, 0.3, 0x24282b);
    f.sign('town', T.stop, 0.56, 0.56, px, 2.41, 0.335, 0);
  },

  /** A boom barrier, standing open: {x, z, side}: a cabinet, and its striped arm raised, leaning toward `side` (-1 or 1 along x). */
  boom(env, d) {
    const k = env.kitAt(d.z);
    k.box('paint', 0.36, 1.0, 0.36, d.x, 0, d.z, 0xc9a23a, { bottom: 0x7a6224, cast: true });
    const n = 7;
    for (let i = 0; i < n; i++) {
      const at = 0.95 + i * 0.6;
      k.box('paint', 0.09, 0.61, 0.05, d.x + d.side * at * 0.24, at, d.z + 0.21, i % 2 ? 0xb3261e : 0xd2d4d0, { rz: -d.side * 0.236, cast: true });
    }
  },

  /**
   * The land beyond the map's north edge, seen through the way out of the yard: {x0, x1, z, len}:
   * the ring road running on into the fog, dark ground on both sides, a row of bare poles.
   */
  roadBeyond(env, d) {
    const k = env.kitAt(d.z + 0.1);
    const z = d.z - d.len / 2;
    k.box('concrete', d.x1 - d.x0, 0.02, d.len, (d.x0 + d.x1) / 2, -0.02, z, 0x3a3d40);
    for (const s of [-1, 1]) k.box('concrete', 60, 0.02, d.len, (s < 0 ? d.x0 : d.x1) + s * 30, -0.05, z, 0x3d4138);
    for (let i = 0; i < 5; i++) k.box('matte', 0.16, 0.012, 2.4, (d.x0 + d.x1) / 2, 0.002, d.z - 4 - i * 7, 0x8f7f34);
    for (let i = 0; i < 3; i++) k.cyl('concrete', 0.1, 0.15, 8, d.x1 + 1.6, 0, d.z - 8 - i * 17, 0x6f6c64, { seg: 5 });
  },

  /** Lines painted on a road: {x, z0, z1, every?, len?, tint?}: dashes along z. */
  roadLine(env, d) {
    const step = d.every || 6;
    for (let z = d.z1 - 1; z > d.z0; z -= step) {
      env.kitAt(z).box('matte', 0.16, 0.012, d.len || 2.4, d.x, 0.004, z - (d.len || 2.4) / 2, d.tint || 0xb9a23a);
    }
  },
};

Object.assign(DRESS, VILLAGE_DRESS, FIELD_DRESS);

/** The uses a level's dress list may name. */
export const DRESS_USES = Object.keys(DRESS);

/** Draw one entry of a level's dress list. */
export function drawDress(env, d) {
  const builder = DRESS[d.use];
  if (!builder) throw new Error(`level ${env.level.id}: no dressing "${d.use}"`);
  builder(env, d);
}

export { RY, SODIUM };
