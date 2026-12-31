// Every transient visual of the game, driven purely by events: bullet tracers, impact sparks
// and dust, blood, explosions, acid, the boss slam, spawn dirt, pickup sparkles, ground decals
// and the short light flashes that go with them.
//
// Everything is pooled and preallocated:
//  * two particle groups (normal alpha for smoke/dust/blood, additive for fire/sparks/glow), each
//    one instanced draw call of camera-facing quads. Quads rather than GL points so sparks can be
//    stretched along their velocity, puffs can roll, and nothing depends on the driver's maximum
//    point size or point clipping. Particles are integrated on the CPU into typed arrays.
//  * a ribbon pool for bullet tracers, a ring of ground decals (also used for shock rings), and a
//    fixed set of PointLights that are parked at intensity 0 — the number of lights in the scene
//    never changes, so no material is ever recompiled because of a flash.
import * as THREE from 'three';
import { TAU, clamp, mulberry32 } from './mathutil.js';

// ---- tuning ---------------------------------------------------------------------------------
const GRAVITY = 14;           // m/s², a little heavier than real so arcs read quickly
const GROUND_Y = 0.02;        // decals lie here; debris rests and droplets die at this height
const FIRST_STEP = 1 / 60;    // most a new particle or tracer advances on its first frame, so short
                              // flashes are seen at full strength even at a low frame rate

const MAX_ALPHA = 1536;       // pool capacities at quality.particles = 1
const MAX_ADDITIVE = 1024;
const MAX_TRACERS = 40;
const MAX_DECALS = 192;
const MIN_BUDGET = 0.25;      // lowest accepted quality.particles
const ALLOC_PROBES = 8;       // free-slot search length before a live particle is overwritten

const LOD_NEAR = 30;          // metres from the camera: full particle counts up to here…
const LOD_FAR = 75;           // …thinning out to LOD_MIN at this distance
const LOD_MIN = 0.35;

const TRACER_LIFE = 0.06;
// Per weapon: a heavier round leaves a wider streak that hangs in the air a little longer (width is a
// multiple of the common one). Guns not listed use 1 and TRACER_LIFE.
const TRACER_LOOKS = {
  sniper: { width: 2.4, life: 0.16 },
};
const TRACER_MIN_LENGTH = 1.5;        // shorter shots show no streak, only the impact
// A companion's round that passes the camera (the second game; source 'squad'): a streak is as wide
// on the screen as it is near, so one that passes within SQUAD_NEAR_LINE metres of the camera is
// drawn at SQUAD_NEAR_WIDTH of its width over the part within SQUAD_NEAR_PART metres of the camera.
// A piece shorter than SQUAD_MIN_PIECE is not drawn. The player's own streak is never asked.
const SQUAD_NEAR_LINE = 1.5;
const SQUAD_NEAR_PART = 3;
const SQUAD_NEAR_WIDTH = 1 / 3;
const SQUAD_MIN_PIECE = 0.05;
const MUZZLE_MAX_FROM_EYE = 3;        // a reported muzzle farther than this from the ray origin is ignored

// The muzzle light brightens a large part of the picture, so rapid fire must not turn it into a
// strobe: it flashes at most once per MUZZLE_REFLASH (under three times a second, however fast
// the trigger is pulled). Shots fired sooner only stop the last flash's afterglow from fading
// further: that keeps the rifle's surroundings lit through a burst, while slower guns only slow
// the fade.
// MUZZLE_REFLASH stays below CONFIG.switchTime, so the first shot from a gun that has just been
// drawn always flashes.
// zombies.js imports the number for the white flash of a body that is hit, which it rations on
// the same rounds: settleRound() there repeats the count kept in createLightPool() below (count the
// frame's time off the wait, then let a round fired flash if nothing is left of it). Change the
// order of that count in both places or in neither.
export const MUZZLE_REFLASH = 0.34;
const MUZZLE_GLOW_HOLD = 0.12;        // the glow stays level this long after a shot (longer than the rifle's cycle)…
const MUZZLE_GLOW_FADE = 0.2;         // …and then dies away over this long
// On a screen narrower than MUZZLE_FULL_ASPECT the lit ground at the player's feet fills more of
// the picture: the light is dimmed in proportion, down to MUZZLE_NARROW_MIN on an upright phone.
const MUZZLE_FULL_ASPECT = 1.3;
const MUZZLE_NARROW_MIN = 0.5;

const CRATE_WATCHERS = 4;
const CRATE_FALL_SPEED = 2;           // m/s downwards: clearly a drop, not the idle bob
const CRATE_SETTLE_TIME = 0.5;        // a crate that never moved gets its dust after this long
const CRATE_WATCH_TIMEOUT = 12;

// ---- particle atlas (4 × 2 cells) -------------------------------------------------------------
const ATLAS_COLS = 4;
const ATLAS_ROWS = 2;
const ATLAS_CELL = 128;
const SPR_GLOW = 0;           // soft radial glow with a hot core
const SPR_PUFF = 1;           // 3 variants (cells 1–3): lumpy cloud
const SPR_CHUNK = 4;          // 2 variants (cells 4–5): angular shard
const SPR_DOT = 6;            // crisp droplet
const SPR_STAR = 7;           // four-point sparkle

// ---- particle behaviour flags -----------------------------------------------------------------
const F_BOUNCE = 1;           // bounces on the ground, then comes to rest
const F_SPLAT = 2;            // dies when it reaches the ground
const F_FLOOR = 4;            // soft puff: kept high enough that the ground does not cut it in half

// ---- particle simulation record (one Float32Array, P_STRIDE floats per slot) ------------------
const P_X = 0, P_Y = 1, P_Z = 2, P_VX = 3, P_VY = 4, P_VZ = 5;
const P_AGE = 6;              // ≤ 0: not born yet (start delay); seconds since birth otherwise
const P_LIFE = 7;             // 0 = free slot
const P_SIZE0 = 8, P_SIZE1 = 9;
const P_R0 = 10, P_G0 = 11, P_B0 = 12, P_R1 = 13, P_G1 = 14, P_B1 = 15;
const P_ALPHA = 16, P_FADE_IN = 17, P_HOLD = 18;
const P_GRAVITY = 19, P_DRAG = 20, P_ROT = 21, P_SPIN = 22, P_STRETCH = 23, P_SPRITE = 24, P_FLAGS = 25;
const P_STRIDE = 26;
const R_STRIDE = 16;          // floats per particle/decal instance on the GPU (4 × vec4)

// ---- decal atlas ------------------------------------------------------------------------------
// Rectangles (u, v, width, height) inside the 1024 × 512 decal canvas, v = 0 at the top.
const DECAL_RECTS = new Float32Array([
  0.0, 0.0, 0.5, 1.0,         // DEC_CRACKS
  0.5, 0.0, 0.25, 0.5,        // DEC_SPLAT (variant A)
  0.75, 0.0, 0.25, 0.5,       // DEC_SPLAT + 1 (variant B)
  0.5, 0.5, 0.25, 0.5,        // DEC_SCORCH
  0.75, 0.5, 0.25, 0.5,       // DEC_RING
]);
const DEC_CRACKS = 0;
const DEC_SPLAT = 1;
const DEC_SCORCH = 3;
const DEC_RING = 4;
const DEC_RING_AT = 0.92;         // where the ring's crest lies, as a share of half its cell (drawRing)

// Decal simulation record.
const D_X = 0, D_Y = 1, D_Z = 2, D_SIZE0 = 3, D_SIZE1 = 4, D_GROW = 5;
const D_R = 6, D_G = 7, D_B = 8, D_ALPHA = 9, D_AGE = 10, D_LIFE = 11, D_FADE_IN = 12, D_FADE_OUT = 13;
const D_HISS = 14;            // 0 = inert; otherwise seconds until an acid puddle's next wisp
const D_SEQ = 15;             // spawn order, to find the oldest
const D_STRIDE = 16;

// Tracer simulation record.
// (T_FROM, T_TO: the part of the line this streak draws, as shares of the line; 0 and 1 for a whole streak.)
const T_X0 = 0, T_Y0 = 1, T_Z0 = 2, T_X1 = 3, T_Y1 = 4, T_Z1 = 5, T_AGE = 6, T_LIFE = 7, T_WIDTH = 8, T_FROM = 9, T_TO = 10;
const T_STRIDE = 11;
const TR_STRIDE = 8;          // floats per tracer instance on the GPU (2 × vec4)

// ---- particle looks ---------------------------------------------------------------------------
/**
 * A particle look. Colours are linear RGB, tone mapped like the scene: keep additive ones near 1
 * so they hold their hue — overlapping sprites supply the white-hot cores.
 * `c0` → `c1` and start size → start size × `grow` over the life; `shade` darkens each particle by
 * a random 0..shade; alpha ramps up during the first `fadeIn` of the life and fades out after
 * `hold` (both fractions). `gravity` is a multiple of GRAVITY (negative = buoyant), `drag` in 1/s,
 * `spin` in rad/s (random sign), `stretch` in seconds of travel drawn as a streak.
 */
function look(o) {
  return {
    additive: false, sprite: SPR_GLOW, variants: 1,
    lifeMin: 0.5, lifeMax: 0.5, sizeMin: 0.1, sizeMax: 0.1, grow: 1,
    c0: [1, 1, 1], c1: null, shade: 0,
    alpha: 1, fadeIn: 0, hold: 0.5,
    gravity: 0, drag: 0, spin: 0, stretch: 0, flags: 0,
    ...o,
  };
}

const BLOOD_DROP = {
  sprite: SPR_DOT, lifeMin: 0.45, lifeMax: 0.95, sizeMin: 0.06, sizeMax: 0.13, grow: 0.7, shade: 0.35,
  hold: 0.75, gravity: 1, drag: 0.9, stretch: 0.03, flags: F_SPLAT,
};
const BLOOD_MIST = {
  sprite: SPR_PUFF, variants: 3, lifeMin: 0.38, lifeMax: 0.7, sizeMin: 0.4, sizeMax: 0.65, grow: 2.4, shade: 0.3,
  alpha: 0.6, fadeIn: 0.05, hold: 0.2, gravity: 0.05, drag: 4, spin: 1.5,
};

const LOOKS = {
  // Bullet impacts.
  spark: look({
    additive: true, sprite: SPR_DOT, lifeMin: 0.12, lifeMax: 0.34, sizeMin: 0.028, sizeMax: 0.045, grow: 0.6,
    c0: [1.7, 0.8, 0.2], c1: [1.1, 0.22, 0.03], hold: 0.45, gravity: 1, drag: 1, stretch: 0.035, flags: F_BOUNCE,
  }),
  impactGlow: look({
    additive: true, lifeMin: 0.07, lifeMax: 0.09, sizeMin: 0.34, sizeMax: 0.46, grow: 1.6,
    c0: [1.4, 0.85, 0.35], c1: [1.0, 0.35, 0.06], alpha: 0.9, hold: 0,
  }),
  dust: look({
    sprite: SPR_PUFF, variants: 3, lifeMin: 0.55, lifeMax: 1.0, sizeMin: 0.18, sizeMax: 0.28, grow: 3.6,
    c0: [0.3, 0.28, 0.25], c1: [0.2, 0.19, 0.17], shade: 0.25, alpha: 0.42, fadeIn: 0.08, hold: 0.2,
    gravity: -0.03, drag: 3, spin: 1.2,
  }),
  grit: look({
    sprite: SPR_CHUNK, variants: 2, lifeMin: 0.4, lifeMax: 0.8, sizeMin: 0.03, sizeMax: 0.06,
    c0: [0.14, 0.13, 0.12], shade: 0.4, hold: 0.8, gravity: 1, drag: 0.5, spin: 12, flags: F_BOUNCE,
  }),

  // Zombie fluids.
  bloodDrop: look({ ...BLOOD_DROP, c0: [0.55, 0.014, 0.02], c1: [0.28, 0.0, 0.0] }),
  bloodMist: look({ ...BLOOD_MIST, c0: [0.48, 0.012, 0.016], c1: [0.22, 0.0, 0.0] }),
  acidDrop: look({ ...BLOOD_DROP, c0: [0.42, 0.95, 0.1], c1: [0.14, 0.5, 0.03] }),
  acidMist: look({ ...BLOOD_MIST, c0: [0.34, 0.8, 0.1], c1: [0.14, 0.42, 0.05] }),
  acidGlow: look({
    additive: true, sprite: SPR_PUFF, variants: 3, lifeMin: 0.25, lifeMax: 0.42, sizeMin: 0.5, sizeMax: 0.9, grow: 1.9,
    c0: [0.45, 1.5, 0.14], c1: [0.08, 0.45, 0.02], alpha: 0.55, hold: 0.1, drag: 4, spin: 1,
  }),
  acidVapor: look({
    sprite: SPR_PUFF, variants: 3, lifeMin: 0.8, lifeMax: 1.4, sizeMin: 0.2, sizeMax: 0.34, grow: 2.6,
    c0: [0.36, 0.72, 0.2], c1: [0.24, 0.4, 0.2], alpha: 0.3, fadeIn: 0.2, hold: 0.35, gravity: -0.07, drag: 1.5, spin: 1,
  }),
  acidBubble: look({
    additive: true, sprite: SPR_DOT, lifeMin: 0.2, lifeMax: 0.45, sizeMin: 0.04, sizeMax: 0.08, grow: 1.6,
    c0: [0.6, 1.8, 0.2], c1: [0.2, 0.9, 0.05], alpha: 0.8, hold: 0.3, gravity: -0.03,
  }),

  // Explosions.
  flash: look({
    additive: true, lifeMin: 0.09, lifeMax: 0.11, sizeMin: 5.2, sizeMax: 5.2, grow: 1.5,
    c0: [1.3, 0.75, 0.3], c1: [1.0, 0.4, 0.1], alpha: 0.9, hold: 0,
  }),
  fire: look({
    additive: true, sprite: SPR_PUFF, variants: 3, lifeMin: 0.38, lifeMax: 0.72, sizeMin: 1.5, sizeMax: 2.3, grow: 2.0,
    c0: [1.25, 0.5, 0.1], c1: [0.55, 0.07, 0.01], alpha: 0.7, hold: 0.25, gravity: -0.25, drag: 3.2, spin: 1.5,
  }),
  smoke: look({
    sprite: SPR_PUFF, variants: 3, lifeMin: 1.6, lifeMax: 2.6, sizeMin: 1.7, sizeMax: 2.5, grow: 2.5,
    c0: [0.2, 0.085, 0.03], c1: [0.05, 0.047, 0.045], shade: 0.3, alpha: 0.8, fadeIn: 0.1, hold: 0.45,
    gravity: -0.16, drag: 2.4, spin: 0.7, flags: F_FLOOR,
  }),
  blastSpark: look({
    additive: true, sprite: SPR_DOT, lifeMin: 0.5, lifeMax: 1.2, sizeMin: 0.04, sizeMax: 0.075, grow: 0.6,
    c0: [1.7, 0.75, 0.16], c1: [1.1, 0.2, 0.02], hold: 0.5, gravity: 1, drag: 1.1, stretch: 0.045, flags: F_BOUNCE,
  }),
  ember: look({
    additive: true, sprite: SPR_DOT, lifeMin: 1.2, lifeMax: 2.4, sizeMin: 0.045, sizeMax: 0.08, grow: 0.6,
    c0: [1.6, 0.6, 0.1], c1: [1.0, 0.15, 0.02], hold: 0.5, gravity: -0.12, drag: 1.2,
  }),
  skirt: look({
    sprite: SPR_PUFF, variants: 3, lifeMin: 0.9, lifeMax: 1.5, sizeMin: 0.7, sizeMax: 1.1, grow: 2.6,
    c0: [0.23, 0.2, 0.16], c1: [0.13, 0.115, 0.1], shade: 0.25, alpha: 0.48, fadeIn: 0.1, hold: 0.3,
    drag: 3, spin: 1, flags: F_FLOOR,
  }),
  // A launcher shell's trail: sparks from its tracer that die quickly, and a thin smoke that lingers.
  shellSpark: look({
    additive: true, lifeMin: 0.26, lifeMax: 0.42, sizeMin: 0.22, sizeMax: 0.32, grow: 0.55,
    c0: [1.3, 0.62, 0.2], c1: [0.75, 0.16, 0.03], alpha: 0.85, hold: 0.35, drag: 3,
  }),
  shellSmoke: look({
    sprite: SPR_PUFF, variants: 3, lifeMin: 0.7, lifeMax: 1.1, sizeMin: 0.18, sizeMax: 0.26, grow: 3,
    c0: [0.46, 0.44, 0.41], c1: [0.28, 0.28, 0.28], shade: 0.2, alpha: 0.34, fadeIn: 0.1, hold: 0.25,
    gravity: -0.04, drag: 2, spin: 1,
  }),
  debris: look({
    sprite: SPR_CHUNK, variants: 2, lifeMin: 0.9, lifeMax: 1.7, sizeMin: 0.07, sizeMax: 0.18,
    c0: [0.05, 0.045, 0.04], shade: 0.4, hold: 0.8, gravity: 1, drag: 0.3, spin: 10, flags: F_BOUNCE,
  }),

  // Boss slam.
  slamDust: look({
    sprite: SPR_PUFF, variants: 3, lifeMin: 1.2, lifeMax: 2.1, sizeMin: 0.9, sizeMax: 1.5, grow: 2.5,
    c0: [0.27, 0.23, 0.18], c1: [0.14, 0.12, 0.1], shade: 0.25, alpha: 0.5, fadeIn: 0.08, hold: 0.3,
    drag: 2.6, spin: 0.9, flags: F_FLOOR,
  }),
  rock: look({
    sprite: SPR_CHUNK, variants: 2, lifeMin: 0.9, lifeMax: 1.6, sizeMin: 0.1, sizeMax: 0.26,
    c0: [0.1, 0.09, 0.08], shade: 0.4, hold: 0.8, gravity: 1, drag: 0.3, spin: 9, flags: F_BOUNCE,
  }),

  // Zombies digging out of the ground.
  clod: look({
    sprite: SPR_CHUNK, variants: 2, lifeMin: 0.6, lifeMax: 1.2, sizeMin: 0.06, sizeMax: 0.15,
    c0: [0.15, 0.095, 0.05], shade: 0.4, hold: 0.8, gravity: 1, drag: 0.4, spin: 10, flags: F_BOUNCE,
  }),
  dirtDust: look({
    sprite: SPR_PUFF, variants: 3, lifeMin: 0.8, lifeMax: 1.4, sizeMin: 0.35, sizeMax: 0.55, grow: 2.6,
    c0: [0.21, 0.155, 0.09], c1: [0.12, 0.1, 0.07], shade: 0.25, alpha: 0.42, fadeIn: 0.1, hold: 0.25,
    drag: 2.5, spin: 1, flags: F_FLOOR,
  }),

  // Pickups (tinted with the pickup's colour at spawn).
  sparkle: look({
    additive: true, sprite: SPR_STAR, lifeMin: 0.5, lifeMax: 0.95, sizeMin: 0.16, sizeMax: 0.3, grow: 0.3,
    c0: [1.0, 1.0, 1.0], c1: [0.8, 0.8, 0.8], hold: 0.4, gravity: -0.1, drag: 1.6, spin: 3,
  }),
  pickupGlow: look({
    additive: true, lifeMin: 0.28, lifeMax: 0.32, sizeMin: 1.2, sizeMax: 1.2, grow: 1.8,
    c0: [1.0, 1.0, 1.0], c1: [0.5, 0.5, 0.5], alpha: 0.5, hold: 0,
  }),
};

/** Sparkle colour per pickup kind (linear RGB, saturated: tone mapping washes bright colours out). */
const PICKUP_TINTS = {
  ammo: [1.0, 0.6, 0.1],
  health: [0.15, 1.0, 0.3],
  grenade: [1.0, 0.3, 0.05],
  double: [1.0, 0.1, 0.22],
  infinite: [0.15, 0.55, 1.0],
  crate: [1.0, 0.8, 0.35],
};
const DEFAULT_TINT = [1, 1, 1];

/**
 * A ground decal look. `life` (+ up to `lifeVar`), `grow`, `fadeIn` and `fadeOut` are seconds: the
 * decal spreads from its start size to its full size during `grow`, and its alpha ramps up over
 * `fadeIn` and down over the last `fadeOut` of its life. Additive decals glow (shock rings,
 * embers); `hiss` marks an acid puddle that keeps giving off vapour.
 */
function decalLook(o) {
  return {
    cell: DEC_SPLAT, variants: 1, color: [0, 0, 0], alpha: 1,
    life: 30, lifeVar: 0, grow: 0, fadeIn: 0, fadeOut: 1, additive: false, hiss: false,
    ...o,
  };
}

const DECALS = {
  bloodPool: decalLook({ variants: 2, color: [0.085, 0.0, 0.002], alpha: 0.88, life: 30, lifeVar: 8, grow: 1.4, fadeIn: 0.1, fadeOut: 10 }),
  bloodSpot: decalLook({ variants: 2, color: [0.085, 0.0, 0.002], alpha: 0.88, life: 20, lifeVar: 6, grow: 0.15, fadeIn: 0.1, fadeOut: 7 }),
  acidPool: decalLook({ variants: 2, color: [0.05, 0.17, 0.015], alpha: 0.82, life: 30, lifeVar: 8, grow: 1.4, fadeIn: 0.1, fadeOut: 12 }),
  acidSpot: decalLook({ variants: 2, color: [0.05, 0.17, 0.015], alpha: 0.82, life: 20, lifeVar: 6, grow: 0.15, fadeIn: 0.1, fadeOut: 8 }),
  acidPuddle: decalLook({ variants: 2, color: [0.2, 0.78, 0.06], alpha: 0.85, life: 5, grow: 0.3, fadeIn: 0.05, fadeOut: 2.2, hiss: true }),
  acidHalo: decalLook({ cell: DEC_SCORCH, color: [0.1, 0.55, 0.03], alpha: 0.5, life: 4.6, grow: 0.25, fadeIn: 0.05, fadeOut: 2.6, additive: true }),
  scorch: decalLook({ cell: DEC_SCORCH, color: [0.012, 0.01, 0.009], alpha: 0.9, life: 38, fadeOut: 10 }),
  embers: decalLook({ cell: DEC_SCORCH, color: [1.0, 0.3, 0.04], alpha: 0.6, life: 1.6, grow: 1.6, fadeOut: 1.3, additive: true }),
  blastRing: decalLook({ cell: DEC_RING, color: [1.0, 0.5, 0.16], alpha: 0.42, life: 0.4, grow: 0.4, fadeOut: 0.3, additive: true }),
  cracks: decalLook({ cell: DEC_CRACKS, color: [0.008, 0.007, 0.006], alpha: 0.85, life: 36, fadeIn: 0.05, fadeOut: 9 }),
  slamRing: decalLook({ cell: DEC_RING, color: [0.85, 0.78, 0.66], alpha: 0.55, life: 0.45, grow: 0.45, fadeOut: 0.32, additive: true }),
  // The journey's Mole (ground:crack): the ground it breaks, and the ring round it that is to be left. The
  // ring is there at once and stays until it closes (onGroundCrack gives each its seconds).
  breaking: decalLook({ cell: DEC_CRACKS, color: [0.008, 0.006, 0.005], alpha: 0.95, life: 9, grow: 0.7, fadeIn: 0.02, fadeOut: 4 }),
  warnRing: decalLook({ cell: DEC_RING, color: [1.0, 0.03, 0.025], alpha: 0.95, life: 1, grow: 0.1, fadeIn: 0.03, fadeOut: 0.12, additive: true }),
  warnClose: decalLook({ cell: DEC_RING, color: [1.0, 0.06, 0.04], alpha: 0.7, life: 1, grow: 1, fadeIn: 0.03, fadeOut: 0.1, additive: true }),
  warnGlow: decalLook({ cell: DEC_SCORCH, color: [0.75, 0.03, 0.02], alpha: 0.4, life: 1, grow: 0.1, fadeIn: 0.05, fadeOut: 0.12, additive: true }),
  soil: decalLook({ cell: DEC_SCORCH, color: [0.03, 0.02, 0.01], alpha: 0.8, life: 9, grow: 0.5, fadeIn: 0.15, fadeOut: 4 }),
  dustRing: decalLook({ cell: DEC_RING, color: [0.7, 0.65, 0.55], alpha: 0.5, life: 0.35, grow: 0.35, fadeOut: 0.25, additive: true }),
  pickupRing: decalLook({ cell: DEC_RING, color: [1, 1, 1], alpha: 0.6, life: 0.35, grow: 0.35, fadeOut: 0.25, additive: true }),
};

/**
 * World-space muzzle light per weapon: peak candela, reach in metres, seconds, and the share of
 * the peak that lingers as a glow. Only a gun that can fire faster than MUZZLE_REFLASH needs one.
 * Every weapon has its own (test/weapons.test.js); an unknown id falls back to the pistol's.
 */
export const MUZZLE_LIGHTS = {
  pistol: { intensity: 22, distance: 13, life: 0.06, glow: 0.3 },
  shotgun: { intensity: 44, distance: 17, life: 0.08, glow: 0 },
  rifle: { intensity: 28, distance: 14, life: 0.055, glow: 0.3 },
  smg: { intensity: 20, distance: 12, life: 0.045, glow: 0.35 },
  sniper: { intensity: 52, distance: 20, life: 0.09, glow: 0 },
  launcher: { intensity: 30, distance: 15, life: 0.1, glow: 0 },
};

// ---- shaders ----------------------------------------------------------------------------------
// Fog for unlit transparent sprites: normal-blended colours drift to the fog colour, additive
// ones simply fade. Runs after tone mapping/encoding, like three's own fog chunk.
const FOG_FRAGMENT = /* glsl */ `
  #ifdef USE_FOG
    #ifdef FOG_EXP2
      float fogFactor = 1.0 - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
    #else
      float fogFactor = smoothstep(fogNear, fogFar, vFogDepth);
    #endif
    #ifdef FX_ADDITIVE
      gl_FragColor.a *= 1.0 - fogFactor;
    #else
      gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, fogFactor);
    #endif
  #endif
`;

const PARTICLE_VERTEX = /* glsl */ `
  attribute vec4 aPosSize;    // world position, diameter in metres
  attribute vec4 aColor;
  attribute vec4 aAxis;       // xyz: world-space streak vector (zero = round sprite), w: roll
  attribute vec4 aSprite;     // x: atlas cell
  varying vec2 vUv;
  varying vec4 vColor;
  #include <fog_pars_vertex>
  void main() {
    vec4 mvPosition = viewMatrix * vec4(aPosSize.xyz, 1.0);
    float size = aPosSize.w;
    vec2 corner = position.xy;
    vec2 axis = (mat3(viewMatrix) * aAxis.xyz).xy;
    float len = length(axis);
    if (len > 0.0001) {
      vec2 dir = axis / len;
      mvPosition.xy += dir * (corner.x * (len + size)) + vec2(-dir.y, dir.x) * (corner.y * size);
    } else {
      float c = cos(aAxis.w);
      float s = sin(aAxis.w);
      mvPosition.xy += vec2(c * corner.x - s * corner.y, s * corner.x + c * corner.y) * size;
    }
    // Fade out right in front of the lens: no screen-filling quads, far less overdraw.
    float nearFade = smoothstep(0.1, 0.4 + size * 0.55, -mvPosition.z);
    vColor = vec4(aColor.rgb, aColor.a * nearFade);
    vec2 cell = vec2(mod(aSprite.x, ${ATLAS_COLS}.0), floor(aSprite.x / ${ATLAS_COLS}.0));
    vUv = (cell + uv) / vec2(${ATLAS_COLS}.0, ${ATLAS_ROWS}.0);
    gl_Position = vColor.a > 0.003 ? projectionMatrix * mvPosition : vec4(2.0, 2.0, 2.0, 1.0);
    #include <fog_vertex>
  }
`;

const PARTICLE_FRAGMENT = /* glsl */ `
  uniform sampler2D uMap;     // r: coverage, g: shading
  varying vec2 vUv;
  varying vec4 vColor;
  #include <fog_pars_fragment>
  void main() {
    vec4 tex = texture2D(uMap, vUv);
    gl_FragColor = vec4(vColor.rgb * tex.g, vColor.a * tex.r);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    ${FOG_FRAGMENT}
  }
`;

const DECAL_VERTEX = /* glsl */ `
  attribute vec4 aPosSize;    // world position, edge length in metres
  attribute vec4 aColor;
  attribute vec4 aRect;       // atlas rectangle: u, v, width, height
  attribute vec4 aParams;     // x: rotation about Y, y: additive amount 0..1
  varying vec2 vUv;
  varying vec4 vColor;
  varying float vAdditive;
  #include <fog_pars_vertex>
  void main() {
    float c = cos(aParams.x);
    float s = sin(aParams.x);
    vec2 p = vec2(c * position.x - s * position.y, s * position.x + c * position.y) * aPosSize.w;
    vec4 mvPosition = viewMatrix * vec4(aPosSize.x + p.x, aPosSize.y, aPosSize.z - p.y, 1.0);
    vUv = aRect.xy + uv * aRect.zw;
    vColor = aColor;
    vAdditive = aParams.y;
    gl_Position = aColor.a > 0.003 ? projectionMatrix * mvPosition : vec4(2.0, 2.0, 2.0, 1.0);
    #include <fog_vertex>
  }
`;

// Premultiplied output: alpha × (1 − additive) lets stains and glowing rings share one draw call.
const DECAL_FRAGMENT = /* glsl */ `
  uniform sampler2D uMap;     // r: coverage
  varying vec2 vUv;
  varying vec4 vColor;
  varying float vAdditive;
  #include <fog_pars_fragment>
  void main() {
    float a = texture2D(uMap, vUv).r * vColor.a;
    gl_FragColor = vec4(vColor.rgb, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #ifdef USE_FOG
      #ifdef FOG_EXP2
        float fogFactor = 1.0 - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
      #else
        float fogFactor = smoothstep(fogNear, fogFar, vFogDepth);
      #endif
      gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor * (1.0 - vAdditive), fogFactor);
    #endif
    gl_FragColor = vec4(gl_FragColor.rgb * a, a * (1.0 - vAdditive));
  }
`;

const TRACER_VERTEX = /* glsl */ `
  attribute vec4 aStart;      // tail of the visible streak (world), w: width multiplier
  attribute vec4 aEnd;        // head of the streak (world), w: alpha
  varying vec2 vUv;
  varying float vAlpha;
  #include <fog_pars_vertex>
  void main() {
    vec3 a = (viewMatrix * vec4(aStart.xyz, 1.0)).xyz;
    vec3 b = (viewMatrix * vec4(aEnd.xyz, 1.0)).xyz;
    vec4 mvPosition = vec4(mix(a, b, uv.x), 1.0);
    // Widen sideways, perpendicular to both the streak and the line of sight.
    vec3 side = cross(b - a, mvPosition.xyz);
    float sideLen = length(side);
    side = sideLen > 0.000001 ? side / sideLen : vec3(1.0, 0.0, 0.0);
    // Mostly constant on screen, a little thicker close to the gun.
    float halfWidth = aStart.w * (0.007 + 0.004 * length(mvPosition.xyz));
    mvPosition.xyz += side * (position.y * 2.0 * halfWidth);
    vUv = uv;
    vAlpha = aEnd.w;
    gl_Position = aEnd.w > 0.003 ? projectionMatrix * mvPosition : vec4(2.0, 2.0, 2.0, 1.0);
    #include <fog_vertex>
  }
`;

const TRACER_FRAGMENT = /* glsl */ `
  varying vec2 vUv;
  varying float vAlpha;
  #include <fog_pars_fragment>
  void main() {
    float across = 1.0 - abs(vUv.y * 2.0 - 1.0);
    float ends = smoothstep(0.0, 0.05, vUv.x) * smoothstep(1.0, 0.985, vUv.x);
    vec3 color = mix(vec3(1.0, 0.7, 0.3), vec3(1.0, 0.95, 0.78), across) * 1.5;
    gl_FragColor = vec4(color, vAlpha * ends * smoothstep(0.0, 0.7, across));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    ${FOG_FRAGMENT}
  }
`;

// ---- textures ---------------------------------------------------------------------------------
function makeCanvas(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const g = canvas.getContext('2d', { willReadFrequently: true });
  if (!g) return null;
  g.fillStyle = '#000';
  g.fillRect(0, 0, width, height);
  return g;
}

/** Mask textures hold data, not colours; v = 0 is the top row of the canvas. */
function finishMask(texture) {
  texture.flipY = false;
  texture.colorSpace = THREE.NoColorSpace;
  texture.needsUpdate = true;
  return texture;
}

/** Stand-in when 2D canvases are unavailable: sprites and decals degrade to plain quads. */
function whiteTexture() {
  return finishMask(new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1));
}

/**
 * Radial gradient from `alpha` at the centre to nothing at `radius`, in the css colour triplet
 * `rgb` (such as '255,0,0'). `stops` shapes the falloff: [position, fraction of alpha, …].
 */
function softBlob(g, x, y, radius, rgb, alpha, stops) {
  const grad = g.createRadialGradient(x, y, 0, x, y, radius);
  grad.addColorStop(0, `rgba(${rgb},${alpha})`);
  if (stops) {
    for (let i = 0; i < stops.length; i += 2) grad.addColorStop(stops[i], `rgba(${rgb},${alpha * stops[i + 1]})`);
  }
  grad.addColorStop(1, `rgba(${rgb},0)`);
  g.fillStyle = grad;
  g.fillRect(x - radius, y - radius, radius * 2, radius * 2);
}

/**
 * Particle sprites. Red = coverage, green = shading multiplier (lumps lit from one side for the
 * smoke puffs, a facet gradient for the shards, 1 elsewhere).
 */
function buildParticleAtlas() {
  const C = ATLAS_CELL;
  const g = makeCanvas(C * ATLAS_COLS, C * ATLAS_ROWS);
  if (!g) return whiteTexture();
  const rng = mulberry32(0x51ab07);
  const cx = (cell) => (cell % ATLAS_COLS) * C + C / 2;
  const cy = (cell) => Math.floor(cell / ATLAS_COLS) * C + C / 2;
  g.globalCompositeOperation = 'lighter';   // channels accumulate independently

  // Full shading for the flat sprites.
  g.fillStyle = 'rgb(0,255,0)';
  for (const cell of [SPR_GLOW, SPR_DOT, SPR_STAR]) g.fillRect(cx(cell) - C / 2, cy(cell) - C / 2, C, C);

  softBlob(g, cx(SPR_GLOW), cy(SPR_GLOW), C * 0.49, '255,0,0', 1, [0.12, 0.8, 0.28, 0.42, 0.5, 0.14, 0.75, 0.03]);

  for (let v = 0; v < 3; v++) {
    const x0 = cx(SPR_PUFF + v);
    const y0 = cy(SPR_PUFF + v);
    softBlob(g, x0, y0, C * 0.44, '255,0,0', 0.5, [0.5, 0.6]);   // body
    for (let i = 0; i < 16; i++) {                                // lumps
      const a = rng() * TAU;
      const d = (0.35 + 0.65 * Math.sqrt(rng())) * C * 0.28;
      softBlob(g, x0 + Math.cos(a) * d, y0 + Math.sin(a) * d, C * (0.13 + rng() * 0.08), '255,0,0', 0.14 + rng() * 0.16, [0.5, 0.55]);
    }
  }

  for (let v = 0; v < 2; v++) {
    const x0 = cx(SPR_CHUNK + v);
    const y0 = cy(SPR_CHUNK + v);
    const corners = 5 + v;
    g.beginPath();
    for (let i = 0; i < corners; i++) {
      const a = ((i + rng() * 0.7) / corners) * TAU;
      const r = C * (0.26 + rng() * 0.2);
      g.lineTo(x0 + Math.cos(a) * r, y0 + Math.sin(a) * r);
    }
    g.closePath();
    g.fillStyle = 'rgb(255,0,0)';
    g.fill();
    const facet = g.createLinearGradient(x0 - C * 0.4, y0 - C * 0.4, x0 + C * 0.4, y0 + C * 0.4);
    facet.addColorStop(0, 'rgb(0,255,0)');
    facet.addColorStop(0.5, 'rgb(0,170,0)');
    facet.addColorStop(1, 'rgb(0,80,0)');
    g.fillStyle = facet;
    g.fill();
  }

  softBlob(g, cx(SPR_DOT), cy(SPR_DOT), C * 0.46, '255,0,0', 1, [0.72, 1]);

  const sx = cx(SPR_STAR);
  const sy = cy(SPR_STAR);
  g.fillStyle = 'rgb(255,0,0)';
  for (let arm = 0; arm < 2; arm++) {
    const lx = arm === 0 ? C * 0.47 : C * 0.045;
    const ly = arm === 0 ? C * 0.045 : C * 0.47;
    g.beginPath();
    g.moveTo(sx - lx, sy);
    g.lineTo(sx, sy - ly);
    g.lineTo(sx + lx, sy);
    g.lineTo(sx, sy + ly);
    g.closePath();
    g.fill();
  }
  softBlob(g, sx, sy, C * 0.26, '255,0,0', 0.9);

  // Smoke puffs: shape the summed blobs into a soft, lumpy cloud and light the lumps from above.
  const image = g.getImageData(SPR_PUFF * C, 0, 3 * C, C);
  const px = image.data;
  const w = image.width;
  const density = new Float32Array(w * C);
  for (let i = 0; i < density.length; i++) density[i] = px[i * 4] / 255;
  for (let y = 0; y < C; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const d = clamp((density[i] - 0.05) / 0.85, 0, 1);
      const above = density[Math.max(0, y - 7) * w + x];
      const below = density[Math.min(C - 1, y + 7) * w + x];
      px[i * 4] = Math.round(d * d * (3 - 2 * d) * 255);
      px[i * 4 + 1] = Math.round(clamp(0.8 + (below - above) * 0.9, 0.55, 1) * 255);
    }
  }
  g.putImageData(image, SPR_PUFF * C, 0);

  return finishMask(new THREE.CanvasTexture(g.canvas));
}

/** Blood/acid splat: a ragged pool, spikes and satellite droplets. */
function drawSplat(g, rng, x0, y0, radius) {
  g.fillStyle = '#fff';
  g.beginPath();
  for (let i = 0; i < 11; i++) {
    const a = rng() * TAU;
    const d = rng() * radius * 0.26;
    const r = radius * (0.14 + rng() * 0.2);
    g.moveTo(x0 + Math.cos(a) * d + r, y0 + Math.sin(a) * d);
    g.arc(x0 + Math.cos(a) * d, y0 + Math.sin(a) * d, r, 0, TAU);
  }
  g.fill();
  for (let i = 0; i < 9; i++) {
    const a = rng() * TAU;
    const reach = radius * (0.5 + rng() * 0.42);
    const base = radius * (0.05 + rng() * 0.05);
    g.beginPath();
    g.moveTo(x0 + Math.cos(a + 1.57) * base, y0 + Math.sin(a + 1.57) * base);
    g.lineTo(x0 + Math.cos(a) * reach, y0 + Math.sin(a) * reach);
    g.lineTo(x0 + Math.cos(a - 1.57) * base, y0 + Math.sin(a - 1.57) * base);
    g.fill();
    g.beginPath();
    g.arc(x0 + Math.cos(a) * reach, y0 + Math.sin(a) * reach, radius * (0.02 + rng() * 0.035), 0, TAU);
    g.fill();
  }
  for (let i = 0; i < 16; i++) {
    const a = rng() * TAU;
    const d = radius * (0.45 + rng() * 0.5);
    g.beginPath();
    g.arc(x0 + Math.cos(a) * d, y0 + Math.sin(a) * d, radius * (0.012 + rng() * 0.04), 0, TAU);
    g.fill();
  }
}

/** Soot stain: a soft core with an irregular rim and radial blast streaks. */
function drawScorch(g, rng, x0, y0, radius) {
  g.globalCompositeOperation = 'lighter';
  softBlob(g, x0, y0, radius * 0.72, '255,255,255', 1, [0.55, 0.75]);
  for (let i = 0; i < 34; i++) {
    const a = rng() * TAU;
    const d = radius * (0.25 + rng() * 0.45);
    softBlob(g, x0 + Math.cos(a) * d, y0 + Math.sin(a) * d, radius * (0.1 + rng() * 0.2), '255,255,255', 0.3 + rng() * 0.3);
  }
  g.lineCap = 'round';
  for (let i = 0; i < 26; i++) {
    const a = rng() * TAU;
    const r0 = radius * (0.2 + rng() * 0.3);
    const r1 = radius * (0.6 + rng() * 0.36);
    g.strokeStyle = `rgba(255,255,255,${0.12 + rng() * 0.2})`;
    g.lineWidth = radius * (0.015 + rng() * 0.035);
    g.beginPath();
    g.moveTo(x0 + Math.cos(a) * r0, y0 + Math.sin(a) * r0);
    g.lineTo(x0 + Math.cos(a) * r1, y0 + Math.sin(a) * r1);
    g.stroke();
  }
  g.globalCompositeOperation = 'source-over';
}

/** One fracture wandering outwards from (x, y); thins as it goes and may fork. */
function drawCrack(g, rng, x, y, angle, length, width, depth) {
  const steps = Math.max(2, Math.round(length / 20));
  let heading = angle;
  for (let i = 0; i < steps; i++) {
    const t = i / steps;
    heading = angle + (rng() - 0.5) * 0.9;
    const nx = x + Math.cos(heading) * (length / steps);
    const ny = y + Math.sin(heading) * (length / steps);
    g.lineWidth = Math.max(1, width * (1 - t * 0.8));
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(nx, ny);
    g.stroke();
    x = nx;
    y = ny;
    if (depth < 2 && i > 0 && rng() < 0.3) {
      drawCrack(g, rng, x, y, heading + (rng() < 0.5 ? -1 : 1) * (0.5 + rng() * 0.5), length * (1 - t) * 0.55, width * 0.55, depth + 1);
    }
  }
}

/** Impact crater: crushed centre, radial fractures, broken concentric rings. */
function drawCracks(g, rng, x0, y0, radius) {
  g.globalCompositeOperation = 'lighter';
  softBlob(g, x0, y0, radius * 0.3, '255,255,255', 0.75, [0.5, 0.6]);
  g.globalCompositeOperation = 'source-over';
  g.strokeStyle = '#fff';
  g.lineCap = 'round';
  const spokes = 11;
  for (let i = 0; i < spokes; i++) {
    const a = ((i + rng() * 0.6) / spokes) * TAU;
    const r = radius * (0.03 + rng() * 0.05);
    drawCrack(g, rng, x0 + Math.cos(a) * r, y0 + Math.sin(a) * r, a, radius * (0.6 + rng() * 0.34), 5, 0);
  }
  for (let ring = 0; ring < 3; ring++) {
    const r = radius * (0.2 + ring * 0.2);
    for (let i = 0; i < 7; i++) {
      const a = rng() * TAU;
      g.lineWidth = 1 + rng() * 1.5;
      g.beginPath();
      g.arc(x0 + (rng() - 0.5) * 10, y0 + (rng() - 0.5) * 10, r * (0.92 + rng() * 0.16), a, a + 0.25 + rng() * 0.5);
      g.stroke();
    }
  }
}

/** Shock ring: a band near the edge of the cell with a crisp front and a soft wake. */
function drawRing(g, x0, y0, radius) {
  const grad = g.createRadialGradient(x0, y0, 0, x0, y0, radius);
  grad.addColorStop(0, 'rgba(255,255,255,0)');
  grad.addColorStop(0.6, 'rgba(255,255,255,0)');
  grad.addColorStop(0.8, 'rgba(255,255,255,0.12)');
  grad.addColorStop(0.92, 'rgba(255,255,255,1)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(x0 - radius, y0 - radius, radius * 2, radius * 2);
}

function buildDecalAtlas(renderer) {
  const g = makeCanvas(1024, 512);
  if (!g) return whiteTexture();
  const rng = mulberry32(0xdeca15);
  const cells = [
    [drawCracks, 0, 0, 512],
    [drawSplat, 512, 0, 256],
    [drawSplat, 768, 0, 256],
    [drawScorch, 512, 256, 256],
    [drawRing, 768, 256, 256],
  ];
  for (const [draw, x, y, size] of cells) {
    g.save();
    g.beginPath();
    g.rect(x, y, size, size);
    g.clip();
    if (draw === drawRing) draw(g, x + size / 2, y + size / 2, size * 0.49);
    else draw(g, rng, x + size / 2, y + size / 2, size * 0.48);
    g.restore();
  }
  const texture = finishMask(new THREE.CanvasTexture(g.canvas));
  texture.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
  return texture;
}

// ---- GPU plumbing -----------------------------------------------------------------------------
/** A unit quad drawn up to `capacity` times with one per-instance vec4 for each attribute name. */
function createInstancedQuads(capacity, attributeNames) {
  const stride = attributeNames.length * 4;
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
  const data = new Float32Array(capacity * stride);
  const buffer = new THREE.InstancedInterleavedBuffer(data, stride, 1);
  buffer.setUsage(THREE.DynamicDrawUsage);
  for (let i = 0; i < attributeNames.length; i++) {
    geometry.setAttribute(attributeNames[i], new THREE.InterleavedBufferAttribute(buffer, 4, i * 4));
  }
  geometry.instanceCount = 0;
  // One reusable range object: three empties `updateRanges` after each upload, we re-queue it.
  const range = { start: 0, count: 0 };

  /** Draw the first `count` instances and upload their data. */
  function commit(count) {
    geometry.instanceCount = count;
    if (count === 0) return;
    if (buffer.updateRanges.length === 0) {
      range.count = count * stride;
      buffer.updateRanges.push(range);
    } else {
      range.count = Math.max(range.count, count * stride);   // previous frame was never drawn
    }
    buffer.needsUpdate = true;
  }

  return { geometry, data, commit };
}

function createEffectMaterial(vertexShader, fragmentShader, map, options) {
  const uniforms = {
    fogColor: { value: new THREE.Color() },
    fogNear: { value: 1 },
    fogFar: { value: 1000 },
    fogDensity: { value: 0 },
  };
  if (map) uniforms.uMap = { value: map };
  return new THREE.ShaderMaterial({
    uniforms, vertexShader, fragmentShader,
    transparent: true, depthWrite: false, fog: true,
    ...options,
  });
}

function createEffectMesh(geometry, material, renderOrder) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;       // instances are anywhere in the arena
  mesh.matrixAutoUpdate = false;    // instance data is in world space
  mesh.renderOrder = renderOrder;
  mesh.visible = false;
  return mesh;
}

// ---- particles --------------------------------------------------------------------------------
function createParticleGroup(capacity, additive, map, renderOrder) {
  const quads = createInstancedQuads(capacity, ['aPosSize', 'aColor', 'aAxis', 'aSprite']);
  const material = createEffectMaterial(PARTICLE_VERTEX, PARTICLE_FRAGMENT, map, {
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    defines: additive ? { FX_ADDITIVE: 1 } : {},
  });
  const mesh = createEffectMesh(quads.geometry, material, renderOrder);
  const sim = new Float32Array(capacity * P_STRIDE);
  const out = quads.data;

  let limit = capacity;   // slots in use at the current quality
  let cursor = 0;         // next slot to try
  let high = 0;           // one past the highest slot that may be alive
  let live = 0;

  function allocate() {
    let i = cursor < limit ? cursor : 0;
    for (let probe = 0; probe < ALLOC_PROBES && sim[i * P_STRIDE + P_LIFE] > 0; probe++) {
      i = i + 1 < limit ? i + 1 : 0;
    }
    cursor = i + 1;
    if (i >= high) high = i + 1;
    return i * P_STRIDE;
  }

  /**
   * @param {object} kind      a LOOKS entry
   * @param {number} sizeMul   scales the look's size
   * @param {number} delay     seconds before the particle appears
   * @param {number[]|null} tint  optional colour multiplier
   * @param {() => number} rand   where the random variation comes from (see createEffects: trailRandom)
   */
  function spawn(kind, x, y, z, vx, vy, vz, sizeMul, delay, tint, rand = Math.random) {
    const o = allocate();
    const size = (kind.sizeMin + (kind.sizeMax - kind.sizeMin) * rand()) * sizeMul;
    const shade = 1 - kind.shade * rand();
    const tr = tint ? tint[0] * shade : shade;
    const tg = tint ? tint[1] * shade : shade;
    const tb = tint ? tint[2] * shade : shade;
    const c0 = kind.c0;
    const c1 = kind.c1 || c0;
    sim[o + P_X] = x; sim[o + P_Y] = y; sim[o + P_Z] = z;
    sim[o + P_VX] = vx; sim[o + P_VY] = vy; sim[o + P_VZ] = vz;
    sim[o + P_AGE] = -delay;
    sim[o + P_LIFE] = kind.lifeMin + (kind.lifeMax - kind.lifeMin) * rand();
    sim[o + P_SIZE0] = size;
    sim[o + P_SIZE1] = size * kind.grow;
    sim[o + P_R0] = c0[0] * tr; sim[o + P_G0] = c0[1] * tg; sim[o + P_B0] = c0[2] * tb;
    sim[o + P_R1] = c1[0] * tr; sim[o + P_G1] = c1[1] * tg; sim[o + P_B1] = c1[2] * tb;
    sim[o + P_ALPHA] = kind.alpha;
    sim[o + P_FADE_IN] = kind.fadeIn;
    sim[o + P_HOLD] = kind.hold;
    sim[o + P_GRAVITY] = kind.gravity;
    sim[o + P_DRAG] = kind.drag;
    sim[o + P_ROT] = kind.stretch > 0 ? 0 : rand() * TAU;
    sim[o + P_SPIN] = (rand() * 2 - 1) * kind.spin;
    sim[o + P_STRETCH] = kind.stretch;
    sim[o + P_SPRITE] = kind.sprite + (kind.variants > 1 ? Math.floor(rand() * kind.variants) : 0);
    sim[o + P_FLAGS] = kind.flags;
  }

  function update(dt) {
    let top = -1;
    live = 0;
    for (let i = 0, o = 0, w = 0; i < high; i++, o += P_STRIDE, w += R_STRIDE) {
      const life = sim[o + P_LIFE];
      if (life <= 0) continue;

      // Birth: hidden while the start delay runs, then a first step of at most FIRST_STEP.
      let age = sim[o + P_AGE];
      let step = dt;
      if (age <= 0) {
        const born = age + dt;
        if (born < 0) {
          sim[o + P_AGE] = born;
          out[w + 3] = 0;
          out[w + 7] = 0;
          top = i;
          live++;
          continue;
        }
        step = born < FIRST_STEP ? born : FIRST_STEP;
        age = 0;
      }
      age += step;
      if (age >= life) {
        sim[o + P_LIFE] = 0;
        out[w + 3] = 0;
        out[w + 7] = 0;
        continue;
      }
      sim[o + P_AGE] = age;

      // From here on only the stored single-precision state is read, so a zero step reproduces
      // the previous frame bit for bit.
      const t = sim[o + P_AGE] / life;
      const grown = 1 - (1 - t) * (1 - t);   // ease-out: size and colour change fastest early on
      const size = sim[o + P_SIZE0] + (sim[o + P_SIZE1] - sim[o + P_SIZE0]) * grown;

      if (step > 0) {
        const flags = sim[o + P_FLAGS];
        const damp = 1 / (1 + sim[o + P_DRAG] * step);
        let vx = sim[o + P_VX] * damp;
        let vy = (sim[o + P_VY] - GRAVITY * sim[o + P_GRAVITY] * step) * damp;
        let vz = sim[o + P_VZ] * damp;
        const px = sim[o + P_X] + vx * step;
        let py = sim[o + P_Y] + vy * step;
        const pz = sim[o + P_Z] + vz * step;
        if (flags !== 0) {
          if ((flags & F_FLOOR) !== 0) {
            if (py < size * 0.3) py = size * 0.3;
          } else if (py < GROUND_Y && vy < 0) {
            if ((flags & F_SPLAT) !== 0) {
              sim[o + P_LIFE] = 0;
              out[w + 3] = 0;
              out[w + 7] = 0;
              continue;
            }
            // F_BOUNCE: lose most of the energy; below a crawl, stay put.
            py = GROUND_Y;
            vy = vy < -1.2 ? -vy * 0.38 : 0;
            vx *= 0.55; vz *= 0.55;
            sim[o + P_SPIN] *= 0.5;
          }
        }
        sim[o + P_X] = px; sim[o + P_Y] = py; sim[o + P_Z] = pz;
        sim[o + P_VX] = vx; sim[o + P_VY] = vy; sim[o + P_VZ] = vz;
        sim[o + P_ROT] += sim[o + P_SPIN] * step;
      }

      let alpha = sim[o + P_ALPHA];
      const fadeIn = sim[o + P_FADE_IN];
      const hold = sim[o + P_HOLD];
      if (t < fadeIn) alpha *= t / fadeIn;
      if (t > hold) {
        const f = (1 - t) / (1 - hold);
        alpha *= f * f * (3 - 2 * f);
      }
      const stretch = sim[o + P_STRETCH];

      out[w] = sim[o + P_X]; out[w + 1] = sim[o + P_Y]; out[w + 2] = sim[o + P_Z]; out[w + 3] = size;
      out[w + 4] = sim[o + P_R0] + (sim[o + P_R1] - sim[o + P_R0]) * grown;
      out[w + 5] = sim[o + P_G0] + (sim[o + P_G1] - sim[o + P_G0]) * grown;
      out[w + 6] = sim[o + P_B0] + (sim[o + P_B1] - sim[o + P_B0]) * grown;
      out[w + 7] = alpha;
      out[w + 8] = sim[o + P_VX] * stretch; out[w + 9] = sim[o + P_VY] * stretch; out[w + 10] = sim[o + P_VZ] * stretch;
      out[w + 11] = sim[o + P_ROT];
      out[w + 12] = sim[o + P_SPRITE];
      top = i;
      live++;
    }
    high = top + 1;
    if (high === 0) cursor = 0;   // idle: start filling from the front again
    mesh.visible = high > 0;
    quads.commit(high);
  }

  function clear() {
    for (let o = P_LIFE, end = high * P_STRIDE; o < end; o += P_STRIDE) sim[o] = 0;
    out.fill(0, 0, high * R_STRIDE);
    cursor = 0;
    high = 0;
    live = 0;
    mesh.visible = false;
    quads.commit(0);
  }

  /** Slots beyond a lowered limit simply live out their time; new ones stay below it. */
  function setLimit(count) {
    limit = clamp(Math.floor(count), 32, capacity);
  }

  return {
    mesh, spawn, update, clear, setLimit,
    get live() { return live; },
    get limit() { return limit; },
  };
}

// ---- tracers ----------------------------------------------------------------------------------
function createTracerPool(capacity, renderOrder) {
  const quads = createInstancedQuads(capacity, ['aStart', 'aEnd']);
  const material = createEffectMaterial(TRACER_VERTEX, TRACER_FRAGMENT, null, {
    blending: THREE.AdditiveBlending, side: THREE.DoubleSide, defines: { FX_ADDITIVE: 1 },
  });
  const mesh = createEffectMesh(quads.geometry, material, renderOrder);
  const sim = new Float32Array(capacity * T_STRIDE);
  const out = quads.data;
  let cursor = 0;
  let live = 0;

  /**
   * A streak along the line from (x0, y0, z0) to (x1, y1, z1). With `from` and `to` (shares of the
   * line, 0 at its start) it is one piece of a line drawn in pieces of different widths: the piece
   * keeps the line's own timing, so the tail of the whole line races through it and past it.
   */
  function spawn(x0, y0, z0, x1, y1, z1, width, life, from = 0, to = 1) {
    const o = cursor * T_STRIDE;
    cursor = cursor + 1 < capacity ? cursor + 1 : 0;   // ring: the oldest streak is replaced
    sim[o + T_X0] = x0; sim[o + T_Y0] = y0; sim[o + T_Z0] = z0;
    sim[o + T_X1] = x1; sim[o + T_Y1] = y1; sim[o + T_Z1] = z1;
    sim[o + T_AGE] = 0;
    sim[o + T_LIFE] = life;
    sim[o + T_WIDTH] = width;
    sim[o + T_FROM] = from;
    sim[o + T_TO] = to;
  }

  function update(dt) {
    let top = -1;
    live = 0;
    for (let i = 0, o = 0, w = 0; i < capacity; i++, o += T_STRIDE, w += TR_STRIDE) {
      const life = sim[o + T_LIFE];
      if (life <= 0) continue;
      let age = sim[o + T_AGE];
      age += age > 0 || dt < FIRST_STEP ? dt : FIRST_STEP;
      if (age >= life) {
        sim[o + T_LIFE] = 0;
        out[w + 7] = 0;
        continue;
      }
      sim[o + T_AGE] = age;
      // The whole line shows at once, then its tail races after the bullet while it fades.
      const t = sim[o + T_AGE] / life;
      let tail = t * t * 0.9;
      // A piece of a line: it begins where the line's tail is, or at its own start if the tail has
      // not come that far; once the tail is past its end there is nothing of it left to draw.
      const from = sim[o + T_FROM];
      const to = sim[o + T_TO];
      if (tail < from) tail = from;
      top = i;
      live++;
      if (tail >= to) {
        out[w + 7] = 0;
        continue;
      }
      out[w] = sim[o + T_X0] + (sim[o + T_X1] - sim[o + T_X0]) * tail;
      out[w + 1] = sim[o + T_Y0] + (sim[o + T_Y1] - sim[o + T_Y0]) * tail;
      out[w + 2] = sim[o + T_Z0] + (sim[o + T_Z1] - sim[o + T_Z0]) * tail;
      out[w + 3] = sim[o + T_WIDTH];
      if (to >= 1) {
        out[w + 4] = sim[o + T_X1]; out[w + 5] = sim[o + T_Y1]; out[w + 6] = sim[o + T_Z1];
      } else {
        out[w + 4] = sim[o + T_X0] + (sim[o + T_X1] - sim[o + T_X0]) * to;
        out[w + 5] = sim[o + T_Y0] + (sim[o + T_Y1] - sim[o + T_Y0]) * to;
        out[w + 6] = sim[o + T_Z0] + (sim[o + T_Z1] - sim[o + T_Z0]) * to;
      }
      out[w + 7] = 1 - t * t;
    }
    mesh.visible = top >= 0;
    quads.commit(top + 1);
  }

  function clear() {
    sim.fill(0);
    out.fill(0);
    cursor = 0;
    live = 0;
    mesh.visible = false;
    quads.commit(0);
  }

  return { mesh, spawn, update, clear, get live() { return live; } };
}

// ---- ground decals ----------------------------------------------------------------------------
function createDecalPool(capacity, map, renderOrder) {
  const quads = createInstancedQuads(capacity, ['aPosSize', 'aColor', 'aRect', 'aParams']);
  const material = createEffectMaterial(DECAL_VERTEX, DECAL_FRAGMENT, map, {
    blending: THREE.NormalBlending, premultipliedAlpha: true,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  const mesh = createEffectMesh(quads.geometry, material, renderOrder);
  const sim = new Float32Array(capacity * D_STRIDE);
  const out = quads.data;
  let limit = capacity;
  let sequence = 0;
  let live = 0;

  /**
   * Lay a decal (a DECALS entry) centred on (x, z), spreading from size0 to size1 metres across.
   * A free slot is used if there is one, otherwise the oldest decal makes room.
   * @param {number[]|null} tint  optional colour multiplier
   * @param {() => number} [random]  where its numbers come from, when not from the page's stream
   * @param {number} [seconds]  how long it lies, when not as long as its entry says
   */
  function spawn(kind, x, z, size0, size1, tint, random = Math.random, seconds = 0) {
    let slot = 0;
    let oldest = Infinity;
    for (let i = 0, o = 0; i < limit; i++, o += D_STRIDE) {
      if (sim[o + D_LIFE] <= 0) { slot = i; break; }
      if (sim[o + D_SEQ] < oldest) { oldest = sim[o + D_SEQ]; slot = i; }
    }
    const o = slot * D_STRIDE;
    const c = kind.color;
    sim[o + D_X] = x;
    sim[o + D_Y] = GROUND_Y + (kind.additive ? 0.01 : 0);
    sim[o + D_Z] = z;
    sim[o + D_SIZE0] = size0; sim[o + D_SIZE1] = size1; sim[o + D_GROW] = kind.grow;
    sim[o + D_R] = tint ? c[0] * tint[0] : c[0];
    sim[o + D_G] = tint ? c[1] * tint[1] : c[1];
    sim[o + D_B] = tint ? c[2] * tint[2] : c[2];
    sim[o + D_ALPHA] = kind.alpha;
    sim[o + D_AGE] = 0;
    sim[o + D_LIFE] = (seconds > 0 ? seconds : kind.life) + kind.lifeVar * random();
    sim[o + D_FADE_IN] = kind.fadeIn; sim[o + D_FADE_OUT] = kind.fadeOut;
    sim[o + D_HISS] = kind.hiss ? 0.05 : 0;
    sim[o + D_SEQ] = sequence++;
    // Constant per decal: atlas rectangle, rotation, blend mode. The quad stays collapsed until
    // the next update() sizes it, so a replaced decal never shows with the new one's picture.
    const w = slot * R_STRIDE;
    out[w + 3] = 0;
    out[w + 7] = 0;
    const rect =(kind.cell + (kind.variants > 1 ? Math.floor(random() * kind.variants) : 0)) * 4;
    out[w + 8] = DECAL_RECTS[rect]; out[w + 9] = DECAL_RECTS[rect + 1];
    out[w + 10] = DECAL_RECTS[rect + 2]; out[w + 11] = DECAL_RECTS[rect + 3];
    out[w + 12] = random() * TAU;
    out[w + 13] = kind.additive ? 1 : 0;
  }

  /**
   * @param {number} dt
   * @param {(x:number, z:number, radius:number) => void} onHiss  called now and then for each acid puddle
   */
  function update(dt, onHiss) {
    let top = -1;
    live = 0;
    for (let i = 0, o = 0, w = 0; i < capacity; i++, o += D_STRIDE, w += R_STRIDE) {
      const life = sim[o + D_LIFE];
      if (life <= 0) continue;
      sim[o + D_AGE] += dt;
      const age = sim[o + D_AGE];
      if (age >= life) {
        sim[o + D_LIFE] = 0;
        out[w + 3] = 0;
        out[w + 7] = 0;
        continue;
      }
      const grow = sim[o + D_GROW];
      const k = grow > 0 && age < grow ? 1 - age / grow : 0;
      const size = sim[o + D_SIZE1] + (sim[o + D_SIZE0] - sim[o + D_SIZE1]) * k * k;
      let alpha = sim[o + D_ALPHA];
      if (age < sim[o + D_FADE_IN]) alpha *= age / sim[o + D_FADE_IN];
      if (life - age < sim[o + D_FADE_OUT]) alpha *= (life - age) / sim[o + D_FADE_OUT];
      out[w] = sim[o + D_X]; out[w + 1] = sim[o + D_Y]; out[w + 2] = sim[o + D_Z]; out[w + 3] = size;
      out[w + 4] = sim[o + D_R]; out[w + 5] = sim[o + D_G]; out[w + 6] = sim[o + D_B]; out[w + 7] = alpha;
      top = i;
      live++;

      // Acid puddles fizz while they last: D_HISS counts down to the next wisp.
      if (sim[o + D_HISS] > 0 && dt > 0) {
        const left = sim[o + D_HISS] - dt;
        if (left > 0) {
          sim[o + D_HISS] = left;
        } else {
          sim[o + D_HISS] = 0.07 + Math.random() * 0.12;
          if (life - age > 0.6) onHiss(sim[o + D_X], sim[o + D_Z], size * 0.36);
        }
      }
    }
    mesh.visible = top >= 0;
    quads.commit(top + 1);
  }

  function clear() {
    sim.fill(0);
    out.fill(0);
    live = 0;
    mesh.visible = false;
    quads.commit(0);
  }

  function setLimit(count) {
    limit = clamp(Math.floor(count), 16, capacity);
  }

  return { mesh, spawn, update, clear, setLimit, get live() { return live; } };
}

// ---- flash lights -----------------------------------------------------------------------------
/** Slot 0 belongs to the muzzle flash; the rest are shared by explosions. */
function createLightPool(scene, count) {
  const slots = [];
  for (let i = 0; i < count; i++) {
    const light = new THREE.PointLight(0xffffff, 0, 10, 2);
    light.castShadow = false;
    scene.add(light);
    // glow (muzzle slot only): level the light rests at once its flash has decayed. It is kept up
    // for `hold` seconds, then lowered by `fade` per second.
    slots.push({ light, peak: 0, age: 0, life: 0, fresh: false, glow: 0, hold: 0, fade: 0 });
  }

  function start(slot, x, y, z, r, g, b, intensity, distance, life) {
    slot.light.position.set(x, y, z);
    slot.light.color.setRGB(r, g, b);
    slot.light.distance = distance;
    slot.light.intensity = intensity;
    slot.peak = intensity;
    slot.age = 0;
    slot.life = life;
    slot.fresh = true;
  }

  // The shot the muzzle slot was last asked to show. It takes effect in update(): only there is
  // the time since the last flash known up to the frame about to be drawn, which keeps the
  // spacing of the flashes exact however uneven the frames are.
  const shot = { fired: false, x: 0, y: 0, z: 0, r: 0, g: 0, b: 0, intensity: 0, distance: 0, life: 0, glow: 0 };
  let muzzleWait = 0;   // seconds until the muzzle slot may flash again

  function flashMuzzle(x, y, z, r, g, b, intensity, distance, life, glow) {
    shot.fired = true;
    shot.x = x; shot.y = y; shot.z = z;
    shot.r = r; shot.g = g; shot.b = b;
    shot.intensity = intensity; shot.distance = distance; shot.life = life; shot.glow = glow;
  }

  /**
   * The shot flashes unless the last flash is too recent: then the light only follows the gun
   * and its glow is kept from fading, so nothing on screen gets brighter.
   */
  function showShot() {
    const slot = slots[0];
    shot.fired = false;
    if (muzzleWait > 0) {
      slot.light.position.set(shot.x, shot.y, shot.z);
      slot.hold = MUZZLE_GLOW_HOLD;
      return;
    }
    start(slot, shot.x, shot.y, shot.z, shot.r, shot.g, shot.b, shot.intensity, shot.distance, shot.life);
    slot.glow = shot.glow;
    slot.hold = MUZZLE_GLOW_HOLD;
    slot.fade = shot.glow / MUZZLE_GLOW_FADE;
    muzzleWait = MUZZLE_REFLASH;
  }

  /** Uses an idle shared light, or takes over the dimmest one. */
  function flash(x, y, z, r, g, b, intensity, distance, life) {
    let best = slots[slots.length > 1 ? 1 : 0];
    for (let i = 2; i < slots.length; i++) {
      if (slots[i].light.intensity < best.light.intensity) best = slots[i];
    }
    start(best, x, y, z, r, g, b, intensity, distance, life);
  }

  function update(dt) {
    if (muzzleWait > 0) muzzleWait -= dt;
    if (shot.fired) showShot();
    for (let i = 0; i < slots.length; i++) {
      const s = slots[i];
      if (s.life <= 0 && s.glow <= 0) continue;
      if (s.fresh) {
        s.fresh = false;   // the first rendered frame shows the full peak
        continue;
      }
      let level = 0;
      if (s.life > 0) {
        s.age += dt;
        if (s.age >= s.life) {
          s.life = 0;
        } else {
          const k = 1 - s.age / s.life;
          level = s.peak * k * k;
        }
      }
      if (s.glow > 0) {
        if (s.hold > 0) s.hold -= dt;
        else s.glow = Math.max(0, s.glow - s.fade * dt);
        if (s.glow > level) level = s.glow;
      }
      s.light.intensity = level;
    }
  }

  function clear() {
    shot.fired = false;
    muzzleWait = 0;
    for (let i = 0; i < slots.length; i++) {
      slots[i].life = 0;
      slots[i].glow = 0;
      slots[i].light.intensity = 0;
    }
  }

  function countActive() {
    let n = 0;
    for (let i = 0; i < slots.length; i++) if (slots[i].life > 0 || slots[i].glow > 0) n++;
    return n;
  }

  return { flashMuzzle, flash, update, clear, countActive, count };
}

// ---- the system -------------------------------------------------------------------------------
/**
 * The part of the line from a to b that lies within `part` metres of the point c, when the line
 * passes within `near` metres of c (near <= part): out[0] and out[1] are where it begins and ends,
 * as shares of the line (0 at a, 1 at b). Returns false, and leaves `out`, when it does not pass
 * that near.
 * @param {number[]} out  two numbers
 */
export function nearPart(ax, ay, az, bx, by, bz, cx, cy, cz, near, part, out) {
  const dx = bx - ax;
  const dy = by - ay;
  const dz = bz - az;
  const ox = ax - cx;
  const oy = ay - cy;
  const oz = az - cz;
  const A = dx * dx + dy * dy + dz * dz;
  if (!(A > 1e-12)) return false;
  const B = ox * dx + oy * dy + oz * dz;           // half of the usual b
  const o2 = ox * ox + oy * oy + oz * oz;
  // The nearest point of the piece between a and b.
  const t = Math.min(1, Math.max(0, -B / A));
  const nearest2 = o2 + 2 * B * t + A * t * t;
  if (!(nearest2 < near * near)) return false;
  const disc = B * B - A * (o2 - part * part);
  if (!(disc > 0)) return false;
  const root = Math.sqrt(disc);
  out[0] = Math.min(1, Math.max(0, (-B - root) / A));
  out[1] = Math.min(1, Math.max(0, (-B + root) / A));
  return out[1] > out[0];
}

export function createEffects(ctx) {
  const scene = ctx.scene;
  const camera = ctx.camera;
  const events = ctx.events;

  const particleMap = buildParticleAtlas();
  const decals = createDecalPool(MAX_DECALS, buildDecalAtlas(ctx.renderer), 10);
  const matte = createParticleGroup(MAX_ALPHA, false, particleMap, 11);       // smoke, dust, blood, debris
  const shine = createParticleGroup(MAX_ADDITIVE, true, particleMap, 12);     // fire, sparks, glow
  const tracers = createTracerPool(MAX_TRACERS, 13);
  scene.add(decals.mesh, matte.mesh, shine.mesh, tracers.mesh);

  // Every extra light costs all lit materials a little: fewer on the low preset (phones). The
  // count is fixed here for good.
  const lights = createLightPool(scene, ctx.quality && ctx.quality.particles < 0.6 ? 2 : 3);

  let budget = 1;   // particle count multiplier from the quality preset

  function applyQuality() {
    const q = ctx.quality ? Number(ctx.quality.particles) : 1;
    budget = Number.isFinite(q) ? clamp(q, MIN_BUDGET, 1) : 1;
    matte.setLimit(MAX_ALPHA * budget);
    shine.setLimit(MAX_ADDITIVE * budget);
    decals.setLimit(MAX_DECALS * budget);
  }

  // ---- emit helpers ---------------------------------------------------------------------------
  let ux = 0;
  let uy = 1;
  let uz = 0;

  function randomUnit() {
    const y = Math.random() * 2 - 1;
    const a = Math.random() * TAU;
    const r = Math.sqrt(1 - y * y);
    ux = Math.cos(a) * r;
    uy = y;
    uz = Math.sin(a) * r;
  }

  /** Detail multiplier for something happening at (x, z): full nearby, thinner far away. */
  function detailAt(x, z) {
    const dx = x - camera.position.x;
    const dz = z - camera.position.z;
    const d = Math.sqrt(dx * dx + dz * dz);
    if (d <= LOD_NEAR) return 1;
    if (d >= LOD_FAR) return LOD_MIN;
    return 1 - (1 - LOD_MIN) * (d - LOD_NEAR) / (LOD_FAR - LOD_NEAR);
  }

  /** Particle count after the quality budget; the fraction is rounded at random. */
  function scaled(count) {
    const f = count * budget;
    const n = Math.floor(f);
    return Math.random() < f - n ? n + 1 : n;
  }

  /**
   * Throw `count` particles from a point. Directions scatter around (dx, dy, dz) — which need
   * not be normalised — by `spread` (0 = a jet, 1 ≈ a hemisphere, large = every direction);
   * speeds are uniform in [v0, v1]. `jitter` spreads the start points, `delay` the start times.
   */
  function burst(kind, count, x, y, z, dx, dy, dz, spread, v0, v1, sizeMul = 1, jitter = 0, delay = 0, tint = null) {
    const group = kind.additive ? shine : matte;
    const n = scaled(count);
    for (let i = 0; i < n; i++) {
      randomUnit();
      const vx = dx + ux * spread;
      const vy = dy + uy * spread;
      const vz = dz + uz * spread;
      const speed = (v0 + (v1 - v0) * Math.random()) / (Math.sqrt(vx * vx + vy * vy + vz * vz) || 1);
      const j = jitter * Math.random();
      const py = y + uy * j;
      group.spawn(kind, x + ux * j, py > 0.03 ? py : 0.03, z + uz * j,
        vx * speed, vy * speed, vz * speed, sizeMul, delay * Math.random(), tint);
    }
  }

  /** Particles racing outwards along the ground from a circle of `radius` around (x, z). */
  function ringBurst(kind, count, x, z, radius, v0, v1, lift, sizeMul = 1) {
    const group = kind.additive ? shine : matte;
    const n = scaled(count);
    const phase = Math.random() * TAU;
    for (let i = 0; i < n; i++) {
      const a = phase + ((i + Math.random() * 0.8) / n) * TAU;
      const cx = Math.cos(a);
      const cz = Math.sin(a);
      const speed = v0 + (v1 - v0) * Math.random();
      group.spawn(kind, x + cx * radius, 0.1 + Math.random() * 0.25, z + cz * radius,
        cx * speed, lift * Math.random(), cz * speed, sizeMul, 0, null);
    }
  }

  // ---- individual effects ---------------------------------------------------------------------
  /** Bullet striking the world or a barrel at (x, y, z): d = bullet direction, n = surface normal. */
  function impact(x, y, z, dx, dy, dz, nx, ny, nz, metal) {
    const lod = detailAt(x, z);
    const dot = dx * nx + dy * ny + dz * nz;
    const rx = dx - 2 * dot * nx;   // mirror direction: where the sparks skip off to
    const ry = dy - 2 * dot * ny;
    const rz = dz - 2 * dot * nz;
    x += nx * 0.03;
    y = Math.max(0.03, y + ny * 0.03);
    z += nz * 0.03;
    shine.spawn(LOOKS.impactGlow, x, y, z, 0, 0, 0, metal ? 1.3 : 1, 0, null);
    if (metal) {
      burst(LOOKS.spark, 10 * lod, x, y, z, rx + nx * 0.4, ry + ny * 0.4, rz + nz * 0.4, 0.8, 4, 13);
      return;
    }
    burst(LOOKS.spark, 5 * lod, x, y, z, rx + nx * 0.3, ry + ny * 0.3, rz + nz * 0.3, 0.55, 3.5, 11);
    burst(LOOKS.dust, 2.6 * lod, x, y, z, nx, ny, nz, 0.6, 0.5, 1.8);
    burst(LOOKS.grit, 2.5 * lod, x, y, z, nx + rx * 0.5, ny + ry * 0.5 + 0.3, nz + rz * 0.5, 0.8, 1.5, 4.5);
  }

  /**
   * Fluid knocked out of a zombie at (x, y, z) by something travelling along (dx, dy, dz).
   * `power` 0..4 sets the amount: 1 = an ordinary bullet hit, 4 = a killing headshot.
   */
  function bleed(x, y, z, dx, dy, dz, power, acid, scale) {
    const lod = detailAt(x, z);
    const drop = acid ? LOOKS.acidDrop : LOOKS.bloodDrop;
    const mist = acid ? LOOKS.acidMist : LOOKS.bloodMist;
    const drops = (6 + power * 6) * lod * scale;
    const fast = 5.5 + power;
    // Exit spray fanning out along the bullet, plus a slower splash back towards the shooter.
    burst(drop, drops * 0.65, x, y, z, dx, dy + 0.35, dz, 1.0, 2.2, fast, scale, 0.08);
    burst(drop, drops * 0.35, x, y, z, -dx * 0.6, 0.7, -dz * 0.6, 1.0, 1.4, 4.2, scale, 0.08);
    burst(mist, (1 + power * 1.3) * lod, x, y, z, dx * 0.5, dy * 0.5 + 0.2, dz * 0.5, 1.0, 0.4, 1.8 + power * 0.4,
      scale * (1 + power * 0.12), 0.1);
  }

  function explosion(x, y, z, radius) {
    const s = clamp(radius / 6, 0.5, 1.6);   // 1 = an exploding barrel
    const lod = detailAt(x, z);
    const cy = Math.max(y, 0) + 0.75 * s;    // fireball centre sits above the ground

    lights.flash(x, Math.max(y, 0) + 1.3, z, 1.0, 0.6, 0.28, 420 * s * s, 30 * s, 0.35);
    shine.spawn(LOOKS.flash, x, cy, z, 0, 0, 0, s, 0, null);

    // With fewer puffs on a low budget each one is a little larger, so the fireball stays whole.
    const fill = s * (1 + (1 - budget) * 0.35);
    burst(LOOKS.smoke, 14 * lod, x, cy, z, 0, 0.45, 0, 1.0, 1.2 * s, 5.2 * s, fill, 0.7 * s, 0.14);
    burst(LOOKS.fire, 18 * lod, x, cy, z, 0, 0.4, 0, 1.0, 1.5 * s, 7.5 * s, fill, 0.55 * s);
    burst(LOOKS.blastSpark, 30 * lod, x, cy, z, 0, 0.75, 0, 1.0, 6 * s, 17 * s, 1, 0.3 * s);
    burst(LOOKS.ember, 9 * lod, x, cy, z, 0, 0.8, 0, 1.0, 1.0, 3.6 * s, 1, 1.1 * s, 0.3);
    burst(LOOKS.debris, 12 * lod, x, cy * 0.5, z, 0, 1.0, 0, 0.9, 5 * s, 13 * s, 1, 0.4 * s);
    ringBurst(LOOKS.skirt, 16 * lod, x, z, 0.6 * s, 5 * s, 9.5 * s, 0.8, s);

    decals.spawn(DECALS.scorch, x, z, radius * 0.95, radius * 0.95, null);
    decals.spawn(DECALS.embers, x, z, radius * 0.5, radius * 0.62, null);
    decals.spawn(DECALS.blastRing, x, z, radius * 0.25, radius * 2.1, null);
  }

  function acidSplash(x, y, z, radius) {
    const lod = detailAt(x, z);
    const base = Math.max(y, 0) + 0.08;
    burst(LOOKS.acidDrop, 16 * lod, x, base, z, 0, 1.2, 0, 1.0, 1.8, 6.2, 1.1, radius * 0.25);
    burst(LOOKS.acidGlow, 4 * lod, x, base + 0.2, z, 0, 0.6, 0, 1.0, 0.6, 2.4, 1, radius * 0.3);
    burst(LOOKS.acidMist, 4 * lod, x, base + 0.15, z, 0, 0.8, 0, 1.0, 0.5, 1.8, 1.3, radius * 0.35);
    const size = radius * 2.1;
    decals.spawn(DECALS.acidHalo, x, z, size * 0.5, size * 1.15, null);
    decals.spawn(DECALS.acidPuddle, x, z, size * 0.35, size, null);
  }

  /** Vapour and bubbles rising from an acid puddle of the given radius. */
  function hiss(x, z, radius) {
    if (Math.random() > budget) return;
    const a = Math.random() * TAU;
    const d = Math.sqrt(Math.random()) * radius;
    const px = x + Math.cos(a) * d;
    const pz = z + Math.sin(a) * d;
    matte.spawn(LOOKS.acidVapor, px, 0.08, pz, (Math.random() - 0.5) * 0.3, 0.35 + Math.random() * 0.5,
      (Math.random() - 0.5) * 0.3, 1, 0, null);
    if (Math.random() < 0.6) shine.spawn(LOOKS.acidBubble, px, 0.05, pz, 0, 0.2 + Math.random() * 0.5, 0, 1, 0, null);
  }

  function slam(x, z, radius) {
    const lod = detailAt(x, z);
    ringBurst(LOOKS.slamDust, 34 * lod, x, z, 1.0, radius * 2.0, radius * 3.1, 1.6);
    burst(LOOKS.slamDust, 7 * lod, x, 0.4, z, 0, 1, 0, 0.5, 1.5, 4.5, 1.1, 0.8);
    burst(LOOKS.rock, 20 * lod, x, 0.2, z, 0, 1.1, 0, 0.9, 4.5, 11, 1, radius * 0.3);
    decals.spawn(DECALS.cracks, x, z, radius * 1.7, radius * 1.7, null);
    decals.spawn(DECALS.slamRing, x, z, radius * 0.4, radius * 2.1, null);
  }

  /** Earth thrown up where a zombie claws its way out; keeps crumbling while it rises. */
  function dirtBurst(x, z, scale) {
    const lod = detailAt(x, z);
    const rise = ctx.config && ctx.config.zombie ? ctx.config.zombie.riseTime : 1.3;
    burst(LOOKS.clod, 7 * lod * scale, x, 0.1, z, 0, 1.3, 0, 0.8, 2.2, 5.2 * Math.sqrt(scale), scale, 0.3 * scale);
    burst(LOOKS.clod, 7 * lod * scale, x, 0.1, z, 0, 1.3, 0, 0.9, 1.5, 3.6, scale, 0.35 * scale, rise * 0.8);
    burst(LOOKS.dirtDust, 4 * lod, x, 0.2, z, 0, 0.8, 0, 1.0, 0.5, 1.8, scale, 0.3 * scale, rise * 0.5);
    decals.spawn(DECALS.soil, x, z, 0.8 * scale, 1.7 * scale, null);
  }

  function sparkle(x, y, z, tint) {
    const base = Math.max(y, 0.2);
    shine.spawn(LOOKS.pickupGlow, x, base + 0.3, z, 0, 0, 0, 1, 0, tint);
    burst(LOOKS.sparkle, 15, x, base + 0.2, z, 0, 1.6, 0, 0.9, 1.2, 4.2, 1, 0.3, 0.12, tint);
    decals.spawn(DECALS.pickupRing, x, z, 0.4, 2.4, tint);
  }

  function landingDust(x, z) {
    const lod = detailAt(x, z);
    ringBurst(LOOKS.skirt, 16 * lod, x, z, 0.6, 3.2, 6.5, 0.8, 0.9);
    burst(LOOKS.grit, 10 * lod, x, 0.1, z, 0, 1, 0, 0.9, 1.5, 5, 1.5, 0.6);
    decals.spawn(DECALS.dustRing, x, z, 0.8, 5, null);
  }

  // ---- crate landings -------------------------------------------------------------------------
  // There is no "crate landed" event, so a watcher follows each new crate through
  // ctx.pickups.list and raises the dust when its fall stops.
  const crateWatch = [];
  for (let i = 0; i < CRATE_WATCHERS; i++) crateWatch.push({ active: false, x: 0, z: 0, lastY: 0, time: 0, falling: false });
  let crateCursor = 0;

  function watchCrate(x, y, z) {
    const w = crateWatch[crateCursor];
    crateCursor = (crateCursor + 1) % CRATE_WATCHERS;
    w.active = true;
    w.x = x;
    w.z = z;
    w.lastY = y;
    w.time = 0;
    w.falling = false;
  }

  function updateCrateWatch(dt) {
    if (dt <= 0) return;
    const list = ctx.pickups ? ctx.pickups.list : null;
    for (let i = 0; i < CRATE_WATCHERS; i++) {
      const w = crateWatch[i];
      if (!w.active) continue;
      w.time += dt;
      let found = false;
      let y = 0;
      if (list) {
        for (let j = 0; j < list.length; j++) {
          const p = list[j];
          if (!p || p.kind !== 'crate' || !p.pos) continue;
          if (Math.abs(p.pos.x - w.x) < 1.5 && Math.abs(p.pos.z - w.z) < 1.5) { found = true; y = p.pos.y; break; }
        }
      }
      if (found) {
        const speed = (w.lastY - y) / dt;
        w.lastY = y;
        if (speed > CRATE_FALL_SPEED && w.time < CRATE_WATCH_TIMEOUT) { w.falling = true; continue; }
      }
      // Touched down after a fall, or it never fell (or cannot be tracked) and has settled.
      if (w.falling || w.time >= CRATE_SETTLE_TIME) {
        w.active = false;
        landingDust(w.x, w.z);
      }
    }
  }

  // ---- event handlers -------------------------------------------------------------------------
  const muzzle = new THREE.Vector3();
  const nearShares = [0, 0];

  /**
   * A companion's streak that passes the camera: thin where it is near, in up to three pieces from
   * the gun on. The pieces are parts of the one line and keep its timing (its tail races from the
   * gun to the round's end through all of them), so the streak is seen as long as it was, no longer.
   */
  function squadStreak(x0, y0, z0, x1, y1, z1, width, life) {
    const c = camera.position;
    if (!nearPart(x0, y0, z0, x1, y1, z1, c.x, c.y, c.z, SQUAD_NEAR_LINE, SQUAD_NEAR_PART, nearShares)) {
      tracers.spawn(x0, y0, z0, x1, y1, z1, width, life);
      return;
    }
    const dx = x1 - x0;
    const dy = y1 - y0;
    const dz = z1 - z0;
    const length = Math.sqrt(dx * dx + dy * dy + dz * dz);
    const u0 = nearShares[0];
    const u1 = nearShares[1];
    if (u0 * length >= SQUAD_MIN_PIECE) tracers.spawn(x0, y0, z0, x1, y1, z1, width, life, 0, u0);
    tracers.spawn(x0, y0, z0, x1, y1, z1, width * SQUAD_NEAR_WIDTH, life, u0, u1);
    if ((1 - u1) * length >= SQUAD_MIN_PIECE) tracers.spawn(x0, y0, z0, x1, y1, z1, width, life, u1, 1);
  }

  function onTrace(e) {
    if (!e || !e.to) return;
    const to = e.to;
    const from = e.from || to;
    let dx = to.x - from.x;
    let dy = to.y - from.y;
    let dz = to.z - from.z;
    const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (dist > 1e-4) { dx /= dist; dy /= dist; dz /= dist; } else { dx = 0; dy = 0; dz = -1; }

    // The streak starts at the gun, not at the eye the ray was cast from.
    let sx = 0;
    let sy = 0;
    let sz = 0;
    let haveMuzzle = false;
    const weapons = ctx.weapons;
    // A round of somebody else's gun (source 'squad': a companion of the second game) names its
    // own muzzle in `from`: the streak starts there, and the player's gun has no part in it.
    const own = e.source === 'squad';
    if (!own && weapons && typeof weapons.getMuzzleWorldPosition === 'function') {
      weapons.getMuzzleWorldPosition(muzzle);
      haveMuzzle = muzzle.distanceToSquared(from) < MUZZLE_MAX_FROM_EYE * MUZZLE_MAX_FROM_EYE;   // false for NaN too
    }
    if (own) {
      sx = from.x; sy = from.y; sz = from.z;
    } else if (haveMuzzle) {
      sx = muzzle.x; sy = muzzle.y; sz = muzzle.z;
    } else {
      // No usable muzzle: start low and to the right of the eye, where a gun would be.
      const h = Math.sqrt(dx * dx + dz * dz) || 1;
      sx = from.x - (dz / h) * 0.16 + dx * 0.5;
      sy = from.y - 0.13 + dy * 0.5;
      sz = from.z + (dx / h) * 0.16 + dz * 0.5;
    }
    const tx = to.x - sx;
    const ty = to.y - sy;
    const tz = to.z - sz;
    const length = Math.sqrt(tx * tx + ty * ty + tz * tz);
    if (length >= TRACER_MIN_LENGTH) {
      const lead = 0.35 / length;   // leave the muzzle flash itself clear
      const lookFor = TRACER_LOOKS[e.weaponId];
      if (own) {
        squadStreak(sx + tx * lead, sy + ty * lead, sz + tz * lead, to.x, to.y, to.z,
          lookFor ? lookFor.width : 1, lookFor ? lookFor.life : TRACER_LIFE);
      } else {
        tracers.spawn(sx + tx * lead, sy + ty * lead, sz + tz * lead, to.x, to.y, to.z,
          lookFor ? lookFor.width : 1, lookFor ? lookFor.life : TRACER_LIFE);
      }
    }

    if (e.kind === 'world' || e.kind === 'barrel') {
      const n = e.normal;
      if (n) impact(to.x, to.y, to.z, dx, dy, dz, n.x, n.y, n.z, e.kind === 'barrel');
      else impact(to.x, to.y, to.z, dx, dy, dz, -dx, -dy, -dz, e.kind === 'barrel');
    }
  }

  function onFire(e) {
    if (!e || !e.muzzle) return;
    const m = e.muzzle;
    const d = e.dir;
    const spec = MUZZLE_LIGHTS[e.weaponId] || MUZZLE_LIGHTS.pistol;
    const peak = spec.intensity * clamp(camera.aspect / MUZZLE_FULL_ASPECT, MUZZLE_NARROW_MIN, 1);
    // A little ahead of the barrel, and never below the ground.
    const ahead = d ? 0.4 : 0;
    lights.flashMuzzle(m.x + (d ? d.x : 0) * ahead, Math.max(0.3, m.y + (d ? d.y : 0) * ahead), m.z + (d ? d.z : 0) * ahead,
      1.0, 0.72, 0.4, peak, spec.distance, spec.life, peak * spec.glow);
  }

  function onZombieHit(e) {
    if (!e || !e.point) return;
    const zombie = e.zombie;
    const p = e.point;
    const acid = !!zombie && zombie.type === 'spitter';
    const scale = zombie && zombie.radius > 0 ? clamp(zombie.radius / 0.38, 0.8, 2.2) : 1;
    let dx = 0;
    let dy = 0.4;
    let dz = 0;
    if (e.dir) {
      const len = Math.sqrt(e.dir.x * e.dir.x + e.dir.y * e.dir.y + e.dir.z * e.dir.z);
      if (len > 1e-4) { dx = e.dir.x / len; dy = e.dir.y / len; dz = e.dir.z / len; }
    }
    // An explosion hits a whole crowd at once (and the bodies burst on their own): keep it light.
    const blast = e.source === 'explosion';
    let power = e.killed ? 3 : 1;
    if (blast) power = e.killed ? 1 : 0;
    else if (e.headshot) power += 1;
    bleed(p.x, Math.max(p.y, 0.1), p.z, dx, dy, dz, power, acid, scale);

    // Now and then the spray lands on the ground behind the zombie (kills leave a pool instead).
    if (!blast && !e.killed && p.y < 2.6 && Math.random() < (e.headshot ? 0.5 : 0.22) * budget) {
      const reach = 0.5 + Math.random() * 1.4;
      const size = 0.6 + Math.random() * 0.6;
      decals.spawn(acid ? DECALS.acidSpot : DECALS.bloodSpot, p.x + dx * reach, p.z + dz * reach, size * 0.4, size, null);
    }
  }

  function onZombieKilled(e) {
    if (!e) return;
    const zombie = e.zombie;
    const p = e.position || (zombie && zombie.pos);
    if (!p) return;
    const type = e.type || (zombie && zombie.type);
    const scale = zombie && zombie.radius > 0 ? clamp(zombie.radius / 0.38, 0.8, 2.6) : 1;
    const size = (1.7 + Math.random() * 0.8) * scale;
    decals.spawn(type === 'spitter' ? DECALS.acidPool : DECALS.bloodPool,
      p.x + (Math.random() - 0.5) * 0.4, p.z + (Math.random() - 0.5) * 0.4, size * 0.4, size, null);
  }

  function onExplosion(e) {
    if (!e || !e.position) return;
    explosion(e.position.x, e.position.y, e.position.z, e.radius > 0 ? e.radius : 6);
  }

  function onAcidSplash(e) {
    if (!e || !e.position) return;
    acidSplash(e.position.x, e.position.y, e.position.z, e.radius > 0 ? e.radius : 1.6);
  }

  function onSpit(e) {
    if (!e || !e.position) return;
    const p = e.position;
    burst(LOOKS.acidDrop, 5 * detailAt(p.x, p.z), p.x, p.y, p.z, 0, 0.6, 0, 1.0, 0.8, 2.6, 0.8);
    burst(LOOKS.acidMist, 1.5, p.x, p.y, p.z, 0, 0.4, 0, 1.0, 0.3, 1.0, 0.8);
  }

  function onSlam(e) {
    if (!e || !e.position) return;
    slam(e.position.x, e.position.z, e.radius > 0 ? e.radius : 6.5);
  }

  function onZombieSpawn(e) {
    const zombie = e && e.zombie;
    if (!zombie || !zombie.pos || e.quiet) return;
    dirtBurst(zombie.pos.x, zombie.pos.z, zombie.radius > 0 ? clamp(zombie.radius / 0.38, 0.8, 2.8) : 1);
  }

  function onPickupCollect(e) {
    if (!e || !e.position) return;
    sparkle(e.position.x, e.position.y, e.position.z, PICKUP_TINTS[e.kind] || DEFAULT_TINT);
  }

  function onPickupSpawn(e) {
    if (!e || e.kind !== 'crate' || !e.position) return;
    watchCrate(e.position.x, e.position.y, e.position.z);
  }

  // The shell trail draws its variation from a stream of its own, never from Math.random: the
  // repeatable test runs seed Math.random and share it with the game's rules, and a trail is no rule.
  const trailRandom = mulberry32(0x5e11);
  let trailCarry = 0;   // the quality budget thins the trail evenly, without drawing numbers for it
  let trailSmoke = 0;

  function onShellTrail(e) {
    if (!e || !e.position) return;
    trailCarry += budget;
    if (trailCarry < 1) return;
    trailCarry -= 1;
    const p = e.position;
    const v = e.vel;
    const vx = v ? v.x * 0.04 : 0;
    const vy = v ? v.y * 0.04 : 0;
    const vz = v ? v.z * 0.04 : 0;
    shine.spawn(LOOKS.shellSpark, p.x, p.y, p.z, vx, vy, vz, 1, 0, null, trailRandom);
    trailSmoke = (trailSmoke + 1) % 2;
    if (trailSmoke === 0) matte.spawn(LOOKS.shellSmoke, p.x, p.y, p.z, vx * 0.5, vy * 0.5 + 0.2, vz * 0.5, 1, 0.05, null, trailRandom);
  }

  // Dry earth puffed up where something moves under the ground (the journey's Mole). Like the shell's
  // trail it draws from a stream of its own: whether it digs moves no other draw of the run.
  const dustRandom = mulberry32(0xd057);
  let dustCarry = 0;

  function onGroundDust(e) {
    if (!e || !e.position) return;
    dustCarry += budget * detailAt(e.position.x, e.position.z);
    if (dustCarry < 1) return;
    dustCarry -= 1;
    const p = e.position;
    const size = e.size > 0 ? e.size : 1;
    const side = dustRandom() * 6.283;
    matte.spawn(LOOKS.dirtDust, p.x + Math.cos(side) * 0.3 * size, 0.15, p.z + Math.sin(side) * 0.3 * size, Math.cos(side) * 0.7, 0.9, Math.sin(side) * 0.7, size, 0.1, null, dustRandom);
  }

  /**
   * The ground breaks under somebody (the journey's Mole): cracks `across` metres wide, a red ring at `reach`
   * metres from the middle, where whoever is out of it is safe, and a second one that closes in on the middle
   * as the seconds run. All of it lies in the one mesh of the stains.
   */
  function onGroundCrack(e) {
    if (!e || !e.position || !(e.seconds > 0)) return;
    const { x, z } = e.position;
    const ring = 2 * e.reach / DEC_RING_AT;
    decals.spawn(DECALS.breaking, x, z, e.across * 0.5, e.across * 1.25, null, dustRandom);
    decals.spawn(DECALS.warnGlow, x, z, ring, ring, null, dustRandom, e.seconds);
    decals.spawn(DECALS.warnRing, x, z, ring, ring, null, dustRandom, e.seconds);
    decals.spawn(DECALS.warnClose, x, z, ring, e.across / DEC_RING_AT, null, dustRandom, e.seconds);
  }

  /** Earth thrown up where something breaks out of the ground: clods all round, and the dust they leave. */
  function onGroundBurst(e) {
    if (!e || !e.position) return;
    const p = e.position;
    const size = e.size > 0 ? e.size : 1;
    const lod = budget * detailAt(p.x, p.z);
    for (let i = 0, n = Math.round(14 * size * lod); i < n; i++) {
      const side = dustRandom() * TAU;
      const out = 0.6 + 1.7 * dustRandom();
      matte.spawn(LOOKS.clod, p.x + Math.cos(side) * 0.35 * size, 0.12, p.z + Math.sin(side) * 0.35 * size, Math.cos(side) * out, 2.2 + 2.4 * dustRandom(), Math.sin(side) * out, 1.2 * size, 0.08 * dustRandom(), null, dustRandom);
    }
    for (let i = 0, n = Math.round(5 * size * lod); i < n; i++) {
      const side = dustRandom() * TAU;
      matte.spawn(LOOKS.dirtDust, p.x + Math.cos(side) * 0.4 * size, 0.2, p.z + Math.sin(side) * 0.4 * size, Math.cos(side) * 1.1, 0.8, Math.sin(side) * 1.1, 1.3 * size, 0.1 * dustRandom(), null, dustRandom);
    }
    decals.spawn(DECALS.soil, p.x, p.z, 0.9 * size, 1.9 * size, null, dustRandom);
  }

  // A round that rings on metal somebody carries (the journey's Gong-Beater): sparks, and no blood.
  function onMetalRing(e) {
    if (!e || !e.position || !e.dir) return;
    const p = e.position;
    const d = e.dir;
    impact(p.x, p.y, p.z, d.x, d.y, d.z, -d.x, -d.y, -d.z, true);
  }

  function onGrenadeBounce(e) {
    if (!e || !e.position) return;
    const p = e.position;
    const lod = detailAt(p.x, p.z);
    burst(LOOKS.dust, 2 * lod, p.x, p.y, p.z, 0, 1, 0, 0.8, 0.4, 1.4, 0.9);
    burst(LOOKS.spark, 2 * lod, p.x, p.y, p.z, 0, 1, 0, 0.9, 1.5, 4);
  }

  events.on('weapon:trace', onTrace);
  events.on('weapon:fire', onFire);
  events.on('zombie:hit', onZombieHit);
  events.on('zombie:killed', onZombieKilled);
  events.on('zombie:spawn', onZombieSpawn);
  events.on('zombie:spit', onSpit);
  events.on('explosion', onExplosion);
  events.on('acid:splash', onAcidSplash);
  events.on('boss:slam', onSlam);
  events.on('pickup:collect', onPickupCollect);
  events.on('pickup:spawn', onPickupSpawn);
  events.on('grenade:bounce', onGrenadeBounce);
  events.on('shell:trail', onShellTrail);
  events.on('ground:dust', onGroundDust);
  events.on('ground:crack', onGroundCrack);
  events.on('ground:burst', onGroundBurst);
  events.on('metal:ring', onMetalRing);
  events.on('quality:change', applyQuality);
  applyQuality();

  // ---- public API -----------------------------------------------------------------------------
  const counts = { particles: 0, additive: 0, alpha: 0, tracers: 0, decals: 0, lights: 0, lightPool: lights.count };

  return {
    /** Advance every effect by dt seconds; dt = 0 holds the picture still. */
    update(dt) {
      if (!(dt > 0)) dt = 0;
      lights.update(dt);
      tracers.update(dt);
      decals.update(dt, hiss);
      updateCrateWatch(dt);
      matte.update(dt);
      shine.update(dt);
    },

    /** Remove every effect at once (new run, back to the title screen). */
    reset() {
      lights.clear();
      tracers.clear();
      decals.clear();
      matte.clear();
      shine.clear();
      for (let i = 0; i < CRATE_WATCHERS; i++) crateWatch[i].active = false;
    },

    /** Live object counts as of the last update (debugging and tests); the object is reused. */
    stats() {
      counts.alpha = matte.live;
      counts.additive = shine.live;
      counts.particles = matte.live + shine.live;
      counts.tracers = tracers.live;
      counts.decals = decals.live;
      counts.lights = lights.countActive();
      return counts;
    },
  };
}
