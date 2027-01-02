// The second game of the page: the journey along a chapter (design section 7). main.js knows it
// only as the object this file hands to games.register() (src/games.js), and calls
//
//   enter(payload)   on every start of a campaign run, after the arena is hidden and every shared
//                    system is reset
//   leave()          when the wave game or the title takes over again
//   step(dt)         once a simulation step, in the place of the wave game's director
//   bot(dt)          once a step before the player moves, while debug.bot is on
//
// and tools and tests call snapshot(), fail() and finish() on window.__game.campaign.
//
// This file is the frame of a run and nothing more: it builds the chapter (at the first start of
// it), puts its world, path field and drums into the context, follows the player along the
// way (time, metres, zone), and ends the run when it is told to. Everything else a run is made
// of is a PART: one concern in a module of its own, listed in PARTS below and called in list
// order. A stage that adds a concern to the mode adds a module and one line to that list, so two
// stages can work side by side without touching each other's files.
//
//   A part is what its factory returns: createX(ctx, host) -> {
//     name,                    the key of its fields in campaign.snapshot(), and host.part(name)
//     build?(chapter)          once for a chapter, when it is built: {id, form, level, world, fields, barrels}
//     enter?(chapter, payload) at every start, last of all: the chapter is shown, the player
//                              stands at its start, the run's record is at its beginning
//     ready?(chapter, payload) at every start, when every part has entered: for a part that
//                              needs what the others have set up (the checkpoint of the start
//                              stores what the run begins with)
//     leave?()                 when the run is left for the title, the wave game or another chapter:
//                              give back whatever the part put on a shared system
//     drop?(chapter)           another chapter is about to be built, and this one, which build()
//                              was called with, goes for good: forget everything that was kept for
//                              it, and dispose of what the part drew for it. leave() came before.
//                              The same chapter may be built again later, as if for the first time
//     step?(dt)                once a simulation step of a run that is being played, after the
//                              path fields and the run's record have followed the player. A part
//                              that ends the run (host.fail, host.finish) ends the step: the
//                              parts after it are not called
//     end?(result)             the run has ended, finished or failed (result.done, result.failed):
//                              the part adds what it counted to `result`, which the end screen
//                              and 'campaign:end' carry, and does what an end means for it
//     scene?                   what a run that was just finished is seen off with: {on, step, skip,
//                              settle} (src/campaign/busout.js); main.js asks for it (scene())
//     snapshot?()              plain data: campaign.snapshot() carries it under the part's name
//   }
//   The factory is called once, with the page, while the context still holds the arena. It may
//   subscribe to events there; a listener must look whether a campaign run is on (host.playing).
//   It must create no three.js object outside build() and a run: the wave game's runs must find
//   the page's random stream exactly where the released game leaves it. (What a part makes for
//   the length of a run, as the squad makes its figures, it makes when the run is entered and
//   takes out of the scene when the run is left.)
//
//   `host` is what a part may ask of the frame:
//     run          the run's record {chapter, state, time, clock, metres, far, progress, zone,
//                  done, failed, walked, buildMs}: read it, the frame writes it
//     squad        the survivors, the human first (the player alone in the prologue)
//     chapter      the chapter being played, or null
//     playing      true while a campaign run is being played (not ended, not left)
//     fail(), finish()        end the run now; for a part's step()
//     endAtNextStep(how)      'failed' | 'done': for a listener, which runs in the middle of
//                             somebody else's step; the run is ended before anything else in the
//                             next step
//     startClock(from?)       the chapter's clock runs from now on (from `from` seconds, 0 when
//                             left out): the doors call it when the first shutter goes up
//     setDoor(id, step)       move a door: colliders, picture, path grids, ctx.nav
//     place(x, z, yaw, clock) for a part's enter(): the run begins there instead of at the
//                             chapter's start, with `clock` seconds on the chapter's clock, which
//                             runs on from there (a start at a checkpoint)
//     part(name)              another part, to call what it offers
//     next(id), before(id)    the id of the chapter that comes after one, or before it, or null;
//                             `first`: the id of the first
//     source(id)              a chapter's level as it is written (src/campaign/levels/), or null:
//                             for what must be known of a chapter that is not built yet. Of a
//                             chapter that is built, the form it was built from
//     group                   the THREE.Group everything of the mode hangs under (it is never
//                             moved or turned): for what a part draws for the length of a run and
//                             takes out again when the run is left
//     now()                   milliseconds on the clock the chapter's build is timed with
//
//   Every fact another part will show, sound or count leaves its part twice: as an event
//   'campaign:<noun>' with a plain payload (listed in src/events.js) and as a field of its
//   snapshot.
//
// The chapter stays loaded when the run is left: it is hidden, its drums are put away, and the
// next start of it shows it again. A start of another chapter drops it first (drop() below): one
// chapter is loaded at a time, never two, however often a page goes to and fro between them. It is
// built at the press that starts it, and nothing of a chapter is built ahead of that. A chapter whose ground comes in
// several forms (src/campaign/level.js) is loaded in the one of this run: a start in another one is a start of another
// chapter as far as that goes.
// Nothing of a chapter is in the scene's own list of children: everything hangs under one group
// that is made when the page starts, so the scene the arena is drawn from is the same before and
// after any number of visits.
import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { createBarrels } from '../barrels.js';
import { compileLevel, formsOf } from './level.js';
import { createLevelWorld } from './levelworld.js';
import { createFields } from './fields.js';
import { createBot } from './bot.js';
import { createUse } from './use.js';
import { createDoors } from './doors.js';
import { createGateEvent } from './events.js';
import { createBusDoor } from './bus.js';
import { createSquad } from './squad.js';
import { createFilm } from './film.js';
import { createRoad } from './road.js';
import { createCheckpoint } from './checkpoint.js';
import { createSpecials } from './specials.js';
import { createItems } from './items.js';
import { createSurvivor } from './survivor.js';
import { createGuide } from './guide.js';
import { createTouch } from './touch.js';
import { createOmens } from './omens.js';
import { createSound } from './sound.js';
import { createCoach } from './coach.js';
import { createSquadTalk } from './squadtalk.js';
import { createSquadBlip } from './squadblip.js';
import { createTidy } from './tidy.js';
import { LEVEL as C1_OLD_STREET, LEVEL_YARD as C1_WITH_YARD } from './levels/c1-oldstreet.js';
import { LEVEL as C2_WILLOW } from './levels/c2-willow.js';

/**
 * The chapters by their short id, the one the save data and the string table use ('campaign.chapter.c1'),
 * in the order they are played.
 * The first has two forms, one that ends in the waiting hall and one that goes on to the bus yard
 * behind it: CONFIG.campaign.yard says which it is now. What is loaded keeps the form it was built from (source()).
 */
export const CHAPTERS = {
  get c1() { return CONFIG.campaign.yard ? C1_WITH_YARD : C1_OLD_STREET; },
  c2: C2_WILLOW,
};
export const FIRST_CHAPTER = 'c1';

/** The chapter that comes after one, by its id, in the order of the list above; null after the last. */
export function nextChapter(id) {
  const ids = Object.keys(CHAPTERS);
  const i = ids.indexOf(id);
  return i >= 0 && i + 1 < ids.length ? ids[i + 1] : null;
}

/**
 * The parts of a run, in the order they are called. One line a part.
 *   checkpoint  first: a start at the stored checkpoint is decided before any other part
 *               enters (they read what it found); it stores a checkpoint when one is reached,
 *               and it keeps the count of retries
 *   use         what is in reach of the player, and the ring: the use control held, or standing
 *               still. Before every part that offers it a thing to work (they do so in build()),
 *               and so that what a full ring does is done before those parts step
 *   doors       the shutters: the first is shut until its chain is worked, which starts the
 *               chapter's clock and wakes the director; the last is pulled down from inside,
 *               which finishes the chapter
 *   gate        the gate's event: its clock, its steps, the hold, the loudspeaker
 *   bus         the Route 13 bus at the end of the yard: what its door does (nothing in a chapter
 *               that ends in the waiting hall)
 *   squad       the companions: who is in the run's list after the player, where each wants
 *               to stand and how its body gets there. After the doors and the gate (a shutter
 *               that went up or a gate that moved in this step is followed in it: the grids are
 *               the new ones), before the road, which reads where every survivor is
 *   film        the film of a chapter that plays before a sheet: when it stops and goes on, who turns,
 *               sets out and is held, the generator, the reel, the storehouse's door (nothing in a
 *               chapter without one). After the use part and the squad, whose hands it reads, and
 *               before the road, of which it orders its tides: they begin in the same step
 *   road        the director, the infected it orders, the Standers, who is left behind. After
 *               the three above: a shutter that opens or a hold that begins in a step is heard
 *               in it
 *   specials    the journey's own infected, the Mole, the Gong-Beater and the Lamp-Snuffer: when
 *               each is made and what becomes of it. After the road, whose draws it begins its own
 *               random streams from and whose records of the survivors it reads
 *   items       what lies on the road and how it is taken: guns, medicine, ammunition, grenades
 *   survivor    the player's rules: the health cap, medicine, going down, the bar, standing
 *               up alone, and dying, which fails the chapter
 *   touch       the two held buttons of the touch controls, 用 / USE and 药 / MED: there while a
 *               run is, shown while there is something to use and a box to use. After `use`
 *               and `survivor`, whose facts it shows
 *   guide       what the player is to do next and which way that lies, for the objective line:
 *               after everything it reads (the doors, the gate, the survivor) has stepped
 *   omens       what is seen before a tide: the lamps near the player dip twice
 *   sound       what the mode sounds like: the bed that follows the director, the cues of the
 *               doors, the gate, the loudspeaker, medicine, going down, things taken. After the
 *               parts it reads (road, survivor); it listens only while a run is on
 *   coach       what a first run is told, each line at its first occasion and once for a save:
 *               after the parts it reads (items, survivor, road, gate)
 *   squadtalk   what the companions say: one line at a time, chosen from the run's facts and a
 *               look at the road. After the parts whose facts it hears (road, doors, items, squad)
 *   squadblip   the two notes before a companion's line
 *   tidy        last: when the run is left, the play HUD goes back to what a fresh page has
 */
export const PARTS = [
  createCheckpoint, createUse, createDoors, createGateEvent, createBusDoor, createSquad, createFilm, createRoad, createSpecials, createItems, createSurvivor,
  createTouch, createGuide, createOmens, createSound, createCoach,
  createSquadTalk, createSquadBlip,
  createTidy,
];

/**
 * @param {object} ctx  the shared context of main.js, with every system built and the arena in
 *   place. `ctx.endRun(result)` (main.js) is how a run that is finished or failed is ended.
 * @param {Function[]} [partFactories]  the parts of a run (PARTS unless a test brings its own)
 * @returns {{
 *   enter: (payload?: {chapter?: string, resume?: boolean}) => void, leave: () => void,
 *   step: (dt: number) => void, bot: (dt: number) => void, endView: (result: object) => object|null, next: (id: string) => string|null, drop: (id: string) => void,
 *   snapshot: () => object, fail: () => boolean, finish: () => boolean,
 *   setDoor: (id: string, step: number) => object|null, stored: () => object|null,
 *   record: (chapter: string) => {done: boolean, best: number|null, lamps: number}|null,
 *   picked: () => string, choose: (chapter: string) => boolean,
 *   part: (name: string) => object|null, scene: () => object|null, botKind: string,
 * }}
 *   enter     chapter: a key of CHAPTERS. Whoever goes back into a run names it; where none is named, a
 *             retry is of the chapter that is loaded, a start at the stored checkpoint of the
 *             checkpoint's own, and any other start of the first (chapterOf below). resume: true
 *             starts at the stored checkpoint when there is one for this chapter (the part
 *             `checkpoint`, src/campaign/checkpoint.js); any other start is from the beginning
 *             and replaces what is stored (owner's decision B-6), unless that is a place reached in
 *             another chapter. retry: true with resume: the run that is on is given up for its
 *             checkpoint, which counts as a retry
 *   stored    what storage holds, for the screens: null, or {chapter, id, zh, en, beyond, time,
 *             downs, retries, health, floor, guns}: the chapter, the checkpoint's id and its name
 *             in both languages, whether it lies beyond the chapter's start, the run's clock there,
 *             the tally so far, the health a start there gives, the least a start beyond the
 *             chapter's start gives, and the guns a start there gives ([{id, mag, reserve}],
 *             loaded beyond the chapter's start). It reads storage; no chapter is built
 *   record    what storage holds of a chapter that was played, for the screens: null, or {done,
 *             best, lamps, disturbed?}: whether it was finished, the least clock of a finished run in seconds and the most
 *             who arrived (null when none), and the fewest of its audience a run disturbed, where one is kept. It reads storage; no chapter is built
 *   picked, choose  the id of the chapter the title chooses, as it was chosen, begun or led on to last,
 *             and the choice of one, which storage keeps. They read storage; no chapter is built
 *   source    a chapter's level as it is written, or null: for a tool that changes a number of it before
 *             the chapter is built
 *   next      the id of the chapter that comes after one, or null after the last
 *   drop      a chapter that is loaded and not being played goes for good, as when another is started
 *   endView   where the finished screen of that result looks from, as its level says it (`endView`,
 *             src/campaign/level.js), or null: the view goes round the player
 *   scene     what a run that has just been finished is seen off with, or null: the `scene` of the
 *             part that has one on (src/campaign/busout.js): {on, step(dt, camera), skip(), settle()}.
 *             The run is over and stored by then; main.js shows it before the end screen
 *   snapshot  {chapter, form (of the chapter's ground, 'b-c'; none where it has one only), progress (0 to 1), metres, far, zone, state ('none' | 'playing' | 'done' |
 *             'failed'), time, clock, done, failed, walked, buildMs}: metres of the way behind the
 *             player now, `far` the most there has been, `walked` the metres the body has moved;
 *             `time` the simulation seconds since the run was entered, `clock` the chapter's clock,
 *             which stands at 0 until the first shutter is up and is the time of the result; and
 *             under each part's name what that part's snapshot() gives
 *   fail, finish  end the run that is being played, as failed or as finished; false when no run
 *             is being played. The run's own rules call them; a test may. While the game is
 *             paused the end is carried out by the first step after the pause.
 *   setDoor   move a door of the chapter being played to a step (0 is shut): in the colliders, in
 *             the picture and in the path grids, and ctx.nav is the grid with the door as it
 *             stands now. Returns the door, or null when no chapter is being played. This is the
 *             call for a rule or an event that works a door.
 *   part      a part of the run by its name, or null
 *   botKind   which bot debug.bot switches on: 'shooter' (the default) or 'idle'; a name the
 *             build does not know plays as the shooter (src/campaign/bot.js)
 *   Also, for tools: `chapter` (the one that is loaded, null until the first start: {id, form, level, world, fields, barrels}),
 *   `group` (the THREE.Group every chapter hangs under), `parts` (the parts in their order),
 *   `botStats`, and `clock`, the clock that buildMs and the fields' timings are read from
 *   (performance.now unless a harness replaces it).
 */
export function createCampaign(ctx, partFactories = PARTS) {
  const player = ctx.player;

  // Made with the page and empty until a chapter is built: the scene never gains a child later.
  const group = new THREE.Group();
  group.name = 'campaign';
  ctx.scene.add(group);

  // Whom the infected hunt (design 5.4). The wave game's list is the player alone; the prologue's
  // is too, and the squad of milestone 2 joins the campaign's list.
  // While a run is on, ctx.survivors is the run's list: the player's own object first, then the
  // companions (the part `squad` sizes it when a run is entered, by CONFIG.campaign.squad.size),
  // and ctx.navs is the list of their path fields, index for index. Outside a run ctx.survivors
  // is the wave game's list again and ctx.navs is null.
  const waveSurvivors = ctx.survivors || [player];
  ctx.survivors = waveSurvivors;
  ctx.navs = null;
  const squad = [player];

  const built = {};               // chapter id -> {id, form, source, level, world, fields, barrels}: the one that is loaded
  let current = null;             // the chapter of the run being played
  let pendingEnd = null;          // 'failed' | 'done': decided inside an event, carried out by the next step
  const run = {
    chapter: null, form: null, state: 'none', time: 0, clock: 0, metres: 0, far: 0, progress: 0, zone: null,
    done: false, failed: false, walked: 0, buildMs: 0,
  };
  let clockRuns = false;          // the chapter's clock has been started (host.startClock)
  let lastX = 0;
  let lastZ = 0;

  const api = {
    enter, leave, step, bot, snapshot, fail, finish, setDoor, part, stored, record, picked, choose, scene, endView, next: nextChapter, drop,
    source: (id) => host.source(id),
    chapter: null,
    group,
    parts: [],
    botKind: 'shooter',
    botStats: null,
    clock: () => performance.now(),
  };

  // What a part may ask of the frame (the contract is at the top of this file).
  const host = {
    run, squad, fail, finish, setDoor, part, place, group,
    now: () => api.clock(),
    // The director's and the gate's numbers are those of a survivor alone: the player walks
    // alone, or the companions are stand-ins that do not fight (CONFIG.campaign.squad.armed).
    get solo() { return squad.length <= 1 || !CONFIG.campaign.squad.armed; },
    source: (id) => (built[id] ? built[id].source : CHAPTERS[id] || null),
    first: FIRST_CHAPTER,
    next: nextChapter,
    before: (id) => Object.keys(CHAPTERS).find((one) => nextChapter(one) === id) || null,
    get chapter() { return current; },
    get playing() { return !!current && run.state === 'playing' && ctx.game === 'campaign'; },
    endAtNextStep(how) { if (current && run.state === 'playing') pendingEnd = how === 'done' ? 'done' : 'failed'; },
    startClock(from) {
      if (!current || run.state !== 'playing') return;
      if (!clockRuns || from > 0) run.clock = from > 0 ? from : 0;
      clockRuns = true;
    },
  };
  const parts = api.parts;
  for (const make of partFactories) parts.push(make(ctx, host));
  function part(name) {
    for (const p of parts) if (p.name === name) return p;
    return null;
  }

  const botDriver = createBot(ctx, () => current, () => api.botKind);
  api.botStats = botDriver.stats;

  /** The form of a chapter's ground that a start has (the part `checkpoint` knows), or null where it has one only. */
  function formOf(id, payload) {
    const p = part('checkpoint');
    if (p && typeof p.formFor === 'function') return p.formFor(id, payload, built[id] ? built[id].form : null);
    return formsOf(CHAPTERS[id])[0] || null;
  }

  function build(id, form) {
    if (built[id]) return built[id];
    const t0 = api.clock();
    const source = CHAPTERS[id];
    const level = compileLevel(source, form ? { form } : undefined);
    const world = createLevelWorld(ctx, level, { parent: group });
    const barrels = createBarrels(ctx, world, world.group);
    barrels.setActive(false);
    const fields = createFields(level, { survivors: squad.length });
    fields.now = () => api.clock();
    built[id] = { id, form, source, level, world, fields, barrels };
    // A door that moves makes the survivors' grids again (fields.onDoorChange). Everything that
    // paths reads ctx.nav at each use, so the new grid is handed out here, whoever moved the
    // door; a chapter that is not being played has nothing in the context to replace.
    fields.onGrids = () => { if (current === built[id]) ctx.nav = fields.bySurvivor[0]; };
    for (const p of parts) if (p.build) p.build(built[id]);
    run.buildMs = api.clock() - t0;
    return built[id];
  }

  /**
   * A chapter goes for good: every part forgets it, then its drums, its path fields and its world
   * give back what they hold of the page and of the graphics card. Not the one that is being played.
   */
  function drop(id) {
    const c = built[id];
    if (!c || c === current) return;
    for (const p of parts) if (p.drop) p.drop(c);
    c.fields.onGrids = null;
    c.barrels.dispose();
    c.world.dispose();
    delete built[id];
    if (api.chapter === c) api.chapter = null;
  }

  /** The chapter a start is of: the one it names, or see the contract of enter() above. */
  function chapterOf(payload) {
    if (payload && payload.chapter) return payload.chapter;
    if (payload && payload.resume) {
      if (payload.retry && api.chapter) return api.chapter.id;
      const kept = stored();
      if (kept && CHAPTERS[kept.chapter]) return kept.chapter;
    }
    return FIRST_CHAPTER;
  }

  function setDoor(id, step) {
    const c = current;
    if (!c) return null;
    const door = c.level.doors[id];
    if (!door) throw new Error(`campaign: no door "${id}" in chapter "${c.id}"`);
    const stood = door.step;
    c.world.setDoor(id, step);
    if (door.step !== stood) c.fields.onDoorChange();     // which hands the new grid to ctx.nav (build)
    return door;
  }

  /** What storage holds of a run, for the title's button (the part `checkpoint` knows). */
  function stored() {
    const p = part('checkpoint');
    return p && typeof p.stored === 'function' ? p.stored() : null;
  }

  /** What storage holds of a chapter that was played, for the title (the part `checkpoint` knows). */
  function record(chapterId) {
    const p = part('checkpoint');
    return p && typeof p.record === 'function' ? p.record(chapterId) : null;
  }

  /** The chapter the title chooses (the part `checkpoint` knows), and the choice of one, which is kept. */
  function picked() {
    const p = part('checkpoint');
    return p && typeof p.picked === 'function' ? p.picked() : FIRST_CHAPTER;
  }
  function choose(id) {
    const p = part('checkpoint');
    return !!p && typeof p.choose === 'function' && p.choose(id);
  }

  /**
   * The run begins at (x, z), looking along `yaw`, with `clock` seconds on the chapter's clock: a
   * part's enter() calls this for a start at a checkpoint. A clock that was running there runs on
   * from the first step (the shutter that started it is behind the player); one that stood at 0
   * waits for its shutter as at any start. `run.time` is not the clock: it counts from this
   * start. Where the player is on the way is worked out again, and the farthest point of the run
   * is this one.
   */
  function place(x, z, yaw, clock) {
    if (!current) return;
    player.pos.set(x, 0, z);
    if (Number.isFinite(yaw)) player.yaw = yaw;
    const mates = part('squad');
    if (mates) mates.fallIn();      // the companions stand round the player before the fields are put on them
    current.fields.place(squad);
    if (Number.isFinite(clock) && clock > 0) host.startClock(clock);
    lastX = x;
    lastZ = z;
    run.far = 0;
    track();
  }

  function enter(payload) {
    const id = chapterOf(payload);
    if (!CHAPTERS[id]) throw new Error(`campaign: no chapter "${id}"`);
    // One chapter is loaded at a time. The one that was played goes before the other is built: first
    // out of every part as when it is left for the title, then for good. (The same chapter again in the same form, as
    // at a retry, is neither left nor built.)
    const form = formOf(id, payload);
    if (current && (current.id !== id || current.form !== form)) leave();
    for (const other of Object.keys(built)) if (other !== id || built[other].form !== form) drop(other);
    const c = build(id, form);
    current = c;
    api.chapter = c;
    pendingEnd = null;

    // The chapter's world, the human's path field and the chapter's drums are the context's now.
    // main.js has just reset every system against the arena; what stands in a world is reset
    // again here, in this one.
    ctx.world = c.world;
    ctx.nav = c.fields.bySurvivor[0];
    ctx.barrels = c.barrels;
    ctx.survivors = squad;
    ctx.navs = c.fields.bySurvivor;
    c.barrels.setActive(true);
    c.barrels.reset();
    player.reset();                 // at the chapter's start now: the world's playerStart
    // The run's survivors, before anything reads the list: the part `squad` sizes it and stands
    // the companions round the player; then there is a field for each of them, on each of them.
    const mates = part('squad');
    if (mates) mates.muster(c);
    c.fields.place(squad);
    c.world.setVisible(true);       // after the camera has moved: the lights go to the lamps nearest it
    botDriver.reset();

    run.chapter = id;
    run.form = c.form;
    run.state = 'playing';
    run.time = 0;
    run.clock = 0;
    clockRuns = false;
    run.done = false;
    run.failed = false;
    run.walked = 0;
    run.far = 0;
    run.zone = null;                // a zone of the chapter before is no zone of this one
    lastX = player.pos.x;
    lastZ = player.pos.z;
    track();
    // The parts last: each finds the chapter shown, the player placed and the run at its beginning.
    for (const p of parts) if (p.enter) p.enter(c, payload);
    for (const p of parts) if (p.ready) p.ready(c, payload);
  }

  function leave() {
    if (!current) return;
    for (const p of parts) if (p.leave) p.leave();
    current.world.setVisible(false);
    current.barrels.setActive(false);
    ctx.survivors = waveSurvivors;
    ctx.navs = null;
    // src/games.js puts the arena's world, path field and drums back into the context after this.
    current = null;
    pendingEnd = null;
    if (run.state === 'playing') run.state = 'none';
  }

  /** Where the player is: metres of the way behind them, the share of the whole, the zone. */
  function track() {
    const c = current;
    const x = player.pos.x;
    const z = player.pos.z;
    run.walked += Math.hypot(x - lastX, z - lastZ);
    lastX = x;
    lastZ = z;
    const metres = c.fields.metresAt(x, z);
    if (metres !== null) {
      run.metres = Math.min(c.level.length, Math.max(0, metres));
      run.progress = run.metres / c.level.length;
      if (run.metres > run.far) run.far = run.metres;
    }
    const zone = c.level.zoneAt(x, z);
    if (zone) run.zone = zone.id;
  }

  function end(how) {
    if (!current || run.state !== 'playing') return false;
    // main.js ends a run only while it is being played. Under the pause screen the end waits for
    // the first step after it: a run must not say it is over while its clock stands and the
    // pause screen is still up.
    if (ctx.state && ctx.state.mode !== 'playing') { pendingEnd = how; return true; }
    pendingEnd = null;
    run.state = how;
    run.done = how === 'done';
    run.failed = how === 'failed';
    // What the run came to: its time is the chapter's clock, which the first shutter started.
    // The parts add what they counted (the times down, the retries) and do what an end means for
    // them (a finished chapter clears its checkpoint) before any screen.
    const result = { chapter: run.chapter, done: run.done, failed: run.failed, time: run.clock, metres: run.metres, progress: run.progress };
    for (const p of parts) if (p.end) p.end(result);
    if (typeof ctx.endRun === 'function') ctx.endRun(result);
    return true;
  }
  function fail() { return end('failed'); }
  function finish() { return end('done'); }

  function step(dt) {
    const c = current;
    if (!c || run.state !== 'playing') return;
    if (pendingEnd) { end(pendingEnd); return; }
    c.fields.update(dt, squad);
    run.time += dt;
    if (clockRuns) run.clock += dt;
    track();
    for (const p of parts) {
      if (p.step) p.step(dt);
      if (run.state !== 'playing' || current !== c) return;      // a part ended the run
    }
  }

  /** What a run that has just been finished is seen off with, or null: the `scene` of the part that has one on. */
  function scene() {
    for (const p of parts) if (p.scene && p.scene.on) return p.scene;
    return null;
  }

  function endView(result) {
    const c = result ? built[result.chapter] : null;
    const views = c ? c.level.endView : null;
    return (views && views[result.view || 'done']) || null;
  }

  function bot(dt) {
    botDriver.step(dt);
  }

  function snapshot() {
    const snap = {
      chapter: run.chapter, ...(run.form ? { form: run.form } : null), progress: run.progress, metres: run.metres, far: run.far, zone: run.zone,
      state: run.state, time: run.time, clock: run.clock, done: run.done, failed: run.failed, walked: run.walked, buildMs: run.buildMs,
    };
    for (const p of parts) if (p.snapshot) snap[p.name] = p.snapshot();
    return snap;
  }

  return api;
}
