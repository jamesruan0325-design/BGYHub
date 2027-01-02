// A part of a campaign run (src/campaign/index.js): the film of a chapter that plays before a sheet
// (chapter 2). While it plays they watch, when it stops they come. When it does which is the clock of
// src/campaign/film-core.js; this part tells that clock what goes on in the game, and does in the game
// what it answers: whoever stands about turns, sets out, is held in mid-step and turns back; the road's
// tides are called and called off; the generator, the can, the new reel and the machine are worked, by the
// player's hand or by a companion's; the audience is seated; the storehouse's door goes up at the end.
//
// In a chapter whose level has no `film` it is not there: it makes nothing, says nothing, draws no random
// number, and every question it is asked is answered as if there were no such part.
//
// Backs. Everybody of the horde that stands (dormant, src/zombies.js) and is none of the journey's own
// three is one of the audience here: the Standers of the road, those on the seats, and whoever was held
// when it was light again. There is no list of them beside the horde's own. What this part knows of one
// beyond that (how long the player has touched it, whether it has turned) is in `marks`.
//
//   while it plays   they do not see and do not hear. The player's body too near for too long wakes one
//                    (L3), the player's shot the nearest three (L4), a blow the one it falls on. Companions
//                    wake nobody.
//   dark             whoever is near a survivor turns to them (L7), and of those who have the nearest set
//                    out, by the clock's count (L8).
//   light again      whoever hunts is held as soon as what it is doing lets it (L9), its foot in the air for
//                    a moment, and turns back to the sheet; in an opening of the maize it steps aside in that
//                    turn. Who comes late is held once inside the ground (D13).
//
// A few do not stand: on the dyke they walk to the film (src/campaign/filmwalk.js says which way and when they
// wait). They are of the audience all the same, dormant like the rest, and everything above is true of them: in
// the tell they walk on, in the dark they stop, turn and come, and when it is light again they are held, turn back
// to the sheet and after a moment walk on, whoever of them had hunted too.
//
// Its random numbers are a stream of its own, begun from the run's draws as those of the journey's three
// are (src/campaign/specials.js): a try from a checkpoint has the same darks, the same tin and the same
// breaks as the try before it, and the page's stream is what it would be without this part.
//
// How many of them the player has disturbed: whoever watched while it played and was woken by the player, by
// touch, by a shot near them, by a blast or by a hit, each once; not who turns because it stops, not what a
// companion does, nothing from its end on, and nobody whom the light has held only just now (`held.spares`).
// It is the number of the way that leads to the end: a try from a stored place goes on from the number that
// was stored with it (`disturbed` of the checkpoint), and where that has none (an older version wrote it)
// this try has none either.
//
// What leaves this part: 'campaign:film' {phase, ...} (src/events.js), and snapshot(), which
// campaign.snapshot() carries as `film` (null in a chapter without one).
import { CONFIG } from '../config.js';
import { mulberry32 } from '../mathutil.js';
import { FIRST, drawProgramme, programmeNamed } from './filmscenes.js';
import { readProgramme, writeProgramme } from './save.js';
import { streamSeed } from './specials.js';
import { createLevelNav } from './level.js';
import { createFilmLook } from './filmlook.js';
import { createStoreOut } from './storeout.js';
import { createWalk, walksAt } from './filmwalk.js';
import {
  createFilmCore, createShots, drawDepth, drawReturn, drawSeats, drawTurn, filmInputs, filmRule, gazeAt, headShare, stepAside, touchFor,
} from './film-core.js';

const WHY_POWER = 'campaign.use.c2.noPower';     // a shutter's motor, while the generator stands still
const WHY_CAN = 'campaign.use.c2.noCan';         // the generator, while the can stands where it stood
const WHY_TIN = 'campaign.use.c2.noTin';         // the machine, while the new reel lies in its yard
const VERB_GEN = 'campaign.use.c2.gen';
const VERB_REEL = 'campaign.use.c2.reel';
const KEEPERS = ['zhou', 'hui', 'shitou'];       // who minds the machine: the first of these who is on their feet (D10)
const BY_IT = 10;               // m from the machine within which whoever lies on the ground is lifted by who minds it
const REACH = 80;               // m of path from which a companion is sent for something
const BESIDE = 1.6;             // m beside the machine or the generator at which a companion works it, so that the player's place is free
const AT = 1.9;                 // m from it within which a companion's hand reaches
const ROOM = 1.5;               // m farther than that the player may step before the goal calls them back to the machine
const ARM = 0.25;               // m beyond the touch at which the player has stepped away from one that the light has held before them
const GLANCE = 1;               // s between two looks at where the survivors are, of one that has turned
const APART = 0.9;              // m: nobody is seated where somebody stands
const AGAIN = 0.25;             // s between two looks for room for whoever of the audience is not there yet
const AHEAD = 40;               // m of the way on which the goal is the village itself
const LINE_AT = 0.012;          // how far the storehouse's door is seen to have gone up: a line of light...
const HAND_AT = 0.07;           // ...a hand's breadth...
const RISE = 0.9;               // ...and the rest of it in the last moments before it is open, s
const MARK_CAN = 0.7;           // m over the ground at which the mark on a thing stands
const MARK_SET = 1.5;
const MARK_DOOR = 2.6;
const BACKS = 8;                // m behind the storehouse's door lies what those who hold it turn their backs to
const SAID = new Set(['free', 'late', 'more']);  // what the clock says and the event does not: the road says who wakes and who comes

/** How far into the ground (the level's `film.floor`) somebody at (x, z) stands: metres from its nearer side wall, negative outside. */
export function depthInto(floor, x, z) {
  if (z < floor[1] || z > floor[3]) return -1;
  return Math.min(x - floor[0], floor[2] - x);
}

/**
 * The opening of a row of maize that somebody at (x, z) stands in: its two ends {from, to}, or null.
 * rows: [[x0, z0, x1, z1], ...], the maize as the level has it. wide: an opening is no wider than that.
 */
export function openingAt(rows, x, z, wide = 6) {
  let from = -Infinity;
  let to = Infinity;
  for (const r of rows) {
    if (z < r[1] || z > r[3]) continue;
    if (r[2] <= x && r[2] > from) from = r[2];
    if (r[0] >= x && r[0] < to) to = r[0];
  }
  return to - from <= wide ? { from, to } : null;
}

/**
 * @param {object} ctx   the shared context (events, player, zombies)
 * @param {object} host  the frame of the run (src/campaign/index.js); the parts 'road', 'use', 'doors' are asked
 * @returns the part {name: 'film', build, ready, end, leave, drop, step, snapshot} and, for the other parts:
 *   scene        how the chapter is seen to end (src/campaign/storeout.js), on from end() until it is over
 *   on           a film runs in this chapter
 *   seat(z, i)   stand one before the sheet as if it had never done anything else (the road's Standers; i: the number of
 *                its place in the level, by which this part knows who walks)
 *   came(z, why) one the road was asked for has been made
 *   hurt(z)      a blow has woken one
 *   refuses(id)  why a shutter does not move, the key of the reason, or null
 *   wanted(id)   where a companion has to go for the film now, an errand of src/campaign/squad.js, or null
 *   minds(id, body)  it is theirs to lift whoever lies there: they mind the machine beside it
 *   goal()       what the player is to do for it next (src/campaign/guide.js), or null
 *   disturbed    how many of those who watched the player has woken on the way here, for the checkpoint to keep and
 *                the result to tell; null where it is not known, and in a chapter without a film
 *   carries      what somebody has in their hands now: {what: 'can'|'reel', who: 'you'|a companion's id}, or null
 *   posts        the storehouse stands open and the player is not in it: {left, right, x, z}: the level's places for two of
 *                the companions, who go to its door and hold it (src/campaign/squad.js), and what is behind their backs; else null
 *   indoors      the storehouse stands open and the player is in it: there is its chain to pull, and the companions
 *                leave nobody who comes in to them (src/campaign/squadguns.js)
 */
export function createFilm(ctx, host) {
  const events = ctx.events;
  const player = ctx.player;
  const zombies = ctx.zombies;
  const byChapter = new Map();
  const marks = new Map();            // zombie -> what is known of it beyond the horde's own
  const toHold = new Set();           // whoever hunted when it was light again and is not held yet
  const late = new Map();             // who came during the reel -> how far into the ground it goes before it is held
  const audience = new Set();         // who stood and watched while it played, as this part saw it last
  let walk = null;                    // those who walk, and where they go
  const people = [];                  // what they go round: the player, the companions, and the dead who do not walk
  const mates = [];
  const still = [];
  const known = new Set();            // the ids of those the player has disturbed in this try: nobody counts twice
  let disturbed = null;               // how many that are, with those of the way to where the try began; null: nobody knows
  const now = filmInputs();           // what the clock is told, filled anew each step
  let here = null;                    // what build() made for the chapter that is played
  let F = null;                       // the level's `film`
  let rule = null;                    // CONFIG.campaign.film on this ground
  let core = null;
  let shots = null;
  let rand = null;
  let clock = 0;
  let power = false;                  // the generator ran already when this try began
  let pressed = null;                 // the thing whose ring has filled in this step
  let helper = null;                  // the companion who was asked for something, and what for
  let task = null;
  let carrier = null;                 // the companion who brings the new reel
  const taken = { can: null, tin: null };      // who took the can and the reel: 'you', or a companion's id
  const inHands = { what: '', who: '' };       // scratch: what `carries` answers
  let keeper = null;                  // the companion who minds the machine
  let sinceHand = -1;                 // s since the door stood a hand's breadth open; -1 before
  let answered = null;                // the clock's snapshot of this step, for whoever asks more than once
  const tin = { x: 0, z: 0 };         // where the new reel lies: its yard, or where whoever carried it fell
  const errand = { x: 0, z: 0, k: -1, run: true, body: null, door: false, nav: null };
  const wish = { id: null, n: 0, direct: true, thing: null };
  let vacant = [];                    // the places of the audience that are still empty: [{seat, type}]
  let sinceFill = 0;                  // s since they were looked at last
  const stats = { seats: 0, held: 0, late: 0, more: 0, helped: 0, woke: { touch: 0, shot: 0, hurt: 0, dark: 0, over: 0 } };

  const ofChapter = (chapter) => byChapter.get(chapter) || null;
  const playing = (of) => !!core && host.playing && here === of;
  const dark = () => core.film === 'dark' || core.state === 'over';
  const bodyOf = (id) => host.squad.find((b) => b.id === id) || null;
  const stands = (b) => !!b && b.alive !== false && !b.downed && b.held !== true;
  const far = (b, p) => Math.hypot(b.pos.x - p.x, b.pos.z - p.z);
  const thing = (id, x, z, y) => ({ x, z, id, mark: { x, y, z } });

  function tell(phase, rest) { events.emit('campaign:film', { phase, ...rest }); }

  // How the chapter is seen to end: from the sheet over the ground, and then who sits in the storehouse.
  const out = createStoreOut(ctx, host, () => ({ look: here.look, film: answered }));

  // ---- the chapter ------------------------------------------------------------------------------

  function build(chapter) {
    const level = chapter.level;
    if (!level.film) return;
    const film = level.film;
    const gen = level.events.find((e) => e.kind === 'gen');
    const show = level.events.find((e) => e.kind === 'show');
    const door = level.doors[film.door];
    const mine = {
      film,
      gen: { x: gen.x, z: gen.z },
      show: { x: show.x, z: show.z },
      genMetres: chapter.fields.metresAt(gen.x, gen.z),
      rows: level.solids.filter((s) => s.look === 'crop').map((s) => s.r),
      nav: null,
      front: { x: (door.r[0] + door.r[2]) / 2, z: door.r[3] + 0.4 },
      posts: null,
      doorMetres: chapter.fields.metresAt((door.r[0] + door.r[2]) / 2, door.r[3] + 1),
      room: door.chain.zone,             // the room behind it
      look: createFilmLook(ctx, chapter),
    };
    const { left, right } = film.posts;
    mine.posts = { left: { x: left[0], z: left[1] }, right: { x: right[0], z: right[1] }, x: mine.front.x, z: mine.front.z - BACKS };
    mine.things = {
      can: thing('can', film.can[0], film.can[1], MARK_CAN), gen: thing(gen.id, gen.x, gen.z, MARK_SET),
      tin: thing('tin', 0, 0, MARK_CAN), show: thing(show.id, show.x, show.z, MARK_SET), door: thing(film.door, mine.front.x, mine.front.z, MARK_DOOR),
    };
    const use = host.part('use');
    if (use) {
      use.offer({
        id: gen.id, kind: 'event', x: gen.x, z: gen.z, time: CONFIG.campaign.film.gen.time, still: true, verb: VERB_GEN,
        get begun() { return playing(mine) ? answered.hand * rule.gen.time : 0; },
        on: () => playing(mine) && (answered.gen === 'dead' || (answered.gen === 'dies' && answered.can === 'lies')),
        blocked: () => (answered.can === 'lies' ? WHY_CAN : null),
        done() { pressed = gen.id; },
      }, chapter);
      use.offer({
        id: show.id, kind: 'event', x: show.x, z: show.z, time: CONFIG.campaign.film.change.time, verb: VERB_REEL,
        // While it plays standing there does nothing: whoever puts it out means to.
        get still() { return playing(mine) && !core.plays; },
        get begun() { return playing(mine) && core.state === 'change' ? answered.hand * rule.change.time : 0; },
        on: () => playing(mine) && (core.state === 'tail' || core.state === 'change'),
        blocked: () => (answered.tin === 'lies' ? WHY_TIN : null),
        done() { pressed = show.id; },
      }, chapter);
    }
    byChapter.set(chapter, mine);
  }

  let billed = null;                  // what the film of the last run showed, where storage does not keep it
  /**
   * What the film of this run shows between its walkers and its wolves. A run that is taken up again shows what it
   * showed; one that begins shows others than the last one did, and the save keeps which (src/campaign/filmscenes.js).
   */
  function programmeOf(chapter, draws) {
    const told = programmeNamed(CONFIG.campaign.programme);
    if (told) return told;
    const last = billed || readProgramme();
    const place = host.part('checkpoint');
    // (A try after a lost one is a run taken up again also where its beginning is not stored: a place of the other chapter is kept then.)
    const shows = place && (place.resume || place.retries > 0) ? last || FIRST : drawProgramme(last, mulberry32(streamSeed(chapter.id, 'programme', draws)));
    if (shows !== last) billed = writeProgramme(shows) ? null : shows;
    return shows;
  }

  /** The other parts have entered: the player stands where this try begins, and the run has its draws. */
  function ready(chapter) {
    forget();
    here = ofChapter(chapter);
    if (!here) return;
    F = here.film;
    rule = filmRule(CONFIG.campaign.film, F.metres);
    const road = host.part('road');
    rand = mulberry32(streamSeed(chapter.id, 'film', road ? road.draws : null));
    const from = host.run.metres;
    power = here.genMetres !== null && from > here.genMetres;
    core = createFilmCore(rule, { rand, solo: host.solo, from, power, tins: F.tins.length, programme: programmeOf(chapter, road ? road.draws : null) });
    shots = createShots(rule.shot);
    walk = F.walk ? createWalk(rule.walk, F.walk, mulberry32(streamSeed(chapter.id, 'walk', road ? road.draws : null))) : null;
    tin.x = F.tins[core.yard][0];
    tin.z = F.tins[core.yard][1];
    // Where companions are sent is asked of a path field of its own: theirs lead to the survivors.
    if (!here.nav && host.squad.length > 1) here.nav = createLevelNav(chapter.level, { reach: REACH });
    errand.nav = here.nav;
    answered = core.snapshot();
    here.look.begin(answered, tin);
    const place = host.part('checkpoint');
    disturbed = !place || !place.beyond ? 0 : Number.isInteger(place.resume.disturbed) ? place.resume.disturbed : null;
  }

  /** The chapter was finished behind the storehouse's door: what its end is seen by, and whose half of the talk is heard. */
  function end(result) {
    if (!core || !result.done) return;
    result.view = 'store';
    out.begin();
  }

  function forget() {
    out.drop();
    marks.clear();
    toHold.clear();
    late.clear();
    audience.clear();
    known.clear();
    disturbed = null;
    core = null;
    shots = null;
    walk = null;
    clock = 0;
    pressed = null;
    helper = task = carrier = keeper = null;
    taken.can = taken.tin = null;
    sinceHand = -1;
    answered = null;
    vacant = [];
    stats.seats = stats.held = stats.late = stats.more = stats.helped = 0;
    for (const why of Object.keys(stats.woke)) stats.woke[why] = 0;
  }

  function leave() {
    out.drop();                      // before the look: it borrowed what that had borrowed
    if (here) here.look.end();
    forget();
    here = null;
  }

  function drop(chapter) {
    const mine = ofChapter(chapter);
    out.forget();
    if (mine) mine.look.drop();
    byChapter.delete(chapter);
    errand.nav = null;
    F = null;
    rule = null;
  }

  // ---- those who stand --------------------------------------------------------------------------

  function markOf(z) {
    let m = marks.get(z);
    if (!m) { m = { touch: 0, looked: false, turned: false, ready: 0, glance: 0, caught: false, spared: 0, x: 0, z: 0 }; marks.set(z, m); }
    return m;
  }
  function unmark(z) { marks.delete(z); toHold.delete(z); audience.delete(z); if (walk) walk.forget(z); }
  // The horde hands its records out again: a body that is new has no history here.
  events.on('zombie:spawn', ({ zombie }) => { if (core) { unmark(zombie); late.delete(zombie); } });
  events.on('zombie:killed', ({ zombie }) => { if (core) { unmark(zombie); late.delete(zombie); } });

  const gaze = (z) => gazeAt(F.sheet, z.pos.x);

  function seat(z, index = -1) {
    if (!core) return;
    const g = gaze(z);
    zombies.watch(z, g.x, g.z);
    if (walk && walksAt(F.walk, index)) walk.add(z, index);
  }

  // The door before them rises, and they are on their way.
  events.on('campaign:door', ({ id, open }) => { if (walk && open && id === F.walk.door) walk.begin(); });

  /** One that walks, while it plays: on its way, or at the end of it. */
  function goes(z, dt) {
    const on = walk.step(z, dt, people, still, mates);
    if (!on) return;
    const g = gaze(z);
    if (on.there) zombies.turn(z, g.x, g.z, 0, on.time, true); else zombies.walk(z, on.yaw, on.pace, g.x, g.z);
  }

  /** It stops, and with its feet together it stands. */
  function halt(z) {
    const g = gaze(z);
    walk.stop(z);
    zombies.walk(z, z.yaw, 0, g.x, g.z);
  }

  /** Where the survivors are, and the dead who do not walk: those who do go round them. */
  function around() {
    people.length = mates.length = still.length = 0;
    for (const b of host.squad) if (b.alive !== false) (b === ctx.player ? people : mates).push(b.pos);
    for (const z of zombies.list) {
      if (!z.alive || z.mind) continue;
      const s = z.dormant ? walk.stateOf(z) : null;
      if (s === null || s === 'stands') still.push(z.pos);
    }
  }

  /** The living survivor nearest to somebody, and how far that is. */
  let nearD = Infinity;
  function nearest(z) {
    let best = null;
    nearD = Infinity;
    for (const b of host.squad) {
      if (b.alive === false) continue;
      const d = Math.hypot(b.pos.x - z.pos.x, b.pos.z - z.pos.z);
      if (d < nearD) { nearD = d; best = b; }
    }
    return best;
  }

  /** The player has woken one that watched while it played: by 'touch', 'shot', 'blast' or 'hurt'. */
  function disturb(z, why) {
    if (disturbed === null || !core.plays || !audience.has(z) || known.has(z.id)) return;
    const m = marks.get(z);
    if (m && m.spared > 0) return;         // (a moment ago it came at them: the finger is still on the trigger)
    known.add(z.id);
    disturbed += 1;
    tell('disturbed', { n: disturbed, why });
  }
  // A blow that wakes one, or ends it where it stands. A companion's ('squad') is not the player's.
  events.on('zombie:hit', ({ zombie, source }) => {
    if (core && (source === 'bullet' || source === 'explosion')) disturb(zombie, source === 'bullet' ? 'hurt' : 'blast');
  });

  /** Set one free: it hunts from now on. */
  function wake(z, why) {
    marks.delete(z);
    audience.delete(z);
    stats.woke[why] += 1;
    host.part('road').wake(z, why);
  }

  function hurt(z) {
    if (!core) return;
    marks.delete(z);
    audience.delete(z);
    stats.woke.hurt += 1;
  }

  /** One that watches, while it plays: L2 and L3. */
  function watched(z, dt) {
    const d = Math.hypot(z.pos.x - player.pos.x, z.pos.z - player.pos.z);
    const able = player.alive !== false && !player.downed;
    const m = d < rule.touch.shows ? markOf(z) : marks.get(z);
    if (!m) return;
    const share = able ? headShare(rule.touch, d) : 0;
    if (share > 0 || m.looked) zombies.look(z, player.pos.x, player.pos.z, share);
    m.looked = share > 0;
    m.spared = Math.max(0, m.spared - dt);
    // Whoever was after the player is held at arm's length from them: that is the light's doing. Their touch is the
    // player's only when they have been out of it once, and by a step of the player's own: it is put a little to the
    // side as the light finds it, and its neighbours push it, and one who stands still has touched nobody.
    if (d > rule.touch.near + ARM && Math.hypot(player.pos.x - m.x, player.pos.z - m.z) > ARM) m.caught = false;
    m.touch = able && !m.caught ? touchFor(rule.touch, m.touch, d, dt) : 0;
    if (m.touch < rule.touch.hold - 1e-9) return;
    disturb(z, 'touch');
    wake(z, 'touch');
    tell('touch', { x: z.pos.x, z: z.pos.z });
  }

  /**
   * One in the dark: it turns when somebody is near enough (L7), and looks where they go. True when it may set out.
   * Those who are to walk stand behind a steel shutter until it rises, and the generator's dark is none of theirs: whoever
   * of them came then would be gone, unseen, before anybody was on the dyke.
   */
  function faced(z, dt) {
    if (walk && !walk.begun && walk.stateOf(z) !== null) return false;
    const who = nearest(z);
    if (!who) return false;
    const reach = core.state === 'road' ? rule.turn.road : rule.turn.ground;
    const m = markOf(z);
    if (!m.turned) {
      if (nearD > reach) return false;
      const { wait, time } = drawTurn(rule, rand);
      zombies.turn(z, who.pos.x, who.pos.z, wait, time, false);
      m.turned = true;
      m.ready = rule.turn.time;
      m.glance = rule.turn.time + rand() * GLANCE;
      return false;
    }
    m.ready -= dt;
    m.glance -= dt;
    if (m.glance <= 0) {
      m.glance = GLANCE;
      zombies.turn(z, who.pos.x, who.pos.z, 0, 0.5, false);
    }
    return m.ready <= 1e-9 && nearD <= reach;
  }

  /** Light again: one that stands, wherever it was going, turns back to the sheet (L9). */
  function back(z, aside) {
    const g = gaze(z);
    marks.delete(z);
    const time = drawReturn(rule, rand);
    zombies.turn(z, g.x, g.z, 0, time, true);
    const m = markOf(z);
    m.caught = true;
    m.spared = rule.held.spares;
    m.x = player.pos.x;
    m.z = player.pos.z;
    if (walk) walk.again(z, time);
    if (!aside) return;
    const gap = openingAt(here.rows, z.pos.x, z.pos.z);
    const step = gap ? stepAside(rule, z.pos.x, gap.from, gap.to, z.radius) : 0;
    if (step !== 0) zombies.shift(z, step, 0);
  }

  /** The horde as it stands at the beginning of this step: who hunts, who may, and what the player's nearness does. */
  function gather(dt) {
    now.hunting = 0;
    now.ready = 0;
    audience.clear();
    const list = zombies.list;
    const isDark = dark();
    if (walk && walk.size > 0 && !isDark) around();
    for (let i = list.length - 1; i >= 0; i--) {
      const z = list[i];
      if (!z.alive || z.mind) continue;
      if (!z.dormant) {
        now.hunting += 1;
        if (isDark || !core.plays) continue;
        if (late.has(z) && depthInto(F.floor, z.pos.x, z.pos.z) >= late.get(z)) { late.delete(z); toHold.add(z); }
        if (!toHold.has(z) || !zombies.hold(z, rule.held.foot)) continue;
        toHold.delete(z);
        stats.held += 1;
        back(z, true);
      } else if (!isDark) {
        audience.add(z);
        if (walk) goes(z, dt);
        watched(z, dt);
      }
      else if (faced(z, dt)) now.ready += 1;
    }
    now.alive = zombies.count + host.part('road').spawns.pending;
  }

  /** The nearest of those who have turned sets out: L8. */
  function free() {
    let best = null;
    let bestD = Infinity;
    const reach = core.state === 'road' ? rule.turn.road : rule.turn.ground;
    for (const z of zombies.list) {
      if (!z.alive || !z.dormant || z.mind) continue;
      const m = marks.get(z);
      if (!m || !m.turned || m.ready > 1e-9) continue;
      nearest(z);
      if (nearD <= reach && nearD < bestD) { best = z; bestD = nearD; }
    }
    if (best) wake(best, core.state === 'over' ? 'over' : 'dark');
  }

  /**
   * The audience: behind two walls, before anybody comes to look (A1). The last dark of the road may have left a
   * crowd round the squad, and no more than rule.seats.alive are to stand in the chapter: then whoever of that
   * crowd nobody sees gives way, and what is still empty is filled while they walk on, as there is room,
   * and never a place that somebody can see.
   */
  function fill() {
    const road = host.part('road');
    road.makeRoom(rule.seats.alive - vacant.length, (z) => depthInto(F.floor, z.pos.x, z.pos.z) >= 0);
    let room = rule.seats.alive - zombies.count - road.spawns.pending;
    for (let i = 0; i < vacant.length && room > 0; i++) {
      const [x, z] = F.seats[vacant[i].seat];
      if (road.spawns.seen(x, z, road.survivors)) continue;
      if (zombies.list.some((o) => o.alive && Math.hypot(o.pos.x - x, o.pos.z - z) < APART)
        || host.squad.some((b) => Math.hypot(b.pos.x - x, b.pos.z - z) < APART)) continue;
      const one = zombies.spawn(vacant[i].type, x, z, undefined, { rise: false, dormant: true, quiet: true });
      if (!one) return;
      vacant.splice(i--, 1);
      room -= 1;
      seat(one);
      stats.seats += 1;
    }
  }

  /** Those who come during the reel and after the end. The road makes them, out of sight as it makes all. */
  function came(z, why) {
    if (!core) return;
    if (why === 'late') { late.set(z, drawDepth(rule, rand)); stats.late += 1; } else if (why === 'more') stats.more += 1;
  }

  function call(types, why, sides, apart = 0) {
    host.part('road').spawns.take(types.map((type, i) => ({ kind: 'spawn', type, side: sides ? sides[i] : 'entry', why, apart })));
  }

  // ---- shots --------------------------------------------------------------------------------------

  /** L4: whoever stands near the player's gun, or near a blast, and watches. In the dark they have turned already. */
  function heard(x, z, blast) {
    if (!core || !host.playing || !core.plays) return;
    const backs = [];
    for (const o of zombies.list) if (o.alive && o.dormant && !o.mind) backs.push({ x: o.pos.x, z: o.pos.z, zombie: o });
    const turned = shots.heard(clock, x, z, backs, blast);
    if (turned.length === 0) return;
    for (const b of turned) { disturb(b.zombie, blast ? 'blast' : 'shot'); wake(b.zombie, 'shot'); }
    tell('shot', { n: turned.length, blast, x, z });
  }
  events.on('weapon:fire', ({ muzzle }) => { if (muzzle) heard(muzzle.x, muzzle.z, false); });
  events.on('explosion', ({ position }) => { if (position) heard(position.x, position.z, true); });

  // ---- the companions' hands ----------------------------------------------------------------------

  /** Where a companion stands to work a thing: beside it, on the side they come from. */
  const besideGen = () => ({ x: here.gen.x - BESIDE, z: here.gen.z });
  const besideShow = () => ({ x: here.show.x - BESIDE, z: here.show.z });

  /** Whoever is on their feet and nearest to a place by the way there. */
  function choose(place) {
    here.nav.updateTarget(place.x, place.z);
    let best = null;
    let bestD = Infinity;
    for (const b of host.squad) {
      if (b === host.squad[0] || !stands(b)) continue;
      const d = here.nav.distanceTo(b.pos.x, b.pos.z);
      const by = Number.isFinite(d) ? d : 1e3 + far(b, place);
      if (by < bestD) { best = b; bestD = by; }
    }
    return best ? best.id : null;
  }

  function placeOf(what) {
    if (what === 'can') return here.things.can;
    if (what === 'set') return besideGen();
    if (what === 'tin' && !carrier) return tin;
    return besideShow();
  }

  function send(x, z) {
    if (errand.x !== x || errand.z !== z) here.nav.updateTarget(x, z);
    errand.x = x;
    errand.z = z;
    return errand;
  }

  /** Who has been asked, whether they still can, and what they hold. */
  function help() {
    if (carrier && !stands(bodyOf(carrier))) {           // it lies where they fell
      const b = bodyOf(carrier);
      if (b) { tin.x = b.pos.x; tin.z = b.pos.z; }
      carrier = null;
    }
    const asked = answered.asked;
    if (!asked || !here.nav) { helper = null; task = null; return; }
    if (asked === 'tin' && carrier) { helper = carrier; task = asked; return; }
    if (helper && task === asked && stands(bodyOf(helper))) return;
    // Who has fetched the can or the tin goes on with it, if they still stand.
    if (!(helper && stands(bodyOf(helper)))) helper = choose(placeOf(asked));
    task = asked;
  }

  /** On the ground, and alive. */
  const lies = (b) => b.alive !== false && b.downed;
  /** The player lies on the ground and nobody but this one stands: nothing the film wants comes before that. */
  const alone = (id) => lies(player) && !host.squad.some((b) => b !== host.squad[0] && b.id !== id && stands(b));

  function wanted(id) {
    if (!core || !host.playing || !here.nav || alone(id)) return null;
    if (id === helper) {
      const p = placeOf(task);
      return send(p.x, p.z);
    }
    if (id !== keeper) return null;
    if (answered.keeping) { const p = besideShow(); return send(p.x, p.z); }
    // Their way goes to the storehouse now, and there they stay with the others.
    if (answered.door === 'open' || !stands(bodyOf(id)) || far(bodyOf(id), here.front) < 3) return null;
    return send(here.front.x, here.front.z + 0.9);
  }

  /**
   * Whoever minds the machine lifts who lies by it, however far the player has gone (squadlife.js). The way they go
   * when they leave it is still past them.
   */
  function minds(id, body) {
    return id === keeper && !!here && (core.state === 'leader' || core.state === 'last') && far(body, here.show) <= BY_IT;
  }

  /**
   * Who of the three stays at the machine. While the numbers count the squad is still round it, and whoever falls
   * there is stood in for by the next of them; once the reel runs nobody is sent back to it, and it runs by itself.
   */
  function keep() {
    keeper = KEEPERS.find((id) => stands(bodyOf(id))) || null;
  }
  /** Whoever minds the machine now: on their feet and at it, or null. */
  const minding = () => (keeper && answered.keeping && stands(bodyOf(keeper)) && far(bodyOf(keeper), here.show) <= BESIDE + AT ? keeper : null);

  // ---- what the clock is told ----------------------------------------------------------------------

  function ask(dt) {
    const p = player.pos;
    const run = host.run;
    const road = host.part('road');
    const director = road.director;
    const use = host.part('use');
    const ring = use ? use.ring : null;
    const passage = host.chapter.level.passage;
    const able = stands(player);
    now.metres = run.metres;
    now.yard = p.z < F.yard;
    now.line = p.z < F.line;
    now.chain = !!ring && !!passage && (ring.id === passage.south || ring.id === passage.north);
    now.sealed = director.resting;
    now.quiet = director.state !== 'tide';
    const tides = director.tides;
    now.spent = now.quiet || (tides.length > 0 && tides[tides.length - 1].end !== null);
    now.feet = 0;
    now.mates = 0;
    for (const b of host.squad) { if (!stands(b)) continue; now.feet += 1; if (b !== host.squad[0]) now.mates += 1; }
    now.door = far(player, here.front) <= rule.last.door;
    if (core.state === 'leader' && !stands(bodyOf(keeper))) keep();
    help();
    const hand = helper ? bodyOf(helper) : null;
    now.can = able && far(player, here.things.can) <= rule.gen.near ? 'you' : hand && task === 'can' && far(hand, here.things.can) <= rule.gen.near ? 'mate' : null;
    if (carrier) now.tin = far(bodyOf(carrier), here.show) <= AT ? 'mate' : null;
    else {
      now.tin = able && far(player, tin) <= rule.tail.near ? 'you' : null;
      if (!now.tin && hand && task === 'tin' && answered.tin === 'lies' && far(hand, tin) <= rule.tail.near) carrier = helper;
    }
    const gen = here.things.gen.id;
    const show = here.things.show.id;
    const mine = pressed || (ring && ring.by ? ring.id : null);
    now.hand = mine === gen || mine === show ? 'you'
      : hand && task === 'set' && far(hand, here.gen) <= AT ? 'mate'
        : hand && task === 'reel' && far(hand, here.show) <= AT ? 'mate' : null;
    pressed = null;
    gather(dt);
    if (vacant.length > 0 && core.plays && (core.state === 'road' || core.state === 'tail')) {
      sinceFill += dt;
      if (sinceFill >= AGAIN) { sinceFill = 0; fill(); }
    }
  }

  // ---- and what it answers --------------------------------------------------------------------------

  function act(e) {
    const road = host.part('road');
    if (!SAID.has(e.phase)) {
      const { phase, at, tide, ...rest } = e;
      if (phase === 'tin' || phase === 'can' || phase === 'power' || phase === 'reel' || phase === 'hand') rest.who = rest.by === 'mate' ? carrier || helper : null;
      if (phase === 'splice' || phase === 'keeper') rest.who = minding();
      if (phase === 'can' || phase === 'tin') taken[phase] = rest.who || 'you';
      tell(phase, rest);
    }
    switch (e.phase) {
      case 'tell':
        if (e.tide) road.tide({ n: e.tide.n, runners: e.tide.runners, most: e.tide.most + e.seconds, warn: e.seconds });
        break;
      case 'tide':
        road.tide({ n: e.tide.n, runners: e.tide.runners, most: e.tide.most, warn: rule.tell.road });
        break;
      case 'dark':
        toHold.clear();
        if (walk) for (const z of zombies.list) if (z.alive && z.dormant && walk.stateOf(z)) halt(z);
        break;
      case 'light':
        road.calm();
        for (const z of zombies.list) {
          if (!z.alive || z.mind) continue;
          if (!z.dormant) { if (!late.has(z)) toHold.add(z); } else if (marks.has(z) && marks.get(z).turned) back(z, false); else if (walk) walk.again(z);
        }
        break;
      case 'free': free(); break;
      case 'seats': vacant = drawSeats(rule.seats, F.seats.length, rule.seats.n, rand); sinceFill = 0; fill(); break;
      case 'late': call(e.types, 'late'); break;
      // E17. Before the storehouse's door there is no place for a while that nobody sees, and then all who waited would be there at once.
      case 'more': call(e.types, 'more', e.sides, rule.over.apart); break;
      case 'help': stats.helped += 1; break;
      case 'tin': carrier = null; break;
      case 'leader': if (e.n === rule.change.leader) keep(); break;
      case 'turn': late.clear(); toHold.clear(); break;
      case 'door': rise(e.share); break;
      default:
    }
  }

  function rise(share) {
    const world = host.chapter.world;
    if (share === 'line') { world.setDoorTravel(F.door, LINE_AT); return; }
    if (share === 'hand') { world.setDoorTravel(F.door, HAND_AT); sinceHand = 0; return; }
    const door = host.setDoor(F.door, host.chapter.level.doors[F.door].steps);
    world.setDoorTravel(F.door, 0);
    sinceHand = -1;
    events.emit('campaign:door', { id: F.door, kind: door.kind, step: door.step, open: true });
  }

  function step(dt) {
    if (!core || !(dt > 0)) return;
    clock += dt;
    ask(dt);
    for (const e of core.step(dt, now)) act(e);
    answered = core.snapshot();
    if (sinceHand >= 0) {
      sinceHand += dt;
      const from = rule.over.door[2] - rule.over.door[1] - RISE;
      if (sinceHand > from) host.chapter.world.setDoorTravel(F.door, Math.min(1, HAND_AT + (1 - HAND_AT) * ((sinceHand - from) / RISE)));
    }
    here.look.step(dt, answered, carrier ? null : tin, host.run.metres);
  }

  // ---- for the others -------------------------------------------------------------------------------

  function refuses(id) {
    if (!core || answered.gen === 'runs') return null;
    const passage = host.chapter.level.passage;
    return passage && (id === passage.south || id === passage.north) ? WHY_POWER : null;
  }

  function goal() {
    if (!core) return null;
    const T = here.things;
    let id = null;
    let at = null;
    wish.direct = true;
    const s = answered;
    if (s.state === 'road') {
      if (s.gen === 'dies' || s.gen === 'dead') { id = s.can === 'lies' ? 'can' : 'gen'; at = T[id]; } else if (host.run.metres < AHEAD) { id = 'start'; wish.direct = false; }
    } else if (s.state === 'tail' || s.state === 'change') {
      // Once a companion has the reel it needs no fetching: the way is the one to the machine, for the player too.
      if (s.tin === 'lies' && !carrier) {
        id = 'tin';
        at = T.tin;
        at.x = at.mark.x = tin.x;
        at.z = at.mark.z = tin.z;
      } else {
        // 'change' says to stay: only to whoever is at the machine, for the old reel runs out on whoever is still on the
        // way as well. A little room between coming and going, so that the line does not change to and fro at the edge.
        at = T.show;
        id = s.state === 'change' && far(player, at) <= BESIDE + AT + (wish.id === 'change' ? ROOM : 0) ? 'change' : 'table';
      }
    } else if (s.state === 'leader') { id = 'leader'; at = T.door; } else {
      id = s.state !== 'last' ? (s.door === 'open' ? 'in' : 'over') : s.film === 'dark' ? 'break' : 'door';
      at = T.door;
      wish.direct = id === 'over' || id === 'in';
    }
    if (!id) return null;
    wish.id = id;
    wish.thing = at;
    wish.n = !at ? 0 : wish.direct ? Math.hypot(at.x - player.pos.x, at.z - player.pos.z) : Math.max(0, here.doorMetres - host.run.metres);
    return wish;
  }

  /**
   * What is in somebody's hands. The can is carried until the generator runs, the reel until it is in the machine;
   * where the companion who took it cannot go on, whoever does it in their place has it.
   */
  function carries() {
    if (!core) return null;
    const s = answered;
    const what = s.can === 'carried' ? 'can' : carrier || s.tin === 'carried' ? 'reel' : null;
    if (!what) return null;
    const by = what === 'can' ? taken.can : carrier || taken.tin;
    inHands.what = what;
    inHands.who = by === 'you' || stands(bodyOf(by)) ? by : helper || by;
    return inHands;
  }

  /** Those who walk and are of the audience now: [{x, z, state}], 'walks', 'waits' (it has stopped for a moment) or 'stands' (at the end of its way). */
  function walkers() {
    const on = [];
    if (walk && walk.size > 0) {
      for (const z of zombies.list) {
        const state = z.alive && z.dormant ? walk.stateOf(z) : null;
        if (state !== null && !(marks.has(z) && marks.get(z).turned)) on.push({ x: z.pos.x, z: z.pos.z, state });
      }
    }
    return on;
  }

  function snapshot() {
    if (!core) return null;
    const { clock: at, ...film } = answered;
    const hands = carries();
    let watching = 0;
    let turned = 0;
    for (const z of zombies.list) {
      if (!z.alive || !z.dormant || z.mind) continue;
      const m = marks.get(z);
      if (m && m.turned) turned += 1; else watching += 1;
    }
    return {
      ...film, time: at, watching, turned, keeper, helper, carrier, carries: hands && { ...hands }, tinAt: { x: tin.x, z: tin.z },
      seats: stats.seats, empty: vacant.length, held: stats.held, came: stats.late, more: stats.more, helped: stats.helped, woke: { ...stats.woke },
      darks: core.darks, breaks: core.breaks, disturbed, walkers: walkers(),
      shades: here.look.shades || 0,        // how many stand behind the film of the lit greenhouses
    };
  }

  return {
    name: 'film', build, ready, end, leave, drop, step, snapshot, seat, came, hurt, refuses, wanted, minds, goal,
    scene: out,
    get on() { return !!core; },
    get disturbed() { return disturbed; },
    get carries() { return carries(); },
    get posts() { return core && answered.door === 'open' && host.run.zone !== here.room ? here.posts : null; },
    get indoors() { return !!core && answered.door === 'open' && host.run.zone === here.room; },
    get core() { return core; },
    get rule() { return rule; },
  };
}
