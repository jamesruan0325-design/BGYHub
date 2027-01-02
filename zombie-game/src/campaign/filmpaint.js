// The film itself, 《赶夜路的人》: what is on its frames, painted by code. People in bamboo hats on a night
// road, each with a load and a step of their own; the bit with the wolves, which are pairs of eyes in the
// maize and long shadows on the road, and one old hunter; the numbers a reel begins with, its title, and
// 剧终. Nobody in it has a face, nobody wears a uniform or carries a flag.
//
// It is one canvas, painted once when the chapter is built, and nothing of it is painted or uploaded again
// while it plays: what moves, moves because the cloth's own material (src/campaign/cloth.js) looks at
// another part of it. A film is grey, so each of the canvas's three colours holds a picture of its own:
// eight cells of 512 x 256, three pictures in each. A picture is painted over the white canvas by
// multiplying one colour and leaving the other two alone.

import { SCENE_STRIP, paintScenes } from './scenepaint.js';

export const CELL_W = 512;
export const CELL_H = 256;
export const COLS = 2;
export const ROWS = 6;

/** Where each picture is: [cell, colour]. */
export const STRIP = {
  walk: [[0, 0], [0, 1], [0, 2], [1, 0], [1, 1], [1, 2]],       // the walkers, six frames of their step. Grey is empty, darker is figure, lighter is lantern light
  sky: [2, 0],                 // the night over the road, with its moon
  hills: [2, 1],               // what stands on the horizon; it goes round
  stalks: [2, 2],              // the maize between them and whoever watches; it goes round
  maize: [3, 0],               // the wolves' maize, and the road before it
  eyes: [3, 1],                // three pairs, each in a third of the width
  hunter: [3, 2],              // two halves: waiting, and with the gun up
  leader: [4, 0],              // the rings round the number
  end: [4, 1],
  title: [4, 2],
  digits: [5, 0],              // 5 4 3 2 1, a fifth of the width each
  gate: [5, 1],                // a hair and some dirt in the machine's gate
  shadows: [5, 2],             // the wolves' shadows, long, on the road
  grain: [6, 0],
  burn: [6, 1],                // how a film burns: which place of it goes first
  cloth: [6, 2],               // the cloth: its creases and its stains
  person: [7, 0],              // somebody who stands in the light, as a shadow: two halves, with the gun and without
  ...SCENE_STRIP,              // the pictures that come and go
};

const TAU = Math.PI * 2;

/** A small generator, so that the dirt lies in the same places every time. */
function dice(seed) {
  let s = seed >>> 0;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
}

/** The colour that multiplies one picture by `v` (0 to 255) and leaves the other two as they are. */
const only = (channel, v) => `rgb(${channel === 0 ? v : 255},${channel === 1 ? v : 255},${channel === 2 ? v : 255})`;
const onlyA = (channel, v, a) => `rgba(${channel === 0 ? v : 255},${channel === 1 ? v : 255},${channel === 2 ? v : 255},${a})`;
/** The colour that adds `v` to one picture. */
const addA = (channel, v, a) => `rgba(${channel === 0 ? v : 0},${channel === 1 ? v : 0},${channel === 2 ? v : 0},${a})`;

// ---------------------------------------------------------------------------------------
// People
// ---------------------------------------------------------------------------------------

/**
 * One leg of somebody who walks to the right: where its knee and its foot are, for a share `p` of a step's
 * round. The thigh swings to and fro; the knee bends while the leg comes forward and is nearly straight
 * while it carries.
 */
function legAt(p, stride) {
  const thigh = stride * Math.sin(TAU * p) + 0.04;
  const bend = 0.1 + 0.95 * Math.max(0, Math.cos(TAU * p)) ** 2;
  return { thigh, shank: thigh - bend };
}

/** A bamboo hat, a wide low cone, on the head of somebody `h` high. */
function hat(g, x, y, h, turned) {
  g.save();
  g.translate(x, y);
  g.rotate(turned);
  g.beginPath();
  g.moveTo(-h * 0.19, h * 0.028);
  g.quadraticCurveTo(-h * 0.06, -h * 0.03, 0, -h * 0.105);
  g.quadraticCurveTo(h * 0.06, -h * 0.03, h * 0.19, h * 0.028);
  g.quadraticCurveTo(0, h * 0.05, -h * 0.19, h * 0.028);
  g.fill();
  g.restore();
}

/**
 * A walker, in ink: foot line at y, h high in the picture's points, walking to the right.
 *   step     share of the round of their step
 *   lean     how far they lean into their way
 *   what     'lantern' (a paper lantern on a short stick held out before them, a staff behind), 'pole' (a carrying pole
 *            with a basket at each end), 'bundle' (a cloth bundle on the back), 'stick' (a bundle on a
 *            stick over the shoulder), 'hand' (a child: one arm up and back, to the hand that leads it)
 *   bare     the hat is off
 *   coat     how far the jacket comes down: a longer one for a woman's
 */
function walker(g, ink, x, y, h, { step, lean = 0.09, what, coat = 0.36, stride = 0.42, broad = 1, bare = false }) {
  const bob = 0.018 * h * Math.abs(Math.cos(TAU * step));
  const hipX = x;
  const hipY = y - h * 0.46 - bob;
  const thigh = h * 0.235;
  const shank = h * 0.235;
  const neckX = hipX + Math.sin(lean) * h * 0.36;
  const neckY = hipY - Math.cos(lean) * h * 0.36;
  g.fillStyle = g.strokeStyle = ink;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  // Legs: loose trousers, narrower at the foot.
  for (const off of [0, 0.5]) {
    const { thigh: a, shank: b } = legAt((step + off) % 1, stride);
    const kx = hipX + Math.sin(a) * thigh;
    const ky = hipY + Math.cos(a) * thigh;
    const fx = kx + Math.sin(b) * shank;
    const fy = Math.min(y, ky + Math.cos(b) * shank);
    g.lineWidth = h * 0.095 * broad;
    g.beginPath(); g.moveTo(hipX, hipY); g.lineTo(kx, ky); g.stroke();
    g.lineWidth = h * 0.068 * broad;
    g.beginPath(); g.moveTo(kx, ky); g.lineTo(fx, fy); g.stroke();
    g.lineWidth = h * 0.045;
    g.beginPath(); g.moveTo(fx - h * 0.01, fy - h * 0.01); g.lineTo(fx + h * 0.065, fy - h * 0.004); g.stroke();
  }
  // The jacket: narrow at the shoulders, wide at its hem, which swings with the step.
  const swing = 0.03 * h * Math.sin(TAU * step);
  const hem = h * (0.46 - coat);
  g.beginPath();
  g.moveTo(neckX - h * 0.105 * broad, neckY + h * 0.045);
  g.quadraticCurveTo(neckX, neckY - h * 0.02, neckX + h * 0.1 * broad, neckY + h * 0.05);
  g.lineTo(hipX + h * 0.12 * broad + swing, hipY + hem);
  g.lineTo(hipX - h * 0.14 * broad + swing, hipY + hem + h * 0.015);
  g.closePath();
  g.fill();
  const headX = neckX + h * 0.03;
  const headY = neckY - h * 0.075;
  g.beginPath(); g.ellipse(headX, headY, h * 0.058, h * 0.072, 0, 0, TAU); g.fill();
  if (!bare) hat(g, headX, headY - h * 0.035, h, 0.1 + lean * 0.5);
  const shoulderX = neckX;
  const shoulderY = neckY + h * 0.065;
  const arm = (ex, ey, hx, hy) => { g.lineWidth = h * 0.058; g.beginPath(); g.moveTo(shoulderX, shoulderY); g.lineTo(ex, ey); g.lineTo(hx, hy); g.stroke(); };
  const swingArm = (dir) => { const a = -dir * 0.5 * Math.sin(TAU * step) * (stride / 0.42); const ex = shoulderX + Math.sin(a) * h * 0.16; const ey = shoulderY + Math.cos(a) * h * 0.16; arm(ex, ey, ex + Math.sin(a + 0.35) * h * 0.15, ey + Math.cos(a + 0.35) * h * 0.15); };
  if (what === 'pole') {
    // The pole bends and springs with the step, and the baskets hang still under it.
    const spring = h * 0.025 * Math.cos(TAU * step * 2);
    const half = h * 0.62;
    const py = shoulderY - h * 0.05;
    g.lineWidth = h * 0.034;
    g.beginPath(); g.moveTo(shoulderX - half, py + h * 0.06 + spring); g.quadraticCurveTo(shoulderX, py - h * 0.05, shoulderX + half, py + h * 0.05 + spring); g.stroke();
    for (const s of [-1, 1]) {
      const bx = shoulderX + s * half * 0.96;
      const by = py + h * 0.055 + spring;
      const top = by + h * 0.26;
      g.lineWidth = h * 0.013;
      g.beginPath(); g.moveTo(bx - h * 0.13, top); g.lineTo(bx, by); g.lineTo(bx + h * 0.13, top); g.stroke();
      g.beginPath(); g.moveTo(bx - h * 0.155, top); g.lineTo(bx + h * 0.155, top); g.lineTo(bx + h * 0.115, top + h * 0.15); g.lineTo(bx - h * 0.115, top + h * 0.15); g.fill();
      g.beginPath(); g.ellipse(bx, top, h * 0.13, h * 0.06, 0, Math.PI, TAU); g.fill();
    }
    arm(shoulderX + h * 0.13, shoulderY + h * 0.07, shoulderX + h * 0.17, py + h * 0.01);
    swingArm(-1);
  } else if (what === 'bundle') {
    g.beginPath(); g.ellipse(neckX - h * 0.17, neckY + h * 0.15, h * 0.12, h * 0.15, 0.35, 0, TAU); g.fill();
    g.beginPath(); g.moveTo(neckX - h * 0.2, neckY + h * 0.02); g.lineTo(neckX - h * 0.27, neckY - h * 0.05); g.lineTo(neckX - h * 0.12, neckY + h * 0.03); g.fill();      // the knot of the cloth
    swingArm(1);
  } else if (what === 'stick') {
    const tipX = shoulderX - h * 0.42;
    const tipY = shoulderY - h * 0.2;
    g.lineWidth = h * 0.024;
    g.beginPath(); g.moveTo(shoulderX + h * 0.2, shoulderY + h * 0.12); g.lineTo(tipX, tipY); g.stroke();
    g.beginPath(); g.ellipse(tipX, tipY + h * 0.11, h * 0.115, h * 0.12, 0, 0, TAU); g.fill();
    g.beginPath(); g.moveTo(tipX - h * 0.05, tipY); g.lineTo(tipX, tipY - h * 0.05); g.lineTo(tipX + h * 0.05, tipY + h * 0.02); g.fill();
    arm(shoulderX + h * 0.09, shoulderY + h * 0.14, shoulderX + h * 0.19, shoulderY + h * 0.115);
  } else if (what === 'lantern') {
    const hand = [shoulderX + h * 0.25, shoulderY + h * 0.1];
    arm(shoulderX + h * 0.11, shoulderY + h * 0.14, hand[0], hand[1]);
    g.lineWidth = h * 0.018;
    g.beginPath(); g.moveTo(hand[0] - h * 0.05, hand[1] + h * 0.03); g.lineTo(hand[0] + h * 0.27, hand[1] - h * 0.13); g.stroke();
    // A staff in the other hand, set down with every second step.
    const sx = shoulderX - h * 0.02 + 0.12 * h * Math.sin(TAU * step);
    g.beginPath(); g.moveTo(sx - h * 0.02, shoulderY + h * 0.12); g.lineTo(sx + h * 0.02, y); g.stroke();
    return [hand[0] + h * 0.27, hand[1] - h * 0.13];
  } else if (what === 'hand') {
    arm(shoulderX + h * 0.1, shoulderY - h * 0.02, shoulderX + h * 0.23, shoulderY - h * 0.17);
    swingArm(1);
  }
  return null;
}

/** Who walks there: from the last to the first. `own`: how far their step is from the first one's; `times`: rounds of their step in one of the strip's. */
const WALKERS = [
  { x: 66, y: 224, h: 112, what: 'stick', own: 0.15, times: 1, lean: 0.12 },
  { x: 152, y: 228, h: 62, what: 'hand', own: 0.4, times: 2, lean: 0.05, stride: 0.5 },
  { x: 184, y: 227, h: 98, what: 'bundle', own: 0.7, times: 1, lean: 0.16, coat: 0.28 },
  { x: 302, y: 225, h: 108, what: 'pole', own: 0.45, times: 1, lean: 0.07, broad: 1.08 },
  { x: 406, y: 229, h: 100, what: 'lantern', own: 0.95, times: 1, lean: 0.2, coat: 0.3 },
];

/** An old man with a long gun: he waits with it across his arm, or has it at his shoulder, pointing over the maize. */
function hunter(g, ink, x, y, h, aims) {
  g.fillStyle = g.strokeStyle = ink;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  const hipY = y - h * 0.47;
  const back = aims ? -0.06 : 0.1;                        // he leans back under the gun, or stoops
  const nx = x + Math.sin(back) * h * 0.37;
  const ny = hipY - Math.cos(back) * h * 0.37;
  g.lineWidth = h * 0.085;
  for (const [kx, fx] of [[-0.075, -0.13], [0.07, 0.11]]) { g.beginPath(); g.moveTo(x, hipY); g.lineTo(x + kx * h, y - h * 0.24); g.lineTo(x + fx * h, y - h * 0.02); g.stroke(); }
  g.lineWidth = h * 0.045;
  for (const fx of [-0.13, 0.11]) { g.beginPath(); g.moveTo(x + fx * h, y - h * 0.015); g.lineTo(x + fx * h + h * 0.07, y - h * 0.01); g.stroke(); }
  // A long sheepskin coat with a belt.
  g.beginPath();
  g.moveTo(nx - h * 0.12, ny + h * 0.05); g.quadraticCurveTo(nx, ny - h * 0.03, nx + h * 0.12, ny + h * 0.06);
  g.lineTo(x + h * 0.09, hipY - h * 0.06); g.lineTo(x + h * 0.17, hipY + h * 0.17); g.lineTo(x - h * 0.17, hipY + h * 0.18); g.lineTo(x - h * 0.1, hipY - h * 0.06);
  g.closePath(); g.fill();
  const hx = nx + h * 0.03;
  const hy = ny - h * 0.08;
  g.beginPath(); g.ellipse(hx, hy, h * 0.06, h * 0.072, 0, 0, TAU); g.fill();
  g.beginPath(); g.moveTo(hx + h * 0.02, hy + h * 0.05); g.lineTo(hx + h * 0.085, hy + h * 0.15); g.lineTo(hx - h * 0.03, hy + h * 0.09); g.fill();       // a beard
  g.beginPath(); g.moveTo(hx - h * 0.19, hy - h * 0.01); g.quadraticCurveTo(hx - h * 0.05, hy - h * 0.06, hx, hy - h * 0.14); g.quadraticCurveTo(hx + h * 0.05, hy - h * 0.06, hx + h * 0.19, hy - h * 0.01); g.closePath(); g.fill();
  const sx = nx;
  const sy = ny + h * 0.075;
  g.lineWidth = h * 0.058;
  if (aims) {
    g.beginPath(); g.moveTo(sx, sy); g.lineTo(sx + h * 0.16, sy + h * 0.04); g.lineTo(sx + h * 0.32, sy - h * 0.1); g.stroke();
    g.beginPath(); g.moveTo(sx, sy); g.lineTo(sx + h * 0.03, sy + h * 0.1); g.lineTo(sx + h * 0.13, sy - h * 0.02); g.stroke();
    g.lineWidth = h * 0.05;
    g.beginPath(); g.moveTo(sx - h * 0.04, sy + h * 0.02); g.lineTo(sx + h * 0.12, sy - h * 0.045); g.stroke();
    g.lineWidth = h * 0.022;
    g.beginPath(); g.moveTo(sx + h * 0.1, sy - h * 0.035); g.lineTo(sx + h * 0.82, sy - h * 0.34); g.stroke();
  } else {
    g.beginPath(); g.moveTo(sx, sy); g.lineTo(sx + h * 0.12, sy + h * 0.13); g.lineTo(sx + h * 0.24, sy + h * 0.04); g.stroke();
    g.lineWidth = h * 0.045;
    g.beginPath(); g.moveTo(sx - h * 0.1, sy + h * 0.2); g.lineTo(sx + h * 0.06, sy + h * 0.13); g.stroke();
    g.lineWidth = h * 0.022;
    g.beginPath(); g.moveTo(sx + h * 0.04, sy + h * 0.14); g.lineTo(sx + h * 0.74, sy - h * 0.17); g.stroke();
  }
}

// ---------------------------------------------------------------------------------------
// The strip
// ---------------------------------------------------------------------------------------

/** Paint the whole strip on a 2D context of COLS * CELL_W by ROWS * CELL_H. */
export function paintStrip(g) {
  const W = CELL_W;
  const H = CELL_H;
  g.globalCompositeOperation = 'source-over';
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, W * COLS, H * ROWS);
  /** One picture: `fn(ink, soft, light)`, three ways to a colour of its own: ink(v), soft(v, a) to multiply, light(v, a) to add. */
  const picture = ([cell, channel], fn) => {
    g.save();
    g.translate((cell % COLS) * W, Math.floor(cell / COLS) * H);
    g.beginPath();
    g.rect(0, 0, W, H);
    g.clip();
    g.globalCompositeOperation = 'multiply';
    fn((v) => only(channel, v), (v, a) => onlyA(channel, v, a), (v, a) => addA(channel, v, a));
    g.restore();
  };
  const glow = (color, x, y, r) => {
    const grade = g.createRadialGradient(x, y, 0, x, y, r);
    grade.addColorStop(0, color(1));
    grade.addColorStop(0.35, color(0.42));
    grade.addColorStop(1, color(0));
    g.fillStyle = grade;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  };
  const upDown = (stops) => {
    const grade = g.createLinearGradient(0, 0, 0, H);
    for (const [at, c] of stops) grade.addColorStop(at, c);
    g.fillStyle = grade;
    g.fillRect(0, 0, W, H);
  };

  // ---- the walkers, frame by frame ----
  STRIP.walk.forEach((at, frame) => picture(at, (ink, soft, light) => {
    g.fillStyle = ink(128);
    g.fillRect(0, 0, W, H);
    let lantern = null;
    for (const w of WALKERS) {
      const hung = walker(g, ink(0), w.x, w.y, w.h, { ...w, step: (((frame / 6) * w.times + w.own) % 1 + 1) % 1 });
      if (hung) lantern = [hung, w.h];
    }
    // The lantern: its light first, then its paper, and the ribs over it.
    const [[lx, ly], h] = lantern;
    const cy = ly + h * 0.15;
    g.globalCompositeOperation = 'lighter';
    glow((a) => light(120, a), lx, cy, h * 0.62);
    g.fillStyle = light(127, 1);
    g.beginPath(); g.ellipse(lx, cy, h * 0.085, h * 0.1, 0, 0, TAU); g.fill();
    g.globalCompositeOperation = 'multiply';
    g.strokeStyle = ink(40);
    g.lineWidth = h * 0.02;
    g.beginPath(); g.moveTo(lx, ly); g.lineTo(lx, cy - h * 0.1); g.moveTo(lx - h * 0.05, cy - h * 0.098); g.lineTo(lx + h * 0.05, cy - h * 0.098); g.moveTo(lx - h * 0.045, cy + h * 0.098); g.lineTo(lx + h * 0.045, cy + h * 0.098); g.stroke();
  }));

  // ---- the night over their road ----
  picture(STRIP.sky, (ink, soft, light) => {
    upDown([[0, ink(92)], [0.5, ink(158)], [0.78, ink(208)], [0.84, ink(196)], [1, ink(142)]]);
    g.globalCompositeOperation = 'lighter';
    glow((a) => light(130, a), 118, 58, 120);
    g.fillStyle = light(255, 1);
    g.beginPath(); g.arc(118, 58, 25, 0, TAU); g.fill();
    g.globalCompositeOperation = 'multiply';
    const r = dice(3);
    for (let i = 0; i < 9; i++) {                          // thin cloud, drawn out along the wind
      const y = 24 + r() * 80;
      const x = 190 + r() * 320;
      const w = 90 + r() * 150;
      g.fillStyle = soft(110, 0.1 + r() * 0.14);
      g.beginPath(); g.ellipse(x, y, w, 3 + r() * 6, -0.03, 0, TAU); g.fill();
      g.beginPath(); g.ellipse(x + 30, y + 6, w * 0.6, 3 + r() * 4, -0.03, 0, TAU); g.fill();
    }
    // The road they walk on, lighter than its edges, with the ruts of carts in it.
    g.fillStyle = soft(60, 0.5);
    g.fillRect(0, 214, W, 4);
    g.strokeStyle = soft(40, 0.4);
    g.lineWidth = 2.5;
    for (const y of [226, 238]) { g.beginPath(); g.moveTo(0, y); for (let x = 0; x <= W; x += 32) g.lineTo(x, y + (r() - 0.5) * 3); g.stroke(); }
  });

  // ---- what goes by behind them: hills, bare trees, the roofs of a village ----
  picture(STRIP.hills, (ink) => {
    const round = (x, waves) => waves.reduce((sum, [n, a, p]) => sum + a * Math.sin(TAU * n * (x / W) + p), 0);
    g.fillStyle = ink(168);
    g.beginPath(); g.moveTo(0, H);
    for (let x = 0; x <= W; x += 8) g.lineTo(x, 160 + round(x, [[1, 16, 0.4], [3, 7, 2], [5, 3, 1]]));
    g.lineTo(W, H); g.fill();
    g.fillStyle = ink(134);
    g.beginPath(); g.moveTo(0, H);
    for (let x = 0; x <= W; x += 8) g.lineTo(x, 186 + round(x, [[1, 9, 3], [2, 6, 1], [7, 2, 0]]));
    g.lineTo(W, H); g.fill();
    g.fillStyle = g.strokeStyle = ink(104);
    for (const [x, w] of [[300, 44], [338, 30], [362, 38]]) {
      g.fillRect(x, 176, w, 20);
      g.beginPath(); g.moveTo(x - 5, 177); g.quadraticCurveTo(x + w * 0.3, 168, x + w / 2, 163); g.quadraticCurveTo(x + w * 0.7, 168, x + w + 5, 177); g.fill();
    }
    g.lineCap = 'round';
    for (const [x, h] of [[70, 74], [96, 58], [452, 82]]) {
      const branch = (bx, by, a, len, wide) => {
        const ex = bx + Math.sin(a) * len;
        const ey = by - Math.cos(a) * len;
        g.lineWidth = wide;
        g.beginPath(); g.moveTo(bx, by); g.lineTo(ex, ey); g.stroke();
        if (wide < 1.2) return;
        for (const [turn, k] of [[-0.5, 0.68], [0.42, 0.72], [0.05, 0.6]]) branch(ex, ey, a + turn, len * k, wide * 0.58);
      };
      branch(x, 198, 0.03, h * 0.4, 4.4);
    }
  });

  // ---- what goes by before them: maize that still stands, black ----
  picture(STRIP.stalks, (ink) => {
    const r = dice(11);
    g.fillStyle = g.strokeStyle = ink(8);
    g.fillRect(0, 243, W, 13);
    g.lineCap = 'round';
    const stalk = (x, tall) => {
      const lean = (r() - 0.5) * 10;
      g.lineWidth = 2.6;
      g.beginPath(); g.moveTo(x, H); g.quadraticCurveTo(x, H - tall * 0.5, x + lean, H - tall); g.stroke();
      for (let i = 0; i < 5; i++) {
        const y = H - tall * (0.2 + i * 0.17);
        const s = i % 2 ? 1 : -1;
        const len = 16 + r() * 16;
        g.beginPath(); g.moveTo(x + lean * 0.4, y); g.quadraticCurveTo(x + s * len * 0.6, y - 13, x + s * len, y + 5 + r() * 9); g.quadraticCurveTo(x + s * len * 0.5, y - 6, x + lean * 0.4, y + 4); g.fill();
      }
      g.lineWidth = 1.4;
      for (const a of [-0.4, 0, 0.4]) { g.beginPath(); g.moveTo(x + lean, H - tall + 2); g.lineTo(x + lean + a * 14, H - tall - 11); g.stroke(); }
    };
    for (const [x, n, tall] of [[36, 3, 62], [292, 2, 46], [420, 2, 74]]) for (let i = 0; i < n; i++) stalk(x + i * 13 + r() * 6, tall * (0.75 + r() * 0.4));
    for (let i = 0; i < 90; i++) { const x = r() * W; g.lineWidth = 1.4; g.beginPath(); g.moveTo(x, 246); g.lineTo(x + (r() - 0.5) * 8, 238 - r() * 8); g.stroke(); }
  });

  // ---- the wolves' maize, with a strip of sky over it and the road before it ----
  picture(STRIP.maize, (ink, soft, light) => {
    upDown([[0, ink(150)], [0.34, ink(214)], [0.36, ink(214)], [0.7, ink(226)], [1, ink(168)]]);
    g.globalCompositeOperation = 'lighter';
    glow((a) => light(90, a), 430, 34, 90);
    g.fillStyle = light(255, 1);
    g.beginPath(); g.arc(430, 34, 17, 0, TAU); g.fill();
    g.globalCompositeOperation = 'multiply';
    const r = dice(29);
    const wall = (top, foot, v, n) => {
      g.fillStyle = g.strokeStyle = ink(v);
      g.lineCap = 'round';
      g.beginPath(); g.moveTo(150, foot); g.lineTo(168, top + 26);
      for (let x = 168; x <= W; x += 6) g.lineTo(x, top + 12 + r() * 14);
      g.lineTo(W, foot); g.fill();
      for (let i = 0; i < n; i++) {
        const x = 160 + r() * (W - 150);
        const y = top + 8 + r() * 16;
        const s = r() < 0.5 ? -1 : 1;
        const len = 14 + r() * 20;
        g.lineWidth = 1.6;
        g.beginPath(); g.moveTo(x, foot); g.lineTo(x + s * 3, y - 14 - r() * 12); g.stroke();
        g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + s * len * 0.6, y - 14, x + s * len, y + 4 + r() * 10); g.quadraticCurveTo(x + s * len * 0.5, y - 7, x, y + 5); g.fill();
      }
    };
    wall(58, 186, 74, 50);
    wall(74, 192, 14, 60);
    g.fillStyle = soft(50, 0.45);
    g.fillRect(0, 189, W, 5);
  });

  // ---- their eyes: a pair to each third; round each pair the dark of a head with its two ears ----
  picture(STRIP.eyes, (ink, soft, light) => {
    g.fillStyle = ink(128);
    g.fillRect(0, 0, W, H);
    for (const [q, x, y, s] of [[0, 84, 142, 1.65], [1, 88, 112, 1.2], [2, 80, 136, 2.05]]) {
      const cx = q * (W / 3) + x;
      g.fillStyle = ink(0);
      g.beginPath();                                       // ears, brow, cheeks, muzzle: seen from the front
      g.moveTo(cx - 31 * s, y - 42 * s); g.lineTo(cx - 12 * s, y - 19 * s); g.lineTo(cx + 12 * s, y - 19 * s); g.lineTo(cx + 31 * s, y - 42 * s);
      g.quadraticCurveTo(cx + 36 * s, y - 6 * s, cx + 27 * s, y + 10 * s); g.lineTo(cx + 8 * s, y + 38 * s); g.lineTo(cx - 8 * s, y + 38 * s); g.lineTo(cx - 27 * s, y + 10 * s); g.quadraticCurveTo(cx - 36 * s, y - 6 * s, cx - 31 * s, y - 42 * s);
      g.fill();
      g.globalCompositeOperation = 'lighter';
      for (const k of [-1, 1]) {
        glow((a) => light(110, a), cx + k * 14 * s, y, 15 * s);
        g.fillStyle = light(255, 1);
        g.save(); g.translate(cx + k * 14 * s, y); g.rotate(k * -0.42); g.beginPath(); g.ellipse(0, 0, 9 * s, 5 * s, 0, 0, TAU); g.fill(); g.restore();
      }
      g.globalCompositeOperation = 'multiply';
    }
  });

  picture(STRIP.hunter, (ink) => {
    hunter(g, ink(0), 80, 236, 172, false);
    hunter(g, ink(0), 256 + 80, 236, 172, true);
  });

  // ---- their shadows: the moon is low, so they lie long and flat over the road, one behind the other ----
  picture(STRIP.shadows, (ink) => {
    g.fillStyle = g.strokeStyle = ink(0);
    g.lineCap = g.lineJoin = 'round';
    for (const [x, y, s] of [[150, 240, 0.86], [352, 252, 1.06]]) {
      g.save();
      g.translate(x, y);
      g.transform(1.3 * s, 0, -0.42 * s, 0.74 * s, 0, 0);
      g.beginPath();                                       // going left, its head low: muzzle, brow, ears, neck, back, tail
      g.moveTo(-62, -36); g.lineTo(-45, -52); g.lineTo(-42, -74); g.lineTo(-34, -60); g.lineTo(-27, -78); g.lineTo(-20, -60);
      g.quadraticCurveTo(-6, -72, 8, -66); g.quadraticCurveTo(28, -62, 42, -58); g.quadraticCurveTo(66, -50, 74, -14); g.quadraticCurveTo(56, -20, 46, -38);
      g.lineTo(38, -34); g.quadraticCurveTo(10, -28, -10, -30); g.quadraticCurveTo(-24, -36, -36, -34); g.lineTo(-56, -30); g.closePath(); g.fill();
      g.lineWidth = 7;
      for (const [hx, kx, fx] of [[-14, -22, -30], [-6, -5, -8], [32, 38, 26], [39, 50, 46]]) { g.beginPath(); g.moveTo(hx, -36); g.lineTo(kx, -18); g.lineTo(fx, 0); g.stroke(); }
      g.restore();
    }
  });

  // ---- what a reel begins and ends with ----
  const letters = (text, x, y, size, color, weight = 900) => {
    g.fillStyle = color;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = `${weight} ${size}px "Noto Serif CJK SC","Source Han Serif SC","Songti SC","SimSun",serif`;
    g.fillText(text, x, y);
  };
  picture(STRIP.leader, (ink) => {
    g.strokeStyle = ink(24);
    g.lineWidth = 4;
    g.beginPath(); g.arc(256, 128, 108, 0, TAU); g.stroke();
    g.beginPath(); g.arc(256, 128, 94, 0, TAU); g.stroke();
    g.lineWidth = 2.5;
    g.beginPath(); g.moveTo(0, 128); g.lineTo(W, 128); g.moveTo(256, 0); g.lineTo(256, H); g.stroke();
  });
  picture(STRIP.digits, (ink) => { [5, 4, 3, 2, 1].forEach((n, i) => letters(String(n), (i + 0.5) * (W / 5), 134, 150, ink(10))); });
  picture(STRIP.end, (ink) => {
    letters('剧', 172, 126, 138, ink(14));
    letters('终', 340, 126, 138, ink(14));
    g.strokeStyle = ink(60);
    g.lineWidth = 3;
    g.strokeRect(30, 22, W - 60, H - 44);
  });
  picture(STRIP.title, (ink) => {
    letters('赶夜路的人', 256, 112, 84, ink(14));
    letters('末 本', 256, 196, 34, ink(40), 700);
  });

  // ---- the machine's gate: a hair that caught in it at the top edge, and what else is stuck there ----
  picture(STRIP.gate, (ink) => {
    g.strokeStyle = ink(20);
    g.lineCap = 'round';
    g.lineWidth = 2;
    g.beginPath(); g.moveTo(352, 0); g.bezierCurveTo(356, 26, 330, 34, 338, 54); g.bezierCurveTo(344, 68, 366, 62, 362, 46); g.stroke();
    g.lineWidth = 1.5;
    g.beginPath(); g.moveTo(96, H); g.bezierCurveTo(100, 238, 116, 240, 122, 226); g.stroke();
    const r = dice(41);
    g.fillStyle = ink(50);
    for (let i = 0; i < 26; i++) { const top = r() < 0.5; g.beginPath(); g.ellipse(r() * W, top ? r() * 6 : H - r() * 6, 3 + r() * 9, 2 + r() * 4, 0, 0, TAU); g.fill(); }
  });

  // ---- dirt on the film: fine grain, dust, short threads. It is looked at in another place a few times a second ----
  picture(STRIP.grain, (ink, soft, light) => {
    g.fillStyle = ink(128);
    g.fillRect(0, 0, W, H);
    const r = dice(53);
    for (let i = 0; i < 5200; i++) { g.fillStyle = soft(r() * 120, 0.22); g.fillRect(r() * W, r() * H, 1 + r() * 1.6, 1 + r() * 1.6); }
    g.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 5200; i++) { g.fillStyle = light(60, 0.35); g.fillRect(r() * W, r() * H, 1 + r() * 1.6, 1 + r() * 1.6); }
    for (let i = 0; i < 10; i++) { g.fillStyle = light(127, 1); g.beginPath(); g.ellipse(r() * W, r() * H, 1.5 + r() * 2.4, 1 + r() * 2, r() * 3, 0, TAU); g.fill(); }
    g.globalCompositeOperation = 'multiply';
    g.lineCap = 'round';
    for (let i = 0; i < 9; i++) { g.fillStyle = ink(0); g.beginPath(); g.ellipse(r() * W, r() * H, 1.5 + r() * 2.2, 1 + r() * 2, r() * 3, 0, TAU); g.fill(); }
    for (let i = 0; i < 4; i++) { const x = r() * W; const y = 20 + r() * (H - 40); g.strokeStyle = ink(20); g.lineWidth = 1.4; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + 10, y + 8 - r() * 16, x + 18 - r() * 8, y + r() * 12); g.stroke(); }
  });

  // ---- how it burns: dark goes first. From somewhere near the middle, in blisters ----
  picture(STRIP.burn, (ink, soft) => {
    g.save();
    g.scale(2, 1);
    const grade = g.createRadialGradient(124, 132, 0, 124, 132, 168);
    grade.addColorStop(0, ink(10));
    grade.addColorStop(0.5, ink(120));
    grade.addColorStop(1, ink(236));
    g.fillStyle = grade;
    g.fillRect(0, 0, W, H);
    g.restore();
    const r = dice(67);
    for (let i = 0; i < 120; i++) {
      const x = r() * W;
      const y = r() * H;
      const size = 10 + r() * 34;
      const blot = g.createRadialGradient(x, y, size * 0.2, x, y, size);
      blot.addColorStop(0, soft(120, 0.55));
      blot.addColorStop(1, soft(120, 0));
      g.fillStyle = blot;
      g.fillRect(x - size, y - size, size * 2, size * 2);
    }
  });

  // ---- the cloth: four widths sewn together, the creases of its folding, a patch, a run of old rain ----
  picture(STRIP.cloth, (ink, soft) => {
    g.fillStyle = ink(246);
    g.fillRect(0, 0, W, H);
    const r = dice(71);
    for (let i = 0; i < 26; i++) {                         // slack: broad soft folds that hang from the upper edge
      const x = r() * W;
      const w = 16 + r() * 44;
      const grade = g.createLinearGradient(x - w, 0, x + w, 0);
      grade.addColorStop(0, soft(150, 0));
      grade.addColorStop(0.5, soft(150, 0.1 + r() * 0.12));
      grade.addColorStop(1, soft(150, 0));
      g.fillStyle = grade;
      g.save(); g.transform(1, 0, (r() - 0.5) * 0.24, 1, 0, 0); g.fillRect(x - w, 0, w * 2, H); g.restore();
    }
    for (const x of [86, 171, 256, 341, 427]) { g.fillStyle = soft(120, 0.16); g.fillRect(x - 1, 0, 2, H); }
    for (const y of [64, 128, 192]) { g.fillStyle = soft(70, 0.5); g.fillRect(0, y - 1, W, 1.6); g.fillStyle = soft(130, 0.22); g.fillRect(0, y + 1, W, 4); }
    g.fillStyle = soft(170, 0.35);
    g.fillRect(402, 150, 30, 22);
    g.strokeStyle = soft(90, 0.5);
    g.lineWidth = 1.2;
    g.strokeRect(402, 150, 30, 22);
    for (const [x, y, s] of [[60, 236, 34], [92, 250, 26], [330, 246, 30]]) {
      const blot = g.createRadialGradient(x, y, s * 0.5, x, y, s);
      blot.addColorStop(0, soft(200, 0.3)); blot.addColorStop(0.9, soft(170, 0.4)); blot.addColorStop(1, soft(200, 0));
      g.fillStyle = blot; g.fillRect(x - s, y - s, s * 2, s * 2);
    }
  });

  // ---- somebody who stands in the light: head, shoulders, legs apart; the left one holds a gun before them ----
  picture(STRIP.person, (ink) => {
    g.fillStyle = g.strokeStyle = ink(0);
    g.lineCap = g.lineJoin = 'round';
    for (const gun of [true, false]) {
      const x = gun ? 128 : 384;
      g.beginPath(); g.ellipse(x, 24, 13, 17, 0, 0, TAU); g.fill();
      g.beginPath(); g.moveTo(x - 9, 36); g.lineTo(x - 34, 52); g.lineTo(x - 30, 132); g.lineTo(x + 30, 132); g.lineTo(x + 34, 52); g.lineTo(x + 9, 36); g.closePath(); g.fill();
      g.lineWidth = 24;
      for (const s of [-1, 1]) { g.beginPath(); g.moveTo(x + s * 14, 130); g.lineTo(x + s * 19, 188); g.lineTo(x + s * 21, 242); g.stroke(); }
      g.lineWidth = 15;
      if (gun) {
        g.beginPath(); g.moveTo(x - 30, 60); g.lineTo(x - 40, 92); g.lineTo(x - 8, 88); g.stroke();
        g.beginPath(); g.moveTo(x + 30, 60); g.lineTo(x + 42, 88); g.lineTo(x + 20, 74); g.stroke();
        g.lineWidth = 9;
        g.beginPath(); g.moveTo(x - 18, 94); g.lineTo(x + 66, 56); g.stroke();
      } else for (const s of [-1, 1]) { g.beginPath(); g.moveTo(x + s * 30, 60); g.lineTo(x + s * 41, 96); g.lineTo(x + s * 40, 130); g.stroke(); }
    }
  });
  paintScenes({ g, W, H, picture, glow, upDown, walker, hat, dice });
  g.globalCompositeOperation = 'source-over';
}
