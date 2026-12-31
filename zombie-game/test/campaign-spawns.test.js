// Where the campaign's infected come from (src/campaign/spawns.js), on chapter 1 and its path
// grid with a seeded random source. What it pins: over more than 2 000 picks along the walk no
// spawn is placed in sight of a survivor and none outside the band; the share that needed an
// entry yard; the queue (three failed picks, a wait, then an entry that qualifies, and never a
// place in the open); and the Stander rules and the left-behind rule as tables of cases.
// Every placement is checked with path grids of the test's own, not with those the picker read.
// Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/config.js';
import { mulberry32 } from '../src/mathutil.js';
import { compileLevel, createLevelNav, traceWalk } from '../src/campaign/level.js';
import { LEVEL } from '../src/campaign/levels/c1-oldstreet.js';
import {
  createSpawns, createStanders, createCull, createEyeSight, drawStanders, standerFate, standerFacing,
  standerNotices, stepStanders, wakeStander, wakeByShot, wakeByAlarm,
} from '../src/campaign/spawns.js';

const D = CONFIG.campaign.director;
const BAND = D.spawn.band;

const level = compileLevel(LEVEL, { doors: 'open' });
const end = level.route.filter((p) => !p.optional).pop();
const route = createLevelNav(level);
route.updateTarget(end.x, end.z);
const walk = traceWalk(level, route).points;
const pool = [0, 1, 2, 3].map(() => createLevelNav(level));
const check = createLevelNav(level);              // the test's own grid: the picker never sees it

/** The path fields for survivors standing at these places, as src/campaign/fields.js will hand them over. */
function fieldsFor(survivors) {
  survivors.forEach((s, i) => pool[i].updateTarget(s.x, s.z));
  return { route, bySurvivor: pool.slice(0, survivors.length) };
}
const person = (p) => ({ x: p[0], z: p[1], alive: true });
const order = (side, why = 'tide', type = 'walker') => ({ kind: 'spawn', type, side, why });

/**
 * Walks the chapter and asks for `each` spawns ahead and `each` behind at every place, letting
 * every order run its whole course (picks, the wait, an entry) while the squad stands still.
 */
function walkAndPick({ squad, every, each, seed, sight, eye }) {
  const rng = mulberry32(seed);
  const fields = { route, bySurvivor: pool };
  const spawns = createSpawns(level, fields, D, rng, sight ? { sight } : {});
  const tally = { orders: 0, cell: 0, firstPick: 0, entry: 0, waiting: 0, seen: 0, offBand: 0, offSide: 0, badEntry: 0, eyeSeen: 0, places: 0 };
  const gap = 6;                                  // 3 m of walk between two of the squad
  for (let k = gap * (squad - 1) + 6; k < walk.length; k += every) {
    const survivors = [];
    for (let s = 0; s < squad; s++) survivors.push(person(walk[k - s * gap]));
    fields.bySurvivor = fieldsFor(survivors).bySurvivor;
    // Ahead and behind are told by the first of the list, the player (the companions keep to them).
    const lead = route.distanceTo(survivors[0].x, survivors[0].z);
    const rear = lead;
    const placed = [];
    for (const side of ['ahead', 'behind']) {
      for (let n = 0; n < each; n++) {
        spawns.take([order(side)]);
        tally.orders++;
        // 3 picks, then the 6 s wait, then the entry: 20 steps of half a second cover one whole round.
        for (let step = 0; step < 20 && spawns.pending > 0; step++) {
          for (const p of spawns.update(0.5, survivors)) { placed.push({ ...p, first: step === 0 }); }
        }
        if (spawns.pending > 0) { tally.waiting++; spawns.clear(); }
      }
    }
    tally.places++;
    // ---- the check, on the test's own grid ----
    const nearest = placed.map(() => Infinity);
    for (const s of survivors) {
      check.updateTarget(s.x, s.z);
      placed.forEach((p, i) => {
        nearest[i] = Math.min(nearest[i], check.distanceTo(p.x, p.z));
        if (check.hasLineOfSight(p.x, p.z, s.x, s.z)) tally.seen++;
        if (eye && eye(p.x, p.z, s.x, s.z)) tally.eyeSeen++;
      });
    }
    placed.forEach((p, i) => {
      assert.ok(check.isWalkable(p.x, p.z), `(${p.x}, ${p.z}) is open ground`);
      if (p.via === 'cell') {
        tally.cell++;
        if (p.first) tally.firstPick++;
        if (!(nearest[i] >= BAND[0] && nearest[i] <= BAND[1])) tally.offBand++;
        const left = route.distanceTo(p.x, p.z);
        if (p.side === 'ahead' ? !(left < lead) : !(left > rear)) tally.offSide++;
      } else {
        tally.entry++;
        const yard = level.spots.entry.some((e) => Math.abs(e.x - p.x) <= 2 && Math.abs(e.z - p.z) <= 2);
        if (!yard || !(nearest[i] >= D.spawn.entryClear)) tally.badEntry++;
      }
    });
  }
  return tally;
}
const pct = (a, b) => `${((100 * a) / b).toFixed(1)} %`;

test('over 2 000 picks along the walk: none in sight of the survivor, none outside the band', (t) => {
  const eye = createEyeSight(level);
  const r = walkAndPick({ squad: 1, every: 2, each: 4, seed: 20261, eye });
  t.diagnostic(`solo: ${r.orders} orders at ${r.places} places 1 m apart: ${r.cell} placed on a hidden cell (${pct(r.cell, r.orders)}; ${pct(r.firstPick, r.orders)} by the first pick), ${r.entry} needed an entry yard (${pct(r.entry, r.orders)}), ${r.waiting} kept waiting (${pct(r.waiting, r.orders)})`);
  t.diagnostic(`solo: in sight on the grid ${r.seen}, in sight at eye height ${r.eyeSeen}, outside the band ${r.offBand}, on the wrong side ${r.offSide}, bad entries ${r.badEntry}`);
  assert.ok(r.orders >= 2000, `${r.orders} orders`);
  assert.equal(r.seen, 0, 'placements in sight of the survivor on the path grid');
  assert.equal(r.eyeSeen, 0, 'placements the survivor sees over a low prop');
  assert.equal(r.offBand, 0, 'placements outside the band of 14 to 34 m of path');
  assert.equal(r.offSide, 0, 'placements on the other side than ordered');
  assert.equal(r.badEntry, 0, 'entry placements that are not in a yard, or within 12 m of path');
  assert.equal(r.cell + r.entry + r.waiting, r.orders);
  // The shares as measured when this was written: 84.1 % by a hidden cell, 14.9 % by an entry
  // yard, 1.0 % still waiting after one whole round. A picker that finds far fewer has lost its way.
  assert.ok(r.cell / r.orders >= 0.75, `only ${pct(r.cell, r.orders)} found a hidden cell`);
  assert.ok(r.entry / r.orders <= 0.22, `${pct(r.entry, r.orders)} needed an entry`);
  assert.ok(r.waiting / r.orders <= 0.03, `${pct(r.waiting, r.orders)} kept waiting`);
});

test('a squad of four, 3 m apart: hidden from all four, in the band of the nearest, ahead of the player or behind the player', (t) => {
  const eye = createEyeSight(level);
  const r = walkAndPick({ squad: 4, every: 10, each: 4, seed: 20262, eye });
  t.diagnostic(`squad of four: ${r.orders} orders at ${r.places} places 5 m apart: ${r.cell} on a hidden cell (${pct(r.cell, r.orders)}), ${r.entry} by an entry (${pct(r.entry, r.orders)}), ${r.waiting} kept waiting (${pct(r.waiting, r.orders)})`);
  assert.ok(r.orders >= 400);
  assert.deepEqual([r.seen, r.eyeSeen, r.offBand, r.offSide, r.badEntry], [0, 0, 0, 0, 0]);
  assert.ok(r.cell / r.orders >= 0.7, `only ${pct(r.cell, r.orders)} found a hidden cell`);
});

test('ahead and behind are told by the player: a companion who has fallen far back moves neither', () => {
  const k = Math.floor(walk.length / 2);
  const human = person(walk[k]);
  const left = route.distanceTo(human.x, human.z);
  // A companion 40 m of walk back.
  const back = person(walk[k - 80]);
  assert.ok(route.distanceTo(back.x, back.z) > left + 30);
  for (const mates of [[back]]) {
    const survivors = [human, ...mates];
    const fields = { route, bySurvivor: fieldsFor(survivors).bySurvivor };
    const spawns = createSpawns(level, fields, D, mulberry32(77));
    let behind = 0;
    let between = 0;
    for (let n = 0; n < 200; n++) {
      const p = spawns.pickHidden('behind', BAND, survivors);
      if (!p) continue;
      behind += 1;
      const at = route.distanceTo(p.x, p.z);
      assert.ok(at > left, `(${p.x}, ${p.z}) is behind the player`);
      if (at < route.distanceTo(back.x, back.z)) between += 1;
      assert.equal(spawns.seen(p.x, p.z, survivors), false, 'and seen by nobody of the list');
      const ahead = spawns.pickHidden('ahead', BAND, survivors);
      if (ahead) assert.ok(route.distanceTo(ahead.x, ahead.z) < left, 'ahead is ahead of the player');
    }
    assert.ok(behind >= 20, `${behind} of 200 picks behind the player`);
    assert.ok(between > 0, 'some of them ahead of the companion who fell back');
  }
  // Without the player it is the living who are left: ahead of the first of them, behind the last.
  const dead = { ...human, alive: false };
  const front = person(walk[k + 40]);
  const pair = [dead, front, back];
  const fields = { route, bySurvivor: fieldsFor(pair).bySurvivor };
  const spawns = createSpawns(level, fields, D, mulberry32(78));
  let found = 0;
  for (let n = 0; n < 200; n++) {
    const p = spawns.pickHidden('behind', BAND, pair);
    if (!p) continue;
    found += 1;
    assert.ok(route.distanceTo(p.x, p.z) > route.distanceTo(back.x, back.z), 'behind the last of the living');
  }
  assert.ok(found > 0);
});

test('with the path grid\'s test alone, as the design words it: hidden on the grid, and often in plain view', (t) => {
  const eye = createEyeSight(level);
  const gridOnly = (ax, az, bx, bz) => pool[0].hasLineOfSight(ax, az, bx, bz);
  const r = walkAndPick({ squad: 1, every: 2, each: 4, seed: 20261, sight: gridOnly, eye });
  t.diagnostic(`solo, the grid's test alone: ${r.orders} orders: ${r.cell} on a hidden cell (${pct(r.cell, r.orders)}; ${pct(r.firstPick, r.orders)} by the first pick), ${r.entry} by an entry (${pct(r.entry, r.orders)}), ${r.waiting} kept waiting; of the ${r.cell + r.entry} placed, ${r.eyeSeen} are seen at eye height over a low prop or the river (${pct(r.eyeSeen, r.cell + r.entry)})`);
  assert.deepEqual([r.seen, r.offBand, r.offSide, r.badEntry], [0, 0, 0, 0]);
  // This is why the default tests the eye's line too. If a later level, or a later rule for
  // props, brings this near zero, the grid's test alone would do again.
  assert.ok(r.eyeSeen > 0);
});

test('the same seed gives the same places', () => {
  const run = () => {
    const survivors = [person(walk[160])];       // 80 m into the walk, in Old Street
    const spawns = createSpawns(level, fieldsFor(survivors), D, mulberry32(5));
    spawns.take([order('ahead'), order('behind'), order('ahead'), order('behind')]);
    return spawns.update(0.1, survivors).map((p) => [p.x, p.z, p.side]);
  };
  const a = run();
  assert.ok(a.length >= 3, `${a.length} of 4 placed`);
  assert.deepEqual(run(), a);
});

test('one pick is 48 probes of two draws each, and stops at the first cell that holds', () => {
  const survivors = [person(walk[160])];
  let draws = 0;
  const seeded = mulberry32(9);
  const spawns = createSpawns(level, fieldsFor(survivors), D, () => { draws++; return seeded(); });
  assert.equal(spawns.pickHidden('ahead', [1000, 2000], survivors), null, 'no cell is 1 km of path away');
  assert.equal(draws, D.spawn.probes * 2);
  assert.equal(D.spawn.probes, 48);
  let spot = null;
  for (let pick = 0; pick < 10 && !spot; pick++) {
    draws = 0;
    spot = spawns.pickHidden('ahead', BAND, survivors);
    assert.ok(draws <= D.spawn.probes * 2 && draws % 2 === 0);
  }
  assert.ok(spot, 'ten picks in Old Street find a hidden cell ahead');
  assert.ok(draws < D.spawn.probes * 2, 'the pick that found one stopped there');
});

test('two orders of one step never take the same cell', () => {
  const survivors = [person(walk[300])];
  const spawns = createSpawns(level, fieldsFor(survivors), D, mulberry32(77));
  const seenCells = new Set();
  for (let round = 0; round < 40; round++) {
    spawns.take(Array.from({ length: 6 }, () => order('behind')));
    const placed = spawns.update(0.1, survivors);
    const keys = placed.map((p) => `${p.x},${p.z}`);
    assert.equal(new Set(keys).size, keys.length);
    keys.forEach((k) => seenCells.add(k));
    spawns.clear();
  }
  assert.ok(seenCells.size > 40, 'the picks spread over the hidden ground');
});

test('the queue: three failed picks, a wait of 6 s, then an entry yard that qualifies', () => {
  // On the county road beside the west yard: its entry is hidden behind the yard's wall.
  const survivors = [{ x: 0, z: -10, alive: true }];
  const spawns = createSpawns(level, fieldsFor(survivors), D, mulberry32(3));
  const nowhere = [1000, 2000];                   // a band no cell is in: every pick fails
  spawns.take([order('ahead')]);
  const steps = [];
  for (let i = 0; i < 80 && spawns.pending > 0; i++) {
    const placed = spawns.update(0.1, survivors, nowhere);
    steps.push(placed.length);
    if (placed.length) {
      assert.equal(placed[0].via, 'entry');
      const yard = level.spots.entry[0];
      assert.ok(Math.abs(placed[0].x - yard.x) <= 2 && Math.abs(placed[0].z - yard.z) <= 2, 'the west yard of the county road');
      assert.equal(check.hasLineOfSight(placed[0].x, placed[0].z, 0, -10), false);
    }
  }
  assert.equal(spawns.pending, 0);
  assert.equal(spawns.stats.failedPicks, D.spawn.picks);
  assert.equal(D.spawn.picks, 3);
  // Three steps of picking, then 6 s of waiting in steps of 0.1 s, and the entry at the end of it.
  assert.ok(steps.length >= 3 + 59 && steps.length <= 3 + 61, `${steps.length} steps`);
  assert.deepEqual(spawns.stats, { placed: 1, byCell: 0, byEntry: 1, failedPicks: 3, dropped: 0 });
});

test('no entry qualifies: the spawn keeps waiting and is never put in the open', () => {
  // In the start shelter with the shutter down nothing outside has a path to the survivor.
  const shut = compileLevel(LEVEL);
  const nav = createLevelNav(shut);
  const survivors = [{ x: shut.start.x, z: shut.start.z, alive: true }];
  nav.updateTarget(survivors[0].x, survivors[0].z);
  const spawns = createSpawns(shut, { route, bySurvivor: [nav] }, D, mulberry32(4));
  spawns.take([order('ahead'), order('behind'), order('entry', 'hold')]);
  let placed = 0;
  for (let i = 0; i < 400; i++) placed += spawns.update(0.1, survivors).length;      // 40 s
  assert.equal(placed, 0);
  assert.equal(spawns.pending, 3);
  assert.ok(spawns.stats.failedPicks >= 3 * 2 * 5, 'the picks start over after every wait');
});

test('an entry is not used with a survivor within 12 m of path, in sight of one, or too far to matter', () => {
  const yard = level.spots.entry[0];              // (-19, -31), the west yard of the county road
  const cases = [
    // where the survivor stands -> may the yard be used?
    [{ x: 0, z: -10 }, true],
    [{ x: -17, z: -31 }, false],                  // inside the yard
    [{ x: -8, z: -31 }, false],                   // at the yard's gap, looking in
    [{ x: 0, z: -130 }, false],                   // far up the street: what came out would be left behind
  ];
  for (const [at, may] of cases) {
    const survivors = [{ ...at, alive: true }];
    const spawns = createSpawns(level, fieldsFor(survivors), D, mulberry32(8));
    let used = false;
    for (let i = 0; i < 30; i++) {
      const spot = spawns.pickEntry(null, survivors, true);
      if (spot && spot.entry === yard) used = true;
    }
    assert.equal(used, may, JSON.stringify(at));
  }
  assert.equal(D.spawn.entryClear, 12);
});

test('orders for the side "entry" go to a yard at once; a drop order takes back what still waits', () => {
  const survivors = [{ x: 0, z: -224, alive: true }];       // south of the checkpoint gate
  const spawns = createSpawns(level, fieldsFor(survivors), D, mulberry32(11));
  spawns.take([order('entry', 'hold'), order('entry', 'hold'), order('entry', 'hold')]);
  const placed = spawns.update(0.1, survivors).map((p) => ({ ...p }));
  assert.ok(placed.length >= 2);
  for (const p of placed) {
    assert.equal(p.via, 'entry');
    assert.equal(check.hasLineOfSight(p.x, p.z, 0, -224), false);
  }
  assert.equal(new Set(placed.map((p) => `${p.x},${p.z}`)).size, placed.length);
  spawns.clear();
  spawns.take([order('ahead', 'tide'), order('ahead', 'dread'), order('behind', 'tide')]);
  spawns.take([{ kind: 'drop', why: 'tide' }, { kind: 'state', state: 'lull' }]);
  assert.equal(spawns.pending, 1);
  assert.equal(spawns.stats.dropped, 2);
});

test('orders that come one after the other: once one has a place no other of them looks for one for so long; all the others do', () => {
  const survivors = [{ x: 0, z: -224, alive: true }];
  const spawns = createSpawns(level, fieldsFor(survivors), D, mulberry32(11));
  const one = { ...order('entry', 'more'), apart: 0.6 };
  spawns.take([one, one, one, order('entry', 'hold'), one]);
  const at = { more: [], hold: [] };
  for (let i = 0; i < 40; i++) for (const p of spawns.update(0.1, survivors)) at[p.why].push(i);
  assert.equal(at.more.length, 4);
  assert.ok(at.more.slice(1).every((t, i) => t - at.more[i] >= 6), at.more.join());
  assert.ok(at.more[1] - at.more[0] < 9 && at.hold[0] < 3, 'and not longer, and nobody else waits for them');
  // Nothing of it is left to the next try.
  spawns.take([one]);
  assert.ok(spawns.update(0.1, survivors).length <= 1);
  spawns.clear();
  spawns.take([one, order('entry', 'hold')]);
  let left = 0;
  for (let i = 0; i < 4; i++) left += spawns.update(0.1, survivors).filter((p) => p.why === 'more').length;
  assert.equal(left, 1);
});

test('the dead are left out: only the living are hidden from and measured from', () => {
  const a = person(walk[300]);
  const b = { ...person(walk[120]), alive: false };
  const survivors = [a, b];
  const spawns = createSpawns(level, fieldsFor(survivors), D, mulberry32(12));
  for (let i = 0; i < 50; i++) {
    const spot = spawns.pickHidden('behind', BAND, survivors);
    if (!spot) continue;
    const d = pool[0].distanceTo(spot.x, spot.z);
    assert.ok(d >= BAND[0] && d <= BAND[1]);
  }
  assert.equal(spawns.pickHidden('ahead', BAND, [{ ...a, alive: false }]), null, 'with nobody alive nothing is placed');
});

// ---- Standers -------------------------------------------------------------------------------------

test('which Standers stand: each spot with probability 0.6, one in ten a runner, from the run\'s stream', () => {
  const S = D.standers;
  assert.deepEqual([S.share, S.runners, S.create, S.skip, S.max], [0.6, 0.1, 80, 45, 10]);
  const a = drawStanders(47, S, mulberry32(1));
  assert.deepEqual(drawStanders(47, S, mulberry32(1)), a, 'the same seed, the same Standers');
  assert.notDeepEqual(drawStanders(47, S, mulberry32(2)), a);
  assert.equal(a.length, 47);
  let stand = 0;
  let runners = 0;
  const runs = 2000;
  for (let seed = 1; seed <= runs; seed++) {
    for (const s of drawStanders(47, S, mulberry32(seed))) {
      if (s) stand++;
      if (s === 'runner') runners++;
      assert.ok(s === null || s === 'walker' || s === 'runner');
    }
  }
  assert.ok(Math.abs(stand / (47 * runs) - 0.6) < 0.01, `share ${stand / (47 * runs)}`);
  assert.ok(Math.abs(runners / stand - 0.1) < 0.01, `runners ${runners / stand}`);
  // By the stream's own numbers: under 0.6 it stands, and the next draw under 0.1 makes it a runner.
  const fixed = (list) => { let i = 0; return () => list[i++]; };
  assert.deepEqual(drawStanders(4, S, fixed([0.59, 0.5, 0.6, 0.0, 0.09, 0.99, 0.2])), ['walker', null, 'runner', null]);
  assert.equal(S.sure, 0, 'no place is sure of one but where a level says so');
  assert.deepEqual(drawStanders(4, { ...S, sure: 2 }, fixed([0.7, 0.5, 0.8, 0.05, 0.9, 0.59, 0.2])), ['walker', 'runner', null, 'walker']);
});

test('when a Stander is created, when it is skipped', () => {
  const S = D.standers;
  const cases = [
    // metres from the leader, seen, standing now, room in the level -> fate
    [200, false, 0, 9, 'wait'],
    [80.1, false, 0, 9, 'wait'],
    [80, false, 0, 9, 'create'],
    [60, false, 9, 9, 'create'],
    [60, false, 10, 9, 'wait'],          // ten stand already
    [60, false, 0, 0, 'wait'],           // the level is full
    [60, true, 0, 9, 'wait'],            // in sight: not yet
    [45.1, true, 0, 9, 'wait'],
    [45, true, 0, 9, 'skip'],            // still in sight with the leader this near: not in this run
    [10, true, 0, 9, 'skip'],
    [45, false, 0, 9, 'create'],
    [30, false, 10, 9, 'skip'],
    [30, false, 0, 0, 'skip'],
    [0, false, 3, 2, 'create'],
  ];
  for (const [away, seen, standing, room, fate] of cases) {
    assert.equal(standerFate(S, { away, seen, standing, room }), fate, JSON.stringify([away, seen, standing, room]));
  }
  assert.equal(standerFate(S, { away: 50, seen: false, standing: 0 }), 'create', 'without a room given there is room');
});

test('along the walk of chapter 1: every Stander is created unseen, within 80 m, never more than 10 at once', (t) => {
  const S = D.standers;
  let created = 0;
  let skipped = 0;
  let drawnAll = 0;
  let seenAtBirth = 0;
  let most = 0;
  for (let seed = 1; seed <= 20; seed++) {
    const drawn = drawStanders(level.spots.dormant.length, S, mulberry32(seed));
    drawnAll += drawn.filter(Boolean).length;
    const standers = createStanders(level, drawn, S);
    const standing = [];
    for (let k = 0; k < walk.length; k += 2) {
      const me = person(walk[k]);
      const metres = level.length - route.distanceTo(me.x, me.z);
      // A Stander the survivor has walked 12 m past is taken to be dealt with.
      for (let i = standing.length - 1; i >= 0; i--) if (metres - standing[i].metres > 12) standing.splice(i, 1);
      const plan = standers.plan(metres, (x, z) => check.hasLineOfSight(x, z, me.x, me.z), standing.length, 24 - standing.length);
      for (const st of plan.create) {
        const spot = level.spots.dormant[st.index];
        assert.equal(drawn[st.index], st.type);
        assert.ok(Math.abs(spot.metres - metres) <= S.create);
        if (route.hasLineOfSight(spot.x, spot.z, me.x, me.z)) seenAtBirth++;
        assert.ok(Math.abs(Math.hypot(st.dirX, st.dirZ) - 1) < 1e-9);
        standing.push({ metres: spot.metres });
      }
      for (const i of plan.skip) assert.ok(Math.abs(level.spots.dormant[i].metres - metres) <= S.skip);
      created += plan.create.length;
      skipped += plan.skip.length;
      most = Math.max(most, standing.length);
    }
    assert.equal(standers.waiting, 0, `seed ${seed}: every drawn Stander was created or skipped by the end of the walk`);
    assert.deepEqual(standers.fates.map((f) => f !== 'none'), drawn.map(Boolean));
  }
  t.diagnostic(`20 runs: ${drawnAll} Standers drawn, ${created} created (${pct(created, drawnAll)}), ${skipped} skipped for being in sight or for want of room (${pct(skipped, drawnAll)}); most standing at once ${most}`);
  assert.equal(seenAtBirth, 0);
  assert.equal(created + skipped, drawnAll);
  assert.ok(most <= S.max);
  assert.ok(created / drawnAll >= 0.7, `only ${pct(created, drawnAll)} of the drawn Standers were created`);
});

test('a restart at a checkpoint leaves out the Standers behind it', () => {
  const drawn = level.spots.dormant.map(() => 'walker');
  const market = level.checkpoints.find((c) => c.id === 'market');
  const standers = createStanders(level, drawn, D.standers, { from: market.metres });
  level.spots.dormant.forEach((spot, i) => assert.equal(standers.fates[i], spot.metres >= market.metres ? 'wait' : 'none'));
  assert.ok(standers.waiting > 5 && standers.waiting < 47);
});

test('a Stander faces the nearest lamp that burns', () => {
  for (const spot of level.spots.dormant) {
    const f = standerFacing(level, spot.x, spot.z);
    const lamp = level.lamps[f.lamp];
    assert.equal(lamp.dead, false);
    for (const other of level.lamps) {
      if (!other.dead) assert.ok(Math.hypot(lamp.x - spot.x, lamp.z - spot.z) <= Math.hypot(other.x - spot.x, other.z - spot.z) + 1e-9);
    }
    // The yaw is the zombie system's: a body with this yaw looks along (-sin, -cos).
    assert.ok(Math.abs(-Math.sin(f.yaw) - f.dirX) < 1e-9 && Math.abs(-Math.cos(f.yaw) - f.dirZ) < 1e-9);
    assert.ok(Math.abs((lamp.x - spot.x) * f.dirZ - (lamp.z - spot.z) * f.dirX) < 1e-6, 'the direction points at the lamp');
  }
  // A lamp that is out is passed over; with every lamp out it looks the way the squad travels.
  const spot = level.spots.dormant[0];
  const first = standerFacing(level, spot.x, spot.z).lamp;
  assert.notEqual(standerFacing(level, spot.x, spot.z, (i) => i !== first).lamp, first);
  assert.deepEqual(standerFacing(level, spot.x, spot.z, () => false), { dirX: 0, dirZ: -1, yaw: Math.atan2(-0, 1), lamp: -1 });
});

test('when a Stander wakes: within 10 m inside its 120 degree view, or within 4 m anywhere', () => {
  const W = D.standers.wake;
  assert.deepEqual(W, { view: 10, viewAngle: 120, near: 4, shot: 12, chain: 5, chainDelay: 0.4 });
  const st = { x: 0, z: 0, dirX: 0, dirZ: -1 };          // looks along -Z
  const deg = (d) => (d * Math.PI) / 180;
  const at = (angle, dist) => ({ x: Math.sin(deg(angle)) * dist, z: -Math.cos(deg(angle)) * dist, alive: true });
  const cases = [
    // degrees off its facing, metres away -> what it notices
    [0, 10, 'view'],
    [0, 10.1, null],
    [59, 9, 'view'],
    [-59, 9, 'view'],
    [61, 9, null],
    [180, 9, null],
    [180, 4.1, null],
    [180, 4, 'near'],
    [90, 3, 'near'],
    [0, 2, 'near'],
  ];
  for (const [angle, dist, why] of cases) assert.equal(standerNotices(W, st, [at(angle, dist)]), why, `${angle} degrees, ${dist} m`);
  assert.equal(standerNotices(W, st, [at(180, 9), at(30, 8)]), 'view', 'any survivor will do');
  assert.equal(standerNotices(W, st, [{ ...at(0, 2), alive: false }]), null, 'the dead wake nobody');
  // With a sight test passed in, the view rule needs a clear line; the 4 m rule does not.
  const wall = () => false;
  assert.equal(standerNotices(W, st, [at(0, 8)], wall), null);
  assert.equal(standerNotices(W, st, [at(0, 3)], wall), 'near');
});

test('waking spreads: a neighbour within 5 m wakes 0.4 s later, and its neighbours 0.4 s after that', () => {
  const W = D.standers.wake;
  const mk = (x) => ({ x, z: 0, dirX: 0, dirZ: 1, awake: false });
  const list = [mk(0), mk(4.9), mk(9.8), mk(15), mk(30)];      // the fourth is 5.2 m from the third
  const far = [{ x: 0, z: -100, alive: true }];
  assert.equal(wakeStander(W, list, list[0], 'hurt'), true);
  assert.equal(wakeStander(W, list, list[0], 'hurt'), false, 'it wakes once');
  const log = [];
  for (let step = 1; step <= 300; step++) {
    for (const st of stepStanders(W, 0.01, list, far)) log.push([list.indexOf(st), st.woke, Math.round(step) / 100]);
  }
  assert.equal(log.length, 2, 'in 3 s the chain ends at the gap of 5.2 m');
  assert.deepEqual(log[0].slice(0, 2), [1, 'chain']);
  assert.ok(Math.abs(log[0][2] - 0.4) <= 0.011, `first neighbour after ${log[0][2]} s`);
  assert.deepEqual(log[1].slice(0, 2), [2, 'chain']);
  assert.ok(Math.abs(log[1][2] - 0.8) <= 0.021, `second after ${log[1][2]} s`);
  assert.deepEqual(list.map((s) => s.awake), [true, true, true, false, false]);
  // A survivor who walks up wakes one, and the chain takes its neighbour.
  const pair = [mk(0), mk(4.5)];
  const woken = stepStanders(W, 0.1, pair, [{ x: 0, z: 2, alive: true }]);
  assert.deepEqual(woken, [pair[0]]);
  assert.equal(pair[0].woke, 'near');
  assert.equal(pair[1].awake, false, 'not in the same step');
  for (let i = 0; i < 5; i++) stepStanders(W, 0.1, pair, far);
  assert.equal(pair[1].woke, 'chain');
});

test('a shot within 12 m wakes a Stander, an alarm wakes all within its reach, and being hurt wakes it', () => {
  const W = D.standers.wake;
  const mk = (x) => ({ x, z: 0, dirX: 0, dirZ: 1, awake: false });
  const list = [mk(0), mk(12), mk(12.1), mk(40)];
  assert.deepEqual(wakeByShot(W, list, 0, 0), [list[0], list[1]]);
  assert.deepEqual(list.map((s) => s.woke), ['shot', 'shot', undefined, undefined]);
  assert.equal(list[2].wakeIn, W.chainDelay, 'the one just out of earshot stands within 5 m of one that woke');
  assert.deepEqual(wakeByShot(W, list, 0, 0), [], 'the awake are not woken again');
  const more = [mk(0), mk(30), mk(36)];
  assert.deepEqual(wakeByAlarm(W, more, 0, 0, 35), [more[0], more[1]]);
  const one = [mk(0)];
  wakeStander(W, one, one[0], 'hurt');
  assert.deepEqual([one[0].awake, one[0].woke], [true, 'hurt']);
});

// ---- left behind ----------------------------------------------------------------------------------

test('who is left behind: more than 60 m back and unseen for 10 s, or without a way for 2 s', () => {
  const B = D.behind;
  assert.deepEqual(B, { metres: 60, unseen: 10, lost: 2 });
  const cases = [
    // behind (m), seen, lost, for how long (s) -> removed
    [61, false, false, 10.05, true],
    [61, false, false, 9.9, false],
    [60, false, false, 30, false],                // exactly 60 m is not more than 60 m
    [200, true, false, 30, false],                // in sight: it stays however far back
    [-20, false, false, 30, false],               // ahead of the squad
    [0, false, true, 2.05, true],                 // no way to anybody
    [0, true, true, 2.05, true],
    [0, false, true, 1.9, false],
  ];
  for (const [behind, seen, lost, seconds, removed] of cases) {
    const cull = createCull(B);
    let out = false;
    for (let i = 0, n = Math.round(seconds * 20); i < n && !out; i++) out = cull.judge('z', 0.05, { behind, seen, lost });
    assert.equal(out, removed, JSON.stringify([behind, seen, lost, seconds]));
  }
  // Being seen, or catching up, starts the 10 s again.
  const cull = createCull(B);
  const z = {};
  for (let i = 0; i < 180; i++) assert.equal(cull.judge(z, 0.05, { behind: 80, seen: false, lost: false }), false);     // 9 s
  cull.judge(z, 0.05, { behind: 80, seen: true, lost: false });
  for (let i = 0; i < 180; i++) assert.equal(cull.judge(z, 0.05, { behind: 80, seen: false, lost: false }), false);
  cull.judge(z, 0.05, { behind: 50, seen: false, lost: false });
  for (let i = 0; i < 199; i++) assert.equal(cull.judge(z, 0.05, { behind: 80, seen: false, lost: false }), false);
  assert.equal(cull.judge(z, 0.05, { behind: 80, seen: false, lost: false }), true);
  assert.equal(cull.size, 0, 'what was removed is forgotten');
  // Each zombie has its own clocks, and a dead one is forgotten.
  const a = {};
  const b = {};
  for (let i = 0; i < 150; i++) cull.judge(a, 0.05, { behind: 80, seen: false, lost: false });
  cull.judge(b, 0.05, { behind: 80, seen: false, lost: false });
  assert.equal(cull.size, 2);
  cull.forget(a);
  assert.equal(cull.size, 1);
  for (let i = 0; i < 60; i++) assert.equal(cull.judge(a, 0.05, { behind: 80, seen: false, lost: false }), false, 'forgotten: its 10 s start again');
});
