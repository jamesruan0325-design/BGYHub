// How the three companions of the squad are drawn (design 4.1): 老周, 阿慧 and 石头, each with a
// gun in the hands, an outline of their own and a small lamp in their colour that is seen through
// the night's fog. Nothing here plays: no body, no steering, no gun logic. Whoever moves a
// companion tells this module every frame where they stand and what they do (set), and asks it
// where the muzzle and the lamp are.
//
// How it is built, and why. Measured in the page on the low preset (node tools/squad-view.mjs):
// three companions in view add 4 draw calls and 2 452 triangles to a frame, none when they are
// behind the camera; the design's budget is 6 and 9 000. Three plain infected in their place,
// drawn the infected's way, add 6 draw calls and about 3 050 triangles when no other infected is
// drawn, with no gun, hat, pack or lamp yet.
//
//   one mesh a companion   Every part of a figure (body, clothes, hat, pack, gun) is baked into one
//                          geometry in the space of the bone it hangs on. A vertex carries the
//                          number of its bone, and the vertex shader moves it by that bone's matrix
//                          (39 uniform vectors a figure). So a companion is one draw call, is left
//                          out whole when the camera does not see them, and a frame writes 13 bones
//                          and no vertex. The infected's seven instanced meshes are not used: they
//                          are private to src/zombies.js, they are drawn whole or not at all, and
//                          the wave game's picture must not come to depend on a mode's guests.
//   one set of points      The lamps (chest and back) and the muzzle flashes of all three are one
//                          THREE.Points with a material of its own: unlit, outside the fog, added
//                          to the picture at the rim and covering it in the middle, never smaller
//                          on the screen than a few pixels. A glow, as the street lamps' halos
//                          are; no light is created and none is moved.
//   no texture             Colours are vertex colours, the glow's falloff is computed in its shader.
//
// set() allocates nothing: every number it works with lives in typed arrays. That holds for a
// caller whose states are of one shape (the same fields, set in the same order): with states of
// many shapes the engine boxes every fractional field it reads from them.
//
// Model space is the infected's: a figure faces -Z at yaw 0, +X is its right hand, +Y is up; metres
// of a person 1.75 m tall, multiplied by the figure's own scale at the root.
//
// Nothing here draws from Math.random by name. (three.js itself draws four numbers for the id of
// each object it makes: build the look when a chapter is entered, as the chapter's world is, and
// not at all in a run that has no companions.)
import * as THREE from 'three';
import { CONFIG } from '../config.js';

const TAU = Math.PI * 2;
const HALF_PI = Math.PI / 2;

/** The companions in the order the game knows them by, after the human (brief, section 4). */
export const SQUAD_IDS = ['zhou', 'hui', 'shitou'];
/** What set() can be told a companion does. `away` is not drawn. */
export const SQUAD_POSES = ['stand', 'walk', 'sprint', 'aim', 'fire', 'reload', 'kneel', 'kick', 'ease', 'give', 'tend', 'down', 'dead', 'away'];

const POSE_STAND = 0;
const POSE_WALK = 1;
const POSE_SPRINT = 2;
const POSE_AIM = 3;
const POSE_FIRE = 4;
const POSE_RELOAD = 5;
const POSE_KNEEL = 6;
const POSE_DOWN = 7;
const POSE_DEAD = 8;
const POSE_AWAY = 9;
const POSE_KICK = 10;
const POSE_EASE = 11;
const POSE_GIVE = 12;
const POSE_TEND = 13;
const POSE_INDEX = { stand: 0, walk: 1, sprint: 2, aim: 3, fire: 4, reload: 5, kneel: 6, down: 7, dead: 8, away: 9, kick: 10, ease: 11, give: 12, tend: 13 };

// =============================================================================================
// 1. Bones
// =============================================================================================

// Bone ids are offsets into BONES (12 floats each: the basis columns X, Y, Z, then the place).
const B_ROOT = 0;
const B_PELVIS = 12;
const B_CHEST = 24;
const B_HEAD = 36;
const B_ARM_L = 48;
const B_FORE_L = 60;
const B_ARM_R = 72;
const B_FORE_R = 84;
const B_LEG_L = 96;
const B_SHIN_L = 108;
const B_LEG_R = 120;
const B_SHIN_R = 132;
const B_GUN = 144;
const B_IDENTITY = 156;
/** Bones a figure's shader is handed. */
export const SQUAD_BONES = 13;
const BONES = new Float64Array(168);
BONES[B_IDENTITY] = 1; BONES[B_IDENTITY + 4] = 1; BONES[B_IDENTITY + 8] = 1;
const MIRROR = { [B_ARM_L]: B_ARM_R, [B_FORE_L]: B_FORE_R, [B_LEG_L]: B_LEG_R, [B_SHIN_L]: B_SHIN_R };

// The offset (0..2) and the angles about x, y and z (3..5) of the joint setBone builds next. They
// go through this array, and everything else below through arrays like it, because a fractional
// number handed to a function as an argument is left behind as garbage.
const JOINT = new Float64Array(6);

/** BONES[dst] = BONES[src] * translate(JOINT 0..2) * rotY(JOINT 4) * rotX(JOINT 3) * rotZ(JOINT 5). */
function setBone(dst, src) {
  const B = BONES;
  const cx = Math.cos(JOINT[3]); const sx = Math.sin(JOINT[3]);
  const cy = Math.cos(JOINT[4]); const sy = Math.sin(JOINT[4]);
  const cz = Math.cos(JOINT[5]); const sz = Math.sin(JOINT[5]);
  const r00 = cy * cz + sy * sx * sz; const r01 = sy * sx * cz - cy * sz; const r02 = sy * cx;
  const r10 = cx * sz; const r11 = cx * cz; const r12 = -sx;
  const r20 = cy * sx * sz - sy * cz; const r21 = sy * sz + cy * sx * cz; const r22 = cy * cx;
  const p0 = B[src]; const p1 = B[src + 1]; const p2 = B[src + 2];
  const p3 = B[src + 3]; const p4 = B[src + 4]; const p5 = B[src + 5];
  const p6 = B[src + 6]; const p7 = B[src + 7]; const p8 = B[src + 8];
  const ox = JOINT[0]; const oy = JOINT[1]; const oz = JOINT[2];
  B[dst + 9] = p0 * ox + p3 * oy + p6 * oz + B[src + 9];
  B[dst + 10] = p1 * ox + p4 * oy + p7 * oz + B[src + 10];
  B[dst + 11] = p2 * ox + p5 * oy + p8 * oz + B[src + 11];
  B[dst] = p0 * r00 + p3 * r10 + p6 * r20;
  B[dst + 1] = p1 * r00 + p4 * r10 + p7 * r20;
  B[dst + 2] = p2 * r00 + p5 * r10 + p8 * r20;
  B[dst + 3] = p0 * r01 + p3 * r11 + p6 * r21;
  B[dst + 4] = p1 * r01 + p4 * r11 + p7 * r21;
  B[dst + 5] = p2 * r01 + p5 * r11 + p8 * r21;
  B[dst + 6] = p0 * r02 + p3 * r12 + p6 * r22;
  B[dst + 7] = p1 * r02 + p4 * r12 + p7 * r22;
  B[dst + 8] = p2 * r02 + p5 * r12 + p8 * r22;
}

/** A person's measures in metres (every companion; the scale at the root makes them differ). */
const DIM = {
  thigh: 0.44, shin: 0.43, foot: 0.07, hipHalf: 0.09, waist: 0.12, chest: 0.42, head: 0.14,
  shoulderHalf: 0.19, shoulderY: 0.36, upperArm: 0.3, foreArm: 0.26, palm: 0.07, thick: 0.12,
};

// =============================================================================================
// 2. Shapes and the figures made of them
// =============================================================================================

function hash01(n) {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

/**
 * The triangles of a prism through horizontal rings [y, radiusX, radiusZ, offsetZ?], bottom to top.
 * A ring of no radius is a point. Both ends are closed.
 */
function prism(rings, sides, phase) {
  const out = [];
  const at = (ring, j) => {
    const a = phase + (j / sides) * TAU;
    return [ring[1] * Math.cos(a), ring[0], ring[2] * Math.sin(a) + (ring[3] || 0)];
  };
  const tri = (p, q, r) => { out.push(p[0], p[1], p[2], q[0], q[1], q[2], r[0], r[1], r[2]); };
  for (let i = 0; i + 1 < rings.length; i++) {
    const lo = rings[i];
    const hi = rings[i + 1];
    for (let j = 0; j < sides; j++) {
      const a = at(lo, j); const b = at(lo, j + 1); const c = at(hi, j + 1); const d = at(hi, j);
      if (lo[1] > 0) tri(a, c, b);
      if (hi[1] > 0) tri(a, d, c);
    }
  }
  const bottom = rings[0];
  const top = rings[rings.length - 1];
  for (let j = 0; j < sides; j++) {
    if (bottom[1] > 0) tri([0, bottom[0], bottom[3] || 0], at(bottom, j), at(bottom, j + 1));
    if (top[1] > 0) tri([0, top[0], top[3] || 0], at(top, j + 1), at(top, j));
  }
  return out;
}

/** A unit cube about the origin: 12 triangles. */
function cube() {
  const c = [[-0.5, -0.5, -0.5], [0.5, -0.5, -0.5], [0.5, 0.5, -0.5], [-0.5, 0.5, -0.5], [-0.5, -0.5, 0.5], [0.5, -0.5, 0.5], [0.5, 0.5, 0.5], [-0.5, 0.5, 0.5]];
  const quads = [[1, 0, 3, 2], [4, 5, 6, 7], [0, 4, 7, 3], [5, 1, 2, 6], [3, 7, 6, 2], [0, 1, 5, 4]];
  const out = [];
  for (const [p, q, r, s] of quads) for (const k of [p, q, r, p, r, s]) out.push(c[k][0], c[k][1], c[k][2]);
  return out;
}

// limb and tube hang from their pivot down to y = -1; torso and dome rise from theirs to y = 1;
// head, bead and box are centred. Widths are 1 across at the widest.
const SHAPES = {
  limb: prism([[-1, 0.36, 0.36], [-0.55, 0.5, 0.5], [0, 0.42, 0.42]], 6, 0),
  tube: prism([[-1, 0.5, 0.5], [0, 0.5, 0.5]], 6, 0),
  torso: prism([[0, 0.4, 0.46], [0.5, 0.47, 0.52], [0.85, 0.5, 0.45], [1, 0.3, 0.28]], 6, 0),
  skirt: prism([[-1, 0.5, 0.5], [0, 0.4, 0.42]], 8, Math.PI / 8),
  head: prism([[-0.5, 0.25, 0.3, -0.05], [-0.22, 0.41, 0.44, -0.02], [0.08, 0.47, 0.5, 0], [0.34, 0.43, 0.47, 0.02], [0.5, 0.22, 0.25, 0.03]], 8, Math.PI / 8),
  dome: prism([[0, 0.5, 0.5], [0.4, 0.46, 0.46], [0.78, 0.3, 0.3], [1, 0, 0]], 8, Math.PI / 8),
  bead: prism([[-0.5, 0, 0], [-0.2, 0.45, 0.45], [0.2, 0.45, 0.45], [0.5, 0, 0]], 6, 0),
  box: cube(),
};

const SKIN = 0xd9a47a;
const DARK = 0x1c1d20;
const WEB = 0x2b2f36;          // the strap a lamp is worn on

/** The body every companion has. `o`: colours and widths. */
function addBody(add, pair, o) {
  const d = DIM;
  add('torso', B_PELVIS, o.pants, 0, -0.1, 0, 0.33 * o.bulk, 0.26, 0.22 * o.bulk, 0, 0, 0, 'hips');
  add('torso', B_CHEST, o.top, 0, -0.03, 0, 0.44 * o.bulk, 0.48, 0.25 * o.bulk, 0, 0, 0, 'chest');
  add('limb', B_CHEST, o.skin, 0, d.chest + 0.09, 0, 0.1, 0.14, 0.1, 0, 0, 0, 'neck');
  add('head', B_HEAD, o.skin, 0, d.head, -0.01, 0.2, 0.25, 0.22, 0, 0, 0, 'head');
  pair('box', B_HEAD, DARK, -0.042, d.head + 0.022, -0.106, 0.032, 0.016, 0.014, 0, 0, 0, 'eye');
  pair('limb', B_ARM_L, o.sleeve, 0, 0.03, 0, o.arm, d.upperArm + 0.05, o.arm, 0, 0, 0, 'upper arm');
  pair('limb', B_FORE_L, o.sleeve, 0, 0.02, 0, o.arm * 0.84, d.foreArm + 0.03, o.arm * 0.84, 0, 0, 0, 'forearm');
  pair('box', B_FORE_L, o.hand, 0, -d.foreArm - 0.05, 0, 0.07, 0.11, 0.055, 0, 0, 0, 'hand');
  pair('limb', B_LEG_L, o.pants, 0, 0.05, 0, o.leg, d.thigh + 0.07, o.leg, 0, 0, 0, 'thigh');
  pair('limb', B_SHIN_L, o.pants, 0, 0.02, 0, o.leg * 0.78, d.shin + 0.02, o.leg * 0.78, 0, 0, 0, 'shin');
  pair('box', B_SHIN_L, o.shoes, 0, -d.shin - d.foot * 0.45, -0.05, 0.095, 0.08, 0.25, 0, 0, 0, 'shoe');
}

/** The lamp's housing on its strap round the chest. `lamp` and `back`: where the two glows sit, in the chest's space. */
function addLamp(add, colour, lamp, back, band) {
  if (band) add('box', B_CHEST, WEB, 0, lamp[1], 0, band[0], 0.035, band[1], 0, 0, 0, 'strap');
  add('box', B_CHEST, colour, lamp[0], lamp[1], lamp[2] + 0.02, 0.065, 0.055, 0.04, 0, 0, 0, 'lamp');
  add('box', B_CHEST, colour, back[0], back[1], back[2] - 0.015, 0.055, 0.045, 0.03, 0, 0, 0, 'back lamp');
}

// A gun is built round its grip (the origin, where the right hand holds it), muzzle toward -Z.
// muzzle: where a shot leaves. fore: where the left hand holds. butt: metres from the grip back
// to the plate that goes to the shoulder. The placements are [x, y, z, pivot, pitch, yaw, roll]:
// the place of the gun's pivot (a point `pivot` metres behind the grip on its axis) in metres
// from the chest's root, in the figure's own frame; carry: walking and standing; aim: at the
// shoulder or, for the shotgun, at the hip; port: across the chest at a run; low: while loading.
const GUNS = {
  rifle: {
    muzzle: [0, 0.03, -0.86], fore: [0, -0.03, -0.33], butt: 0.3,
    carry: [0.1, 0.17, -0.13, 0, -0.42, 0.5, 0.15], aim: [0.14, 0.43, 0.02, 0.3, 0, 0, 0],
    port: [0.1, 0.2, -0.16, 0, 0.85, 0.75, 0.35], low: [0.11, 0.12, -0.2, 0, 0.3, 0.55, 0.6],
    build(add) {
      const wood = 0x9a5a2c; const steel = 0x8d959e;
      add('box', B_GUN, wood, 0, -0.035, 0.17, 0.045, 0.11, 0.3, -0.14, 0, 0, 'stock');
      add('box', B_GUN, wood, 0, -0.065, 0.005, 0.04, 0.1, 0.05, 0.3, 0, 0, 'grip');
      add('box', B_GUN, steel, 0, 0.02, -0.13, 0.05, 0.075, 0.3, 0, 0, 0, 'receiver');
      add('box', B_GUN, steel, 0, -0.085, -0.16, 0.034, 0.14, 0.07, -0.25, 0, 0, 'magazine');
      add('box', B_GUN, wood, 0, 0.008, -0.4, 0.052, 0.06, 0.28, 0, 0, 0, 'handguard');
      add('tube', B_GUN, steel, 0, 0.03, -0.27, 0.028, 0.59, 0.028, HALF_PI, 0, 0, 'barrel');
      add('box', B_GUN, steel, 0, 0.062, -0.83, 0.012, 0.04, 0.016, 0, 0, 0, 'sight');
    },
  },
  shotgun: {
    muzzle: [0, 0.04, -0.82], fore: [0, -0.04, -0.4], butt: 0.32,
    carry: [0.14, 0.07, -0.07, 0, -0.3, 0.55, 0.1], aim: [0.17, 0.07, -0.08, 0, 0, 0.06, 0],
    port: [0.1, 0.18, -0.16, 0, 0.8, 0.7, 0.3], low: [0.13, 0.06, -0.18, 0, 0.2, 0.5, 0.7],
    build(add) {
      const wood = 0xb9824a; const steel = 0x868e97;
      add('box', B_GUN, wood, 0, -0.04, 0.18, 0.045, 0.1, 0.3, -0.16, 0, 0, 'stock');
      add('box', B_GUN, steel, 0, 0.012, -0.08, 0.05, 0.09, 0.26, 0, 0, 0, 'receiver');
      add('tube', B_GUN, steel, 0, 0.04, -0.2, 0.032, 0.62, 0.032, HALF_PI, 0, 0, 'barrel');
      add('tube', B_GUN, steel, 0, 0.0, -0.2, 0.032, 0.48, 0.032, HALF_PI, 0, 0, 'tube magazine');
      add('box', B_GUN, wood, 0, -0.004, -0.42, 0.058, 0.058, 0.2, 0, 0, 0, 'pump');
    },
  },
  smg: {
    muzzle: [0, 0.035, -0.4], fore: [0, -0.075, -0.17], butt: 0.28,
    carry: [0.08, 0.2, -0.2, 0, -0.3, 0.35, 0.1], aim: [0.13, 0.42, 0.02, 0.28, 0, 0, 0],
    port: [0.08, 0.24, -0.18, 0, 0.55, 0.7, 0.3], low: [0.1, 0.16, -0.2, 0, 0.35, 0.5, 0.6],
    build(add) {
      const steel = 0x969ea8; const dark = 0x4a4f57;
      add('box', B_GUN, steel, 0, 0.03, -0.1, 0.052, 0.085, 0.34, 0, 0, 0, 'receiver');
      add('box', B_GUN, dark, 0, -0.055, 0.005, 0.04, 0.1, 0.05, 0.25, 0, 0, 'grip');
      add('box', B_GUN, dark, 0, -0.12, -0.17, 0.034, 0.22, 0.046, 0, 0, 0, 'magazine');
      add('tube', B_GUN, dark, 0, 0.035, -0.26, 0.03, 0.14, 0.03, HALF_PI, 0, 0, 'barrel');
      add('box', B_GUN, steel, 0, 0.035, 0.17, 0.02, 0.028, 0.22, 0, 0, 0, 'stock');
      add('box', B_GUN, steel, 0, 0.005, 0.275, 0.03, 0.1, 0.02, 0, 0, 0, 'butt');
    },
  },
};

// The three (design 4.1). scale: the whole figure. lamp, back: the two glows, in the chest's
// space. pack: something on the back that nobody lies on. build(add, pair, colour): everything
// that is theirs; the gun follows.
const FIGURES = {
  // 老周, in their fifties, driver of the Route 13 bus: flat cap, long coat, rifle.
  zhou: {
    gun: 'rifle', scale: 1, lamp: [-0.09, 0.3, -0.152], back: [0, 0.34, 0.15],
    build(add, pair, colour) {
      const coat = 0x8a6a3a; const collar = 0x3d2c1d; const cap = 0x56616b;
      addBody(add, pair, { bulk: 1.1, top: coat, sleeve: coat, pants: 0x30343f, shoes: 0x201e1d, skin: SKIN, hand: SKIN, arm: 0.118, leg: 0.16 });
      // The coat below the belt is two halves, one on each thigh, the left over the right: a
      // stride opens it, and no leg comes through the cloth.
      add('skirt', B_LEG_L, coat, 0.04, 0.15, 0.005, 0.33, 0.61, 0.37, 0, 0, 0, 'long coat');
      add('skirt', B_LEG_R, coat, -0.04, 0.15, 0.005, 0.33, 0.6, 0.36, 0, 0, 0, 'long coat');
      add('box', B_CHEST, collar, 0, 0.445, 0.01, 0.27, 0.06, 0.21, 0, 0, 0, 'collar');
      add('box', B_HEAD, 0xa7a7a4, 0, DIM.head + 0.02, 0.035, 0.212, 0.09, 0.19, 0, 0, 0, 'grey hair');
      add('dome', B_HEAD, cap, 0, DIM.head + 0.082, -0.015, 0.25, 0.075, 0.28, -0.08, 0, 0, 'flat cap');
      add('box', B_HEAD, cap, 0, DIM.head + 0.078, -0.165, 0.17, 0.018, 0.09, 0.2, 0, 0, 'cap brim');
      addLamp(add, colour, this.lamp, this.back, [0.5, 0.3]);
    },
  },
  // 阿慧, night nurse at the clinic on Old Street: short jacket, hair in a bun, the shotgun held low.
  hui: {
    gun: 'shotgun', scale: 0.94, lamp: [-0.085, 0.3, -0.135], back: [0, 0.34, 0.135],
    build(add, pair, colour) {
      const jacket = 0xe6e0d2; const scrubs = 0x6fcfae; const hair = 0x17140f;
      addBody(add, pair, { bulk: 0.94, top: jacket, sleeve: jacket, pants: scrubs, shoes: 0xe4e4e0, skin: SKIN, hand: SKIN, arm: 0.105, leg: 0.145 });
      add('box', B_CHEST, jacket, 0, 0.0, 0, 0.4, 0.09, 0.27, 0, 0, 0, 'jacket hem');
      add('box', B_CHEST, scrubs, 0, 0.44, -0.02, 0.2, 0.05, 0.19, 0, 0, 0, 'scrub collar');
      add('dome', B_HEAD, hair, 0, DIM.head + 0.005, 0.012, 0.216, 0.135, 0.238, 0, 0, 0, 'hair');
      add('box', B_HEAD, hair, 0, DIM.head - 0.03, 0.07, 0.2, 0.13, 0.09, 0, 0, 0, 'hair at the back');
      add('bead', B_HEAD, hair, 0, DIM.head + 0.085, 0.125, 0.1, 0.1, 0.1, 0, 0, 0, 'bun');
      add('box', B_HEAD, 0xbfe2ee, 0, DIM.head - 0.062, -0.1, 0.115, 0.07, 0.03, 0, 0, 0, 'mask');
      addLamp(add, colour, this.lamp, this.back, [0.43, 0.26]);
    },
  },
  // 石头, 22, delivery rider: helmet, the square delivery box on the back, sub-machine gun.
  shitou: {
    gun: 'smg', scale: 1.02, pack: true, lamp: [-0.09, 0.3, -0.14], back: [0, 0.3, 0.5],
    build(add, pair, colour) {
      const jacket = 0x1f93a6; const box = 0x16a3b8; const helmet = 0x39c6d8;
      addBody(add, pair, { bulk: 1, top: jacket, sleeve: jacket, pants: 0x383c43, shoes: 0xd6d6cf, skin: SKIN, hand: 0x2a2c30, arm: 0.11, leg: 0.15 });
      add('dome', B_HEAD, helmet, 0, DIM.head - 0.005, 0.005, 0.27, 0.2, 0.3, 0, 0, 0, 'helmet');
      add('box', B_HEAD, DARK, 0, DIM.head + 0.022, -0.155, 0.2, 0.02, 0.07, 0.15, 0, 0, 'helmet peak');
      add('box', B_CHEST, box, 0, 0.23, 0.3, 0.44, 0.46, 0.36, 0, 0, 0, 'delivery box');
      add('box', B_CHEST, 0x0e7c8e, 0, 0.475, 0.3, 0.455, 0.035, 0.375, 0, 0, 0, 'box lid');
      pair('box', B_CHEST, WEB, -0.12, 0.26, -0.128, 0.045, 0.38, 0.02, 0, 0, 0, 'box strap');
      addLamp(add, colour, this.lamp, this.back, null);
    },
  },
};

/** Bake a companion: the figure, and the gun in its hands. */
function bakeFigure(id, lampColour) {
  const spec = FIGURES[id];
  return bakeParts((add, pair) => {
    spec.build(add, pair, lampColour);
    GUNS[spec.gun].build(add);
  });
}

/** Bake a figure from what `build(add, pair)` puts on its bones: positions in bone space, colours, and the bone of every vertex. */
function bakeParts(build) {
  const parts = [];
  const add = (shape, bone, colour, px, py, pz, sx, sy, sz, rx = 0, ry = 0, rz = 0, tag = '') => {
    parts.push({ shape, bone, colour, px, py, pz, sx, sy, sz, rx, ry, rz, tag });
  };
  const pair = (shape, bone, colour, px, py, pz, sx, sy, sz, rx = 0, ry = 0, rz = 0, tag = '') => {
    add(shape, bone, colour, px, py, pz, sx, sy, sz, rx, ry, rz, tag);
    add(shape, MIRROR[bone] === undefined ? bone : MIRROR[bone], colour, -px, py, pz, sx, sy, sz, rx, -ry, -rz, tag);
  };
  build(add, pair);

  let floats = 0;
  for (const p of parts) floats += SHAPES[p.shape].length;
  const position = new Float32Array(floats);
  const colour = new Float32Array(floats);
  const bone = new Float32Array(floats / 3);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const at = new THREE.Vector3();
  const size = new THREE.Vector3();
  const v = new THREE.Vector3();
  const tint = new THREE.Color();
  let o = 0;
  let face = 0;
  for (const p of parts) {
    const soup = SHAPES[p.shape];
    m.compose(at.set(p.px, p.py, p.pz), q.setFromEuler(e.set(p.rx, p.ry, p.rz, 'YXZ')), size.set(p.sx, p.sy, p.sz));
    tint.set(p.colour);
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = 1; i < soup.length; i += 3) { lo = Math.min(lo, soup[i]); hi = Math.max(hi, soup[i]); }
    for (let f = 0; f < soup.length; f += 9, face++) {
      // A shade baked into each face: darker toward the foot of its part, and a little of its own.
      const t = ((soup[f + 1] + soup[f + 4] + soup[f + 7]) / 3 - lo) / (hi - lo || 1);
      const k = (0.8 + 0.24 * t) * (0.94 + 0.12 * hash01(face));
      for (let c = 0; c < 9; c += 3) {
        v.set(soup[f + c], soup[f + c + 1], soup[f + c + 2]).applyMatrix4(m);
        position[o] = v.x; position[o + 1] = v.y; position[o + 2] = v.z;
        colour[o] = tint.r * k; colour[o + 1] = tint.g * k; colour[o + 2] = tint.b * k;
        bone[o / 3] = p.bone / 12;
        o += 3;
      }
    }
  }
  return { position, colour, bone, triangles: floats / 9, parts: parts.map((p) => p.tag) };
}

// =============================================================================================
// 3. Poses
// =============================================================================================

// Pose channels. Angles in radians; metres are a 1.75 m person's.
const P_Y = 0;          // root lift in metres
const P_PITCH = 1;      // the whole body about the feet (+ = toppling backward)
const P_ROLL = 2;
const P_BACK = 3;       // the feet this far behind where the companion stands (a body that lies is centred)
const P_LEAN = 4;       // spine pitch (+ = forward)
const P_TWIST = 5;      // spine yaw (+ = turning left)
const P_SWAY = 6;       // spine roll
const P_NOD = 7;        // head pitch (+ = chin down)
const P_LOOK = 8;       // head yaw
const P_TILT = 9;       // head roll
const P_LEG_L = 10;     // hip swing (+ = forward)
const P_LEG_L_OUT = 11;
const P_KNEE_L = 12;    // knee flex (+ = bent)
const P_LEG_R = 13;
const P_LEG_R_OUT = 14;
const P_KNEE_R = 15;
const P_GX = 16;        // the gun's pivot: metres from the chest's root (or from the ground under the companion), in the figure's frame
const P_GY = 17;
const P_GZ = 18;
const P_GQ = 19;        // how far behind the grip the pivot lies on the gun's axis
const P_GPITCH = 20;    // + = muzzle up
const P_GYAW = 21;      // + = muzzle to the left
const P_GROLL = 22;
const P_GGROUND = 23;   // 0: the gun rides with the chest; 1: it lies on the ground
const P_LH_ON = 24;     // 1: the left hand is on the gun's fore-end; 0: at P_LH*
const P_LHX = 25;       // a free left hand: metres from the ground under the companion, in the figure's frame
const P_LHY = 26;
const P_LHZ = 27;
const P_RH_ON = 28;     // the right hand and the grip
const P_RHX = 29;
const P_RHY = 30;
const P_RHZ = 31;
const P_POLE_L = 32;    // how far the left elbow stands out to the side
const P_POLE_R = 33;
const P_AIM = 34;       // the share of the aim's pitch the gun and the spine take
const P_SIZE = 35;

const TARGET = new Float64Array(P_SIZE);
const POSE = new Float64Array(P_SIZE);

// What set() was told and what it worked out, as numbers.
const I_X = 0;
const I_Y = 1;
const I_Z = 2;
const I_YAW = 3;
const I_SPEED = 4;
const I_AIM = 5;
const I_T = 6;
const I_PHASE = 7;      // the gait's cycle, radians
const I_CRAWL = 8;      // the crawl's cycle
const I_SEED = 9;       // a figure's own offset in every idle sway
const I_SCALE = 10;
const I_WORK = 11;      // how much of what they do is done, 0 to 1 (the kick)
const IN = new Float64Array(12);

// A figure's memory between two calls of set().
const M_T = 0;
const M_PHASE = 1;
const M_CRAWL = 2;
const M_KICK = 3;       // 1 as a shot leaves, then falling
const M_FLASH = 4;
const M_SEEN = 5;       // 0: the next call has nothing to blend from
const M_POSE = 6;       // the pose of the last call
const M_X = 7;
const M_Y = 8;
const M_Z = 9;
const M_PASS = 10;      // how far the pose has passed from the one before into this one, 0 to 1
const M_SIZE = 11;

function gunAt(T, g) {
  T[P_GX] = g[0]; T[P_GY] = g[1]; T[P_GZ] = g[2]; T[P_GQ] = g[3]; T[P_GPITCH] = g[4]; T[P_GYAW] = g[5]; T[P_GROLL] = g[6];
}

/** Fill TARGET with what a figure does in pose `kind`, at the moment IN describes. */
function poseOf(f, kind) {
  const T = TARGET;
  T.fill(0);
  T[P_LH_ON] = 1; T[P_RH_ON] = 1;
  const t = IN[I_T] + IN[I_SEED];
  const breath = Math.sin(t * 1.3);
  const hip = f.gun === 'shotgun';      // 阿慧 holds the shotgun low and fires it from the hip
  if (kind === POSE_WALK || kind === POSE_SPRINT) {
    const run = kind === POSE_SPRINT;
    const full = IN[I_SPEED] / f.cfg.walkFull;
    const m = full > 1 ? 1 : full < 0 ? 0 : full;
    // The legs of a gait: the hips swing as a sine, a knee lifts while its leg travels forward.
    const s = Math.sin(IN[I_PHASE]);
    const c = Math.cos(IN[I_PHASE]);
    const swing = (run ? 0.82 : 0.5) * m;
    const rest = 0.1 + (run ? 0.12 : 0.04) * m;
    const lift = (run ? 1.25 : 0.75) * m;
    T[P_LEG_L] = swing * s;
    T[P_KNEE_L] = rest + lift * (c > 0 ? c : 0);
    T[P_LEG_R] = -swing * s;
    T[P_KNEE_R] = rest + lift * (c < 0 ? -c : 0);
    T[P_LEG_L_OUT] = 0.04; T[P_LEG_R_OUT] = 0.04;
    T[P_Y] = (run ? 0.045 : 0.02) * m * Math.abs(s);
    T[P_LEAN] = run ? 0.1 + 0.2 * m : 0.05 + 0.04 * m;
    T[P_TWIST] = (run ? 0.16 : 0.07) * m * s;
    T[P_SWAY] = 0.03 * m * s;
    T[P_NOD] = run ? -0.12 * m : 0;
    gunAt(T, run ? f.port : f.carry);
    T[P_GY] += 0.012 * m * Math.sin(2 * IN[I_PHASE]);
    T[P_GYAW] += (run ? 0.1 : 0.04) * m * s;
    T[P_GROLL] += 0.05 * m * s;
    T[P_POLE_L] = run ? 0.5 : 0.25; T[P_POLE_R] = run ? 0.6 : 0.3;
  } else if (kind === POSE_AIM || kind === POSE_FIRE) {
    T[P_LEG_L] = 0.26; T[P_KNEE_L] = 0.26; T[P_LEG_R] = -0.17; T[P_KNEE_R] = 0.05;
    T[P_LEG_L_OUT] = 0.07; T[P_LEG_R_OUT] = 0.09;
    T[P_LEAN] = (hip ? 0.14 : 0.1) + 0.006 * breath;
    T[P_TWIST] = hip ? -0.3 : -0.5;
    T[P_LOOK] = hip ? 0.28 : 0.46;
    T[P_TILT] = hip ? 0 : 0.14;
    T[P_NOD] = hip ? 0.05 : 0.1;
    gunAt(T, f.aim);
    T[P_GY] += 0.003 * breath;
    T[P_POLE_L] = 0.35; T[P_POLE_R] = hip ? 0.5 : 0.9;
    T[P_AIM] = 1;
  } else if (kind === POSE_RELOAD) {
    // The left hand goes from the gun to the belt and back, once in a little over a second.
    const u = 0.5 - 0.5 * Math.cos(t * 5.6);
    T[P_LEG_L] = 0.06; T[P_LEG_R] = -0.06; T[P_KNEE_L] = 0.08; T[P_KNEE_R] = 0.08;
    T[P_LEG_L_OUT] = 0.05; T[P_LEG_R_OUT] = 0.05;
    T[P_LEAN] = 0.1; T[P_NOD] = 0.32; T[P_LOOK] = -0.1;
    gunAt(T, f.low);
    T[P_GROLL] += 0.08 * Math.sin(t * 5.6);
    T[P_LH_ON] = 1 - u;
    T[P_LHX] = -0.2; T[P_LHY] = 0.98; T[P_LHZ] = -0.1;
    T[P_POLE_L] = 0.6; T[P_POLE_R] = 0.5;
  } else if (kind === POSE_KNEEL) {
    // On the right knee beside somebody on the ground: the left hand is on them, the gun waits in the right.
    T[P_LEG_L] = 0.7; T[P_KNEE_L] = 1.5; T[P_LEG_R] = -0.9; T[P_KNEE_R] = 1.5;
    T[P_LEG_L_OUT] = 0.12; T[P_LEG_R_OUT] = 0.1;
    T[P_LEAN] = 0.42 + 0.02 * Math.sin(t * 4); T[P_TWIST] = 0.12; T[P_NOD] = 0.3;
    T[P_GX] = 0.27; T[P_GY] = -0.1; T[P_GZ] = -0.16; T[P_GPITCH] = -0.3; T[P_GYAW] = 0.3; T[P_GROLL] = 0.3;
    T[P_LH_ON] = 0;
    T[P_LHX] = -0.06; T[P_LHY] = 0.3 + 0.03 * Math.sin(t * 4); T[P_LHZ] = -0.6;
    T[P_POLE_L] = 0.4; T[P_POLE_R] = 0.5;
  } else if (kind === POSE_KICK) {
    // At something at their feet that will not let go: the right knee comes up, and the heel goes down on it,
    // twice while the work lasts, the second as it is done. The gun is held across the chest meanwhile.
    const u = (IN[I_WORK] * 2) % 1;
    const up = u < 0.6 ? 0.5 - 0.5 * Math.cos(Math.PI * u / 0.6) : u < 0.72 ? 1 - (u - 0.6) / 0.12 : 0;
    T[P_LEG_L] = -0.1; T[P_KNEE_L] = 0.2; T[P_LEG_L_OUT] = 0.08;
    T[P_LEG_R] = 0.72 + 0.6 * up; T[P_KNEE_R] = 0.12 + 1.6 * up; T[P_LEG_R_OUT] = 0.05;
    T[P_LEAN] = 0.02 - 0.16 * up; T[P_TWIST] = 0.12 * up; T[P_NOD] = 0.42;
    gunAt(T, f.port);
    T[P_POLE_L] = 0.7; T[P_POLE_R] = 0.8;
  } else if (kind === POSE_DOWN) {
    // On the ground, face down, dragging forward on the elbows; the gun is pulled along in the right hand.
    const s = Math.sin(IN[I_CRAWL]);
    const c = Math.cos(IN[I_CRAWL]);
    T[P_PITCH] = -1.47; T[P_Y] = DIM.thick + 0.02; T[P_BACK] = 0.85; T[P_ROLL] = 0.06 * s;
    T[P_LEAN] = -0.26 + 0.02 * breath; T[P_NOD] = -0.5; T[P_LOOK] = 0.12 * s; T[P_TWIST] = 0.1 * s;
    T[P_KNEE_L] = 0.12 + 0.3 * (s > 0 ? s : 0); T[P_LEG_L] = -0.5 * T[P_KNEE_L]; T[P_LEG_L_OUT] = 0.16 + 0.12 * (s > 0 ? s : 0);
    T[P_KNEE_R] = 0.12 + 0.3 * (s < 0 ? -s : 0); T[P_LEG_R] = -0.5 * T[P_KNEE_R]; T[P_LEG_R_OUT] = 0.16 + 0.12 * (s < 0 ? -s : 0);
    T[P_GGROUND] = 1;
    T[P_GX] = 0.33; T[P_GY] = 0.07; T[P_GZ] = -0.92 + 0.13 * c; T[P_GYAW] = 0.12; T[P_GROLL] = 1.4;
    T[P_LH_ON] = 0;
    T[P_LHX] = -0.26; T[P_LHY] = 0.05; T[P_LHZ] = -0.98 - 0.13 * c;
    T[P_POLE_L] = 1.6; T[P_POLE_R] = 1.6;
  } else if (kind === POSE_DEAD) {
    // Still; the gun lies where it fell. On the back, or, with a box on the back, on the face.
    const face = f.pack ? 1 : 0;
    T[P_PITCH] = face ? -1.5 : 1.5; T[P_Y] = DIM.thick; T[P_BACK] = face ? 0.85 : -0.85; T[P_ROLL] = 0.04;
    T[P_LEAN] = -0.04; T[P_LOOK] = 0.7; T[P_TILT] = face ? 0 : 0.2; T[P_NOD] = face ? 0.1 : -0.1;
    T[P_LEG_L_OUT] = 0.13; T[P_LEG_R_OUT] = 0.2;
    T[P_KNEE_L] = face ? 0.22 : 0.04; T[P_KNEE_R] = face ? 0.3 : 0.08;          // face down, the toes are let clear the ground
    T[P_LEG_L] = face ? -0.11 : 0; T[P_LEG_R] = face ? -0.15 : -0.04;
    T[P_GGROUND] = 1;
    T[P_GX] = 0.82; T[P_GY] = 0.05; T[P_GZ] = 0.02; T[P_GYAW] = 0.9; T[P_GROLL] = 1.5;
    T[P_LH_ON] = 0; T[P_RH_ON] = 0;
    T[P_LHX] = -0.62; T[P_LHY] = 0.05; T[P_LHZ] = face ? -0.5 : 0.36;
    T[P_RHX] = 0.56; T[P_RHY] = 0.05; T[P_RHZ] = face ? -0.9 : 0.2;
    T[P_POLE_L] = 1.2; T[P_POLE_R] = 1.2;
  } else if (kind === POSE_EASE || kind === POSE_GIVE) {
    // Among people, where nobody has to be ready for anything: the gun hangs from the right hand along the leg, muzzle
    // down. The left arm hangs too, or it holds something out (`give`: the scene that asks for it puts it there).
    T[P_LEG_L] = 0.06; T[P_LEG_R] = -0.05; T[P_KNEE_L] = 0.1; T[P_KNEE_R] = 0.05;
    T[P_LEG_L_OUT] = 0.06; T[P_LEG_R_OUT] = 0.06;
    T[P_LEAN] = 0.02 + 0.012 * breath; T[P_NOD] = 0.12;
    T[P_LOOK] = 0.08 * Math.sin(t * 0.37);
    T[P_GX] = 0.27; T[P_GY] = -0.18; T[P_GZ] = -0.02; T[P_GPITCH] = -1.42; T[P_GYAW] = 0.1; T[P_GROLL] = 0.2;
    T[P_LH_ON] = 0;
    if (kind === POSE_GIVE) { T[P_LHX] = 0; T[P_LHY] = 0.98 + 0.006 * breath; T[P_LHZ] = -0.48; T[P_LEAN] = 0.12; } else { T[P_LHX] = -0.27; T[P_LHY] = 0.78; T[P_LHZ] = -0.05; }
    T[P_POLE_L] = 0.3; T[P_POLE_R] = 0.35;
  } else if (kind === POSE_TEND) {
    // On one knee at somebody's foot with both hands free: the gun lies on the ground beside.
    T[P_LEG_L] = 0.7; T[P_KNEE_L] = 1.5; T[P_LEG_R] = -0.9; T[P_KNEE_R] = 1.5;
    T[P_LEG_L_OUT] = 0.12; T[P_LEG_R_OUT] = 0.1;
    T[P_LEAN] = 0.36 + 0.015 * breath; T[P_NOD] = 0.34;
    T[P_GGROUND] = 1; T[P_GX] = 0.5; T[P_GY] = 0.05; T[P_GZ] = 0.1; T[P_GYAW] = 0.3; T[P_GROLL] = 1.5;
    T[P_LH_ON] = 0; T[P_RH_ON] = 0;
    T[P_LHX] = -0.1; T[P_LHY] = 0.46 + 0.02 * Math.sin(t * 2.3); T[P_LHZ] = -0.56;
    T[P_RHX] = 0.09; T[P_RHY] = 0.44 + 0.02 * Math.sin(t * 2.3 + 1.4); T[P_RHZ] = -0.6;
    T[P_POLE_L] = 0.4; T[P_POLE_R] = 0.4;
  } else {
    // Standing, the gun at the low ready.
    T[P_LEG_L] = 0.05; T[P_LEG_R] = -0.05; T[P_KNEE_L] = 0.06; T[P_KNEE_R] = 0.06;
    T[P_LEG_L_OUT] = 0.05; T[P_LEG_R_OUT] = 0.05;
    T[P_LEAN] = 0.04 + 0.012 * breath;
    T[P_LOOK] = 0.12 * Math.sin(t * 0.37);
    gunAt(T, f.carry);
    T[P_GY] += 0.004 * breath;
    T[P_POLE_L] = 0.25; T[P_POLE_R] = 0.3;
  }
}

// ---- from a pose to bones ------------------------------------------------------------------

// Scratch of the arm solver: shoulder (0..2), hand (3..5), a direction and the elbow's side.
const V = new Float64Array(24);

/**
 * One arm from its shoulder to V[3..5] (a point in the world): the elbow bends in the plane the
 * pole V[6..8] picks, and a hand out of reach is reached toward. `upper` and `fore` are the two
 * bones; the figure's scale is IN's.
 */
function reach(upper, fore) {
  const B = BONES;
  const s = IN[I_SCALE];
  const a = DIM.upperArm * s;
  const b = (DIM.foreArm + DIM.palm) * s;
  const sx = B[upper + 9]; const sy = B[upper + 10]; const sz = B[upper + 11];
  let nx = V[3] - sx; let ny = V[4] - sy; let nz = V[5] - sz;
  let d = Math.sqrt(nx * nx + ny * ny + nz * nz);
  if (d < 1e-5) { nx = 0; ny = -1; nz = 0; d = 1e-5; } else { nx /= d; ny /= d; nz /= d; }
  const most = (a + b) * 0.999;
  const least = Math.abs(a - b) + 0.01;
  if (d > most) d = most; else if (d < least) d = least;
  // The pole, with what points along the arm taken out of it.
  let px = V[6]; let py = V[7]; let pz = V[8];
  const along = px * nx + py * ny + pz * nz;
  px -= along * nx; py -= along * ny; pz -= along * nz;
  let pl = Math.sqrt(px * px + py * py + pz * pz);
  if (pl < 1e-4) {                               // the arm points straight along the pole: any side will do
    px = nz; py = 0; pz = -nx;
    pl = Math.sqrt(px * px + pz * pz);
    if (pl < 1e-4) { px = 1; pz = 0; pl = 1; }
  }
  px /= pl; py /= pl; pz /= pl;
  const cosA = (a * a + d * d - b * b) / (2 * a * d);
  const sinA = Math.sqrt(cosA < 1 ? 1 - cosA * cosA : 0);
  const ex = sx + (nx * cosA + px * sinA) * a;
  const ey = sy + (ny * cosA + py * sinA) * a;
  const ez = sz + (nz * cosA + pz * sinA) * a;
  const hx = sx + nx * d; const hy = sy + ny * d; const hz = sz + nz * d;
  // The hinge: square to the arm's plane. Each bone's -Y runs down its limb.
  const xx = py * nz - pz * ny; const xy = pz * nx - px * nz; const xz = px * ny - py * nx;
  let ux = (sx - ex) / a; let uy = (sy - ey) / a; let uz = (sz - ez) / a;
  B[upper] = xx * s; B[upper + 1] = xy * s; B[upper + 2] = xz * s;
  B[upper + 3] = ux * s; B[upper + 4] = uy * s; B[upper + 5] = uz * s;
  B[upper + 6] = (xy * uz - xz * uy) * s; B[upper + 7] = (xz * ux - xx * uz) * s; B[upper + 8] = (xx * uy - xy * ux) * s;
  ux = (ex - hx) / b; uy = (ey - hy) / b; uz = (ez - hz) / b;
  B[fore] = xx * s; B[fore + 1] = xy * s; B[fore + 2] = xz * s;
  B[fore + 3] = ux * s; B[fore + 4] = uy * s; B[fore + 5] = uz * s;
  B[fore + 6] = (xy * uz - xz * uy) * s; B[fore + 7] = (xz * ux - xx * uz) * s; B[fore + 8] = (xx * uy - xy * ux) * s;
  B[fore + 9] = ex; B[fore + 10] = ey; B[fore + 11] = ez;
}

/** V[o..o+2] = bone * (x, y, z), the three taken from V[12..14]. */
function through(bone, o) {
  const B = BONES;
  const x = V[12]; const y = V[13]; const z = V[14];
  V[o] = B[bone] * x + B[bone + 3] * y + B[bone + 6] * z + B[bone + 9];
  V[o + 1] = B[bone + 1] * x + B[bone + 4] * y + B[bone + 7] * z + B[bone + 10];
  V[o + 2] = B[bone + 2] * x + B[bone + 5] * y + B[bone + 8] * z + B[bone + 11];
}

/** Build the bones of figure `f` from POSE and IN, and write what the shader and the glows read. */
function solve(f) {
  const P = POSE;
  const B = BONES;
  const J = JOINT;
  const d = DIM;
  const s = IN[I_SCALE];
  const yaw = IN[I_YAW];
  const sinYaw = Math.sin(yaw);
  const cosYaw = Math.cos(yaw);
  const aim = IN[I_AIM] * P[P_AIM];

  // Hip height follows the legs, so that the lower foot is on the ground.
  const hipL = P[P_LEG_L] + P[P_KNEE_L] * 0.5;
  const hipR = P[P_LEG_R] + P[P_KNEE_R] * 0.5;
  const dropL = d.thigh * Math.cos(hipL) + d.shin * Math.cos(hipL - P[P_KNEE_L]);
  const dropR = d.thigh * Math.cos(hipR) + d.shin * Math.cos(hipR - P[P_KNEE_R]);
  const hipY = (dropL > dropR ? dropL : dropR) + d.foot;

  const fx = IN[I_X]; const fy = IN[I_Y]; const fz = IN[I_Z];
  J[0] = fx + sinYaw * P[P_BACK] * s; J[1] = fy + P[P_Y] * s; J[2] = fz + cosYaw * P[P_BACK] * s;
  J[3] = P[P_PITCH]; J[4] = yaw; J[5] = P[P_ROLL];
  setBone(B_ROOT, B_IDENTITY);
  for (let i = 0; i < 9; i++) B[i] *= s;
  J[0] = 0; J[1] = hipY; J[2] = 0; J[3] = 0; J[4] = 0; J[5] = 0;
  setBone(B_PELVIS, B_ROOT);
  J[0] = 0; J[1] = d.waist; J[2] = 0; J[3] = -(P[P_LEAN] - 0.3 * aim); J[4] = P[P_TWIST]; J[5] = -P[P_SWAY];
  setBone(B_CHEST, B_PELVIS);
  J[0] = 0; J[1] = d.chest; J[2] = 0; J[3] = -(P[P_NOD] - 0.45 * aim); J[4] = P[P_LOOK]; J[5] = -P[P_TILT];
  setBone(B_HEAD, B_CHEST);
  J[0] = -d.hipHalf; J[1] = 0; J[2] = 0; J[3] = hipL; J[4] = 0; J[5] = -P[P_LEG_L_OUT];
  setBone(B_LEG_L, B_PELVIS);
  J[0] = 0; J[1] = -d.thigh; J[2] = 0; J[3] = -P[P_KNEE_L]; J[4] = 0; J[5] = 0;
  setBone(B_SHIN_L, B_LEG_L);
  J[0] = d.hipHalf; J[1] = 0; J[2] = 0; J[3] = hipR; J[4] = 0; J[5] = P[P_LEG_R_OUT];
  setBone(B_LEG_R, B_PELVIS);
  J[0] = 0; J[1] = -d.thigh; J[2] = 0; J[3] = -P[P_KNEE_R]; J[4] = 0; J[5] = 0;
  setBone(B_SHIN_R, B_LEG_R);

  // The gun: its pivot stands off the chest's root (or the ground), turned in the figure's frame.
  const g = P[P_GGROUND];
  const ax = B[B_CHEST + 9] + (fx - B[B_CHEST + 9]) * g;
  const ay = B[B_CHEST + 10] + (fy - B[B_CHEST + 10]) * g;
  const az = B[B_CHEST + 11] + (fz - B[B_CHEST + 11]) * g;
  const gx = P[P_GX] * s; const gy = P[P_GY] * s; const gz = P[P_GZ] * s;
  J[0] = ax + cosYaw * gx + sinYaw * gz; J[1] = ay + gy; J[2] = az - sinYaw * gx + cosYaw * gz;
  J[3] = P[P_GPITCH] + aim; J[4] = yaw + P[P_GYAW]; J[5] = P[P_GROLL];
  setBone(B_GUN, B_IDENTITY);
  for (let i = 0; i < 9; i++) B[B_GUN + i] *= s;
  const q = P[P_GQ];                   // the grip is this far in front of the pivot (the gun's +Z points back)
  B[B_GUN + 9] -= B[B_GUN + 6] * q; B[B_GUN + 10] -= B[B_GUN + 7] * q; B[B_GUN + 11] -= B[B_GUN + 8] * q;

  // The arms reach for the gun, or for where the pose has a free hand.
  // Left: shoulder, target, pole (down, out to its side by P_POLE_L, a little back).
  V[12] = -d.shoulderHalf; V[13] = d.shoulderY; V[14] = 0;
  through(B_CHEST, 0);
  B[B_ARM_L + 9] = V[0]; B[B_ARM_L + 10] = V[1]; B[B_ARM_L + 11] = V[2];
  V[12] = f.fore[0]; V[13] = f.fore[1]; V[14] = f.fore[2];
  through(B_GUN, 15);
  let on = P[P_LH_ON];
  let hx = P[P_LHX] * s; let hy = P[P_LHY] * s; let hz = P[P_LHZ] * s;
  V[3] = (fx + cosYaw * hx + sinYaw * hz) * (1 - on) + V[15] * on;
  V[4] = (fy + hy) * (1 - on) + V[16] * on;
  V[5] = (fz - sinYaw * hx + cosYaw * hz) * (1 - on) + V[17] * on;
  let out = -(0.25 + P[P_POLE_L]);
  V[6] = B[B_CHEST] * out - B[B_CHEST + 3] + B[B_CHEST + 6] * 0.3;
  V[7] = B[B_CHEST + 1] * out - B[B_CHEST + 4] + B[B_CHEST + 7] * 0.3;
  V[8] = B[B_CHEST + 2] * out - B[B_CHEST + 5] + B[B_CHEST + 8] * 0.3;
  reach(B_ARM_L, B_FORE_L);
  // Right.
  V[12] = d.shoulderHalf; V[13] = d.shoulderY; V[14] = 0;
  through(B_CHEST, 0);
  B[B_ARM_R + 9] = V[0]; B[B_ARM_R + 10] = V[1]; B[B_ARM_R + 11] = V[2];
  on = P[P_RH_ON];
  hx = P[P_RHX] * s; hy = P[P_RHY] * s; hz = P[P_RHZ] * s;
  V[3] = (fx + cosYaw * hx + sinYaw * hz) * (1 - on) + B[B_GUN + 9] * on;
  V[4] = (fy + hy) * (1 - on) + B[B_GUN + 10] * on;
  V[5] = (fz - sinYaw * hx + cosYaw * hz) * (1 - on) + B[B_GUN + 11] * on;
  out = 0.25 + P[P_POLE_R];
  V[6] = B[B_CHEST] * out - B[B_CHEST + 3] + B[B_CHEST + 6] * 0.3;
  V[7] = B[B_CHEST + 1] * out - B[B_CHEST + 4] + B[B_CHEST + 7] * 0.3;
  V[8] = B[B_CHEST + 2] * out - B[B_CHEST + 5] + B[B_CHEST + 8] * 0.3;
  reach(B_ARM_R, B_FORE_R);

  // What the shader reads: three rows a bone.
  const U = f.bones;
  for (let b = 0, o = 0; b < SQUAD_BONES * 12; b += 12, o += 12) {
    U[o] = B[b]; U[o + 1] = B[b + 3]; U[o + 2] = B[b + 6]; U[o + 3] = B[b + 9];
    U[o + 4] = B[b + 1]; U[o + 5] = B[b + 4]; U[o + 6] = B[b + 7]; U[o + 7] = B[b + 10];
    U[o + 8] = B[b + 2]; U[o + 9] = B[b + 5]; U[o + 10] = B[b + 8]; U[o + 11] = B[b + 11];
  }
  // Where the two lamps and the muzzle are in the world.
  const W = f.places;
  V[12] = f.lamp[0]; V[13] = f.lamp[1]; V[14] = f.lamp[2];
  through(B_CHEST, 18);
  W[0] = V[18]; W[1] = V[19]; W[2] = V[20];
  V[12] = f.back[0]; V[13] = f.back[1]; V[14] = f.back[2];
  through(B_CHEST, 18);
  W[3] = V[18]; W[4] = V[19]; W[5] = V[20];
  V[12] = f.muzzle[0]; V[13] = f.muzzle[1]; V[14] = f.muzzle[2];
  through(B_GUN, 18);
  W[6] = V[18]; W[7] = V[19]; W[8] = V[20];
}

// What solve() asks of a figure that has no gun and no lamp.
const NOTHING = new Float64Array(3);
const CHANNELS = {
  lean: P_LEAN, twist: P_TWIST, sway: P_SWAY, nod: P_NOD, look: P_LOOK, tilt: P_TILT,
  legL: P_LEG_L, legLOut: P_LEG_L_OUT, kneeL: P_KNEE_L, legR: P_LEG_R, legROut: P_LEG_R_OUT, kneeR: P_KNEE_R,
  lhx: P_LHX, lhy: P_LHY, lhz: P_LHZ, rhx: P_RHX, rhy: P_RHY, rhz: P_RHZ, poleL: P_POLE_L, poleR: P_POLE_R,
  // What it holds stands where a gun would, off the chest: its place, how it is turned, and which hand is on it.
  gx: P_GX, gy: P_GY, gz: P_GZ, gpitch: P_GPITCH, gyaw: P_GYAW, groll: P_GROLL, onL: P_LH_ON, onR: P_RH_ON,
};

/** How high the hips of a figure in this pose are over the ground under it, for a scale of 1 (as solve() has it). */
function hipsOf(pose) {
  const drop = (leg, knee) => { const hip = leg + knee * 0.5; return DIM.thigh * Math.cos(hip) + DIM.shin * Math.cos(hip - knee); };
  return Math.max(drop(pose.legL || 0, pose.kneeL || 0), drop(pose.legR || 0, pose.kneeR || 0)) + DIM.foot;
}

/**
 * The bones of a figure without a gun, in a pose given by the names of CHANNELS (what is left out is 0), into
 * `bones` (three rows a bone, as the shader reads them). at: {x, y, z, yaw, scale}, the ground under it.
 * fore: where the left hand is on what it holds (the right one has its origin).
 */
function poseBones(bones, at, pose, fore = NOTHING) {
  POSE.fill(0);
  for (const name in pose) POSE[CHANNELS[name]] = pose[name];
  IN.fill(0);
  IN[I_X] = at.x; IN[I_Y] = at.y; IN[I_Z] = at.z; IN[I_YAW] = at.yaw; IN[I_SCALE] = at.scale;
  BARE.bones = bones;
  BARE.fore = fore;
  solve(BARE);
}
const BARE = { bones: null, places: new Float64Array(9), lamp: NOTHING, back: NOTHING, muzzle: NOTHING, fore: NOTHING };

/**
 * What another figure of this kind is made of (src/campaign/villagers.js): the shapes, the bones by name, the body
 * every one has, and how its parts are baked, its bones bent and its vertices moved by them.
 */
export const FIGURE_KIT = {
  SKIN, DIM, bones: SQUAD_BONES,
  on: { pelvis: B_PELVIS, chest: B_CHEST, head: B_HEAD, armL: B_ARM_L, armR: B_ARM_R, foreL: B_FORE_L, foreR: B_FORE_R, legL: B_LEG_L, legR: B_LEG_R, shinL: B_SHIN_L, shinR: B_SHIN_R, held: B_GUN },
  addBody, bake: bakeParts, pose: poseBones, hips: hipsOf,
  /** Its material and the one that writes its shadow's depth both read `bones` (Float32Array of 12 a bone). */
  withBones: (material, bones, key) => withBones(material, bones, key),
};

// =============================================================================================
// 4. Materials
// =============================================================================================

const BONE_VERTEX = `
	vec3 transformed = vec3( position );
	{
		int squadRow = int( squadBone + 0.5 ) * 3;
		vec4 squadPoint = vec4( position, 1.0 );
		transformed = vec3( dot( squadBones[ squadRow ], squadPoint ), dot( squadBones[ squadRow + 1 ], squadPoint ), dot( squadBones[ squadRow + 2 ], squadPoint ) );
	}
`;

/** Move every vertex by its bone: for the lit material and for the one that writes a shadow's depth. */
function withBones(material, bones, key) {
  const before = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    shader.uniforms.squadBones = { value: bones };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nattribute float squadBone;\nuniform vec4 squadBones[ ${SQUAD_BONES * 3} ];`)
      .replace('#include <begin_vertex>', BONE_VERTEX);
  };
  material.customProgramCacheKey = () => key;
  return material;
}

/**
 * Cloth, skin and steel: lit like everything else in the street, flat-shaded like the infected.
 * A part of its own colour is always given back (`floor`), so that a companion in the dark is a
 * dim figure and not a hole, and facets seen edge-on catch a little warm light (`rim`).
 */
function makeBodyMaterial(bones, cfg) {
  const material = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  material.name = 'squad:body';
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      `#include <emissivemap_fragment>
      float squadRim = 1.0 - abs( dot( normalize( vViewPosition ), normal ) );
      totalEmissiveRadiance += diffuseColor.rgb * ${cfg.floor.toFixed(3)} + vec3( 0.11, 0.09, 0.06 ) * ( ${cfg.rim.toFixed(3)} * squadRim * squadRim * squadRim );`,
    );
  };
  return withBones(material, bones, `squad-body:${cfg.floor}:${cfg.rim}`);
}

function makeDepthMaterial(bones) {
  const material = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  material.name = 'squad:depth';
  return withBones(material, bones, 'squad-depth');
}

/**
 * The glows: a point each, drawn as a round spot that is brightest in the middle. Unlit, outside
 * the fog. Its rim is added to the picture; its middle covers what is behind it, so that a lamp
 * keeps its own colour before a pale jacket or a lit wall and does not wash out to white. A spot
 * is `across` metres wide where it is, never smaller on the screen than uMinPx pixels (as it
 * shrinks to that, the whole spot fills with its middle's light, so a lamp far away is a small
 * bright dot), never larger than uMaxPx. It is tested against the depth of a point uBias metres
 * nearer the eye, so that the hands and the gun before a chest do not put the lamp out, and a
 * wall does.
 */
function makeGlowMaterial(cfg) {
  const material = new THREE.ShaderMaterial({
    name: 'squad:glow',
    uniforms: {
      uHeight: { value: 720 }, uMinPx: { value: cfg.lamp.minPx }, uMaxPx: { value: cfg.lamp.maxPx }, uBias: { value: cfg.lamp.bias },
    },
    vertexShader: `
      attribute vec3 glow;
      attribute float across;
      uniform float uHeight;
      uniform float uMinPx;
      uniform float uMaxPx;
      uniform float uBias;
      varying vec3 vGlow;
      varying float vSharp;
      void main() {
        vec4 mv = modelViewMatrix * vec4( position, 1.0 );
        gl_Position = projectionMatrix * mv;
        vec4 nearer = projectionMatrix * vec4( mv.xy, mv.z + uBias, 1.0 );
        if ( nearer.w > 0.0 ) gl_Position.z = nearer.z / nearer.w * gl_Position.w;
        float px = across * uHeight * 0.5 * projectionMatrix[ 1 ][ 1 ] / max( 0.05, - mv.z );
        vSharp = clamp( ( px - uMinPx ) / ( uMinPx * 3.0 ), 0.0, 1.0 );
        vGlow = glow;
        gl_PointSize = clamp( px, uMinPx, uMaxPx );
      }`,
    fragmentShader: `
      varying vec3 vGlow;
      varying float vSharp;
      void main() {
        vec2 p = gl_PointCoord * 2.0 - 1.0;
        float r2 = dot( p, p );
        if ( r2 > 1.0 ) discard;
        float edge = 1.0 - r2;
        float core = exp( - r2 * mix( 2.2, 26.0, vSharp ) );
        float halo = edge * edge * mix( 0.0, 0.22, vSharp );
        float lit = min( 1.0, max( vGlow.r, max( vGlow.g, vGlow.b ) ) );
        gl_FragColor = vec4( vGlow * ( core + halo ) * edge, core * edge * lit );
        #include <colorspace_fragment>
      }`,
    // colour + what is behind * (1 - cover): added at the rim, covering in the middle.
    blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    premultipliedAlpha: true, depthWrite: false, depthTest: true, transparent: true, fog: false, toneMapped: false,
  });
  return material;
}

// =============================================================================================
// 5. The look
// =============================================================================================

/**
 * @param {object} target  the scene (or any THREE.Object3D) the companions are drawn in, or the
 *   game's shared context: then `target.scene`, `target.config` and, for shadows, `target.quality`
 *   and `target.events` are used
 * @param {{parent?: THREE.Object3D, config?: object, ids?: string[], shadows?: boolean}} [options]
 *   parent: what the look's group hangs under (default: the scene; something that is not moved
 *   or turned, because set() speaks of places in the world). config: the numbers of
 *   CONFIG.campaign.squadLook. ids: who is drawn, in order (default SQUAD_IDS). shadows: whether
 *   the figures cast shadows (default: what the context's picture quality says, else false)
 * @returns
 *   set(i, state)     where companion i is and what they do, once a frame. state: {x, y, z (the
 *                     ground under them), yaw (0 faces -Z, as the player's), pose (one of
 *                     SQUAD_POSES), speed (m/s over the ground, for the stride), aim (pitch of
 *                     the gun in the poses that aim, + up), t (seconds on the game's clock: the
 *                     cycles and the blend from the last pose are read from it), firing (true in
 *                     the frame a shot leaves: a recoil and a flash at the muzzle), lamp (false or
 *                     0 to put the lamp out, a number up to 1 to dim it; lit when absent), snap
 *                     (true: take the pose at once, for somebody who was put somewhere else), work
 *                     (0 to 1: how much of a kick is done; absent in every other pose)}.
 *                     A pose passes into the next in `blend` seconds; the first call, a call after
 *                     'away' and a call whose t is not within `snap` seconds after the last take
 *                     the pose at once
 *   show(i, on)       draw companion i or not; the next set() takes its pose at once
 *   muzzle(i, out)    out.x, .y, .z: where the gun's muzzle was at the last set(); returns out
 *   lampPlace(i, out) the same for the chest lamp
 *   backPlace(i, out) the same for the lamp on the back
 *   shadows(on)       whether the figures cast shadows
 *   stats()           {drawCalls, triangles, points, lights, textures, figures: [{id, triangles,
 *                     vertices, parts}]}: what three companions in view add to a frame
 *   dispose()         take everything out of the scene and free it; the look is dead afterwards
 *   group, ids, figures [{id, gun, mesh, bones, colour, parts, triangles}], glows (the points)
 */
export function createSquadLook(target, options = {}) {
  const ctx = target && target.isObject3D ? null : target;
  const scene = ctx ? ctx.scene : target;
  const cfg = options.config || (ctx && ctx.config && ctx.config.campaign && ctx.config.campaign.squadLook) || CONFIG.campaign.squadLook;
  const ids = options.ids || SQUAD_IDS;
  const parent = options.parent || scene;

  const group = new THREE.Group();
  group.name = 'squad:look';
  group.matrixAutoUpdate = false;

  const tint = new THREE.Color();
  const figures = ids.map((id, index) => {
    const spec = FIGURES[id];
    if (!spec) throw new Error(`squad look: nobody is called "${id}"`);
    const gun = GUNS[spec.gun];
    const lampHex = cfg.colours[id];
    const baked = bakeFigure(id, lampHex);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(baked.position, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(baked.colour, 3));
    geometry.setAttribute('squadBone', new THREE.BufferAttribute(baked.bone, 1));
    // The vertices are in bone space: what the camera is asked is this sphere, moved by set().
    geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), cfg.cull);
    const bones = new Float32Array(SQUAD_BONES * 12);
    for (let b = 0; b < SQUAD_BONES * 12; b += 12) { bones[b] = 1; bones[b + 5] = 1; bones[b + 10] = 1; }
    const material = makeBodyMaterial(bones, cfg);
    const depthMaterial = makeDepthMaterial(bones);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = `squad:${id}`;
    mesh.matrixAutoUpdate = false;
    mesh.customDepthMaterial = depthMaterial;
    mesh.receiveShadow = false;
    mesh.raycast = () => {};         // nobody is hit through THREE.Raycaster
    mesh.visible = false;            // until the first set()
    group.add(mesh);
    tint.set(lampHex);
    return {
      id, index, gun: spec.gun, mesh, geometry, material, depthMaterial, bones, cfg,
      triangles: baked.triangles, parts: baked.parts, colour: lampHex,
      rgb: new Float64Array([tint.r, tint.g, tint.b]),
      lamp: Float64Array.from(spec.lamp), back: Float64Array.from(spec.back),
      muzzle: Float64Array.from(gun.muzzle), fore: Float64Array.from(gun.fore),
      carry: Float64Array.from(gun.carry), aim: Float64Array.from(gun.aim), port: Float64Array.from(gun.port), low: Float64Array.from(gun.low),
      scale: spec.scale, seed: index * 2.1, pack: !!spec.pack,
      pose: new Float64Array(P_SIZE), from: new Float64Array(P_SIZE), mem: new Float64Array(M_SIZE), places: new Float64Array(9),
      shown: true,
    };
  });

  // ---- the glows: chest lamp, back lamp and muzzle flash of each, one set of points ----
  const count = figures.length * 3;
  const glowGeometry = new THREE.BufferGeometry();
  const glowAt = new THREE.BufferAttribute(new Float32Array(count * 3), 3);
  const glowRgb = new THREE.BufferAttribute(new Float32Array(count * 3), 3);
  const glowAcross = new Float32Array(count);
  for (let i = 0; i < figures.length; i++) {
    glowAcross[i * 3] = cfg.lamp.size; glowAcross[i * 3 + 1] = cfg.lamp.back; glowAcross[i * 3 + 2] = cfg.lamp.flash;
  }
  glowAt.setUsage(THREE.DynamicDrawUsage);
  glowRgb.setUsage(THREE.DynamicDrawUsage);
  glowGeometry.setAttribute('position', glowAt);
  glowGeometry.setAttribute('glow', glowRgb);
  glowGeometry.setAttribute('across', new THREE.BufferAttribute(glowAcross, 1));
  glowGeometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1);
  const glowMaterial = makeGlowMaterial(cfg);
  const glows = new THREE.Points(glowGeometry, glowMaterial);
  glows.name = 'squad:glows';
  glows.matrixAutoUpdate = false;
  glows.raycast = () => {};
  glows.visible = false;
  const bufferSize = new THREE.Vector2();
  glows.onBeforeRender = (renderer) => {
    renderer.getDrawingBufferSize(bufferSize);
    glowMaterial.uniforms.uHeight.value = bufferSize.y;
    const ratio = renderer.getPixelRatio();
    glowMaterial.uniforms.uMinPx.value = cfg.lamp.minPx * ratio;
    glowMaterial.uniforms.uMaxPx.value = cfg.lamp.maxPx * ratio;
  };
  group.add(glows);
  parent.add(group);

  let disposed = false;
  let castShadows = false;
  function shadows(on) {
    castShadows = !!on;
    for (const f of figures) f.mesh.castShadow = castShadows;
  }
  const followQuality = () => shadows(!!(ctx.quality && ctx.quality.shadows));
  let unfollow = null;
  if (options.shadows !== undefined) shadows(options.shadows);
  else if (ctx && ctx.quality) {
    followQuality();
    if (ctx.events && ctx.events.on) unfollow = ctx.events.on('quality:change', followQuality);
  }

  /** The sphere the points are culled by: round every companion that is drawn. */
  function boundGlows() {
    let n = 0;
    let minX = Infinity; let minY = Infinity; let minZ = Infinity;
    let maxX = -Infinity; let maxY = -Infinity; let maxZ = -Infinity;
    for (let i = 0; i < figures.length; i++) {
      const f = figures[i];
      if (!f.mesh.visible) continue;
      const m = f.mem;
      n += 1;
      if (m[M_X] < minX) minX = m[M_X];
      if (m[M_X] > maxX) maxX = m[M_X];
      if (m[M_Y] < minY) minY = m[M_Y];
      if (m[M_Y] > maxY) maxY = m[M_Y];
      if (m[M_Z] < minZ) minZ = m[M_Z];
      if (m[M_Z] > maxZ) maxZ = m[M_Z];
    }
    glows.visible = n > 0;
    if (n === 0) return;
    const sphere = glowGeometry.boundingSphere;
    sphere.center.x = (minX + maxX) / 2; sphere.center.y = (minY + maxY) / 2 + 0.9; sphere.center.z = (minZ + maxZ) / 2;
    const dx = maxX - minX; const dy = maxY - minY; const dz = maxZ - minZ;
    sphere.radius = Math.sqrt(dx * dx + dy * dy + dz * dz) / 2 + cfg.cull;
  }

  function hide(f) {
    f.mesh.visible = false;
    f.mem[M_SEEN] = 0;
    const rgb = glowRgb.array;
    const o = f.index * 9;
    for (let k = 0; k < 9; k++) rgb[o + k] = 0;
    glowRgb.needsUpdate = true;
    boundGlows();
  }

  function set(i, state) {
    const f = figures[i];
    if (!f || disposed) return;
    const known = POSE_INDEX[state.pose];
    const kind = known === undefined ? POSE_STAND : known;
    if (kind === POSE_AWAY || !f.shown) { if (f.mesh.visible || f.mem[M_SEEN] !== 0) hide(f); return; }
    const m = f.mem;
    IN[I_X] = +state.x || 0; IN[I_Y] = +state.y || 0; IN[I_Z] = +state.z || 0;
    IN[I_YAW] = +state.yaw || 0; IN[I_SPEED] = +state.speed || 0; IN[I_AIM] = +state.aim || 0; IN[I_T] = +state.t || 0;
    IN[I_SEED] = f.seed; IN[I_SCALE] = f.scale; IN[I_WORK] = +state.work || 0;
    let dt = IN[I_T] - m[M_T];
    const snap = m[M_SEEN] === 0 || state.snap === true || !(dt >= 0) || dt > cfg.snap;
    if (snap) dt = 0;
    // The cycles go on by the ground covered, so that a foot is not seen to slide much.
    m[M_PHASE] = (m[M_PHASE] + TAU * IN[I_SPEED] * dt / (cfg.stride.base + cfg.stride.perSpeed * IN[I_SPEED])) % TAU;
    m[M_CRAWL] = (m[M_CRAWL] + TAU * IN[I_SPEED] * dt / cfg.stride.crawl) % TAU;
    IN[I_PHASE] = m[M_PHASE]; IN[I_CRAWL] = m[M_CRAWL];
    if (snap) { m[M_KICK] = 0; m[M_FLASH] = 0; }
    if (state.firing === true || (kind === POSE_FIRE && (snap || m[M_POSE] !== POSE_FIRE))) {
      m[M_KICK] = 1; m[M_FLASH] = 1;
    } else {
      m[M_KICK] *= Math.exp(-dt / cfg.recoil.time);
      m[M_FLASH] = m[M_FLASH] - dt / cfg.lamp.flashTime;
      if (m[M_FLASH] < 0) m[M_FLASH] = 0;
    }
    // A pose passes into the next in cfg.blend seconds: from what the figure was doing when the
    // new one was asked for, eased at both ends. After that the figure is exactly its pose, so a
    // stride is not smoothed away.
    const own = f.pose;
    if (snap) m[M_PASS] = 1;
    else if (kind !== m[M_POSE]) { f.from.set(own); m[M_PASS] = 0; }
    m[M_PASS] += dt / cfg.blend;
    if (m[M_PASS] > 1) m[M_PASS] = 1;
    m[M_T] = IN[I_T]; m[M_SEEN] = 1; m[M_POSE] = kind;
    m[M_X] = IN[I_X]; m[M_Y] = IN[I_Y]; m[M_Z] = IN[I_Z];

    poseOf(f, kind);
    const w = m[M_PASS] * m[M_PASS] * (3 - 2 * m[M_PASS]);
    const from = f.from;
    for (let c = 0; c < P_SIZE; c++) own[c] = from[c] + (TARGET[c] - from[c]) * w;
    POSE.set(own);
    const kick = m[M_KICK];
    POSE[P_GZ] += cfg.recoil.back * kick;
    POSE[P_GPITCH] += cfg.recoil.rise * kick;
    POSE[P_LEAN] -= cfg.recoil.rock * kick;
    solve(f);

    f.mesh.visible = true;
    const centre = f.geometry.boundingSphere.center;
    centre.x = IN[I_X]; centre.y = IN[I_Y] + 0.9 * f.scale; centre.z = IN[I_Z];

    const lamp = state.lamp;
    const level = lamp === undefined || lamp === true ? 1 : lamp === false ? 0 : lamp > 1 ? 1 : lamp > 0 ? +lamp : 0;
    const at = glowAt.array;
    const rgb = glowRgb.array;
    const W = f.places;
    const o = i * 9;
    for (let k = 0; k < 9; k++) at[o + k] = W[k];
    const front = cfg.lamp.gain * level;
    const rear = cfg.lamp.backGain * level;
    const flash = cfg.lamp.flashGain * m[M_FLASH];
    rgb[o] = f.rgb[0] * front; rgb[o + 1] = f.rgb[1] * front; rgb[o + 2] = f.rgb[2] * front;
    rgb[o + 3] = f.rgb[0] * rear; rgb[o + 4] = f.rgb[1] * rear; rgb[o + 5] = f.rgb[2] * rear;
    rgb[o + 6] = flash; rgb[o + 7] = flash * 0.78; rgb[o + 8] = flash * 0.42;
    glowAt.needsUpdate = true;
    glowRgb.needsUpdate = true;
    boundGlows();
  }

  function show(i, on) {
    const f = figures[i];
    if (!f || disposed) return;
    f.shown = !!on;
    if (!f.shown) hide(f);
  }

  function place(i, out, o) {
    const f = figures[i];
    if (!f) return out;
    out.x = f.places[o]; out.y = f.places[o + 1]; out.z = f.places[o + 2];
    return out;
  }

  function stats() {
    let triangles = 0;
    const list = figures.map((f) => {
      triangles += f.triangles;
      return { id: f.id, triangles: f.triangles, vertices: f.triangles * 3, parts: f.parts.length };
    });
    return { drawCalls: figures.length + 1, triangles, points: count, lights: 0, textures: 0, figures: list };
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    if (unfollow) unfollow();
    if (group.parent) group.parent.remove(group);
    for (const f of figures) {
      group.remove(f.mesh);
      f.geometry.dispose();
      f.material.dispose();
      f.depthMaterial.dispose();
      f.mesh.customDepthMaterial = undefined;
    }
    group.remove(glows);
    glowGeometry.dispose();
    glowMaterial.dispose();
  }

  return {
    group, ids, figures, glows,
    set, show, shadows, stats, dispose,
    muzzle: (i, out) => place(i, out, 6),
    lampPlace: (i, out) => place(i, out, 0),
    backPlace: (i, out) => place(i, out, 3),
  };
}
