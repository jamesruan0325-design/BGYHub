// Prints a campaign level from above, as text, and the numbers of its lint.
//
//   node tools/level-view.mjs <level id>          e.g. node tools/level-view.mjs c1-oldstreet
//
// The level is src/campaign/levels/<id>.js. The view is 2 m to a character with north to the
// right, so the way through reads from left to right; x runs down the page, west at the top.
//   #  solid          .  open ground       ~  water        :  the walk from the start to the end
//   z  Stander spot   +  item spot         W  gun spot     o  drum spot
// A wall half a metre thick does not always show at this scale: the data is the layout, and the
// print is a picture of it. The tool ends with status 1 when the lint fails, so it can gate a build.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { compileLevel, createLevelNav, lintLevel, longestSight, traceWalk } from '../src/campaign/level.js';

const USAGE = 'usage: node tools/level-view.mjs <level id>';
const LEVELS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'campaign', 'levels');
const refuse = (message) => { console.error(`${message}\n${USAGE}`); process.exit(2); };

const args = process.argv.slice(2);
if (args.length !== 1 || args[0].startsWith('-')) refuse('one level id is needed');
// The id becomes a file name: it must be a name and nothing more.
if (!/^[a-z0-9][a-z0-9-]*$/.test(args[0])) refuse(`"${args[0]}" is not a level id`);
const file = path.join(LEVELS, `${args[0]}.js`);
if (!fs.existsSync(file)) {
  const known = fs.readdirSync(LEVELS).filter((name) => name.endsWith('.js')).map((name) => name.slice(0, -3));
  refuse(`no level "${args[0]}"; there ${known.length === 1 ? 'is' : 'are'}: ${known.join(', ')}`);
}
const { LEVEL } = await import(pathToFileURL(file).href);

const CHAR = 2;         // metres to a character
const RULER = 20;       // a tick on the z ruler every 20 m

/** The top view of a level whose doors stand open, as lines of text. */
function topView(data) {
  const level = compileLevel(data, { doors: 'open' });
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
  for (const id of Object.keys(s.variants)) console.log(`variant ${id}: walkable ${s.variants[id].walkable}, path ${one(s.variants[id].pathMetres)} m`);
}
if (result.ok) {
  console.log('lint: passed');
} else {
  console.log(`lint: FAILED, ${result.errors.length} fault${result.errors.length === 1 ? '' : 's'}`);
  for (const message of result.errors) console.log(`  ${message}`);
  process.exit(1);
}
