// A part of a campaign run (src/campaign/index.js): the squad, the survivors who walk with the
// player (design 4). It owns the run's list of survivors after the first: host.squad, which is
// ctx.survivors while a run is on, holds the player's own object at index 0 and one body for
// each companion after it, in the order of COMPANIONS.
//
// A companion's body is a second instance of the player's own body (src/campaign/squadbody.js):
// it walks, sprints and collides as the player does, the infected hunt it and are kept out of it
// as they are of the player. This file is where it wants to be, how it gets there, and what is
// drawn of it; its gun is src/campaign/squadguns.js, and which one thing it does in a step is
// asked of src/campaign/squadmind.js; what harms it, who lifts whom and who carries medicine is
// src/campaign/squadlife.js. No voice; and while CONFIG.campaign.squad.armed is false (0) no
// blow harms it and nothing of that is asked.
//
// Each step, for each companion, in this order:
//
//   its slot     a place relative to the player in the frame of the way, not of the player's
//                facing: the frame's forward is the direction of the route's field where the
//                player stands (the last one read where the field gives none), followed over
//                about half a second where the field turns at a corner. 老周 keeps the
//                rear slot, 阿慧 the left one, 石头 the right one, or the point, ahead, while the
//                director's state is Quiet (CONFIG.campaign.squad.slots).
//   its goal     the slot, when that is open ground with a free line to the player on the
//                player's own path grid (which knows the doors as they stand); else the slot
//                drawn in toward the player; else the open place round the player nearest the
//                slot (slotPlace). So a slot in a wall or beyond a shut door becomes a place on
//                the player's side. A goal is never where a table is drawn, never in a doorway,
//                never at a chain's standing place or at an event's control box (`clear`), never
//                nearer than
//                keep + SOFT to the player or to another companion's goal; and while the player
//                stands in a shelter it is wholly inside that shelter, so that the last shutter
//                can come down behind everybody. In the shelter a chapter ends in, the slots lie
//                ahead of the player, on into the room, and not behind them in the doorway.
//   the hold     while a gate opens (src/campaign/events.js) the town comes up the road from behind:
//                the slots lie on the gate's side of the player, and 阿慧 and 石头 keep the two
//                places the level gives them, at the wall and before the opening (an event's
//                `posts`), as long as the player is near enough to theirs (CONFIG.campaign.squad.hold).
//                When the player goes through, everybody falls in behind. While the bus is held
//                (src/campaign/bus.js) they keep the level's places at its door for as long as its
//                clock runs, wherever in the yard the player stands. And when the storehouse at the end
//                of the film stands open (src/campaign/film.js) they go and hold its door until the
//                player is in: whoever stood still in the east of the ground with all three round them
//                saw them shoot the whole crowd, and was never touched.
//   the lane     a goal inside the player's line of fire (lane.angle degrees to either side of
//                the aim, out to lane.length metres, with a free line) is moved out of it
//                sideways, to the side the body is on. A goal across the line of fire from the
//                body is not walked to through it: the body waits on its own side for the aim to
//                turn, two and a half seconds at most, and then crosses; and where the line of
//                fire leaves no room to either side (an alley), it does not wait in it but comes
//                on to a place behind the gun. One thing comes before the line of fire: while
//                the player stands in a shelter, whoever is not inside yet comes in.
//   the walk     straight to the goal while the line is free on the player's grid, else along
//                the player's own path field; round whoever stands between it and its goal.
//                Its speed follows the player's own and closes what is left to the goal: not
//                running, it keeps the player's pace and closes with what a brisk walk leaves
//                over it (`brisk` m/s more than the player's walk), so it steps to a goal that
//                has moved to the side without falling behind by it. It
//                steps away from anybody nearer than `keep` and a little (the player walks
//                through a companion and is never stopped by one: the body is in neither the
//                world's colliders nor the horde's list, the only things the player's body
//                collides with), and out of the lane when it stands in it.
//   the run      more than sprintBeyond metres of path from the player, or fallen more than
//                catchUp metres behind its goal, it sprints until it is back at its goal: at the
//                player's own sprinting speed, and never out of breath. Fallen behind: the
//                metres the goal lies ahead of it the way the player goes (the metres to it
//                while the player stands, and while everybody waits in the first room). A goal
//                that has only moved to the side is stepped to at the brisk walk.
//   the placing  more than placeBeyond metres of path from the player, or with no way to them
//                for placeAfter seconds, it has lost the squad: as soon as the player does not
//                look at it and there is a cell placeBand metres of path from the player, behind
//                them (farther from the chapter's end, and not ahead as the way lies), that no
//                living survivor sees, it is put there ('campaign:squad:placed'). "Sees" is the
//                road's own test of a body, taken half a metre wider to each side. Never into
//                anybody's view; while there is no such cell it goes on walking.
//   its gun      (between where it wants to be and the walk) the gun's clocks run and, five
//                times a second, it looks for a target (squadguns.js: whom, and whom never).
//                With one it fights (squadmind.js); it keeps to the squad all the same: the
//                same goal, the same walk, the line of fire and the player's way as before. It
//                does not leave its place for a shot. A round leaves when the gun is ready, its
//                figure has turned to the target (within 0.3 rad) and it stands with the gun up
//                or walks; never while it sprints. The round itself is fired after the figure
//                was told, so that its streak starts at the muzzle as drawn in this step.
//
//   its figure   what is drawn of it (src/campaign/squadlook.js), told once a step, which is once
//                a frame of play: where the body stands; the pose from what the body does (it
//                stands, walks or sprints by its real speed over the ground, read over the last
//                `over` seconds, and keeps a pose `hold` seconds at least: the numbers of
//                `figure` in CONFIG.campaign.squad; a pose does not flicker); which way it
//                faces: where it walks, and
//                with a target, the target (walking too: it walks one way and holds the gun on
//                what it shoots); standing it shows what the gun does: the magazine changed
//                (reload), a round just fired (fire), the gun up at its target (aim), each kept
//                `hold` seconds at least too, and the flash at the muzzle in the step of a
//                round; without a target,
//                standing, toward the nearest awake infected it has a free line to within
//                `watch` metres, else up the road, or at the player while it waits in the first
//                room; and its lamp, lit. A companion that is placed is not drawn in the step it
//                is moved and stands at its new place at once in the next; everybody who is stood
//                somewhere together (a start, a player moved by a tool) is drawn there at once,
//                standing: nothing is seen to slide. When the run ends each is told once more,
//                as its body is then: who fell in the horde's last step lies on the screen that
//                says the try is lost, and nobody stands frozen in a stride. The figures are made when a run with
//                companions is entered and given back when the run is left: a wave run has none
//                in the scene.
//
// While the Gong-Beater walks its round (src/campaign/special/gong.js) no goal lies where its light falls
// or is about to, and nobody leads while it is near and has not turned its back: who waits for it to pass
// has the squad beside them in the dark. A companion whom the light finds all the same sets nothing off.
//
// In the first room, while its shutter is down, the companions wait at the places the level
// gives them (the start checkpoint's `spawn`), clear of the tables and of the chain. A run begun
// at a checkpoint farther up the road has them in their slots round the player from the first
// step, the one who leads at the point: nobody begins it with a run to their place. A companion
// passes no shut door (its body collides with it and the player's path field does not lead
// through it), works no chain and starts no event (the use control is the player's alone).
//
// The size of the squad is CONFIG.campaign.squad.size, read when a run is entered (muster()):
// with 1 the list is the player alone, no body and no figure is made, and this part only counts
// who hunts them. (Making the figures draws 64 numbers from Math.random, the ids three.js gives
// its objects: it is done in muster(), at the same point of every start with companions, and
// never in a run of one, which so finds the page's random stream where it always was.)
//
// What leaves this part: host.squad; 'campaign:squad:placed' (src/events.js); snapshot(), which
// campaign.snapshot() carries as `squad`: [{id, x, z, yaw, health, down, held, dead, downs, bar, barMax,
// boxes, coming, slot, doing, hunters, hunted, gun, mag, reloading, target}], the player first
// with id 'you'. bar, barMax: seconds left on the ground and what the bar began with (0 on the
// feet); boxes: medicine boxes carried; coming: the id of whom it has set out to lift ('you' or
// a companion's), or null.
// doing: 'slot', 'fight' (its gun has a target), 'sprint', 'placed' while it has lost the
// squad and waits to be put back, 'lift' (on its way to somebody on the ground, or beside
// them), 'give' (it brings the player a box), 'heal' (it uses its own), 'fetch' (it goes for a
// box that lies by its place), 'down', 'dead'. hunters: zombies hunting that survivor now; hunted: the
// seconds zombies have hunted them in this run, summed over the zombies. gun: 'rifle',
// 'shotgun' or 'smg' (null for the player); mag: rounds in the magazine; reloading: it changes
// it; target: the id of the infected its gun has chosen, or null. The guns' own facts are
// 'campaign:squad:fire', 'campaign:squad:reload' and a 'weapon:trace' with source 'squad' for
// every round (src/events.js). And tally(), what the tools count of each companion, the gun's
// counts among it; `guns`, the guns themselves (null in a run of one).
import { CONFIG } from '../config.js';
import { angleDelta, circleIntersectsAABB } from '../mathutil.js';
import { createBody } from './squadbody.js';
import { createBodySight } from './sight.js';
import { createSquadLook } from './squadlook.js';
import { createSquadGuns } from './squadguns.js';
import { decide } from './squadmind.js';
import { createSquadLife } from './squadlife.js';
import { isShy } from '../minds.js';

/**
 * The companions in the order they stand in the list after the player, each with its slot and,
 * for the one who leads while the road is quiet, the slot it takes then.
 */
export const COMPANIONS = [
  { id: 'zhou', slot: 'rear' },
  { id: 'hui', slot: 'left' },
  { id: 'shitou', slot: 'right', quiet: 'point' },
];

/** How far a slot is drawn in toward the player when it is not free: shares of its offset, tried in order. */
const DRAW_IN = [1, 0.75, 0.5];
/** Then: rings round the player, in metres, each tried at RING_STEPS places; the free one nearest the slot. */
const RINGS = [1.4, 2.1, 2.8];
const RING_STEPS = 12;

const ROOM = 0.1;               // metres a goal keeps a body's edge off a solid
const SOFT = 0.4;               // metres beyond `keep` at which a body begins to step away
const AHEAD = 1;                // seconds a body looks ahead along the player's walk
const LANE_PAD = 0.55;          // metres a body's middle keeps outside the lane's edge: its radius and a hand
const LANE_NEARER = [1, 0.7, 0.45, 0.2];   // shares of a place's metres ahead of the gun at which a way out of the lane is looked for
const ROUTE_UNTIL = 1;          // metres short of a gate's leaves up to which the way through it leads to the places beside it
const POST_SLACK = 2;           // metres beyond squad.hold.within at which a companion leaves its place in a gate's hold
const LANE_WAIT = 2.5;          // seconds a body waits for the aim to turn before it crosses the line of fire to its place
const LANE_FROM = 0.6;          // metres ahead of the gun from which a walk across the aim is a walk through the lane
const GAIN = 4;                 // 1/s: how fast what is left to the goal is closed
const FRAME_EASE = 0.6;         // seconds in which the frame of the way follows a turn of the route's field
const ROUND = 1.6;              // metres from somebody's middle at which a body walks round them
const STOP_WITHIN = 0.15;       // metres from a goal that stands still at which a body stands
const START_BEYOND = 0.25;      // metres from its goal at which a body that stands walks again
const RUN_UNTIL = 0.5;          // metres from its goal at which a sprint ends
const MOVING = 0.5;             // m/s from which the player goes somewhere: "behind" is measured the way they go
const TURN = 10;                // rad/s a walking body turns toward where it goes
const JUMP = 2;                 // metres in one step: the player was put somewhere, they did not walk
const PLACE_BEAT = 0.5;         // seconds between two looks for a hidden place
const STALE = 0.5;              // seconds a path grid may lag behind a player who was put somewhere
const HIDE_SPARE = 0.5;         // metres a body is taken wider to each side when a hidden place is looked for
const VIEW_SPARE = 0.09;        // radians added to the player's half view (5 degrees)
const VIEW_DEFAULT = Math.PI / 3;
const TRAIL = 64;               // steps of a body kept to read its speed over figure.over seconds (0.3 s at 213 steps a second)
const DEG = Math.PI / 180;
const FACED = 0.3;              // radians its figure may be off the target and fire
const ERRAND_AT = 0.15;         // metres from the place an errand leads to at which the body stands
const BRING = [1.2, 1.8, 2.6, 3.4];   // metres from the player at which a place is looked for for somebody a door waits for

/**
 * Where a slot lies, as an offset from the player in metres: {x, z} written into `out`.
 * @param {{side: number, back: number, rear: number, point: number}} slots  CONFIG.campaign.squad.slots
 * @param {'left'|'right'|'rear'|'point'} slot
 * @param {number} fx  the way's direction where the player stands, a unit vector (fx, fz)
 * @param {number} fz
 */
export function slotOffset(slots, slot, fx, fz, out) {
  // To the right of somebody who walks along (fx, fz): (-fz, fx). (Along -Z that is +X.)
  let along = -slots.rear;
  let across = 0;
  if (slot === 'left') { along = -slots.back; across = -slots.side; }
  else if (slot === 'right') { along = -slots.back; across = slots.side; }
  else if (slot === 'point') along = slots.point;
  out.x = fx * along - fz * across;
  out.z = fz * along + fx * across;
  return out;
}

/**
 * The place a body takes for a slot: the slot itself when it is free, else the first share of
 * its offset toward the player that is (DRAW_IN), else the free place on the rings round the
 * player that is nearest the slot (RINGS), else the player's own place. Free: open ground with
 * a free line to the player on the path grid, and whatever `ok` asks. Writes {x, z} into `out`.
 * @param {null | {isWalkable: Function, hasLineOfSight: Function}} nav  a path grid of the chapter
 *   (null: every place is free)
 * @param {(x: number, z: number) => boolean} [ok]  what else a place must be
 */
export function slotPlace(nav, px, pz, ox, oz, out, ok) {
  const free = (x, z) => (!nav || (nav.isWalkable(x, z) && nav.hasLineOfSight(px, pz, x, z))) && (!ok || ok(x, z));
  for (let i = 0; i < DRAW_IN.length; i++) {
    const x = px + ox * DRAW_IN[i];
    const z = pz + oz * DRAW_IN[i];
    if (free(x, z)) { out.x = x; out.z = z; return out; }
  }
  const sx = px + ox;
  const sz = pz + oz;
  let best = Infinity;
  for (let r = 0; r < RINGS.length; r++) {
    for (let k = 0; k < RING_STEPS; k++) {
      const a = (k * 2 * Math.PI) / RING_STEPS;
      const x = px + Math.cos(a) * RINGS[r];
      const z = pz + Math.sin(a) * RINGS[r];
      const d = (x - sx) * (x - sx) + (z - sz) * (z - sz);
      if (d >= best || !free(x, z)) continue;
      best = d;
      out.x = x;
      out.z = z;
    }
  }
  if (best < Infinity) return out;
  out.x = px;
  out.z = pz;
  return out;
}

/**
 * How a place lies to the player's line of fire. Writes into `out`: along (metres along the
 * aim), lat (metres to the right of it; negative: to the left) and half (half the lane's width
 * there). True when the place is inside the lane: ahead of the player, within lane.length
 * metres, and less than `pad` metres outside the lane's edge (0: the place itself is inside).
 * @param {{angle: number, length: number}} lane  CONFIG.campaign.squad.lane (degrees, metres)
 * @param {number} yaw  the player's aim (the measure of player.yaw: 0 looks along -Z)
 */
export function laneAt(lane, hx, hz, yaw, x, z, pad, out) {
  const ax = -Math.sin(yaw);
  const az = -Math.cos(yaw);
  const dx = x - hx;
  const dz = z - hz;
  const along = dx * ax + dz * az;
  const lat = -dx * az + dz * ax;              // right of the aim is (-az, ax)
  const half = along > 0 ? along * Math.tan(lane.angle * DEG) : 0;
  out.along = along;
  out.lat = lat;
  out.half = half;
  return along > 0 && dx * dx + dz * dz <= lane.length * lane.length && Math.abs(lat) < half + pad;
}

/**
 * The pose a companion's figure is drawn in (one of SQUAD_POSES of src/campaign/squadlook.js),
 * from what its body does: dead, down, or by its real speed over the ground: it stands below
 * `standBelow` m/s, walks from `walkFrom`, and between the two goes on with what it did; it
 * sprints from `sprintFrom` and until it is slower than `sprintBelow` again. And a pose of the
 * three taken for the speed is kept `hold` seconds at least, whatever the speed does meanwhile:
 * one pose passes into the next in a fifth of a second, and a figure that changed more often
 * than that would never be in any. Dead and down are told at once.
 * @param {{standBelow: number, walkFrom: number, sprintFrom: number, sprintBelow: number, hold: number}} F  CONFIG.campaign.squad.figure
 * @param {string} was     the pose it was drawn in last
 * @param {number} speed   metres a second over the ground (present() reads it over `over` seconds)
 * @param {boolean} downed
 * @param {boolean} alive
 * @param {number} [kept]  seconds it has been drawn in `was` (left out: long enough)
 */
export function figurePose(F, was, speed, downed, alive, kept = Infinity) {
  if (alive === false) return 'dead';
  if (downed) return 'down';
  if (kept < F.hold && (was === 'stand' || was === 'walk' || was === 'sprint')) return was;
  if (speed >= F.sprintFrom || (was === 'sprint' && speed >= F.sprintBelow)) return 'sprint';
  if (speed >= F.walkFrom) return 'walk';
  if (speed < F.standBelow) return 'stand';
  return was === 'stand' ? 'stand' : 'walk';
}

/** The poses of somebody who stands: what the gun does is told by one of them. */
const STANDS = { stand: true, aim: true, fire: true, reload: true };
/** Metres a second below which somebody who has run to the Mole is drawn kicking it: the last step of the run is the first of the kick. */
const KICK_BELOW = 2.5;
/** The poses that are kept `hold` seconds at least. A fall, a death and the kneel of a lift are told at once. */
const HELD = { ...STANDS, walk: true, sprint: true };

/**
 * The pose of a companion with its gun, from the pose its legs give (figurePose, which is asked
 * with 'stand' for whoever stood in any of the standing poses). Whoever walks, sprints, is down
 * or dead is drawn so, whatever the gun does. Whoever stands changes a magazine ('reload'),
 * fires ('fire'), has the gun up at a target ('aim') or stands; and the pose's second rule holds
 * for these as for the others: one once taken is kept `hold` seconds at least.
 * @param {{hold: number}} F   CONFIG.campaign.squad.figure
 * @param {string} was     the pose it was drawn in last
 * @param {string} legs    what figurePose says of the body
 * @param {number} kept    seconds it has been drawn in `was`
 * @param {boolean} reloading
 * @param {boolean} firing  a round leaves in this step, or the figure is still in the firing pose of one
 * @param {boolean} target  it fights somebody
 */
export function gunPose(F, was, legs, kept, reloading, firing, target) {
  if (legs !== 'stand') return legs;
  const want = reloading ? 'reload' : firing ? 'fire' : target ? 'aim' : 'stand';
  if (want !== was && STANDS[was] && kept < F.hold) return was;
  return want;
}

/**
 * A body's speed over the ground read over the last `over` seconds: the metres of the newest
 * steps that fill that time, over their seconds. `trail` is a ring of the last TRAIL steps,
 * {d, t: Float64Array(TRAIL), at, n}; this step (`metres` in `dt` seconds) is written into it.
 * A speed that alternates from step to step (a body pressed out of somebody's way for three
 * frames, a burst to catch up) reads as what the body covers, not as its last step.
 */
export function speedOver(trail, metres, dt, over) {
  trail.d[trail.at] = metres;
  trail.t[trail.at] = dt;
  trail.at = (trail.at + 1) % TRAIL;
  if (trail.n < TRAIL) trail.n += 1;
  let d = 0;
  let t = 0;
  for (let i = 1; i <= trail.n && t < over - 1e-9; i++) {
    const k = (trail.at - i + TRAIL) % TRAIL;
    d += trail.d[k];
    t += trail.t[k];
  }
  return t > 0 ? d / t : 0;
}

/** A ring for speedOver, empty. */
export function newTrail() {
  return { d: new Float64Array(TRAIL), t: new Float64Array(TRAIL), at: 0, n: 0 };
}

/**
 * @param {object} ctx   the shared context (player, zombies, events, camera)
 * @param {object} host  the frame of the run (src/campaign/index.js)
 * @returns the part {name: 'squad', build, enter, leave, step, snapshot} and, for the frame of the run:
 *     muster(chapter)  a run begins: the list is sized and everybody stands in their place
 *     fallIn()         the player has been put somewhere (a start at a checkpoint): the
 *                      companions stand at that checkpoint's places at once
 *   For tools and tests:
 *     frame    {x, z}: the way's direction the slots were last laid out by
 *     goals()  [{id, slot, x, z}]: where each companion wants to stand now
 *     tally()  [{id, seconds {slot, sprint, placed}, placed, why {far, lost}, farthest, shortened,
 *              lane, walled, close, crowd, nearest, off, poses, briefest}] for each companion, since
 *              the run was entered:
 *              seconds in each `doing`; times placed, and why; the most metres of path it was
 *              from the player; frames in which the player's place or speed changed while its
 *              body was stepped (never: nothing of it is in the player's collision);
 *              seconds its middle was inside the player's line of fire with a free line; seconds
 *              its middle was inside a solid or it had no way to a player nearer than half the
 *              fields' reach (never: no shut door is passed); seconds nearer than `keep` to the
 *              player, and to another companion; the least metres to the player; the mean
 *              metres from its goal; how often its figure changed its pose, and the fewest
 *              seconds a pose was kept before it changed (null: no pose that began in the run
 *              has ended; a pose the figure was stood in is not counted)
 *     figures() [{id, x, y, z, yaw, pose, speed, lamp}] what was last told of each companion's
 *              figure: the ground under it, the way it faces (the measure of player.yaw), the
 *              pose ('away': not drawn in this step), its speed over the ground, its lamp lit
 *     look     how the companions are drawn (src/campaign/squadlook.js) while a run with
 *              companions is on, else null: lampPlace(i, out), backPlace(i, out) and muzzle(i, out)
 *              give the places of what was last drawn, i in the order of COMPANIONS
 *     lookMs   milliseconds the making of the figures took at the last start that made them
 */
export function createSquad(ctx, host) {
  const S = CONFIG.campaign.squad;
  const F = S.figure;
  const G = S.fight;
  const P = CONFIG.player;
  const player = ctx.player;
  const events = ctx.events;
  const frame = { x: 0, z: -1 };
  const dir = { x: 0, z: 0 };
  const off = { x: 0, z: 0 };
  const at = { x: 0, z: 0 };
  const lane = { along: 0, lat: 0, half: 0 };
  const hunted = [];              // zombie-seconds each survivor has been hunted in this run
  const hunters = [];             // zombies hunting each survivor now
  const bodies = [];              // the companions' bodies, made at the first run that wants them and kept
  const mates = [];               // this run's companions: one record for each body in host.squad after the player
  const byChapter = new Map();    // chapter id -> {body, tables, doorways, things, first, gate}
  const taken = [];               // the goals given out so far in this step
  const last = { x: 0, z: 0 };    // where the player stood a step ago
  let chapter = null;
  let own = null;                 // what build() made for the chapter being played
  let shelter = null;             // the shelter the player stands in now, or null
  let gong = null;                // the Gong-Beater's brain while no goal may lie in its light (walk), or null
  let hold = null;                // the gate whose hold runs with the player on this side of it (holdHere), or null
  let yard = null;                // the places round the bus that will not start, or at the storehouse that stands open (yardHere), or null
  let stood = false;              // everybody was stood somewhere and nobody has taken a step since
  let look = null;                // the companions' figures, while a run with companions is on
  let guns = null;                // their guns (src/campaign/squadguns.js): made at the first run with companions
  const facts = {
    alive: true, down: false, lost: false, waiting: false, target: null, reloading: false, health: 100, boxes: 0, threat: Infinity,
    youDown: false, youHealth: 100, nearestToYou: false, mateDown: false, mateDownFor: 0, giver: false, boxNear: false,
  };
  const muzzle = { x: 0, y: 0, z: 0 };
  let lookMs = 0;                 // what making them took, milliseconds
  let px = 0;
  let pz = 0;
  let offered = false;            // the companions were made known to the use part as things to lift
  // Harm, lifts and medicine among the survivors (src/campaign/squadlife.js).
  const life = createSquadLife(ctx, host, {
    mates,
    grid: () => grid(),
    fieldOf: (k) => (chapter && chapter.fields.bySurvivor[k]) || grid(),
    put: (m) => putBack(m),
    // The owner's decision H-5: with the player in a shelter up the road, whoever or whatever
    // lies outside it is left there. Nobody goes out again past the door the player waits to shut.
    left: (x, z) => !!shelter && !!chapter && shelter.id !== chapter.level.start.zone && !whollyIn(shelter, x, z),
    // Whoever has to run to the bus (to drive, or to get in), or has something to do for the film, sets out for nobody else.
    called: (m) => sent(m) !== null,
    minds: (m, body) => { const film = host.part('film'); return !!film && !!film.minds && film.minds(m.body.id, body); },
  });
  // The bus at the end of a chapter with the yard (src/campaign/bus.js): where it wants a companion now, or null.
  const toBus = (m) => { const bus = host.part('bus'); return bus && bus.wanted ? bus.wanted(m.body.id) : null; };
  // The same of a chapter that plays before a sheet (src/campaign/film.js): the can, the tin, the machine that is minded.
  const toFilm = (m) => { const film = host.part('film'); return film && film.wanted ? film.wanted(m.body.id) : null; };
  const sent = (m) => toBus(m) || toFilm(m);

  function build(c) {
    const level = c.level;
    // Whether somebody sees a body: the road's own test, with a body taken HIDE_SPARE metres wider
    // to each side, so that a place found hidden stays hidden when the watcher takes a step.
    const body = createBodySight(level, CONFIG.campaign.road.body + HIDE_SPARE);
    // Where nobody is asked to stand: on a table (drawn, with no collider) ...
    const pad = P.radius + 0.15;
    const tables = [];
    for (const d of level.dress) {
      if (d.use !== 'table' || !Number.isFinite(d.x) || !Number.isFinite(d.z)) continue;
      const along = d.face === 'e' || d.face === 'w';
      const w = ((along ? d.d : d.w) || 1) / 2 + pad;
      const h = ((along ? d.w : d.d) || 1) / 2 + pad;
      tables.push({ minX: d.x - w, maxX: d.x + w, minZ: d.z - h, maxZ: d.z + h });
    }
    // ... and where the player stands to work a thing: a chain's standing place, an event's box.
    const things = [];
    const way = level.route.filter((p) => !p.optional);
    const endZone = way.length ? way[way.length - 1].zone : null;
    let first = null;               // the shutter the chapter starts behind (as src/campaign/doors.js finds it)
    for (const id of Object.keys(level.doors)) {
      const door = level.doors[id];
      if (!door.chain) continue;
      things.push({ x: door.chain.stand.x, z: door.chain.stand.z });
      if (door.kind === 'shutter' && door.chain.zone === level.start.zone && door.chain.zone !== endZone) first = door;
    }
    for (const e of level.events) if (Number.isFinite(e.x) && Number.isFinite(e.z)) things.push({ x: e.x, z: e.z });
    // ... and in a doorway: whoever stood between a shutter's posts or a gate's leaves would shut
    // the others out, and the gate's hold lasts until everybody is through.
    const doorways = [];
    for (const id of Object.keys(level.doors)) {
      const r = level.doors[id].r;
      if (r) doorways.push({ minX: r[0] - pad, maxX: r[2] + pad, minZ: r[1] - pad, maxZ: r[3] + pad });
    }
    // The gate, as the companions hold it: the way through it, as a unit step, and its posts.
    const gate = level.events.find((e) => e.kind === 'gate' && e.door && level.doors[e.door]) || null;
    byChapter.set(c.id, { body, tables, doorways, things, first, gate: gate ? { r: level.doors[gate.door].r, posts: gate.posts || {}, x: 0, z: 0, face: 0 } : null });
  }

  // ---- what a place is ---------------------------------------------------------------------------

  const grid = () => chapter.fields.bySurvivor[0];

  /** Does an eye at (bx, bz) see a body at (ax, az): a free line over the grid, or any part of the body. */
  function sees(ax, az, bx, bz) {
    return grid().hasLineOfSight(ax, az, bx, bz) || own.body(ax, az, bx, bz);
  }

  /** A table stands there, it is a doorway, or it is where the player stands to work a chain or a box. */
  function kept(x, z) {
    for (const t of own.tables) if (x > t.minX && x < t.maxX && z > t.minZ && z < t.maxZ) return true;
    for (const t of own.doorways) if (x > t.minX && x < t.maxX && z > t.minZ && z < t.maxZ) return true;
    for (const t of own.things) if ((x - t.x) * (x - t.x) + (z - t.z) * (z - t.z) < S.clear * S.clear) return true;
    return false;
  }

  /** A body has room there: no solid is nearer its middle than its radius and a hand (a cell of the grid is wider than that). */
  function roomFor(x, z) {
    const list = chapter.level.colliders;
    const r = P.radius + ROOM;
    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      if (c.solid && c.active !== false && circleIntersectsAABB(x, z, r, c)) return false;
    }
    return true;
  }

  /** A body standing there is inside a zone with all of it, and a hand to spare. */
  function whollyIn(zone, x, z) {
    const r = P.radius + 0.15;
    return !(x < zone.minX + r || x > zone.maxX - r || z < zone.minZ + r || z > zone.maxZ - r);
  }

  /** What a goal must be besides open ground with a free line to the player. */
  function fit(x, z) {
    if (kept(x, z) || !roomFor(x, z) || beyondHold(x, z)) return false;
    if (gong && gong.dodge(x, z)) return false;
    if (shelter && !whollyIn(shelter, x, z)) return false;
    const apart = S.keep + SOFT;
    for (let i = 0; i < taken.length; i++) {
      const dx = x - taken[i].x;
      const dz = z - taken[i].z;
      if (dx * dx + dz * dz < apart * apart) return false;
    }
    return true;
  }

  const open = (x, z) => grid().isWalkable(x, z) && grid().hasLineOfSight(px, pz, x, z) && fit(x, z);

  /** The middle of a body there is inside a solid. */
  function inSolid(x, z) {
    const list = chapter.level.colliders;
    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      if (c.solid && c.active !== false && x > c.minX && x < c.maxX && z > c.minZ && z < c.maxZ) return true;
    }
    return false;
  }

  /** Half the angle the player's view takes in from side to side, with a little to spare. */
  function viewHalf() {
    const cam = ctx.camera;
    const half = cam && cam.fov > 0 && cam.aspect > 0 ? Math.atan(Math.tan((cam.fov * DEG) / 2) * cam.aspect) : VIEW_DEFAULT;
    return (Number.isFinite(half) ? half : VIEW_DEFAULT) + VIEW_SPARE;
  }

  /** Does the player look at a body standing there: inside the view from side to side, and not hidden. */
  function inPlayersView(x, z) {
    const dx = x - px;
    const dz = z - pz;
    const d = Math.hypot(dx, dz);
    if (d < 1e-6) return true;
    const toward = (dx * -Math.sin(player.yaw) + dz * -Math.cos(player.yaw)) / d;
    const half = Math.min(Math.PI, viewHalf() + Math.asin(Math.min(1, P.radius / d)));
    if (toward < Math.cos(half)) return false;
    return sees(x, z, px, pz);
  }

  // ---- the list ----------------------------------------------------------------------------------

  /**
   * The way's direction where the player stands; the last one read where the route's field gives
   * none. The field turns by as much as 40 degrees from one cell to the next at a corner: over
   * `dt` seconds the frame turns toward what was read with FRAME_EASE seconds to its name, so
   * that the slots swing round a corner at a pace feet can follow. Without `dt` (everybody is
   * being stood somewhere) it is what was read.
   */
  function readFrame(dt) {
    const route = chapter.fields.route;
    if (!route.sampleDir(player.pos.x, player.pos.z, dir) || (dir.x === 0 && dir.z === 0)) return;
    const k = dt > 0 && frame.x * dir.x + frame.z * dir.z > -0.5 ? 1 - Math.exp(-dt / FRAME_EASE) : 1;
    const x = frame.x + (dir.x - frame.x) * k;
    const z = frame.z + (dir.z - frame.z) * k;
    const l = Math.hypot(x, z);
    frame.x = l > 1e-6 ? x / l : dir.x;
    frame.z = l > 1e-6 ? z / l : dir.z;
  }

  function newTally() {
    return {
      seconds: { slot: 0, sprint: 0, placed: 0, fight: 0, lift: 0, give: 0, heal: 0, fetch: 0, free: 0, held: 0, down: 0, dead: 0, aboard: 0 },
      placed: 0, why: { far: 0, lost: 0 }, brought: 0, farthest: 0, shortened: 0,
      lane: 0, walled: 0, close: 0, crowd: 0, nearest: Infinity, miss: 0, time: 0, poses: 0, briefest: Infinity,
    };
  }

  /**
   * The places the level gives the companions to wait at, where the player stands now: those of
   * a checkpoint in the room the chapter starts in, or none. At a checkpoint farther up the road
   * nobody waits: there the squad stands in its slots, as it walks, and a start from it begins
   * with nobody running to their place.
   */
  function postsHere() {
    const x = player.pos.x;
    const z = player.pos.z;
    for (const cp of chapter.level.checkpoints) {
      if (!(cp.spawn && cp.spawn.length >= 4 && Math.abs(cp.spawn[0].x - x) < 1e-6 && Math.abs(cp.spawn[0].z - z) < 1e-6)) continue;
      const zone = chapter.level.zoneAt(x, z);
      return zone && zone.id === chapter.level.start.zone ? cp.spawn : null;
    }
    return null;
  }
  const POST = { left: 1, right: 2, rear: 3 };

  /**
   * Everybody stands round the player at once: at the checkpoint's places when the player stands
   * at a checkpoint's own, else in their slots. `fresh`: a run begins, the bodies are whole again.
   */
  function stand(fresh) {
    if (mates.length === 0) return;
    readFrame();
    px = player.pos.x;
    pz = player.pos.z;
    last.x = px;
    last.z = pz;
    shelter = shelterHere();
    hold = fresh ? null : holdHere();         // a run that begins has no hold: the gate's part enters after this
    yard = fresh ? null : yardHere();
    taken.length = 0;
    const posts = postsHere();
    const nav = grid();
    for (const m of mates) {
      const b = m.body;
      if (fresh) { b.reset(); b.aboard = false; }
      // Whoever is on the ground or dead stays where they lie when the others are stood somewhere.
      else if (b.alive === false || b.downed) { taken.push({ x: b.pos.x, z: b.pos.z }); continue; }
      b.vel.set(0, 0, 0);
      b.slot = m.who.slot;
      if (posts) {
        const post = posts[POST[m.who.slot] || 1 + mates.indexOf(m)];
        at.x = post.x;
        at.z = post.z;
      } else {
        offsetOf(m.who.slot);
        slotPlace(nav, px, pz, off.x, off.z, at, fit);
      }
      taken.push({ x: at.x, z: at.z });
      b.pos.set(at.x, 0, at.z);
      b.yaw = Math.atan2(-frame.x, -frame.z);
      m.post.x = at.x;
      m.post.z = at.z;
      m.goal.x = at.x;
      m.goal.z = at.z;
      m.side = m.who.slot === 'left' ? -1 : 1;
      m.run = false;
      m.lead = false;
      m.settled = true;
      m.entering = false;
      m.held = 0;
      m.noPath = 0;
      m.lost = null;
      m.beat = 0;
      m.doing = 'slot';
      m.sprint = false;
      const d = b.drive;
      d.moveX = 0; d.moveY = 0; d.sprint = false;
      m.fresh = true;               // its figure takes its pose and its place at once
      m.away = false;
      m.pose = 'stand';
      m.watch = null;
      m.watchT = 0;
      m.fight = false;
      m.fires = false;
      m.what = 'slot';
      m.busy = null;
      m.late = 0;
      m.posted = false;
    }
    if (guns && fresh) guns.reset();
    if (fresh) life.fresh();
    stood = true;
    present(0, waitingHere());
  }

  /**
   * The survivors of the run that begins: the list is the player and squad.size - 1 companions,
   * and everybody stands in their place. Called by the frame before anything reads the list
   * (the path fields are placed by it, the other parts enter with it).
   */
  function muster(c) {
    chapter = c;
    own = byChapter.get(c.id) || null;
    if (!own) { build(c); own = byChapter.get(c.id); }
    const squad = host.squad;
    const size = Math.max(1, Math.min(1 + COMPANIONS.length, Math.floor(S.size) || 1));
    squad.length = 1;
    mates.length = 0;
    for (let i = 1; i < size; i++) {
      const who = COMPANIONS[i - 1];
      if (!bodies[i - 1]) bodies[i - 1] = createBody(ctx, who);
      squad.push(bodies[i - 1]);
      mates.push({
        who, body: bodies[i - 1], post: { x: 0, z: 0 }, goal: { x: 0, z: 0 }, side: 1, run: false, lead: false, settled: true, entering: false, held: 0,
        noPath: 0, lost: null, beat: 0, doing: 'slot', sprint: false, tally: newTally(),
        // Its gun's share: it fights (the mind's word for this step), and a round leaves its
        // gun in this step.
        fight: false, fires: false,
        // What the mind decided for this step, what of it shows in `doing` ('lift', 'give',
        // 'heal', 'fetch' or null), the seconds a door has waited for it, and what
        // src/campaign/squadlife.js keeps of it.
        // (`posted`: it keeps the place a gate's hold gives it.)
        what: 'slot', busy: null, late: 0, posted: false, care: null,
        // Its figure: the pose and the facing last drawn, where it stood a step ago, whom it
        // watches, and the one record the look is told with (every field there from the start,
        // and written each step: the look reads records of one shape without making garbage).
        // the steps its speed is read over, and the seconds it has kept its pose
        fresh: true, away: false, pose: 'stand', face: 0, was: { x: 0, z: 0 }, watch: null, watchId: -1, watchT: 0,
        trail: newTrail(), kept: Infinity,
        shown: { x: 0, y: 0, z: 0, yaw: 0, pose: 'stand', speed: 0, aim: 0, t: 0, firing: false, lamp: true, snap: true },
      });
    }
    // The figures: made here, at the same point of every start with companions, and for nobody
    // else; kept over a new try of the same run, given back when the run is left (leave()).
    if (look && look.ids.length !== mates.length) { look.dispose(); look = null; }
    if (!look && mates.length > 0 && ctx.scene && ctx.scene.isObject3D) {
      const t0 = host.now ? host.now() : 0;
      look = createSquadLook(ctx, { parent: host.group || ctx.scene, ids: mates.map((m) => m.who.id) });
      lookMs = host.now ? host.now() - t0 : 0;
    }
    // The guns: made with the first run that has companions, and for no run of one (their
    // making draws nothing; their use draws from the game's random source).
    if (mates.length > 0) {
      if (!guns) guns = createSquadGuns(ctx, host);
      guns.muster(mates.map((m) => m.who));
    }
    life.enlist();
    // The companions are things the player's USE can work (a lift), known to the use part once.
    if (!offered && mates.length > 0) {
      const use = host.part('use');
      if (use && typeof use.offer === 'function') { for (const who of COMPANIONS) use.offer(life.thingFor(who.id)); offered = true; }
    }
    hunted.length = 0;
    hunters.length = 0;
    for (let i = 0; i < size; i++) { hunted.push(0); hunters.push(0); }
    // Before the first reading the frame is the way the chapter's start looks.
    const yaw = c.level.start && Number.isFinite(c.level.start.yaw) ? c.level.start.yaw : player.yaw;
    frame.x = -Math.sin(yaw);
    frame.z = -Math.cos(yaw);
    stand(true);
  }

  function fallIn() {
    if (chapter) stand(true);
  }

  /**
   * The run's parts enter, the checkpoint's before this one: everybody stands fresh by now, and a
   * run that starts at a checkpoint beyond the chapter's start gives them what was kept there. At
   * the chapter's start itself they are fresh, whatever is stored.
   */
  function enter() {
    const checkpoint = host.part('checkpoint');
    if (checkpoint && checkpoint.resume && checkpoint.beyond) life.restore(checkpoint.resume.squad);
  }

  function leave() {
    host.squad.length = 1;
    mates.length = 0;
    chapter = null;
    own = null;
    // Nothing of a companion stays in the scene the arena is drawn from.
    if (look) { look.dispose(); look = null; }
  }

  /** The chapter goes for good: nothing of its level is kept. */
  function drop(c) {
    byChapter.delete(c.id);
    shelter = null;
    hold = null;
    yard = null;
  }

  // ---- where each wants to be --------------------------------------------------------------------

  /**
   * A slot's offset from the player, into `off`. In the shelter a chapter ends in, the slots lie
   * ahead of the player instead of behind: the way leads on into the room, and behind the player
   * is the doorway everybody has to come in by, and the chain. In a gate's hold it is the same
   * with the gate for the way: the town comes from behind, and whoever stood there would stand
   * before the player's gun.
   */
  function offsetOf(slot) {
    const f = hold || frame;
    slotOffset(S.slots, slot, f.x, f.z, off);
    if ((hold || (shelter && shelter.id !== chapter.level.start.zone)) && slot !== 'point') {
      const along = off.x * f.x + off.z * f.z;
      off.x -= 2 * along * f.x;
      off.z -= 2 * along * f.z;
    }
    return off;
  }

  /**
   * The gate, while its hold runs and the player is on this side of it; else null. Null too once
   * passing counts and the player stands before the opening to go through: then the companions
   * fall in behind them as on the road. Of the answer: `x`, `z`, a step through the gate; `face`,
   * how far along that step the near side of its leaves lies (shortOf below).
   */
  function holdHere() {
    const part = host.part('gate');
    const clock = part ? part.clock : null;
    const side = part ? part.side : null;
    const G = own ? own.gate : null;
    if (!G || !side || !clock || clock.state !== 'running' || !clock.hold) return null;
    const [x0, z0, x1, z1] = G.r;
    G.x = side.alongX ? 0 : side.sign;
    G.z = side.alongX ? side.sign : 0;
    G.face = side.edge * side.sign - (side.alongX ? z1 - z0 : x1 - x0);
    const before = shortOf(G, px, pz);
    if (before < 0) return null;
    const along = side.alongX ? px : pz;
    const facing = along > (side.alongX ? x0 : z0) && along < (side.alongX ? x1 : z1);
    if (clock.step >= CONFIG.campaign.events.gate.passFrom && facing && before < S.hold.passing) return null;
    return G;
  }

  /**
   * The bus's places, while it is held and the player is by it (src/campaign/bus.js, posts): in the hall nobody keeps
   * one. Or the storehouse's, once its door is up and until the player is through it (src/campaign/film.js, posts).
   */
  function yardHere() {
    const bus = host.part('bus');
    const posts = bus ? bus.posts : null;
    if (posts) return bus.by(px, pz) ? posts : null;
    const film = host.part('film');
    return film ? film.posts : null;
  }
  /** The place of the level's a companion keeps in the hold that runs now, or null. */
  const postOf = (m) => (hold ? hold.posts[m.who.slot] : yard ? yard[m.who.slot] : null) || null;

  /** Metres a place lies short of the gate's leaves; negative: between them, or beyond. */
  const shortOf = (gate, x, z) => gate.face - (x * gate.x + z * gate.z);

  /** Not a place for a companion in a gate's hold: in the gateway, or beyond it. */
  const beyondHold = (x, z) => !!hold && shortOf(hold, x, z) < P.radius;

  /**
   * Who keeps a place of the level's in this step's hold: whoever has one that the player is near
   * enough to and that is free. Settled before anybody's slot is laid out, so that no slot is
   * laid on such a place. At the bus every place on which its clock runs is near enough: with the
   * two at their side whoever stood by the hall's wall, far from every way in, was never
   * touched in the whole hold. At the storehouse it is the same with every place of the ground.
   */
  function settlePosts() {
    for (const m of mates) {
      const p = postOf(m);
      // Once there, it is not left for a step the player takes to and fro.
      const far = p ? Math.hypot(p.x - px, p.z - pz) : 0;
      const near = !hold || far <= S.hold.within + (m.posted ? POST_SLACK : 0);
      m.posted = !!p && far >= S.keep + SOFT && near && grid().isWalkable(p.x, p.z) && fit(p.x, p.z);
      if (m.posted) taken.push(p);
    }
  }

  /** The first room's shutter is down and the player is in that room: the companions wait. */
  function waiting() {
    return !!own.first && own.first.step === 0 && host.run.zone === chapter.level.start.zone;
  }

  /** The same, read off where the player stands: for a start, when the run's record is not written yet. */
  function waitingHere() {
    if (!own || !own.first || own.first.step !== 0) return false;
    const zone = chapter.level.zoneAt(player.pos.x, player.pos.z);
    return !!zone && zone.id === chapter.level.start.zone;
  }

  function quietNow() {
    const road = host.part('road');
    const d = road ? road.director : null;
    return !!d && !d.resting && d.state === 'quiet';
  }

  /** The shelter the player stands in, the whole body: there everybody comes inside. */
  function shelterHere() {
    const zone = chapter.level.zoneAt(px, pz);
    return zone && zone.mood === 'safe' ? zone : null;
  }

  /**
   * The line of fire's share of a goal. `at` holds the place wished for. A place inside the lane
   * is moved out of it sideways, to the side the body is on (the place's own side when the body
   * is not ahead of the gun); where nothing is open beside it, nearer the gun, where the lane is
   * narrower. And a place across the lane from the body is not walked to through the lane: for
   * as long as the aim stays, up to LANE_WAIT seconds, the goal is the place abreast of it on the
   * body's own side, or where the body stands; after that the body crosses. False when the place
   * stays inside the lane: nothing beside it is open.
   */
  function outOfLane(m, dt) {
    const b = m.body;
    const yaw = player.yaw;
    const bodyIn = laneAt(S.lane, px, pz, yaw, b.pos.x, b.pos.z, LANE_PAD, lane);
    const bAlong = lane.along;
    const bLat = lane.lat;
    const goalIn = laneAt(S.lane, px, pz, yaw, at.x, at.z, LANE_PAD, lane);
    const gAlong = lane.along;
    const gLat = lane.lat;
    // Would the straight walk from the body to a place cross the aim ahead of the gun?
    const onAim = !(bAlong > 0) || Math.abs(bLat) <= 0.05;   // the body is on neither side yet
    const cuts = (along, lat) => {
      if (onAim || bLat * lat >= 0) return false;
      const cut = bAlong + (bLat / (bLat - lat)) * (along - bAlong);
      return cut > LANE_FROM && cut < S.lane.length;
    };
    const across = !goalIn && cuts(gAlong, gLat);
    // It waits for the aim to turn, but not for good: a player who stands and aims would keep it
    // from its place (and a gate's hold from ending). After LANE_WAIT seconds it crosses.
    m.held = across ? m.held + dt : 0;
    const cross = m.held > LANE_WAIT;
    if (bodyIn || goalIn || across) {
      const by = cross ? gLat : bAlong > 0 && Math.abs(bLat) > 0.05 ? bLat : Math.abs(gLat) > 0.05 ? gLat : m.side;
      m.side = by < 0 ? -1 : 1;
    }
    const nav = grid();
    if (!(goalIn || (across && !cross)) || !nav.hasLineOfSight(px, pz, at.x, at.z)) return true;
    const ax = -Math.sin(yaw);
    const az = -Math.cos(yaw);
    const tan = Math.tan(S.lane.angle * DEG);
    for (let k = 0; k < LANE_NEARER.length; k++) {
      const along = Math.max(gAlong, 0) * LANE_NEARER[k];
      const out = Math.max(along * tan + LANE_PAD + 0.1, S.keep + SOFT);
      for (let i = 0; i < 2; i++) {
        const lat = (i === 0 ? m.side : -m.side) * out;
        const x = px + ax * along - az * lat;
        const z = pz + az * along + ax * lat;
        if (cuts(along, lat) || !open(x, z)) continue;
        // On the aim itself both sides are as near: the side taken is the one that has room.
        if (onAim) m.side = lat < 0 ? -1 : 1;
        at.x = x;
        at.z = z;
        return true;
      }
    }
    if (!(bAlong > 0)) return false;
    // Nothing open that is not across the lane: the body waits on its own side, outside the lane's
    // edge. Where there is no room for that either (a lane between two rows of stalls, and the
    // player aims back down it), it does not stand in the line of fire: it comes on to a place
    // behind the gun, which is the shortest way out.
    const lat = m.side * Math.max(Math.abs(bLat), bAlong * tan + LANE_PAD + 0.1);
    let x = px + ax * bAlong - az * lat;
    let z = pz + az * bAlong + ax * lat;
    let there = nav.isWalkable(x, z) && roomFor(x, z) && !beyondHold(x, z);
    if (!there) {
      x = px - ax * ROUND;
      z = pz - az * ROUND;
      there = open(x, z);
    }
    // Nor there (the player stands in a corner and aims along the wall the body stands at): in the
    // line of fire already, it steps through it to the other side, and does not stay in it.
    if (!there && bodyIn) {
      x = px + ax * bAlong + az * lat;
      z = pz + az * bAlong - ax * lat;
      there = open(x, z);
      if (there) m.side = -m.side;
    }
    at.x = there ? x : b.pos.x;
    at.z = there ? z : b.pos.z;
    return true;
  }

  /** The goal of one companion for this step: its post or its slot, made free and taken out of the line of fire. */
  function aimFor(m, dt, wait, quiet, running) {
    const b = m.body;
    // Nobody leads a player who runs: the one ahead cannot stay ahead of them.
    m.lead = !wait && quiet && !!m.who.quiet && !running;
    b.slot = m.lead ? m.who.quiet : m.who.slot;
    for (;;) {
      if (wait) {
        at.x = m.post.x;
        at.z = m.post.z;
      } else {
        const p = m.posted ? postOf(m) : null;
        if (p) { at.x = p.x; at.z = p.z; } else {
          offsetOf(b.slot);
          slotPlace(grid(), px, pz, off.x, off.z, at, fit);
        }
      }
      // Inside first: while the player stands in a shelter, whoever is not yet wholly inside it
      // comes in by the straight way, whatever the gun points at (the last shutter waits for them).
      m.entering = !!shelter && !wait && !whollyIn(shelter, b.pos.x, b.pos.z);
      // Whoever would lead from inside the line of fire walks beside the player instead.
      if (m.entering || outOfLane(m, dt) || wait || b.slot === m.who.slot) break;
      b.slot = m.who.slot;
    }
    m.goal.x = at.x;
    m.goal.z = at.z;
    taken.push(m.goal);
  }

  // ---- the placing -------------------------------------------------------------------------------

  /** Does any living survivor but `m` see a body standing there. */
  function seenByAnybody(x, z, m) {
    const squad = host.squad;
    for (let i = 0; i < squad.length; i++) {
      const s = squad[i];
      if (s === m.body || s.alive === false) continue;
      if (sees(x, z, s.pos.x, s.pos.z)) return true;
    }
    return false;
  }

  const cells = [];
  /** The nearest cell placeBand metres of path behind the player that nobody sees, or null. */
  function hiddenBehind(m) {
    const level = chapter.level;
    const nav = grid();
    const route = chapter.fields.route;
    const size = level.grid.cellSize;
    const B = level.bounds;
    const lo = S.placeBand[0];
    const hi = S.placeBand[1];
    const left = route.distanceTo(px, pz);
    if (!Number.isFinite(left)) return null;
    cells.length = 0;
    const c0 = Math.floor((px - hi - B.minX) / size);
    const c1 = Math.floor((px + hi - B.minX) / size);
    const r0 = Math.floor((pz - hi - B.minZ) / size);
    const r1 = Math.floor((pz + hi - B.minZ) / size);
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        const x = B.minX + (c + 0.5) * size;
        const z = B.minZ + (r + 0.5) * size;
        if (!nav.isWalkable(x, z) || kept(x, z)) continue;
        const d = nav.distanceTo(x, z);
        if (!(d >= lo && d <= hi)) continue;
        // Behind: farther from the chapter's end than the player, and not ahead of them as the
        // way lies there (a side street a little up the road is not behind: who came back out of
        // it would come into the player's line of fire).
        if (!(route.distanceTo(x, z) > left) || (x - px) * frame.x + (z - pz) * frame.z > 0) continue;
        cells.push({ x, z, d });
      }
    }
    cells.sort((a, b) => a.d - b.d || a.z - b.z || a.x - b.x);
    for (const cell of cells) if (!seenByAnybody(cell.x, cell.z, m)) return cell;
    return null;
  }

  /** A companion that has lost the squad is put back, when that can be done unseen. True when it was. */
  function place(m) {
    const b = m.body;
    if (inPlayersView(b.pos.x, b.pos.z)) return false;
    const cell = hiddenBehind(m);
    if (!cell) return false;
    const from = { x: b.pos.x, z: b.pos.z };
    b.pos.set(cell.x, 0, cell.z);
    b.vel.set(0, 0, 0);
    b.yaw = Math.atan2(-frame.x, -frame.z);
    const d = b.drive;
    d.moveX = 0; d.moveY = 0; d.sprint = false;
    m.tally.placed += 1;
    m.tally.why[m.lost] += 1;
    events.emit('campaign:squad:placed', { who: b.id, why: m.lost, x: cell.x, z: cell.z, metres: cell.d, from });
    m.noPath = 0;
    m.lost = null;
    m.run = true;
    m.settled = false;
    return true;
  }

  // ---- the walk ----------------------------------------------------------------------------------

  const via = { x: 0, z: 0 };
  /**
   * Somebody stands between a body and its goal: the straight walk would pass them nearer than
   * `keep` and a little. Writes into `via` a place beside them, ROUND metres from their middle,
   * on the side the walk passes them already (round the player: on the side that is not across
   * their line of fire), or on the other where that one has no room; the body walks there first,
   * and so round them. False: nobody is in between, or neither side has room.
   */
  function wayRound(m, bx, bz) {
    const squad = host.squad;
    const b = m.body;
    const nav = grid();
    const dx = m.goal.x - bx;
    const dz = m.goal.z - bz;
    const l2 = dx * dx + dz * dz;
    if (l2 < 1e-6) return false;
    const near = S.keep + SOFT;
    let who = null;
    let first = 1;
    for (let i = 0; i < squad.length; i++) {
      const o = squad[i];
      if (o === b || o.alive === false) continue;
      const t = ((o.pos.x - bx) * dx + (o.pos.z - bz) * dz) / l2;
      if (t <= 0 || t >= first) continue;                  // behind the body, beyond the goal, or beyond somebody nearer
      const cx = bx + dx * t - o.pos.x;
      const cz = bz + dz * t - o.pos.z;
      if (cx * cx + cz * cz >= near * near) continue;
      who = o;
      first = t;
    }
    if (!who) return false;
    let sx = bx + dx * first - who.pos.x;                  // from them to where the walk passes them
    let sz = bz + dz * first - who.pos.z;
    let d = Math.hypot(sx, sz);
    if (d < 1e-3) { const l = Math.sqrt(l2); sx = (-dz / l) * m.side; sz = (dx / l) * m.side; d = 1; }
    // Round the player, from before their gun: on the side of the aim the body is on already. The
    // other side lies through the line of fire, which would send it back at every step.
    let turn = 1;
    if (who === player) {
      laneAt(S.lane, px, pz, player.yaw, bx, bz, 0, lane);
      if (lane.along > 0 && lane.lat * (sx * Math.cos(player.yaw) - sz * Math.sin(player.yaw)) < 0) turn = -1;
    }
    for (let k = 0; k < 2; k++) {
      const sign = k === 0 ? turn : -turn;
      const x = who.pos.x + (sx / d) * ROUND * sign;
      const z = who.pos.z + (sz / d) * ROUND * sign;
      if (!nav.isWalkable(x, z) || !roomFor(x, z) || !nav.hasLineOfSight(bx, bz, x, z)) continue;
      via.x = x;
      via.z = z;
      return true;
    }
    return false;
  }

  /** One companion's step: where it goes, how fast, and its body moved. */
  function drive(m, dt, hvx, hvz, wait) {
    const b = m.body;
    const t = m.tally;
    const nav = grid();
    const bx = b.pos.x;
    const bz = b.pos.z;
    const d = b.drive;

    // Dead, it lies where it fell. On the ground it crawls toward the player, by the straight
    // line where that is free and else by the player's field, and lies still while it is lifted.
    // (Nor does anything of somebody who is in the bus.)
    if (b.aboard) { m.sprint = false; m.lost = null; m.doing = 'aboard'; t.seconds.aboard += dt; return; }
    if (b.alive === false) { d.moveX = 0; d.moveY = 0; d.sprint = false; m.sprint = false; m.lost = null; m.doing = 'dead'; t.seconds.dead += dt; return; }
    if (b.downed) {
      d.moveX = 0; d.moveY = 0; d.sprint = false;
      const gap = Math.hypot(px - bx, pz - bz);
      if (gap > S.crawlTo && !life.held(m)) {
        let ux = 0;
        let uz = 0;
        if (nav.hasLineOfSight(bx, bz, px, pz)) { ux = (px - bx) / gap; uz = (pz - bz) / gap; } else if (nav.sampleDir(bx, bz, dir)) { ux = dir.x; uz = dir.z; }
        if (ux !== 0 || uz !== 0) { b.yaw = Math.atan2(-ux, -uz); d.moveY = 1; }
      }
      b.update(dt);
      m.sprint = false;
      m.lost = null;
      m.doing = 'down';
      t.seconds.down += dt;
      return;
    }

    // The Mole has it by the legs: it stays where it is, however far the player goes, and fires or
    // uses a box where it stands. (Nor is it put beside the player for being far: it has not lost its way.)
    if (b.held === true) {
      d.moveX = 0; d.moveY = 0; d.sprint = false;
      b.update(dt);
      m.sprint = false;
      m.lost = null;
      m.settled = false;
      m.doing = 'held';
      t.seconds.held += dt;
      return;
    }

    // How far it is from the player by the way, and whether it has lost the squad.
    const metres = nav.distanceTo(bx, bz);
    const way = Number.isFinite(metres);
    if (way) { m.noPath = 0; if (metres > t.farthest) t.farthest = metres; } else m.noPath += dt;
    // (Whoever keeps the bus or the storehouse's door is where they should be, however far the player has gone from it; and so is who minds the machine.)
    m.lost = toFilm(m) ? null : way && metres > S.placeBeyond && !(yard && m.posted) ? 'far' : m.noPath >= S.placeAfter ? 'lost' : null;
    if (m.lost) {
      m.beat -= dt;
      if (m.beat <= 0) {
        m.beat = PLACE_BEAT;
        if (place(m)) { m.doing = 'placed'; m.sprint = false; m.away = true; t.seconds.placed += dt; return; }
      }
    } else m.beat = 0;

    // Toward the goal: straight while the line is free, else along the player's own field. The
    // speed is the player's own and what closes the metres left; it runs when the player does,
    // when it has fallen behind its goal, and when the way to the player is long.
    const pace = Math.hypot(hvx, hvz);
    const E = (m.care ? m.care.errand : null) || sent(m);
    let vx = 0;
    let vz = 0;
    let e = 0;
    if (E) {
      // An errand (somebody to lift, a box to bring or to fetch): to the place it leads to, by
      // the straight line where that is free, else by the field that leads to whoever it is for.
      const ex = E.x - bx;
      const ez = E.z - bz;
      const far = Math.hypot(ex, ez);
      m.run = E.run && far > RUN_UNTIL;
      m.settled = false;
      if (far > ERRAND_AT) {
        const most = E.run ? P.sprintSpeed : P.walkSpeed + S.brisk;
        const lead = E.nav ? E.nav : E.door ? chapter.fields.route : E.k >= 0 ? life.fieldTo(E.k) : nav;      // (the way ends at the bus's door)
        if (nav.hasLineOfSight(bx, bz, E.x, E.z)) {
          const fast = Math.min(most, far * GAIN + (E.k === 0 ? pace : 0));
          vx = (ex / far) * fast;
          vz = (ez / far) * fast;
        } else if (lead.sampleDir(bx, bz, dir) && (dir.x !== 0 || dir.z !== 0)) {
          vx = dir.x * most;
          vz = dir.z * most;
        }
      }
    } else {
    const ex = m.goal.x - bx;
    const ez = m.goal.z - bz;
    e = Math.hypot(ex, ez);
    // A place kept in a gate's hold stands still while the player moves: nothing of their speed is in the walk to it.
    const hx = m.posted ? 0 : hvx;
    const hz = m.posted ? 0 : hvz;
    const gait = m.posted ? 0 : pace;
    // Fallen behind: the metres its goal lies ahead of it the way the player goes; while the
    // player stands, and while it waits at its post, the metres to it. A goal that has moved to
    // the side of a walking player (a slot that is not free any more, the line of fire) is
    // stepped to, not run to: a run of a third of a second for every side step is a figure that
    // twitches.
    const behind = !wait && gait > MOVING ? (ex * hx + ez * hz) / gait : e;
    if ((way && metres > S.sprintBeyond && !m.posted) || behind > S.catchUp || gait > P.walkSpeed + 0.3) m.run = true;
    else if (e < RUN_UNTIL) m.run = false;
    let straight = false;           // it walks straight to its goal, carried along with the player
    if (e > START_BEYOND && wayRound(m, bx, bz)) {
      // Round whoever stands in between, as fast as the goal is walked to.
      m.settled = false;
      const wx = via.x - bx;
      const wz = via.z - bz;
      const w = Math.hypot(wx, wz);
      const fast = Math.hypot(hx + ex * GAIN, hz + ez * GAIN);
      if (w > 1e-6) { vx = (wx / w) * fast; vz = (wz / w) * fast; }
    } else if (e > 1e-6 && nav.hasLineOfSight(bx, bz, m.goal.x, m.goal.z)) {
      if (m.settled && e > START_BEYOND) m.settled = false;
      if (!m.settled && e < STOP_WITHIN && gait < 0.3) m.settled = true;
      if (!m.settled) { vx = hx + ex * GAIN; vz = hz + ez * GAIN; straight = true; }
    } else if (e > 1e-6 && (m.posted && (hold ? shortOf(hold, bx, bz) > ROUTE_UNTIL : yard) ? chapter.fields.route : nav).sampleDir(bx, bz, dir)) {
      // (To a place beside the gate by the way that leads to the gate, not by the way to the
      // player; but by that one from the gateway and beyond, where the way leads on up the road.
      // To a place at the bus or the storehouse by the chapter's way too: it ends at the door.)
      m.settled = false;
      vx = dir.x * P.sprintSpeed;
      vz = dir.z * P.sprintSpeed;
    }
    // Not running, it may still walk a little faster than the player walks (`brisk`), and so
    // closes on a place it has fallen behind while the player walks on: with the walking speed
    // and nothing more it would stay behind until it was catchUp metres off, then run a metre,
    // and so on in bursts. The brisk walk stays under the speed its figure is drawn sprinting from.
    const top = m.run ? P.sprintSpeed : P.walkSpeed + S.brisk;
    const wish = Math.hypot(vx, vz);
    if (wish > top) {
      // Walking, it keeps the player's pace and closes on its goal with what the brisk walk
      // leaves over that: the largest share k of what it wants to close with which the whole,
      // the player's speed and k times the closing, is no faster than `top`. (The whole merely
      // made slower would step to the side at the cost of the pace, and fall behind by it.)
      let k = -1;
      if (straight && !m.run && gait <= top) {
        const cx = ex * GAIN;
        const cz = ez * GAIN;
        const cc = cx * cx + cz * cz;
        const hc = hx * cx + hz * cz;
        k = cc > 1e-9 ? (-hc + Math.sqrt(Math.max(0, hc * hc - cc * (gait * gait - top * top)))) / cc : -1;
        if (k >= 0 && k < 1) { vx = hx + cx * k; vz = hz + cz * k; }
      }
      if (!(k >= 0 && k < 1)) { vx *= top / wish; vz *= top / wish; }
    }
    }
    let pressed = false;            // something of the three rules below moves the body

    // Away from anybody nearer than `keep` and a little, the player first: nothing of the walk
    // closes on them, and the body draws off.
    // One who lifts gives way to the player alone, and one who comes to lift is not held off by
    // whoever else lies there. Of two on the ground side by side each has somebody beside them,
    // nearer to one another than `keep` asks: pressed apart, the one took the other out of reach of
    // whom they lifted, by turns, until the bars had run out.
    const squad = host.squad;
    for (let i = 0; i < squad.length; i++) {
      const o = squad[i];
      // (Not from whom it has come to: it stands beside them.)
      if (o === b || o.alive === false || (E && E.body === o)) continue;
      let nx = bx - o.pos.x;
      let nz = bz - o.pos.z;
      let gap = Math.hypot(nx, nz);
      if (i === 0 && gap < t.nearest) t.nearest = gap;
      if (gap < S.keep) { if (i === 0) t.close += dt; else t.crowd += dt; }
      if (gap >= S.keep + SOFT || (i > 0 && !life.gives(m, o))) continue;
      if (gap < 1e-4) { nx = m.side; nz = 0.3 * (squad.indexOf(b) - 2); gap = Math.hypot(nx, nz); }
      nx /= gap;
      nz /= gap;
      const ovx = i === 0 ? hvx : o.vel.x;
      const ovz = i === 0 ? hvz : o.vel.z;
      const closing = (vx - ovx) * nx + (vz - ovz) * nz;
      const off = ((S.keep + SOFT - gap) / SOFT) * P.walkSpeed - Math.min(closing, 0);
      vx += nx * off;
      vz += nz * off;
      pressed = true;
    }

    // Out of the player's way: where the player, walking on as they do, would come nearer than
    // that within AHEAD seconds, the body steps aside before they are there.
    const rvx = hvx - b.vel.x;
    const rvz = hvz - b.vel.z;
    const nearing = rvx * rvx + rvz * rvz;
    if (pace > 0.5 && nearing > 0.25 && !player.downed) {  // a player who stands is in nobody's way: `keep` is enough
      const rx = bx - px;
      const rz = bz - pz;
      const when = (rx * rvx + rz * rvz) / nearing;
      if (when > 0 && when < AHEAD) {
        let sx = rx - rvx * when;                          // from the player to the body when they are nearest
        let sz = rz - rvz * when;
        const miss = Math.hypot(sx, sz);
        if (miss < S.keep + SOFT) {
          if (miss < 1e-3) { sx = -rvz * m.side; sz = rvx * m.side; }
          const n = Math.hypot(sx, sz);
          const push = (1 - miss / (S.keep + SOFT)) * P.sprintSpeed;
          vx += (sx / n) * push;
          vz += (sz / n) * push;
          pressed = true;
        }
      }
    }

    // Out of the line of fire: inside the lane's edge nothing of the walk goes inward, and the
    // body steps out sideways at walking speed at least.
    const yaw = player.yaw;
    if (laneAt(S.lane, px, pz, yaw, bx, bz, LANE_PAD, lane) && nav.hasLineOfSight(px, pz, bx, bz)) {
      if (Math.abs(lane.lat) < lane.half) t.lane += dt;
    }
    if (!m.entering && !E && laneAt(S.lane, px, pz, yaw, bx, bz, LANE_PAD, lane) && nav.hasLineOfSight(px, pz, bx, bz)) {
      const rx = Math.cos(yaw);                            // right of the aim is (cos yaw, -sin yaw)
      const rz = -Math.sin(yaw);
      const sideways = vx * rx + vz * rz;
      const more = Math.max(sideways * m.side, P.walkSpeed) * m.side - sideways;
      vx += more * rx;
      vz += more * rz;
      pressed = true;
    }

    if (pressed) m.settled = false;                        // moved off its place, it walks back to it

    // The keys: (moveX, moveY) in the body's own frame, as a player's are. A body that runs
    // looks where it goes (a sprint is forward); one that walks turns toward it.
    const speed = Math.hypot(vx, vz);
    let sprint = false;             // the body's sprint key: without it a body is no faster than a walk
    if (speed > 0.05) {
      sprint = speed > P.walkSpeed * 1.02;
      const amount = Math.min(1, speed / (sprint ? P.sprintSpeed : P.walkSpeed));
      const want = Math.atan2(-vx, -vz);
      const turn = angleDelta(b.yaw, want);
      b.yaw = sprint || Math.abs(turn) <= TURN * dt ? want : b.yaw + Math.sign(turn) * TURN * dt;
      const sin = Math.sin(b.yaw);
      const cos = Math.cos(b.yaw);
      const ux = vx / speed;
      const uz = vz / speed;
      d.moveX = (cos * ux - sin * uz) * amount;
      d.moveY = (-sin * ux - cos * uz) * amount;
    } else {
      d.moveX = 0;
      d.moveY = 0;
    }
    d.sprint = sprint;

    // The body moves; and the player's own place and speed are as they were.
    const hx = player.pos.x;
    const hz = player.pos.z;
    const hv = player.vel;
    const hvx0 = hv ? hv.x : 0;
    const hvz0 = hv ? hv.z : 0;
    // Its breath is kept whole: it runs at the player's own speed, but having to run more than
    // the player does (to catch up, to step aside) it would be out of breath first, and fall
    // behind a player who runs.
    b.stamina = b.maxStamina;
    b.update(dt);
    if (player.pos.x !== hx || player.pos.z !== hz || (hv && (hv.x !== hvx0 || hv.z !== hvz0))) t.shortened += 1;

    // It sprints when it goes faster than the brisk walk: to catch up, or pressed out of somebody's way.
    m.sprint = sprint && speed > (P.walkSpeed + S.brisk) * 1.02;
    m.doing = m.lost ? 'placed' : m.busy ? m.busy : m.sprint ? 'sprint' : m.fight ? 'fight' : 'slot';
    t.seconds[m.doing] += dt;
    t.miss += e * dt;
    t.time += dt;
    if (inSolid(b.pos.x, b.pos.z) || (m.noPath > STALE && Math.hypot(bx - px, bz - pz) < CONFIG.campaign.fields.reach / 2)) t.walled += dt;
  }

  /** Every companion's step. */
  function walk(dt) {
    px = player.pos.x;
    pz = player.pos.z;
    readFrame(dt);
    // How the player moves, read off their place: a goal that is carried along is followed at that speed.
    const hvx = (px - last.x) / dt;
    const hvz = (pz - last.z) / dt;
    const jumped = Math.hypot(px - last.x, pz - last.z) > JUMP;
    last.x = px;
    last.z = pz;
    shelter = shelterHere();
    hold = holdHere();
    yard = yardHere();
    const wait = waiting();
    // Nobody walks JUMP metres in a step: the player has been put somewhere (a tool does that; in
    // play only a start at a checkpoint, which calls fallIn). The squad is put there with them.
    if (jumped && !wait) { stand(false); chapter.fields.place(host.squad); return; }
    // The Gong-Beater walks its round (src/campaign/special/gong.js): while it is near and has not turned
    // its back nobody goes ahead of the player, and no place is taken that its light falls on.
    // (With the player in its light themselves nobody is hidden any more, and everybody keeps their place.)
    const brain = ctx.zombieBrains ? ctx.zombieBrains.gong : null;
    gong = brain && brain.dodge && !brain.dodge(px, pz) ? brain : null;       // (a test's own brain knows of no light)
    const quiet = !wait && !(brain && brain.near && brain.near()) && quietNow();
    taken.length = 0;
    const running = Math.hypot(hvx, hvz) > P.walkSpeed + 0.3;
    // The first step after everybody was stood somewhere (a start from a checkpoint up the road,
    // a player moved by a tool): whoever leads from here stands at the point at once. Stood in
    // its slot at the player's side it would begin every such start with a run of six metres.
    // (And nobody has a line of fire to wait at yet: the place asked for is the place to be.)
    if (stood) for (const m of mates) m.held = LANE_WAIT;
    settlePosts();
    for (const m of mates) aimFor(m, dt, wait, quiet, running);
    if (stood) {
      stood = false;
      let moved = false;
      for (const m of mates) {
        const b = m.body;
        const g = m.goal;
        if (!m.lead || b.slot !== m.who.quiet || b.slot === m.who.slot) continue;
        if (!grid().isWalkable(g.x, g.z) || !roomFor(g.x, g.z) || Math.hypot(g.x - px, g.z - pz) < S.keep) continue;
        b.pos.set(g.x, 0, g.z);
        b.vel.set(0, 0, 0);
        m.fresh = true;
        moved = true;
      }
      if (moved) chapter.fields.place(host.squad);
    }
    life.begin(dt);
    if (guns) for (let i = 0; i < mates.length; i++) mind(mates[i], i, dt, wait);
    for (const m of mates) drive(m, dt, hvx, hvz, wait);
    doors(dt, wait);
    // Does a round leave in this step: never from somebody who sprints, and only when the
    // figure has turned to the target and, standing, has brought the gun up (a walking figure
    // fires as it walks: the squad's walk is not left for a shot). The figure is told (the
    // flash, the kick) and then the round is fired from where the figure's muzzle is.
    if (guns) {
      for (let i = 0; i < mates.length; i++) {
        const m = mates[i];
        const b = m.body;
        const z = guns.of(i).target;
        const up = !!z && (m.pose === 'aim' || m.pose === 'fire' || m.pose === 'walk')
          && Math.abs(angleDelta(m.face, Math.atan2(b.pos.x - z.pos.x, b.pos.z - z.pos.z))) < FACED;
        m.fires = m.fight && guns.trigger(i, !m.sprint, up);
      }
    }
    present(dt, wait);
    if (guns) {
      for (let i = 0; i < mates.length; i++) {
        if (!mates[i].fires) continue;
        mates[i].fires = false;
        guns.shoot(i, look ? look.muzzle(i, muzzle) : null);
      }
    }
  }

  /** What one companion does in this step (src/campaign/squadmind.js), after its gun has looked for a target. */
  function mind(m, i, dt, wait) {
    const b = m.body;
    const able = b.alive !== false && !b.downed && !m.lost;
    const g = guns.think(i, dt, able);
    facts.alive = b.alive !== false;
    facts.down = !!b.downed;
    facts.lost = !!m.lost;
    facts.waiting = wait;
    facts.target = g.target;
    facts.reloading = g.reloading > 0;
    m.what = decide(life.facts(m, facts));
    // On the run to the bus nobody stops for a box, their own or another's.
    if ((m.what === 'give' || m.what === 'heal' || m.what === 'fetch') && sent(m)) m.what = facts.target ? 'fight' : 'slot';
    m.fight = m.what === 'fight';
    m.busy = life.act(m, m.what, dt);
  }

  // ---- no door waits long (H-5) ------------------------------------------------------------------

  /**
   * Somebody a door waits for is put beside the player: at its goal when that passes `ok`, else
   * at the nearest open place round the player that does. True when it was.
   */
  function bringIn(m, ok) {
    const b = m.body;
    const nav = grid();
    const free = (x, z) => nav.isWalkable(x, z) && nav.hasLineOfSight(px, pz, x, z) && roomFor(x, z) && !kept(x, z)
      && Math.hypot(x - px, z - pz) >= S.keep && ok(x, z);
    let found = free(m.goal.x, m.goal.z);
    at.x = m.goal.x;
    at.z = m.goal.z;
    const turn = Math.atan2(frame.x, frame.z);
    for (let r = 0; r < BRING.length && !found; r++) {
      for (let k = 0; k < RING_STEPS && !found; k++) {
        const a = turn + (k * 2 * Math.PI) / RING_STEPS;
        at.x = px + Math.sin(a) * BRING[r];
        at.z = pz + Math.cos(a) * BRING[r];
        found = free(at.x, at.z);
        // Not on top of somebody who stands there already.
        for (const o of host.squad) if (found && o !== b && o.alive !== false && Math.hypot(o.pos.x - at.x, o.pos.z - at.z) < S.keep) found = false;
      }
    }
    if (!found) return false;
    const from = { x: b.pos.x, z: b.pos.z };
    b.pos.set(at.x, 0, at.z);
    b.vel.set(0, 0, 0);
    const d = b.drive;
    d.moveX = 0; d.moveY = 0; d.sprint = false;
    m.fresh = true;
    m.settled = false;
    m.noPath = 0;
    m.lost = null;
    m.tally.brought += 1;
    events.emit('campaign:squad:placed', { who: b.id, why: 'door', x: at.x, z: at.z, metres: Math.hypot(at.x - px, at.z - pz), from });
    return true;
  }

  /**
   * A door or a hold waits only for companions who are on their feet, and for none of them
   * longer than squad.doorWait seconds: whoever is still outside the shelter the player stands
   * in, or on the near side of a gate the player is through, is then put beside the player.
   */
  function doors(dt, wait) {
    const gate = host.part('gate');
    const side = gate ? gate.side : null;
    const clock = gate ? gate.clock : null;
    const passFrom = CONFIG.campaign.events.gate.passFrom;
    const holds = !!side && !!clock && clock.state !== 'idle' && (clock.state === 'over' || clock.step >= passFrom);
    const across = (x, z) => ((side.alongX ? z : x) - side.edge) * side.sign >= P.radius;
    const through = holds && across(px, pz);
    const room = !wait && shelter && shelter.id !== chapter.level.start.zone ? shelter : null;
    const inside = (x, z) => whollyIn(room, x, z);
    for (const m of mates) {
      const b = m.body;
      let ok = null;
      // (Nor is somebody called in who is at work for the film: a shutter waits for its generator.)
      if (b.alive !== false && !b.downed && !toFilm(m)) {
        if (room && !whollyIn(room, b.pos.x, b.pos.z)) ok = inside;
        else if (through && !across(b.pos.x, b.pos.z)) ok = across;
      }
      if (!ok) { m.late = 0; continue; }
      m.late += dt;
      if (m.late >= S.doorWait && bringIn(m, ok)) m.late = 0;
    }
  }

  /** A companion who is back (a checkpoint was passed) is put where nobody sees them, or else in their slot. */
  function putBack(m) {
    const b = m.body;
    px = player.pos.x;
    pz = player.pos.z;
    const cell = hiddenBehind(m);
    if (cell) { at.x = cell.x; at.z = cell.z; } else { offsetOf(m.who.slot); slotPlace(grid(), px, pz, off.x, off.z, at, fit); }
    b.pos.set(at.x, 0, at.z);
    b.vel.set(0, 0, 0);
    b.yaw = Math.atan2(-frame.x, -frame.z);
    const d = b.drive;
    d.moveX = 0; d.moveY = 0; d.sprint = false;
    m.away = true;
    m.noPath = 0;
    m.lost = null;
    m.run = true;
    m.settled = false;
    m.late = 0;
  }

  // ---- in the bus ---------------------------------------------------------------------------------

  const mateOf = (id) => mates.find((m) => m.body.id === id) || null;

  /**
   * A companion on their feet gets into the bus (src/campaign/bus.js says who and when): out of the
   * yard. Their body is `aboard` and not `alive`: everything that asks who is about (the horde, the
   * lines of fire, the doors, the talk) leaves them out as it leaves out the dead, and their record
   * among the survivors stays that of somebody on their feet. True when they are in.
   */
  function board(id) {
    const m = mateOf(id);
    if (!m || m.body.aboard || m.body.alive === false || m.body.downed) return false;
    const b = m.body;
    const V = host.part('bus').seat;
    life.rest(m);
    b.aboard = true;
    b.alive = false;
    b.pos.set(V.x, 0, V.z - 1.3);          // at the wheel, behind the door's step
    b.vel.set(0, 0, 0);
    const d = b.drive;
    d.moveX = 0; d.moveY = 0; d.sprint = false;
    m.fight = false;
    m.fires = false;
    m.busy = null;
    m.late = 0;
    return true;
  }

  /** And out again, at (x, z), with the moment in which nothing harms them that a lift gives. */
  function alight(id, x, z) {
    const m = mateOf(id);
    if (!m || !m.body.aboard) return false;
    const b = m.body;
    b.aboard = false;
    b.alive = true;
    b.pos.set(x, 0, z);
    b.vel.set(0, 0, 0);
    b.spared = CONFIG.campaign.rules.stand.grace;
    m.fresh = true;
    m.settled = false;
    m.noPath = 0;
    m.lost = null;
    return true;
  }

  /** Who has arrived when the chapter ends: the player, and every companion who is alive and on their feet or lies inside the last room. */
  function arrived() {
    const out = ['you'];
    // At the bus it is who is in it.
    const bus = host.part('bus');
    if (bus && bus.left) { for (const m of mates) if (m.body.aboard) out.push(m.body.id); return out; }
    const level = chapter ? chapter.level : null;
    const way = level ? level.route.filter((p) => !p.optional) : [];
    const end = way.length ? level.zoneAt(way[way.length - 1].x, way[way.length - 1].z) : null;
    for (const m of mates) {
      const b = m.body;
      if (b.alive === false) continue;
      if (b.downed && !(end && whollyIn(end, b.pos.x, b.pos.z))) continue;
      out.push(b.id);
    }
    return out;
  }

  // ---- what is drawn ------------------------------------------------------------------------------

  /**
   * Whom a standing companion turns to: the nearest awake infected within `watch` metres that it
   * has a free line to on the path grid, looked for every `watchEvery` seconds and kept in
   * between for as long as it lives. Null: nobody.
   */
  function watchFor(m, dt) {
    const b = m.body;
    const w = m.watch;
    // The horde hands a record out again: the id tells whether it is still the one that was seen.
    if (w && (!w.alive || w.dormant || isShy(w) || w.id !== m.watchId)) m.watch = null;
    m.watchT -= dt;
    if (m.watchT > 0) return m.watch;
    m.watchT = F.watchEvery;
    m.watch = null;
    const list = ctx.zombies ? ctx.zombies.list : null;
    if (!list) return null;
    const nav = grid();
    let best = F.watch * F.watch;
    for (let i = 0; i < list.length; i++) {
      const z = list[i];
      if (!z.alive || z.dormant || isShy(z)) continue;
      const dx = z.pos.x - b.pos.x;
      const dz = z.pos.z - b.pos.z;
      const d = dx * dx + dz * dz;
      if (d >= best || !nav.hasLineOfSight(b.pos.x, b.pos.z, z.pos.x, z.pos.z)) continue;
      best = d;
      m.watch = z;
      m.watchId = z.id;
    }
    return m.watch;
  }

  /**
   * Every companion's figure for this step: where it stands, its pose, the way it faces, its
   * lamp. `dt` 0: everybody has just been stood somewhere. `wait`: they wait in the first room.
   */
  function present(dt, wait) {
    const t = host.run.time;
    for (let i = 0; i < mates.length; i++) {
      const m = mates[i];
      const b = m.body;
      const s = m.shown;
      // Put somewhere in this step: not drawn in it, and from the next step on drawn where it is.
      // (In the bus: not drawn at all.)
      if (m.away || b.aboard) {
        m.away = false;
        m.fresh = true;
        m.pose = 'stand';
        m.watch = null;
        m.fires = false;
        m.was.x = b.pos.x;
        m.was.z = b.pos.z;
        s.x = b.pos.x; s.y = b.pos.y; s.z = b.pos.z; s.yaw = m.face; s.pose = 'away'; s.speed = 0; s.t = t; s.snap = true;
        if (look) look.set(i, s);
        continue;
      }
      // Its speed is the ground it has covered: feet that are stopped by a wall do not stride.
      const metres = m.fresh || !(dt > 0) ? 0 : Math.hypot(b.pos.x - m.was.x, b.pos.z - m.was.z);
      const speed = dt > 0 ? metres / dt : 0;
      m.was.x = b.pos.x;
      m.was.z = b.pos.z;
      // The pose is read off the speed over the last `over` seconds, not off this step's: a body
      // that is pressed aside for three frames, or runs a metre to its place, does not change
      // its pose and change it back. And a pose once taken is kept `hold` seconds. Somebody who
      // was stood somewhere begins anew: what the body did before is not counted.
      if (m.fresh) { m.trail.at = 0; m.trail.n = 0; m.kept = Infinity; }
      const pace = dt > 0 ? speedOver(m.trail, metres, dt, F.over) : 0;
      m.kept += dt;
      // Its legs say whether it stands, walks or sprints; standing, its gun says the rest.
      const g = guns ? guns.of(i) : null;
      const was = m.fresh ? 'stand' : m.pose;
      const legs = figurePose(F, STANDS[was] || was === 'kick' ? 'stand' : was, pace, !!b.downed, b.alive, m.kept);
      const care = m.care;
      const stands = STANDS[legs] === true;
      // Beside somebody it lifts it kneels, for as long as the lift lasts; the Mole that has somebody it kicks.
      const pose = care && care.kneel && stands ? 'kneel' : care && care.kicks > 0 && speed < KICK_BELOW ? 'kick'
        : g ? gunPose(F, was === 'kneel' || was === 'kick' ? 'stand' : was, legs, m.kept, g.reloading > 0, m.fires || (was === 'fire' && g.fired < G.show), m.fight) : legs;
      if (pose !== m.pose) {
        // Counted for the tools: how often a figure changes its pose, and the shortest time one was kept
        // before another that waits its turn (not one a fall or a lift cut short: those are told at once).
        if (!m.fresh) { m.tally.poses += 1; if (HELD[m.pose] && HELD[pose] && m.kept < m.tally.briefest) m.tally.briefest = m.kept; }
        m.kept = 0;
      }
      // It faces where it walks; standing, whoever comes for it, else the player it waits for in
      // the first room, else up the road, or in a gate's hold back down it.
      let want = b.yaw;
      if (g && m.fight && g.target && pose === 'walk') {
        // Walking, a companion that fights looks at what it shoots, not where it goes.
        want = Math.atan2(b.pos.x - g.target.pos.x, b.pos.z - g.target.pos.z);
      } else if (care && care.facing && (stands || pose === 'kneel' || pose === 'kick')) {
        // Beside whom it lifts, whom it hands a box, or what it kicks: turned to them.
        want = Math.atan2(b.pos.x - care.faceX, b.pos.z - care.faceZ);
      } else if (b.alive === false || b.downed) {
        want = b.alive === false ? m.face : b.yaw;
      } else if (STANDS[pose]) {
        const threat = (g && m.fight && g.target) || watchFor(m, dt);
        if (threat) want = Math.atan2(b.pos.x - threat.pos.x, b.pos.z - threat.pos.z);
        else if (wait) want = Math.atan2(b.pos.x - player.pos.x, b.pos.z - player.pos.z);
        else if (hold) want = Math.atan2(hold.x, hold.z);        // back over the ground the town comes by
        else if (yard) want = Math.atan2(yard.x - b.pos.x, yard.z - b.pos.z);        // away from the bus's door over the yard, or out of the storehouse
        else want = Math.atan2(-frame.x, -frame.z);
      }
      const turn = angleDelta(m.face, want);
      m.face = m.fresh || Math.abs(turn) <= F.turn * dt ? want : m.face + Math.sign(turn) * F.turn * dt;
      s.x = b.pos.x; s.y = b.pos.y; s.z = b.pos.z; s.yaw = m.face; s.pose = pose; s.speed = speed; s.t = t; s.snap = m.fresh;
      s.aim = g && (pose === 'aim' || pose === 'fire') ? g.pitch : 0;
      s.firing = m.fires;
      s.lamp = b.alive !== false;                // the lamp of somebody dead is out
      s.work = pose === 'kick' ? care.kicks : 0;
      if (look) look.set(i, s);
      m.pose = pose;
      m.fresh = false;
    }
  }

  /**
   * The run is over, and no step of it comes any more: what is drawn from here on is what each
   * body is now, at once. (A pose passes into the next in a fifth of a second: the companion whose
   * fall ended the try was drawn upright for good.) Whoever is on their feet stands at ease, lamp lit.
   */
  function end() {
    for (let i = 0; i < mates.length; i++) {
      const m = mates[i];
      const b = m.body;
      const s = m.shown;
      m.away = false;
      m.fires = false;
      m.pose = b.aboard ? 'away' : figurePose(F, 'stand', 0, !!b.downed, b.alive);
      s.x = b.pos.x; s.y = b.pos.y; s.z = b.pos.z; s.yaw = m.face; s.pose = m.pose; s.speed = 0; s.aim = 0; s.t = host.run.time; s.snap = true;
      s.firing = false;
      s.lamp = b.alive !== false;
      if (look) look.set(i, s);
    }
  }

  function step(dt) {
    if (!chapter) return;
    if (dt > 0 && mates.length > 0) walk(dt);
    // Who is hunted by how many: read off the horde, for the snapshot and the measuring tools.
    for (let i = 0; i < hunters.length; i++) hunters[i] = 0;
    const list = ctx.zombies ? ctx.zombies.list : null;
    if (!list) return;
    for (let i = 0; i < list.length; i++) {
      const z = list[i];
      if (!z.alive || z.dormant || !(z.prey >= 0) || z.prey >= hunters.length) continue;
      hunters[z.prey] += 1;
      hunted[z.prey] += dt;
    }
  }

  function snapshot() {
    const squad = host.squad;
    const human = host.part('survivor');
    const me = human && human.records ? human.records[0] : null;
    const out = [];
    for (let i = 0; i < squad.length; i++) {
      const b = squad[i];
      if (i === 0) {
        out.push({
          id: 'you', x: b.pos.x, z: b.pos.z, yaw: b.yaw, health: b.health,
          down: !!b.downed, held: b.held === true, dead: !b.alive, aboard: !!host.part('bus') && host.part('bus').aboard.includes('you'), downs: me ? me.downs : 0, bar: me ? me.bar : 0, barMax: me && me.down ? me.barMax : 0,
          boxes: me ? me.boxes : 0, coming: null,
          slot: null, doing: 'free', hunters: hunters[0] || 0, hunted: hunted[0] || 0,
          gun: null, mag: 0, reloading: false, target: null,
        });
      } else {
        const m = mates[i - 1];
        const g = guns && m ? guns.of(i - 1) : null;
        out.push({
          id: b.id, x: b.pos.x, z: b.pos.z, yaw: b.yaw, health: b.health,
          down: !!b.downed, held: b.held === true, dead: !b.alive && !b.aboard, aboard: !!b.aboard, ...(m ? life.row(m) : { downs: 0, bar: 0, barMax: 0, boxes: 0, coming: null }),
          slot: b.slot, doing: m ? m.doing : 'slot', hunters: hunters[i] || 0, hunted: hunted[i] || 0,
          gun: g ? g.gun : null, mag: g ? g.mag : 0, reloading: !!g && g.reloading > 0, target: g && g.target ? g.targetId : null,
        });
      }
    }
    return out;
  }

  function goals() {
    return mates.map((m) => ({ id: m.body.id, slot: m.body.slot, x: m.goal.x, z: m.goal.z }));
  }

  function tally() {
    return mates.map((m, i) => {
      const t = m.tally;
      return {
        id: m.body.id, seconds: { ...t.seconds }, placed: t.placed, why: { ...t.why }, farthest: t.farthest, shortened: t.shortened,
        lane: t.lane, walled: t.walled, close: t.close, crowd: t.crowd, nearest: Number.isFinite(t.nearest) ? t.nearest : null,
        off: t.time > 0 ? t.miss / t.time : 0,
        poses: t.poses, briefest: Number.isFinite(t.briefest) ? t.briefest : null, brought: t.brought,
        ...(guns ? guns.tallyOf(i) : null),
        care: { ...m.care.count },
      };
    });
  }

  function figures() {
    return mates.map((m) => {
      const s = m.shown;
      return { id: m.body.id, x: s.x, y: s.y, z: s.z, yaw: s.yaw, pose: s.pose, speed: s.speed, lamp: s.lamp };
    });
  }

  return {
    name: 'squad', build, muster, fallIn, enter, leave, drop, step, end, snapshot, frame, goals, tally, figures, arrived,
    /** The companions' records for the rules the player's wiring works with (none while unarmed), and what was done among the survivors. */
    records: () => life.records(),
    /** The companions as a checkpoint keeps them, or null in a run without any (src/campaign/squadlife.js). */
    store: () => life.store(),
    life,
    // For the bus (src/campaign/bus.js): in and out of it, whether one lifts somebody now, and whether the player sees a body at a place.
    board, alight, mateOf,
    lifts: (id) => { const m = mateOf(id); return !!m && life.atLift(m); },
    inView: (x, z) => inPlayersView(x, z),
    get look() { return look; },
    get lookMs() { return lookMs; },
    get guns() { return mates.length > 0 ? guns : null; },
  };
}
