// The four pictures of 《赶夜路的人》 that come and go between the walkers and the wolves: two of them on the
// road, the other two on the last reel (src/campaign/filmscenes.js draws which). What is painted here lies on the
// film's one strip (src/campaign/filmpaint.js, whose tools it is handed) and is moved by the cloth's material
// (src/campaign/cloth.js).
//
// They are the same five who walk in the first picture, and each time one of them looks after the others:
//
//   ferry    a flat boat on a dark river, a lantern at its bow; the ferryman leans on his pole
//   rain     rain, and all five under one big umbrella of oiled paper, in capes of straw
//   rest     a kiln by the road with its fire in its mouth; who warms their hands, who drinks, who sleeps
//   bridge   a narrow footbridge; the child rides over it on somebody's shoulders, and the moon lies in the water
//
// Each is one big shape that is known from sixty metres off, where the whole sheet is as wide as a thumb:
// a boat with its light, a round roof over legs, a bright mouth in a dark dome, an arch over a white moon.
// Nobody has a face. Empty is grey (128) on the sheets of people, darker is a figure, lighter a light.

const TAU = Math.PI * 2;

/** The strip's cells for these: [cell, colour], as in STRIP. */
export const SCENE_STRIP = {
  river: [8, 0],
  boat: [8, 1],
  downpour: [8, 2],
  brolly: [[9, 0], [9, 1], [9, 2]],       // three frames: half a round of their steps, and the other half looks the same
  kiln: [10, 0],
  sitters: [[10, 1], [10, 2]],            // the same people a moment later
  gorge: [11, 0],
  over: [[11, 1], [11, 2], [7, 1]],       // three frames again
  weather: [7, 2],                        // rain and smoke, half the width each; each goes round
};

/** The boat's water line, and where the ferryman stands and holds his pole; of the strip's points. */
export const BOAT = { water: 166, stern: 176, deck: 148, hand: [170, 82] };
/** The footbridge: from where to where, how high its ends lie and how far its middle is over them. */
export const BRIDGE = { from: 44, to: 468, y: 164, rise: 34, foot: 236 };
/** The kiln's mouth: its middle, its foot, half its width, its height; and how high its chimney ends. */
export const MOUTH = { x: 292, y: 212, half: 50, h: 90, chimney: 58 };
/** The umbrella: its middle and how low its rim hangs. It keeps the rain off whoever is under it. */
export const BROLLY = { x: 262, rim: 98, half: 150 };

/** How high the footbridge is at x, in the strip's points from the top. */
export const deckAt = (x) => { const u = (x - BRIDGE.from) / (BRIDGE.to - BRIDGE.from); return BRIDGE.y - BRIDGE.rise * 4 * u * (1 - u); };

/** @param {object} tools  {g, W, H, picture, glow, upDown, walker, hat, dice} of src/campaign/filmpaint.js */
export function paintScenes({ g, W, H, picture, glow, upDown, walker, hat, dice }) {
  const line = (wide, ...points) => { g.lineWidth = wide; g.beginPath(); points.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke(); };
  const shape = (...points) => { g.beginPath(); points.forEach((p, i) => (i === 0 ? g.moveTo(...p) : p.length === 4 ? g.quadraticCurveTo(...p) : g.lineTo(...p))); g.closePath(); g.fill(); };
  const round = (x, y, rx, ry = rx, a = 0) => { g.beginPath(); g.ellipse(x, y, rx, ry, a, 0, TAU); g.fill(); };
  const box = (x, y, w, h) => { g.moveTo(x, y); g.lineTo(x + w, y); g.lineTo(x + w, y + h); g.lineTo(x, y + h); g.closePath(); };
  const inked = (ink, v) => { g.fillStyle = g.strokeStyle = ink(v); g.lineCap = g.lineJoin = 'round'; };
  /** An empty sheet of people, and the ink they are drawn with. */
  const people = (ink) => { g.fillStyle = ink(128); g.fillRect(0, 0, W, H); inked(ink, 0); };
  /** A paper lantern that hangs at (x, y), its light first. */
  function lantern(ink, light, x, y, r, shines = 7) {
    g.globalCompositeOperation = 'lighter';
    glow((a) => light(110, a), x, y + r * 1.3, r * shines);
    g.fillStyle = light(127, 1);
    round(x, y + r * 1.3, r, r * 1.2);
    g.globalCompositeOperation = 'multiply';
    inked(ink, 20);
    line(r * 0.24, [x, y - r * 0.4], [x, y]);
    line(r * 0.3, [x - r * 0.5, y + r * 0.1], [x + r * 0.5, y + r * 0.1]);
    line(r * 0.3, [x - r * 0.5, y + r * 2.5], [x + r * 0.5, y + r * 2.5]);
  }
  /**
   * Somebody who sits on the ground at (x, y), `h` high, looking to the right (`to` 1) or to the left (-1).
   * hands: where both hands are, in parts of h from the shoulder; nods: how far the head hangs; bare: the hat is off.
   */
  function sits(x, y, h, { to = 1, lean = 0.12, hands = [0.4, 0.2], nods = 0, bare = false, knees = 0.34 } = {}) {
    const at = (u, v) => [x + to * u * h, y - v * h];
    const [nx, ny] = [lean, 0.68];
    g.lineWidth = h * 0.16;
    g.beginPath(); g.moveTo(...at(0, 0.1)); g.lineTo(...at(0.36, knees)); g.lineTo(...at(0.5, 0.05)); g.lineTo(...at(0.6, 0.04)); g.stroke();
    shape(at(-0.22, 0), at(-0.17, 0.4), [...at(-0.12, 0.66), ...at(nx, ny)], at(nx + 0.1, ny - 0.04), at(0.16, 0.3), at(0.24, 0));
    line(h * 0.09, at(nx, ny - 0.1), at(nx + hands[0] * 0.5, ny - 0.1 - Math.max(0.1, 0.1 - hands[1] * 0.5)), at(nx + hands[0], ny - 0.1 + hands[1]));
    const head = at(nx + 0.07 + nods * 0.16, ny + 0.13 - nods * 0.1);
    round(head[0], head[1], h * 0.085, h * 0.1);
    if (!bare) hat(g, head[0] + to * h * 0.01, head[1] - h * 0.05, h * 1.5, to * (0.1 + nods * 0.7));
  }

  // ---- the ferry: sky, the far bank, the river with the night on it ----
  picture(SCENE_STRIP.river, (ink, soft, light) => {
    upDown([[0, ink(96)], [0.28, ink(140)], [0.5, ink(214)], [0.505, ink(186)], [0.66, ink(152)], [1, ink(98)]]);
    const r = dice(83);
    for (let i = 0; i < 7; i++) { g.fillStyle = soft(110, 0.12 + r() * 0.1); round(r() * W, 20 + r() * 50, 80 + r() * 120, 3 + r() * 6, -0.02); }
    // The far bank: low hills, willows that hang into the water, a hut with a light in it.
    inked(ink, 150);
    g.beginPath(); g.moveTo(0, 130);
    for (let x = 0; x <= W; x += 8) g.lineTo(x, 106 + 9 * Math.sin(x * 0.021 + 1) + 5 * Math.sin(x * 0.049));
    g.lineTo(W, 130); g.fill();
    inked(ink, 92);
    g.fillRect(0, 122, W, 7);
    for (const [x, s] of [[34, 1.1], [66, 0.8], [452, 1.2], [486, 0.9]]) {
      g.beginPath();
      g.ellipse(x, 108 - 6 * s, 17 * s, 15 * s, 0, 0, TAU);
      g.ellipse(x + 10 * s, 112, 13 * s, 12 * s, 0, 0, TAU);
      box(x - 2, 112, 4, 12);
      g.fill();
    }
    // What the wind draws on the water: long near, short far; it goes round.
    for (let i = 0; i < 90; i++) {
      const near = r() ** 1.6;
      const y = 132 + near * 122;
      const x = r() * W;
      const len = 12 + near * 60;
      const up = r() < 0.55;
      if (up) { g.globalCompositeOperation = 'lighter'; g.fillStyle = light(60, 0.28 + 0.2 * r()); } else { g.globalCompositeOperation = 'multiply'; g.fillStyle = soft(90, 0.24); }
      for (const off of [-W, 0, W]) round(x + off, y, len, 0.8 + near * 1.8);
    }
    g.globalCompositeOperation = 'multiply';
  });

  // ---- the boat and who is in it ----
  picture(SCENE_STRIP.boat, (ink, soft, light) => {
    people(ink);
    const floor = BOAT.deck;
    shape([72, floor - 32], [112, floor, 190, floor + 2], [330, floor + 2], [396, floor, 446, floor - 40], [452, floor - 34], [424, floor + 14, 372, BOAT.water], [150, BOAT.water], [92, floor + 14, 66, floor - 26]);
    // The ferryman, in the stern: his legs apart, both hands on the pole (the pole itself is the material's).
    const [hx, hy] = BOAT.hand;
    const x = 138;
    const h = 112;
    const hip = [x + 4, floor - h * 0.44];
    for (const foot of [x - 16, x + 24]) line(h * 0.095, hip, [(hip[0] + foot) / 2 + 3, floor - h * 0.2], [foot, floor - 2]);
    const neck = [x + 12, floor - h * 0.8];
    shape([neck[0] - 12, neck[1] + 5], [neck[0], neck[1] - 3, neck[0] + 12, neck[1] + 6], [hip[0] + 15, hip[1] + 12], [hip[0] - 15, hip[1] + 13]);
    line(h * 0.062, [neck[0] + 2, neck[1] + 9], [neck[0] + 20, neck[1] + 22], [hx + 2, hy - 8]);
    line(h * 0.062, [neck[0] - 4, neck[1] + 10], [neck[0] + 6, neck[1] + 34], [hx - 3, hy + 12]);
    round(neck[0] + 4, neck[1] - 9, h * 0.06, h * 0.074);
    hat(g, neck[0] + 4, neck[1] - 13, h, 0.12);
    // The five on the boards, close together; the child stands at the bow and looks ahead.
    sits(214, floor + 3, 70, { lean: 0.04, hands: [0.3, -0.18] });
    sits(262, floor + 3, 66, { lean: 0.16, hands: [0.34, -0.22], nods: 0.2 });
    sits(312, floor + 3, 72, { lean: 0.0, hands: [0.3, -0.1] });
    walker(g, ink(0), 366, floor + 1, 62, { step: 0.12, what: null, stride: 0.12, lean: 0.1, coat: 0.3 });
    // (Baskets between them.)
    shape([330, floor - 18], [352, floor - 18], [349, floor + 4], [333, floor + 4]);
    line(3.4, [398, floor - 2], [420, floor - 96], [434, floor - 100]);
    lantern(ink, light, 434, floor - 94, 11, 6.5);
  });

  // ---- rain: a low sky, bare trees bent by the wind, a road that shines ----
  picture(SCENE_STRIP.downpour, (ink, soft, light) => {
    upDown([[0, ink(92)], [0.35, ink(128)], [0.74, ink(182)], [0.8, ink(140)], [1, ink(104)]]);
    const r = dice(97);
    for (let i = 0; i < 16; i++) { g.fillStyle = soft(96, 0.16 + r() * 0.14); round(r() * W, r() * 62, 60 + r() * 80, 9 + r() * 12, -0.04); }
    inked(ink, 150);
    g.beginPath(); g.moveTo(0, 206);
    for (let x = 0; x <= W; x += 8) g.lineTo(x, 176 + 10 * Math.sin(x * 0.014 + 2) + 4 * Math.sin(x * 0.041));
    g.lineTo(W, 206); g.fill();
    inked(ink, 70);
    const bent = (x, y, a, len, wide) => {
      const ex = x + Math.sin(a) * len;
      const ey = y - Math.cos(a) * len;
      line(wide, [x, y], [ex, ey]);
      if (wide < 1.3) return;
      for (const [turn, k] of [[-0.62, 0.66], [0.12, 0.7], [-0.2, 0.6]]) bent(ex, ey, a * 1.12 + turn, len * k, wide * 0.58);
    };
    bent(42, 206, -0.16, 34, 5);
    bent(478, 206, -0.2, 28, 4.4);
    // The road: wet, with long puddles that hold the sky.
    g.fillStyle = soft(70, 0.5);
    g.fillRect(0, 204, W, 4);
    g.globalCompositeOperation = 'lighter';
    for (const [x, y, rx] of [[96, 236, 70], [250, 246, 120], [430, 232, 64]]) { g.fillStyle = light(70, 0.85); round(x, y, rx, 5); }
    g.globalCompositeOperation = 'multiply';
  });
  /** A cape of straw on somebody who walks there: wide at its hem, in tufts. */
  const cape = (x, y, h, wide) => {
    const top = y - h * 0.83;
    const hem = y - h * 0.3;
    const edge = [[x + wide * 0.34, top + h * 0.03], [x + wide, hem]];
    for (let i = 1; i <= 8; i++) edge.push([x + wide * (1 - i / 4), hem + (i % 2 ? -0.05 : 0.02) * h]);
    shape(...edge, [x - wide * 0.34, top + h * 0.03]);
  };
  SCENE_STRIP.brolly.forEach((at, frame) => picture(at, (ink, soft, light) => {
    people(ink);
    const step = frame / 6;
    const { x: bx, rim, half } = BROLLY;
    const base = 232;
    // The light under the roof comes first, and the lantern in it: what stands round it is dark before it.
    lantern(ink, light, 387, 142, 12, 8);
    inked(ink, 0);
    const five = [[160, 106, 0.08, 1], [214, 102, 0.4, 1], [276, 116, 0.2, 1], [312, 66, 0.3, 2], [344, 104, 0.5, 1]];
    for (const [x, h, own, times] of five) {
      const bob = Math.abs(Math.cos(TAU * (step * times + own))) * 1.5;
      walker(g, ink(0), x, base, h, { step: (step * times + own) % 1, what: null, stride: 0.3, lean: 0.12, coat: 0.3 });
      cape(x + h * 0.04, base - bob, h, h * 0.27);
    }
    line(6, [350, 146], [364, 156], [380, 143]);
    // The umbrella: its roof with the ribs' ends in the rim, leant into the wind, and the staff that the tall one holds.
    g.save();
    g.translate(bx, rim);
    g.rotate(0.07);
    line(5, [14, -60], [14, 78]);
    line(7, [-2, 52], [8, 62], [14, 52]);
    const edge = [[-half, 6], [-half * 0.86, -62, 0, -78], [half * 0.86, -62, half, 6]];
    for (let i = 1; i <= 7; i++) { const to = half - (i * 2 * half) / 7; edge.push([to + half / 7, -11, to, 6]); }
    shape(...edge);
    line(7, [0, -76], [0, -88]);
    g.strokeStyle = light(60, 1);
    g.globalCompositeOperation = 'lighter';
    for (const k of [-0.72, -0.43, -0.14, 0.14, 0.43, 0.72]) { g.lineWidth = 2; g.beginPath(); g.moveTo(0, -74); g.quadraticCurveTo(half * k * 0.8, -60, half * k, -4); g.stroke(); }
    g.globalCompositeOperation = 'multiply';
    g.restore();
  }));

  // ---- the kiln: a dome of earth as high as three people, its mouth full of fire ----
  picture(SCENE_STRIP.kiln, (ink, soft, light) => {
    upDown([[0, ink(96)], [0.5, ink(140)], [0.8, ink(178)], [0.815, ink(118)], [1, ink(84)]]);
    inked(ink, 128);
    g.beginPath(); g.moveTo(0, 212);
    for (let x = 0; x <= W; x += 8) g.lineTo(x, 176 + 12 * Math.sin(x * 0.018) + 5 * Math.sin(x * 0.05 + 1));
    g.lineTo(W, 212); g.fill();
    g.globalCompositeOperation = 'lighter';
    for (const [x, y] of [[40, 26], [92, 60], [140, 20], [196, 44], [444, 28], [488, 66], [472, 104], [64, 108]]) { g.fillStyle = light(120, 1); round(x, y, 1.7); }
    g.globalCompositeOperation = 'multiply';
    // The dome, its chimney, and its courses of brick.
    inked(ink, 20);
    const { x, y, half, h, chimney } = MOUTH;
    shape([x - 148, y + 2], [x - 146, 98, x - 20, 82], [x - 16, chimney], [x + 22, chimney], [x + 26, 82], [x + 150, 98, x + 152, y + 2]);
    g.fillRect(x - 22, chimney - 3, 50, 7);
    g.globalCompositeOperation = 'lighter';
    g.strokeStyle = light(34, 1);
    g.lineWidth = 2;
    for (const k of [0.56, 0.72, 0.88]) { g.beginPath(); g.ellipse(x + 2, y, 147 * k, 130 * k, 0, Math.PI * 1.06, Math.PI * 1.94); g.stroke(); }
    // The light of its mouth, on the wall round it and on the ground before it.
    glow((a) => light(150, a), x, y - h * 0.4, 150);
    g.fillStyle = light(120, 0.55);
    round(x, y + 16, 170, 17);
    g.fillStyle = light(120, 0.6);
    round(x, y + 12, 104, 10);
    g.fillStyle = light(255, 1);
    shape([x - half, y + 2], [x - half, y - h * 0.5], [x - half * 0.9, y - h, x, y - h], [x + half * 0.9, y - h, x + half, y - h * 0.5], [x + half, y + 2]);
    g.globalCompositeOperation = 'multiply';
    // A stack of wood beside it.
    inked(ink, 12);
    for (let i = 0; i < 12; i++) round(458 + (i % 4) * 14 + (Math.floor(i / 4) % 2) * 6, 206 - Math.floor(i / 4) * 12, 7);
  });
  SCENE_STRIP.sitters.forEach((at, later) => picture(at, (ink) => {
    people(ink);
    const ground = 226;
    // One holds both hands out to it; one sits across from them with a bowl; one sleeps, and the child leans on them.
    sits(206, ground, 92, { lean: 0.16, hands: later ? [0.44, 0.02] : [0.46, 0.14] });
    sits(384, ground, 90, { to: -1, lean: 0.06, hands: later ? [0.2, 0.2] : [0.34, -0.14], nods: later ? -0.25 : 0 });
    const [bx, by] = later ? [384 - 0.28 * 90, ground - 0.79 * 90] : [384 - 0.42 * 90, ground - 0.47 * 90];
    shape([bx - 9, by - 5], [bx + 9, by - 5], [bx + 5, by + 5], [bx - 5, by + 5]);
    sits(104, ground, 88, { lean: 0.1, hands: [0.3, -0.12], nods: later ? 0.5 : 0.36, knees: 0.26 });
    sits(138, ground, 56, { to: -1, lean: 0.14, hands: [0.2, -0.2], nods: 0.2, knees: 0.3 });             // the child, who leans on them
    // The one with the carrying pole stands behind and looks along the road.
    walker(g, ink(0), 44, ground, 112, { step: 0.08, what: null, stride: 0.14, lean: -0.02 });
    line(5, [60, ground], [74, 70]);
    line(7, [46, ground - 84], [62, ground - 66], [68, ground - 84]);
    for (const x of [432, 466]) { shape([x - 15, ground - 20], [x + 15, ground - 20], [x + 11, ground], [x - 11, ground]); round(x, ground - 20, 13, 6); }
  }));

  // ---- the footbridge: two banks, mist between them, the moon over it and in the water ----
  picture(SCENE_STRIP.gorge, (ink, soft, light) => {
    upDown([[0, ink(84)], [0.4, ink(128)], [0.82, ink(196)], [0.83, ink(136)], [1, ink(84)]]);
    const moon = 365;
    g.globalCompositeOperation = 'lighter';
    glow((a) => light(110, a), moon, 36, 90);
    g.fillStyle = light(255, 1);
    round(moon, 36, 17);
    g.globalCompositeOperation = 'multiply';
    inked(ink, 176);
    g.beginPath(); g.moveTo(0, 211);
    for (let x = 0; x <= W; x += 8) g.lineTo(x, 166 + 15 * Math.sin(x * 0.017 + 4) + 6 * Math.sin(x * 0.043));
    g.lineTo(W, 211); g.fill();
    // The moon in the water: whole, and broken under it.
    g.globalCompositeOperation = 'lighter';
    glow((a) => light(120, a), moon, 228, 84);
    g.fillStyle = light(255, 1);
    round(moon, 227, 37, 11);
    const r = dice(101);
    for (let i = 0; i < 5; i++) { g.fillStyle = light(255, 0.85 - i * 0.1); round(moon + (r() - 0.5) * 16, 241 + i * 3.4, 32 - i * 3 - r() * 8, 1.5); }
    for (let i = 0; i < 26; i++) { g.fillStyle = light(60, 0.4); round(r() * W, 216 + r() * 38, 10 + r() * 24, 1.1); }
    g.globalCompositeOperation = 'multiply';
    // The banks, black, with grass on them and a willow.
    inked(ink, 10);
    const bank = BRIDGE.y - 2;
    shape([0, bank - 5], [BRIDGE.from + 8, bank], [64, bank + 18, 62, 218], [80, 232, 60, 256], [0, 256]);
    shape([W, bank - 5], [BRIDGE.to - 8, bank], [450, bank + 20, 454, 216], [434, 232, 452, 256], [W, 256]);
    for (let i = 0; i < 26; i++) { const x = i < 13 ? r() * 46 : W - r() * 40; line(1.6, [x, bank], [x + (r() - 0.5) * 9, bank - 12 - r() * 8]); }
    line(7, [496, bank], [492, bank - 50], [482, bank - 80]);
    for (let i = 0; i < 16; i++) { const a = i / 15; const x = 448 + a * 76; const top = bank - 78 - 22 * Math.sin(Math.PI * a); g.lineWidth = 4; g.beginPath(); g.moveTo(484, bank - 70); g.quadraticCurveTo(x, top - 14, x, top + 34 + 14 * r()); g.stroke(); }
    // The bridge: planks over legs of poles, and one rope to hold on to.
    const legs = [122, 208, 300, 430 - 24];
    g.lineWidth = 8;
    g.beginPath(); for (let x = BRIDGE.from - 8; x <= BRIDGE.to + 8; x += 8) g.lineTo(x, deckAt(x) + 4); g.stroke();
    for (const x of legs) { const top = deckAt(x) + 4; line(5, [x, top], [x - 4, 236]); line(5, [x + 7, top], [x + 11, 236]); line(3, [x - 3, 208], [x + 9, 208]); }
    const posts = [BRIDGE.from, ...legs, BRIDGE.to];
    for (const x of posts) line(3, [x, deckAt(x)], [x, deckAt(x) - 27]);
    g.lineWidth = 2;
    g.beginPath(); for (const x of posts) g.lineTo(x, deckAt(x) - 26); g.stroke();
  });
  SCENE_STRIP.over.forEach((at, frame) => picture(at, (ink, soft, light) => {
    people(ink);
    const step = frame / 6;
    const y = BRIDGE.foot;
    const walk = (x, h, own, rest = {}) => walker(g, ink(0), x, y, h, { step: (step + own) % 1, what: null, stride: 0.34, lean: 0.06, ...rest });
    walk(172, 78, 0.3, { lean: 0.1, coat: 0.28 });
    line(4.8, [178, y - 60], [193, y - 50], [211, y - 57]);              // her hand at the back of whoever goes before her
    // Whoever goes before her has the child on their shoulders, and the child has the hat; it points at the moon.
    walk(242, 88, 0.05, { lean: 0.02, broad: 1.15, bare: true });
    const sy = y - 88 * 0.83 - 0.018 * 88 * Math.abs(Math.cos(TAU * (step + 0.05)));
    round(251, sy - 8, 7, 9);                                                         // the head under the child's arms, before its chest
    shape([223, sy - 30], [231, sy - 35, 239, sy - 30], [245, sy + 2], [224, sy + 4]);
    round(232, sy - 40, 7.5, 9);
    hat(g, 232, sy - 45, 78, 0.06);
    line(7, [235, sy - 1], [248, sy + 4], [251, sy + 24]);
    line(5, [236, sy - 26], [254, sy - 33], [271, sy - 43]);
    walk(314, 80, 0.55, { lean: 0.12 });
    line(4.8, [320, y - 62], [331, y - 54], [340, y - 63]);
    line(2.4, [335, y - 58], [359, y - 75]);
    lantern(ink, light, 359, y - 71, 8, 6);
  }));

  // ---- rain and smoke: each goes round from its upper edge to its lower one ----
  picture(SCENE_STRIP.weather, (ink, soft, light) => {
    g.fillStyle = ink(128);
    g.fillRect(0, 0, W, H);
    const r = dice(109);
    g.lineCap = 'round';
    const tile = (x0, x1, fn) => { g.save(); g.beginPath(); box(x0, 0, x1 - x0, H); g.clip(); fn(x0, x1 - x0); g.restore(); };
    g.globalCompositeOperation = 'lighter';
    tile(0, W / 2, (x0, wide) => {
      for (let i = 0; i < 74; i++) {
        const x = x0 + r() * wide;
        const y = r() * H;
        const len = 20 + r() * 26;
        g.strokeStyle = light(127, 0.35 + r() * 0.6);
        g.lineWidth = 1.1 + r() * 1.1;
        for (const u of [-wide, 0, wide]) for (const v of [-H, 0]) line(g.lineWidth, [x + u, y + v], [x + u - len * 0.3, y + v + len]);
      }
    });
    tile(W / 2, W, (x0, wide) => {
      for (let i = 0; i < 26; i++) {
        const x = x0 + wide * (0.3 + 0.4 * r());
        const y = r() * H;
        const s = 26 + r() * 46;
        for (const v of [-H, 0, H]) glow((a) => light(90, a), x, y + v, s);
      }
    });
    g.globalCompositeOperation = 'multiply';
  });
}
