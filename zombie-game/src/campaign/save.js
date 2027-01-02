// What the campaign keeps between visits: one value under one key, `zombie-night:campaign`,
// through the wrappers of src/storage.js that never throw. No three.js; the only thing it needs
// of a page is window.localStorage, and it works (as "no save") without it.
//
// The stored form:
//
//   { v: 1,
//     chapters: { [chapterId]: { done, lamps, time, best, disturbed, end } },   what was finished, and how well:
//                               `time` is the time of the best result (more lamps; with as many,
//                               the shorter time), `best` the least clock of any finished run;
//                               `disturbed` the fewest that any finished run disturbed of those who
//                               watch a film (chapter 2). Without it: no finished run knew its number
//                               `end`: where the chapter ended then, 'bus' for the one that goes on
//                               to the bus. Without it (no such field): in the waiting hall, as
//                               every chapter did that a preview before the bus finished
//     checkpoint: null | {
//       chapter, id,            the chapter and the checkpoint of it that was reached
//       time,                   seconds of the run so far
//       draws,                  the run's variety as pacing.reset() gave it: {guns, standers, items}
//       survivors,              [{id, health, downs, boxes, dead}], the human first
//       squad,                  the companions in the same form, in a run that has companions: how
//                               each of them stood when the place was passed. A run of one has no
//                               such field, and nor has a save from before it was kept
//       specials,               what is still to come of the journey's own infected, a plan for each
//                               (src/campaign/special/): {mole: {at}, gong: {round, from, way, dead},
//                               snuffer: {zone, lamps, out, done}}. A run without them has no such
//                               field, and nor has a save from before there were any
//       weapons,                weapons.snapshot(): {current, grenades, guns: [{id, mag, reserve}]};
//                               reserve is null for a gun whose reserve is endless
//       taken,                  indices of the item spots that were emptied
//       doors,                  {[doorId]: step}
//       form,                   the form of the chapter's ground the run is in, 'b-c' (src/campaign/level.js, forms).
//                               A chapter of one form has no such field, and nor has a save from before there
//                               were several: it is the first then
//       tally,                  {downs, retries, downsAll}: what the result counts (owner's
//                               decisions B-7 and D-10): times the player went down on the way
//                               here, how often the chapter failed and was taken up again from a
//                               checkpoint, and times the player went down in every try since the
//                               chapter was begun, the lost ones included
//       disturbed,              how many of those who watch the player has disturbed on the way here
//                               (src/campaign/film.js). A chapter without a film has no such field, and
//                               nor has a save from before they were counted: a run from there has no number
//     },
//     taught: [ids]             the coach lines that were shown, once per save
//     carry, pick               two fields that may be missing: what the last finished run of a chapter
//                               hands to the one after it, and the chapter the title has chosen (its id)
//     form, formBefore          may be missing too: the form of the ground in which a run was begun last, and that of
//                               the run before it. The next one that is begun has another than either
//     programme                 may be missing too: what the film of the last run of chapter 2 that was begun shows,
//                               four names (src/campaign/filmscenes.js); the next one shows others
//   }
//
// The version stays 1: a preview of the game is in players' hands, and a save it wrote must load.
// (A best result is one of the chapter as it ends now: what was finished at another end is kept,
// and is no result of this one. A best time to the hall could never be beaten on the way to the bus.)
// What was added since (`best` of a chapter, `downsAll` of a tally) is read with a default where
// an older save lacks it: the best time is the time it kept, and every try's times down are at
// least those of the line of play that reached the checkpoint. The companions' block (`squad`)
// and the plans of the three (`specials`) are the parts a checkpoint can do without: where one is
// missing, damaged, or names somebody this build does not know, it is left out whole, the
// checkpoint stands, and its companions start fresh there, or the three are drawn afresh. So is
// `disturbed`, in both of its places: where it is no number, it is not known.
//
// Whatever is read is checked before it is believed: storage is the player's to edit, another
// build may have written it, and a phone may cut a write short. A value that is not this form
// reads as "no save" and is never an error. Nothing here touches another key.
import { loadJSON, saveJSON } from '../storage.js';
import { isProgramme } from './filmscenes.js';

export const SAVE_NAME = 'campaign';
/** The whole key in storage. The prefix is that of src/storage.js; a test holds the two together. */
export const SAVE_KEY = 'zombie-night:campaign';
export const SAVE_VERSION = 1;

/** The companions a checkpoint may keep, by the ids of src/campaign/squad.js (a test holds the two together). */
export const COMPANION_IDS = ['zhou', 'hui', 'shitou'];

const MAX_LIST = 256;           // no list of a real save is anywhere near this long
const MAX_SECONDS = 360000;     // a hundred hours: a time beyond it was not written by this game

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isCount = (v) => Number.isInteger(v) && v >= 0 && v < 100000;
const isId = (v) => typeof v === 'string' && v.length > 0 && v.length <= 40;
const isSeconds = (v) => Number.isFinite(v) && v >= 0 && v <= MAX_SECONDS;
const isList = (v, each) => Array.isArray(v) && v.length <= MAX_LIST && v.every(each);

/** A save with nothing in it. */
export function emptySave() {
  return { v: SAVE_VERSION, chapters: {}, checkpoint: null, taught: [] };
}

function cleanSurvivor(s) {
  if (!isObject(s) || !isId(s.id) || !Number.isFinite(s.health) || s.health < 0 || s.health > 1000) return null;
  if (!isCount(s.downs) || !isCount(s.boxes) || typeof s.dead !== 'boolean') return null;
  return { id: s.id, health: s.health, downs: s.downs, boxes: s.boxes, dead: s.dead };
}

/**
 * The companions' block, or null when it is not one: a list of companions this build knows, each
 * of them once and each a whole record. It is believed whole or not at all.
 */
function cleanSquad(list) {
  if (!Array.isArray(list) || list.length < 1 || list.length > COMPANION_IDS.length) return null;
  const squad = [];
  for (const one of list) {
    const s = cleanSurvivor(one);
    if (!s || !COMPANION_IDS.includes(s.id) || squad.some((o) => o.id === s.id)) return null;
    squad.push(s);
  }
  return squad;
}

/**
 * What a plan of each of the three may be (src/campaign/special/ says what it means; whether it can
 * be a plan of the level the run is in is asked there). Each gives the plan's own fields, or null.
 */
const PLANS = {
  mole: (p) => (isList(p.at, isSeconds) ? { at: p.at.slice() } : null),
  gong: (p) => ((p.round === null || isId(p.round)) && isCount(p.from) && (p.way === 1 || p.way === -1) && typeof p.dead === 'boolean'
    ? { round: p.round, from: p.from, way: p.way, dead: p.dead } : null),
  snuffer: (p) => ((p.zone === null || isId(p.zone)) && isList(p.lamps, isCount) && isList(p.out, isCount) && typeof p.done === 'boolean'
    ? { zone: p.zone, lamps: p.lamps.slice(), out: p.out.slice(), done: p.done } : null),
};

/** The plans of the three, or null when they are none. They are believed whole or not at all. */
function cleanSpecials(block) {
  if (!isObject(block)) return null;
  const plans = {};
  for (const id of Object.keys(block)) {
    const plan = Object.hasOwn(PLANS, id) && isObject(block[id]) ? PLANS[id](block[id]) : null;
    if (!plan) return null;
    plans[id] = plan;
  }
  return Object.keys(plans).length ? plans : null;
}

function cleanGuns(list) {
  if (!Array.isArray(list) || list.length > 32) return null;
  const guns = [];
  for (const g of list) {
    if (!isObject(g) || !isId(g.id) || !isCount(g.mag) || !(g.reserve === null || isCount(g.reserve))) return null;
    guns.push({ id: g.id, mag: g.mag, reserve: g.reserve });
  }
  return guns;
}

function cleanWeapons(w) {
  if (!isObject(w) || !isId(w.current) || !isCount(w.grenades)) return null;
  const guns = cleanGuns(w.guns);
  return guns ? { current: w.current, grenades: w.grenades, guns } : null;
}

/**
 * What a finished chapter hands to the one after it, or null when it is not that. It is believed
 * whole or not at all, and a save without one is a whole save: the next chapter begins without it.
 */
function cleanCarry(c) {
  if (!isObject(c) || !isId(c.from) || !isCount(c.grenades) || !isCount(c.boxes)) return null;
  const guns = cleanGuns(c.guns);
  if (!guns || !Array.isArray(c.left) || c.left.length > COMPANION_IDS.length) return null;
  for (let i = 0; i < c.left.length; i++) if (!COMPANION_IDS.includes(c.left[i]) || c.left.indexOf(c.left[i]) !== i) return null;
  return { from: c.from, guns, grenades: c.grenades, boxes: c.boxes, left: c.left.slice() };
}

function cleanDraws(d) {
  if (!isObject(d)) return null;
  const kind = (v) => v === null || isId(v);
  if (!isList(d.guns, isId) || !isList(d.standers, kind) || !isList(d.items, kind)) return null;
  return { guns: d.guns.slice(), standers: d.standers.slice(), items: d.items.slice() };
}

/** How many were disturbed, as a field of `record` has it: {disturbed}, or null (to be spread: no field) where it is no count. */
const disturbedIn = (record) => (isCount(record && record.disturbed) ? { disturbed: record.disturbed } : null);

/**
 * A checkpoint as it may be restored, or null when any part of it is not what this game writes.
 * A checkpoint is all or nothing: half of one would start a run that never was. The companions'
 * block and the plans of the three alone may be missing from what comes back: a run can start
 * without them.
 */
export function validateCheckpoint(c) {
  if (!isObject(c) || !isId(c.chapter) || !isId(c.id) || !isSeconds(c.time)) return null;
  const draws = cleanDraws(c.draws);
  const weapons = cleanWeapons(c.weapons);
  if (!draws || !weapons) return null;
  if (!Array.isArray(c.survivors) || c.survivors.length < 1 || c.survivors.length > 8) return null;
  const survivors = c.survivors.map(cleanSurvivor);
  if (survivors.includes(null)) return null;
  if (!isList(c.taken, isCount)) return null;
  if (!isObject(c.doors)) return null;
  const doors = {};
  for (const id of Object.keys(c.doors)) {
    if (!isId(id) || !isCount(c.doors[id]) || Object.keys(doors).length >= 32) return null;
    doors[id] = c.doors[id];
  }
  // The tally came with the rules of a run; a checkpoint written without one counts from nothing.
  const tally = { downs: 0, retries: 0, downsAll: 0 };
  if (c.tally !== undefined) {
    if (!isObject(c.tally) || !isCount(c.tally.downs) || !isCount(c.tally.retries)) return null;
    tally.downs = c.tally.downs;
    tally.retries = c.tally.retries;
    // Every try's times down are never fewer than this line's own; a tally written before they
    // were counted has just those.
    if (c.tally.downsAll !== undefined && !isCount(c.tally.downsAll)) return null;
    tally.downsAll = Math.max(tally.downs, c.tally.downsAll || 0);
  }
  const squad = cleanSquad(c.squad);
  const specials = cleanSpecials(c.specials);
  return {
    chapter: c.chapter, id: c.id, time: c.time, draws, survivors, ...(squad ? { squad } : null), ...(specials ? { specials } : null),
    weapons, taken: c.taken.slice(), doors, ...(isId(c.form) ? { form: c.form } : null), tally, ...disturbedIn(c),
  };
}

/**
 * The save in a value read from storage, or null: "no save". The version must be this build's;
 * a checkpoint that does not hold is dropped while the chapters and the coach lines are kept.
 */
export function validateSave(value) {
  if (!isObject(value) || value.v !== SAVE_VERSION) return null;
  const save = emptySave();
  if (isObject(value.chapters)) {
    for (const id of Object.keys(value.chapters)) {
      const ch = value.chapters[id];
      if (!isId(id) || !isObject(ch) || Object.keys(save.chapters).length >= 64) continue;
      const done = ch.done === true;
      const time = isSeconds(ch.time) ? ch.time : null;
      save.chapters[id] = {
        done,
        lamps: isCount(ch.lamps) ? Math.min(4, ch.lamps) : 0,
        time,
        // A save written before the best time was kept: the time it holds is the best it knows.
        best: isSeconds(ch.best) ? ch.best : done ? time : null,
        ...disturbedIn(ch),
        ...(isId(ch.end) ? { end: ch.end } : null),
      };
    }
  }
  save.checkpoint = validateCheckpoint(value.checkpoint);
  const carry = cleanCarry(value.carry);
  if (carry) save.carry = carry;
  if (isId(value.pick)) save.pick = value.pick;
  if (isId(value.form)) save.form = value.form;
  if (isId(value.formBefore)) save.formBefore = value.formBefore;
  if (isProgramme(value.programme)) save.programme = value.programme.slice();
  if (Array.isArray(value.taught)) {
    for (const id of value.taught) if (isId(id) && !save.taught.includes(id) && save.taught.length < 64) save.taught.push(id);
  }
  return save;
}

/** The stored save, checked; null when there is none or it cannot be believed. Never throws. */
export function readSave() {
  return validateSave(loadJSON(SAVE_NAME, null));
}

/** Writes a save. False when it is not a save or storage would not take it; nothing is written then. */
export function writeSave(save) {
  const clean = validateSave(save);
  if (!clean) return false;
  return saveJSON(SAVE_NAME, clean);
}

/** The stored save or a new empty one, changed by `change(save)` and written back. Returns what was written, or null. */
function amend(change) {
  const save = readSave() || emptySave();
  change(save);
  const clean = validateSave(save);
  return clean && saveJSON(SAVE_NAME, clean) ? clean : null;
}

/** Stores a checkpoint at once. Returns the save as written, or null (the checkpoint did not hold, or storage refused). */
export function writeCheckpoint(checkpoint) {
  const clean = validateCheckpoint(checkpoint);
  if (!clean) return null;
  return amend((save) => { save.checkpoint = clean; });
}

/** The stored checkpoint, or null. */
export function readCheckpoint() {
  const save = readSave();
  return save ? save.checkpoint : null;
}

/**
 * The run that started at the stored checkpoint has failed: one more retry on its tally.
 * `downsAll`, when given, is how often the player has gone down in every try of the chapter up
 * to this failure: the stored count grows to it, so that the times down of a lost try are not
 * lost with it. Returns the save as written, or null when there is no checkpoint of that chapter.
 */
export function countRetry(chapter, downsAll) {
  const save = readSave();
  if (!save || !save.checkpoint || save.checkpoint.chapter !== chapter) return null;
  const tally = save.checkpoint.tally;
  tally.retries += 1;
  if (isCount(downsAll) && downsAll > tally.downsAll) tally.downsAll = downsAll;
  return saveJSON(SAVE_NAME, save) ? save : null;
}

/** What the last finished run of a chapter handed on, or null: the save has none, or it is another chapter's. */
export function readCarry(from) {
  const save = readSave();
  return save && save.carry && save.carry.from === from ? save.carry : null;
}

/** The chapter the title chose last, by its id, or null where the save does not say (a save from before there were two). */
export function readPick() {
  const save = readSave();
  return (save && save.pick) || null;
}

/** Keeps the chapter the title has chosen. False where storage would not take it. */
export function writePick(chapter) {
  return isId(chapter) && !!amend((save) => { save.pick = chapter; });
}

/**
 * The form of the ground in which a run was begun last (src/campaign/level.js, forms), or null: the save does not say. Whether
 * a chapter has such a form, whoever asks has to know.
 */
export function readForm() {
  const save = readSave();
  return (save && save.form) || null;
}

/** The one of the run before that, or null. */
export function readFormBefore() {
  const save = readSave();
  return (save && save.formBefore) || null;
}

/**
 * Keeps the form of the ground in which a run is begun, and the last one's as the one before it: `last`, where whoever
 * calls knows better than the save which that was. False where storage would not take it.
 */
export function writeForm(form, last = null) {
  return isId(form) && !!amend((save) => {
    // (The same again is the same run: a try after a lost one whose beginning is not stored.)
    const was = isId(last) ? last : save.form;
    if (was && was !== form) save.formBefore = was;
    save.form = form;
  });
}

/** What the film of the last run showed (src/campaign/filmscenes.js), or null: there was none, or the save does not know. */
export function readProgramme() {
  const save = readSave();
  return (save && save.programme) || null;
}

/** Keeps what the film of this run shows. False where storage would not take it. */
export function writeProgramme(programme) {
  return isProgramme(programme) && !!amend((save) => { save.programme = programme; });
}

/** Forgets the checkpoint (the chapter was finished, or begun again) and keeps the rest. */
export function clearCheckpoint() {
  const save = readSave();
  if (!save || !save.checkpoint) return true;
  save.checkpoint = null;
  return saveJSON(SAVE_NAME, save);
}

/**
 * A chapter was finished: its best result is kept (more lamps; with as many lamps, the shorter
 * time), and beside it `best`, the least clock of any finished run, whatever its lamps, and `disturbed`, the
 * fewest of any (a run that does not know its number leaves the one that is kept). `end`: where it
 * ended (null: in the waiting hall); a result from another end gives way to the first from this one.
 * `carry`: what this run hands to the chapter after it ({from, guns, grenades, boxes, left}); the last
 * finished run's is kept, whatever was better before it. Null: the save keeps what it has. `pick`: the
 * chapter the title chooses from now on; null: the save keeps what it has.
 */
export function finishChapter(chapter, result, end = null, carry = null, pick = null) {
  return amend((save) => {
    if (carry) save.carry = carry;
    if (pick) save.pick = pick;
    const old = save.chapters[chapter];
    const was = old && old.done && (old.end || null) === end ? old : null;
    const lamps = isCount(result && result.lamps) ? Math.min(4, result.lamps) : 0;
    const time = isSeconds(result && result.time) ? result.time : null;
    const better = !was || lamps > was.lamps || (lamps === was.lamps && time !== null && (was.time === null || time < was.time));
    const least = was && was.best !== null && (time === null || was.best <= time) ? was.best : time;
    const counts = [was, result].map(disturbedIn).filter(Boolean).map((d) => d.disturbed);
    const fewest = counts.length ? { disturbed: Math.min(...counts) } : null;
    save.chapters[chapter] = better ? { done: true, lamps, time, best: least, ...fewest, ...(end ? { end } : null) } : { ...was, best: least, ...fewest };
    if (save.checkpoint && save.checkpoint.chapter === chapter) save.checkpoint = null;
  });
}

/**
 * What the save holds of a chapter, for a screen: null when nothing, else {done, best, lamps}:
 * whether it was ever finished, the least clock of a finished run in seconds (null when none), and
 * how many survivors arrived in the best result, which is the most that ever did (0: not kept), and with
 * `disturbed` beside them, the fewest of any finished run, where one is kept.
 * `end`: where the chapter ends now (null: in the waiting hall). Finished at another end only, it is not finished.
 */
export function chapterRecord(chapter, end = null) {
  const save = readSave();
  const ch = save ? save.chapters[chapter] : null;
  if (!ch) return null;
  return ch.done && (ch.end || null) !== end ? { done: false, best: null, lamps: 0 } : { done: ch.done, best: ch.best, lamps: ch.lamps, ...disturbedIn(ch) };
}

/** A coach line was shown. Returns true when it was new, so the caller shows each line once per save. */
export function markTaught(id) {
  const save = readSave() || emptySave();
  if (!isId(id) || save.taught.includes(id)) return false;
  save.taught.push(id);
  saveJSON(SAVE_NAME, save);
  return true;
}

export function wasTaught(id) {
  const save = readSave();
  return !!save && save.taught.includes(id);
}

/** Removes the campaign's key, and only that one. True when storage holds no campaign save afterwards. */
export function clearSave() {
  try {
    window.localStorage.removeItem(SAVE_KEY);
    return true;
  } catch {
    return false;
  }
}
