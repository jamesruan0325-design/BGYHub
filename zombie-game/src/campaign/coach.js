// A part of a campaign run (src/campaign/index.js): the coach lines (owner's decision B-21). Five
// sentences tell a first run what the play screen cannot show by itself, each at its first
// occasion and once for a save:
//
//   box          a medicine box was taken              "You carry one medicine box. Hold F to use it"
//   cap          health has stood at the cap for 3 s   "Health comes back only to 25. The rest takes medicine"
//   sleeper      a sleeping infected is in view        "The one under the lamp is asleep. Go round it, ..."
//   box-at-gate  the gate's control box is in view,    "The control box is right of the gate. Once started,
//                the gate not started                   hold for 60 s"
//   speaker      the loudspeaker played a notice       "The loudspeaker is calling them. Shoot it out"
//
// The words are in src/lang/campaign.js ('campaign.coach.…'); src/hud.js shows the line this part
// names in the place of the wave game's first-run hint.
//
// The rule (CONFIG.campaign.coach has the numbers):
//   - A line whose occasion has come waits for its turn. One line is up at a time, for `show`
//     seconds, and the next comes no sooner than `gap` seconds after it.
//   - A line does not come up while the player is down or an infected that is awake stands within
//     `fight` metres: nobody reads in a fight at arm's length.
//   - A line that is no longer true where the player stands is not said (the box has been used, the
//     sleeper is awake, the gate runs, the loudspeaker is out): it waits on.
//   - A line that has waited `drop` seconds since its occasion was last there is dropped, untold: it
//     will have its occasion again.
//   - A line that came up is taught: the save's `taught` list keeps its id (src/campaign/save.js),
//     and no later run on that save says it again. Where storage will not keep the list, the page
//     remembers instead, so that a private window is not told the same thing at every retry.
//
// What leaves this part (src/events.js): 'campaign:coach' when a line comes up; snapshot(), which
// campaign.snapshot() carries as `coach`.
import { CONFIG } from '../config.js';
import { markTaught, wasTaught } from './save.js';
import { createBodySight } from './sight.js';

/** The lines, in the order they are tried when several wait. */
export const COACH_LINES = ['box', 'cap', 'sleeper', 'box-at-gate', 'speaker'];

// ---- the rule of each occasion: plain functions, for the part below and for its tests ----------

/**
 * Is the place (x, z) in view of `eye` {x, z, yaw}: no farther than `within` metres, no more than
 * `half` radians to either side of where the eye looks, and seen (sees(ax, az, bx, bz) of
 * src/campaign/sight.js: no wall between; left out, nothing is in the way)?
 */
export function inView(eye, x, z, within, half, sees) {
  const dx = x - eye.x;
  const dz = z - eye.z;
  const d = Math.hypot(dx, dz);
  if (d > within) return false;
  if (d > 1e-6) {
    // The player looks along (-sin yaw, -cos yaw) (src/player.js).
    const off = Math.atan2(-dx, -dz) - eye.yaw;
    if (Math.abs(Math.atan2(Math.sin(off), Math.cos(off))) > half) return false;
  }
  return !sees || sees(x, z, eye.x, eye.z);
}

/** `box`: the thing that was taken ('campaign:take') is a medicine box. */
export const boxTaken = (taken) => !!taken && taken.kind === 'box';

/**
 * `cap`: how long health has stood at the cap. `held` is the count so far; the new count is
 * returned, 0 whenever health is not at the cap (it is coming back, was struck, was healed past
 * it) or the player is down. The occasion is there once the count reaches CONFIG.campaign.coach.cap.
 * @param {{health: number, regenCap: number, maxHealth: number, down: boolean, alive: boolean}} s
 */
export function capSeconds(held, dt, s) {
  const there = s.alive !== false && !s.down && s.regenCap < s.maxHealth && Math.abs(s.health - s.regenCap) < 0.01;
  return there ? held + dt : 0;
}

/** `sleeper`: one of `zombies` ({alive, dormant, pos: {x, z}}) sleeps in view within `within` metres. */
export function sleeperInView(eye, zombies, within, half, sees) {
  for (let i = 0; i < zombies.length; i++) {
    const z = zombies[i];
    if (z.alive && z.dormant && inView(eye, z.pos.x, z.pos.z, within, half, sees)) return true;
  }
  return false;
}

/** `box-at-gate`: the control box at `at` [x, z] is in view within `within` metres and nobody has started the gate. */
export function gateBoxInView(eye, gateState, at, within, half, sees) {
  return gateState === 'idle' && inView(eye, at[0], at[1], within, half, sees);
}

/** `speaker`: a notice was played ('campaign:notice') by a loudspeaker that can still be shot out. */
export const noticeHeard = (notice, speakerAlive) => !!notice && speakerAlive === true;

/** Is a fight on at arm's length: an infected that is awake within `within` metres of (x, z)? */
export function fightNear(x, z, zombies, within) {
  for (let i = 0; i < zombies.length; i++) {
    const zb = zombies[i];
    if (zb.alive && !zb.dormant && Math.hypot(zb.pos.x - x, zb.pos.z - z) <= within) return true;
  }
  return false;
}

/**
 * The turn-taking of the lines, without a game around it: which line waits, which is up, which
 * was dropped. `C` is CONFIG.campaign.coach ({show, gap, drop}); `taught(id)` says whether a line
 * was told before, `teach(id)` is called when one comes up.
 *   step(dt, there, free, still)   one step. there[id]: the line's occasion is there now;
 *                                  free: a line may come up now (no fight, not down);
 *                                  still(id): the line is still true to say. Returns the id of a
 *                                  line that came up in this step, or null.
 */
export function createCoachTurns(C, taught, teach) {
  const waiting = new Map();      // id -> seconds since its occasion was last there
  const told = new Set();         // came up in this run
  const dropped = [];             // ids, in the order they were dropped
  let up = null;                  // the line that is up
  let left = 0;                   // seconds it stays
  let rest = 0;                   // seconds until the next may come

  function reset() {
    waiting.clear();
    told.clear();
    dropped.length = 0;
    up = null;
    left = 0;
    rest = 0;
  }

  /** A line that still has something to tell in this run. */
  const open = (id) => !told.has(id) && !taught(id);

  function step(dt, there, free, still) {
    if (up) {
      left -= dt;
      if (left <= 0) { up = null; left = 0; rest = C.gap; }
    } else if (rest > 0) {
      rest -= dt;
    }
    for (const id of COACH_LINES) {
      if (!open(id)) { waiting.delete(id); continue; }
      if (there[id]) waiting.set(id, 0);
      else if (waiting.has(id)) {
        const since = waiting.get(id) + dt;
        if (since > C.drop) { waiting.delete(id); dropped.push(id); } else waiting.set(id, since);
      }
    }
    if (up || rest > 0 || !free) return null;
    for (const id of COACH_LINES) {
      if (!waiting.has(id) || !still(id)) continue;
      waiting.delete(id);
      told.add(id);
      up = id;
      left = C.show;
      teach(id);
      return id;
    }
    return null;
  }

  return {
    reset, step, open,
    get up() { return up; },
    get left() { return left; },
    get waiting() { return [...waiting.keys()]; },
    get told() { return [...told]; },
    get dropped() { return dropped.slice(); },
  };
}

/**
 * @param {object} ctx   the shared context (events, player, zombies, camera)
 * @param {object} host  the frame of the run (src/campaign/index.js)
 * @returns the part {name: 'coach', build, enter, step, snapshot}
 */
export function createCoach(ctx, host) {
  const C = CONFIG.campaign.coach;
  const events = ctx.events;
  const player = ctx.player;
  const unsaved = new Set();      // lines that came up while storage would not keep the list
  const known = new Set();        // lines the save had as taught when the run was entered, and those told since
  const sights = {};              // chapter id -> the sight test over its level
  let sees = null;
  let gate = null;                // the level's gate event: {at, seconds}
  let held = 0;                   // seconds health has stood at the cap
  let took = false;               // a medicine box was taken since the last step
  let noticed = false;            // a notice was played since the last step
  const eye = { x: 0, z: 0, yaw: 0 };
  const there = {};

  const turns = createCoachTurns(C, (id) => known.has(id), (id) => {
    known.add(id);
    markTaught(id);
    if (!wasTaught(id)) unsaved.add(id);
    events.emit('campaign:coach', { id, args: argsOf(id) });
  });

  /** What a line's sentence is filled with: the cap, the seconds of the hold. */
  function argsOf(id) {
    if (id === 'cap') return { n: player.regenCap };
    if (id === 'box-at-gate') return { n: gate ? gate.seconds : 0 };
    return {};
  }

  /** Half of what the view takes in from side to side, less a margin: what is at its very edge is not yet seen. */
  function halfView() {
    const cam = ctx.camera;
    const fov = ((cam && cam.fov) || ctx.config.player.fov) * Math.PI / 360;
    const aspect = (cam && cam.aspect) || 16 / 9;
    return Math.atan(Math.tan(fov) * aspect) * C.viewShare;
  }

  function build(chapter) {
    sights[chapter.id] = createBodySight(chapter.level, CONFIG.campaign.road.body);
  }

  function enter(chapter) {
    sees = sights[chapter.id] || null;
    gate = chapter.level.events.find((e) => e.kind === 'gate') || null;
    known.clear();
    for (const id of COACH_LINES) if (wasTaught(id) || unsaved.has(id)) known.add(id);
    turns.reset();
    held = 0;
    took = false;
    noticed = false;
  }

  events.on('campaign:take', (e) => { if (host.playing && boxTaken(e)) took = true; });
  events.on('campaign:notice', () => { if (host.playing) noticed = true; });

  const survivor = () => host.part('survivor');
  const gatePart = () => host.part('gate');
  const speakerAlive = () => {
    const g = gatePart();
    const snap = g && g.snapshot ? g.snapshot() : null;
    return !!(snap && snap.speaker && snap.speaker.alive);
  };
  const gateState = () => {
    const g = gatePart();
    const snap = g && g.snapshot ? g.snapshot() : null;
    return snap ? snap.state : null;
  };

  /** Is the line still true to say where the player stands now? */
  function still(id) {
    const s = survivor();
    if (id === 'box') return !!s && s.boxes > 0;
    if (id === 'cap') return held > 0;
    if (id === 'sleeper') return there.sleeper === true;
    if (id === 'box-at-gate') return gateState() === 'idle';
    if (id === 'speaker') return speakerAlive();
    return false;
  }

  function step(dt) {
    const s = survivor();
    const down = !!(s && s.down);
    const zombies = ctx.zombies ? ctx.zombies.list : [];
    eye.x = player.pos.x;
    eye.z = player.pos.z;
    eye.yaw = player.yaw;
    held = capSeconds(held, dt, { health: player.health, regenCap: player.regenCap, maxHealth: player.maxHealth, down, alive: player.alive });
    // Only what a line that is still open needs is looked for: a save that was taught everything costs nothing.
    there.box = took;
    there.cap = turns.open('cap') && held >= C.cap;
    there.sleeper = turns.open('sleeper') && sleeperInView(eye, zombies, C.sleeper, halfView(), sees);
    there['box-at-gate'] = turns.open('box-at-gate') && !!gate && gateBoxInView(eye, gateState(), gate.at, C.gateBox, halfView(), sees);
    there.speaker = noticeHeard(noticed, speakerAlive());
    took = false;
    noticed = false;
    const free = player.alive && !down && !fightNear(eye.x, eye.z, zombies, C.fight);
    turns.step(dt, there, free, still);
  }

  function snapshot() {
    const up = turns.up;
    return {
      line: up, args: up ? argsOf(up) : null, left: turns.left,
      waiting: turns.waiting, told: turns.told, dropped: turns.dropped,
      taught: COACH_LINES.filter((id) => known.has(id)),
    };
  }

  return { name: 'coach', build, enter, step, snapshot };
}
