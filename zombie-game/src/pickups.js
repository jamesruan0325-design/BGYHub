// Loot drops, supply crates and timed power-ups.
//
// Loot is a small pooled 3D model hovering over a colour-coded ground glow with a slim light
// shaft, so it reads at a glance in the dark. Crates fall from the sky after each wave and wait
// under a tall beacon. Everything that glows is unlit and additive: no real lights are created.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clamp, resolveCircleAABB, TAU, weightedPick } from './mathutil.js';
import { t } from './i18n.js';

// ---- loot ---------------------------------------------------------------------------------------
const HOVER_HEIGHT = 0.8;         // model centre above the ground
const BOB_HEIGHT = 0.07;
const HOP_TIME = 0.45;            // a drop hops from the corpse to its resting spot
const HOP_HEIGHT = 0.6;
const POP_TIME = 0.32;            // scale-in
const BLINK_TIME = 5;             // blinking before the lifetime runs out
const DROP_RADIUS = 0.5;          // clearance kept from solid obstacles
const DROP_MARGIN = 0.8;          // clearance kept from the arena edge
const BOSS_SCATTER = 1.5;         // boss loot lands on a ring of this radius
const BOSS_LOOT = ['health', 'ammo', 'grenade', 'power'];
const MAGNET_SPEED = 3;           // pull starts at this speed...
const MAGNET_ACCEL = 34;          // ...and accelerates
const MAGNET_SPEED_MAX = 18;
const HEALTH_FULL_SLACK = 0.5;    // "full health" tolerance in hit points
const GROUND_LIFT = 0.04;         // ground glows float just above the ground and its decals

/** `color` tints the ground glow, shaft and halo. Sizes in metres. */
const LOOK = {
  ammo:     { color: 0xffb41f, spin: 1.5, disc: 0.9,  shaft: 3.6, halo: 1.45, power: false, faceCamera: false },
  health:   { color: 0x35ff6c, spin: 1.5, disc: 0.9,  shaft: 3.6, halo: 1.45, power: false, faceCamera: false },
  grenade:  { color: 0xff5f1a, spin: 1.5, disc: 0.9,  shaft: 3.6, halo: 1.45, power: false, faceCamera: false },
  double:   { color: 0xff1c38, spin: 2.6, disc: 1.2,  shaft: 5.2, halo: 2.0,  power: true,  faceCamera: false },
  infinite: { color: 0x2c98ff, spin: 2.0, disc: 1.2,  shaft: 5.2, halo: 2.0,  power: true,  faceCamera: true },
};
const LOOT_KINDS = Object.keys(LOOK);

/** Keys of the string tables: what loot that is left lying says when the player walks into it. */
const FULL_HINT = { ammo: 'game.full.ammo', health: 'game.full.health', grenade: 'game.full.grenade' };

// ---- crates -------------------------------------------------------------------------------------
const MAX_CRATES = 3;
const CRATE_FALL_TIME = 1.5;
const CRATE_FALL_HEIGHT = 38;
const CRATE_MIN_PLAYER_DIST = 12; // land at least this far from the player when possible...
const CRATE_NEAR_DIST = 40;       // ...but prefer spots that are not a marathon away
const CRATE_HEAL = 25;
const CRATE_WIDTH = 1.16;
const CRATE_HEIGHT = 0.9;
const CRATE_DEPTH = 0.86;
const BEACON_HEIGHT = 36;
const BEACON_WIDTH = 3.6;
const CRATE_LOOK = {
  weapon: { color: 0x2dff78 },
  supply: { color: 0xffae24 },
};
const FALLING = 0;
const LANDED = 1;

// ---------------------------------------------------------------------------------------------------
// Textures
// ---------------------------------------------------------------------------------------------------

/**
 * Greyscale intensity map for additive glows, filled from fn(u, v) → 0..1 (v = 0 at the bottom).
 * Tagged sRGB so that a value drawn here is the brightness that ends up on screen.
 */
function makeIntensityTexture(width, height, fn) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const g = canvas.getContext('2d');
  const image = g.createImageData(width, height);
  for (let y = 0; y < height; y++) {
    const v = 1 - (y + 0.5) / height;
    for (let x = 0; x < width; x++) {
      const level = Math.round(255 * clamp(fn((x + 0.5) / width, v), 0, 1));
      const o = (y * width + x) * 4;
      image.data[o] = image.data[o + 1] = image.data[o + 2] = level;
      image.data[o + 3] = 255;
    }
  }
  g.putImageData(image, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function radiusAt(u, v) {
  return Math.hypot(u - 0.5, v - 0.5) * 2;
}

/** Soft round glow (halo sprites). */
function makeHaloTexture() {
  return makeIntensityTexture(64, 64, (u, v) => Math.pow(Math.max(0, 1 - radiusAt(u, v)), 1.3));
}

/** Pool of light on the ground with a crisp rim so the spot is easy to judge. */
function makeDiscTexture() {
  return makeIntensityTexture(128, 128, (u, v) => {
    const r = radiusAt(u, v);
    if (r >= 1) return 0;
    const rim = (r - 0.84) / 0.06;
    return Math.max(0.6 * Math.pow(1 - r, 0.7), 0.92 * Math.exp(-rim * rim) * Math.min(1, (1 - r) * 12));
  });
}

/** Vertical beam: a bright core in a faint skirt, strongest at the foot, fading out towards the top. */
function makeShaftTexture() {
  return makeIntensityTexture(64, 128, (u, v) => {
    const core = (u - 0.5) / 0.11;
    const skirt = (u - 0.5) / 0.24;
    return (0.88 * Math.exp(-core * core) + 0.12 * Math.exp(-skirt * skirt)) * Math.pow(1 - v, 0.9) * Math.min(1, v * 9);
  });
}

/** Landing-zone marker under a crate: dashed outer ring, thin inner ring, four inward chevrons. */
function makeRingTexture() {
  const S = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = S;
  const g = canvas.getContext('2d');
  g.fillStyle = '#000';
  g.fillRect(0, 0, S, S);
  g.translate(S / 2, S / 2);
  g.strokeStyle = '#fff';
  g.fillStyle = '#fff';
  g.lineWidth = 7;
  g.setLineDash([S * 0.93 * Math.PI / 24, S * 0.93 * Math.PI / 24]);
  g.beginPath();
  g.arc(0, 0, S * 0.465, 0, TAU);
  g.stroke();
  g.setLineDash([]);
  g.lineWidth = 2.5;
  g.globalAlpha = 0.7;
  g.beginPath();
  g.arc(0, 0, S * 0.39, 0, TAU);
  g.stroke();
  g.globalAlpha = 1;
  for (let i = 0; i < 4; i++) {
    g.rotate(TAU / 4);
    g.beginPath();
    g.moveTo(0, -S * 0.27);
    g.lineTo(S * 0.05, -S * 0.35);
    g.lineTo(-S * 0.05, -S * 0.35);
    g.closePath();
    g.fill();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** Stencil painted on the long sides of a crate: a rifle for weapons, a cross for supplies. */
function makeStencilTexture(weapon) {
  const S = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = S;
  const g = canvas.getContext('2d');
  g.fillStyle = '#fff';
  g.strokeStyle = '#fff';
  g.lineWidth = 6;
  g.strokeRect(9, 9, S - 18, S - 18);
  if (weapon) {
    g.fillRect(16, 52, 62, 7);                    // barrel
    g.fillRect(20, 45, 5, 8);                     // front sight
    g.fillRect(48, 48, 44, 18);                   // receiver
    g.beginPath();                                // stock
    g.moveTo(90, 50); g.lineTo(113, 47); g.lineTo(113, 74); g.lineTo(92, 66);
    g.closePath();
    g.fill();
    g.beginPath();                                // grip
    g.moveTo(78, 64); g.lineTo(89, 64); g.lineTo(93, 86); g.lineTo(82, 86);
    g.closePath();
    g.fill();
    g.beginPath();                                // magazine
    g.moveTo(57, 64); g.lineTo(70, 64); g.lineTo(66, 92); g.lineTo(53, 92);
    g.closePath();
    g.fill();
  } else {
    g.fillRect(53, 26, 22, 76);
    g.fillRect(26, 53, 76, 22);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

// ---------------------------------------------------------------------------------------------------
// Models: coloured primitives merged into one vertex-coloured geometry per material
// ---------------------------------------------------------------------------------------------------

const NO_ROTATION = [0, 0, 0];
const UNIT_SCALE = [1, 1, 1];

function createModelBuilder() {
  const parts = [];
  const matrix = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const position = new THREE.Vector3();
  const scale = new THREE.Vector3();
  const color = new THREE.Color();

  return {
    /**
     * @param {THREE.BufferGeometry} geometry  primitive centred on its own origin (consumed)
     * @param {number|number[]} hex  sRGB colour of the part; a list is dealt out face by face (gem facets)
     * @param {number[]} at      [x, y, z]
     * @param {number[]} [rot]   Euler XYZ, radians
     * @param {number[]} [size]  scale per axis
     * @param {number} [gain]    brightness multiplier (above 1 for parts that should blaze)
     */
    add(geometry, hex, at, rot = NO_ROTATION, size = UNIT_SCALE, gain = 1) {
      const g = geometry.index ? geometry.toNonIndexed() : geometry;
      if (g !== geometry) geometry.dispose();
      g.deleteAttribute('uv');
      matrix.compose(position.fromArray(at), quat.setFromEuler(euler.fromArray(rot)), scale.fromArray(size));
      g.applyMatrix4(matrix);
      const facets = Array.isArray(hex) ? hex : null;
      if (!facets) color.setHex(hex).multiplyScalar(gain);
      const count = g.getAttribute('position').count;
      const colors = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) {
        if (facets && i % 3 === 0) color.setHex(facets[(i / 3) % facets.length]).multiplyScalar(gain);
        colors[i * 3] = color.r;
        colors[i * 3 + 1] = color.g;
        colors[i * 3 + 2] = color.b;
      }
      g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      parts.push(g);
    },
    build() {
      const merged = mergeGeometries(parts);
      for (let i = 0; i < parts.length; i++) parts[i].dispose();
      parts.length = 0;
      merged.computeBoundingSphere();
      return merged;
    },
  };
}

const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const cylinder = (top, bottom, h, segments) => new THREE.CylinderGeometry(top, bottom, h, segments);
const torus = (r, tube, arc = 16) => new THREE.TorusGeometry(r, tube, 6, arc);
const HALF_PI = Math.PI / 2;

/** Olive ammunition can with an amber stripe and a row of brass rounds standing in the open top. */
function buildAmmo(lit, glow) {
  const OLIVE = 0x7c8c3c;
  const OLIVE_DARK = 0x55622a;
  const STEEL = 0x9097a0;
  lit.add(box(0.5, 0.3, 0.28), OLIVE, [0, -0.06, 0]);
  lit.add(box(0.53, 0.04, 0.31), OLIVE_DARK, [0, 0.085, 0]);
  lit.add(box(0.53, 0.04, 0.31), OLIVE_DARK, [0, -0.205, 0]);
  glow.add(box(0.505, 0.075, 0.285), 0xffb41f, [0, -0.06, 0]);
  lit.add(box(0.035, 0.15, 0.11), STEEL, [0.262, -0.03, 0]);
  lit.add(box(0.035, 0.15, 0.11), STEEL, [-0.262, -0.03, 0]);
  for (let i = 0; i < 5; i++) {
    const x = -0.176 + i * 0.088;
    lit.add(cylinder(0.036, 0.036, 0.15, 8), 0xe2aa3c, [x, 0.165, 0], NO_ROTATION, UNIT_SCALE, 1.3);
    lit.add(cylinder(0.006, 0.036, 0.1, 8), 0xd6703a, [x, 0.29, 0], NO_ROTATION, UNIT_SCALE, 1.3);
  }
}

/** White first-aid case with a green cross on both faces: the colour of its own light, and no organisation's emblem. */
function buildHealth(lit, glow) {
  const WHITE = 0xf4f5f0;
  const GREY = 0x565c62;
  lit.add(box(0.52, 0.4, 0.2), WHITE, [0, -0.03, 0]);
  lit.add(box(0.53, 0.016, 0.21), 0xaeb4b8, [0, 0.09, 0]);                  // lid seam
  lit.add(box(0.2, 0.035, 0.07), GREY, [0, 0.255, 0]);                      // handle
  lit.add(box(0.035, 0.06, 0.07), GREY, [0.085, 0.2, 0]);
  lit.add(box(0.035, 0.06, 0.07), GREY, [-0.085, 0.2, 0]);
  lit.add(box(0.06, 0.07, 0.215), 0x9aa1a8, [0.17, 0.09, 0]);               // latches
  lit.add(box(0.06, 0.07, 0.215), 0x9aa1a8, [-0.17, 0.09, 0]);
  glow.add(box(0.26, 0.085, 0.218), 0x35ff6c, [0, -0.075, 0]);
  glow.add(box(0.085, 0.26, 0.218), 0x35ff6c, [0, -0.075, 0]);
}

/** Ribbed fragmentation grenade with a fuse, safety lever and pin ring. */
function buildGrenade(lit, glow) {
  const SHELL = 0x55683a;
  const RIB = 0x364426;
  const STEEL = 0xa4abb2;
  const R = 0.17;
  const TALL = 1.18;
  lit.add(new THREE.SphereGeometry(R, 12, 8), SHELL, [0, -0.06, 0], NO_ROTATION, [1, TALL, 1]);
  for (const y of [-0.095, 0, 0.095]) {                                     // rings around the body
    const ringR = Math.sqrt(R * R - y * y) + 0.004;
    lit.add(torus(ringR, 0.02), RIB, [0, -0.06 + y * TALL, 0], [HALF_PI, 0, 0]);
  }
  for (let k = 0; k < 3; k++) {                                             // ribs from pole to pole
    lit.add(torus(R + 0.003, 0.018, 20), RIB, [0, -0.06, 0], [0, k * Math.PI / 3, 0], [1, TALL, 1]);
  }
  lit.add(cylinder(0.062, 0.078, 0.08, 10), STEEL, [0, 0.17, 0]);
  lit.add(cylinder(0.042, 0.042, 0.06, 8), 0x7d848b, [0, 0.235, 0]);
  lit.add(box(0.065, 0.022, 0.19), 0xc9ced3, [0, 0.27, 0.05]);              // lever: top plate...
  lit.add(box(0.065, 0.3, 0.022), 0xc9ced3, [0, 0.125, 0.172], [-0.2, 0, 0]);   // ...and the arm along the body
  glow.add(torus(0.062, 0.013), 0xfff1c9, [-0.11, 0.225, 0]);               // pin ring
  glow.add(torus(0.128, 0.016), 0xff8a1f, [0, 0.07, 0], [HALF_PI, 0, 0]);   // marking band
}

/** Blood-red crystal blade flanked by two smaller shards, circled by a thin ring. */
function buildDouble(lit, glow) {
  const shard = () => new THREE.OctahedronGeometry(1, 0);
  const MAIN = [0xff3348, 0xc20d27];             // neighbouring facets alternate: reads as a cut gem
  const SIDE = [0xff6a76, 0xd92a41];
  lit.add(shard(), MAIN, [0, 0.03, 0], [0, Math.PI / 4, 0], [0.17, 0.4, 0.17], 1.35);
  lit.add(shard(), SIDE, [0.22, -0.1, 0], [0, 0, -0.42], [0.08, 0.2, 0.08], 1.35);
  lit.add(shard(), SIDE, [-0.22, -0.1, 0], [0, 0, 0.42], [0.08, 0.2, 0.08], 1.35);
  glow.add(torus(0.33, 0.012, 32), 0xff5c6a, [0, -0.02, 0], [HALF_PI - 0.3, 0, 0]);
}

/** Lemniscate: the centre line of the ∞ sign, strands offset in depth where they cross. */
class InfinityCurve extends THREE.Curve {
  getPoint(t, target = new THREE.Vector3()) {
    const a = t * TAU;
    return target.set(0.31 * Math.cos(a), 0.4 * Math.sin(a) * Math.cos(a), 0.035 * Math.sin(a));
  }
}

/** Blue-white ∞ inside a thin ring. */
function buildInfinite(lit, glow) {
  glow.add(new THREE.TubeGeometry(new InfinityCurve(), 64, 0.042, 8, true), 0xd4eeff, [0, 0, 0]);
  glow.add(torus(0.42, 0.014, 36), 0x46a6ff, [0, 0, 0]);
  lit.add(new THREE.SphereGeometry(0.05, 8, 6), 0x9fd2ff, [0.42, 0, 0], NO_ROTATION, UNIT_SCALE, 1.6);
  lit.add(new THREE.SphereGeometry(0.05, 8, 6), 0x9fd2ff, [-0.42, 0, 0], NO_ROTATION, UNIT_SCALE, 1.6);
}

const MODEL_BUILDERS = { ammo: buildAmmo, health: buildHealth, grenade: buildGrenade, double: buildDouble, infinite: buildInfinite };

/**
 * Strapped wooden crate, base centred on the origin. `lit` gets the wood and steel, `accent`
 * (white: tinted by the crate's material) the signal lamp and light strips.
 */
function buildCrate(lit, accent) {
  const W = CRATE_WIDTH;
  const H = CRATE_HEIGHT;
  const D = CRATE_DEPTH;
  const PLANKS = [0x9c7645, 0x876235, 0xa57e4b, 0x8d683a];
  const FRAME = 0x66492a;
  const STEEL = 0x767d85;
  lit.add(box(W - 0.08, H - 0.06, D - 0.08), 0x3f2d1b, [0, H / 2, 0]);     // dark core seen through the gaps
  const plankH = (H - 0.1) / 4;
  for (let i = 0; i < 4; i++) {
    const y = 0.05 + plankH * (i + 0.5);
    lit.add(box(W - 0.04, plankH - 0.02, 0.03), PLANKS[i], [0, y, D / 2 - 0.015]);
    lit.add(box(W - 0.04, plankH - 0.02, 0.03), PLANKS[(i + 2) % 4], [0, y, -D / 2 + 0.015]);
    lit.add(box(0.03, plankH - 0.02, D - 0.04), PLANKS[(i + 1) % 4], [W / 2 - 0.015, y, 0]);
    lit.add(box(0.03, plankH - 0.02, D - 0.04), PLANKS[(i + 3) % 4], [-W / 2 + 0.015, y, 0]);
  }
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {                                             // corner posts
      lit.add(box(0.1, H, 0.1), FRAME, [sx * (W / 2 - 0.04), H / 2, sz * (D / 2 - 0.04)]);
    }
    // Steel straps looped over the lid and down both long sides.
    lit.add(box(0.08, 0.014, D + 0.03), STEEL, [sx * 0.33, H + 0.03, 0]);
    lit.add(box(0.08, H + 0.02, 0.014), STEEL, [sx * 0.33, H / 2 + 0.01, D / 2 + 0.008]);
    lit.add(box(0.08, H + 0.02, 0.014), STEEL, [sx * 0.33, H / 2 + 0.01, -D / 2 - 0.008]);
  }
  lit.add(box(W + 0.04, 0.05, D + 0.04), 0x94703f, [0, H, 0]);              // lid
  lit.add(box(W + 0.04, 0.06, D + 0.04), FRAME, [0, 0.03, 0]);              // skid

  accent.add(cylinder(0.075, 0.095, 0.05, 10), 0xffffff, [0, H + 0.05, 0]);
  accent.add(new THREE.SphereGeometry(0.085, 10, 6), 0xffffff, [0, H + 0.1, 0]);
  accent.add(box(W - 0.3, 0.03, 0.012), 0xffffff, [0, H - 0.075, D / 2 + 0.006]);
  accent.add(box(W - 0.3, 0.03, 0.012), 0xffffff, [0, H - 0.075, -D / 2 - 0.006]);
}

/** Two quads carrying the stencil, one on each long side of the crate. */
function makeStencilGeometry() {
  const front = new THREE.PlaneGeometry(0.46, 0.46);
  front.translate(0, CRATE_HEIGHT * 0.45, CRATE_DEPTH / 2 + 0.004);
  const back = new THREE.PlaneGeometry(0.46, 0.46);
  back.rotateY(Math.PI);
  back.translate(0, CRATE_HEIGHT * 0.45, -CRATE_DEPTH / 2 - 0.004);
  const merged = mergeGeometries([front, back]);
  front.dispose();
  back.dispose();
  return merged;
}

/** Unlit additive material for glows; `map` is a greyscale intensity texture. */
function additive(map, color, opacity, side = THREE.FrontSide) {
  return new THREE.MeshBasicMaterial({
    map, color, opacity, side, transparent: true, blending: THREE.AdditiveBlending,
    depthWrite: false, fog: false, toneMapped: false,
  });
}

function haloMaterial(map, color, opacity) {
  return new THREE.SpriteMaterial({
    map, color, opacity, transparent: true, blending: THREE.AdditiveBlending,
    depthWrite: false, fog: false, toneMapped: false,
  });
}

/** Build every shared geometry, texture and material once. */
function createAssets() {
  const haloTexture = makeHaloTexture();
  const discTexture = makeDiscTexture();
  const shaftTexture = makeShaftTexture();
  const ringTexture = makeRingTexture();

  // Lit parts glow faintly in their own colour so the models never sink into the night.
  const litMaterial = new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.5, metalness: 0, emissive: 0xffffff, emissiveIntensity: 0.34,
  });
  litMaterial.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      '#include <emissivemap_fragment>\n\ttotalEmissiveRadiance *= vColor.rgb;',
    );
  };
  const glowMaterial = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });

  const flat = new THREE.PlaneGeometry(1, 1);
  flat.rotateX(-HALF_PI);                         // lies on the ground, facing up
  const upright = new THREE.PlaneGeometry(1, 1);
  upright.translate(0, 0.5, 0);                   // stands on its lower edge

  const loot = {};
  const lit = createModelBuilder();
  const glow = createModelBuilder();
  for (const kind of LOOT_KINDS) {
    const look = LOOK[kind];
    MODEL_BUILDERS[kind](lit, glow);
    loot[kind] = {
      lit: lit.build(),
      glow: glow.build(),
      disc: additive(discTexture, look.color, look.power ? 0.85 : 0.7),
      shaft: additive(shaftTexture, look.color, look.power ? 1 : 0.9, THREE.DoubleSide),
      halo: haloMaterial(haloTexture, look.color, look.power ? 0.65 : 0.5),
    };
  }

  buildCrate(lit, glow);
  const crate = { lit: lit.build(), accent: glow.build(), stencil: makeStencilGeometry(), kinds: {} };
  for (const key in CRATE_LOOK) {
    const color = CRATE_LOOK[key].color;
    crate.kinds[key] = {
      accent: new THREE.MeshBasicMaterial({ color, toneMapped: false }),
      stencil: new THREE.MeshBasicMaterial({
        map: makeStencilTexture(key === 'weapon'), color, transparent: true, depthWrite: false, toneMapped: false,
        polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
      }),
      ring: additive(ringTexture, color, 0.85),
      beacon: additive(shaftTexture, color, 1, THREE.DoubleSide),
      halo: haloMaterial(haloTexture, color, 0.9),
    };
  }

  return { litMaterial, glowMaterial, flat, upright, loot, crate };
}

// ---------------------------------------------------------------------------------------------------
// System
// ---------------------------------------------------------------------------------------------------

export function createPickups(ctx) {
  const cfg = ctx.config.pickups;
  const events = ctx.events;
  const assets = createAssets();

  /** Active loot and crates: { kind, pos }. Read by the HUD radar and the effects. */
  const list = [];
  /** Running power-ups: { kind, timeLeft, duration }. */
  const powerups = [];
  const powerState = {
    double: { kind: 'double', timeLeft: 0, duration: cfg.doubleDuration },
    infinite: { kind: 'infinite', timeLeft: 0, duration: cfg.infiniteDuration },
  };

  const eventPos = new THREE.Vector3();          // scratch position for event payloads
  const settlePos = { x: 0, z: 0 };
  let clock = 0;                                 // seconds of update() time, drives shared pulses
  let crateSerial = 0;                           // age order of crates

  // ---- pools -------------------------------------------------------------------------------
  const loot = [];
  const firstLook = assets.loot[LOOT_KINDS[0]];
  for (let i = 0; i < cfg.maxOnGround; i++) {
    const root = new THREE.Group();
    root.visible = false;
    const disc = new THREE.Mesh(assets.flat, firstLook.disc);
    disc.position.y = GROUND_LIFT;
    const shaft = new THREE.Mesh(assets.upright, firstLook.shaft);
    const spinner = new THREE.Group();
    const lit = new THREE.Mesh(firstLook.lit, assets.litMaterial);
    const glow = new THREE.Mesh(firstLook.glow, assets.glowMaterial);
    lit.matrixAutoUpdate = false;                // both sit at the spinner's origin for good
    glow.matrixAutoUpdate = false;
    spinner.add(lit, glow);
    const halo = new THREE.Sprite(firstLook.halo);
    root.add(disc, shaft, spinner, halo);
    ctx.scene.add(root);
    loot.push({
      kind: LOOT_KINDS[0], pos: new THREE.Vector3(), active: false,
      age: 0, life: 0, phase: 0, blink: 0, pull: 0, hopping: false, hinted: false,
      fromX: 0, fromZ: 0, toX: 0, toZ: 0,
      root, disc, shaft, spinner, lit, glow, halo,
    });
  }

  const crates = [];
  const firstCrate = assets.crate.kinds.supply;
  for (let i = 0; i < MAX_CRATES; i++) {
    const root = new THREE.Group();
    root.visible = false;
    const model = new THREE.Group();
    const body = new THREE.Mesh(assets.crate.lit, assets.litMaterial);
    body.castShadow = true;
    const accent = new THREE.Mesh(assets.crate.accent, firstCrate.accent);
    const stencil = new THREE.Mesh(assets.crate.stencil, firstCrate.stencil);
    body.matrixAutoUpdate = false;
    accent.matrixAutoUpdate = false;
    stencil.matrixAutoUpdate = false;
    const lamp = new THREE.Sprite(firstCrate.halo);
    lamp.position.y = CRATE_HEIGHT + 0.12;
    model.add(body, accent, stencil, lamp);
    const ring = new THREE.Mesh(assets.flat, firstCrate.ring);
    ring.position.y = GROUND_LIFT;
    const beacon = new THREE.Mesh(assets.upright, firstCrate.beacon);
    root.add(model, ring, beacon);
    ctx.scene.add(root);
    crates.push({
      kind: 'crate', pos: new THREE.Vector3(), active: false,
      weaponId: null, state: FALLING, t: 0, yaw: 0, serial: 0,
      root, model, accent, stencil, lamp, ring, beacon,
    });
  }

  // One hidden sample of every model and of every material. The game's shader warm-up shows all
  // hidden objects for one throwaway frame, so nothing is left to compile or to upload when a
  // drop or a crate first appears in the middle of a fight, nor after the renderer has changed
  // its set-up (shadows switched off, a restored context).
  const samples = new THREE.Group();
  samples.visible = false;
  samples.position.y = -20;                      // under the ground
  samples.scale.setScalar(0.01);
  for (const kind of LOOT_KINDS) {
    const look = assets.loot[kind];
    samples.add(
      new THREE.Mesh(look.lit, assets.litMaterial), new THREE.Mesh(look.glow, assets.glowMaterial),
      new THREE.Mesh(assets.flat, look.disc), new THREE.Mesh(assets.upright, look.shaft), new THREE.Sprite(look.halo),
    );
  }
  for (const key in assets.crate.kinds) {
    const look = assets.crate.kinds[key];
    samples.add(
      new THREE.Mesh(assets.crate.accent, look.accent), new THREE.Mesh(assets.crate.stencil, look.stencil),
      new THREE.Mesh(assets.flat, look.ring), new THREE.Mesh(assets.upright, look.beacon), new THREE.Sprite(look.halo),
    );
  }
  ctx.scene.add(samples);

  function removeFromList(record) {
    const i = list.indexOf(record);
    if (i < 0) return;
    list[i] = list[list.length - 1];
    list.pop();
  }

  // ---- what the player can use right now ---------------------------------------------------
  function ammoWanted() {
    const slots = ctx.weapons && ctx.weapons.slots;
    if (!Array.isArray(slots)) return true;
    for (let i = 0; i < slots.length; i++) {
      const s = slots[i];
      if (s && s.unlocked && s.def && Number.isFinite(s.def.reserveMax) && s.reserve < s.def.reserveMax) return true;
    }
    return false;
  }

  /** False while collecting `kind` would do nothing: such loot is neither dropped nor used up. */
  function isUseful(kind) {
    if (kind === 'health') {
      const player = ctx.player;
      return !player || !(player.health >= player.maxHealth - HEALTH_FULL_SLACK);
    }
    if (kind === 'grenade') {
      const weapons = ctx.weapons;
      return !weapons || !(weapons.grenades >= ctx.config.grenade.max);
    }
    if (kind === 'ammo') return ammoWanted();
    return true;
  }

  function isUnlocked(weaponId) {
    const slots = ctx.weapons && ctx.weapons.slots;
    if (!Array.isArray(slots)) return false;
    for (let i = 0; i < slots.length; i++) {
      if (slots[i] && slots[i].id === weaponId) return !!slots[i].unlocked;
    }
    return true;                                 // not a weapon the player can carry
  }

  // ---- power-ups ---------------------------------------------------------------------------
  function syncPowerFlags() {
    api.damageMultiplier = powerState.double.timeLeft > 0 ? 2 : 1;
    api.infiniteAmmo = powerState.infinite.timeLeft > 0;
  }

  /** Start a power-up, or restart its timer when it is already running (it never stacks). */
  function startPowerup(kind) {
    const p = powerState[kind];
    p.duration = kind === 'double' ? cfg.doubleDuration : cfg.infiniteDuration;
    p.timeLeft = p.duration;
    if (powerups.indexOf(p) < 0) powerups.push(p);
    syncPowerFlags();
    events.emit('powerup:start', { kind, duration: p.duration });
  }

  function updatePowerups(dt) {
    for (let i = powerups.length - 1; i >= 0; i--) {
      const p = powerups[i];
      if (!p) continue;                          // a powerup:end listener reset the game
      p.timeLeft -= dt;
      if (p.timeLeft > 0) continue;
      p.timeLeft = 0;
      powerups[i] = powerups[powerups.length - 1];
      powerups.pop();
      syncPowerFlags();
      events.emit('powerup:end', { kind: p.kind });
    }
  }

  // ---- loot --------------------------------------------------------------------------------
  /** Keep a drop inside the arena and out of solid obstacles. Works on settlePos. */
  function settle(x, z) {
    settlePos.x = x;
    settlePos.z = z;
    const world = ctx.world;
    if (!world) return;
    const bounds = world.bounds;
    const colliders = world.colliders;
    for (let pass = 0; pass < 4; pass++) {
      let moved = false;
      if (bounds) {
        settlePos.x = clamp(settlePos.x, bounds.minX + DROP_MARGIN, bounds.maxX - DROP_MARGIN);
        settlePos.z = clamp(settlePos.z, bounds.minZ + DROP_MARGIN, bounds.maxZ - DROP_MARGIN);
      }
      if (colliders) {
        for (let i = 0; i < colliders.length; i++) {
          const c = colliders[i];
          if (c.solid && c.active && resolveCircleAABB(settlePos, DROP_RADIUS, c)) moved = true;
        }
      }
      if (!moved) break;
    }
  }

  function removeLoot(p) {
    p.active = false;
    p.root.visible = false;
    removeFromList(p);
  }

  /**
   * A free pool slot. The pool holds exactly maxOnGround pieces; a guaranteed drop (`force`)
   * replaces the piece closest to expiring, ordinary loot before power-ups.
   */
  function takeLootSlot(force) {
    let oldest = null;
    for (let i = 0; i < loot.length; i++) {
      const p = loot[i];
      if (!p.active) return p;
      if (!oldest || (LOOK[p.kind].power !== LOOK[oldest.kind].power ? !LOOK[p.kind].power : p.life < oldest.life)) oldest = p;
    }
    if (!force || !oldest) return null;
    removeLoot(oldest);
    return oldest;
  }

  /**
   * Put a piece of loot on the ground near (x, z); it hops there from (fromX, fromZ).
   * Returns the record, or null when the ground is full (and `force` is not set) or `kind` is
   * no loot at all (see usable()).
   */
  function dropLoot(kind, x, z, fromX = x, fromZ = z, force = false) {
    const look = LOOK[kind];
    if (!look) return null;
    const p = takeLootSlot(force);
    if (!p) return null;
    const visuals = assets.loot[kind];
    settle(x, z);

    p.kind = kind;
    p.active = true;
    p.age = 0;
    p.life = cfg.lifetime;
    p.phase = Math.random() * TAU;
    p.blink = 0;
    p.pull = 0;
    p.hopping = true;
    p.hinted = false;
    p.fromX = fromX;
    p.fromZ = fromZ;
    p.toX = settlePos.x;
    p.toZ = settlePos.z;
    p.pos.set(fromX, HOVER_HEIGHT, fromZ);

    p.lit.geometry = visuals.lit;
    p.glow.geometry = visuals.glow;
    p.disc.material = visuals.disc;
    p.shaft.material = visuals.shaft;
    p.halo.material = visuals.halo;
    p.disc.scale.setScalar(look.disc * 2);
    p.shaft.scale.set(look.power ? 1.6 : 1.2, look.shaft, 1);
    p.spinner.scale.setScalar(0.001);
    p.root.position.set(fromX, 0, fromZ);
    p.root.visible = true;
    list.push(p);
    animateLoot(p);

    eventPos.copy(p.pos);
    events.emit('pickup:spawn', { kind, position: eventPos });
    return p;
  }

  /** Pose a piece of loot for its current age and position. */
  function animateLoot(p) {
    const look = LOOK[p.kind];
    let lift = 0;
    if (p.hopping) {
      const k = Math.min(1, p.age / HOP_TIME);
      const ease = 1 - (1 - k) * (1 - k);
      p.pos.x = p.fromX + (p.toX - p.fromX) * ease;
      p.pos.z = p.fromZ + (p.toZ - p.fromZ) * ease;
      lift = HOP_HEIGHT * 4 * k * (1 - k);
      if (k >= 1) p.hopping = false;
    }
    p.pos.y = HOVER_HEIGHT + lift + Math.sin(p.phase + p.age * 2.4) * BOB_HEIGHT;
    p.root.position.set(p.pos.x, 0, p.pos.z);

    // Scale-in with a little overshoot (ease-out-back).
    const k = Math.min(1, p.age / POP_TIME) - 1;
    const pop = 1 + 2.70158 * k * k * k + 1.70158 * k * k;
    const throb = look.power ? 1 + 0.07 * Math.sin(p.age * 6) : 1;
    p.spinner.position.y = p.pos.y;
    p.spinner.scale.setScalar(Math.max(0.001, pop * throb));
    p.halo.position.y = p.pos.y;
    p.halo.scale.setScalar(look.halo * pop * (1 + 0.12 * Math.sin(p.phase + p.age * 5)));
    p.disc.scale.setScalar(look.disc * 2 * (1 + 0.06 * Math.sin(p.phase + p.age * 3.2)));

    const cam = ctx.camera.position;
    const toCamera = Math.atan2(cam.x - p.pos.x, cam.z - p.pos.z);
    p.shaft.rotation.y = toCamera;               // upright billboard
    // A flat symbol would vanish edge-on: it keeps facing the viewer and only sways.
    p.spinner.rotation.y = look.faceCamera ? toCamera + 0.6 * Math.sin(p.age * look.spin) : p.phase + p.age * look.spin;

    p.root.visible = p.life >= BLINK_TIME || p.blink % 1 < 0.6;
  }

  function collectLoot(p) {
    const kind = p.kind;
    eventPos.copy(p.pos);
    removeLoot(p);                               // gone first: whatever happens below, it is used once
    // The label is worded here, in the language in use as the loot is taken; `word` words it again
    // for whoever still shows it when the language changes.
    let word;
    if (kind === 'ammo') {
      ctx.weapons.addAmmo(cfg.ammoFraction);
      word = () => t('game.loot.ammo');
    } else if (kind === 'health') {
      const healed = ctx.player.heal(cfg.healthAmount);
      const n = Math.max(1, Math.round(typeof healed === 'number' ? healed : cfg.healthAmount));
      word = () => t('game.loot.health', { n });
    } else if (kind === 'grenade') {
      ctx.weapons.addGrenades(1);
      word = () => t('game.loot.grenade');
    } else {
      startPowerup(kind);
      const key = kind === 'double' ? 'game.loot.double' : 'game.loot.infinite';
      word = () => t(key);
    }
    events.emit('pickup:collect', { kind, position: eventPos, label: word(), word });
  }

  function updateLoot(dt, collecting) {
    const player = ctx.player;
    for (let i = 0; i < loot.length; i++) {
      const p = loot[i];
      if (!p.active) continue;
      p.age += dt;
      p.life -= dt;
      if (p.life <= 0) { removeLoot(p); continue; }
      // Blink faster and faster before it disappears: 2.5 → 7.5 flashes a second.
      if (p.life < BLINK_TIME) p.blink += dt * (7.5 - 5 * p.life / BLINK_TIME);

      if (collecting && !p.hopping) {
        const dx = player.pos.x - p.pos.x;
        const dz = player.pos.z - p.pos.z;
        const dist = Math.sqrt(dx * dx + dz * dz);
        if (!isUseful(p.kind)) {
          // Left lying for later; say why, once, when the player walks into it.
          p.pull = 0;
          if (dist < cfg.collectRadius && !p.hinted) {
            p.hinted = true;
            const key = FULL_HINT[p.kind];
            const word = () => t(key);
            events.emit('ui:notify', { text: word(), tone: 'info', word });
            if (!p.active) continue;             // a listener reset the game
          }
        } else if (dist < cfg.collectRadius) {
          collectLoot(p);
          continue;
        } else if (dist < cfg.magnetRadius) {
          p.pull = Math.min(MAGNET_SPEED_MAX, (p.pull || MAGNET_SPEED) + MAGNET_ACCEL * dt);
          const step = Math.min(p.pull * dt, dist);
          p.pos.x += (dx / dist) * step;
          p.pos.z += (dz / dist) * step;
          if (dist - step < cfg.collectRadius) { collectLoot(p); continue; }
        } else {
          p.pull = 0;
        }
      }
      animateLoot(p);
    }
  }

  /**
   * Ammo in place of loot the player cannot use right now, and nothing at all (null) when ammo
   * is no use either: only the pistol so far, with its endless reserve, or every reserve full.
   */
  function usable(kind) {
    if (isUseful(kind)) return kind;
    return kind !== 'ammo' && isUseful('ammo') ? 'ammo' : null;
  }

  function rollKind() {
    const kind = weightedPick(ctx.rng, cfg.dropTable);
    return usable(LOOK[kind] ? kind : 'ammo');
  }

  function onZombieKilled(e) {
    if (!e) return;
    // The campaign has no random drops: what lies on its road was put there by the level.
    if (ctx.game === 'campaign') return;
    const zombie = e.zombie;
    const at = e.position || (zombie && zombie.pos);
    if (!at) return;
    const type = e.type || (zombie && zombie.type);
    const def = ctx.config.zombies[type];
    if (def && def.boss) {
      // A boss bursts into a ring of guaranteed loot, one power-up included. A place in the ring
      // stays empty when the player could use neither its piece nor ammo.
      const turn = ctx.rng() * TAU;
      for (let i = 0; i < BOSS_LOOT.length; i++) {
        let kind = BOSS_LOOT[i];
        if (kind === 'power') kind = ctx.rng() < 0.5 ? 'double' : 'infinite';
        else kind = usable(kind);
        const a = turn + (i / BOSS_LOOT.length) * TAU;
        dropLoot(kind, at.x + Math.sin(a) * BOSS_SCATTER, at.z + Math.cos(a) * BOSS_SCATTER, at.x, at.z, true);
      }
    } else if (type === 'brute') {
      dropLoot(rollKind(), at.x, at.z, at.x, at.z, true);
    } else if (ctx.rng() < cfg.dropChance) {
      dropLoot(rollKind(), at.x, at.z);
    }
  }

  // ---- crates ------------------------------------------------------------------------------
  function removeCrate(c) {
    c.active = false;
    c.root.visible = false;
    removeFromList(c);
  }

  /**
   * A free landing spot: random among those at a comfortable distance from the player,
   * otherwise any that is far enough, otherwise the farthest one. Null when all are taken.
   */
  function chooseCrateSpot() {
    const spots = ctx.world && ctx.world.crateSpots;
    if (!spots) return null;
    const player = ctx.player;
    let near = null;
    let nearCount = 0;
    let far = null;
    let farCount = 0;
    let farthest = null;
    let farthestDist = -1;
    for (let i = 0; i < spots.length; i++) {
      const s = spots[i];
      let taken = false;
      for (let j = 0; j < crates.length; j++) {
        const c = crates[j];
        if (c.active && Math.abs(c.pos.x - s.x) < 1 && Math.abs(c.pos.z - s.z) < 1) { taken = true; break; }
      }
      if (taken) continue;
      const dist = player && player.pos ? Math.hypot(s.x - player.pos.x, s.z - player.pos.z) : CRATE_MIN_PLAYER_DIST;
      if (dist > farthestDist) { farthestDist = dist; farthest = s; }
      if (dist < CRATE_MIN_PLAYER_DIST) continue;
      // Reservoir sampling: every candidate ends up equally likely without building a list.
      if (ctx.rng() * ++farCount < 1) far = s;
      if (dist <= CRATE_NEAR_DIST && ctx.rng() * ++nearCount < 1) near = s;
    }
    return near || far || farthest;
  }

  /**
   * Air-drop a crate. `weaponId` makes it a weapon crate, null a supply crate.
   * At most MAX_CRATES wait on the field: surplus supplies are skipped, a weapon crate takes
   * the place of the oldest supply crate, and weapon crates are never thrown away.
   */
  function dropCrate(weaponId) {
    let slot = null;
    let oldestSupply = null;
    for (let i = 0; i < crates.length; i++) {
      const c = crates[i];
      if (!c.active) { slot = c; break; }
      if (!c.weaponId && (!oldestSupply || c.serial < oldestSupply.serial)) oldestSupply = c;
    }
    if (!slot && !(weaponId && oldestSupply)) return null;
    const spot = chooseCrateSpot();
    if (!spot) return null;
    if (!slot) {
      slot = oldestSupply;
      removeCrate(slot);
    }

    const visuals = assets.crate.kinds[weaponId ? 'weapon' : 'supply'];
    const c = slot;
    c.active = true;
    c.weaponId = weaponId || null;
    c.state = FALLING;
    c.t = 0;
    c.yaw = (Math.random() - 0.5) * 0.9;
    c.serial = ++crateSerial;
    c.pos.set(spot.x, CRATE_FALL_HEIGHT, spot.z);
    c.accent.material = visuals.accent;
    c.stencil.material = visuals.stencil;
    c.lamp.material = visuals.halo;
    c.ring.material = visuals.ring;
    c.beacon.material = visuals.beacon;
    c.root.position.set(spot.x, 0, spot.z);
    c.root.visible = true;
    list.push(c);
    animateCrate(c);

    const known = !!weaponId && !!ctx.config.weapons[weaponId];
    const word = known
      ? () => t('game.drop.weapon', { name: t(`common.weapon.${weaponId}`) })
      : () => t('game.drop.supply');
    events.emit('ui:notify', { text: word(), tone: 'good', word });
    return c;
  }

  function animateCrate(c) {
    const falling = c.state === FALLING;
    const k = falling ? Math.min(1, c.t / CRATE_FALL_TIME) : 1;
    const model = c.model;
    if (falling) {
      // Released high up and accelerating; it tumbles a little and straightens before impact.
      c.pos.y = CRATE_FALL_HEIGHT * (1 - k * k);
      model.rotation.set(0.22 * (1 - k) * Math.sin(c.t * 7), c.yaw + (1 - k) * 2.4, 0.3 * (1 - k) * Math.cos(c.t * 5.3));
      model.scale.setScalar(1);
    } else {
      // Impact: squash, then a quick damped rebound.
      c.pos.y = 0;
      const squash = c.t < 0.7 ? 0.2 * Math.exp(-7 * c.t) * Math.cos(c.t * 24) : 0;
      model.rotation.set(0, c.yaw, 0);
      model.scale.set(1 + squash * 0.5, 1 - squash, 1 + squash * 0.5);
    }
    model.position.y = c.pos.y;

    const pulse = 0.5 + 0.5 * Math.sin(clock * 4.2);
    c.lamp.scale.setScalar(falling ? 1.6 : 1.2 + 0.9 * pulse);
    // The landing zone closes in while the crate falls, then turns slowly.
    c.ring.scale.setScalar(cfg.crateCollectRadius * 2 * (falling ? 1.9 - 0.9 * k : 1 + 0.04 * pulse));
    c.ring.rotation.y = falling ? c.t * 3.5 : c.t * 0.7;
    const cam = ctx.camera.position;
    c.beacon.rotation.y = Math.atan2(cam.x - c.pos.x, cam.z - c.pos.z);
    c.beacon.scale.set(BEACON_WIDTH * (falling ? 0.45 : 0.75 + 0.5 * pulse), BEACON_HEIGHT, 1);
  }

  /** What a supply crate holds: every reserve full, a grenade, some health. Returns what it gave. */
  function giveSupplies() {
    const weapons = ctx.weapons;
    const ammo = weapons.addAmmo(1);
    const grenades = weapons.addGrenades(1);
    const healed = ctx.player.heal(CRATE_HEAL);
    return { ammo, grenade: grenades > 0, health: healed >= 0.5 ? Math.round(healed) : 0 };
  }

  /** Each thing a crate gave, in the table's own words, each after its separator. */
  function suppliesWords(given) {
    const separator = t('game.crate.separator');
    let label = '';
    if (given.ammo) label += separator + t('game.crate.ammo');
    if (given.grenade) label += separator + t('game.crate.grenade');
    if (given.health) label += separator + t('game.crate.health', { n: given.health });
    return label;
  }

  function collectCrate(c) {
    const weaponId = c.weaponId;
    eventPos.set(c.pos.x, CRATE_HEIGHT / 2, c.pos.z);
    removeCrate(c);
    const weapons = ctx.weapons;
    const def = weaponId ? ctx.config.weapons[weaponId] : null;
    const name = () => t('game.crate.weapon', { name: def ? t(`common.weapon.${weaponId}`) : weaponId });
    if (def && def.crateWithSupplies && !isUnlocked(weaponId)) {
      // A later gun's crate comes after a wave that always brought a supply crate, and brings those
      // supplies too: for what the player had before, as the new gun comes with its own reserve.
      const given = giveSupplies();
      weapons.unlock(weaponId);
      const word = () => name() + suppliesWords(given);
      events.emit('pickup:collect', { kind: 'crate', position: eventPos, weaponId, label: word(), word });
      return;
    }
    if (weaponId && weapons.unlock(weaponId)) {
      events.emit('pickup:collect', { kind: 'crate', position: eventPos, weaponId, label: name(), word: name });
      return;
    }
    // What the crate is, then each thing it gave.
    const given = giveSupplies();
    const word = () => t('game.crate.supply') + suppliesWords(given);
    events.emit('pickup:collect', { kind: 'crate', position: eventPos, label: word(), word });
  }

  function updateCrates(dt, collecting) {
    const player = ctx.player;
    for (let i = 0; i < crates.length; i++) {
      const c = crates[i];
      if (!c.active) continue;
      c.t += dt;
      if (c.state === FALLING && c.t >= CRATE_FALL_TIME) {
        c.state = LANDED;
        c.t = 0;
        c.pos.y = 0;
        // Reported at touchdown (dust and the landing thud key off this), at the crate's centre.
        eventPos.set(c.pos.x, CRATE_HEIGHT / 2, c.pos.z);
        events.emit('pickup:spawn', { kind: 'crate', position: eventPos });
        if (!c.active) continue;                 // a listener reset the game
      }
      if (collecting && c.state === LANDED) {
        const dx = player.pos.x - c.pos.x;
        const dz = player.pos.z - c.pos.z;
        if (dx * dx + dz * dz < cfg.crateCollectRadius * cfg.crateCollectRadius) { collectCrate(c); continue; }
      }
      animateCrate(c);
    }
  }

  /** The weapon a crate should bring after `wave`: the oldest one that is due and neither owned nor waiting in a crate. */
  function weaponDue(wave) {
    const table = ctx.config.waves.weaponCrateAfterWave;
    let due = null;
    let dueWave = Infinity;
    for (const key in table) {
      const w = Number(key);
      const id = table[key];
      if (!(w <= wave) || w >= dueWave || isUnlocked(id)) continue;
      let waiting = false;
      for (let i = 0; i < crates.length; i++) {
        if (crates[i].active && crates[i].weaponId === id) { waiting = true; break; }
      }
      if (waiting) continue;
      due = id;
      dueWave = w;
    }
    return due;
  }

  function onWaveClear(e) {
    if (!e) return;
    dropCrate(weaponDue(e.wave));
  }

  // ---- public API --------------------------------------------------------------------------
  /** Remove all loot and crates and end every power-up silently (new run). */
  function reset() {
    for (let i = 0; i < loot.length; i++) {
      loot[i].active = false;
      loot[i].root.visible = false;
    }
    for (let i = 0; i < crates.length; i++) {
      crates[i].active = false;
      crates[i].root.visible = false;
    }
    list.length = 0;
    powerups.length = 0;
    powerState.double.timeLeft = 0;
    powerState.infinite.timeLeft = 0;
    syncPowerFlags();
  }

  function update(dt) {
    if (!(dt > 0)) dt = 0;
    clock += dt;
    updatePowerups(dt);
    const player = ctx.player;
    const collecting = ctx.state.mode === 'playing' && !!player && !!player.alive && !!player.pos;
    updateLoot(dt, collecting);
    updateCrates(dt, collecting);
  }

  const api = {
    damageMultiplier: 1,
    infiniteAmmo: false,
    powerups,
    list,
    reset,
    update,
    /** Place a piece of loot by hand (debugging and tests): kind, x, z → record or null. */
    spawn: (kind, x, z) => dropLoot(kind, x, z),
    /** Air-drop a crate by hand: a weapon id, or null for supplies → record or null. */
    spawnCrate: (weaponId = null) => dropCrate(weaponId),
  };

  events.on('zombie:killed', onZombieKilled);
  events.on('wave:clear', onWaveClear);

  return api;
}
