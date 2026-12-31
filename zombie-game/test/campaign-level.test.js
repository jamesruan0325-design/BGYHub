// Unit tests for the campaign's level compiler and lint (src/campaign/level.js), and the lint
// of chapter 1 itself (src/campaign/levels/c1-oldstreet.js). Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { CONFIG } from '../src/config.js';
import { compileLevel, placeOnRound, createLevelNav, lintLevel, longestSight, traceWalk } from '../src/campaign/level.js';
import { LEVEL } from '../src/campaign/levels/c1-oldstreet.js';

// ---- helpers ------------------------------------------------------------------------------

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const CJK = /[\u2e80-\u9fff\uff00-\uffef]/;
const near = (actual, expected, what) => assert.ok(Math.abs(actual - expected) < 0.05, `${what}: ${actual}, expected ${expected}`);

/** The lint of chapter 1 with one fault planted in a copy of its data. */
function planted(edit) {
  const data = structuredClone(LEVEL);
  edit(data);
  return lintLevel(data);
}

/** The solid of a level's data with exactly this rectangle. */
function solidAt(data, r) {
  const found = data.solids.find((s) => s.r.join() === r.join());
  assert.ok(found, `the level has no solid [${r.join(', ')}]: the test plants its fault in a solid that is gone`);
  return found;
}

/** Asserts that a failed lint holds a message of the rule that says every one of `parts`. */
function failsWith(result, rule, parts) {
  assert.equal(result.ok, false, 'the lint passed a level with a planted fault');
  const ofRule = result.errors.filter((message) => message.startsWith(`${rule}:`));
  assert.ok(ofRule.length > 0, `no message of ${rule}; the lint said:\n  ${result.errors.join('\n  ')}`);
  const hit = ofRule.find((message) => parts.every((part) => (part instanceof RegExp ? part.test(message) : message.includes(part))));
  assert.ok(hit, `no message of ${rule} holds ${parts.map(String).join(' and ')}; it said:\n  ${ofRule.join('\n  ')}`);
  return hit;
}

const clean = lintLevel(LEVEL);

// ---- chapter 1 passes the lint, with the numbers of the design (section 2.1) -----------------

test('chapter 1: the lint passes', () => {
  assert.deepEqual(clean.errors, []);
  assert.equal(clean.ok, true);
});

test('chapter 1: the grid is 60 x 308 m with 7 328 walkable cells, none a pinch, none cut off', () => {
  const s = clean.stats;
  assert.deepEqual(s.size, { x: 60, z: 308 });
  assert.equal(s.cells, 18480);
  assert.equal(s.walkable, 7328);
  assert.equal(s.pinch, 0);
  assert.equal(s.unreachable, 0);
  assert.equal(s.noZone, 0, 'every walkable cell lies in a zone');
});

test('chapter 1: the path from the start to the end is 317.8 m, in the ten legs of the design', () => {
  const s = clean.stats;
  near(s.pathMetres, 317.8, 'path');
  assert.deepEqual(s.legs.map((leg) => leg.to), ['shutterA', 'arch', 'marketIn', 'marketOut', 'bridgeS', 'bridgeN', 'gate', 'plaza', 'shutterB', 'shelterB']);
  [8.0, 66.0, 72.2, 40.8, 18.6, 34.0, 28.8, 19.4, 21.0, 9.0].forEach((metres, i) => near(s.legs[i].metres, metres, `leg to ${s.legs[i].to}`));
});

test('chapter 1: at least 8 hidden cells ahead and behind at each of the 46 inner places of the walk', () => {
  const s = clean.stats;
  assert.equal(s.places, 46);
  assert.equal(s.fewAhead, 0);
  assert.equal(s.fewBehind, 0);
  assert.ok(s.minAhead >= 8, `the least ahead is ${s.minAhead}`);
  assert.ok(s.minBehind >= 8, `the least behind is ${s.minBehind}`);
  assert.equal(s.spawnRoom.length, 46);
  // Rows of the table the layout was tested with (the design's prototype printed them), and the
  // two thinnest places: the south end of the bridge ahead, the checkpoint's first metres behind.
  const row = (walked) => { const p = s.spawnRoom.find((q) => q.walked === walked); return [p.ahead, p.behind]; };
  assert.deepEqual(row(42), [298, 278]);
  assert.deepEqual(row(132), [327, 422]);
  assert.deepEqual(row(222), [474, 169]);
  assert.deepEqual(row(267), [372, 535]);
  assert.deepEqual(row(197), [8, 312]);
  assert.deepEqual(row(237), [308, 11]);
  assert.deepEqual([s.minAhead, s.minBehind], [8, 11]);
});

test('chapter 1: every line of sight over 80 m runs between two zones the level names, inside the measure it gives', () => {
  const s = clean.stats;
  assert.equal(LEVEL.lint.sightMax, 80, 'the limit of every chapter');
  assert.equal(s.sight.max, 80);
  near(s.sight.metres, 155.2, 'longest sight line');
  assert.equal(s.sight.over, 0);
  assert.equal(s.sight.worst, null);
  // What the lint measured between each pair of zones, and the whole metre above it that the level allows.
  const measured = {
    'forecourt market': 155.2, 'checkpoint market': 117.0, 'forecourt riverlane': 115.2, 'bridge forecourt': 100.5,
    'checkpoint riverlane': 81.6, 'bridge market': 80.3, 'market oldstreet': 94.2, 'oldstreet riverlane': 83.5, 'quarantine shelterA': 80.2,
  };
  assert.deepEqual(s.sight.allowed.map((w) => w.between.join(' ')).sort(), Object.keys(measured).sort());
  for (const w of s.sight.allowed) {
    const name = w.between.join(' ');
    near(w.metres, measured[name], `longest line between ${name}`);
    assert.equal(w.max, Math.ceil(w.metres), `${name}: allowed up to the next whole metre`);
  }
  for (const w of LEVEL.lint.sight) assert.ok(w.why.length > 10 && !CJK.test(w.why), `a waiver says why: ${w.between}`);
});

test('chapter 1: four places are under 3 m wide, each named in the level with its measure; nowhere else is', () => {
  const s = clean.stats;
  assert.equal(s.narrow, 0, 'no cell in a gap that the level does not name');
  const gaps = s.gaps.map((g) => [g.axis, g.from, g.to, Math.round(g.width * 100) / 100, g.cells.length, g.between.join(' and '), g.waived]);
  assert.deepEqual(gaps, [
    ['x', -10.5, -8, 2.5, 2, 'wall and stall', true],
    ['x', 8, 10.5, 2.5, 2, 'stall and wall', true],
    ['z', -60, -57.16, 2.84, 2, 'wall and lamp', true],
    ['x', 9.51, 12.5, 2.99, 12, 'barrier and out', true],
  ]);
  assert.deepEqual(LEVEL.lint.narrow.map((n) => n.min), [2.5, 2.5, 2.84, 2.99]);
});

test('chapter 1: with the doors shut the longest sight line is 117.0 m', () => {
  const level = compileLevel(LEVEL);
  near(longestSight(level, createLevelNav(level)).metres, 117.0, 'longest sight line, doors shut');
});

test('chapter 1: 100 solids, 3 doors, 32 props of which 12 are lamps; 47 Standers, 14 items, 3 guns, 5 drums, 4 hold spots, 6 entries', () => {
  const c = clean.stats.counts;
  assert.equal(c.solids, 100);
  assert.equal(c.doors, 3);
  assert.equal(c.props + c.lamps, 32);
  assert.equal(c.lamps, 12);
  assert.deepEqual([c.dormant, c.item, c.weapon, c.drum, c.hold, c.entry], [47, 14, 3, 5, 4, 6]);
  assert.equal(c.zones, 10);
  assert.equal(c.sectors, 7);
});

test('chapter 1: no route point costs more than 3 m, and every entry yard is a real detour', () => {
  const s = clean.stats.shortCut;
  assert.ok(s.worstLeg < 3, `a route point lies ${s.worstLeg} m off the shortest way`);
  assert.ok(s.entryDetour > 12, `an entry yard is only ${s.entryDetour} m off the route`);
});

// ---- each rule, with a fault planted ----------------------------------------------------------

test('rule 1: a door narrowed to 1.5 m leaves a pinch cell, named with its zone', () => {
  const result = planted((d) => { solidAt(d, [-5.5, -95.5, -5, -92]).r = [-5.5, -97, -5, -92]; });      // the clinic's door
  failsWith(result, 'rule 1', ['1 pinch cell', '(-5.5, -97.5)', 'Old Street']);
  assert.equal(result.stats.pinch, 1);
});

test('rule 1: a yard whose gap is walled up is cut off, and so is every spot in it', () => {
  const result = planted((d) => { d.solids.push({ r: [-13, -32.5, -12.5, -29.5], h: 2.2, kind: 'wall' }); });
  failsWith(result, 'rule 1', [/\d+ walkable cells with no path to the end/, 'County road']);
  failsWith(result, 'rule 1', ['entry spot', '(-19, -31)', 'County road', 'no path to the end']);
  failsWith(result, 'rule 1', ['dormant spot', '(-20, -31)', 'no path to the end']);
  failsWith(result, 'rule 1', ['item spot', '(-20, -36)', 'no path to the end']);
  assert.ok(result.stats.unreachable > 100);
});

test('rule 1: a spot, a route point and a checkpoint spawn that stand in a solid are each named', () => {
  failsWith(planted((d) => { d.spots.dormant[0] = [10, -100]; }), 'rule 1', ['dormant spot', '(10, -100)', 'Old Street', 'not on open ground']);
  failsWith(planted((d) => { d.spots.weapon[1].at = [20, -143]; }), 'rule 1', ['weapon spot', '(20, -143)', 'Wet market', 'not on open ground']);
  failsWith(planted((d) => { d.route.find((p) => p.id === 'plaza').z = -252.2; }), 'rule 1', ['route point "plaza"', '(0, -252.2)', 'Station forecourt', 'not on open ground']);
  failsWith(planted((d) => { d.checkpoints[1].spawn[2] = [18, -180]; }), 'rule 1', ['a spawn of checkpoint "market"', '(18, -180)', 'not on open ground']);
});

test('rule 1: open ground that no zone covers is named', () => {
  const result = planted((d) => { d.zones.find((z) => z.id === 'bridge').r = [-4.4, -190, 4.4, -169]; });
  failsWith(result, 'rule 1', [/\d+ walkable cells in no zone/, 'no zone']);
  assert.ok(result.stats.noZone > 0);
});

test('rule 2: a gate under 3 m and a shelter shutter under 4 m are named', () => {
  failsWith(planted((d) => { d.doors.find((x) => x.id === 'gate').r = [-1.25, -232.8, 1.25, -232.2]; }), 'rule 2', ['door "gate"', 'Checkpoint', '2.5 m wide', 'a door needs 3 m']);
  failsWith(planted((d) => { d.doors.find((x) => x.id === 'shutterB').r = [-1.75, -270.4, 1.75, -270.1]; }), 'rule 2', ['door "shutterB"', 'Station forecourt', '3.5 m wide', 'a shelter door needs 4 m']);
});

test('rule 3: the bridge without its car wreck has nowhere to hide a spawn ahead', () => {
  const result = planted((d) => {
    const before = d.props.length;
    d.props = d.props.filter((p) => !(p.use === 'carWreck' && p.x === -3.1 && p.z === -186));
    assert.equal(d.props.length, before - 1);
  });
  failsWith(result, 'rule 3', ['197.0 m into the walk', 'Stone bridge', /only \d hidden cells? ahead/, '8 are needed']);
  assert.ok(result.stats.fewAhead >= 1);
});

test('rule 4: with the market\'s north wall down, a line of sight runs from the forecourt to Old Street', () => {
  const result = planted((d) => { d.solids.splice(d.solids.indexOf(solidAt(d, [7, -160, 16, -158])), 1); });
  const message = failsWith(result, 'rule 4', ['Station forecourt', 'Old Street', 'this level allows 80 m']);
  assert.match(message, /a sight line of 1[6-9]\d\.\d m from \(-?[\d.]+, -?[\d.]+\) in .* to \(-?[\d.]+, -?[\d.]+\) in /);
  assert.ok(result.stats.sight.worst.metres > 160);
});

test('rule 4: without its waivers chapter 1 fails by its line across the river, and 9 758 sampled pairs are over 80 m', () => {
  const result = planted((d) => { d.lint.sight = []; });
  failsWith(result, 'rule 4', ['155.2 m', '(-11.5, -269.5) in Station forecourt', '(28.5, -119.5) in Wet market', 'this level allows 80 m', '9758 sampled pairs']);
  assert.equal(result.errors.length, 1);
  assert.equal(planted((d) => { delete d.lint.sightMax; d.lint.sight = []; }).stats.sight.max, 80, 'a chapter that names no limit has 80 m');
});

test('rule 4: a waiver lets nothing else through: the county road without its container is seen from the shop', () => {
  // The design's first change put a 12 m container across the road, to end the one line of road and street.
  // With it gone the line from the back of the shop reaches 8 m farther up the street than its waiver holds.
  const result = planted((d) => {
    const before = d.props.length;
    d.props = d.props.filter((p) => p.use !== 'container12');
    assert.equal(d.props.length, before - 1);
  });
  failsWith(result, 'rule 4', ['88.2 m', 'Quarantine line', 'Red Star Auto', 'lint.sight allows 81 m between these two zones', '40 sampled pairs']);
  // With all three containers gone the road and the street are one line again, between zones no waiver names.
  const open = planted((d) => { d.props = d.props.filter((p) => !/^container/.test(p.use)); });
  const message = failsWith(open, 'rule 4', ['this level allows 80 m']);
  assert.match(message, /a sight line of 1[0-4]\d\.\d m/);
  assert.ok(open.stats.sight.over > 1000, `${open.stats.sight.over} sampled pairs`);
});

test('rule 4: a waiver the level no longer needs is an error, and one under the level\'s limit is no waiver', () => {
  // A wall across the bridge's south end: nothing is seen over the river any more.
  const result = planted((d) => { d.solids.push({ r: [-30, -169, 30, -168.5], h: 4, kind: 'wall' }); });
  failsWith(result, 'rule 4', ['lint.sight between "forecourt" and "market"', 'covers no line over 80 m', 'take it out']);
  const low = planted((d) => { d.lint.sight[0].max = 80; });
  assert.match(low.errors[0], /^data: .*lint\.sight 0 needs a max over the level's 80 m/);
  const unknown = planted((d) => { d.lint.sight[0].between = ['forecourt', 'harbour']; });
  assert.match(unknown.errors[0], /^data: .*lint\.sight 0 names the zone "harbour"/);
});

test('rule 1: a gap under 3 m is named with its measure however it lies on the grid lines', () => {
  const doorway = (x0, x1) => planted((d) => {
    solidAt(d, [7, -160, 16, -158]).r = [7, -160, x0, -158];           // the market's north wall, west of its door
    solidAt(d, [20, -160, 29, -158]).r = [x1, -160, 29, -158];        // and east of it: the door is x0..x1
  });
  // On the grid lines a doorway of 2 m holds two columns of cells: no pinch cell, and still a gap.
  for (const [x0, x1, width] of [[16, 18, '2 m'], [16, 18.5, '2.5 m'], [16, 18.9, '2.9 m'], [16.5, 19, '2.5 m'], [16.25, 18.75, '2.5 m'], [16.5, 18.5, '2 m']]) {
    const result = doorway(x0, x1);
    failsWith(result, 'rule 1', [`a gap of ${width}, from x ${x0} (wall) to x ${x1} (wall)`, 'Wet market', 'the gap between two solids is 0 or at least 3 m']);
    assert.ok(result.stats.narrow >= 2, `${x0}..${x1}: ${result.stats.narrow} cells`);
  }
  assert.equal(doorway(16, 18).stats.pinch, 0, 'the 2 x 2 rule alone does not see a 2 m doorway on the grid lines');
  assert.equal(doorway(16.5, 18.5).stats.pinch, 2, 'half a cell off them it does');
  // 3 m is a door: nothing to say.
  const three = doorway(16, 19);
  assert.deepEqual(three.errors.filter((m) => m.startsWith('rule 1')), []);
  assert.equal(three.stats.narrow, 0);
  // Along z: the clinic's door and an alley of Old Street, each 2.5 m.
  failsWith(planted((d) => { solidAt(d, [-5.5, -95.5, -5, -92]).r = [-5.5, -96, -5, -92]; }), 'rule 1', ['a gap of 2.5 m, from z -98.5 (wall) to z -96 (wall)', '2 walkable cells', 'Old Street']);
  failsWith(planted((d) => { solidAt(d, [5, -83, 17, -62]).r = [5, -83.5, 17, -62]; }), 'rule 1', ['a gap of 2.5 m, from z -86 (building) to z -83.5 (building)', '24 walkable cells', 'Old Street']);
  // A thing set down 2 m from a wall: a prop counts as a solid does.
  const car = planted((d) => { d.props.push({ use: 'container6', x: 0, z: -100, ry: 90 }); });
  assert.equal(car.ok, false);
});

test('rule 1: a named narrow place may not get narrower, and a name for a place that is wide enough is an error', () => {
  // The bench in the hall moved 0.5 m nearer the west wall: 2.0 m, under the 2.5 m the level names.
  const nearer = planted((d) => { solidAt(d, [-8, -281, -3, -280]).r = [-8.5, -281, -3.5, -280]; });
  failsWith(nearer, 'rule 1', ['a gap of 2 m, from x -10.5 (wall) to x -8.5 (stall)', 'Waiting hall']);
  // Moved 0.5 m away from it: 3 m, and the level's entry has nothing left to cover.
  const away = planted((d) => { solidAt(d, [-8, -281, -3, -280]).r = [-7.5, -281, -2.5, -280]; });
  failsWith(away, 'rule 1', ['lint.narrow [-10.5, -281, -8, -280]', 'covers no place under 3 m', 'take it out']);
  assert.equal(away.stats.narrow, 0);
  // Without the entries the four places are four errors.
  const bare = planted((d) => { d.lint.narrow = []; });
  assert.equal(bare.errors.length, 4);
  assert.ok(bare.errors.every((m) => m.startsWith('rule 1: a gap of ')));
  assert.equal(bare.stats.narrow, 18);
  assert.match(planted((d) => { d.lint.narrow[0].min = 3; }).errors[0], /^data: .*lint\.narrow 0 needs a min under 3 m/);
});

test('rule 5: a lane cut through the sealed quarter is a short cut past the market, named by its route points', () => {
  const result = planted((d) => {
    solidAt(d, [-30, -160, 7, -130]).r = [-30, -160, -2, -130];
    d.solids.push({ r: [2, -160, 7, -130], h: 5.2, kind: 'out' });
  });
  failsWith(result, 'rule 5', ['a short cut passes route point "marketIn" by', 'from "arch"', '(9, -122) in Wet market', 'the shorter way runs through']);
  failsWith(result, 'rule 5', ['a short cut passes route point "marketOut" by']);
  assert.ok(result.stats.shortCut.worstLeg > 6);
});

test('rule 5: an entry yard that lies on the way is not a dead end', () => {
  const result = planted((d) => { d.spots.entry.push({ at: [0, -30], zone: 'road' }); });
  failsWith(result, 'rule 5', ['the entry yard at (0, -30) in County road', 'a short cut, not a dead end', '317.8 m']);
  assert.equal(result.errors.length, 1);
});

test('rule 6: the first room\'s things are the level\'s to name: three spots in the shop, its shutter to keep down, the farthest 7.6 m from the start with the doors shut', () => {
  assert.deepEqual({ ...clean.stats.gear, farthest: Math.round(clean.stats.gear.farthest * 10) / 10 }, { spots: 3, door: 'shutterA', farthest: 7.6 });
  // A level that marks nothing has no such room, and the rule asks nothing of it.
  const none = planted((d) => { for (const p of [...d.spots.item, ...d.spots.weapon]) delete p.gear; });
  assert.deepEqual([none.ok, none.stats.gear], [true, null]);
});

test('rule 6: a marked thing that cannot be walked to while the doors are shut, and a first room whose shutter has no chain inside it, are named', () => {
  // The shop's zone drawn out over the pavement, and the gun laid there: in the zone, on open
  // ground, with a way to the end, and on the wrong side of the shutter.
  const outside = planted((d) => { d.zones.find((z) => z.id === 'shelterA').r = [-6.5, 3.5, 6.5, 18.5]; d.spots.weapon[0].at = [0, 5]; });
  failsWith(outside, 'rule 6', ['the spot marked gear at (0, 5)', 'Red Star Auto', 'cannot be walked to from the start while the doors are shut']);
  assert.equal(outside.errors.length, 1, outside.errors.join('\n'));
  // The chain hung on the street side.
  const chain = planted((d) => { d.doors.find((x) => x.id === 'shutterA').chain = { at: [2.5, 6.5], stand: [2.5, 5.6] }; });
  failsWith(chain, 'rule 6', ['3 spots are marked gear', 'no shutter with a chain inside it']);
  assert.deepEqual([chain.errors.length, chain.stats.gear.door], [1, null]);
  // A crate dropped on the gun's table: rule 1 says the spot is in a solid, rule 6 that nobody gets to it.
  const crate = planted((d) => { d.solids.push({ r: [3, 9, 4, 10], h: 1, kind: 'wall' }); });
  failsWith(crate, 'rule 1', ['weapon spot', '(3.5, 9.5)', 'not on open ground']);
  failsWith(crate, 'rule 6', ['the spot marked gear at (3.5, 9.5)', 'cannot be walked to']);
});

test('data: a thing marked for the first room lies in the zone the chapter starts in, always lies, and at most one of them is a gun', () => {
  failsWith(planted((d) => { d.spots.weapon[1].gear = true; }), 'data', ['weapon spot 1 is marked gear', 'the zone "market"', 'the zone the chapter starts in ("shelterA")']);
  failsWith(planted((d) => { d.spots.item[4].gear = true; }), 'data', ['item spot 4 is marked gear', 'the zone "oldstreet"']);
  failsWith(planted((d) => { d.spots.item[1].tier = 'need'; }), 'data', ['item spot 1 is marked gear', '\'sure\' and names its kind']);
  failsWith(planted((d) => { delete d.spots.item[0].kind; }), 'data', ['item spot 0 is marked gear', 'names its kind']);
  failsWith(planted((d) => { d.spots.weapon.push({ at: [3.5, 10.5], pick: ['shotgun'], gear: true }); }), 'data', ['more than one weapon spot is marked gear']);
  // The gun for somebody alone is one of those the spot picks from.
  failsWith(planted((d) => { d.spots.weapon[0].alone = 'rifle'; }), 'data', ['weapon spot 0 lays "rifle" for somebody alone', 'not one of the guns it picks from']);
  // Only `true` marks: anything else is no mark, as a spot without the field is none.
  const level = compileLevel({ ...LEVEL, spots: { ...LEVEL.spots, weapon: LEVEL.spots.weapon.map((w, i) => (i === 1 ? { ...w, gear: 'yes' } : w)) } });
  assert.deepEqual(level.spots.weapon.map((w) => w.gear), [true, false, false]);
});

test('variants are linted as levels of their own, and their messages carry their id', () => {
  const result = planted((d) => {
    d.rounds = d.rounds.filter((r) => r.id === 'west');        // the two others go through the east alley
    d.variants.push({ id: 'east-alley-shut', solids: [{ r: [5, -86, 17, -83], h: 2.59, kind: 'building' }] });      // a container closes an alley
    d.variants.push({ id: 'cut-in-two', solids: [{ r: [-30, -100, 30, -99], h: 3, kind: 'wall' }] });
  });
  assert.equal(result.ok, false);
  assert.ok(result.errors.every((message) => message.startsWith('variant cut-in-two: ')), result.errors.slice(0, 3).join('\n'));
  failsWith(result, 'variant cut-in-two', ['rule 1', 'the start at (0, 13) in Red Star Auto has no path to the end']);
  assert.equal(result.stats.variants['east-alley-shut'].walkable, 7328 - 3 * 12);
  assert.equal(result.stats.walkable, 7328, 'the base level is judged without its variants');
});

test('data that is not a level fails the lint with a message instead of an exception', () => {
  failsWith(planted((d) => { d.props.push({ use: 'tank', x: 0, z: 0 }); }), 'data', ['c1-oldstreet', 'prop 20', '"tank"']);
  failsWith(planted((d) => { d.lamps[0].zone = 'nowhere'; }), 'data', ['lamp 0', '"nowhere"']);
  failsWith(planted((d) => { d.solids[3].r = [7, 7, 6.5, 18.5]; }), 'data', ['solid 3', 'x0 < x1']);
  failsWith(planted((d) => { d.events[0].door = 'portcullis'; }), 'data', ['event "gate"', '"portcullis"']);
  failsWith(planted((d) => { d.zones[1].mood = 'calm'; }), 'data', ['zone "road"', '"calm"']);
  failsWith(planted((d) => { d.props[0].ry = 45; }), 'data', ['prop 0', '45 degrees']);
  failsWith(planted((d) => { d.checkpoints[1].spawn.pop(); }), 'data', ['checkpoint "market"', '4 spawn points']);
  assert.throws(() => compileLevel({ ...LEVEL, zones: [...LEVEL.zones, LEVEL.zones[0]] }), /two zones are called "shelterA"/);
  assert.throws(() => compileLevel(LEVEL, { variant: 'none' }), /no variant "none"/);
});

// ---- compileLevel -----------------------------------------------------------------------------

test('compile: every collider is in the form the game reads, and the path grid takes the list as it is', () => {
  const level = compileLevel(LEVEL);
  const keys = ['active', 'bullets', 'maxX', 'maxY', 'maxZ', 'minX', 'minY', 'minZ', 'solid', 'tag'];
  for (const c of level.colliders) {
    assert.deepEqual(Object.keys(c).sort(), keys);
    assert.ok(c.minX < c.maxX && c.minZ < c.maxZ && c.minY < c.maxY, JSON.stringify(c));
    assert.equal(typeof c.tag, 'string');
  }
  // 100 solids, 2 shutters of one sheet and a gate of two leaves, 20 props (9 of them a car or
  // a pickup, which has a second collider for its glasshouse), 12 lamps.
  assert.equal(level.colliders.length, 100 + 4 + 20 + 9 + 12);
  assert.equal(level.colliders.filter((c) => !c.solid).length, 9);
  // What stops a body and no bullet: the river, and the gate's two leaves of posts and bars.
  assert.deepEqual(level.colliders.filter((c) => !c.bullets).map((c) => c.tag), ['water', 'water', 'door:gate', 'door:gate']);
  assert.deepEqual(level.grid, { cellSize: CONFIG.arena.navCell, agentRadius: CONFIG.arena.navAgentRadius });
  const nav = createLevelNav(level);
  assert.deepEqual([nav.cols, nav.rows], [60, 308]);
});

test('compile: the doors start shut, and shut they close the way', () => {
  const level = compileLevel(LEVEL);
  assert.deepEqual(Object.keys(level.doors), ['shutterA', 'gate', 'shutterB']);
  for (const door of Object.values(level.doors)) {
    assert.equal(door.step, 0);
    assert.ok(door.colliders.every((c) => c.active && c.tag === `door:${door.id}` && level.colliders.includes(c)));
  }
  const end = level.route[level.route.length - 1];
  const nav = createLevelNav(level);
  nav.updateTarget(end.x, end.z);
  assert.equal(nav.distanceTo(level.start.x, level.start.z), Infinity);
  // Opened one after the other they let the start through to the end, and not before the last.
  level.setDoor('shutterA', 1);
  level.setDoor('gate', 4);
  let open = createLevelNav(level);
  open.updateTarget(end.x, end.z);
  assert.equal(open.distanceTo(level.start.x, level.start.z), Infinity);
  level.setDoor('shutterB', 1);
  open = createLevelNav(level);
  open.updateTarget(end.x, end.z);
  near(open.distanceTo(level.start.x, level.start.z), 317.8, 'path with every door open');
  near(compileLevel(LEVEL, { doors: 'open' }).doors.gate.step, 4, 'a level compiled with its doors open');
});

test('compile: each step of the gate draws its two leaves 1 m farther back, and moves nothing else', () => {
  const level = compileLevel(LEVEL);
  const gate = level.doors.gate;
  assert.equal(gate.kind, 'gate');
  assert.equal(gate.steps, 4);
  assert.equal(gate.width, 8);
  assert.equal(gate.axis, 'x');
  assert.equal(gate.zone, 'checkpoint');
  assert.equal(gate.colliders.length, 2);
  const others = level.colliders.filter((c) => !gate.colliders.includes(c));
  const before = JSON.stringify(others);
  for (let step = 0; step <= 4; step++) {
    assert.equal(level.setDoor('gate', step), gate);
    assert.equal(gate.step, step);
    const shut = gate.colliders.filter((c) => c.active).map((c) => [c.minX, c.minZ, c.maxX, c.maxZ]);
    assert.deepEqual(shut, step === 4 ? [] : [[-4, -232.8, 0 - step, -232.2], [step, -232.8, 4, -232.2]]);
    assert.deepEqual(shut, gate.boxes[step], 'the colliders stand as the door\'s own table says');
    assert.equal(JSON.stringify(others), before, `step ${step} changed a collider that is not the gate's`);
    // What the path grid makes of it: the opening is `step` cells wide on each side of the middle.
    const nav = createLevelNav(level);
    for (let cell = 0; cell < 5; cell++) {
      assert.equal(nav.isWalkable(cell + 0.5, -232.5), cell < step, `step ${step}, cell ${cell} east of the middle`);
      assert.equal(nav.isWalkable(-cell - 0.5, -232.5), cell < step, `step ${step}, cell ${cell} west of the middle`);
    }
  }
  // A step outside the door's range is the nearest end of it; a door that does not exist is an error.
  assert.equal(level.setDoor('gate', 9).step, 4);
  assert.equal(level.setDoor('gate', -1).step, 0);
  assert.throws(() => level.setDoor('portcullis', 1), /no door "portcullis"/);
});

test('compile: a shutter is one sheet, down at step 0 and gone at step 1', () => {
  const level = compileLevel(LEVEL);
  for (const id of ['shutterA', 'shutterB']) {
    const door = level.doors[id];
    assert.equal(door.kind, 'shutter');
    assert.equal(door.steps, 1);
    assert.equal(door.width, 4);
    assert.equal(door.colliders.length, 1);
    const sheet = door.colliders[0];
    const down = { ...sheet };
    const others = level.colliders.filter((c) => c !== sheet);
    const before = JSON.stringify(others);
    level.setDoor(id, 1);
    assert.equal(sheet.active, false);
    assert.deepEqual(door.boxes[1], []);
    level.setDoor(id, 0);
    assert.deepEqual(sheet, down, 'a shutter let down again stands where it stood');
    assert.equal(JSON.stringify(others), before);
  }
  assert.deepEqual(level.doors.shutterA.boxes[0], [[-2, 7.1, 2, 7.4]]);
});

test('compile: two compiled copies of a chapter share no door', () => {
  const a = compileLevel(LEVEL);
  const b = compileLevel(LEVEL);
  a.setDoor('gate', 4);
  assert.equal(b.doors.gate.step, 0);
  assert.ok(b.doors.gate.colliders.every((c) => c.active));
  assert.ok(a.colliders.every((c) => !b.colliders.includes(c)));
});

test('compile: route metres run from 0 to the length of the way and add up over the legs', () => {
  const level = compileLevel(LEVEL);
  near(level.length, 317.8, 'length');
  assert.equal(level.route.length, 12);
  assert.equal(level.route[0].metres, 0);
  near(level.route[level.route.length - 1].metres, level.length, 'the last point');
  near(level.start.metres, 0, 'the start');
  const steps = level.route.filter((p) => !p.optional);
  for (let i = 1; i < steps.length; i++) {
    assert.ok(steps[i].metres > steps[i - 1].metres, `${steps[i].id} is not farther along than ${steps[i - 1].id}`);
    near(level.legs[i - 1].metres, steps[i].metres - steps[i - 1].metres, `leg ${level.legs[i - 1].from} to ${level.legs[i - 1].to}`);
    assert.deepEqual([level.legs[i - 1].from, level.legs[i - 1].to], [steps[i - 1].id, steps[i].id]);
  }
  near(level.legs.reduce((sum, leg) => sum + leg.metres, 0), level.length, 'the sum of the legs');
  // The optional point is not a step of the way, but it has its place along it.
  const clinic = level.route.find((p) => p.id === 'clinic');
  assert.equal(clinic.optional, true);
  assert.ok(!level.legs.some((leg) => leg.from === 'clinic' || leg.to === 'clinic'));
  near(clinic.metres, 116.4, 'the clinic');
  assert.deepEqual(level.route.map((p) => p.zone), ['shelterA', 'road', 'quarantine', 'oldstreet', 'market', 'riverlane', 'riverlane', 'checkpoint', 'checkpoint', 'forecourt', 'forecourt', 'shelterB']);
});

test('compile: every spot, checkpoint and spawn lies in a zone and on open ground with a path', () => {
  const level = compileLevel(LEVEL, { doors: 'open' });
  const nav = createLevelNav(level);
  const end = level.route[level.route.length - 1];
  nav.updateTarget(end.x, end.z);
  const zoneIds = level.zones.map((z) => z.id);
  let checked = 0;
  const check = (what, p) => {
    assert.ok(zoneIds.includes(p.zone), `${what} at (${p.x}, ${p.z}) is in no zone`);
    assert.ok(nav.isWalkable(p.x, p.z), `${what} at (${p.x}, ${p.z}) is not on open ground`);
    assert.ok(Number.isFinite(nav.distanceTo(p.x, p.z)), `${what} at (${p.x}, ${p.z}) has no path to the end`);
    // The back of the repair shop lies behind the first route point: a few metres below 0.
    if ('metres' in p) assert.ok(p.metres > -11 && p.metres <= level.length, `${what} at (${p.x}, ${p.z}) has ${p.metres} m`);
    checked++;
  };
  for (const kind of ['dormant', 'item', 'weapon', 'drum', 'hold', 'entry']) for (const p of level.spots[kind]) check(`${kind} spot`, p);
  for (const cp of level.checkpoints) {
    check(`checkpoint ${cp.id}`, cp);
    for (const p of cp.spawn) check(`spawn of ${cp.id}`, { ...p, zone: level.zoneAt(p.x, p.z).id });
  }
  assert.equal(checked, 47 + 14 + 3 + 5 + 4 + 6 + 3 + 12);
  // A spot keeps what the data says of it.
  assert.deepEqual(level.spots.item[0], { x: -5.5, z: 9.5, zone: 'shelterA', metres: level.spots.item[0].metres, tier: 'sure', kind: 'box', gear: true });
  assert.deepEqual(level.spots.weapon[0].pick, ['shotgun', 'smg']);
  // The first table's gun for somebody who walks alone; the road's two guns have none, their pick is of one.
  assert.deepEqual(level.spots.weapon.map((w) => w.alone), ['smg', null, null]);
  // The first room's things are the ones the data marks: two on one table of the shop, the gun on the other.
  assert.deepEqual(level.spots.item.map((it) => it.gear), [true, true, ...new Array(12).fill(false)]);
  assert.deepEqual(level.spots.weapon.map((w) => w.gear), [true, false, false]);
  assert.deepEqual(LEVEL.spots.item.filter((it) => it.gear).map((it) => it.at), [[-5.5, 9.5], [-4.5, 9.5]]);
  assert.equal(level.spots.item.filter((it) => it.tier === 'luck').every((it) => it.kind === null), true);
  // The zone of an entry is the one its line names, and for every yard that is also where it lies.
  for (const e of level.spots.entry) assert.equal(e.zone, level.zoneAt(e.x, e.z).id);
});

test('compile: a point in two zones belongs to the smaller, and names come in both languages', () => {
  const level = compileLevel(LEVEL);
  const zone = (x, z) => { const found = level.zoneAt(x, z); return found ? found.id : null; };
  assert.equal(zone(0, 13), 'shelterA');
  assert.equal(zone(0, 5), 'road');
  assert.equal(zone(0, -55), 'quarantine', 'the quarantine line lies across the road...');
  assert.equal(zone(0, -70), 'quarantine', '...and across the mouth of Old Street');
  assert.equal(zone(19, -50), 'road', 'the east yard is beside the quarantine line, not in it');
  assert.equal(zone(0, -100), 'oldstreet');
  assert.equal(zone(19, -100), 'oldstreet', 'the east back lane');
  assert.equal(zone(12, -122), 'market', 'the market forecourt, which the street\'s zone also covers');
  assert.equal(zone(18, -140), 'market');
  assert.equal(zone(10, -165), 'riverlane');
  assert.equal(zone(0, -185), 'bridge');
  assert.equal(zone(0, -225), 'checkpoint');
  assert.equal(zone(0, -250), 'forecourt');
  assert.equal(zone(0, -277), 'shelterB');
  assert.equal(zone(0, 100), null);
  assert.deepEqual(level.zones.map((z) => z.mood), ['safe', 'open', 'tight', 'tight', 'open', 'open', 'tight', 'hold', 'open', 'safe']);
  assert.deepEqual(level.zones.filter((z) => z.rush).map((z) => z.id), ['quarantine', 'market', 'bridge']);
  level.zones.forEach((z, i) => assert.equal(z.index, i));
  for (const named of [...level.zones, ...level.route.filter((p) => p.zh || p.en), ...level.checkpoints]) {
    assert.ok(named.zh && CJK.test(named.zh), `${named.id} has no Chinese name`);
    assert.ok(named.en && !CJK.test(named.en), `${named.id} has no English name, or one with Chinese in it`);
  }
});

test('compile: seven sectors of 44 m, counted from the start', () => {
  const level = compileLevel(LEVEL);
  assert.equal(level.sectors.length, 7);
  level.sectors.forEach((s, i) => assert.deepEqual(s, { index: i, maxZ: 20 - 44 * i, minZ: 20 - 44 * (i + 1) }));
  assert.equal(level.sectorAt(20), 0);
  assert.equal(level.sectorAt(13), 0);
  assert.equal(level.sectorAt(-23.9), 0);
  assert.equal(level.sectorAt(-24.1), 1);
  assert.equal(level.sectorAt(-288), 6);
  assert.equal(level.sectorAt(-999), 6);
  assert.equal(level.sectorAt(999), 0);
  for (const thing of [...level.solids, ...level.props, ...level.lamps]) assert.ok(thing.sector >= 0 && thing.sector < 7);
  assert.equal(level.solids[0].collider, level.colliders[0]);
  assert.equal(level.solids[0].sector, 0);
  assert.equal(level.solids[99].sector, 6);
});

test('compile: a prop gets the collider its builder registers, turned to its heading', () => {
  const level = compileLevel(LEVEL);
  const box = (c) => [c.minX, c.maxX, c.minZ, c.maxZ].map((n) => Math.round(n * 1000) / 1000);
  const car = level.props.find((p) => p.use === 'carWreck' && p.x === -3.5);          // nose to the north
  near(car.angle, Math.PI / 2, 'the angle the car builder takes');
  assert.deepEqual(box(car.colliders[0]), [-4.4, -2.6, -12.2, -7.8]);
  assert.deepEqual([car.colliders[0].solid, car.colliders[0].maxY, car.colliders[0].tag], [true, 0.9, 'car']);
  assert.deepEqual(box(car.colliders[1]), [-4.3, -2.7, -10.9, -8.6], 'the glasshouse sits toward the tail, which is south');
  assert.deepEqual([car.colliders[1].solid, car.colliders[1].bullets, car.colliders[1].minY, car.colliders[1].maxY], [false, true, 0.9, 1.42]);
  const long = level.props.find((p) => p.use === 'container12');                      // lying east to west
  assert.equal(long.angle, 0);
  assert.deepEqual(box(long.colliders[0]), [-12.5, -0.31, -51.22, -48.78]);
  assert.deepEqual([long.colliders[0].maxY, long.colliders[0].tag], [2.59, 'container']);
  const bus = level.props.find((p) => p.use === 'busWreck' && p.x === -9.5);
  assert.deepEqual(box(bus.colliders[0]), [-10.775, -8.225, -252.75, -241.25]);
  const across = level.props.find((p) => p.use === 'barrierLine' && p.axis === 'x');
  assert.deepEqual(box(across.colliders[0]), [-1.1, 4.9, -90.31, -89.69]);
  const along = level.props.find((p) => p.use === 'barrierLine' && p.axis === 'z');
  assert.deepEqual(box(along.colliders[0]), [8.89, 9.51, -24, -18]);
  near(along.angle, Math.PI / 2, 'the angle the barrier builder takes for axis z');
  // A heading the data does not use yet: nose to the south and to the west.
  const turned = compileLevel({ ...LEVEL, props: [{ use: 'pickupWreck', x: 0, z: -20, ry: 180 }, { use: 'pickupWreck', x: 0, z: -30, ry: 270 }, { use: 'carWreck', x: 5, z: -30, ry: 0, kind: 'blocks' }] });
  assert.deepEqual(box(turned.props[0].colliders[1]), [-0.88, 0.88, -20.45, -18.65], 'nose south: the cab is south of the middle');
  assert.deepEqual(box(turned.props[1].colliders[1]), [-1.35, 0.45, -30.88, -29.12], 'nose west: the cab is west of the middle');
  near(turned.props[0].angle, -Math.PI / 2, 'nose south');
  near(Math.abs(turned.props[1].angle), Math.PI, 'nose west');
  near(turned.props[2].colliders[0].maxY, 1.02, 'a car on blocks stands 0.12 m higher');
  assert.equal(turned.props[2].kind, 'blocks', 'what the data says of a prop is passed on to its builder');
});

test('compile: a lamp is a post 0.32 m square and 7.25 m high, with its arm and its zone', () => {
  const level = compileLevel(LEVEL);
  assert.equal(level.lamps.length, 12);
  for (const lamp of level.lamps) {
    const c = lamp.collider;
    near(c.maxX - c.minX, 0.32, 'post');
    near(c.maxZ - c.minZ, 0.32, 'post');
    assert.deepEqual([c.maxY, c.tag, c.solid], [7.25, 'lamp', true]);
    assert.equal(Math.hypot(lamp.dirX, lamp.dirZ), 1);
    assert.equal(lamp.dead, false);
    assert.ok(level.zones.some((z) => z.id === lamp.zone));
  }
  assert.deepEqual([level.lamps[0].dirX, level.lamps[0].dirZ], [1, 0], 'a lamp on the west verge reaches east, over the road');
  assert.deepEqual(level.lamps.filter((l) => l.zone === 'road').map((l) => l.z), [-8, -31, -57]);
});

test('chapter 1: the first view looks at the first room\'s gun, the first thing the objective marks (E-5, E-10)', () => {
  const level = compileLevel(LEVEL);
  const gun = level.spots.weapon.find((p) => p.gear);
  assert.ok(gun, 'the room has a marked gun');
  // The measure of the player's yaw: 0 looks along -z, a turn to the right is negative.
  const to = Math.atan2(-(gun.x - level.start.x), -(gun.z - level.start.z));
  const off = Math.abs(Math.atan2(Math.sin(to - level.start.yaw), Math.cos(to - level.start.yaw))) * 180 / Math.PI;
  // An upright phone sees 28.8 degrees to either side, and the middle 40 % of its width is free of the
  // thumbs' parts: the gun within 10 degrees of the middle of the view is inside that at every size.
  assert.ok(off <= 10, `the gun's table is ${off.toFixed(1)} degrees off the middle of the first view`);
  failsWith(planted((d) => { d.checkpoints[1].yaw = 'north'; }), 'data', ['checkpoint "market"', 'yaw']);
});

test('compile: checkpoints and events carry their place along the way, and the gate event fits the gate', () => {
  const level = compileLevel(LEVEL);
  assert.deepEqual(level.checkpoints.map((cp) => cp.id), ['start', 'market', 'beyond']);
  assert.equal(level.checkpoints[0].metres, 0);
  near(level.checkpoints[1].metres, 187.0, 'the market\'s north door');
  assert.equal(level.checkpoints[1].zone, 'riverlane');
  assert.deepEqual(level.checkpoints[0].spawn[0], { x: level.start.x, z: level.start.z });
  // Where a run that starts there looks: the chapter's start has no view of its own (the start's), the two
  // beyond it look up the road, whatever the start's view is.
  assert.deepEqual(level.checkpoints.map((cp) => cp.yaw), [null, 0, 0]);
  // The third lies on the hall's side of the gate, behind the gate's door, and has both its names.
  const beyond = level.checkpoints[2];
  const door = level.doors.gate;
  assert.deepEqual([beyond.door, beyond.zone, beyond.zh, beyond.en], ['gate', 'forecourt', '伸缩门北侧', 'North of the gate']);
  assert.deepEqual([level.checkpoints[0].door, level.checkpoints[1].door], [null, null]);
  assert.ok(beyond.z < door.r[1] - CONFIG.player.radius, `at z ${beyond.z}, north of the gate's line at ${door.r[1]}`);
  assert.ok(beyond.metres > level.events.find((e) => e.id === 'gate').metres, 'farther along the way than the control box');
  near(beyond.metres, 272.4, 'north of the gate');
  // Its four standing places: north of the gate too, on walkable ground, clear of every solid by
  // more than a body, a body's width and more apart, and none on a place where a Stander sleeps.
  const grid = createLevelNav(compileLevel(LEVEL, { doors: 'open' }));
  assert.equal(beyond.spawn.length, 4);
  for (const p of beyond.spawn) {
    assert.ok(p.z < door.r[1] - 2, `a standing place at z ${p.z} is not clear of the gate`);
    assert.ok(grid.isWalkable(p.x, p.z), `(${p.x}, ${p.z}) is not walkable`);
    assert.equal(level.zoneAt(p.x, p.z).id, 'forecourt');
    for (const c of level.colliders) {
      if (!c.solid || c.active === false) continue;
      const dx = Math.max(c.minX - p.x, 0, p.x - c.maxX);
      const dz = Math.max(c.minZ - p.z, 0, p.z - c.maxZ);
      assert.ok(Math.hypot(dx, dz) >= 1, `(${p.x}, ${p.z}) is ${Math.hypot(dx, dz)} m from a solid`);
    }
    for (const q of beyond.spawn) if (q !== p) assert.ok(Math.hypot(q.x - p.x, q.z - p.z) >= 1.5);
    for (const d of level.spots.dormant) assert.ok(Math.hypot(d.x - p.x, d.z - p.z) >= 4, `(${p.x}, ${p.z}) is ${Math.hypot(d.x - p.x, d.z - p.z)} m from a Stander's place`);
  }
  const gate = level.events.find((e) => e.id === 'gate');
  assert.equal(gate.kind, 'gate');
  assert.equal(gate.door, 'gate');
  assert.deepEqual([gate.x, gate.z, gate.zone], [5.5, -230.5, 'checkpoint']);
  assert.deepEqual(gate.speaker, { at: [9, -229], height: 5.5 });
  // The level's gate and the event's numbers in CONFIG describe one thing.
  const cfg = CONFIG.campaign.events.gate;
  assert.equal(level.doors.gate.steps, cfg.steps);
  assert.equal(level.doors.gate.width / level.doors.gate.steps, cfg.stepWidth);
  assert.equal(gate.seconds, cfg.steps * cfg.stepTime);
  // The control box is within reach of open ground on the squad's side of the gate.
  const nav = createLevelNav(level);
  assert.ok(nav.isWalkable(gate.x, gate.z) && gate.z > level.doors.gate.r[3]);
});

test('compile: the walk follows the game\'s path field from the start to the end', () => {
  const level = compileLevel(LEVEL, { doors: 'open' });
  const nav = createLevelNav(level);
  const end = level.route[level.route.length - 1];
  nav.updateTarget(end.x, end.z);
  const walk = traceWalk(level, nav);
  assert.equal(walk.arrived, true);
  assert.deepEqual(walk.points[0], [level.start.x, level.start.z]);
  assert.ok(walk.points.every((p) => nav.isWalkable(p[0], p[1])), 'the walk leaves open ground');
  near(clean.stats.walkMetres, (walk.points.length - 1) * 0.5, 'the walk of the lint');
  assert.ok(clean.stats.walkMetres > 290 && clean.stats.walkMetres <= 317.8, `the walk is ${clean.stats.walkMetres} m`);
  // With the doors shut there is no walk, and the function says so instead of looping.
  const shut = compileLevel(LEVEL);
  const shutNav = createLevelNav(shut);
  shutNav.updateTarget(end.x, end.z);
  assert.equal(traceWalk(shut, shutNav).arrived, false);
});

// ---- CONFIG.campaign ----------------------------------------------------------------------------

test('CONFIG.campaign: 24 alive at most on every preset, and the lint reads the game\'s own spawn band', () => {
  assert.equal(CONFIG.campaign.aliveCap, 24);
  assert.deepEqual(CONFIG.campaign.director.spawn.band, [14, 34]);
  assert.deepEqual(CONFIG.campaign.rules.downBars, [40, 25, 12]);
  assert.equal(CONFIG.campaign.rules.regenCap, CONFIG.campaign.rules.liftHealth);
  assert.equal(CONFIG.campaign.director.standers.share, 0.6);
  assert.equal(CONFIG.campaign.zombies.gong.noAutoFire, true);
  // The campaign's numbers are an added key: the arena's presets keep their own caps.
  assert.deepEqual(Object.values(CONFIG.quality).map((q) => q.maxZombies), [24, 36, 48]);
  assert.deepEqual(Object.keys(CONFIG.zombies), ['walker', 'runner', 'spitter', 'exploder', 'brute', 'boss']);
});

// ---- rules 7 and 8: what the journey's own infected need of a level ---------------------------------------

test('chapter 1: three zones a Lamp-Snuffer may put out, each with its lamps and one fuse box; three rounds in Old Street that a squad passes unseen, whichever way the walker goes and wherever it is', () => {
  const { snuff, rounds } = clean.stats;
  assert.deepEqual(snuff.map((s) => [s.zone, s.lamps, s.fuse, Math.round(s.farthest)]), [['road', 3, 'fuseRoad', 28], ['oldstreet', 3, 'fuseStreet', 34], ['forecourt', 2, 'fuseForecourt', 42]]);
  assert.deepEqual(rounds.map((r) => [r.id, Math.round(r.metres)]), [['west', 81], ['east', 91], ['street', 86]]);
  for (const r of rounds) {
    assert.ok(r.quickest >= 13 && r.quickest < 20, `${r.id}: ${r.quickest}`);
    assert.ok(r.slowest < 40, `${r.id}: nobody waits longer than that (${r.slowest})`);
  }
  const level = compileLevel(LEVEL);
  assert.deepEqual(level.snuff, [{ zone: 'road', lamps: [0, 1, 2], fuse: 0 }, { zone: 'oldstreet', lamps: [3, 4, 5], fuse: 1 }, { zone: 'forecourt', lamps: [10, 11], fuse: 2 }]);
  assert.deepEqual(level.fuses.map((f) => [f.id, +f.stand.x.toFixed(2), +f.stand.z.toFixed(2)]), [['fuseRoad', -11.6, -35.5], ['fuseStreet', 4.1, -98.6], ['fuseForecourt', 10.1, -269.1]]);
  for (const r of level.rounds) {
    // A choice for whoever stays in the street: every round leaves it for a lane behind the houses, and
    // walks less than half of its way in it.
    const inStreet = { west: 0.35, east: 0.43, street: 0.37 };
    const p = { x: 0, z: 0 };
    let n = 0;
    let nearest = -Infinity;
    for (let m = 0; m < r.length; m += 0.1) if (Math.abs(placeOnRound(r.path, m, p).x) < 5) { n++; nearest = Math.max(nearest, p.z); }
    // The one that comes down the street a little way never lights the street before the near alley, nor that
    // alley: there a squad stands and looks at it for as long as it likes. Nor the lane behind the west houses.
    const { sees } = CONFIG.campaign.specials.gong;
    if (r.id === 'street') {
      assert.ok(nearest + sees <= -86 + 1e-6, `${nearest}: its light ends before z -86`);
      assert.ok(Math.min(...r.path.map((q) => q.x)) - sees >= -17 - 1e-6, 'and before x -17');
    }
    assert.ok(Math.abs(n * 0.1 / r.length - inStreet[r.id]) < 0.02, `${r.id}: ${(n * 0.1 / r.length).toFixed(3)} of it in the street`);
    assert.ok(r.metres[0] > 85 && r.metres[1] < 136, `${r.id}: how far along the way it lies (${r.metres})`);
  }
});

test('placeOnRound: a loop is walked corner by corner and closes', () => {
  const square = [{ x: 0, z: 0 }, { x: 10, z: 0 }, { x: 10, z: 10 }, { x: 0, z: 10 }];
  const at = (m) => { const p = placeOnRound(square, m); return [p.x, p.z]; };
  assert.deepEqual([at(0), at(5), at(10), at(15), at(35), at(40)], [[0, 0], [5, 0], [10, 0], [10, 5], [0, 5], [0, 0]]);
});

test('rule 7: a zone that would not be dark, a lamp nobody reaches, a zone without a fuse box or with two, a box on no wall, one nobody can stand before, one beside a chain, one for a zone without lamps', () => {
  const said = (change) => planted(change).errors.join('\n');
  assert.match(said((d) => { d.lamps.splice(0, 2); }), /rule 7: the zone "road" has 1 lamp: a zone is dark from 2 on/);
  assert.match(said((d) => { d.lamps[1].x = 20; d.lamps[1].z = -20; }), /rule 7: no open ground before the lamp at \(20, -20\)/);
  assert.match(said((d) => { d.fuses.splice(1, 1); }), /rule 7: the zone "oldstreet" can be put out and has 0 fuse boxes; it needs one/);
  assert.match(said((d) => { d.fuses.push({ ...d.fuses[0], id: 'other', at: [-12.5, -27] }); }), /rule 7: the zone "road" can be put out and has 2 fuse boxes/);
  assert.match(said((d) => { d.fuses[0].at = [-12.5, -31]; }), /rule 7: the fuse box "fuseRoad" at \(-12\.5, -31\) in .* hangs on no wall/, 'in the gap of the wall');
  assert.match(said((d) => { d.fuses[0].face = 'w'; }), /rule 7: the fuse box "fuseRoad" .* hangs on no wall/, 'on the side that looks into the yard, a wall away');
  assert.match(said((d) => { d.fuses[0].at = [-26, -10]; }), /rule 7: nobody can stand before the fuse box "fuseRoad"/);
  assert.match(said((d) => { d.fuses[2].at = [4.6, -270]; }), /rule 7: the fuse box "fuseForecourt" stands .* m from the chain of "shutterB"/);
  assert.match(said((d) => { d.fuses[0].zone = 'market'; }), /rule 7: the fuse box "fuseRoad" is for the zone "market", which has no lamp/);
  assert.match(said((d) => { d.fuses[0].face = 'up'; }), /data: .* fuse box "fuseRoad" has a face that is none of/);
  assert.match(said((d) => { d.snuff.push('attic'); }), /data: .*attic/);
});

test('rule 8: a round through a wall, one out of its zone, one too long, and a street with no way round are named', () => {
  const said = (change) => planted(change).errors.join('\n');
  assert.match(said((d) => { d.rounds[0].path[2] = [-19.5, -100]; }), /rule 8: the round "west" does not lead over open ground from corner 1, at \(-3, -108\.7\) in Old Street, to the next/);
  assert.match(said((d) => { d.rounds[2].path[0] = [-3, -60.5]; }), /rule 8: corner 0 of the round "street", at .*, is not on open ground of its zone/);
  assert.match(said((d) => { d.rounds[1].path = [[-3, -66.4], [-3, -71], [3, -71], [3, -69]]; }), /rule 8: the round "east" is .* m long; it must be 40 to 120 m/);
  assert.match(said((d) => { d.rounds[0].path.length = 2; }), /data: .* round "west" needs a path of three corners or more/);
  // With both alleys walled up on both sides the street is all there is, and its walker sees all of it.
  const shut = said((d) => {
    d.rounds = [{ id: 'street', zone: 'oldstreet', path: [[-3, -87.5], [-3, -113.7], [1.7, -113.7], [1.7, -92.5], [-2.2, -92.2], [-2.2, -87.5]] }];
    for (const [x0, x1] of [[-17, -5], [5, 17]]) for (const [z0, z1] of [[-86, -83], [-110, -107]]) d.solids.push({ r: [x0, z0, x1, z1], h: 7, kind: 'building' });
  });
  assert.match(shut, /rule 8: nobody gets past the round "street" unseen from "arch" to "marketIn", however long they wait/);
});

// ---- tools/level-view.mjs ---------------------------------------------------------------------

test('tools/level-view.mjs prints the top view and the lint, and refuses a level that does not exist', () => {
  const run = (...args) => spawnSync(process.execPath, [path.join(ROOT, 'tools', 'level-view.mjs'), ...args], { encoding: 'utf8' });
  const view = run('c1-oldstreet');
  assert.equal(view.status, 0, view.stderr);
  const lines = view.stdout.split('\n');
  assert.match(lines[0], /^z \(m\): 20 +0 +-20 /);
  // 30 lines of 154 characters: 60 m of width and 308 m of length at 2 m to a character.
  const rows = lines.filter((line) => /^x +-?\d+ {2}/.test(line));
  assert.equal(rows.length, 30);
  assert.ok(rows.every((line) => line.length === 8 + 154));
  assert.equal(rows[0].slice(8), '#'.repeat(95) + '~'.repeat(15) + '#'.repeat(44), 'the west edge: solid, with the river through it');
  assert.equal(rows[15].slice(8, 8 + 14), '#..:::::::::::', 'the walk leaves the repair shop');
  for (const mark of ['z', '+', 'W', 'o', ':', '~']) assert.ok(rows.some((line) => line.slice(8).includes(mark)), `no "${mark}" in the view`);
  assert.match(view.stdout, /walkable cells: 7328 of 18480; pinch cells: 0; with no path to the end: 0/);
  assert.match(view.stdout, /path, start to end: 317\.8 m/);
  assert.match(view.stdout, /doors open: 155\.2 m .* doors shut: 117\.0 m .*; allowed 80 m, and between 9 pairs of zones up to 156 m/);
  assert.match(view.stdout, /gaps under 3 m: 4, all named by the level \(2\.5, 2\.5, 2\.84, 2\.99 m\)/);
  assert.match(view.stdout, /lint: passed/);
  const missing = run('c9-nowhere');
  assert.equal(missing.status, 2);
  assert.match(missing.stderr, /no level "c9-nowhere"; there are: c1-oldstreet, c2-willow/);
  assert.equal(run().status, 2);
  assert.equal(run('../level').status, 2);
});
