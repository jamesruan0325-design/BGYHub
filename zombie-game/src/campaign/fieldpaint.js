// What stands and lies beside the road of the second chapter, painted for the village's sheet of signs
// (src/campaign/villagesigns.js): standing maize, reeds, poplars, grass, the film of a plastic tunnel and its
// end wall, a farm gate with its door gods; and the bare earth itself, which is a small picture of its own
// that repeats (src/campaign/countryside.js lays it). Each painter gets the context with its region at 0, 0,
// the region's size and a generator of its own, so that the sheet is the same picture on every visit.
//
// Colours are those of late October by day: the night is made by the lights. A plant is cut out: nothing is
// painted between its leaves, and nothing of it touches the region's sides, so that a card shows no cut edge.

/** A colour between two, each [r, g, b]. */
const mixed = (a, b, t) => `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * t)).join(',')})`;
const GREEN = [92, 108, 50];
const OLIVE = [128, 128, 66];
const DRY = [178, 152, 92];
const BROWN = [120, 92, 52];

/**
 * One long leaf: from (x, y) up along `a`, over, and down again. `len` along it, `wide` at its broadest.
 * It has a light rib, and a darker half on the side away from the light.
 */
function leaf(g, x, y, side, up, len, wide, droop, tint, dark) {
  const N = 9;
  const mid = [];
  let a = side > 0 ? -up : Math.PI + up;
  let [px, py] = [x, y];
  for (let i = 0; i <= N; i++) {
    mid.push([px, py, a]);
    a += ((side * droop) / N) * (0.35 + (1.3 * i) / N);
    a = side > 0 ? Math.min(a, 1.5) : Math.max(a, Math.PI - 1.5);     // it hangs down, and never curls back
    px += (Math.cos(a) * len) / N;
    py += (Math.sin(a) * len) / N;
  }
  const half = (i) => wide * Math.min(1, 0.35 + i * 0.3) * (1 - (i / N) ** 2.2);
  const edge = (s) => mid.map(([mx, my, ma], i) => [mx - Math.sin(ma) * half(i) * s, my + Math.cos(ma) * half(i) * s]);
  const shape = (from, to, color) => {
    g.fillStyle = color;
    g.beginPath();
    from.forEach(([ex, ey], i) => (i ? g.lineTo(ex, ey) : g.moveTo(ex, ey)));
    for (let i = to.length - 1; i >= 0; i--) g.lineTo(to[i][0], to[i][1]);
    g.closePath();
    g.fill();
  };
  const [one, two] = [edge(1), edge(-1)];
  shape(one, two, tint);
  shape(one, mid, dark);
  g.strokeStyle = 'rgba(226,218,168,0.5)';
  g.lineWidth = Math.max(0.7, wide * 0.16);
  g.beginPath();
  mid.slice(0, N - 1).forEach(([mx, my], i) => (i ? g.lineTo(mx, my) : g.moveTo(mx, my)));
  g.stroke();
}

/** One maize plant with its foot at (x, h), `tall` points high: stalk, leaves to both sides, a cob or two in the husk, the tassel. */
function maize(g, rnd, x, h, tall, wide, light) {
  const reach = wide * 0.62;
  const bend = (rnd() - 0.5) * 12;
  const at = (t) => [x + bend * t * t, h - tall * t];
  const shade = (c, f) => c.map((v) => v * f * light);
  // The tassel: a spike and its side branches, thin and many against the sky.
  const [tx, ty] = at(0.86);
  g.lineCap = 'round';
  for (let i = -4; i <= 4; i++) {
    const a = i * 0.13 + (rnd() - 0.5) * 0.14;
    const l = tall * (0.15 - Math.abs(i) * 0.013) * (0.85 + rnd() * 0.3);
    g.strokeStyle = mixed(shade(DRY, 0.8), shade(DRY, 1.15), rnd());
    g.lineWidth = i === 0 ? 3 : 2.1;
    g.beginPath();
    g.moveTo(tx, ty + 8);
    g.quadraticCurveTo(tx + Math.sin(a) * l * 0.4, ty - l * 0.6, tx + Math.sin(a) * l * 1.25, ty - Math.cos(a) * l * 0.92);
    g.stroke();
  }
  // The stalk, with its joints.
  for (let i = 0; i < 9; i++) {
    const [ax, ay] = at((i * 0.88) / 9);
    const [bx, by] = at(((i + 1) * 0.88) / 9);
    g.strokeStyle = mixed(shade(OLIVE, 0.9), shade(DRY, 0.95), rnd());
    g.lineWidth = 6.4 - i * 0.42;
    g.beginPath(); g.moveTo(ax, ay); g.lineTo(bx, by); g.stroke();
    g.strokeStyle = 'rgba(40,34,16,0.5)';
    g.lineWidth = 1.4;
    g.beginPath(); g.moveTo(ax - 3, ay); g.lineTo(ax + 3, ay); g.stroke();
  }
  // The leaves, the lowest dry and hanging, the upper ones green yet.
  const n = 13;
  for (let i = 0; i < n; i++) {
    const t = 0.08 + (i / (n - 1)) * 0.77;
    const side = i % 2 ? 1 : -1;
    const [lx, ly] = at(t);
    const dry = rnd() < 0.8 - t * 0.85 || rnd() < 0.12;
    const room = side > 0 ? wide - 3 - lx : lx - 3;                                   // to the card's edge
    const len = Math.min(reach * (0.8 + rnd() * 0.4) * (t > 0.72 ? 0.75 : 1), (room - 4) / (dry ? 0.5 : 0.72));
    const c = dry ? mixed(shade(BROWN, 1.1), shade(DRY, 1.02), rnd()) : mixed(shade(GREEN, 0.95), shade(OLIVE, 1.05), rnd());
    const d = dry ? mixed(shade(BROWN, 0.7), shade(DRY, 0.72), rnd()) : mixed(shade(GREEN, 0.62), shade(OLIVE, 0.7), rnd());
    leaf(g, lx, ly, side, dry ? 0.5 + rnd() * 0.5 : 0.9 + rnd() * 0.3, len, dry ? 4.4 : 6.4, dry ? 2.9 : 1.75 + rnd() * 0.7, c, d);
  }
  // A cob in its husk, on the side with room.
  for (const s of rnd() < 0.5 ? [1] : [1, -1]) {
    const [cx, cy] = at(0.4 + rnd() * 0.08);
    g.save();
    g.translate(cx + s * 4, cy);
    g.rotate(s * 0.42);
    g.fillStyle = mixed(shade(DRY, 1.1), [226 * light, 208 * light, 150 * light], rnd());
    g.beginPath(); g.ellipse(0, -12, 5.6, 16, 0, 0, 7); g.fill();
    g.fillStyle = `rgba(${Math.round(60 * light)},${Math.round(44 * light)},22,0.55)`;
    g.beginPath(); g.ellipse(-2.4, -10, 1.6, 13, 0, 0, 7); g.fill();
    g.strokeStyle = '#6a3a22'; g.lineWidth = 1.6;
    g.beginPath(); g.moveTo(0, -26); g.lineTo(2 * s, -33); g.stroke();
    g.restore();
  }
}

/** Three plants of a row, one behind the other two, `w` 1.33 m and `h` 2.75 m; `which` gives another three. */
export function paintMaize(g, w, h, rnd, which = 0) {
  const at = which ? [[0.58, 0.95, 0.6], [0.36, 0.98, 1], [0.7, 0.88, 0.94]] : [[0.45, 0.97, 0.6], [0.66, 0.93, 1], [0.3, 0.89, 0.92]];
  for (const [x, tall, light] of at) maize(g, rnd, w * x, h, h * tall, w, light);
  // Weeds and fallen leaves at the foot.
  for (let i = 0; i < 26; i++) leaf(g, 26 + rnd() * (w - 52), h + 2, rnd() < 0.5 ? 1 : -1, 1.2 + rnd() * 0.3, 14 + rnd() * 26, 1.8, 1.6, mixed(BROWN, OLIVE, rnd()), mixed(BROWN, GREEN, rnd() * 0.6));
}

/** Between the rows: what one looks into. No light falls in; the nearest stalks can just be told from the dark. */
export function paintInside(g, w, h, rnd) {
  g.fillStyle = '#0d1008';
  g.fillRect(0, h * 0.24, w, h * 0.76);
  // Its upper edge is what stands highest against the sky: heads of plants, one beside the other.
  for (let i = 0; i < 11; i++) {
    const x = ((i + rnd() * 0.5) / 11) * w;
    const top = h * (0.02 + rnd() * 0.1);
    const c = mixed([10, 12, 6], OLIVE, 0.12 + rnd() * 0.12);
    for (const ox of [-w, 0, w]) {
      g.strokeStyle = c;
      g.lineWidth = 2.4;
      for (const a of [-0.5, -0.2, 0.05, 0.3, 0.55]) { g.beginPath(); g.moveTo(x + ox, h * 0.3); g.lineTo(x + ox, top + 16); g.lineTo(x + ox + a * 16, top + Math.abs(a) * 9); g.stroke(); }
      for (let n = 0; n < 4; n++) leaf(g, x + ox, h * (0.13 + n * 0.045), n % 2 ? 1 : -1, 0.8, 22, 3.2, 2.2, c, c);
    }
  }
  for (let layer = 0; layer < 3; layer++) {
    const v = 0.14 + layer * 0.1;
    for (let i = 0; i < 9; i++) {
      const x = ((i + rnd() * 0.8) / 9) * w;
      g.strokeStyle = mixed([10, 12, 6], OLIVE, v * (0.7 + rnd() * 0.5));
      g.lineWidth = 1.4 + layer;
      for (const ox of [0, w]) { g.beginPath(); g.moveTo(x - ox, h); g.lineTo(x - ox + (rnd() - 0.5) * 5, h * 0.2); g.stroke(); }
      for (let n = 0; n < 5; n++) {
        const y = h * (0.24 + rnd() * 0.7);
        const c = mixed([10, 12, 6], rnd() < 0.5 ? DRY : GREEN, v * (0.8 + rnd() * 0.5));
        for (const ox of [-w, 0, w]) leaf(g, x + ox, y, n % 2 ? 1 : -1, 0.7, 26 + rnd() * 18, 2.6, 2.5, c, c);
      }
    }
  }
  // Darkest at the ground.
  const foot = g.createLinearGradient(0, h * 0.35, 0, h);
  foot.addColorStop(0, 'rgba(6,8,4,0)');
  foot.addColorStop(1, 'rgba(6,8,4,0.8)');
  g.fillStyle = foot;
  g.fillRect(0, h * 0.35, w, h * 0.65);
}

/** A stand of reeds: many thin stems, narrow leaves that all lean one way, plumes. */
export function paintReeds(g, w, h, rnd) {
  g.lineCap = 'round';
  for (let i = 0; i < 25; i++) {
    const deep = i / 25;                                  // the hind ones first, darker
    const light = 0.5 + deep * 0.5;
    const x = w * (0.16 + rnd() * 0.62);
    const tall = h * (0.7 + rnd() * 0.24) * (1 - (1 - deep) * 0.1);
    const lean = 6 + rnd() * 16;
    const top = [x + lean, h - tall];
    const tint = (a, b, t) => mixed(a.map((v) => v * light), b.map((v) => v * light), t);
    g.strokeStyle = tint(OLIVE, DRY, rnd());
    g.lineWidth = 2.4;
    g.beginPath(); g.moveTo(x, h); g.quadraticCurveTo(x, h - tall * 0.6, top[0], top[1]); g.stroke();
    for (let n = 0; n < 6; n++) {
      const t = 0.2 + rnd() * 0.65;
      leaf(g, x + lean * t * t, h - tall * t, rnd() < 0.72 ? 1 : -1, 1.0, 24 + rnd() * 24, 2.3, 1.5, tint(GREEN, DRY, 0.2 + rnd() * 0.7), tint(GREEN, BROWN, 0.5));
    }
    if (rnd() < 0.72) {                                   // a plume, all to the side the wind has gone
      for (let n = 0; n < 9; n++) {
        const t = n / 9;
        g.strokeStyle = tint([150, 128, 100], [206, 190, 160], rnd());
        g.lineWidth = 2;
        g.beginPath(); g.moveTo(top[0] - t * 3, top[1] + t * 20); g.quadraticCurveTo(top[0] + 6, top[1] + t * 16 - 8, top[0] + 13 + rnd() * 5, top[1] + t * 22 + 3 + rnd() * 5); g.stroke();
      }
    }
  }
}

/** A piece of a poplar's crown: branches that all go up, half of the leaves still on them. */
export function paintPoplar(g, w, h, rnd) {
  g.lineCap = 'round';
  for (let i = 0; i < 26; i++) {
    const side = i % 2 ? 1 : -1;
    const y = h * (1.02 - (i / 26) * 0.8);
    const len = h * (0.24 + rnd() * 0.22);
    const a = 0.24 + rnd() * 0.42;
    const [x1, y1] = [w / 2 + side * Math.sin(a) * len, y - Math.cos(a) * len];
    g.strokeStyle = mixed([70, 64, 52], [108, 100, 82], rnd());
    g.lineWidth = 2.6;
    g.beginPath(); g.moveTo(w / 2, y); g.quadraticCurveTo(w / 2 + side * len * 0.35, y - len * 0.3, x1, Math.max(3, y1)); g.stroke();
    for (let n = 0; n < 15; n++) {
      const t = 0.3 + rnd() * 0.75;
      const lx = w / 2 + (x1 - w / 2) * t + (rnd() - 0.5) * 14;
      const ly = y + (y1 - y) * t + (rnd() - 0.5) * 12;
      if (lx < 3 || lx > w - 3 || ly < 3) continue;
      g.fillStyle = mixed(rnd() < 0.5 ? OLIVE : GREEN, DRY, rnd());
      g.beginPath(); g.ellipse(lx, ly, 2.2 + rnd() * 1.6, 1.6 + rnd(), rnd() * 3, 0, 7); g.fill();
    }
  }
}

/** Grass along an edge: tufts, dry above and dark at the foot. It goes round from left to right. */
export function paintGrass(g, w, h, rnd) {
  for (let i = 0; i < 150; i++) {
    const x = rnd() * w;
    const c = mixed(rnd() < 0.5 ? OLIVE : BROWN, DRY, rnd() * 0.8);
    const l = h * (0.45 + rnd() * 0.75) * (0.7 + 0.3 * Math.sin(x * 0.09));
    const s = rnd() < 0.5 ? 1 : -1;
    const droop = 0.6 + rnd() * 0.8;
    for (const ox of [-w, 0, w]) leaf(g, x + ox, h + 2, s, 1.3, l, 1.9, droop, c, mixed(BROWN, GREEN, 0.5));
  }
}

/** The film of a tunnel from outside: grey, wet, stretched over its ribs, mended; drops hang on it and have run down. */
export function paintFilm(g, w, h, rnd, softBlob) {
  g.fillStyle = '#a4afab';
  g.fillRect(0, 0, w, h);
  for (let i = 0; i < 30; i++) softBlob(g, rnd() * w, rnd() * h, 10 + rnd() * 44, rnd() < 0.5 ? '196,208,203' : '88,98,95', 0.2);
  // Folds between the ribs, from one side to the other, hanging through.
  for (let i = 0; i < 26; i++) {
    const y = rnd() * h;
    const sag = 3 + rnd() * 9;
    g.strokeStyle = rnd() < 0.5 ? 'rgba(214,226,222,0.4)' : 'rgba(48,58,56,0.34)';
    g.lineWidth = 1 + rnd() * 1.6;
    g.beginPath(); g.moveTo(0, y); g.quadraticCurveTo(w / 2, y + sag, w, y + (rnd() - 0.5) * 6); g.stroke();
  }
  for (const x of [0, w]) { g.fillStyle = 'rgba(40,46,44,0.75)'; g.fillRect(x - 3, 0, 6, h); g.fillStyle = 'rgba(226,236,232,0.5)'; g.fillRect(x ? x - 6 : 3, 0, 2, h); }
  for (let i = 0; i < 520; i++) {                         // the drops, each with its light
    const x = rnd() * w;
    const y = rnd() * h;
    const r = 0.6 + rnd() * 0.8;
    g.fillStyle = 'rgba(52,62,62,0.4)'; g.fillRect(x, y, r * 1.2, r * 1.6);
    g.fillStyle = 'rgba(236,246,244,0.65)'; g.fillRect(x, y, r * 0.7, r * 0.7);
  }
  for (let i = 0; i < 22; i++) { const x = rnd() * w; const y = rnd() * h * 0.7; g.fillStyle = 'rgba(58,68,66,0.35)'; g.fillRect(x, y, 1.6, 10 + rnd() * 34); }
  g.fillStyle = 'rgba(206,214,206,0.55)';                 // two patches
  g.fillRect(w * 0.6, h * 0.3, 26, 20);
  g.fillRect(w * 0.18, h * 0.62, 34, 15);
  const foot = g.createLinearGradient(0, h * 0.55, 0, h); // splashed with mud toward the ground
  foot.addColorStop(0, 'rgba(74,58,36,0)');
  foot.addColorStop(1, 'rgba(74,58,36,0.85)');
  g.fillStyle = foot;
  g.fillRect(0, h * 0.55, w, h * 0.45);
}

/** The end wall of a tunnel: film over slats, a door of slats in the middle, hung on wire and tied shut. */
export function paintShedEnd(g, w, h, rnd, softBlob) {
  paintFilm(g, w, h, rnd, softBlob);
  g.fillStyle = 'rgba(18,24,22,0.42)';
  g.fillRect(0, 0, w, h);
  const slat = (x, y, sw, sh) => { const v = 118 + rnd() * 44; g.fillStyle = `rgb(${v | 0},${(v * 0.84) | 0},${(v * 0.6) | 0})`; g.fillRect(x, y, sw, sh); g.fillStyle = 'rgba(30,22,12,0.5)'; g.fillRect(x, y + sh - 1, sw, 1); };
  for (const x of [w * 0.12, w * 0.86]) slat(x, h * 0.2, 4, h * 0.8);
  slat(0, h * 0.42, w, 4);
  const [dx, dy, dw, dh] = [w * 0.31, h * 0.2, w * 0.38, h * 0.8];
  g.fillStyle = '#0c100e';
  g.fillRect(dx - 2, dy - 2, dw + 4, dh + 4);
  for (let i = 0; i < 6; i++) slat(dx + (i * dw) / 6 + 1, dy, dw / 6 - 2.4, dh);
  for (const y of [0.12, 0.5, 0.86]) slat(dx, dy + dh * y, dw, 5);
  g.strokeStyle = '#4a5054'; g.lineWidth = 1.6;
  g.strokeRect(dx + dw - 9, dy + dh * 0.52, 5, 9);
}

/** A farm's gate: two leaves of old red boards with a god on each to keep out what should stay outside, and red paper with good wishes beside and over them. */
export function paintGate(g, w, h, rnd, text) {
  g.fillStyle = '#8d8064';
  g.fillRect(0, 0, w, h);
  for (let i = 0; i < 40; i++) { g.fillStyle = `rgba(${rnd() < 0.5 ? '70,58,40' : '176,164,134'},0.25)`; g.fillRect(rnd() * w, rnd() * h, 6 + rnd() * 20, 4 + rnd() * 8); }
  const [x, y, gw, gh] = [w * 0.2, h * 0.17, w * 0.6, h * 0.83];
  g.fillStyle = '#1a0f0a';
  g.fillRect(x - 3, y - 3, gw + 6, gh + 3);
  for (let i = 0; i < 8; i++) { const v = 0.8 + rnd() * 0.35; g.fillStyle = `rgb(${(112 * v) | 0},${(40 * v) | 0},${(28 * v) | 0})`; g.fillRect(x + (i * gw) / 8 + 0.5, y, gw / 8 - 1, gh); }
  g.fillStyle = '#160c08';
  g.fillRect(x + gw / 2 - 1, y, 2, gh);
  // The two of them: helmet, a broad face, an embroidered coat, a staff held across.
  for (const s of [-1, 1]) {
    const cx = x + gw / 2 + s * gw * 0.25;
    const top = y + gh * 0.14;
    g.fillStyle = '#c8b27a'; g.fillRect(cx - 13, top, 26, 46);
    g.fillStyle = s < 0 ? '#a8301e' : '#2c5a6c'; g.beginPath(); g.moveTo(cx - 11, top + 44); g.lineTo(cx - 8, top + 17); g.lineTo(cx + 8, top + 17); g.lineTo(cx + 11, top + 44); g.fill();
    g.fillStyle = s < 0 ? '#d8b088' : '#8a5a3c'; g.beginPath(); g.ellipse(cx, top + 13, 5.5, 6, 0, 0, 7); g.fill();
    g.fillStyle = '#17120e'; g.beginPath(); g.ellipse(cx, top + 18, 4.4, 4.6, 0, 0, 3.2); g.fill();
    g.fillStyle = '#d8a030'; g.fillRect(cx - 7, top + 4, 14, 4); g.fillRect(cx - 1.5, top + 1, 3, 5); g.fillRect(cx - 9, top + 27, 18, 3);
    g.strokeStyle = '#3a2a18'; g.lineWidth = 2; g.beginPath(); g.moveTo(cx - s * 10, top + 8); g.lineTo(cx + s * 9, top + 42); g.stroke();
    g.fillStyle = 'rgba(80,60,34,0.4)'; g.fillRect(cx - 13, top + 22, 26, 1);
    g.fillStyle = '#b9a35a'; g.beginPath(); g.arc(x + gw / 2 + s * 5, y + gh * 0.62, 2.6, 0, 7); g.fill();
  }
  const paper = '#a82a1c';
  for (const [px, say] of [[w * 0.045, '春满'], [w * 0.845, '花开']]) {
    g.fillStyle = paper; g.fillRect(px, y + 4, 14, gh * 0.72);
    [...say, ...(px < w / 2 ? '人间' : '富贵')].forEach((ch, i) => text(ch, px + 7, y + 15 + i * 18, 13, '#1c0f0a'));
  }
  g.fillStyle = paper; g.fillRect(w * 0.24, 3, w * 0.52, 15);
  [...'五谷丰登'].forEach((ch, i) => text(ch, w * (0.31 + i * 0.127), 11, 13, '#1c0f0a'));
  for (let i = 0; i < 60; i++) { g.fillStyle = `rgba(150,138,110,${0.2 + rnd() * 0.4})`; g.fillRect(rnd() * w, h * (1 - rnd() ** 2 * 0.6), 1 + rnd() * 4, 1 + rnd() * 2); }
}

/** Bare earth, `s` by `s` and the same on all four sides: clods, small stones, straw, the lines of a wheel. */
export function paintEarth(g, s, rnd, softBlob) {
  g.fillStyle = '#8f8570';
  g.fillRect(0, 0, s, s);
  const wrap = (x, y, r, fn) => { for (const ox of [-s, 0, s]) for (const oy of [-s, 0, s]) if (x + ox + r > 0 && x + ox - r < s && y + oy + r > 0 && y + oy - r < s) fn(x + ox, y + oy); };
  for (let i = 0; i < 44; i++) { const x = rnd() * s; const y = rnd() * s; const r = s * (0.06 + rnd() * 0.16); const rgb = rnd() < 0.55 ? '78,68,50' : '176,164,138'; wrap(x, y, r, (px, py) => softBlob(g, px, py, r, rgb, 0.3)); }
  for (let i = 0; i < 2100; i++) {                         // clods: light above, dark under them
    const x = rnd() * s;
    const y = rnd() * s;
    const r = 0.6 + rnd() ** 4 * 3.4;
    const v = 118 + rnd() * 70;
    wrap(x, y, r + 2, (px, py) => {
      g.fillStyle = 'rgba(46,38,26,0.55)'; g.beginPath(); g.ellipse(px + 0.8, py + 1, r, r * 0.8, 0, 0, 7); g.fill();
      g.fillStyle = `rgba(${v | 0},${(v * 0.92) | 0},${(v * 0.76) | 0},0.8)`; g.beginPath(); g.ellipse(px, py, r * 0.9, r * 0.66, 0, 0, 7); g.fill();
    });
  }
  for (let i = 0; i < 170; i++) {
    const x = rnd() * s;
    const y = rnd() * s;
    const a = rnd() * 3.14;
    const l = 3 + rnd() * 8;
    g.strokeStyle = rnd() < 0.6 ? 'rgba(196,176,122,0.75)' : 'rgba(96,84,50,0.75)';
    g.lineWidth = 1.1;
    wrap(x, y, l, (px, py) => { g.beginPath(); g.moveTo(px, py); g.lineTo(px + Math.cos(a) * l, py + Math.sin(a) * l); g.stroke(); });
  }
}

/** A willow's hanging twigs, long and thin, half their leaves gone. */
export function paintWillow(g, w, h, rnd) {
  g.lineCap = 'round';
  for (let i = 0; i < 34; i++) {
    const x = w * (0.04 + rnd() * 0.92);
    // Round at its top: what hangs at the sides begins lower down.
    const out = Math.abs(x / w - 0.5) * 2;
    const top = h * (0.02 + 0.34 * out * out + rnd() * 0.1);
    const len = h * (0.98 - rnd() * 0.34) - top * 0.6;
    const sway = (rnd() - 0.4) * 14;
    const light = 0.6 + (i / 34) * 0.4;
    g.strokeStyle = mixed([60 * light, 54 * light, 34 * light], [120 * light, 112 * light, 70 * light], rnd());
    g.lineWidth = 1.7;
    g.beginPath(); g.moveTo(x - (x - w / 2) * 0.2, top - 5); g.quadraticCurveTo(x + sway * 0.2, (top + len) * 0.5, x + sway, len); g.stroke();
    for (let y = top; y < len; y += 4.6) {
      if (rnd() < 0.25) continue;
      const lx = x + sway * ((y - top) / (len - top)) ** 2;
      g.fillStyle = mixed(OLIVE.map((v) => v * light), DRY.map((v) => v * light), rnd());
      g.save(); g.translate(lx, y); g.rotate((rnd() < 0.5 ? 1 : -1) * 0.5); g.beginPath(); g.ellipse(0, 3, 1.4, 4.4, 0, 0, 7); g.fill(); g.restore();
    }
  }
}

/** A gate of steel bars, on nothing. */
export function paintBars(g, w, h) {
  g.fillStyle = '#6b7478';
  for (let i = 0; i <= 16; i++) g.fillRect(Math.min(w - 3, (i * w) / 16), 0, i % 16 ? 2.6 : 5, h);
  for (const y of [0, h * 0.48, h - 5]) g.fillRect(0, y, w, 4.5);
  g.fillStyle = 'rgba(122,70,38,0.8)';
  for (let i = 0; i < 26; i++) g.fillRect(((i * 7) % 16) * (w / 16), (i * 23) % h, 2.6, 5);
}

/** A kilometre stone's face: the road's name, a line, the number. */
export function paintStone(g, w, h, rnd, text) {
  g.fillStyle = '#c9c8bf'; g.fillRect(0, 0, w, h);
  g.fillStyle = '#a63022'; g.fillRect(0, 0, w, h * 0.3);
  text('县道', w / 2, h * 0.16, 17, '#e4dfd0');
  text('13', w / 2, h * 0.65, 34, '#1c1c1a');
  for (let i = 0; i < 40; i++) { g.fillStyle = `rgba(${rnd() < 0.6 ? '86,78,58' : '150,146,132'},0.5)`; g.fillRect(rnd() * w, h * (1 - rnd() ** 2), 1 + rnd() * 4, 1 + rnd() * 3); }
}
