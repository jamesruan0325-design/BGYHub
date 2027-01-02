// The ground of a chapter in several forms (src/campaign/level.js: forms, formsOf, withForm) and those of the two fields
// of maize of the second chapter (src/campaign/levels/c2-willow.js). What it pins: the first form is the level as it is
// written; a form takes the place of its own stretch and of nothing else; the lint goes through every pair, tells a fault
// of one by its name and a fault of all once; the way is as long in each, and whoever walks it has the same things on it;
// in each the first back and the lantern stand where they stood; nobody stands where one cannot pass them at 1.5 m.
// Which form a run has is in test/campaign-chapters.test.js.
// Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/config.js';
import { compileLevel, createLevelNav, formsOf, lintLevel, traceWalk, withForm } from '../src/campaign/level.js';
import { LEVEL } from '../src/campaign/levels/c2-willow.js';
import { LEVEL as TOWN, LEVEL_YARD } from '../src/campaign/levels/c1-oldstreet.js';

const ALL = formsOf(LEVEL);
const OTHERS = ['b-b', 'c-c'];          // between them every form that is not the first
/** What can be written down of a compiled level. */
const plain = ({ form, ...level }) => JSON.stringify(level);
const levels = Object.fromEntries(ALL.map((form) => [form, compileLevel(LEVEL, { form, doors: 'open' })]));
/** The walk from the start to the end of a level, half a metre a point. */
function walkOf(level) {
  const nav = createLevelNav(level);
  const end = level.route.filter((p) => !p.optional).pop();
  nav.updateTarget(end.x, end.z);
  const { points, arrived } = traceWalk(level, nav);
  assert.ok(arrived);
  return points;
}
const walks = Object.fromEntries(ALL.map((form) => [form, walkOf(levels[form])]));
const maize = (form, k) => withForm(LEVEL, form).solids.filter((s) => s.look === 'crop' && (k ? s.r[3] <= -96 && s.r[1] >= -157 : s.r[3] <= 3 && s.r[1] >= -57));
/** The openings of a row of maize: [from, to] between its pieces, along the line z. */
function openings(row) {
  const gaps = [];
  let x = LEVEL.bounds.minX;
  for (const { r } of [...row].sort((a, b) => a.r[0] - b.r[0]).concat([{ r: [LEVEL.bounds.maxX, 0, 0, 0] }])) { if (r[0] > x + 0.01) gaps.push([x, r[0]]); x = Math.max(x, r[2]); }
  return gaps;
}

test('forms: a level without them has none, and is compiled to what it was', () => {
  for (const level of [TOWN, LEVEL_YARD]) {
    assert.deepEqual(formsOf(level), []);
    assert.equal('form' in compileLevel(level), false);
    assert.throws(() => compileLevel(level, { form: 'a-a' }), /no form "a-a"/);
  }
});

test('forms: every pair of the two fields is one, the level as it is written first; it is what comes out where no form is asked for', () => {
  assert.deepEqual(ALL, ['a-a', 'a-b', 'a-c', 'b-a', 'b-b', 'b-c', 'c-a', 'c-b', 'c-c']);
  const { forms, ...bare } = LEVEL;
  assert.equal(forms.length, 2);
  assert.equal(plain(compileLevel(LEVEL, { form: 'a-a' })), plain(compileLevel(bare)));
  assert.equal(compileLevel(LEVEL, { form: 'b-c' }).form, 'b-c');
  for (const form of ['a', 'a-a-a', 'a-d', 'B-c', '', undefined + '']) assert.throws(() => withForm(LEVEL, form), /no form/, form);
});

test('forms: each takes the place of its own stretch and of nothing else, and nothing of the level as it is written is changed', () => {
  const before = JSON.stringify(LEVEL);
  const has = (solids, one) => solids.some((s) => JSON.stringify(s.r) === JSON.stringify(one.r));
  for (const form of ALL) {
    const [first, second] = form.split('-');
    const { solids, spots, dress } = withForm(LEVEL, form);
    for (const s of LEVEL.solids) {
      if (s.stretch === undefined) assert.ok(solids.includes(s), `${form}: ${s.r} stands in each`);
      else assert.equal(solids.includes(s), [first, second][s.stretch] === 'a', `${form}: ${s.r}`);
    }
    for (const [k, id] of [first, second].entries()) {
      for (const other of LEVEL.forms[k].slice(1)) assert.equal(other.solids.every((s) => has(solids, s)), other.id === id, `${form}: stretch ${k}, ${other.id}`);
    }
    assert.equal(dress.filter((d) => d.use === 'fieldLamps').length, 1, 'one set of lanterns');
    for (const kind of Object.keys(LEVEL.spots)) assert.equal(spots[kind].length, LEVEL.spots[kind].length, `${form}: as many spots of ${kind}`);
    // Of a thing only its place is another one: what has been drawn for it holds.
    LEVEL.spots.item.forEach((s, i) => assert.deepEqual({ ...spots.item[i], at: 0 }, { ...s, at: 0 }));
    // Beyond the two fields nobody and nothing has moved.
    spots.dormant.forEach((at, i) => { if (i > 8 && i < 13 || i > 22) assert.deepEqual(at, LEVEL.spots.dormant[i]); });
  }
  assert.equal(JSON.stringify(LEVEL), before);
});

test('forms: one that moves what is not there is an error of the level', () => {
  const wrong = (more) => ({ ...LEVEL, forms: [[{ id: 'a' }, { id: 'b', ...more }], LEVEL.forms[1]] });
  assert.throws(() => withForm(wrong({ spots: { dormant: { 27: [0, 0] } } }), 'b-a'), /form "b" moves the dormant spot "27", which does not exist/);
  assert.throws(() => withForm(wrong({ spots: { lamp: { 0: [0, 0] } } }), 'b-a'), /the lamp spot "0"/);
  assert.throws(() => withForm(wrong({ route: { nowhere: [0, 0] } }), 'b-a'), /the route point "nowhere"/);
  const { route } = withForm(wrong({ route: { sheds: [5, -60] } }), 'b-a');
  assert.deepEqual(route.map((p) => p.id), LEVEL.route.map((p) => p.id));
  assert.deepEqual([route[2].x, route[2].z, route[2].zh], [5, -60, LEVEL.route[2].zh]);
});

test('forms: the lint goes through all nine; a fault of one has its name, a fault of all is told once, and a way that is 6 m longer or shorter is one', () => {
  const { ok, errors, stats } = lintLevel(LEVEL);
  assert.deepEqual([ok, errors], [true, []]);
  assert.deepEqual(Object.keys(stats.forms), ALL.slice(1));
  // The metres of the darks, of the breaks and of the seats are said once for all of them.
  for (const form of ALL.slice(1)) assert.ok(Math.abs(stats.forms[form].pathMetres - stats.pathMetres) < 2, `${form}: ${stats.forms[form].pathMetres} m, and ${stats.pathMetres}`);
  const second = (edit) => { const [a, b] = LEVEL.forms[1]; return { ...LEVEL, forms: [[LEVEL.forms[0][0]], [a, edit(structuredClone(b))]] }; };
  // A spot in the maize.
  const inside = lintLevel(second((b) => { b.spots.item[6] = [25.5, -111]; return b; })).errors;
  assert.equal(inside.length, 1, inside.join('\n'));
  assert.match(inside[0], /^form a-b: rule 1: item spot at \(25\.5, -111\)/);
  // The lane 9 m farther west.
  const far = lintLevel(second((b) => { b.solids = b.solids.map((s) => ({ ...s, r: [s.r[0] === -12 ? -22 : s.r[0], s.r[1], s.r[2] === -18 ? -28 : s.r[2], s.r[3]] })); return b; })).errors;
  assert.ok(far.some((e) => /^form a-b: rule 10: the way is 5\d\d(\.\d)? m long, and 566\.8 m in the first form; 6 m apart are allowed/.test(e)), far.join('\n'));
  // What is wrong beyond the fields is wrong in each.
  const each = lintLevel({ ...LEVEL, forms: LEVEL.forms.map((of) => of.slice(0, 2)), checkpoints: LEVEL.checkpoints.filter((c) => c.id !== 'start') }).errors;
  assert.equal(each.length, 1, each.join('\n'));
  assert.doesNotMatch(each[0], /^form/);
});

test('forms: in each the way goes another way through the field, through every stretch of it', () => {
  const at = (form, z) => { const p = walks[form].find(([, pz]) => pz < z); return p[0]; };
  const rows = [[-11.5, -24, -32.5, -43, -53.5], [-110.5, -121, -132, -143, -153.5]];
  for (const [k, zs] of rows.entries()) {
    const ways = ['a', 'b', 'c'].map((id) => zs.map((z) => at(k ? `a-${id}` : `${id}-a`, z)));
    for (const [i, j] of [[0, 1], [0, 2], [1, 2]]) {
      const apart = ways[i].filter((x, n) => Math.abs(x - ways[j][n]) > 5).length;
      assert.ok(apart >= 3, `field ${k + 1}: forms ${i} and ${j} go the same way through ${zs.length - apart} rows of ${zs.length}`);
      // And none is another one seen in a mirror.
      const mirrored = ways[i].slice(0, 4).filter((x, n) => Math.abs(x + ways[j][n]) < 3).length;
      assert.ok(mirrored <= 2, `field ${k + 1}: forms ${i} and ${j}: ${ways[i]} and ${ways[j]}`);
    }
  }
});

test('forms: two of them have two ways, one past those who stand there and a longer one where nobody stands', () => {
  for (const [form, wall, back, least, most] of [['c-a', [5, -24, 9, -20], [0, 9], 8, 16], ['a-c', [-10, -121, 8, -118], [13, 23], 6, 14]]) {
    const ground = withForm(LEVEL, form);
    const round = compileLevel({ ...ground, solids: [...ground.solids, { r: wall, h: 2.4, kind: 'out' }] }, { doors: 'open' });
    const more = round.length - levels[form].length;
    assert.ok(more > least && more < most, `${form}: the other way is ${more.toFixed(1)} m longer`);
    const by = (points) => ground.spots.dormant.slice(...back).filter(([x, z]) => points.some((p) => Math.hypot(p[0] - x, p[1] - z) < 3.2)).length;
    const [past, empty] = [by(walks[form]), by(walkOf(round))];
    assert.ok(past >= empty + 3, `${form}: ${past} stand by the short way and ${empty} by the long one`);
  }
});

test('forms: whoever walks the way finds the rifle and the two boxes without a step aside, in each', () => {
  for (const form of ALL) {
    const { spots } = withForm(LEVEL, form);
    const taken = (list) => list.filter(({ at: [x, z] }) => walks[form].some((p) => Math.hypot(p[0] - x, p[1] - z) <= CONFIG.campaign.rules.takeRadius - 0.4));
    assert.equal(taken(spots.weapon).length, 1, `${form}: the rifle`);
    assert.ok(taken(spots.item.filter((s) => s.kind === 'ammo')).length >= 2, `${form}: ammunition`);
  }
});

test('forms: the first back stands 3 to 5 m beyond the first opening and a step from the way, whichever way one turns there', () => {
  for (const form of ['a-a', 'b-a', 'c-a']) {
    const way = walks[form];
    const out = way.findIndex(([, z]) => z < -5);
    const [x, z] = withForm(LEVEL, form).spots.dormant[0];
    const near = way.map((p) => Math.hypot(p[0] - x, p[1] - z));
    const i = near.indexOf(Math.min(...near));
    assert.ok(near[i] > 0.9 && near[i] < 1.5, `${form}: ${near[i].toFixed(2)} m from the way`);
    assert.ok(i > out && (i - out) / 2 > 2 && (i - out) / 2 < 6, `${form}: ${(i - out) / 2} m after the opening`);
    // From the road one sees no back: the first ones are in every run, and nobody is made in sight.
    const level = levels[form];
    const nav = createLevelNav(level);
    for (const [bx, bz] of withForm(LEVEL, form).spots.dormant.slice(0, 3)) assert.equal(nav.hasLineOfSight(level.start.x, level.start.z, bx, bz), false, `${form}: (${bx}, ${bz})`);
  }
});

test('forms: at the first two bends a lantern burns beside an opening, and where there are two ways, at the one where nobody stands', () => {
  for (const id of ['a', 'b', 'c']) {
    const form = `${id}-a`;
    const lamps = withForm(LEVEL, form).dress.find((d) => d.use === 'fieldLamps').at;
    assert.equal(lamps.length, 2);
    for (const [i, [x, z]] of lamps.entries()) {
      const south = [-8, -18][i];
      const row = maize(form, 0).filter((s) => s.r[3] === south);
      const gap = openings(row).find(([a, b]) => x > a - 0.6 && x < b + 0.6);
      assert.ok(gap && z > south && z < south + 0.6, `${form}: lantern ${i} hangs before the maize, at the edge of an opening`);
      assert.ok(x < gap[0] || x > gap[1] || Math.min(x - gap[0], gap[1] - x) < 0.8, `${form}: and leaves it free`);
      const [wx] = walks[form].find((p) => p[1] < south - 1);
      const watched = withForm(LEVEL, form).spots.dormant.slice(0, 9).filter(([bx, bz]) => bz < south && bz > south - 30 && bx > gap[0] && bx < gap[1]).length;
      if (id === 'c' && i === 1) assert.ok((wx < gap[0] || wx > gap[1]) && watched === 0, 'the longer way is the lit one');
      else assert.ok(wx > gap[0] && wx < gap[1], `${form}: the way goes through there (${wx})`);
    }
  }
});

test('forms: out of the first field one has a greenhouse right before one, the same three in each', () => {
  const sheds = LEVEL.solids.filter((s) => /^shed/.test(s.look || '') && s.r[3] > -64);
  assert.ok(sheds.length >= 6);
  const before = ([a, b]) => sheds.filter((s) => s.r[2] > a - 1 && s.r[0] < b + 1);
  const gaps = (id) => openings(maize(`${id}-a`, 0).filter((s) => s.r[1] === -57));
  const lit = [...new Set(gaps('a').flatMap(before))];
  assert.equal(lit.length, 3);
  for (const id of ['b', 'c']) for (const gap of gaps(id)) assert.equal(before(gap).filter((s) => lit.includes(s)).length, 1, `${id}: out of the maize at ${gap}`);
});

test('forms: nobody stands where one cannot pass them at 1.5 m, and one can go through each new field that far from everybody', () => {
  const STEP = 0.25;
  const BODY = CONFIG.player.radius;
  const NEAR = 1.5;
  for (const form of OTHERS) {
    const level = levels[form];
    for (const [z1, z0, from, to] of [[2, -58, 0, 9], [-95, -159, 13, 23]]) {
      const nx = Math.round((level.bounds.maxX - level.bounds.minX) / STEP);
      const nz = Math.round((z1 - z0) / STEP);
      const solids = level.colliders.filter((c) => c.solid && c.minZ < z1 && c.maxZ > z0 && c.maxY > 0.3);
      const free = (x, z) => Math.abs(x) < 30 - BODY && !solids.some((c) => x > c.minX - BODY && x < c.maxX + BODY && z > c.minZ - BODY && z < c.maxZ + BODY);
      const open = (backs) => {
        const ok = new Uint8Array(nx * nz);
        for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
          const x = level.bounds.minX + (i + 0.5) * STEP;
          const z = z1 - (j + 0.5) * STEP;
          ok[j * nx + i] = free(x, z) && !backs.some((p) => Math.hypot(p.x - x, p.z - z) < NEAR) ? 1 : 0;
        }
        // Whatever can be reached from the south side.
        const queue = [];
        for (let i = 0; i < nx; i++) if (ok[i] === 1) { ok[i] = 2; queue.push(i); }
        while (queue.length) {
          const c = queue.pop();
          for (const d of [c % nx ? c - 1 : -1, c % nx < nx - 1 ? c + 1 : -1, c - nx, c + nx]) if (ok[d] === 1) { ok[d] = 2; queue.push(d); }
        }
        return ok;
      };
      const backs = level.spots.dormant.slice(from, to);
      const round = open(backs);
      assert.ok(round.subarray((nz - 1) * nx).includes(2), `${form}: through the field from z ${z1}`);
      // And nobody shuts a way: what can be reached past them without a care can be reached round them. (A corner of a few hand's breadths aside.)
      let shut = 0;
      for (const v of round) if (v === 1) shut += 1;
      assert.ok(shut * STEP * STEP < 1, `${form}: ${(shut * STEP * STEP).toFixed(1)} m2 cannot be reached at ${NEAR} m from everybody`);
    }
  }
});

test('forms: where the way goes by between somebody who stands there and the maize, there is room for it', () => {
  // Everybody cuts a bend on its inside. Whoever stands there is touched in every run, however wide the other side is.
  // The one place where one has to step aside is the watched lane of the fork: that is what its other way is for.
  for (const form of OTHERS) {
    const level = levels[form];
    const way = walks[form];
    const shut = (x, z) => level.colliders.some((c) => c.solid && c.maxY > 0.3 && x > c.minX && x < c.maxX && z > c.minZ && z < c.maxZ);
    for (const { x, z } of [...level.spots.dormant.slice(0, 9), ...level.spots.dormant.slice(13, 23)]) {
      const near = way.map((p) => Math.hypot(p[0] - x, p[1] - z));
      const i = near.indexOf(Math.min(...near));
      if (near[i] >= 1.5) continue;
      const along = [way[i + 1][0] - way[i - 1][0], way[i + 1][1] - way[i - 1][1]];
      const long = Math.hypot(...along);
      const room = (side) => { let r = 0; while (r < 6 && !shut(x - (along[1] / long) * side * r, z + (along[0] / long) * side * r)) r += 0.1; return r; };
      const side = Math.sign((way[i][0] - x) * -along[1] + (way[i][1] - z) * along[0]) || 1;
      const free = near[i] < 0.35 ? Math.max(room(1), room(-1)) : room(side);
      if (form[0] === 'c' && x > 5 && x < 9 && z < -18 && z > -47) assert.ok(Math.max(free, room(-side)) >= 3, `${form}: (${x}, ${z}) in the lane`);
      else assert.ok(free >= 1.5, `${form}: the way passes (${x}, ${z}) at ${near[i].toFixed(1)} m, and only ${free.toFixed(1)} m are free there`);
    }
  }
});
