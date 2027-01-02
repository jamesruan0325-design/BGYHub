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
// run's result says in `next` where the next try starts and with what. Where no place of the chapter
// is stored (another chapter's place on the way is kept, or storage takes nothing), this page keeps
// the tally until a place takes it or the chapter is begun anew.
//
// A chapter whose ground comes in several forms (src/campaign/level.js, forms): which of them a start has is said
// here, before the frame builds it (formFor below). The first run of the chapter has the first form. Every
// run that is begun after it has another than the one begun before, and on every stretch of the way: nobody walks the
// same field twice in a row; nor is it the pair of the run before that. A start at a stored place has the form it was stored in, and one that
// was stored before there were several has the first. A retry without a stored place stays where it is.
//
// In a chapter that plays before a sheet a place also keeps how many of those who watch the player has
// disturbed on the way there (src/campaign/film.js counts them, and goes on from there in a try that starts at
// the place: what is counted is the way that led to the end). The result carries the number as `disturbed`,
// where the run knows one, and as `fewest` the least any finished run had before this one (null: none had any).
//
// What leaves this part (src/events.js): 'campaign:checkpoint'; snapshot(), which
// campaign.snapshot() carries as `checkpoint`; stored(), record() and picked() for the screens.
import { CONFIG } from '../config.js';
import { formsOf } from './level.js';
import { writeCheckpoint, readCheckpoint, readSave, readCarry, readPick, writePick, readForm, readFormBefore, writeForm, finishChapter, countRetry, chapterRecord } from './save.js';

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
 * What a chapter is begun with where it is not the pistol alone (CONFIG.campaign.kit): the kit
 * itself, and on top what the last finished run of the chapter before it brought (`carry`, as
 * src/campaign/save.js keeps it; null when there is none). It can only add: a gun the kit does not
 * have, with the reserve it had there and at least the one it is found with; the grenades and the
 * medicine boxes where they were more. Every magazine is full. A gun this build does not have is
 * left out. Nothing of `carry` is changed.
 * @returns null for a chapter without a kit, else {weapons, boxes, added, left}: the guns and the
 *   grenades in the form they are stored in ({current, grenades, guns: [{id, mag, reserve}]}), the
 *   boxes in the player's pocket, what came on top ({guns: [id], grenades, boxes}: the two numbers
 *   are what there is now, 0 where it is the kit's own), and the ids of the companions who were
 *   left behind there
 */
export function kitFor(chapter, carry, kits = CONFIG.campaign.kit, defs = CONFIG.weapons, limits = { grenades: CONFIG.grenade.max, boxes: CONFIG.campaign.rules.box.carry }) {
  const kit = kits ? kits[chapter] : null;
  if (!kit) return null;
  const guns = [];
  const add = (id, had) => {
    const def = defs[id];
    if (!def || guns.some((g) => g.id === id)) return false;
    const endless = !Number.isFinite(def.reserveMax);
    guns.push({ id, mag: def.magSize, reserve: endless ? null : Math.min(def.reserveMax, Math.max(def.reserveStart, had || 0)) });
    return true;
  };
  for (const id of kit.guns) add(id, 0);
  const added = { guns: [], grenades: 0, boxes: 0 };
  if (carry) for (const g of carry.guns) if (add(g.id, g.reserve)) added.guns.push(g.id);
  const more = (own, had, most) => Math.min(most, Math.max(own, had));
  const grenades = more(kit.grenades, carry ? carry.grenades : 0, limits.grenades);
  const boxes = more(kit.boxes, carry ? carry.boxes : 0, limits.boxes);
  if (grenades > kit.grenades) added.grenades = grenades;
  if (boxes > kit.boxes) added.boxes = boxes;
  return { weapons: { current: kit.hand, grenades, guns }, boxes, added, left: carry ? carry.left.slice() : [] };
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
 *                 `resume`, loaded beyond the chapter's start (resumeGuns), with its grenades;
 *                 or those of `kit`. Null: with what every game starts with
 *     kit         null, or what a run from the beginning of a chapter that has a kit starts with
 *                 (kitFor above). A start from the stored beginning has none: what was given then
 *                 is in the checkpoint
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
 *                 {done, best, lamps, disturbed?}: whether it was finished, the least clock of a finished
 *                 run, the most who arrived, and the fewest it disturbed of those who watch
 *     formFor(id, payload, now)   for the frame, before the chapter `id` is built: the form of its ground that a start
 *                 with that payload has, or null for a chapter of one form. `now`: the one it is loaded in, or null
 *     picked()    for the title: the id of the chapter it chooses; choose(id) chooses one and keeps it
 *     write(id)   stores the run as it stands as the checkpoint `id` of the level. Returns true
 *                 when storage took it. The part calls it itself; a tool may
 */
export function createCheckpoint(ctx, host) {
  const events = ctx.events;
  const R = CONFIG.campaign.rules;
  let chapter = null;
  let resume = null;
  let kit = null;             // what a run from the beginning is given (kitFor)
  let sealed = false;         // `resume` lies in a room on the way, whose shutter is down
  let reached = null;         // the level's checkpoint record that was reached last
  let waiting = [];           // the level's checkpoints still ahead
  let retries = 0;
  let wrote = 0;              // checkpoints stored in this run
  let refused = 0;            // writes storage would not take
  let lost = 0;               // times down in tries that failed, after the checkpoint this line of play went on from
  let live = false;           // a run was entered and has neither ended nor been left
  let unkept = null;          // {chapter, retries, downsAll}: the tally of a line of play of which no place is stored
  let begunIn = null;         // the form in which a run was begun last, where storage did not take it, and that of the run before it
  let begunBefore = null;

  const named = (level, id) => level.checkpoints.find((cp) => cp.id === id) || null;
  /** The checkpoint a chapter begins at: the one called 'start', or the first of the list. */
  const startOf = (list) => list.find((cp) => cp.id === 'start') || list[0] || null;
  /** How many of those who watch the player has disturbed, {disturbed}; null where nobody watches or the number is not known. */
  const disturbed = () => { const film = host.part('film'); return film && Number.isInteger(film.disturbed) ? { disturbed: film.disturbed } : null; };
  /** Times the player has gone down in this run, as the survivor part counts them. */
  const downsNow = () => { const s = host.part('survivor'); return s ? s.downs : 0; };

  /** One more retry of the chapter `id`: on the stored checkpoint's tally, or here where there is none to count it on. */
  function again(id, downsAll = 0) {
    const was = unkept && unkept.chapter === id ? unkept : { retries: 0, downsAll: 0 };
    const had = chapter && chapter.id === id ? retries : 0;
    unkept = countRetry(id, downsAll) ? null : { chapter: id, retries: Math.max(was.retries, had) + 1, downsAll: Math.max(was.downsAll, downsAll) };
  }

  function enter(c, payload) {
    // A run given up for its checkpoint counts as one that failed: one more retry on the stored
    // tally, and its times down are kept there (the survivor part, which enters after this one,
    // still holds them).
    if (!payload || !payload.resume) unkept = null;
    else if (payload.retry && live) again(c.id, lost + downsNow());
    else if (payload.retry) countRetry(c.id, 0);        // (no run was given up here: there is only what is stored to count on)
    chapter = c;
    resume = null;
    kit = null;
    sealed = false;
    retries = 0;
    wrote = 0;
    refused = 0;
    const level = c.level;
    reached = startOf(level.checkpoints);
    lost = 0;
    live = true;
    // Whoever leaves this run for the title finds its chapter chosen there.
    choose(c.id);
    if (payload && payload.resume) {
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
      if (unkept && unkept.chapter === c.id) {
        retries = Math.max(retries, unkept.retries);
        lost = Math.max(lost, unkept.downsAll - (resume ? kept.tally.downs : 0));
      }
    }
    if (!resume) kit = kitFor(c.id, readCarry(host.before(c.id)));
    if (!resume && c.form) {
      const last = lastForm(c.id, formsOf(host.source(c.id)));
      begunIn = writeForm(c.form, last) ? null : c.form;
      if (!begunIn) begunBefore = null;
      else if (last !== begunIn) begunBefore = last;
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
      // One place is stored. A place on the way of another chapter is not given up for this one's
      // beginning, which is nothing yet: it goes when this run reaches a place of its own.
      const kept = stored();
      if (kept && kept.beyond && kept.chapter !== chapter.id) events.emit('campaign:checkpoint', said(reached, 'start', false));
      else write(reached.id);
    }
  }

  // `time` is the chapter's clock (the one the first shutter starts and the result reports).
  const said = (cp, how, kept = how !== 'refused') => ({ id: cp.id, zh: cp.zh, en: cp.en, time: host.run.clock, how, stored: kept });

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
      ...(chapter.form ? { form: chapter.form } : null),
      tally: { downs: survivor.downs, retries, downsAll: lost + survivor.downs },
      // (At a beginning nobody has been disturbed: it needs no number, and the film has not begun its count when that is written.)
      ...(cp.id === 'start' ? null : disturbed()),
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
      const count = disturbed();
      if (count) {
        const kept = chapterRecord(result.chapter, endOf(result.chapter));
        Object.assign(result, count, { fewest: kept && Number.isInteger(kept.disturbed) ? kept.disturbed : null });
      }
      finishChapter(result.chapter, { lamps, time: result.time, ...count }, endOf(result.chapter), handOn(result), host.next(result.chapter) || result.chapter);
      unkept = null;
    } else if (result.failed) {
      again(result.chapter, result.downsAll);
      result.next = nextStart(result.chapter);
    }
  }

  /**
   * What a finished run hands to the chapter after it (kitFor reads it): the guns, the grenades and
   * the boxes the player has at the end, and which companions did not arrive. Null where no chapter
   * comes after, or that one is begun with the pistol alone.
   */
  function handOn(result) {
    const next = host.next(result.chapter);
    const survivor = host.part('survivor');
    if (!next || !CONFIG.campaign.kit[next] || !survivor || !ctx.weapons || typeof ctx.weapons.snapshot !== 'function') return null;
    const { grenades, guns } = ctx.weapons.snapshot();
    const arrived = result.arrived || [];
    const left = host.squad.slice(1).map((s) => s.id).filter((id) => !arrived.includes(id));
    return { from: result.chapter, guns, grenades, boxes: survivor.boxes, left };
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
      ...(kept.form ? { form: kept.form } : null),
    };
  }

  /**
   * The form in which the chapter was begun last, or null where it never was: as this page remembers it, as the save
   * keeps it, and where the chapter was played before a save kept it, the first of them, for then there was no other.
   */
  function lastForm(id, all) {
    const known = [begunIn, readForm()].find((form) => all.includes(form));
    if (known) return known;
    const save = readSave();
    return save && (save.chapters[id] || (save.checkpoint && save.checkpoint.chapter === id)) ? all[0] : null;
  }

  function formFor(id, payload, now = null) {
    const source = host.source(id);
    const all = source ? formsOf(source) : [];
    if (all.length === 0) return null;
    // A figure for each stretch: a tool has said which.
    if (CONFIG.campaign.form) return [...String(CONFIG.campaign.form)].map((n, k) => ((source.forms[k] || [])[n - 1] || { id: n }).id).join('-');
    if (payload && payload.resume) {
      const place = stored();
      if (place && place.chapter === id) return all.includes(place.form) ? place.form : all[0];
      if (now) return now;
    }
    const begun = lastForm(id, all);
    if (!begun) return all[0];
    const last = begun.split('-');
    const fields = source.forms.map((of, k) => of.filter((form) => form.id !== last[k]).map((form) => form.id));
    const drawn = fields.map((others) => others[Math.floor(Math.random() * others.length)]);
    // Two runs ago it was this very pair: then its last field is the other one.
    const end = drawn.length - 1;
    if (drawn.join('-') === (begunIn ? begunBefore : readFormBefore())) drawn[end] = fields[end].find((id) => id !== drawn[end]) || drawn[end];
    return drawn.join('-');
  }

  /**
   * The chapter the title chooses, by its id: the one that was chosen, begun or led on to last. A save that
   * does not say (nothing was played, or before there were two) has the one a stored place on the way
   * lies in, else the first that was not finished.
   */
  function picked() {
    const kept = readPick();
    if (kept && host.source(kept)) return kept;
    const place = stored();
    if (place && place.beyond) return place.chapter;
    let id = host.first;
    for (let next = host.next(id); next && (chapterRecord(id, endOf(id)) || {}).done; next = host.next(id)) id = next;
    return id;
  }

  /** Chooses a chapter for the title. Nothing is written where it is chosen already: a first run of the first leaves the save as it was. */
  function choose(id) {
    if (!host.source(id)) return false;
    return picked() === id || writePick(id);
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
      ...(kit ? { kit: { guns: kit.weapons.guns.map((g) => g.id), grenades: kit.weapons.grenades, boxes: kit.boxes, added: kit.added, left: kit.left } } : null),
    };
  }

  return {
    name: 'checkpoint',
    enter, ready, step, end, leave, snapshot, stored, formFor, write, picked, choose,
    record: (id) => chapterRecord(id, endOf(id)),
    get resume() { return resume; },
    get beyond() { return beyond(); },
    /** This run started in a room on the way, whose shutter is down behind it. */
    get sealed() { return sealed; },
    get armed() { return resume ? resumeGuns(resume.weapons, beyond()) : kit ? kit.weapons : null; },
    get kit() { return kit; },
    get reached() { return reached ? reached.id : null; },
    get retries() { return retries; },
  };
}
