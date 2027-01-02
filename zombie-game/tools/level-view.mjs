// Prints a campaign level from above, as text, and the numbers of its lint.
//
//   node tools/level-view.mjs <level id> [--yard] [--form <a-b>]     e.g. node tools/level-view.mjs c1-oldstreet
//
// --yard: the level's form with the bus yard (the module's LEVEL_YARD), the one the game plays; without
// it the form that ends in the waiting hall (CONFIG.campaign.yard says which form a run plays). With
// --tracks the form is the one the run was played on, by its own settings: the flag is not needed.
// --form: a level whose way comes in several forms (src/campaign/level.js, forms) in one of them; without it as it is
// written, which is the first. With --tracks it is the run's own. The lint goes through all of them either way, and
// the last lines give the numbers of each.
// The level is src/campaign/levels/<id>.js. The view is 2 m to a character with north to the
// right, so the way through reads from left to right; x runs down the page, west at the top.
//   #  solid          .  open ground       ~  water        :  the walk from the start to the end
//   z  Stander spot   +  item spot         W  gun spot     o  drum spot
// A wall half a metre thick does not always show at this scale: the data is the layout, and the
// print is a picture of it. The tool ends with status 1 when the lint fails, so it can gate a build.
//
// And a run drawn over the level, as a picture:
//
//   node tools/level-view.mjs <level id> [--yard] --tracks <run.json> --out <file.svg|file.png>
//        [--z <from>,<to>] [--x <from>,<to>] [--from <s>] [--to <s>] [--every <s>] [--scale <px a metre>]
//
//   --tracks  a run file of tools/campaign-sim.mjs: its `squad` holds where the player and each
//             companion stood every half second. The level is drawn from above with north to the
//             right, as the text view: the solids grey, a lamp post a dot, the shelters blue, the
//             doors orange (as the level starts: shut), the tables brown, a chain's standing
//             place and an event's box as crosses in a ring of squad.clear metres. Over it the
//             tracks: the player black, zhou amber, hui green, shitou blue. Every `--every`
//             seconds (10) the four as dots joined to the player, the player's dot with the
//             line of fire as a wedge (squad.lane) and the run's seconds beside it. A placing
//             ('campaign:squad:placed') is a dashed line from where the companion stood to
//             where it was put, with a P. Under the picture: what the run counted of each.
//   --out     .svg is written as it is; .png is the same picture drawn by the tools' browser
//   --z, --x  the part of the level to draw, in metres (all of it if absent)
//   --from, --to  the part of the run to draw, in seconds since the run was entered
//   --scale   pixels a metre (6 for a whole level, 24 where --z cuts a part out)
// With --tracks the text view and the lint are left out, and the status is 0.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { CONFIG } from '../src/config.js';
import { compileLevel, createLevelNav, formsOf, lintLevel, longestSight, traceWalk } from '../src/campaign/level.js';

const USAGE = 'usage: node tools/level-view.mjs <level id> [--yard] [--form <a-b>] [--tracks <run.json> --out <file.svg|file.png> [--z a,b] [--x a,b] [--from s] [--to s] [--every s] [--scale px]]';
const LEVELS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'campaign', 'levels');
const refuse = (message) => { console.error(`${message}\n${USAGE}`); process.exit(2); };

const args = process.argv.slice(2).filter((a) => a !== '--yard');
const FLAGS = ['--form', '--tracks', '--out', '--z', '--x', '--from', '--to', '--every', '--scale'];
const opt = {};
for (let i = 1; i < args.length; i += 2) {
  if (!FLAGS.includes(args[i]) || i + 1 >= args.length) refuse(`"${args[i]}" is not understood`);
  opt[args[i].slice(2)] = args[i + 1];
}
if (args.length < 1 || args[0].startsWith('-')) refuse('one level id is needed');
if (Object.keys(opt).some((name) => name !== 'form') && !(opt.tracks && opt.out)) refuse('a picture needs --tracks and --out');
// The id becomes a file name: it must be a name and nothing more.
if (!/^[a-z0-9][a-z0-9-]*$/.test(args[0])) refuse(`"${args[0]}" is not a level id`);
const file = path.join(LEVELS, `${args[0]}.js`);
if (!fs.existsSync(file)) {
  const known = fs.readdirSync(LEVELS).filter((name) => name.endsWith('.js')).map((name) => name.slice(0, -3));
  refuse(`no level "${args[0]}"; there ${known.length === 1 ? 'is' : 'are'}: ${known.join(', ')}`);
}
const forms = await import(pathToFileURL(file).href);
const played = opt.tracks && fs.existsSync(opt.tracks) ? JSON.parse(fs.readFileSync(opt.tracks, 'utf8')) : null;
const asked = played ? (played.set || []).find(([what]) => what.endsWith('.yard')) : null;
const inYard = played ? Number(asked ? asked[1] : CONFIG.campaign.yard) > 0 : process.argv.includes('--yard');
const LEVEL = inYard ? forms.LEVEL_YARD : forms.LEVEL;
if (!LEVEL) refuse(`the level "${args[0]}" has no form with a bus yard`);
const ALL = formsOf(LEVEL);
const form = (played && played.end && played.end.form) || opt.form || null;
if (form && !ALL.includes(form)) refuse(ALL.length ? `the level "${args[0]}" has no form "${form}"; there are: ${ALL.join(', ')}` : `the level "${args[0]}" has one form only`);
const OF = form ? { form } : {};

const CHAR = 2;         // metres to a character
const RULER = 20;       // a tick on the z ruler every 20 m

/** The top view of a level whose doors stand open, as lines of text. */
function topView(data) {
  const level = compileLevel(data, { ...OF, doors: 'open' });
  const B = level.bounds;
  const nav = createLevelNav(level);
  const end = level.route.filter((p) => !p.optional).pop();
  nav.updateTarget(end.x, end.z);

  const marks = new Map();
  const key = (x, z) => `${Math.floor((x - B.minX) / CHAR)},${Math.floor((z - B.minZ) / CHAR)}`;
  for (const p of level.spots.dormant) marks.set(key(p.x, p.z), 'z');
  for (const p of level.spots.item) marks.set(key(p.x, p.z), '+');
  for (const p of level.spots.weapon) marks.set(key(p.x, p.z), 'W');
  for (const p of level.spots.drum) marks.set(key(p.x, p.z), 'o');
  // The walk has a point every half metre; one in four is enough for a character of 2 m. A spot
  // on the walk keeps its own letter.
  traceWalk(level, nav).points.forEach((p, i) => { if (i % 4 === 0 && !marks.has(key(p[0], p[1]))) marks.set(key(p[0], p[1]), ':'); });

  const water = level.colliders.filter((c) => c.tag === 'water');
  const across = Math.ceil((B.maxZ - B.minZ) / CHAR);      // characters in a line: the level's length
  const down = Math.ceil((B.maxX - B.minX) / CHAR);        // lines: the level's width
  const lines = [];
  for (let gx = 0; gx < down; gx++) {
    let line = '';
    for (let gz = across - 1; gz >= 0; gz--) {             // the south end on the left
      const x0 = B.minX + gx * CHAR;
      const z0 = B.minZ + gz * CHAR;
      // A character stands for four cells of the path grid: open ground when at least two are.
      let open = 0;
      for (const [dx, dz] of [[0.5, 0.5], [1.5, 0.5], [0.5, 1.5], [1.5, 1.5]]) if (nav.isWalkable(x0 + dx, z0 + dz)) open++;
      const wet = water.some((c) => x0 + 1 > c.minX && x0 + 1 < c.maxX && z0 + 1 > c.minZ && z0 + 1 < c.maxZ);
      line += open >= 2 ? (marks.get(`${gx},${gz}`) || '.') : wet ? '~' : '#';
    }
    lines.push(`x ${String(B.minX + gx * CHAR).padStart(4)}  ${line}`);
  }
  let labels = '';
  let ticks = '';
  for (let i = 0; i < across; i++) {
    const z = B.maxZ - i * CHAR;
    if (z % RULER === 0) labels = labels.padEnd(i) + String(z);
    ticks += z % RULER === 0 ? '|' : ' ';
  }
  return [`z (m): ${labels}`, `        ${ticks}`, ...lines];
}

/**
 * A run drawn over the level from above, as SVG text. North is to the right and west at the top,
 * as in the text view: a place (x, z) is drawn at ((maxZ - z), (x - minX)) metres.
 */
async function tracksView(data, run, o) {
  const { CONFIG } = await import('../src/config.js');
  const K = CONFIG.campaign.squad;
  const level = compileLevel(data, OF);
  const B = level.bounds;
  const pair = (text, lo, hi) => { if (!text) return [lo, hi]; const [a, b] = text.split(',').map(Number); return [Math.min(a, b), Math.max(a, b)]; };
  const [z0, z1] = pair(o.z, B.minZ, B.maxZ);
  const [x0, x1] = pair(o.x, B.minX, B.maxX);
  const k = Number(o.scale) || (o.z ? 24 : 6);
  const t0 = Number(o.from) || 0;
  const t1 = o.to === undefined ? Infinity : Number(o.to);
  const every = Number(o.every) || 10;
  const W = (z1 - z0) * k;
  const H = (x1 - x0) * k;
  const X = (z) => ((z1 - z) * k).toFixed(1);                // north to the right
  const Y = (x) => ((x - x0) * k).toFixed(1);
  const inside = (x, z) => x >= x0 && x <= x1 && z >= z0 && z <= z1;
  const rect = (c, more) => `<rect x="${X(c.maxZ)}" y="${Y(c.minX)}" width="${((c.maxZ - c.minZ) * k).toFixed(1)}" height="${((c.maxX - c.minX) * k).toFixed(1)}" ${more}/>`;
  const COLOUR = { you: '#111111', zhou: '#d98a00', hui: '#12a150', shitou: '#0a7fd0' };
  const squad = run.squad || [];
  const out = [];
  out.push(`<rect width="${W.toFixed(0)}" height="${(H + 22 + 16 * (squad.length + 1)).toFixed(0)}" fill="#f6f3ec"/>`);
  out.push(`<g clip-path="url(#field)">`);
  for (const zone of level.zones) if (zone.mood === 'safe') out.push(rect(zone, 'fill="#dbe9f6"'));
  for (const c of level.colliders) {
    if (!c.solid || c.active === false || (c.tag || '').startsWith('door:')) continue;
    if (c.tag === 'lamp') { out.push(`<circle cx="${X((c.minZ + c.maxZ) / 2)}" cy="${Y((c.minX + c.maxX) / 2)}" r="${Math.max(1.5, 0.15 * k).toFixed(1)}" fill="#777"/>`); continue; }
    out.push(rect(c, `fill="${c.tag === 'water' ? '#b9d3df' : c.tag === 'out' || c.tag === 'wall' || c.tag === 'building' ? '#8b8f96' : '#b4b0a6'}"`));
  }
  for (const d of level.dress) {
    if (d.use !== 'table' || !Number.isFinite(d.x)) continue;
    const along = d.face === 'e' || d.face === 'w';
    const w = (along ? d.d : d.w) / 2; const h = (along ? d.w : d.d) / 2;
    out.push(rect({ minX: d.x - w, maxX: d.x + w, minZ: d.z - h, maxZ: d.z + h }, 'fill="#9c6b3f"'));
  }
  for (const id of Object.keys(level.doors)) {
    const d = level.doors[id];
    out.push(rect({ minX: d.r[0], minZ: d.r[1], maxX: d.r[2], maxZ: d.r[3] }, 'fill="none" stroke="#e2711d" stroke-width="2"'));
    out.push(`<text x="${X(d.r[1])}" y="${(Number(Y(d.r[0])) - 4).toFixed(1)}" fill="#b4530d" font-size="11">${id}</text>`);
  }
  const things = [];
  for (const id of Object.keys(level.doors)) if (level.doors[id].chain) things.push({ ...level.doors[id].chain.stand, name: 'chain' });
  for (const e of level.events) things.push({ x: e.x, z: e.z, name: e.kind });
  for (const t of things) {
    out.push(`<circle cx="${X(t.z)}" cy="${Y(t.x)}" r="${(K.clear * k).toFixed(1)}" fill="none" stroke="#b4530d" stroke-dasharray="3 3"/>`);
    out.push(`<path d="M${X(t.z + 0.25)},${Y(t.x - 0.25)} L${X(t.z - 0.25)},${Y(t.x + 0.25)} M${X(t.z + 0.25)},${Y(t.x + 0.25)} L${X(t.z - 0.25)},${Y(t.x - 0.25)}" stroke="#b4530d" stroke-width="1.5"/>`);
    out.push(`<text x="${(Number(X(t.z)) + 5).toFixed(1)}" y="${(Number(Y(t.x)) - 5).toFixed(1)}" fill="#b4530d" font-size="11">${t.name}</text>`);
  }
  // The tracks.
  const part = (track) => track.filter((p) => p[0] >= t0 && p[0] <= t1);
  for (const m of squad) {
    out.push(`<polyline fill="none" stroke="${COLOUR[m.id] || '#888'}" stroke-width="${m.id === 'you' ? 2 : 1.3}" opacity="0.85" points="${part(m.track).map((p) => `${X(p[2])},${Y(p[1])}`).join(' ')}"/>`);
  }
  // The placings: from where it stood to where it was put.
  let placings = 0;
  for (const [t, name, e] of run.events || []) {
    if (name !== 'campaign:squad:placed' || t < t0 || t > t1) continue;
    placings += 1;
    out.push(`<line x1="${X(e.from.z)}" y1="${Y(e.from.x)}" x2="${X(e.z)}" y2="${Y(e.x)}" stroke="${COLOUR[e.who] || '#888'}" stroke-width="1.5" stroke-dasharray="6 4"/>`);
    out.push(`<text x="${(Number(X(e.z)) + 4).toFixed(1)}" y="${(Number(Y(e.x)) + 4).toFixed(1)}" fill="${COLOUR[e.who] || '#888'}" font-size="12" font-weight="bold">P ${t.toFixed(0)} s</text>`);
  }
  // Every `every` seconds: the four, joined to the player; the player's line of fire.
  const you = squad.length ? squad[0].track : [];
  const tan = Math.tan((K.lane.angle * Math.PI) / 180);
  let shown = 0;
  for (let i = 0; i < you.length; i++) {
    const p = you[i];
    if (p[0] < t0 || p[0] > t1 || Math.round(p[0] * 2) % Math.round(every * 2) !== 0 || !inside(p[1], p[2])) continue;
    shown += 1;
    if (p.length > 3) {
      const ax = -Math.sin(p[3]); const az = -Math.cos(p[3]);
      const L = K.lane.length;
      const ex = p[1] + ax * L; const ez = p[2] + az * L;
      const sx = -az * L * tan; const sz = ax * L * tan;
      out.push(`<path d="M${X(p[2])},${Y(p[1])} L${X(ez + sz)},${Y(ex + sx)} L${X(ez - sz)},${Y(ex - sx)} Z" fill="#d33" opacity="0.13"/>`);
    }
    for (const m of squad) {
      const q = m.track[i];
      if (!q) continue;
      if (m.id !== 'you') out.push(`<line x1="${X(p[2])}" y1="${Y(p[1])}" x2="${X(q[2])}" y2="${Y(q[1])}" stroke="#666" stroke-width="0.7"/>`);
      out.push(`<circle cx="${X(q[2])}" cy="${Y(q[1])}" r="${Math.max(2.5, 0.4 * k * (o.z ? 1 : 0.6)).toFixed(1)}" fill="${COLOUR[m.id] || '#888'}" opacity="0.9"/>`);
    }
    out.push(`<text x="${(Number(X(p[2])) + 6).toFixed(1)}" y="${(Number(Y(p[1])) - 6).toFixed(1)}" fill="#333" font-size="11">${p[0].toFixed(0)} s</text>`);
  }
  out.push('</g>');
  // The ruler: z every 20 m (every 5 m in a part).
  const tick = o.z ? 5 : 20;
  for (let z = Math.ceil(z0 / tick) * tick; z <= z1; z += tick) {
    out.push(`<line x1="${X(z)}" y1="${H.toFixed(1)}" x2="${X(z)}" y2="${(H + 5).toFixed(1)}" stroke="#333"/><text x="${X(z)}" y="${(H + 16).toFixed(1)}" fill="#333" font-size="11" text-anchor="middle">z ${z}</text>`);
  }
  let y = H + 34;
  out.push(`<text x="6" y="${y}" fill="#111" font-size="12">${data.id || args[0]}${form ? ` ${form}` : ''}, seed ${run.seed} ${run.page} ${run.bot}: ${run.end.state} with ${Number(run.clock).toFixed(1)} s on the clock; north is to the right, 1 m = ${k} px; x ${x0} to ${x1}, z ${z0} to ${z1}; the four every ${every} s, the red wedge is the player's line of fire (${K.lane.angle} degrees to a side, ${K.lane.length} m); ${placings} placing${placings === 1 ? '' : 's'} drawn</text>`);
  for (const m of squad) {
    y += 16;
    const told = m.seconds
      ? `${m.slot}: slot ${m.seconds.slot.toFixed(0)} s, sprint ${m.seconds.sprint.toFixed(0)} s, lost ${m.seconds.placed.toFixed(1)} s; placed ${m.placed}; farthest ${m.farthest.toFixed(1)} m; shortened the player's step in ${m.shortened} frames; in the line of fire ${m.lane.toFixed(1)} s; in a solid or beyond a shut door ${m.walled.toFixed(1)} s; nearer than ${K.keep} m to the player ${m.close.toFixed(2)} s`
      : 'the player';
    out.push(`<rect x="6" y="${y - 9}" width="14" height="4" fill="${COLOUR[m.id] || '#888'}"/><text x="26" y="${y}" fill="#111" font-size="12">${m.id} (${told})</text>`);
  }
  const height = y + 8;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W.toFixed(0)}" height="${height.toFixed(0)}" font-family="sans-serif"><defs><clipPath id="field"><rect width="${W.toFixed(0)}" height="${H.toFixed(0)}"/></clipPath></defs>${out.join('')}</svg>`;
  return { svg, width: Math.ceil(W), height: Math.ceil(height), shown };
}

if (opt.tracks) {
  const run = JSON.parse(fs.readFileSync(opt.tracks, 'utf8'));
  if (!run.squad || !run.squad.length) refuse(`${opt.tracks} holds no tracks (its \`squad\` is empty)`);
  const view = await tracksView(LEVEL, run, opt);
  if (opt.out.endsWith('.png')) {
    // The same picture through the tools' own browser: a page that is the SVG and nothing else.
    const { launchBrowser } = await import('./lib/browser.mjs');
    const browser = await launchBrowser();
    try {
      const page = await browser.newPage({ viewport: { width: view.width, height: view.height } });
      await page.setContent(`<body style="margin:0">${view.svg}</body>`);
      await page.screenshot({ path: opt.out, clip: { x: 0, y: 0, width: view.width, height: view.height } });
    } finally {
      await browser.close();
    }
  } else {
    fs.writeFileSync(opt.out, view.svg);
  }
  console.log(`${opt.out}: ${view.width} x ${view.height} px, the squad at ${view.shown} moments`);
  process.exit(0);
}

console.log(topView(LEVEL).join('\n'));

const one = (n) => (n === null ? 'none' : (Math.round(n * 10) / 10).toFixed(1));
const result = lintLevel(LEVEL);
const s = result.stats;
console.log('');
if (s) {
  // The same sight test with every door shut: what a player sees before the gate opens.
  const shut = compileLevel(LEVEL, { doors: 'shut' });
  const shutSight = longestSight(shut, createLevelNav(shut));
  const c = s.counts;
  console.log(`level ${s.id}: ${s.size.x} x ${s.size.z} m, ${c.sectors} sectors, ${c.zones} zones`);
  console.log(`walkable cells: ${s.walkable} of ${s.cells}; pinch cells: ${s.pinch}; with no path to the end: ${s.unreachable}; in no zone: ${s.noZone}`);
  const named = s.gaps.filter((g) => g.waived);
  console.log(`gaps under 3 m: ${s.gaps.length}${s.gaps.length ? `, ${named.length === s.gaps.length ? 'all' : named.length} named by the level (${s.gaps.map((g) => +g.width.toFixed(2)).join(', ')} m)` : ''}`);
  console.log(`path, start to end: ${one(s.pathMetres)} m (the walk a body takes: ${one(s.walkMetres)} m)`);
  console.log(`route legs: ${s.legs.map((leg) => `${leg.to} ${one(leg.metres)}`).join(', ')} m`);
  console.log(`spawn room at ${s.places} places every 5 m of the walk, 40 m from both ends: fewer than 8 hidden cells ahead at ${s.fewAhead}, behind at ${s.fewBehind}; the least ahead ${s.minAhead}, behind ${s.minBehind}`);
  console.log(`longest sight line, doors open: ${one(s.sight.metres)} m from (${s.sight.from}) to (${s.sight.to}); doors shut: ${one(shutSight.metres)} m from (${shutSight.from}) to (${shutSight.to}); allowed ${s.sight.max} m${s.sight.allowed.length ? `, and between ${s.sight.allowed.length} pairs of zones up to ${Math.max(...s.sight.allowed.map((w) => w.max))} m` : ''}`);
  console.log(`short cuts: a route point costs ${one(s.shortCut.worstLeg)} m at most; the nearest entry yard is ${one(s.shortCut.entryDetour)} m off the route`);
  console.log(`solids ${c.solids}, doors ${c.doors}, props ${c.props}, lamps ${c.lamps}: ${c.colliders} colliders`);
  console.log(`spots: Standers ${c.dormant}, items ${c.item}, guns ${c.weapon}, drums ${c.drum}, hold ${c.hold}, entry ${c.entry}`);
  if (ALL.length) console.log(`forms: the level as it is written is ${ALL[0]}, and the numbers above are its`);
  for (const id of Object.keys(s.forms)) {
    const f = s.forms[id];
    console.log(`form ${id}: path ${one(f.pathMetres)} m, walkable ${f.walkable}, longest sight ${one(f.sight.metres)} m, short cuts ${one(f.shortCut.worstLeg)} m at most, the least spawn room ahead ${f.minAhead}, behind ${f.minBehind}`);
  }
  for (const id of Object.keys(s.variants)) console.log(`variant ${id}: walkable ${s.variants[id].walkable}, path ${one(s.variants[id].pathMetres)} m`);
}
if (result.ok) {
  console.log('lint: passed');
} else {
  console.log(`lint: FAILED, ${result.errors.length} fault${result.errors.length === 1 ? '' : 's'}`);
  for (const message of result.errors) console.log(`  ${message}`);
  process.exit(1);
}
