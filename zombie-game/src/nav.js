// Grid flow field: leads any number of zombies to one moving target around the static
// obstacles. Pure logic (no three.js, no DOM) so it runs and is unit-tested in Node.
//
// The walkable rectangle is cut into square cells. A cell is blocked when its centre lies
// inside a solid collider grown by the agent radius. updateTarget() runs Dijkstra outward
// from the target cell (integer step costs, 8 neighbours, no diagonal step past a blocked
// orthogonal cell), so every cell knows its path distance and agents only walk "downhill".
//
// Internally the grid carries a one-cell blocked border: a cell index is
// (row + 1) * stride + (col + 1), and neighbour look-ups never need a bounds check.

const COST_ORTHO = 10;
const COST_DIAG = 14;
const UNREACHED = 0x3fffffff;

// Dial's bucket queue: every queued distance lies within one diagonal step of the level being
// settled, so a ring of buckets indexed by (distance & mask) keeps the frontier sorted.
const BUCKET_COUNT = 16;            // power of two, larger than COST_DIAG
const BUCKET_MASK = BUCKET_COUNT - 1;

const BLOCK_EPS = 1e-6;             // a centre exactly on the grown edge of a box stays walkable
const LOOKAHEAD_CELLS = 8;          // how far sampleDir looks down the field for a straighter heading
const SIDE_RINGS = 3;               // rings of cells searched for an open cell on a point's own side of the obstacles

// pickSpawn tuning.
const SPAWN_PROBES = 32;            // random probes before falling back to a full scan
const BAND_RELAX_MIN = 0.75;        // relaxed band = [minDist * 0.75, maxDist * 1.5]
const BAND_RELAX_MAX = 1.5;
const BAND_FLOOR = 0.5;             // last resort: anything at least minDist * 0.5 away

// Classes used by the full scan of pickSpawn, in order of preference.
const PICK_BAND_HIDDEN = 1;
const PICK_WIDE_HIDDEN = 2;
const PICK_BAND_VISIBLE = 3;
const PICK_WIDE_VISIBLE = 4;
const PICK_FAR = 5;
const PICK_WIDE_UNTESTED = 6;       // transient: inside the relaxed band, visibility not tested yet
const PICK_ORDER = [PICK_BAND_HIDDEN, PICK_WIDE_HIDDEN, PICK_BAND_VISIBLE, PICK_WIDE_VISIBLE, PICK_FAR];

/**
 * @param {object} opts
 * @param {{minX:number,maxX:number,minZ:number,maxZ:number}} opts.bounds  walkable rectangle
 * @param {Array<object>} opts.colliders  collider records; only `solid` (and not inactive) boxes block
 * @param {number} [opts.cellSize]     metres per cell
 * @param {number} [opts.agentRadius]  obstacles are grown by this much
 * @param {number} [opts.reach]        metres of path the field is built out to; cells farther from the
 *   target along the path than this stay without a path. None (the default) builds the whole grid.
 */
export function createNav({ bounds, colliders, cellSize = 1, agentRadius = 0.5, reach = Infinity }) {
  const size = cellSize > 0 ? cellSize : 1;
  // A long map with a field for each of several targets cannot pay for the whole grid with every
  // rebuild, and nothing far from a target needs its field. `limited` is what the rest of the
  // module asks: without a reach every path through it is the one it always was.
  const limited = reach > 0 && reach < Infinity;
  const reachCost = limited ? Math.round((reach / size) * COST_ORTHO) : UNREACHED;
  const inv = 1 / size;
  const originX = bounds.minX;
  const originZ = bounds.minZ;
  const cols = Math.max(1, Math.ceil((bounds.maxX - bounds.minX) * inv - 1e-9));
  const rows = Math.max(1, Math.ceil((bounds.maxZ - bounds.minZ) * inv - 1e-9));
  const stride = cols + 2;
  const cellCount = stride * (rows + 2);
  // Largest in-grid coordinate (in cell units) a clamped position may take.
  const maxGX = cols - 1e-9;
  const maxGZ = rows - 1e-9;

  const blocked = new Uint8Array(cellCount).fill(1);
  const dist = new Int32Array(cellCount).fill(UNREACHED);
  const queueNext = new Int32Array(cellCount);
  const queuePrev = new Int32Array(cellCount);
  const bucketHead = new Int32Array(BUCKET_COUNT);
  const pickClass = new Uint8Array(cellCount);
  const pickCounts = new Int32Array(PICK_WIDE_UNTESTED + 1);

  // Neighbour tables: 0-3 orthogonal (E, W, S, N), 4-7 diagonal. For a diagonal, SIDE_A/SIDE_B
  // are the two orthogonal cells it squeezes between; both must be open (no corner cutting).
  const D = Math.SQRT1_2;
  const OFFSET = new Int32Array([1, -1, stride, -stride, stride + 1, stride - 1, -stride + 1, -stride - 1]);
  const SIDE_A = new Int32Array([0, 0, 0, 0, 1, -1, 1, -1]);
  const SIDE_B = new Int32Array([0, 0, 0, 0, stride, stride, -stride, -stride]);
  const STEP_COST = new Int32Array([COST_ORTHO, COST_ORTHO, COST_ORTHO, COST_ORTHO, COST_DIAG, COST_DIAG, COST_DIAG, COST_DIAG]);
  const DIR_X = new Float64Array([1, -1, 0, 0, D, -D, D, -D]);
  const DIR_Z = new Float64Array([0, 0, 1, -1, D, D, -D, -D]);

  // ---- build the grid ---------------------------------------------------------------------
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) blocked[(r + 1) * stride + c + 1] = 0;
  }
  for (let k = 0; k < colliders.length; k++) {
    const box = colliders[k];
    if (!box || !box.solid || box.active === false) continue;
    const loX = box.minX - agentRadius + BLOCK_EPS;
    const hiX = box.maxX + agentRadius - BLOCK_EPS;
    const loZ = box.minZ - agentRadius + BLOCK_EPS;
    const hiZ = box.maxZ + agentRadius - BLOCK_EPS;
    const c0 = Math.max(0, Math.floor((loX - originX) * inv) - 1);
    const c1 = Math.min(cols - 1, Math.ceil((hiX - originX) * inv));
    const r0 = Math.max(0, Math.floor((loZ - originZ) * inv) - 1);
    const r1 = Math.min(rows - 1, Math.ceil((hiZ - originZ) * inv));
    for (let r = r0; r <= r1; r++) {
      const cz = originZ + (r + 0.5) * size;
      if (cz <= loZ || cz >= hiZ) continue;
      for (let c = c0; c <= c1; c++) {
        const cx = originX + (c + 0.5) * size;
        if (cx > loX && cx < hiX) blocked[(r + 1) * stride + c + 1] = 1;
      }
    }
  }

  // The boxes themselves, four numbers each (minX, maxX, minZ, maxZ). A blocked cell only says
  // that a box is near; on which side of it a point stands takes the box.
  let boxCount = 0;
  for (let k = 0; k < colliders.length; k++) {
    const box = colliders[k];
    if (box && box.solid && box.active !== false) boxCount++;
  }
  const boxes = new Float64Array(boxCount * 4);
  for (let k = 0, n = 0; k < colliders.length; k++) {
    const box = colliders[k];
    if (!box || !box.solid || box.active === false) continue;
    boxes[n++] = box.minX; boxes[n++] = box.maxX; boxes[n++] = box.minZ; boxes[n++] = box.maxZ;
  }

  let walkableCount = 0;
  for (let i = 0; i < cellCount; i++) if (!blocked[i]) walkableCount++;
  const walkable = new Int32Array(walkableCount);
  for (let i = 0, n = 0; i < cellCount; i++) if (!blocked[i]) walkable[n++] = i;

  // ---- target state -----------------------------------------------------------------------
  let hasTarget = false;
  let goal = -1;          // cell the field leads to (-1: none)
  let queued = 0;         // cells currently in the bucket queue

  // Points (x, z) live in typed arrays on purpose: a fractional number that is kept in a
  // closure variable, or handed to a function, gets boxed on the heap by the engine, which
  // would be garbage on every sampleDir call of every zombie.
  const target = new Float64Array(2);      // the point asked for
  // What agents with a clear line walk straight at: the target itself, or the centre of the
  // goal cell when the target is not on open ground.
  const goalPoint = new Float64Array(2);
  const seg = new Float64Array(4);         // scratch: x0, z0, x1, z1 of the segment in work
  const snap = new Float64Array(2);        // scratch: the point written by snapToOpen()

  // ---- small helpers ----------------------------------------------------------------------
  function inBounds(x, z) {
    return x >= bounds.minX && x <= bounds.maxX && z >= bounds.minZ && z <= bounds.maxZ;
  }

  /** Index of the cell containing (x, z), clamped into the grid (NaN lands in a corner cell). */
  function cellAt(x, z) {
    let c = Math.floor((x - originX) * inv);
    let r = Math.floor((z - originZ) * inv);
    c = c >= 0 ? (c < cols ? c : cols - 1) : 0;
    r = r >= 0 ? (r < rows ? r : rows - 1) : 0;
    return (r + 1) * stride + c + 1;
  }

  function centreX(i) { return originX + ((i % stride) - 0.5) * size; }
  function centreZ(i) { return originZ + (((i / stride) | 0) - 0.5) * size; }

  /** Writes the centre of cell i into point[at], point[at + 1]. */
  function putCentre(i, point, at) {
    point[at] = centreX(i);
    point[at + 1] = centreZ(i);
  }

  // The scratch segment always starts at the agent; these set where it ends.
  function endAtTarget() { seg[2] = target[0]; seg[3] = target[1]; }
  function endAtGoal() { seg[2] = goalPoint[0]; seg[3] = goalPoint[1]; }
  function endAtCell(i) { putCentre(i, seg, 2); }

  /** Writes the unit direction of the scratch segment (zero when it has no length). */
  function segDirection(out) {
    const dx = seg[2] - seg[0];
    const dz = seg[3] - seg[1];
    const len = Math.sqrt(dx * dx + dz * dz);
    if (len > 1e-6) { out.x = dx / len; out.z = dz / len; } else { out.x = 0; out.z = 0; }
  }

  /**
   * True when the scratch segment `seg` passes through the inside of a solid box. Running
   * along a face or touching a corner is not crossing: bodies stand and walk right there.
   */
  function crossesBox() {
    const x0 = seg[0];
    const z0 = seg[1];
    const dx = seg[2] - x0;
    const dz = seg[3] - z0;
    const loX = dx < 0 ? x0 + dx : x0;
    const hiX = dx < 0 ? x0 : x0 + dx;
    const loZ = dz < 0 ? z0 + dz : z0;
    const hiZ = dz < 0 ? z0 : z0 + dz;
    for (let k = 0; k < boxes.length; k += 4) {
      // Nearly every box is ruled out by where it stands. What is left overlaps the segment's
      // own bounds on both axes, so an axis the segment does not move along needs no test.
      if (hiX <= boxes[k] || loX >= boxes[k + 1] || hiZ <= boxes[k + 2] || loZ >= boxes[k + 3]) continue;
      let near = 0;       // the stretch of the segment (as fractions of it) inside the box
      let far = 1;
      if (dx !== 0) {
        const a = (boxes[k] - x0) / dx;
        const b = (boxes[k + 1] - x0) / dx;
        if (a < b) { if (a > near) near = a; if (b < far) far = b; } else { if (b > near) near = b; if (a < far) far = a; }
      }
      if (dz !== 0) {
        const a = (boxes[k + 2] - z0) / dz;
        const b = (boxes[k + 3] - z0) / dz;
        if (a < b) { if (a > near) near = a; if (b < far) far = b; } else { if (b > near) near = b; if (a < far) far = a; }
      }
      if (near < far) return true;
    }
    return false;
  }

  /**
   * Nearest open cell to a point, searching outward ring by ring (measured to cell centres;
   * ties go to the cell closer to the target). With `reachableOnly` the cell must also have a
   * path to the current target. With `sameSide` the straight way from the cell's centre to the
   * point must cross no solid box, and only the first SIDE_RINGS rings are searched (this
   * overwrites the scratch segment). Returns -1 when there is none.
   */
  function nearestOpen(x, z, reachableOnly, sameSide) {
    const gx = (x - originX) * inv;
    const gz = (z - originZ) * inv;
    const start = cellAt(x, z);
    const c0 = (start % stride) - 1;
    const r0 = ((start / stride) | 0) - 1;
    const maxRing = sameSide ? SIDE_RINGS : Math.max(cols, rows);
    let best = -1;
    let bestD2 = Infinity;
    for (let ring = 0; ring <= maxRing; ring++) {
      // Every cell of this ring is at least (ring - 0.5) cells away: stop once that cannot win.
      if (best >= 0 && (ring - 0.5) * (ring - 0.5) > bestD2) break;
      const rLo = r0 - ring;
      const rHi = r0 + ring;
      const cLo = c0 - ring;
      const cHi = c0 + ring;
      for (let r = rLo; r <= rHi; r++) {
        if (r < 0 || r >= rows) continue;
        // Top and bottom rows of the ring are walked fully, the rows between only at both ends.
        const hop = r === rLo || r === rHi || ring === 0 ? 1 : 2 * ring;
        for (let c = cLo; c <= cHi; c += hop) {
          if (c < 0 || c >= cols) continue;
          const i = (r + 1) * stride + c + 1;
          if (blocked[i] || (reachableOnly && dist[i] === UNREACHED)) continue;
          const dx = c + 0.5 - gx;
          const dz = r + 0.5 - gz;
          const d2 = dx * dx + dz * dz;
          if (d2 < bestD2 - 1e-9 || (best >= 0 && d2 <= bestD2 + 1e-9 && dist[i] < dist[best])) {
            if (sameSide) {
              putCentre(i, seg, 0);
              seg[2] = x;
              seg[3] = z;
              if (crossesBox()) continue;
            }
            best = i;
            bestD2 = d2;
          }
        }
      }
    }
    return best;
  }

  /**
   * The open cell through which an agent at (x, z), inside blocked cell `cell`, leaves the
   * margin: the one that gives the shortest way to the goal (the straight leg to its centre
   * plus its path) among the open cells around it that have a path and can be walked to
   * without crossing a solid box. So a body shoved into a margin goes on with the stream
   * instead of back into it, and one that leans on a thin prop is not sent through it. The
   * goal cell is a candidate from two cells away as well: the last steps to a target that
   * hugs a prop lead through its margin. Where nothing around qualifies (deep inside a nook,
   * or inside a box) it falls back on the nearest cell that has a path, which always exists:
   * the goal cell qualifies. Not so with a reach: beyond it no cell near has a path, and the
   * search for one would walk ring by ring over the whole grid for every agent that stands in a
   * margin out there (measured at 158 to 169 µs a call, against 4 µs). There the answer is -1,
   * no way from here, and the callers say so. Overwrites the scratch segment.
   */
  function exitCell(cell, x, z) {
    const gx = (x - originX) * inv;
    const gz = (z - originZ) * inv;
    const c0 = (cell % stride) - 1;
    const r0 = ((cell / stride) | 0) - 1;
    seg[0] = x;
    seg[1] = z;
    let best = -1;
    let bestCost = Infinity;
    for (let ring = 1; ring <= SIDE_RINGS && best < 0; ring++) {
      const rLo = r0 - ring;
      const rHi = r0 + ring;
      const cLo = c0 - ring;
      const cHi = c0 + ring;
      for (let r = rLo; r <= rHi; r++) {
        if (r < 0 || r >= rows) continue;
        const hop = r === rLo || r === rHi ? 1 : 2 * ring;
        for (let c = cLo; c <= cHi; c += hop) {
          if (c < 0 || c >= cols) continue;
          const i = (r + 1) * stride + c + 1;
          if (blocked[i] || dist[i] === UNREACHED) continue;
          const dx = c + 0.5 - gx;
          const dz = r + 0.5 - gz;
          const cost = Math.sqrt(dx * dx + dz * dz) * COST_ORTHO + dist[i];
          if (cost >= bestCost) continue;
          endAtCell(i);
          if (crossesBox()) continue;
          best = i;
          bestCost = cost;
        }
      }
      if (ring === 1 && goal >= 0) {
        const dc = ((goal % stride) - 1) - c0;
        const dr = (((goal / stride) | 0) - 1) - r0;
        if (dc >= -2 && dc <= 2 && dr >= -2 && dr <= 2 && (dc === 2 || dc === -2 || dr === 2 || dr === -2)) {
          const dx = c0 + dc + 0.5 - gx;
          const dz = r0 + dr + 0.5 - gz;
          const cost = Math.sqrt(dx * dx + dz * dz) * COST_ORTHO;
          if (cost < bestCost) {
            endAtCell(goal);
            if (!crossesBox()) { best = goal; bestCost = cost; }
          }
        }
      }
    }
    if (best >= 0) return best;
    return limited ? -1 : nearestOpen(x, z, true, false);
  }

  /**
   * Where a point stands for sight lines: itself on open ground, otherwise (inside an
   * obstacle's margin, or on top of an obstacle) the centre of the nearest open cell.
   * Writes `snap`; false when the grid has no open cell.
   */
  function snapToOpen(x, z) {
    if (!blocked[cellAt(x, z)]) { snap[0] = x; snap[1] = z; return true; }
    const i = nearestOpen(x, z, false, false);
    if (i < 0) return false;
    putCentre(i, snap, 0);
    return true;
  }

  /**
   * Grid march (Amanatides–Woo) along the scratch segment `seg`. False as soon as it enters
   * a blocked cell, or a cell whose field distance is not below `limit` (pass Infinity for a
   * plain line-of-sight check). The start cell is not tested: every caller starts on open
   * ground. A segment that passes exactly through a grid corner needs both cells beside the
   * corner open, the same rule the field uses for diagonal steps.
   */
  function lineClear(limit) {
    let ax = (seg[0] - originX) * inv;
    let az = (seg[1] - originZ) * inv;
    let bx = (seg[2] - originX) * inv;
    let bz = (seg[3] - originZ) * inv;
    ax = ax > 0 ? (ax < maxGX ? ax : maxGX) : 0;
    az = az > 0 ? (az < maxGZ ? az : maxGZ) : 0;
    bx = bx > 0 ? (bx < maxGX ? bx : maxGX) : 0;
    bz = bz > 0 ? (bz < maxGZ ? bz : maxGZ) : 0;

    const c = ax | 0;
    const r = az | 0;
    const c1 = bx | 0;
    const r1 = bz | 0;
    let i = (r + 1) * stride + c + 1;

    let nx = c1 > c ? c1 - c : c - c1;      // grid lines still to cross on each axis
    let nz = r1 > r ? r1 - r : r - r1;
    const stepX = c1 > c ? 1 : -1;
    const stepZ = r1 > r ? stride : -stride;
    // Fractions (0..1) of the segment: per cell crossed, and up to the first grid line.
    const perX = nx > 0 ? Math.abs(1 / (bx - ax)) : Infinity;
    const perZ = nz > 0 ? Math.abs(1 / (bz - az)) : Infinity;
    let tX = nx > 0 ? (c1 > c ? c + 1 - ax : ax - c) * perX : Infinity;
    let tZ = nz > 0 ? (r1 > r ? r + 1 - az : az - r) * perZ : Infinity;

    while (nx > 0 || nz > 0) {
      if (nz === 0 || (nx > 0 && tX < tZ)) {
        i += stepX; tX += perX; nx--;
      } else if (nx === 0 || tZ < tX) {
        i += stepZ; tZ += perZ; nz--;
      } else {
        if (blocked[i + stepX] || blocked[i + stepZ]) return false;
        i += stepX + stepZ; tX += perX; tZ += perZ; nx--; nz--;
      }
      if (blocked[i] || dist[i] >= limit) return false;
    }
    return true;
  }

  // ---- flow field -------------------------------------------------------------------------
  /** Lower the distance of cell j to nd and (re)queue it. The caller checked nd < dist[j]. */
  function relax(j, nd) {
    const old = dist[j];
    if (old !== UNREACHED) {
      // Already queued with a worse distance: unlink it from that bucket.
      const p = queuePrev[j];
      const n = queueNext[j];
      if (p >= 0) queueNext[p] = n; else bucketHead[old & BUCKET_MASK] = n;
      if (n >= 0) queuePrev[n] = p;
    } else {
      queued++;
    }
    dist[j] = nd;
    const b = nd & BUCKET_MASK;
    const head = bucketHead[b];
    queueNext[j] = head;
    queuePrev[j] = -1;
    if (head >= 0) queuePrev[head] = j;
    bucketHead[b] = j;
  }

  function buildField(from) {
    dist.fill(UNREACHED);
    bucketHead.fill(-1);
    queued = 0;
    relax(from, 0);
    let level = 0;
    while (queued > 0 && level <= reachCost) {
      const b = level & BUCKET_MASK;
      const i = bucketHead[b];
      if (i < 0) { level++; continue; }
      const next = queueNext[i];
      bucketHead[b] = next;
      if (next >= 0) queuePrev[next] = -1;
      queued--;
      for (let k = 0; k < 8; k++) {
        const j = i + OFFSET[k];
        if (blocked[j]) continue;
        if (k >= 4 && (blocked[i + SIDE_A[k]] || blocked[i + SIDE_B[k]])) continue;
        const nd = level + STEP_COST[k];
        if (nd < dist[j]) relax(j, nd);
      }
    }
    // Stopped at the reach: what is still queued lies beyond it, with a distance nobody settled.
    // Those cells have no path, like everything behind them.
    if (queued > 0) {
      for (let b = 0; b < BUCKET_COUNT; b++) {
        for (let i = bucketHead[b]; i >= 0; i = queueNext[i]) dist[i] = UNREACHED;
        bucketHead[b] = -1;
      }
      queued = 0;
    }
  }

  /**
   * The neighbour of cell i that continues a shortest path to the goal. Among equally cheap
   * neighbours the one best aligned with the straight direction to the goal wins, so on open
   * ground the descent hugs the direct line instead of running diagonally first.
   * Returns -1 when no neighbour is closer to the goal than i itself.
   */
  function downhill(i) {
    const gx = goalPoint[0] - centreX(i);
    const gz = goalPoint[1] - centreZ(i);
    let best = -1;
    let bestCost = UNREACHED;
    let bestAlign = -Infinity;
    for (let k = 0; k < 8; k++) {
      const j = i + OFFSET[k];
      if (blocked[j]) continue;
      if (k >= 4 && (blocked[i + SIDE_A[k]] || blocked[i + SIDE_B[k]])) continue;
      const cost = dist[j] + STEP_COST[k];
      if (cost > bestCost) continue;
      const align = DIR_X[k] * gx + DIR_Z[k] * gz;
      if (cost < bestCost || align > bestAlign) {
        best = j;
        bestCost = cost;
        bestAlign = align;
      }
    }
    return best >= 0 && dist[best] < dist[i] ? best : -1;
  }

  // ---- public API -------------------------------------------------------------------------
  function isWalkable(x, z) {
    return inBounds(x, z) && !blocked[cellAt(x, z)];
  }

  /**
   * Recompute the field toward (x, z). A point that is not on open ground (inside the grown
   * margin of an obstacle, or outside the bounds) is served by an open cell near it: the
   * nearest one from which it can be walked to in a straight line without crossing a solid
   * box, so that the field ends on the target's own side of a barrier it hugs; the nearest
   * one of all when there is none such close by (a target inside or on top of a box).
   * Allocation-free; a target that stays in its open cell costs nothing.
   */
  function updateTarget(x, z) {
    hasTarget = true;
    target[0] = x;
    target[1] = z;
    let cell = cellAt(x, z);
    if (inBounds(x, z) && !blocked[cell]) {
      goalPoint[0] = x;
      goalPoint[1] = z;
    } else {
      if (blocked[cell]) {
        cell = nearestOpen(x, z, false, true);
        if (cell < 0) cell = nearestOpen(x, z, false, false);
      }
      if (cell < 0) {             // the grid has no open cell at all
        if (goal >= 0) dist.fill(UNREACHED);
        goal = -1;
        return;
      }
      putCentre(cell, goalPoint, 0);
    }
    if (cell === goal) return;
    goal = cell;
    buildField(cell);
  }

  /**
   * Writes the unit direction to walk from (x, z) into out.x / out.z. Returns false when the
   * target cannot be reached from there, or lies beyond the reach (out then holds the straight
   * direction to the target, or zero when no target was ever set). The direction is zero only
   * when standing on the target.
   */
  function sampleDir(x, z, out) {
    seg[0] = x;
    seg[1] = z;
    endAtTarget();
    if (goal < 0) {
      if (hasTarget) segDirection(out); else { out.x = 0; out.z = 0; }
      return false;
    }
    const cell = cellAt(x, z);

    if (blocked[cell]) {
      // Inside an obstacle's margin (agents are thinner than the margin, or got shoved): leave
      // through the open cell that exitCell() picks. When that is the goal cell head for the
      // target itself, which may be standing in the margin too.
      const exit = exitCell(cell, x, z);
      seg[0] = x;
      seg[1] = z;
      if (exit < 0) {             // only with a reach: no cell around has a path
        endAtTarget();
        segDirection(out);
        return false;
      }
      if (exit !== goal) endAtCell(exit); else endAtTarget();
      segDirection(out);
      return true;
    }
    if (dist[cell] === UNREACHED) { segDirection(out); return false; }
    if (cell === goal) { segDirection(out); return true; }

    // Open ground all the way: walk straight instead of along the 8-direction grid path.
    endAtGoal();
    if (lineClear(Infinity)) { segDirection(out); return true; }

    // Otherwise follow the field downhill, steering at the farthest of the next few cells
    // that can be walked to in a straight line. Requiring every cell on that line to be
    // closer to the goal than the current one keeps agents strictly descending (no loops).
    // (The first downhill neighbour needs no test: the way to it only crosses cells the
    // field already vouched for when it allowed that step.)
    const here = dist[cell];
    let waypoint = -1;
    let probe = cell;
    for (let k = 0; k < LOOKAHEAD_CELLS && probe !== goal; k++) {
      probe = downhill(probe);
      if (probe < 0) break;
      endAtCell(probe);
      if (k > 0 && !lineClear(here)) break;
      waypoint = probe;
    }
    if (waypoint >= 0) endAtCell(waypoint); else endAtGoal();
    segDirection(out);
    return true;
  }

  /** Path distance in metres from (x, z) to the target along the grid (Infinity if unreachable, or beyond the reach). */
  function distanceTo(x, z) {
    if (goal < 0) return Infinity;
    const cell = cellAt(x, z);
    if (!blocked[cell]) return dist[cell] === UNREACHED ? Infinity : (dist[cell] / COST_ORTHO) * size;
    // From inside an obstacle's margin: the way out to the cell sampleDir leaves through,
    // plus the path from there.
    const exit = exitCell(cell, x, z);
    if (exit < 0) return Infinity;
    const dx = centreX(exit) - x;
    const dz = centreZ(exit) - z;
    return Math.sqrt(dx * dx + dz * dz) + (dist[exit] / COST_ORTHO) * size;
  }

  /**
   * True when the straight segment crosses no blocked cell. An end point that is not on open
   * ground (someone hugging a wall stands inside its margin; the player may climb onto a
   * crate) looks out from the nearest open cell.
   */
  function hasLineOfSight(x0, z0, x1, z1) {
    if (!snapToOpen(x0, z0)) return false;
    seg[0] = snap[0];
    seg[1] = snap[1];
    if (!snapToOpen(x1, z1)) return false;
    seg[2] = snap[0];
    seg[3] = snap[1];
    return lineClear(Infinity);
  }

  function randomIndex(rng, count) {
    const k = Math.floor(rng() * count);
    return k >= 0 ? (k < count ? k : count - 1) : 0;
  }

  /** k-th (0-based) walkable cell of the given pickSpawn class. */
  function nthOfClass(cls, k) {
    for (let n = 0; n < walkableCount; n++) {
      const i = walkable[n];
      if (pickClass[i] === cls && k-- === 0) return i;
    }
    return -1;
  }

  /**
   * A random open cell centre that has a path to the target and lies within
   * [minDist, maxDist] of (px, pz), preferring cells that are hidden from that point on this
   * grid: the straight line between the two crosses a blocked cell. "Hidden" is no more than
   * that. Every solid prop blocks cells, whatever its height, so behind a car, a barrier or a
   * lamp post a zombie can still come up in plain view; its climb out of the ground is what
   * makes that acceptable. Hiding spawns from the eye would take the few props a player cannot
   * see over, and would herd every spawn behind them. When the band holds no hidden cell the
   * search widens in this order: hidden cells of a relaxed band, visible cells of the band,
   * visible cells of the relaxed band, any cell at least half of minDist away, and finally the
   * farthest reachable cell. Null only when nothing is reachable.
   */
  function pickSpawn(px, pz, opts) {
    const rng = (opts && opts.rng) || Math.random;
    const minDist = opts && opts.minDist > 0 ? opts.minDist : 0;
    const maxDist = opts && opts.maxDist >= minDist ? opts.maxDist : Infinity;
    if (walkableCount === 0) return null;
    if (goal < 0) updateTarget(px, pz);     // no field yet: judge reachability toward the player
    if (goal < 0) return null;

    // "Visible" below is what hasLineOfSight calls it, a clear line on the grid, and a player
    // inside an obstacle's margin looks out from the nearest open cell as there. Every sight
    // line below ends at that point.
    snapToOpen(px, pz);
    seg[2] = snap[0];
    seg[3] = snap[1];

    const min2 = minDist * minDist;
    const max2 = maxDist * maxDist;

    // Fast path: a handful of random probes almost always finds a hidden cell in the band.
    for (let t = 0; t < SPAWN_PROBES; t++) {
      const i = walkable[randomIndex(rng, walkableCount)];
      if (dist[i] === UNREACHED) continue;
      const cx = centreX(i);
      const cz = centreZ(i);
      const d2 = (cx - px) * (cx - px) + (cz - pz) * (cz - pz);
      if (d2 < min2 || d2 > max2) continue;
      seg[0] = cx;
      seg[1] = cz;
      if (!lineClear(Infinity)) return { x: cx, z: cz };
    }

    // Full scan: classify every reachable cell, then draw uniformly from the best class.
    const wideMin2 = min2 * BAND_RELAX_MIN * BAND_RELAX_MIN;
    const wideMax2 = max2 * BAND_RELAX_MAX * BAND_RELAX_MAX;
    const floor2 = min2 * BAND_FLOOR * BAND_FLOOR;
    pickCounts.fill(0);
    let farthest = -1;
    let farthestD2 = -1;
    for (let n = 0; n < walkableCount; n++) {
      const i = walkable[n];
      let cls = 0;
      if (dist[i] !== UNREACHED) {
        const cx = centreX(i);
        const cz = centreZ(i);
        const d2 = (cx - px) * (cx - px) + (cz - pz) * (cz - pz);
        if (d2 > farthestD2) { farthestD2 = d2; farthest = i; }
        if (d2 >= min2 && d2 <= max2) {
          seg[0] = cx;
          seg[1] = cz;
          cls = lineClear(Infinity) ? PICK_BAND_VISIBLE : PICK_BAND_HIDDEN;
        } else if (d2 >= wideMin2 && d2 <= wideMax2) cls = PICK_WIDE_UNTESTED;
        else if (d2 >= floor2) cls = PICK_FAR;
      }
      pickClass[i] = cls;
      pickCounts[cls]++;
    }
    // Sight lines of the relaxed band are only marched when the band itself had nothing hidden.
    if (pickCounts[PICK_BAND_HIDDEN] === 0 && pickCounts[PICK_WIDE_UNTESTED] > 0) {
      for (let n = 0; n < walkableCount; n++) {
        const i = walkable[n];
        if (pickClass[i] !== PICK_WIDE_UNTESTED) continue;
        putCentre(i, seg, 0);
        const cls = lineClear(Infinity) ? PICK_WIDE_VISIBLE : PICK_WIDE_HIDDEN;
        pickClass[i] = cls;
        pickCounts[cls]++;
      }
    }

    let chosen = farthest;
    for (let k = 0; k < PICK_ORDER.length; k++) {
      const cls = PICK_ORDER[k];
      if (pickCounts[cls] > 0) {
        chosen = nthOfClass(cls, randomIndex(rng, pickCounts[cls]));
        break;
      }
    }
    return chosen >= 0 ? { x: centreX(chosen), z: centreZ(chosen) } : null;
  }

  /** Centre of a random open cell (the middle of the bounds if the whole grid is blocked). */
  function randomWalkable(rng) {
    if (walkableCount === 0) {
      return { x: (bounds.minX + bounds.maxX) * 0.5, z: (bounds.minZ + bounds.maxZ) * 0.5 };
    }
    const i = walkable[randomIndex(rng || Math.random, walkableCount)];
    return { x: centreX(i), z: centreZ(i) };
  }

  return {
    cols, rows, cellSize: size, originX, originZ,
    /** Metres of path the field is built out to (Infinity: the whole grid). */
    reach: limited ? reach : Infinity,
    isWalkable, updateTarget, sampleDir, distanceTo, hasLineOfSight, pickSpawn, randomWalkable,
  };
}
