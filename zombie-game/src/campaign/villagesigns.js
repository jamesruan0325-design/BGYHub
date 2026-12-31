// The village's own sheet of signs: what the town's atlas (src/campaign/signs.js) is to Red Star Town,
// this is to Willow Bend. A chapter's world has one such sheet and one material for it, so a chapter
// in the village paints this one instead and carries nothing of the shops of Old Street with it.
//
// On it is what is written on the walls, in Chinese on both pages of the game (it is this village, and
// what must be understood is said by the game itself), and the surfaces that are cheaper painted than
// built: the cement of the threshing ground, maize cobs in a pile, straw, brick, a tiled roof, strings
// of maize and chilli, a film reel. A few of the town's regions a village has as well (a shutter, a
// window, a wooden door) are painted by the town's own painter in the town's own places, so that the
// builders which name them (src/campaign/dress.js) find them.
//
// Free for what else the chapter needs: FREE below. No real place, brand or person is meant.
import { mulberry32 } from '../mathutil.js';
import { ATLAS_SIZE, CJK_FONT, makeCanvas, softBlob } from '../world.js';
import { TOWN_SIGN, townSigns } from './signs.js';
import {
  paintBars, paintFilm, paintGate, paintGrass, paintInside, paintMaize, paintPoplar, paintReeds, paintShedEnd, paintStone, paintWillow,
} from './fieldpaint.js';

const SERIF = '"Noto Serif CJK SC","Source Han Serif SC","Songti SC","SimSun",serif';

/** What it takes over from the town's painter, in the same places. */
const FROM_TOWN = ['shutter', 'shutterOld', 'windowDark', 'windowLit', 'windowCurtain', 'door'];

/** Rectangles [x, y, w, h] of every region, in points of an atlas of ATLAS_SIZE. */
export const VILLAGE_SIGN = {
  floor: [16, 16, 384, 384],            // 4 x 4 m of cement, painted 16 points beyond its edges so that no seam shows from afar
  burn: [416, 0, 608, 64],              // 禁止焚烧秸秆
  store: [416, 64, 384, 96],            // 柳湾仓库
  village: [800, 64, 224, 72],          // 柳湾村
  station: [416, 160, 256, 64],         // 农机站
  pond: [672, 160, 128, 96],            // 鱼塘水深
  poster: [864, 136, 160, 216],         // 今晚放映
  cobs: [416, 256, 256, 128],           // 2.4 m of a crib of maize cobs, 1.2 m high; it goes round from left to right
  grain: [736, 256, 128, 96],           // 粮, in a circle, over the storehouse's door
  straw: [512, 416, 128, 128],
  brick: [640, 416, 128, 128],          // grey brick with what is left of its whitewash
  tiles: [768, 416, 128, 128],          // a roof of half-round tiles
  strings: [896, 416, 128, 128],        // cobs and chilli hung up in strings, on nothing
  reel: [512, 544, 128, 128],           // a film reel, its holes cut out
  mat: [640, 544, 128, 128],            // a woven mat
  vents: [768, 544, 64, 64],            // the slits of a lamp house, light behind them
  lid: [832, 544, 64, 64],              // the lid of a film tin
  dial: [768, 608, 64, 64],             // an amplifier's front: a dial, knobs
  // Beside the road (src/campaign/fieldpaint.js). The plants are on nothing, 1.33 m wide and 2.75 m high.
  maize: [0, 416, 171, 352],
  maize2: [171, 416, 171, 352],
  reeds: [342, 416, 170, 352],
  inside: [896, 544, 128, 224],         // between the rows, where no light comes
  film: [640, 896, 256, 128],           // the plastic of a tunnel, two ribs' width of it, from the crown to the ground
  shedEnd: [896, 896, 128, 128],        // a tunnel's end wall and its door
  poplar: [512, 896, 128, 128],         // a piece of a poplar's crown, on nothing
  gate: [384, 896, 128, 128],           // a farm's gate with its door gods, 2.5 m of a wall
  grass: [0, 896, 256, 64],             // on nothing; it goes round from left to right
  willow: [800, 768, 128, 128],         // the hanging twigs of a willow, on nothing
  bars: [544, 832, 128, 64],            // a gate of steel bars, on nothing
  stone: [256, 896, 64, 64],            // a kilometre stone's face
  mend: [0, 960, 384, 64],              // 先修机器 后吃饭
  seed: [544, 768, 256, 64],            // 留够种子 再过冬
  ...Object.fromEntries(FROM_TOWN.map((name) => [name, TOWN_SIGN[name]])),
};
/** What nothing is painted on yet. */
export const FREE = [[672, 832, 128, 64], [928, 768, 96, 128], [320, 896, 64, 64]];

/** Every sign with words on it: what it says. */
export const VILLAGE_WORDS = {
  burn: '禁止焚烧秸秆', store: '柳湾仓库', village: '柳湾村', station: '农机站', pond: '鱼塘水深',
  poster: '今晚放映 《赶夜路的人》 晒谷场 七点半 自带板凳', grain: '粮', mend: '先修机器 后吃饭', seed: '留够种子 再过冬', stone: '县道 13',
};

/**
 * The sheet. The same calls as townSigns() gives: canvas, lang, left, paint(names), next(count).
 * @param {HTMLCanvasElement|null} [canvas]  one to paint over
 */
export function villageSigns(canvas = null) {
  const c = canvas || makeCanvas(ATLAS_SIZE, ATLAS_SIZE);
  const g = c.getContext('2d');
  const town = townSigns('zh', c);
  const queue = [];
  let rnd = mulberry32(1);
  const paintOne = (job) => {
    if (!job.draw) { town.paint([job.name]); return; }
    const [x, y, w, h] = job.rect;
    rnd = mulberry32(4211 + x * 31 + y);
    g.save();
    g.translate(x, y);
    g.beginPath();
    g.rect(0, 0, w, h);
    g.clip();
    g.clearRect(0, 0, w, h);
    job.draw(w, h);
    g.restore();
  };
  const region = (name, draw, beyond = 0) => {
    const [x, y, w, h] = VILLAGE_SIGN[name];
    queue.push({ name, rect: [x - beyond, y - beyond, w + beyond * 2, h + beyond * 2], draw });
  };
  const fill = (color, x, y, w, h) => { g.fillStyle = color; g.fillRect(x, y, w, h); };
  const text = (str, x, y, px, color, { font = CJK_FONT, weight = 900, wide } = {}) => {
    g.font = `${weight} ${px}px ${font}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = color;
    if (wide) g.fillText(str, x, y, wide); else g.fillText(str, x, y);
  };
  const stains = (w, h, n, rgb, a, size = 40) => { for (let i = 0; i < n; i++) softBlob(g, rnd() * w, rnd() * h, 6 + rnd() * size, rgb, a * (0.4 + rnd() * 0.6)); };
  /** Paint that has come off: little holes in whatever is there, more of them toward the foot. */
  const worn = (w, h, n, rgb) => {
    for (let i = 0; i < n; i++) { const y = h * (1 - rnd() * rnd()); g.fillStyle = `rgba(${rgb},${0.35 + rnd() * 0.5})`; g.fillRect(rnd() * w, y, 1 + rnd() * 5, 1 + rnd() * 2.4); }
  };
  /** Words in red on a band of whitewash, as they are painted on a wall. */
  const band = (str, w, h, px, ink = '#a8281c') => {
    fill('#cfcabb', 0, 0, w, h);
    stains(w, h, 14, '90,84,70', 0.3);
    const step = w / (str.length + 0.4);
    [...str].forEach((ch, i) => text(ch, step * (i + 0.7), h * 0.52, px, ink));
    worn(w, h, w * 0.7, '206,201,186');
    worn(w, h, w * 0.25, '112,104,88');
  };

  // The threshing ground: cement that has been swept for forty years. One slab with its joint round it,
  // cracks, wheel marks, and chaff blown together. (Its margin repeats the other side.)
  region('floor', (W, H) => {
    const M = 16;
    const S = W - M * 2;
    const wrap = (x, y, r, fn) => { for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) if (x + ox + r > 0 && x + ox - r < W && y + oy + r > 0 && y + oy - r < H) fn(x + ox, y + oy); };
    fill('#a59c89', 0, 0, W, H);
    for (let i = 0; i < 60; i++) { const x = rnd() * S + M; const y = rnd() * S + M; const r = 16 + rnd() * 60; const rgb = rnd() < 0.55 ? '112,102,84' : '196,188,168'; const a = 0.1 + rnd() * 0.16; wrap(x, y, r, (px, py) => softBlob(g, px, py, r, rgb, a)); }
    for (let i = 0; i < 5200; i++) { const v = rnd() < 0.55 ? 96 + rnd() * 40 : 178 + rnd() * 40; fill(`rgba(${v | 0},${(v * 0.95) | 0},${(v * 0.84) | 0},${0.16 + rnd() * 0.3})`, rnd() * W, rnd() * H, 1 + rnd() * 1.6, 1 + rnd() * 1.6); }
    g.lineCap = 'round';
    const line = (points, color, wide) => { g.strokeStyle = color; g.lineWidth = wide; g.beginPath(); points.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke(); };
    for (const at of [M, M + S]) { line([[at, 0], [at, H]], 'rgba(62,54,42,0.75)', 8); line([[0, at], [W, at]], 'rgba(62,54,42,0.75)', 8); }
    for (let i = 0; i < 5; i++) {                          // cracks, each with a branch
      let x = M + 40 + rnd() * (S - 80);
      let y = M + 30 + rnd() * (S - 60);
      let a = rnd() * 6.3;
      const points = [[x, y]];
      for (let n = 0; n < 10; n++) { a += (rnd() - 0.5) * 0.9; x += Math.cos(a) * 14; y += Math.sin(a) * 14; if (x < M + 4 || x > M + S - 4 || y < M + 4 || y > M + S - 4) break; points.push([x, y]); }
      line(points, 'rgba(58,50,40,0.75)', 1.5);
      line(points.map(([px, py]) => [px + 1, py + 1.2]), 'rgba(206,198,178,0.35)', 0.9);
      const from = points[Math.min(4, points.length - 1)];
      line([from, [from[0] + (rnd() - 0.5) * 40, from[1] + 22], [from[0] + (rnd() - 0.5) * 60, from[1] + 40]], 'rgba(58,50,40,0.55)', 1.1);
    }
    for (let i = 0; i < 16; i++) {                         // chaff, in drifts
      const cx = M + rnd() * S;
      const cy = M + rnd() * S;
      const size = 14 + rnd() * 46;
      wrap(cx, cy, size, (px, py) => softBlob(g, px, py, size, '206,176,104', 0.16));
      for (let n = 0; n < 50; n++) {
        const x = cx + (rnd() + rnd() - 1) * size;
        const y = cy + (rnd() + rnd() - 1) * size;
        const a = rnd() * 3.14;
        const l = 1.6 + rnd() * 3.4;
        const color = rnd() < 0.7 ? 'rgba(214,186,116,0.8)' : 'rgba(150,122,66,0.8)';
        wrap(x, y, 6, (px, py) => line([[px, py], [px + Math.cos(a) * l, py + Math.sin(a) * l]], color, 1));
      }
    }
    for (let i = 0; i < 26; i++) fill('#e2ae44', M + rnd() * S, M + rnd() * S, 2.2, 2.2);      // kernels that were lost
  }, 16);

  region('burn', (w, h) => band('禁止焚烧秸秆', w, h, 54));
  region('store', (w, h) => band('柳湾仓库', w, h, 78));
  region('station', (w, h) => band('农机站', w, h, 54, '#23508a'));
  // The village's name on a board of its own at the way in: white on blue.
  region('village', (w, h) => {
    fill('#1d4c86', 0, 0, w, h);
    g.strokeStyle = '#d9dcd6'; g.lineWidth = 3; g.strokeRect(5, 5, w - 10, h - 10);
    ['柳', '湾', '村'].forEach((ch, i) => text(ch, w * (0.2 + i * 0.3), h * 0.53, 50, '#e6e8e2'));
    stains(w, h, 8, '20,16,10', 0.3);
    worn(w, h, 60, '92,70,52');
  });
  region('pond', (w, h) => {
    fill('#d6d2c4', 0, 0, w, h);
    g.strokeStyle = '#a8281c'; g.lineWidth = 5; g.strokeRect(5, 5, w - 10, h - 10);
    text('鱼塘', w / 2, h * 0.31, 38, '#a8281c');
    text('水深', w / 2, h * 0.71, 38, '#a8281c');
    stains(w, h, 6, '70,60,40', 0.35);
    worn(w, h, 50, '104,96,80');
  });
  // The poster: red and black by brush, on paper that hangs by three corners.
  region('poster', (w, h) => {
    g.fillStyle = '#d9cfae';
    g.beginPath(); g.moveTo(4, 6); g.lineTo(w - 6, 3); g.lineTo(w - 4, h - 22); g.lineTo(w - 26, h - 5); g.lineTo(5, h - 3); g.closePath(); g.fill();
    fill('#b02a1c', 14, 14, w - 30, 38);
    text('今晚放映', w / 2 - 1, 34, 29, '#f0e2b4');
    ['赶夜路', '的  人'].forEach((line, i) => text(line, w / 2, 80 + i * 41, 42, '#17120e', { font: SERIF, wide: w - 26 }));
    text('晒谷场  七点半', w / 2, 160, 18, '#6a1a12', { weight: 800, wide: w - 24 });
    text('自带板凳', w / 2, 187, 21, '#b02a1c');
    g.globalCompositeOperation = 'source-atop';            // what follows is on the paper only
    stains(w, h, 7, '80,60,30', 0.28, 26);
    fill('rgba(90,76,46,0.35)', 0, h / 2, w, 1.4);
    fill('rgba(90,76,46,0.3)', w / 2, 0, 1.4, h);
  });
  region('grain', (w, h) => {
    g.fillStyle = '#cfcabb'; g.beginPath(); g.arc(w / 2, h / 2, 46, 0, 7); g.fill();
    g.strokeStyle = '#a8281c'; g.lineWidth = 4; g.beginPath(); g.arc(w / 2, h / 2, 41, 0, 7); g.stroke();
    text('粮', w / 2, h / 2 + 3, 58, '#a8281c');
    g.save(); g.globalCompositeOperation = 'source-atop'; worn(w, h, 60, '176,168,150'); g.restore();
  });

  // Maize cobs, thrown into a crib with the husks off: each a short thick stroke with its rows of kernels.
  region('cobs', (w, h) => {
    fill('#2c1c0b', 0, 0, w, h);
    const cob = (x, y, a, l, d, tone) => {
      for (const ox of [-w, 0, w]) {
        if (x + ox + l < 0 || x + ox - l > w) continue;
        g.save();
        g.translate(x + ox, y);
        g.rotate(a);
        const grade = g.createLinearGradient(0, -d, 0, d);
        grade.addColorStop(0, tone[0]);
        grade.addColorStop(0.45, tone[1]);
        grade.addColorStop(1, tone[2]);
        g.fillStyle = grade;
        g.beginPath(); g.ellipse(0, 0, l, d, 0, 0, 7); g.fill();
        g.strokeStyle = 'rgba(96,52,8,0.42)';
        g.lineWidth = 0.9;
        for (let i = -l + 3; i < l - 2; i += 3.1) { g.beginPath(); g.moveTo(i, -d * 0.85); g.lineTo(i + 0.8, d * 0.85); g.stroke(); }
        g.strokeStyle = 'rgba(255,226,130,0.35)';
        for (const j of [-0.4, 0.05]) { g.beginPath(); g.moveTo(-l * 0.8, d * j); g.lineTo(l * 0.8, d * j); g.stroke(); }
        g.fillStyle = '#7a5a34';
        g.beginPath(); g.ellipse(-l + 1.5, 0, 2, d * 0.45, 0, 0, 7); g.fill();
        g.restore();
      }
    };
    const tones = [['#ffd768', '#eaa62c', '#9a5a10'], ['#ffe089', '#f0b63e', '#a4661a'], ['#f6c04a', '#d98e1e', '#86490c'], ['#fbe6a8', '#e4bf62', '#9c7430'], ['#c86a30', '#a84a1c', '#5e260e']];
    for (let y = h + 4; y > -8; y -= 8.4) {
      for (let x = rnd() * 20; x < w + 12; x += 25 + rnd() * 9) cob(x, y + (rnd() - 0.5) * 6, (rnd() - 0.5) * 0.7 + (rnd() < 0.16 ? 1.2 : 0), 15 + rnd() * 5, 5.4 + rnd() * 1.7, tones[rnd() < 0.05 ? 4 : Math.floor(rnd() * 4)]);
    }
    for (let i = 0; i < 9; i++) { g.strokeStyle = 'rgba(222,208,160,0.8)'; g.lineWidth = 2; const x = 16 + rnd() * (w - 40); const y = rnd() * h; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + 6, y + 5, x + 15, y + 2 + rnd() * 8); g.stroke(); }
    const foot = g.createLinearGradient(0, h * 0.5, 0, h);
    foot.addColorStop(0, 'rgba(20,12,4,0)');
    foot.addColorStop(1, 'rgba(20,12,4,0.5)');
    g.fillStyle = foot;
    g.fillRect(0, h * 0.5, w, h * 0.5);
  });

  region('straw', (w, h) => {
    fill('#8a6c34', 0, 0, w, h);
    for (let i = 0; i < 900; i++) {
      const x = rnd() * w;
      const y = rnd() * h;
      const l = 10 + rnd() * 26;
      const a = 1.57 + (rnd() - 0.5) * 0.7;
      const v = rnd();
      g.strokeStyle = v < 0.25 ? 'rgba(70,50,18,0.7)' : v < 0.7 ? 'rgba(206,170,92,0.8)' : 'rgba(236,208,136,0.75)';
      g.lineWidth = 1 + rnd() * 0.9;
      for (const ox of [-w, 0, w]) { g.beginPath(); g.moveTo(x + ox, y); g.lineTo(x + ox + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke(); }
    }
  });

  region('brick', (w, h) => {
    fill('#6c665c', 0, 0, w, h);
    for (let row = 0; row < 12; row++) {
      const y = (row * h) / 12;
      for (let i = -1; i < 5; i++) {
        const x = i * 32 + (row % 2) * 16;
        const v = 104 + rnd() * 34;
        fill(`rgb(${v | 0},${(v * 0.95) | 0},${(v * 0.86) | 0})`, x + 1, y + 1, 30, h / 12 - 2);
      }
    }
    for (let i = 0; i < 26; i++) softBlob(g, rnd() * w, rnd() * h * 0.7, 10 + rnd() * 34, '206,200,184', 0.5);
    stains(w, h, 10, '40,34,26', 0.3);
  });

  region('tiles', (w, h) => {
    fill('#2b2d2c', 0, 0, w, h);
    for (let x = 0; x < w; x += 16) {
      const grade = g.createLinearGradient(x, 0, x + 16, 0);
      grade.addColorStop(0, '#2c2f2e'); grade.addColorStop(0.35, '#6e7370'); grade.addColorStop(0.7, '#474b49'); grade.addColorStop(1, '#232524');
      g.fillStyle = grade;
      g.fillRect(x, 0, 14, h);
      for (let y = (x / 16) % 2 ? 0 : 6; y < h; y += 14) fill('rgba(18,20,19,0.65)', x, y, 14, 2);
    }
    stains(w, h, 9, '96,110,70', 0.3, 20);
  });

  // Strings hung up to dry: maize tied by its husks, chilli between.
  region('strings', (w, h) => {
    for (const [x, red] of [[14, 0], [40, 1], [64, 0], [90, 0], [114, 1]]) {
      fill('#5a4a2c', x - 1, 0, 2, h - 6);
      const end = h - 8 - rnd() * 22;
      for (let y = 6; y < end; y += red ? 5 : 9) {
        for (const s of [-1, 1]) {
          g.fillStyle = red ? (rnd() < 0.5 ? '#a81c10' : '#7e120a') : (rnd() < 0.5 ? '#eab03a' : '#d48e20');
          g.save(); g.translate(x + s * (red ? 4 : 6), y + 5); g.rotate(s * (red ? -0.7 : -0.45)); g.beginPath(); g.ellipse(0, 0, red ? 1.9 : 3.5, red ? 5.5 : 7.6, 0, 0, 7); g.fill(); g.restore();
          if (!red) { g.fillStyle = '#cbb77e'; g.fillRect(x + s * 3 - 1.5, y - 2, 3, 4); }
        }
      }
    }
  });

  region('reel', (w, h) => {
    const r = w / 2 - 2;
    g.translate(w / 2, h / 2);
    g.fillStyle = '#b9bfc0'; g.beginPath(); g.arc(0, 0, r, 0, 7); g.fill();
    g.strokeStyle = '#eef2f2'; g.lineWidth = 3; g.beginPath(); g.arc(0, 0, r - 2, 0, 7); g.stroke();
    g.strokeStyle = '#6d7476'; g.lineWidth = 1.5; g.beginPath(); g.arc(0, 0, r - 6, 0, 7); g.stroke();
    g.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 5; i++) { const a = i * Math.PI * 0.4; g.beginPath(); g.ellipse(Math.cos(a) * r * 0.58, Math.sin(a) * r * 0.58, r * 0.28, r * 0.24, a, 0, 7); g.fill(); }
    g.globalCompositeOperation = 'source-over';
    g.fillStyle = '#4b5254'; g.beginPath(); g.arc(0, 0, r * 0.17, 0, 7); g.fill();
    g.fillStyle = '#d6dbda'; g.fillRect(-3, -3, 6, 6);
  });

  region('mat', (w, h) => {
    fill('#7c6334', 0, 0, w, h);
    for (let y = 0; y < h; y += 8) for (let x = 0; x < w; x += 8) { const over = ((x + y) / 8) % 2 === 0; const v = 150 + rnd() * 50; fill(`rgb(${v | 0},${(v * 0.8) | 0},${(v * 0.48) | 0})`, x + (over ? 0 : 1), y + (over ? 1 : 0), over ? 8 : 6, over ? 6 : 8); }
  });

  region('vents', (w, h) => {
    fill('#33403c', 0, 0, w, h);
    for (let y = 7; y < h - 6; y += 10) { fill('#ffd48a', 8, y, w - 16, 4.4); fill('#fff2cc', 14, y + 1.2, w - 28, 2); }
  });
  region('lid', (w, h) => {
    g.fillStyle = '#9aa2a2'; g.beginPath(); g.arc(w / 2, h / 2, w / 2 - 1, 0, 7); g.fill();
    g.strokeStyle = '#5a6262'; g.lineWidth = 2.5; g.beginPath(); g.arc(w / 2, h / 2, w / 2 - 6, 0, 7); g.stroke();
    fill('#d8cfae', 14, 22, 36, 20);
    text('末本', w / 2, h / 2 + 1, 16, '#a8281c');
  });
  region('dial', (w, h) => {
    fill('#2b3a36', 0, 0, w, h);
    fill('#d8b15e', 8, 8, 30, 20);
    g.strokeStyle = '#3a1a08'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(23, 28); g.lineTo(31, 11); g.stroke();
    for (const [x, y, r] of [[50, 18, 7], [16, 45, 8], [38, 45, 6], [54, 46, 5]]) { g.fillStyle = '#0f1413'; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); fill('#c9cdc8', x - 0.8, y - r, 1.6, r); }
  });
  // What stands beside the road.
  region('maize', (w, h) => paintMaize(g, w, h, rnd));
  region('maize2', (w, h) => paintMaize(g, w, h, rnd, 1));
  region('reeds', (w, h) => paintReeds(g, w, h, rnd));
  region('inside', (w, h) => paintInside(g, w, h, rnd));
  region('film', (w, h) => paintFilm(g, w, h, rnd, softBlob));
  region('shedEnd', (w, h) => paintShedEnd(g, w, h, rnd, softBlob));
  region('poplar', (w, h) => paintPoplar(g, w, h, rnd));
  region('gate', (w, h) => paintGate(g, w, h, rnd, text));
  region('grass', (w, h) => paintGrass(g, w, h, rnd));
  region('willow', (w, h) => paintWillow(g, w, h, rnd));
  region('bars', (w, h) => paintBars(g, w, h));
  region('stone', (w, h) => paintStone(g, w, h, rnd, text));
  region('mend', (w, h) => band('先修机器 后吃饭', w, h, 46));
  region('seed', (w, h) => band('留够种子 再过冬', w, h, 32));
  for (const name of FROM_TOWN) queue.push({ name, rect: VILLAGE_SIGN[name] });

  return {
    canvas: c,
    lang: 'zh',
    get left() { return queue.length; },
    paint(names) {
      for (const name of names) { const i = queue.findIndex((job) => job.name === name); if (i >= 0) paintOne(queue.splice(i, 1)[0]); }
    },
    next(count) { for (let n = 0; n < count && queue.length; n++) paintOne(queue.shift()); return queue.length; },
  };
}
