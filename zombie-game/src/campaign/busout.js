// How the chapter ends at the Route 13 bus: the door folds shut before the player's eyes, and then
// the yard is seen from outside, where the bus turns out of its place and leaves by the way to the
// ring road with its lamps on (design 3.6; owner's decision L-6).
//
// It is looked at and nothing else. The run is over and stored before the first picture of it
// (src/campaign/index.js, end()), so nothing that happens here, and no page closed in the middle,
// changes what the player has won: main.js shows it in the place of the end screen's view, with
// the screen itself to follow, and any press after `skip` seconds goes on to that. A page that
// draws no frames (the measuring tools) is not kept waiting for it, and neither is a player whose
// system asks for less motion: they see one still picture, the bus on its way out.
//
// Two things are pure and have their tests in Node: the way the bus drives (createWay: a bus turns
// about its rear axle, its nose swings wide, its tail a little the other way) and how far along it
// is after so many seconds (metresAt). The way clears every wall, wreck and barrier of the yard:
// test/campaign-busout.test.js drives it past every solid of the level.
import { CONFIG } from '../config.js';

const REAR = -3.45;            // the rear axle, metres along the bus from its middle (routebus.js)
const HALF = { x: 5.75, z: 1.275 };
const STEP = 0.05;             // metres between two places of the way
const RAMP = 2.2;              // metres in which the wheels are turned, and turned back

const smooth = (t) => { const k = Math.min(1, Math.max(0, t)); return k * k * (3 - 2 * k); };

/**
 * The way out: from where the bus stands, `lead` metres straight on, a quarter turn to the left with
 * the rear axle on a bend of `radius` metres, then straight.
 * @param {{x: number, z: number, ry: number}} from  the middle of the bus and the way it looks
 * @param {{lead: number, radius: number, metres: number}} W
 * @returns {{length: number, at: (s: number, out?: object) => {x, z, ry, bend}}}  bend: 0 to 1, how far the wheels are turned
 */
export function createWay(from, W) {
  const list = [];
  let x = from.x + REAR * Math.cos(from.ry);
  let z = from.z - REAR * Math.sin(from.ry);
  let ry = from.ry;
  const turn = Math.PI / 2;
  const bendLength = turn * W.radius + RAMP;       // the ramps at its ends turn half as much as the bend does
  for (let s = 0; s <= W.metres + STEP; s += STEP) {
    const into = s - W.lead;
    const bend = into <= 0 || into >= bendLength ? 0 : Math.min(1, into / RAMP, (bendLength - into) / RAMP);
    list.push([x - REAR * Math.cos(ry), z + REAR * Math.sin(ry), ry, bend]);
    ry = Math.min(from.ry + turn, ry + (bend / W.radius) * STEP);
    x += Math.cos(ry) * STEP;
    z -= Math.sin(ry) * STEP;
  }
  return {
    length: W.metres,
    at(s, out = {}) {
      const k = Math.min(list.length - 1.001, Math.max(0, s / STEP));
      const i = Math.floor(k);
      const f = k - i;
      const a = list[i];
      const b = list[i + 1];
      out.x = a[0] + (b[0] - a[0]) * f;
      out.z = a[1] + (b[1] - a[1]) * f;
      out.ry = a[2] + (b[2] - a[2]) * f;
      out.bend = a[3] + (b[3] - a[3]) * f;
      return out;
    },
  };
}

/** Metres driven `t` seconds after the wheels begin to turn: it gathers `slow` m/s and keeps to that through the bend, then goes on faster. */
export function metresAt(t, W) {
  if (!(t > 0)) return 0;
  const up = W.slow / W.pull;                      // seconds to the speed of the bend
  const bent = W.lead + (Math.PI / 2) * W.radius + RAMP / 2;
  if (t <= up) return 0.5 * W.pull * t * t;
  const first = 0.5 * W.pull * up * up;
  const out = up + (bent - first) / W.slow;        // the second at which the nose looks out of the yard
  if (t <= out) return first + W.slow * (t - up);
  return bent + W.slow * (t - out) + 0.5 * W.pull * (t - out) * (t - out);
}

/** Is the ground at (x, z) under the bus as it stands at `p`, with `room` metres round it? */
export function under(p, x, z, room = 0) {
  const c = Math.cos(p.ry);
  const s = Math.sin(p.ry);
  const dx = x - p.x;
  const dz = z - p.z;
  return Math.abs(dx * c - dz * s) < HALF.x + room && Math.abs(dx * s + dz * c) < HALF.z + room;
}

/** Does the system of whoever looks ask for less motion? */
function calmWanted() {
  try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; }
}

/**
 * The scene. The part `bus` begins it as the run ends (src/campaign/bus.js, end()); the frame hands it
 * to main.js (src/campaign/index.js, scene()), which steps it in the place of the end screen's view.
 *
 *   0 to `inside`   from where the player got in: the door folds shut before their eyes
 *   then            from a place in the yard: the bus rolls, turns out and leaves; the view follows it
 *                   and comes closer the farther it is
 *
 * The infected of the yard go for the bus as they went for the player: the player's body goes with its
 * tail. Whoever stands before its nose goes down under it, whoever is beside it is pushed aside. A
 * companion who was left keeps their place on the ground, clear of the wheels, and the infected
 * have eyes for the bus alone.
 *
 * @param {object} ctx
 * @param {object} host  the frame of the run
 * @returns {{begin, step, skip, settle, drop, on: boolean, t: number, still: boolean}}
 *   begin()            the run has ended: the scene is on
 *   step(dt, camera)   one step of it: the bus, the infected before it, the camera. False when it is over
 *   skip()             a press: it is over at the next step, unless it has only just begun (`skip` seconds). True when it is
 *   settle()           what the end screen looks at, however the scene ended or if none was shown:
 *                      the bus out on the ring road, going away
 *   drop()             the run is left: the bus's collider stands again
 *   forget()           the chapter goes for good, and its bus with it
 */
export function createBusOut(ctx, host) {
  const N = CONFIG.campaign.bus;
  const W = N.leave;
  const player = ctx.player;
  let way = null;
  let wayOf = null;              // the bus the way was made for: a chapter that is loaded has one
  let bus = null;
  let event = null;              // the level's record of it: its seat, and the eye that sees it off
  let body = null;               // the bus's collider, which stands where the bus stood
  let t = 0;
  let over = false;
  let still = false;
  let looked = 0;                // where the player looked as the door began to fold
  const at = { x: 0, z: 0, ry: 0, bend: 0 };
  const some = { x: 0, z: 0, ry: 0, bend: 0 };
  const blow = { source: 'bus', dir: { x: 0, y: 0, z: 0 } };

  /** Metres along the bus and aside of it, as a place in the yard. */
  const placeX = (lx, lz) => at.x + lx * Math.cos(at.ry) + lz * Math.sin(at.ry);
  const placeZ = (lx, lz) => at.z - lx * Math.sin(at.ry) + lz * Math.cos(at.ry);

  function begin() {
    const chapter = host.chapter;
    bus = chapter ? chapter.world.bus : null;
    if (!bus) return;
    event = chapter.level.events.find((e) => e.kind === 'bus');
    if (wayOf !== bus) { way = createWay(bus.state, W); wayOf = bus; }
    t = 0;
    over = false;
    still = calmWanted();
    // Eyes that rest far aside of the door are there at once: a scene does not whirl anybody round.
    const door = (event.seat.yaw * Math.PI) / 180;
    looked = Math.cos(player.yaw - door) > 0.4 ? player.yaw : door;
    bus.setWarning(false);
    way.at(0, at);
    body = chapter.level.colliders.find((c) => c.tag === 'bus' && c.active && under(at, (c.minX + c.maxX) / 2, (c.minZ + c.maxZ) / 2)) || null;
    if (body) body.active = false;
    for (let i = 1; i < host.squad.length; i++) if (!host.squad[i].aboard) clearOf(host.squad[i].pos);
  }

  /** Does the bus pass over this place on its way out? */
  function passes(x, z) {
    for (let s = 0; s <= W.metres; s += 0.5) if (under(way.at(s, some), x, z, W.room)) return true;
    return false;
  }
  function free(x, z) {
    for (const c of host.chapter.level.colliders) if (c.solid && c.active !== false && x > c.minX - 0.5 && x < c.maxX + 0.5 && z > c.minZ - 0.5 && z < c.maxZ + 0.5) return false;
    return true;
  }

  /** Whoever lies where the bus will drive lies beside it from the first picture on: the view has just been cut to. */
  function clearOf(pos) {
    if (!passes(pos.x, pos.z)) return;
    for (let r = 0.5; r <= 8; r += 0.5) {
      for (let k = 0; k < 16; k++) {
        const x = pos.x + Math.sin(k * Math.PI / 8) * r;
        const z = pos.z + Math.cos(k * Math.PI / 8) * r;
        if (!passes(x, z) && free(x, z)) { pos.x = x; pos.z = z; return; }
      }
    }
  }

  /** The bus `s` metres along its way, leaning out of the bend, and the player's body at its tail. */
  function drive(s) {
    way.at(s, at);
    bus.place(at.x, at.z, at.ry, W.lean * at.bend);
    player.pos.x = placeX(-HALF.x - 0.7, 0);
    player.pos.z = placeZ(-HALF.x - 0.7, 0);
    player.vel.set(0, 0, 0);
  }

  /** The infected round the bus: down under its nose, or aside. */
  function shove(moving) {
    const list = ctx.zombies.list;
    const c = Math.cos(at.ry);
    const s = Math.sin(at.ry);
    for (let i = list.length - 1; i >= 0; i--) {
      const z = list[i];
      if (!z || !z.alive) continue;
      const room = z.radius || 0.35;
      if (!under(at, z.pos.x, z.pos.z, room)) continue;
      const dx = z.pos.x - at.x;
      const dz = z.pos.z - at.z;
      const lx = dx * c - dz * s;
      const lz = dx * s + dz * c;
      if (moving && lx > HALF.x - 1.2) {
        blow.dir.x = c; blow.dir.z = -s;
        ctx.zombies.damage(z, z.health + 1, blow);
        z.flash = 0;
        continue;
      }
      const aside = (lz < 0 ? -1 : 1) * (HALF.z + room);
      z.pos.x = placeX(lx, aside);
      z.pos.z = placeZ(lx, aside);
    }
  }

  function step(dt, camera) {
    if (!bus || over) return false;
    t += dt;
    // (From the first step on: the run's own parts have had their word at its end.)
    for (let i = 1; i < host.squad.length; i++) host.squad[i].alive = false;
    const driven = still ? W.stillAt - W.rolls : t - W.rolls;
    bus.setDoor(still ? 0 : Math.min(bus.state.door, Math.max(0, 1 - t / N.slide)));
    if (still) bus.setShake(0);
    drive(metresAt(driven, W));
    shove(!still && driven > 0.4);
    host.chapter.fields.update(dt, host.squad);
    view(camera);
    const sound = host.part('sound');
    if (sound && sound.during) sound.during();       // (heard from where it is looked at)
    if (t >= (still ? W.still : W.time)) over = true;
    return true;
  }

  function view(camera) {
    let fov = CONFIG.player.fov;
    if (!still && t < W.inside) {
      // From inside, the eyes turned to the door, going with the bus.
      const V = event.seat;
      const k = smooth(t / (W.inside * 0.6));
      let turn = (V.yaw * Math.PI) / 180 - looked;
      turn = Math.atan2(Math.sin(turn), Math.cos(turn));
      const yaw = looked + turn * k;
      const x = V.x + at.x - bus.home.x;
      const z = V.z + at.z - bus.home.z;
      const y = V.y + CONFIG.player.eyeHeight;
      camera.position.set(x, y, z);
      camera.lookAt(x - Math.sin(yaw), y, z - Math.cos(yaw));
    } else {
      // From the yard. The view leads the nose at first and rests on the tail lamps at the end.
      const k = still ? 1 : smooth((t - W.inside) / (W.time - W.inside - 0.4));
      const along = W.look[0] + (W.look[1] - W.look[0]) * k;
      camera.position.set(event.eye[0], event.eye[1], event.eye[2]);
      camera.lookAt(placeX(along, 0), W.look[2], placeZ(along, 0));
      const wide = W.fov[0] + (W.fov[1] - W.fov[0]) * k;
      // On a page taller than wide the same angle is taken across, as far as the picture bears it.
      const narrow = Math.max(1, W.across / (camera.aspect || 1));
      fov = Math.min(W.most, (Math.atan(Math.tan((wide * Math.PI) / 360) * narrow) * 360) / Math.PI);
    }
    if (camera.fov !== fov) { camera.fov = fov; camera.updateProjectionMatrix(); }
  }

  function settle() {
    if (!bus) return;
    way.at(W.metres, at);
    bus.setDoor(0);
    bus.place(at.x, at.z, at.ry);
    if (still || calmWanted()) bus.setShake(0); else bus.roll(W.away, W.far);
    over = true;
  }

  return {
    begin, step, settle,
    skip() { if (bus && !over && t >= W.skip) over = true; return over; },
    drop() { if (body) body.active = true; body = null; bus = null; over = false; },
    forget() { way = null; wayOf = null; event = null; },
    get on() { return !!bus && !over; },
    get t() { return t; },
    get still() { return still; },
    get way() { return way; },
  };
}
