// The greenhouses whose lamps still burn (a solid of a level with the look 'shedLit'), and who stands in them. The
// lamps are those of seedlings, pink, and hang on a battery of their own: they burn while the film plays and when it
// has stopped. What one sees of whoever is inside is a shadow on the film. They look where everybody looks;
// when it grows dark they turn, each in their own time, to wherever the player is, they grow as they come up to
// the film, and two or three lay their hands on it. They cannot get out, and nobody can get in.
//
// They are drawn and not simulated. No creature of the horde stands there: nothing aims at them, counts them or
// scores them, and no run takes another course for them (what varies comes from numbers of this part's own). A
// round through the film leaves a hole that the light comes out of, and a shadow that it meets sinks; a blast tears the film
// and lets nobody through. All of it holds for one try: the next one finds them on their feet.
//
// Two meshes, whatever there is of them. The film of all the lit tunnels is one, in a material that no lamp
// outside is asked for. What is on it is the other: a piece for each shadow, each hand and each hole, laid on
// the film's own bends. A shadow is not a picture but a distance: for a handful of people, each seen from
// five sides, a small chart says how far every point is from their outline. So the edge can be as soft as whoever it
// is stands far from the film, and whoever turns passes from one outline into the next.
//
// The light that falls out of a tunnel onto the lane, and onto whoever walks there, is two lights of the
// level's pool (src/campaign/levelworld.js), which go along the film as far as the player goes.
import * as THREE from 'three';
import { clamp01, lerp, mulberry32 } from '../mathutil.js';

export const LIT = 'shedLit';
/** Half of a tunnel across, from its foot to its crown: metres out from the middle for a tunnel 8 m wide, and up. */
export const ARCH = [[4, 0], [3.9, 1.25], [3.5, 2.05], [2.6, 2.62], [1.3, 2.95], [0, 3.05]];
/** The lights of the pool that are lent to the tunnels: the level's world pins them, this part moves them. */
export const SHED_PINS = ['shedA', 'shedB'];
const ALONG = ARCH.reduce((list, [x, y], i) => [...list, i ? list[i - 1] + Math.hypot(x - ARCH[i - 1][0], y - ARCH[i - 1][1]) : 0], []);     // m over the film from the foot to each bend
const CROWN = ALONG[ALONG.length - 1];

const SEEN = 95;                       // m from the nearest of them at which the lit tunnels are drawn
const TOLD = 62;                        // m at which one still makes out that somebody stands there
const ALIVE = 46;                      // m at which whoever is inside is moved
const PINK = { deep: [0.36, 0.035, 0.28], pink: [0.84, 0.135, 0.44], hot: [1.14, 0.62, 0.84], out: [0.01, 0.012, 0.018] };     // the film far from a lamp, nearer, and right before one; and what the night adds to it
const LAMP = { near: 3.2, far: 12, up: 1.5, inside: 1.1, fade: 1.6, stays: 1.5 };       // the two lights: full within `near` m of the film, out at `far`; how high and how far behind it they stand; how fast they come and go in a second; and m by which another film must be nearer before one is taken there
const SIDE = { every: 2.35, from: 1.1 };     // m between two who stand along a side
const TURN = { wait: [0.15, 2.3], back: [0.3, 2.6], speed: [1.5, 2.9], after: 0.9 };      // s until one turns, rad/s, and the speed at which one follows a player who walks on
const STIR = 0.3;                      // rad by which they stir when the film is about to fail
const COME = { grow: 1.16, time: 1.5, within: 13 };    // how much larger one is at the film, s to get there, and how near somebody must be for it
const HANDS = { most: 3, reach: 7.5, every: [0.9, 2.6], time: 0.16, off: 0.4, after: 0.32 };        // how many lay their hands on it, for a player within `reach` m; s between two taps
const SINK = 1.5;                      // s in which one who was hit goes down
const HOLES = 48;
const BLAST = { share: 0.75, rips: 7, holes: 6 };
const HUSH = 16;                       // m within which they are heard

// ---------------------------------------------------------------------------------------
// The outlines
// ---------------------------------------------------------------------------------------
//
// Somebody is some thirty pieces, each the skin around two balls: [x, y, z, r, x, y, z, r]; x to their right, z ahead. One who
// is 1.75 m tall; `tall` of the list says how tall they are. What is thrown on the film is their outline, and an outline
// does not tell a back from a face: seen from behind and from before somebody is the same. What tells it is the
// side: a brow, a nose, a chin. So whoever watches is thrown askew on the ends of a tunnel, and one sees their
// chins, lifted to a sheet that is high (on its sides they stand so by themselves); whoever has turned to the player is
// face on, chin down, with arms that come up.

const both = (list) => list.flatMap(([ax, ay, az, ar, bx, by, bz, br]) => [[ax, ay, az, ar, bx, by, bz, br], [-ax, ay, az, ar, -bx, by, bz, br]]);
/** The head, turned up by `up` rad round the neck's top. */
function head(up, more = []) {
  const c = Math.cos(up);
  const s = Math.sin(up);
  const turn = (y, z) => [1.5 + (y - 1.5) * c + z * s, z * c - (y - 1.5) * s];
  const list = [
    [0, 1.65, -0.03, 0.108, 0, 1.625, 0.03, 0.098],             // the skull, and the brow
    [0, 1.56, 0.03, 0.074, 0, 1.515, 0.1, 0.034],               // the jaw, and the chin before it
    [0, 1.64, 0.105, 0.024, 0, 1.59, 0.155, 0.021],             // the nose
    [0, 1.55, 0.115, 0.019, 0, 1.545, 0.13, 0.015],             // the lips
    ...more,
  ];
  return list.map(([ax, ay, az, ar, bx, by, bz, br]) => { const [p, q] = [turn(ay, az), turn(by, bz)]; return [ax, p[0], p[1], ar, bx, q[0], q[1], br]; });
}
const EARS = both([[0.108, 1.635, -0.01, 0.022, 0.112, 1.6, -0.01, 0.016]]);
const LEGS = both([[0.085, 0.92, 0, 0.102, 0.1, 0.5, 0.03, 0.068], [0.1, 0.5, 0.03, 0.066, 0.1, 0.08, -0.03, 0.044], [0.1, 0.05, -0.05, 0.04, 0.12, 0.035, 0.14, 0.03]]);
const TRUNK = [
  ...both([[0.09, 1.3, -0.01, 0.122, 0.07, 1.02, 0.015, 0.108], [0.07, 1.04, 0.015, 0.108, 0.08, 0.9, -0.015, 0.118]]),
  [0, 1.3, -0.035, 0.132, 0, 0.95, 0, 0.125],                                                     // the back, a little bent
  [-0.16, 1.375, -0.02, 0.062, 0.16, 1.375, -0.02, 0.062], [0, 1.38, -0.03, 0.066, 0, 1.53, 0.012, 0.052],
];
/** Arms that hang, a little before the body, as of somebody who has forgotten them. */
const HANG = both([[0.205, 1.36, -0.01, 0.054, 0.265, 1.09, 0.04, 0.043], [0.265, 1.09, 0.04, 0.041, 0.25, 0.86, 0.17, 0.031], [0.25, 0.85, 0.175, 0.034, 0.24, 0.74, 0.2, 0.022]]);
/** Arms of somebody who leans on what is before them. */
const REACH = both([[0.205, 1.36, 0.02, 0.056, 0.37, 1.2, 0.2, 0.046], [0.37, 1.2, 0.2, 0.044, 0.335, 1.47, 0.36, 0.034]]);
const HAND_AT = [0.335, 1.5];          // where such a hand is: m to the side and up
/** A hat of straw: round, and so as wide from every side. */
const STRAW = [[1.675, 0.28, 0.012], [1.69, 0.235, 0.022], [1.71, 0.18, 0.034], [1.735, 0.12, 0.042], [1.765, 0.05, 0.045]].flatMap(([y, w, r]) => [[-w, y, -0.02, r, w, y, -0.02, r], [0, y, -0.02 - w, r, 0, y, w - 0.02, r]]);

/** Who they are: how tall, how high they look, what they have on. */
const PEOPLE = [
  { tall: 1.88, up: 0.36, head: [...EARS, [0, 1.69, -0.03, 0.104, 0, 1.71, 0.0, 0.09], [0, 1.685, 0.09, 0.02, 0, 1.67, 0.215, 0.014]], more: [] },            // with a cap
  { tall: 1.62, up: 0.3, head: [...EARS, [0, 1.66, -0.12, 0.04, 0, 1.69, -0.185, 0.066]], more: [...both([[0.08, 0.98, 0, 0.12, 0.13, 0.5, 0, 0.11]]), [0, 0.95, 0, 0.13, 0, 0.5, 0, 0.12]] },       // a knot of hair, and a skirt
  { tall: 2, up: 0.28, head: [...EARS, [0, 1.71, -0.02, 0.07, 0, 1.7, 0.02, 0.07]], more: [...both([[0.13, 1.3, 0, 0.135, 0.12, 0.84, 0, 0.145]]), [0, 1.28, -0.04, 0.16, 0, 0.84, 0, 0.16]] },      // broad, in a coat
  { tall: 1.72, up: 0.34, head: STRAW, more: [] },
  { tall: 1.78, up: 0.26, head: [...both([[0.055, 1.66, -0.04, 0.08, 0.1, 1.45, -0.05, 0.03]]), [0, 1.62, -0.07, 0.1, 0, 1.36, -0.13, 0.065]], more: [...both([[0.085, 1.0, 0, 0.118, 0.1, 0.74, 0, 0.12]]), [0, 1, 0, 0.12, 0, 0.72, 0, 0.12]] },       // long hair
];
// The outlines of each of them: turned from face on by 0, 30, 60 and 90 degrees (and by as much from their back: it is the same),
// looking up; the last two once more with the chin down; and one who lays their hands on the film.
const TURNS = [0, 1, 2, 3];
const LEVEL = [0, 1, 4, 5];
const REACHING = 6;
const POSES = 7;
const CHART = { w: 64, h: 128, cols: POSES, rows: PEOPLE.length + 1, wide: 1.28, high: 1.98, range: 0.12 };       // a cell in points, and in metres of somebody 1.75 m tall; the distance that is told to either side of an outline
const PALM = { row: PEOPLE.length, wide: 0.3, high: 0.4 };

/**
 * One cell of the chart: how far every point of it is from the nearest outline of `cones` ([x, y, r, x, y, r]: the skin around two
 * balls, seen flat), less than nothing within one. wide, high: the cell in metres; range: as far as is told.
 */
function chartCell(data, col, row, cones, wide, high, range) {
  const { w, h, cols } = CHART;
  const field = new Float32Array(w * h).fill(range);
  const stepX = wide / w;
  const stepY = high / h;
  for (const [ax, ay, ra, bx, by, rb] of cones) {
    const from = Math.max(0, Math.floor((Math.min(ax - ra, bx - rb) - range) / stepX + w / 2));
    const to = Math.min(w - 1, Math.ceil((Math.max(ax + ra, bx + rb) + range) / stepX + w / 2));
    const low = Math.max(0, Math.floor((Math.min(ay - ra, by - rb) - range) / stepY));
    const top = Math.min(h - 1, Math.ceil((Math.max(ay + ra, by + rb) + range) / stepY));
    const dx = bx - ax;
    const dy = by - ay;
    const hh = dx * dx + dy * dy;
    const b = ra - rb;
    const inside = hh <= b * b + 1e-9;                  // the one ball is in the other
    const c = inside ? 0 : Math.sqrt(hh - b * b);
    const [ox, oy, or] = ra > rb ? [ax, ay, ra] : [bx, by, rb];
    for (let j = low; j <= top; j++) {
      const y = (j + 0.5) * stepY;
      for (let i = from; i <= to; i++) {
        const x = (i + 0.5 - w / 2) * stepX;
        let d;
        if (inside) d = Math.sqrt((x - ox) * (x - ox) + (y - oy) * (y - oy)) - or;
        else {
          const px = x - ax;
          const py = y - ay;
          const qx = Math.abs(px * dy - py * dx) / hh;
          const qy = (px * dx + py * dy) / hh;
          const k = c * qy - b * qx;
          if (k < 0) d = Math.sqrt(hh * (qx * qx + qy * qy)) - ra;
          else if (k > c) d = Math.sqrt(hh * (qx * qx + qy * qy + 1 - 2 * qy)) - rb;
          else d = c * qx + b * qy - ra;
        }
        if (d < field[j * w + i]) field[j * w + i] = d;
      }
    }
  }
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) data[(row * h + j) * cols * w + col * w + i] = Math.round(255 * clamp01(field[j * w + i] / range / 2 + 0.5));
}

/** The chart of everybody's outlines: {data, width, height}. */
export function drawChart() {
  const { w, h, cols, rows, wide, high, range } = CHART;
  const data = new Uint8Array(w * cols * h * rows).fill(255);
  PEOPLE.forEach((who, row) => {
    for (let pose = 0; pose < POSES; pose++) {
      const reach = pose === REACHING;
      const level = pose > TURNS[3];
      const a = (reach ? 0 : level ? pose - 2 : pose) * (Math.PI / 6);
      const [c, s] = [Math.cos(a), Math.sin(a)];
      const list = [...head(reach ? -0.25 : level ? -0.06 : who.up, who.head), ...TRUNK, ...LEGS, ...who.more, ...(reach ? REACH : HANG)];
      chartCell(data, pose, row, list.map(([ax, ay, az, ar, bx, by, bz, br]) => [ax * c + az * s, ay, ar, bx * c + bz * s, by, br]), wide, high, range);
    }
  });
  // A hand that lies on the film, its fingers apart.
  const finger = (a, from, long, r) => [Math.sin(a) * from, 0.13 + Math.cos(a) * from, r, Math.sin(a) * (from + long), 0.13 + Math.cos(a) * (from + long), r * 0.82];
  chartCell(data, 0, PALM.row, [[-0.022, 0.115, 0.034, 0.022, 0.115, 0.034], [-0.02, 0.15, 0.03, 0.022, 0.15, 0.028], [0, 0.1, 0.03, 0, -0.02, 0.026],
    finger(-0.42, 0.05, 0.085, 0.0125), finger(-0.14, 0.055, 0.1, 0.0135), finger(0.12, 0.055, 0.095, 0.013), finger(0.4, 0.05, 0.07, 0.0115), finger(1.15, 0.03, 0.075, 0.0145)], PALM.wide, PALM.high, PALM.wide / 8);
  return { data, width: w * cols, height: h * rows };
}

// ---------------------------------------------------------------------------------------
// The film's own picture
// ---------------------------------------------------------------------------------------

const PICTURE = { w: 512, side: 512, end: 256, bay: 4.667, top: CROWN, across: 8, up: 3.2 };     // two bays of a side, and an end, each in points; what they are in metres

/** How much light comes through: a side (hoops, a hose, seedlings at the foot), and under it an end with its door. */
function paintPicture(g, rnd) {
  const { w, side, end } = PICTURE;
  g.fillStyle = '#e9e9e9';
  g.fillRect(0, 0, w, side + end);
  const line = (points, width, dark) => { g.strokeStyle = `rgba(0,0,0,${dark})`; g.lineWidth = width; g.beginPath(); points.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke(); };
  const soft = (points, width, dark) => { for (const k of [2.4, 1.6, 1]) line(points, width * k, dark * 0.42); };
  /** A row of seedlings in their trays: y0 the ground, `m` points to a metre. */
  const seedlings = (y0, mx, my) => {
    g.fillStyle = 'rgba(0,0,0,0.9)';
    g.fillRect(0, y0 - 0.1 * my, w, 0.1 * my);
    soft([[0, y0 - 0.12 * my], [w, y0 - 0.12 * my]], 0.05 * my, 0.9);
    for (let x = 4; x < w; x += mx * (0.13 + rnd() * 0.07)) {
      const tall = (0.2 + rnd() * 0.2) * my;
      const foot = y0 - 0.12 * my;
      const lean = (rnd() - 0.5) * 0.1 * mx;
      for (const dx of x < 30 ? [0, w] : x > w - 30 ? [0, -w] : [0]) {
        soft([[x + dx, foot], [x + dx + lean * 0.5, foot - tall * 0.6], [x + dx + lean, foot - tall]], 0.014 * mx, 0.85);
        for (let i = 0; i < 4; i++) {
          const [a, far] = [(i % 2 ? 1 : -1) * (0.5 + rnd() * 0.7), (0.07 + rnd() * 0.07) * mx];
          const y = foot - tall * (0.45 + i * 0.17);
          const at = x + dx + lean * (0.45 + i * 0.17);
          for (const k of [1.35, 1]) {
            g.fillStyle = `rgba(0,0,0,${k > 1 ? 0.35 : 0.62})`;
            g.beginPath();
            g.ellipse(at + Math.cos(a) * far * Math.sign(a) * 0.6, y - Math.sin(Math.abs(a)) * far * 0.45, far * 0.62 * k, far * 0.24 * k, -a * 0.8, 0, Math.PI * 2);
            g.fill();
          }
        }
      }
    }
  };
  const folds = (y0, tall, n) => {
    // Where it is thicker, or dusty: broad and faint.
    for (let i = 0; i < n; i++) {
      const [x, y, r] = [rnd() * w, y0 + rnd() * tall, 30 + rnd() * 90];
      for (const dx of [0, w, -w]) {
        const spot = g.createRadialGradient(x + dx, y, 0, x + dx, y, r);
        spot.addColorStop(0, i % 2 ? 'rgba(0,0,0,0.16)' : 'rgba(255,255,255,0.12)');
        spot.addColorStop(1, i % 2 ? 'rgba(0,0,0,0)' : 'rgba(255,255,255,0)');
        g.fillStyle = spot;
        g.fillRect(x + dx - r, Math.max(y0, y - r), r * 2, Math.min(y0 + tall, y + r) - Math.max(y0, y - r));
      }
    }
    for (let i = 0; i < n; i++) {
      const x = rnd() * w;
      const y = y0 + rnd() * tall;
      const long = tall * (0.15 + rnd() * 0.5);
      g.strokeStyle = rnd() < 0.5 ? 'rgba(255,255,255,0.17)' : 'rgba(0,0,0,0.1)';
      g.lineWidth = 1 + rnd() * 5;
      for (const dx of [0, w, -w]) { g.beginPath(); g.moveTo(x + dx, y); g.quadraticCurveTo(x + dx + (rnd() - 0.5) * 30, y + long / 2, x + dx + (rnd() - 0.5) * 46, Math.min(y0 + tall, y + long)); g.stroke(); }
    }
    // What has settled on it from within, and run down.
    for (let i = 0; i < n * 7; i++) {
      const [x, y, r] = [rnd() * w, y0 + tall * (0.3 + rnd() * 0.68), 0.6 + rnd() * 1.1];
      g.fillStyle = i % 3 ? 'rgba(0,0,0,0.16)' : 'rgba(255,255,255,0.35)';
      g.fillRect(x, y, r, r * (1 + (i % 9 === 0 ? rnd() * 22 : rnd())));
    }
  };

  // ---- a side: its crown above, its foot below; over the left edge and the middle a hoop ----
  const mx = w / PICTURE.bay;
  const my = side / PICTURE.top;
  folds(0, side, 46);
  // It hangs in folds from every hoop: a dark line and a light one beside it.
  for (const x of [0, w / 2]) {
    for (let i = 0; i < 11; i++) {
      const y = side * (0.1 + (i / 11) * 0.8 + rnd() * 0.05);
      const [to, sink] = [x + (i % 2 ? -1 : 1) * (40 + rnd() * 80), 12 + rnd() * 34];
      for (const dx of [0, w, -w]) for (const [off, ink] of [[0, 'rgba(0,0,0,0.2)'], [2.5, 'rgba(255,255,255,0.2)']]) {
        g.strokeStyle = ink;
        g.lineWidth = 1.6;
        g.beginPath();
        g.moveTo(x + dx, y + off);
        g.quadraticCurveTo((x + to) / 2 + dx, y + off + sink * 0.25, to + dx, y + off + sink);
        g.stroke();
      }
    }
  }
  const up = (m) => side - m * my;
  for (const x of [0, w / 2, w]) soft([[x, 0], [x, side]], 0.026 * mx, 0.55);
  for (const m of [1.25, 3.3]) soft([[0, up(m)], [w, up(m)]], 0.02 * my, 0.3);
  for (const [x, low] of [[0, 0.34], [w / 2, 0.24]]) soft(Array.from({ length: 13 }, (_, i) => [x + (i / 12) * (w / 2), up(2.62 - low * Math.sin((i / 12) * Math.PI))]), 0.02 * my, 0.55);
  seedlings(side, mx, my);

  // ---- an end: posts, a beam, the door of slats in its middle ----
  const ex = w / PICTURE.across;
  const ey = end / PICTURE.up;
  const ey0 = side + end;
  g.save();
  g.beginPath();
  g.rect(0, side, w, end);
  g.clip();
  folds(side, end, 26);
  for (const x of [-2.55, -1.35, 1.35, 2.55]) soft([[w / 2 + x * ex, side], [w / 2 + x * ex, ey0]], 0.035 * ex, 0.5);
  soft([[0, ey0 - 2.14 * ey], [w, ey0 - 2.14 * ey]], 0.035 * ey, 0.5);
  seedlings(ey0, ex, ey);
  const [dw, dh] = [1.5 * ex, 2.02 * ey];
  const dx = w / 2 - dw / 2;
  g.fillStyle = '#ffffff';
  g.fillRect(dx, ey0 - dh, dw, dh);
  g.fillStyle = 'rgba(10,8,6,0.97)';
  for (let i = 0; i < 8; i++) g.fillRect(dx + (i / 8) * dw, ey0 - dh, dw / 8 - 2.6, dh);
  for (const y of [0.1, 0.96, 1.78]) g.fillRect(dx, ey0 - (y + 0.14) * ey, dw, 0.13 * ey);
  g.restore();
}

// ---------------------------------------------------------------------------------------
// The two materials
// ---------------------------------------------------------------------------------------

const near = (v) => v.toFixed(5);
const colour = (c) => `vec3(${c.map(near).join(', ')})`;

// at: along a side in bays and up it in metres over the film; or across an end and up it, in metres. uEnd tells them apart.
const SKIN_VERTEX = `
attribute vec3 at;
varying vec3 vAt;
varying vec2 vPicture;
#include <fog_pars_vertex>
void main() {
  vAt = at;
  vPicture = uv;
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;
// How bright the film is there: the lamps hang along the crown, one to a bay, some of them older and weaker than others,
// and it is brighter the nearer they are.
const GLOW = `
float age(float n) { return 0.5 + 0.5 * fract(sin(n * 12.9898) * 437.585); }
float glow(vec3 at) {
  if (at.z > 0.5) return 0.11 + 0.24 * smoothstep(0.0, 2.0, at.y) + 0.66 * exp(-(at.x * at.x / 4.5 + (at.y - 2.6) * (at.y - 2.6) / 1.2));
  float up = at.y / ${near(CROWN)};
  float lamp = 0.5 + 0.5 * cos(at.x * 6.28318);
  float bay = floor(at.x);
  float old = mix(age(bay), age(bay + 1.0), smoothstep(0.1, 0.9, at.x - bay));
  return 0.085 + old * (0.43 * smoothstep(0.0, 0.5, up) * (0.72 + 0.28 * lamp) + 0.95 * up * up * up * (0.35 + 0.65 * lamp * lamp));
}
vec3 film(float light) {
  vec3 c = mix(${colour(PINK.deep)}, ${colour(PINK.pink)}, smoothstep(0.02, 0.5, light));
  return mix(c, ${colour(PINK.hot)}, smoothstep(0.45, 1.3, light)) * light + ${colour(PINK.out)};
}`;
const SKIN_FRAGMENT = `
uniform sampler2D uPicture;
varying vec3 vAt;
varying vec2 vPicture;
#include <fog_pars_fragment>
${GLOW}
void main() {
  float through = texture2D(uPicture, vPicture).r;
  gl_FragColor = vec4(film(glow(vAt) * through), 1.0);
  #include <fog_fragment>
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

// A piece that lies on the film. aBox: how wide it is in metres, how high (what follows the bends is as high as the
// piece itself), whether it follows them, and what it is (0 a shadow, 1 a hole). aPose: the two outlines between which
// somebody is, how far from the one to the other, and 1 or -1 for the side they are turned to. aLook: how soft the
// edge is in metres, how dark it is, how far somebody has sunk, how much larger they are than 1.75 m. aSway: where
// in their sway, how fast, how far.
const MARK_VERTEX = `
attribute vec2 bend;
attribute vec4 aBox, aPose, aLook;
attribute vec3 aSway;
uniform float uTime, uStir;
varying vec2 vCell;
varying vec3 vPose;
varying vec4 vLook;
varying float vKind;
#include <fog_pars_vertex>
void main() {
  float s = position.y;
  vec3 p;
  p.x = position.x * aBox.x;
  p.y = mix((s / ${near(2.7)} - 0.5) * aBox.y, s, step(aBox.w, 0.5));
  p.z = 0.0;
  if (aBox.z > 0.5) { p.y = bend.y; p.z = bend.x; }
  vKind = aBox.w;
  vPose = aPose.xyz;
  vLook = aLook;
  if (vKind < 0.5) {
    float y = s + aLook.z;
    float lean = sin(uTime * aSway.y + aSway.x) * aSway.z * (1.0 + 1.6 * uStir) * y + aLook.z * aLook.z * 0.22 * aPose.w;
    vCell = vec2((p.x - lean) * aPose.w, y) / aLook.w;
  } else vCell = vec2(position.x, s / ${near(2.7)} - 0.5) * 2.0;
  vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;
// (A hole: its rim torn, in it the lamps themselves, and round it the film that is lit through it from the side.)
const MARK_FRAGMENT = `
uniform sampler2D uChart;
varying vec2 vCell;
varying vec3 vPose;
varying vec4 vLook;
varying float vKind;
#include <fog_pars_fragment>
${GLOW}
float outline(float pose, vec2 at) {
  float row = floor(pose / ${near(POSES)} + 0.001);
  vec2 cell = vec2(pose - row * ${near(POSES)}, row);
  at = clamp(at, vec2(${near(0.5 / CHART.w)}, ${near(0.5 / CHART.h)}), vec2(${near(1 - 0.5 / CHART.w)}, ${near(1 - 0.5 / CHART.h)}));
  return texture2D(uChart, (cell + at) / vec2(${near(CHART.cols)}, ${near(CHART.rows)})).r * 2.0 - 1.0;
}
float hash(float n) { return fract(sin(n * 12.9898) * 43758.5453); }
void main() {
  vec3 light = vec3(0.0);
  float a = 0.0;
  if (vKind < 0.5) {
    bool palm = vPose.x > ${near(PALM.row * POSES - 0.5)};
    vec2 size = palm ? vec2(${near(PALM.wide)}, ${near(PALM.high)}) : vec2(${near(CHART.wide)}, ${near(CHART.high)});
    vec2 at = vCell / size + vec2(0.5, 0.0);
    if (at.x < 0.0 || at.x > 1.0 || at.y < 0.0 || at.y > 1.0) discard;
    float d = mix(outline(vPose.x, at), outline(vPose.y, at), vPose.z) * (palm ? ${near(PALM.wide / 8)} : ${near(CHART.range)}) * vLook.w;
    float soft = max(vLook.x, 0.7 * fwidth(d));
    a = smoothstep(soft, -soft, d) * vLook.y;
    light = vec3(0.016, 0.003, 0.012);
  } else {
    float r = length(vCell);
    float round = atan(vCell.y, vCell.x);
    float seed = vPose.x;
    float rim = 0.36 + 0.1 * sin(round * 3.0 + seed) + 0.07 * sin(round * 7.0 + seed * 2.3) + 0.05 * sin(round * 13.0 + seed * 5.1);
    float in_ = smoothstep(rim + 0.03, rim - 0.03, r);
    float edge = smoothstep(0.1, 0.0, abs(r - rim - 0.03));
    float halo = pow(max(0.0, 1.0 - r), 2.0);
    a = max(in_, edge * 0.55);
    light = mix(vec3(0.05, 0.006, 0.03), vec3(1.5, 0.8, 1.15), in_);
    vec3 round_ = vec3(0.55, 0.16, 0.36) * halo * (1.0 - in_) * vLook.y;
    light = (light * a + round_) / max(a, 0.001);
  }
  if (a < 0.004 && vKind < 0.5) discard;
  gl_FragColor = vec4(light, 1.0);
  #include <fog_fragment>
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  gl_FragColor.rgb *= a;
  gl_FragColor.a = a;
}`;

// ---------------------------------------------------------------------------------------
// Where the film is
// ---------------------------------------------------------------------------------------

/**
 * The lit tunnels of a level: each with its two long sides and its two ends. A face: `n` the way out of it, `r` to the
 * right of whoever stands before it, `at` the middle of its foot, `half` its half length, `bend` whether it is the round one.
 */
export function shedsOf(level) {
  const B = level.bounds;
  return level.solids.filter((s) => s.look === LIT).map((s) => {
    const [z0, z1] = [s.r[1], s.r[3]];
    const x0 = s.r[0] <= B.minX ? s.r[2] - 8 : s.r[0];           // (one that the map's side cuts is drawn whole)
    const x1 = s.r[2] >= B.maxX ? s.r[0] + 8 : s.r[2];
    const cx = (x0 + x1) / 2;
    const cz = (z0 + z1) / 2;
    const wide = (x1 - x0) / 8;
    const side = (to) => ({ name: to > 0 ? 'east' : 'west', n: [to, 0], r: [0, -to], at: [cx + to * 4 * wide, cz], half: (z1 - z0) / 2, bend: true, open: to > 0 ? s.r[2] < B.maxX : s.r[0] > B.minX });
    const wall = (to) => ({ name: to > 0 ? 'south' : 'north', n: [0, to], r: [to, 0], at: [cx, to > 0 ? z1 : z0], half: 4 * wide, bend: false, open: true });
    return { x: cx, z: cz, x0, x1, z0, z1, wide, faces: [side(1), side(-1), wall(1), wall(-1)] };
  });
}

/**
 * Where a line meets the film of a tunnel: {face, along (m to the right of the middle), up (m over the film from its foot), t, x, y, z, slope}, or null.
 * from, dir: [x, y, z], dir of length 1; most: m.
 */
export function meetFilm(shed, from, dir, most) {
  let best = null;
  const keep = (t, face, along, up, slope) => { if (t > 0 && t <= most && (!best || t < best.t)) best = { face, along, up, t, slope, x: from[0] + dir[0] * t, y: from[1] + dir[1] * t, z: from[2] + dir[2] * t }; };
  for (const face of shed.faces) {
    if (!face.bend) {
      const t = (face.at[1] - from[2]) / (dir[2] || 1e-9);
      if (dir[2] * face.n[1] >= 0) continue;
      const x = from[0] + dir[0] * t - shed.x;
      const y = from[1] + dir[1] * t;
      if (y > 0.02 && y < roof(Math.abs(x) / shed.wide)) keep(t, face, x * face.r[0], y, 0);
      continue;
    }
    const to = face.n[0];
    for (let i = 0; i + 1 < ARCH.length; i++) {
      // In the plane across the tunnel: the line against one straight piece of the arch.
      const [[ax, ay], [bx, by]] = [ARCH[i], ARCH[i + 1]];
      const [ex, ey] = [(bx - ax) * shed.wide * to, by - ay];
      const [ox, oy] = [shed.x + ax * shed.wide * to - from[0], ay - from[1]];
      const cross = dir[0] * ey - dir[1] * ex;
      if (Math.abs(cross) < 1e-9) continue;
      const t = (ox * ey - oy * ex) / cross;
      const k = (ox * dir[1] - oy * dir[0]) / cross;
      if (k < 0 || k > 1 || t <= 0) continue;
      const z = from[2] + dir[2] * t;
      // From without: against the way the piece looks.
      if (Math.abs(z - shed.z) > face.half || dir[0] * to * ey - dir[1] * (bx - ax) * shed.wide >= 0) continue;
      keep(t, face, (z - face.at[1]) * face.r[1], lerp(ALONG[i], ALONG[i + 1], k), Math.atan2(-(bx - ax) * shed.wide, ey));
    }
  }
  return best;
}
/** How high a tunnel 8 m wide is at so many metres from its middle. */
function roof(x) {
  for (let i = 0; i + 1 < ARCH.length; i++) if (x <= ARCH[i][0] && x >= ARCH[i + 1][0]) return lerp(ARCH[i][1], ARCH[i + 1][1], (ARCH[i][0] - x) / Math.max(1e-6, ARCH[i][0] - ARCH[i + 1][0]));
  return 0;
}
/** The point of a side's film `up` metres over it: [metres out from its foot, metres up, which piece]. */
function archAt(up) {
  let i = 0;
  while (i + 2 < ALONG.length && up > ALONG[i + 1]) i += 1;
  const k = clamp01((up - ALONG[i]) / (ALONG[i + 1] - ALONG[i]));
  return [lerp(ARCH[i][0], ARCH[i + 1][0], k) - ARCH[0][0], lerp(ARCH[i][1], ARCH[i + 1][1], k), i];
}

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const ease = (t) => t * t * (3 - 2 * t);

/** The film of all of them, as one geometry. */
function skinOf(sheds) {
  const position = [];
  const uv = [];
  const at = [];
  const { side, end, bay, across, up: high } = PICTURE;
  const all = side + end;
  const corner = (x, y, z, u, v, a, b, c) => { position.push(x, y, z); uv.push(u, v); at.push(a, b, c); };
  for (const shed of sheds) {
    for (const face of shed.faces) {
      const [[nx, nz], [rx, rz]] = [face.n, face.r];
      if (face.bend) {
        for (let i = 0; i + 1 < ARCH.length; i++) {
          const put = (along, j) => corner(
            face.at[0] + nx * (ARCH[j][0] - ARCH[0][0]) * shed.wide, ARCH[j][1], face.at[1] + rz * along,
            (along + face.half) / bay, (end + (ALONG[j] / CROWN) * (side - 2) + 1) / all, ((along + face.half) / bay) * 2 + shed.x + (nx > 0 ? 40 : 0), ALONG[j], 0);
          for (const [a, j] of [[-1, i], [1, i], [1, i + 1], [-1, i], [1, i + 1], [-1, i + 1]]) put(a * face.half, j);
        }
        continue;
      }
      const row = [...ARCH.map(([x, y]) => [-x, y]), ...ARCH.slice(0, -1).reverse()];
      const put = (x, y) => corner(face.at[0] + rx * x * shed.wide, y, face.at[1], (x + across / 2) / across, ((y / high) * (end - 2) + 1) / all, x, y, 1);
      for (let i = 0; i + 1 < row.length; i++) { put(0, 0); put(...row[i + 1]); put(...row[i]); }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setAttribute('at', new THREE.Float32BufferAttribute(at, 3));
  return geometry;
}

/** The piece that lies on the film: as wide as 1, its rows at the bends of a side, up to the height of somebody tall. */
function markGeometry() {
  const rows = [0, ALONG[1], ALONG[2], 2.7];
  const position = [];
  const bend = [];
  for (const s of rows) for (const x of [-0.5, 0.5]) { const [out, up] = archAt(s); position.push(x, s, 0); bend.push(out, up); }
  const index = [];
  for (let i = 0; i < rows.length - 1; i++) index.push(i * 2, i * 2 + 1, i * 2 + 3, i * 2, i * 2 + 3, i * 2 + 2);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('bend', new THREE.Float32BufferAttribute(bend, 2));
  geometry.setIndex(index);
  return geometry;
}

// ---------------------------------------------------------------------------------------

/**
 * @param {object} ctx      the shared context
 * @param {object} chapter  {level, world}
 * @param {{calm?: boolean}} [options]  calm: less motion is asked for: nobody sways
 * @returns {null | {
 *   group: THREE.Group, shades: number, begin: () => void, step: (dt: number, film: object) => void, end: () => void, drop: () => void,
 *   snapshot: () => object, onCue: null | ((id: string, params: object, pos: {x: number, y: number, z: number}) => void),
 * }}  null where no lamp burns in any greenhouse. shades: how many stand in them. begin(): a try begins, with everybody
 *   on their feet and the film whole. step: a frame, with the clock's snapshot. onCue: put there by whoever makes the
 *   sounds: 'shedHands' {n} (fingers on the film) and 'shedTurn' {n} (they turn), with the place.
 */
export function createShedLook(ctx, chapter, { calm = false } = {}) {
  const { level, world } = chapter;
  const sheds = shedsOf(level);
  if (!sheds.length) return null;
  const group = new THREE.Group();
  group.name = 'sheds';
  const mine = [];
  const keep = (x) => { mine.push(x); return x; };

  // ---- the film ----
  let picture = null;
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = PICTURE.w;
    canvas.height = PICTURE.side + PICTURE.end;
    const g = canvas.getContext('2d');
    if (g && g.beginPath && g.ellipse && g.createRadialGradient) paintPicture(g, mulberry32(21));
    picture = keep(new THREE.CanvasTexture(canvas));
    picture.colorSpace = THREE.NoColorSpace;
    picture.wrapS = THREE.RepeatWrapping;
    picture.anisotropy = ctx.isTouch || (ctx.quality && ctx.quality.name === 'low') ? 2 : 4;      // as the ground: on a phone more costs more than it shows
  }
  const chart = drawChart();
  const outlines = keep(new THREE.DataTexture(chart.data, chart.width, chart.height, THREE.RedFormat, THREE.UnsignedByteType));
  outlines.minFilter = outlines.magFilter = THREE.LinearFilter;
  outlines.unpackAlignment = 1;
  outlines.needsUpdate = true;
  const fog = () => ({ fogColor: { value: new THREE.Color() }, fogDensity: { value: 0 }, fogNear: { value: 1 }, fogFar: { value: 1 } });
  const skinMaterial = keep(new THREE.ShaderMaterial({ uniforms: { uPicture: { value: picture }, ...fog() }, vertexShader: SKIN_VERTEX, fragmentShader: SKIN_FRAGMENT, fog: true }));
  skinMaterial.name = 'sheds:film';
  const skin = new THREE.Mesh(keep(skinOf(sheds)), skinMaterial);
  skin.name = 'sheds:film';
  group.add(skin);

  // ---- who stands in them ----
  const people = [];
  const faces = [];
  const build = mulberry32(7461);
  const pick = (from, to) => from + (to - from) * build();
  sheds.forEach((shed, index) => {
    for (const face of shed.faces) {
      if (!face.open) continue;
      const here = { ...face, shed, index, people: [] };
      faces.push(here);
      let places;
      if (face.bend) {
        const n = Math.max(2, Math.floor((face.half * 2 - SIDE.from * 2) / SIDE.every) + 1);
        places = Array.from({ length: n }, (_, i) => -face.half + SIDE.from + ((face.half - SIDE.from) * 2 * (i + pick(-0.3, 0.3))) / (n - 1));
      } else places = face.name === 'south' ? [-2.05 * shed.wide, pick(-0.3, 0.3), 2.0 * shed.wide] : [-1.95 * shed.wide, 1.95 * shed.wide];
      for (const along of places) {
        // The next of them is never the one before again, nor stands as far from the film.
        const last = people.length ? people[people.length - 1] : null;
        let who = Math.floor(build() * PEOPLE.length);
        if (last && last.who === who) who = (who + 1) % PEOPLE.length;
        const p = {
          face: here, who, along: Math.max(-face.half + 0.7, Math.min(face.half - 0.7, along)), row: people.length,
          tall: PEOPLE[who].tall * pick(0.95, 1.05), deep: last && last.deep < 0.5 ? pick(0.55, 1) : pick(0.05, 0.6),
          askew: pick(-0.26, 0.26),
          phase: pick(0, 6.28), rate: pick(0.7, 1.15), amp: pick(0.014, 0.026), slow: pick(...TURN.speed),
          turn: 0, level: false, wait: 0, close: 0, hands: 0, lay: false, hand: 0, tap: 0, leans: 0, down: -1, laid: [0, 0], drawn: [0, 0, 0],
        };
        p.x = here.at[0] + here.r[0] * p.along - here.n[0] * (0.3 + p.deep * 1.6);
        p.z = here.at[1] + here.r[1] * p.along - here.n[1] * (0.3 + p.deep * 1.6);
        people.push(p);
        here.people.push(p);
      }
    }
  });

  // ---- what lies on it: everybody's shadow, then the hands, then the holes ----
  const handAt = people.length;
  const holeAt = handAt + HANDS.most * 2;
  const total = holeAt + HOLES;
  const pieces = keep(markGeometry());
  const row = (name, size) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(total * size), size); a.setUsage(THREE.DynamicDrawUsage); pieces.setAttribute(name, a); return a; };
  const box = row('aBox', 4);
  const pose = row('aPose', 4);
  const look = row('aLook', 4);
  const sway = row('aSway', 3);
  const U = { uChart: { value: outlines }, uTime: { value: 0 }, uStir: { value: 0 }, ...fog() };
  const markMaterial = keep(new THREE.ShaderMaterial({
    uniforms: U, vertexShader: MARK_VERTEX, fragmentShader: MARK_FRAGMENT, fog: true, transparent: true, depthWrite: false,
    blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -6,
  }));
  markMaterial.name = 'sheds:marks';
  const marks = keep(new THREE.InstancedMesh(pieces, markMaterial, total));
  marks.name = 'sheds:marks';
  marks.frustumCulled = false;
  marks.renderOrder = -2;               // before the glows and the beam, which are in front of it
  group.add(marks);

  const place = new THREE.Matrix4();
  const [side, rise, out, at] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  let moved = false;
  let changed = false;
  /** Piece i lies on a face at (along, up) of it, leaning as the film does there. */
  function put(i, face, along, up, slope = 0, roll = 0) {
    const [o, y] = face.bend && up > 0 ? archAt(up) : [0, up];
    side.set(face.r[0], 0, face.r[1]);
    out.set(face.n[0] * Math.cos(slope), Math.sin(slope), face.n[1] * Math.cos(slope));
    rise.crossVectors(out, side);
    at.set(face.at[0] + face.r[0] * along + face.n[0] * o * face.shed.wide, y, face.at[1] + face.r[1] * along).addScaledVector(out, 0.012);
    if (roll) { side.multiplyScalar(Math.cos(roll)).addScaledVector(rise, Math.sin(roll)); rise.crossVectors(out, side); }
    place.makeBasis(side, rise, out).setPosition(at);
    marks.setMatrixAt(i, place);
    moved = true;
  }
  const nothing = (i) => { box.setXYZW(i, 0, 0, 0, 0); changed = true; };

  let rand = mulberry32(77);
  let holes = 0;                        // how many were made in this try
  let sunk = 0;
  let clock = 0;
  let dark = false;
  let off = [];
  const hands = Array.from({ length: HANDS.most }, () => null);
  const api = { group, shades: people.length, begin, step, end, drop, snapshot, onCue: null };
  const between = ([a, b]) => lerp(a, b, rand());
  const cue = (id, params, x, y, z) => { if (api.onCue) api.onCue(id, params, { x, y, z }); };
  const eye = () => (ctx.camera && ctx.camera.position ? ctx.camera.position : { x: 0, y: 1.6, z: 0 });
  const you = () => (ctx.player && ctx.player.pos ? ctx.player.pos : eye());

  /** The side from which somebody is seen who looks to (dx, dz): 0 face on, half a turn for their back, less than 0 to the left. */
  const facing = (face, dx, dz) => Math.atan2(dx * face.r[0] + dz * face.r[1], dx * face.n[0] + dz * face.n[1]);
  // What everybody watches hangs where the level says. At an end the lamp that throws them stands beside them and not behind
  // them: there too one sees their side, and all of them look to the side on which the sheet is.
  const sheet = level.film ? level.film.sheet : { x: 0, z: -1e4 };
  for (const p of people) {
    const a = facing(p.face, sheet.x - p.x, sheet.z - p.z);
    const to = facing(p.face, sheet.x - p.face.shed.x, sheet.z - p.face.shed.z);
    p.watch = p.face.bend ? a + p.askew : Math.sign(to) * (Math.PI / 2 + (Math.abs(to) > Math.PI / 2 ? 1 : -1) * Math.abs(p.askew));
  }

  /** Somebody, as they stand now. */
  function draw(p) {
    const fall = p.down < 0 ? 0 : ease(clamp01(p.down / SINK));
    const near_ = ease(p.close);
    const size = (p.tall / 1.75) * (1 + 0.1 * p.deep) * lerp(1, COME.grow, near_);
    const turn = Math.min(Math.abs(p.turn), Math.PI - Math.abs(p.turn)) / (Math.PI / 6);
    const a = Math.min(2, Math.floor(turn));
    // The chin comes down, or goes up, while they are nearly face on, where it is not seen.
    if (turn < 1) p.level = dark;
    const turns = p.level ? LEVEL : TURNS;
    const base = p.who * POSES;
    const k = clamp01(p.hands);
    // Whoever reaches is face on by then: from that outline to the one with the hands up.
    if (k > 0) pose.setXYZW(p.row, base + turns[Math.min(3, Math.round(turn))], base + REACHING, ease(k), p.turn < 0 ? -1 : 1);
    else pose.setXYZW(p.row, base + turns[a], base + turns[a + 1], clamp01(turn - a), p.turn < 0 ? -1 : 1);
    look.setXYZW(p.row, lerp(0.016 + 0.05 * p.deep, 0.012, near_), lerp(0.93 - 0.3 * p.deep, 0.97, near_) * (1 - 0.45 * fall), fall * p.tall * 0.72, size);
    // No wider than they need: what is drawn of a picture over another is what a phone pays for.
    box.setXYZW(p.row, CHART.wide * size * (k > 0 || fall > 0 ? 1.2 : 0.8), 0, p.face.bend ? 1 : 0, 0);
    p.drawn[0] = p.turn;
    p.drawn[1] = p.close;
    p.drawn[2] = p.hands;
    changed = true;
  }
  function stand(p) {
    put(p.row, p.face, p.along, 0);
    sway.setXYZ(p.row, p.phase, p.rate, calm ? 0 : p.amp);
    draw(p);
  }
  for (const p of people) { p.turn = p.watch; stand(p); }

  /** A hand of somebody, laid on the film so far (0 to 1); `i` 0 or 1: which. */
  function drawHand(slot, p, i, laid) {
    const n = handAt + slot * 2 + i;
    if (!p || laid <= 0) { nothing(n); return; }
    const size = (p.tall / 1.75) * COME.grow;
    const to = i ? 1 : -1;
    const up = HAND_AT[1] * size - 0.19;
    put(n, p.face, p.along + to * HAND_AT[0] * size, up, p.face.bend ? slopeAt(up + 0.1) : 0, to * -0.12);
    pose.setXYZW(n, PALM.row * POSES, PALM.row * POSES, 0, to);
    look.setXYZW(n, lerp(0.03, 0.005, laid), 0.95 * laid, 0, lerp(1.2, 1, laid));
    box.setXYZW(n, PALM.wide * 1.2, 0, 0, 0);
    sway.setXYZ(n, 0, 0, 0);
    changed = true;
  }
  const slopeAt = (up) => { const [, , i] = archAt(up); return Math.atan2(ARCH[i][0] - ARCH[i + 1][0], ARCH[i + 1][1] - ARCH[i][1]); };

  /** A hole: `wide` and `high` in metres, turned by `roll`. */
  function hole(face, along, up, slope, wide, high, roll) {
    const i = holeAt + (holes % HOLES);
    holes += 1;
    put(i, face, along, up, slope, roll);
    box.setXYZW(i, wide, high, 0, 1);
    pose.setXYZW(i, rand() * 60, 0, 0, 1);
    look.setXYZW(i, 0, 1, 0, 1);
    changed = true;
  }

  /** How far a place on a face is from the outline of somebody: less than nothing, and it is in them. */
  function outlineAt(p, along, up) {
    const size = look.getW(p.row);
    const x = ((along - p.along) * pose.getW(p.row)) / size / CHART.wide + 0.5;
    const y = (up + look.getZ(p.row)) / size / CHART.high;
    if (x <= 0 || x >= 1 || y <= 0 || y >= 1) return Infinity;
    const read = (cell) => chart.data[(Math.floor(cell / POSES) * CHART.h + Math.floor(y * CHART.h)) * chart.width + (cell % POSES) * CHART.w + Math.floor(x * CHART.w)];
    return ((lerp(read(pose.getX(p.row)), read(pose.getY(p.row)), pose.getZ(p.row)) / 255) * 2 - 1) * CHART.range * size;
  }

  function sink(p, why) {
    if (p.down >= 0) return;
    p.down = 0;
    sunk += 1;
    if (ctx.events) ctx.events.emit('campaign:film', { phase: 'shed', n: sunk, why });
  }

  // ---- what strikes it ----
  const line = [0, 0, 0];
  const start = [0, 0, 0];
  /** A round: whoever fired it. What it struck may be a hand's breadth before the film, or the ground at its foot. */
  function onTrace(e) {
    if (!e || !e.from || !e.to) return;
    const [dx, dy, dz] = [e.to.x - e.from.x, e.to.y - e.from.y, e.to.z - e.from.z];
    const far = Math.hypot(dx, dy, dz);
    if (far < 0.01) return;
    line[0] = dx / far; line[1] = dy / far; line[2] = dz / far;
    start[0] = e.from.x; start[1] = e.from.y; start[2] = e.from.z;
    let best = null;
    for (const shed of sheds) {
      if (Math.min(e.from.z, e.to.z) > shed.z1 + 2 || Math.max(e.from.z, e.to.z) < shed.z0 - 2) continue;
      const hit = meetFilm(shed, start, line, e.kind === 'world' ? far + 1.4 : far);
      if (hit && (!best || hit.t < best.t)) { best = hit; best.shed = shed; }
    }
    if (!best) return;
    const face = faces.find((f) => f.shed === best.shed && f.name === best.face.name);
    if (!face) return;
    const size = 0.16 + rand() * 0.1;
    hole(face, best.along, best.up, best.slope, size, size * (0.9 + rand() * 0.5), rand() * 3);
    for (const p of face.people) if (p.down < 0 && outlineAt(p, best.along, best.up) < 0.04) { sink(p, 'shot'); break; }
  }

  /** A blast before the film: it is torn from top to bottom, and whoever was behind it lies. Nobody comes out. */
  function onBlast(e) {
    if (!e || !e.position) return;
    for (const face of faces) {
      const [dx, dz] = [e.position.x - face.at[0], e.position.z - face.at[1]];
      const away = dx * face.n[0] + dz * face.n[1];
      const along = dx * face.r[0] + dz * face.r[1];
      const reach = e.radius * BLAST.share;
      if (away < -0.5 || away > reach || Math.abs(along) > face.half + reach) continue;
      const half = Math.sqrt(Math.max(0, reach * reach - away * away));
      const spot = (up) => { const x = along + (rand() + rand() - 1) * half * 0.9; const top = face.bend ? CROWN * 0.6 : roof(Math.min(3.9, Math.abs(x) / face.shed.wide)) - 0.35; return Math.abs(x) > face.half - 0.4 || top < 0.5 ? null : [x, Math.min(up, top)]; };
      for (let i = 0; i < BLAST.rips; i++) { const s = spot(0.5 + rand() * 1.9); if (s) hole(face, s[0], s[1], face.bend ? slopeAt(s[1]) : 0, 0.16 + rand() * 0.22, 0.7 + rand() * 0.9, (rand() - 0.5) * 0.9); }
      for (let i = 0; i < BLAST.holes; i++) { const s = spot(0.3 + rand() * 2.4); if (s) hole(face, s[0], s[1], face.bend ? slopeAt(s[1]) : 0, 0.14 + rand() * 0.16, 0.14 + rand() * 0.16, rand() * 3); }
      for (const p of face.people) if (Math.abs(p.along - along) < half * 0.8) sink(p, 'blast');
    }
  }

  // ---- the two lights before the film ----
  const lamps = SHED_PINS.map((id) => (world.pin ? world.pin(id) : null)).filter(Boolean);
  const from = faces.map(() => 0);
  for (const lamp of lamps) lamp.face = -1;
  function shine(dt) {
    if (!lamps.length) return;
    const e = eye();
    faces.forEach((face, i) => {
      const [dx, dz] = [e.x - face.at[0], e.z - face.at[1]];
      const away = dx * face.n[0] + dz * face.n[1];
      const along = Math.max(0, Math.abs(dx * face.r[0] + dz * face.r[1]) - face.half);
      from[i] = away < -0.5 ? Infinity : Math.hypot(Math.max(0, away), along);
    });
    const step_ = dt > 0 ? dt * LAMP.fade : 1;
    for (const lamp of lamps) {
      const taken = (i) => lamps.some((o) => o !== lamp && o.face === i);
      let best = -1;
      for (let i = 0; i < faces.length; i++) if (from[i] < LAMP.far && (best < 0 || from[i] < from[best]) && !taken(i)) best = i;
      // One that stands behind a film goes out before it is taken to another, and is not taken for a step or two.
      const stays = lamp.face >= 0 && from[lamp.face] < LAMP.far && (best < 0 || from[lamp.face] <= from[best] + LAMP.stays);
      if (!stays && lamp.face !== best && lamp.level > step_) lamp.level -= step_;
      else {
        if (!stays) lamp.face = best;
        const full = lamp.face < 0 ? 0 : ease(clamp01((LAMP.far - from[lamp.face]) / (LAMP.far - LAMP.near)));
        lamp.level += Math.max(-step_, Math.min(step_, full - lamp.level));
      }
      lamp.lit = lamp.level > 0;
      if (lamp.face < 0) continue;
      const face = faces[lamp.face];
      // It goes with whoever walks by, a little ahead of them: the whole film gives light, and the nearest of it the most.
      const along = Math.max(-face.half + 1, Math.min(face.half - 1, (e.x - face.at[0]) * face.r[0] + (e.z - face.at[1]) * face.r[1]));
      lamp.x = face.at[0] + face.r[0] * along - face.n[0] * LAMP.inside;
      lamp.z = face.at[1] + face.r[1] * along - face.n[1] * LAMP.inside;
      lamp.y = LAMP.up;
    }
  }

  // ---- a frame ----
  /** Toward what somebody looks now, as the film stands. */
  function aim(p, tells) {
    if (!dark) return p.watch + (tells ? STIR * Math.sin(clock * (1.1 + p.rate) + p.phase) * (p.row % 3 ? 1 : -1) : 0);
    const at_ = you();
    return facing(p.face, at_.x - p.x, at_.z - p.z);
  }

  function step(dt, film) {
    const e = eye();
    let least = Infinity;
    for (const shed of sheds) least = Math.min(least, Math.hypot(Math.max(0, Math.abs(e.x - shed.x) - 4), Math.max(0, Math.abs(e.z - shed.z) - 7)));
    group.visible = least < SEEN;
    marks.visible = least < TOLD;
    shine(dt);
    const was = dark;
    dark = film.film === 'dark';
    const tells = film.film === 'tell';
    clock += dt;
    if (!calm) U.uTime.value = clock;
    U.uStir.value += ((tells ? 1 : 0) - U.uStir.value) * clamp01(dt * 3);
    // From so far off nobody sees them turn: they have turned.
    const far = least > ALIVE;
    if (far && was === dark && dt > 0) { flush(); return; }
    const snap = far || dt === 0;
    const me = you();
    if (was !== dark || snap) {
      let n = 0;
      let [x, z] = [0, 0];
      for (const p of people) {
        p.wait = snap ? 0 : between(dark ? TURN.wait : TURN.back);
        if (p.down < 0 && Math.hypot(p.x - me.x, p.z - me.z) < HUSH) { n += 1; x += p.x; z += p.z; }
      }
      if (n && !snap) cue('shedTurn', { n, back: !dark }, x / n, 1.3, z / n);
    }
    // Who lays their hands on the film: the nearest to the player of those who have turned.
    for (let i = 0; i < HANDS.most; i++) {
      const p = hands[i];
      if (p && (p.hands > 0 || p.laid[0] > 0 || p.laid[1] > 0 || (dark && p.down < 0 && p.lay))) continue;
      if (p) hands[i] = null;
      if (!dark) continue;
      let best = null;
      let bestD = HANDS.reach;
      for (const q of people) {
        if (q.down >= 0 || q.wait > 0 || q.lay || Math.abs(wrap(aim(q) - q.turn)) > 0.5 || q.close < 0.5) continue;
        const d = Math.hypot(q.x - me.x, q.z - me.z);
        if (d < bestD && Math.abs(aim(q)) < 1.25) { bestD = d; best = q; }
      }
      // (One at a time, and not in the same breath.)
      if (best && rand() < dt * 1.6) { hands[i] = best; best.lay = true; best.leans = 0; best.tap = between(HANDS.every); break; }
    }
    for (const p of people) {
      if (p.down >= 0) {
        if (p.down < SINK) { p.down += dt; draw(p); }
        p.lay = false;
        p.hands = Math.max(0, p.hands - dt * 4);
        continue;
      }
      const d = Math.hypot(p.x - me.x, p.z - me.z);
      if (p.wait > 0) p.wait -= dt;
      if (p.lay && (!dark || d > HANDS.reach * 1.4)) p.lay = false;
      const to = p.wait > 0 || (!p.lay && p.hands > 0) ? p.turn : p.lay ? 0 : aim(p, tells);
      const turn = wrap(to - p.turn);
      const speed = dark || Math.abs(turn) > 0.5 ? p.slow : TURN.after;
      p.turn = snap ? to : wrap(p.turn + Math.max(-speed * dt, Math.min(speed * dt, turn)) * Math.min(1, 0.3 + Math.abs(turn) * 2));
      // They come up to the film as they turn to whoever is near, and go back from it with the light.
      const close = dark && p.wait <= 0 && d < COME.within ? 1 : 0;
      p.close = snap ? close : p.close + Math.max(-dt / COME.time, Math.min(dt / COME.time, close - p.close));
      const reach = p.lay && Math.abs(p.turn) < 0.3 ? 1 : 0;
      p.hands += Math.max(-dt / HANDS.off, Math.min(dt / HANDS.off, reach - p.hands));
      const [t, c, h] = p.drawn;
      if (snap || Math.abs(p.turn - t) > 0.004 || Math.abs(p.close - c) > 0.004 || Math.abs(p.hands - h) > 0.004) draw(p);
    }
    for (let i = 0; i < HANDS.most; i++) tap(dt, i);
    flush();
  }

  /** The hands of one of them: they come down one after the other, and lift and come down again. */
  function tap(dt, slot) {
    const p = hands[slot];
    if (!p) { if (box.getX(handAt + slot * 2) > 0) { nothing(handAt + slot * 2); nothing(handAt + slot * 2 + 1); } return; }
    const on = p.hands >= 1 && p.down < 0;
    p.leans = on ? p.leans + dt : 0;
    p.tap -= dt;
    for (let i = 0; i < 2; i++) {
      const was = p.laid[i];
      // The second comes down a moment after the first; and now and then one of them lifts.
      const to = on && p.leans > i * HANDS.after && !(p.hand === i && p.tap > 0 && p.tap < HANDS.time) ? 1 : 0;
      p.laid[i] += Math.max(-dt / HANDS.time, Math.min(dt / HANDS.time, to - p.laid[i]));
      if (was < 1 && p.laid[i] >= 1) cue('shedHands', { n: 2 + Math.floor(rand() * 3), pitch: lerp(0.85, 1.15, rand()) }, p.face.at[0] + p.face.r[0] * p.along, 1.4, p.face.at[1] + p.face.r[1] * p.along);
      if (was !== p.laid[i]) drawHand(slot, p, i, p.laid[i]);
    }
    if (p.tap <= 0) { p.tap = between(HANDS.every); p.hand = rand() < 0.5 ? 0 : 1; }
  }

  function flush() {
    if (moved) { marks.instanceMatrix.needsUpdate = true; moved = false; }
    if (changed) { for (const a of [box, pose, look, sway]) a.needsUpdate = true; changed = false; }
  }

  function begin() {
    if (!off.length && ctx.events) off = [ctx.events.on('weapon:trace', onTrace), ctx.events.on('explosion', onBlast)];
    rand = mulberry32(77);
    holes = sunk = 0;
    clock = 0;
    dark = false;
    hands.fill(null);
    for (let i = handAt; i < total; i++) nothing(i);
    for (const p of people) { Object.assign(p, { turn: p.watch, level: false, wait: 0, close: 0, hands: 0, lay: false, leans: 0, tap: 0, down: -1 }); p.laid[0] = p.laid[1] = 0; draw(p); }
    for (const lamp of lamps) { lamp.face = -1; lamp.level = 0; }
    flush();
  }

  function end() {
    for (const stop of off) if (stop) stop();
    off = [];
    for (const lamp of lamps) { lamp.level = 0; lamp.lit = false; }
  }

  function drop() {
    end();
    group.removeFromParent();
    for (const x of mine) x.dispose();
    mine.length = 0;
    api.onCue = null;
  }

  /** What of it there is: for the tools, and for who asks whether anybody stands there. */
  function snapshot() {
    const on = people.filter((p) => p.down < 0);
    return {
      sheds: sheds.length, shades: people.length, standing: on.length, holes, dark,
      turned: on.filter((p) => dark && p.wait <= 0 && Math.abs(wrap(aim(p) - p.turn)) < 0.2).length,
      hands: hands.filter((p) => p && p.laid.some((v) => v >= 1)).length,
      lamps: lamps.map((l) => ({ level: l.level, x: l.x, z: l.z })),
      people: people.map((p) => ({ shed: p.face.index, face: p.face.name, x: p.x, z: p.z, along: p.along, turn: p.turn, close: p.close, lays: p.lay, hands: p.hands, down: p.down >= 0 })),
    };
  }
  return api;
}
