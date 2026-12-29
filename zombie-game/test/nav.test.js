// Unit tests for the navigation grid / flow field (src/nav.js). Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { createNav } from '../src/nav.js';
import { mulberry32, rayAABB } from '../src/mathutil.js';

// ---- helpers ------------------------------------------------------------------------------

function box(minX, maxX, minZ, maxZ, extra = {}) {
  return { minX, maxX, minY: 0, maxY: 3, minZ, maxZ, solid: true, bullets: true, active: true, ...extra };
}

/**
 * Nav from an ASCII map: one character per 1 m cell, '#' = blocked (a box covering exactly
 * that cell, agent radius 0). Cell (col, row) has its centre at (col + 0.5, row + 0.5).
 * Any other character is open ground; letters can be looked up with `at(char)`.
 */
function asciiNav(lines) {
  const rows = lines.length;
  const cols = lines[0].length;
  const colliders = [];
  const marks = {};
  const blocked = [];
  for (let r = 0; r < rows; r++) {
    assert.equal(lines[r].length, cols, 'ragged test map');
    blocked.push([]);
    for (let c = 0; c < cols; c++) {
      const ch = lines[r][c];
      blocked[r].push(ch === '#');
      if (ch === '#') colliders.push(box(c, c + 1, r, r + 1));
      else if (ch !== '.') marks[ch] = { x: c + 0.5, z: r + 0.5, c, r };
    }
  }
  const nav = createNav({ bounds: { minX: 0, maxX: cols, minZ: 0, maxZ: rows }, colliders, cellSize: 1, agentRadius: 0 });
  return { nav, cols, rows, blocked, at: (ch) => marks[ch] };
}

/** Straightforward O(n²) Dijkstra with the rules of the contract; returns metres per cell. */
function referenceDistances(blocked, targetC, targetR) {
  const rows = blocked.length;
  const cols = blocked[0].length;
  const dist = blocked.map((row) => row.map(() => Infinity));
  const done = blocked.map((row) => row.map(() => false));
  const open = (c, r) => c >= 0 && r >= 0 && c < cols && r < rows && !blocked[r][c];
  dist[targetR][targetC] = 0;
  for (;;) {
    let bc = -1;
    let br = -1;
    let best = Infinity;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) if (!done[r][c] && dist[r][c] < best) { best = dist[r][c]; bc = c; br = r; }
    }
    if (bc < 0) break;
    done[br][bc] = true;
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        if (!dc && !dr) continue;
        const c = bc + dc;
        const r = br + dr;
        if (!open(c, r)) continue;
        if (dc && dr && !(open(bc + dc, br) && open(bc, br + dr))) continue;   // no corner cutting
        const nd = best + (dc && dr ? 14 : 10);
        if (nd < dist[r][c]) dist[r][c] = nd;
      }
    }
  }
  return dist.map((row) => row.map((d) => d / 10));
}

function randomAsciiMap(rng, cols, rows, density) {
  const lines = [];
  for (let r = 0; r < rows; r++) {
    let line = '';
    for (let c = 0; c < cols; c++) line += rng() < density ? '#' : '.';
    lines.push(line);
  }
  return lines;
}

/** A random point (not just a cell centre) on open ground. */
function randomOpenPoint(nav, rng, minX, maxX, minZ, maxZ) {
  for (;;) {
    const x = minX + rng() * (maxX - minX);
    const z = minZ + rng() * (maxZ - minZ);
    if (nav.isWalkable(x, z)) return { x, z };
  }
}

const STEP = 0.2;

/**
 * Walk an agent along sampleDir in 0.2 m steps until it is within `arrive` of (tx, tz), or
 * until `arrived(x, z)` says so. Asserts on every step that sampleDir succeeds with a unit
 * vector and that the agent never stands in a blocked cell. Returns the distance walked.
 */
function walkToTarget(nav, start, tx, tz, { arrive = 0.25, arrived = null, label = '' } = {}) {
  const out = { x: 0, z: 0 };
  let x = start.x;
  let z = start.z;
  const route = nav.distanceTo(x, z);
  assert.ok(Number.isFinite(route), `${label} start ${x},${z} has no path`);
  const maxSteps = Math.ceil((route * 1.25 + 4) / STEP);
  let walked = 0;
  for (let s = 0; s <= maxSteps; s++) {
    if (arrived ? arrived(x, z) : Math.hypot(tx - x, tz - z) <= arrive) return walked;
    assert.equal(nav.sampleDir(x, z, out), true, `${label} sampleDir failed at ${x},${z}`);
    assert.ok(Math.abs(Math.hypot(out.x, out.z) - 1) < 1e-9, `${label} direction is not unit length at ${x},${z}`);
    x += out.x * STEP;
    z += out.z * STEP;
    walked += STEP;
    assert.ok(nav.isWalkable(x, z), `${label} agent from ${start.x},${start.z} entered a blocked cell at ${x},${z}`);
  }
  assert.fail(`${label} agent from ${start.x},${start.z} did not arrive within ${maxSteps} steps (route ${route} m), stuck at ${x},${z}`);
  return walked;
}

// A 40 x 40 m yard: a U-shaped trap (open to the north) plus boxes, some off the grid.
function trapYard() {
  const colliders = [
    box(14, 15, 10, 22), box(25, 26, 10, 22), box(14, 26, 21, 22),      // the U
    box(5, 8, 5, 9), box(30, 34, 6, 8), box(6, 10, 28, 31), box(28, 31, 26, 33),
    box(18, 22, 34, 36), box(2, 4, 18, 20),
    box(9.3, 11.7, 14.2, 17.9), box(31.5, 36.2, 15.4, 18.1), box(17.4, 18.3, 3.2, 6.6),
    // perimeter walls just outside the bounds, like the real arena
    box(-1, 0, -1, 41), box(40, 41, -1, 41), box(-1, 41, -1, 0), box(-1, 41, 40, 41),
  ];
  const nav = createNav({ bounds: { minX: 0, maxX: 40, minZ: 0, maxZ: 40 }, colliders, cellSize: 1, agentRadius: 0.5 });
  return { nav, colliders };
}

// ---- grid construction --------------------------------------------------------------------

test('nav: exposes the grid geometry', () => {
  const nav = createNav({ bounds: { minX: -45, maxX: 45, minZ: -45, maxZ: 45 }, colliders: [], cellSize: 1, agentRadius: 0.5 });
  assert.equal(nav.cols, 90);
  assert.equal(nav.rows, 90);
  assert.equal(nav.cellSize, 1);
  assert.equal(nav.originX, -45);
  assert.equal(nav.originZ, -45);

  const coarse = createNav({ bounds: { minX: 0, maxX: 30, minZ: -10, maxZ: 10 }, colliders: [], cellSize: 2, agentRadius: 0.5 });
  assert.equal(coarse.cols, 15);
  assert.equal(coarse.rows, 10);
  assert.equal(coarse.cellSize, 2);
});

test('nav: a cell is blocked when its centre lies inside a solid box grown by agentRadius', () => {
  const bounds = { minX: 0, maxX: 20, minZ: 0, maxZ: 20 };
  const colliders = [box(10, 12, 10, 12)];

  const half = createNav({ bounds, colliders, cellSize: 1, agentRadius: 0.5 });
  assert.equal(half.isWalkable(10.5, 10.5), false);
  assert.equal(half.isWalkable(11.5, 11.5), false);
  // Centres exactly on the grown edge (9.5 and 12.5) stay open: an agent of that radius fits.
  assert.equal(half.isWalkable(9.5, 10.5), true);
  assert.equal(half.isWalkable(12.5, 11.5), true);
  assert.equal(half.isWalkable(10.5, 9.5), true);
  assert.equal(half.isWalkable(11.5, 12.5), true);

  const wide = createNav({ bounds, colliders, cellSize: 1, agentRadius: 0.6 });
  assert.equal(wide.isWalkable(9.5, 10.5), false);
  assert.equal(wide.isWalkable(12.5, 11.5), false);
  assert.equal(wide.isWalkable(9.5, 9.5), false, 'the grown box is a box: its corner cell is blocked too');
  assert.equal(wide.isWalkable(8.5, 10.5), true);
  assert.equal(wide.isWalkable(13.5, 13.5), true);
  // Walkability is per cell: any point of a blocked cell is blocked, even outside the box itself.
  assert.equal(wide.isWalkable(9.01, 10.99), false);
  assert.equal(wide.isWalkable(8.99, 10.99), true);

  const none = createNav({ bounds, colliders, cellSize: 1, agentRadius: 0 });
  assert.equal(none.isWalkable(10.5, 10.5), false);
  assert.equal(none.isWalkable(9.5, 10.5), true);
});

test('nav: non-solid and inactive colliders do not block', () => {
  const bounds = { minX: 0, maxX: 10, minZ: 0, maxZ: 10 };
  const nav = createNav({
    bounds,
    colliders: [box(2, 4, 2, 4, { solid: false }), box(6, 8, 6, 8, { active: false }), box(2, 4, 6, 8)],
    cellSize: 1,
    agentRadius: 0.5,
  });
  assert.equal(nav.isWalkable(2.5, 2.5), true, 'solid:false is ignored');
  assert.equal(nav.isWalkable(6.5, 6.5), true, 'active:false is ignored');
  assert.equal(nav.isWalkable(2.5, 6.5), false);
});

test('nav: colliders added after construction are ignored (barrels)', () => {
  const colliders = [];
  const nav = createNav({ bounds: { minX: 0, maxX: 10, minZ: 0, maxZ: 10 }, colliders, cellSize: 1, agentRadius: 0.5 });
  colliders.push(box(4, 6, 4, 6));
  nav.updateTarget(1.5, 1.5);
  assert.equal(nav.isWalkable(4.5, 4.5), true);
  assert.ok(Number.isFinite(nav.distanceTo(4.5, 4.5)));
});

test('nav: nothing outside the bounds is walkable', () => {
  const nav = createNav({ bounds: { minX: -5, maxX: 5, minZ: -5, maxZ: 5 }, colliders: [], cellSize: 1, agentRadius: 0.5 });
  assert.equal(nav.isWalkable(0, 0), true);
  assert.equal(nav.isWalkable(-4.99, 4.99), true);
  assert.equal(nav.isWalkable(5.01, 0), false);
  assert.equal(nav.isWalkable(0, -5.01), false);
  assert.equal(nav.isWalkable(NaN, 0), false);
  assert.equal(nav.isWalkable(Infinity, 0), false);
});

// ---- flow field ---------------------------------------------------------------------------

test('nav: before any target everything is unreachable and nothing throws', () => {
  const { nav } = asciiNav(['....', '....']);
  const out = { x: 9, z: 9 };
  assert.equal(nav.distanceTo(0.5, 0.5), Infinity);
  assert.equal(nav.sampleDir(0.5, 0.5, out), false);
  assert.deepEqual(out, { x: 0, z: 0 });
  assert.equal(nav.hasLineOfSight(0.5, 0.5, 3.5, 1.5), true);
});

test('nav: on open ground distanceTo is the octile distance to the target cell', () => {
  const lines = [];
  for (let r = 0; r < 12; r++) lines.push('.'.repeat(12));
  const { nav } = asciiNav(lines);
  nav.updateTarget(2.3, 3.8);       // cell (2, 3)
  for (let r = 0; r < 12; r++) {
    for (let c = 0; c < 12; c++) {
      const dc = Math.abs(c - 2);
      const dr = Math.abs(r - 3);
      const expected = (14 * Math.min(dc, dr) + 10 * Math.abs(dc - dr)) / 10;
      assert.ok(Math.abs(nav.distanceTo(c + 0.5, r + 0.5) - expected) < 1e-9, `cell ${c},${r}`);
    }
  }
  assert.equal(nav.distanceTo(2.9, 3.1), 0, 'anywhere in the target cell is distance 0');
});

test('nav: distances scale with the cell size', () => {
  const nav = createNav({ bounds: { minX: 0, maxX: 20, minZ: 0, maxZ: 20 }, colliders: [], cellSize: 2, agentRadius: 0.5 });
  nav.updateTarget(1, 1);           // cell (0, 0)
  assert.ok(Math.abs(nav.distanceTo(7, 1) - 6) < 1e-9);        // 3 cells east
  assert.ok(Math.abs(nav.distanceTo(5, 5) - 2.8 * 2) < 1e-9);  // 2 diagonal cells
});

test('nav: the field routes around a wall (hand-checked distances)', () => {
  const { nav, at } = asciiNav([
    '..........',
    '....#.....',
    '.T..#..A..',
    '....#.....',
    '..........',
  ]);
  const t = at('T');
  nav.updateTarget(t.x, t.z);
  // A(7,2) → (6,1) → (5,0) → (4,0) → (3,0) → (2,1) → T(1,2): four diagonal + two straight steps.
  // (The diagonal (4,0) → (3,1) would cut the wall's corner and is not allowed.)
  assert.ok(Math.abs(nav.distanceTo(at('A').x, at('A').z) - 7.6) < 1e-9);
  assert.ok(Math.abs(nav.distanceTo(5.5, 2.5) - 6.8) < 1e-9);   // right behind the wall: (5,1), (5,0), then as above
  assert.ok(Math.abs(nav.distanceTo(3.5, 2.5) - 2.0) < 1e-9);   // same side as the target
  assert.equal(nav.distanceTo(4.5, 2.5) > 0, true);             // inside the wall: served by a neighbour
});

test('nav: diagonal steps never cut a corner', () => {
  // One of the two side cells blocked: the diagonal A → T is forbidden, the detour costs 2.0.
  const one = asciiNav(['T#', '.A']);
  one.nav.updateTarget(0.5, 0.5);
  assert.ok(Math.abs(one.nav.distanceTo(1.5, 1.5) - 2.0) < 1e-9);
  const out = { x: 0, z: 0 };
  // From the far corner of A's cell there is no clear straight line: the first move is due west.
  assert.equal(one.nav.sampleDir(1.9, 1.9, out), true);
  assert.ok(out.x < 0 && Math.abs(out.z) < 0.5, `expected a westward step, got ${out.x},${out.z}`);

  // Both side cells blocked: the two open cells only touch at a corner and are not connected.
  const both = asciiNav(['T#', '#A']);
  both.nav.updateTarget(0.5, 0.5);
  assert.equal(both.nav.distanceTo(1.5, 1.5), Infinity);
  assert.equal(both.nav.sampleDir(1.5, 1.5, out), false);
});

test('nav: the field matches a reference Dijkstra on random maps', () => {
  const rng = mulberry32(2024);
  for (let m = 0; m < 6; m++) {
    const lines = randomAsciiMap(rng, 28, 22, 0.28);
    const { nav, blocked, cols, rows } = asciiNav(lines);
    let tc;
    let tr;
    do { tc = Math.floor(rng() * cols); tr = Math.floor(rng() * rows); } while (blocked[tr][tc]);
    nav.updateTarget(tc + 0.5, tr + 0.5);
    const ref = referenceDistances(blocked, tc, tr);
    let reachable = 0;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (blocked[r][c]) continue;
        const got = nav.distanceTo(c + 0.5, r + 0.5);
        if (ref[r][c] === Infinity) assert.equal(got, Infinity, `map ${m} cell ${c},${r} should be unreachable`);
        else { reachable++; assert.ok(Math.abs(got - ref[r][c]) < 1e-9, `map ${m} cell ${c},${r}: ${got} vs ${ref[r][c]}`); }
      }
    }
    assert.ok(reachable > 20, 'test map should have a sizeable reachable area');
  }
});

test('nav: retargeting rebuilds the field; moving inside the same cell keeps it', () => {
  const { nav } = asciiNav(['......', '......', '......']);
  nav.updateTarget(0.5, 0.5);
  assert.ok(Math.abs(nav.distanceTo(5.5, 0.5) - 5) < 1e-9);
  nav.updateTarget(5.5, 0.5);
  assert.equal(nav.distanceTo(5.5, 0.5), 0);
  assert.ok(Math.abs(nav.distanceTo(0.5, 0.5) - 5) < 1e-9);
  // Same cell, different point: agents inside the cell walk to the new point.
  nav.updateTarget(5.9, 0.9);
  const out = { x: 0, z: 0 };
  assert.equal(nav.sampleDir(5.1, 0.1, out), true);
  assert.ok(Math.abs(out.x - Math.SQRT1_2) < 1e-9 && Math.abs(out.z - Math.SQRT1_2) < 1e-9);
});

// ---- sampleDir ----------------------------------------------------------------------------

test('nav: with a clear line agents walk straight at the target (no grid zig-zag)', () => {
  const { nav } = trapYard();
  const tx = 20.3;
  const tz = 30.6;
  nav.updateTarget(tx, tz);
  const out = { x: 0, z: 0 };
  const rng = mulberry32(5);
  let checked = 0;
  for (let i = 0; i < 400; i++) {
    const p = randomOpenPoint(nav, rng, 0, 40, 0, 40);
    if (!nav.hasLineOfSight(p.x, p.z, tx, tz)) continue;
    const len = Math.hypot(tx - p.x, tz - p.z);
    if (len < 1e-3) continue;
    assert.equal(nav.sampleDir(p.x, p.z, out), true);
    assert.ok(Math.abs(out.x - (tx - p.x) / len) < 1e-9 && Math.abs(out.z - (tz - p.z) / len) < 1e-9, `from ${p.x},${p.z}`);
    checked++;
  }
  assert.ok(checked > 50, `only ${checked} starts had a clear line`);
});

test('nav: standing on the target gives a zero direction and still reports success', () => {
  const { nav } = asciiNav(['....', '....']);
  nav.updateTarget(1.25, 0.75);
  const out = { x: 5, z: 5 };
  assert.equal(nav.sampleDir(1.25, 0.75, out), true);
  assert.deepEqual(out, { x: 0, z: 0 });
});

test('nav: agents from everywhere reach a target behind a U-shaped trap without touching blocked cells', () => {
  const { nav } = trapYard();
  const tx = 20.3;
  const tz = 30.6;     // south of the U; the U opens to the north
  nav.updateTarget(tx, tz);
  const rng = mulberry32(99);
  const starts = [
    { x: 20, z: 15 }, { x: 16.2, z: 20.1 }, { x: 23.8, z: 19.9 }, { x: 20, z: 20.4 },   // deep inside the trap
    { x: 0.6, z: 0.6 }, { x: 39.4, z: 0.6 }, { x: 0.6, z: 39.4 }, { x: 39.4, z: 39.4 },
  ];
  for (let i = 0; i < 400; i++) starts.push(randomOpenPoint(nav, rng, 0, 40, 0, 40));
  let worstDetour = 0;
  for (const s of starts) {
    const route = nav.distanceTo(s.x, s.z);
    const walked = walkToTarget(nav, s, tx, tz, { label: 'trap' });
    worstDetour = Math.max(worstDetour, walked - route);
  }
  // Smoothed paths should never be noticeably longer than the grid route they follow.
  assert.ok(worstDetour < 2.5, `worst detour over the grid route: ${worstDetour} m`);
  // The trap really is one: from inside it the route is far longer than the straight line.
  assert.ok(nav.distanceTo(20, 20.4) > 3 * Math.hypot(tx - 20, tz - 20.4));
});

test('nav: agents find their way into the U when the target hides inside it', () => {
  const { nav } = trapYard();
  const tx = 19.7;
  const tz = 19.4;
  nav.updateTarget(tx, tz);
  const rng = mulberry32(123);
  for (let i = 0; i < 300; i++) walkToTarget(nav, randomOpenPoint(nav, rng, 0, 40, 0, 40), tx, tz, { label: 'into-U' });
});

test('nav: agents solve random mazes from every reachable cell', () => {
  const rng = mulberry32(31337);
  let walkedAgents = 0;
  for (let m = 0; m < 12; m++) {
    const { nav, blocked, cols, rows } = asciiNav(randomAsciiMap(rng, 30, 30, 0.3));
    let tc;
    let tr;
    do { tc = Math.floor(rng() * cols); tr = Math.floor(rng() * rows); } while (blocked[tr][tc]);
    const tx = tc + 0.2 + rng() * 0.6;
    const tz = tr + 0.2 + rng() * 0.6;
    nav.updateTarget(tx, tz);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (blocked[r][c]) continue;
        const start = { x: c + 0.05 + rng() * 0.9, z: r + 0.05 + rng() * 0.9 };
        if (nav.distanceTo(start.x, start.z) === Infinity) continue;
        walkToTarget(nav, start, tx, tz, { label: `maze ${m}` });
        walkedAgents++;
      }
    }
  }
  assert.ok(walkedAgents > 2000, `only ${walkedAgents} agents walked`);
});

test('nav: chasing a moving target never puts an agent into a blocked cell', () => {
  const { nav } = trapYard();
  const rng = mulberry32(8);
  // The target runs laps around the U (on open ground) at 4 m/s; agents walk 5 m/s.
  const lap = [{ x: 12.5, z: 8.5 }, { x: 27.5, z: 8.5 }, { x: 27.5, z: 24.5 }, { x: 12.5, z: 24.5 }];
  const agents = [];
  for (let i = 0; i < 40; i++) agents.push({ ...randomOpenPoint(nav, rng, 0, 40, 0, 40), caught: false });
  const out = { x: 0, z: 0 };
  let tx = lap[0].x;
  let tz = lap[0].z;
  let leg = 1;
  const dt = 0.04;
  for (let frame = 0; frame < 2500; frame++) {
    const goal = lap[leg];
    const d = Math.hypot(goal.x - tx, goal.z - tz);
    const move = 4 * dt;
    if (d <= move) { tx = goal.x; tz = goal.z; leg = (leg + 1) % lap.length; } else { tx += ((goal.x - tx) / d) * move; tz += ((goal.z - tz) / d) * move; }
    assert.ok(nav.isWalkable(tx, tz), 'test bug: the lap must stay on open ground');
    if (frame % 5 === 0) nav.updateTarget(tx, tz);     // every 0.2 s, like the game
    for (const a of agents) {
      if (Math.hypot(tx - a.x, tz - a.z) < 0.6) { a.caught = true; continue; }
      assert.equal(nav.sampleDir(a.x, a.z, out), true);
      a.x += out.x * 5 * dt;
      a.z += out.z * 5 * dt;
      assert.ok(nav.isWalkable(a.x, a.z), `agent entered a blocked cell at ${a.x},${a.z} (frame ${frame})`);
    }
  }
  assert.ok(agents.every((a) => a.caught), 'every agent should have caught up with the target at least once');
});

/** Asserts that sampleDir at (x, z) succeeds and points at (tx, tz). */
function assertHeadsFor(nav, x, z, tx, tz, label) {
  const out = { x: 0, z: 0 };
  assert.equal(nav.sampleDir(x, z, out), true, label);
  const len = Math.hypot(tx - x, tz - z);
  assert.ok(Math.abs(out.x - (tx - x) / len) < 1e-9 && Math.abs(out.z - (tz - z) / len) < 1e-9,
    `${label}: expected to head for ${tx},${tz}, got ${out.x},${out.z}`);
}

test('nav: from a blocked cell agents leave through the open cell with the shortest way on', () => {
  const bounds = { minX: 0, maxX: 20, minZ: 0, maxZ: 20 };
  const nav = createNav({ bounds, colliders: [box(10, 12, 10, 12)], cellSize: 1, agentRadius: 0.6 });
  nav.updateTarget(17.5, 11.5);
  // (9.7, 11.2) is outside the box but inside its grown margin: cell (9, 11) is blocked. The
  // open cells around it are (8, 10), (8, 11) and (8, 12). The way round the box is shortest
  // south of it, so (8, 12) has the shortest path (10.8 m against 11.8 and 12.2), and with
  // the straight legs to their centres (1.77, 1.24 and 1.39 m) it stays the best: the nearest
  // cell, (8, 11), would only send the agent out of the margin to turn south after all.
  assert.equal(nav.isWalkable(9.7, 11.2), false);
  assert.ok(Math.abs(nav.distanceTo(8.5, 12.5) - 10.8) < 1e-9);
  assert.ok(Math.abs(nav.distanceTo(8.5, 11.5) - 11.8) < 1e-9);
  assert.ok(Math.abs(nav.distanceTo(8.5, 10.5) - 12.2) < 1e-9);
  assertHeadsFor(nav, 9.7, 11.2, 8.5, 12.5, 'margin');
  // distanceTo measures the same way out.
  assert.ok(Math.abs(nav.distanceTo(9.7, 11.2) - (Math.hypot(1.2, 1.3) + nav.distanceTo(8.5, 12.5))) < 1e-9);

  // Follow it: the agent leaves the margin within a few steps and never comes back.
  const out = { x: 0, z: 0 };
  let x = 9.7;
  let z = 11.2;
  let left = -1;
  for (let s = 0; s < 400 && Math.hypot(17.5 - x, 11.5 - z) > 0.25; s++) {
    assert.equal(nav.sampleDir(x, z, out), true);
    x += out.x * STEP;
    z += out.z * STEP;
    if (nav.isWalkable(x, z)) { if (left < 0) left = s; } else assert.ok(left < 0, 're-entered the margin');
  }
  assert.ok(left >= 0 && left <= 6, `took ${left} steps to leave the margin`);
  assert.ok(Math.hypot(17.5 - x, 11.5 - z) <= 0.25, 'did not arrive');
});

test('nav: the way out of a margin never leads through the box', () => {
  // A wall 0.2 m thick, from x = 5 to 15: with its margin it blocks row 10 only. The target is
  // south of it.
  const bounds = { minX: 0, maxX: 20, minZ: 0, maxZ: 20 };
  const nav = createNav({ bounds, colliders: [box(5, 15, 10.4, 10.6)], cellSize: 1, agentRadius: 0.3 });
  nav.updateTarget(8.5, 14.5);
  assert.equal(nav.isWalkable(8.3, 10.3), false);
  assert.equal(nav.isWalkable(8.3, 9.3), true);
  assert.equal(nav.isWalkable(8.3, 11.3), true);
  assert.ok(Math.abs(nav.distanceTo(8.5, 11.5) - 3) < 1e-9);
  assert.ok(Math.abs(nav.distanceTo(7.5, 9.5) - 10.2) < 1e-9);
  // North of the wall, in its margin: the cells south of the wall are 3 m from the target and
  // the ones north of it over 10 m (round the wall's west end), but the wall is in between.
  // Of the northern cells the one towards that end, (7, 9), is the best.
  assertHeadsFor(nav, 8.3, 10.3, 7.5, 9.5, 'north of the wall');
  assert.ok(Math.abs(nav.distanceTo(8.3, 10.3) - (Math.hypot(0.8, 0.8) + nav.distanceTo(7.5, 9.5))) < 1e-9);
  // South of the wall, in the same blocked cell: straight on.
  assertHeadsFor(nav, 8.3, 10.7, 8.5, 11.5, 'south of the wall');
  assert.ok(Math.abs(nav.distanceTo(8.3, 10.7) - (Math.hypot(0.2, 0.8) + 3)) < 1e-9);

  // Walking it from the north side the agent goes round the end of the wall and arrives.
  const out = { x: 0, z: 0 };
  let x = 8.3;
  let z = 10.3;
  let walked = 0;
  for (let s = 0; s < 400 && Math.hypot(8.5 - x, 14.5 - z) > 0.25; s++) {
    assert.equal(nav.sampleDir(x, z, out), true);
    const nx = x + out.x * STEP;
    const nz = z + out.z * STEP;
    // No step takes it from one side of the wall to the other.
    assert.ok(!(x > 5 && x < 15 && nx > 5 && nx < 15 && (z < 10.5) !== (nz < 10.5)), `stepped through the wall at ${x},${z}`);
    x = nx;
    z = nz;
    walked += STEP;
  }
  assert.ok(Math.hypot(8.5 - x, 14.5 - z) <= 0.25, `did not arrive: ${x},${z}`);
  assert.ok(walked > 9 && walked < 12, `walked ${walked} m: round the end of the wall is at least 9.1 m`);
});

test('nav: starting on a face of the box is not crossing it, and corners are not cut', () => {
  const bounds = { minX: 0, maxX: 20, minZ: 0, maxZ: 20 };
  const nav = createNav({ bounds, colliders: [box(10, 12, 10, 12)], cellSize: 1, agentRadius: 0.6 });
  nav.updateTarget(17.5, 11.5);
  // (10, 11.2) lies on the box's west face, two cells inside the margin. The first ring of
  // cells around it is all blocked; in the second, the cells of row 13 from (10, 13) on have
  // the shortest ways on but lie behind the box's corner. (9, 13) is the best that the agent
  // can walk straight to.
  assertHeadsFor(nav, 10, 11.2, 9.5, 13.5, 'on the face');
  assert.ok(Math.abs(nav.distanceTo(10, 11.2) - (Math.hypot(0.5, 2.3) + nav.distanceTo(9.5, 13.5))) < 1e-9);
});

test('nav: a straight leg that only touches a corner of a box is not crossing it', () => {
  // Off whole metres, so that a leg to a cell centre can graze the corner. From (10, 12),
  // north-west of the box's corner at (10.25, 12.25), the leg to (11.5, 13.5) runs through
  // that corner and on past the box's north face: it is the way out with the shortest way on.
  const bounds = { minX: 0, maxX: 20, minZ: 0, maxZ: 20 };
  const nav = createNav({ bounds, colliders: [box(10.25, 12.25, 10.25, 12.25)], cellSize: 1, agentRadius: 0.5 });
  nav.updateTarget(17.5, 11.5);
  assert.equal(nav.isWalkable(10, 12), false);
  assertHeadsFor(nav, 10, 12, 11.5, 13.5, 'past the corner');
});

test('nav: the third ring of cells is searched when the first two have no way out', () => {
  // A slot 0.8 m wide between two thin boxes, blocked by their margins. From (12, 11.4) in it
  // every open cell of the first two rings lies across a box; the slot's end, in the third
  // ring, is the way out, although open cells across the near box are nearer.
  const bounds = { minX: 0, maxX: 30, minZ: 0, maxZ: 30 };
  const nav = createNav({ bounds, colliders: [box(5, 15, 10, 11), box(5, 15, 11.8, 12.8)], cellSize: 1, agentRadius: 0.5 });
  nav.updateTarget(25.5, 11.5);
  assert.equal(nav.isWalkable(14.5, 11.5), false);
  assert.equal(nav.isWalkable(12.5, 9.5), true);
  assertHeadsFor(nav, 12, 11.4, 15.5, 11.5, 'along the slot');
});

test('nav: with no way out nearby, the nearest open cell that has a path is taken, not one that has none', () => {
  // A closed ring of walls 2 m thick round an open pocket that nothing can reach. From inside
  // its west wall the pocket is the nearest open ground, but the way on is out to the west.
  const bounds = { minX: 0, maxX: 30, minZ: 0, maxZ: 30 };
  const walls = [box(8, 19, 8, 10), box(8, 19, 17, 19), box(8, 10, 8, 19), box(17, 19, 8, 19)];
  const nav = createNav({ bounds, colliders: walls, cellSize: 1, agentRadius: 0.5 });
  nav.updateTarget(2.5, 13.5);
  assert.equal(nav.isWalkable(10.5, 13.5), true);
  assert.equal(nav.distanceTo(10.5, 13.5), Infinity, 'the pocket has no path');
  assertHeadsFor(nav, 9.4, 13.5, 7.5, 13.5, 'out of the wall');
  assert.ok(Math.abs(nav.distanceTo(9.4, 13.5) - (1.9 + nav.distanceTo(7.5, 13.5))) < 1e-9);
});

test('nav: the second ring of cells is searched only when the first has no way out', () => {
  // A margin two cells wide.
  const bounds = { minX: 0, maxX: 20, minZ: 0, maxZ: 20 };
  const nav = createNav({ bounds, colliders: [box(10, 12, 10, 12)], cellSize: 1, agentRadius: 1.6 });
  nav.updateTarget(3.5, 11.5);
  assert.equal(nav.isWalkable(8.7, 11.2), false);
  assert.equal(nav.isWalkable(7.5, 11.5), true);
  // From (9.7, 11.2), cell (9, 11): nothing open next to it, (7, 11) two cells off.
  assertHeadsFor(nav, 9.7, 11.2, 7.5, 11.5, 'deep in the margin');
  // From (8.7, 11.2), cell (8, 11): (7, 11) is next to it, and nothing farther is looked at.
  assertHeadsFor(nav, 8.7, 11.2, 7.5, 11.5, 'at the edge of the margin');
  assert.ok(Math.abs(nav.distanceTo(8.7, 11.2) - (Math.hypot(1.2, 0.3) + 4)) < 1e-9);
});

test('nav: from two cells away the goal cell itself is the way out of a margin', () => {
  // The target hugs the west face of a box, inside its margin; the field ends in (8, 12).
  const bounds = { minX: 0, maxX: 24, minZ: 0, maxZ: 24 };
  const nav = createNav({ bounds, colliders: [box(10, 14, 10, 14)], cellSize: 1, agentRadius: 0.6 });
  nav.updateTarget(9.2, 12.5);
  assert.equal(nav.isWalkable(9.2, 12.5), false);
  assert.equal(nav.distanceTo(8.5, 12.5), 0);
  // An agent that comes along the same face, at (9.7, 10.4) in cell (9, 10): the goal cell is
  // two rows on. Straight to it is shorter (2.42 m) than by way of (8, 11) (1.63 m + 1 m), so
  // the agent heads for the target itself, along the face, instead of out of the margin first.
  assert.equal(nav.isWalkable(9.7, 10.4), false);
  assertHeadsFor(nav, 9.7, 10.4, 9.2, 12.5, 'two cells away');
  assert.ok(Math.abs(nav.distanceTo(9.7, 10.4) - Math.hypot(1.2, 2.1)) < 1e-9);
  // From three cells away it is not looked at: out through (8, 10), the best cell next to it.
  assert.equal(nav.isWalkable(9.7, 9.6), false);
  assertHeadsFor(nav, 9.7, 9.6, 8.5, 10.5, 'three cells away');
  // Behind the box's corner the goal cell is no way out, however near: from (10.45, 9.95),
  // north of the box, the straight way to (8, 10) cuts through the corner. Out through (9, 8).
  nav.updateTarget(9.2, 10.5);
  assert.equal(nav.distanceTo(8.5, 10.5), 0);
  assert.equal(nav.isWalkable(10.45, 9.95), false);
  assertHeadsFor(nav, 10.45, 9.95, 9.5, 8.5, 'behind the corner');
});

test('nav: where no open cell around can be walked to, the nearest one with a path serves', () => {
  const bounds = { minX: 0, maxX: 24, minZ: 0, maxZ: 24 };
  const nav = createNav({ bounds, colliders: [box(10, 14, 10, 14)], cellSize: 1, agentRadius: 0.5 });
  nav.updateTarget(20.5, 12.5);
  // Inside the box itself (shoved in, or dropped on top of it): every straight way out
  // crosses it.
  assertHeadsFor(nav, 10.3, 12.4, 9.5, 12.5, 'inside the box');
  assert.ok(Math.abs(nav.distanceTo(10.3, 12.4) - (Math.hypot(0.8, 0.1) + nav.distanceTo(9.5, 12.5))) < 1e-9);
  // Deep inside a large one, farther from open ground than the rings that are searched.
  const big = createNav({ bounds, colliders: [box(4, 20, 4, 20)], cellSize: 1, agentRadius: 0.5 });
  big.updateTarget(22.5, 12.5);
  assertHeadsFor(big, 11.7, 12.2, 3.5, 12.5, 'deep inside');
  assert.ok(Number.isFinite(big.distanceTo(11.7, 12.2)));
});

test('nav: the field ends on the target\'s own side of a thin wall it hugs', () => {
  // A wall 0.1 m thick whose margin blocks row 10; the target stands south of it, 0.15 m
  // from its face. The nearest open cell centre is (8.5, 9.5), north of the wall.
  const bounds = { minX: 0, maxX: 20, minZ: 0, maxZ: 20 };
  const nav = createNav({ bounds, colliders: [box(5, 15, 10.05, 10.15)], cellSize: 1, agentRadius: 0.4 });
  assert.equal(nav.isWalkable(8.5, 10.3), false);
  assert.equal(nav.isWalkable(8.5, 9.5), true);
  assert.equal(nav.isWalkable(8.5, 11.5), true);
  nav.updateTarget(8.5, 10.3);
  assert.equal(nav.distanceTo(8.5, 11.5), 0, 'the goal cell is the one south of the wall');
  assert.ok(Math.abs(nav.distanceTo(8.5, 9.5) - 10) < 1e-9, `north of the wall it is round the end: ${nav.distanceTo(8.5, 9.5)}`);
  assertHeadsFor(nav, 8.5, 11.5, 8.5, 10.3, 'from the goal cell');
  // The same point north of the wall: the other side.
  nav.updateTarget(8.5, 9.9);
  assert.equal(nav.isWalkable(8.5, 9.9), true, 'row 9 is open: the target has its own cell');
  assert.equal(nav.distanceTo(8.5, 9.5), 0);
  // A target with no open cell on its side nearby (inside a box) takes the nearest of all.
  const solid = createNav({ bounds, colliders: [box(4, 16, 4, 16)], cellSize: 1, agentRadius: 0.5 });
  solid.updateTarget(5.2, 10.4);
  assert.equal(solid.distanceTo(3.5, 10.5), 0);
});

test('nav: an unreachable target reports false and the straight direction', () => {
  const { nav, at } = asciiNav([
    '..........',
    '..#####...',
    '..#...#...',
    '..#.T.#.A.',
    '..#...#...',
    '..#####...',
    '..........',
  ]);
  const t = at('T');
  const a = at('A');
  nav.updateTarget(t.x, t.z);
  assert.equal(nav.distanceTo(a.x, a.z), Infinity);
  const out = { x: 0, z: 0 };
  assert.equal(nav.sampleDir(a.x, a.z, out), false);
  assert.ok(Math.abs(out.x + 1) < 1e-9 && Math.abs(out.z) < 1e-9, 'out holds the direct direction');
  assert.equal(nav.sampleDir(0.5, 0.5, out), false);
  const len = Math.hypot(t.x - 0.5, t.z - 0.5);
  assert.ok(Math.abs(out.x - (t.x - 0.5) / len) < 1e-9 && Math.abs(out.z - (t.z - 0.5) / len) < 1e-9);
  // Inside the room everything works.
  assert.ok(Math.abs(nav.distanceTo(3.5, 2.5) - 1.4) < 1e-9);
  assert.equal(nav.sampleDir(3.5, 2.5, out), true);
  // A blocked cell with no reachable neighbour at all would still be served by the room:
  assert.ok(Number.isFinite(nav.distanceTo(2.5, 3.5)), 'the wall cell next to the room exits into it');
});

test('nav: a target inside a blocked cell is served by the nearest open cell', () => {
  const bounds = { minX: 0, maxX: 24, minZ: 0, maxZ: 24 };
  const nav = createNav({ bounds, colliders: [box(10, 14, 10, 14)], cellSize: 1, agentRadius: 0.5 });
  nav.updateTarget(11.2, 12.3);                 // inside the box; nearest open centre is (9.5, 12.5)
  assert.equal(nav.distanceTo(9.5, 12.5), 0);
  assert.ok(Math.abs(nav.distanceTo(9.5, 15.5) - 3) < 1e-9);
  assert.ok(Number.isFinite(nav.distanceTo(20.5, 12.5)));

  // Agents arrive in that cell (distance 0) on open ground; once there they turn toward the real target.
  const rng = mulberry32(4);
  const inGoalCell = (x, z) => nav.distanceTo(x, z) === 0;
  for (let i = 0; i < 60; i++) {
    walkToTarget(nav, randomOpenPoint(nav, rng, 0, 24, 0, 24), 9.5, 12.5, { arrived: inGoalCell, label: 'blocked-target' });
  }
  const out = { x: 0, z: 0 };
  assert.equal(nav.sampleDir(9.5, 12.5, out), true);
  const len = Math.hypot(11.2 - 9.5, 12.3 - 12.5);
  assert.ok(Math.abs(out.x - (11.2 - 9.5) / len) < 1e-9 && Math.abs(out.z - (12.3 - 12.5) / len) < 1e-9);
  // ...and keep pushing toward it from the margin right next to that cell (no flip-flopping).
  assert.equal(nav.isWalkable(10.2, 12.4), false);
  assert.equal(nav.sampleDir(10.2, 12.4, out), true);
  assert.ok(out.x > 0.9, `expected to keep heading for the target, got ${out.x},${out.z}`);
});

test('nav: a target outside the bounds is served by the nearest edge cell', () => {
  const { nav } = asciiNav(['.....', '.....', '.....']);
  nav.updateTarget(9, 1.4);
  assert.equal(nav.distanceTo(4.5, 1.5), 0);
  assert.ok(Math.abs(nav.distanceTo(0.5, 1.5) - 4) < 1e-9);
  const out = { x: 0, z: 0 };
  assert.equal(nav.sampleDir(0.5, 1.5, out), true);
  assert.ok(out.x > 0.99);
});

test('nav: a grid without any open cell never throws', () => {
  const nav = createNav({ bounds: { minX: 0, maxX: 3, minZ: 0, maxZ: 3 }, colliders: [box(-1, 4, -1, 4)], cellSize: 1, agentRadius: 0.5 });
  const out = { x: 0, z: 0 };
  nav.updateTarget(1.5, 1.5);
  assert.equal(nav.isWalkable(1.5, 1.5), false);
  assert.equal(nav.distanceTo(1.5, 1.5), Infinity);
  assert.equal(nav.sampleDir(0.5, 0.5, out), false);
  assert.equal(nav.hasLineOfSight(0.5, 0.5, 2.5, 2.5), false);
  assert.equal(nav.pickSpawn(1.5, 1.5, { minDist: 1, maxDist: 2, rng: mulberry32(1) }), null);
  assert.deepEqual(nav.randomWalkable(mulberry32(1)), { x: 1.5, z: 1.5 });
});

// ---- line of sight ------------------------------------------------------------------------

test('nav: hasLineOfSight on hand-made cases', () => {
  const { nav } = asciiNav([
    '........',
    '...#....',
    '...#....',
    '........',
    '.....#..',
    '....#...',
  ]);
  assert.equal(nav.hasLineOfSight(0.5, 0.5, 7.5, 0.5), true, 'open row');
  assert.equal(nav.hasLineOfSight(0.5, 1.5, 7.5, 1.5), false, 'through the wall');
  assert.equal(nav.hasLineOfSight(7.5, 1.5, 0.5, 1.5), false, 'symmetric');
  assert.equal(nav.hasLineOfSight(0.5, 3.5, 7.5, 3.5), true, 'just below the wall');
  assert.equal(nav.hasLineOfSight(1.2, 1.3, 1.8, 1.9), true, 'inside one cell');
  // An end point inside a blocked cell looks out from the nearest open cell: (3.1, 1.5) is on
  // the west side of the wall cell (3, 1), (3.9, 1.5) on its east side.
  assert.equal(nav.hasLineOfSight(3.1, 1.5, 0.5, 1.5), true, 'west edge of the wall sees west');
  assert.equal(nav.hasLineOfSight(0.5, 1.5, 3.1, 1.5), true, 'and is seen from the west');
  assert.equal(nav.hasLineOfSight(3.1, 1.5, 7.5, 1.5), false, 'but not through the wall');
  assert.equal(nav.hasLineOfSight(3.9, 1.5, 7.5, 1.5), true, 'east edge of the wall sees east');
  assert.equal(nav.hasLineOfSight(3.9, 1.5, 0.5, 1.5), false);
  assert.equal(nav.hasLineOfSight(3.1, 1.6, 3.9, 1.4), false, 'opposite sides of the wall do not see each other');
  assert.equal(nav.hasLineOfSight(2.5, 0.2, 4.5, 0.9), true, 'passing over the top of the wall');
  assert.equal(nav.hasLineOfSight(2.5, 0.5, 4.5, 2.5), false, 'clipping the wall diagonally');
  // Exactly through grid corners whose four cells are all open: fine.
  assert.equal(nav.hasLineOfSight(5.5, 0.5, 7.5, 2.5), true);
  // Exactly through the corner shared by two diagonal blockers, (5,4) and (4,5): no squeezing through.
  assert.equal(nav.hasLineOfSight(3.5, 3.5, 5.5, 5.5), false);
  assert.equal(nav.hasLineOfSight(5.5, 5.5, 3.5, 3.5), false);
  // Exactly through a corner with a single blocker beside it, (3,2), also counts as blocked:
  // the same rule the field uses for diagonal steps.
  assert.equal(nav.hasLineOfSight(2.5, 2.5, 4.5, 4.5), false);
  assert.equal(nav.hasLineOfSight(4.5, 4.5, 2.5, 2.5), false);
  // A hair off the corner the line is clear again.
  assert.equal(nav.hasLineOfSight(2.5, 2.6, 4.5, 4.6), true);
});

test('nav: hasLineOfSight agrees with an exact segment-vs-cell test on random maps', () => {
  const rng = mulberry32(777);
  let clear = 0;
  let obstructed = 0;
  for (let m = 0; m < 8; m++) {
    const { nav, blocked, cols, rows } = asciiNav(randomAsciiMap(rng, 24, 18, 0.12));
    for (let k = 0; k < 500; k++) {
      const x0 = rng() * cols;
      const z0 = rng() * rows;
      const x1 = rng() * cols;
      const z1 = rng() * rows;
      const len = Math.hypot(x1 - x0, z1 - z0);
      if (len < 1e-6 || !nav.isWalkable(x0, z0) || !nav.isWalkable(x1, z1)) continue;
      const dx = (x1 - x0) / len;
      const dz = (z1 - z0) / len;
      let hit = false;
      for (let r = 0; r < rows && !hit; r++) {
        for (let c = 0; c < cols && !hit; c++) {
          if (!blocked[r][c]) continue;
          hit = rayAABB(x0, 0, z0, dx, 0, dz, { minX: c, maxX: c + 1, minY: -1, maxY: 1, minZ: r, maxZ: r + 1 }, len) >= 0;
        }
      }
      assert.equal(nav.hasLineOfSight(x0, z0, x1, z1), !hit, `map ${m}: (${x0},${z0}) → (${x1},${z1})`);
      assert.equal(nav.hasLineOfSight(x1, z1, x0, z0), !hit, 'symmetric');
      if (hit) obstructed++; else clear++;
    }
  }
  assert.ok(clear > 300 && obstructed > 300, `unbalanced sample: ${clear} clear, ${obstructed} obstructed`);
});

test('nav: a sight line from inside a blocked cell equals the one from the nearest open cell centre', () => {
  const rng = mulberry32(4711);
  let checked = 0;
  for (let m = 0; m < 6; m++) {
    const { nav, blocked, cols, rows } = asciiNav(randomAsciiMap(rng, 24, 18, 0.2));
    for (let k = 0; k < 400; k++) {
      const x0 = rng() * cols;
      const z0 = rng() * rows;
      if (nav.isWalkable(x0, z0)) continue;
      // Brute-force nearest open cell centre; skip (near-)ties, where either choice is fine.
      let best = null;
      let bestD = Infinity;
      let second = Infinity;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          if (blocked[r][c]) continue;
          const d = Math.hypot(c + 0.5 - x0, r + 0.5 - z0);
          if (d < bestD) { second = bestD; bestD = d; best = { x: c + 0.5, z: r + 0.5 }; } else if (d < second) second = d;
        }
      }
      if (second - bestD < 1e-6) continue;
      const other = randomOpenPoint(nav, rng, 0, cols, 0, rows);
      const expected = nav.hasLineOfSight(best.x, best.z, other.x, other.z);
      assert.equal(nav.hasLineOfSight(x0, z0, other.x, other.z), expected, `map ${m}: from blocked (${x0},${z0})`);
      assert.equal(nav.hasLineOfSight(other.x, other.z, x0, z0), expected, `map ${m}: to blocked (${x0},${z0})`);
      checked++;
    }
  }
  assert.ok(checked > 200, `only ${checked} blocked end points were checked`);
});

test('nav: line-of-sight end points outside the grid are clamped instead of throwing', () => {
  const { nav } = asciiNav(['....', '.#..', '....']);
  assert.equal(nav.hasLineOfSight(-5, 0.5, 9, 0.5), true);
  assert.equal(nav.hasLineOfSight(-5, 1.5, 9, 1.5), false);
  assert.equal(typeof nav.hasLineOfSight(NaN, 1, 2, 2), 'boolean');
});

// ---- spawn points -------------------------------------------------------------------------

function isHidden(nav, p, px, pz) { return !nav.hasLineOfSight(p.x, p.z, px, pz); }
function isCellCentre(v) { return Math.abs((v % 1) - 0.5) < 1e-9; }

test('nav: pickSpawn returns hidden, reachable cell centres inside the distance band', () => {
  const { nav } = trapYard();
  const px = 20.3;
  const pz = 30.6;
  nav.updateTarget(px, pz);
  const rng = mulberry32(42);
  const seen = new Set();
  for (let i = 0; i < 600; i++) {
    const p = nav.pickSpawn(px, pz, { minDist: 10, maxDist: 22, rng });
    assert.ok(p, 'a spawn point exists');
    assert.ok(isCellCentre(p.x) && isCellCentre(p.z), 'cell centre');
    assert.ok(nav.isWalkable(p.x, p.z));
    assert.ok(Number.isFinite(nav.distanceTo(p.x, p.z)));
    const d = Math.hypot(p.x - px, p.z - pz);
    assert.ok(d >= 10 && d <= 22, `distance ${d}`);
    assert.ok(isHidden(nav, p, px, pz), `visible spawn at ${p.x},${p.z} although hidden cells exist`);
    seen.add(`${p.x},${p.z}`);
  }
  assert.ok(seen.size > 60, `spawns should be spread out, got ${seen.size} distinct cells`);
});

test('nav: pickSpawn returns a fresh object and is deterministic for a given rng', () => {
  const { nav } = trapYard();
  nav.updateTarget(20, 30);
  const a = nav.pickSpawn(20, 30, { minDist: 10, maxDist: 22, rng: mulberry32(1) });
  const b = nav.pickSpawn(20, 30, { minDist: 10, maxDist: 22, rng: mulberry32(1) });
  assert.notEqual(a, b);
  assert.deepEqual(a, b);
  assert.deepEqual(Object.keys(a).sort(), ['x', 'z']);
});

test('nav: pickSpawn prefers the few hidden cells of an otherwise open band', () => {
  // One short wall: only its shadow is out of sight.
  const { nav } = asciiNav([
    '........................',
    '........................',
    '........................',
    '...............#........',
    '...P...........#........',
    '...............#........',
    '........................',
    '........................',
    '........................',
  ]);
  const px = 3.5;
  const pz = 4.5;
  nav.updateTarget(px, pz);
  const rng = mulberry32(6);
  for (let i = 0; i < 300; i++) {
    const p = nav.pickSpawn(px, pz, { minDist: 8, maxDist: 30, rng });
    assert.ok(isHidden(nav, p, px, pz), `visible spawn at ${p.x},${p.z}`);
    assert.ok(p.x > 16, 'the shadow lies behind the wall');
  }
});

test('nav: pickSpawn falls back to visible cells of the band on open ground', () => {
  const lines = [];
  for (let r = 0; r < 30; r++) lines.push('.'.repeat(30));
  const { nav } = asciiNav(lines);
  nav.updateTarget(15.5, 15.5);
  const rng = mulberry32(3);
  const seen = new Set();
  for (let i = 0; i < 300; i++) {
    const p = nav.pickSpawn(15.5, 15.5, { minDist: 6, maxDist: 10, rng });
    const d = Math.hypot(p.x - 15.5, p.z - 15.5);
    assert.ok(d >= 6 && d <= 10, `distance ${d}`);
    seen.add(`${p.x},${p.z}`);
  }
  assert.ok(seen.size > 80, `visible fallback should still be random, got ${seen.size} cells`);
});

test('nav: pickSpawn relaxes the band for a hidden cell before accepting a visible one', () => {
  // The only cover is a wall whose shadow starts beyond maxDist (but inside 1.5 × maxDist).
  const lines = [];
  for (let r = 0; r < 9; r++) lines.push('.'.repeat(40));
  for (const r of [3, 4, 5]) lines[r] = `${'.'.repeat(25)}#${'.'.repeat(14)}`;
  const { nav } = asciiNav(lines);
  const px = 2.5;
  const pz = 4.5;
  nav.updateTarget(px, pz);
  const rng = mulberry32(12);
  for (let i = 0; i < 200; i++) {
    const p = nav.pickSpawn(px, pz, { minDist: 10, maxDist: 20, rng });
    const d = Math.hypot(p.x - px, p.z - pz);
    assert.ok(isHidden(nav, p, px, pz), `visible spawn at ${p.x},${p.z}`);
    assert.ok(d > 20 && d <= 30, `relaxed band is (20, 30], got ${d}`);
  }
});

test('nav: pickSpawn widens the band, then takes anything far enough, then the farthest cell', () => {
  const lines = [];
  for (let r = 0; r < 10; r++) lines.push('.'.repeat(10));
  const { nav } = asciiNav(lines);
  const rng = mulberry32(21);
  const opts = { minDist: 16, maxDist: 40, rng };

  // From a corner the far cells are 12–12.7 m away: inside the relaxed band [12, 60].
  nav.updateTarget(0.5, 0.5);
  for (let i = 0; i < 50; i++) {
    const p = nav.pickSpawn(0.5, 0.5, opts);
    assert.ok(Math.hypot(p.x - 0.5, p.z - 0.5) >= 12 - 1e-9);
  }
  // From (2.5, 2.5) nothing reaches 12 m, but some cells are at least half of minDist away.
  nav.updateTarget(2.5, 2.5);
  for (let i = 0; i < 50; i++) {
    const p = nav.pickSpawn(2.5, 2.5, opts);
    assert.ok(Math.hypot(p.x - 2.5, p.z - 2.5) >= 8 - 1e-9);
  }
  // From the middle even that fails: the farthest cell (a corner) is used rather than null.
  nav.updateTarget(5.5, 5.5);
  for (let i = 0; i < 20; i++) {
    const p = nav.pickSpawn(5.5, 5.5, opts);
    assert.deepEqual(p, { x: 0.5, z: 0.5 });
  }
});

test('nav: pickSpawn only returns cells that can reach the target', () => {
  const lines = [
    '....................',
    '..#######...........',
    '..#.....#...........',
    '..#.....#...........',
    '..#.....#...........',
    '..#######...........',
    '....................',
    '....................',
  ];
  const { nav } = asciiNav(lines);
  const inRoom = (p) => p.x > 3 && p.x < 8 && p.z > 2 && p.z < 5;
  const rng = mulberry32(17);

  nav.updateTarget(15.5, 6.5);                       // player outside: never spawn in the sealed room
  for (let i = 0; i < 400; i++) {
    const p = nav.pickSpawn(15.5, 6.5, { minDist: 4, maxDist: 16, rng });
    assert.ok(!inRoom(p), `spawned inside the sealed room at ${p.x},${p.z}`);
    assert.ok(Number.isFinite(nav.distanceTo(p.x, p.z)));
  }
  nav.updateTarget(3.5, 3.5);                        // player inside: only the room can reach them
  for (let i = 0; i < 100; i++) {
    const p = nav.pickSpawn(3.5, 3.5, { minDist: 4, maxDist: 16, rng });
    assert.ok(inRoom(p), `spawned outside the sealed room at ${p.x},${p.z}`);
  }
});

test('nav: pickSpawn works before any target was set and for a player standing in a blocked cell', () => {
  const fresh = trapYard().nav;
  const first = fresh.pickSpawn(20.3, 30.6, { minDist: 10, maxDist: 22, rng: mulberry32(2) });
  assert.ok(first && fresh.isWalkable(first.x, first.z));
  assert.ok(Number.isFinite(fresh.distanceTo(first.x, first.z)), 'the field was built toward the player');

  // Player pressed against the east face (x = 18.3) of the small off-grid box: 0.45 m from it,
  // inside its grown margin, so a sight line to the player's exact position ends in a blocked cell.
  const { nav } = trapYard();
  const px = 18.75;
  const pz = 5.2;
  assert.equal(nav.isWalkable(px, pz), false);
  nav.updateTarget(px, pz);
  assert.equal(nav.distanceTo(19.5, 5.5), 0, 'the open cell beside the player is the goal');
  const rng = mulberry32(9);
  let visibleFromPlayerSide = 0;
  for (let i = 0; i < 300; i++) {
    const p = nav.pickSpawn(px, pz, { minDist: 10, maxDist: 22, rng });
    const d = Math.hypot(p.x - px, p.z - pz);
    assert.ok(d >= 10 && d <= 22);
    // Hidden from the player, who looks out from the open cell beside them, (19.5, 5.5).
    if (nav.hasLineOfSight(p.x, p.z, px, pz) || nav.hasLineOfSight(p.x, p.z, 19.5, 5.5)) visibleFromPlayerSide++;
  }
  assert.equal(visibleFromPlayerSide, 0);
  // That open cell is in plain view of the yard to the east; a strict march into the player's
  // own (blocked) cell would call everything hidden and make the preference meaningless.
  assert.equal(nav.hasLineOfSight(30.5, 5.5, px, pz), true);
  assert.equal(nav.hasLineOfSight(px, pz, 30.5, 5.5), true);
  assert.equal(nav.hasLineOfSight(10.5, 5.5, px, pz), false, 'the box itself still hides the far side');
});

test('nav: pickSpawn tolerates missing options', () => {
  const { nav } = asciiNav(['.....', '.....']);
  nav.updateTarget(0.5, 0.5);
  const p = nav.pickSpawn(0.5, 0.5);
  assert.ok(p && nav.isWalkable(p.x, p.z));
});

test('nav: randomWalkable returns fresh open cell centres all over the map', () => {
  const { nav } = trapYard();
  const rng = mulberry32(55);
  const seen = new Set();
  let prev = null;
  for (let i = 0; i < 500; i++) {
    const p = nav.randomWalkable(rng);
    assert.notEqual(p, prev);
    assert.ok(nav.isWalkable(p.x, p.z));
    assert.ok(isCellCentre(p.x) && isCellCentre(p.z));
    seen.add(`${p.x},${p.z}`);
    prev = p;
  }
  assert.ok(seen.size > 300);
});

// ---- performance --------------------------------------------------------------------------

test('nav: updateTarget on a 90 x 90 grid with 60 boxes stays far below a millisecond budget', (t) => {
  const rng = mulberry32(7);
  const colliders = [];
  for (let i = 0; i < 60; i++) {
    const w = 1 + rng() * 6;
    const d = 1 + rng() * 6;
    const x = -40 + rng() * (80 - w);
    const z = -40 + rng() * (80 - d);
    colliders.push(box(x, x + w, z, z + d));
  }
  const nav = createNav({ bounds: { minX: -45, maxX: 45, minZ: -45, maxZ: 45 }, colliders, cellSize: 1, agentRadius: 0.5 });
  assert.equal(nav.cols * nav.rows, 8100);

  // What the calls cost the processor, not what the clock on the wall says: beside other programs a
  // process waits its turn, and that wait is no fault of the grid's. And the best of five rounds: a
  // crowded machine can only make a round dearer (its caches are shared), never cheaper.
  const cost = (work, calls) => {
    let best = Infinity;
    for (let round = 0; round < 5; round++) {
      const from = process.cpuUsage();
      work(round);
      const { user, system } = process.cpuUsage(from);
      best = Math.min(best, (user + system) / 1000 / calls);
    }
    return best;
  };

  // Distinct targets, so every call really rebuilds the field.
  const targets = [];
  for (let i = 0; i < 700; i++) targets.push(nav.randomWalkable(rng));
  for (let i = 0; i < 200; i++) nav.updateTarget(targets[i].x, targets[i].z);     // warm-up (JIT)
  const mean = cost((round) => { for (let i = 200 + round * 100; i < 300 + round * 100; i++) nav.updateTarget(targets[i].x, targets[i].z); }, 100);

  const out = { x: 0, z: 0 };
  const sampleMean = cost(() => { for (let k = 0; k < 4; k++) for (let i = 0; i < 700; i++) nav.sampleDir(targets[i].x, targets[i].z, out); }, 2800);

  t.diagnostic(`updateTarget: ${mean.toFixed(4)} ms; sampleDir: ${(sampleMean * 1000).toFixed(3)} µs (processor time, the best of five rounds)`);
  console.log(`[nav timing] updateTarget ${mean.toFixed(4)} ms of processor time, the best of five rounds of 100 rebuilds; sampleDir ${(sampleMean * 1000).toFixed(3)} µs`);
  assert.ok(mean < 3, `updateTarget took ${mean} ms of processor time`);
  assert.ok(sampleMean < 0.05, `sampleDir took ${sampleMean} ms of processor time`);
});

// ---- reach (a field that is built only so far from its target) -----------------------------------

/** A street 360 m long and 24 m wide (z runs along it), with a prop every 12 m on alternating sides. */
function longStreet(reach) {
  const colliders = [];
  for (let z = 6; z < 360; z += 12) {
    const x = (z / 12) % 2 === 0 ? 4 : 16;
    // Off the grid lines by 0.3 m, so each prop has cells around it that are blocked by its margin only.
    colliders.push(box(x + 0.3, x + 3.3, z + 0.3, z + 2.3));
  }
  const opts = { bounds: { minX: 0, maxX: 24, minZ: 0, maxZ: 360 }, colliders, cellSize: 1, agentRadius: 0.5 };
  if (reach !== undefined) opts.reach = reach;
  return { nav: createNav(opts), colliders };
}

test('nav: without a reach the field covers the whole grid, as it always did', () => {
  const { nav } = longStreet();
  assert.equal(nav.reach, Infinity);
  nav.updateTarget(12.5, 350.5);
  const out = { x: 0, z: 0 };
  assert.equal(nav.sampleDir(12.5, 2.5, out), true, 'the far end of the street has a path');
  assert.ok(Number.isFinite(nav.distanceTo(12.5, 2.5)));
  // A body in a prop's margin at the far end still gets its way out (the nearest cell that has a path).
  assert.equal(nav.isWalkable(19.6, 7), false, 'the point stands in a margin');
  assert.equal(nav.sampleDir(19.6, 7, out), true);
  assert.ok(Number.isFinite(nav.distanceTo(19.6, 7)));
});

test('nav: with a reach the field is the same within it and has no path beyond it', () => {
  const whole = longStreet().nav;
  const near = longStreet(72).nav;
  assert.equal(near.reach, 72);
  whole.updateTarget(12.5, 350.5);
  near.updateTarget(12.5, 350.5);
  const a = { x: 0, z: 0 };
  const b = { x: 0, z: 0 };
  let within = 0;
  let beyond = 0;
  for (let z = 0.5; z < 360; z += 1) {
    for (let x = 0.5; x < 24; x += 1) {
      if (!whole.isWalkable(x, z)) continue;
      const d = whole.distanceTo(x, z);
      if (d <= 72) {
        within += 1;
        assert.equal(near.distanceTo(x, z), d, `(${x}, ${z}): the same distance within the reach`);
        assert.equal(near.sampleDir(x, z, b), whole.sampleDir(x, z, a));
        assert.deepEqual(b, a, `(${x}, ${z}): the same heading within the reach`);
      } else {
        beyond += 1;
        assert.equal(near.distanceTo(x, z), Infinity, `(${x}, ${z}) lies ${d} m away along the path`);
        assert.equal(near.sampleDir(x, z, b), false, `(${x}, ${z}): no heading beyond the reach`);
        // What is written then is the straight direction to the target, as for any point without a path.
        const len = Math.hypot(12.5 - x, 350.5 - z);
        assert.ok(Math.abs(b.x - (12.5 - x) / len) < 1e-9 && Math.abs(b.z - (350.5 - z) / len) < 1e-9);
      }
    }
  }
  assert.ok(within > 1200 && beyond > 5000, `cells within ${within}, beyond ${beyond}`);
  // A new target moves the reach with it: what was beyond has a path now, and the old end has none.
  near.updateTarget(12.5, 20.5);
  assert.equal(near.sampleDir(12.5, 60.5, b), true);
  assert.equal(near.sampleDir(12.5, 340.5, b), false);
  assert.equal(near.distanceTo(12.5, 340.5), Infinity);
});

test('nav: pickSpawn with a reach only offers cells within it', () => {
  const { nav } = longStreet(40);
  nav.updateTarget(12.5, 180.5);
  const rng = mulberry32(5);
  for (let i = 0; i < 200; i++) {
    const p = nav.pickSpawn(12.5, 180.5, { minDist: 14, maxDist: 34, rng });
    assert.ok(p, 'a cell is found');
    assert.ok(nav.distanceTo(p.x, p.z) <= 40, `(${p.x}, ${p.z}) is ${nav.distanceTo(p.x, p.z)} m away along the path`);
  }
  // Asked for a band that lies wholly beyond the reach, the answer is still a cell with a path.
  const far = nav.pickSpawn(12.5, 180.5, { minDist: 80, maxDist: 120, rng });
  assert.ok(far && nav.distanceTo(far.x, far.z) <= 40);
});

test('nav: beyond the reach a body in a prop\'s margin is told at once that there is no way (no search of the grid)', (t) => {
  // The cliff: exitCell() used to fall back on the nearest cell with a path, which beyond the reach
  // is a ring-by-ring search out to the whole grid for every such body, every frame.
  const { nav, colliders } = longStreet(72);
  nav.updateTarget(12.5, 350.5);
  const points = [];
  for (const c of colliders) {
    if (c.maxZ > 250) continue;                       // props more than 100 m of path from the target
    for (const [x, z] of [[c.minX - 0.3, c.minZ + 1], [c.maxX + 0.3, c.minZ + 1], [c.minX + 1.5, c.minZ - 0.3], [c.minX + 1.5, c.maxZ + 0.3]]) {
      if (!nav.isWalkable(x, z)) points.push({ x, z });
    }
  }
  assert.ok(points.length >= 60, `${points.length} points in margins`);
  const out = { x: 0, z: 0 };
  for (const p of points) {
    assert.equal(nav.sampleDir(p.x, p.z, out), false, `(${p.x}, ${p.z})`);
    assert.ok(Math.abs(Math.hypot(out.x, out.z) - 1) < 1e-9, 'the straight direction to the target is still written');
    assert.equal(nav.distanceTo(p.x, p.z), Infinity);
  }
  // The same points within the reach of a nearer target are led out of their margins as ever.
  nav.updateTarget(12.5, 100.5);
  let led = 0;
  for (const p of points) if (Math.abs(p.z - 100.5) < 40 && nav.sampleDir(p.x, p.z, out)) led += 1;
  assert.ok(led >= 10, `${led} margin points near the target have a way out`);

  nav.updateTarget(12.5, 350.5);
  for (let k = 0; k < 200; k++) for (const p of points) nav.sampleDir(p.x, p.z, out);     // warm-up (JIT)
  // The best of five rounds: another program busy on this machine must not fail the test.
  let best = Infinity;
  for (let round = 0; round < 5; round++) {
    const t0 = performance.now();
    let calls = 0;
    for (let k = 0; k < 300; k++) for (const p of points) { nav.sampleDir(p.x, p.z, out); calls++; }
    best = Math.min(best, ((performance.now() - t0) / calls) * 1000);
  }
  t.diagnostic(`sampleDir from a margin beyond the reach: ${best.toFixed(3)} µs a call`);
  console.log(`[nav timing] sampleDir from a margin beyond the reach: ${best.toFixed(3)} µs a call (${points.length} points)`);
  assert.ok(best < 10, `sampleDir took ${best} µs on average from a margin beyond the reach`);
});
