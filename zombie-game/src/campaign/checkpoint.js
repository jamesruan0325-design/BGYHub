// A part of a campaign run (src/campaign/index.js): the checkpoints (design 6.6, 7.4; owner's
// decisions B-6 and B-7).
//
// A checkpoint is the run as it stood at one place of the chapter, written to storage at once
// under `zombie-night:campaign` (src/campaign/save.js): the place, the chapter's clock, the run's
// draws with what the director has laid since, each survivor's health, medicine and bar (the
// companions' in a block of their own: src/campaign/squadlife.js, store), every
// gun's magazine and reserve, the grenades, the item spots that were emptied, the doors as they
// stood, and what the result counts. The chapter's checkpoints are the level's list: the start,
// written when a run begins there, and each later one when the player has passed it (in the
// prologue the market's north door, and the far side of the gate). A player who is down writes
// one too, crawling past its place (owner's decision D-3). A checkpoint that names a door lies
// behind a door an event opens: it counts as passed only when that event says a body is through
// (the gate: beyond its line once the hold is over, or from the step at which passing ends it).
// A checkpoint that names a shutter in `shut` is a room on the way, the waiting hall before the
// bus yard: it counts when that shutter has come down behind the squad (src/campaign/doors.js),
// and a run that starts there finds it down and the room's other shutter as it stood.
// Beside companions a checkpoint is a shelter: everybody's count of falls starts again when it is
// passed, before it is written, so the next fall has the longest bar. A run of one has no such
// rule. The dead stand again there (src/campaign/squadlife.js, back), after it is written.
//
//   start({game: 'campaign'})                 begins the chapter and replaces what is stored
//   start({game: 'campaign', resume: true})   begins at the stored checkpoint, or at the beginning
//                                             when none is stored for this chapter
//   start({game: 'campaign', resume: true, retry: true})   the same, for a run that is given up to
//                                             go back to its checkpoint (the pause screen's button):
//                                             the stored tally gets one more retry first, as it
//                                             does when a run fails
//
// A start at a checkpoint has what was carried there, the same draws (the same gun on the table,
// the same Standers, the same things), what was taken still taken, the doors as they stood and
// the clock where it was. The player stands, whatever they did when it was written, with at
// least rules.resumeHealth health beyond the chapter's start (D-2) and with all of it at the
// start; what is stored stays the health as it was. The guns are loaded the same way (owner's
// decision E-4): beyond the chapter's start every gun that was carried has its magazine full and
// at least rules.resumeAmmo.magazines magazines' worth in reserve, and what is stored stays what
// was carried (resumeGuns below; the survivor part hands the answer to the guns). The companions
// start there by the same rules: on their feet, the dead among them, with the health that was
// stored and at least rules.resumeHealth, their boxes and falls as stored, their magazines full;
// fresh, with the boxes they start with, at the chapter's start and where the stored checkpoint
// has nothing of them (it was written by a run of one, or before companions were kept). The infected
// are placed afresh by the director. The drums stand again: a checkpoint does not keep them.
//
// This part is the first of the run's parts, so that in enter() the others find `resume` set:
// each restores what is its own (the survivor part health, medicine, bar and guns; the squad's
// part the companions; the items part what lies and what was taken; the road part the director's
// draws; the part of the journey's own infected their plans).
//
// The end of a run: a failed one adds a retry to the stored checkpoint; a finished one clears
// the checkpoint and records the chapter as done with its time and where it ends (endOf: a time to
// the waiting hall is none to the bus). The run's result carries
// `retries` (and `downs` from the survivor part, `time` from the frame): the time and the times
// down of the line of play that got there, and how often it was taken up again after failing.
// It carries `downsAll` as well: the times down in every try since the chapter was begun (D-10).
// The times down of a try that fails after its checkpoint would go with that try; they are kept
// on the stored checkpoint's tally instead, and every later checkpoint carries them on. A failed
// run's result says in `next` where the next try starts and with what.
//
// What leaves this part (src/events.js): 'campaign:checkpoint'; snapshot(), which
// campaign.snapshot() carries as `checkpoint`; stored() and record() for the screens.
import { CONFIG } from '../config.js';
import { writeCheckpoint, readCheckpoint, readSave, finishChapter, countRetry, chapterRecord } from './save.js';

/**
 * A list of draws made for a shorter list of spots, filled up with nothing: how a checkpoint that
 * was stored before the level got more spots goes on (the level's `grown`; drawsFit below).
 */
const filled = (list, of) => (list.length < of.length ? [...list, ...new Array(of.length - list.length).fill(null)] : list);

const PAST = 0.5;      // metres of the way beyond a checkpoint's place at which it counts as passed

/**
 * The guns a start at a stored checkpoint gives (owner's decision E-4), in the form they are
 * stored in: {current, grenades, guns: [{id, mag, reserve}]}, reserve null for a gun whose
 * reserve is endless. Nothing of `weapons` is changed; the answer is a record of its own.
 *
 * At the chapter's start (`beyond` false) a gun has what was stored, cut to what the gun holds.
 * Beyond it, the magazine is full and the reserve is what was stored and at least `magazines`
 * magazines' worth, never more than the gun's most. A gun this build does not have is left out,
 * as the guns themselves pass it over (src/weapons.js, restore). The grenades and the gun in the
 * hand are as stored.
 * @param {{current: string, grenades: number, guns: {id: string, mag: number, reserve: number|null}[]}|null} weapons
 * @param {boolean} beyond       the start lies beyond the chapter's start
 * @param {number} [magazines]   rules.resumeAmmo.magazines
 * @param {object} [defs]        the guns' numbers by id (CONFIG.weapons)
 */
export function resumeGuns(weapons, beyond, magazines = CONFIG.campaign.rules.resumeAmmo.magazines, defs = CONFIG.weapons) {
  if (!weapons || !Array.isArray(weapons.guns)) return null;
  const whole = (n, most) => Math.min(most, Math.max(0, Math.floor(+n) || 0));
  const guns = [];
  for (const g of weapons.guns) {
    const def = g && typeof g.id === 'string' ? defs[g.id] : null;
    if (!def) continue;
    const endless = !Number.isFinite(def.reserveMax);
    const least = beyond ? Math.min(def.reserveMax, Math.max(0, Math.round(magazines * def.magSize))) : 0;
    guns.push({
      id: g.id,
      mag: beyond ? def.magSize : whole(g.mag, def.magSize),
      reserve: endless ? null : Math.max(least, whole(g.reserve, def.reserveMax)),
    });
  }
  return { current: weapons.current, grenades: weapons.grenades, guns };
}

/**
 * Are the draws of a stored checkpoint (guns, things, sleepers) as many as `spots` of its level
 * ({weapon, item, dormant}; the level as written or as built, the lists are alike)? Drawn for
 * other spots, it is a checkpoint of another level's: no run goes on from it, and no screen
 * offers to. `grown` ({weapon?, item?, dormant?}): how many spots the level had before it was
 * made longer at its far end: draws for exactly that many fit too, and at the new spots lies
 * nothing.
 */
export function drawsFit(draws, spots, grown = {}) {
  const same = (list, of, was) => list.length === (of || []).length || (was > 0 && list.length === was);
  return !!spots && same(draws.guns, spots.weapon, grown.weapon) && same(draws.items, spots.item, grown.item) && same(draws.standers, spots.dormant, grown.dormant);
}

/**
 * @param {object} ctx   the shared context (events, player, weapons)
 * @param {object} host  the frame of the run (src/campaign/index.js)
 * @returns the part {name: 'checkpoint', enter, ready, step, end, snapshot} and:
 *     resume      null, or the stored checkpoint this run started at (src/campaign/save.js)
 *     beyond      true when this run started at a checkpoint beyond the chapter's start
 *     sealed      true when it started at one that is a room on the way (`shut`)
 *     armed       null, or what this run starts armed with, in the stored form: the guns of
 *                 `resume`, loaded beyond the chapter's start (resumeGuns), with its grenades
 *     reached     the id of the last checkpoint of this run
 *     retries     how often this line of play failed and was taken up again
 *     stored()    for the screens: null, or {chapter, id, zh, en, beyond, time, downs, retries,
 *                 health, floor, guns}: the chapter, the checkpoint's id and its two names, whether
 *                 it lies beyond the chapter's start (the start is stored too, and going on from
 *                 it is beginning again), the run's clock there, the tally so far, the health a
 *                 start there gives, the least a start beyond the chapter's start ever gives
 *                 (rules.resumeHealth), and the guns a start there gives, [{id, mag, reserve}]
 *                 with reserve null for an endless one (resumeGuns: loaded beyond the start)
 *     record(id)  for the screens: null when the save holds nothing of chapter `id`, or
 *                 {done, best}: whether it was finished, and the least clock of a finished run
 *     write(id)   stores the run as it stands as the checkpoint `id` of the level. Returns true
 *                 when storage took it. The part calls it itself; a tool may
 */
export function createCheckpoint(ctx, host) {
  const events = ctx.events;
  const R = CONFIG.campaign.rules;
  let chapter = null;
  let resume = null;
  let sealed = false;         // `resume` lies in a room on the way, whose shutter is down
  let reached = null;         // the level's checkpoint record that was reached last
  let waiting = [];           // the level's checkpoints still ahead
  let retries = 0;
  let wrote = 0;              // checkpoints stored in this run
  let refused = 0;            // writes storage would not take
  let lost = 0;               // times down in tries that failed, after the checkpoint this line of play went on from
  let live = false;           // a run was entered and has neither ended nor been left

  const named = (level, id) => level.checkpoints.find((cp) => cp.id === id) || null;
  /** The checkpoint a chapter begins at: the one called 'start', or the first of the list. */
  const startOf = (list) => list.find((cp) => cp.id === 'start') || list[0] || null;
  /** Times the player has gone down in this run, as the survivor part counts them. */
  const downsNow = () => { const s = host.part('survivor'); return s ? s.downs : 0; };

  function enter(c, payload) {
    chapter = c;
    resume = null;
    sealed = false;
    retries = 0;
    wrote = 0;
    refused = 0;
    const level = c.level;
    reached = startOf(level.checkpoints);
    // A run given up for its checkpoint counts as one that failed: one more retry on the stored
    // tally, and its times down are kept there (the survivor part, which enters after this one,
    // still holds them).
    const givenUp = live ? lost + downsNow() : undefined;
    lost = 0;
    live = true;
    if (payload && payload.resume) {
      if (payload.retry) countRetry(c.id, givenUp);
      const kept = readCheckpoint();
      const at = kept && kept.chapter === c.id ? named(level, kept.id) : null;
      // A checkpoint this build cannot place (another level's, an edited one) is no checkpoint:
      // the run begins at the beginning.
      if (at && drawsFit(kept.draws, level.spots, level.grown)) {
        resume = kept;
        kept.draws.guns = filled(kept.draws.guns, level.spots.weapon);
        kept.draws.items = filled(kept.draws.items, level.spots.item);
        kept.draws.standers = filled(kept.draws.standers, level.spots.dormant);
        reached = at;
        retries = kept.tally.retries;
        lost = kept.tally.downsAll - kept.tally.downs;
        // A checkpoint behind a door an event opens (the gate, owner's decision D-1): the run
        // finds that door open all the way, whatever step it had reached when this was written.
        // The motor has run on to its end since, and the part of the event finds its event had.
        // The same goes for such a door behind a checkpoint farther up the way.
        for (const cp of level.checkpoints) if (cp.door && cp.metres <= at.metres) kept.doors[cp.door] = level.doors[cp.door].steps;
        // In a room on the way the shutter behind the squad is down: that is what made it count.
        sealed = !!at.shut;
        if (sealed) kept.doors[at.shut] = 0;
        const spot = at.spawn[0];
        host.place(spot.x, spot.z, Number.isFinite(at.yaw) ? at.yaw : level.start.yaw, kept.time);
      }
    }
    // What lies ahead: every checkpoint farther along the way than the one the run begins at.
    waiting = level.checkpoints.filter((cp) => cp !== reached && cp.metres !== null && (reached === null || cp.metres > reached.metres));
  }

  /** Every part has entered: the run stands as it begins. */
  function ready() {
    if (resume) {
      // The doors as they stood. The doors part reads `resume.doors` in its enter() (it has
      // entered by now); the steps are set here for a list of parts without it.
      for (const id of Object.keys(resume.doors)) {
        const door = chapter.level.doors[id];
        if (door && resume.doors[id] <= door.steps && door.step !== resume.doors[id]) host.setDoor(id, resume.doors[id]);
      }
      events.emit('campaign:checkpoint', said(reached, 'resume'));
    } else if (reached) {
      write(reached.id);
    }
  }

  // `time` is the chapter's clock (the one the first shutter starts and the result reports).
  const said = (cp, how) => ({ id: cp.id, zh: cp.zh, en: cp.en, time: host.run.clock, how, stored: how !== 'refused' });

  function write(id) {
    if (!chapter || !host.playing) return false;
    const level = chapter.level;
    const cp = named(level, id);
    const road = host.part('road');
    const survivor = host.part('survivor');
    const items = host.part('items');
    const company = host.part('squad');
    const squad = company && typeof company.store === 'function' ? company.store() : null;
    const three = host.part('specials');
    const specials = three ? three.store() : null;
    // Without the guns' own stored form there is no checkpoint to write (a stage of a test that has no guns).
    if (!cp || !road || !road.draws || !survivor || !ctx.weapons || typeof ctx.weapons.snapshot !== 'function') return false;
    const doors = {};
    for (const key of Object.keys(level.doors)) doors[key] = level.doors[key].step;
    const draws = road.draws;
    const weapons = ctx.weapons.snapshot();
    // Written from the ground, the hand holds the pistol alone: the gun that was put away for it
    // is the one a start from here has in the hand.
    if (survivor.down && survivor.held) weapons.current = survivor.held;
    const ok = !!writeCheckpoint({
      chapter: chapter.id, id: cp.id, time: host.run.clock,
      // The items of the draw with what the director has ordered onto the road since: on a start
      // from here the same things lie in the same places.
      draws: { guns: draws.guns, standers: draws.standers, items: items ? items.laid : draws.items },
      survivors: survivor.store(),
      ...(squad ? { squad } : null),
      ...(specials ? { specials } : null),
      weapons,
      taken: items ? items.taken.slice().sort((a, b) => a - b) : [],
      doors,
      tally: { downs: survivor.downs, retries, downsAll: lost + survivor.downs },
    });
    reached = cp;
    if (ok) wrote += 1; else refused += 1;
    // Said also when storage refused it (a private window, a full disk): the place was reached,
    // only a later start cannot begin there.
    events.emit('campaign:checkpoint', said(cp, ok ? (cp.id === 'start' ? 'start' : 'passed') : 'refused'));
    return ok;
  }

  function step() {
    if (!chapter || waiting.length === 0) return;
    // From the ground as well (D-3): a start from here stands, whoever wrote it.
    if (!ctx.player.alive) return;
    const next = waiting[0];
    const level = chapter.level;
    // A room on the way counts when its shutter is down behind the squad, wherever in the room
    // whoever pulled it stands. (The doors part closes it later in a step than this one looks:
    // the place is stored in the step after.) Any other place counts once it is passed.
    if (next.shut ? level.doors[next.shut].step > 0 : host.run.metres < next.metres + PAST) return;
    // Behind a door an event opens: only when that event says a body is through it.
    if (next.door) {
      const gate = host.part('gate');
      if (gate && gate.door === next.door && !gate.through()) return;
    }
    waiting.shift();
    const survivor = host.part('survivor');
    if (survivor && typeof survivor.shelter === 'function') survivor.shelter();
    write(next.id);
  }

  /** The run has ended (src/campaign/index.js calls every part's end() with its result). */
  function end(result) {
    live = false;
    result.retries = retries;
    result.checkpoint = reached ? reached.id : null;
    result.downsAll = lost + downsNow();
    if (result.done) {
      // Finished: the checkpoint is gone and the chapter is done, with its time. The lamps are
      // the survivors who arrived (design 6.5): the player, and of a squad every companion who
      // is on their feet, or lies inside the last room, when its shutter is down. Whoever was
      // left on the ground outside, or is dead, has no lamp (H-5). Beside a squad the result
      // names them (`arrived`: 'you' and the companions' ids).
      let lamps = 0;
      const squad = host.part('squad');
      if (host.squad.length > 1 && squad && typeof squad.arrived === 'function') {
        result.arrived = squad.arrived();
        lamps = result.arrived.length;
      } else {
        for (const s of host.squad) if (s.alive !== false && !s.standIn) lamps += 1;
      }
      finishChapter(result.chapter, { lamps, time: result.time }, endOf(result.chapter));
    } else if (result.failed) {
      countRetry(result.chapter, result.downsAll);
      result.next = nextStart(result.chapter);
    }
  }

  /** The run was left for the title or the wave game: nothing of it is given up later. */
  function leave() {
    live = false;
  }

  /** The health a start at a stored checkpoint gives: all of it at the chapter's start, at least resumeHealth beyond. */
  function healthAt(kept, beyond) {
    const most = ctx.player && ctx.player.maxHealth > 0 ? ctx.player.maxHealth : 100;
    if (!beyond) return most;
    const human = kept.survivors.find((s) => s.id === 'human') || kept.survivors[0];
    return Math.min(most, Math.max(R.resumeHealth, human.health));
  }

  /**
   * Where a chapter ends, for its record: 'bus' where its level has the bus (src/campaign/bus.js), else null, the
   * waiting hall. Read from the level as it is written: the title asks before any chapter is built.
   */
  function endOf(chapterId) {
    const source = host.source(chapterId);
    return source && (source.events || []).some((e) => e.kind === 'bus') ? 'bus' : null;
  }

  function stored() {
    const save = readSave();
    const kept = save ? save.checkpoint : null;
    if (!kept) return null;
    // The names are the level's, in both languages, read from the level as it is written: the
    // title asks before any chapter is built. A checkpoint of a chapter or a place this build
    // does not have, or with draws for other spots, is no checkpoint for it (enter() asks the same).
    const source = host.source(kept.chapter);
    const list = source ? source.checkpoints || [] : [];
    const cp = list.find((c) => c.id === kept.id) || null;
    if (!cp || !drawsFit(kept.draws, source.spots, source.grown)) return null;
    // The chapter's start is the checkpoint a run begins at (enter() above takes the same one).
    const beyond = cp !== startOf(list);
    return {
      chapter: kept.chapter, id: kept.id, zh: cp.zh || null, en: cp.en || null, beyond,
      time: kept.time, downs: kept.tally.downs, retries: kept.tally.retries,
      health: healthAt(kept, beyond), floor: R.resumeHealth,
      guns: (resumeGuns(kept.weapons, beyond) || { guns: [] }).guns,
    };
  }

  /**
   * Where the next try of a chapter starts, and with what: {id, zh, en, beyond, health, clock}.
   * The stored checkpoint; with nothing stored (storage refused it), the chapter's start.
   */
  function nextStart(chapterId) {
    const kept = stored();
    if (kept && kept.chapter === chapterId) return { id: kept.id, zh: kept.zh, en: kept.en, beyond: kept.beyond, health: kept.health, clock: kept.time };
    const source = host.source(chapterId);
    const start = source ? startOf(source.checkpoints || []) : null;
    if (!start) return null;
    return { id: start.id, zh: start.zh || null, en: start.en || null, beyond: false, health: healthAt(null, false), clock: 0 };
  }

  /** This run started at a stored checkpoint beyond the chapter's start. */
  const beyond = () => !!resume && !!chapter && reached !== startOf(chapter.level.checkpoints);

  function snapshot() {
    return {
      reached: reached ? reached.id : null, resumed: !!resume, retries, wrote, refused, downsAll: lost + downsNow(),
      ahead: waiting.map((cp) => cp.id),
    };
  }

  return {
    name: 'checkpoint',
    enter, ready, step, end, leave, snapshot, stored, write,
    record: (id) => chapterRecord(id, endOf(id)),
    get resume() { return resume; },
    get beyond() { return beyond(); },
    /** This run started in a room on the way, whose shutter is down behind it. */
    get sealed() { return sealed; },
    get armed() { return resume ? resumeGuns(resume.weapons, beyond()) : null; },
    get reached() { return reached ? reached.id : null; },
    get retries() { return retries; },
  };
}
