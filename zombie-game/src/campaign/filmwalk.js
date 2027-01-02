// Those of the dead who walk to the film (chapter 2): on the dyke a few go ahead of the squad, in a loose file
// along one edge, their faces to the sheet, and take their places at its end. They are of the audience like
// those who stand (src/campaign/film.js has the law and holds them to it); this module only says, step by step,
// which way each of them goes and how fast, and when it waits. The body does it (walk() of src/zombies.js).
//
//   the way     a line of the level's along one edge, each body a little beside it, to a place of its own at the
//               end, where it stands and watches
//   the file    nobody overtakes: whoever comes up behind one that walks goes no faster, and waits where it waits
//   the others  the player in the way is gone round at more than the metres at which a head comes round, a companion
//               nearer, for theirs wakes nobody; where there is no room for that it waits; so it is with one of the dead who stands. Nobody is ever
//               walked into, and nobody leaves the ground the level gives them.
//   an end      who cannot get on for the bodies of other dead, or stands where the way is not, stays and watches
//
// Pure: no three.js, no DOM, no clock but the seconds handed in, and every draw from the generator passed in.
import { clamp, lerp } from '../mathutil.js';

const LOOKS = [2.2, 1.4, 0.8, 0.4];      // m ahead on its line of the place it walks toward: at a corner a nearer one, so that it does not cut it
const SEES = 3;                   // m ahead to which its way has to be free for it to choose it...
const SHORT = 0.7;                // ...and to which it goes on straight where no way round is
const INSET = 0.55;               // m from the edge of the ground that its middle keeps
const ROUND = 9;                  // m of the line ahead on which it looks for a way round somebody...
const CELL = 0.4;                 // ...m between two places of that way...
const ASKS = 0.5;                 // ...and s between two looks for it
const NOBODY = [];
const SQUEEZES = 1.5;             // s that the dead bar its way before it looks for one closer past them, for ROUND m
const TRIES = 8;                  // s that it goes to and fro before somebody without getting on: then it stands a while...
const VAIN = 16;                  // ...and s without getting on, no survivor before it, after which it stays: the dead will not give way
const BESIDE = 0.4;               // m beside the level's line, either way, that one's own line may lie
const TURNS = 0.9;                // rad off its way from which it goes slowly, for it turns
const THERE = 0.35;               // m from its place at which it has arrived
const FILE = { ahead: 2.4, near: 1.5 };      // m: one that walks so far ahead is followed; nearer than `near` it is waited for

/** Who of the dead of a chapter walk: the last of the level's places for them, from `walk.from` on. */
export function walksAt(walk, index) {
  return !!walk && index >= walk.from;
}

/**
 * The run's draws with a file on the dyke in every run: at least `least` of the places from `walk.from` on are
 * taken, and by the slow kind. What is missing there comes from the places before, every second one from the
 * last on, so that a run has neither more of them nor others; the first `sure` stay as they are. The draws
 * themselves are not touched: a stored run has the same file again.
 * drawn: [null | 'walker' | 'runner'].
 */
export function fileOf(drawn, walk, sure = 0) {
  const out = drawn.slice();
  if (!walk) return out;
  const before = [];
  for (let i = Math.min(walk.from, out.length) - 1; i >= sure; i--) if (out[i]) before.push(i);
  const order = [...before.filter((_, k) => k % 2 === 1), ...before.filter((_, k) => k % 2 === 0)];
  let have = 0;
  for (let i = walk.from; i < out.length; i++) if (out[i]) have += 1;
  for (let i = walk.from; i < out.length && have < walk.least; i++) {
    if (out[i] || order.length === 0) continue;
    const from = order.shift();
    out[i] = out[from];
    out[from] = null;
    have += 1;
  }
  for (let i = walk.from; i < out.length; i++) {
    if (out[i] !== 'runner') continue;
    const from = before.find((k) => out[k] === 'walker');
    if (from === undefined) break;
    out[from] = 'runner';
    out[i] = 'walker';
  }
  return out;
}

/** The line of one of them: [{x, z, at}], `at` the metres of it so far. */
function lineOf(points) {
  let at = 0;
  return points.map(([x, z], i) => {
    if (i > 0) at += Math.hypot(x - points[i - 1][0], z - points[i - 1][1]);
    return { x, z, at };
  });
}

/** The metre of a line nearest to (x, z), looked for from metre `from` to `to`. */
function metreOn(line, x, z, from = -Infinity, to = Infinity) {
  let best = clamp(from, 0, line[line.length - 1].at);
  let bestD = Infinity;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1];
    const b = line[i];
    if (b.at < from || a.at > to) continue;
    const l = b.at - a.at;
    if (l < 1e-6) continue;
    const t = clamp(((x - a.x) * (b.x - a.x) + (z - a.z) * (b.z - a.z)) / (l * l), 0, 1);
    const at = clamp(a.at + t * l, Math.max(from, a.at), Math.min(to, b.at));
    const k = (at - a.at) / l;
    const d = Math.hypot(a.x + (b.x - a.x) * k - x, a.z + (b.z - a.z) * k - z);
    if (d < bestD) { bestD = d; best = at; }
  }
  return best;
}

function placeOn(line, at, out) {
  let i = 1;
  while (i < line.length - 1 && line[i].at < at) i++;
  const a = line[i - 1];
  const b = line[i];
  const k = clamp((at - a.at) / Math.max(1e-6, b.at - a.at), 0, 1);
  out.x = a.x + (b.x - a.x) * k;
  out.z = a.z + (b.z - a.z) * k;
  return out;
}

const turnOf = (from, to) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

/**
 * @param {object} rule    CONFIG.campaign.film.walk
 * @param {object} walk    the level's film.walk: {from, least, door, ground, way, stands}
 * @param {() => number} rand
 */
export function createWalk(rule, walk, rand) {
  const all = new Map();          // the body's record -> what is known of it as one who walks
  const spot = { x: 0, z: 0 };
  const others = [[null, rule.apart]];
  const near = [[null, rule.keep], [null, rule.mates], others[0]];
  const answer = { yaw: 0, pace: 0, there: false, time: 0 };
  let out = false;                // the door has begun to rise: they are on their way

  const onGround = (x, z, inset = INSET) => walk.ground.some((r) => x >= r[0] + inset && x <= r[2] - inset && z >= r[1] + inset && z <= r[3] - inset);

  /** One of them has been made, for the place `index` of the level's. */
  function add(body, index) {
    const k = index - walk.from;
    const side = () => (rand() * 2 - 1) * BESIDE;
    const points = walk.way.map(([x, z]) => [x + side(), z + side()]);
    points.push(walk.stands[k % walk.stands.length]);
    all.set(body, {
      id: body.id, line: lineOf(points), at: null, pace: lerp(rule.pace[0], rule.pace[1], rand()), beat: rand() * 6.28,
      round: null, asks: 0, rest: lerp(rule.rest.every[0], rule.rest.every[1], rand()), wait: 0, held: 0, close: 0, most: 0, tries: 0, vain: 0, state: 'waits', now: 0, home: false,
    });
  }

  const of = (body) => {
    const w = all.get(body);
    if (!w) return null;
    if (w.id !== body.id) { all.delete(body); return null; }      // the horde hands its records out again
    return w;
  };

  /** It stops where it is. */
  function stop(body) {
    const w = of(body);
    if (!w || w.state === 'stands') return;
    w.state = 'waits';
    w.now = 0;
  }

  /** It plays again: after `seconds`, in which it turns back to the sheet, and a moment it goes on from where it stands. */
  function again(body, seconds = 0) {
    const w = of(body);
    if (!w || w.home) return;
    stop(body);
    w.state = 'waits';
    w.at = null;
    w.held = 0;
    w.close = 0;
    w.wait = seconds + lerp(rule.again[0], rule.again[1], rand());
  }

  /**
   * Whether the way from (x, z) toward (hx, hz) is free for `reach` metres: nobody on it comes nearer than what is
   * kept of them (and `more`), and it does not leave the ground. ground: for so many metres of it.
   */
  function free(x, z, hx, hz, reach, ground, crowd, more = 0) {
    for (const [list, keep] of crowd) for (const o of list) if (bars(o, keep + more, x, z, hx, hz, reach)) return false;
    for (let s = Math.min(onGround(x, z) ? 0.4 : 0.8, ground); s <= ground + 1e-9; s += 0.4) if (!onGround(x + hx * s, z + hz * s)) return false;
    return true;
  }

  const bars = (o, keep, x, z, hx, hz, reach) => {
    const rx = o.x - x;
    const rz = o.z - z;
    const along = clamp(rx * hx + rz * hz, 0, reach);
    if (along <= 0) return false;
    const d = Math.hypot(rx - hx * along, rz - hz * along);
    return d < keep && d < Math.hypot(rx, rz) - 0.02;
  };

  /** Whether a survivor is before one who looks toward `h`, as near as it looks for a way round them. */
  const before = (x, z, h) => near.some((one) => one !== others[0]
    && one[0].some((o) => Math.hypot(o.x - x, o.z - z) < ROUND + one[1] && (o.x - x) * -Math.sin(h) + (o.z - z) * -Math.cos(h) > 0));

  /** Whether its line itself is free for SEES metres from metre `at` on: a corner of it may lie before whoever stands beyond. */
  function clear(line, x, z, at, crowd) {
    for (const [list, k] of crowd) {
      for (const o of list) {
        const d = Math.hypot(o.x - x, o.z - z);
        if (d > SEES + k + 2) continue;
        for (let m = at + 0.25; m <= Math.min(at + SEES, line[line.length - 1].at); m += 0.25) {
          placeOn(line, m, spot);
          const there = Math.hypot(o.x - spot.x, o.z - spot.z);
          if (there < k && there < d - 0.02) return false;
        }
      }
    }
    return true;
  }

  /**
   * The way round whoever bars the line: places CELL metres apart from (x, z) to where the line is free again
   * beyond them, the shortest on the ground that keeps from everybody what is kept of them; null where there is
   * none. (A step to the side that only looks a few metres ahead is caught between somebody and the edge.)
   */
  function round(line, x, z, at, crowd) {
    const all = [];
    for (const [list, k] of crowd) {
      for (const o of list) {
        const d = Math.hypot(o.x - x, o.z - z);
        if (d < ROUND + k) all.push({ x: o.x, z: o.z, keep: k + 0.15, d });
      }
    }
    // (Who stands nearer already is not come nearer to, and it goes away from them as it goes round.)
    const open = (px, pz) => onGround(px, pz) && all.every((o) => Math.hypot(o.x - px, o.z - pz) >= Math.min(o.keep, o.d + 0.35 * Math.hypot(px - x, pz - z)));
    // Where the line is free again: beyond the first who bars it.
    let goal = null;
    let barred = false;
    for (let m = at; m <= Math.min(at + ROUND, line[line.length - 1].at) && !goal; m += 0.25) {
      placeOn(line, m, spot);
      if (!open(spot.x, spot.z)) barred = true; else if (barred) goal = { x: spot.x, z: spot.z };
    }
    if (!goal && !barred) {        // the line is free, and somebody stands between it and the line
      placeOn(line, Math.min(at + LOOKS[0], line[line.length - 1].at), spot);
      goal = { x: spot.x, z: spot.z };
    }
    if (!goal) return null;
    const least = new Map([[500500, 0]]);              // the shortest way found so far to each place
    const ask = [{ i: 0, k: 0, x, z, cost: 0, all: Math.hypot(goal.x - x, goal.z - z), from: null }];
    while (ask.length > 0) {
      let b = 0;
      for (let j = 1; j < ask.length; j++) if (ask[j].all < ask[b].all) b = j;
      const c = ask[b];
      ask[b] = ask[ask.length - 1];
      ask.pop();
      if (c.cost > least.get((c.i + 500) * 1000 + c.k + 500)) continue;
      if (Math.hypot(c.x - goal.x, c.z - goal.z) < CELL) {
        const way = [goal];
        for (let q = c; q.from; q = q.from) way.push({ x: q.x, z: q.z });
        return way.reverse();
      }
      for (let di = -1; di <= 1; di++) {
        for (let dk = -1; dk <= 1; dk++) {
          const nx = c.x + di * CELL;
          const nz = c.z + dk * CELL;
          const cost = c.cost + CELL * Math.hypot(di, dk);
          const key = (c.i + di + 500) * 1000 + c.k + dk + 500;
          if (cost >= (least.get(key) ?? Infinity) || Math.hypot(nx - x, nz - z) > ROUND || !open(nx, nz)) continue;
          least.set(key, cost);
          ask.push({ i: c.i + di, k: c.k + dk, x: nx, z: nz, cost, all: cost + Math.hypot(goal.x - nx, goal.z - nz), from: c });
        }
      }
    }
    return null;
  }

  /**
   * The direction to the farthest place of its way round that it can go to straight; null: to none. It never turns
   * back to a place before the one it was going to: then it looks for another way from where it stands.
   */
  function along(w, x, z, crowd) {
    const r = w.round;
    for (let i = r ? r.way.length - 1 : -1; i >= 0 && i >= r.on; i--) {
      const d = Math.hypot(r.way[i].x - x, r.way[i].z - z);
      if (d < 0.25 || d > SEES) continue;
      const h = Math.atan2(-(r.way[i].x - x), -(r.way[i].z - z));
      if (!free(x, z, -Math.sin(h), -Math.cos(h), d, Math.min(1.6, d), crowd, i === r.on ? 0 : 0.08)) continue;
      r.on = i;
      return h;
    }
    return null;
  }

  /**
   * One step of one that watches while the film plays. people: the player, and whoever else wakes one who comes too
   * near; dead: the others of the horde who do not walk; mates: the companions, standing or lying, whom none of the
   * dead hears while it plays; all [{x, z}].
   * Answers {yaw, pace} for its body, or null where it stays as it is. `there`: it has come to its place just now, or
   * stays where it is for good; it turns to the sheet in `time`.
   */
  function step(body, dt, people, dead, mates = []) {
    const w = of(body);
    if (!w || w.state === 'stands') return null;
    const { x, z } = body.pos;
    const line = w.line;
    const end = line[line.length - 1];
    answer.there = false;
    answer.pace = 0;
    answer.yaw = body.yaw;
    if (!out) return null;
    if (w.at === null) {
      if (!onGround(x, z, 0)) return settle(w);      // it has hunted somebody off the way
      w.at = w.most = metreOn(line, x, z);           // (or back along it: it gets on from here)
      w.tries = w.vain = 0;
    } else w.at = metreOn(line, x, z, w.at - 0.5, w.at + 3);
    if (Math.hypot(end.x - x, end.z - z) <= THERE || w.at >= end.at - 0.05) { w.home = true; return settle(w); }
    if (w.wait > 0) { w.wait -= dt; return pause(w); }
    w.rest -= dt;
    if (w.rest <= 0) {             // it stands still for a moment, as one does who looks
      w.rest = lerp(rule.rest.every[0], rule.rest.every[1], rand());
      w.wait = lerp(rule.rest.time[0], rule.rest.time[1], rand());
      return pause(w);
    }

    let to = 0;
    let left = 0;
    for (const look of LOOKS) {
      placeOn(line, Math.min(end.at, w.at + look), spot);
      left = Math.hypot(spot.x - x, spot.z - z);
      to = Math.atan2(-(spot.x - x), -(spot.z - z));
      if (free(x, z, -Math.sin(to), -Math.cos(to), 0, Math.min(1.6, left), NOBODY)) break;
    }
    w.beat += dt;
    let pace = w.pace * (1 + rule.sway * Math.sin(w.beat * 0.9) * Math.sin(w.beat * 0.37 + 1));

    // The file: who walks before it, by the metres of the way.
    let follows = false;
    for (const [other, o] of all) {
      if (o === w || o.state === 'stands' || o.at === null || !other.alive || !other.dormant || o.id !== other.id) continue;
      const rx = other.pos.x - x;
      const rz = other.pos.z - z;
      const d = Math.hypot(rx, rz);
      if (o.at <= w.at || d > FILE.ahead) continue;
      follows = true;
      if (d < FILE.near || o.state === 'waits') pace = d < FILE.near ? 0 : Math.min(pace, 0.6 * w.pace); else pace = Math.min(pace, o.now * 0.95);
    }
    if (follows && pace <= 0) return pause(w);

    near[0][0] = people;
    near[1][0] = mates;
    others[0][0] = dead;
    others[0][1] = w.at < w.close ? rule.close : rule.apart;
    const ground = Math.min(1.6, left);
    let yaw = clear(line, x, z, w.at, near) && free(x, z, -Math.sin(to), -Math.cos(to), left, ground, near) ? to : null;
    if (yaw !== null) w.round = null;
    else {
      // One way round is kept to as long as it is one: two that are equally long would be changed for each other for ever.
      yaw = along(w, x, z, near);
      w.asks -= dt;
      if (yaw === null && w.asks <= 0) {
        w.asks = ASKS;
        const way = round(line, x, z, w.at, near);
        w.round = way ? { way, on: 0 } : null;
        yaw = along(w, x, z, near);
      }
      if (yaw === null && !w.round && free(x, z, -Math.sin(to), -Math.cos(to), SHORT, ground, near)) yaw = to;
    }
    // For a survivor before it, it waits as long as they stand there. The dead stay where they are: then it stays too,
    // whether they bar its next step or the way farther on, and also where it goes to and fro between them, whoever stands beyond.
    const living = before(x, z, to);
    if (w.at > w.most + 0.3) { w.most = w.at; w.tries = w.vain = 0; }
    if (!living || yaw !== null) w.vain += dt;
    if (w.vain > VAIN) return settle(w);
    if (yaw === null) {
      w.held = living && free(x, z, -Math.sin(to), -Math.cos(to), SHORT, 0, others) ? 0 : w.held + dt;
      if (w.held > rule.gives) return settle(w);
      if (w.held > SQUEEZES && w.at >= w.close) { w.close = w.at + ROUND; w.asks = 0; }
      return pause(w);
    }
    w.held = 0;
    const off = Math.abs(turnOf(body.yaw, yaw));
    w.tries += dt;
    if (w.tries > TRIES) {
      w.tries = 0;
      w.round = null;
      w.wait = lerp(rule.again[0], rule.again[1], rand());
      return pause(w);
    }
    // It goes the way its body looks: while that is not free it turns on the spot.
    if (off > 0.25 && !free(x, z, -Math.sin(body.yaw), -Math.cos(body.yaw), SHORT, 0.8, near)) pace = Math.min(pace, 0.03);
    else if (off > TURNS) pace *= 0.35;
    w.state = 'walks';
    w.now = pace;
    answer.yaw = yaw;
    answer.pace = pace;
    return answer;
  }

  function pause(w) {
    w.state = 'waits';
    w.now = 0;
    answer.pace = 0;
    return answer;
  }

  function settle(w) {
    w.state = 'stands';
    w.now = 0;
    answer.there = true;
    answer.pace = 0;
    answer.time = 0.6 + 0.8 * rand();
    return answer;
  }

  return {
    add, step, stop, again,
    /** The door rises: from now on they walk. */
    begin() { out = true; },
    get begun() { return out; },
    /** 'walks', 'waits' or 'stands'; null: it is none of them. */
    stateOf(body) { const w = of(body); return w ? w.state : null; },
    forget(body) { all.delete(body); },
    clear() { all.clear(); out = false; },
    get size() { return all.size; },
  };
}
