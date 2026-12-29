// The town's own signs: a second sign atlas, painted when a chapter is built (design 2.6). The
// arena's atlas (src/world.js) holds what the petrol station needs and five regions the town
// uses again; everything else a county town has on its walls is here: the shelters' names, the
// red banner, the green plate, the shop boards of Old Street, the notices of the notice wall, and
// the few flat things that are cheaper painted than built (a roller shutter's slats, a window, a
// board of tools).
//
// On the Chinese page every sign is painted in Chinese: it is this town. On the English page
// (owner's decision D-14) a sign that is a NAME keeps its Chinese and gets a smaller English line
// under it, as such signs have, and a sign that is a SENTENCE or a NOTICE is painted in English.
// Which is which is said at each region below; the red paper on a door (福) is neither, and is
// the same on both pages. The English is short and plain and says what the Chinese says, with
// the names the interface already uses (Red Star Auto, Waiting hall, Wet market, Old Street).
// Shop names are plain trades; the notices are plain civil notices in this game's own words. No
// real brand, company, place or person is meant: 红星 (Red Star) is used as the common name it is,
// borne by many towns and works.
//
// The page's language is asked when a chapter is built, and again at every start of a run: a
// language changed in the middle of a run shows on the signs from the next start (the regions
// are painted again over a few frames, the first room's at once; src/campaign/levelworld.js).
// Four regions of the ARENA's atlas hang in the town too (three sprayed lines and the buses'
// boards). They are the wave game's and stay as released there; arenaInEnglish() below paints
// them in English for as long as a chapter is shown on the English page, and gives back what to
// put in their place afterwards.
//
// The atlas is one canvas of ATLAS_SIZE pixels, the size of the arena's, so the building kit's
// sign() maps a rectangle of TOWN_SIGN the way it maps one of SIGN.
import { mulberry32 } from '../mathutil.js';
import { ATLAS_SIZE, CJK_FONT, SIGN, makeCanvas, softBlob } from '../world.js';

/** The cross of the clinic's board and of a medicine box's lid: the green of the box that is carried. */
const CROSS_GREEN = '#1faa55';

/** The letters of the English lines: a plain bold sans, whatever the device has. */
const LATIN_FONT = '"Helvetica Neue",Arial,"Liberation Sans","Noto Sans",sans-serif';

/** The boards of Old Street: [text, ground, ink, the English line under it]. Plain trades of a small town. */
const SHOPS = {
  hardware: ['五金杂货', '#1f4f8a', '#f2efe2', 'HARDWARE'],
  grain: ['粮油店', '#a3261e', '#ffe28a', 'GRAIN & OIL'],
  barber: ['理发', '#e9e4d2', '#b3261e', 'BARBER'],
  corner: ['小卖部', '#1f6b3a', '#f4f0de', 'CORNER SHOP'],
  noodles: ['面馆', '#b3261e', '#fff2d2', 'NOODLES'],
  cobbler: ['修鞋 · 配钥匙', '#e6e0c8', '#23211e', 'SHOE REPAIR · KEYS'],
  tailor: ['裁缝铺', '#6a3f7a', '#f4eede', 'TAILOR'],
  tea: ['茶叶', '#3c5a34', '#f0e4b8', 'TEA'],
  farm: ['农资 · 种子', '#d9c23a', '#1d3a1f', 'FARM SUPPLIES · SEEDS'],
  repair: ['电器维修', '#20262c', '#ffb020', 'APPLIANCE REPAIR'],
  breakfast: ['早点 · 豆浆油条', '#c9741f', '#fff6e2', 'BREAKFAST · SOY MILK · FRITTERS'],
  paper: ['文具 · 复印', '#dfe6ea', '#1f4f8a', 'STATIONERY · COPIES'],
  general: ['日用百货', '#b3261e', '#f4f0de', 'GENERAL STORE'],
  tobacco: ['烟酒', '#7a1f1a', '#ffd76a', 'TOBACCO · LIQUOR'],
  photo: ['照相馆', '#22303c', '#e9e4d2', 'PHOTO STUDIO'],
  fruit: ['水果', '#2f7a3c', '#fff2a8', 'FRUIT'],
  pharmacy: ['药店', '#e9ede6', '#1f6b3a', 'PHARMACY'],
  clothes: ['服装', '#c2567a', '#fff6f0', 'CLOTHING'],
};

/** Pixel rectangles [x, y, w, h] of every region of the town's atlas. */
export const TOWN_SIGN = {
  hall: [0, 0, 512, 128],               // 候车室, in lit characters with nothing behind them
  redStar: [512, 0, 512, 128],          // 红星汽修
  market: [0, 128, 448, 96],            // 农贸市场
  clinic: [448, 128, 320, 96],          // 卫生所
  checkpoint: [768, 128, 256, 96],      // 检查站
  banner: [0, 224, 640, 96],            // the red cloth banner: 临时安置点 · 请登记
  plate: [640, 224, 384, 96],           // the green plate: 应急避难场所, with its arrow
  notice0: [0, 512, 176, 256], notice1: [176, 512, 176, 256], notice2: [352, 512, 176, 256], notice3: [528, 512, 176, 256],
  timetable: [704, 512, 320, 256],      // 班车时刻表
  shutter: [0, 768, 128, 128],          // a roller shutter's slats
  shutterOld: [128, 768, 128, 128],     // the same, painted once and rusting
  windowDark: [256, 768, 64, 128],
  windowLit: [320, 768, 64, 128],
  windowCurtain: [384, 768, 64, 128],
  door: [448, 768, 96, 128],            // a wooden double door with a paper on it
  scale: [544, 768, 224, 64],           // 公平秤
  ticket: [544, 832, 224, 64],          // 售票处
  stop: [768, 768, 128, 128],           // the bus stop's plate
  cross: [896, 768, 64, 64],            // the lid of a household medicine box
  stripes: [960, 768, 64, 64],          // red, white and blue woven sheet
  archName: [0, 896, 384, 128],         // 红星镇, gold on a dark board, for the town arch
  tools: [384, 896, 256, 128],          // a board with tools hung on it
  tape: [640, 896, 256, 32],            // red and white warning stripes
  roster: [640, 928, 256, 96],          // the register on the folding table: ruled paper
  poster: [896, 896, 128, 128],         // a torn sheet
};
// The shop boards: five to a row of the atlas, four rows, each four times as wide as it is high.
Object.keys(SHOPS).forEach((id, i) => { TOWN_SIGN[`shop:${id}`] = [(i % 5) * 192, 320 + Math.floor(i / 5) * 48, 192, 48]; });

/**
 * The signs of the bus yard (level version 3), in what the town's own leave free of the atlas. They
 * are painted only for a chapter that has the yard (townSigns, `yard`): without it the atlas is
 * the town's alone, call for call.
 */
export const YARD_SIGN = {
  slogan: [576, 464, 256, 48],          // 安全行车 · 平安到家, painted on the hall's outer wall
  duty: [832, 464, 128, 48],            // 值班室, the guard's booth
  toBuses: [896, 832, 128, 64],         // 发车场, over the hall's north shutter, seen from inside
};
// The numbers of the bays, 1 to 6: two to a row, painted white on nothing, for the ground.
for (let i = 0; i < 6; i++) YARD_SIGN[`bay${i + 1}`] = [960 + (i % 2) * 32, 320 + Math.floor(i / 2) * 64, 32, 64];

/** The ids of the shop boards, in the order they are painted. */
export const SHOP_SIGNS = Object.keys(SHOPS);

/** What the four notices say: a heading, the lines under it, and who signed. */
const NOTICES = [
  ['通  告', ['即日起全镇停课、', '停市。请各户留在', '家中，锁好门窗，', '夜间不要外出。', '有发热、咬伤者，', '请向卫生所报告。'], '红星镇防疫指挥部'],
  ['安置点须知', ['候车室设临时安置', '点。进门请登记，', '老人孩子优先。', '请自带饮水被褥，', '不要带入牲畜。', '天黑后拉下卷帘。'], '车站值班室'],
  ['寻  人', ['父亲，七十岁，', '穿灰色棉衣，耳背。', '在农贸市场走散。', '见到的人请到候车', '室登记处留个话，', '全家感谢。'], '老街粮油店'],
  ['末班车通知', ['13路末班车发车', '时间另行通知。', '请在候车室等候，', '不要在广场聚集。', '行李每人一件。'], '红星镇汽车站'],
];

/** The same four in English, line for line what the Chinese says. */
const NOTICES_EN = [
  ['NOTICE', ['From today, schools', 'and markets are shut.', 'Stay at home. Lock', 'doors and windows.', 'Do not go out at night.', 'Report fever or bites', 'to the clinic.'], 'Red Star Town Epidemic Command'],
  ['SHELTER RULES', ['The waiting hall is a', 'temporary shelter.', 'Register at the door.', 'The old and children', 'first. Bring water and', 'bedding. No livestock.', 'Shutter down at dark.'], 'Station duty office'],
  ['MISSING', ['My father, seventy,', 'grey padded coat,', 'hard of hearing. Lost', 'at the wet market.', 'If you see him, leave', 'word at the waiting', 'hall desk. Thank you.'], 'Old Street grain shop'],
  ['LAST BUS', ['The time of the last', 'No. 13 bus will be', 'given later. Wait in', 'the waiting hall. Do', 'not gather on the', 'forecourt. One piece', 'of luggage each.'], 'Red Star Town bus station'],
];

/** The timetable's rows: route, where to, the day's departures. Places named after what stands there. */
const TIMETABLE = [
  ['13路', '县城', '6:30  9:00  13:30  17:40'],
  ['2路', '石桥 — 北岭', '7:00  11:20  16:00'],
  ['5路', '农贸市场 — 河口', '7:30  12:00  15:30'],
  ['7路', '老街 — 水库', '8:10  14:20'],
];
const TIMETABLE_EN = [
  ['13', 'County town', TIMETABLE[0][2]],
  ['2', 'Stone bridge — North ridge', TIMETABLE[1][2]],
  ['5', 'Wet market — River mouth', TIMETABLE[2][2]],
  ['7', 'Old Street — Reservoir', TIMETABLE[3][2]],
];

/**
 * Every sign with words on it, for the reader of both pages: the region, what it says in
 * Chinese, what the English page paints, and its kind ('name': the Chinese stays and the
 * English line stands under it; 'notice': a sentence or a notice, painted in English; 'kept':
 * the same on both pages). `atlas` 'arena' marks the regions of the arena's atlas, 'yard' those
 * of the bus yard (YARD_SIGN). What is written on the Route 13 bus is with the bus
 * (BUS_WORDS, src/campaign/routebus.js).
 */
export const SIGN_WORDS = [
  { id: 'hall', kind: 'name', zh: '候车室', en: 'WAITING HALL' },
  { id: 'redStar', kind: 'name', zh: '红星汽修', en: 'RED STAR AUTO' },
  { id: 'redStar', kind: 'notice', zh: '补胎 · 换机油 · 钣金喷漆 · 电瓶', en: 'TYRES · OIL · BODYWORK · BATTERIES' },
  { id: 'market', kind: 'name', zh: '农贸市场', en: 'WET MARKET' },
  { id: 'clinic', kind: 'name', zh: '卫生所', en: 'CLINIC' },
  { id: 'checkpoint', kind: 'name', zh: '检查站', en: 'CHECKPOINT' },
  { id: 'archName', kind: 'name', zh: '红星镇', en: 'RED STAR TOWN' },
  { id: 'scale', kind: 'name', zh: '公平秤', en: 'PUBLIC SCALE' },
  { id: 'ticket', kind: 'name', zh: '售票处', en: 'TICKETS' },
  { id: 'stop', kind: 'name', zh: '汽车站', en: 'BUS STATION' },
  { id: 'stop', kind: 'notice', zh: '13路 / 开往 县城 / 末班 17:40', en: '13 / to County town / last bus 17:40' },
  ...Object.keys(SHOPS).map((id) => ({ id: `shop:${id}`, kind: 'name', zh: SHOPS[id][0], en: SHOPS[id][3] })),
  { id: 'banner', kind: 'notice', zh: '临时安置点 · 请登记', en: 'TEMPORARY SHELTER · PLEASE REGISTER' },
  { id: 'plate', kind: 'notice', zh: '应急避难场所', en: 'EMERGENCY SHELTER' },
  ...NOTICES.map(([head, lines, from], i) => ({ id: `notice${i}`, kind: 'notice', zh: `${head} / ${lines.join('')} / ${from}`, en: `${NOTICES_EN[i][0]} / ${NOTICES_EN[i][1].join(' ')} / ${NOTICES_EN[i][2]}` })),
  { id: 'timetable', kind: 'notice', zh: `班车时刻表 / ${TIMETABLE.map((r) => `${r[0]} ${r[1]}`).join(' / ')} / 今日停运，等通知`, en: `BUS TIMETABLE / ${TIMETABLE_EN.map((r) => `${r[0]} ${r[1]}`).join(' / ')} / NO SERVICE TODAY · WAIT FOR NOTICE` },
  { id: 'cross', kind: 'notice', zh: '药箱', en: 'MEDICINE' },
  { id: 'roster', kind: 'notice', zh: '登 记 表', en: 'REGISTER' },
  { id: 'poster', kind: 'notice', zh: '招 租', en: 'TO LET' },
  { id: 'door', kind: 'kept', zh: '福', en: '福' },
  { id: 'survivors', atlas: 'arena', kind: 'notice', zh: '有幸存者 →', en: 'SURVIVORS →' },
  { id: 'quarantine', atlas: 'arena', kind: 'notice', zh: '隔离区 · 禁止入内', en: 'QUARANTINE · KEEP OUT' },
  // Not "don't open": with those two words the line read as a play on a door writing of a television series.
  { id: 'keepShut', atlas: 'arena', kind: 'notice', zh: '别开门 它们在外面', en: 'KEEP IT SHUT · THEY ARE OUTSIDE' },
  { id: 'busDest', atlas: 'arena', kind: 'notice', zh: '13路  末班车', en: '13 · LAST BUS' },
  { id: 'slogan', atlas: 'yard', kind: 'notice', zh: '安全行车 · 平安到家', en: 'DRIVE SAFE · GET HOME SAFE' },
  { id: 'duty', atlas: 'yard', kind: 'name', zh: '值班室', en: 'DUTY ROOM' },
  { id: 'toBuses', atlas: 'yard', kind: 'name', zh: '发车场', en: 'TO THE BUSES' },
];
const EN = Object.fromEntries(SIGN_WORDS.filter((s) => s.kind === 'name' || !['redStar', 'stop'].includes(s.id)).map((s) => [s.id, s.en]));

/**
 * The town's atlas as a canvas and the work of painting it, region by region. Painting all of
 * it takes a slow phone a quarter of a second, so a chapter paints at once only what its first
 * room shows and the rest a few regions a frame (src/campaign/levelworld.js).
 * @param {string} [lang]  the page's language: 'en' paints the English page's signs, anything
 *   else the Chinese page's, which are painted as they always were
 * @param {HTMLCanvasElement} [canvas]  an atlas painted before, to paint over in another
 *   language: each region is wiped as its turn comes, so the old words stand until then
 * @param {{yard?: boolean}} [more]  yard: the signs of the bus yard as well (YARD_SIGN)
 * @returns {{canvas, lang, left: number, paint(names: string[]): void, next(count: number): number}}
 *   `left` regions are not painted yet; paint() paints the regions named (once each); next()
 *   paints the next `count` of those left, in their fixed order, and returns how many remain.
 */
export function townSigns(lang = 'zh', canvas = null, more = {}) {
  const en = lang === 'en';
  const c = canvas || makeCanvas(ATLAS_SIZE, ATLAS_SIZE);
  const g = c.getContext('2d');
  const queue = [];                             // {rect, draw}: every region, in the order it is listed below
  const paintOne = (job) => {
    const rnd = mulberry32(7719 + job.rect[0] * 31 + job.rect[1]);   // a region's stains do not depend on when it is painted
    g.save();
    g.translate(job.rect[0], job.rect[1]);
    g.beginPath();
    g.rect(0, 0, job.rect[2], job.rect[3]);
    g.clip();
    if (canvas) g.clearRect(0, 0, job.rect[2], job.rect[3]);         // painted over: what was there goes first
    job.draw(job.rect[2], job.rect[3], rnd);
    g.restore();
  };
  const signs = {
    canvas: c,
    lang: en ? 'en' : 'zh',
    get left() { return queue.length; },
    paint(names) {
      for (const name of names) {
        const i = queue.findIndex((job) => job.rect === (TOWN_SIGN[name] || YARD_SIGN[name]));
        if (i >= 0) paintOne(queue.splice(i, 1)[0]);
      }
    },
    next(count) {
      for (let n = 0; n < count && queue.length; n++) paintOne(queue.shift());
      return queue.length;
    },
  };
  let rnd = mulberry32(7719);
  const text = (str, x, y, px, color, weight = 900, maxWidth, align = 'center') => {
    g.font = `${weight} ${px}px ${CJK_FONT}`;
    g.textAlign = align;
    g.textBaseline = 'middle';
    g.fillStyle = color;
    if (maxWidth) g.fillText(str, x, y, maxWidth);
    else g.fillText(str, x, y);
  };
  /** An English line: the same, in the Latin letters' own font. */
  const latin = (str, x, y, px, color, weight = 800, maxWidth, align = 'center') => {
    g.font = `${weight} ${px}px ${LATIN_FONT}`;
    g.textAlign = align;
    g.textBaseline = 'middle';
    g.fillStyle = color;
    if (maxWidth) g.fillText(str, x, y, maxWidth);
    else g.fillText(str, x, y);
  };
  const region = (rect, draw) => queue.push({ rect, draw: (w, h, own) => { rnd = own; draw(w, h); } });
  const fill = (color, x, y, w, h) => { g.fillStyle = color; g.fillRect(x, y, w, h); };
  const grime = (w, h, n, a) => {
    for (let i = 0; i < n; i++) softBlob(g, rnd() * w, rnd() * h, 8 + rnd() * 40, '20,14,10', a * (0.4 + rnd() * 0.6));
  };
  const frame = (w, h, color, inset = 5, width = 3) => { g.strokeStyle = color; g.lineWidth = width; g.strokeRect(inset, inset, w - inset * 2, h - inset * 2); };

  // 候车室: three characters and nothing else, so that on the station's roof each stands alone
  // against the sky. A soft halo is painted under them; the cut-out keeps only its bright core.
  // A name: on the English page the characters are smaller and WAITING HALL stands under them.
  region(TOWN_SIGN.hall, (w, h) => {
    g.shadowColor = 'rgba(255,70,40,1)';
    g.shadowBlur = 10;
    if (en) {
      ['候', '车', '室'].forEach((ch, i) => text(ch, 88 + i * 168, 46, 84, '#ff5a3c'));
      latin(EN.hall, w / 2, 106, 36, '#ff5a3c', 800, w - 60);
      g.shadowBlur = 0;
      ['候', '车', '室'].forEach((ch, i) => text(ch, 88 + i * 168, 46, 78, '#ffd9c4'));
      latin(EN.hall, w / 2, 106, 34, '#ffd9c4', 800, w - 64);
      return;
    }
    ['候', '车', '室'].forEach((ch, i) => text(ch, 88 + i * 168, h / 2 + 4, 112, '#ff5a3c'));
    g.shadowBlur = 0;
    ['候', '车', '室'].forEach((ch, i) => text(ch, 88 + i * 168, h / 2 + 4, 104, '#ffd9c4'));
  });

  region(TOWN_SIGN.redStar, (w, h) => {
    const grad = g.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, '#c9342b');
    grad.addColorStop(1, '#8f1f1a');
    g.fillStyle = grad;
    g.fillRect(0, 0, w, h);
    frame(w, h, 'rgba(255,236,200,0.85)', 6, 3);
    if (en) {                     // a name, and under it the line of what the shop does: a notice
      text('★', 54, 44, 54, '#ffd76a');
      ['红', '星', '汽', '修'].forEach((ch, i) => text(ch, 150 + i * 96, 42, 64, '#fff6e2'));
      latin(EN.redStar, w / 2 + 20, 86, 26, '#fff6e2', 800, 400);
      latin('TYRES · OIL · BODYWORK · BATTERIES', w / 2 + 20, h - 16, 15, '#ffd76a', 700, 420);
      grime(w, h, 16, 0.3);
      return;
    }
    text('★', 54, h / 2 - 12, 62, '#ffd76a');
    ['红', '星', '汽', '修'].forEach((ch, i) => text(ch, 150 + i * 96, h / 2 - 12, 80, '#fff6e2'));
    text('补胎 · 换机油 · 钣金喷漆 · 电瓶', w / 2 + 20, h - 18, 22, '#ffd76a', 700, 420);
    grime(w, h, 16, 0.3);
  });

  region(TOWN_SIGN.market, (w, h) => {
    fill('#1f6b3a', 0, 0, w, h);
    frame(w, h, 'rgba(240,236,214,0.9)');
    if (en) {                     // a name
      ['农', '贸', '市', '场'].forEach((ch, i) => text(ch, 72 + i * 102, 37, 54, '#f4f0de'));
      latin(EN.market, w / 2, 75, 24, '#f4f0de', 800, w - 40);
    } else ['农', '贸', '市', '场'].forEach((ch, i) => text(ch, 72 + i * 102, h / 2 + 3, 72, '#f4f0de'));
    grime(w, h, 12, 0.3);
  });

  region(TOWN_SIGN.clinic, (w, h) => {
    fill('#ebe8dc', 0, 0, w, h);
    // The cross is green, as the one on the game's medicine box is (src/campaign/items.js): a red
    // cross on white is the reserved emblem of a real organisation, and is not painted here.
    fill(CROSS_GREEN, 22, h / 2 - 9, 50, 18);
    fill(CROSS_GREEN, 38, h / 2 - 25, 18, 50);
    if (en) {                     // a name
      ['卫', '生', '所'].forEach((ch, i) => text(ch, 124 + i * 72, 37, 50, '#c0281f'));
      latin(EN.clinic, 196, 76, 23, '#c0281f', 800, 200);
    } else ['卫', '生', '所'].forEach((ch, i) => text(ch, 124 + i * 72, h / 2 + 3, 64, '#c0281f'));
    grime(w, h, 8, 0.25);
  });

  region(TOWN_SIGN.checkpoint, (w, h) => {
    fill('#f1efe6', 0, 0, w, h);
    frame(w, h, '#1f4f8a', 5, 5);
    if (en) {                     // a name
      ['检', '查', '站'].forEach((ch, i) => text(ch, 56 + i * 72, 38, 46, '#1f4f8a'));
      latin(EN.checkpoint, w / 2, 74, 21, '#1f4f8a', 800, w - 30);
    } else ['检', '查', '站'].forEach((ch, i) => text(ch, 56 + i * 72, h / 2 + 3, 62, '#1f4f8a'));
    grime(w, h, 6, 0.25);
  });

  // The red cloth banner: white characters, and the folds a cloth hung by its corners has.
  region(TOWN_SIGN.banner, (w, h) => {
    fill('#b81f1a', 0, 0, w, h);
    for (let x = 0; x < w; x += 54) {
      const fold = g.createLinearGradient(x, 0, x + 54, 0);
      fold.addColorStop(0, 'rgba(0,0,0,0.16)');
      fold.addColorStop(0.5, 'rgba(255,255,255,0.05)');
      fold.addColorStop(1, 'rgba(0,0,0,0.16)');
      g.fillStyle = fold;
      g.fillRect(x, 0, 54, h);
    }
    if (en) latin(EN.banner, w / 2, h / 2 + 2, 33, '#fbf6e6', 800, w - 36);       // a sentence
    else text('临时安置点 · 请登记', w / 2, h / 2 + 2, 60, '#fbf6e6', 900, w - 40);
  });

  // The green plate of an emergency shelter: white on green, a figure in a doorway, an arrow.
  region(TOWN_SIGN.plate, (w, h) => {
    fill('#0f7a45', 0, 0, w, h);
    frame(w, h, '#eef5ea', 5, 4);
    g.fillStyle = '#eef5ea';
    g.fillRect(18, 16, 56, 64);
    g.fillStyle = '#0f7a45';
    g.fillRect(24, 22, 44, 58);
    g.fillStyle = '#eef5ea';
    g.beginPath(); g.arc(46, 34, 7, 0, Math.PI * 2); g.fill();
    g.fillRect(40, 43, 12, 22);
    g.fillRect(34, 46, 24, 5);
    g.fillRect(39, 64, 5, 14);
    g.fillRect(48, 64, 5, 14);
    if (en) {                                        // a notice, in two lines
      latin('EMERGENCY', 196, 32, 31, '#eef5ea', 800, 224);
      latin('SHELTER', 196, 66, 31, '#eef5ea', 800, 224);
    } else text('应急避难场所', 196, h / 2 + 2, 38, '#eef5ea', 900, 224);
    g.beginPath();                                   // the arrow, pointing right
    g.moveTo(322, h / 2 - 9); g.lineTo(346, h / 2 - 9); g.lineTo(346, h / 2 - 22); g.lineTo(372, h / 2);
    g.lineTo(346, h / 2 + 22); g.lineTo(346, h / 2 + 9); g.lineTo(322, h / 2 + 9);
    g.closePath(); g.fill();
  });

  SHOP_SIGNS.forEach((id) => {
    const [name, ground, ink, english] = SHOPS[id];
    region(TOWN_SIGN[`shop:${id}`], (w, h) => {
      fill(ground, 0, 0, w, h);
      frame(w, h, ink, 3, 2);
      if (en) {                   // a name
        text(name, w / 2, 18, name.length > 4 ? 21 : 25, ink, 900, w - 20);
        latin(english, w / 2, 37, 12.5, ink, 800, w - 16);
      } else text(name, w / 2, h / 2 + 2, name.length > 4 ? 26 : 34, ink, 900, w - 20);
      grime(w, h, 6, 0.32);
    });
  });

  // Four notices: white paper gone yellow, a heading in red, the text in black, a red seal.
  NOTICES.forEach(([head, lines, from], i) => {
    region(TOWN_SIGN[`notice${i}`], (w, h) => {
      fill(i === 2 ? '#e8dfc2' : '#ece8da', 0, 0, w, h);
      if (en) {                   // a notice: its heading, its lines and who signed, in English
        const [headEn, linesEn, fromEn] = NOTICES_EN[i];
        latin(headEn, w / 2, 30, 22, i === 2 ? '#23211e' : '#b3261e', 800, w - 20);
        fill(i === 2 ? '#23211e' : '#b3261e', 14, 50, w - 28, 2);
        linesEn.forEach((line, k) => latin(line, 14, 70 + k * 18.5, 13.5, '#23211e', 700, w - 26, 'left'));
        latin(fromEn, w - 12, h - 20, 10.5, '#3a3835', 700, w - 24, 'right');
      } else {
        text(head, w / 2, 30, 28, i === 2 ? '#23211e' : '#b3261e', 900, w - 20);
        fill(i === 2 ? '#23211e' : '#b3261e', 14, 50, w - 28, 2);
        lines.forEach((line, k) => text(line, 14, 74 + k * 25, 18, '#23211e', 700, w - 26, 'left'));
        text(from, w - 12, h - 22, 14, '#3a3835', 700, w - 30, 'right');
      }
      if (i !== 2) {
        g.strokeStyle = 'rgba(190,30,24,0.7)';
        g.lineWidth = 3;
        g.beginPath(); g.arc(w - 46, h - 46, 22, 0, Math.PI * 2); g.stroke();
        text('★', w - 46, h - 45, 18, 'rgba(190,30,24,0.7)');
      }
      grime(w, h, 5, 0.22);
    });
  });

  region(TOWN_SIGN.timetable, (w, h) => {
    fill('#0d2a4a', 0, 0, w, h);
    frame(w, h, '#c9d3da', 4, 2);
    if (en) {                     // a notice
      latin('BUS TIMETABLE', w / 2, 26, 24, '#f2efe2', 800, w - 30);
      TIMETABLE_EN.forEach(([line, to, times], i) => {
        const y = 62 + i * 46;
        fill(i % 2 ? '#123456' : '#0f2e52', 8, y - 16, w - 16, 42);
        latin(line, 16, y - 2, 22, '#ffb020', 800, 60, 'left');
        latin(to, 84, y - 2, 16, '#f2efe2', 700, 222, 'left');
        latin(times, 84, y + 17, 13, '#9fb4c4', 700, 226, 'left');
      });
      latin('NO SERVICE TODAY · WAIT FOR NOTICE', w / 2, h - 18, 14.5, '#ff6a50', 800, w - 26);
      return;
    }
    text('班车时刻表', w / 2, 26, 28, '#f2efe2', 900, w - 30);
    TIMETABLE.forEach(([line, to, times], i) => {
      const y = 62 + i * 46;
      fill(i % 2 ? '#123456' : '#0f2e52', 8, y - 16, w - 16, 42);
      text(line, 16, y - 2, 22, '#ffb020', 800, 60, 'left');
      text(to, 84, y - 2, 19, '#f2efe2', 700, 220, 'left');
      text(times, 84, y + 17, 13, '#9fb4c4', 700, 226, 'left');
    });
    text('今日停运，等通知', w / 2, h - 18, 18, '#ff6a50', 800, w - 30);
  });

  // A roller shutter: slats a hand high, each lit along its top edge and dark under its lip.
  const slats = (rect, base, rust) => region(rect, (w, h) => {
    for (let y = 0; y < h; y += 8) {
      const grad = g.createLinearGradient(0, y, 0, y + 8);
      grad.addColorStop(0, base[0]);
      grad.addColorStop(0.7, base[1]);
      grad.addColorStop(1, base[2]);
      g.fillStyle = grad;
      g.fillRect(0, y, w, 8);
    }
    for (let i = 0; i < rust; i++) softBlob(g, rnd() * w, rnd() * h, 6 + rnd() * 22, '110,58,30', 0.25 + rnd() * 0.3);
    grime(w, h, 6, 0.3);
  });
  slats(TOWN_SIGN.shutter, ['#b9c0c4', '#8f979b', '#4c5256'], 3);
  slats(TOWN_SIGN.shutterOld, ['#7f9a8c', '#5f786c', '#34423c'], 14);

  const pane = (rect, glass, curtain) => region(rect, (w, h) => {
    fill('#5b5f5c', 0, 0, w, h);
    fill(glass, 5, 5, w - 10, h - 10);
    if (curtain) {
      const grad = g.createLinearGradient(0, 0, w, 0);
      grad.addColorStop(0, 'rgba(150,70,40,0.75)');
      grad.addColorStop(0.45, 'rgba(150,70,40,0.1)');
      grad.addColorStop(1, 'rgba(150,70,40,0.6)');
      g.fillStyle = grad;
      g.fillRect(5, 5, w - 10, h - 10);
    }
    fill('#5b5f5c', w / 2 - 2, 5, 4, h - 10);
    fill('#5b5f5c', 5, h * 0.36, w - 10, 4);
    for (let y = h * 0.42; y < h - 8; y += 9) fill('rgba(40,44,44,0.55)', 5, y, w - 10, 2);     // the bars of a town window
  });
  pane(TOWN_SIGN.windowDark, '#0d141b', false);
  pane(TOWN_SIGN.windowLit, '#ffd79a', false);
  pane(TOWN_SIGN.windowCurtain, '#ffc27a', true);

  region(TOWN_SIGN.door, (w, h) => {
    fill('#5c3d2a', 0, 0, w, h);
    for (let x = 0; x < w; x += 12) fill('rgba(0,0,0,0.18)', x, 0, 1.5, h);
    fill('#2a1a12', w / 2 - 1.5, 0, 3, h);
    frame(w, h, '#3a2519', 2, 4);
    fill('#b3261e', w / 2 - 34, 28, 26, 26);                         // red papers pasted either side of the gap
    fill('#b3261e', w / 2 + 8, 28, 26, 26);
    text('福', w / 2 - 21, 42, 20, '#ffd76a');
    text('福', w / 2 + 21, 42, 20, '#ffd76a');
    fill('#9aa2a8', w / 2 - 12, h * 0.55, 8, 5);
    fill('#9aa2a8', w / 2 + 4, h * 0.55, 8, 5);
  });

  region(TOWN_SIGN.scale, (w, h) => {
    fill('#f1efe6', 0, 0, w, h);
    frame(w, h, '#b3261e', 4, 3);
    if (en) {                     // a name
      text('公 平 秤', w / 2, 25, 28, '#b3261e', 900, w - 24);
      latin(EN.scale, w / 2, 48, 15, '#b3261e', 800, w - 24);
    } else text('公 平 秤', w / 2, h / 2 + 2, 42, '#b3261e', 900, w - 24);
  });
  region(TOWN_SIGN.ticket, (w, h) => {
    fill('#1f4f8a', 0, 0, w, h);
    if (en) {                     // a name
      text('售 票 处', w / 2, 24, 28, '#f2efe2', 900, w - 24);
      latin(EN.ticket, w / 2, 48, 16, '#f2efe2', 800, w - 24);
    } else text('售 票 处', w / 2, h / 2 + 2, 40, '#f2efe2', 900, w - 24);
  });

  // The bus stop's plate: the stop's name, the route, and the rule under it that such plates have.
  region(TOWN_SIGN.stop, (w, h) => {
    fill('#f1efe6', 0, 0, w, h);
    fill('#1f4f8a', 0, 0, w, 40);
    if (en) {                     // the stop's name, and under it what the plate tells: a notice
      text('汽车站', w / 2, 14, 19, '#f2efe2', 900, w - 12);
      latin(EN.stop, w / 2, 31, 11, '#f2efe2', 800, w - 10);
      latin('13', w / 2, 66, 36, '#b3261e', 800, w - 12);
      latin('to County town', w / 2, 96, 14, '#23211e', 700, w - 10);
      latin('last bus 17:40', w / 2, 115, 14, '#23211e', 700, w - 10);
      return;
    }
    text('汽车站', w / 2, 21, 26, '#f2efe2', 900, w - 12);
    text('13路', w / 2, 66, 34, '#b3261e', 900, w - 12);
    text('开往 县城', w / 2, 96, 17, '#23211e', 700, w - 12);
    text('末班 17:40', w / 2, 116, 15, '#23211e', 700, w - 12);
  });

  region(TOWN_SIGN.cross, (w, h) => {
    fill('#eceae2', 0, 0, w, h);
    fill(CROSS_GREEN, w / 2 - 6, 12, 12, 26);
    fill(CROSS_GREEN, w / 2 - 13, 19, 26, 12);
    if (en) latin(EN.cross, w / 2, h - 13, 11.5, '#c0281f', 800, w - 6);          // what the box holds: a notice
    else text('药箱', w / 2, h - 13, 15, '#c0281f', 900);
  });

  region(TOWN_SIGN.stripes, (w, h) => {
    const bands = ['#ece8da', '#b3261e', '#ece8da', '#1f4f8a'];
    for (let y = 0, i = 0; y < h; y += 8, i++) fill(bands[i % 4], 0, y, w, 8);
    for (let x = 0; x < w; x += 4) fill('rgba(0,0,0,0.08)', x, 0, 1, h);
  });

  region(TOWN_SIGN.archName, (w, h) => {
    fill('#10233c', 0, 0, w, h);
    frame(w, h, '#d9b24a', 6, 5);
    if (en) {                     // a name
      ['红', '星', '镇'].forEach((ch, i) => text(ch, 82 + i * 110, 50, 72, '#f0cf6a'));
      latin(EN.archName, w / 2, 102, 25, '#f0cf6a', 800, w - 50);
    } else ['红', '星', '镇'].forEach((ch, i) => text(ch, 82 + i * 110, h / 2 + 4, 92, '#f0cf6a'));
  });

  // A board of tools: the painted outline of each tool stays where the tool hung.
  region(TOWN_SIGN.tools, (w, h) => {
    fill('#8a7556', 0, 0, w, h);
    for (let y = 10; y < h; y += 14) for (let x = 10; x < w; x += 14) fill('rgba(40,30,20,0.5)', x, y, 2, 2);
    const steel = '#c5ccd0';
    for (let i = 0; i < 6; i++) {                                    // a row of spanners, growing
      const x = 22 + i * 24;
      const len = 44 + i * 9;
      fill(steel, x - 2.5, 14, 5, len);
      g.fillStyle = steel;
      g.beginPath(); g.arc(x, 14, 7, 0, Math.PI * 2); g.fill();
      g.beginPath(); g.arc(x, 14 + len, 6, 0, Math.PI * 2); g.fill();
      fill('#8a7556', x - 2.5, 6, 5, 7);
    }
    fill('#5c3d2a', 182, 18, 9, 70);                                 // a hammer
    fill(steel, 168, 12, 38, 14);
    fill('#b3261e', 218, 30, 8, 46);                                 // two screwdrivers
    fill(steel, 220.5, 76, 3, 34);
    fill('#d9a52a', 236, 30, 8, 40);
    fill(steel, 238.5, 70, 3, 30);
    g.strokeStyle = steel; g.lineWidth = 4;                          // a hacksaw
    g.strokeRect(24, 96, 96, 20);
    fill('#1f4f8a', 120, 98, 26, 16);
  });

  region(TOWN_SIGN.tape, (w, h) => {
    fill('#ece8da', 0, 0, w, h);
    g.fillStyle = '#c0281f';
    for (let x = -h; x < w + h; x += 44) {
      g.beginPath();
      g.moveTo(x, h); g.lineTo(x + 22, h); g.lineTo(x + 22 + h, 0); g.lineTo(x + h, 0);
      g.closePath(); g.fill();
    }
  });

  region(TOWN_SIGN.roster, (w, h) => {
    fill('#ece8da', 0, 0, w, h);
    if (en) latin(EN.roster, w / 2, 14, 14, '#23211e', 800);                      // the form's heading: a notice
    else text('登 记 表', w / 2, 14, 16, '#23211e', 900);
    for (let y = 28; y < h - 4; y += 11) fill('rgba(30,60,120,0.45)', 8, y, w - 16, 1);
    for (const x of [60, 130, 196]) fill('rgba(30,60,120,0.45)', x, 26, 1, h - 30);
    for (let k = 0; k < 4; k++) {                                    // the lines somebody has filled in
      g.strokeStyle = 'rgba(20,20,60,0.8)'; g.lineWidth = 1.5;
      g.beginPath();
      let x = 12; const y = 34 + k * 11;
      g.moveTo(x, y);
      while (x < 50 + rnd() * 120) { x += 4 + rnd() * 6; g.lineTo(x, y + (rnd() - 0.5) * 6); }
      g.stroke();
    }
  });

  region(TOWN_SIGN.poster, (w, h) => {
    fill('#d9d2ba', 8, 6, w - 16, h - 12);
    if (en) latin(EN.poster, w / 2, 34, 25, '#b3261e', 800);                      // a notice
    else text('招 租', w / 2, 34, 26, '#b3261e', 900);
    for (let y = 58; y < h - 22; y += 12) fill('rgba(40,40,40,0.55)', 20, y, w - 40 - rnd() * 30, 3);
    g.globalCompositeOperation = 'destination-out';                  // torn at a corner
    g.beginPath(); g.moveTo(w, h); g.lineTo(w - 46, h); g.lineTo(w, h - 52); g.closePath(); g.fill();
    g.globalCompositeOperation = 'source-over';
  });

  if (!more.yard) return signs;
  // ---- the bus yard's ----
  region(YARD_SIGN.toBuses, (w, h) => {
    fill('#1f4f8a', 0, 0, w, h);
    frame(w, h, '#f2efe2', 4, 2);
    if (en) {                     // a name
      text('发车场', w / 2 - 12, 25, 25, '#f2efe2', 900, w - 40);
      latin(EN.toBuses, w / 2 - 8, 48, 12, '#f2efe2', 800, w - 30);
    } else text('发车场', w / 2 - 12, h / 2 + 2, 32, '#f2efe2', 900, w - 38);
    g.fillStyle = '#ffd76a';                         // an arrow down: through this door
    g.beginPath();
    g.moveTo(w - 21, 18); g.lineTo(w - 15, 18); g.lineTo(w - 15, 34); g.lineTo(w - 9, 34); g.lineTo(w - 18, 46); g.lineTo(w - 27, 34); g.lineTo(w - 21, 34);
    g.closePath(); g.fill();
  });
  // Painted on a wall years ago, red on nothing, and worn: the plaster shows through.
  region(YARD_SIGN.slogan, (w, h) => {
    if (en) latin(EN.slogan, w / 2, h / 2 + 1, 17, '#a5281f', 800, w - 8);        // a sentence
    else text('安全行车 · 平安到家', w / 2, h / 2 + 1, 27, '#a5281f', 900, w - 8);
    g.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 46; i++) fill('rgba(0,0,0,0.8)', rnd() * w, rnd() * h, 1 + rnd() * 5, 1 + rnd() * 1.6);
    g.globalCompositeOperation = 'source-over';
  });
  region(YARD_SIGN.duty, (w, h) => {
    fill('#f1efe6', 0, 0, w, h);
    frame(w, h, '#1f4f8a', 3, 2);
    if (en) {                     // a name
      text('值班室', w / 2, 18, 19, '#1f4f8a', 900, w - 14);
      latin(EN.duty, w / 2, 36, 11, '#1f4f8a', 800, w - 14);
    } else text('值班室', w / 2, h / 2 + 2, 28, '#1f4f8a', 900, w - 14);
  });
  for (let i = 1; i <= 6; i++) {                     // road paint, worn thin by wheels
    region(YARD_SIGN[`bay${i}`], (w, h) => {
      g.save();
      g.scale(1, 1.5);                               // drawn out, as numbers on a road are
      text(String(i), w / 2, h / 3 + 1, 40, '#d6d3c4', 900, w - 2);
      g.restore();
      g.globalCompositeOperation = 'destination-out';
      for (let k = 0; k < 16; k++) fill('rgba(0,0,0,0.75)', rnd() * w, rnd() * h, 1 + rnd() * 4, 1 + rnd() * 2);
      g.globalCompositeOperation = 'source-over';
    });
  }

  return signs;
}

/** The whole atlas, painted at once. */
export function paintTownSigns(lang = 'zh') {
  const signs = townSigns(lang);
  signs.next(Infinity);
  return signs.canvas;
}

/** The regions of the arena's atlas that hang in the town with words on them. */
export const ARENA_WORDS = ['survivors', 'quarantine', 'keepShut', 'busDest'];

/**
 * Paint the four regions of the arena's atlas that hang in the town in English, on the arena's
 * own canvas, in the hand each was painted in (src/world.js: three passes of a spray can; block
 * letters between two yellow lines; the lamps of a bus's board).
 * @param {CanvasRenderingContext2D} g  the 2D context of the arena's atlas
 * @returns {Array<{x, y, pixels}>|null} what stood there, for putBack(); null when this canvas
 *   cannot hand its pixels out (then nothing was painted)
 */
export function arenaInEnglish(g) {
  if (!g || typeof g.getImageData !== 'function' || typeof g.putImageData !== 'function') return null;
  const kept = [];
  for (const id of ARENA_WORDS) {
    const [x, y, w, h] = SIGN[id];
    const pixels = g.getImageData(x, y, w, h);
    if (!pixels || !pixels.data) { putBack(g, kept); return null; }
    kept.push({ x, y, pixels });
  }
  const rnd = mulberry32(7723);
  const word = (id) => SIGN_WORDS.find((s) => s.atlas === 'arena' && s.id === id).en;
  const latin = (str, x, y, px, color, weight, maxWidth) => {
    g.font = `${weight} ${px}px ${LATIN_FONT}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = color;
    g.fillText(str, x, y, maxWidth);
  };
  const spray = (str, x, y, px, rgb, maxWidth) => {
    g.shadowColor = `rgba(${rgb},0.9)`;
    g.shadowBlur = px * 0.08;
    for (let i = 0; i < 3; i++) latin(str, x + (rnd() - 0.5) * 3, y + (rnd() - 0.5) * 3, px, `rgba(${rgb},0.95)`, 800, maxWidth);
    g.shadowBlur = 0;
  };
  const region = (id, draw) => {
    const [x, y, w, h] = SIGN[id];
    g.save();
    g.translate(x, y);
    g.beginPath();
    g.rect(0, 0, w, h);
    g.clip();
    g.clearRect(0, 0, w, h);
    draw(w, h);
    g.restore();
  };
  region('survivors', (w, h) => spray(word('survivors'), w / 2, h / 2, 50, '226,222,208', 440));
  region('keepShut', (w, h) => spray(word('keepShut'), w / 2, h / 2, 38, '226,222,208', 496));
  region('quarantine', (w, h) => {
    g.fillStyle = '#d8c23a';
    g.fillRect(0, 4, w, 5);
    g.fillRect(0, h - 9, w, 5);
    latin(word('quarantine'), w / 2, h / 2 + 1, 38, '#e2ddc8', 800, 488);
  });
  region('busDest', (w, h) => {
    g.fillStyle = '#07080a';
    g.fillRect(0, 0, w, h);
    latin(word('busDest'), w / 2, h / 2 + 2, 36, '#ffb020', 700, 236);
    g.fillStyle = 'rgba(7,8,10,0.55)';
    for (let yy = 0; yy < h; yy += 4) g.fillRect(0, yy, w, 1.5);       // LED rows
    for (let xx = 0; xx < w; xx += 4) g.fillRect(xx, 0, 1.5, h);
  });
  return kept;
}

/** Put back what arenaInEnglish() painted over: the arena's atlas is as it was, pixel for pixel. */
export function putBack(g, kept) {
  for (const k of kept || []) g.putImageData(k.pixels, k.x, k.y);
}
