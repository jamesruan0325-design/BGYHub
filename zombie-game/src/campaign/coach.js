// A part of a campaign run (src/campaign/index.js): the coach lines (owner's decision B-21). Seven
// sentences tell a first run what the play screen cannot show by itself, and three more a run
// with companions (owner's decision I-5), each at its first occasion and once for a save:
//
//   take      a thing to take lies within 6 m, and       "Anything that glows: walk into it to take it"
//             nothing has been taken yet
//   box       a medicine box was taken                  "One medicine box at a time. Hold F to heal. If you go down, it gets you up"
//   cap       health has stood at the cap for 3 s       "Health comes back only to 25. The rest takes medicine"
//   sleeper   a sleeping infected stands near, in the   "The ones standing still under a lamp are asleep. ..."
//             middle of the view, and nothing is awake
//   saved     a checkpoint beyond the start was stored  "If you fall you start again here: at least 60 health, magazines full"
//   gate      the gate's control box is in view,        "Once started it cannot be stopped: hold for 60 s"
//             the gate not started
//   speaker   the loudspeaker played a notice           "The loudspeaker calls them. Shoot it and you hold out 15 s less"
//
// With companions (a run of one has none of these occasions, and is told the seven as before):
//
//   lift      a companion lies on the ground within      "A companion is down. Stand still beside them, or hold E"
//             `lift` metres of path, the player on
//             their feet
//   down      the player is on the ground and a          "You are down. The pistol still fires. A companion will come"
//             companion stands who can come
//   rejoin    a companion has died and a checkpoint      "Shitou is out for now. They rejoin at the next checkpoint"
//             lies ahead
//
// Of the journey's own infected (they come to a squad only), one line each:
//
//   mole      the Mole's heap travels in view within     "The Mole grabs legs from below. When the ground cracks, run"
//             `mole` metres, or the ground has cracked
//             under somebody
//   gong      the Gong-Beater walks its round in view     "If the Gong-Beater's light finds you, the street wakes. ..."
//             within `gong` metres, or its light has
//             found the player
//   lamps     the Lamp-Snuffer is at a lamp near the      "The Lamp-Snuffer puts lamps out. Shoot it, or reset the
//             player, or has put one out there            fuse box to relight them"
//
// At the end of a chapter with the yard (src/campaign/bus.js) there are two more:
//
//   bus       the bus nobody has started stands in      "The engine takes 88 s to start. Stay near the
//             view within `bus` metres                  bus"
//   board     its door is open and a companion lies     "When you board, the bus leaves. Whoever is still
//             on the ground                             down stays behind"
//
// In a chapter that plays before a sheet (src/campaign/film.js) there are five more, for a run of one as well:
//
//   film      the film has come back after its first     "While it plays, they watch. When it stops, they
//             dark, and plays                            come"
//   backs     one who watches stands in the middle of   "Don't touch, don't shoot. One shot turns three"
//             the view within `backs` metres
//   tell      the glow browns, the second time and on    "When the glow turns brown, it's about to stop"
//   gen       the generator has died                    "No power, no film. Fuel it and it plays on"
//   reel      the new reel is carried while the old     "The moment you start, the film stops"
//             one is in its last minute
//
// and `sleeper` has no occasion there: what stands watches, it is not asleep, and no lamp has anything to do with it.
//
// And `box` reads otherwise with companions (src/hud.js chooses the words by the run: the line's id and its
// fact are the same): a box can be given, and it is not what gets the player up.
//
// ('gate' was 'box-at-gate' in the preview: a save that holds the old id as taught has the new one.)
// The words are in src/lang/campaign.js ('campaign.coach.…'); src/hud.js shows the line this part
// names in the place of the first-run hint.
//
// The rule (CONFIG.campaign.coach has the numbers):
//   - A line whose occasion has come waits for its turn. One line is up at a time, for `show`
//     seconds, and the next comes no sooner than `gap` seconds after it.
//   - A line does not come up while the player is down or an infected that is awake stands within
//     `fight` metres: nobody reads in a fight at arm's length. Nor while the screen is telling
//     something else: a toast, the new-weapon plate or the first-run hint is up (ctx.hud.telling(),
//     src/hud.js; where there is no HUD, in a test, nothing is).
//   - A line that is no longer true where the player stands is not said (the box has been used, the
//     sleeper is awake or no longer in the middle of the view, the gate runs, the loudspeaker is out
//     or nothing on the screen points at it, the thing to take is out of view): it waits on.
//   - `sleeper` is a sentence about a figure, and is said only while the screen shows that figure
//     (owner's decision E-8): a sleeping infected within `sleeper` metres, the middle of its body
//     inside the middle `sleeperShare` of the view from side to side and from top to bottom, no
//     wall between, and nothing that is awake within `sleeperCalm` metres of the player: said
//     with an awake one coming, "the ones standing still" was read of the one that ran.
//   - A line that has waited `drop` seconds since its occasion was last there is dropped, untold: it
//     will have its occasion again.
//   - A line that came up is taught: the save's `taught` list keeps its id (src/campaign/save.js),
//     and no later run on that save says it again. Where storage will not keep the list, the page
//     remembers instead, so that a private window is not told the same thing at every retry.
//   - `take` is also taught by doing: whoever has walked into a thing and taken it before the
//     sentence came needs no sentence for it, and it is kept as taught without being said. (The
//     first room's things are taken in the first seconds by most; said minutes later at the next
//     thing on the road, the sentence told a player what they had done three times already.)
//     `lift` is the same: whoever has lifted a companion needs no sentence for it.
//   - `down` is the one line that is read on the ground (GROUND_LINES). It comes up while the
//     player lies there, fight or no fight: the fight is what put them there, and the line says
//     the one thing they can do in it. It still waits for whatever else is being told. The foot
//     of the screen is the down view's then (and on a phone the thumbs'), so the line stands in
//     the notice lane (the snapshot says `lane`), and its seconds run whatever else is up.
//   - `gong` waits for nothing when its light finds a player who was never told what that means
//     ('campaign:special:gong', phase 'look'): it comes up in that very step, in a fight or not, beside
//     a toast, and in the place of a line that is up. The alarm is a second away then, and who has not
//     been told by now is one who met it in a tide (28 of the 66 players it found in 108 runs of a
//     newcomer). It stays as long as the Gong-Beater lives (at most `show` seconds), also when it has
//     rung: it says why the street is awake, and what still helps.
//   - `backs` is about the first of those who watch, who stands on the way before the first-run hint has been
//     up its time: the hint gives way to it once it has been read (CONFIG.campaign.hud.hintLeast).
//   - `rejoin` promises a return: it is said only while a checkpoint lies ahead, where the dead
//     come back (src/campaign/squadlife.js). After the last one nothing is promised.
//   - At the bus's open door `board` comes before `lift`, which gives way to it: USE there boards the
//     player and leaves whoever lies outside, so that is what has to be known first. And once the
//     player is in the bus there is nothing more to be told: the line that is up goes in that step
//     and no other comes, for nobody can be stood beside from in there.
//   - The companions' three lines speak of a moment and go when it is over (`over`), once they have
//     stood `least` seconds: `lift` when nobody who fell lies on the ground any more, `down` when the
//     player is on their feet, `rejoin` when the one it names is back. The others are rules of the
//     road and stay their `show` seconds.
//
// What leaves this part (src/events.js): 'campaign:coach' when a line comes up; snapshot(), which
// campaign.snapshot() carries as `coach`.
import { CONFIG } from '../config.js';
import { markTaught, wasTaught } from './save.js';
import { createBodySight } from './sight.js';
import { isShy } from '../minds.js';

/**
 * The lines of a chapter that plays before a sheet. At the generator the film stops in the way it always does, and
 * what is new there is said first; then what stands before the player.
 */
export const FILM_COACH = ['gen', 'reel', 'backs', 'tell', 'film'];

/**
 * The lines, in the order they are tried when several wait: what has just happened to somebody
 * first (a companion's bar is running), then what lies about on the road.
 */
export const COACH_LINES = ['lift', 'down', 'rejoin', 'board', 'mole', 'gong', 'lamps', 'take', 'box', 'cap', 'sleeper', 'saved', 'gate', 'speaker', 'bus', ...FILM_COACH];

/** The lines of a run with companions: a run of one has no occasion for them. */
export const SQUAD_LINES = ['lift', 'down', 'rejoin', 'board', 'mole', 'gong', 'lamps'];

/** The lines that are read on the ground: they come up while the player is down, and stand in the notice lane. */
export const GROUND_LINES = ['down'];

/** Ids the preview gave to a line that has another now: a save that was taught the old one has the new one. */
export const COACH_WAS = { gate: 'box-at-gate' };

/** Was line `id` taught, by its id or by the one it had (`has(id)`: the save, or a list, holds the id)? */
export const taughtAs = (has, id) => has(id) || (!!COACH_WAS[id] && has(COACH_WAS[id]));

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

/**
 * `take`: one of the things that lie on the road ({x, z}) is within `within` metres of `eye`
 * with no wall between, whichever way the eye looks. The sentence is a rule about everything
 * that glows, not a pointer at one thing, and the first room's things lie on both sides of
 * where a run begins: a player who looks at the shutter must be told before they are through it.
 */
export function thingNear(eye, lying, within, sees) {
  for (let i = 0; i < lying.length; i++) {
    const t = lying[i];
    if (Math.hypot(t.x - eye.x, t.z - eye.z) <= within && (!sees || sees(t.x, t.z, eye.x, eye.z))) return true;
  }
  return false;
}

/** `saved`: a checkpoint ('campaign:checkpoint') beyond the start was reached and stored. */
export const checkpointSaved = (e) => !!e && e.how === 'passed' && e.stored !== false && e.id !== 'start';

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

/**
 * `sleeper`: how far the nearest of `zombies` ({alive, dormant, pos: {x, z}, height}) stands that
 * sleeps where the sentence can be read off it, or -1 when none does: no farther than `within`
 * metres from `eye` {x, y, z, yaw, pitch}, the middle of its body inside the middle `share` of the
 * view both ways (`view` {tanX, tanY}: the tangents of half the view's angle from side to side and
 * from top to bottom; share 0.5 is the middle half), and seen (sees(ax, az, bx, bz) of
 * src/campaign/sight.js: no wall between; left out, nothing is in the way).
 */
export function sleeperShown(eye, zombies, within, share, view, sees) {
  // The view looks along (-sin yaw cos pitch, sin pitch, -cos yaw cos pitch) (src/player.js); its
  // right hand is (cos yaw, 0, -sin yaw), and up is what stands on both.
  const sy = Math.sin(eye.yaw);
  const cy = Math.cos(eye.yaw);
  const sp = Math.sin(eye.pitch || 0);
  const cp = Math.cos(eye.pitch || 0);
  let nearest = -1;
  for (let i = 0; i < zombies.length; i++) {
    const z = zombies[i];
    if (!z.alive || !z.dormant) continue;
    const dx = z.pos.x - eye.x;
    const dz = z.pos.z - eye.z;
    const d = Math.hypot(dx, dz);
    if (d > within || (nearest >= 0 && d >= nearest)) continue;
    const dy = (z.height > 0 ? z.height / 2 : 0) - eye.y;
    const ahead = -sy * cp * dx + sp * dy - cy * cp * dz;
    if (ahead <= 1e-6) continue;
    const across = cy * dx - sy * dz;
    const up = sy * sp * dx + cp * dy + cy * sp * dz;
    if (Math.abs(across) > ahead * view.tanX * share || Math.abs(up) > ahead * view.tanY * share) continue;
    if (sees && !sees(z.pos.x, z.pos.z, eye.x, eye.z)) continue;
    nearest = d;
  }
  return nearest;
}

/**
 * `sleeper`, the moment: the line speaks of the ones that do not move, so it is not said while the
 * road sends the others at the player. `state` is the director's (src/campaign/pacing.js): false in
 * a tide, from its warning on, and while the gate is held; true in every other state and where
 * there is no director to ask.
 */
export function roadCalm(state) {
  return state !== 'tide' && state !== 'hold';
}

/** `gate`: the control box at `at` [x, z] is in view within `within` metres and nobody has started the gate. */
export function gateBoxInView(eye, gateState, at, within, half, sees) {
  return gateState === 'idle' && inView(eye, at[0], at[1], within, half, sees);
}

/** `speaker`: a notice was played ('campaign:notice') by a loudspeaker that can still be shot out. */
export const noticeHeard = (notice, speakerAlive) => !!notice && speakerAlive === true;

/**
 * Does the screen point at the loudspeaker: the hold runs, the loudspeaker lives and it is within
 * `within` metres (CONFIG.campaign.hud.bracketWithin)? Then src/hud.js has its bracket on it, or
 * its arrow at the edge of the screen; the line about it is said only then.
 */
export const speakerPointed = (hold, alive, metres, within) => hold === true && alive === true && metres <= within;

/**
 * `lift`: one of the companions who went down ('campaign:squad:down' named them: `fell(id)`) lies
 * on the ground, alive, no more than `within` metres from the player, who is on their feet.
 * `squad`: the survivors' bodies, the player first ({id, alive, downed, pos}); `metres(x, z)`: the
 * way from the player to a place, in metres of path where a way is known (null or Infinity
 * where none is: nobody is told to walk to somebody they cannot reach).
 * @returns {string} the id of the nearest such companion, or ''
 */
export function mateToLift(squad, fell, within, metres) {
  const me = squad[0];
  if (!me || me.alive === false || me.downed) return '';
  let who = '';
  let least = within;
  for (let i = 1; i < squad.length; i++) {
    const b = squad[i];
    if (b.alive === false || !b.downed || !fell(b.id)) continue;
    const d = metres(b.pos.x, b.pos.z);
    if (typeof d === 'number' && d <= least) { least = d; who = b.id; }
  }
  return who;
}

/**
 * `down`: the player lies on the ground, alive, and a companion is on their feet: somebody can
 * come. (With nobody standing the down view says so, and the box in the pack is the way up.)
 */
export function downWithHelp(squad) {
  const me = squad[0];
  if (!me || me.alive === false || !me.downed) return false;
  for (let i = 1; i < squad.length; i++) if (squad[i].alive !== false && !squad[i].downed) return true;
  return false;
}

/**
 * `rejoin`: the first of the companions who died ('campaign:squad:dead' named them: `died(id)`)
 * and are dead still, while a checkpoint lies ahead (`ahead`: how many do): there the dead come
 * back. '' when nobody is, or when no checkpoint is left to come back at.
 */
export function mateToRejoin(squad, died, ahead) {
  if (!(ahead > 0)) return '';
  for (let i = 1; i < squad.length; i++) if (squad[i].alive === false && died(squad[i].id)) return squad[i].id;
  return '';
}

/** Is a fight on at arm's length: an infected that is awake within `within` metres of (x, z)? */
export function fightNear(x, z, zombies, within) {
  for (let i = 0; i < zombies.length; i++) {
    const zb = zombies[i];
    if (zb.alive && !zb.dormant && !isShy(zb) && Math.hypot(zb.pos.x - x, zb.pos.z - z) <= within) return true;
  }
  return false;
}

/**
 * The turn-taking of the lines, without a game around it: which line waits, which is up, which
 * was dropped. `C` is CONFIG.campaign.coach ({show, gap, drop}); `taught(id)` says whether a line
 * was told before, `teach(id)` is called when one comes up.
 *   step(dt, there, free, still, covered, over)
 *                                  one step. there[id]: the line's occasion is there now;
 *                                  free: a line may come up now (no fight, not down, nothing
 *                                  else being told), or free(id) where the lines differ in
 *                                  that (one is read on the ground); still(id): the line is
 *                                  still true to say;
 *                                  covered: the line that is up cannot be seen (something else
 *                                  is being told, or the player is on the ground and reads the
 *                                  down view): its seconds are not spent; over(id), where given:
 *                                  the moment the line that is up speaks of has passed: it goes, once it
 *                                  has been up C.least seconds. Returns the id of
 *                                  a line that came up in this step, or null.
 *   say(id)                        the line comes up now, whatever is up, rests or waits, if it was
 *                                  never told; true when it did.
 *   hush()                         the line that is up goes, and nothing waits any more.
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

  function step(dt, there, free, still, covered, over) {
    if (up) {
      if (!covered) left -= dt;
      if (left <= 0 || (over && left <= C.show - C.least && over(up))) { up = null; left = 0; rest = C.gap; }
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
    const may = typeof free === 'function' ? free : null;
    for (const id of COACH_LINES) {
      if (!waiting.has(id) || (may && !may(id)) || !still(id)) continue;
      say(id);
      return id;
    }
    return null;
  }

  /** The line comes up now; one that is up gives way to it. */
  function say(id) {
    if (!open(id)) return false;
    waiting.delete(id);
    told.add(id);
    up = id;
    left = C.show;
    rest = 0;
    teach(id);
    return true;
  }

  function hush() {
    waiting.clear();
    up = null;
    left = 0;
  }

  return {
    reset, step, open, say, hush,
    get up() { return up; },
    get left() { return left; },
    get waiting() { return [...waiting.keys()]; },
    get told() { return [...told]; },
    get dropped() { return dropped.slice(); },
  };
}

const NOTHING = [];

/**
 * @param {object} ctx   the shared context (events, player, zombies, camera; hud and campaign, once main.js has made them)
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
  let busAt = null;               // the level's bus: {x, z} of its door
  let held = 0;                   // seconds health has stood at the cap
  let took = false;               // a medicine box was taken since the last step
  let tookAny = false;            // a thing was taken in this run: taking is learned by doing
  let noticed = false;            // a notice was played since the last step
  let saved = false;              // a checkpoint beyond the start was stored since the last step
  let floor = 0;                  // the least health a start at the stored checkpoint gives, as that checkpoint's part said it
  let sleeperAt = -1;             // metres to the sleeper the screen shows (sleeperShown), -1 while it shows none
  const fell = new Set();         // companions who went down in this run ('campaign:squad:down')
  const died = new Set();         // companions who died in this run ('campaign:squad:dead')
  let lifted = false;             // the player has lifted a companion since the last step: lifting is learned by doing
  let lit = false;                // the line about the Gong-Beater came up because its light had found the player
  let cracked = false;            // the ground has cracked under somebody since the last step ('campaign:special:mole')
  let hooked = false;             // the Lamp-Snuffer has begun at a lamp, or put one out, near the player since the last step
  let darkFilms = 0;              // how often the film has stopped in this run
  let gone = '';                  // the companion the line about a death names (the one it was said of, once it is up)
  const eye = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0 };
  const view = { tanX: 0, tanY: 0 };
  const there = {};

  /** Line `id` needs saying no more, on this save and in this page. */
  function keep(id) {
    known.add(id);
    markTaught(id);
    if (!wasTaught(id)) unsaved.add(id);
  }

  const turns = createCoachTurns(C, (id) => known.has(id), (id) => {
    keep(id);
    if (id === 'rejoin') gone = there.rejoin;
    // The sleeper's line says how far the figure it was said of stood: the harness counts it.
    if (id === 'sleeper') events.emit('campaign:coach', { id, args: argsOf(id), metres: Math.round(sleeperAt * 10) / 10 });
    else events.emit('campaign:coach', { id, args: argsOf(id) });
  });

  /**
   * The health a run begins with at the least when it starts again at the stored checkpoint: the
   * checkpoint part's stored() gives it as `floor`. 0 where nothing is stored: the line about it
   * is then not said, so that nothing is promised that the game does not keep. Storage is read
   * for it, so it is asked once, when a checkpoint was stored.
   */
  function floorOf() {
    const kept = ctx.campaign ? ctx.campaign.stored() : null;
    return kept && kept.floor > 0 ? Math.round(kept.floor) : 0;
  }

  /**
   * What a line's sentence is filled with: the cap, the floor, the seconds of the hold, the seconds a shot
   * saves; for the line about a death, who died (`who`: the HUD has their name).
   */
  function argsOf(id) {
    if (id === 'rejoin') return { who: gone };
    if (id === 'cap') return { n: player.regenCap };
    if (id === 'saved') return { n: floor };
    if (id === 'gate') return { n: gate ? gate.seconds : 0 };
    if (id === 'speaker') return { n: CONFIG.campaign.events.gate.speaker.saves };
    if (id === 'bus') return { n: CONFIG.campaign.bus.open };
    return {};
  }

  /** Half of what the view takes in from side to side, less a margin: what is at its very edge is not yet seen. */
  function halfView() {
    return Math.atan(readView().tanX) * C.viewShare;
  }

  /** The view's two half angles as tangents, from the camera of the page (a scope narrows both). */
  function readView() {
    const cam = ctx.camera;
    const fov = ((cam && cam.fov) || ctx.config.player.fov) * Math.PI / 360;
    const aspect = (cam && cam.aspect) || 16 / 9;
    view.tanY = Math.tan(fov);
    view.tanX = view.tanY * aspect;
    return view;
  }

  function build(chapter) {
    sights[chapter.id] = createBodySight(chapter.level, CONFIG.campaign.road.body);
  }

  function enter(chapter) {
    sees = sights[chapter.id] || null;
    gate = chapter.level.events.find((e) => e.kind === 'gate') || null;
    busAt = chapter.level.events.find((e) => e.kind === 'bus') || null;
    known.clear();
    for (const id of COACH_LINES) if (taughtAs(wasTaught, id) || unsaved.has(id)) known.add(id);
    turns.reset();
    held = 0;
    took = false;
    tookAny = false;
    noticed = false;
    saved = false;
    floor = 0;
    sleeperAt = -1;
    fell.clear();
    died.clear();
    lifted = false;
    cracked = false;
    gone = '';
    hooked = false;
    lit = false;
    darkFilms = 0;
  }

  events.on('campaign:film', (e) => { if (host.playing && e && e.phase === 'dark') darkFilms += 1; });
  /** The clock of a chapter that plays before a sheet; null in any other. */
  const filmNow = () => {
    const part = host.part('film');
    return part && part.on ? part.core.snapshot() : null;
  };

  events.on('campaign:special:lamp', (e) => {
    if (!host.playing || !e || (e.phase !== 'strike' && e.phase !== 'out')) return;
    const lamp = host.chapter.level.lamps[e.lamp];
    if (Math.hypot(lamp.x - player.pos.x, lamp.z - player.pos.z) <= CONFIG.campaign.specials.snuffer.tell) hooked = true;
  });
  /** The Lamp-Snuffer is about, or a fuse box is wanted: the sentence about them has something to speak of. */
  const lampsAsk = () => {
    const three = host.part('specials');
    const row = three ? three.snapshot().snuffer : null;
    return !!row && (row.alive || row.box !== null);
  };

  // The companions' facts (src/events.js). In a run of one nobody sends them.
  events.on('campaign:squad:down', (e) => { if (host.playing && e && e.who) fell.add(e.who); });
  events.on('campaign:squad:dead', (e) => { if (host.playing && e && e.who) died.add(e.who); });
  events.on('campaign:squad:lift', (e) => { if (host.playing && e && e.phase === 'done' && e.by === 'you') lifted = true; });
  events.on('campaign:special:mole', (e) => { if (host.playing && e && e.phase === 'crack') cracked = true; });
  events.on('campaign:special:gong', (e) => {
    if (host.playing && e && e.phase === 'look' && host.squad.length > 1 && turns.say('gong')) lit = true;
  });
  events.on('campaign:take', (e) => { if (host.playing) { tookAny = true; if (boxTaken(e)) took = true; } });
  events.on('campaign:notice', () => { if (host.playing) noticed = true; });
  events.on('campaign:checkpoint', (e) => { if (host.playing && checkpointSaved(e)) { saved = true; floor = floorOf(); } });

  const survivor = () => host.part('survivor');
  const gatePart = () => host.part('gate');
  const speakerAlive = () => {
    const g = gatePart();
    const snap = g && g.snapshot ? g.snapshot() : null;
    return !!(snap && snap.speaker && snap.speaker.alive);
  };
  /** The screen points at the loudspeaker (src/hud.js: its bracket, or its arrow at the edge). */
  const speakerShown = () => {
    const g = gatePart();
    const snap = g && g.snapshot ? g.snapshot() : null;
    const at = gate && gate.speaker ? gate.speaker.at : null;
    if (!snap || !snap.speaker || !at) return false;
    return speakerPointed(snap.hold, snap.speaker.alive, Math.hypot(at[0] - player.pos.x, at[1] - player.pos.z), CONFIG.campaign.hud.bracketWithin);
  };
  /** The things that lie on the road now (src/campaign/items.js). */
  const lying = () => {
    const items = host.part('items');
    return items && items.lying ? items.lying : NOTHING;
  };
  /** The screen is telling something else: a toast, the new-weapon plate or the first-run hint is up ('plate': that plate alone; 'sight': of the hint its first seconds). */
  const telling = (what) => !!ctx.hud && typeof ctx.hud.telling === 'function' && ctx.hud.telling(what) === true;
  /** The line that is up is the one the Gong-Beater's light brought up. */
  const urgent = () => lit && turns.up === 'gong';
  const gateState = () => {
    const g = gatePart();
    const snap = g && g.snapshot ? g.snapshot() : null;
    return snap ? snap.state : null;
  };
  /** The way from the player to a place, in metres of path (the player's own field), or the straight line where there is no field. */
  const walkTo = (x, z) => {
    const nav = ctx.nav;
    if (nav && typeof nav.distanceTo === 'function') return nav.distanceTo(x, z);
    return Math.hypot(x - player.pos.x, z - player.pos.z);
  };
  /** How many checkpoints lie ahead of the run (src/campaign/checkpoint.js). */
  const checkpointsAhead = () => {
    const c = host.part('checkpoint');
    const snap = c && c.snapshot ? c.snapshot() : null;
    return snap && snap.ahead ? snap.ahead.length : 0;
  };
  const hasFallen = (id) => fell.has(id);
  const hasDied = (id) => died.has(id);

  /** What the Mole does now (its row, src/campaign/special/mole.js); null where a run has none. */
  const moleDoes = () => (ctx.zombieBrains && ctx.zombieBrains.mole ? ctx.zombieBrains.mole.row() : null);
  /** It cracks the ground under the player, or has them by the legs: they read what to do now, not a rule of the road. */
  const moleOnYou = () => {
    const row = moleDoes();
    return !!row && row.whom === 'you' && (row.phase === 'crack' || row.phase === 'hold');
  };

  /** The Gong-Beater, while it lives; else null. */
  const gongAlive = () => {
    const part = host.part('specials');
    return part && typeof part.alive === 'function' ? part.alive('gong') : null;
  };
  /** The same while it walks its round and has not rung. */
  const gongWalks = () => { const z = gongAlive(); return z && isShy(z) ? z : null; };

  /** The state of the bus (src/campaign/bus.js); 'none' in a chapter without one. */
  const busState = () => {
    const b = busAt ? host.part('bus') : null;
    return b && b.clock ? b.clock.state : 'none';
  };
  /** Its engine is still to be started. */
  const busStill = () => {
    const b = busAt ? host.part('bus') : null;
    return !!b && !!b.clock && !b.clock.caught && b.clock.state !== 'open';
  };
  /** Its door is open, and one of the four lies on the ground. */
  const someoneOut = () => busState() === 'open' && host.squad.some((b, i) => i > 0 && b.alive !== false && b.downed);
  /** What boarding costs has not been told, and is what has to be known now. */
  const boardFirst = () => turns.open('board') && someoneOut();
  /** The player is in the bus. */
  const inBus = () => busState() === 'leaving' || busState() === 'left';

  /** Is the line still true to say where the player stands now? */
  function still(id) {
    const s = survivor();
    if (id === 'take') return there.take === true;
    if (id === 'box') return !!s && s.boxes > 0;
    if (id === 'cap') return held > 0;
    if (id === 'sleeper') return there.sleeper === true;
    if (id === 'saved') return floor > 0;
    if (id === 'gate') return gateState() === 'idle';
    if (id === 'speaker') return speakerShown();
    if (id === 'lift') return there.lift !== '' && !boardFirst();
    if (id === 'down') return there.down === true;
    if (id === 'rejoin') return there.rejoin !== '';
    if (id === 'board') return there.board === true;
    if (id === 'bus') return busStill();
    if (id === 'mole') return !moleOnYou();
    if (id === 'gong') return there.gong === true;
    if (id === 'lamps') return lampsAsk();
    if (FILM_COACH.includes(id)) return there[id] === true;
    return false;
  }

  /** The moment line `id` speaks of has passed (asked of the line that is up; only the companions' lines have one). */
  function over(id) {
    const squad = host.squad;
    if (id === 'lift') return boardFirst() || !squad.some((b, i) => i > 0 && b.alive !== false && b.downed);
    if (id === 'down') return !squad[0].downed;
    if (id === 'rejoin') return !squad.some((b, i) => i > 0 && b.alive === false && b.id === gone);
    if (id === 'board') return !someoneOut();
    if (id === 'bus') return !busStill();
    if (id === 'gong') return lit ? gongAlive() === null : gongWalks() === null;
    // What the line on the machine warns of has been done; the film is there again.
    if (id === 'reel') return there.state !== 'tail';
    if (id === 'gen') return there.gen !== true;
    return false;
  }

  function step(dt) {
    if (inBus()) { turns.hush(); return; }
    const s = survivor();
    const down = !!(s && s.down);
    const zombies = ctx.zombies ? ctx.zombies.list : [];
    eye.x = player.pos.x;
    eye.y = (player.pos.y || 0) + ctx.config.player.eyeHeight;
    eye.z = player.pos.z;
    eye.yaw = player.yaw;
    eye.pitch = player.pitch || 0;
    held = capSeconds(held, dt, { health: player.health, regenCap: player.regenCap, maxHealth: player.maxHealth, down, alive: player.alive });
    // Only what a line that is still open needs is looked for: a save that was taught everything costs nothing.
    // Taken before it was told: learned by doing, kept as taught, never said (no 'campaign:coach').
    if (tookAny && turns.open('take')) keep('take');
    tookAny = false;
    there.take = turns.open('take') && thingNear(eye, lying(), C.take, sees);
    there.box = took;
    there.cap = turns.open('cap') && held >= C.cap;
    // A sleeper the screen shows, with nothing awake near enough to be taken for it (E-8), and
    // not in a tide or the gate's hold: a walk met the line with a tide three seconds away.
    const road = host.part('road');
    const film = filmNow();
    sleeperAt = film === null && turns.open('sleeper') && roadCalm(road && road.director ? road.director.state : null) && !fightNear(eye.x, eye.z, zombies, C.sleeperCalm)
      ? sleeperShown(eye, zombies, C.sleeper, C.sleeperShare, readView(), sees) : -1;
    there.sleeper = sleeperAt >= 0;
    there.state = film ? film.state : '';
    if (film) {
      const plays = film.film === 'play';
      const way = film.state === 'road';
      there.film = plays && way && darkFilms > 0;
      there.backs = plays && turns.open('backs') && !fightNear(eye.x, eye.z, zombies, C.sleeperCalm) && sleeperShown(eye, zombies, C.backs, C.sleeperShare, readView(), sees) >= 0;
      there.tell = way && film.film === 'tell' && darkFilms > 0;
      there.gen = way && (film.gen === 'dead' || film.gen === 'dies');
      const { carries } = host.part('film');
      there.reel = film.state === 'tail' && carries !== null && carries.what === 'reel';
    } else for (const id of FILM_COACH) there[id] = false;
    there.saved = saved;
    there.gate = turns.open('gate') && !!gate && gateBoxInView(eye, gateState(), gate.at, C.gateBox, halfView(), sees);
    there.speaker = noticeHeard(noticed, speakerAlive());
    there.bus = turns.open('bus') && busStill() && inView(eye, busAt.x, busAt.z, C.bus, halfView(), sees);
    // The companions' lines: a run of one has nobody, and looks for nothing.
    const squad = host.squad;
    const four = !!squad && squad.length > 1;
    // Lifted before it was told: learned by doing, as `take` is.
    if (lifted && turns.open('lift')) keep('lift');
    there.lift = four && turns.open('lift') ? mateToLift(squad, hasFallen, C.lift, walkTo) : '';
    there.down = four && turns.open('down') && downWithHelp(squad);
    there.rejoin = four && turns.open('rejoin') && died.size > 0 ? mateToRejoin(squad, hasDied, checkpointsAhead()) : '';
    there.board = four && turns.open('board') && someoneOut();
    const heap = four && turns.open('mole') ? moleDoes() : null;
    there.mole = !!heap && (cracked || (heap.phase === 'dig' && inView(eye, heap.x, heap.z, C.mole, halfView(), sees)));
    const gong = four && turns.open('gong') ? gongWalks() : null;
    there.gong = gong !== null && inView(eye, gong.pos.x, gong.pos.z, C.gong, halfView(), sees);
    there.lamps = hooked;
    hooked = false;
    took = false;
    noticed = false;
    saved = false;
    lifted = false;
    cracked = false;
    const busy = telling() || moleOnYou();
    const calm = player.alive && !down && !fightNear(eye.x, eye.z, zombies, C.fight);
    const onFeet = calm && !busy;
    // The first back stands on the way before the hint of the first screen has been up its time: the hint gives way.
    const before = calm && !telling('sight') && !moleOnYou();
    const onGround = player.alive && down && !busy;
    // On the ground the down view is what is read: a line that is up stands covered, as under a toast.
    // The line that is read there stands in the notice lane, and nothing covers it.
    const read = turns.up !== null && GROUND_LINES.includes(turns.up);
    // (What the light brought up is read beside a toast; only the new-weapon plate stands in its place.)
    turns.step(dt, there, (id) => (GROUND_LINES.includes(id) ? onGround : id === 'backs' ? before : onFeet), still, read ? false : (urgent() ? telling('plate') || moleOnYou() : busy) || down, over);
  }

  function snapshot() {
    const up = turns.up;
    return {
      line: up, args: up ? argsOf(up) : null, left: turns.left,
      // The line that is up is read in the notice lane (src/hud.js), not at the foot of the screen.
      lane: up !== null && GROUND_LINES.includes(up),
      // No toast covers it.
      urgent: urgent(),
      waiting: turns.waiting, told: turns.told, dropped: turns.dropped,
      taught: COACH_LINES.filter((id) => known.has(id)),
    };
  }

  /** The chapter goes for good: nothing of its level is kept. */
  function drop(chapter) {
    delete sights[chapter.id];
    sees = null;
    gate = null;
    busAt = null;
  }

  return { name: 'coach', build, enter, drop, step, snapshot };
}
