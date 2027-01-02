// The horde: zombie simulation, AI, procedural animation, instanced rendering and hit testing.
//
// Layout of this file
//   1. shared geometry + materials   seven InstancedMeshes draw every zombie, corpse, chunk and glob
//   2. skeleton maths                3x4 affine matrices in one flat scratch array
//   3. rigs                          per-type proportions, body parts and palettes; 3b: the three of the journey
//   4. poses                         procedural animation (locomotion, actions, flinch, rise, death)
//   5. createZombies(ctx)            pools, AI, combat, rendering
//
// Model space: a zombie faces -Z (yaw 0), +X is its right hand, +Y is up. Rigs are authored in
// "base metres" for a 1.8 m humanoid and multiplied by the archetype's `scale` at the root.
import * as THREE from 'three';
import {
  TAU, clamp, clamp01, damp, smoothstep, angleDelta, wrapAngle,
  explosionFalloff, blastCoverHeight, blastSheltered, raySphere, rayCylinderY, rayAABB, resolveCircleAABB, segmentNearAABB, segmentHitsAABB, givesWay, holdsUp,
} from './mathutil.js';
import { MUZZLE_REFLASH } from './effects.js';
import { summonCount } from './waves.js';
import { isUnder } from './minds.js';

const HALF_PI = Math.PI / 2;

// ---- capacities (everything is pooled) ----------------------------------------------------
const ALIVE_CAP = 80;
const CORPSE_SOFT_CAP = 18;   // above this the oldest bodies start sinking early
const CORPSE_HARD_CAP = 28;
const BODY_CAP = ALIVE_CAP + CORPSE_HARD_CAP;
const CHUNK_CAP = 240;
const GLOB_CAP = 16;
const PREY_CAP = 8;               // the most survivors a zombie chooses among (a squad is four)
const MOUND_CAP = 48;

// ---- behaviour tuning that is not part of CONFIG -------------------------------------------
const DIRECT_RANGE = 9;           // inside this range zombies walk straight in when no prop stands in the way
const WAY_MARGIN = 0.3;           // m to either side of the straight line to its prey that has to be clear of props for that: less than the thinnest body, so a zombie that slides along a prop still walks straight at prey leaning on the same prop
const MELEE_TRIGGER = 0.92;       // fraction of its attack range at which a zombie starts a swing
const MELEE_SLACK = 0.35;         // extra reach granted when the swing lands
const MELEE_ARC = 1.0;            // half-angle (rad) in front of the zombie that a swing covers
const LUNGE_SPEED = 1.6;          // forward shove (m/s, decays) as a swing lands
const SEPARATION_RATE = 16;       // 1/s: how quickly overlapping zombies are eased apart
const SEPARATION_MAX_STEP = 0.12; // m per frame, keeps freshly spawned overlaps from popping
const PLAYER_SHARE = 0.4;         // zombies take 40% of a zombie-vs-player overlap, the player 60%
const PLAYER_MAX_OVERLAP = 0.05;  // deeper overlaps (crowd squeeze) are resolved by the zombie alone
const ARRIVE_DIST = 0.45;         // zombies slow down over this distance so they stop at arm's length
const PERSONAL_SPACE = 0.1;       // m inside its stop distance before a zombie is eased back out
const PERSONAL_SPACE_RATE = 6;    // 1/s
const KNOCK_DECAY = 6;
const KNOCK_MAX = 7;
const FLASH_TIME = 0.12;
// A hit turns the whole body white, and a body close up fills much of the picture, so rapid fire
// must not make it strobe. Bullets flash a body at most once per MUZZLE_REFLASH: on the very
// rounds whose muzzle light flashes, which effects.js rations by that number in the same way, so
// that the two together flash no more often than either alone. A round fired sooner leaves a
// faint glow on the body it hits, steady for as long as the hits keep coming.
const FLASH_GLOW = 0.2;           // flash level of that glow: too faint to be a flash itself, even by muzzle light
const FLASH_GLOW_HOLD = 0.16;     // s the glow outlasts a hit (longer than the pistol's and the rifle's cycle)
const GROAN_RANGE = 30;
const GROAN_TIME = 0.9;
const SPITTER_HOLD_RANGE = 11;    // spitters with a clear view stop advancing inside this range
const SPIT_LEAD = 0.75;           // fraction of the player's velocity the glob is aimed ahead by
const GLOB_GRAVITY = 13;
const GLOB_RADIUS = 0.17;
const SPLASH_DAMAGE_MUL = 0.5;    // standing in the splash hurts less than a direct hit
const CHUNK_GRAVITY = 17;
const FALL_TIME = 0.6;
const SINK_TIME = 2;
const EXPLODER_CHAIN_DELAY = 0.14; // exploders killed by a blast go off a beat later
const EXPLODER_SCRAPS = 12;       // loose pieces thrown in place of an exploder's burst belly and shoulders
const STUCK_WINDOW = 1;           // seconds per progress sample
const STUCK_SIDESTEP_AFTER = 2;   // samples without progress before trying to go around
const STUCK_FLIP_AFTER = 4;       // ...before trying the other side
const STUCK_REEMERGE_AFTER = 6;   // samples of being held in place before burrowing to a fresh spawn point
const REEMERGE_DRAWS = 4;         // draws for a fresh spawn point clear of the drums before it stays where it is
const STUCK_CLEAR_GAIN = 0.9;     // m of path gained that frees a sidestepping zombie (just short of a nav cell)
const QUEUE_DEPTH = 12;           // bodies deep that the queue at the prey reaches back
const PATH_LEVEL = 0.75;          // m of path to the prey within which two zombies count as level
const ROUND_AHEAD = 0.25;         // m short of touching within which a zombie on its way minds the bodies in it and beside it, at the least...
const ROUND_TIME = 0.3;           // ...and s of its own stride, for one that is faster: it steers round them from that far off
const ROUND_GAIN = 0.25;          // share of its own speed by which a zombie has to be closing on a body for that body to be in its way: one that keeps nearly its pace is followed
const ROUND_BRAKE = 8;            // 1/s: a zombie closes on a body in its way no faster than this times the room left
const VEER_OUT = 4;               // rad/s at which a zombie turns off its way to get round a body...
const VEER_BACK = 1.2;            // ...and at which it comes back to it: too slowly to weave from one body to the next
const ROUND_MAX = 2;              // rad: a zombie turns no farther than this off its way to get round a body that stands...
const ROUND_PASS = 1.2;           // ...and no farther than this to pass one that is on its way too
const ROUND_ROOM = 0.9;           // m of open ground ahead of the turn a zombie takes to go round a body on that side: a body's width and a little
const ROUND_GRAZE = 0.5;          // share of its radius that a prop may come to that ground: a turn along a prop's face is open, one into it is not
const ROUND_BESIDE = 1.05;        // rad to either side of a body that is not in its way that a turn keeps clear of
const SPAN_CAP = 16;              // bodies round a zombie that the turn past them is reckoned from; past that, one in its way takes the last one's place
const ROUND_SWITCH = 0.6;         // rad by which the other side has to be the shorter way round before it changes sides
const VIEW_RANGE = 30;            // m within which the player would see a zombie vanish
const QUEUE_SLACK = 0.06;         // m of overlap with the zombie ahead at which a queueing one stops pushing
const QUEUE_HELD = 0.3;           // queue level from which a zombie counts as held up by the one ahead
const WAY_TURNED = 0.5;           // cosine of the turn from which the way to its prey counts as swung round
const BARREL_SLIP = 0.5;          // share of a stride into a drum that is turned into a slide round it
const BARREL_HEAD_ON = 0.1;       // below this sideways share of its heading a zombie has to pick a side
const BARREL_GIVE_UP = 0.45;      // sideways share of its heading, against the side it took, from which its stride outdoes the slide: sin(atan(BARREL_SLIP))
const BARREL_SIDE_HOLD = 0.5;     // s a zombie remembers the side it took after it last leant on a drum
const PROP_SLIP = 0.5;            // share of a stride into a prop that is turned into a slide along it
const PROP_SIDE_HOLD = 0.5;       // s a zombie remembers the side it took after it last leant on a prop
const PROP_STANDOFF = 0.1;        // m a zombie held up by the bodies ahead keeps off the props beside it...
const STANDOFF_RATE = 4;          // 1/s: ...and how quickly it steps off them
const BOSS_SPECIAL_GAP = 1.4;     // breathing room between two boss abilities, and before the swing after a charge that struck
const SLAM_COVER_HEIGHT = 1.8;    // only cover the player cannot see over stops the slam's shockwave
const SLAM_COVER_SPREAD = 0.35;   // m to either side that must be covered too: a post or a trunk is no shelter
const MOUND_LINGER = 1.6;
const HELD_FOOT = 0.4;            // s one that is held stands as it was caught, its foot in the air
const HANG_TIME = 0.5;            // s in which the arms of one that stops to watch sink to its sides, and come up again when it hunts
const HEAD_RATE = 9;              // 1/s: how quickly the head of one that watches comes round to what it is turned to...
const HEAD_LEAD = 0.8;            // ...rad by which it goes ahead of the body in a turn...
const HEAD_REACH = 1.35;          // ...and rad to either side as far as it goes on a body that stays as it is
const STROLL_STEP = 0.4;          // rad to either side that the leg of one that walks while it watches swings at the most...
const STROLL_GROWS = 0.6;         // ...s in which its step grows to that as it sets out...
const STROLL_BEAT = 7;            // ...rad/s beyond which its gait does not hurry, with its feet together...
const STROLL_ENDS = 1;           // ...m/s at which it ends the step it is in...
const STROLL_TURN = 1.1;          // ...and rad/s by which it turns as it goes
const CHIN_UP = 0.34;             // rad by which the chin of one that watches something high above it is up
const EYES_OUT = 0.85;            // share by which its eyes are out meanwhile: they light when it turns to somebody
const BACKLIT = 0.5;              // share by which its body is darker meanwhile: what it watches is so bright that one sees it as a shape against it
const TURN_STEP = 0.35;           // share of a full stride the feet of one that turns on the spot make of it
const KNEES = 0.35;               // m below the ground from which a creature with a brain stands in nobody's way, and nothing in its

// =============================================================================================
// 1. Geometry + materials
// =============================================================================================

const G_LIMB = 0;   // tapered six-sided limb, pivot at the top end, hangs down to y = -1
const G_TORSO = 1;  // tapered chest, pivot at the bottom, rises to y = 1
const G_HEAD = 2;   // skull, authored at real size, centred
const G_BOX = 3;    // slightly tapered unit box, centred
const G_BLOB = 4;   // faceted unit-diameter ball, centred
const G_SPIKE = 5;  // curved horn, pivot at the base, tip at y = 1
const G_GLOW = 6;   // unlit faceted ball: eyes, boils, sacs, acid
const GEOM_COUNT = 7;
/** Local y of each geometry's centre of mass: flying chunks spin around it. */
const GEOM_CENTRE_Y = [-0.5, 0.5, 0, 0, 0, 0.35, 0];

function hash01(n) {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

/**
 * Triangle soup of a prism built from horizontal rings `[y, radiusX, radiusZ, offsetZ?]`
 * (bottom to top). A ring with zero radius is a point (cone tip). Both ends are capped.
 */
function prismPositions(rings, sides, phase) {
  const out = [];
  const a = [0, 0, 0];
  const b = [0, 0, 0];
  const c = [0, 0, 0];
  const d = [0, 0, 0];
  const point = (ring, j, v) => {
    const ang = phase + (j / sides) * TAU;
    v[0] = ring[1] * Math.cos(ang);
    v[1] = ring[0];
    v[2] = ring[2] * Math.sin(ang) + (ring[3] || 0);
  };
  const tri = (p, q, r) => out.push(p[0], p[1], p[2], q[0], q[1], q[2], r[0], r[1], r[2]);
  for (let i = 0; i < rings.length - 1; i++) {
    const lo = rings[i];
    const hi = rings[i + 1];
    for (let j = 0; j < sides; j++) {
      point(lo, j, a); point(lo, j + 1, b); point(hi, j + 1, c); point(hi, j, d);
      if (lo[1] > 0) tri(a, c, b);
      if (hi[1] > 0) tri(a, d, c);
    }
  }
  const bottom = rings[0];
  const top = rings[rings.length - 1];
  for (let j = 0; j < sides; j++) {
    if (bottom[1] > 0) {
      point(bottom, j, a); point(bottom, j + 1, b);
      c[0] = 0; c[1] = bottom[0]; c[2] = bottom[3] || 0;
      tri(c, a, b);
    }
    if (top[1] > 0) {
      point(top, j, a); point(top, j + 1, b);
      c[0] = 0; c[1] = top[0]; c[2] = top[3] || 0;
      tri(c, b, a);
    }
  }
  return out;
}

/**
 * Non-indexed geometry with a baked per-face shade (darker toward the bottom plus a little
 * per-facet variation) in the vertex colours, which multiply the per-instance colour.
 */
function shadedGeometry(positions, shadeBottom, shadeTop) {
  let yMin = Infinity;
  let yMax = -Infinity;
  for (let i = 1; i < positions.length; i += 3) {
    if (positions[i] < yMin) yMin = positions[i];
    if (positions[i] > yMax) yMax = positions[i];
  }
  const colours = new Float32Array(positions.length);
  for (let f = 0; f < positions.length / 9; f++) {
    const o = f * 9;
    const cy = (positions[o + 1] + positions[o + 4] + positions[o + 7]) / 3;
    const t = (cy - yMin) / (yMax - yMin || 1);
    const k = (shadeBottom + (shadeTop - shadeBottom) * t) * (0.93 + 0.14 * hash01(f));
    for (let v = 0; v < 9; v++) colours[o + v] = k;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  g.computeVertexNormals();
  return g;
}

function buildGeometries() {
  const geoms = new Array(GEOM_COUNT);
  geoms[G_LIMB] = shadedGeometry(prismPositions(
    [[-1, 0.33, 0.33], [-0.62, 0.45, 0.45], [-0.14, 0.5, 0.5], [0, 0.4, 0.4]], 6, 0), 0.76, 1.0);
  geoms[G_TORSO] = shadedGeometry(prismPositions(
    [[0, 0.36, 0.44], [0.5, 0.45, 0.52], [0.84, 0.5, 0.47], [1, 0.3, 0.3]], 6, 0), 0.78, 1.04);
  // Skull: six sides with a vertex ridge down the face, so the eyes sit on two angled planes.
  // Rings: upper jaw, cheekbones, pinched eye line, brow, cranium, crown.
  geoms[G_HEAD] = shadedGeometry(prismPositions(
    [[-0.085, 0.064, 0.07, -0.024], [-0.04, 0.1, 0.1, -0.008], [0.002, 0.094, 0.108, 0],
      [0.05, 0.114, 0.122, 0.008], [0.105, 0.097, 0.106, 0.016], [0.14, 0.05, 0.056, 0.022]], 6, Math.PI / 6), 0.8, 1.04);
  geoms[G_BOX] = shadedGeometry(prismPositions(
    [[-0.5, 0.7071, 0.7071], [0.5, 0.594, 0.594]], 4, Math.PI / 4), 0.86, 1.02);
  geoms[G_BLOB] = shadedGeometry(Array.from(new THREE.IcosahedronGeometry(0.5, 1).getAttribute('position').array), 0.76, 1.04);
  geoms[G_SPIKE] = shadedGeometry(prismPositions(
    [[0, 0.5, 0.5, 0], [0.45, 0.3, 0.3, 0.06], [1, 0, 0, 0.22]], 5, 0), 0.8, 1.1);
  geoms[G_GLOW] = shadedGeometry(Array.from(new THREE.IcosahedronGeometry(0.5, 1).getAttribute('position').array), 0.5, 1.0);
  return geoms;
}

/**
 * Flat-shaded lit material for flesh, cloth and bone. Two additions keep the horde readable at
 * night: a little self-illumination proportional to the albedo (bodies never sink to pure
 * black, and the white hit flash works by over-driving the instance colour) and a cool rim on
 * facets seen edge-on, which lifts silhouettes off the dark fog.
 */
function makeBodyMaterial() {
  const material = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      `#include <emissivemap_fragment>
      float zombieRim = 1.0 - abs( dot( normalize( vViewPosition ), normal ) );
      totalEmissiveRadiance += diffuseColor.rgb * 0.2 + vec3( 0.05, 0.09, 0.11 ) * ( zombieRim * zombieRim * zombieRim );`,
    );
  };
  material.customProgramCacheKey = () => 'zombie-body';
  return material;
}

// =============================================================================================
// 2. Skeleton maths
// =============================================================================================

// Bone ids are offsets into BONES (12 floats each: basis columns X, Y, Z, then translation).
const B_ROOT = 0;
const B_PELVIS = 12;
const B_CHEST = 24;
const B_HEAD = 36;
const B_JAW = 48;
const B_ARM_L = 60;
const B_FORE_L = 72;
const B_ARM_R = 84;
const B_FORE_R = 96;
const B_LEG_L = 108;
const B_SHIN_L = 120;
const B_LEG_R = 132;
const B_SHIN_R = 144;
const B_IDENTITY = 156;
const BONES = new Float64Array(168);
BONES[B_IDENTITY] = 1; BONES[B_IDENTITY + 4] = 1; BONES[B_IDENTITY + 8] = 1;

const MIRROR_BONE = {
  [B_ARM_L]: B_ARM_R, [B_FORE_L]: B_FORE_R, [B_LEG_L]: B_LEG_R, [B_SHIN_L]: B_SHIN_R,
};

// The offset (0..2) and the angles about x, y and z (3..5) of the joint that setBone builds next.
// They go through this array because numbers handed to a function of setBone's size as arguments
// are left behind as garbage: six a joint, fourteen joints a body, every frame.
const JOINT = new Float64Array(6);

/**
 * BONES[dst] = BONES[src] * translate(ox, oy, oz) * rotY(ry) * rotX(rx) * rotZ(rz), the six taken
 * from JOINT. Most joints are pure hinges about X, so that case skips four of the six trig calls.
 */
function setBone(dst, src) {
  const B = BONES;
  const ox = JOINT[0]; const oy = JOINT[1]; const oz = JOINT[2];
  const rx = JOINT[3]; const ry = JOINT[4]; const rz = JOINT[5];
  const cx = Math.cos(rx);
  const sx = Math.sin(rx);
  let r00 = 1; let r01 = 0; let r02 = 0;
  let r10 = 0; let r11 = cx; let r12 = -sx;
  let r20 = 0; let r21 = sx; let r22 = cx;
  if (ry !== 0 || rz !== 0) {
    const cy = Math.cos(ry);
    const sy = Math.sin(ry);
    const cz = Math.cos(rz);
    const sz = Math.sin(rz);
    r00 = cy * cz + sy * sx * sz; r01 = sy * sx * cz - cy * sz; r02 = sy * cx;
    r10 = cx * sz; r11 = cx * cz;
    r20 = cy * sx * sz - sy * cz; r21 = sy * sz + cy * sx * cz; r22 = cy * cx;
  }
  const p0 = B[src]; const p1 = B[src + 1]; const p2 = B[src + 2];
  const p3 = B[src + 3]; const p4 = B[src + 4]; const p5 = B[src + 5];
  const p6 = B[src + 6]; const p7 = B[src + 7]; const p8 = B[src + 8];
  B[dst] = p0 * r00 + p3 * r10 + p6 * r20;
  B[dst + 1] = p1 * r00 + p4 * r10 + p7 * r20;
  B[dst + 2] = p2 * r00 + p5 * r10 + p8 * r20;
  B[dst + 3] = p0 * r01 + p3 * r11 + p6 * r21;
  B[dst + 4] = p1 * r01 + p4 * r11 + p7 * r21;
  B[dst + 5] = p2 * r01 + p5 * r11 + p8 * r21;
  B[dst + 6] = p0 * r02 + p3 * r12 + p6 * r22;
  B[dst + 7] = p1 * r02 + p4 * r12 + p7 * r22;
  B[dst + 8] = p2 * r02 + p5 * r12 + p8 * r22;
  B[dst + 9] = p0 * ox + p3 * oy + p6 * oz + B[src + 9];
  B[dst + 10] = p1 * ox + p4 * oy + p7 * oz + B[src + 10];
  B[dst + 11] = p2 * ox + p5 * oy + p8 * oz + B[src + 11];
}

// =============================================================================================
// 3. Rigs
// =============================================================================================

// Colour slots of a zombie's private palette (per-instance colours are read from these).
const C_SKIN = 0;
const C_SKIN2 = 1;   // darker skin: jaws, hands, brows
const C_CLOTH = 2;
const C_PANTS = 3;
const C_ACCENT = 4;  // bone: teeth, claws, horns
const C_BLOOD = 5;
const C_DARK = 6;    // eye sockets, mouths, boots
const C_EYE = 7;     // unlit
const C_GLOW = 8;    // unlit, pulses
const SLOT_COUNT = 9;

// Part flags.
const F_GIB = 1;     // becomes a flying chunk when the body bursts
const F_HEAD = 2;    // belongs to the head (hidden once the head has popped)
const F_SWELL = 4;   // inflates with the pose's swell factor (about the rig's swell centre)
const F_EYE = 8;

function linear(hex) {
  const c = new THREE.Color(hex);
  return [c.r, c.g, c.b];
}
const EARTH = linear(0x6f5c48);
const GORE = linear(0x8e2a22);
const BONE = linear(0xd6cdb6);
const DARK = linear(0x2c2a2e);

/** Local matrix translate * rotY * rotX * rotZ * scale as 12 floats. */
function writeLocal(out, o, p) {
  for (let i = 0; i < 3; i++) { JOINT[i] = p[3 + i]; JOINT[3 + i] = p[9 + i]; }
  setBone(B_ROOT, B_IDENTITY);
  for (let c = 0; c < 3; c++) {
    const s = p[6 + c];
    out[o + c * 3] = BONES[c * 3] * s;
    out[o + c * 3 + 1] = BONES[c * 3 + 1] * s;
    out[o + c * 3 + 2] = BONES[c * 3 + 2] * s;
  }
  out[o + 9] = BONES[9]; out[o + 10] = BONES[10]; out[o + 11] = BONES[11];
}

/**
 * @param {object} spec  { dims, palette, build(add, pair, dims), ...behaviour and animation fields }
 * `add(geom, bone, slot, px,py,pz, sx,sy,sz, rx,ry,rz, flags)` places one part in bone space;
 * `pair(...)` places it on the left side and mirrors it onto the right.
 */
function defineRig(spec) {
  const parts = [];
  const add = (geom, bone, slot, px, py, pz, sx, sy, sz, rx = 0, ry = 0, rz = 0, flags = 0) => {
    parts.push([geom, bone, slot, px, py, pz, sx, sy, sz, rx, ry, rz, flags]);
  };
  const pair = (geom, bone, slot, px, py, pz, sx, sy, sz, rx = 0, ry = 0, rz = 0, flags = 0) => {
    add(geom, bone, slot, px, py, pz, sx, sy, sz, rx, ry, rz, flags);
    add(geom, MIRROR_BONE[bone] ?? bone, slot, -px, py, pz, sx, sy, sz, rx, -ry, -rz, flags);
  };
  // Jaw hinge: back of the skull's underside.
  const head = spec.head;
  spec.dims.jawY = spec.dims.neck - 0.07 * head.scale;
  spec.dims.jawZ = -spec.dims.headFwd + 0.045 * head.scale;
  spec.build(add, pair, spec.dims, head);
  const n = parts.length;
  const rig = {
    ...spec,
    count: n,
    geom: new Uint8Array(n),
    bone: new Uint8Array(n),
    slot: new Uint8Array(n),     // pre-multiplied by 3
    flags: new Uint8Array(n),
    local: new Float32Array(n * 12),
    perGeom: new Array(GEOM_COUNT).fill(0),
  };
  for (let i = 0; i < n; i++) {
    const p = parts[i];
    rig.geom[i] = p[0];
    rig.bone[i] = p[1];
    rig.slot[i] = p[2] * 3;
    rig.flags[i] = p[12];
    rig.perGeom[p[0]] += 1;
    writeLocal(rig.local, i * 12, p);
  }
  return rig;
}

/**
 * Skull with a dark eye band, slanted glowing eyes, scowling brows, teeth and a hinged jaw that
 * narrows to the chin. `o`: { scale, wide, jaw, eye }. The jaw bone sits at the back of the
 * skull's underside (dims.jawY / jawZ are derived from `o` by defineRig).
 */
function addHead(add, pair, d, o) {
  const hs = o.scale;
  const w = hs * o.wide;
  const cy = d.neck;
  const cz = -d.headFwd;
  add(G_HEAD, B_HEAD, C_SKIN, 0, cy, cz, w, hs, hs, 0, 0, 0, F_HEAD | F_GIB);
  add(G_BOX, B_HEAD, C_DARK, 0, cy + 0.008 * hs, cz - 0.079 * hs, 0.168 * w, 0.05 * hs, 0.05 * hs, 0, 0, 0, F_HEAD);     // sockets
  pair(G_GLOW, B_HEAD, C_EYE, -0.046 * w, cy + 0.01 * hs, cz - 0.1 * hs, o.eye, o.eye * 0.5, o.eye * 0.5, 0, 0.42, -0.3, F_HEAD | F_EYE);
  pair(G_BOX, B_HEAD, C_SKIN2, -0.05 * w, cy + 0.044 * hs, cz - 0.094 * hs, 0.105 * w, 0.026 * hs, 0.036 * hs, 0.3, 0, -0.4, F_HEAD); // scowling brows
  add(G_BOX, B_HEAD, C_DARK, 0, cy - 0.085 * hs, cz - 0.03 * hs, 0.1 * w, 0.03 * hs, 0.1 * hs, 0, 0, 0, F_HEAD);         // mouth
  add(G_BOX, B_HEAD, C_ACCENT, 0, cy - 0.09 * hs, cz - 0.088 * hs, 0.085 * w, 0.02 * hs, 0.018 * hs, 0, 0, 0, F_HEAD);   // upper teeth
  // Jaw (in jaw-bone space: hinge at the origin, chin toward -Z), box flipped so it tapers down.
  const jl = 0.15 * hs * o.jaw;
  add(G_BOX, B_JAW, C_SKIN2, 0, -0.034 * hs, -jl * 0.52, 0.125 * w * o.jaw, 0.06 * hs, jl, Math.PI, 0, 0, F_HEAD);
  add(G_BOX, B_JAW, C_ACCENT, 0, -0.002 * hs, -jl * 0.94, 0.075 * w * o.jaw, 0.018 * hs, 0.016 * hs, 0, 0, 0, F_HEAD);   // lower teeth
}

/** Arms, hands, legs and feet. `o` gives thicknesses and colour slots. */
function addLimbs(add, pair, d, o) {
  pair(G_LIMB, B_ARM_L, o.sleeve, 0, 0.03, 0, o.upperArm, d.upperArm + 0.05, o.upperArm, 0, 0, 0, F_GIB);
  pair(G_LIMB, B_FORE_L, C_SKIN, 0, 0.02, 0, o.forearm, d.foreArm + 0.03, o.forearm, 0, 0, 0, F_GIB);
  pair(G_BOX, B_FORE_L, C_SKIN2, 0, -d.foreArm - o.hand[1] * 0.4, -0.012, o.hand[0], o.hand[1], o.hand[2], 0.3, 0, 0);
  pair(G_LIMB, B_LEG_L, C_PANTS, 0, 0.05, 0, o.thigh, d.thigh + 0.07, o.thigh, 0, 0, 0, F_GIB);
  add(G_LIMB, B_SHIN_L, o.shinL, 0, 0.02, 0, o.shin, d.shin + 0.02, o.shin, 0, 0, 0, F_GIB);
  add(G_LIMB, B_SHIN_R, o.shinR, 0, 0.02, 0, o.shin, d.shin + 0.02, o.shin, 0, 0, 0, F_GIB);
  pair(G_BOX, B_SHIN_L, o.footSlot, 0, -d.shin - d.foot * 0.35, -o.foot[2] * 0.28, o.foot[0], o.foot[1], o.foot[2]);
}

// Pose channels (see section 4). Angles in radians, "forward-positive" where it applies.
const P_Y = 0;          // root lift in world metres (rise / sink / lying thickness)
const P_PITCH = 1;      // whole body about the feet (+ = toppling backward)
const P_ROLL = 2;
const P_HIP_LEAN = 3;
const P_HIP_ROLL = 4;
const P_HIP_YAW = 5;
const P_LEAN = 6;       // spine pitch (+ = forward)
const P_SWAY = 7;       // spine roll (+ = toward its right)
const P_TWIST = 8;      // spine yaw (+ = turning left)
const P_NOD = 9;        // head pitch (+ = chin down)
const P_TILT = 10;      // head roll
const P_LOOK = 11;      // head yaw
const P_JAW = 12;
const P_ARM_L = 13;     // shoulder swing (+ = forward/up)
const P_ARM_L_OUT = 14; // shoulder abduction (+ = away from the body)
const P_ELBOW_L = 15;
const P_ARM_R = 16;
const P_ARM_R_OUT = 17;
const P_ELBOW_R = 18;
const P_LEG_L = 19;     // hip swing (+ = forward)
const P_LEG_L_OUT = 20;
const P_KNEE_L = 21;    // knee flex (+ = bent)
const P_LEG_R = 22;
const P_LEG_R_OUT = 23;
const P_KNEE_R = 24;
const P_SWELL = 25;     // scale of F_SWELL parts
const POSE_SIZE = 26;

// Pose actions (played over the locomotion pose).
const ACT_NONE = 0;
const ACT_MELEE = 1;
const ACT_SPIT = 2;
const ACT_SWELL = 3;        // exploder wind-up
const ACT_CHARGE_TELE = 4;  // boss: crouch + roar
const ACT_SLAM = 5;         // boss: arms up, then down
const ACT_ROAR = 6;         // boss: summon

/** Leg swing for a gait cycle: hips are sinusoidal, the knee lifts while its leg travels forward. */
function swingLegs(P, phase, amp, kneeRest, kneeLift, limp) {
  const s = Math.sin(phase);
  const c = Math.cos(phase);
  P[P_LEG_L] = amp * s;
  P[P_KNEE_L] = kneeRest + kneeLift * (c > 0 ? c : 0);
  P[P_LEG_R] = -amp * s * limp;
  P[P_KNEE_R] = kneeRest + kneeLift * limp * (c < 0 ? -c : 0);
}

/** Random value in -1..1 that is held for one unit of `x` and snaps to the next (head jerks). */
function jerk(x) {
  const i = Math.floor(x);
  const f = x - i;
  const a = hash01(i - 1) * 2 - 1;
  const b = hash01(i) * 2 - 1;
  const k = f < 0.25 ? f * 4 : 1;
  return a + (b - a) * k * k * (3 - 2 * k);
}

function setArms(P, swing, out, elbow) {
  P[P_ARM_L] = swing; P[P_ARM_R] = swing;
  P[P_ARM_L_OUT] = out; P[P_ARM_R_OUT] = out;
  P[P_ELBOW_L] = elbow; P[P_ELBOW_R] = elbow;
}

// ---- walker 行尸 -----------------------------------------------------------------------------
const WALKER = defineRig({
  type: 'walker',
  dims: {
    thigh: 0.44, shin: 0.42, foot: 0.06, hipHalf: 0.095, waist: 0.12, chest: 0.44, neck: 0.18, headFwd: 0.03,
    shoulderHalf: 0.215, shoulderY: 0.37, upperArm: 0.29, foreArm: 0.27, top: 1.83, thick: 0.12,
  },
  head: { scale: 1.1, wide: 1, jaw: 1, eye: 0.052 },
  palette: {
    skin: [0xa3b896, 0x98ad90, 0xb0bb9c, 0x9db3a6],
    cloth: [0x8f97a6, 0xab9c86, 0x9a8a96, 0x84a096, 0xb9b2a0, 0xa27b74, 0x8294ab],
    pants: [0x7a8494, 0x8a8170, 0x6f7f8c, 0x86767c],
    eye: [0xfff2a0], glow: [0xfff2a0],
  },
  turn: 3.4, accel: 5, attackMove: 0.5, flinch: 1, legAmp: 0.4, limp: 0.55,
  build(add, pair, d, head) {
    add(G_TORSO, B_PELVIS, C_PANTS, 0, -0.1, 0, 0.34, 0.27, 0.23, 0, 0, 0, F_GIB);
    add(G_TORSO, B_CHEST, C_CLOTH, 0, -0.03, 0, 0.46, 0.5, 0.27, 0, 0, 0, F_GIB);
    add(G_BOX, B_CHEST, C_CLOTH, -0.1, -0.08, -0.11, 0.17, 0.17, 0.03, 0.12, 0, 0.12);    // torn shirt tails
    add(G_BOX, B_CHEST, C_CLOTH, 0.12, -0.06, 0.1, 0.14, 0.13, 0.03, -0.12, 0, -0.1);
    add(G_BOX, B_CHEST, C_BLOOD, 0.07, 0.27, -0.117, 0.13, 0.1, 0.014, -0.08, 0, 0.5);    // chest wound
    add(G_BOX, B_CHEST, C_BLOOD, 0.1, 0.17, -0.124, 0.07, 0.13, 0.014, -0.05, 0, -0.25);
    add(G_LIMB, B_CHEST, C_SKIN, 0, d.chest + 0.08, 0, 0.115, 0.15, 0.115);               // neck
    addHead(add, pair, d, head);
    addLimbs(add, pair, d, {
      sleeve: C_CLOTH, upperArm: 0.118, forearm: 0.092, hand: [0.085, 0.13, 0.05],
      thigh: 0.155, shin: 0.118, shinL: C_PANTS, shinR: C_SKIN, footSlot: C_DARK, foot: [0.1, 0.07, 0.23],
    });
  },
  loco(z, P) {
    const m = z.move; const t = z.animT; const ph = z.phase; const a = z.seedA; const b = z.seedB;
    const s = Math.sin(ph);
    swingLegs(P, ph, WALKER.legAmp * m, 0.14, 0.55 * m, WALKER.limp);          // the right leg drags
    P[P_LEG_L_OUT] = 0.04; P[P_LEG_R_OUT] = 0.06;
    P[P_HIP_ROLL] = -0.05 * m * s;
    P[P_LEAN] = 0.32 + 0.06 * m * Math.sin(2 * ph + 0.6) + 0.03 * Math.sin(t * 0.9);
    P[P_SWAY] = 0.14 * a + 0.1 * m * s + 0.04 * Math.sin(t * 0.7 + 2);
    P[P_TWIST] = 0.1 * b + 0.08 * m * s;
    P[P_NOD] = 0.16 - 0.14 * z.aggro;
    P[P_TILT] = 0.34 * b + 0.06 * Math.sin(t * 1.3);
    P[P_LOOK] = 0.15 * Math.sin(t * 0.6 + a * 5);
    P[P_JAW] = 0.3 + 0.1 * Math.sin(t * 2.1);
    const reach = 0.3 + 0.7 * z.aggro;                         // arms sink when there is no prey
    P[P_ARM_L] = reach * (1.2 + 0.2 * a) + 0.1 * m * Math.sin(ph + 0.8);
    P[P_ARM_R] = reach * (0.85 - 0.2 * a) + 0.1 * m * Math.sin(ph + 2.6);
    P[P_ARM_L_OUT] = 0.1; P[P_ARM_R_OUT] = 0.14;
    P[P_ELBOW_L] = 0.35 + 0.1 * Math.sin(t * 1.7);
    P[P_ELBOW_R] = 0.55 + 0.1 * Math.sin(t * 1.3 + 1);
  },
  wind(z, P) {             // both arms hauled up overhead
    setArms(P, 2.5, 0.25, 0.7);
    P[P_LEAN] = -0.12; P[P_NOD] = -0.25; P[P_JAW] = 0.85;
  },
  strike(z, P) {           // claws rake down and forward
    setArms(P, 1.12, -0.05, 0.25);
    P[P_LEAN] = 0.62; P[P_NOD] = 0.05; P[P_JAW] = 0.5;
  },
});

// ---- runner 疾行者 ---------------------------------------------------------------------------
const RUNNER = defineRig({
  type: 'runner',
  dims: {
    thigh: 0.47, shin: 0.45, foot: 0.055, hipHalf: 0.085, waist: 0.11, chest: 0.4, neck: 0.165, headFwd: 0.04,
    shoulderHalf: 0.19, shoulderY: 0.34, upperArm: 0.31, foreArm: 0.3, top: 1.8, thick: 0.1,
  },
  head: { scale: 1.03, wide: 0.9, jaw: 1.2, eye: 0.05 },
  palette: {
    skin: [0xc0958a, 0xb58b82, 0xc8a092], cloth: [0x6b5a5e], pants: [0x6c6672, 0x636b76, 0x776c62],
    eye: [0xff3a2a], glow: [0xff3a2a],
  },
  turn: 6.5, accel: 8, attackMove: 0.85, flinch: 1.1, legAmp: 0.85,
  build(add, pair, d, head) {
    add(G_TORSO, B_PELVIS, C_PANTS, 0, -0.09, 0, 0.29, 0.24, 0.2, 0, 0, 0, F_GIB);
    add(G_TORSO, B_CHEST, C_SKIN, 0, -0.03, 0, 0.38, 0.46, 0.21, 0, 0, 0, F_GIB);
    add(G_BOX, B_CHEST, C_SKIN2, 0, 0.1, -0.09, 0.22, 0.024, 0.03);                        // starved ribs
    add(G_BOX, B_CHEST, C_SKIN2, 0, 0.17, -0.095, 0.26, 0.024, 0.03);
    add(G_BOX, B_CHEST, C_SKIN2, 0, 0.24, -0.094, 0.28, 0.024, 0.03);
    for (let i = 0; i < 3; i++) {                                                          // spine ridge
      add(G_SPIKE, B_CHEST, C_ACCENT, 0, 0.1 + i * 0.12, 0.075, 0.05, 0.14 - i * 0.015, 0.05, 1.15, 0, 0);
    }
    add(G_LIMB, B_CHEST, C_SKIN, 0, d.chest + 0.08, 0, 0.095, 0.15, 0.095);
    addHead(add, pair, d, head);
    addLimbs(add, pair, d, {
      sleeve: C_SKIN, upperArm: 0.088, forearm: 0.074, hand: [0.075, 0.13, 0.045],
      thigh: 0.132, shin: 0.098, shinL: C_SKIN, shinR: C_SKIN, footSlot: C_SKIN2, foot: [0.085, 0.06, 0.22],
    });
    pair(G_SPIKE, B_FORE_L, C_ACCENT, 0, -d.foreArm - 0.1, -0.02, 0.055, 0.15, 0.035, Math.PI - 0.35, 0, 0);  // claws
  },
  loco(z, P) {
    const m = z.move; const t = z.animT; const ph = z.phase;
    const s = Math.sin(ph);
    const idle = 1 - m;
    swingLegs(P, ph, 0.85 * m, 0.22 + 0.2 * idle, 1.25 * m, 1);
    P[P_LEG_L_OUT] = 0.03 + 0.08 * idle; P[P_LEG_R_OUT] = 0.03 + 0.08 * idle;
    P[P_HIP_YAW] = 0.12 * m * s;
    P[P_LEAN] = 0.34 + 0.34 * m;                              // pitches far forward at speed
    P[P_TWIST] = -0.24 * m * s;
    P[P_SWAY] = 0.05 * Math.sin(t * 1.9);
    P[P_NOD] = -0.2 - 0.2 * m;                                // keeps its eyes on the prey
    P[P_LOOK] = 0.3 * jerk(t * 4.5 + z.seedA * 9);
    P[P_TILT] = 0.28 * jerk(t * 4.5 + 40 + z.seedB * 9);
    P[P_JAW] = 0.4 + 0.15 * Math.sin(t * 9);
    P[P_ARM_L] = 0.45 * idle + 0.2 - 0.95 * m * s;
    P[P_ARM_R] = 0.35 * idle + 0.2 + 0.95 * m * s;
    P[P_ARM_L_OUT] = 0.12 + 0.25 * idle; P[P_ARM_R_OUT] = 0.12 + 0.25 * idle;
    P[P_ELBOW_L] = 0.9 + 0.45 * m; P[P_ELBOW_R] = 0.9 + 0.45 * m;
  },
  wind(z, P) {             // right claw cocked back behind the shoulder
    P[P_ARM_R] = -1.0; P[P_ELBOW_R] = 1.6; P[P_ARM_R_OUT] = 0.5;
    P[P_ARM_L] = 1.2; P[P_ELBOW_L] = 0.4;
    P[P_TWIST] = -0.5; P[P_LEAN] = 0.35; P[P_JAW] = 0.9;
  },
  strike(z, P) {           // slash across the body
    P[P_ARM_R] = 1.7; P[P_ELBOW_R] = 0.3; P[P_ARM_R_OUT] = -0.35;
    P[P_ARM_L] = -0.3; P[P_ELBOW_L] = 0.8;
    P[P_TWIST] = 0.5; P[P_LEAN] = 0.75; P[P_JAW] = 0.6;
  },
});

// ---- spitter 投毒者 --------------------------------------------------------------------------
const SPITTER = defineRig({
  type: 'spitter',
  dims: {
    thigh: 0.43, shin: 0.43, foot: 0.055, hipHalf: 0.095, waist: 0.12, chest: 0.44, neck: 0.17, headFwd: 0.05,
    shoulderHalf: 0.2, shoulderY: 0.36, upperArm: 0.3, foreArm: 0.31, top: 1.8, thick: 0.14,
  },
  head: { scale: 1.08, wide: 1.04, jaw: 1.3, eye: 0.046 },
  palette: {
    skin: [0xb0b68c, 0xa8b096, 0xbab888], cloth: [0x98a486, 0xa3a08a, 0x8ca096], pants: [0x7b8472, 0x747a80],
    eye: [0x9dff62], glow: [0x86e63a],
  },
  turn: 4, accel: 5, attackMove: 0.4, flinch: 1, legAmp: 0.36,
  swellCentre: [0, 0.4, -0.04],
  build(add, pair, d, head) {
    add(G_TORSO, B_PELVIS, C_PANTS, 0, -0.1, 0, 0.34, 0.27, 0.24, 0, 0, 0, F_GIB);
    add(G_TORSO, B_CHEST, C_CLOTH, 0, -0.03, 0, 0.43, 0.48, 0.28, 0, 0, 0, F_GIB);
    add(G_BOX, B_CHEST, C_CLOTH, 0.09, -0.08, -0.115, 0.16, 0.2, 0.03, 0.15, 0, -0.12);     // ragged hem
    add(G_BLOB, B_CHEST, C_SKIN2, 0, 0.31, 0.1, 0.4, 0.34, 0.3, 0, 0, 0, F_GIB);            // hump
    add(G_GLOW, B_CHEST, C_GLOW, -0.1, 0.42, 0.2, 0.12, 0.12, 0.12);                        // back pustules
    add(G_GLOW, B_CHEST, C_GLOW, 0.09, 0.33, 0.235, 0.15, 0.15, 0.13);
    add(G_GLOW, B_CHEST, C_GLOW, -0.02, 0.2, 0.19, 0.1, 0.1, 0.1);
    add(G_GLOW, B_CHEST, C_GLOW, 0, 0.4, -0.15, 0.25, 0.26, 0.21, 0, 0, 0, F_SWELL);        // throat sac
    add(G_LIMB, B_CHEST, C_SKIN, 0, d.chest + 0.08, 0, 0.12, 0.15, 0.12);
    addHead(add, pair, d, head);
    addLimbs(add, pair, d, {
      sleeve: C_CLOTH, upperArm: 0.1, forearm: 0.08, hand: [0.08, 0.16, 0.045],
      thigh: 0.15, shin: 0.115, shinL: C_PANTS, shinR: C_PANTS, footSlot: C_DARK, foot: [0.1, 0.07, 0.23],
    });
  },
  loco(z, P) {
    const m = z.move; const t = z.animT; const ph = z.phase;
    const s = Math.sin(ph);
    swingLegs(P, ph, 0.36 * m, 0.32, 0.5 * m, 0.85);
    P[P_LEG_L_OUT] = 0.06; P[P_LEG_R_OUT] = 0.06;
    P[P_LEAN] = 0.6 + 0.05 * m * Math.sin(2 * ph) + 0.03 * Math.sin(t);
    P[P_SWAY] = 0.07 * m * s + 0.03 * Math.sin(t * 0.8 + 1);
    P[P_NOD] = -0.5 + 0.05 * Math.sin(t * 1.4);                // peers up out of the hunch
    P[P_LOOK] = 0.2 * Math.sin(t * 0.8 + z.seedA * 4);
    P[P_TILT] = 0.12 * z.seedB;
    P[P_JAW] = 0.45 + 0.15 * Math.sin(t * 1.6);
    P[P_ARM_L] = 0.45 - 0.15 * m * s; P[P_ARM_R] = 0.4 + 0.15 * m * s;
    P[P_ARM_L_OUT] = 0.06; P[P_ARM_R_OUT] = 0.1;
    P[P_ELBOW_L] = 0.75 + 0.08 * Math.sin(t * 1.2); P[P_ELBOW_R] = 0.6;
    P[P_SWELL] = 1 + 0.06 * Math.sin(t * 2.2);                 // the sac breathes
  },
  wind(z, P, act) {
    if (act === ACT_SPIT) {  // rears back, sac ballooning
      setArms(P, -0.4, 0.5, 0.9);
      P[P_LEAN] = -0.1; P[P_NOD] = -0.75; P[P_JAW] = 0.08;
      P[P_KNEE_L] = 0.45; P[P_KNEE_R] = 0.45;
      P[P_SWELL] = 1.2 + 0.3 * clamp01(z.actT / z.actWind);
    } else {
      setArms(P, 2.1, 0.3, 0.9);
      P[P_LEAN] = 0.2; P[P_NOD] = -0.6; P[P_JAW] = 0.9;
    }
  },
  strike(z, P, act) {
    if (act === ACT_SPIT) {  // whips forward, mouth wide
      setArms(P, 0.2, 0.3, 0.5);
      P[P_LEAN] = 0.9; P[P_NOD] = -0.25; P[P_JAW] = 1.1; P[P_SWELL] = 0.78;
    } else {
      setArms(P, 1.0, -0.05, 0.3);
      P[P_LEAN] = 0.85; P[P_NOD] = -0.2; P[P_JAW] = 0.6;
    }
  },
});

// ---- exploder 爆裂者 -------------------------------------------------------------------------
const EXPLODER = defineRig({
  type: 'exploder',
  dims: {
    thigh: 0.36, shin: 0.36, foot: 0.055, hipHalf: 0.14, waist: 0.14, chest: 0.5, neck: 0.13, headFwd: 0.06,
    shoulderHalf: 0.31, shoulderY: 0.38, upperArm: 0.24, foreArm: 0.22, top: 1.68, thick: 0.3,
  },
  head: { scale: 1, wide: 1.05, jaw: 1.05, eye: 0.05 },
  palette: {
    skin: [0xcfb09a, 0xc8a88e, 0xd4b7a6], cloth: [0x8d8174], pants: [0x7a746e, 0x70767e],
    eye: [0xffb648], glow: [0xff8420],
  },
  turn: 5, accel: 6, attackMove: 0.35, flinch: 0.8, legAmp: 0.48,
  swellCentre: [0, 0.24, -0.02],
  build(add, pair, d, head) {
    add(G_TORSO, B_PELVIS, C_PANTS, 0, -0.1, 0, 0.46, 0.26, 0.36, 0, 0, 0, F_GIB);
    add(G_BLOB, B_CHEST, C_SKIN, 0, 0.17, -0.05, 0.8, 0.74, 0.74, 0, 0, 0, F_GIB | F_SWELL);   // belly
    add(G_BLOB, B_CHEST, C_SKIN, 0, 0.42, 0.01, 0.66, 0.42, 0.5, 0, 0, 0, F_GIB | F_SWELL);    // shoulders
    // Boils: front, flanks, back and shoulders.
    add(G_GLOW, B_CHEST, C_GLOW, -0.17, 0.26, -0.37, 0.17, 0.17, 0.14, 0, 0, 0, F_SWELL);
    add(G_GLOW, B_CHEST, C_GLOW, 0.19, 0.1, -0.36, 0.13, 0.13, 0.11, 0, 0, 0, F_SWELL);
    add(G_GLOW, B_CHEST, C_GLOW, 0.08, 0.38, -0.3, 0.1, 0.1, 0.09, 0, 0, 0, F_SWELL);
    add(G_GLOW, B_CHEST, C_GLOW, 0.37, 0.24, -0.08, 0.14, 0.15, 0.14, 0, 0, 0, F_SWELL);
    add(G_GLOW, B_CHEST, C_GLOW, -0.36, 0.12, 0.02, 0.15, 0.15, 0.15, 0, 0, 0, F_SWELL);
    add(G_GLOW, B_CHEST, C_GLOW, 0.12, 0.2, 0.31, 0.18, 0.18, 0.13, 0, 0, 0, F_SWELL);
    add(G_GLOW, B_CHEST, C_GLOW, -0.2, 0.5, 0.14, 0.13, 0.11, 0.13, 0, 0, 0, F_SWELL);
    addHead(add, pair, d, head);
    addLimbs(add, pair, d, {
      sleeve: C_SKIN, upperArm: 0.14, forearm: 0.11, hand: [0.09, 0.1, 0.05],
      thigh: 0.21, shin: 0.14, shinL: C_SKIN, shinR: C_SKIN, footSlot: C_SKIN2, foot: [0.12, 0.07, 0.22],
    });
  },
  loco(z, P) {
    const m = z.move; const t = z.animT; const ph = z.phase;
    const s = Math.sin(ph);
    swingLegs(P, ph, 0.48 * m, 0.18, 0.5 * m, 1);
    P[P_LEG_L_OUT] = 0.2; P[P_LEG_R_OUT] = 0.2;                // wide waddle
    P[P_HIP_ROLL] = 0.15 * m * s;
    P[P_SWAY] = -0.09 * m * s + 0.03 * Math.sin(t * 1.2);
    P[P_LEAN] = -0.1 + 0.04 * m * Math.sin(2 * ph);            // leans back under the belly
    P[P_NOD] = 0.1; P[P_TILT] = 0.12 * Math.sin(t * 1.1 + z.seedA * 3);
    P[P_JAW] = 0.35 + 0.1 * Math.sin(t * 2.6);
    P[P_ARM_L] = 0.2 - 0.25 * m * s; P[P_ARM_R] = 0.2 + 0.25 * m * s;
    P[P_ARM_L_OUT] = 0.85 + 0.12 * m * Math.sin(2 * ph); P[P_ARM_R_OUT] = 0.85 - 0.12 * m * Math.sin(2 * ph);
    P[P_ELBOW_L] = 0.5; P[P_ELBOW_R] = 0.5;
    P[P_SWELL] = 1 + 0.035 * Math.sin(t * 3);
  },
  wind(z, P) {             // arms thrown wide, head back, body ballooning and shuddering
    const u = clamp01(z.actT / z.actWind);
    setArms(P, -0.5, 1.3, 0.3);
    P[P_LEAN] = -0.3; P[P_NOD] = -0.45; P[P_JAW] = 1.0;
    P[P_SWELL] = 1.06 + 0.34 * u * u;
    P[P_ROLL] = 0.05 * Math.sin(z.animT * 55) * u;
  },
  strike() {},
});

// ---- brute 屠夫 ------------------------------------------------------------------------------
const BRUTE = defineRig({
  type: 'brute',
  dims: {
    thigh: 0.38, shin: 0.38, foot: 0.06, hipHalf: 0.14, waist: 0.16, chest: 0.56, neck: 0.11, headFwd: 0.08,
    shoulderHalf: 0.4, shoulderY: 0.45, upperArm: 0.34, foreArm: 0.34, top: 1.76, thick: 0.2,
  },
  head: { scale: 0.92, wide: 1.02, jaw: 1.3, eye: 0.046 },
  palette: {
    skin: [0xa69eb4, 0x9f9baa, 0xaea3b2], cloth: [0xc4bdaa, 0xb8b4ac], pants: [0x6e6876, 0x666c76],
    eye: [0xffffff], glow: [0xffffff],
  },
  turn: 2.2, accel: 3.5, attackMove: 0.35, flinch: 0.4, legAmp: 0.46,
  build(add, pair, d, head) {
    add(G_TORSO, B_PELVIS, C_PANTS, 0, -0.1, 0, 0.56, 0.32, 0.38, 0, 0, 0, F_GIB);
    add(G_TORSO, B_CHEST, C_SKIN, 0, -0.04, 0, 0.82, 0.62, 0.48, 0, 0, 0, F_GIB);
    add(G_BOX, B_CHEST, C_CLOTH, 0, 0.1, -0.215, 0.44, 0.66, 0.05, -0.04, 0, 0);            // butcher's apron
    add(G_BOX, B_CHEST, C_BLOOD, 0.06, 0.03, -0.245, 0.22, 0.26, 0.03, -0.04, 0, 0.35);
    add(G_BOX, B_CHEST, C_BLOOD, -0.03, 0.14, -0.243, 0.15, 0.2, 0.03, -0.04, 0, -0.5);
    add(G_BOX, B_CHEST, C_BLOOD, -0.1, 0.3, -0.24, 0.12, 0.1, 0.03, -0.04, 0, -0.3);
    pair(G_BLOB, B_ARM_L, C_SKIN, -0.02, 0.02, 0, 0.36, 0.32, 0.36, 0, 0, 0, F_GIB);        // deltoids
    add(G_BLOB, B_CHEST, C_SKIN2, 0, 0.5, 0.1, 0.5, 0.26, 0.36);                            // trapezius hump
    addHead(add, pair, d, head);
    // Left arm: slab of muscle ending in a fist.
    add(G_LIMB, B_ARM_L, C_SKIN, 0, 0.02, 0, 0.21, d.upperArm + 0.04, 0.21, 0, 0, 0, F_GIB);
    add(G_LIMB, B_FORE_L, C_SKIN, 0, 0.02, 0, 0.2, d.foreArm + 0.02, 0.2, 0, 0, 0, F_GIB);
    add(G_BOX, B_FORE_L, C_SKIN2, 0, -d.foreArm - 0.06, -0.01, 0.19, 0.2, 0.17, 0.2, 0, 0, F_GIB);
    // Right arm: the forearm has fused into a bone-studded club that widens toward its end.
    add(G_LIMB, B_ARM_R, C_SKIN, 0, 0.02, 0, 0.22, d.upperArm + 0.04, 0.22, 0, 0, 0, F_GIB);
    add(G_LIMB, B_FORE_R, C_SKIN2, 0, -0.66, 0, 0.34, 0.7, 0.34, Math.PI, 0, 0, F_GIB);
    add(G_BLOB, B_FORE_R, C_ACCENT, 0, -0.66, 0, 0.36, 0.26, 0.36, 0, 0, 0, F_GIB);
    add(G_SPIKE, B_FORE_R, C_ACCENT, 0.13, -0.56, 0, 0.1, 0.2, 0.1, 0, 0, -1.9);
    add(G_SPIKE, B_FORE_R, C_ACCENT, -0.13, -0.6, 0.02, 0.1, 0.2, 0.1, 0, 0, 1.9);
    add(G_SPIKE, B_FORE_R, C_ACCENT, 0, -0.5, -0.13, 0.1, 0.22, 0.1, -1.9, 0, 0);
    add(G_SPIKE, B_FORE_R, C_ACCENT, 0, -0.62, 0.13, 0.1, 0.18, 0.1, 1.9, 0, 0);
    pair(G_LIMB, B_LEG_L, C_PANTS, 0, 0.05, 0, 0.27, d.thigh + 0.07, 0.27, 0, 0, 0, F_GIB);
    pair(G_LIMB, B_SHIN_L, C_PANTS, 0, 0.02, 0, 0.2, d.shin + 0.02, 0.2, 0, 0, 0, F_GIB);
    pair(G_BOX, B_SHIN_L, C_DARK, 0, -d.shin - 0.02, -0.08, 0.18, 0.1, 0.32);               // boots
  },
  loco(z, P) {
    const m = z.move; const t = z.animT; const ph = z.phase;
    const s = Math.sin(ph);
    swingLegs(P, ph, 0.46 * m, 0.22, 0.62 * m, 1);
    P[P_LEG_L_OUT] = 0.12; P[P_LEG_R_OUT] = 0.12;
    P[P_HIP_ROLL] = 0.06 * m * s;
    P[P_LEAN] = 0.24 + 0.06 * m * Math.sin(2 * ph + 1) + 0.02 * Math.sin(t * 0.8);
    P[P_TWIST] = 0.18 * m * s;                                 // shoulders roll with each stomp
    P[P_SWAY] = -0.1 * m * s;
    P[P_NOD] = 0.08; P[P_LOOK] = 0.12 * Math.sin(t * 0.5 + z.seedA * 3);
    P[P_JAW] = 0.25 + 0.06 * Math.sin(t * 1.5);
    P[P_ARM_L] = 0.3 - 0.35 * m * s; P[P_ARM_L_OUT] = 0.28; P[P_ELBOW_L] = 0.45;
    P[P_ARM_R] = 0.12 + 0.2 * m * s; P[P_ARM_R_OUT] = 0.34; P[P_ELBOW_R] = 0.3;   // club carried low
  },
  wind(z, P) {             // club hauled overhead, body coiled back
    P[P_ARM_R] = 3.0; P[P_ELBOW_R] = 0.5; P[P_ARM_R_OUT] = 0.15;
    P[P_ARM_L] = 0.9; P[P_ARM_L_OUT] = 0.5; P[P_ELBOW_L] = 0.8;
    P[P_LEAN] = -0.28; P[P_TWIST] = -0.35; P[P_NOD] = -0.2; P[P_JAW] = 0.8;
    P[P_KNEE_L] += 0.15; P[P_KNEE_R] += 0.15;
  },
  strike(z, P) {           // smashed into the ground ahead
    P[P_ARM_R] = 1.05; P[P_ELBOW_R] = 0.1; P[P_ARM_R_OUT] = -0.1;
    P[P_ARM_L] = -0.3; P[P_ARM_L_OUT] = 0.4; P[P_ELBOW_L] = 0.6;
    P[P_LEAN] = 0.72; P[P_TWIST] = 0.3; P[P_NOD] = 0.1; P[P_JAW] = 0.5;
    P[P_KNEE_L] += 0.35; P[P_KNEE_R] += 0.35;
  },
});

// ---- boss 尸王 -------------------------------------------------------------------------------
const BOSS = defineRig({
  type: 'boss',
  dims: {
    thigh: 0.46, shin: 0.46, foot: 0.06, hipHalf: 0.11, waist: 0.13, chest: 0.46, neck: 0.15, headFwd: 0.035,
    shoulderHalf: 0.3, shoulderY: 0.4, upperArm: 0.36, foreArm: 0.36, top: 1.85, thick: 0.15,
  },
  head: { scale: 1, wide: 1, jaw: 1.25, eye: 0.052 },
  palette: {
    skin: [0x958aa3], cloth: [0x8f3e4a], pants: [0x5e5768], eye: [0xff1c2c], glow: [0xff4a26],
  },
  turn: 2.4, accel: 4, attackMove: 0.3, flinch: 0.15, legAmp: 0.44,
  build(add, pair, d, head) {
    add(G_TORSO, B_PELVIS, C_PANTS, 0, -0.1, 0, 0.38, 0.27, 0.26, 0, 0, 0, F_GIB);
    add(G_BOX, B_PELVIS, C_CLOTH, 0, -0.2, -0.125, 0.22, 0.38, 0.03, 0.1, 0, 0);            // loincloth
    add(G_BOX, B_PELVIS, C_CLOTH, 0, -0.22, 0.125, 0.28, 0.44, 0.03, -0.12, 0, 0);
    add(G_TORSO, B_CHEST, C_SKIN2, 0, -0.03, 0, 0.62, 0.52, 0.32, 0, 0, 0, F_GIB);
    add(G_GLOW, B_CHEST, C_GLOW, 0, 0.23, -0.095, 0.32, 0.32, 0.16);                        // heart-fire behind the ribs
    add(G_BOX, B_CHEST, C_ACCENT, 0, 0.25, -0.18, 0.04, 0.3, 0.04);                         // sternum
    for (let i = 0; i < 3; i++) {
      pair(G_BOX, B_CHEST, C_ACCENT, -0.1, 0.13 + i * 0.085, -0.168, 0.18, 0.032, 0.05, 0, 0.25, 0.22);
    }
    pair(G_BOX, B_ARM_L, C_ACCENT, -0.05, 0.05, 0, 0.32, 0.1, 0.34, 0, 0, 0.45, F_GIB);     // pauldrons
    pair(G_BOX, B_ARM_L, C_ACCENT, -0.12, -0.04, 0, 0.2, 0.08, 0.28, 0, 0, 1.0);
    pair(G_SPIKE, B_ARM_L, C_ACCENT, -0.08, 0.09, 0, 0.11, 0.3, 0.11, 0, 0, 0.6);
    add(G_SPIKE, B_CHEST, C_ACCENT, 0, 0.3, 0.13, 0.09, 0.2, 0.09, 1.0, 0, 0);              // spine horns
    add(G_SPIKE, B_CHEST, C_ACCENT, 0, 0.14, 0.14, 0.08, 0.16, 0.08, 1.2, 0, 0);
    add(G_LIMB, B_CHEST, C_SKIN, 0, d.chest + 0.07, 0, 0.13, 0.14, 0.13);
    addHead(add, pair, d, head);
    // Crown: six bone spikes splayed out of the skull.
    const crownY = d.neck + 0.09;
    const crownZ = -d.headFwd + 0.01;
    pair(G_SPIKE, B_HEAD, C_ACCENT, -0.045, crownY, crownZ - 0.07, 0.05, 0.25, 0.05, -0.38, 0, 0.28, F_HEAD);
    pair(G_SPIKE, B_HEAD, C_ACCENT, -0.085, crownY - 0.01, crownZ, 0.05, 0.21, 0.05, 0, 0, 0.55, F_HEAD);
    pair(G_SPIKE, B_HEAD, C_ACCENT, -0.05, crownY, crownZ + 0.07, 0.05, 0.17, 0.05, 0.5, 0, 0.3, F_HEAD);
    pair(G_SPIKE, B_JAW, C_ACCENT, -0.05, -0.01, -0.15, 0.03, 0.09, 0.03, -0.15, 0, 0, F_HEAD);   // tusks
    addLimbs(add, pair, d, {
      sleeve: C_SKIN, upperArm: 0.155, forearm: 0.135, hand: [0.13, 0.14, 0.08],
      thigh: 0.2, shin: 0.155, shinL: C_SKIN, shinR: C_SKIN, footSlot: C_SKIN2, foot: [0.14, 0.08, 0.3],
    });
    for (let i = -1; i <= 1; i++) {                                                          // claws
      pair(G_SPIKE, B_FORE_L, C_ACCENT, i * 0.042, -d.foreArm - 0.1, -0.035, 0.036, 0.17, 0.036, Math.PI - 0.25, 0, 0);
    }
  },
  loco(z, P) {
    const m = z.move; const t = z.animT; const ph = z.phase; const q = z.sprint;
    const s = Math.sin(ph);
    swingLegs(P, ph, (0.44 + 0.4 * q) * m, 0.16 + 0.22 * q, (0.55 + 0.55 * q) * m, 1);
    P[P_LEG_L_OUT] = 0.1; P[P_LEG_R_OUT] = 0.1;
    P[P_HIP_ROLL] = 0.04 * m * s;
    P[P_LEAN] = 0.14 + 0.5 * q + 0.04 * m * Math.sin(2 * ph);
    P[P_TWIST] = 0.14 * m * s;
    P[P_SWAY] = -0.05 * m * s + 0.02 * Math.sin(t * 0.8);
    P[P_NOD] = 0.22 - 0.5 * q;                                 // glares down at the player
    P[P_LOOK] = 0.1 * Math.sin(t * 0.5);
    P[P_JAW] = 0.25 + 0.6 * q + 0.06 * Math.sin(t * 1.7);
    const swing = 0.3 * m * s * (1 - q);
    P[P_ARM_L] = 0.15 - swing - 0.75 * q; P[P_ARM_R] = 0.15 + swing - 0.75 * q;
    P[P_ARM_L_OUT] = 0.3 + 0.25 * q; P[P_ARM_R_OUT] = 0.3 + 0.25 * q;
    P[P_ELBOW_L] = 0.45 + 0.1 * Math.sin(t) + 0.3 * q;
    P[P_ELBOW_R] = 0.45 + 0.1 * Math.sin(t + 1.3) + 0.3 * q;
  },
  wind(z, P, act) {
    const shake = 0.03 * Math.sin(z.animT * 48);
    if (act === ACT_CHARGE_TELE) {         // deep crouch, arms swept back, roaring
      setArms(P, -0.7, 0.8, 0.9);
      P[P_KNEE_L] = 0.8; P[P_KNEE_R] = 0.8; P[P_LEG_L] = 0; P[P_LEG_R] = 0;
      P[P_LEAN] = 0.68; P[P_NOD] = -0.6; P[P_JAW] = 1.15; P[P_ROLL] = shake;
    } else if (act === ACT_SLAM) {         // stretches tall, both fists high overhead
      setArms(P, 3.05, 0.2, 0.15);
      P[P_KNEE_L] = 0.08; P[P_KNEE_R] = 0.08;
      P[P_LEAN] = -0.32; P[P_NOD] = -0.3; P[P_JAW] = 0.9;
    } else if (act === ACT_ROAR) {         // arms spread low, head thrown back
      setArms(P, 0.2, 1.1, 0.7);
      P[P_LEAN] = -0.25; P[P_NOD] = -0.55; P[P_JAW] = 1.25; P[P_ROLL] = shake;
    } else {                               // melee: arms opened wide
      setArms(P, -0.4, 1.25, 0.6);
      P[P_LEAN] = -0.2; P[P_NOD] = 0; P[P_JAW] = 0.8;
    }
  },
  strike(z, P, act) {
    if (act === ACT_SLAM) {                // fists driven into the ground
      setArms(P, 0.95, 0.1, 0.05);
      P[P_KNEE_L] = 0.75; P[P_KNEE_R] = 0.75;
      P[P_LEAN] = 0.95; P[P_NOD] = 0.1; P[P_JAW] = 0.6;
    } else {                               // both claws clap shut in front
      setArms(P, 1.35, -0.18, 0.2);
      P[P_LEAN] = 0.6; P[P_NOD] = 0.25; P[P_JAW] = 0.5;
    }
  },
});

// =============================================================================================
// 3b. The figures of the journey's own three (src/campaign/special/), whom the wave game never makes.
//
// Each has motions of its own, `acts`: a name for a brain to play it by (tools.act() in
// src/minds.js) and the number its wind() and strike() are asked with. A figure with `acts` asks
// for no room in the buffers (createZombies: `caps`): each has fewer pieces of every kind than the
// richest of the horde's.
// =============================================================================================

// ---- the Mole 地鼠 ---------------------------------------------------------------------------
// It never climbs all the way out: what is seen of it is a broad earthy back, a low blunt head and
// two arms much too long for it, elbows above the head and shovel hands planted on the ground.
const ACT_REACH = 10;       // comes up with nothing in its hands: both arms thrown up
const ACT_HOLD = 11;        // both hands shut round a pair of legs, held for as long as it is let
const ACT_STUN = 12;        // knocked silly: the head hangs and rolls, the arms lie spread
const MOLE = defineRig({
  type: 'mole',
  acts: { reach: ACT_REACH, hold: ACT_HOLD, stun: ACT_STUN },
  dims: {
    thigh: 0.4, shin: 0.4, foot: 0.055, hipHalf: 0.12, waist: 0.13, chest: 0.46, neck: 0.1, headFwd: 0.13,
    shoulderHalf: 0.33, shoulderY: 0.4, upperArm: 0.5, foreArm: 0.56, top: 1.8, thick: 0.2,
  },
  head: { scale: 1.12, wide: 1.25, jaw: 1.35, eye: 0.034 },
  palette: {
    skin: [0x8f7a66, 0x86725e, 0x98826e], cloth: [0x77604a, 0x6f5c48], pants: [0x5f5348],
    blood: [0x5b4a39],                       // what is on it is earth: the wet, dark kind
    eye: [0xe8f0ff], glow: [0xe8f0ff],
  },
  turn: 7, accel: 14, attackMove: 0, flinch: 0.7, legAmp: 0.4,
  build(add, pair, d, head) {
    add(G_TORSO, B_PELVIS, C_PANTS, 0, -0.1, 0, 0.44, 0.28, 0.34, 0, 0, 0, F_GIB);
    add(G_TORSO, B_CHEST, C_SKIN, 0, -0.05, 0, 0.7, 0.56, 0.42, 0, 0, 0, F_GIB);
    // The earth it carries up with it: a saddle over the back, clods on the shoulders, more down the front.
    add(G_BLOB, B_CHEST, C_CLOTH, 0, 0.36, 0.13, 0.78, 0.42, 0.5, 0.2, 0.3, 0, F_GIB);
    pair(G_BLOB, B_CHEST, C_CLOTH, -0.31, 0.5, 0.03, 0.3, 0.19, 0.3, 0, 0.7, 0.2);
    add(G_BOX, B_CHEST, C_BLOOD, -0.12, 0.6, 0.12, 0.19, 0.13, 0.17, 0.3, 0.5, 0.2);
    add(G_BOX, B_CHEST, C_BLOOD, 0.2, 0.57, 0.17, 0.15, 0.12, 0.15, -0.2, 0.9, 0.3);
    add(G_BOX, B_CHEST, C_CLOTH, 0.1, 0.16, -0.2, 0.24, 0.16, 0.06, 0.1, 0, 0.3);
    add(G_BOX, B_CHEST, C_BLOOD, -0.14, 0.06, -0.2, 0.2, 0.14, 0.06, 0.1, 0, -0.4);
    add(G_LIMB, B_CHEST, C_SKIN2, 0, d.chest + 0.05, -0.05, 0.22, 0.17, 0.22, 0.5, 0, 0);
    addHead(add, pair, d, head);
    add(G_BLOB, B_HEAD, C_CLOTH, 0, d.neck + 0.1, -d.headFwd + 0.05, 0.27, 0.12, 0.26, 0.2, 0.4, 0, F_HEAD);     // a cap of earth
    addLimbs(add, pair, d, {
      sleeve: C_SKIN, upperArm: 0.155, forearm: 0.135, hand: [0.21, 0.2, 0.07],
      thigh: 0.17, shin: 0.13, shinL: C_PANTS, shinR: C_PANTS, footSlot: C_DARK, foot: [0.12, 0.07, 0.24],
    });
    pair(G_BLOB, B_FORE_L, C_BLOOD, 0, -d.foreArm + 0.12, 0, 0.18, 0.24, 0.18, 0, 0.5, 0);                    // earth to the wrists
    // Three claws a hand, broad and blunt: a spade of bone.
    for (let i = -1; i <= 1; i++) {
      pair(G_SPIKE, B_FORE_L, C_ACCENT, i * 0.07, -d.foreArm - 0.16, -0.03, 0.065, 0.2, 0.05, Math.PI - 0.4, 0, -i * 0.22);
    }
  },
  loco(z, P) {
    const m = z.move; const t = z.animT;
    // The legs never show. The arms walk it: one is planted while the other reaches over.
    P[P_LEG_L_OUT] = 0.08; P[P_LEG_R_OUT] = 0.08;
    P[P_KNEE_L] = 0.15; P[P_KNEE_R] = 0.15;
    const s = Math.sin(t * (2 + 9 * m));
    P[P_LEAN] = 0.42 + 0.03 * Math.sin(t * 1.3);
    P[P_SWAY] = 0.08 * s * (0.4 + m);
    P[P_NOD] = -0.34 + 0.05 * Math.sin(t * 1.1);
    P[P_LOOK] = 0.5 * jerk(t * 1.3 + z.seedA * 7);              // it smells its way: the snout turns in jerks
    P[P_TILT] = 0.22 * jerk(t * 1.3 + 30 + z.seedB * 7);
    P[P_JAW] = 0.3 + 0.12 * Math.sin(t * 2.4);
    P[P_ARM_L] = 2.05 + 0.2 * s; P[P_ARM_R] = 2.05 - 0.2 * s;
    P[P_ARM_L_OUT] = 0.62; P[P_ARM_R_OUT] = 0.62;
    P[P_ELBOW_L] = -1.42 - 0.1 * s; P[P_ELBOW_R] = -1.42 + 0.1 * s;
  },
  wind(z, P, act) {
    const t = z.animT;
    if (act === ACT_HOLD) {            // the back bent low, both arms straight out before it and shut, the head pulled in between
      const pull = 0.06 * Math.sin(t * 7);
      setArms(P, 1.74 + pull, -0.2, 0.1);
      P[P_LEAN] = 0.62 + pull; P[P_NOD] = -0.62; P[P_JAW] = 0.95 + 0.15 * Math.sin(t * 9); P[P_LOOK] = 0; P[P_SWAY] = 0.1 * Math.sin(t * 5);
    } else if (act === ACT_STUN) {
      setArms(P, 0.5, 1.15, 0.3);
      P[P_LEAN] = 0.75; P[P_NOD] = 0.5; P[P_TILT] = 0.45 * Math.sin(t * 3); P[P_SWAY] = 0.14 * Math.sin(t * 3 + 1); P[P_JAW] = 0.8; P[P_LOOK] = 0;
    } else {                           // both hands thrown up and shut on nothing
      setArms(P, 2.75, 0.18, 0.35 + 0.2 * Math.sin(t * 13));
      P[P_LEAN] = 0.05; P[P_NOD] = -0.75; P[P_JAW] = 1.1; P[P_LOOK] = 0;
    }
  },
  strike(z, P) {
    setArms(P, 1.3, -0.25, 0.2);
    P[P_LEAN] = 0.7; P[P_NOD] = -0.4; P[P_JAW] = 0.7;
  },
});

// ---- the Gong-Beater 敲锣人 -------------------------------------------------------------------
// The night watch of a county town, still on its round: a wide straw hat, a padded coat down to the
// shins on a body that has grown too thin for it, a brass gong before it on the left arm, a padded
// stick in the right hand, and a lantern on a crooked pole over the shoulder. The lantern is a glow
// (the unlit piece the eyes are made of) and grows with distance as they do, so that it is what is
// made out of it first.
const ACT_STROKE = 10;      // the stick comes round and meets the gong
const ACT_ALARM = 11;       // the same in haste, bent over the gong: one call a stroke
const ACT_BRASS = 12;       // a round has rung the gong: it starts back behind it
const ACT_LOOK = 13;        // it has stopped and holds the lantern's side forward: who is there?
const GONG = defineRig({
  type: 'gong',
  acts: { stroke: ACT_STROKE, alarm: ACT_ALARM, brass: ACT_BRASS, look: ACT_LOOK },
  dims: {
    thigh: 0.45, shin: 0.44, foot: 0.06, hipHalf: 0.09, waist: 0.12, chest: 0.45, neck: 0.18, headFwd: 0.035,
    shoulderHalf: 0.2, shoulderY: 0.37, upperArm: 0.29, foreArm: 0.27, top: 1.86, thick: 0.17,
  },
  head: { scale: 1, wide: 0.88, jaw: 1.05, eye: 0.03 },
  palette: {
    skin: [0xb7ae92, 0xada58c], cloth: [0x59647a, 0x4f5f74], pants: [0x4d5668],
    accent: [0xe0a93e],                      // brass
    blood: [0xc9ad76],                       // straw
    eye: [0xffd9a0], glow: [0xffb450],
  },
  turn: 2.6, accel: 4, attackMove: 0, flinch: 0.8, legAmp: 0.36,
  build(add, pair, d, head) {
    // The coat: quilted in two rolls over the chest, a belt, and a skirt that hangs from the hips.
    add(G_TORSO, B_PELVIS, C_CLOTH, 0, 0.12, 0, 0.6, 0.74, 0.5, Math.PI, 0, 0, F_GIB);
    add(G_TORSO, B_CHEST, C_CLOTH, 0, -0.06, 0, 0.5, 0.32, 0.36, 0, 0, 0, F_GIB);
    add(G_TORSO, B_CHEST, C_CLOTH, 0, 0.16, 0, 0.54, 0.34, 0.38, 0, 0, 0, F_GIB);
    add(G_BOX, B_CHEST, C_DARK, 0, -0.05, 0, 0.42, 0.05, 0.32);
    add(G_BLOB, B_CHEST, C_CLOTH, 0, 0.45, 0.02, 0.36, 0.17, 0.34);                         // the collar turned up
    addHead(add, pair, d, head);
    add(G_SPIKE, B_HEAD, C_BLOOD, 0, d.neck + 0.06, -d.headFwd, 0.74, 0.3, 0.74, 0, 0.3, 0, F_HEAD | F_GIB);       // the straw hat
    addLimbs(add, pair, d, {
      sleeve: C_CLOTH, upperArm: 0.15, forearm: 0.075, hand: [0.08, 0.12, 0.05],
      thigh: 0.14, shin: 0.1, shinL: C_PANTS, shinR: C_PANTS, footSlot: C_DARK, foot: [0.1, 0.07, 0.23],
    });
    pair(G_LIMB, B_FORE_L, C_CLOTH, 0, 0.03, 0, 0.145, 0.2, 0.145);                          // sleeves
    // The gong hangs from the left hand, its face to whoever stands before it (the forearm is held level:
    // its own -Y points ahead and its +Z down).
    add(G_LIMB, B_FORE_L, C_ACCENT, 0, -d.foreArm - 0.03, 0.27, 0.5, 0.05, 0.5, 0, 0.3, 0);
    add(G_LIMB, B_FORE_L, C_ACCENT, 0, -d.foreArm - 0.065, 0.27, 0.19, 0.05, 0.19, 0, 0.3, 0);
    add(G_BOX, B_FORE_L, C_DARK, 0, -d.foreArm - 0.05, 0.03, 0.03, 0.02, 0.12);                // its cord
    // The stick in the right hand, its head bound in cloth.
    add(G_LIMB, B_FORE_R, C_DARK, 0, -d.foreArm - 0.02, -0.03, 0.034, 0.44, 0.034, 0.7, 0, 0);
    add(G_BLOB, B_FORE_R, C_BLOOD, 0, -d.foreArm - 0.33, -0.3, 0.11, 0.13, 0.11, 0.7, 0, 0);
    // The pole: up from the belt behind, and out over the left shoulder; the lantern hangs from its end.
    add(G_LIMB, B_CHEST, C_DARK, -0.31, 1.02, 0.02, 0.034, 1.04, 0.034, -0.17, 0, -0.12);
    add(G_LIMB, B_CHEST, C_DARK, -0.36, 1.02, -0.36, 0.028, 0.42, 0.028, -1.45, 0, 0);
    add(G_GLOW, B_CHEST, C_GLOW, -0.36, 0.8, -0.34, 0.27, 0.34, 0.27, 0, 0, 0, F_EYE);
    add(G_BOX, B_CHEST, C_DARK, -0.36, 0.98, -0.34, 0.15, 0.035, 0.15);
    add(G_BOX, B_CHEST, C_DARK, -0.36, 0.62, -0.34, 0.13, 0.03, 0.13);
  },
  loco(z, P) {
    const m = z.move; const t = z.animT; const ph = z.phase;
    const s = Math.sin(ph);
    swingLegs(P, ph, 0.36 * m, 0.1, 0.42 * m, 1);
    P[P_LEG_L_OUT] = 0.03; P[P_LEG_R_OUT] = 0.03;
    P[P_HIP_ROLL] = 0.03 * m * s;
    P[P_LEAN] = 0.14 + 0.02 * Math.sin(2 * ph);
    P[P_SWAY] = 0.1 * m * s + 0.025 * Math.sin(t * 0.9);         // which swings the lantern
    P[P_TWIST] = 0.08 * m * s;
    P[P_NOD] = 0.12;
    P[P_LOOK] = 0.35 * Math.sin(t * 0.55 + z.seedA * 3);        // left, right: the watch looks about
    P[P_TILT] = 0.08 * z.seedB;
    P[P_JAW] = 0.2;
    P[P_ARM_L] = 0.42; P[P_ARM_L_OUT] = 0.1; P[P_ELBOW_L] = 1.15;
    P[P_ARM_R] = 0.1 - 0.18 * m * s; P[P_ARM_R_OUT] = 0.22; P[P_ELBOW_R] = 0.75;
  },
  wind(z, P, act) {
    if (act === ACT_LOOK) {            // rises to its height and leans the lantern out
      P[P_LEAN] = -0.05; P[P_TWIST] = -0.35; P[P_NOD] = -0.12; P[P_LOOK] = 0.35; P[P_JAW] = 0.45;
      P[P_ARM_R] = 0.5; P[P_ARM_R_OUT] = 0.5; P[P_ELBOW_R] = 1.5;
    } else if (act === ACT_BRASS) {
      P[P_LEAN] = -0.22; P[P_NOD] = -0.1; P[P_JAW] = 0.7; P[P_ARM_L] = 0.7; P[P_ELBOW_L] = 0.75;
      P[P_ARM_R_OUT] = 0.8; P[P_ELBOW_R] = 0.9; P[P_KNEE_L] = 0.3; P[P_KNEE_R] = 0.3;
    } else {                           // the stick drawn back, high for the alarm
      const high = act === ACT_ALARM;
      P[P_ARM_R] = high ? 1.5 : 0.25; P[P_ARM_R_OUT] = high ? 0.95 : 0.85; P[P_ELBOW_R] = high ? 1.3 : 1.05;
      P[P_TWIST] = -0.4; P[P_LEAN] = high ? 0.02 : 0.1; P[P_JAW] = high ? 0.95 : 0.25;
      P[P_ARM_L] = high ? 0.62 : 0.42; P[P_ELBOW_L] = high ? 0.95 : 1.15;
    }
  },
  strike(z, P, act) {                  // across the body and onto the brass
    const high = act === ACT_ALARM;
    P[P_ARM_R] = 0.72; P[P_ARM_R_OUT] = -0.42; P[P_ELBOW_R] = 0.95;
    P[P_ARM_L] = high ? 0.62 : 0.42; P[P_ELBOW_L] = high ? 0.95 : 1.15;
    P[P_TWIST] = 0.32; P[P_LEAN] = high ? 0.4 : 0.2; P[P_JAW] = high ? 0.95 : 0.25;
  },
});

// ---- the Lamp-Snuffer 灭灯人 -------------------------------------------------------------------
// Narrow and long, sooted from head to foot, a peaked hood drawn over the face: and one arm that has
// grown into a pole with a hook at the end, carried upright, a body's half again above its head.
// Nothing about it gives light but two small cold eyes and a spark as cold in the crook of the hook: the
// spark is a glow that grows with distance as the eyes do, so that somebody is seen to run where the
// lamps are out already.
const ACT_HOOK = 10;        // the hook is swung up and brought down on the lamp
const SNUFFER = defineRig({
  type: 'snuffer',
  acts: { hook: ACT_HOOK },
  dims: {
    thigh: 0.5, shin: 0.49, foot: 0.055, hipHalf: 0.07, waist: 0.12, chest: 0.42, neck: 0.16, headFwd: 0.05,
    shoulderHalf: 0.155, shoulderY: 0.36, upperArm: 0.34, foreArm: 0.34, top: 1.86, thick: 0.09,
  },
  head: { scale: 0.94, wide: 0.8, jaw: 1, eye: 0.04 },
  palette: {
    skin: [0x8b9199, 0x838a94], cloth: [0x60656f, 0x5a606b], pants: [0x535862],      // ash: made out against a dark street and a lit wall
    accent: [0x9aa0a6],                      // iron
    eye: [0x86c8ff], glow: [0x86c8ff],
  },
  turn: 7.5, accel: 11, attackMove: 0, flinch: 1.1, legAmp: 0.9,
  build(add, pair, d, head) {
    add(G_TORSO, B_PELVIS, C_PANTS, 0, -0.09, 0, 0.23, 0.24, 0.17, 0, 0, 0, F_GIB);
    add(G_TORSO, B_CHEST, C_CLOTH, 0, -0.04, 0, 0.3, 0.5, 0.18, 0, 0, 0, F_GIB);
    add(G_BOX, B_CHEST, C_CLOTH, -0.06, -0.12, 0.08, 0.12, 0.34, 0.03, -0.25, 0, 0.1);        // tatters that trail
    add(G_BOX, B_CHEST, C_CLOTH, 0.07, -0.1, 0.09, 0.1, 0.26, 0.03, -0.35, 0, -0.14);
    add(G_LIMB, B_CHEST, C_SKIN2, 0, d.chest + 0.07, 0, 0.08, 0.16, 0.08);
    addHead(add, pair, d, head);
    add(G_SPIKE, B_HEAD, C_CLOTH, 0, d.neck - 0.02, -d.headFwd + 0.05, 0.27, 0.42, 0.3, 0.35, 0, 0, F_HEAD | F_GIB);   // the hood, its peak drawn back
    addLimbs(add, pair, d, {
      sleeve: C_CLOTH, upperArm: 0.075, forearm: 0.062, hand: [0.06, 0.12, 0.04],
      thigh: 0.105, shin: 0.08, shinL: C_PANTS, shinR: C_PANTS, footSlot: C_DARK, foot: [0.075, 0.055, 0.22],
    });
    // The right arm runs on: a shaft as long again, a crook at its end and the point turned back. The
    // crook stands half across the body, so that it is a hook from the front and from the side.
    add(G_LIMB, B_FORE_R, C_SKIN2, 0, -d.foreArm + 0.04, 0, 0.068, 0.92, 0.068, 0, 0, 0, F_GIB);
    add(G_LIMB, B_FORE_R, C_ACCENT, 0.01, -d.foreArm - 0.82, 0.01, 0.075, 0.4, 0.075, 0.95, 0.8, 0);
    add(G_SPIKE, B_FORE_R, C_ACCENT, -0.21, -d.foreArm - 1.03, -0.2, 0.11, 0.52, 0.09, -0.5, 0.8, 0);
    add(G_BLOB, B_FORE_R, C_DARK, 0, -d.foreArm - 0.1, 0, 0.11, 0.2, 0.11);
    add(G_GLOW, B_FORE_R, C_GLOW, -0.13, -d.foreArm - 0.98, -0.12, 0.17, 0.17, 0.17, 0, 0, 0, F_EYE);
  },
  loco(z, P) {
    const m = z.move; const t = z.animT; const ph = z.phase;
    const s = Math.sin(ph);
    const idle = 1 - m;
    swingLegs(P, ph, 0.9 * m, 0.2 + 0.25 * idle, 1.15 * m, 1);
    P[P_LEG_L_OUT] = 0.02; P[P_LEG_R_OUT] = 0.02;
    P[P_HIP_YAW] = 0.1 * m * s;
    P[P_LEAN] = 0.3 + 0.14 * m;
    P[P_TWIST] = -0.12 * m * s;
    P[P_NOD] = -0.16 - 0.1 * m;
    P[P_LOOK] = 0.3 * jerk(t * 2.6 + z.seedA * 9);
    P[P_TILT] = 0.2 * jerk(t * 2.6 + 40 + z.seedB * 9);
    P[P_JAW] = 0.12;
    P[P_ARM_L] = 0.25 - 0.9 * m * s; P[P_ARM_L_OUT] = 0.12; P[P_ELBOW_L] = 0.7 + 0.5 * m;
    // The hook is carried upright: the upper arm along the body, the pole up past the shoulder.
    P[P_ARM_R] = 0.2 + 0.1 * m * s; P[P_ARM_R_OUT] = 0.28; P[P_ELBOW_R] = 2.95 - 0.06 * m * s;
  },
  wind(z, P) {             // on its toes, the pole laid far back
    P[P_ARM_R] = 2.6; P[P_ARM_R_OUT] = 0.15; P[P_ELBOW_R] = 1.35 + 0.08 * Math.sin(z.animT * 11);
    P[P_ARM_L] = 1.9; P[P_ELBOW_L] = 0.3;
    P[P_LEAN] = -0.2; P[P_NOD] = -0.6; P[P_KNEE_L] = 0.05; P[P_KNEE_R] = 0.05; P[P_JAW] = 0.4;
  },
  strike(z, P) {           // and brought over and down
    P[P_ARM_R] = 2.35; P[P_ARM_R_OUT] = 0.05; P[P_ELBOW_R] = 0.05;
    P[P_ARM_L] = 0.5; P[P_ELBOW_L] = 0.9;
    P[P_LEAN] = 0.35; P[P_NOD] = -0.35; P[P_JAW] = 0.2;
  },
});

const RIGS = {
  walker: WALKER, runner: RUNNER, spitter: SPITTER, exploder: EXPLODER, brute: BRUTE, boss: BOSS,
  mole: MOLE, gong: GONG, snuffer: SNUFFER,
};

// Palettes: hex lists → linear RGB triples, indexed by slot.
for (const type in RIGS) {
  const rig = RIGS[type];
  const src = rig.palette;
  const table = new Array(SLOT_COUNT);
  table[C_SKIN] = src.skin.map(linear);
  table[C_SKIN2] = null;                    // derived from the chosen skin tone
  table[C_CLOTH] = src.cloth.map(linear);
  table[C_PANTS] = src.pants.map(linear);
  table[C_ACCENT] = src.accent ? src.accent.map(linear) : [BONE];
  table[C_BLOOD] = src.blood ? src.blood.map(linear) : [GORE];
  table[C_DARK] = [DARK];
  table[C_EYE] = src.eye.map(linear);
  table[C_GLOW] = src.glow.map(linear);
  rig.colours = table;
  // Metres travelled per full gait cycle at scale 1, so feet do not skate.
  rig.cycle = 4 * (rig.dims.thigh + rig.dims.shin + rig.dims.foot) * Math.sin(rig.legAmp);
}

/** Fill a zombie's private palette: random outfit plus a slight brightness / warmth shift. */
function paint(rig, col, random) {
  const bright = 0.9 + random() * 0.2;
  const warm = (random() - 0.5) * 0.1;
  for (let s = 0; s < SLOT_COUNT; s++) {
    const options = rig.colours[s];
    if (!options) continue;
    const c = options[(random() * options.length) | 0];
    const lit = s < C_EYE;
    col[s * 3] = c[0] * (lit ? bright * (1 + warm) : 1);
    col[s * 3 + 1] = c[1] * (lit ? bright : 1);
    col[s * 3 + 2] = c[2] * (lit ? bright * (1 - warm) : 1);
  }
  col[C_SKIN2 * 3] = col[C_SKIN * 3] * 0.68;
  col[C_SKIN2 * 3 + 1] = col[C_SKIN * 3 + 1] * 0.66;
  col[C_SKIN2 * 3 + 2] = col[C_SKIN * 3 + 2] * 0.7;
}

// =============================================================================================
// 4. Poses
// =============================================================================================

const POSE = new Float64Array(POSE_SIZE);
const POSE_WIND = new Float64Array(POSE_SIZE);
const POSE_STRIKE = new Float64Array(POSE_SIZE);

function mixTo(index, target, w) {
  POSE[index] += (target - POSE[index]) * w;
}

/** Climbing out of the ground: hands first, then head and shoulders, wobbling upright. */
function applyRise(z, riseTime) {
  const P = POSE;
  const u = clamp01(z.riseT / riseTime);
  const up = 1 - (1 - u) * (1 - u);
  P[P_Y] -= z.riseDepth * (1 - up);
  const claw = 1 - smoothstep(0.5, 1, u);
  mixTo(P_ARM_L, 2.75 + 0.2 * Math.sin(u * 14), claw);
  mixTo(P_ARM_R, 2.95 + 0.2 * Math.sin(u * 14 + 2), claw);
  mixTo(P_ARM_L_OUT, 0.2, claw); mixTo(P_ARM_R_OUT, 0.3, claw);
  mixTo(P_ELBOW_L, 0.35 + 0.25 * Math.sin(u * 17), claw);
  mixTo(P_ELBOW_R, 0.3 + 0.25 * Math.sin(u * 17 + 1.5), claw);
  mixTo(P_LEAN, 0.1, claw); mixTo(P_NOD, -0.55, claw); mixTo(P_JAW, 0.75, claw);
  mixTo(P_KNEE_L, 0.05, claw); mixTo(P_KNEE_R, 0.05, claw);
  mixTo(P_LEG_L, 0, claw); mixTo(P_LEG_R, 0, claw);
  P[P_ROLL] += 0.1 * Math.sin(u * 10 + z.seedA * 3) * (1 - u);
  P[P_PITCH] -= 0.1 * (1 - u);
}

/** Recoil from a hit, in the direction the blow pushed (zombie-local). */
function applyFlinch(z) {
  const f = z.flinch * z.rig.flinch;
  if (f < 0.01) return;
  const P = POSE;
  const back = z.flinchZ;
  const side = z.flinchX;
  P[P_LEAN] -= 0.5 * f * back; P[P_SWAY] += 0.35 * f * side; P[P_TWIST] += 0.3 * f * side;
  P[P_NOD] -= 0.45 * f * back; P[P_TILT] += 0.3 * f * side;
  P[P_ARM_L_OUT] += 0.4 * f; P[P_ARM_R_OUT] += 0.4 * f;
  P[P_ARM_L] -= 0.3 * f * back; P[P_ARM_R] -= 0.3 * f * back;
  P[P_KNEE_L] += 0.18 * f; P[P_KNEE_R] += 0.18 * f;
  P[P_JAW] += 0.3 * f;
}

/** Toppling over (backward or forward), settling into a sprawled pose, later sinking away. */
function applyDeath(z, corpseTime) {
  const P = POSE;
  const dims = z.rig.dims;
  const q = z.deathT / (FALL_TIME * (0.75 + 0.25 * z.scale));
  let a;
  if (q < 1) {
    a = q * q * (0.85 + 0.15 * q);
  } else {                                  // a small bounce as the body lands
    const r = q - 1;
    a = 1 - 0.07 * Math.exp(-r * 6) * Math.abs(Math.sin(r * 9));
  }
  const angle = a * HALF_PI * 0.985;
  const onBack = z.fallDir > 0;
  P[P_PITCH] += z.fallDir * angle;
  P[P_Y] += Math.sin(angle) * dims.thick * z.scale;
  P[P_ROLL] += 0.1 * z.seedA * a;

  const limp = smoothstep(0, 0.9, q);
  const sa = z.seedA;
  const sb = z.seedB;
  if (onBack) {
    mixTo(P_ARM_L, 0.05, limp); mixTo(P_ARM_R, 0.1, limp);
    mixTo(P_ARM_L_OUT, 1.0 + 0.4 * sa, limp); mixTo(P_ARM_R_OUT, 0.65 - 0.3 * sa, limp);
    mixTo(P_ELBOW_L, 0.45, limp); mixTo(P_ELBOW_R, 0.2, limp);
    mixTo(P_KNEE_L, 0.1, limp); mixTo(P_KNEE_R, 0.25 + 0.3 * Math.abs(sb), limp);
    mixTo(P_LEAN, -0.05, limp); mixTo(P_NOD, -0.2, limp);
  } else {
    mixTo(P_ARM_L, 0.08, limp); mixTo(P_ARM_R, 0.05, limp);
    mixTo(P_ARM_L_OUT, 2.2 + 0.3 * sa, limp); mixTo(P_ARM_R_OUT, 0.55 - 0.25 * sa, limp);
    mixTo(P_ELBOW_L, 0.1, limp); mixTo(P_ELBOW_R, 0.12, limp);
    mixTo(P_KNEE_L, 0.08, limp); mixTo(P_KNEE_R, 0.12, limp);
    mixTo(P_LEAN, 0.04, limp); mixTo(P_NOD, -0.25, limp);
  }
  mixTo(P_LEG_L, 0, limp); mixTo(P_LEG_R, 0, limp);
  mixTo(P_LEG_L_OUT, 0.16, limp); mixTo(P_LEG_R_OUT, 0.22 + 0.1 * sb, limp);
  mixTo(P_SWAY, 0.1 * sb, limp); mixTo(P_TWIST, 0, limp);
  mixTo(P_HIP_ROLL, 0, limp); mixTo(P_HIP_YAW, 0, limp);
  mixTo(P_LOOK, (sb > 0 ? 0.8 : -0.8), limp); mixTo(P_TILT, 0.3 * sa, limp);
  mixTo(P_JAW, 0.6, limp);

  if (q < 1) {                              // knees give way and limbs fling while it drops
    const buckle = Math.sin(Math.PI * q);
    P[P_KNEE_L] += 0.5 * buckle; P[P_KNEE_R] += 0.7 * buckle;
    P[P_LEAN] += (onBack ? -0.3 : 0.4) * buckle;
    P[P_ARM_L_OUT] += 0.4 * buckle; P[P_ARM_R_OUT] += 0.4 * buckle;
  }
  if (z.deathT > corpseTime) {
    P[P_Y] -= (z.deathT - corpseTime) * ((2 * dims.thick * z.scale + 0.25) / SINK_TIME);
  }
}

/**
 * One that stands and watches (see hold() and watch()): its arms hang at its sides, its back is straighter
 * than a hunting one's, and its chin is up where what it watches is high above it. Caught in mid-step it
 * has a foot in the air for as long as it is held in it. Its head may be turned aside.
 */
function applyStance(z) {
  const P = POSE;
  const s = z.stance;
  const w = smoothstep(0, 1, s.hang);
  if (w > 0) {
    const a = z.seedA;
    const b = z.seedB;
    mixTo(P_ARM_L, 0.06 + 0.06 * a, w); mixTo(P_ARM_R, 0.03 - 0.06 * a, w);
    mixTo(P_ARM_L_OUT, 0.07 + 0.03 * b, w); mixTo(P_ARM_R_OUT, 0.09 - 0.03 * b, w);
    mixTo(P_ELBOW_L, 0.14 + 0.05 * b, w); mixTo(P_ELBOW_R, 0.18 - 0.05 * b, w);
    mixTo(P_LEAN, 0.1 + 0.04 * a, w);
    mixTo(P_SWAY, P[P_SWAY] * 0.4, w); mixTo(P_TILT, P[P_TILT] * 0.4, w); mixTo(P_LOOK, P[P_LOOK] * 0.3, w);
    if (s.step > 0) {                       // it walks: what hangs swings a little, and it rolls from leg to leg
      const g = s.step * w;
      const k = Math.sin(z.phase);
      P[P_ARM_L] -= 0.13 * g * k; P[P_ARM_R] += 0.1 * g * k;
      P[P_SWAY] += 0.07 * g * k; P[P_LEAN] += 0.05 * g;
    }
    // The chin by what the head does in the world: up to the picture, or level at whoever it looks at.
    mixTo(P_NOD, -CHIN_UP * s.up - P[P_LEAN], w);
  }
  if (s.foot > 0) {                         // the leg that was on its way forward stays up
    const k = smoothstep(0, 0.1, s.foot) * smoothstep(0, 0.06, s.caught - s.foot);
    const left = Math.cos(z.phase) >= 0;
    const leg = left ? P_LEG_L : P_LEG_R;
    const knee = left ? P_KNEE_L : P_KNEE_R;
    mixTo(leg, Math.max(P[leg], 0.5), k);
    mixTo(knee, Math.max(P[knee], 1), k);
  }
  P[P_LOOK] += s.head;
}

/** Fill POSE for a zombie record (living or corpse). */
function computePose(z, tuning) {
  const P = POSE;
  P.fill(0);
  P[P_SWELL] = 1;
  const rig = z.rig;
  rig.loco(z, P);
  if (z.stance !== null) applyStance(z);
  if (z.groan > 0) P[P_JAW] += 0.55 * Math.sin(Math.PI * clamp01(z.groan / GROAN_TIME));

  if (z.act !== ACT_NONE && z.actW > 0.002) {
    // k1 = weight of the wind-up pose, k2 = weight of the strike pose.
    let k1 = 1;
    let k2 = 0;
    const t = z.actT;
    const strikeStart = z.actWind - z.actStrike * 0.6;   // the swing starts just before it lands
    if (z.actStrike > 0 && t >= strikeStart) {
      const s = (t - strikeStart) / z.actStrike;
      if (s < 1) {
        k2 = 1 - (1 - s) * (1 - s);
        k1 = 1 - k2;
      } else {
        k1 = 0;
        k2 = 1 - smoothstep(0, 1, (s - 1) * z.actStrike / z.actRecover);
      }
    } else {
      const u = clamp01(t / Math.min(z.actWind, 0.4));
      k1 = 1 - (1 - u) * (1 - u) * (1 - u);
    }
    k1 *= z.actW;
    k2 *= z.actW;
    if (k1 > 0) { POSE_WIND.set(P); rig.wind(z, POSE_WIND, z.act); }
    if (k2 > 0) { POSE_STRIKE.set(P); rig.strike(z, POSE_STRIKE, z.act); }
    for (let i = 0; i < POSE_SIZE; i++) {
      const base = P[i];
      let v = base;
      if (k1 > 0) v += (POSE_WIND[i] - base) * k1;
      if (k2 > 0) v += (POSE_STRIKE[i] - base) * k2;
      P[i] = v;
    }
  }

  applyFlinch(z);
  if (z.state === 'rising' && !z.mind) applyRise(z, tuning.riseTime);
  else if (z.state === 'dead' && z.fuse <= 0) applyDeath(z, tuning.corpseTime);
  // One that stands in the ground (src/minds.js): as deep as it does. Dead, it comes to lie on it.
  if (z.mind && z.mind.depth > 0) P[P_Y] -= z.mind.depth * (z.state === 'dead' ? 1 - smoothstep(0, FALL_TIME, z.deathT) : 1);
}

/** Build the bone matrices for POSE and record where the head centre ended up. */
function buildBones(z) {
  const P = POSE;
  const d = z.rig.dims;
  // Hip height follows the legs so the lower foot always touches the ground (free bob).
  const hipL = P[P_LEG_L] + P[P_KNEE_L] * 0.5;
  const hipR = P[P_LEG_R] + P[P_KNEE_R] * 0.5;
  const dropL = d.thigh * Math.cos(hipL) + d.shin * Math.cos(hipL - P[P_KNEE_L]);
  const dropR = d.thigh * Math.cos(hipR) + d.shin * Math.cos(hipR - P[P_KNEE_R]);
  const hipY = (dropL > dropR ? dropL : dropR) + d.foot;

  const J = JOINT;
  J[0] = z.pos.x; J[1] = z.pos.y + P[P_Y]; J[2] = z.pos.z; J[3] = P[P_PITCH]; J[4] = z.yaw; J[5] = P[P_ROLL];
  setBone(B_ROOT, B_IDENTITY);
  const s = z.scale;
  for (let i = 0; i < 9; i++) BONES[i] *= s;
  J[0] = 0; J[1] = hipY; J[2] = 0; J[3] = -P[P_HIP_LEAN]; J[4] = P[P_HIP_YAW]; J[5] = -P[P_HIP_ROLL];
  setBone(B_PELVIS, B_ROOT);
  J[0] = 0; J[1] = d.waist; J[2] = 0; J[3] = -P[P_LEAN]; J[4] = P[P_TWIST]; J[5] = -P[P_SWAY];
  setBone(B_CHEST, B_PELVIS);
  J[0] = 0; J[1] = d.chest; J[2] = 0; J[3] = -P[P_NOD]; J[4] = P[P_LOOK]; J[5] = -P[P_TILT];
  setBone(B_HEAD, B_CHEST);
  J[0] = 0; J[1] = d.jawY; J[2] = d.jawZ; J[3] = -P[P_JAW]; J[4] = 0; J[5] = 0;
  setBone(B_JAW, B_HEAD);
  J[0] = -d.shoulderHalf; J[1] = d.shoulderY; J[2] = 0; J[3] = P[P_ARM_L]; J[4] = 0; J[5] = -P[P_ARM_L_OUT];
  setBone(B_ARM_L, B_CHEST);
  J[0] = 0; J[1] = -d.upperArm; J[2] = 0; J[3] = P[P_ELBOW_L]; J[4] = 0; J[5] = 0;
  setBone(B_FORE_L, B_ARM_L);
  J[0] = d.shoulderHalf; J[1] = d.shoulderY; J[2] = 0; J[3] = P[P_ARM_R]; J[4] = 0; J[5] = P[P_ARM_R_OUT];
  setBone(B_ARM_R, B_CHEST);
  J[0] = 0; J[1] = -d.upperArm; J[2] = 0; J[3] = P[P_ELBOW_R]; J[4] = 0; J[5] = 0;
  setBone(B_FORE_R, B_ARM_R);
  J[0] = -d.hipHalf; J[1] = 0; J[2] = 0; J[3] = hipL; J[4] = 0; J[5] = -P[P_LEG_L_OUT];
  setBone(B_LEG_L, B_PELVIS);
  J[0] = 0; J[1] = -d.thigh; J[2] = 0; J[3] = -P[P_KNEE_L]; J[4] = 0; J[5] = 0;
  setBone(B_SHIN_L, B_LEG_L);
  J[0] = d.hipHalf; J[1] = 0; J[2] = 0; J[3] = hipR; J[4] = 0; J[5] = P[P_LEG_R_OUT];
  setBone(B_LEG_R, B_PELVIS);
  J[0] = 0; J[1] = -d.thigh; J[2] = 0; J[3] = -P[P_KNEE_R]; J[4] = 0; J[5] = 0;
  setBone(B_SHIN_R, B_LEG_R);

  const B = BONES;
  const hy = d.neck;
  const hz = -d.headFwd;
  z.headX = B[B_HEAD + 3] * hy + B[B_HEAD + 6] * hz + B[B_HEAD + 9];
  z.headY = B[B_HEAD + 4] * hy + B[B_HEAD + 7] * hz + B[B_HEAD + 10];
  z.headZ = B[B_HEAD + 5] * hy + B[B_HEAD + 8] * hz + B[B_HEAD + 11];
}

// =============================================================================================
// 5. The system
// =============================================================================================

// AI sub-states of state 'special'.
const SUB_NONE = 0;
const SUB_SPIT = 1;
const SUB_CHARGE_TELE = 2;
const SUB_CHARGE = 3;
const SUB_SLAM_TELE = 4;
const SUB_SLAM_END = 5;
const SUB_ROAR = 6;

// Keep the record under 128 fields. Measured in Chromium: with 128 or more, every fractional
// number written to a record was boxed on the heap, and the zombie frame made four times the
// garbage (26 KB a frame with 46 zombies against 6.6 KB); Node's V8 does the same. It has 124:
// what is worked out and used within one pass (separate()'s scratch) lives in typed arrays by
// index instead, and test/zombies.test.js fails when the record reaches 128.
function makeRecord() {
  return {
    // ---- public (see the contract) ----
    id: 0, type: 'walker', def: null, alive: false, pos: new THREE.Vector3(), yaw: 0,
    radius: 0, height: 0, health: 0, maxHealth: 0, state: 'dead',
    // ---- private ----
    rig: null, scale: 1, col: new Float32Array(SLOT_COUNT * 3),
    speed: 0, damageMul: 1, modHp: 1, modSpeed: 1, modBossHp: 1, modCompany: 1, mass: 1, stopDist: 1, arriveDist: ARRIVE_DIST,
    stateT: 0, sub: SUB_NONE, struck: false,
    vel: 0, kvx: 0, kvz: 0, fx: 0, fz: -1, sepX: 0, sepZ: 0, blocked: false, press: 0, queue: 0, flank: 1,
    place: 0, atPrey: false, goes: false, waits: false, still: false,
    wx: 0, wz: -1, spanIn: new Float64Array(2 + 6 * SPAN_CAP), spanN: 0, pace: 0, side: 0, veer: 0, unseen: 0, standOff: 0,
    drumSide: 0, drumHold: 0, propSide: 0, propHold: 0, slides: false,
    prevX: 0, prevZ: 0, fwdSpeed: 0, wantMove: false,
    atkCd: 0, spitCd: 0, chargeCd: 0, slamCd: 0, specialCd: 0, summonsDone: 0, summonQueue: 0,
    los: true, losT: 0, sidestep: 0, stuckT: 0, stuckN: 0, stuckHeld: 0, stuckPush: 0, stuckX: 0, stuckZ: 0,
    wayYaw: 0, wayNow: 0, turned: false, queued: false, jammed: false,
    wanderT: 0, wanderX: 0, wanderZ: 0, wanderGo: false, groanT: 0,
    // animation
    animT: 0, phase: 0, move: 0, aggro: 0, sprint: 0, seedA: 0, seedB: 0,
    act: ACT_NONE, actT: 0, actWind: 1, actStrike: 0, actRecover: 0.3, actW: 0, acting: false,
    flinch: 0, flinchX: 0, flinchZ: 0, flash: 0, flashHold: 0, shot: false, groan: 0, pulse: 0, heat: 0,
    riseT: 0, riseDepth: 0, deathT: 0, fallDir: 1, headless: false, fuse: 0,
    // Standing where it was put and not hunting yet (see spawn() and wake()). Kept before the hit
    // testing fields: test/zombies.test.js reads the literal up to its last one.
    dormant: false,
    // Whom it hunts: an index into ctx.survivors (see choosePrey()). 0 wherever one survivor walks
    // alone, the wave game first of all; -1 while it hunts nobody yet (dormant beside a squad).
    prey: 0,
    // What a game mode's own creature thinks with, null for every type of the horde (src/minds.js).
    mind: null,
    // How it stands and watches (hold(), watch(), turn()): null for everyone no game mode has asked to.
    stance: null,
    // hit testing
    headX: 0, headY: 0, headZ: 0, bodyTop: 0, boundR: 1,
  };
}

/**
 * @param {object} ctx  shared context (see main.js)
 */
/**
 * What it costs a zombie to hunt one survivor, in metres (the cheapest is its prey):
 * the metres of the way to them, `perHunter` for every other zombie already hunting them, `keep`
 * less when they are its prey now, and `down` more when they lie on the ground.
 * @param {{perHunter: number, keep: number, down: number}} rule  CONFIG.campaign.prey
 * @param {number} metres   the way to the survivor
 * @param {number} hunters  zombies hunting them, this one not counted
 * @param {boolean} mine    they are this zombie's prey now
 * @param {boolean} down    they are on the ground
 */
export function preyCost(rule, metres, hunters, mine, down) {
  return metres + rule.perHunter * hunters - (mine ? rule.keep : 0) + (down ? rule.down : 0);
}

/**
 * The choice of prey among `count` survivors: the index of the cheapest that can be hunted, the
 * first of them on a tie; -1 when nobody can. With one who can there is nothing to weigh, and
 * costOf is never asked.
 * @param {number} count
 * @param {(k: number) => boolean} canHunt  is that survivor there and alive
 * @param {(k: number) => number} costOf    preyCost() of that survivor
 */
export function pickPrey(count, canHunt, costOf) {
  let first = -1;
  let more = false;
  for (let k = 0; k < count; k++) {
    if (!canHunt(k)) continue;
    if (first < 0) first = k; else { more = true; break; }
  }
  if (!more) return first;
  let best = -1;
  let bestCost = Infinity;
  for (let k = first; k < count; k++) {
    if (!canHunt(k)) continue;
    const cost = costOf(k);
    if (best < 0 || cost < bestCost) { best = k; bestCost = cost; }
  }
  return best;
}

export function createZombies(ctx) {
  const cfg = ctx.config;
  const tuning = cfg.zombie;
  const events = ctx.events;
  const rng = () => ctx.rng();

  // ---- render objects -----------------------------------------------------------------------
  const group = new THREE.Group();
  group.name = 'zombies';
  const geometries = buildGeometries();
  const bodyMaterial = makeBodyMaterial();
  // Unlit and fog-free: eyes, boils and acid stay visible as points of light deep in the fog.
  const glowMaterial = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, toneMapped: false });

  const extras = [CHUNK_CAP, CHUNK_CAP >> 1, CHUNK_CAP >> 2, CHUNK_CAP + MOUND_CAP * 4, CHUNK_CAP + MOUND_CAP, 96, GLOB_CAP * 3];
  const caps = new Array(GEOM_COUNT);
  const meshes = new Array(GEOM_COUNT);
  const matrices = new Array(GEOM_COUNT);
  const colours = new Array(GEOM_COUNT);
  const counts = new Int32Array(GEOM_COUNT);
  for (let g = 0; g < GEOM_COUNT; g++) {
    let perBody = 0;
    for (const type in RIGS) {
      // The figures of a game mode's own creatures ask for no room of their own: a chapter holds 24
      // infected, and a frame's room is for 108 of the richest of the horde's.
      if (type !== 'boss' && !RIGS[type].acts && RIGS[type].perGeom[g] > perBody) perBody = RIGS[type].perGeom[g];
    }
    caps[g] = perBody * BODY_CAP + BOSS.perGeom[g] * 3 + extras[g];
    const mesh = new THREE.InstancedMesh(geometries[g], g === G_GLOW ? glowMaterial : bodyMaterial, caps[g]);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(caps[g] * 3), 3);
    mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    mesh.raycast = () => {};   // hit testing goes through raycast() below, never THREE.Raycaster
    mesh.receiveShadow = false;
    mesh.count = 0;
    mesh.visible = false;
    // The bottom row of every instance matrix is constant; only the 3x4 part is rewritten.
    const arr = mesh.instanceMatrix.array;
    arr.fill(0);
    for (let i = 15; i < arr.length; i += 16) arr[i] = 1;
    meshes[g] = mesh;
    matrices[g] = arr;
    colours[g] = mesh.instanceColor.array;
    group.add(mesh);
  }
  ctx.scene.add(group);

  function applyQuality() {
    const shadows = !!(ctx.quality && ctx.quality.shadows);
    for (let g = 0; g < GEOM_COUNT; g++) meshes[g].castShadow = shadows && g !== G_GLOW;
  }
  applyQuality();
  events.on('quality:change', applyQuality);

  // ---- pools --------------------------------------------------------------------------------
  const freeRecords = [];
  for (let i = 0; i < BODY_CAP; i++) freeRecords.push(makeRecord());
  /** Living zombies (public). */
  const list = [];
  /** Dead bodies still on show: falling, lying, sinking, or exploders on a short fuse. */
  const corpses = [];
  /** Exploders whose wind-up finished this frame; they go off after the AI loop. */
  const detonations = [];

  const chunks = [];
  for (let i = 0; i < CHUNK_CAP; i++) {
    chunks.push({
      active: false, geom: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, ax: 0, ay: 1, az: 0, spin: 0, angle: 0,
      m: new Float32Array(9), pivot: 0, size: 0.1, r: 1, g: 1, b: 1, life: 0, ttl: 1,
    });
  }
  let chunkCursor = 0;
  let activeChunks = 0;

  const globs = [];
  for (let i = 0; i < GLOB_CAP; i++) {
    globs.push({ active: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, damage: 0, radius: 1, life: 0 });
  }
  let activeGlobs = 0;

  const mounds = [];
  for (let i = 0; i < MOUND_CAP; i++) mounds.push({ active: false, x: 0, z: 0, r: 0.4, t: 0, life: 1, seed: 0, clods: 4 });
  let moundCursor = 0;
  let activeMounds = 0;

  // ---- scratch ------------------------------------------------------------------------------
  const navDir = { x: 0, z: 0 };
  const pushDir = { x: 0, z: 0 };
  const segTest = new Float64Array(5);   // a ground segment and its margin, for segmentNearAABB()
  const meetIn = new Float64Array(6);    // what meet() is told about a body, as numbers (see there)
  const turnIn = new Float64Array(1);    // the turn that turnClear() tests
  // separate()'s own scratch, by a zombie's index in `list` during that pass (kept off the
  // record, which has to stay under 128 fields: see makeRecord()).
  const sepPlace = new Int32Array(ALIVE_CAP);     // its place in the queue as this frame works it out
  const sepPreyD = new Float64Array(ALIVE_CAP);   // squared distance to the prey
  const sepLean = new Float64Array(ALIVE_CAP);    // how far it leans on a body that holds it up
  const sepShove = new Float64Array(ALIVE_CAP);   // how far it is into a body in its way
  const sepBarred = new Uint8Array(ALIVE_CAP);    // 1: a body is in its way
  const sepAhead = new Float64Array(ALIVE_CAP);   // m ahead of touching that it minds bodies from
  const sepPath = new Float64Array(ALIVE_CAP);    // path distance to the prey, -1 until looked up
  const spanAng = new Float64Array(2 * SPAN_CAP);   // turnSpans() for the zombie that think() is at
  // The props near enough to a prey to stand in a straight way to it: a list for each survivor
  // (one list, the first, wherever one walks alone), and the list of the prey being worked on.
  const wayPropsBy = [];
  for (let i = 0; i < PREY_CAP; i++) wayPropsBy.push([]);
  const wayCounts = new Int32Array(PREY_CAP);   // how many in each this frame; -1 until a zombie asks
  let wayProps = wayPropsBy[0];
  let wayPropCount = -1;    // wayCounts of the prey being worked on
  const groundProps = [];   // the solid props and walls that bodies walk into, the drums left out
  let groundPropCount = -1; // how many of them this frame; -1 until the first zombie asks
  const spawnOpts = { minDist: cfg.waves.spawnMinDist, maxDist: cfg.waves.spawnMaxDist, rng };
  const summonMods = { hpMul: 1, speedMul: 1, damageMul: 1, bossHpMul: 1, bossCompany: 1 };
  const hitPoint = new THREE.Vector3();
  const hitDir = new THREE.Vector3();
  const eventPos = new THREE.Vector3();
  const blastPos = new THREE.Vector3();
  const coverFrom = new THREE.Vector3();
  const coverRay = new THREE.Vector3();
  const camPos = new THREE.Vector3();
  const rayHit = { zombie: null, dist: 0, point: new THREE.Vector3(), headshot: false };
  const damageResult = { killed: false };   // scratch return value of damage()

  let nextId = 1;
  let epoch = 0;              // bumped by reset(); loops that emit events bail out when it changes
  let radiusDepth = 0;        // > 0 while damageRadius is running (see kill())
  let flashWait = 0;          // s until a round may flash a body again (see MUZZLE_REFLASH)
  let roundFired = false;     // a round has been fired since the last update
  let roundFlashes = false;   // the last round fired flashes the bodies it hit
  let blastX = 0;
  let blastY = 0;
  let blastZ = 0;
  // Per-frame target snapshot and steering outputs of the think* functions.
  let hasTarget = false;
  let tgtX = 0;
  let tgtZ = 0;
  let wishYaw = 0;
  let wishSpeed = 0;
  let turnMul = 1;
  let accelMul = 1;
  // More than one survivor (ctx.survivors of a campaign run with a squad). Each zombie then hunts
  // the survivor its `prey` names: aim() makes that one the target of the statements above before
  // the zombie is thought about, pushed or settled, and `prey` and `preyNav` are that survivor's
  // body and the path field that leads to them (ctx.navs, as long as ctx.survivors). With one
  // survivor (the wave game, a run alone) `multi` is false: the target is ctx.player and the field
  // ctx.nav, set once a frame as ever, and no statement below takes another road than it always did.
  const preyRule = cfg.campaign.prey;
  let multi = false;
  let squad = null;
  let playing = false;
  let prey = null;
  let preyNav = null;
  let aimed = 0;                                  // the survivor aim() last made the target
  const preyLoad = new Int32Array(PREY_CAP);      // zombies hunting each survivor, as this frame began and since
  let chooser = null;                             // the zombie choosePrey() is choosing for

  const api = {
    list,
    get count() { return list.length; },
    /** The living boss record, or null. */
    boss: null,
    reset,
    spawn,
    wake,
    hold,
    watch,
    walk,
    turn,
    shift,
    look,
    alert,
    remove,
    update,
    raycast,
    getHeadPosition,
    damage,
    damageRadius,
    /** What a brain is given to move its creature with (src/minds.js); null until one was made. */
    get tools() { return tools; },
  };

  // ===========================================================================================
  // Prey (more than one survivor)
  // ===========================================================================================

  /** The survivors of the run as they are now, and whether a zombie has a choice among them. */
  function readSquad() {
    squad = ctx.survivors || null;
    multi = !!squad && squad.length > 1;
    return multi;
  }

  /** The path field that leads to survivor k. */
  function navOf(k) {
    const navs = ctx.navs;
    return (navs && navs[k]) || ctx.nav;
  }

  /** Makes the prey of `z` the target of this system's statements (a zombie that hunts nobody looks to the first). */
  function aim(z) {
    const k = z.prey > 0 && z.prey < squad.length ? z.prey : 0;
    if (k !== aimed) {
      wayCounts[aimed] = wayPropCount;
      aimed = k;
      wayProps = wayPropsBy[k];
      wayPropCount = wayCounts[k];
    }
    prey = squad[k];
    preyNav = navOf(k);
    tgtX = prey.pos.x;
    tgtZ = prey.pos.z;
    hasTarget = playing && !!prey.alive;
  }

  function preyCanBe(k) {
    const s = squad[k];
    return !!s && !!s.alive;
  }

  function preyCostOf(k) {
    const z = chooser;
    const s = squad[k];
    const nav = navOf(k);
    const straight = Math.hypot(s.pos.x - z.pos.x, s.pos.z - z.pos.z);
    let metres = nav ? nav.distanceTo(z.pos.x, z.pos.z) : straight;
    // No way to them that the field knows (beyond its reach, or walled off): farther than any way.
    if (!(metres < Infinity)) metres = preyRule.beyond + straight;
    const mine = k === z.prey;
    return preyCost(preyRule, metres, preyLoad[k] - (mine ? 1 : 0), mine, !!s.downed);
  }

  /**
   * The zombie chooses whom to hunt (preyCost() of every living survivor). Called when it begins
   * to hunt, then on the timer that re-tests its line of sight, and at once when its prey has died
   * or is gone. With nobody alive it keeps what it has (the first survivor, when it had none).
   */
  function choosePrey(z) {
    chooser = z;
    const k = pickPrey(squad.length < PREY_CAP ? squad.length : PREY_CAP, preyCanBe, preyCostOf);
    chooser = null;
    if (k < 0) {
      if (z.prey < 0) { z.prey = 0; preyLoad[0] += 1; }
      return;
    }
    if (k === z.prey) return;
    if (z.prey >= 0) preyLoad[z.prey] -= 1;
    preyLoad[k] += 1;
    z.prey = k;
  }

  // ===========================================================================================
  // Lifecycle
  // ===========================================================================================

  function releaseRecord(z) {
    z.alive = false;
    z.state = 'dead';
    z.fuse = 0;
    z.mind = null;
    z.stance = null;
    freeRecords.push(z);
  }

  function reset() {
    preyLoad.fill(0);
    for (let i = 0; i < list.length; i++) releaseRecord(list[i]);
    for (let i = 0; i < corpses.length; i++) releaseRecord(corpses[i]);
    list.length = 0;
    corpses.length = 0;
    detonations.length = 0;
    for (let i = 0; i < CHUNK_CAP; i++) chunks[i].active = false;
    for (let i = 0; i < GLOB_CAP; i++) globs[i].active = false;
    for (let i = 0; i < MOUND_CAP; i++) mounds[i].active = false;
    activeChunks = 0;
    activeGlobs = 0;
    activeMounds = 0;
    api.boss = null;
    flashWait = 0;
    roundFired = false;
    epoch += 1;
    for (let g = 0; g < GEOM_COUNT; g++) {
      meshes[g].count = 0;
      meshes[g].visible = false;
    }
  }

  /** Take the longest-dead body off the ground (never one on a fuse). Returns it, or null. */
  function evictOldestCorpse() {
    let oldest = -1;
    for (let i = 0; i < corpses.length; i++) {
      if (corpses[i].fuse <= 0 && (oldest < 0 || corpses[i].deathT > corpses[oldest].deathT)) oldest = i;
    }
    if (oldest < 0) return null;
    const z = corpses[oldest];
    corpses[oldest] = corpses[corpses.length - 1];
    corpses.pop();
    return z;
  }

  /** A free record; when the pool is dry the longest-dead corpse is recycled. */
  function takeRecord() {
    return freeRecords.length > 0 ? freeRecords.pop() : evictOldestCorpse();
  }

  function addMound(x, z, radius, life) {
    const m = nextMound(x, z, radius, life);
    m.seed = Math.random() * TAU;
    m.clods = 4;
  }

  function nextMound(x, z, radius, life) {
    const m = mounds[moundCursor];
    moundCursor = (moundCursor + 1) % MOUND_CAP;
    if (!m.active) activeMounds += 1;
    m.active = true;
    m.x = x; m.z = z; m.r = radius; m.t = 0; m.life = life;
    return m;
  }

  /** What a zombie that starts afresh where it stands lets go of: its motion, its action, its place in the crowd, the watchdog's count. */
  function clearBody(z) {
    z.stateT = 0;
    z.vel = 0; z.kvx = 0; z.kvz = 0;
    z.act = ACT_NONE; z.acting = false; z.actW = 0;
    z.sub = SUB_NONE;
    z.stuckN = 0; z.stuckHeld = 0; z.stuckT = 0; z.stuckPush = 0; z.sidestep = 0;
    z.queued = false; z.jammed = false;
    z.turned = false; z.wayYaw = 0; z.wayNow = 0;
    z.propSide = 0; z.propHold = 0; z.slides = false;
    z.place = 0; z.atPrey = false; z.goes = false; z.waits = false; z.still = false; z.side = 0; z.veer = 0;
    z.wx = 0; z.wz = -1; z.spanN = 0; z.pace = Infinity;
    z.fwdSpeed = 0; z.unseen = 0; z.standOff = 0;
    z.prevX = z.pos.x; z.prevZ = z.pos.z;
  }

  /** Put a zombie underground at its current position and start the climb out. */
  function beginRise(z) {
    z.state = 'rising';
    z.riseT = 0;
    z.bodyTop = 0;
    clearBody(z);
    addMound(z.pos.x, z.pos.z, z.radius, tuning.riseTime + MOUND_LINGER);
    computePose(z, tuning);
    buildBones(z);
  }

  /**
   * Put a zombie on its feet where it is, with no climb and no mound: it was there before anybody
   * came.
   */
  function standAtOnce(z) {
    clearBody(z);
    z.riseT = tuning.riseTime;
    z.bodyTop = z.height - 2 * z.def.headRadius;
    setChase(z);
    computePose(z, tuning);
    buildBones(z);
  }

  /**
   * @param {string} type  a key of CONFIG.zombies, or of CONFIG.campaign.zombies for a creature with
   *   a brain, of which nobody is made unless that brain is registered (src/minds.js)
   * @param {number} x
   * @param {number} zPos
   * @param {object} [mods]  the wave's multipliers (hpMul, speedMul, damageMul, bossHpMul, bossCompany)
   * @param {{rise?: boolean, dormant?: boolean, rng?: () => number}} [opts]  rise false: it stands
   *   there at once, with no climb out of the ground and no mound. quiet true: nothing is heard or
   *   seen of its coming either (zombie:spawn says so). dormant true: it is alive and can
   *   be hit, but does not hunt, turn or groan until wake() is called for it or something hurts it.
   *   rng: the random stream of a creature with a brain. One of those always stands at once, and
   *   'zombie:spawn' is not said of it: no earth flies and no digging is heard where it begins.
   * @returns the record, or null when there is no room for one more
   */
  function spawn(type, x, zPos, mods, opts) {
    const def = cfg.zombies[type] || ownDef(type);
    const rig = RIGS[type];
    if (!def || !rig || list.length >= ALIVE_CAP) return null;
    const z = takeRecord();
    if (!z) return null;
    // Whatever is left to chance about a creature with a brain comes from its own stream.
    const minded = !!def.brain;
    const own = minded ? (opts && opts.rng) || (() => 0.5) : null;
    const draw = own || rng;
    const random = own || Math.random;
    z.mind = minded ? makeMind(def, own) : null;
    z.stance = null;

    const hpMul = mods && mods.hpMul > 0 ? mods.hpMul : 1;
    const speedMul = mods && mods.speedMul > 0 ? mods.speedMul : 1;
    const damageMul = mods && mods.damageMul > 0 ? mods.damageMul : 1;
    const bossHpMul = mods && mods.bossHpMul > 0 ? mods.bossHpMul : 1;
    const company = mods && mods.bossCompany > 0 ? Math.min(1, mods.bossCompany) : 1;

    z.id = nextId++;
    z.type = type;
    z.def = def;
    z.rig = rig;
    z.alive = true;
    z.pos.set(x, 0, zPos);
    z.radius = def.radius;
    z.height = def.height;
    z.maxHealth = def.health * (def.boss ? bossHpMul : hpMul);
    z.health = z.maxHealth;
    z.scale = def.scale * (0.96 + random() * 0.08);
    z.speed = Math.max(0.3, (def.speed + (draw() * 2 - 1) * def.speedJitter) * speedMul);
    z.damageMul = damageMul;
    z.modHp = hpMul; z.modSpeed = speedMul; z.modBossHp = bossHpMul; z.modCompany = company;
    z.mass = def.radius * def.radius;
    const playerRadius = ctx.player && ctx.player.radius > 0 ? ctx.player.radius : cfg.player.radius;
    z.stopDist = Math.max(playerRadius + def.radius + 0.22, def.attackRange * 0.78);
    // The slow-down has to end inside the distance at which a swing starts, or prey that keeps
    // backing away is followed at its own pace and never attacked.
    z.arriveDist = Math.min(ARRIVE_DIST, Math.max(0.05, def.attackRange * MELEE_TRIGGER - z.stopDist));
    z.boundR = def.height * 0.62 + def.radius;
    z.riseDepth = rig.dims.top * z.scale * 1.12;

    // Whom it hunts. Beside a squad a zombie that hunts from its first step chooses here, so that
    // those created in one step share themselves out; one that stands dormant chooses on waking.
    z.dormant = !!(opts && opts.dormant);
    z.prey = 0;
    let p = ctx.player;
    if (minded) z.prey = -1;
    if (readSquad()) {
      z.prey = -1;
      if (!z.dormant && !minded) choosePrey(z);
      // It faces whom it hunts, or the nearest survivor while it hunts nobody.
      p = z.prey >= 0 ? squad[z.prey] : nearestSurvivor(x, zPos);
    }
    // Face the player if there is one, otherwise a random way.
    z.yaw = p ? Math.atan2(-(p.pos.x - x), -(p.pos.z - zPos)) : draw() * TAU - Math.PI;
    z.fx = -Math.sin(z.yaw); z.fz = -Math.cos(z.yaw);

    z.blocked = false; z.press = 0; z.queue = 0;
    z.flank = draw() < 0.5 ? -1 : 1;
    z.drumSide = 0; z.drumHold = 0;
    z.sepX = 0; z.sepZ = 0; z.fwdSpeed = 0; z.wantMove = false;
    z.atkCd = 0;
    z.spitCd = def.spit ? 1 + draw() * 2 : 0;
    z.chargeCd = 2.5; z.slamCd = 1.5; z.specialCd = 0;
    z.summonsDone = 0; z.summonQueue = 0;
    z.los = true; z.losT = draw() * 0.3;
    z.wanderT = 0; z.wanderGo = false;
    z.groanT = tuning.groanInterval[0] + draw() * (tuning.groanInterval[1] - tuning.groanInterval[0]);
    z.struck = false;

    z.animT = random() * 20;
    z.phase = random() * TAU;
    z.move = 0; z.aggro = 1; z.sprint = 0;
    z.seedA = random() * 2 - 1;
    z.seedB = random() * 2 - 1;
    z.flinch = 0; z.flinchX = 0; z.flinchZ = 0; z.flash = 0; z.flashHold = 0; z.shot = false; z.groan = 0;
    z.pulse = random() * TAU; z.heat = 0;
    z.deathT = 0; z.fallDir = 1; z.headless = false; z.fuse = 0;
    paint(rig, z.col, random);

    list.push(z);
    if (minded) { standAtOnce(z); z.state = 'brain'; return z; }
    if (opts && opts.rise === false) standAtOnce(z);
    else beginRise(z);
    if (def.boss) api.boss = z;
    events.emit('zombie:spawn', opts && opts.quiet ? { zombie: z, quiet: true } : { zombie: z });
    if (def.boss) events.emit('boss:spawn', { zombie: z });
    return z;
  }

  function removeFromList(z) {
    const i = list.indexOf(z);
    if (i < 0) return;
    list[i] = list[list.length - 1];
    list.pop();
    if (api.boss === z) {
      api.boss = null;
      for (let k = 0; k < list.length; k++) if (list[k].def.boss) { api.boss = list[k]; break; }
    }
  }

  /** The living survivor nearest to a place as the crow flies (the first, when none lives). */
  function nearestSurvivor(x, zPos) {
    let best = squad[0];
    let bestD = Infinity;
    for (let k = 0; k < squad.length; k++) {
      const s = squad[k];
      if (!s.alive) continue;
      const d = (s.pos.x - x) * (s.pos.x - x) + (s.pos.z - zPos) * (s.pos.z - zPos);
      if (d < bestD) { bestD = d; best = s; }
    }
    return best;
  }

  /**
   * Take a living zombie out of the game at once: no event, no corpse, no blast, no score. For a
   * mode that clears away what the player has left behind. True when it was there. Not to be
   * called from a listener of one of this system's own events: update() is walking the list then.
   */
  function remove(z) {
    if (!z || !z.alive || list.indexOf(z) < 0) return false;
    removeFromList(z);
    releaseRecord(z);
    return true;
  }

  /**
   * A dormant zombie starts to hunt. True when it was dormant. Emits zombie:wake { zombie, hurt },
   * as a blow that wakes one does (damage(), with hurt true).
   */
  function wake(z) {
    if (!z || !z.alive || !z.dormant) return false;
    z.dormant = false;
    z.losT = 0;                 // it looks for its prey with its first thought
    events.emit('zombie:wake', { zombie: z, hurt: false });
    return true;
  }

  // ===========================================================================================
  // Standing and watching (a game mode's: nothing of it is asked for among the waves)
  // ===========================================================================================

  /**
   * How one stands that watches. `foot` s are left of the `caught` it is held in its step; then `wait` s pass,
   * and in `time` s it turns by `by` rad from `from` (`t` of them are over). `hang` is how far its
   * arms have sunk (0 to 1), `up` how far its chin is up and its eyes are out, on its way to `upTo`.
   * `head` is its head's yaw on the body, `aside` where look() wants that. `move` holds its gait
   * against settle(), -1 where nothing does. (goX, goZ) are the metres it gets on in its turn (shift()).
   * `pace`, `way`: it walks, so many m/s toward that yaw (walk()); `step` is how far its step has grown, 0 to
   * 1, and `face` the yaw of what it watches while it walks past it, null where that is straight ahead.
   */
  function makeStance(hang, up) {
    return { foot: 0, caught: 0, wait: 0, t: 0, time: 0, from: 0, by: 0, hang, up, upTo: up, head: 0, aside: 0, move: -1, goX: 0, goZ: 0, pace: 0, way: 0, step: 0, face: null };
  }

  /**
   * A zombie that hunts stops and stands where it is, dormant as one that was put there: it hunts nobody,
   * walks nowhere, and keeps nothing of what it was about, no place in the queue, no count of the watchdog,
   * no knock, no sidestep, so that it does not drift, and sets out straight when it is woken. Its foot stays
   * in the air for `foot` s; a turn() asked of it begins after that.
   *
   * True when it stands (one that is dormant already does). False while it is in the middle of a blow, a
   * stagger or anything else that has to end first: ask again in the next step. One that is climbing out of
   * the ground is held at once and finishes the climb. Never held, and always false: a creature with a brain
   * of its own, a boss, and the dead. Whoever asks again later goes by `z.id`: a record is used again.
   */
  function hold(z, foot = HELD_FOOT) {
    if (!z || !z.alive || z.mind || z.def.boss) return false;
    if (z.dormant) return true;
    if (z.state !== 'chase' && z.state !== 'rising') return false;
    const act = z.act;               // the pose of the blow that has just ended goes on fading out
    const actW = z.actW;
    const stance = z.stance || makeStance(0, 0);
    clearBody(z);
    if (z.state === 'chase') {
      z.act = act; z.actW = actW;
      stance.foot = stance.caught = foot;
      stance.move = z.move;
    }
    z.blocked = false; z.press = 0; z.queue = 0; z.wantMove = false;
    z.drumSide = 0; z.drumHold = 0; z.sprint = 0;
    z.prey = readSquad() ? -1 : 0;
    stance.wait = 0; stance.time = 0; stance.upTo = 1; stance.aside = 0; stance.goX = 0; stance.goZ = 0;
    stance.pace = 0; stance.step = 0; stance.face = null;
    z.stance = stance;
    z.dormant = true;
    return true;
  }

  /** A dormant zombie stands watching the place (x, zTo) as if it had never done anything else. */
  function watch(z, x, zTo) {
    if (!z || !z.alive || !z.dormant || z.mind) return false;
    z.stance = makeStance(1, 1);
    z.yaw = Math.atan2(-(x - z.pos.x), -(zTo - z.pos.z));
    z.fx = -Math.sin(z.yaw); z.fz = -Math.cos(z.yaw);
    return true;
  }

  /**
   * A dormant zombie turns on the spot to face the place (x, zTo): after `wait` s, in `time` s, its head
   * first. `up`: at something high above it, which it watches with its chin up; else at somebody. It stays
   * dormant: whoever turned it wakes it.
   */
  function turn(z, x, zTo, wait = 0, time = 0.4, up = false) {
    if (!z || !z.alive || !z.dormant || z.mind) return false;
    if (z.stance === null) z.stance = makeStance(0, 0);
    const s = z.stance;
    s.wait = Math.max(0, wait);
    s.time = Math.max(1e-3, time);
    s.t = 0;
    s.from = z.yaw;
    s.by = angleDelta(z.yaw, Math.atan2(-(x - z.pos.x), -(zTo - z.pos.z)));
    s.upTo = up ? 1 : 0;
    s.aside = 0;
    s.goX = 0; s.goZ = 0;
    s.pace = 0; s.face = null;       // one that walks ends its step first, in the seconds it waits
    return true;
  }

  /**
   * A dormant zombie walks: from now on `pace` m/s toward `yaw`, its arms hanging and its face to the place
   * (x, zTo) as far as its neck lets it, and it stays dormant. With pace 0 it ends the step it is in and
   * stands. It walks where it is sent: whoever sends it looks where that leads, in every step (src/campaign/filmwalk.js).
   * False, and nothing happens, while it is held in its step or turns.
   */
  function walk(z, yaw, pace, x, zTo) {
    if (!z || !z.alive || !z.dormant || z.mind) return false;
    if (z.stance === null) z.stance = makeStance(1, 1);
    const s = z.stance;
    if (s.foot > 0 || s.wait > 0 || s.time > 0) return false;
    s.pace = Math.max(0, pace);
    s.way = yaw;
    s.upTo = 1;
    s.face = Math.atan2(-(x - z.pos.x), -(zTo - z.pos.z));
    s.aside = clamp(angleDelta(z.yaw, s.face), -HEAD_REACH, HEAD_REACH);
    return true;
  }

  /** The turn that was just asked of one takes it (dx, dz) metres aside: a step out of somebody's way. */
  function shift(z, dx, dz) {
    if (!z || !z.alive || !z.dormant || z.stance === null || !(z.stance.time > 0)) return false;
    z.stance.goX = dx;
    z.stance.goZ = dz;
    return true;
  }

  /** The head of one that watches comes round toward the place (x, zTo) by `share` of the way (0: it looks at what it watches again). */
  function look(z, x, zTo, share) {
    if (!z || z.stance === null) return false;
    const by = angleDelta(z.yaw, Math.atan2(-(x - z.pos.x), -(zTo - z.pos.z)));
    const s = z.stance;
    const home = s.face === null ? 0 : clamp(angleDelta(z.yaw, s.face), -HEAD_REACH, HEAD_REACH);
    s.aside = home + (clamp(by, -HEAD_REACH, HEAD_REACH) - home) * clamp01(share);
    return true;
  }

  /** Whether it has eyes for a survivor: it hunts, or it stands and has begun to turn to one. */
  function alert(z) {
    if (!z || !z.alive) return false;
    return !z.dormant || (z.stance !== null && z.stance.upTo === 0 && z.stance.foot <= 0 && z.stance.wait <= 0);
  }

  /**
   * A frame of one that walks in its stance. The body gets on by what the foot that stands on the ground goes
   * back under it, so that no foot slides, and it gets on unevenly, since one leg drags. It sets out with its
   * feet together and stops when they are together again.
   */
  function stroll(z, s, dt) {
    const rig = z.rig;
    if (s.step <= 0) {
      if (s.pace <= 0) return;
      z.phase = Math.cos(z.phase) >= 0 ? 0 : Math.PI;
    }
    const leg = (rig.dims.thigh + rig.dims.shin + rig.dims.foot) * z.scale;
    const swing = Math.min(rig.legAmp, STROLL_STEP);
    const was = z.phase;
    const right = Math.cos(was) >= 0;                 // it stands on its right leg, and the left one swings
    const amp = swing * (right ? rig.limp || 1 : 1);
    const before = amp * s.step;
    if (s.pace > 0) {
      const most = STROLL_TURN * dt;
      z.yaw = wrapAngle(z.yaw + clamp(angleDelta(z.yaw, s.way), -most, most));
      z.fx = -Math.sin(z.yaw); z.fz = -Math.cos(z.yaw);
      s.step = Math.min(1, s.step + dt / STROLL_GROWS);
    }
    const after = amp * s.step;
    const reach = leg * after * Math.max(Math.abs(Math.cos(was)), 0.35);
    let by = Math.min((s.pace > 0 ? s.pace : STROLL_ENDS) * dt / reach, STROLL_BEAT * dt);
    const end = (Math.floor(was / Math.PI + 1e-6) + 1) * Math.PI;      // where its feet are together next
    const stops = s.pace <= 0 && was + by >= end;
    if (stops) by = end - was;
    const on = leg * (Math.sin(after * Math.sin(was + by)) - Math.sin(before * Math.sin(was))) * (right ? 1 : -1);
    if (on > 0) { z.pos.x += z.fx * on; z.pos.z += z.fz * on; }
    z.phase = was + by >= TAU ? was + by - TAU : was + by;
    if (stops) { s.step = 0; s.move = -1; } else s.move = s.step * swing / rig.legAmp;
  }

  /** A frame of the stance of one that stands. True while it is caught in mid-step. */
  function standWatching(z, dt) {
    const s = z.stance;
    if (z.act !== ACT_NONE) {
      z.actT += dt;
      z.actW = damp(z.actW, 0, 12, dt);
      if (z.actW < 0.004) { z.act = ACT_NONE; z.actW = 0; }
    }
    let left = dt;
    if (s.foot > 0) {
      const used = Math.min(s.foot, left);
      s.foot -= used;
      left -= used;
      if (s.foot > 0) return true;
      s.move = -1;
    }
    if (s.pace > 0 || s.step > 0) stroll(z, s, left);
    if (s.wait > 0) {
      const used = Math.min(s.wait, left);
      s.wait -= used;
      left -= used;
      if (s.wait > 0) return false;
    }
    let ahead = s.aside;
    if (s.time > 0 && s.step <= 0) {         // its feet are together
      const was = smoothstep(0, 1, s.t / s.time);
      s.t = Math.min(s.time, s.t + left);
      const share = s.t / s.time;
      const done = smoothstep(0, 1, share);
      z.pos.x += s.goX * (done - was);
      z.pos.z += s.goZ * (done - was);
      const yaw = wrapAngle(s.from + s.by * done);
      z.phase += Math.abs(angleDelta(z.yaw, yaw)) * 1.6;
      if (z.phase > TAU) z.phase -= TAU;
      z.yaw = yaw;
      z.fx = -Math.sin(yaw); z.fz = -Math.cos(yaw);
      s.move = TURN_STEP * Math.sin(Math.PI * share) * Math.min(1, Math.abs(s.by) + 2 * Math.hypot(s.goX, s.goZ));
      ahead = clamp(s.by * (1 - done), -HEAD_LEAD, HEAD_LEAD);
      if (s.t >= s.time) { s.time = 0; s.move = -1; }
    }
    s.head = damp(s.head, ahead, HEAD_RATE, dt);
    s.up = damp(s.up, s.upTo, 6, dt);
    if (s.hang < 1) s.hang = Math.min(1, s.hang + left / HANG_TIME);
    return false;
  }

  /** One that watched hunts: its arms come up, its head to the front, and then it is like any other. */
  function leaveStance(z, dt) {
    const s = z.stance;
    s.foot = 0; s.move = -1; s.pace = 0; s.step = 0; s.face = null;
    s.hang -= dt / HANG_TIME;
    s.head = damp(s.head, 0, HEAD_RATE, dt);
    s.up = damp(s.up, 0, 10, dt);
    if (s.hang <= 0) z.stance = null;
  }

  /**
   * A frame of a dormant zombie: it stands. What a blow leaves on it fades as on any other (the
   * flash, the flinch), its glow keeps its slow pulse and its arms hang; it does not turn, walk,
   * attack or groan, and draws no random number.
   */
  function standDormant(z, dt) {
    const caught = z.stance !== null && standWatching(z, dt);
    if (!caught) z.animT += dt;
    fadeFlash(z, dt);
    z.flinch *= Math.exp(-5 * dt);
    if (z.groan > 0) z.groan -= dt;
    z.prevX = z.pos.x;
    z.prevZ = z.pos.z;
    z.heat = damp(z.heat, 0, 14, dt);
    z.pulse += dt * (3 + 34 * z.heat);
    if (z.pulse > TAU) z.pulse -= TAU;
    if (!caught) z.aggro = damp(z.aggro, 0.2, 3, dt);
  }

  // ===========================================================================================
  // Creatures with a brain of their own (src/minds.js says what a mind, a brain and the tools are)
  // ===========================================================================================

  /** The definition of a game mode's own creature, or null while nobody is there to think for it. */
  function ownDef(type) {
    const own = cfg.campaign && cfg.campaign.zombies ? cfg.campaign.zombies[type] : null;
    return own && ctx.zombieBrains && ctx.zombieBrains[own.brain] ? own : null;
  }

  function makeMind(def, draw) {
    if (tools === null) tools = makeTools();
    return {
      id: def.brain, own: {}, draw,
      depth: 0, to: 0, rate: 0, under: false, heap: 0,
      shy: def.shy === true, apart: def.apart === true, leaving: false, landed: false, motion: null,
    };
  }

  /** How deep it stands: what of it can be hit, whether anything of it shows, whether it is in the way. */
  function settleDepth(z, depth) {
    const m = z.mind;
    m.depth = depth;
    m.under = depth >= z.riseDepth - 1e-6;
    z.bodyTop = Math.max(0, z.height - 2 * z.def.headRadius - depth);
    // 'rising' is what every reader of the horde takes for a body in the ground: it blocks nobody
    // and is not aimed at.
    z.state = depth > KNEES ? 'rising' : 'brain';
  }

  /** The step of a creature with a brain: its clocks, its depth, its brain, its walk. */
  function thinkMind(z, dt) {
    const m = z.mind;
    z.animT += dt;
    fadeFlash(z, dt);
    z.flinch *= Math.exp(-5 * dt);
    if (z.groan > 0) z.groan -= dt;
    z.prevX = z.pos.x;
    z.prevZ = z.pos.z;
    z.pulse += dt * 3;
    if (z.pulse > TAU) z.pulse -= TAU;

    m.landed = false;
    if (z.act !== ACT_NONE) {
      z.actT += dt;
      if (z.acting && !z.struck && z.actT >= z.actWind) { z.struck = true; m.landed = true; }
      if (z.acting && z.struck && z.actT >= z.actWind + z.actStrike * 0.4 + z.actRecover * 0.8) { z.acting = false; m.motion = null; }
      z.actW = damp(z.actW, z.acting ? 1 : 0, z.acting ? 26 : 12, dt);
      if (!z.acting && z.actW < 0.004) { z.act = ACT_NONE; z.actW = 0; }
    }
    if (m.depth !== m.to) {
      const step = m.rate * dt;
      settleDepth(z, Math.abs(m.to - m.depth) <= step ? m.to : m.depth + Math.sign(m.to - m.depth) * step);
    }

    wishYaw = z.yaw;
    wishSpeed = 0;
    turnMul = 1;
    accelMul = 1;
    z.wantMove = false;
    z.slides = false;
    z.goes = false;
    z.atPrey = false;
    const brain = ctx.zombieBrains ? ctx.zombieBrains[m.id] : null;
    if (brain) brain.think(z, dt, tools);
    z.wayNow = wishYaw;
    z.slides = wishSpeed > 0;
    // Nothing pushes a body that stands in the ground.
    if (z.state === 'rising') { z.kvx = 0; z.kvz = 0; }
    stride(z, dt);
  }

  let tools = null;                 // made with the first creature that has a brain; the wave game never makes one

  function makeTools() {
    const heading = { x: 0, z: 0 };
    const walkTo = (z, dx, dz, speed) => {
      wishYaw = Math.atan2(-dx, -dz);
      wishSpeed = speed;
      z.wantMove = true;
    };
    return {
      along(z, field, speed) {
        if (!field || !field.sampleDir(z.pos.x, z.pos.z, heading)) return Infinity;
        if (heading.x !== 0 || heading.z !== 0) walkTo(z, heading.x, heading.z, speed);
        return field.distanceTo(z.pos.x, z.pos.z);
      },
      toward(z, x, zz, speed) {
        const dx = x - z.pos.x;
        const dz = zz - z.pos.z;
        const d = Math.sqrt(dx * dx + dz * dz);
        if (d > 1e-3) walkTo(z, dx, dz, speed);
        return d;
      },
      face(z, x, zz) {
        const dx = x - z.pos.x;
        const dz = zz - z.pos.z;
        if (dx * dx + dz * dz < 1e-6) return 0;
        wishYaw = Math.atan2(-dx, -dz);
        return Math.abs(angleDelta(z.yaw, wishYaw));
      },
      quick(z, turn, accel) {
        turnMul = turn;
        accelMul = accel;
      },
      place(z, x, zz, yaw) {
        z.pos.set(x, 0, zz);
        z.prevX = x; z.prevZ = zz;
        z.vel = 0; z.kvx = 0; z.kvz = 0; z.fwdSpeed = 0;
        if (yaw !== undefined) { z.yaw = wrapAngle(yaw); wishYaw = z.yaw; }
        z.fx = -Math.sin(z.yaw); z.fz = -Math.cos(z.yaw);
      },
      sink(z, depth, seconds) {
        const m = z.mind;
        const to = clamp(depth, 0, z.riseDepth);
        if (!(seconds > 0)) { m.to = to; settleDepth(z, to); return 0; }
        if (to !== m.to) { m.to = to; m.rate = Math.abs(to - m.depth) / seconds; }
        return Math.abs(m.to - m.depth);
      },
      whole: (z) => z.riseDepth,
      heap(z, across) { z.mind.heap = across > 0 ? across : 0; },
      mound(x, zz, across, life) {
        const m = nextMound(x, zz, across / 3.1, life);
        // Turned by where it lies: nothing here is drawn from the run's random stream.
        m.seed = hash01(Math.round(x * 97) + Math.round(zz * 61)) * TAU;
        m.clods = 1;
      },
      dust(x, zz, size) {
        eventPos.set(x, 0, zz);
        events.emit('ground:dust', { position: eventPos, size });
      },
      act(z, name, wind, strike = 0, recover = 0.3) {
        const act = z.rig.acts ? z.rig.acts[name] : undefined;
        if (act === undefined) throw new Error(`zombies: the figure "${z.type}" has no motion "${name}"`);
        const stateT = z.stateT;
        startAction(z, act, wind, strike, recover);
        z.stateT = stateT;
        z.mind.motion = name;
      },
      rest(z) { z.acting = false; z.mind.motion = null; },
      landed: (z) => z.mind.landed,
      acting: (z) => z.mind.motion,
      shy(z, on) { z.mind.shy = !!on; },
      apart(z, on) { z.mind.apart = !!on; },
      leave(z) { z.mind.leaving = true; },
      draw: (z) => z.mind.draw(),
    };
  }

  // ===========================================================================================
  // Actions (pose + AI state changes)
  // ===========================================================================================

  function startAction(z, act, wind, strike, recover) {
    z.act = act;
    z.actT = 0;
    z.actWind = wind;
    z.actStrike = strike;
    z.actRecover = recover;
    z.acting = true;
    z.struck = false;
    z.stateT = 0;
  }

  function setChase(z) {
    z.state = 'chase';
    z.stateT = 0;
    z.sub = SUB_NONE;
    z.acting = false;        // the action pose fades out through actW
  }

  function startMelee(z) {
    const def = z.def;
    z.state = 'attack';
    z.stuckN = 0;            // a zombie that can reach its prey is where it wants to be
    z.stuckHeld = 0;
    if (def.explode) startAction(z, ACT_SWELL, def.attackWindup, 0, 0.3);
    else startAction(z, ACT_MELEE, def.attackWindup, 0.15, 0.32);
    events.emit('zombie:attack', { zombie: z, type: z.type, position: z.pos });
  }

  // ===========================================================================================
  // AI
  // ===========================================================================================

  /** False when the player stands on something taller than the zombie (out of its reach). */
  function canReachUp(z) {
    return (multi ? prey : ctx.player).pos.y < z.pos.y + z.height;
  }

  function thinkWander(z, dt, dist) {
    // No prey: drift toward the body, then mill around it.
    const p = multi ? prey : ctx.player;
    if (p && dist > 8) {
      const nav = multi ? preyNav : ctx.nav;
      if (nav && nav.sampleDir(z.pos.x, z.pos.z, navDir) && (navDir.x !== 0 || navDir.z !== 0)) {
        wishYaw = Math.atan2(-navDir.x, -navDir.z);
      } else {
        wishYaw = Math.atan2(-(tgtX - z.pos.x), -(tgtZ - z.pos.z));
      }
      wishSpeed = z.speed * 0.6;
      return;
    }
    z.wanderT -= dt;
    if (z.wanderT <= 0) {
      z.wanderT = 2 + rng() * 4;
      z.wanderGo = rng() < 0.65;
      const ang = rng() * TAU;
      const rad = 1.4 + rng() * 3.2;
      z.wanderX = (p ? tgtX : z.pos.x) + Math.cos(ang) * rad;
      z.wanderZ = (p ? tgtZ : z.pos.z) + Math.sin(ang) * rad;
    }
    const wx = z.wanderX - z.pos.x;
    const wz = z.wanderZ - z.pos.z;
    if (z.wanderGo && wx * wx + wz * wz > 0.4) {
      wishYaw = Math.atan2(-wx, -wz);
      wishSpeed = Math.min(z.speed * 0.5, 1.5);
    }
  }

  function thinkChase(z, dt, dist, faceYaw) {
    const def = z.def;
    if (!hasTarget) { thinkWander(z, dt, dist); return; }

    const nav = multi ? preyNav : ctx.nav;
    z.losT -= dt;
    if (z.losT <= 0) {
      z.losT = 0.2 + rng() * 0.2;
      z.los = nav ? nav.hasLineOfSight(z.pos.x, z.pos.z, tgtX, tgtZ) : true;
    }

    const stop = z.stopDist;
    const reach = def.attackRange * MELEE_TRIGGER;
    // Prey within reach but behind cover cannot be hit through it: the zombie keeps coming,
    // the way round.
    const hidden = dist <= def.attackRange + MELEE_SLACK && playerBehindCover(z);
    wishYaw = faceYaw;
    let wx = z.fx;
    let wz = z.fz;
    if (dist > 1e-3) { wx = (tgtX - z.pos.x) / dist; wz = (tgtZ - z.pos.z) / dist; }
    // Straight at its prey from where a swing can start, and from farther off only when no
    // prop stands in the way: a zombie that walked straight at prey on the far side of a
    // barrier would lean on that barrier for good. Everywhere else the field leads it round.
    if (nav && (hidden || (dist > reach && (dist >= DIRECT_RANGE || wayBlocked(z))))) {
      nav.sampleDir(z.pos.x, z.pos.z, navDir);
      if (navDir.x !== 0 || navDir.z !== 0) {
        wishYaw = Math.atan2(-navDir.x, -navDir.z);
        wx = navDir.x; wz = navDir.z;
      }
    }
    // The progress watchdog has to know when the way to the prey swings round between two of
    // its samples.
    if (Math.cos(wishYaw - z.wayYaw) < WAY_TURNED) z.turned = true;
    z.wayNow = wishYaw;
    // The way it means to go this frame, for separate() to tell whose way a body is in.
    if (z.sidestep > 0.02 || z.sidestep < -0.02) {
      const c = Math.cos(z.sidestep);
      const sn = Math.sin(z.sidestep);
      z.wx = wx * c + wz * sn;
      z.wz = wz * c - wx * sn;
    } else {
      z.wx = wx; z.wz = wz;
    }
    // Held up by a body ahead. What it does about it depends on what holds it (see separate()).
    if (z.blocked) z.waits = z.place > 0;
    z.queue = damp(z.queue, z.blocked ? 1 : 0, 8, dt);
    if (dist > stop || hidden) {
      const arrive = hidden ? 1 : clamp((dist - stop) / z.arriveDist, 0.12, 1);
      if (z.waits) {
        // In the queue at the prey: ease off, stop leaning on the body ahead, and drift to a
        // side for a place of its own. It is where it should be, so the watchdog leaves it be.
        wishSpeed = z.speed * (1 - 0.5 * z.queue) * clamp01(1 - z.press / QUEUE_SLACK) * arrive;
        // The side it drifts to is its own, unless a prop or a wall stands there and the other
        // side is open: it would lean on that prop for as long as the queue lasts.
        if (z.blocked) {
          if (z.side === 0) z.side = z.flank;
          if (nav && !nav.isWalkable(z.pos.x + z.side * z.wz * ROUND_ROOM, z.pos.z - z.side * z.wx * ROUND_ROOM)
            && nav.isWalkable(z.pos.x - z.side * z.wz * ROUND_ROOM, z.pos.z + z.side * z.wx * ROUND_ROOM)) z.side = -z.side;
        } else if (z.queue < 0.05) {
          z.side = 0;
        }
        wishYaw += (z.side !== 0 ? z.side : z.flank) * 0.7 * z.queue + z.sidestep;
        z.veer = 0;
        z.wantMove = !(z.queue > QUEUE_HELD);
      } else {
        // Traffic: it goes round whatever is in its way, on the side that takes the smaller
        // turn, and no faster into a body than that body makes room.
        let speed = z.speed * arrive;
        let veer = 0;
        if (z.blocked) {
          // The side free by geometry: the smaller turn past the bodies, along a heading with
          // open ground ahead of it. A wall or a prop on one side leaves the other, however far
          // the turn. Round a body that stands it may have to turn back on itself; one that
          // walks is not worth that.
          const limit = z.still ? ROUND_MAX : ROUND_PASS;
          turnSpans(z);
          let turnP = turnPast(z, 1);
          let turnN = turnPast(z, -1);
          // A side is tested against the props only when the choice can depend on it: the side
          // it is on (or the smaller turn), and the other one only if that could win.
          let side = z.side;
          const testP = side > 0 || (side === 0 && turnP <= turnN);
          if (testP) {
            turnIn[0] = turnP < limit ? turnP : limit;
            if (!turnClear(z)) turnP = Infinity;
          }
          if (side < 0 || (side === 0 && turnN <= turnP) || turnP === Infinity || turnN + (side > 0 ? ROUND_SWITCH : 0) < turnP) {
            turnIn[0] = turnN < limit ? -turnN : -limit;
            if (!turnClear(z)) turnN = Infinity;
          }
          if (!testP && (turnN === Infinity || turnP + (side < 0 ? ROUND_SWITCH : 0) < turnN)) {
            turnIn[0] = turnP < limit ? turnP : limit;
            if (!turnClear(z)) turnP = Infinity;
          }
          if (side === 0) side = turnP < turnN ? 1 : (turnN < turnP ? -1 : z.flank);
          else if (side > 0 ? turnN + ROUND_SWITCH < turnP : turnP + ROUND_SWITCH < turnN) side = -side;
          z.side = side;
          const turn = side > 0 ? turnP : turnN;
          // Hemmed in on both sides it keeps its way and its place until a gap opens.
          if (turn <= limit) veer = side * turn;
        } else if (z.queue < 0.05) {
          z.side = 0;
        }
        const rate = (veer > z.veer ? z.veer >= 0 : (veer < z.veer && z.veer <= 0)) ? VEER_OUT : VEER_BACK;
        z.veer += clamp(veer - z.veer, -rate * dt, rate * dt);
        if (z.pace < speed) speed = z.pace;
        wishSpeed = speed;
        wishYaw += z.veer + z.sidestep;
        z.wantMove = true;
      }
      z.goes = z.wantMove && z.place === 0;
    }

    if (def.boss) {
      if (bossDecide(z, dist)) { z.goes = false; return; }
    } else if (def.spit) {
      const sp = def.spit;
      if (z.los && dist >= sp.minRange && dist <= sp.maxRange) {
        if (z.spitCd <= 0) {
          z.state = 'special';
          z.sub = SUB_SPIT;
          startAction(z, ACT_SPIT, sp.windup, 0.12, 0.35);
          wishSpeed = 0;
          z.goes = false;
          return;
        }
        if (dist < SPITTER_HOLD_RANGE) {   // good firing spot: hold it instead of walking into melee
          wishSpeed = 0;
          wishYaw = faceYaw;
          z.wantMove = false;
          z.goes = false;
        }
      }
    }

    // On its way, as opposed to standing where it can strike: a prop it runs into is slid along.
    z.slides = z.wantMove && (hidden || dist > reach);

    // At the prey: where it can strike from. The queue for a place there forms behind it.
    z.atPrey = !hidden && dist <= reach;
    if (!hidden && z.atkCd <= 0 && dist <= reach && Math.abs(angleDelta(z.yaw, faceYaw)) < MELEE_ARC && canReachUp(z)) {
      z.goes = false;
      startMelee(z);
    }
  }

  function thinkAttack(z, dist, faceYaw, dx, dz) {
    const def = z.def;
    wishYaw = faceYaw;
    turnMul = 0.7;
    if (!z.struck) {
      if (dist > z.stopDist) wishSpeed = z.speed * z.rig.attackMove;
      if (z.stateT >= z.actWind) {
        z.struck = true;
        z.atkCd = def.attackCooldown;
        if (def.explode) { detonations.push(z); return; }
        // Stepping behind cover during the wind-up dodges the blow, as it does the boss's slam.
        if (hasTarget && dist <= def.attackRange + MELEE_SLACK && Math.abs(angleDelta(z.yaw, faceYaw)) < MELEE_ARC && canReachUp(z)
          && !playerBehindCover(z)) {
          const p = multi ? prey : ctx.player;
          p.damage(def.damage * z.damageMul, z.pos, 'melee');
          if (def.knockback && dist > 1e-3) p.knockback(dx / dist, dz / dist, def.knockback);
        }
        if (dist > z.stopDist) { z.kvx += z.fx * LUNGE_SPEED; z.kvz += z.fz * LUNGE_SPEED; }
      }
    } else if (z.stateT >= z.actWind + z.actStrike * 0.4 + z.actRecover * 0.8) {
      setChase(z);
    }
  }

  function thinkSpit(z, faceYaw) {
    wishYaw = faceYaw;
    turnMul = 1.3;
    const sp = z.def.spit;
    if (!z.struck) {
      if (z.stateT >= sp.windup) {
        z.struck = true;
        z.spitCd = sp.cooldown * (0.85 + rng() * 0.3);
        if (hasTarget) launchGlob(z);
      }
    } else if (z.stateT >= sp.windup + 0.4) {
      setChase(z);
    }
  }

  /**
   * True when cover stands between a zombie and the player. Low props do not count, and the
   * cover has to be wide enough to hide behind.
   */
  function playerBehindCover(z) {
    const cols = ctx.world ? ctx.world.colliders : null;
    if (!cols) return false;
    const dx = tgtX - z.pos.x;
    const dz = tgtZ - z.pos.z;
    const len = Math.sqrt(dx * dx + dz * dz);
    if (len < 1e-3) return false;
    const ux = dx / len;
    const uz = dz / len;
    // The lines are level and short: nearly every collider is ruled out by where it stands.
    const loX = Math.min(z.pos.x, tgtX) - SLAM_COVER_SPREAD;
    const hiX = Math.max(z.pos.x, tgtX) + SLAM_COVER_SPREAD;
    const loZ = Math.min(z.pos.z, tgtZ) - SLAM_COVER_SPREAD;
    const hiZ = Math.max(z.pos.z, tgtZ) + SLAM_COVER_SPREAD;
    for (let side = -1; side <= 1; side++) {
      const ox = z.pos.x - uz * side * SLAM_COVER_SPREAD;
      const oz = z.pos.z + ux * side * SLAM_COVER_SPREAD;
      let blocked = false;
      for (let i = 0; i < cols.length && !blocked; i++) {
        const c = cols[i];
        if (!c.bullets || c.active === false) continue;
        if (c.minY > SLAM_COVER_HEIGHT || c.maxY < SLAM_COVER_HEIGHT || c.minX > hiX || c.maxX < loX || c.minZ > hiZ || c.maxZ < loZ) continue;
        // What is left is a level line against the box's footprint: rayAABB's slab test, spelt
        // out here because this runs every frame for each zombie within reach, and the numbers
        // handed to rayAABB as arguments would be left behind as garbage.
        let near = 0;
        let far = len;
        if (Math.abs(ux) < 1e-9) {
          if (ox < c.minX || ox > c.maxX) continue;
        } else {
          const inv = 1 / ux;
          const a = (c.minX - ox) * inv;
          const b = (c.maxX - ox) * inv;
          near = Math.max(near, Math.min(a, b));
          far = Math.min(far, Math.max(a, b));
        }
        if (Math.abs(uz) < 1e-9) {
          if (oz < c.minZ || oz > c.maxZ) continue;
        } else {
          const inv = 1 / uz;
          const a = (c.minZ - oz) * inv;
          const b = (c.maxZ - oz) * inv;
          near = Math.max(near, Math.min(a, b));
          far = Math.min(far, Math.max(a, b));
        }
        blocked = near <= far;
      }
      if (!blocked) return false;
    }
    return true;
  }

  /**
   * Into spanAng, for each body that meet() noted round a zombie, the span of headings (yaw
   * off the way it had then) that run into it: from a little way off no more than what passes
   * it by, and for a body that is not in its way no more than ROUND_BESIDE to either side.
   */
  function turnSpans(z) {
    const s = z.spanIn;
    const wx = s[0];
    const wz = s[1];
    for (let k = 0; k < z.spanN; k++) {
      const o = 2 + 6 * k;
      const nx = s[o];
      const nz = s[o + 1];
      const d = s[o + 2];
      const min = s[o + 3];
      const clear = s[o + 4];
      const off = Math.atan2(nx * wz - nz * wx, nx * wx + nz * wz);
      let half = clear > 0 ? Math.acos(clear) : HALF_PI;
      if (d > min) {
        const graze = Math.asin(min / d);
        if (graze < half) half = graze;
      }
      if (s[o + 5] === 0 && half > ROUND_BESIDE) half = ROUND_BESIDE;
      spanAng[2 * k] = off - half;
      spanAng[2 * k + 1] = off + half;
    }
  }

  /**
   * The smallest turn to one side (`sgn` 1 or -1) off its way that takes a zombie past the
   * bodies round it, from the spans turnSpans() worked out. Swept outwards from its way, each
   * span the sweep meets carries the turn on to its far edge, and a gap between two spans ends
   * it: a body farther round than that (beside or behind it, past a gap) does not hem it in.
   */
  function turnPast(z, sgn) {
    const s = spanAng;
    const n = z.spanN;
    let t = 0;
    for (let pass = 0; pass < n; pass++) {
      let carried = false;
      for (let k = 0; k < n; k++) {
        let lo = sgn > 0 ? s[2 * k] : -s[2 * k + 1];
        let hi = sgn > 0 ? s[2 * k + 1] : -s[2 * k];
        // A span that reaches round behind it from the other side.
        if (lo < -Math.PI) { lo += TAU; hi += TAU; }
        if (lo <= t && hi > t) { t = hi; carried = true; }
      }
      if (!carried) break;
    }
    return t;
  }

  /**
   * Once a frame, for wayBlocked(): the solid props that come within DIRECT_RANGE (and the
   * margin) of the prey. No other prop can stand in the straight way of a zombie that is
   * nearer its prey than that, and a horde round its prey asks for every one of its members.
   */
  function gatherWayProps() {
    wayPropCount = 0;
    const cols = ctx.world ? ctx.world.colliders : null;
    if (!cols) return;
    const range = DIRECT_RANGE + WAY_MARGIN;
    const x = tgtX;
    const z = tgtZ;
    for (let i = 0; i < cols.length; i++) {
      const c = cols[i];
      if (!c.solid || c.active === false || c.tag === 'barrel' || c.maxY <= 0.05) continue;
      // Worked out here rather than with clamp(): the corners of the props, handed to a
      // function, would be boxed, for every prop of the map every frame.
      const minX = c.minX;
      const maxX = c.maxX;
      const minZ = c.minZ;
      const maxZ = c.maxZ;
      const dx = x < minX ? minX - x : (x > maxX ? x - maxX : 0);
      const dz = z < minZ ? minZ - z : (z > maxZ ? z - maxZ : 0);
      if (dx * dx + dz * dz < range * range) wayProps[wayPropCount++] = c;
    }
  }

  /**
   * True when a solid prop stands in the straight way from a zombie to its prey: in the line
   * itself or within WAY_MARGIN of it. Judged from where the zombie stands against the props
   * that bodies collide with, whatever their height. The drums do not count: bodies slide
   * round them. Only for a zombie within DIRECT_RANGE of its prey.
   */
  function wayBlocked(z) {
    if (wayPropCount < 0) { gatherWayProps(); wayCounts[aimed] = wayPropCount; }
    const x = z.pos.x;
    const zz = z.pos.z;
    // The line is short: nearly every prop is ruled out by where it stands.
    const loX = Math.min(x, tgtX) - WAY_MARGIN;
    const hiX = Math.max(x, tgtX) + WAY_MARGIN;
    const loZ = Math.min(zz, tgtZ) - WAY_MARGIN;
    const hiZ = Math.max(zz, tgtZ) + WAY_MARGIN;
    segTest[0] = x; segTest[1] = zz; segTest[2] = tgtX; segTest[3] = tgtZ; segTest[4] = WAY_MARGIN;
    for (let i = 0; i < wayPropCount; i++) {
      const c = wayProps[i];
      if (c.minY >= z.height || c.minX >= hiX || c.maxX <= loX || c.minZ >= hiZ || c.maxZ <= loZ) continue;
      if (segmentNearAABB(segTest, c)) return true;
    }
    return false;
  }

  /**
   * True when a zombie that turns turnIn[0] rad off its way (z.wx, z.wz) has ROUND_ROOM of
   * ground ahead of it that no prop or wall comes within ROUND_GRAZE of its radius of: room to
   * go round a body on that side. A turn that would run it into the face or the corner of a
   * prop beside it is no way round, however open the ground on the far side of that prop. (The
   * turn comes in an array: a fractional number handed to a function is boxed on the heap.)
   */
  function turnClear(z) {
    const ang = turnIn[0];
    const world = ctx.world;
    if (!world || !world.colliders) return true;
    if (groundPropCount < 0) {
      groundPropCount = 0;
      const cols = world.colliders;
      for (let i = 0; i < cols.length; i++) {
        const k = cols[i];
        if (k.solid && k.active !== false && k.tag !== 'barrel' && k.maxY > 0.05) groundProps[groundPropCount++] = k;
      }
    }
    const c = Math.cos(ang);
    const sn = Math.sin(ang);
    const x0 = z.pos.x;
    const z0 = z.pos.z;
    const x1 = x0 + (z.wx * c + z.wz * sn) * ROUND_ROOM;
    const z1 = z0 + (z.wz * c - z.wx * sn) * ROUND_ROOM;
    const m = z.radius * ROUND_GRAZE;
    const b = world.bounds;
    if (b && (x1 < b.minX + m || x1 > b.maxX - m || z1 < b.minZ + m || z1 > b.maxZ - m)) return false;
    const loX = Math.min(x0, x1) - m;
    const hiX = Math.max(x0, x1) + m;
    const loZ = Math.min(z0, z1) - m;
    const hiZ = Math.max(z0, z1) + m;
    segTest[0] = x0; segTest[1] = z0; segTest[2] = x1; segTest[3] = z1; segTest[4] = m;
    for (let i = 0; i < groundPropCount; i++) {
      const k = groundProps[i];
      if (k.minX >= hiX || k.maxX <= loX || k.minZ >= hiZ || k.maxZ <= loZ || k.minY >= z.height) continue;
      if (segmentNearAABB(segTest, k)) return false;
    }
    return true;
  }

  /** Boss ability selection while chasing. Returns true when an ability was started. */
  function bossDecide(z, dist) {
    const def = z.def;
    if (z.specialCd > 0) return false;
    if (z.summonQueue > 0 && def.summon) {
      z.summonQueue -= 1;
      z.state = 'special';
      z.sub = SUB_ROAR;
      startAction(z, ACT_ROAR, 0.35, 0, 0.4);
      events.emit('zombie:groan', { type: z.type, position: z.pos });
      wishSpeed = 0;
      return true;
    }
    const slam = def.slam;
    if (slam && z.slamCd <= 0 && dist <= slam.range && !playerBehindCover(z)) {
      z.state = 'special';
      z.sub = SUB_SLAM_TELE;
      startAction(z, ACT_SLAM, slam.telegraph, 0.16, 0.5);
      events.emit('boss:telegraph', { zombie: z, kind: 'slam', duration: slam.telegraph });
      wishSpeed = 0;
      return true;
    }
    const charge = def.charge;
    if (charge && z.chargeCd <= 0 && z.los && dist >= charge.minRange && dist <= charge.maxRange) {
      z.state = 'special';
      z.sub = SUB_CHARGE_TELE;
      startAction(z, ACT_CHARGE_TELE, charge.telegraph, 0, 0.3);
      events.emit('boss:telegraph', { zombie: z, kind: 'charge', duration: charge.telegraph });
      wishSpeed = 0;
      return true;
    }
    return false;
  }

  function endBossSpecial(z) {
    z.specialCd = BOSS_SPECIAL_GAP;
    setChase(z);
  }

  function thinkBossSpecial(z, dist, faceYaw, dx, dz) {
    const def = z.def;
    const p = multi ? prey : ctx.player;
    wishYaw = faceYaw;
    switch (z.sub) {
      case SUB_CHARGE_TELE:
        turnMul = 1.6;                 // keeps facing its prey all through the wind-up: a step taken now buys nothing
        if (z.stateT >= def.charge.telegraph) {
          z.sub = SUB_CHARGE;
          z.stateT = 0;
          z.struck = false;
          z.acting = false;
        }
        break;
      case SUB_CHARGE: {
        const c = def.charge;
        // Committed, but it still steers a little: enough to run down prey that stepped aside and
        // then stood still, not enough to follow prey that is still moving sideways as it arrives.
        turnMul = 0.12;
        accelMul = 3;
        wishSpeed = c.speed;
        const reach = z.radius + (p ? p.radius || cfg.player.radius : 0) + 0.3;
        if (hasTarget && !z.struck && dist < reach && canReachUp(z)) {
          z.struck = true;
          p.damage(c.damage * z.damageMul, z.pos, 'charge');
          if (dist > 1e-3) p.knockback(dx / dist, dz / dist, def.knockback * 1.2);
          // The boss keeps pace with the player it has just thrown back, and its swing would come
          // down before the shove is over: no blow follows until that has played out.
          z.atkCd = Math.max(z.atkCd, BOSS_SPECIAL_GAP);
        }
        // Ends on a hit, when time runs out, or when a wall has stopped it.
        if (z.struck || z.stateT >= c.duration || (z.stateT > 0.3 && z.fwdSpeed < c.speed * 0.2)) {
          z.chargeCd = c.cooldown;
          endBossSpecial(z);
        }
        break;
      }
      case SUB_SLAM_TELE: {
        const s = def.slam;
        turnMul = 0.5;
        if (z.stateT >= s.telegraph) {
          z.sub = SUB_SLAM_END;
          z.stateT = 0;
          z.slamCd = s.cooldown;
          eventPos.copy(z.pos);
          events.emit('boss:slam', { position: eventPos, radius: s.radius });
          // The shockwave travels along the ground: being airborne dodges it, and so does
          // getting behind solid cover before it lands.
          if (hasTarget && dist <= s.radius && p.onGround && !playerBehindCover(z)) {
            p.damage(s.damage * z.damageMul, z.pos, 'slam');
            if (dist > 1e-3) p.knockback(dx / dist, dz / dist, def.knockback * 0.8);
          }
        }
        break;
      }
      case SUB_SLAM_END:
        turnMul = 0;
        if (z.stateT >= 0.7) endBossSpecial(z);
        break;
      case SUB_ROAR:
        turnMul = 0.5;
        if (!z.struck && z.stateT >= 0.5) {
          z.struck = true;
          summon(z);
        }
        if (z.stateT >= 1.1) endBossSpecial(z);
        break;
      default:
        setChase(z);
    }
  }

  /**
   * True when a body of `radius` rising at (x, zPos) would come up through a standing drum. The
   * nav grid does not know the drums, so open ground by its account may have one on it.
   */
  function inDrum(x, zPos, radius) {
    const drums = ctx.barrels;
    return !!drums && drums.overlaps(x, zPos, radius);
  }

  /** Raise the boss's minions out of the ground in a ring around it. */
  function summon(z) {
    const s = z.def.summon;
    const nav = ctx.nav;
    const bounds = ctx.world && ctx.world.bounds;
    const minion = cfg.zombies[s.type];
    const body = minion ? minion.radius : 0;
    summonMods.hpMul = z.modHp;
    summonMods.speedMul = z.modSpeed;
    summonMods.damageMul = z.damageMul;
    summonMods.bossHpMul = z.modBossHp;
    summonMods.bossCompany = z.modCompany;
    // A boss that brings less company (see CONFIG.waves.bossCompanyBase) raises fewer, never none.
    const count = summonCount(s.count, z.modCompany);
    const started = epoch;
    for (let i = 0; i < count && epoch === started; i++) {
      const ang = z.yaw + ((i + 0.5) / count) * TAU;
      let x = z.pos.x;
      let zz = z.pos.z;
      // Walk the candidate inward until it stands on open ground, clear of the drums.
      for (let rad = z.radius + 2.6; rad > 0.5; rad -= 0.7) {
        x = z.pos.x + Math.cos(ang) * rad;
        zz = z.pos.z + Math.sin(ang) * rad;
        if (bounds) {
          x = clamp(x, bounds.minX + 1, bounds.maxX - 1);
          zz = clamp(zz, bounds.minZ + 1, bounds.maxZ - 1);
        }
        if ((!nav || nav.isWalkable(x, zz)) && !inDrum(x, zz, body)) break;
      }
      spawn(s.type, x, zz, summonMods);
    }
  }

  /** Timers, state machine, turning and the intended move of one living zombie. */
  function think(z, dt) {
    z.animT += dt;
    fadeFlash(z, dt);
    z.flinch *= Math.exp(-5 * dt);
    if (z.groan > 0) z.groan -= dt;
    z.prevX = z.pos.x;
    z.prevZ = z.pos.z;

    // Action pose clock and weight.
    if (z.act !== ACT_NONE) {
      z.actT += dt;
      z.actW = damp(z.actW, z.acting ? 1 : 0, z.acting ? 26 : 12, dt);
      if (!z.acting && z.actW < 0.004) { z.act = ACT_NONE; z.actW = 0; }
    }
    if (z.stance !== null && !z.dormant) leaveStance(z, dt);   // (one held in its climb keeps it for when it is up)
    // Glow: boils and sacs pulse, racing and heating up during an exploder's wind-up.
    const swelling = z.act === ACT_SWELL && z.acting;
    z.heat = damp(z.heat, swelling ? clamp01(z.actT / z.actWind) : 0, 14, dt);
    z.pulse += dt * (3 + 34 * z.heat);
    if (z.pulse > TAU) z.pulse -= TAU;

    if (z.state === 'rising') {
      z.riseT += dt;
      const u = clamp01(z.riseT / tuning.riseTime);
      z.bodyTop = Math.max(0, z.height - 2 * z.def.headRadius - z.riseDepth * (1 - u) * (1 - u));
      if (z.riseT >= tuning.riseTime) {
        z.bodyTop = z.height - 2 * z.def.headRadius;
        setChase(z);
      }
      return;
    }

    z.atkCd -= dt; z.spitCd -= dt; z.chargeCd -= dt; z.slamCd -= dt; z.specialCd -= dt;
    z.stateT += dt;
    z.sidestep *= Math.exp(-1.5 * dt);
    z.aggro = damp(z.aggro, hasTarget ? 1 : 0.2, 3, dt);
    z.sprint = damp(z.sprint, z.sub === SUB_CHARGE ? 1 : 0, 8, dt);

    const dx = tgtX - z.pos.x;
    const dz = tgtZ - z.pos.z;
    const dist = Math.sqrt(dx * dx + dz * dz);
    const faceYaw = dist > 1e-3 ? Math.atan2(-dx, -dz) : z.yaw;
    wishYaw = z.yaw;
    wishSpeed = 0;
    turnMul = 1;
    accelMul = 1;
    z.wantMove = false;
    z.slides = false;
    z.goes = false;
    z.atPrey = hasTarget && dist <= z.def.attackRange * MELEE_TRIGGER;

    switch (z.state) {
      case 'stagger':
        if (z.stateT >= tuning.staggerTime) setChase(z);
        break;
      case 'attack':
        // Swinging at its prey, as long as the prey has not left the reach of the blow: the
        // queue behind it is not kept after a prey that is gone.
        z.atPrey = hasTarget && dist <= z.def.attackRange + MELEE_SLACK;
        thinkAttack(z, dist, faceYaw, dx, dz);
        break;
      case 'special':
        if (z.def.boss) thinkBossSpecial(z, dist, faceYaw, dx, dz);
        else thinkSpit(z, faceYaw);
        break;
      default:
        thinkChase(z, dt, dist, faceYaw);
    }

    // Idle vocalisation.
    z.groanT -= dt;
    if (z.groanT <= 0) {
      z.groanT = tuning.groanInterval[0] + rng() * (tuning.groanInterval[1] - tuning.groanInterval[0]);
      if (dist < GROAN_RANGE) {
        z.groan = GROAN_TIME;
        events.emit('zombie:groan', { type: z.type, position: z.pos });
      }
    }

    stride(z, dt);
  }

  /** Turn toward the steering direction, then walk where it faces (slower while turning hard). */
  function stride(z, dt) {
    const rig = z.rig;
    const dYaw = angleDelta(z.yaw, wishYaw);
    const maxTurn = rig.turn * turnMul * dt;
    z.yaw = wrapAngle(z.yaw + clamp(dYaw, -maxTurn, maxTurn));
    z.fx = -Math.sin(z.yaw);
    z.fz = -Math.cos(z.yaw);
    const align = Math.cos(dYaw);
    z.vel = damp(z.vel, wishSpeed * (align > 0.15 ? align : 0.15), rig.accel * accelMul, dt);
    z.pos.x += (z.fx * z.vel + z.kvx) * dt;
    z.pos.z += (z.fz * z.vel + z.kvz) * dt;
    const decay = Math.exp(-KNOCK_DECAY * dt);
    z.kvx *= decay;
    z.kvz *= decay;
  }

  /** Path distance to the prey of the zombie at list[i], looked up at most once a frame. */
  function pathOf(i) {
    let d = sepPath[i];
    if (d < 0) {
      const z = list[i];
      if (multi) aim(z);
      const nav = multi ? preyNav : ctx.nav;
      d = nav ? nav.distanceTo(z.pos.x, z.pos.z) : Math.hypot(tgtX - z.pos.x, tgtZ - z.pos.z);
      sepPath[i] = d;
    }
    return d;
  }

  /**
   * One body that zombie `a` (at list[ia]) has to get past, for its next think(). `meetIn`
   * holds [nx, nz, d, min, clear, recede] (in an array: it is called for many pairs a frame,
   * and fractional numbers handed to a function are boxed on the heap): (nx, nz) points at
   * the body, `d` is the distance between the two and `min` the distance at which they
   * touch, `clear` the cosine of the angle off the line between them from which a heading no
   * longer closes on the body (0 for one that stands, more for one that is walking away) and
   * `recede` the speed at which it makes room. `inWay` says that a's way leads into it and
   * that a is the one to give way, `still` that the body goes nowhere of its own accord. The
   * body is noted for turnSpans(), which works out the headings that run into it only for a
   * zombie that turns out to be held up; into a body in its way, or one it touches, a closes
   * no faster than the body makes room, and stops pushing QUEUE_SLACK into it.
   */
  function meet(a, ia, inWay, still) {
    const nx = meetIn[0];
    const nz = meetIn[1];
    const d = meetIn[2];
    const min = meetIn[3];
    const recede = meetIn[5];
    if (inWay) {
      sepBarred[ia] = 1;
      if (still) a.still = true;
    }
    let k = a.spanN;
    if (k < SPAN_CAP) a.spanN = k + 1;
    else if (inWay) k = SPAN_CAP - 1;
    else k = -1;
    if (k >= 0) {
      const s = a.spanIn;
      const o = 2 + 6 * k;
      s[o] = nx; s[o + 1] = nz; s[o + 2] = d; s[o + 3] = min; s[o + 4] = meetIn[4]; s[o + 5] = inWay ? 1 : 0;
    }
    const fa = a.fx * nx + a.fz * nz;
    if (fa > 0 && (inWay || d < min)) {
      // No faster into the body than it makes room, and slower the less room is left: it
      // arrives at the pace the body keeps, and stops pushing a little way into it.
      const room = d - min + QUEUE_SLACK;
      const pace = (recede + (room > 0 ? room * ROUND_BRAKE : 0)) / fa;
      if (pace < a.pace) a.pace = pace;
      if (inWay && d < min && (min - d) * fa > sepShove[ia]) sepShove[ia] = (min - d) * fa;
    }
  }

  /**
   * Ease overlapping zombies apart (heavier ones give way less) and settle who is held up by
   * whom. Two rules:
   *
   * The queue at the prey. A zombie that walks into the back of one at the prey, or of one
   * already waiting for a place there, waits its turn behind it (`place` counts the bodies
   * from the prey outwards): it eases off and stops leaning. Any body it faces holds it
   * there, as it always has round the player. Like any zombie held up by bodies ahead, it
   * keeps off the props beside it meanwhile (see settle()).
   *
   * Traffic, which is everything else. A body is in a zombie's way when the zombie's way
   * leads into it faster than the body makes room. Of two zombies in each other's way only
   * the one behind along the path gives way; one that stands (rising, staggered, swinging,
   * spitting or holding its spot, waiting in the queue) gives way to nobody. Giving way is
   * going round: think() turns it off its way by what clears the bodies it would meet within
   * a moment's stride, on a side where no prop or wall stands, and it starts on that before it
   * touches them.
   */
  function separate(dt) {
    const n = list.length;
    const k = 1 - Math.exp(-SEPARATION_RATE * dt);
    const spacing = tuning.separation;
    for (let i = 0; i < n; i++) {
      const z = list[i];
      z.sepX = 0; z.sepZ = 0;
      sepLean[i] = 0; sepShove[i] = 0; sepBarred[i] = 0; z.still = false;
      sepPlace[i] = z.atPrey ? 1 : 0;
      if (multi) aim(z);
      const px = z.pos.x - tgtX;
      const pz = z.pos.z - tgtZ;
      sepPreyD[i] = px * px + pz * pz;
      sepPath[i] = -1;
      z.spanN = 0; z.pace = Infinity;
      z.spanIn[0] = z.wx; z.spanIn[1] = z.wz;
      // How far ahead of touching it looks for bodies in its way: farther the faster it is.
      sepAhead[i] = z.goes ? Math.max(ROUND_AHEAD, z.speed * ROUND_TIME) : 0;
    }
    for (let i = 0; i < n - 1; i++) {
      const a = list[i];
      const ax = a.pos.x;
      const az = a.pos.z;
      const ar = a.radius;
      const aAhead = sepAhead[i];
      for (let j = i + 1; j < n; j++) {
        const b = list[j];
        const min = (ar + b.radius) * spacing;
        const bAhead = sepAhead[j];
        const near = min + (aAhead > bAhead ? aAhead : bAhead);
        const dx = b.pos.x - ax;
        if (dx > near || dx < -near) continue;
        const dz = b.pos.z - az;
        if (dz > near || dz < -near) continue;
        const d2 = dx * dx + dz * dz;
        if (d2 >= near * near) continue;
        // One that travels through the ground is in nobody's way.
        if ((a.mind && a.state === 'rising') || (b.mind && b.state === 'rising')) continue;
        let d = Math.sqrt(d2);
        let nx;
        let nz;
        if (d > 1e-4) {
          nx = dx / d; nz = dz / d;
        } else {              // exactly stacked: split along a direction derived from the ids
          const ang = (a.id * 7 + b.id * 13) * 2.399963;
          nx = Math.cos(ang); nz = Math.sin(ang); d = 0;
        }
        // Zombies still in the ground do not budge; a charging boss ploughs through.
        const ma = a.state === 'rising' ? 1e3 : (a.sub === SUB_CHARGE ? a.mass * 12 : a.mass);
        const mb = b.state === 'rising' ? 1e3 : (b.sub === SUB_CHARGE ? b.mass * 12 : b.mass);
        // A body small enough to shove aside holds nobody up, unless it waits for a place at
        // the prey: nobody comes barging into that queue. A big one that has joined it shoulders
        // its way through to the front, as it does through the front rank.
        const aMinds = holdsUp(ma, mb, b.place, a.place);
        const bMinds = holdsUp(mb, ma, a.place, b.place);
        const fa = a.fx * nx + a.fz * nz;
        const fb = -(b.fx * nx + b.fz * nz);
        if (d < min) {
          const over = min - d;
          const push = over * k;
          const wa = mb / (ma + mb);
          a.sepX -= nx * push * wa; a.sepZ -= nz * push * wa;
          b.sepX += nx * push * (1 - wa); b.sepZ += nz * push * (1 - wa);
          // The queue: walking into the back of a body, and taking the place behind it when
          // it has one itself and stands nearer the prey: a place is passed outwards, never
          // sideways along a rank or round a ring, so it ends as soon as the body at the prey
          // that it started from leaves. One that has a place keeps it for as long as it
          // touches a body of the queue in front of it: drifting to a side for a place of its
          // own, it would lose it.
          if (fa > 0.5 && aMinds && over * fa > sepLean[i]) sepLean[i] = over * fa;
          if ((aMinds || b.place > 1) && (fa > 0.5 || (fa > 0 && a.place > 0)) && b.place > 0 && b.place < QUEUE_DEPTH
            && a.prey === b.prey && sepPreyD[i] > sepPreyD[j] && (sepPlace[i] === 0 || sepPlace[i] > b.place + 1)) sepPlace[i] = b.place + 1;
          if (fb > 0.5 && bMinds && over * fb > sepLean[j]) sepLean[j] = over * fb;
          if ((bMinds || a.place > 1) && (fb > 0.5 || (fb > 0 && b.place > 0)) && a.place > 0 && a.place < QUEUE_DEPTH
            && a.prey === b.prey && sepPreyD[j] > sepPreyD[i] && (sepPlace[j] === 0 || sepPlace[j] > a.place + 1)) sepPlace[j] = a.place + 1;
        }
        // Traffic.
        const aGoes = a.goes && aMinds && d < min + aAhead;
        const bGoes = b.goes && bMinds && d < min + bAhead;
        if (!aGoes && !bGoes) continue;
        // How fast each makes room for the other of its own accord, and from what angle off
        // the line between them the other's heading no longer closes on it.
        const bRecede = b.goes ? Math.max(0, b.fwdSpeed * -fb) : 0;
        const aRecede = a.goes ? Math.max(0, a.fwdSpeed * -fa) : 0;
        const aClear = aGoes ? Math.min(1, bRecede / a.speed) : 0;
        const bClear = bGoes ? Math.min(1, aRecede / b.speed) : 0;
        // In its way: its way leads into the body, and not past it.
        const aInto = a.wx * nx + a.wz * nz;
        const bInto = -(b.wx * nx + b.wz * nz);
        let aBarred = aGoes && aInto - aClear > ROUND_GAIN && (d <= min || Math.abs(nx * a.wz - nz * a.wx) * d < min);
        let bBarred = bGoes && bInto - bClear > ROUND_GAIN && (d <= min || Math.abs(nx * b.wz - nz * b.wx) * d < min);
        if (aBarred && bBarred) {
          // In each other's way: the one behind gives way, the other walks on.
          if (givesWay(pathOf(i), pathOf(j), a.id, b.id, PATH_LEVEL)) bBarred = false; else aBarred = false;
        }
        // Within the ground it covers in a moment, the bodies beside its way bound the turn it
        // can take round one in its way. In the crowd round the prey only those a step away do:
        // there a zombie that saw itself hemmed in by the whole ring would lean on it instead of
        // going round it, and a ring that leans on its prey holds him.
        const close = d < min + ROUND_AHEAD;
        if (aGoes && (aBarred || close || sepPreyD[i] > DIRECT_RANGE * DIRECT_RANGE)) {
          meetIn[0] = nx; meetIn[1] = nz; meetIn[2] = d; meetIn[3] = min; meetIn[4] = aClear; meetIn[5] = bRecede;
          meet(a, i, aBarred, !b.goes);
        }
        if (bGoes && (bBarred || close || sepPreyD[j] > DIRECT_RANGE * DIRECT_RANGE)) {
          meetIn[0] = -nx; meetIn[1] = -nz; meetIn[2] = d; meetIn[3] = min; meetIn[4] = bClear; meetIn[5] = aRecede;
          meet(b, j, bBarred, !a.goes);
        }
      }
    }
    for (let i = 0; i < n; i++) {
      const z = list[i];
      // In the queue at the prey, and for a body that goes nowhere, anything faced holds it up;
      // in traffic only a body that is in its way and has the right of way.
      if (z.goes && sepPlace[i] === 0) {
        z.blocked = sepBarred[i] === 1;
        z.press = sepShove[i];
      } else {
        z.blocked = sepLean[i] > 0;
        z.press = sepLean[i];
      }
      z.place = sepPlace[i];
      if (z.state === 'rising') continue;
      z.pos.x += clamp(z.sepX, -SEPARATION_MAX_STEP, SEPARATION_MAX_STEP);
      z.pos.z += clamp(z.sepZ, -SEPARATION_MAX_STEP, SEPARATION_MAX_STEP);
    }
  }

  /**
   * Keep zombies out of the player's cylinder, and ease the ones the crowd has shoved in close
   * back out to arm's length (otherwise the front rank ends up pressed against the camera).
   */
  function pushFromPlayer(dt) {
    if (!multi) { pushFromOne(dt, ctx.player, -1); return; }
    // Every survivor's cylinder is kept clear; only those who hunt a survivor keep arm's length of them.
    for (let k = 0; k < squad.length; k++) {
      const s = squad[k];
      tgtX = s.pos.x;
      tgtZ = s.pos.z;
      hasTarget = playing && !!s.alive;
      pushFromOne(dt, s, k);
    }
  }

  /** pushFromPlayer() for one body; `own` is its place among the survivors, -1 where there is one alone. */
  function pushFromOne(dt, p, own) {
    if (!p) return;
    const pr = p.radius > 0 ? p.radius : cfg.player.radius;
    const share = p.alive ? PLAYER_SHARE : 1;
    const ease = 1 - Math.exp(-PERSONAL_SPACE_RATE * dt);
    const py = p.pos.y;
    for (let i = 0; i < list.length; i++) {
      const z = list[i];
      if (z.state === 'rising' || py > z.height) continue;
      const min = pr + z.radius;
      // (One that stands and watches keeps no distance: it is not aware of anybody, and may be touched.)
      const keeps = own < 0 ? z.stance === null || !z.dormant : z.prey === own;
      const soft = hasTarget && z.sub !== SUB_CHARGE && keeps ? z.stopDist - PERSONAL_SPACE : min;
      const dx = z.pos.x - tgtX;
      const dz = z.pos.z - tgtZ;
      const d2 = dx * dx + dz * dz;
      if (d2 >= soft * soft) continue;
      const d = Math.sqrt(d2);
      let move = (soft - d) * ease;
      if (d < min) {
        // Normally the zombie resolves its share and the player the rest; a deep overlap
        // (crowd pressure from behind) is cleared by the zombie on its own.
        const pen = min - d;
        move = Math.max(move, pen * share, pen - PLAYER_MAX_OVERLAP);
      }
      if (d > 1e-4) {
        z.pos.x += (dx / d) * move;
        z.pos.z += (dz / d) * move;
      } else {
        z.pos.x -= z.fx * move;
        z.pos.z -= z.fz * move;
      }
    }
  }

  /** True when nothing stands between the player's eye and the point (x, y, z). */
  function eyeLine(ex, ey, ez, x, y, z) {
    const cols = ctx.world ? ctx.world.colliders : null;
    if (!cols) return true;
    for (let i = 0; i < cols.length; i++) {
      const c = cols[i];
      if (c.active !== false && segmentHitsAABB(ex, ey, ez, x, y, z, c)) return false;
    }
    return true;
  }

  /**
   * True when the player could see the zombie from where he stands, whichever way he looks:
   * it is within VIEW_RANGE and some part of its body (head, chest, hips, or the edges of its
   * chest as he sees them) is in a straight line from his eye past every prop.
   */
  function inView(z) {
    if (multi) {
      // Beside a squad: from where any living survivor stands.
      for (let k = 0; k < squad.length; k++) {
        const s = squad[k];
        if (s.alive && inViewOf(z, s, s.pos.x, s.pos.z)) return true;
      }
      return false;
    }
    const p = ctx.player;
    if (!p) return false;
    return inViewOf(z, p, tgtX, tgtZ);
  }

  /** inView() for one body `p` standing at (ex, ez). */
  function inViewOf(z, p, ex, ez) {
    const x = z.pos.x;
    const zz = z.pos.z;
    const dx = x - ex;
    const dz = zz - ez;
    const d2 = dx * dx + dz * dz;
    if (d2 > VIEW_RANGE * VIEW_RANGE) return false;
    const ey = p.pos.y + cfg.player.eyeHeight;
    const chest = z.height * 0.7;
    if (eyeLine(ex, ey, ez, x, chest, zz) || eyeLine(ex, ey, ez, x, z.height, zz)
      || eyeLine(ex, ey, ez, x, z.height * 0.4, zz)) return true;
    const d = Math.sqrt(d2);
    if (d < 1e-3) return true;
    const sx = (-dz / d) * z.radius;
    const sz = (dx / d) * z.radius;
    return eyeLine(ex, ey, ez, x + sx, chest, zz + sz) || eyeLine(ex, ey, ez, x - sx, chest, zz - sz);
  }

  /** Send a hopelessly stuck zombie back underground to surface somewhere useful. */
  function reEmerge(z) {
    const nav = multi ? preyNav : ctx.nav;
    let p = null;
    if (nav && nav.pickSpawn) {
      for (let draws = 0; draws < REEMERGE_DRAWS; draws++) {
        p = nav.pickSpawn(tgtX, tgtZ, spawnOpts);
        if (!p || !inDrum(p.x, p.z, z.radius)) break;
        p = null;
      }
    }
    z.stuckN = 0;
    z.stuckHeld = 0;
    if (!p) return;
    z.pos.set(p.x, 0, p.z);
    z.yaw = Math.atan2(-(tgtX - p.x), -(tgtZ - p.z));
    z.fx = -Math.sin(z.yaw); z.fz = -Math.cos(z.yaw);
    beginRise(z);
    events.emit('zombie:spawn', { zombie: z });
  }

  /**
   * Drums are round, and the nav grid does not know them, so paths lead straight through:
   * push the body out along the line of centres so that it slides round. A zombie walking
   * dead-centre into a drum would still be held, so part of its stride is turned sideways.
   */
  function resolveBarrel(z, c, dt) {
    const pos = z.pos;
    const bx = (c.minX + c.maxX) * 0.5;
    const bz = (c.minZ + c.maxZ) * 0.5;
    const min = z.radius + (c.maxX - c.minX) * 0.5;
    let nx = pos.x - bx;
    let nz = pos.z - bz;
    const d2 = nx * nx + nz * nz;
    if (d2 >= min * min) return;
    const d = Math.sqrt(d2);
    if (d > 1e-4) { nx /= d; nz /= d; } else { nx = -z.fx; nz = -z.fz; }
    pos.x = bx + nx * min;
    pos.z = bz + nz * min;
    const into = -(z.fx * nx + z.fz * nz);
    if (into <= 0) return;
    // (-nz, nx) is the way round on the left of a zombie that faces the drum. It takes the side
    // its heading leans to, a head-on one its own preferred side, and keeps to it for as long as
    // it leans on the drum: the way to its prey can lead back across the middle, and a zombie
    // that chose again there would shuffle to and fro in front of the drum. It changes sides
    // only when its heading would carry it round the other way against the slide.
    const along = z.fz * nx - z.fx * nz;
    let side = z.drumSide;
    if (side === 0 || along * side < -BARREL_GIVE_UP) side = along > BARREL_HEAD_ON ? 1 : (along < -BARREL_HEAD_ON ? -1 : z.flank);
    z.drumSide = side;
    z.drumHold = BARREL_SIDE_HOLD;
    const slip = side * BARREL_SLIP * into * z.vel * dt;
    pos.x -= nz * slip;
    pos.z += nx * slip;
  }

  /**
   * A prop pushes a body straight back out, and what is left of a stride that meets a face
   * nearly square, or grazes a corner, is next to nothing: the zombie would march on the spot
   * there. As with the drums, part of the stride into the prop is turned into a slide along
   * it. `pushDir` holds the way the prop pushed. The side is the one its heading leans to; a
   * heading square on takes the lean of its way to the prey, and failing that the nearer end
   * of the prop. It keeps to that side for as long as it leans on props (round a corner, and
   * from one prop on to the next that it meets), unless its heading turns against the slide.
   */
  function slideAlongProp(z, c, dt) {
    const nx = pushDir.x;
    const nz = pushDir.z;
    const into = -(z.fx * nx + z.fz * nz);
    if (into <= 0) return;
    // (-nz, nx) is the way along the prop on the left of a zombie that faces it.
    const along = z.fz * nx - z.fx * nz;
    let side = z.propSide;
    if (side === 0 || along * side < -BARREL_GIVE_UP) {
      if (along > BARREL_HEAD_ON) side = 1;
      else if (along < -BARREL_HEAD_ON) side = -1;
      else {
        const way = Math.sin(z.wayNow) * nz - Math.cos(z.wayNow) * nx;
        if (way > 1e-3) side = 1;
        else if (way < -1e-3) side = -1;
        else side = ((c.minX + c.maxX) * 0.5 - z.pos.x) * -nz + ((c.minZ + c.maxZ) * 0.5 - z.pos.z) * nx > 0 ? -1 : 1;
      }
    }
    z.propSide = side;
    z.propHold = PROP_SIDE_HOLD;
    // Never faster along the prop than the zombie walks.
    const slip = side * Math.min(PROP_SLIP * into, Math.max(0, 1 - along * side)) * z.vel * dt;
    z.pos.x -= nz * slip;
    z.pos.z += nx * slip;
  }

  /** World collision, gait bookkeeping and stuck detection after all pushes were applied. */
  function settle(z, dt) {
    if (z.state === 'rising') return;
    const world = ctx.world;
    const pos = z.pos;
    if (!(pos.x === pos.x && pos.z === pos.z)) { pos.x = z.prevX; pos.z = z.prevZ; }   // NaN guard
    const freeX = pos.x;     // where it would stand if the world did not push back
    const freeZ = pos.z;
    if (z.drumHold > 0) {
      z.drumHold -= dt;
      if (z.drumHold <= 0) z.drumSide = 0;
    }
    if (z.propHold > 0) {
      z.propHold -= dt;
      if (z.propHold <= 0) z.propSide = 0;
    }
    let ownX = 0;            // what is not the world holding it: the drums' share (they turn a
    let ownZ = 0;            // zombie aside, they do not hold it) and its own slides along props
    if (world) {
      const cols = world.colliders;
      const r = z.radius;
      // Held up by the bodies ahead, a zombie keeps a hand's breadth off the props beside it:
      // the crowd would otherwise press it against a barrier or a car for as long as it waits.
      z.standOff = damp(z.standOff, z.state === 'chase' && z.queue > QUEUE_HELD ? PROP_STANDOFF : 0, STANDOFF_RATE, dt);
      const rp = r + z.standOff;
      if (cols) {
        for (let i = 0; i < cols.length; i++) {
          const c = cols[i];
          if (!c.solid || c.active === false || c.minY >= z.height || c.maxY <= 0.05) continue;
          if (pos.x + rp <= c.minX || pos.x - rp >= c.maxX || pos.z + rp <= c.minZ || pos.z - rp >= c.maxZ) continue;
          // A charge is stopped by whatever it runs into, a drum included: no sliding round it.
          if (c.tag === 'barrel' && z.sub !== SUB_CHARGE) {
            const ax = pos.x;
            const az = pos.z;
            resolveBarrel(z, c, dt);
            ownX += pos.x - ax;
            ownZ += pos.z - az;
          } else if (resolveCircleAABB(pos, c.tag === 'wall' ? r : rp, c, pushDir) && z.slides && c.tag !== 'wall') {
            // On its way, a zombie slides along the prop that stopped it. Not along the arena's
            // walls: they end nowhere, there is nothing to slide round.
            const ax = pos.x;
            const az = pos.z;
            slideAlongProp(z, c, dt);
            ownX += pos.x - ax;
            ownZ += pos.z - az;
          }
        }
      }
      const b = world.bounds;
      if (b) {
        pos.x = clamp(pos.x, b.minX + r, b.maxX - r);
        pos.z = clamp(pos.z, b.minZ + r, b.maxZ - r);
      }
    }

    // Gait follows the distance actually covered, so blocked zombies stop marching on the spot.
    const mx = pos.x - z.prevX;
    const mz = pos.z - z.prevZ;
    const fwd = mx * z.fx + mz * z.fz;
    z.fwdSpeed = fwd / dt;
    const def = z.def;
    const sprinting = z.sprint > 0.01 && def.charge;
    const gaitSpeed = sprinting ? z.speed + (def.charge.speed - z.speed) * z.sprint : z.speed;
    z.move = damp(z.move, clamp(Math.abs(z.fwdSpeed) / gaitSpeed, 0, 1.2), 9, dt);
    if (z.stance !== null && z.stance.move >= 0) z.move = z.stance.move;   // caught in mid-step, or shuffling round
    let cycle = z.rig.cycle;
    if (sprinting) cycle *= 1 + z.sprint * 0.75;
    z.phase += (fwd / (cycle * z.scale)) * TAU;
    if (z.phase > TAU) z.phase -= TAU;
    else if (z.phase < 0) z.phase += TAU;

    // Progress watchdog: a zombie that wants to move and gets nowhere tries to go round, on one
    // side and then on the other, and one that is held in place for long is sent underground.
    if (z.state !== 'chase') return;
    if (!z.wantMove) {
      // Waiting for a place in the queue at its prey (or a spitter holding its spot) it is
      // where it should be, not stuck: it starts over once the queue lets it go.
      if (z.queue > QUEUE_HELD) {
        z.stuckN = 0; z.stuckHeld = 0; z.stuckT = 0; z.stuckPush = 0;
        z.queued = false; z.jammed = false;
        z.stuckX = pos.x; z.stuckZ = pos.z;
        z.turned = false; z.wayYaw = z.wayNow;
      }
      return;
    }
    const wx = pos.x - freeX - ownX;
    const wz = pos.z - freeZ - ownZ;
    if (wx !== 0 || wz !== 0) z.stuckPush += Math.sqrt(wx * wx + wz * wz);
    if (z.queue > QUEUE_HELD) z.queued = true;
    z.stuckT += dt;
    if (z.stuckT < STUCK_WINDOW) return;
    z.stuckT = 0;
    const nav = multi ? preyNav : ctx.nav;
    const need = Math.max(0.25, z.speed * 0.2);
    // Held in place means that the world has pushed the zombie back by as much ground as it had
    // to cover, or that it stood in a jam. One that gets nowhere without either is only turning
    // on the spot after prey that circles it.
    const jammed = z.queued;
    const pressed = z.stuckPush >= need;
    z.queued = false;
    z.stuckPush = 0;
    // Prey that dodges leads the zombie about: the way to it swung round during the sample.
    const led = z.turned;
    z.turned = false;
    z.wayYaw = z.wayNow;
    // A sidestep moves the zombie whether or not it leads anywhere. So once it is trying to
    // get round an obstacle, only being nearer its prey along the path than the spot where it
    // stuck counts as progress, and shuffling about in front of the obstacle does not. That
    // measure needs a way that stays the same: ground gained on a path that has swung round
    // says nothing. A jam of zombies is left to shuffle itself loose, and so is a zombie that
    // has only just got out of one.
    const rounding = z.stuckN >= STUCK_SIDESTEP_AFTER && pressed && !led && !jammed && !z.jammed && !!nav;
    z.jammed = jammed;
    let progress;
    if (rounding) {
      progress = nav.distanceTo(z.stuckX, z.stuckZ) - nav.distanceTo(pos.x, pos.z) >= STUCK_CLEAR_GAIN;
    } else {
      const sx = pos.x - z.stuckX;
      const sz = pos.z - z.stuckZ;
      progress = sx * sx + sz * sz >= need * need;
    }
    if (progress) {
      z.stuckN = 0;
      z.stuckHeld = 0;
      z.unseen = 0;
    } else {
      z.stuckN += 1;
      // A zombie that is led about gets nowhere because it is dodged, not because it is held.
      z.stuckHeld = (pressed || jammed) && !led ? z.stuckHeld + 1 : 0;
      // Sent underground only after being held all that time, and never where the player would
      // see it vanish: it has to have been out of his sight for the last two samples (he moves,
      // and a body that came into view a moment ago is watched). In sight it stays, and goes on
      // trying: one side of a prop and then the other, or, held up by bodies, whatever way round
      // them the traffic rule finds.
      z.unseen = z.stuckHeld >= STUCK_REEMERGE_AFTER - 1 && !inView(z) ? z.unseen + 1 : 0;
      if (z.stuckHeld >= STUCK_REEMERGE_AFTER && z.unseen >= 2) {
        reEmerge(z);
      } else {
        // One side for a while, then the other, and round again: a slow turner that changes
        // sides with every sample gets nowhere.
        if (z.stuckN >= STUCK_REEMERGE_AFTER) z.stuckN = STUCK_SIDESTEP_AFTER;
        // That is for props. Among bodies the traffic rule already takes it round what it can
        // get round, and a turn on top of that one would walk it away from the gap it is making:
        // a jammed zombie gets no sidestep.
        if (z.stuckN >= STUCK_SIDESTEP_AFTER && !jammed) z.sidestep = (z.stuckN < STUCK_FLIP_AFTER ? -1.3 : 1.3) * z.flank;
      }
    }
    if (progress || !rounding) {
      z.stuckX = pos.x;
      z.stuckZ = pos.z;
    }
  }

  // ===========================================================================================
  // Acid globs
  // ===========================================================================================

  function launchGlob(z) {
    let g = null;
    for (let i = 0; i < GLOB_CAP; i++) if (!globs[i].active) { g = globs[i]; break; }
    if (!g) return;
    const sp = z.def.spit;
    const p = multi ? prey : ctx.player;
    const sx = z.headX + z.fx * 0.3;
    const sy = z.headY;
    const sz = z.headZ + z.fz * 0.3;
    let ax = tgtX;
    let az = tgtZ;
    const ay = p.pos.y + 1.0;
    // Lob: flight time from the horizontal distance, then aim where the player will be.
    const flight = clamp(Math.hypot(ax - sx, az - sz) / sp.speed, 0.45, 1.6);
    if (p.vel) {
      ax += p.vel.x * flight * SPIT_LEAD;
      az += p.vel.z * flight * SPIT_LEAD;
    }
    g.active = true;
    activeGlobs += 1;
    g.x = sx; g.y = sy; g.z = sz;
    g.vx = (ax - sx) / flight;
    g.vz = (az - sz) / flight;
    g.vy = (ay - sy) / flight + 0.5 * GLOB_GRAVITY * flight;
    g.damage = sp.damage * z.damageMul;
    g.radius = sp.splashRadius;
    g.life = 0;
    eventPos.set(sx, sy, sz);
    events.emit('zombie:spit', { position: eventPos });
  }

  function splashGlob(g, direct) {
    g.active = false;
    activeGlobs -= 1;
    eventPos.set(g.x, Math.max(0.02, g.y), g.z);
    events.emit('acid:splash', { position: eventPos, radius: g.radius });
    if (multi) { splashSquad(g, direct); return; }
    if (!hasTarget) return;
    const p = ctx.player;
    if (direct) {
      p.damage(g.damage, eventPos, 'acid');
      return;
    }
    const dx = p.pos.x - g.x;
    const dz = p.pos.z - g.z;
    const dy = clamp(g.y, p.pos.y, p.pos.y + cfg.player.eyeHeight) - g.y;
    if (dx * dx + dy * dy + dz * dz < g.radius * g.radius) p.damage(g.damage * SPLASH_DAMAGE_MUL, eventPos, 'acid');
  }

  /**
   * splashGlob() beside a squad: the survivor the glob struck (`direct` is their place among the
   * survivors plus one, 0 for none) takes it whole, and everybody else within its pool the splash.
   */
  function splashSquad(g, direct) {
    if (!playing) return;
    for (let k = 0; k < squad.length; k++) {
      const s = squad[k];
      if (!s.alive) continue;
      if (direct === k + 1) { s.damage(g.damage, eventPos, 'acid'); continue; }
      const dx = s.pos.x - g.x;
      const dz = s.pos.z - g.z;
      const dy = clamp(g.y, s.pos.y, s.pos.y + cfg.player.eyeHeight) - g.y;
      if (dx * dx + dy * dy + dz * dz < g.radius * g.radius) s.damage(g.damage * SPLASH_DAMAGE_MUL, eventPos, 'acid');
    }
  }

  /** The place among the survivors, plus one, of the first living one a glob at its place has struck; 0 for none. */
  function globStruck(g) {
    if (!playing) return 0;
    for (let k = 0; k < squad.length; k++) {
      const s = squad[k];
      if (!s.alive) continue;
      const dx = g.x - s.pos.x;
      const dz = g.z - s.pos.z;
      const reach = (s.radius > 0 ? s.radius : cfg.player.radius) + GLOB_RADIUS;
      if (dx * dx + dz * dz < reach * reach && g.y > s.pos.y - GLOB_RADIUS && g.y < s.pos.y + cfg.player.eyeHeight + 0.2) return k + 1;
    }
    return 0;
  }

  function updateGlobs(dt) {
    if (activeGlobs === 0) return;
    const p = ctx.player;
    const world = ctx.world;
    const cols = world ? world.colliders : null;
    const b = world ? world.bounds : null;
    for (let i = 0; i < GLOB_CAP; i++) {
      const g = globs[i];
      if (!g.active) continue;
      g.life += dt;
      g.vy -= GLOB_GRAVITY * dt;
      const stepX = g.vx * dt;
      const stepY = g.vy * dt;
      const stepZ = g.vz * dt;
      const len = Math.sqrt(stepX * stepX + stepY * stepY + stepZ * stepZ);
      // Swept test against bullet-stopping boxes so thin walls are not tunnelled.
      let hitT = -1;
      if (cols && len > 1e-6) {
        const ux = stepX / len;
        const uy = stepY / len;
        const uz = stepZ / len;
        // A step is short: nearly every box is ruled out by where it stands, before the ray test.
        const loX = Math.min(g.x, g.x + stepX);
        const hiX = Math.max(g.x, g.x + stepX);
        const loY = Math.min(g.y, g.y + stepY);
        const hiY = Math.max(g.y, g.y + stepY);
        const loZ = Math.min(g.z, g.z + stepZ);
        const hiZ = Math.max(g.z, g.z + stepZ);
        for (let k = 0; k < cols.length; k++) {
          const c = cols[k];
          if (!c.bullets || c.active === false) continue;
          if (c.minX > hiX || c.maxX < loX || c.minY > hiY || c.maxY < loY || c.minZ > hiZ || c.maxZ < loZ) continue;
          const t = rayAABB(g.x, g.y, g.z, ux, uy, uz, c, len);
          if (t >= 0 && (hitT < 0 || t < hitT)) hitT = t;
        }
        if (hitT >= 0) {
          g.x += ux * hitT; g.y += uy * hitT; g.z += uz * hitT;
          splashGlob(g, false);
          continue;
        }
      }
      g.x += stepX; g.y += stepY; g.z += stepZ;
      if (multi) {
        const struck = globStruck(g);
        if (struck) { splashGlob(g, struck); continue; }
      } else if (hasTarget) {
        const dx = g.x - p.pos.x;
        const dz = g.z - p.pos.z;
        const reach = (p.radius > 0 ? p.radius : cfg.player.radius) + GLOB_RADIUS;
        if (dx * dx + dz * dz < reach * reach && g.y > p.pos.y - GLOB_RADIUS && g.y < p.pos.y + cfg.player.eyeHeight + 0.2) {
          splashGlob(g, true);
          continue;
        }
      }
      if (g.y <= 0.04) {
        g.y = 0;
        splashGlob(g, false);
      } else if (g.life > 6 || (b && (g.x < b.minX || g.x > b.maxX || g.z < b.minZ || g.z > b.maxZ))) {
        splashGlob(g, false);
      }
    }
  }

  // ===========================================================================================
  // Death, chunks, corpses
  // ===========================================================================================

  function takeChunk() {
    // Round-robin: when every chunk is busy the oldest one is reused.
    const c = chunks[chunkCursor];
    chunkCursor = (chunkCursor + 1) % CHUNK_CAP;
    if (!c.active) activeChunks += 1;
    c.active = true;
    c.life = 0;
    c.angle = 0;
    return c;
  }

  function launchChunk(c, ox, oy, oz, power, kvx, kvz) {
    let dx = c.x - ox;
    let dy = c.y - oy;
    let dz = c.z - oz;
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
    dx /= d; dy /= d; dz /= d;
    const speed = power * (3 + Math.random() * 4.5);
    c.vx = dx * speed + kvx * 0.5 + (Math.random() - 0.5) * 2.4;
    c.vy = dy * speed * 0.6 + 2.5 + Math.random() * 3.5 * power;
    c.vz = dz * speed + kvz * 0.5 + (Math.random() - 0.5) * 2.4;
    // Random spin axis.
    const u = Math.random() * 2 - 1;
    const a = Math.random() * TAU;
    const s = Math.sqrt(1 - u * u);
    c.ax = s * Math.cos(a); c.ay = u; c.az = s * Math.sin(a);
    c.spin = 4 + Math.random() * 10;
    c.ttl = 2.4 + Math.random() * 1.6;
  }

  /** A loose chunk that is not part of a rig (skull fragments, gore). */
  function spawnBit(geom, x, y, z, size, r, g, b, ox, oy, oz, power, kvx, kvz) {
    const c = takeChunk();
    c.geom = geom;
    c.pivot = 0;
    c.size = size * 0.5;
    const m = c.m;
    m.fill(0);
    m[0] = size * (0.7 + Math.random() * 0.6);
    m[4] = size * (0.7 + Math.random() * 0.6);
    m[8] = size * (0.7 + Math.random() * 0.6);
    c.x = x; c.y = y; c.z = z;
    c.r = r; c.g = g; c.b = b;
    launchChunk(c, ox, oy, oz, power, kvx, kvz);
  }

  /** Burst a body into its parts, thrown away from (ox, oy, oz). The record can be freed after. */
  function gibBody(z, ox, oy, oz, power) {
    computePose(z, tuning);
    buildBones(z);
    const rig = z.rig;
    const B = BONES;
    const L = rig.local;
    // What swells on an exploder is what bursts: it comes apart in scraps, not as a whole ball
    // tumbling out of the fireball in front of the camera.
    const burst = !!z.def.explode;
    for (let i = 0; i < rig.count; i++) {
      const flags = rig.flags[i];
      if (!(flags & F_GIB) || (z.headless && (flags & F_HEAD)) || (burst && (flags & F_SWELL))) continue;
      const c = takeChunk();
      const g = rig.geom[i];
      const b = rig.bone[i];
      const l = i * 12;
      const m = c.m;
      for (let col = 0; col < 3; col++) {
        const lx = L[l + col * 3];
        const ly = L[l + col * 3 + 1];
        const lz = L[l + col * 3 + 2];
        m[col * 3] = B[b] * lx + B[b + 3] * ly + B[b + 6] * lz;
        m[col * 3 + 1] = B[b + 1] * lx + B[b + 4] * ly + B[b + 7] * lz;
        m[col * 3 + 2] = B[b + 2] * lx + B[b + 5] * ly + B[b + 8] * lz;
      }
      const lx = L[l + 9];
      const ly = L[l + 10];
      const lz = L[l + 11];
      const pivot = GEOM_CENTRE_Y[g];
      c.geom = g;
      c.pivot = pivot;
      c.x = B[b] * lx + B[b + 3] * ly + B[b + 6] * lz + B[b + 9] + m[3] * pivot;
      c.y = B[b + 1] * lx + B[b + 4] * ly + B[b + 7] * lz + B[b + 10] + m[4] * pivot;
      c.z = B[b + 2] * lx + B[b + 5] * ly + B[b + 8] * lz + B[b + 11] + m[5] * pivot;
      c.size = 0.07 * z.scale;
      const s = rig.slot[i];
      c.r = z.col[s] * 0.9; c.g = z.col[s + 1] * 0.85; c.b = z.col[s + 2] * 0.85;
      launchChunk(c, ox, oy, oz, power, z.kvx, z.kvz);
    }
    const cy = z.pos.y + z.height * 0.55;
    const skin = C_SKIN * 3;
    for (let i = burst ? EXPLODER_SCRAPS : 4; i > 0; i--) {
      const flesh = burst && (i & 1) === 1;      // every other scrap of a burst body is skin
      spawnBit(G_BLOB, z.pos.x + (Math.random() - 0.5) * z.radius, cy + (Math.random() - 0.5) * 0.5, z.pos.z + (Math.random() - 0.5) * z.radius,
        ((burst ? 0.1 : 0.09) + Math.random() * (burst ? 0.1 : 0.08)) * z.scale,
        flesh ? z.col[skin] * 0.9 : GORE[0], flesh ? z.col[skin + 1] * 0.85 : GORE[1], flesh ? z.col[skin + 2] * 0.85 : GORE[2],
        ox, oy, oz, power, z.kvx, z.kvz);
    }
  }

  /** Headshot gib: the skull bursts, the body drops headless. */
  function popHead(z, dirX, dirZ) {
    z.headless = true;
    const s = z.scale;
    const ox = z.headX - dirX * 0.3;
    const oy = z.headY - 0.25 * s;
    const oz = z.headZ - dirZ * 0.3;
    for (let i = 0; i < 5; i++) {
      const gore = i >= 3;
      const k = i * 3;
      spawnBit(gore ? G_BLOB : G_BOX,
        z.headX + (Math.random() - 0.5) * 0.14 * s, z.headY + (Math.random() - 0.5) * 0.14 * s, z.headZ + (Math.random() - 0.5) * 0.14 * s,
        (gore ? 0.07 : 0.1) * s,
        gore ? GORE[0] : z.col[C_SKIN * 3] * (1 - 0.1 * (k % 2)), gore ? GORE[1] : z.col[C_SKIN * 3 + 1] * 0.9, gore ? GORE[2] : z.col[C_SKIN * 3 + 2] * 0.9,
        ox, oy, oz, 0.75, z.kvx, z.kvz);
    }
  }

  /** An exploder goes off: chunks, then the shared explosion (which calls back into damageRadius). */
  function detonate(z) {
    const ex = z.def.explode;
    const y = z.pos.y + z.height * 0.5;
    gibBody(z, z.pos.x, z.pos.y + z.height * 0.4, z.pos.z, 1.15);
    blastPos.set(z.pos.x, y, z.pos.z);
    const playerDamage = ex.playerDamage * z.damageMul;
    releaseRecord(z);
    if (typeof ctx.explode === 'function') {
      ctx.explode(blastPos, {
        radius: ex.radius, damage: ex.zombieDamage, playerDamage, zombieDamage: ex.zombieDamage, source: 'exploder',
      });
    }
  }

  function kill(z, source, headshot, weaponId, amount) {
    const def = z.def;
    z.health = 0;
    z.alive = false;
    z.state = 'dead';
    z.sub = SUB_NONE;
    z.deathT = 0;
    removeFromList(z);
    const started = epoch;
    events.emit('zombie:hit', { zombie: z, damage: amount, point: hitPoint, dir: hitDir, headshot, killed: true, source });
    events.emit('zombie:killed', { zombie: z, type: z.type, position: z.pos, headshot, source, weaponId });
    if (epoch !== started) {   // a listener reset the horde: no corpse, no blast
      releaseRecord(z);
      return;
    }

    if (def.explode) {
      if (radiusDepth > 0) {
        // Killed by another blast: go off a beat later, from update(). Chains cascade visibly,
        // and ctx.explode is never re-entered while an outer explosion is still being resolved.
        z.fuse = EXPLODER_CHAIN_DELAY;
        z.acting = true;
        z.act = ACT_SWELL;
        z.actT = z.actWind = def.attackWindup;
        z.actStrike = 0;
        z.actW = 1;
        z.heat = 1;
        corpses.push(z);
      } else {
        detonate(z);
      }
      return;
    }
    if (source === 'explosion') {
      const power = clamp(0.7 + amount / 260, 0.8, 1.5);
      if (radiusDepth > 0) gibBody(z, blastX, blastY, blastZ, power);
      else gibBody(z, hitPoint.x - hitDir.x, z.pos.y + 0.2, hitPoint.z - hitDir.z, power);
      releaseRecord(z);
      return;
    }
    // Shot dead: topple away from the bullet.
    z.acting = false;
    z.fallDir = hitDir.x * z.fx + hitDir.z * z.fz <= 0 ? 1 : -1;
    // (One with a brain keeps its head: whether it was there moves no number of the run's stream.)
    if (headshot && !z.mind && rng() < tuning.headshotGibChance) popHead(z, hitDir.x, hitDir.z);
    if (corpses.length >= CORPSE_HARD_CAP) {
      const old = evictOldestCorpse();
      if (old) releaseRecord(old);
    }
    corpses.push(z);
  }

  // Every round counts, hit or miss: the muzzle light flashes either way.
  events.on('weapon:fire', () => { roundFired = true; });

  /**
   * Once per update, before any body is faded: does the round fired since the last update flash
   * what it hit? The wait is counted down by the same steps and in the same order as the muzzle
   * light's (muzzleWait in effects.js, whose update comes later in the frame), so both decide
   * alike on every round and never drift apart. That holds while main.js updates both once a
   * frame. Its fast-forward for tests (debug.timeScale above 1) steps this several times a frame
   * and the effects once, with the frame's whole time: at any speed above 1 the two can flash on
   * different rounds.
   */
  function settleRound(dt) {
    if (flashWait > 0) flashWait -= dt;
    if (!roundFired) return;
    roundFired = false;
    roundFlashes = flashWait <= 0;
    if (roundFlashes) flashWait = MUZZLE_REFLASH;
  }

  /** Turns a bullet hit into a flash or a glow, then fades the flash; it rests at the glow while that is held. */
  function fadeFlash(z, dt) {
    if (z.shot) {
      z.shot = false;
      if (roundFlashes) {
        z.flash = 1;
      } else {
        if (z.flash < FLASH_GLOW) z.flash = FLASH_GLOW;
        z.flashHold = FLASH_GLOW_HOLD;
      }
    }
    let floor = 0;
    if (z.flashHold > 0) {
      z.flashHold -= dt;
      floor = Math.min(z.flash, FLASH_GLOW);
    }
    if (z.flash > floor) z.flash = Math.max(floor, z.flash - dt / FLASH_TIME);
  }

  function damage(z, amount, info) {
    damageResult.killed = false;
    if (!z || !z.alive || !(amount > 0)) return damageResult;
    // Under the ground nothing reaches it; on it, its brain says what of a blow counts (src/minds.js).
    if (z.mind) {
      if (isUnder(z)) return damageResult;
      const brain = ctx.zombieBrains ? ctx.zombieBrains[z.mind.id] : null;
      if (brain && brain.harm) amount = brain.harm(z, amount, info || null);
      if (!z.alive || !(amount > 0)) return damageResult;
    }
    const def = z.def;
    const source = (info && info.source) || 'bullet';
    const headshot = !!(info && info.headshot);
    if (info && info.dir) hitDir.copy(info.dir);
    else hitDir.set(-z.fx, 0, -z.fz);
    if (info && info.point) hitPoint.copy(info.point);
    else hitPoint.set(z.pos.x, z.pos.y + z.height * 0.55, z.pos.z);
    // A blow wakes a dormant zombie, whatever else it does to it.
    const woken = z.dormant;
    if (woken) { z.dormant = false; z.losT = 0; }

    z.health -= amount;
    if (source === 'bullet') {
      z.shot = true;            // flash or glow: the next update tells (see settleRound)
      roundFired = true;
    } else if (source === 'squad') {
      // A companion's round (the second game): the body glows as a hit does that the player's
      // muzzle light does not reach, and that light's clock is not touched.
      if (z.flash < FLASH_GLOW) z.flash = FLASH_GLOW;
      z.flashHold = FLASH_GLOW_HOLD;
    } else {
      z.flash = 1;
    }
    // Which way the blow pushes, in the zombie's own frame (for flinch and fall direction).
    z.flinchZ = -(hitDir.x * z.fx + hitDir.z * z.fz);
    z.flinchX = -hitDir.x * z.fz + hitDir.z * z.fx;

    // Knock-back: bullets nudge, blasts shove; big bodies barely move.
    const impulse = (source === 'explosion' ? clamp(amount * 0.04, 1, 9) : clamp(amount * 0.035, 0.3, 2.5)) / (z.scale * z.scale * z.scale);
    z.kvx += hitDir.x * impulse;
    z.kvz += hitDir.z * impulse;
    const kv = Math.hypot(z.kvx, z.kvz);
    if (kv > KNOCK_MAX) { z.kvx *= KNOCK_MAX / kv; z.kvz *= KNOCK_MAX / kv; }

    if (z.health <= 0) {
      kill(z, source, headshot, info ? info.weaponId : undefined, amount);
      damageResult.killed = true;    // set last: kill() can re-enter damage() through an explosion
      return damageResult;
    }

    if (def.summon) {
      const fractions = def.summon.atHealthFractions;
      while (z.summonsDone < fractions.length && z.health <= z.maxHealth * fractions[z.summonsDone]) {
        z.summonsDone += 1;
        z.summonQueue += 1;
      }
    }

    // Stagger interrupts whatever it was doing (a wind-up, a spit); blasts always stagger
    // anything that can be staggered at all.
    const chance = source === 'explosion' && def.staggerChance > 0 ? 1 : def.staggerChance;
    if (z.state !== 'rising' && chance > 0 && rng() < chance) {
      z.state = 'stagger';
      z.stateT = 0;
      z.sub = SUB_NONE;
      z.acting = false;
      z.flinch = 1;
    } else if (z.flinch < 0.45) {
      z.flinch = 0.45;
    }
    events.emit('zombie:hit', { zombie: z, damage: amount, point: hitPoint, dir: hitDir, headshot, killed: false, source });
    if (woken && z.alive) events.emit('zombie:wake', { zombie: z, hurt: true });
    damageResult.killed = false;
    return damageResult;
  }

  function damageRadius(position, radius, maxDamage, info) {
    // Copy the centre: callers pass scratch vectors that listeners may overwrite.
    const px = position.x;
    const py = position.y;
    const pz = position.z;
    // NaN where there is no world to give cover, or none can be had from this blast.
    const world = ctx.world;
    const coverY = world && typeof world.raycast === 'function' ? blastCoverHeight(world, px, py, pz, coverFrom, coverRay) : NaN;
    const source = (info && info.source) || 'explosion';
    const weaponId = info ? info.weaponId : undefined;
    const blow = { point: hitPoint, dir: hitDir, headshot: false, source, weaponId };
    let kills = 0;
    const started = epoch;
    radiusDepth += 1;
    // Backward: a kill swaps the last (already visited) zombie into the freed slot.
    for (let i = list.length - 1; i >= 0 && epoch === started; i--) {
      if (i >= list.length) continue;
      const z = list[i];
      if (isUnder(z)) continue;
      // Distance to the nearest point of the body's axis, so tall bodies are judged fairly.
      const top = z.pos.y + z.bodyTop + z.def.headRadius;
      const ny = clamp(py, z.pos.y, top);
      const dx = z.pos.x - px;
      const dy = ny - py;
      const dz = z.pos.z - pz;
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
      const falloff = explosionFalloff(d, radius);
      if (falloff <= 0) continue;
      if (blastSheltered(world, px, coverY, pz, z.pos.x, z.pos.z, z.radius, (z.pos.y + top) * 0.5, top, coverFrom, coverRay)) continue;
      blastX = px; blastY = Math.min(py, z.pos.y + 0.3); blastZ = pz;
      hitPoint.set(z.pos.x, ny, z.pos.z);
      if (d > 1e-3) hitDir.set(dx / d, 0.25, dz / d).normalize();
      else hitDir.set(0, 1, 0);
      if (damage(z, maxDamage * falloff, blow).killed) kills += 1;
    }
    radiusDepth -= 1;
    return kills;
  }

  function updateCorpses(dt) {
    // Fuses first: a detonation may add corpses (appended, so not visited again this frame).
    const started = epoch;
    for (let i = corpses.length - 1; i >= 0; i--) {
      if (i >= corpses.length) continue;
      const c = corpses[i];
      if (c.fuse <= 0) continue;
      c.animT += dt;
      c.pulse += dt * 37;
      c.fuse -= dt;
      if (c.fuse <= 0) {
        corpses[i] = corpses[corpses.length - 1];
        corpses.pop();
        detonate(c);
      }
    }
    if (epoch !== started) return;
    const limit = tuning.corpseTime + SINK_TIME;
    let oldest = null;        // longest-dead body that has not started sinking yet
    for (let i = corpses.length - 1; i >= 0; i--) {
      const c = corpses[i];
      if (c.fuse > 0) continue;
      c.deathT += dt;
      c.animT += dt;
      fadeFlash(c, dt);
      c.flinch *= Math.exp(-5 * dt);
      if (c.act !== ACT_NONE) {
        c.actW = damp(c.actW, 0, 12, dt);
        if (c.actW < 0.004) { c.act = ACT_NONE; c.actW = 0; }
      }
      // The killing blow slides the body a little while it falls.
      c.pos.x += c.kvx * dt;
      c.pos.z += c.kvz * dt;
      const decay = Math.exp(-KNOCK_DECAY * dt);
      c.kvx *= decay;
      c.kvz *= decay;
      if (c.deathT >= limit) {
        corpses[i] = corpses[corpses.length - 1];
        corpses.pop();
        releaseRecord(c);
      } else if (c.deathT < tuning.corpseTime && (!oldest || c.deathT > oldest.deathT)) {
        oldest = c;
      }
    }
    // Too many bodies on the ground: the oldest one starts sinking now.
    if (corpses.length > CORPSE_SOFT_CAP && oldest) oldest.deathT = tuning.corpseTime;
  }

  function updateChunks(dt) {
    if (activeChunks === 0) return;
    const b = ctx.world ? ctx.world.bounds : null;
    for (let i = 0; i < CHUNK_CAP; i++) {
      const c = chunks[i];
      if (!c.active) continue;
      c.life += dt;
      if (c.life >= c.ttl) {
        c.active = false;
        activeChunks -= 1;
        continue;
      }
      c.vy -= CHUNK_GRAVITY * dt;
      c.x += c.vx * dt;
      c.y += c.vy * dt;
      c.z += c.vz * dt;
      c.angle += c.spin * dt;
      if (c.y < c.size) {
        c.y = c.size;
        if (c.vy < -1.2) {                  // bounce, losing most of the energy
          c.vy *= -0.32;
          c.vx *= 0.6; c.vz *= 0.6;
          c.spin *= 0.55;
        } else {                            // resting: slide to a stop
          c.vy = 0;
          const f = Math.exp(-7 * dt);
          c.vx *= f; c.vz *= f;
          c.spin *= Math.exp(-9 * dt);
        }
      }
      if (b) {
        if (c.x < b.minX + 0.2 || c.x > b.maxX - 0.2) { c.x = clamp(c.x, b.minX + 0.2, b.maxX - 0.2); c.vx *= -0.4; }
        if (c.z < b.minZ + 0.2 || c.z > b.maxZ - 0.2) { c.z = clamp(c.z, b.minZ + 0.2, b.maxZ - 0.2); c.vz *= -0.4; }
      }
    }
  }

  function updateMounds(dt) {
    if (activeMounds === 0) return;
    for (let i = 0; i < MOUND_CAP; i++) {
      const m = mounds[i];
      if (!m.active) continue;
      m.t += dt;
      if (m.t >= m.life) {
        m.active = false;
        activeMounds -= 1;
      }
    }
  }

  // ===========================================================================================
  // Frame
  // ===========================================================================================

  function simulate(dt) {
    const p = ctx.player;
    hasTarget = !!p && !!p.alive && ctx.state.mode === 'playing';
    if (p) { tgtX = p.pos.x; tgtZ = p.pos.z; }
    wayPropCount = -1;
    groundPropCount = -1;
    prey = p;
    preyNav = ctx.nav;
    if (aimed !== 0) { aimed = 0; wayProps = wayPropsBy[0]; }
    if (readSquad()) {
      playing = ctx.state.mode === 'playing';
      wayCounts.fill(-1);
      // Who is hunted by how many, for the choices of this frame: the dormant hunt nobody.
      preyLoad.fill(0);
      for (let i = 0; i < list.length; i++) {
        const z = list[i];
        if (z.prey >= 0 && !z.dormant) preyLoad[z.prey] += 1;
      }
    }

    // Listeners of the events emitted below may call reset(); the frame is abandoned if so.
    const started = epoch;
    updateCorpses(dt);
    if (epoch !== started) return;

    // Zombies spawned during the loop (boss summons) are appended and start next frame.
    const n = list.length;
    for (let i = 0; i < n; i++) {
      const z = list[i];
      // Dormant, a zombie only stands (one that still climbs out of the ground finishes that first).
      if (z.dormant && z.state !== 'rising') { standDormant(z, dt); continue; }
      // One that a game mode thinks for (src/minds.js).
      if (z.mind) {
        thinkMind(z, dt);
        if (epoch !== started) return;
        continue;
      }
      if (multi) {
        // It chooses when the timer of its line of sight is about to run out while it hunts, and
        // at once when it hunts nobody or its prey has died or is gone. Not in the middle of a blow.
        const s = z.prey >= 0 ? squad[z.prey] : null;
        if (!z.dormant) {
          if (!s || !s.alive) { choosePrey(z); z.losT = 0; } else if (z.state === 'chase' && z.losT <= dt) choosePrey(z);
        }
        aim(z);
      }
      think(z, dt);
      if (epoch !== started) {
        if (!z.alive) z.state = 'dead';
        return;
      }
    }
    separate(dt);
    pushFromPlayer(dt);
    for (let i = list.length - 1; i >= 0; i--) {
      const z = list[i];
      if (multi) aim(z);
      settle(z, dt);
      if (epoch !== started) return;
      // Its brain has sent it away: gone without a body (the one that takes its place in the list has been settled).
      if (z.mind && z.mind.leaving) { removeFromList(z); releaseRecord(z); }
    }

    // Exploders whose wind-up completed. Done outside the loops because each one removes
    // zombies from `list`.
    for (let i = 0; i < detonations.length; i++) {
      const z = detonations[i];
      if (!z.alive || !z.def.explode) continue;
      z.health = 0;
      z.alive = false;
      z.state = 'dead';
      removeFromList(z);
      detonate(z);
    }
    detonations.length = 0;

    updateGlobs(dt);
    updateChunks(dt);
    updateMounds(dt);
  }

  /** Append one body's parts to the instance buffers. BONES must hold its skeleton. */
  function emitBody(z, eyeScale) {
    const rig = z.rig;
    const B = BONES;
    const L = rig.local;
    const col = z.col;
    const n = rig.count;
    const swell = POSE[P_SWELL];
    const flash = z.flash * 2.4;
    // Unlit parts: eyes fade out after death; boils/sacs pulse and run white-hot before a blast.
    const dead = z.state === 'dead' && z.fuse <= 0;
    let eyeK = dead ? Math.max(0, 1 - z.deathT * 2.5) : 1;
    let bodyK = 1;
    if (z.stance !== null) { eyeK *= 1 - EYES_OUT * z.stance.up; bodyK -= BACKLIT * z.stance.up; }
    const glowK = (dead ? Math.max(0.25, 1 - z.deathT) : 1) * (0.7 + 0.3 * Math.sin(z.pulse) + z.heat * 0.5);
    const hot = z.heat * z.heat * 0.6 * (0.5 + 0.5 * Math.sin(z.pulse));
    for (let i = 0; i < n; i++) {
      const flags = rig.flags[i];
      if (z.headless && (flags & F_HEAD)) continue;
      const g = rig.geom[i];
      const idx = counts[g];
      if (idx >= caps[g]) continue;
      counts[g] = idx + 1;
      const out = matrices[g];
      const o = idx * 16;
      const b = rig.bone[i];
      const l = i * 12;
      const b0 = B[b]; const b1 = B[b + 1]; const b2 = B[b + 2];
      const b3 = B[b + 3]; const b4 = B[b + 4]; const b5 = B[b + 5];
      const b6 = B[b + 6]; const b7 = B[b + 7]; const b8 = B[b + 8];
      let k = 1;
      let tx = L[l + 9];
      let ty = L[l + 10];
      let tz = L[l + 11];
      if (flags & F_SWELL) {               // inflate about the rig's swell centre
        const c = rig.swellCentre;
        k = swell;
        tx = c[0] + (tx - c[0]) * k; ty = c[1] + (ty - c[1]) * k; tz = c[2] + (tz - c[2]) * k;
      } else if (flags & F_EYE) {
        k = eyeScale;
      }
      let lx = L[l] * k; let ly = L[l + 1] * k; let lz = L[l + 2] * k;
      out[o] = b0 * lx + b3 * ly + b6 * lz;
      out[o + 1] = b1 * lx + b4 * ly + b7 * lz;
      out[o + 2] = b2 * lx + b5 * ly + b8 * lz;
      lx = L[l + 3] * k; ly = L[l + 4] * k; lz = L[l + 5] * k;
      out[o + 4] = b0 * lx + b3 * ly + b6 * lz;
      out[o + 5] = b1 * lx + b4 * ly + b7 * lz;
      out[o + 6] = b2 * lx + b5 * ly + b8 * lz;
      lx = L[l + 6] * k; ly = L[l + 7] * k; lz = L[l + 8] * k;
      out[o + 8] = b0 * lx + b3 * ly + b6 * lz;
      out[o + 9] = b1 * lx + b4 * ly + b7 * lz;
      out[o + 10] = b2 * lx + b5 * ly + b8 * lz;
      out[o + 12] = b0 * tx + b3 * ty + b6 * tz + B[b + 9];
      out[o + 13] = b1 * tx + b4 * ty + b7 * tz + B[b + 10];
      out[o + 14] = b2 * tx + b5 * ty + b8 * tz + B[b + 11];

      const cs = rig.slot[i];
      const ca = colours[g];
      const co = idx * 3;
      if (g === G_GLOW) {
        if (flags & F_EYE) {
          ca[co] = col[cs] * eyeK; ca[co + 1] = col[cs + 1] * eyeK; ca[co + 2] = col[cs + 2] * eyeK;
        } else {
          ca[co] = col[cs] * glowK + hot; ca[co + 1] = col[cs + 1] * glowK + hot; ca[co + 2] = col[cs + 2] * glowK + hot;
        }
      } else {
        const r = col[cs] * bodyK; const gg = col[cs + 1] * bodyK; const bb = col[cs + 2] * bodyK;
        ca[co] = r + (flash - r) * z.flash;
        ca[co + 1] = gg + (flash - gg) * z.flash;
        ca[co + 2] = bb + (flash - bb) * z.flash;
      }
    }
  }

  function emitBodies(arr) {
    for (let i = 0; i < arr.length; i++) {
      const z = arr[i];
      if (isUnder(z)) continue;
      computePose(z, tuning);
      buildBones(z);
      // Eyes are enlarged with distance so they stay visible as pinpricks in the fog.
      const dx = z.pos.x - camPos.x;
      const dz = z.pos.z - camPos.z;
      const far = Math.sqrt(dx * dx + dz * dz) - 10;
      emitBody(z, far > 0 ? 1 + Math.min(1.6, far * 0.06) : 1);
    }
  }

  function emitChunks() {
    if (activeChunks === 0) return;
    for (let i = 0; i < CHUNK_CAP; i++) {
      const c = chunks[i];
      if (!c.active) continue;
      const g = c.geom;
      const idx = counts[g];
      if (idx >= caps[g]) continue;
      counts[g] = idx + 1;
      // Rotation about the spin axis (Rodrigues) applied to the launch basis; shrinks away at the end.
      const left = c.ttl - c.life;
      const k = left < 0.5 ? left * 2 : 1;
      const cs = Math.cos(c.angle);
      const sn = Math.sin(c.angle);
      const t = 1 - cs;
      const ax = c.ax; const ay = c.ay; const az = c.az;
      const r00 = (t * ax * ax + cs) * k; const r01 = (t * ax * ay - sn * az) * k; const r02 = (t * ax * az + sn * ay) * k;
      const r10 = (t * ax * ay + sn * az) * k; const r11 = (t * ay * ay + cs) * k; const r12 = (t * ay * az - sn * ax) * k;
      const r20 = (t * ax * az - sn * ay) * k; const r21 = (t * ay * az + sn * ax) * k; const r22 = (t * az * az + cs) * k;
      const m = c.m;
      const out = matrices[g];
      const o = idx * 16;
      for (let col = 0; col < 3; col++) {
        const mx = m[col * 3]; const my = m[col * 3 + 1]; const mz = m[col * 3 + 2];
        out[o + col * 4] = r00 * mx + r01 * my + r02 * mz;
        out[o + col * 4 + 1] = r10 * mx + r11 * my + r12 * mz;
        out[o + col * 4 + 2] = r20 * mx + r21 * my + r22 * mz;
      }
      out[o + 12] = c.x - out[o + 4] * c.pivot;
      out[o + 13] = c.y - out[o + 5] * c.pivot;
      out[o + 14] = c.z - out[o + 6] * c.pivot;
      const ca = colours[g];
      ca[idx * 3] = c.r; ca[idx * 3 + 1] = c.g; ca[idx * 3 + 2] = c.b;
    }
  }

  /** Write an axis-aligned-scale instance rotated by `yaw` about Y. */
  function emitSimple(g, x, y, z, sx, sy, sz, yaw, r, gr, b) {
    const idx = counts[g];
    if (idx >= caps[g]) return;
    counts[g] = idx + 1;
    const out = matrices[g];
    const o = idx * 16;
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    out[o] = c * sx; out[o + 1] = 0; out[o + 2] = -s * sx;
    out[o + 4] = 0; out[o + 5] = sy; out[o + 6] = 0;
    out[o + 8] = s * sz; out[o + 9] = 0; out[o + 10] = c * sz;
    out[o + 12] = x; out[o + 13] = y; out[o + 14] = z;
    const ca = colours[g];
    ca[idx * 3] = r; ca[idx * 3 + 1] = gr; ca[idx * 3 + 2] = b;
  }

  function emitGlobs() {
    if (activeGlobs === 0) return;
    const col = SPITTER.colours[C_GLOW][0];
    for (let i = 0; i < GLOB_CAP; i++) {
      const g = globs[i];
      if (!g.active) continue;
      const wobble = 1 + 0.18 * Math.sin(g.life * 26);
      const d = GLOB_RADIUS * 2;
      emitSimple(G_GLOW, g.x, g.y, g.z, d * wobble, d / wobble, d * wobble, g.life * 9, col[0] * 1.25, col[1] * 1.25, col[2] * 1.25);
      // Two droplets trail behind along the flight path.
      emitSimple(G_GLOW, g.x - g.vx * 0.035, g.y - g.vy * 0.035, g.z - g.vz * 0.035, d * 0.6, d * 0.6, d * 0.6, g.life * 7, col[0], col[1], col[2]);
      emitSimple(G_GLOW, g.x - g.vx * 0.065, g.y - g.vy * 0.065, g.z - g.vz * 0.065, d * 0.36, d * 0.36, d * 0.36, g.life * 5, col[0] * 0.8, col[1] * 0.8, col[2] * 0.8);
    }
  }

  function emitMounds() {
    if (activeMounds === 0) return;
    for (let i = 0; i < MOUND_CAP; i++) {
      const m = mounds[i];
      if (!m.active) continue;
      // Heaves up quickly as the ground breaks, then settles back once the zombie has left.
      const k = smoothstep(0, 0.25, m.t) * (1 - smoothstep(m.life - 1.2, m.life, m.t));
      const w = m.r * 3.1 * k;
      emitSimple(G_BLOB, m.x, -0.03, m.z, w, m.r * 0.95 * k, w, m.seed, EARTH[0], EARTH[1], EARTH[2]);
      for (let c = 0; c < m.clods; c++) {
        const ang = m.seed + c * 1.7 + 0.4;
        const dist = m.r * (1.35 + 0.25 * ((c * 7) % 3));
        const s = (0.17 + 0.05 * ((c * 5) % 3)) * k;
        const shade = 0.82 + 0.12 * (c % 2);
        emitSimple(G_BOX, m.x + Math.cos(ang) * dist, s * 0.3, m.z + Math.sin(ang) * dist, s * 1.3, s * 0.8, s, ang * 2.3,
          EARTH[0] * shade, EARTH[1] * shade, EARTH[2] * shade);
      }
    }
  }

  /**
   * The heap of earth that travels above one in the ground: a hump with a lower one pushed before it,
   * and clods that tumble down its sides as it goes.
   */
  function emitHeaps() {
    for (let i = 0; i < list.length; i++) {
      const z = list[i];
      if (!z.mind || !(z.mind.heap > 0)) continue;
      const w = z.mind.heap;
      const h = w * 0.5 * (0.94 + 0.06 * Math.sin(z.animT * 17));
      emitSimple(G_BLOB, z.pos.x, -0.05, z.pos.z, w, h, w, z.yaw + 0.3, EARTH[0], EARTH[1], EARTH[2]);
      emitSimple(G_BLOB, z.pos.x + z.fx * w * 0.36, -0.04, z.pos.z + z.fz * w * 0.36, w * 0.62, h * 0.66, w * 0.62, z.yaw, EARTH[0] * 0.86, EARTH[1] * 0.86, EARTH[2] * 0.86);
      for (let c = 0; c < 6; c++) {
        // Each clod is thrown up at the crest and rolls down its own side, again and again while it digs.
        const roll = (z.animT * 1.9 + hash01(c * 7 + 3)) % 1;
        const ang = c * 1.05 + 0.4;
        const out = w * (0.12 + 0.46 * roll);
        const size = w * (0.1 + 0.035 * (c % 3));
        const y = h * 0.52 * (1 - roll * roll) + size * 0.3;
        const shade = 0.72 + 0.12 * (c % 3);
        emitSimple(G_BOX, z.pos.x + Math.cos(ang) * out, y, z.pos.z + Math.sin(ang) * out, size * 1.3, size * 0.8, size, ang * 2.3 + z.animT * 5,
          EARTH[0] * shade, EARTH[1] * shade, EARTH[2] * shade);
      }
    }
  }

  function render() {
    counts.fill(0);
    if (ctx.camera) camPos.copy(ctx.camera.position);
    emitBodies(list);
    emitBodies(corpses);
    emitChunks();
    emitGlobs();
    emitMounds();
    if (tools !== null) emitHeaps();
    for (let g = 0; g < GEOM_COUNT; g++) {
      const mesh = meshes[g];
      const n = counts[g];
      mesh.count = n;
      mesh.visible = n > 0;
      if (n === 0) continue;
      const im = mesh.instanceMatrix;
      im.clearUpdateRanges();
      im.addUpdateRange(0, n * 16);
      im.needsUpdate = true;
      const ic = mesh.instanceColor;
      ic.clearUpdateRanges();
      ic.addUpdateRange(0, n * 3);
      ic.needsUpdate = true;
    }
  }

  function update(dt) {
    settleRound(dt);
    if (dt > 0) simulate(dt > 0.1 ? 0.1 : dt);
    render();
  }

  // ===========================================================================================
  // Hit testing
  // ===========================================================================================

  /**
   * Nearest zombie along a ray, or null. `skip` (optional): zombies the ray passes through, as a
   * round that pierces has already hit them.
   */
  function raycast(origin, dir, maxDist, skip) {
    const ox = origin.x; const oy = origin.y; const oz = origin.z;
    const dx = dir.x; const dy = dir.y; const dz = dir.z;
    const limit = maxDist > 0 ? maxDist : Infinity;
    let best = limit;
    let found = null;
    let head = false;
    for (let i = 0; i < list.length; i++) {
      const z = list[i];
      if (skip && skip.indexOf(z) >= 0) continue;
      if (isUnder(z)) continue;
      // Cheap reject: distance from the ray to the centre of a sphere bounding body and head.
      const cx = z.pos.x - ox;
      const cy = z.pos.y + z.height * 0.5 - oy;
      const cz = z.pos.z - oz;
      const along = cx * dx + cy * dy + cz * dz;
      const R = z.boundR;
      if (along < -R || along - R > best) continue;
      if (cx * cx + cy * cy + cz * cz - along * along > R * R) continue;

      // A ray that reaches the head never counts as a hit on the same zombie's body: the
      // cylinder is far deeper than a big zombie's torso, so seen from close below it stands
      // in front of the head.
      const hr = z.def.headRadius;
      const tHead = z.headY + hr > 0       // a head still underground cannot be hit
        ? raySphere(ox, oy, oz, dx, dy, dz, z.headX, z.headY, z.headZ, hr, limit) : -1;
      if (tHead >= 0) {
        if (tHead <= best) { best = tHead; found = z; head = true; }
      } else if (z.bodyTop > 0) {
        const t = rayCylinderY(ox, oy, oz, dx, dy, dz, z.pos.x, z.pos.z, z.radius, z.pos.y, z.pos.y + z.bodyTop, best);
        if (t >= 0 && t < best) { best = t; found = z; head = false; }
      }
    }
    if (!found) return null;
    rayHit.zombie = found;
    rayHit.dist = best;
    rayHit.point.set(ox + dx * best, oy + dy * best, oz + dz * best);
    rayHit.headshot = head;
    return rayHit;
  }

  function getHeadPosition(zombie, out) {
    return out.set(zombie.headX, zombie.headY, zombie.headZ);
  }

  return api;
}
