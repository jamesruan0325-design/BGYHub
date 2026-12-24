// A part of a campaign run (src/campaign/index.js): the checkpoints (design 6.6, 7.4; owner's
// decisions B-6 and B-7).
//
// A checkpoint is the run as it stood at one place of the chapter, written to storage at once
// under `zombie-night:campaign` (src/campaign/save.js): the place, the chapter's clock, the run's
// draws with what the director has laid since, each survivor's health, medicine and bar, every
// gun's magazine and reserve, the grenades, the item spots that were emptied, the doors as they
// stood, and what the result counts. The chapter's checkpoints are the level's list: the start,
// written when a run begins there, and each later one when the player has passed it (the
// market's north door in the prologue).
//
//   start({game: 'campaign'})                 begins the chapter and replaces what is stored
//   start({game: 'campaign', resume: true})   begins at the stored checkpoint, or at the beginning
//                                             when none is stored for this chapter
//   start({game: 'campaign', resume: true, retry: true})   the same, for a run that is given up to
//                                             go back to its checkpoint (the pause screen's button):
//                                             the stored tally gets one more retry first, as it
//                                             does when a run fails
//
// A start at a checkpoint has what was carried there and at least rules.liftHealth health, the
// same draws (the same gun on the table, the same Standers, the same things), what was taken
// still taken, the doors as they stood and the clock where it was. The infected are placed
// afresh by the director. The drums stand again: a checkpoint does not keep them.
//
// This part is the first of the run's parts, so that in enter() the others find `resume` set:
// each restores what is its own (the survivor part health, medicine, bar and guns; the items
// part what lies and what was taken; the road part the director's draws).
//
// The end of a run: a failed one adds a retry to the stored checkpoint; a finished one clears
// the checkpoint and records the chapter as done with its time. The run's result carries
// `retries` (and `downs` from the survivor part, `time` from the frame): the time and the times
// down of the line of play that got there, and how often it was taken up again after failing.
//
// What leaves this part (src/events.js): 'campaign:checkpoint'; snapshot(), which
// campaign.snapshot() carries as `checkpoint`; stored() for the title screen.
import { writeCheckpoint, readCheckpoint, readSave, finishChapter, countRetry } from './save.js';

const PAST = 0.5;      // metres of the way beyond a checkpoint's place at which it counts as passed

/**
 * @param {object} ctx   the shared context (events, player, weapons)
 * @param {object} host  the frame of the run (src/campaign/index.js)
 * @returns the part {name: 'checkpoint', enter, ready, step, end, snapshot} and:
 *     resume      null, or the stored checkpoint this run started at (src/campaign/save.js)
 *     reached     the id of the last checkpoint of this run
 *     retries     how often this line of play failed and was taken up again
 *     stored()    for the screens: null, or {chapter, id, zh, en, beyond, time, downs, retries}:
 *                 the chapter, the checkpoint's id and its two names, whether it lies beyond the
 *                 chapter's start (the start is stored too, and going on from it is beginning
 *                 again), the run's clock there and the tally so far
 *     write(id)   stores the run as it stands as the checkpoint `id` of the level. Returns true
 *                 when storage took it. The part calls it itself; a tool may
 */
export function createCheckpoint(ctx, host) {
  const events = ctx.events;
  let chapter = null;
  let resume = null;
  let reached = null;         // the level's checkpoint record that was reached last
  let waiting = [];           // the level's checkpoints still ahead
  let retries = 0;
  let wrote = 0;              // checkpoints stored in this run
  let refused = 0;            // writes storage would not take

  const named = (level, id) => level.checkpoints.find((cp) => cp.id === id) || null;

  function enter(c, payload) {
    chapter = c;
    resume = null;
    retries = 0;
    wrote = 0;
    refused = 0;
    const level = c.level;
    reached = named(level, 'start') || level.checkpoints[0] || null;
    if (payload && payload.resume) {
      // A run given up for its checkpoint counts as one that failed: the tally is the stored one.
      if (payload.retry) countRetry(c.id);
      const kept = readCheckpoint();
      const at = kept && kept.chapter === c.id ? named(level, kept.id) : null;
      // A checkpoint this build cannot place (another level's, an edited one) is no checkpoint:
      // the run begins at the beginning.
      if (at && kept.draws.guns.length === level.spots.weapon.length && kept.draws.items.length === level.spots.item.length
        && kept.draws.standers.length === level.spots.dormant.length) {
        resume = kept;
        reached = at;
        retries = kept.tally.retries;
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
    // Without the guns' own stored form there is no checkpoint to write (a stage of a test that has no guns).
    if (!cp || !road || !road.draws || !survivor || !ctx.weapons || typeof ctx.weapons.snapshot !== 'function') return false;
    const doors = {};
    for (const key of Object.keys(level.doors)) doors[key] = level.doors[key].step;
    const draws = road.draws;
    const ok = !!writeCheckpoint({
      chapter: chapter.id, id: cp.id, time: host.run.clock,
      // The items of the draw with what the director has ordered onto the road since: on a start
      // from here the same things lie in the same places.
      draws: { guns: draws.guns, standers: draws.standers, items: items ? items.laid : draws.items },
      survivors: survivor.store(),
      weapons: ctx.weapons.snapshot(),
      taken: items ? items.taken.slice().sort((a, b) => a - b) : [],
      doors,
      tally: { downs: survivor.downs, retries },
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
    const survivor = host.part('survivor');
    // Not from the ground: a checkpoint keeps a survivor who stands.
    if (survivor && survivor.down) return;
    if (!ctx.player.alive) return;
    const next = waiting[0];
    if (host.run.metres < next.metres + PAST) return;
    waiting.shift();
    write(next.id);
  }

  /** The run has ended (src/campaign/index.js calls every part's end() with its result). */
  function end(result) {
    result.retries = retries;
    result.checkpoint = reached ? reached.id : null;
    if (result.done) {
      // Finished: the checkpoint is gone and the chapter is done, with its time. The lamps are
      // the survivors who arrived (design 6.5): in the prologue, the player.
      let lamps = 0;
      for (const s of host.squad) if (s.alive !== false) lamps += 1;
      finishChapter(result.chapter, { lamps, time: result.time });
    } else if (result.failed) {
      countRetry(result.chapter);
    }
  }

  function stored() {
    const save = readSave();
    const kept = save ? save.checkpoint : null;
    if (!kept) return null;
    // The names are the level's, in both languages, read from the level as it is written: the
    // title asks before any chapter is built. A checkpoint of a chapter or a place this build
    // does not have is no checkpoint for it.
    const source = host.source(kept.chapter);
    const list = source ? source.checkpoints || [] : [];
    const cp = list.find((c) => c.id === kept.id) || null;
    if (!cp) return null;
    // The chapter's start is the checkpoint a run begins at (enter() above takes the same one).
    const start = list.find((c) => c.id === 'start') || list[0];
    return {
      chapter: kept.chapter, id: kept.id, zh: cp.zh || null, en: cp.en || null, beyond: cp !== start,
      time: kept.time, downs: kept.tally.downs, retries: kept.tally.retries,
    };
  }

  function snapshot() {
    return {
      reached: reached ? reached.id : null, resumed: !!resume, retries, wrote, refused,
      ahead: waiting.map((cp) => cp.id),
    };
  }

  return {
    name: 'checkpoint',
    enter, ready, step, end, snapshot, stored, write,
    get resume() { return resume; },
    get reached() { return reached ? reached.id : null; },
    get retries() { return retries; },
  };
}
