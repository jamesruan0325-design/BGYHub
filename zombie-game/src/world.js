// The arena: a derelict roadside petrol station compound at night ("废弃加油站之夜").
//
// Everything static lives here: ground, perimeter, props, lights, sky, fog and the ambient
// animation, plus the collider list the rest of the game plays against.
//
// Layout (top view, +X = east, +Z = south, the arena is ±45 m):
//
//        NW  water tower + dead trees (moonlit, dark)     NE  container yard (sodium lamp)
//                         shop  (z -17..-11)
//                        canopy + pumps (origin)
//        W   wreck on blocks, tyres                        E   fuel tanker
//        ──────────────── road, z 20..30, gates in the east and west walls ────────────────
//        SW  dumpsters, tyres, pallets, crates             SE  bus wreck + crashed cars
//
// Rules the layout obeys (the nav grid and the big zombies depend on them): every collider is an
// axis-aligned box, gaps between solid obstacles are either 0 or at least 3 m, and a 4 m ring
// along the inside of the perimeter stays free.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32, rayAABB, TAU } from './mathutil.js';

// ---------------------------------------------------------------------------------------
// Mood
// ---------------------------------------------------------------------------------------

export const CJK_FONT = '"PingFang SC","Microsoft YaHei","Noto Sans CJK SC","Noto Sans SC","Source Han Sans SC","WenQuanYi Zen Hei","WenQuanYi Micro Hei",sans-serif';

/** Fog colour = horizon colour of the sky, so distant geometry melts into the sky instead of a void. */
const FOG_COLOR = 0x333e45;
const FOG_DENSITY = 0.0125;
const SKY_ZENITH = 0x0b1424;
const MOON_LIGHT = 0xb8cdf0;
export const SODIUM = 0xffa64e;
export const TUBE_WHITE = 0xffe6bd;

/** Compass bearing of the moon (north-west) and its two elevations: the disc hangs low so it is
 *  in view over the water tower, the light comes from a little higher so shadows stay short. */
const MOON_AZIMUTH_X = -0.5;
const MOON_AZIMUTH_Z = -0.866;
const MOON_DISC_ELEVATION = 0.4;
const MOON_LIGHT_ELEVATION = 0.72;

const GROUND_SPAN = 100;     // metres covered by the painted ground map (centred on the origin)
const GROUND_EXTENT = 380;   // half-size of the ground quad; outside the map its edge texels repeat
const ROAD_Z0 = 20;
const ROAD_Z1 = 30;
const SKY_RADIUS = 390;      // just inside the camera's far plane (400), outside everything else
const ANISOTROPY = 8;        // filter taps on the surfaces seen at grazing angles
const ANISOTROPY_LOW = 2;    // ...on the low preset and on phones, where eight cost more than they show

const HUBCAP = 0x6f767b;

export const TINT = {
  concrete: 0xa9a79f, concreteDark: 0x6f6e69, concreteLight: 0xc4c2b8,
  steel: 0x4f565c, steelDark: 0x2b3034, rust: 0x7a4a2c, rustDark: 0x55341f,
  rubber: 0x1b1c1e, glass: 0x10161c, chrome: 0x9aa2a8,
  bark: 0x39322b, barkLight: 0x4b443b,
  wood: 0xb39b78, woodDark: 0x7d6a50,
  white: 0xd2d4d0, red: 0xa32b22, yellow: 0xc7a233, teal: 0x2c6e73, blue: 0x2f5488, green: 0x2f5a3c,
};

// ---------------------------------------------------------------------------------------
// Canvas textures
// ---------------------------------------------------------------------------------------

export function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

export function toTexture(canvas, { srgb = true, repeat = false, anisotropy = 1 } = {}) {
  const t = new THREE.CanvasTexture(canvas);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) { t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.RepeatWrapping; }
  t.anisotropy = anisotropy;
  return t;
}

export function softBlob(g, x, y, r, rgb, a) {
  const grad = g.createRadialGradient(x, y, 0, x, y, r);
  grad.addColorStop(0, `rgba(${rgb},${a})`);
  grad.addColorStop(1, `rgba(${rgb},0)`);
  g.fillStyle = grad;
  g.fillRect(x - r, y - r, r * 2, r * 2);
}

/** Calls draw(dx, dy) for every copy needed so a shape of radius r at (x, y) tiles seamlessly. */
function wrapped(x, y, r, size, draw) {
  for (let ox = -1; ox <= 1; ox++) {
    if ((ox < 0 && x + r < size) || (ox > 0 && x - r > 0)) continue;
    for (let oy = -1; oy <= 1; oy++) {
      if ((oy < 0 && y + r < size) || (oy > 0 && y - r > 0)) continue;
      draw(ox * size, oy * size);
    }
  }
}

/** Fine aggregate grain, tiled over the whole ground: bump height and albedo modulation in one map. */
function paintGrain() {
  const size = 512;
  const c = makeCanvas(size, size);
  const g = c.getContext('2d');
  const rnd = mulberry32(7);
  g.fillStyle = '#808080';
  g.fillRect(0, 0, size, size);
  for (let i = 0; i < 46; i++) {
    const x = rnd() * size;
    const y = rnd() * size;
    const r = 30 + rnd() * 60;
    const rgb = rnd() < 0.5 ? '96,96,96' : '160,160,160';
    const a = 0.1 + rnd() * 0.1;
    wrapped(x, y, r, size, (dx, dy) => softBlob(g, x + dx, y + dy, r, rgb, a));
  }
  for (let i = 0; i < 30000; i++) {
    const x = Math.floor(rnd() * size);
    const y = Math.floor(rnd() * size);
    const s = 1 + Math.floor(rnd() * rnd() * 4);
    const v = rnd() < 0.55 ? 40 + rnd() * 70 : 150 + rnd() * 100;
    g.fillStyle = `rgba(${v | 0},${v | 0},${v | 0},${0.25 + rnd() * 0.5})`;
    wrapped(x, y, s, size, (dx, dy) => g.fillRect(x + dx, y + dy, s, s));
  }
  return c;
}

/** Weathered cast concrete; one tile is 4 × 4 m. Kept light so vertex colours can tint it. */
function paintConcrete() {
  const size = 512;
  const c = makeCanvas(size, size);
  const g = c.getContext('2d');
  const rnd = mulberry32(11);
  g.fillStyle = '#c2c0b8';
  g.fillRect(0, 0, size, size);
  for (let i = 0; i < 90; i++) {
    const x = rnd() * size;
    const y = rnd() * size;
    const r = 20 + rnd() * 70;
    const rgb = rnd() < 0.55 ? '120,118,110' : '226,224,214';
    const a = 0.08 + rnd() * 0.14;
    wrapped(x, y, r, size, (dx, dy) => softBlob(g, x + dx, y + dy, r, rgb, a));
  }
  for (let i = 0; i < 9000; i++) {
    const v = rnd() < 0.6 ? 90 + rnd() * 50 : 215 + rnd() * 30;
    g.fillStyle = `rgba(${v | 0},${v | 0},${(v * 0.97) | 0},${0.12 + rnd() * 0.25})`;
    g.fillRect(rnd() * size, rnd() * size, 1 + rnd() * 2, 1 + rnd() * 2);
  }
  // Rain streaks running down from the top edge and from the formwork seams.
  for (let i = 0; i < 14; i++) {
    // A streak is a bundle of hair-thin runs scattered around a centre line, so its edges stay soft.
    const x = rnd() * size;
    const y0 = rnd() < 0.6 ? 0 : (rnd() < 0.5 ? 170 : 340);
    const len = 90 + rnd() * 240;
    const w = 8 + rnd() * 26;
    const a = 0.05 + rnd() * 0.07;
    for (let n = 0; n < 60; n++) {
      const off = (rnd() + rnd() + rnd() - 1.5) * w;
      const l = len * (0.35 + rnd() * 0.65);
      const grad = g.createLinearGradient(0, y0, 0, y0 + l);
      grad.addColorStop(0, `rgba(62,58,52,${a})`);
      grad.addColorStop(1, 'rgba(62,58,52,0)');
      g.fillStyle = grad;
      const sx = ((x + off) % size + size) % size;
      g.fillRect(sx, y0, 1.5, l);
    }
  }
  for (const y of [170, 340]) {
    g.fillStyle = 'rgba(60,58,54,0.55)';
    g.fillRect(0, y, size, 2);
    g.fillStyle = 'rgba(235,233,225,0.35)';
    g.fillRect(0, y + 2, size, 1);
  }
  g.strokeStyle = 'rgba(50,48,44,0.6)';
  g.lineWidth = 1.2;
  for (let i = 0; i < 4; i++) {
    let x = 40 + rnd() * (size - 80);
    let y = 20 + rnd() * (size - 200);
    g.beginPath();
    g.moveTo(x, y);
    for (let s = 0; s < 14; s++) {
      x += (rnd() - 0.5) * 22;
      y += 6 + rnd() * 12;
      g.lineTo(x, y);
    }
    g.stroke();
  }
  return c;
}

/** Corrugated sheet steel with rust; one tile is 2 × 2 m with 16 ribs. Light base, tinted per object. */
function paintCorrugated() {
  const size = 256;
  const c = makeCanvas(size, size);
  const g = c.getContext('2d');
  const rnd = mulberry32(13);
  for (let x = 0; x < size; x++) {
    const shade = 0.58 + 0.42 * (0.5 + 0.5 * Math.cos(((x % 16) / 16) * TAU));
    const v = Math.round(236 * shade);
    g.fillStyle = `rgb(${v},${v},${v})`;
    g.fillRect(x, 0, 1, size);
  }
  for (let i = 0; i < 46; i++) {
    const x = rnd() * size;
    const y = rnd() * size;
    const r = 8 + rnd() * 34;
    const a = 0.18 + rnd() * 0.32;
    wrapped(x, y, r, size, (dx, dy) => softBlob(g, x + dx, y + dy, r, '122,66,34', a));
  }
  for (let i = 0; i < 26; i++) {
    const x = rnd() * size;
    const y0 = rnd() * size;
    const len = 30 + rnd() * 120;
    const w = 2 + rnd() * 5;
    const grad = g.createLinearGradient(0, y0, 0, y0 + len);
    grad.addColorStop(0, `rgba(96,52,28,${0.3 + rnd() * 0.3})`);
    grad.addColorStop(1, 'rgba(96,52,28,0)');
    g.fillStyle = grad;
    wrapped(x, y0, len, size, (dx, dy) => g.fillRect(x + dx, y0 + dy, w, len));
  }
  for (let i = 0; i < 900; i++) {
    g.fillStyle = `rgba(40,30,24,${0.1 + rnd() * 0.25})`;
    g.fillRect(rnd() * size, rnd() * size, 1 + rnd() * 2, 1 + rnd() * 3);
  }
  return c;
}

/** Rough sawn planks running along U; one tile is 1.2 × 1.2 m (four boards). */
function paintWood() {
  const size = 256;
  const c = makeCanvas(size, size);
  const g = c.getContext('2d');
  const rnd = mulberry32(17);
  const boards = 4;
  const bh = size / boards;
  for (let b = 0; b < boards; b++) {
    const v = 0.78 + rnd() * 0.22;
    g.fillStyle = `rgb(${Math.round(214 * v)},${Math.round(196 * v)},${Math.round(168 * v)})`;
    g.fillRect(0, b * bh, size, bh);
    for (let i = 0; i < 70; i++) {
      const y = b * bh + 2 + rnd() * (bh - 4);
      const x = rnd() * size;
      const len = 30 + rnd() * 120;
      g.fillStyle = rnd() < 0.7 ? `rgba(84,62,40,${0.1 + rnd() * 0.22})` : `rgba(240,226,200,${0.08 + rnd() * 0.12})`;
      wrapped(x, y, len, size, (dx) => g.fillRect(x + dx, y, len, 1 + rnd()));
    }
    if (rnd() < 0.7) softBlob(g, 20 + rnd() * (size - 40), b * bh + bh / 2, 5 + rnd() * 5, '70,48,30', 0.6);
    g.fillStyle = 'rgba(30,22,16,0.85)';
    g.fillRect(0, b * bh, size, 2.5);
    g.fillStyle = 'rgba(40,36,34,0.8)';
    for (const x of [14, size - 14]) g.fillRect(x, b * bh + bh / 2 - 1.5, 3, 3);
  }
  return c;
}

/** Soft round falloff for lamp halos. */
function paintGlow() {
  const size = 128;
  const c = makeCanvas(size, size);
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.12, 'rgba(255,255,255,0.72)');
  grad.addColorStop(0.3, 'rgba(255,255,255,0.26)');
  grad.addColorStop(0.6, 'rgba(255,255,255,0.07)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  return c;
}

/** A tuft of dead grass (alpha cut-out): pale blades fanning out from the bottom centre. */
function paintTuft() {
  const w = 128;
  const h = 64;
  const c = makeCanvas(w, h);
  const g = c.getContext('2d');
  const rnd = mulberry32(99);
  g.lineCap = 'round';
  for (let i = 0; i < 46; i++) {
    const x0 = w / 2 + (rnd() - 0.5) * 44;
    const lean = (rnd() - 0.5) * 1.6;
    const len = 22 + rnd() * 38;
    const v = 170 + rnd() * 70;
    g.strokeStyle = `rgb(${v | 0},${(v * 0.94) | 0},${(v * 0.78) | 0})`;
    g.lineWidth = 2 + rnd() * 1.6;
    g.beginPath();
    g.moveTo(x0, h);
    g.quadraticCurveTo(x0 + lean * len * 0.25, h - len * 0.6, x0 + lean * len * 0.7, h - len);
    g.stroke();
  }
  return c;
}

/** One 1.6 m run of concertina wire (alpha cut-out), tiles along U. */
function paintWire() {
  const w = 256;
  const h = 64;
  const c = makeCanvas(w, h);
  const g = c.getContext('2d');
  g.strokeStyle = 'rgba(190,196,204,1)';
  g.lineWidth = 3;
  for (let i = -1; i < 5; i++) {
    g.beginPath();
    g.ellipse(i * 64 + 32, h / 2, 44, 25, 0, 0, TAU);
    g.stroke();
  }
  g.lineWidth = 2.5;
  for (let i = 0; i < 16; i++) {
    const x = i * 16 + 8;
    const y = h / 2 + Math.sin(i * 2.4) * 22;
    g.beginPath();
    g.moveTo(x - 4, y - 4); g.lineTo(x + 4, y + 4);
    g.moveTo(x + 4, y - 4); g.lineTo(x - 4, y + 4);
    g.stroke();
  }
  return c;
}

/** A 96 m run of forest edge as an alpha silhouette (white on transparent), tiles along U. */
function paintTreeline() {
  const w = 2048;
  const h = 256;
  const c = makeCanvas(w, h);
  const g = c.getContext('2d');
  const rnd = mulberry32(4242);
  g.fillStyle = '#fff';
  g.strokeStyle = '#fff';
  // Undergrowth: a periodic ragged band along the bottom.
  g.beginPath();
  g.moveTo(0, h);
  for (let x = 0; x <= w; x += 6) {
    const u = (x / w) * TAU;
    const y = 52 + 14 * Math.sin(u * 3 + 1) + 9 * Math.sin(u * 11 + 2) + 6 * Math.sin(u * 29) + 4 * Math.sin(u * 67 + 4);
    g.lineTo(x, h - y);
  }
  g.lineTo(w, h);
  g.fill();

  const conifer = (x, height, half) => {
    const tiers = 6;
    g.beginPath();
    g.moveTo(x, h - height);
    for (let t = 1; t <= tiers; t++) {
      const y = h - height + (height * t) / tiers;
      g.lineTo(x + half * (t / tiers), y);
      g.lineTo(x + half * (t / tiers) * 0.55, y);
    }
    for (let t = tiers; t >= 1; t--) {
      const y = h - height + (height * t) / tiers;
      g.lineTo(x - half * (t / tiers) * 0.55, y);
      g.lineTo(x - half * (t / tiers), y);
    }
    g.closePath();
    g.fill();
  };
  const branch = (x, y, ang, len, width, depth) => {
    const x1 = x + Math.cos(ang) * len;
    const y1 = y + Math.sin(ang) * len;
    g.lineWidth = width;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x1, y1);
    g.stroke();
    if (depth <= 0) return;
    const n = 2 + (rnd() < 0.4 ? 1 : 0);
    for (let i = 0; i < n; i++) branch(x1, y1, ang + (rnd() - 0.5) * 1.5, len * (0.55 + rnd() * 0.25), Math.max(1.2, width * 0.62), depth - 1);
  };
  for (let i = 0; i < 64; i++) {
    const x = rnd() * w;
    const isConifer = rnd() < 0.62;
    const height = 110 + rnd() * 130;
    const half = 18 + rnd() * 20;
    for (const dx of [-w, 0, w]) {
      if (x + dx < -80 || x + dx > w + 80) continue;
      if (isConifer) conifer(x + dx, height, half);
    }
    if (!isConifer && x > 80 && x < w - 80) branch(x, h - 30, -Math.PI / 2 + (rnd() - 0.5) * 0.2, height * 0.36, 6, 4);
  }
  return c;
}

// ---- ground ---------------------------------------------------------------------------

/** Palettes for the two ground layers: sRGB colour, and roughness (grey level = roughness × 255). */
const GROUND_COLOR = {
  dirt: '112,104,90', dirtDark: '86,79,68', dirtLight: '134,126,110', grass: '116,113,80', straw: '150,142,100',
  gravel: '126,123,114', gravelLight: '150,147,138',
  asphalt: '104,105,106', asphaltDark: '84,85,88', asphaltLight: '124,125,126', road: '97,98,100', patch: '72,73,77',
  concrete: '142,141,134', joint: '74,74,72', white: '212,212,202', yellow: '206,170,62',
  crack: '38,40,44', oil: '30,31,36', puddle: '46,52,62', blood: '92,24,20', soot: '24,24,27',
};
const grey = (v) => `${v},${v},${v}`;
const GROUND_ROUGH = {
  dirt: grey(246), dirtDark: grey(236), dirtLight: grey(252), grass: grey(255), straw: grey(255),
  gravel: grey(240), gravelLight: grey(246),
  asphalt: grey(226), asphaltDark: grey(206), asphaltLight: grey(240), road: grey(218), patch: grey(242),
  concrete: grey(232), joint: grey(244), white: grey(190), yellow: grey(190),
  crack: grey(248), oil: grey(96), puddle: grey(26), blood: grey(120), soot: grey(240),
};

/**
 * Paints the whole ground plan (soil, forecourt, road, markings, damage) in world metres.
 * Called twice with different palettes; the seeded RNG keeps both layers in register.
 */
function paintGround(size, P) {
  const canvas = makeCanvas(size, size);
  const g = canvas.getContext('2d');
  const scale = size / GROUND_SPAN;
  const H = GROUND_SPAN / 2;
  g.setTransform(scale, 0, 0, scale, size / 2, size / 2);   // canvas x = world X, canvas y = world Z
  const texel = 1 / scale;
  const rnd = mulberry32(90210);
  const R = (a, b) => a + (b - a) * rnd();
  const fill = (rgb, a = 1) => { g.fillStyle = `rgba(${rgb},${a})`; };
  const line = (x0, z0, x1, z1, width, rgb, a) => {
    g.strokeStyle = `rgba(${rgb},${a})`;
    g.lineWidth = Math.max(width, texel * 1.3);
    g.beginPath();
    g.moveTo(x0, z0);
    g.lineTo(x1, z1);
    g.stroke();
  };
  /** Fills a rectangle whose outline wobbles, so tarmac does not end in a ruler-straight edge. */
  const wobblyRect = (x0, z0, x1, z1, jitter) => {
    const step = 1.3;
    const j = () => (rnd() - 0.5) * 2 * jitter;
    g.beginPath();
    g.moveTo(x0 + j(), z0 + j());
    for (let x = x0 + step; x < x1; x += step) g.lineTo(x, z0 + j());
    for (let z = z0; z < z1; z += step) g.lineTo(x1 + j(), z);
    for (let x = x1; x > x0; x -= step) g.lineTo(x, z1 + j());
    for (let z = z1; z > z0; z -= step) g.lineTo(x0 + j(), z);
    g.closePath();
    g.fill();
  };

  // ---- soil, dead grass, gravel ----
  fill(P.dirt);
  g.fillRect(-H, -H, GROUND_SPAN, GROUND_SPAN);
  for (let i = 0; i < 520; i++) softBlob(g, R(-H, H), R(-H, H), R(2, 8), rnd() < 0.5 ? P.dirtDark : P.dirtLight, R(0.1, 0.26));
  for (let i = 0; i < 320; i++) softBlob(g, R(-H, H), R(-H, H), R(1.5, 5.5), P.grass, R(0.15, 0.42));
  fill(P.gravel, 0.8);
  wobblyRect(9, -42, 42, -7, 0.9);
  for (let i = 0; i < 150; i++) softBlob(g, R(9, 42), R(-42, -7), R(1, 3.5), rnd() < 0.5 ? P.dirtDark : P.gravelLight, R(0.1, 0.28));
  g.lineCap = 'round';
  for (let i = 0; i < 7500; i++) {
    const x = R(-H, H);
    const z = R(-H, H);
    const a = R(0, TAU);
    const len = R(0.15, 0.45);
    line(x, z, x + Math.cos(a) * len, z + Math.sin(a) * len, 0.05, rnd() < 0.6 ? P.straw : P.grass, R(0.15, 0.4));
  }
  // Two ruts worn by trucks between the forecourt and the container yard.
  for (const off of [0, 1.9]) {
    g.strokeStyle = `rgba(${P.dirtDark},0.5)`;
    g.lineWidth = 0.5;
    g.beginPath();
    g.moveTo(25 + off, -4);
    g.bezierCurveTo(29 + off, -8, 29 + off, -14, 28.5 + off * 0.6, -22);
    g.stroke();
  }

  // ---- tarmac ----
  fill(P.asphalt);
  wobblyRect(-26, -22, 26, ROAD_Z0 + 1, 0.45);
  fill(P.road);
  wobblyRect(-H - 3, ROAD_Z0, H + 3, ROAD_Z1, 0.3);
  for (let x = -H; x < H; x += 0.8) {
    if (rnd() < 0.5) continue;
    softBlob(g, x, (rnd() < 0.5 ? ROAD_Z0 : ROAD_Z1) + R(-0.4, 0.4), R(0.4, 1.1), P.gravelLight, R(0.3, 0.6));
  }

  g.save();
  g.beginPath();
  g.rect(-25.5, -21.5, 51, ROAD_Z0 + 22);
  g.rect(-H, ROAD_Z0 + 0.3, GROUND_SPAN, ROAD_Z1 - ROAD_Z0 - 0.6);
  g.clip();
  for (let i = 0; i < 300; i++) softBlob(g, R(-H, H), R(-22, ROAD_Z1), R(1.5, 6), rnd() < 0.5 ? P.asphaltDark : P.asphaltLight, R(0.12, 0.3));
  for (const z of [22.1, 23.9, 26.1, 27.9]) {       // darker wheel tracks along both lanes
    fill(P.asphaltDark, 0.22);
    g.fillRect(-H, z - 0.3, GROUND_SPAN, 0.6);
  }
  for (let i = 0; i < 18; i++) {                     // tarmac repairs
    const x = R(-52, 48);
    const z = R(-19, ROAD_Z1 - 3);
    const w = R(1.5, 5);
    const d = R(1, 3.2);
    fill(P.patch, 0.88);
    g.fillRect(x, z, w, d);
    g.strokeStyle = `rgba(${P.crack},0.7)`;
    g.lineWidth = Math.max(0.07, texel * 1.2);
    g.strokeRect(x, z, w, d);
  }
  for (let i = 0; i < 110; i++) {                    // cracks
    let x = R(-H, H);
    let z = R(-21, ROAD_Z1);
    let a = R(0, TAU);
    g.strokeStyle = `rgba(${P.crack},${R(0.35, 0.75)})`;
    g.lineWidth = Math.max(R(0.03, 0.07), texel);
    g.beginPath();
    g.moveTo(x, z);
    const steps = 4 + Math.floor(rnd() * 16);
    for (let s = 0; s < steps; s++) {
      a += R(-0.7, 0.7);
      x += Math.cos(a) * 0.5;
      z += Math.sin(a) * 0.5;
      g.lineTo(x, z);
    }
    g.stroke();
  }
  g.restore();

  // ---- concrete: canopy slab and the pavement in front of the shop ----
  fill(P.concrete);
  g.fillRect(-9.6, -6.2, 19.2, 12.4);
  for (let i = 0; i < 40; i++) softBlob(g, R(-9, 9), R(-6, 6), R(0.6, 2.4), rnd() < 0.6 ? P.joint : P.gravelLight, R(0.08, 0.2));
  for (let x = -9.6; x <= 9.61; x += 3.2) line(x, -6.2, x, 6.2, 0.07, P.joint, 0.8);
  for (let z = -6.2; z <= 6.21; z += 3.1) line(-9.6, z, 9.6, z, 0.07, P.joint, 0.8);
  fill(P.concrete, 0.95);
  g.fillRect(-6.6, -11, 13.2, 2);
  line(-6.6, -9, 6.6, -9, 0.14, P.joint, 0.8);
  for (let x = -6.6; x <= 6.61; x += 1.65) line(x, -11, x, -9, 0.05, P.joint, 0.6);

  // ---- road markings (all worn) ----
  for (const z of [ROAD_Z0 + 0.45, ROAD_Z1 - 0.45]) {
    let x = -H;
    while (x < H) {
      const len = R(3, 14);
      line(x, z, x + len, z, 0.16, P.white, R(0.4, 0.85));
      x += len + R(0.2, 2.5);
    }
  }
  g.lineCap = 'butt';
  for (let x = -H + 1; x < H; x += 10) line(x, 25, x + 4, 25, 0.17, P.yellow, R(0.5, 0.9));
  for (let z = ROAD_Z0 + 1.2; z < ROAD_Z1 - 1.4; z += 1.05) {     // zebra crossing
    fill(P.white, R(0.4, 0.8));
    g.fillRect(-9.8, z, 4, 0.5);
  }
  for (const x of [5.8, 8.6, 11.4]) line(x, -16, x, -10.9, 0.13, P.white, R(0.5, 0.8));   // parking bays
  for (const x of [-5.5, -3.5, 3.5, 5.5]) line(x, -3.4, x, 3.4, 0.12, P.yellow, R(0.5, 0.8));   // pump lanes
  // Entry / exit arrows and lettering at the two driveways, readable when arriving from the road.
  const arrow = (x, z, dir) => {
    fill(P.white, 0.7);
    g.beginPath();
    g.moveTo(x, z - 1.8 * dir);
    g.lineTo(x + 0.75, z - 0.6 * dir);
    g.lineTo(x + 0.25, z - 0.6 * dir);
    g.lineTo(x + 0.25, z + 1.8 * dir);
    g.lineTo(x - 0.25, z + 1.8 * dir);
    g.lineTo(x - 0.25, z - 0.6 * dir);
    g.lineTo(x - 0.75, z - 0.6 * dir);
    g.closePath();
    g.fill();
  };
  arrow(-21.5, 11.5, 1);
  arrow(19, 11.5, -1);
  g.font = `900 2.3px ${CJK_FONT}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  fill(P.white, 0.72);
  g.fillText('入口', -21.5, 16.3);
  g.fillText('出口', 19, 16.3);
  // The middle driveway: a stop line, a hatched keep-clear box and "慢" (slow) facing the road.
  line(-5, 19.1, 5, 19.1, 0.24, P.white, 0.6);
  g.save();
  g.beginPath();
  g.rect(-4, 10.2, 8, 4.2);
  g.clip();
  for (let x = -9; x < 5; x += 1.1) line(x, 14.4, x + 4.2, 10.2, 0.13, P.yellow, R(0.45, 0.75));
  g.restore();
  g.strokeStyle = `rgba(${P.yellow},0.7)`;
  g.lineWidth = 0.15;
  g.strokeRect(-4, 10.2, 8, 4.2);
  fill(P.white, 0.7);
  g.font = `900 2.6px ${CJK_FONT}`;
  g.fillText('慢', 0, 16.9);

  // ---- stains and damage ----
  const stain = (x, z, r, rgb, a) => { for (let i = 0; i < 4; i++) softBlob(g, x + R(-r, r) * 0.5, z + R(-r, r) * 0.5, r * R(0.5, 1), rgb, a); };
  for (const sx of [-4.5, 4.5]) for (let i = 0; i < 5; i++) stain(sx + R(-1.6, 1.6), R(-3, 3), R(0.4, 1.1), P.oil, R(0.35, 0.6));
  for (let i = 0; i < 26; i++) stain(R(-24, 24), R(-20, ROAD_Z1), R(0.3, 1.2), P.oil, R(0.3, 0.6));
  for (let i = 0; i < 16; i++) stain(R(-H, H), R(ROAD_Z0 + 1, ROAD_Z1 - 1), R(0.3, 1), P.oil, R(0.3, 0.55));
  softBlob(g, 14.2, 27.1, 5, P.soot, 0.85);                                 // under the burnt-out car
  softBlob(g, 14.2, 27.1, 2.6, P.soot, 0.8);
  for (const off of [0, 1.5]) {                                             // skid marks into the bus
    g.strokeStyle = `rgba(${P.soot},0.55)`;
    g.lineWidth = 0.24;
    g.beginPath();
    g.moveTo(-3, 27.6 - off);
    g.bezierCurveTo(8, 28 - off, 16, 25.6 - off * 0.8, 23, 25 - off * 0.9);
    g.stroke();
  }
  const puddle = (x, z, r) => {
    fill(P.puddle, P === GROUND_ROUGH ? 0.9 : 0.42);
    g.beginPath();
    for (let i = 0; i < 6; i++) {
      const px = x + R(-r, r) * 0.7;
      const pz = z + R(-r, r) * 0.5;
      const pr = r * R(0.35, 0.7);
      g.moveTo(px + pr, pz);
      g.arc(px, pz, pr, 0, TAU);
    }
    g.fill();
  };
  for (const [x, z, r] of [[-6.5, 11, 1.8], [8, 8.4, 1.4], [-3.4, 25.6, 1.7], [12.5, 22.4, 1.5], [-16, 27.3, 2.1],
    [-21, 0.5, 1.6], [9.5, -7.6, 1.4], [23, 12, 1.8], [-9, -19.4, 1.5], [31.5, 27.4, 1.7], [-30, 23, 1.5], [1.5, -1, 1.2]]) puddle(x, z, r);
  for (const [x, z, r] of [[0.4, -9.8, 0.8], [-3.6, 1.2, 0.6], [6.5, 21.5, 0.7], [24.2, 22.2, 0.9], [-12, -8, 0.6], [-27, 6.3, 0.7], [18, -11, 0.6]]) {
    stain(x, z, r, P.blood, 0.6);
    line(x, z, x + R(-2.5, 2.5), z + R(-2.5, 2.5), 0.3, P.blood, 0.35);
  }
  for (const [x, z] of [[-11.5, 23.2], [17, -4.5], [2.5, 13.5]]) {         // manhole covers
    fill(P.joint, 0.95);
    g.beginPath();
    g.arc(x, z, 0.42, 0, TAU);
    g.fill();
    g.strokeStyle = `rgba(${P.crack},0.9)`;
    g.lineWidth = 0.07;
    g.beginPath();
    g.arc(x, z, 0.3, 0, TAU);
    g.stroke();
  }

  // Outside the map the edge texels repeat forever, so the rim fades to plain soil; only the road
  // keeps its last column and therefore runs on beyond the gates.
  const rim = 3.5;
  const fade = (x0, z0, x1, z1) => {
    const grad = g.createLinearGradient(x0, z0, x1, z1);
    grad.addColorStop(0, `rgba(${P.dirt},0)`);
    grad.addColorStop(0.85, `rgba(${P.dirt},1)`);
    grad.addColorStop(1, `rgba(${P.dirt},1)`);
    g.fillStyle = grad;
  };
  fade(0, -H + rim, 0, -H);
  g.fillRect(-H, -H, GROUND_SPAN, rim);
  fade(0, H - rim, 0, H);
  g.fillRect(-H, H - rim, GROUND_SPAN, rim);
  for (const [z0, z1] of [[-H, ROAD_Z0 - 0.8], [ROAD_Z1 + 0.8, H]]) {
    fade(-H + rim, 0, -H, 0);
    g.fillRect(-H, z0, rim, z1 - z0);
    fade(H - rim, 0, H, 0);
    g.fillRect(H - rim, z0, rim, z1 - z0);
  }
  return canvas;
}

// ---- signage --------------------------------------------------------------------------

export const ATLAS_SIZE = 1024;
/** Pixel rectangles [x, y, w, h] of every sign in the atlas. */
export const SIGN = {
  shop: [0, 0, 1024, 128],
  canopy: [0, 128, 512, 64],
  gate: [512, 128, 256, 64],
  busDest: [768, 128, 256, 64],
  billboard: [0, 192, 512, 256],
  quarantine: [0, 448, 512, 64],
  help: [0, 512, 512, 64],
  keepShut: [0, 576, 512, 64],
  survivors: [0, 640, 512, 64],
  tank: [0, 704, 512, 128],
  pylon: [512, 192, 192, 576],
  vending: [704, 192, 128, 256],
  flammable: [832, 192, 128, 128],
  noFire: [832, 320, 128, 128],
  hazard: [704, 448, 256, 64],
  containerCode: [704, 512, 256, 64],
  pumpScreen: [704, 576, 64, 64],
  closed: [768, 576, 128, 64],
};

function paintSignAtlas() {
  const c = makeCanvas(ATLAS_SIZE, ATLAS_SIZE);
  const g = c.getContext('2d');
  const rnd = mulberry32(555);
  const text = (str, x, y, px, color, weight = 900, maxWidth) => {
    g.font = `${weight} ${px}px ${CJK_FONT}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = color;
    if (maxWidth) g.fillText(str, x, y, maxWidth);
    else g.fillText(str, x, y);
  };
  const region = (rect, draw) => {
    g.save();
    g.translate(rect[0], rect[1]);
    g.beginPath();
    g.rect(0, 0, rect[2], rect[3]);
    g.clip();
    draw(rect[2], rect[3]);
    g.restore();
  };
  const grime = (w, h, n, a) => {
    for (let i = 0; i < n; i++) softBlob(g, rnd() * w, rnd() * h, 8 + rnd() * 40, '20,14,10', a * (0.4 + rnd() * 0.6));
  };
  /** Spray-can lettering: a few jittered passes with soft overspray. */
  const spray = (str, x, y, px, rgb, maxWidth) => {
    g.shadowColor = `rgba(${rgb},0.9)`;
    g.shadowBlur = px * 0.08;
    for (let i = 0; i < 3; i++) text(str, x + (rnd() - 0.5) * 3, y + (rnd() - 0.5) * 3, px, `rgba(${rgb},0.95)`, 900, maxWidth);
    g.shadowBlur = 0;
  };

  region(SIGN.shop, (w, h) => {
    const grad = g.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, '#cf352c');
    grad.addColorStop(1, '#9a1f1a');
    g.fillStyle = grad;
    g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(255,236,200,0.9)';
    g.lineWidth = 4;
    g.strokeRect(7, 7, w - 14, h - 14);
    g.fillStyle = '#fff2d2';
    g.beginPath();
    g.arc(78, h / 2, 44, 0, TAU);
    g.fill();
    text('24', 78, h / 2 - 8, 50, '#b3261e');
    text('小时', 78, h / 2 + 26, 20, '#b3261e', 700);
    ['便', '利', '店'].forEach((ch, i) => text(ch, 240 + i * 150, h / 2 + 4, 96, '#fff6e2'));
    text('烟酒 · 饮料 · 零食', 846, h / 2 + 2, 40, '#ffd76a', 700, 310);
    grime(w, h, 26, 0.3);
  });

  region(SIGN.canopy, (w, h) => {
    g.fillStyle = '#b32a22';
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#f2efe6';
    g.fillRect(0, h - 9, w, 9);
    text('★', 40, h / 2 - 3, 40, '#ffd76a');
    text('红 星 加 油 站', w / 2 + 16, h / 2 - 3, 44, '#f6f1e4', 900, 400);
    grime(w, h, 10, 0.3);
  });

  region(SIGN.gate, (w, h) => {
    g.fillStyle = '#e6e2d6';
    g.fillRect(0, 0, w, h);
    g.strokeStyle = '#b3261e';
    g.lineWidth = 6;
    g.strokeRect(4, 4, w - 8, h - 8);
    text('禁止通行', w / 2, h / 2 + 2, 44, '#b3261e', 900, 220);
    grime(w, h, 8, 0.35);
  });

  region(SIGN.busDest, (w, h) => {
    g.fillStyle = '#07080a';
    g.fillRect(0, 0, w, h);
    text('13路  末班车', w / 2, h / 2 + 2, 40, '#ffb020', 700, 236);
    g.fillStyle = 'rgba(7,8,10,0.55)';
    for (let y = 0; y < h; y += 4) g.fillRect(0, y, w, 1.5);       // LED rows
    for (let x = 0; x < w; x += 4) g.fillRect(x, 0, 1.5, h);
  });

  region(SIGN.billboard, (w, h) => {
    const sky = g.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, '#7fa6c4');
    sky.addColorStop(0.62, '#d9cfae');
    sky.addColorStop(0.63, '#70745e');
    sky.addColorStop(1, '#4e5346');
    g.fillStyle = sky;
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#f0dc9a';
    g.beginPath();
    g.arc(400, 120, 46, 0, TAU);
    g.fill();
    g.fillStyle = '#3c3f45';                                       // road running to the horizon
    g.beginPath();
    g.moveTo(330, 160); g.lineTo(352, 160); g.lineTo(500, h); g.lineTo(220, h);
    g.closePath();
    g.fill();
    text('平安回家', 196, 84, 84, '#1f3f6e', 900, 360);
    text('珍爱生命 · 谨慎驾驶', 196, 150, 30, '#2a2f38', 700, 340);
    for (let i = 0; i < 16; i++) {                                 // torn paper
      g.fillStyle = `rgba(${200 + rnd() * 30},${196 + rnd() * 26},${176 + rnd() * 20},0.85)`;
      g.fillRect(rnd() * w, rnd() * h, 6 + rnd() * 50, 4 + rnd() * 26);
    }
    grime(w, h, 30, 0.4);
    g.save();
    g.translate(350, 204);
    g.rotate(-0.1);
    spray('快逃!', 0, 0, 78, '200,24,18');
    g.restore();
  });

  region(SIGN.quarantine, (w, h) => {
    g.fillStyle = '#d8c23a';
    g.fillRect(0, 4, w, 5);
    g.fillRect(0, h - 9, w, 5);
    text('隔离区 · 禁止入内', w / 2, h / 2 + 1, 42, '#e2ddc8', 900, 480);
  });
  region(SIGN.help, (w, h) => spray('救救我们', w / 2, h / 2, 54, '196,30,24', 460));
  region(SIGN.keepShut, (w, h) => spray('别开门 它们在外面', w / 2, h / 2, 46, '226,222,208', 490));
  region(SIGN.survivors, (w, h) => spray('有幸存者 →', w / 2, h / 2, 50, '226,222,208', 440));
  region(SIGN.tank, (w, h) => {
    text('红星镇', w / 2, h / 2 + 4, 108, 'rgba(214,208,190,0.96)', 900, 470);
    g.globalCompositeOperation = 'destination-out';              // flaking paint
    for (let i = 0; i < 260; i++) g.fillRect(rnd() * w, rnd() * h, 2 + rnd() * 9, 2 + rnd() * 5);
    g.globalCompositeOperation = 'source-over';
  });

  region(SIGN.pylon, (w, h) => {
    g.fillStyle = '#15181c';
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#b32a22';
    g.fillRect(8, 8, w - 16, 150);
    text('★', w / 2, 46, 52, '#ffd76a');
    text('加油站', w / 2, 114, 54, '#f6f1e4', 900, w - 30);
    const rows = [['92#', '7.85', '#ffb020'], ['95#', '8.39', '#ffb020'], ['0#', '7.46', '#58d66a']];
    rows.forEach(([grade, price, color], i) => {
      const y = 172 + i * 104;
      g.fillStyle = '#060708';
      g.fillRect(8, y, w - 16, 92);
      text(grade, 46, y + 48, 32, '#d9d5c8', 800, 64);
      text(price, 126, y + 48, 50, i === 1 ? 'rgba(255,176,32,0.3)' : color, 800, 104);   // the middle row has failed
    });
    g.fillStyle = '#1f6b3a';
    g.fillRect(8, 488, w - 16, 80);
    text('便利店 24H', w / 2, 529, 32, '#eef3e6', 800, w - 30);
    grime(w, h, 16, 0.3);
  });

  region(SIGN.vending, (w, h) => {
    g.fillStyle = '#dfeaf2';
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#2a6fb0';
    g.fillRect(0, 0, w, 44);
    text('冷饮', w / 2, 23, 30, '#f2f7fb', 900, 110);
    const cans = ['#d2392e', '#2f8f4e', '#e0a52a', '#3a64b8', '#d86a2a', '#7a3fa0'];
    for (let r = 0; r < 4; r++) {
      for (let col = 0; col < 4; col++) {
        g.fillStyle = cans[(r * 3 + col * 5) % cans.length];
        g.fillRect(12 + col * 28, 54 + r * 36, 20, 28);
      }
      g.fillStyle = 'rgba(40,50,60,0.6)';
      g.fillRect(6, 84 + r * 36, w - 12, 3);
    }
    g.fillStyle = '#10151a';
    g.fillRect(0, 200, w, 56);
    g.fillStyle = '#3d4852';
    g.fillRect(20, 214, w - 40, 26);
    grime(w, h, 6, 0.25);
  });

  region(SIGN.flammable, (w, h) => {
    g.save();
    g.translate(w / 2, h / 2);
    g.rotate(Math.PI / 4);
    g.fillStyle = '#d9452a';
    g.fillRect(-43, -43, 86, 86);
    g.strokeStyle = '#f4efe2';
    g.lineWidth = 4;
    g.strokeRect(-37, -37, 74, 74);
    g.restore();
    text('易燃', w / 2, h / 2 - 6, 34, '#f4efe2', 900, 70);
    text('3', w / 2, h / 2 + 28, 22, '#f4efe2', 800);
  });

  region(SIGN.noFire, (w, h) => {
    g.fillStyle = '#ece8dc';
    g.fillRect(0, 0, w, h);
    g.strokeStyle = '#c0281f';
    g.lineWidth = 9;
    g.beginPath();
    g.arc(w / 2, 46, 32, 0, TAU);
    g.moveTo(w / 2 - 22, 24);
    g.lineTo(w / 2 + 22, 68);
    g.stroke();
    text('严禁烟火', w / 2, 104, 28, '#c0281f', 900, 116);
  });

  region(SIGN.hazard, (w, h) => {
    g.fillStyle = '#d6b22e';
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#17181a';
    for (let x = -h; x < w + h; x += 48) {
      g.beginPath();
      g.moveTo(x, h); g.lineTo(x + 24, h); g.lineTo(x + 24 + h, 0); g.lineTo(x + h, 0);
      g.closePath();
      g.fill();
    }
    grime(w, h, 8, 0.35);
  });

  region(SIGN.containerCode, (w, h) => {
    text('HXZU 482613', w / 2, 22, 30, 'rgba(232,230,220,0.95)', 800, 240);
    text('22G1 · 自重 2.2T', w / 2, 50, 18, 'rgba(232,230,220,0.9)', 700, 230);
  });

  region(SIGN.pumpScreen, (w, h) => {
    g.fillStyle = '#060a08';
    g.fillRect(0, 0, w, h);
    text('00.00', w / 2, 22, 20, '#56e07a', 700, 56);
    text('升', w / 2, 46, 16, '#2c7d44', 700);
  });

  region(SIGN.closed, (w, h) => {
    g.fillStyle = '#e9e4d2';
    g.fillRect(0, 0, w, h);
    text('暂停营业', w / 2, h / 2 + 2, 28, '#23211e', 900, 116);
  });
  return c;
}

// ---------------------------------------------------------------------------------------
// Static geometry builder: collects primitives per material, merges each bucket into one mesh.
// ---------------------------------------------------------------------------------------

/** Metres covered by one texture tile, per textured material. */
const UV_TILE = { concrete: 4, metal: 2, wood: 1.2 };

/**
 * The kit and the prop builders below are exported for the worlds of the other game mode
 * (src/campaign/), which are built from the same parts and drawn with the same materials.
 * @param {() => number} [rand] where a tiled box draws its texture offset from. A world built from
 *   data passes its own seeded generator and looks the same every time; the arena passes none and
 *   keeps Math.random, so it draws exactly the random numbers it always did.
 */
export function createKit(rand) {
  // Math.random is looked up at each draw, as it was when the kit called it by name: a page that
  // puts a seeded generator in its place after the kit was made gets the same draws as before.
  const random = rand || (() => Math.random());
  /** @type {Map<string, THREE.BufferGeometry[]>} */
  const buckets = new Map();
  const colliders = [];
  const mat4 = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const vPos = new THREE.Vector3();
  const vDir = new THREE.Vector3();
  const vOne = new THREE.Vector3(1, 1, 1);
  const vUp = new THREE.Vector3(0, 1, 0);
  const colTop = new THREE.Color();
  const colBottom = new THREE.Color();

  /** Per-vertex colour; `o.bottom` gives a vertical gradient (grime toward the ground), `o.gain` scales for HDR glow. */
  function paint(geom, tint, o) {
    const pos = geom.attributes.position;
    const arr = new Float32Array(pos.count * 3);
    const gain = o.gain || 1;
    colTop.set(tint).multiplyScalar(gain);
    let y0 = 0;
    let span = 0;
    colBottom.copy(colTop);
    if (o.bottom !== undefined) {
      colBottom.set(o.bottom).multiplyScalar(gain);
      geom.computeBoundingBox();
      y0 = geom.boundingBox.min.y;
      span = geom.boundingBox.max.y - y0;
    }
    for (let i = 0; i < pos.count; i++) {
      const t = span > 0 ? (pos.getY(i) - y0) / span : 1;      // 1 = top colour (also when there is no gradient)
      arr[i * 3] = colTop.r + (colBottom.r - colTop.r) * (1 - t);
      arr[i * 3 + 1] = colTop.g + (colBottom.g - colTop.g) * (1 - t);
      arr[i * 3 + 2] = colTop.b + (colBottom.b - colTop.b) * (1 - t);
    }
    geom.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  }

  function commit(mat, geom, o) {
    const key = o.cast ? `${mat}|cast` : mat;
    let list = buckets.get(key);
    if (!list) { list = []; buckets.set(key, list); }
    list.push(geom);
  }

  /** Paints, rotates (YXZ Euler from o.ry / o.rx / o.rz) and moves a geometry, then files it under its material. */
  function add(mat, geom, x, y, z, tint, o = {}) {
    paint(geom, tint, o);
    euler.set(o.rx || 0, o.ry || 0, o.rz || 0, 'YXZ');
    quat.setFromEuler(euler);
    vPos.set(x, y, z);
    mat4.compose(vPos, quat, vOne);
    geom.applyMatrix4(mat4);
    commit(mat, geom, o);
  }

  /** Rescales a BoxGeometry's 0..1 face UVs to world metres so tiled textures keep their scale. */
  function scaleBoxUVs(geom, sx, sy, sz, tile) {
    const uv = geom.attributes.uv;
    const ou = random();
    const ov = random();
    for (let f = 0; f < 6; f++) {
      const su = (f < 2 ? sz : sx) / tile;
      const sv = (f === 2 || f === 3 ? sz : sy) / tile;
      for (let i = f * 4; i < f * 4 + 4; i++) uv.setXY(i, uv.getX(i) * su + ou, uv.getY(i) * sv + ov);
    }
  }

  /**
   * Box standing on (x, y, z) (centre of its bottom face). Options: ry/rx/rz, cast, bottom, gain,
   * taper [tx, tz] (scale of the top face), uv (tile size override in metres).
   */
  function box(mat, sx, sy, sz, x, y, z, tint, o = {}) {
    const geom = new THREE.BoxGeometry(sx, sy, sz);
    geom.translate(0, sy / 2, 0);
    const tile = o.uv || UV_TILE[mat];
    if (tile) scaleBoxUVs(geom, sx, sy, sz, tile);
    if (o.taper) {
      const pos = geom.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        if (pos.getY(i) > sy * 0.5) pos.setXYZ(i, pos.getX(i) * o.taper[0], pos.getY(i), pos.getZ(i) * o.taper[1]);
      }
      geom.computeVertexNormals();
    }
    add(mat, geom, x, y, z, tint, o);
  }

  /** Upright cylinder / cone standing on (x, y, z). Options as box(), plus seg and open. */
  function cyl(mat, rTop, rBottom, h, x, y, z, tint, o = {}) {
    const geom = new THREE.CylinderGeometry(rTop, rBottom, h, o.seg || 10, 1, !!o.open);
    geom.translate(0, h / 2, 0);
    const tile = o.uv || UV_TILE[mat];
    if (tile) {
      const uv = geom.attributes.uv;
      const su = (TAU * Math.max(rTop, rBottom)) / tile;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * su, uv.getY(i) * (h / tile));
    }
    add(mat, geom, x, y, z, tint, o);
  }

  /** Horizontal cylinder centred on (x, y, z), lying along the local 'x' or 'z' axis. Option flat: [sy] squashes it. */
  function rod(mat, r, len, axis, x, y, z, tint, o = {}) {
    const geom = new THREE.CylinderGeometry(r, r, len, o.seg || 10);
    if (o.spin) geom.rotateY(o.spin);
    if (axis === 'x') geom.rotateZ(Math.PI / 2);
    else geom.rotateX(Math.PI / 2);
    if (o.scale) geom.scale(o.scale[0], o.scale[1], o.scale[2]);
    add(mat, geom, x, y, z, tint, o);
  }

  /** Round bar from point A to point B (radius r0 at A, r1 at B). */
  function beam(mat, r0, r1, ax, ay, az, bx, by, bz, tint, o = {}) {
    vDir.set(bx - ax, by - ay, bz - az);
    const len = vDir.length();
    if (len < 1e-4) return;
    vDir.multiplyScalar(1 / len);
    const geom = new THREE.CylinderGeometry(r1, r0, len, o.seg || 5);
    geom.translate(0, len / 2, 0);
    paint(geom, tint, o);
    quat.setFromUnitVectors(vUp, vDir);
    vPos.set(ax, ay, az);
    mat4.compose(vPos, quat, vOne);
    geom.applyMatrix4(mat4);
    commit(mat, geom, o);
  }

  /** Tyre-like ring lying flat, centred on (x, y, z). */
  function ring(mat, radius, tube, x, y, z, tint, o = {}) {
    const geom = new THREE.TorusGeometry(radius, tube, 6, 12);
    geom.rotateX(Math.PI / 2);
    add(mat, geom, x, y, z, tint, o);
  }

  /**
   * Flat quad showing one atlas rectangle, centred on (x, y, z), facing +Z before ry. Options: u [u0, u1] crops it; top
   * [left, right] says where along its width its two upper corners are (a gable's half: [1, 1]), the picture cut with it.
   */
  function sign(mat, rect, w, h, x, y, z, ry, o = {}) {
    const geom = new THREE.PlaneGeometry(w, h);
    if (o.top) for (let i = 0; i < 2; i++) { geom.attributes.position.setX(i, (o.top[i] - 0.5) * w); geom.attributes.uv.setX(i, o.top[i]); }
    mapToAtlas(geom, rect, o.u);
    add(mat, geom, x, y, z, o.tint === undefined ? 0xffffff : o.tint, { ...o, ry });
  }

  /** Atlas rectangle wrapped around part of an upright cylinder (centre angle `facing`, as seen from outside). */
  function curvedSign(mat, rect, radius, h, arc, x, y, z, facing, o = {}) {
    const geom = new THREE.CylinderGeometry(radius, radius, h, 12, 1, true, facing - arc / 2, arc);
    mapToAtlas(geom, rect);
    add(mat, geom, x, y, z, o.tint === undefined ? 0xffffff : o.tint, o);
  }

  function mapToAtlas(geom, rect, crop) {
    const pad = 2;
    let u0 = (rect[0] + pad) / ATLAS_SIZE;
    let u1 = (rect[0] + rect[2] - pad) / ATLAS_SIZE;
    const v1 = 1 - (rect[1] + pad) / ATLAS_SIZE;
    const v0 = 1 - (rect[1] + rect[3] - pad) / ATLAS_SIZE;
    if (crop) { const span = u1 - u0; u1 = u0 + span * crop[1]; u0 += span * crop[0]; }
    const uv = geom.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, u0 + uv.getX(i) * (u1 - u0), v0 + uv.getY(i) * (v1 - v0));
  }

  /** Registers a collider box. flags: { solid, bullets, minY, tag }. */
  function collide(minX, maxX, minZ, maxZ, maxY, flags = {}) {
    colliders.push({
      minX, maxX, minY: flags.minY || 0, maxY, minZ, maxZ,
      solid: flags.solid !== false, bullets: flags.bullets !== false, active: true, tag: flags.tag || 'prop',
    });
  }

  /**
   * A local frame at (cx, cz) turned by ry (a multiple of 90° wherever colliders are involved):
   * the same primitives, but taking local coordinates.
   */
  function at(cx, cz, ry = 0) {
    const c = Math.cos(ry);
    const s = Math.sin(ry);
    const wx = (lx, lz) => cx + lx * c + lz * s;
    const wz = (lx, lz) => cz - lx * s + lz * c;
    const turned = (o) => ({ ...o, ry: ((o && o.ry) || 0) + ry });
    return {
      box: (mat, sx, sy, sz, lx, y, lz, tint, o) => box(mat, sx, sy, sz, wx(lx, lz), y, wz(lx, lz), tint, turned(o)),
      cyl: (mat, rt, rb, h, lx, y, lz, tint, o) => cyl(mat, rt, rb, h, wx(lx, lz), y, wz(lx, lz), tint, turned(o)),
      rod: (mat, r, len, axis, lx, y, lz, tint, o) => rod(mat, r, len, axis, wx(lx, lz), y, wz(lx, lz), tint, turned(o)),
      ring: (mat, radius, tube, lx, y, lz, tint, o) => ring(mat, radius, tube, wx(lx, lz), y, wz(lx, lz), tint, turned(o)),
      beam: (mat, r0, r1, ax, ay, az, bx, by, bz, tint, o) => beam(mat, r0, r1, wx(ax, az), ay, wz(ax, az), wx(bx, bz), by, wz(bx, bz), tint, o),
      sign: (mat, rect, w, h, lx, y, lz, localRy, o) => sign(mat, rect, w, h, wx(lx, lz), y, wz(lx, lz), localRy + ry, o),
      collide(lx0, lx1, lz0, lz1, maxY, flags) {
        const xa = wx(lx0, lz0);
        const xb = wx(lx1, lz1);
        const za = wz(lx0, lz0);
        const zb = wz(lx1, lz1);
        collide(Math.min(xa, xb), Math.max(xa, xb), Math.min(za, zb), Math.max(za, zb), maxY, flags);
      },
    };
  }

  /** Merges every bucket into one mesh per material (two when some of it casts shadows). */
  function finish(scene, materials) {
    for (const [key, list] of buckets) {
      const [matName, cast] = key.split('|');
      const geometry = mergeGeometries(list, false);
      for (const g of list) g.dispose();
      const mesh = new THREE.Mesh(geometry, materials[matName]);
      mesh.name = `world:${key}`;
      mesh.castShadow = cast === 'cast';
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      scene.add(mesh);
    }
    buckets.clear();
  }

  // `buckets` is what finish() would merge, by material: a world of several kits may take some
  // of them out first and merge them its own way (one mesh for a material it holds little of).
  return { box, cyl, rod, beam, ring, sign, curvedSign, collide, at, finish, colliders, buckets };
}

// ---------------------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------------------

/** A row of `count` 3 m jersey barriers along `axis`, centred on (x, z): low cover, one collider. */
export function barrierLine(k, x, z, axis, count, rnd) {
  const f = k.at(x, z, axis === 'x' ? 0 : Math.PI / 2);
  const len = count * 3;
  for (let i = 0; i < count; i++) {
    const lx = (i - (count - 1) / 2) * 3;
    const tint = rnd() < 0.3 ? TINT.concreteLight : TINT.concrete;
    f.box('concrete', 2.94, 0.26, 0.62, lx, 0, 0, tint, { bottom: TINT.concreteDark, cast: true });
    f.box('concrete', 2.94, 0.6, 0.5, lx, 0.26, 0, tint, { taper: [1, 0.46], cast: true });
    if (rnd() < 0.5) f.box('matte', 0.5, 0.36, 0.3, lx + (rnd() < 0.5 ? -1.1 : 1.1), 0.44, 0, rnd() < 0.5 ? TINT.red : TINT.yellow);
  }
  f.collide(-len / 2, len / 2, -0.31, 0.31, 0.86, { tag: 'barrier' });
}

/**
 * Car wreck, 4.4 × 1.8 m, nose toward local +X. kind: 'sedan' | 'taxi' | 'burnt' | 'blocks'.
 * Two colliders: the body blocks walking and bullets, the glasshouse only bullets.
 */
export function carWreck(k, x, z, ry, body, kind, rnd) {
  const f = k.at(x, z, ry);
  const burnt = kind === 'burnt';
  const paintTint = burnt ? TINT.rustDark : body;
  const lift = kind === 'blocks' ? 0.12 : 0;
  f.box('paint', 4.4, 0.6, 1.8, 0, 0.24 + lift, 0, paintTint, { bottom: burnt ? 0x1c1511 : TINT.steelDark, cast: true });
  f.box('paint', 4.46, 0.16, 1.7, 0, 0.3 + lift, 0, TINT.steelDark);                                   // bumpers / sills
  f.box('paint', 2.3, 0.5, 1.64, -0.25, 0.84 + lift, 0, burnt ? 0x17130f : TINT.glass, { taper: [0.7, 0.84], cast: true });
  f.box('paint', 1.64, 0.06, 1.4, -0.25, 1.34 + lift, 0, paintTint);
  for (const sz of [-1, 1]) {                                                                          // pillars between the side windows
    f.beam('paint', 0.045, 0.045, -0.2, 0.84 + lift, sz * 0.83, -0.22, 1.36 + lift, sz * 0.7, paintTint, { seg: 4 });
    f.beam('paint', 0.05, 0.05, -1.38, 0.84 + lift, sz * 0.8, -1.04, 1.36 + lift, sz * 0.68, paintTint, { seg: 4 });
    f.beam('paint', 0.05, 0.05, 0.88, 0.84 + lift, sz * 0.8, 0.54, 1.36 + lift, sz * 0.68, paintTint, { seg: 4 });
  }
  if (!burnt) for (const sx of [-1, 1]) f.box('paint', 0.04, 0.13, 0.46, sx * 2.21, 0.42 + lift, 0, 0x2c4c9c);   // number plates
  for (const sz of [-0.55, 0.55]) {
    f.box('paint', 0.06, 0.14, 0.34, 2.19, 0.58 + lift, sz, burnt ? 0x2a2622 : 0xb8bcae);              // headlights
    f.box('paint', 0.06, 0.14, 0.3, -2.19, 0.62 + lift, sz, burnt ? 0x2a2622 : 0x5a1512);              // tail lights
  }
  if (kind === 'taxi') f.box('paint', 0.3, 0.16, 0.7, -0.25, 1.4, 0, 0xc9b25a);
  if (kind === 'sedan' && rnd() < 0.7) f.box('paint', 1.25, 0.05, 1.6, 1.5, 0.86, 0, paintTint, { rz: 0.75 });   // bonnet sprung open
  const wheels = [[1.38, 0.86], [1.38, -0.86], [-1.38, 0.86], [-1.38, -0.86]];
  wheels.forEach(([lx, lz], i) => {
    if (kind === 'blocks') {                       // stripped: standing on bricks instead of wheels
      f.box('concrete', 0.42, 0.34, 0.3, lx, 0, lz * 0.8, TINT.rust);
      return;
    }
    const flat = burnt || i === 1;
    f.rod('matte', 0.33, 0.24, 'z', lx, flat ? 0.27 : 0.33, lz, burnt ? 0x221d19 : TINT.rubber, flat ? { scale: [1, 0.8, 1] } : {});
    if (!burnt) f.rod('paint', 0.15, 0.26, 'z', lx, flat ? 0.27 : 0.33, lz, HUBCAP, { seg: 8 });
  });
  f.collide(-2.2, 2.2, -0.9, 0.9, 0.9 + lift, { tag: 'car' });
  f.collide(-1.4, 0.9, -0.8, 0.8, 1.42 + lift, { minY: 0.9 + lift, solid: false, tag: 'car' });
}

/** Pickup truck wreck, 5.2 × 1.9 m, nose toward local +X, junk in the bed. */
export function pickupWreck(k, x, z, ry, body) {
  const f = k.at(x, z, ry);
  f.box('paint', 5.2, 0.66, 1.9, 0, 0.32, 0, body, { bottom: TINT.steelDark, cast: true });
  f.box('paint', 5.26, 0.18, 1.8, 0, 0.36, 0, TINT.steelDark);
  f.box('paint', 1.8, 0.6, 1.76, 0.45, 0.98, 0, TINT.glass, { taper: [0.74, 0.86], cast: true });
  f.box('paint', 1.34, 0.06, 1.5, 0.45, 1.58, 0, body);
  for (const sz of [-0.91, 0.91]) f.box('paint', 2.2, 0.42, 0.07, -1.46, 0.98, sz, body);
  f.box('paint', 0.07, 0.42, 1.9, -0.4, 0.98, 0, body);
  f.box('paint', 0.07, 0.42, 1.9, -2.57, 0.98, 0, body, { rz: 0.5 });                                  // tailgate hanging open
  f.box('wood', 0.8, 0.5, 0.8, -1.2, 0.98, 0.3, TINT.wood);
  f.ring('matte', 0.3, 0.125, -1.9, 1.1, -0.35, TINT.rubber);
  for (const sz of [-0.6, 0.6]) {
    f.box('paint', 0.06, 0.16, 0.36, 2.59, 0.7, sz, 0xb8bcae);
    f.box('paint', 0.06, 0.2, 0.2, -2.59, 0.72, sz * 1.3, 0x5a1512);
  }
  for (const [lx, lz] of [[1.6, 0.9], [1.6, -0.9], [-1.55, 0.9], [-1.55, -0.9]]) {
    f.rod('matte', 0.38, 0.26, 'z', lx, 0.38, lz, TINT.rubber);
    f.rod('paint', 0.17, 0.28, 'z', lx, 0.38, lz, HUBCAP, { seg: 8 });
  }
  f.collide(-2.6, 2.6, -0.95, 0.95, 1.0, { tag: 'car' });
  f.collide(-0.45, 1.35, -0.88, 0.88, 1.64, { minY: 1.0, solid: false, tag: 'car' });
}

/** City bus wreck, 11.5 × 2.55 × 3.05 m, nose toward local +X. One collider (the shape is a box). */
export function busWreck(k, x, z, ry) {
  const f = k.at(x, z, ry);
  const cream = 0xbdb69e;
  f.box('paint', 11.5, 1.0, 2.55, 0, 0.32, 0, cream, { bottom: 0x4a463c, cast: true });
  f.box('paint', 11.52, 0.2, 2.57, 0, 1.32, 0, TINT.teal);
  f.box('paint', 11.5, 1.35, 2.55, 0, 1.52, 0, cream, { cast: true });
  f.box('paint', 11.2, 0.18, 2.36, 0, 2.87, 0, 0xcfcab6);
  f.box('paint', 2.6, 0.24, 1.6, -1.5, 3.0, 0, 0x8d8f8a);                                              // roof air-con pod
  for (const side of [-1, 1]) {
    f.box('paint', 9.4, 0.86, 0.04, -0.3, 1.7, side * 1.275, TINT.glass);
    for (let i = 0; i < 8; i++) f.box('paint', 0.11, 0.9, 0.05, -4.95 + i * 1.33, 1.68, side * 1.285, cream);
    for (const lx of [3.7, -3.5]) {
      f.box('matte', 1.3, 0.72, 0.03, lx, 0.32, side * 1.27, 0x0d0e10);                                // wheel arches
      f.rod('matte', 0.5, 0.34, 'z', lx, 0.5, side * 1.17, TINT.rubber, { seg: 12 });
      f.rod('paint', 0.22, 0.36, 'z', lx, 0.5, side * 1.17, HUBCAP, { seg: 8 });
    }
  }
  for (const lx of [4.5, -0.6]) f.box('paint', 1.15, 2.05, 0.04, lx, 0.45, 1.28, 0x1a2026);            // doors (kerb side)
  f.box('paint', 0.04, 1.2, 2.2, 5.76, 1.36, 0, TINT.glass);                                           // windscreen
  f.box('paint', 0.04, 0.8, 1.9, -5.76, 1.75, 0, TINT.glass);
  f.sign('signGlow', SIGN.busDest, 1.7, 0.42, 5.78, 2.6, 0, Math.PI / 2, { tint: 0xa0a0a0 });
  f.box('paint', 0.2, 0.3, 2.5, 5.72, 0.34, 0, TINT.steelDark);
  f.box('paint', 0.2, 0.3, 2.5, -5.72, 0.34, 0, TINT.steelDark);
  for (const sz of [-0.9, 0.9]) {
    f.box('paint', 0.05, 0.2, 0.4, 5.77, 0.82, sz, 0xb8bcae);
    f.box('paint', 0.05, 0.3, 0.22, -5.77, 1.0, sz * 1.1, 0x5a1512);
  }
  f.collide(-5.75, 5.75, -1.275, 1.275, 3.05, { tag: 'bus' });
}

/** Fuel tanker, 11 × 2.6 m, cab toward local +X. One collider: cab and tank are the same height. */
export function tankerTruck(k, x, z, ry) {
  const f = k.at(x, z, ry);
  const cabTint = 0xa8502c;
  f.box('paint', 2.4, 1.5, 2.5, 4.3, 0.55, 0, cabTint, { bottom: 0x4a2a1c, cast: true });
  f.box('paint', 2.0, 0.92, 2.4, 4.42, 2.05, 0, TINT.glass, { taper: [0.86, 0.9], cast: true });
  f.box('paint', 1.76, 0.08, 2.2, 4.42, 2.97, 0, cabTint);
  f.box('paint', 0.12, 0.7, 1.9, 5.5, 0.7, 0, TINT.steelDark);                                         // grille
  f.box('paint', 0.3, 0.34, 2.6, 5.4, 0.36, 0, TINT.steelDark);
  for (const sz of [-1, 1]) f.box('paint', 0.06, 0.2, 0.36, 5.52, 0.95, sz, 0xb8bcae);
  f.box('paint', 8.6, 0.32, 1.3, -1.2, 0.68, 0, TINT.steelDark);                                       // chassis
  // The collider is solid down to the ground, so as little as possible should be seen through under
  // the truck: a round fired at legs on the far side stops in mid-air. Skirts close the trailer between
  // the wheel groups, from the ground to the tank's underside, and an underbody between the outer
  // axles fills the space inboard of the tyres, a shade lighter than they are so that they still
  // read. It stops at those axles: carried on under the overhangs it would look like a block the
  // truck rests on, so a narrow slot stays open behind the rear wheels and ahead of the cab's.
  for (const sz of [-1, 1]) f.box('paint', 5.85, 1.0, 0.06, 0.175, 0, sz * 1.27, TINT.steelDark, { bottom: 0x15181a, cast: true });
  f.box('matte', 8.9, 0.68, 1.84, -0.15, 0, 0, TINT.steel, { bottom: TINT.steelDark });
  // The tank is an octagonal prism (flat top, bottom and sides) so the box collider fits it closely.
  f.rod('paint', 1.36, 7.9, 'x', -1.45, 2.02, 0, 0xa3a9ac, { seg: 8, spin: Math.PI / 8, scale: [1, 0.82, 1], cast: true, bottom: 0x5d6062 });
  for (const lx of [-5.42, 2.52]) f.rod('paint', 1.1, 0.12, 'x', lx, 2.02, 0, 0x7f8588, { seg: 8, spin: Math.PI / 8, scale: [1, 0.82, 1] });
  f.box('paint', 7.9, 0.1, 0.06, -1.45, 1.86, 1.27, TINT.red);
  f.box('paint', 7.9, 0.1, 0.06, -1.45, 1.86, -1.27, TINT.red);
  f.box('paint', 6.4, 0.06, 0.7, -1.45, 3.0, 0, TINT.steel);                                           // catwalk
  for (const lx of [-3.4, 0.4]) f.cyl('paint', 0.34, 0.34, 0.12, lx, 3.02, 0, TINT.steelDark, { seg: 10 });
  for (const sz of [-1, 1]) {
    f.sign('signLit', SIGN.flammable, 0.8, 0.8, -1.4, 2.25, sz * 1.3, sz > 0 ? 0 : Math.PI);
    for (const lx of [4.3, -3.3, -4.6]) {
      f.rod('matte', 0.5, 0.34, 'z', lx, 0.5, sz * 1.1, TINT.rubber, { seg: 12 });
      f.rod('paint', 0.22, 0.36, 'z', lx, 0.5, sz * 1.1, HUBCAP, { seg: 8 });
    }
  }
  f.sign('signLit', SIGN.flammable, 0.7, 0.7, -5.5, 1.9, 0, -Math.PI / 2);
  for (const sz of [-0.3, 0.3]) f.box('paint', 0.05, 1.9, 0.05, -5.48, 1.05, sz, TINT.steel);          // rear ladder
  for (let i = 0; i < 5; i++) f.box('paint', 0.05, 0.04, 0.6, -5.48, 1.25 + i * 0.38, 0, TINT.steel);
  f.collide(-5.5, 5.5, -1.3, 1.3, 3.05, { tag: 'tanker' });
}

/**
 * Shipping container (2.44 wide, 2.59 high) lying along local X, standing on height y.
 * Returns nothing; the caller registers colliders because stacks share them.
 */
export function container(k, x, z, ry, len, tint, y, withCode) {
  const f = k.at(x, z, ry);
  const dark = new THREE.Color(tint).multiplyScalar(0.55).getHex();
  f.box('metal', len, 2.59, 2.44, 0, y, 0, tint, { bottom: dark, cast: true });
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) f.box('paint', 0.16, 2.59, 0.16, sx * (len / 2 - 0.06), y, sz * 1.16, dark);
    f.box('paint', len, 0.14, 0.12, 0, y + 2.47, sx * 1.18, dark);
    f.box('paint', len, 0.14, 0.12, 0, y, sx * 1.18, dark);
  }
  // Door end (local +X): two leaves, four lock rods.
  f.box('paint', 0.05, 2.3, 2.2, len / 2 + 0.01, y + 0.14, 0, tint, { bottom: dark });
  f.box('paint', 0.07, 2.3, 0.05, len / 2 + 0.02, y + 0.14, 0, dark);
  for (const lz of [-0.8, -0.3, 0.3, 0.8]) f.cyl('paint', 0.025, 0.025, 2.3, len / 2 + 0.06, y + 0.14, lz, TINT.chrome, { seg: 5 });
  if (withCode) {
    f.sign('signLit', SIGN.containerCode, 2.2, 0.55, len / 2 - 1.5, y + 2.05, 1.235, 0);
    f.sign('signLit', SIGN.containerCode, 2.2, 0.55, -len / 2 + 1.5, y + 2.05, -1.235, Math.PI);
  }
}

/** Wheelie skip, 2.2 × 1.3 m footprint, long side along local X. */
export function dumpster(f, lx, tint, lidOpen) {
  const dark = new THREE.Color(tint).multiplyScalar(0.5).getHex();
  f.box('paint', 2.12, 1.1, 1.24, lx, 0.14, 0, tint, { bottom: dark, taper: [1, 0.94], cast: true });
  for (const sx of [-0.7, 0, 0.7]) for (const sz of [-1, 1]) f.box('paint', 0.08, 1.0, 0.05, lx + sx, 0.2, sz * 0.61, dark);
  f.box('paint', 2.2, 0.07, 0.66, lx, 1.24, -0.33, 0x24282b);
  f.box('paint', 2.2, 0.07, 0.66, lx, 1.24, 0.3, 0x24282b, lidOpen ? { rx: -0.9 } : {});
  for (const sx of [-0.85, 0.85]) for (const sz of [-0.5, 0.5]) f.cyl('matte', 0.08, 0.08, 0.14, lx + sx, 0, sz, TINT.rubber, { seg: 6 });
}

export function tyreStack(k, x, z, count, rnd) {
  for (let i = 0; i < count; i++) {
    k.ring('matte', 0.3, 0.125, x + (rnd() - 0.5) * 0.07, 0.125 + i * 0.245, z + (rnd() - 0.5) * 0.07, i % 3 === 1 ? 0x242527 : TINT.rubber, { cast: i === 0 });
  }
}

export function palletStack(k, x, z, count, rnd) {
  for (let i = 0; i < count; i++) {
    const y = i * 0.15;
    const ry = (rnd() - 0.5) * 0.12;
    const tint = rnd() < 0.5 ? TINT.wood : TINT.woodDark;
    k.box('wood', 1.2, 0.025, 1.0, x, y, z, tint, { ry });
    k.box('wood', 1.2, 0.09, 0.84, x, y + 0.025, z, TINT.woodDark, { ry, uv: 0.4 });
    k.box('wood', 1.2, 0.035, 1.0, x, y + 0.115, z, tint, { ry, cast: i === count - 1 });
  }
}

export function crate(k, x, y, z, size, ry, tint) {
  k.box('wood', size, size, size, x, y, z, tint, { ry, cast: true, bottom: TINT.woodDark });
  for (const dy of [0, size - 0.1]) k.box('wood', size + 0.05, 0.1, size + 0.05, x, y + dy, z, TINT.woodDark, { ry });
}

export function trafficCone(k, x, z, rnd) {
  const lean = rnd() < 0.25 ? 1.45 : 0;                     // some have been knocked over
  k.box('matte', 0.34, 0.04, 0.34, x, 0, z, 0x1c1c1e);
  k.cyl('matte', 0.03, 0.14, 0.5, x, lean ? 0.14 : 0.04, z, 0xd2561e, { seg: 8, rz: lean, ry: rnd() * TAU });
  if (!lean) k.cyl('matte', 0.075, 0.1, 0.12, x, 0.22, z, 0xd8d6cc, { seg: 8 });
}

/** Leafless tree: leaning trunk plus recursively forking limbs. The collider covers the trunk only. */
export function deadTree(k, x, z, rnd) {
  const trunkH = 2.6 + rnd() * 0.8;
  const tx = x + (rnd() - 0.5) * 0.5;
  const tz = z + (rnd() - 0.5) * 0.5;
  k.cyl('matte', 0.24, 0.36, 0.3, x, 0, z, TINT.bark, { seg: 7 });
  k.beam('matte', 0.25, 0.16, x, 0.2, z, tx, trunkH, tz, TINT.bark, { seg: 7, cast: true, bottom: 0x241f1a });
  const limb = (ax, ay, az, dx, dy, dz, len, r, depth) => {
    const bx = ax + dx * len;
    const by = ay + dy * len;
    const bz = az + dz * len;
    k.beam('matte', r, r * 0.6, ax, ay, az, bx, by, bz, depth === 0 ? TINT.bark : TINT.barkLight, { seg: depth === 0 ? 6 : 4, cast: depth < 2 });
    if (depth >= 2) return;
    const forks = depth === 0 ? 3 : 2;
    for (let i = 0; i < forks; i++) {
      let nx = dx + (rnd() - 0.5) * 1.5;
      let ny = dy + rnd() * 0.5;
      let nz = dz + (rnd() - 0.5) * 1.5;
      const inv = 1 / Math.hypot(nx, ny, nz);
      nx *= inv; ny *= inv; nz *= inv;
      limb(bx, by, bz, nx, Math.max(ny, 0.15), nz, len * (0.55 + rnd() * 0.2), r * 0.6, depth + 1);
    }
  };
  const limbs = 3 + (rnd() < 0.5 ? 1 : 0);
  for (let i = 0; i < limbs; i++) {
    const a = (i / limbs) * TAU + rnd();
    const up = 0.55 + rnd() * 0.35;
    const flat = Math.sqrt(1 - up * up);
    const startY = i === 0 ? trunkH * 0.72 : trunkH - 0.05;
    const t = startY / trunkH;
    limb(x + (tx - x) * t, startY, z + (tz - z) * t, Math.cos(a) * flat, up, Math.sin(a) * flat, 1.5 + rnd() * 0.7, 0.12, 0);
  }
  k.collide(x - 0.27, x + 0.27, z - 0.27, z + 0.27, trunkH, { tag: 'tree' });
}

/**
 * Street lamp: 7 m pole with an arm reaching toward (dirX, dirZ). Returns the lamp head position.
 * A dead lamp gets a dark, drooping head and no glow.
 */
export function lampPost(k, x, z, dirX, dirZ, dead) {
  const pole = 0x3a4246;
  k.box('concrete', 0.5, 0.25, 0.5, x, 0, z, TINT.concrete);
  k.cyl('paint', 0.07, 0.11, 7.0, x, 0.25, z, pole, { seg: 7, cast: true });
  const hx = x + dirX * 1.55;
  const hz = z + dirZ * 1.55;
  const hy = dead ? 6.75 : 7.25;
  k.beam('paint', 0.06, 0.05, x, 7.15, z, hx, hy + 0.08, hz, pole);
  const ry = Math.atan2(-dirZ, dirX);
  k.box('paint', 0.8, 0.14, 0.34, hx, hy, hz, 0x2a3034, { ry, rz: dead ? -0.5 : 0 });
  if (dead) k.box('matte', 0.56, 0.04, 0.24, hx, hy - 0.05, hz, 0x15171a, { ry, rz: -0.5 });
  else k.box('glow', 0.56, 0.04, 0.24, hx, hy - 0.04, hz, SODIUM, { ry, gain: 5 });
  k.collide(x - 0.16, x + 0.16, z - 0.16, z + 0.16, 7.25, { tag: 'lamp' });
  return new THREE.Vector3(hx, hy - 0.1, hz);
}

// ---------------------------------------------------------------------------------------
// Zones
// ---------------------------------------------------------------------------------------

/** Perimeter: concrete panels, rusted sheets and concertina wire on top, steel gates where the road leaves. */
function buildPerimeter(k, scene, half, wallHeight, wireTexture, rnd) {
  const mid = half + 0.5;
  const span = half * 2 + 2;
  const sheetTints = [0x7a4a2c, 0x8a5a36, 0x6a4a3a, 0x55626a, 0x5e6a58, 0x8f6a44, 0x4e4038];
  // The same wall is built four times in frames turned by 90°: local z = -mid is the wall line.
  const sides = [
    { ry: 0, gate: null },                 // north
    { ry: Math.PI / 2, gate: -25 },        // west  (world z = -local x)
    { ry: Math.PI, gate: null },           // south
    { ry: -Math.PI / 2, gate: 25 },        // east  (world z = local x)
  ];
  for (const { ry, gate } of sides) {
    const f = k.at(0, 0, ry);
    f.box('concrete', span, wallHeight, 1, 0, 0, -mid, 0xd6d4ca, { bottom: 0xb2b0a8, cast: true });
    f.box('concrete', span, 0.14, 1.16, 0, wallHeight, -mid, 0xe0ded4);
    for (let x = -half + 1; x <= half - 1; x += 4) {
      if (gate !== null && Math.abs(x - gate) < 6.5) continue;
      f.box('concrete', 0.5, wallHeight + 0.05, 0.22, x, 0, -half + 0.05, 0xe0ded4, { bottom: 0xb2b0a8 });
    }
    for (let x = -half - 0.2; x < half; x += 2.02) {
      if (rnd() < 0.13) continue;
      const h = 0.5 + rnd() * 0.65;
      f.box('metal', 1.98, h, 0.05, x + 1, wallHeight + 0.1, -mid - 0.2, sheetTints[Math.floor(rnd() * sheetTints.length)],
        { rz: (rnd() - 0.5) * 0.09, rx: (rnd() - 0.5) * 0.12, cast: true });
    }
    for (let x = -half; x <= half; x += 4) f.beam('paint', 0.03, 0.03, x, wallHeight, -half - 0.2, x, wallHeight + 0.62, -half + 0.12, TINT.steelDark, { seg: 4 });
    if (gate !== null) {
      for (const dx of [-5.6, 5.6]) f.box('concrete', 1.1, wallHeight + 0.8, 0.5, gate + dx, 0, -half + 0.1, TINT.concreteLight, { bottom: 0x5c5a54, cast: true });
      f.box('metal', 10.1, wallHeight - 0.3, 0.12, gate, 0.08, -half + 0.02, 0x7088a0, { bottom: 0x3c4a58 });
      for (const y of [0.5, 2.1, 3.7]) f.box('paint', 10.1, 0.16, 0.1, gate, y, -half + 0.1, 0x27303a);
      f.box('paint', 0.2, wallHeight - 0.3, 0.12, gate, 0.08, -half + 0.1, 0x27303a);
      f.sign('signLit', SIGN.hazard, 10, 0.55, gate, 1.25, -half + 0.16, 0);
      f.sign('signLit', SIGN.gate, 2.6, 0.65, gate - 2.6, 2.85, -half + 0.16, 0);
      f.beam('paint', 0.035, 0.035, gate - 0.9, 1.9, -half + 0.2, gate + 0.9, 1.7, -half + 0.2, TINT.chrome, { seg: 4 });   // chain
    }
  }
  k.collide(-mid - 0.5, mid + 0.5, -mid - 0.5, -half, wallHeight + 0.9, { tag: 'wall' });
  k.collide(-mid - 0.5, mid + 0.5, half, mid + 0.5, wallHeight + 0.9, { tag: 'wall' });
  k.collide(-mid - 0.5, -half, -mid - 0.5, mid + 0.5, wallHeight + 0.9, { tag: 'wall' });
  k.collide(half, mid + 0.5, -mid - 0.5, mid + 0.5, wallHeight + 0.9, { tag: 'wall' });

  // Graffiti left by whoever held out here.
  const inset = half - 0.03;
  k.sign('signLit', SIGN.quarantine, 9, 1.1, 12, 2.7, -inset, 0);
  k.sign('signLit', SIGN.keepShut, 8, 1.0, -14, 1.9, -inset, 0, { tint: 0xb9b6aa });
  k.sign('signLit', SIGN.help, 7, 0.9, -inset, 1.8, -6, Math.PI / 2, { tint: 0xd0c8c0 });
  k.sign('signLit', SIGN.survivors, 7.5, 0.95, inset, 2.0, -2, -Math.PI / 2, { tint: 0xb9b6aa });
  k.sign('signLit', SIGN.quarantine, 9, 1.1, -10, 2.7, inset, Math.PI);
  k.sign('signLit', SIGN.help, 6, 0.8, 22, 1.7, inset, Math.PI, { tint: 0xd0c8c0 });

  // Concertina wire: one alpha cut-out strip per side, leaning inward on the angled arms.
  const wireMat = new THREE.MeshBasicMaterial({ map: wireTexture, color: 0x6c7680, alphaTest: 0.4, side: THREE.DoubleSide });
  const strips = [];
  for (let i = 0; i < 4; i++) {
    const g = new THREE.PlaneGeometry(span, 0.6);
    const uv = g.attributes.uv;
    for (let j = 0; j < uv.count; j++) uv.setX(j, uv.getX(j) * (span / 1.6));
    g.rotateX(-0.5);
    g.translate(0, wallHeight + 0.62, -half + 0.05);
    g.rotateY((i * Math.PI) / 2);
    strips.push(g);
  }
  const wire = new THREE.Mesh(mergeGeometries(strips, false), wireMat);
  wire.name = 'world:wire';
  wire.matrixAutoUpdate = false;
  scene.add(wire);
}

/** The canopy on four pillars with two pump islands, and a car abandoned at the pumps. */
function buildCanopy(k, rnd) {
  const roofY = 4.6;
  k.box('paint', 16, 0.6, 9, 0, roofY, 0, 0xc4c8c8, { cast: true });
  for (const sz of [-1, 1]) {
    k.box('paint', 16.12, 0.62, 0.08, 0, roofY - 0.01, sz * 4.52, TINT.red);
    k.box('paint', 16.14, 0.12, 0.1, 0, roofY, sz * 4.52, TINT.white);
    k.sign('signGlow', SIGN.canopy, 6.4, 0.5, 0, roofY + 0.33, sz * 4.575, sz > 0 ? 0 : Math.PI, { tint: 0x9a9a9a });
  }
  for (const sx of [-1, 1]) {
    k.box('paint', 0.08, 0.62, 9.12, sx * 8.02, roofY - 0.01, 0, TINT.red);
    k.box('paint', 0.1, 0.12, 9.14, sx * 8.02, roofY, 0, TINT.white);
  }
  k.collide(-8, 8, -4.5, 4.5, roofY + 0.6, { minY: roofY - 0.05, solid: false, tag: 'canopy' });

  for (const cx of [-4.5, 4.5]) {
    // Island: the kerb, pump and pillars stop bullets individually; one invisible block keeps walkers off it.
    k.box('concrete', 1.2, 0.2, 5.5, cx, 0, 0, TINT.concreteLight, { cast: true });
    for (const sz of [-1, 1]) {
      k.box('matte', 1.22, 0.21, 0.5, cx, 0, sz * 2.51, TINT.yellow);
      k.box('paint', 0.45, roofY - 0.2, 0.45, cx, 0.2, sz * 2.4, 0xd0d2cc, { cast: true, bottom: 0x8f918c });
      k.box('paint', 0.48, 1.0, 0.48, cx, 0.2, sz * 2.4, TINT.red);
      k.sign('signLit', SIGN.noFire, 0.4, 0.4, cx + (cx < 0 ? 0.235 : -0.235), 1.75, sz * 2.4, cx < 0 ? Math.PI / 2 : -Math.PI / 2);
      k.collide(cx - 0.225, cx + 0.225, sz * 2.4 - 0.225, sz * 2.4 + 0.225, roofY, { minY: 0.2, solid: false, tag: 'pillar' });
    }
    k.box('paint', 0.62, 1.0, 1.1, cx, 0.2, 0, 0xcfd1cb, { bottom: 0x8c8e88, cast: true });           // pump cabinet
    k.box('paint', 0.64, 0.3, 1.12, cx, 0.5, 0, TINT.red);
    k.box('paint', 0.66, 0.55, 1.14, cx, 1.2, 0, 0x1d2226);
    k.box('paint', 0.72, 0.1, 1.2, cx, 1.75, 0, TINT.red);
    for (const sx of [-1, 1]) {
      k.sign('signGlow', SIGN.pumpScreen, 0.34, 0.34, cx + sx * 0.335, 1.48, 0.22, sx * Math.PI / 2, { tint: 0x8a8a8a });
      k.box('matte', 0.07, 0.3, 0.1, cx + sx * 0.36, 0.95, -0.3, 0x141517);                            // nozzle
      k.beam('matte', 0.022, 0.022, cx + sx * 0.34, 1.6, -0.42, cx + sx * 0.5, 0.75, -0.36, 0x141517, { seg: 4 });
      k.beam('matte', 0.022, 0.022, cx + sx * 0.5, 0.75, -0.36, cx + sx * 0.37, 1.05, -0.3, 0x141517, { seg: 4 });
    }
    k.box('matte', 0.4, 0.75, 0.4, cx, 0.2, 1.45, 0x2c4a36);                                           // litter bin
    k.box('matte', 0.3, 0.55, 0.24, cx, 0.2, -1.5, TINT.red);                                          // extinguisher box
    k.collide(cx - 0.6, cx + 0.6, -2.75, 2.75, 0.2, { solid: false, tag: 'island' });
    k.collide(cx - 0.33, cx + 0.33, -0.57, 0.57, 1.85, { minY: 0.2, solid: false, tag: 'pump' });
    k.collide(cx - 0.6, cx + 0.6, -2.75, 2.75, 2.0, { bullets: false, tag: 'island' });
  }
  carWreck(k, 0, 0.2, Math.PI / 2, 0x6f8aa0, 'sedan', rnd);
}

/** The boarded-up convenience shop north of the canopy, with its lit sign and the things leaning on it. */
function buildShop(k) {
  const x0 = -5;
  const z1 = -11;                 // front (south) face
  const h = 3.6;
  k.box('concrete', 10, h, 6, 0, 0, -14, 0xc0b79e, { bottom: 0x7a7466, cast: true });
  k.box('concrete', 10.06, 0.5, 6.06, 0, 0, -14, 0x6e6b62);
  k.box('paint', 10.5, 0.2, 6.5, 0, h, -14, 0x4a4d4e, { cast: true });
  k.collide(x0, 5, -17, z1, h + 0.2, { tag: 'shop' });

  // Front: lightbox sign, boarded door, two dark windows.
  k.box('paint', 8.5, 0.98, 0.22, 0, 2.5, z1 + 0.11, 0x1b1d20);
  k.sign('signGlow', SIGN.shop, 8.3 * 0.68, 0.86, -8.3 * 0.16, 2.99, z1 + 0.225, 0, { u: [0, 0.68] });
  k.sign('signFlicker', SIGN.shop, 8.3 * 0.32, 0.86, 8.3 * 0.34, 2.99, z1 + 0.225, 0, { u: [0.68, 1] });
  k.box('wood', 1.5, 2.2, 0.08, 0, 0, z1 + 0.04, TINT.woodDark);
  for (const [y, rz] of [[0.55, 0.12], [1.15, -0.08], [1.75, 0.1]]) k.box('wood', 2.1, 0.2, 0.05, 0, y, z1 + 0.1, TINT.wood, { rz });
  k.sign('signLit', SIGN.closed, 0.6, 0.3, 0, 1.45, z1 + 0.135, 0);
  for (const [cx, w] of [[-2.8, 3.2], [2.25, 2.1]]) {
    k.box('paint', w, 1.5, 0.06, cx, 0.9, z1 + 0.02, 0x0b0f13);
    k.box('paint', w + 0.16, 0.1, 0.1, cx, 0.82, z1 + 0.04, 0x8a8c86);
    k.box('paint', w + 0.16, 0.1, 0.1, cx, 2.4, z1 + 0.04, 0x8a8c86);
    for (const sx of [-1, 1]) k.box('paint', 0.1, 1.68, 0.1, cx + sx * (w / 2 + 0.03), 0.82, z1 + 0.04, 0x8a8c86);
    k.box('wood', w * 1.02, 0.2, 0.05, cx, 1.35, z1 + 0.09, TINT.wood, { rz: 0.32 });
    k.box('wood', w * 1.02, 0.2, 0.05, cx, 1.45, z1 + 0.1, TINT.woodDark, { rz: -0.28 });
    k.box('wood', w * 0.98, 0.2, 0.05, cx, 1.0, z1 + 0.095, TINT.wood, { rz: 0.04 });
  }
  // Vending machine against the front wall (still powered) and a gas-bottle cage on the west side.
  k.box('paint', 1.2, 1.9, 0.75, 4.2, 0, z1 + 0.375, 0x24415f, { cast: true });
  k.sign('signGlow', SIGN.vending, 1.02, 1.72, 4.2, 0.98, z1 + 0.76, 0, { tint: 0xb0b0b0 });
  k.collide(3.6, 4.8, z1, z1 + 0.75, 1.9, { tag: 'vending' });
  k.box('paint', 1.1, 1.7, 2.0, x0 - 0.55, 0, -14, 0x50585e, { cast: true });
  for (const dz of [-0.6, 0, 0.6]) k.cyl('paint', 0.16, 0.16, 1.2, x0 - 0.6, 0.1, -14 + dz, dz === 0 ? 0x8a3a2a : 0x3a5a7a, { seg: 8 });
  k.collide(x0 - 1.1, x0, -15, -13, 1.7, { tag: 'cage' });
  // East wall: meter box, conduit, air conditioner. Back: steel door and a dumpster.
  k.box('paint', 0.12, 0.6, 0.45, 5.06, 1.2, -12.5, 0x7d8286);
  k.beam('paint', 0.03, 0.03, 5.05, 1.8, -12.5, 5.05, h, -12.5, 0x7d8286, { seg: 4 });
  k.box('paint', 0.4, 0.55, 0.9, 5.2, 2.5, -15, 0xa9aca6);
  k.box('paint', 1.0, 2.1, 0.06, 2.6, 0, -17.03, 0x4a5258);
  const d = k.at(-3.1, -17.7, 0);
  dumpster(d, 0, TINT.green, true);
  k.collide(-4.2, -2, -18.35, -17, 1.35, { tag: 'dumpster' });
  // Roof clutter gives the silhouette some life from the title orbit.
  k.box('paint', 1.3, 0.7, 0.9, -2.6, h + 0.2, -14.6, 0x9a9d98, { cast: true });
  k.box('paint', 1.1, 0.6, 0.8, 2.9, h + 0.2, -15.2, 0x8c8f8a, { cast: true });
  k.cyl('paint', 0.12, 0.12, 0.9, 0.6, h + 0.2, -12.4, 0x6a6e70, { seg: 6 });
  k.rod('paint', 0.42, 1.5, 'x', -0.4, h + 0.75, -16, 0xaab0b0, { seg: 10 });
  for (const dx of [-0.5, 0.5]) k.box('paint', 0.08, 0.34, 0.7, -0.4 + dx, h + 0.2, -16, 0x5a5e60);
}

/** The price pylon by the road: tall, lit, visible from most of the arena. */
function buildPylon(k) {
  const x = -17;
  const z = 14;
  k.box('paint', 2.2, 0.8, 0.5, x, 0, z, 0x2a2e32, { cast: true });
  k.box('paint', 2.2, 6.3, 0.42, x, 0.8, z, 0x1a1d20, { cast: true });
  k.sign('signGlow', SIGN.pylon, 2.0, 6.0, x, 3.95, z + 0.22, 0);
  k.sign('signGlow', SIGN.pylon, 2.0, 6.0, x, 3.95, z - 0.22, Math.PI);
  k.collide(x - 1.1, x + 1.1, z - 0.25, z + 0.25, 7.1, { tag: 'pylon' });
}

/** North-east: stacked shipping containers forming lanes. */
function buildContainerYard(k, rnd) {
  container(k, 20.1, -35.78, 0, 12.2, 0x9a4630, 0, true);                    // C1
  container(k, 17.03, -35.78, Math.PI, 6.06, 0x3a5f8f, 2.59, true);          // on top of C1's west half
  k.collide(14, 26.2, -37, -34.56, 2.59, { tag: 'container' });
  k.collide(14, 20.06, -37, -34.56, 5.18, { minY: 2.59, solid: false, tag: 'container' });
  container(k, 34.22, -29.9, Math.PI / 2, 12.2, 0x2f7272, 0, true);          // C2
  k.collide(33, 35.44, -36, -23.8, 2.59, { tag: 'container' });
  container(k, 21.03, -26.78, Math.PI, 6.06, 0xb08a34, 0, false);            // C3
  k.collide(18, 24.06, -28, -25.56, 2.59, { tag: 'container' });
  container(k, 20.1, -17.78, 0, 12.2, 0x35568a, 0, true);                    // C4, double stack
  container(k, 20.1, -17.78, Math.PI, 12.2, 0x9a9c94, 2.59, true);
  k.collide(14, 26.2, -19, -16.56, 5.18, { tag: 'container' });
  container(k, 32.22, -13.97, -Math.PI / 2, 6.06, 0x3c6a48, 0, true);        // C5
  k.collide(31, 33.44, -17, -10.94, 2.59, { tag: 'container' });

  palletStack(k, 22, -9.5, 7, rnd);
  k.collide(21.4, 22.6, -10, -9, 1.05, { tag: 'pallets' });

  // Concrete pipes stacked north of the shop.
  const p = k.at(4.2, -37.2, 0);
  for (const [lz, y] of [[-0.6, 0.6], [0.6, 0.6], [0, 1.64]]) {
    p.rod('concrete', 0.6, 2.4, 'x', 0, y, lz, TINT.concreteLight, { seg: 12, cast: true });
    p.rod('matte', 0.46, 2.42, 'x', 0, y, lz, 0x0c0d0e, { seg: 10 });
  }
  k.collide(3, 5.4, -38.4, -36, 1.2, { tag: 'pipes' });
  k.collide(3, 5.4, -37.8, -36.6, 2.24, { minY: 1.2, solid: false, tag: 'pipes' });
}

/** North-west: the water tower (the tall landmark carrying the beacon) among dead trees. */
function buildTowerField(k, rnd) {
  const cx = -31;
  const cz = -31;
  const leg = 2.7;
  const steel = 0x5c6266;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const x = cx + sx * leg;
      const z = cz + sz * leg;
      k.box('concrete', 0.8, 0.3, 0.8, x, 0, z, TINT.concrete);
      k.box('paint', 0.3, 9.9, 0.3, x, 0.2, z, steel, { cast: true, bottom: TINT.rustDark });
      k.collide(x - 0.2, x + 0.2, z - 0.2, z + 0.2, 10, { tag: 'tower' });
    }
  }
  // Bracing starts above head height (the tallest zombie is 3.9 m) so the base stays walkable.
  const corners = [[-leg, -leg], [leg, -leg], [leg, leg], [-leg, leg]];
  for (let i = 0; i < 4; i++) {
    const [ax, az] = corners[i];
    const [bx, bz] = corners[(i + 1) % 4];
    for (const y of [4.6, 7.2, 9.8]) k.beam('paint', 0.07, 0.07, cx + ax, y, cz + az, cx + bx, y, cz + bz, steel, { seg: 4, cast: true });
    k.beam('paint', 0.05, 0.05, cx + ax, 4.6, cz + az, cx + bx, 7.2, cz + bz, steel, { seg: 4 });
    k.beam('paint', 0.05, 0.05, cx + bx, 4.6, cz + bz, cx + ax, 7.2, cz + az, steel, { seg: 4 });
    k.beam('paint', 0.05, 0.05, cx + ax, 7.2, cz + az, cx + bx, 9.8, cz + bz, steel, { seg: 4 });
    k.beam('paint', 0.05, 0.05, cx + bx, 7.2, cz + bz, cx + ax, 9.8, cz + az, steel, { seg: 4 });
  }
  k.box('paint', 7.2, 0.16, 7.2, cx, 9.95, cz, 0x4a4f52, { cast: true });                              // platform
  for (let i = 0; i < 4; i++) {
    const [ax, az] = corners[i];
    const [bx, bz] = corners[(i + 1) % 4];
    const s = 3.5 / leg;
    k.beam('paint', 0.03, 0.03, cx + ax * s, 10.9, cz + az * s, cx + bx * s, 10.9, cz + bz * s, steel, { seg: 4 });
    k.beam('paint', 0.03, 0.03, cx + ax * s, 10.1, cz + az * s, cx + ax * s, 10.9, cz + az * s, steel, { seg: 4 });
  }
  k.cyl('metal', 3.2, 3.2, 4.1, cx, 10.1, cz, 0xa39a86, { seg: 16, cast: true, bottom: 0x6a5a48 });
  k.cyl('paint', 3.3, 3.3, 0.14, cx, 11.4, cz, 0x5a4a3c, { seg: 16 });
  k.cyl('paint', 3.3, 3.3, 0.14, cx, 13.0, cz, 0x5a4a3c, { seg: 16 });
  k.cyl('paint', 0.15, 3.45, 1.5, cx, 14.2, cz, 0x6e665a, { seg: 16, cast: true });
  k.cyl('paint', 0.05, 0.05, 0.9, cx, 15.6, cz, steel, { seg: 5 });
  k.curvedSign('signLit', SIGN.tank, 3.23, 1.5, 1.7, cx, 12.2, cz, Math.PI / 4, { tint: 0xc8c4b8 });
  k.collide(cx - 3.2, cx + 3.2, cz - 3.2, cz + 3.2, 14.2, { minY: 10, solid: false, tag: 'tower' });
  k.cyl('paint', 0.2, 0.2, 10, cx, 0, cz, 0x4f565c, { seg: 8, cast: true, bottom: TINT.rustDark });    // riser pipe
  k.collide(cx - 0.22, cx + 0.22, cz - 0.22, cz + 0.22, 10, { tag: 'tower' });
  // Access ladder up the south-east leg.
  const lx = cx + leg + 0.22;
  const lz = cz + leg;
  for (const dz of [-0.22, 0.22]) k.box('paint', 0.04, 9.6, 0.04, lx, 0.4, lz + dz, steel);
  for (let y = 0.7; y < 10; y += 0.42) k.box('paint', 0.03, 0.03, 0.44, lx, y, lz, steel);

  for (const [x, z] of [[-17, -33], [-23.5, -38.5], [-38.5, -21], [-27, -14], [-37, -9.5], [-12.5, -22.5], [-39, -38.5]]) deadTree(k, x, z, rnd);
}

/** South-east: a bus slewed across the road with the pile-up around it. */
function buildCrashSite(k, rnd) {
  busWreck(k, 27.275, 24.25, Math.PI / 2);
  carWreck(k, 23.8, 24.3, 0, 0xb9b9b2, 'sedan', rnd);              // ran into the side of the bus
  carWreck(k, 14.2, 27.1, Math.PI, 0x3a3a3a, 'burnt', rnd);
  carWreck(k, 33.9, 23.2, -Math.PI / 2, 0xb89a2a, 'taxi', rnd);
  pickupWreck(k, 18.6, 35.95, 0, 0x5a3a30);
  crate(k, 31.6, 0, 36.05, 1.1, 0.05, TINT.wood);
  crate(k, 32.72, 0, 36.05, 1.1, -0.04, TINT.woodDark);
  crate(k, 32.1, 1.1, 36.05, 1.0, 0.2, TINT.wood);
  k.collide(31.05, 33.27, 35.5, 36.6, 1.1, { tag: 'crates' });
  k.collide(31.6, 32.6, 35.55, 36.55, 2.1, { minY: 1.1, solid: false, tag: 'crates' });
  for (const [x, z] of [[36.6, 22.3], [36.9, 30.6], [30.6, 31.2], [24.6, 19.4], [10.5, 29.2]]) trafficCone(k, x, z, rnd);
}

/** South-west and west: dumpsters, tyres, pallets, crates and a car stripped on blocks. */
function buildScrapyard(k, rnd) {
  const d = k.at(-34.8, 37.2, 0);
  dumpster(d, -1.1, TINT.green, false);
  dumpster(d, 1.1, TINT.blue, true);
  k.collide(-37, -32.6, 36.55, 37.85, 1.35, { tag: 'dumpster' });

  for (const dx of [-0.87, 0, 0.87]) tyreStack(k, -27 + dx, 34, dx === 0 ? 5 : 4, rnd);
  k.collide(-28.3, -25.7, 33.57, 34.43, 1.1, { tag: 'tyres' });
  k.ring('matte', 0.3, 0.125, -24.6, 0.125, 32.6, TINT.rubber);
  k.ring('matte', 0.3, 0.125, -29.3, 0.3, 35.6, TINT.rubber, { rx: 1.2 });

  palletStack(k, -20.6, 37, 9, rnd);
  palletStack(k, -19.4, 37, 6, rnd);
  k.collide(-21.2, -20, 36.5, 37.5, 1.35, { tag: 'pallets' });
  k.collide(-20, -18.8, 36.5, 37.5, 0.9, { tag: 'pallets' });

  crate(k, -13.06, 0, 34, 1.1, 0.03, TINT.wood);
  crate(k, -11.94, 0, 34, 1.1, -0.05, TINT.woodDark);
  crate(k, -12.6, 1.1, 34, 1.0, 0.3, TINT.wood);
  k.collide(-13.62, -11.38, 33.45, 34.55, 1.1, { tag: 'crates' });
  k.collide(-13.1, -12.1, 33.5, 34.5, 2.1, { minY: 1.1, solid: false, tag: 'crates' });

  carWreck(k, -27, 3.9, 0, 0x7a7f84, 'blocks', rnd);
  tyreStack(k, -36.48, 10.43, 4, rnd);
  tyreStack(k, -35.62, 10.43, 3, rnd);
  k.collide(-36.9, -35.2, 10, 10.86, 1.0, { tag: 'tyres' });
  k.ring('matte', 0.3, 0.125, -33.9, 0.125, 9.2, TINT.rubber);
  for (const [x, z] of [[-34.4, 19.6], [-34.2, 27.4], [-37.6, 28.8], [-14.4, 19.2]]) trafficCone(k, x, z, rnd);
}

/** Billboard standing outside the south wall: a landmark for the south-west, lit by its own small lamps. */
function buildBillboard(k) {
  const x = -26;
  const z = 49.5;
  for (const dx of [-4.5, 4.5]) k.box('paint', 0.4, 11.4, 0.4, x + dx, 0, z, 0x3a3f42);
  k.box('paint', 12.4, 6.4, 0.3, x, 5.1, z, 0x22262a);
  k.sign('signGlow', SIGN.billboard, 12, 6, x, 8.3, z - 0.16, Math.PI, { tint: 0x6e6e6e, bottom: 0x3c3c3c });
  k.box('paint', 12.4, 0.1, 0.9, x, 5.0, z - 0.5, 0x2c3033);
  for (const dx of [-3.6, 0, 3.6]) {
    k.beam('paint', 0.03, 0.03, x + dx, 11.5, z, x + dx, 11.9, z - 1.1, 0x2c3033, { seg: 4 });
    k.box('glow', 0.5, 0.08, 0.2, x + dx, 11.82, z - 1.1, 0xfff0c8, { gain: dx === 0 ? 0.15 : 3 });   // the middle lamp has failed
  }
}

// ---------------------------------------------------------------------------------------
// Sky, horizon, ambience
// ---------------------------------------------------------------------------------------

const SKY_VERTEX = /* glsl */`
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const SKY_FRAGMENT = /* glsl */`
uniform vec3 uHorizon;
uniform vec3 uZenith;
uniform vec3 uMoonDir;
uniform vec3 uMoonColor;
uniform float uTime;
varying vec3 vDir;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
             mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x), f.y);
}
float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) { v += a * vnoise(p); p = p * 2.03 + 11.7; a *= 0.5; }
  return v;
}

void main() {
  vec3 d = normalize(vDir);
  float h = max(d.y, 0.0);
  vec3 col = mix(uHorizon, uZenith, 1.0 - exp(-h * 3.2));

  float ang = acos(clamp(dot(d, uMoonDir), -1.0, 1.0));
  float halo = exp(-ang * 7.0) * 0.5 + exp(-ang * 26.0) * 0.9;
  // A broad pale band along the horizon below the moon.
  float band = exp(-h * 9.0) * exp(-ang * 1.6) * step(0.0, d.y);
  col += uMoonColor * (halo * 0.16 + band * 0.05);

  // Thin drifting cloud, lit where it passes near the moon.
  vec2 cuv = d.xz / (d.y + 0.28) * 1.15 + uTime * vec2(0.0045, 0.0018);
  float cloud = smoothstep(0.5, 0.82, fbm(cuv)) * smoothstep(0.03, 0.3, d.y);
  vec3 cloudCol = uHorizon * 1.25 + uMoonColor * (0.03 + 0.5 * exp(-ang * 4.0));
  col = mix(col, cloudCol, cloud * 0.55);

  // Moon disc with maria. The gain stays under the tone curve's shoulder: driven much harder,
  // seas and highlands both clip to the same white and the disc reads as a blank hole.
  float disc = 1.0 - smoothstep(0.0255, 0.0275, ang);
  vec2 mp = (d - uMoonDir).xy * 52.0;
  float maria = 0.25 + 0.75 * smoothstep(0.35, 0.75, fbm(mp + 3.0));
  col = mix(col, uMoonColor * 1.9 * maria, disc * (1.0 - cloud * 0.5));

  col += (hash21(gl_FragCoord.xy) - 0.5) * 0.0025;      // dither the dark gradient
  gl_FragColor = vec4(max(col, 0.0), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const DUST_LAMPS = 6;

const DUST_VERTEX = /* glsl */`
uniform float uTime;
uniform float uViewHeight;
uniform vec3 uCamera;
uniform vec3 uBase;
uniform vec3 uLampPos[${DUST_LAMPS}];
uniform vec3 uLampColor[${DUST_LAMPS}];
attribute float aSeed;
varying vec3 vColor;
void main() {
  // Motes live in a box that wraps around the camera, so a small pool fills any view.
  const vec3 box = vec3(36.0, 8.0, 36.0);
  vec3 p = position;
  p.x += uTime * (0.012 + 0.01 * aSeed);
  p.z += uTime * 0.006 + 0.01 * sin(uTime * 0.21 + aSeed * 40.0);
  p.y += 0.012 * sin(uTime * 0.33 + aSeed * 91.0) - uTime * 0.0025 * aSeed;
  vec3 w = vec3(
    (fract(p.x - uCamera.x / box.x) - 0.5) * box.x + uCamera.x,
    fract(p.y) * box.y + 0.15,
    (fract(p.z - uCamera.z / box.z) - 0.5) * box.z + uCamera.z);
  vec4 mv = viewMatrix * vec4(w, 1.0);
  gl_Position = projectionMatrix * mv;
  float dist = max(-mv.z, 0.05);
  gl_PointSize = clamp((0.022 + 0.03 * aSeed) * projectionMatrix[1][1] * uViewHeight * 0.5 / dist, 1.0, 4.5);
  vec3 c = uBase;
  for (int i = 0; i < ${DUST_LAMPS}; i++) {
    vec3 dl = uLampPos[i] - w;
    c += uLampColor[i] / (1.0 + dot(dl, dl) * 0.11);
  }
  float fade = smoothstep(0.8, 2.5, dist) * (1.0 - smoothstep(12.0, 17.0, dist));
  vColor = c * fade;
}`;

const DUST_FRAGMENT = /* glsl */`
varying vec3 vColor;
void main() {
  float r = length(gl_PointCoord - 0.5);
  float a = smoothstep(0.5, 0.08, r);
  gl_FragColor = vec4(vColor * a, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** Sky dome (gradient, moon, clouds) plus stars. Returned group is re-centred on the camera every frame. */
function buildSky(moonDir) {
  const group = new THREE.Group();
  group.name = 'world:sky';
  const skyMat = new THREE.ShaderMaterial({
    uniforms: {
      uHorizon: { value: new THREE.Color(FOG_COLOR) },
      uZenith: { value: new THREE.Color(SKY_ZENITH) },
      uMoonDir: { value: moonDir.clone() },
      uMoonColor: { value: new THREE.Color(0xdfe8ff) },
      uTime: { value: 0 },
    },
    vertexShader: SKY_VERTEX,
    fragmentShader: SKY_FRAGMENT,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(SKY_RADIUS, 32, 20), skyMat);
  dome.frustumCulled = false;
  dome.renderOrder = 10;            // after the opaque world: most of it is hidden, so it costs little fill
  group.add(dome);

  const rnd = mulberry32(31337);
  const count = 1100;
  const pos = new Float32Array(count * 3);
  const col = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const y = 0.03 + rnd() * 0.97;
    const a = rnd() * TAU;
    const flat = Math.sqrt(1 - y * y);
    pos[i * 3] = Math.cos(a) * flat * (SKY_RADIUS - 8);
    pos[i * 3 + 1] = y * (SKY_RADIUS - 8);
    pos[i * 3 + 2] = Math.sin(a) * flat * (SKY_RADIUS - 8);
    const nearMoon = Math.max(0, pos[i * 3] * moonDir.x + pos[i * 3 + 1] * moonDir.y + pos[i * 3 + 2] * moonDir.z) / (SKY_RADIUS - 8);
    const b = (0.12 + Math.pow(rnd(), 4) * 1.5) * Math.min(1, y * 5) * (nearMoon > 0.93 ? 0.25 : 1);
    const warm = rnd();
    col[i * 3] = b * (0.8 + 0.2 * warm);
    col[i * 3 + 1] = b * 0.9;
    col[i * 3 + 2] = b * (1.0 - 0.2 * warm);
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  starGeo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const stars = new THREE.Points(starGeo, new THREE.PointsMaterial({
    size: 1.7, sizeAttenuation: false, vertexColors: true, transparent: true, depthWrite: false,
    blending: THREE.AdditiveBlending, fog: false,
  }));
  stars.frustumCulled = false;
  group.add(stars);
  return { group, skyMat };
}

/** Two rings of tree silhouettes beyond the wall and a jagged band of far hills: the void is never visible. */
function buildHorizon(scene, treelineTexture) {
  const fog = new THREE.Color(FOG_COLOR);
  const rings = [
    { radius: 70, height: 15, repeat: 5, tint: 0.16, offset: 0 },       // the arena's corners reach 65 m
    { radius: 90, height: 22, repeat: 6, tint: 0.1, offset: 0.37 },
  ];
  for (const r of rings) {
    const geo = new THREE.CylinderGeometry(r.radius, r.radius, r.height, 64, 1, true);
    geo.translate(0, r.height / 2 - 0.4, 0);
    const tex = treelineTexture.clone();
    tex.repeat.set(r.repeat, 1);
    tex.offset.set(r.offset, 0);
    tex.needsUpdate = true;
    const mat = new THREE.MeshBasicMaterial({
      map: tex, color: fog.clone().multiplyScalar(r.tint), alphaTest: 0.5, side: THREE.BackSide,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = 'world:treeline';
    mesh.matrixAutoUpdate = false;
    scene.add(mesh);
  }

  // Hills: a ring of triangles with a periodic ragged crest, a touch darker than the horizon.
  const segs = 96;
  const radius = 290;        // at most 354 m from any spot in the arena: always inside the sky dome
  const pos = new Float32Array((segs + 1) * 2 * 3);
  const index = [];
  for (let i = 0; i <= segs; i++) {
    const u = (i / segs) * TAU;
    const crest = 26 + 12 * Math.sin(u * 3 + 0.6) + 8 * Math.sin(u * 7 + 2.1) + 5 * Math.sin(u * 13 + 4) + 3 * Math.sin(u * 29 + 1);
    pos.set([Math.cos(u) * radius, -4, Math.sin(u) * radius, Math.cos(u) * radius, crest, Math.sin(u) * radius], i * 6);
    if (i < segs) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  }
  const hillGeo = new THREE.BufferGeometry();
  hillGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  hillGeo.setIndex(index);
  const hills = new THREE.Mesh(hillGeo, new THREE.MeshBasicMaterial({ color: fog.clone().multiplyScalar(0.62), fog: false, side: THREE.DoubleSide }));
  hills.name = 'world:hills';
  hills.matrixAutoUpdate = false;
  scene.add(hills);
}

/**
 * Dead-grass tufts on the soil and small rubble everywhere: no colliders, one draw call each.
 * Tufts are crossed quads with up-facing normals, so they shade like the ground they stand on.
 */
function buildClutter(k, scene, tuftTexture, rnd, half) {
  const onTarmac = (x, z) => (Math.abs(x) < 27 && z > -23 && z < ROAD_Z0 + 1.5) || (z > ROAD_Z0 - 0.5 && z < ROAD_Z1 + 0.5);
  const inYard = (x, z) => x > 9 && z < -7;
  const blocked = (x, z, pad) => k.colliders.some((c) => c.solid && x > c.minX - pad && x < c.maxX + pad && z > c.minZ - pad && z < c.maxZ + pad);

  const pos = [];
  const uv = [];
  const col = [];
  const index = [];
  const tint = new THREE.Color();
  const addTuft = (x, z, size) => {
    const a = rnd() * Math.PI;
    const shade = 0.2 + rnd() * 0.16;
    tint.setRGB(shade * 1.05, shade, shade * 0.82);
    for (let q = 0; q < 2; q++) {
      const dx = Math.cos(a + q * 1.57) * size * 0.75;
      const dz = Math.sin(a + q * 1.57) * size * 0.75;
      const base = pos.length / 3;
      pos.push(x - dx, 0, z - dz, x + dx, 0, z + dz, x + dx, size, z + dz, x - dx, size, z - dz);
      uv.push(0, 0, 1, 0, 1, 1, 0, 1);
      for (let i = 0; i < 4; i++) col.push(tint.r, tint.g, tint.b);
      index.push(base, base + 1, base + 2, base, base + 2, base + 3, base, base + 2, base + 1, base, base + 3, base + 2);   // both windings
    }
  };
  let placed = 0;
  for (let tries = 0; tries < 6000 && placed < 950; tries++) {
    const x = (rnd() * 2 - 1) * (half - 0.4);
    const z = (rnd() * 2 - 1) * (half - 0.4);
    if (onTarmac(x, z) || blocked(x, z, 0.25) || (inYard(x, z) && rnd() < 0.75)) continue;
    addTuft(x, z, 0.28 + rnd() * 0.3);
    if (rnd() < 0.45) addTuft(x + (rnd() - 0.5) * 0.9, z + (rnd() - 0.5) * 0.9, 0.2 + rnd() * 0.2);
    placed++;
  }
  // Weeds pushing up along the broken edge of the tarmac.
  for (let i = 0; i < 90; i++) {
    const side = rnd() < 0.5 ? -1 : 1;
    const x = rnd() < 0.5 ? side * (26 + rnd() * 0.8) : (rnd() * 2 - 1) * 26;
    const z = Math.abs(x) >= 26 ? -22 + rnd() * 40 : -22.4 + rnd() * 0.8;
    if (!blocked(x, z, 0.25)) addTuft(x, z, 0.22 + rnd() * 0.2);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  const normals = new Float32Array(pos.length);
  for (let i = 1; i < normals.length; i += 3) normals[i] = 1;
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setIndex(index);
  const tufts = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ map: tuftTexture, alphaTest: 0.45, vertexColors: true }));
  tufts.name = 'world:tufts';
  tufts.receiveShadow = true;
  tufts.matrixAutoUpdate = false;
  scene.add(tufts);

  // Rubble: stones on the soil, broken bits of kerb and brick on the tarmac.
  for (let i = 0; i < 260; i++) {
    const x = (rnd() * 2 - 1) * (half - 0.5);
    const z = (rnd() * 2 - 1) * (half - 0.5);
    if (blocked(x, z, 0.3)) continue;
    const tarmac = onTarmac(x, z);
    if (tarmac && rnd() < 0.5) continue;
    const size = (tarmac ? 0.05 : 0.07) + rnd() * rnd() * (tarmac ? 0.12 : 0.26);
    k.box('concrete', size * (1 + rnd()), size * 0.6, size * (1 + rnd() * 0.6), x, -size * 0.12, z,
      tarmac && rnd() < 0.3 ? 0x8a5a44 : (rnd() < 0.5 ? TINT.concrete : TINT.concreteDark), { ry: rnd() * TAU, rx: (rnd() - 0.5) * 0.4, rz: (rnd() - 0.5) * 0.4, uv: 1.5 });
  }
}

/** Deterministic 0..1 hash of a number (no allocation, no state): drives the flicker patterns. */
function hash1(n) {
  const s = Math.sin(n * 127.1 + 11.3) * 43758.5453;
  return s - Math.floor(s);
}

/** Failing fluorescent tube: mostly on, with a stuttering drop-out in some 2-second slots. */
function tubeFlicker(t) {
  const slot = Math.floor(t * 0.5);
  const u = t * 0.5 - slot;
  let v = 1;
  if (hash1(slot) > 0.42) {
    const start = hash1(slot + 17.3) * 0.7;
    const len = 0.1 + hash1(slot + 5.1) * 0.18;
    if (u > start && u < start + len) v = hash1(slot * 31 + Math.floor((u - start) * 70)) > 0.5 ? 0.08 : 0.7;
  }
  return v * (0.95 + 0.05 * Math.sin(t * 97));
}

// ---------------------------------------------------------------------------------------
// The world
// ---------------------------------------------------------------------------------------

export function createWorld(ctx) {
  const { scene, renderer, camera } = ctx;
  const arena = ctx.config.arena;
  const half = arena.half;
  const isLowSpec = () => ctx.quality.name === 'low' || ctx.isTouch;
  const anisotropy = () => Math.min(isLowSpec() ? ANISOTROPY_LOW : ANISOTROPY, renderer.capabilities.getMaxAnisotropy());
  const lowSpec = isLowSpec();
  const maxAniso = anisotropy();
  const rnd = mulberry32(20261212);

  scene.fog = new THREE.FogExp2(FOG_COLOR, FOG_DENSITY);
  scene.background = new THREE.Color(FOG_COLOR);

  // ---- textures and materials ----
  const atlas = toTexture(paintSignAtlas(), { anisotropy: maxAniso });
  const concreteTex = toTexture(paintConcrete(), { repeat: true, anisotropy: maxAniso });
  const metalTex = toTexture(paintCorrugated(), { repeat: true, anisotropy: maxAniso });
  const woodTex = toTexture(paintWood(), { repeat: true, anisotropy: maxAniso });
  const glowTex = toTexture(paintGlow());
  const wireTex = toTexture(paintWire(), { repeat: true, anisotropy: maxAniso });
  const treelineTex = toTexture(paintTreeline(), { repeat: true });
  const tuftTex = toTexture(paintTuft());

  const flickerSignMat = new THREE.MeshBasicMaterial({ map: atlas, alphaTest: 0.5, vertexColors: true });
  const materials = {
    concrete: new THREE.MeshLambertMaterial({ map: concreteTex, vertexColors: true }),
    metal: new THREE.MeshStandardMaterial({ map: metalTex, vertexColors: true, roughness: 0.62, metalness: 0.3 }),
    wood: new THREE.MeshLambertMaterial({ map: woodTex, vertexColors: true }),
    paint: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.2 }),
    matte: new THREE.MeshLambertMaterial({ vertexColors: true }),
    glow: new THREE.MeshBasicMaterial({ vertexColors: true }),
    signGlow: new THREE.MeshBasicMaterial({ map: atlas, alphaTest: 0.5, vertexColors: true }),
    signLit: new THREE.MeshLambertMaterial({ map: atlas, alphaTest: 0.5, vertexColors: true }),
    signFlicker: flickerSignMat,
  };
  materials.signGlow.color.setScalar(1.5);

  // Everything of the arena that another world must not show hangs under one group: the ground,
  // the props, the fence, the clutter, the horizon, the halos and the beacon. The lights, the sky
  // and the dust stay in the scene itself: whichever world is shown uses them (see setVisible).
  const arenaGroup = new THREE.Group();
  arenaGroup.name = 'arena';
  scene.add(arenaGroup);

  // ---- ground ----
  const groundSize = lowSpec ? 1024 : 2048;
  const groundMap = toTexture(paintGround(groundSize, GROUND_COLOR), { anisotropy: maxAniso });
  const groundRough = toTexture(paintGround(groundSize / 2, GROUND_ROUGH), { srgb: false, anisotropy: maxAniso });
  const grainTex = toTexture(paintGrain(), { srgb: false, repeat: true, anisotropy: maxAniso });
  grainTex.repeat.set(GROUND_SPAN / 3.2, GROUND_SPAN / 3.2);
  const filteredTextures = [atlas, concreteTex, metalTex, woodTex, wireTex, groundMap, groundRough, grainTex];
  const groundMat = new THREE.MeshStandardMaterial({
    map: groundMap, roughnessMap: groundRough, roughness: 1, metalness: 0, bumpMap: grainTex, bumpScale: 0.9,
  });
  // The tiled grain also modulates the albedo, so the 6 cm/texel ground plan stays crisp underfoot.
  groundMat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <map_fragment>',
      '#include <map_fragment>\n\tdiffuseColor.rgb *= 0.74 + 0.52 * texture2D( bumpMap, vBumpMapUv ).g;',
    );
  };
  {
    const e = GROUND_EXTENT;
    const geo = new THREE.BufferGeometry();
    const uvOf = (v) => (v + GROUND_SPAN / 2) / GROUND_SPAN;
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-e, 0, -e, e, 0, -e, e, 0, e, -e, 0, e]), 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]), 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([
      uvOf(-e), 1 - uvOf(-e), uvOf(e), 1 - uvOf(-e), uvOf(e), 1 - uvOf(e), uvOf(-e), 1 - uvOf(e),
    ]), 2));
    geo.setIndex([0, 2, 1, 0, 3, 2]);
    const ground = new THREE.Mesh(geo, groundMat);
    ground.name = 'world:ground';
    ground.receiveShadow = true;
    ground.matrixAutoUpdate = false;
    arenaGroup.add(ground);
  }

  // ---- static geometry and colliders ----
  const k = createKit();
  buildPerimeter(k, arenaGroup, half, arena.wallHeight, wireTex, rnd);
  buildCanopy(k, rnd);
  buildShop(k);
  buildPylon(k);
  buildContainerYard(k, rnd);
  buildTowerField(k, rnd);
  buildCrashSite(k, rnd);
  buildScrapyard(k, rnd);
  buildBillboard(k);
  tankerTruck(k, 25.5, 4.3, 0);
  carWreck(k, 9.9, -13.4, Math.PI / 2, 0x7a2f2a, 'sedan', rnd);       // parked beside the shop

  barrierLine(k, -9, 17, 'x', 2, rnd);        // forecourt edge, either side of the driveway
  barrierLine(k, 9, 17, 'x', 2, rnd);
  barrierLine(k, -14, -3, 'z', 2, rnd);
  barrierLine(k, 14, 0, 'z', 2, rnd);
  barrierLine(k, -1, -27, 'x', 2, rnd);       // behind the shop
  barrierLine(k, -22, -26, 'z', 2, rnd);      // tower field
  barrierLine(k, -36, 23, 'z', 2, rnd);       // road blocks short of both gates
  barrierLine(k, 38.7, 27, 'z', 2, rnd);
  barrierLine(k, 0, 36, 'x', 2, rnd);         // south verge

  // Street lamps: four burning, one dead (the tower field is left to the moon).
  const lampHeads = [
    lampPost(k, -20, 18.6, 0, 1, false),
    lampPost(k, 20, 31.4, 0, -1, false),
    lampPost(k, 29, -21.5, -1, 0, false),
    lampPost(k, -29.5, 40.2, 0, -1, false),
  ];
  lampPost(k, -21, -19, 0.7, 0.7, true);
  buildClutter(k, arenaGroup, tuftTex, rnd, half);

  k.finish(arenaGroup, materials);
  const colliders = k.colliders;

  // ---- lights ----
  const hemi = new THREE.HemisphereLight(0x6c94b8, 0x7b94ad, 1.35);
  scene.add(hemi);

  const cosL = Math.cos(MOON_LIGHT_ELEVATION);
  const moonLightDir = new THREE.Vector3(MOON_AZIMUTH_X * cosL, Math.sin(MOON_LIGHT_ELEVATION), MOON_AZIMUTH_Z * cosL).normalize();
  const cosD = Math.cos(MOON_DISC_ELEVATION);
  const moonDiscDir = new THREE.Vector3(MOON_AZIMUTH_X * cosD, Math.sin(MOON_DISC_ELEVATION), MOON_AZIMUTH_Z * cosD).normalize();

  const moon = new THREE.DirectionalLight(MOON_LIGHT, 2.1);
  moon.position.copy(moonLightDir).multiplyScalar(140);
  moon.target.position.set(0, 0, 0);
  scene.add(moon);
  scene.add(moon.target);
  fitShadowCamera(moon, half + 2, 16);
  moon.shadow.bias = -0.0006;
  moon.shadow.normalBias = 0.06;

  function applyQuality() {
    const q = ctx.quality;
    const size = q.shadowMap > 0 ? q.shadowMap : 1024;
    moon.castShadow = !!q.shadows;
    if (moon.shadow.mapSize.x !== size) {
      moon.shadow.mapSize.set(size, size);
      if (moon.shadow.map) { moon.shadow.map.dispose(); moon.shadow.map = null; }
    }
    // The preset can be switched in the settings menu; three.js only re-reads a texture's
    // filtering when the texture is uploaded again.
    const aniso = anisotropy();
    for (const texture of filteredTextures) {
      if (texture.anisotropy === aniso) continue;
      texture.anisotropy = aniso;
      texture.needsUpdate = true;
    }
  }
  applyQuality();
  ctx.events.on('quality:change', applyQuality);

  const lampLights = lampHeads.map((p) => {
    const light = new THREE.PointLight(SODIUM, 240, 27, 2);
    light.position.copy(p);
    scene.add(light);
    return light;
  });
  const canopyLight = new THREE.PointLight(TUBE_WHITE, 85, 26, 2);
  canopyLight.position.set(0, 4.3, 0);
  scene.add(canopyLight);
  const shopLight = new THREE.PointLight(0xff5a40, 40, 15, 2);
  shopLight.position.set(-0.5, 2.7, -9.4);
  scene.add(shopLight);
  const CANOPY_INTENSITY = canopyLight.intensity;
  const SHOP_INTENSITY = shopLight.intensity;
  const BUZZ_INTENSITY = lampLights[1].intensity;

  // Canopy tubes and the ceiling they light are one unlit mesh, so both stutter together with the
  // point light (a lit ceiling this close to the light would burn out into a single hot spot).
  const tubeMat = new THREE.MeshBasicMaterial({ vertexColors: true });
  {
    const tubeXs = [-5.8, -1.9, 1.9, 5.8];
    const tint = new THREE.Color(TUBE_WHITE);
    const fillColor = (geo, brightnessAt) => {
      const pos = geo.attributes.position;
      const col = new Float32Array(pos.count * 3);
      for (let i = 0; i < pos.count; i++) {
        const b = brightnessAt(pos.getX(i), pos.getZ(i));
        col[i * 3] = tint.r * b;
        col[i * 3 + 1] = tint.g * b;
        col[i * 3 + 2] = tint.b * b;
      }
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    };
    const parts = [];
    for (const x of tubeXs) {
      const g = new THREE.BoxGeometry(0.16, 0.06, 6.4);
      g.translate(x, 4.5, 0);
      fillColor(g, () => 3.2);
      parts.push(g);
    }
    const ceiling = new THREE.PlaneGeometry(15.5, 8.5, 31, 10);
    ceiling.rotateX(Math.PI / 2);
    ceiling.translate(0, 4.56, 0);
    fillColor(ceiling, (x, z) => {
      let b = 0.05;
      const along = 1 / (1 + Math.pow(Math.max(0, Math.abs(z) - 3) / 0.8, 2));
      for (const tx of tubeXs) b += (0.2 * along) / (1 + Math.pow((x - tx) / 0.7, 2));
      return b;
    });
    parts.push(ceiling);
    const mesh = new THREE.Mesh(mergeGeometries(parts, false), tubeMat);
    mesh.name = 'world:tubes';
    mesh.matrixAutoUpdate = false;
    arenaGroup.add(mesh);
  }

  // Halos: additive sprites on every burning lamp, and the beacon on the water tower.
  const haloMat = new THREE.SpriteMaterial({ map: glowTex, color: SODIUM, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });
  const buzzHaloMat = haloMat.clone();
  lampHeads.forEach((p, i) => {
    const s = new THREE.Sprite(i === 1 ? buzzHaloMat : haloMat);
    s.position.copy(p);
    s.scale.set(3.4, 3.4, 1);
    arenaGroup.add(s);
  });
  const beaconPos = new THREE.Vector3(-31, 16.6, -31);
  const beaconMat = new THREE.MeshBasicMaterial({ color: 0xff2a1a });
  const beaconColor = new THREE.Color(0xff2a1a);
  const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.17, 8, 6), beaconMat);
  beacon.position.copy(beaconPos);
  beacon.matrixAutoUpdate = false;
  beacon.updateMatrix();
  arenaGroup.add(beacon);
  const beaconHaloMat = new THREE.SpriteMaterial({ map: glowTex, color: 0xff2a1a, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false });
  const beaconHalo = new THREE.Sprite(beaconHaloMat);
  beaconHalo.position.copy(beaconPos);
  arenaGroup.add(beaconHalo);

  // ---- sky and horizon ----
  const sky = buildSky(moonDiscDir);
  scene.add(sky.group);
  buildHorizon(arenaGroup, treelineTex);

  // ---- drifting dust, catching the lamp light ----
  const dustCount = Math.round(520 * (ctx.quality.particles || 1));
  const dustGeo = new THREE.BufferGeometry();
  {
    const pos = new Float32Array(dustCount * 3);
    const seed = new Float32Array(dustCount);
    for (let i = 0; i < dustCount; i++) {
      pos[i * 3] = Math.random();
      pos[i * 3 + 1] = Math.random();
      pos[i * 3 + 2] = Math.random();
      seed[i] = Math.random();
    }
    dustGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    dustGeo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
  }
  const dustLights = [...lampLights, canopyLight, shopLight];
  const dustMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uViewHeight: { value: 720 },
      uCamera: { value: new THREE.Vector3() },
      uBase: { value: new THREE.Color(0x56667a).multiplyScalar(0.3) },
      uLampPos: { value: dustLights.map((l) => l.position.clone()) },
      uLampColor: { value: dustLights.map((l) => l.color.clone().multiplyScalar(l.intensity / 60)) },
    },
    vertexShader: DUST_VERTEX,
    fragmentShader: DUST_FRAGMENT,
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthWrite: false,
    fog: false,
  });
  const dust = new THREE.Points(dustGeo, dustMat);
  dust.name = 'world:dust';
  dust.frustumCulled = false;
  scene.add(dust);
  const canopyDustColor = dustMat.uniforms.uLampColor.value[lampLights.length];
  const canopyDustBase = canopyDustColor.clone();

  // ---- one world of several ----
  // A world of the other game mode is lit by the same six point lights, under the same moon, sky
  // and dust, and drawn with the same materials: a seventh light or a second set of materials would
  // compile every lit shader again. It borrows them through `shared`, hides the arena meanwhile,
  // and setVisible(true) puts back whatever it may have moved.
  const lightHome = dustLights.map((l) => ({ position: l.position.clone(), color: l.color.clone(), distance: l.distance, intensity: l.intensity }));
  const moonHome = { position: moon.position.clone(), target: moon.target.position.clone() };
  let shown = true;

  /**
   * Place point light `i` of the six (0 to 5) and let the dust catch its light there; intensity 0
   * puts it out. For a world that has hidden the arena: while the arena is on show its own
   * flicker writes the intensity of three of them every frame.
   */
  function setLamp(i, x, y, z, color, distance, intensity) {
    const light = dustLights[i];
    if (!light) return;
    light.position.set(x, y, z);
    light.color.set(color);
    light.distance = distance;
    light.intensity = intensity;
    dustMat.uniforms.uLampPos.value[i].copy(light.position);
    dustMat.uniforms.uLampColor.value[i].copy(light.color).multiplyScalar(intensity / 60);
  }

  /**
   * Show or hide the arena. Hidden, update() still moves the sky and the dust and leaves the
   * lights alone. Shown again, the six point lights, the dust that catches them, the moon with its
   * shadow box, the fog and the background are as the arena had them.
   */
  function setVisible(on) {
    shown = !!on;
    arenaGroup.visible = shown;
    if (!shown) return;
    for (let i = 0; i < dustLights.length; i++) {
      const home = lightHome[i];
      setLamp(i, home.position.x, home.position.y, home.position.z, home.color, home.distance, home.intensity);
    }
    moon.position.copy(moonHome.position);
    moon.target.position.copy(moonHome.target);
    fitShadowCamera(moon, half + 2, 16);
    scene.fog.color.setHex(FOG_COLOR);
    scene.fog.density = FOG_DENSITY;
    scene.background.setHex(FOG_COLOR);
    update(0);
  }

  // ---- ambient animation ----
  const drawSize = new THREE.Vector2();
  let time = 0;

  function update(dt) {
    if (dt > 0) time += dt;

    // The arena's own lamps flicker only while the arena is the world on show: hidden, three of
    // its six point lights are another world's to place and to dim (see `shared`).
    if (shown) {
      const tube = tubeFlicker(time);
      canopyLight.intensity = CANOPY_INTENSITY * tube;
      tubeMat.color.setScalar(0.12 + 0.88 * tube);
      canopyDustColor.copy(canopyDustBase).multiplyScalar(tube);

      // One sodium lamp buzzes, and the far end of the shop sign keeps dropping out.
      const buzz = 0.9 + 0.1 * Math.sin(time * 23) * Math.sin(time * 3.1);
      lampLights[1].intensity = BUZZ_INTENSITY * buzz;
      buzzHaloMat.opacity = buzz;
      const signOn = hash1(Math.floor(time * 7)) > 0.3 || Math.sin(time * 0.7) > 0.2 ? 1 : 0.12;
      flickerSignMat.color.setScalar(1.5 * signOn);
      shopLight.intensity = SHOP_INTENSITY * (0.72 + 0.28 * signOn);

      // Beacon: a slow red pulse every 2.6 s.
      const phase = (time / 2.6) % 1;
      const pulse = phase < 0.4 ? Math.pow(Math.sin((phase / 0.4) * Math.PI), 2) : 0;
      beaconMat.color.copy(beaconColor).multiplyScalar(0.25 + 5 * pulse);
      beaconHaloMat.opacity = 0.12 + 0.88 * pulse;
      const haloSize = 2.2 + 5 * pulse;
      beaconHalo.scale.set(haloSize, haloSize, 1);
    }

    sky.group.position.copy(camera.position);
    sky.skyMat.uniforms.uTime.value = time;
    renderer.getDrawingBufferSize(drawSize);
    dustMat.uniforms.uTime.value = time;
    dustMat.uniforms.uViewHeight.value = drawSize.y;
    dustMat.uniforms.uCamera.value.copy(camera.position);
  }

  // ---- ray casting ----
  const hit = { dist: 0, point: new THREE.Vector3(), normal: new THREE.Vector3(), collider: null };
  const tmpNormal = { x: 0, y: 0, z: 0 };

  /**
   * Nearest hit of a ray against the ground plane and every `bullets && active` collider.
   * The returned object (and its vectors) is reused by the next call. `collider` is the record
   * that was hit, or null for the ground. Colliders tagged `skipTag` (optional) are left out.
   */
  function raycast(origin, dir, maxDist, skipTag) {
    let best = maxDist;
    let found = false;
    hit.collider = null;
    if (dir.y < -1e-6 && origin.y >= 0) {
      const t = -origin.y / dir.y;
      if (t <= best) {
        best = t;
        found = true;
        hit.normal.set(0, 1, 0);
      }
    }
    for (let i = 0; i < colliders.length; i++) {
      const c = colliders[i];
      if (!c.bullets || !c.active || (skipTag && c.tag === skipTag)) continue;
      const t = rayAABB(origin.x, origin.y, origin.z, dir.x, dir.y, dir.z, c, best, tmpNormal);
      if (t < 0 || t > best) continue;
      best = t;
      found = true;
      hit.collider = c;
      hit.normal.set(tmpNormal.x, tmpNormal.y, tmpNormal.z);
    }
    if (!found) return null;
    hit.dist = best;
    hit.point.copy(dir).multiplyScalar(best).add(origin);
    return hit;
  }

  update(0);

  return {
    bounds: { minX: -half, maxX: half, minZ: -half, maxZ: half },
    colliders,
    playerStart: { x: 0, z: 22.5, yaw: 0 },
    crateSpots: [
      { x: 0, z: 10 }, { x: -22, z: -6 }, { x: 22, z: -4 }, { x: 0, z: -22 },
      { x: -30, z: 29 }, { x: 10, z: 34 }, { x: 28, z: -30 }, { x: -30, z: -22 }, { x: 37, z: 12 },
    ],
    // The nav grid does not know the drums, so each one keeps 3 m of walking room (the boss is
    // 2.2 m wide) to every prop and to the next drum. In three groups the drums stand within one
    // blast radius (6 m) of each other, so a single shot sets off a chain. They sit where the horde already
    // parts around something bigger (a barrier, the tanker, the containers) and clear of the
    // crate spots, so a group neither dams a lane nor goes off beside a player fetching supplies.
    barrelSpots: [
      { x: -9, z: 7.5 }, { x: -9.3, z: 12.2 },                            // forecourt, behind the west barrier
      { x: 22.5, z: 9.2 }, { x: 27, z: 9.4 }, { x: 24.8, z: 13.2 },       // unloaded beside the tanker
      { x: 11, z: -31 }, { x: 10.2, z: -26.4 },                           // mouth of the container yard
      { x: -27, z: 8.3 },                                                 // in the lee of the wreck on blocks, out of the lane beside it
      { x: -9.2, z: -20.2 }, { x: -24.6, z: -32.4 }, { x: -23, z: 30.5 }, { x: 24.8, z: 33.4 },
    ],
    titleShot: { radius: 31, height: 10, lookY: 2 },
    raycast,
    update,
    /** The group everything of the arena hangs under (not the lights, the sky or the dust). */
    group: arenaGroup,
    setVisible,
    /** What another world borrows while the arena is hidden (see "one world of several" above). */
    shared: { materials, glowTexture: glowTex, lampCount: dustLights.length, setLamp, moon, hemi, sky: sky.skyMat.uniforms },
  };
}

/** Fits a directional light's orthographic shadow camera around the arena box (±extent, 0..height). */
export function fitShadowCamera(light, extent, height) {
  const cam = light.shadow.camera;
  light.updateMatrixWorld();
  light.target.updateMatrixWorld();
  cam.position.copy(light.position);
  cam.lookAt(light.target.position);
  cam.updateMatrixWorld();
  const inv = cam.matrixWorld.clone().invert();
  const v = new THREE.Vector3();
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let minD = Infinity;
  let maxD = -Infinity;
  for (const x of [-extent, extent]) {
    for (const y of [0, height]) {
      for (const z of [-extent, extent]) {
        v.set(x, y, z).applyMatrix4(inv);
        minX = Math.min(minX, v.x); maxX = Math.max(maxX, v.x);
        minY = Math.min(minY, v.y); maxY = Math.max(maxY, v.y);
        minD = Math.min(minD, -v.z); maxD = Math.max(maxD, -v.z);
      }
    }
  }
  cam.left = minX;
  cam.right = maxX;
  cam.bottom = minY;
  cam.top = maxY;
  cam.near = Math.max(1, minD - 5);
  cam.far = maxD + 5;
  cam.updateProjectionMatrix();
}
