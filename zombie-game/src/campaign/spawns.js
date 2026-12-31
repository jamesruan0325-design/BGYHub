// Where the infected of a campaign chapter come from, and which of them go: the deciding part.
// Pure logic (no three.js, no DOM). It reads the compiled level, the path fields and plain
// records of survivors, and answers with places and verdicts; creating and removing a body is
// done by whoever calls it.
//
// The one rule above the others (rule 5 of the design): nothing is ever placed where a survivor
// can see it. A spawn that finds no hidden place waits. There is no fallback in the open.
//
// "Can see" is tested twice, and either test is enough to refuse a place: the path grid's line
// of sight, which the design names, and a line at the height of the eye that only a solid
// taller than the eye ends. The grid alone calls a place hidden when a car wreck, a market
// counter or the river lies between, and a survivor looks straight over those: on chapter 1,
// 43 of 100 places the grid test passed were in plain view (test/campaign-spawns.test.js).
//
// The path fields this module reads (src/campaign/fields.js builds them in the game):
//
//   fields.route          a path grid whose target is the chapter's end, built with every door
//                         open: distanceTo(x, z) is what is left of the way from there
//   fields.bySurvivor[i]  a path grid whose target is survivor i, built with the doors as they
//                         stand: distanceTo(x, z) is the path from there to that survivor
//
// Survivors are plain records {x, z, alive}; number i belongs to fields.bySurvivor[i]. A survivor
// who is down still stands in the street and still sees. One who is dead is left out.
import { CONFIG } from '../config.js';

/**
 * Which Stander spots hold a Stander in this run, and of which kind: each spot with the
 * probability `share`, the first `sure` of a level that has such in every run, and one in ten of
 * those a runner. Two draws for a spot that is taken, one for a spot that is not.
 *
 * @param {number} count  the level's dormant spots
 * @param {object} cfg    CONFIG.campaign.director.standers
 * @returns {Array<null | 'walker' | 'runner'>}
 */
export function drawStanders(count, cfg, rng) {
  const drawn = [];
  for (let i = 0; i < count; i++) {
    if (rng() < cfg.share || i < cfg.sure) drawn.push(rng() < cfg.runners ? 'runner' : 'walker');
    else drawn.push(null);
  }
  return drawn;
}

/**
 * What becomes of a drawn Stander that does not stand yet.
 *
 *   'create'  its spot is within `create` metres of the leader and no survivor sees it
 *   'skip'    the leader is within `skip` metres and it still cannot be made unseen (or there
 *             are as many Standers as may exist, or the level is full): it is left out of this run
 *   'wait'    anything else
 *
 * @param {object} cfg  CONFIG.campaign.director.standers
 * @param {{away:number, seen:boolean, standing:number, room?:number}} facts  away: metres of the
 *   way between the leader and the spot; standing: Standers that exist and have not woken;
 *   room: how many more infected the level may hold (the alive cap less those alive and ordered)
 */
export function standerFate(cfg, facts) {
  if (!(facts.away <= cfg.create)) return 'wait';
  const room = facts.room === undefined ? 1 : facts.room;
  if (!facts.seen && facts.standing < cfg.max && room > 0) return 'create';
  return facts.away <= cfg.skip ? 'skip' : 'wait';
}

/**
 * The way a Stander faces: toward the nearest lamp that burns. Returns {dirX, dirZ, yaw, lamp}:
 * a unit direction, the yaw the zombie system gives a body that looks along it, and the lamp's
 * index (-1 when no lamp burns: it then looks the way the squad travels, its back to them).
 *
 * @param {(index:number) => boolean} [lit]  for a level whose lamps can be put out; default: every lamp not `dead`
 */
export function standerFacing(level, x, z, lit) {
  let best = -1;
  let bestD = Infinity;
  for (let i = 0; i < level.lamps.length; i++) {
    const lamp = level.lamps[i];
    if (lamp.dead || (lit && !lit(i))) continue;
    const d = Math.hypot(lamp.x - x, lamp.z - z);
    if (d > 1e-6 && d < bestD) { bestD = d; best = i; }
  }
  let dirX = 0;
  let dirZ = -1;
  if (best >= 0) { dirX = (level.lamps[best].x - x) / bestD; dirZ = (level.lamps[best].z - z) / bestD; }
  return { dirX, dirZ, yaw: Math.atan2(-dirX, -dirZ), lamp: best };
}

/**
 * A Stander whose lamp went out turns, asleep, to the nearest that burns, `most` radians at the most
 * in this call. `stander` carries dirX and dirZ; they are written. Returns its yaw, and `there` once
 * it looks along `to`.
 */
export function turnStander(stander, to, most) {
  const yaw = Math.atan2(-stander.dirX, -stander.dirZ);
  const left = Math.atan2(Math.sin(to - yaw), Math.cos(to - yaw));
  const there = Math.abs(left) <= most;
  const now = there ? to : yaw + Math.sign(left) * most;
  stander.dirX = -Math.sin(now);
  stander.dirZ = -Math.cos(now);
  return { yaw: now, there };
}

/**
 * Whether a Stander notices a survivor: one within `near` metres anywhere around it, or within
 * `view` metres inside its field of view. Returns 'near', 'view' or null.
 *
 * @param {object} wake  CONFIG.campaign.director.standers.wake
 * @param {{x:number, z:number, dirX:number, dirZ:number}} stander
 * @param {(ax:number, az:number, bx:number, bz:number) => boolean} [sight]  when given, the view
 *   rule also needs a clear line; without it a Stander's eyes go through a wall, as the design has it
 */
export function standerNotices(wake, stander, survivors, sight) {
  const cosHalf = Math.cos((wake.viewAngle * Math.PI) / 360);
  let view = false;
  for (const s of survivors) {
    if (s.alive === false) continue;
    const dx = s.x - stander.x;
    const dz = s.z - stander.z;
    const d = Math.hypot(dx, dz);
    if (d <= wake.near) return 'near';
    if (view || d > wake.view) continue;
    if ((dx * stander.dirX + dz * stander.dirZ) / d < cosHalf) continue;
    if (sight && !sight(stander.x, stander.z, s.x, s.z)) continue;
    view = true;
  }
  return view ? 'view' : null;
}

/**
 * Wakes one Stander of `list` and starts the chain: every sleeper within `chain` metres of it
 * wakes `chainDelay` seconds later. A Stander record is plain: {x, z, dirX, dirZ, awake, woke,
 * wakeIn}; `woke` is why it woke ('near', 'view', 'hurt', 'shot', 'chain', 'alarm').
 */
export function wakeStander(wake, list, stander, why) {
  if (stander.awake) return false;
  stander.awake = true;
  stander.woke = why;
  stander.wakeIn = Infinity;
  for (const other of list) {
    if (other.awake || other === stander) continue;
    if (Math.hypot(other.x - stander.x, other.z - stander.z) > wake.chain) continue;
    if (!(other.wakeIn <= wake.chainDelay)) other.wakeIn = wake.chainDelay;
  }
  return true;
}

/**
 * One step of the Standers' sleep: runs the chain's clocks and looks for survivors. Returns the
 * Standers that woke in this step (a new list; empty most of the time).
 */
export function stepStanders(wake, dt, list, survivors, sight) {
  const woken = [];
  for (const st of list) {
    if (st.awake) continue;
    let why = null;
    if (st.wakeIn !== undefined && st.wakeIn !== Infinity) {
      st.wakeIn -= dt;
      if (st.wakeIn <= 0) why = 'chain';
    }
    if (!why) why = standerNotices(wake, st, survivors, sight);
    if (why) woken.push([st, why]);
  }
  // Woken after the pass, so that a neighbour's chain clock starts with this step and not inside it.
  for (const [st, why] of woken) wakeStander(wake, list, st, why);
  return woken.map((w) => w[0]);
}

/** A shot was fired at (x, z): every sleeper within `shot` metres wakes. Returns those that woke. */
export function wakeByShot(wake, list, x, z) {
  const woken = list.filter((st) => !st.awake && Math.hypot(st.x - x, st.z - z) <= wake.shot);
  for (const st of woken) wakeStander(wake, list, st, 'shot');
  return woken;
}

/** An alarm (the gong of milestone 3) sounded at (x, z): every sleeper within `radius` wakes. */
export function wakeByAlarm(wake, list, x, z, radius) {
  const woken = list.filter((st) => !st.awake && Math.hypot(st.x - x, st.z - z) <= radius);
  for (const st of woken) wakeStander(wake, list, st, 'alarm');
  return woken;
}

/**
 * The Standers of one run: which spots still wait, and what to do about them now.
 *
 * @param {object} level  the compiled level
 * @param {Array<null | 'walker' | 'runner'>} drawn  the run's draw (pacing.reset gives it)
 * @param {object} cfg    CONFIG.campaign.director.standers
 * @param {{from?: number}} [options]  from: metres of the way; spots behind it are left out (a
 *   restart at a checkpoint: the squad has been through there)
 * @returns {{plan: Function, waiting: number, fates: string[]}}
 *   plan(leaderMetres, seen, standing, room?) -> {create: [{index, type, x, z, zone, dirX, dirZ, yaw, lamp}], skip: [index]}
 *     seen(x, z): true when any survivor sees that place;  standing: sleepers that exist now;
 *     room: how many more infected the level may hold (default: no limit)
 *   fates[i]: 'none' (not drawn), 'wait', 'created' or 'skipped'
 */
export function createStanders(level, drawn, cfg, options = {}) {
  const spots = level.spots.dormant;
  const from = Number.isFinite(options.from) ? options.from : -Infinity;
  const fates = spots.map((spot, i) => (drawn[i] && spot.metres !== null && spot.metres >= from ? 'wait' : 'none'));
  // Nearest first along the way, so that with little room the Standers closest ahead are the ones made.
  const order = spots.map((_, i) => i).filter((i) => fates[i] === 'wait');

  function plan(leaderMetres, seen, standing, room = Infinity) {
    const create = [];
    const skip = [];
    order.sort((a, b) => Math.abs(spots[a].metres - leaderMetres) - Math.abs(spots[b].metres - leaderMetres));
    let count = standing;
    let left = room;
    for (const i of order) {
      if (fates[i] !== 'wait') continue;
      const spot = spots[i];
      const away = Math.abs(spot.metres - leaderMetres);
      if (away > cfg.create) break;
      const fate = standerFate(cfg, { away, seen: seen(spot.x, spot.z), standing: count, room: left });
      if (fate === 'create') {
        fates[i] = 'created';
        count++;
        left--;
        create.push({ index: i, type: drawn[i], x: spot.x, z: spot.z, zone: spot.zone, ...standerFacing(level, spot.x, spot.z, options.lit) });
      } else if (fate === 'skip') {
        fates[i] = 'skipped';
        skip.push(i);
      }
    }
    return { create, skip };
  }

  return {
    plan, fates,
    get waiting() { let n = 0; for (const f of fates) if (f === 'wait') n++; return n; },
  };
}

/**
 * Who is left behind. A zombie is taken out, with no corpse and no event, when it has been
 * more than `metres` of the way behind the rearmost survivor and unseen for `unseen` seconds,
 * or when it has had no way to anybody for `lost` seconds.
 *
 * @param {object} cfg  CONFIG.campaign.director.behind
 * @returns {{judge: Function, forget: Function, clear: Function, size: number}}
 *   judge(key, dt, {behind, seen, lost}) -> true when the zombie `key` is to be removed now
 *     behind: metres of the way it is behind the rearmost survivor;  seen: any survivor sees it;
 *     lost: its path field gives it no direction.  `dt` is the time since it was last judged.
 *   forget(key): call when a zombie dies or is removed, whoever did it
 */
export function createCull(cfg) {
  const clocks = new Map();
  function judge(key, dt, facts) {
    let c = clocks.get(key);
    if (!c) { c = { unseen: 0, lost: 0 }; clocks.set(key, c); }
    c.unseen = facts.behind > cfg.metres && !facts.seen ? c.unseen + dt : 0;
    c.lost = facts.lost ? c.lost + dt : 0;
    if (c.unseen >= cfg.unseen || c.lost >= cfg.lost) { clocks.delete(key); return true; }
    return false;
  }
  return {
    judge,
    forget(key) { clocks.delete(key); },
    clear() { clocks.clear(); },
    get size() { return clocks.size; },
  };
}

/**
 * A test of sight at the height of the eye: true when no solid that rises above the eye stands
 * between the two points. Stricter than the path grid's test for what counts as hidden (a car
 * wreck blocks cells of the grid, and the eye sees over it). Doors count as they stand, because
 * the level's collider records are read at every call; a solid that stops no bullet (the gate's
 * posts and bars) hides nothing, shut or open, and neither does a lamp post (a collider tagged
 * 'lamp'; owner's decision B-15).
 */
export function createEyeSight(level) {
  const eye = CONFIG.player.eyeHeight;
  return function seesOver(ax, az, bx, bz) {
    const dx = bx - ax;
    const dz = bz - az;
    for (const c of level.colliders) {
      // A lamp post hides nobody (owner's decision B-15): the ray passes it as it passes a gate of posts.
      if (!c.solid || c.bullets === false || c.active === false || c.tag === 'lamp' || c.minY >= eye || c.maxY <= eye) continue;
      let near = 0;
      let far = 1;
      if (dx !== 0) {
        let t1 = (c.minX - ax) / dx;
        let t2 = (c.maxX - ax) / dx;
        if (t1 > t2) { const t = t1; t1 = t2; t2 = t; }
        if (t1 > near) near = t1;
        if (t2 < far) far = t2;
      } else if (ax <= c.minX || ax >= c.maxX) continue;
      if (dz !== 0) {
        let t1 = (c.minZ - az) / dz;
        let t2 = (c.maxZ - az) / dz;
        if (t1 > t2) { const t = t1; t1 = t2; t2 = t; }
        if (t1 > near) near = t1;
        if (t2 < far) far = t2;
      } else if (az <= c.minZ || az >= c.maxZ) continue;
      if (near < far) return false;
    }
    return true;
  };
}

/**
 * The placing of spawn orders.
 *
 * @param {object} level   the compiled level
 * @param {{route: object, bySurvivor: object[]}} fields  the path fields (see the top of this file)
 * @param {object} cfg     CONFIG.campaign.director
 * @param {() => number} rng  the run's random stream
 * @param {{sight?: Function, dark?: Function, darkEntry?: Function}} [options]  dark(x, z): true where so many lamps are out
 *   that a hidden place may be used from cfg.spawn.darkBandMin metres on instead of band[0] (never
 *   one that is seen); left out, it is dark nowhere. darkEntry(x, z): the same for an entry an order names
 *   ('entry': a hold's), from darkBandMin instead of entryClear. sight(ax, az, bx, bz): true when the two places see each
 *   other. Default: the path grid's line of sight or the line at eye height, whichever sees, both
 *   with the doors as they stand. For the grid's test alone, as design 3.4 words it, pass
 *   (ax, az, bx, bz) => fields.bySurvivor[0].hasLineOfSight(ax, az, bx, bz)
 * @returns {{pickHidden: Function, pickEntry: Function, seen: Function, nearest: Function,
 *            take: Function, update: Function, clear: Function, pending: number, stats: object}}
 *
 *   pickHidden(side, band, survivors) -> {x, z} | null
 *     One pick: up to `probes` random cells around the squad. A cell is taken when it is open
 *     ground, on the ordered side ('ahead': nearer the end than the leading survivor; 'behind':
 *     farther from it than the rearmost), `band[0]` to `band[1]` metres of path from the nearest
 *     survivor, and seen by none. null when no probe found one.
 *   pickEntry(side, survivors, any) -> {x, z, entry} | null
 *     One of the level's entry yards that qualifies: no survivor within `entryClear` metres of
 *     path, none sees it, and not so far that what comes out of it would be left behind. The
 *     nearest one on the ordered side, else the nearest of all; with `any`, one drawn at random.
 *   seen(x, z, survivors) -> boolean;   nearest(x, z, survivors) -> metres of path to the nearest survivor
 *   take(orders)      takes the director's orders: 'spawn' orders join the queue, a 'drop' order
 *                     removes those of its kind that still wait. Orders with `apart` come one
 *                     after the other: once one has a place, no other of them looks for one for
 *                     so many seconds
 *   update(dt, survivors, band?) -> [{type, x, z, side, why, via: 'cell' | 'entry'}]
 *                     tries to place what waits. An order makes one pick per update; after
 *                     `picks` failed picks it waits `wait` seconds and then takes an entry that
 *                     qualifies; if none does it starts over. The list is reused: read it
 *                     before the next update.
 *   pending           orders that still wait (the director's `inputs.pending`)
 *   stats             {placed, byCell, byEntry, failedPicks, dropped} since the last clear()
 */
export function createSpawns(level, fields, cfg, rng, options = {}) {
  const P = cfg.spawn;
  const B = level.bounds;
  const size = level.grid.cellSize;
  const queue = [];
  const placed = [];
  let apart = 0;                          // s until the next of those who come one after the other
  const stats = { placed: 0, byCell: 0, byEntry: 0, failedPicks: 0, dropped: 0 };
  // The grid of the first survivor is the grid of all of them: the doors as they stand now.
  const grid = () => fields.bySurvivor[0];
  const eye = createEyeSight(level);
  const dark = options.dark || null;
  const darkEntry = options.darkEntry || null;
  const sees = options.sight || ((ax, az, bx, bz) => grid().hasLineOfSight(ax, az, bx, bz) || eye(ax, az, bx, bz));

  function nearest(x, z, survivors) {
    let best = Infinity;
    for (let i = 0; i < survivors.length; i++) {
      if (survivors[i].alive === false) continue;
      const d = fields.bySurvivor[i].distanceTo(x, z);
      if (d < best) best = d;
    }
    return best;
  }

  function seen(x, z, survivors) {
    for (const s of survivors) {
      if (s.alive === false) continue;
      if (sees(x, z, s.x, s.z)) return true;
    }
    return false;
  }

  /**
   * What is left of the way for the leading survivor and for the rearmost, and who they are.
   * Ahead and behind are told by the first survivor, the player, as long as they live: the
   * companions keep to the player, and one of them standing where the route's field has no way
   * must not move what counts as ahead or behind. Only without the player is it the living
   * survivor nearest the end and the one farthest from it.
   */
  function ends(survivors) {
    const human = survivors[0];
    if (human && human.alive !== false) {
      const d = fields.route.distanceTo(human.x, human.z);
      return { lead: d, rear: d, leader: human, last: human };
    }
    let lead = Infinity;
    let rear = -Infinity;
    let leader = null;
    let last = null;
    for (const s of survivors) {
      if (s.alive === false) continue;
      const d = fields.route.distanceTo(s.x, s.z);
      if (d < lead) { lead = d; leader = s; }
      if (d > rear) { rear = d; last = s; }
    }
    return leader ? { lead, rear, leader, last } : null;
  }

  const taken = (x, z) => placed.some((p) => p.x === x && p.z === z);

  function pickHidden(side, band, survivors) {
    const e = ends(survivors);
    if (!e) return null;
    const nav = grid();
    // No cell of the band is farther from the survivor it is measured from than the band's far edge.
    const ref = side === 'behind' ? e.last : e.leader;
    const x0 = Math.max(B.minX, ref.x - band[1]);
    const x1 = Math.min(B.maxX, ref.x + band[1]);
    const z0 = Math.max(B.minZ, ref.z - band[1]);
    const z1 = Math.min(B.maxZ, ref.z + band[1]);
    for (let p = 0; p < P.probes; p++) {
      // Two draws a probe, always, so that a run's stream does not depend on what a probe found.
      const px = x0 + rng() * (x1 - x0);
      const pz = z0 + rng() * (z1 - z0);
      const x = B.minX + (Math.floor((px - B.minX) / size) + 0.5) * size;
      const z = B.minZ + (Math.floor((pz - B.minZ) / size) + 0.5) * size;
      if (!nav.isWalkable(x, z)) continue;
      const left = fields.route.distanceTo(x, z);
      if (side === 'behind' ? !(left > e.rear) : !(left < e.lead)) continue;
      const d = nearest(x, z, survivors);
      const from = d < band[0] && dark && dark(x, z) ? Math.min(band[0], P.darkBandMin) : band[0];
      if (!(d >= from && d <= band[1])) continue;
      if (seen(x, z, survivors) || taken(x, z)) continue;
      return { x, z };
    }
    return null;
  }

  function pickEntry(side, survivors, any) {
    const e = ends(survivors);
    if (!e) return null;
    const open = [];
    const clearOf = (entry) => (side === null && darkEntry && darkEntry(entry.x, entry.z) ? Math.min(P.entryClear, P.darkBandMin) : P.entryClear);
    for (const entry of level.spots.entry) {
      const d = nearest(entry.x, entry.z, survivors);
      // Nearer than entryClear a survivor may be at the yard's mouth; farther than what is kept
      // behind the squad, whatever came out would be removed before it arrived.
      if (!(d >= clearOf(entry) && d <= cfg.behind.metres)) continue;
      if (seen(entry.x, entry.z, survivors)) continue;
      const left = fields.route.distanceTo(entry.x, entry.z);
      const onSide = side === 'ahead' ? left < e.lead : side === 'behind' ? left > e.rear : true;
      open.push({ entry, d, onSide });
    }
    if (open.length === 0) return null;
    let choice;
    if (any) choice = open[Math.min(open.length - 1, Math.floor(rng() * open.length))];
    else choice = open.reduce((a, b) => (a.onSide !== b.onSide ? (a.onSide ? a : b) : (a.d <= b.d ? a : b)));
    // A yard takes several at once: each stands on a free cell of it that is as hidden as the spot.
    const nav = grid();
    const { entry } = choice;
    for (let k = 0; k < P.entryTries; k++) {
      const x = entry.x + Math.round((rng() * 2 - 1) * P.entryJitter) * size;
      const z = entry.z + Math.round((rng() * 2 - 1) * P.entryJitter) * size;
      if (!nav.isWalkable(x, z) || taken(x, z)) continue;
      if (!(nearest(x, z, survivors) >= clearOf(entry)) || seen(x, z, survivors)) continue;
      return { x, z, entry };
    }
    return taken(entry.x, entry.z) ? null : { x: entry.x, z: entry.z, entry };
  }

  function take(orders) {
    for (const o of orders) {
      if (o.kind === 'spawn') queue.push({ type: o.type, side: o.side, why: o.why, picks: 0, wait: 0, apart: o.apart || 0 });
      else if (o.kind === 'drop') {
        for (let i = queue.length - 1; i >= 0; i--) if (queue[i].why === o.why) { queue.splice(i, 1); stats.dropped++; }
      }
    }
  }

  function update(dt, survivors, band = P.band) {
    placed.length = 0;
    if (apart > 0) apart -= dt;
    for (let i = 0; i < queue.length; i++) {
      const q = queue[i];
      if (q.apart > 0 && apart > 1e-6) continue;
      let spot = null;
      let via = 'cell';
      if (q.side === 'entry') {
        spot = pickEntry(null, survivors, true);
        via = 'entry';
      } else if (q.wait > 0) {
        q.wait -= dt;
        if (q.wait > 0) continue;
        spot = pickEntry(q.side, survivors, false);
        via = 'entry';
        q.picks = 0;                      // none qualifies: the picks start over
      } else {
        spot = pickHidden(q.side, band, survivors);
        if (!spot) {
          stats.failedPicks++;
          if (++q.picks >= P.picks) q.wait = P.wait;
        }
      }
      if (!spot) continue;
      placed.push({ type: q.type, x: spot.x, z: spot.z, side: q.side, why: q.why, via });
      stats.placed++;
      if (via === 'entry') stats.byEntry++; else stats.byCell++;
      if (q.apart > 0) apart = q.apart;
      queue.splice(i--, 1);
    }
    return placed;
  }

  function clear() {
    queue.length = 0;
    placed.length = 0;
    apart = 0;
    stats.placed = stats.byCell = stats.byEntry = stats.failedPicks = stats.dropped = 0;
  }

  return {
    pickHidden, pickEntry, seen, nearest, take, update, clear, stats,
    get pending() { return queue.length; },
  };
}
