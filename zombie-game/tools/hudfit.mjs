// Does a screen fit? (design 8.6) Opens the built page at nine sizes in both languages (the title at
// four more: three low upright phones and one low window), puts a screen up, and measures every part of it: no part may cross
// another, and no text may be cut.
//
//   node tools/hudfit.mjs [--screen title|play|pause|result|scene|all] [--root <built page>] [--shots <dir>]
//        [--json out.json] [--both] [--size 390x844] [--lang zh|en] [--state <name>]
//
//   --screen   which screen: the title (the default), the play HUD of a campaign run (`play`), the
//              pause screen (`pause`), the screen a chapter ends on (`result`), the words under the scene
//              chapter 2 ends with (`scene`), or `all` five
//   --shots    also save a picture of every case there (title-fresh-1280x720-mouse-zh.png,
//              play-<state>-1280x720-mouse-zh.png)
//   --both     every size on the mouse page and on the touch page (32 cases), not only on the
//              page a screen of that size normally is (16)
//   --size, --lang, --state   only that size, language or state (or states: a,b): for the edit loop (a size that is not in the
//              list is measured too: on the mouse page, or with --touch on the touch page)
//
// A part is one thing the player reads or presses: a line, a button, the card. Two parts cross
// when their rectangles share more than half a pixel each way. A text is cut when a piece of it
// lies outside the window, outside the button or card it belongs to, in a line that hides what
// does not fit, or in a column that has to be scrolled to see it (how a text is measured: see
// MEASURE). And no separator dot may stand at a line break (owner's decision E-9): where a line
// of phrases ("A · B · C") wraps, a dot that is shown has something to read on both sides of it
// in its own line; one that ends a line or begins the next is a fault. Exits 1 if any case has a
// crossing, a cut text or such a dot, or the page an error.
//
// A menu screen has forms (the title with and without a stored checkpoint, the result of a chapter
// that was lost and of one that was finished, ...): each is put up in turn on one page, from a
// title that has stored nothing of a run, and measured like a screen.
//
// The play screen has many states (a prompt, a player who is down, the hold of the gate, ...):
// each is put up in turn on one page, at its longest wording, and measured like a screen. A
// touch page has two more rectangles, which no part of the HUD may enter: the stick's (the left
// 30 % of the width, the lower half) and the buttons' (the right 28 %, from 35 % of the height
// down; on an upright page from half the height, where its buttons begin: owner's decision
// E-10). What is drawn and not read (the tide's arc, the loudspeaker's bracket, the objective's
// mark on its thing) is a mark: it is measured against the rectangles the HUD keeps marks out of
// (src/hud.js underThumb: the stick's, the buttons' from 31 % of the height on a wide page, and
// on an upright one the foot of the screen from 73 % of the height) and against the stick and
// every button themselves, not against the parts, which lie over it. And the stick and every
// button but the pause button must stand inside those rectangles: then no mark is drawn under
// one, wherever the thing it marks stands on the screen. One mark more:
// the tide's arc, which turns on a ring, may not reach the corner parts that are read all the time
// (the gun strip, the ammo counter, the radar, health), on any page. And the sign to a loudspeaker
// that is off the screen, which the HUD places, may lie on none of those, nor on the objective, nor
// (on a mouse page) on a toast. On a touch page the loudspeaker's bracket is a thumb's target while the gate is
// held (owner's decision E-7): where it is up it is at least 44 px wide and high and lies on none of the
// corner parts, nor on the objective, nor on a control of the touch layer; and at the end of the play screen
// the run's own gate is started and the bracket that is drawn is held against the square the gate part takes
// a shot in (src/campaign/events.js `square`), with rays half a pixel inside and outside its edges.
// The companions of a run of four (the states named squad*): every state has three plates, which are
// parts; a companion who is down has an arc turned to them, a mark that is measured as the circle it
// turns in (its ink ends at TROUBLE_REACH of the tide's ring: src/hud.js) against the thumbs'
// rectangles and controls, the corner parts, the objective and the plates. A squad state says how many
// plates and arcs it shows, and a state with the companions' lines how many rows the notice lane
// holds (three; on an upright touch page two): another number is a fault. The result has two forms
// more: a run of four with its lamps, and a run of one without. (The chapter that ends at the bus: four more.)
// What the Mole puts on the player's own screen (the states named mole*): the ring at the feet and the
// arc are marks like the tide's; what to do about it stands in the prompt's place, a part; the leg on the
// health bar is within the health's part. A state says whether each is up (`feet`, `burrow`).
// The Gong-Beater's arc (the states named gong*) is a mark like the companions' trouble arcs and is
// measured as they are; its ring at the crosshair with the pips under it is a part. A state says
// whether the arc is up (`toll`) and what the ring says (`bell`: 'body', 'head' or '').
// The states named three-* have two and three of the journey's own at once, with a prompt, plates and lines.
// On a touch page every state is measured with every button the layer can show at once: the two
// held buttons of a campaign run (用 / USE and 药 / MED, the input layer's own holdButtons) and
// the scope button (a gun with a scope in hand). A part that meets one of them is a crossing.
import fs from 'node:fs';
import path from 'node:path';
import { openGame, realErrors, screenshot } from './lib/browser.mjs';
import { stringTables } from '../src/i18n.js';
import { TROUBLE_REACH } from '../src/hud.js';

/** The sizes of design 8.6, each with the page a screen of that size normally is, and the smallest phone on its side the game is made for. */
export const SIZES = [
  { width: 1280, height: 720, touch: false },
  { width: 640, height: 360, touch: false },
  { width: 640, height: 360, touch: true },
  { width: 844, height: 390, touch: true },
  { width: 667, height: 375, touch: true },
  { width: 800, height: 450, touch: false },
  { width: 390, height: 844, touch: true },
  { width: 340, height: 720, touch: true },
  { width: 1024, height: 768, touch: true },
];
/**
 * Three low upright phones more, for the title alone: the title has to hold two games' buttons there, and under
 * 700 px of height it did not (at 568 px its pitch lay under the first button). And one low window wider than a
 * phone, where the controls card is set under the menu: at 500 x 600 the English pitch lay under the first
 * button. The other screens are measured at the nine sizes.
 */
export const TITLE_SIZES = [
  { width: 320, height: 568, touch: true },
  { width: 360, height: 568, touch: true },
  { width: 360, height: 640, touch: true },
  { width: 500, height: 600, touch: false },   // a low window wider than a phone, with the card set under the menu
];

// ---- the menu screens -----------------------------------------------------------------------
// The parts of any menu screen: the spine's title and seal, every line, figure and button of the
// column, and the controls card. `inside` names the boxes a text must stay within.
const MENU = {
  scope: '#menu',
  parts: ['#menu-title', '.seal', '#menu-main > p', '#menu-main > section > *', '#menu-actions > button', '.pick-half', '#manual'],
  inside: ['#menu-actions > button', '.pick-half', '#manual', '#end-show', '#menu-col'],
};

/** Runs in the page before each form: the title of a page that has stored nothing of a run, and nothing that moves. */
const MENU_RESET = () => {
  const G = window.__game;
  G.debug.noSpawn = true;
  G.debug.god = true;
  window.localStorage.removeItem('zombie-night:campaign');
  if (window.__yard === undefined) window.__yard = G.ctx.config.campaign.yard;
  G.ctx.config.campaign.yard = window.__yard;  // (a form of the chapter that ends at the bus turns it on)
  G.ctx.events.emit('ui:quit', {});            // the title reads storage each time it is shown
};

// What the forms are made of (each runs in the page). The market's north door is the chapter's
// one checkpoint beyond its start, and its name the longest a screen has to hold.
const ROAD = () => { window.__game.start({ game: 'campaign' }); };
const AT_MARKET = () => { window.__game.start({ game: 'campaign' }); window.__game.campaign.part('checkpoint').write('market'); };
const QUIT = () => { window.__game.ctx.events.emit('ui:quit', {}); };
const PAUSE = () => { window.__game.pause(); };
const PRESS = (id) => { document.getElementById(id).click(); };
// The title under the longest record a night is likely to leave (six figures, a wave of two).
const RECORD = () => { window.__game.ctx.hud.showScreen('title', { best: { score: 123456, wave: 27 } }); };
// The longest a finished chapter has to show: an hour and a half, two figures of times down and of retries.
const LONG_RESULT = () => {
  const G = window.__game;
  G.campaign.finish();
  G.ctx.hud.showScreen('chapterend', { chapter: 'c1', done: true, failed: false, time: 5999, downs: 2, downsAll: 12, retries: 12 });
};
// ... and of a run with companions (the page's own, CONFIG.campaign.squad.size): a lamp for each of the four,
// one of them dark, and four figures of metres. `alone`: the same result of a run of one, which has neither.
const SQUAD_RESULT = (alone) => {
  const G = window.__game;
  const size = G.ctx.config.campaign.squad.size;
  if (alone) { G.ctx.events.emit('ui:quit', {}); G.ctx.config.campaign.squad.size = 1; G.start({ game: 'campaign' }); G.ctx.config.campaign.squad.size = size; }
  G.campaign.finish();
  G.ctx.hud.showScreen('chapterend', { chapter: 'c1', done: true, failed: false, time: 5999, downs: 2, downsAll: 12, retries: 12, metres: 1318, arrived: ['you', 'zhou', 'shitou'] });
};
// The chapter that ends at the Route 13 bus: with so many on it, the player among them, and those who are not
// named in one line (three names are the longest it gets).
const BUS_RESULT = (aboard) => {
  const G = window.__game;
  const all = ['you', 'zhou', 'hui', 'shitou'];
  G.campaign.finish();
  G.ctx.hud.showScreen('chapterend', { chapter: 'c1', done: true, failed: false, view: 'bus', time: 5999, downs: 2, downsAll: 12, retries: 12, metres: 1362, arrived: all.slice(0, aboard), aboard: all.slice(0, aboard), left: all.slice(aboard) });
};
/** The title of that chapter, never walked to its end, or finished with all four. */
const YARD_TITLE = (finished) => {
  window.__game.ctx.config.campaign.yard = 1;
  if (finished) window.localStorage.setItem('zombie-night:campaign', JSON.stringify({ v: 1, chapters: { c1: { done: true, lamps: 4, time: 5999, best: 5999, end: 'bus' } }, checkpoint: null, taught: [], pick: 'c1' }));
  window.__game.ctx.events.emit('ui:quit', {});
};
// A chapter that was finished, with nothing stored past its start: the title's third form, under the longest time. (A
// save that says nothing of a choice has the chapter after it chosen: this one says that the first was chosen again.)
const FINISHED = () => {
  window.localStorage.setItem('zombie-night:campaign', JSON.stringify({ v: 1, chapters: { c1: { done: true, lamps: 0, time: 5999, best: 5999, end: 'bus' } }, checkpoint: null, taught: [], pick: 'c1' }));
};
// Chapter 2 on the title. `how`: 'pick': chosen by a press on its half on a fresh page; 'led': the first was finished, as a
// save from before there were two says it; 'done': both were, this one by all four under the longest time; 'full': so, and
// once with nobody of its audience disturbed.
const SECOND = (how) => {
  const G = window.__game;
  const done = { done: true, lamps: 4, time: 5999, best: 5999 };
  if (how !== 'pick') window.localStorage.setItem('zombie-night:campaign', JSON.stringify({ v: 1, chapters: { c1: { ...done, end: 'bus' }, ...(how !== 'led' ? { c2: how === 'full' ? { ...done, disturbed: 0 } : done } : null) }, checkpoint: null, taught: [], ...(how !== 'led' ? { pick: 'c2' } : null) }));
  G.ctx.events.emit('ui:quit', {});
  if (how === 'pick') document.querySelector('.pick-half[data-chapter="c2"]').click();
};
// A run of chapter 2, and one with its place of the longest name stored.
const ROAD_2 = () => { window.__game.start({ game: 'campaign', chapter: 'c2' }); };
const AT_STATION = () => { window.__game.start({ game: 'campaign', chapter: 'c2' }); window.__game.campaign.part('checkpoint').write('station'); };
// The end of chapter 2: with so many in the storehouse, the player among them, and those who are not named in one line; and
// how many of its audience were disturbed, with the fewest of the runs before it (null: none has a number). Without
// `disturbed`: a run that was begun from an older version's place, whose result has no such row.
const SECOND_RESULT = ({ inside, disturbed, fewest = null }) => {
  const G = window.__game;
  const all = ['you', 'zhou', 'hui', 'shitou'];
  G.campaign.finish();
  G.ctx.hud.showScreen('chapterend', { chapter: 'c2', done: true, failed: false, time: 5999, downs: 2, downsAll: 12, retries: 12, metres: 1555, arrived: all.slice(0, inside), ...(disturbed === undefined ? null : { disturbed, fewest }) });
};
// The failed screen as a result that says where the next try begins shows it (campaign:end's `next`): at the
// checkpoint with the longest name, with three figures of health and the longest time; and at the start.
const FAILED_AT = (beyond) => {
  const G = window.__game;
  G.campaign.fail();
  const start = G.campaign.chapter.level.checkpoints.find((cp) => cp.id === 'start');
  const next = beyond ? { id: 'market', zh: '农贸市场北门', en: 'Market north door', beyond: true, health: 100, clock: 5999 }
    : { id: start.id, zh: start.zh, en: start.en, beyond: false, health: 100, clock: 0 };
  G.ctx.hud.showScreen('chapterend', { chapter: 'c1', done: false, failed: true, time: 5999, downs: 3, retries: 12, checkpoint: next.id, next });
};

// What is said under the scene chapter 2 ends with (src/campaign/storeout.js): each line with the one before it.
const SAID = (lines) => {
  const G = window.__game;
  G.campaign.finish();                            // (its first words are said three seconds on: by then this form is measured)
  G.ctx.events.emit('campaign:scene', { key: null, who: null, seconds: 0 });      // what the form before it said
  for (const [key, who] of lines) G.ctx.events.emit('campaign:scene', { key: `campaign.squad.line.c2.${key}`, who, seconds: 2 });
};
const TOLD = [['dark', 'hui'], ['told', 'projectionist'], ['told2', 'projectionist'], ['give', 'shitou'], ['got', 'villager'], ['ask', 'zhou'], ['yes', 'projectionist']];

/**
 * A screen: its forms, each a name and the steps that put it up (run in the page, in order), and its
 * parts as CSS selectors. Every visible element a selector matches is one part.
 */
export const SCREENS = {
  title: {
    ...MENU,
    forms: [
      // The second game's button in its three forms: what the part is (the page opens on it), where a stored
      // run goes on (with the small button under it), and a part that was finished, with its best time. The small
      // button is there in the second form alone (in the other two the big one starts the part from its
      // beginning); there it is measured as it is and while it waits for its second press.
      { name: 'fresh', steps: [] },
      { name: 'stored', steps: [[AT_MARKET], [QUIT]] },
      { name: 'sure', steps: [[AT_MARKET], [QUIT], [PRESS, 'btn-fresh']] },
      { name: 'done', steps: [[FINISHED], [QUIT]] },
      // ... and each again under a long record of the wave game, which stands in that game's button.
      { name: 'record', steps: [[RECORD]] },
      { name: 'stored-record', steps: [[AT_MARKET], [QUIT], [RECORD]] },
      { name: 'sure-record', steps: [[AT_MARKET], [QUIT], [RECORD], [PRESS, 'btn-fresh']] },
      { name: 'done-record', steps: [[FINISHED], [QUIT], [RECORD]] },
      { name: 'yard', steps: [[YARD_TITLE, false]] },
      { name: 'yard-done', steps: [[YARD_TITLE, true]] },
      // The other chapter chosen: by its half, by having finished the first, with a place stored in it, and finished.
      { name: 'second', steps: [[SECOND, 'pick']] },
      { name: 'second-led', steps: [[SECOND, 'led']] },
      { name: 'second-stored', steps: [[AT_STATION], [QUIT], [RECORD]] },
      { name: 'second-sure', steps: [[AT_STATION], [QUIT], [RECORD], [PRESS, 'btn-fresh']] },
      { name: 'second-done', steps: [[SECOND, 'done'], [RECORD]] },
      { name: 'second-full', steps: [[SECOND, 'full'], [RECORD]] },
    ],
  },
  pause: {
    ...MENU,
    forms: [
      { name: 'wave', steps: [[() => { window.__game.start(); }], [PAUSE]] },   // the wave game's own, as released
      { name: 'road', steps: [[ROAD], [PAUSE]] },                               // a campaign run with nothing beyond the start stored: one way back, with its cost
      { name: 'market', steps: [[AT_MARKET], [PAUSE]] },                        // ... and with a checkpoint to go back to: two, each with its cost
      { name: 'sure', steps: [[AT_MARKET], [PAUSE], [PRESS, 'btn-chapter']] },
      { name: 'station', steps: [[AT_STATION], [PAUSE]] },
    ],
  },
  result: {
    ...MENU,
    forms: [
      { name: 'failed', steps: [[AT_MARKET], [() => { window.__game.campaign.fail(); }]] },
      { name: 'failed-start', steps: [[ROAD], [() => { window.__game.campaign.fail(); }]] },
      // The failed screen's two forms with the line that says where the next try begins and with what.
      { name: 'failed-from', steps: [[AT_MARKET], [FAILED_AT, true]] },
      { name: 'failed-from-start', steps: [[ROAD], [FAILED_AT, false]] },
      { name: 'done', steps: [[ROAD], [LONG_RESULT]] },
      { name: 'done-four', steps: [[ROAD], [SQUAD_RESULT, false]], lamps: 4 },
      { name: 'done-alone', steps: [[ROAD], [SQUAD_RESULT, true]], lamps: 0 },
      { name: 'bus-4', steps: [[ROAD], [BUS_RESULT, 4]], lamps: 4, lit: 4 },
      { name: 'bus-3', steps: [[ROAD], [BUS_RESULT, 3]], lamps: 4, lit: 3 },
      { name: 'bus-2', steps: [[ROAD], [BUS_RESULT, 2]], lamps: 4, lit: 2 },
      { name: 'bus-1', steps: [[ROAD], [BUS_RESULT, 1]], lamps: 4, lit: 1 },
      // Chapter 2: all four in the storehouse, one of them, and a try that was lost behind its station.
      { name: 'store-4', steps: [[ROAD_2], [SECOND_RESULT, { inside: 4 }]], lamps: 4, lit: 4 },
      { name: 'store-1', steps: [[ROAD_2], [SECOND_RESULT, { inside: 1 }]], lamps: 4, lit: 1 },
      // ... and its row for the audience: nobody disturbed (with everything else at its longest too), three figures of them
      // beside a better run and beside the best there can be, the fewest yet, and the first number there is.
      { name: 'store-none', steps: [[ROAD_2], [SECOND_RESULT, { inside: 4, disturbed: 0 }]], lamps: 4, lit: 4, row: 'none' },
      { name: 'store-none-1', steps: [[ROAD_2], [SECOND_RESULT, { inside: 1, disturbed: 0, fewest: 0 }]], lamps: 4, lit: 1, row: 'none' },
      { name: 'store-many', steps: [[ROAD_2], [SECOND_RESULT, { inside: 1, disturbed: 128, fewest: 112 }]], lamps: 4, lit: 1, row: 'count' },
      { name: 'store-after-none', steps: [[ROAD_2], [SECOND_RESULT, { inside: 1, disturbed: 128, fewest: 0 }]], lamps: 4, lit: 1, row: 'count' },
      { name: 'store-fewest', steps: [[ROAD_2], [SECOND_RESULT, { inside: 1, disturbed: 112, fewest: 128 }]], lamps: 4, lit: 1, row: 'count' },
      { name: 'store-first', steps: [[ROAD_2], [SECOND_RESULT, { inside: 4, disturbed: 3 }]], lamps: 4, lit: 4, row: 'count' },
      { name: 'store-failed', steps: [[AT_STATION], [() => { window.__game.campaign.fail(); }]] },
    ],
  },
  scene: {
    scope: '.said', parts: ['.said p'], inside: ['.said', '#hud-root'],
    forms: [
      { name: 'dark', steps: [[ROAD_2], [SAID, [TOLD[0]]]], rows: 1 },
      ...TOLD.slice(1).map((line, i) => ({ name: line[0], steps: [[ROAD_2], [SAID, i ? [TOLD[i], line] : [line]]], rows: i ? 2 : 1 })),
    ],
  },
};

// ---- the play HUD of a campaign run ---------------------------------------------------------
// A state is a snapshot the HUD shows in the place of the run's own (debug.hudStage, which
// src/hud.js reads; while it is set nothing of the HUD runs out), the events that happen in it,
// and where the player stands. The wording is the longest the chapter has for each line: the
// longest place of the way, the gate's last step, a full minute, the longest verb and reason.
const PLACE = { id: 'gate', zh: '检查站伸缩门', en: 'Checkpoint gate' };
const GO = { id: 'go', key: 'campaign.goal.go', args: { n: 268 }, place: PLACE, metres: 0, bearing: 0.6, way: 0.6, target: null };
const HOLD = { id: 'hold', key: 'campaign.goal.hold', args: { step: 4, steps: 4, seconds: 60 }, place: PLACE, metres: 269, bearing: null, way: 0, target: null };
const PASS = { id: 'pass', key: 'campaign.goal.pass', args: { seconds: 60 }, place: PLACE, metres: 269, bearing: 0.3, way: 0, target: null };
const END = { id: 'end', key: 'campaign.goal.end.c1', args: { n: 318 }, place: PLACE, metres: 0, bearing: -2.4, way: 0.6, target: null };
const NO_USE = { id: null, kind: null, verb: null, time: 0, still: false, blocked: null, refused: null, by: null, progress: 0, speed: 0 };
const SHUTTER = { id: 'shutterB', kind: 'door', verb: 'campaign.use.close', time: 2, still: true, blocked: null, refused: null, by: 'still', progress: 0.5, speed: 0 };
const WELL = { health: 100, regenCap: 60, down: false, dead: false, bar: 0, barMax: 20, nextBar: 20, downs: 0, boxes: 1, carry: 1, healing: false, heal: 0, lastDown: null, reach: null, grace: 0 };
// On the ground the survivor part says what can be reached. With a box carried, or while another survivor could
// lift the player: no box to crawl to is named and no way out is offered.
const REACH_NOTHING = { box: null, giveUp: { offered: false, ring: 0 } };
const DOWN = { ...WELL, health: 1, down: true, bar: 14, downs: 1, reach: REACH_NOTHING };
// Down with no box carried, as the survivor part says what can be reached: a box three figures of metres off
// (the arrow turned to it), or none and the way out of the try, half held.
const REACH_BOX = { box: { x: 0, z: 0, metres: 118, bearing: 2.2 }, giveUp: { offered: false, ring: 0 } };
const REACH_NONE = { box: null, giveUp: { offered: true, ring: 0.5 } };
const RAISE = { id: 'raise', key: 'campaign.goal.raise', args: {}, place: PLACE, metres: 0, bearing: 0.6, way: 0.6, target: null };
const START = { id: 'start', key: 'campaign.goal.start', args: {}, place: PLACE, metres: 0, bearing: 0.6, way: 0.6, target: null };
const GEAR = { id: 'gear', key: 'campaign.goal.gear', args: {}, place: PLACE, metres: 0, bearing: 0.6, way: 0.6, target: null };
const GATE_IDLE = { id: 'gate', state: 'idle', hold: false, step: 0, steps: 4, speaker: { alive: true, health: 1 } };
const GATE_HELD = { id: 'gate', state: 'running', hold: true, step: 2, steps: 4, speaker: { alive: true, health: 1 } };
const CHECKPOINT = { id: 'market', zh: '农贸市场北门', en: 'Market north door', time: 200, stored: true };

// The companions of a run of four, as campaign.snapshot().squad has them (brief 9.3), each `dx`, `dz` metres
// from where the state stands the player. Every state has three who are well unless it says otherwise: their
// plates are measured against everything a run can put up.
const MATE = (id, dx, dz, more = {}) => ({ id, dx, dz, yaw: 0, health: 100, down: false, dead: false, downs: 0, bar: 0, barMax: 30, boxes: 0, slot: 0, doing: 'follow', coming: null, ...more });
const SQUAD = [MATE('zhou', -1.8, 1.4), MATE('hui', 1.6, 1.8), MATE('shitou', 0.3, 2.9)];
const ON_GROUND = { down: true, health: 1, bar: 23.4, downs: 1 };
const MATE_USE = { id: 'mate:zhou', kind: 'mate', who: 'zhou', verb: 'lift', time: 3, still: false, blocked: null, refused: null, by: 'key', progress: 0.5, speed: 0 };
// The longest of the companions' lines in each language, three of them (what the notice lane holds at the most),
// with the longest name where a line names a companion. (What is said in the scene chapter 2 ends with never stands in
// that lane; the screen `scene` measures it where it stands.)
const LONG_LINES = {};
const TABLES = stringTables();
for (const lang of Object.keys(TABLES)) {
  const table = TABLES[lang];
  LONG_LINES[lang] = Object.keys(table).filter((key) => key.startsWith('campaign.squad.line.') && !TOLD.some(([line]) => key === `campaign.squad.line.c2.${line}`)).sort((a, b) => table[b].length - table[a].length || (a < b ? -1 : 1)).slice(0, 3);
}
// The Mole's row of the snapshot (src/campaign/special/mole.js), its place (dx, dz) metres from the player.
const MOLE = (phase, whom, dx, dz, more = {}) => ({ toCome: 2, next: 0, phase, whom, left: 0.6, all: 1, dx, dz, ...more });
const HELD = { held: true, health: 74 };
const MOLE_USE = { ...MATE_USE, id: 'kick:mole', kind: 'kick', verb: 'kick', time: 1, still: true, by: 'still' };
// The door of the Route 13 bus: its objectives, its prompt, and the plate of whoever is at the wheel.
const BUS_PLACE = { id: 'busDoor', zh: '13路车门', en: 'Route 13 door' };
const BUS = (id, args) => ({ id, key: `campaign.goal.${id}`, args, place: BUS_PLACE, metres: 0, bearing: 0.6, way: 0.6, target: null });
const BUS_USE = { id: 'bus', kind: 'event', verb: 'campaign.use.bus', who: null, time: 1, still: false, blocked: null, refused: null, by: 'key', progress: 0.5, speed: 0 };
const IN_BUS = MATE('zhou', 0, -3, { aboard: true, doing: 'aboard' });
const SAY = (i, who, about = null) => ['campaign:squad:say', { who, line: i, about }];

export const PLAY_STATES = [
  { name: 'road', stage: { guide: GO }, tip: true },
  { name: 'prompt', stage: { guide: { ...END, key: 'campaign.goal.close', id: 'close', args: {} }, use: SHUTTER }, coach: true },
  { name: 'prompt-hold', stage: { guide: { ...GO, id: 'start', key: 'campaign.goal.start', args: {} }, use: { ...SHUTTER, id: 'gate', verb: 'campaign.use.gate', still: false, by: 'key' } }, tip: true },
  // The last shutter refuses, as the use part says it (`blocked`: the key of the reason, `refused`: its short name;
  // the prompt says 'campaign.use.<refused>'): another survivor is outside, or the player stands in the doorway.
  { name: 'prompt-blocked', stage: { guide: END, use: { ...SHUTTER, blocked: 'campaign.use.outside', refused: 'outside', progress: 0 } } },
  { name: 'prompt-doorway', stage: { guide: END, use: { ...SHUTTER, blocked: 'campaign.use.doorway', refused: 'doorway', progress: 0 } } },
  // The bus yard (CONFIG.campaign.yard): the waiting hall's other shutter while the way in still stands open, that
  // shutter's objective with the mark on its chain, and the bus with its prompt and the hall's checkpoint.
  { name: 'yard-refused', stage: { guide: END, use: { ...SHUTTER, id: 'shutterC', verb: 'campaign.use.open', blocked: 'campaign.use.south', refused: 'south', progress: 0 } } },
  { name: 'yard-north', stage: { guide: { ...RAISE, id: 'north', key: 'campaign.goal.north' } }, mark: 'chain', coach: true,
    events: [['campaign:checkpoint', { id: 'hall', zh: '候车室', en: 'Waiting hall', time: 420, stored: true, how: 'passed' }]] },
  { name: 'yard-bus', stage: { guide: { ...END, id: 'bus', key: 'campaign.goal.bus', args: { n: 24 } }, use: { ...SHUTTER, id: 'bus', kind: 'event', verb: 'campaign.use.bus', still: false, by: 'key' } }, tip: true },
  // The event at the bus (src/campaign/bus.js), state by state, at its longest wording: who will drive; the refusal
  // while they lie on the ground; the hold with the count of the tries, the driver's plate saying where they are
  // and a companion down; the clock waiting for the driver on the way, for the driver on the ground, for a player
  // who went away; the engine running; and the open door with two still on the ground.
  { name: 'bus-start', stage: { guide: BUS('bus', { n: 24 }), use: { ...BUS_USE, verb: 'campaign.use.start', who: 'zhou' } }, plates: 3, tip: true },
  { name: 'bus-refused', stage: { guide: BUS('bus', { n: 24 }), use: { ...BUS_USE, verb: 'campaign.use.start', who: 'zhou', blocked: 'campaign.use.driver', refused: 'driver', progress: 0 },
    squad: [MATE('zhou', -4, -2, ON_GROUND), MATE('hui', 1.6, 1.8), MATE('shitou', 0.3, 2.9)] }, plates: 3, arcs: 1 },
  { name: 'bus-alone', stage: { guide: BUS('bus', { n: 24 }), use: { ...BUS_USE, verb: 'campaign.use.key' }, squad: [] }, plates: 0 },
  { name: 'bus-engine', stage: { guide: BUS('engine', { step: 4, steps: 5, seconds: 20 }), squad: [IN_BUS, MATE('hui', -9, 2, ON_GROUND), MATE('shitou', 0.3, 2.9)] }, plates: 3, arcs: 1,
    events: [['campaign:squad:down', { who: 'hui', count: 1, bar: 30, x: 0, z: 0 }]] },
  { name: 'bus-you-down', stage: { guide: BUS('engine', { step: 4, steps: 5, seconds: 20 }), survivor: { ...DOWN, boxes: 0 }, squad: [IN_BUS, MATE('hui', 1.6, 1.8), MATE('shitou', 0.3, 2.9)] }, plates: 3,
    events: [['campaign:squad:coming', { who: 'hui', whom: 'you', metres: 6 }]] },
  { name: 'bus-wheel', stage: { guide: BUS('wheel', { who: 'zhou' }) }, plates: 3 },
  { name: 'bus-driver', stage: { guide: BUS('driver', { who: 'zhou' }), squad: [MATE('zhou', -4, -2, ON_GROUND), MATE('hui', 1.6, 1.8), MATE('shitou', 0.3, 2.9)] }, plates: 3, arcs: 1 },
  { name: 'bus-back', stage: { guide: { ...BUS('back', { step: 4, steps: 5 }), bearing: 2.4 }, squad: [IN_BUS, SQUAD[1], SQUAD[2]] }, plates: 3, arcs: 0, tip: true },
  { name: 'bus-door', stage: { guide: BUS('door', { seconds: 3 }), squad: [IN_BUS, SQUAD[1], SQUAD[2]] }, plates: 3, arcs: 0 },
  { name: 'bus-open', stage: { guide: BUS('board', {}), use: { ...BUS_USE, verb: 'campaign.use.bus' }, squad: [IN_BUS, SQUAD[1], SQUAD[2]] }, plates: 3, arcs: 0 },
  { name: 'bus-without', stage: { guide: BUS('board', {}), use: { ...BUS_USE, verb: 'campaign.use.without', who: 'hui,shitou' }, squad: [IN_BUS, MATE('hui', -9, 2, { ...ON_GROUND, bar: 3 }), MATE('shitou', 8, 3, ON_GROUND)] }, plates: 3, arcs: 2 },
  // The three objectives that name their thing, each with the mark on it: the chain in the first shelter, the
  // gate's control box, and the chain again (the last shelter's line is the first's with another verb).
  { name: 'mark-chain', stage: { guide: RAISE }, mark: 'chain', coach: true },
  { name: 'mark-box', stage: { guide: START, gate: GATE_IDLE }, mark: 'box', at: 'gate' },
  { name: 'mark-close', stage: { guide: { ...RAISE, id: 'close', key: 'campaign.goal.close' } }, mark: 'chain', tip: true },
  // The first objective (owner's decision E-5): what lies on the tables, with the mark on a thing (the found
  // gun of the first room, on its table); and the chain's refusal while that gun lies there, the objective and
  // its mark still up.
  { name: 'mark-gear', stage: { guide: GEAR }, mark: 'gear', coach: true },
  // (The reason's key is the use part's, 'campaign.use.' and the refusal's short name, as the HUD words it.)
  { name: 'prompt-gear', stage: { guide: GEAR, use: { ...SHUTTER, id: 'shutterA', verb: 'campaign.use.open', blocked: `campaign.use.${GEAR.id}`, refused: GEAR.id, progress: 0 } }, mark: 'gear' },
  // The mode's own first-run hint with nothing else up, and with what a first minute puts beside it: a gun
  // found (its plate) and a box taken (its toast).
  { name: 'hint', stage: { guide: RAISE }, coach: true },
  { name: 'hint-plate', stage: { guide: GO }, coach: true,
    events: [['weapon:unlock', { weaponId: 'shotgun' }], ['campaign:take', { id: 'b', kind: 'gun', gun: 'shotgun' }], ['campaign:take', { id: 'a', kind: 'box' }]] },
  { name: 'prompt-refused', stage: { guide: END, use: SHUTTER }, events: [['campaign:heal', { phase: 'refused', why: 'none' }]] },
  { name: 'ring-broken', stage: { guide: GO, use: NO_USE }, events: [['campaign:ring', { id: 'shutterB', kind: 'door', by: 'still', state: 'break', progress: 0.6 }]] },
  { name: 'medicine', stage: { guide: GO, survivor: { ...WELL, health: 40, healing: true, heal: 0.6 } }, coach: true },
  { name: 'medicine-refused', stage: { guide: GO, survivor: { ...WELL, boxes: 0 } }, events: [['campaign:heal', { phase: 'refused', why: 'none' }]] },
  { name: 'medicine-full', stage: { guide: GO }, events: [['campaign:heal', { phase: 'refused', why: 'full' }]] },
  { name: 'down-box', stage: { guide: HOLD, survivor: DOWN, gate: GATE_HELD }, events: [['campaign:downhit', { cost: 2, bar: 14 }]], at: 'gate', coach: true },
  { name: 'down-none', stage: { guide: GO, survivor: { ...DOWN, boxes: 0, bar: 3.2 } }, tip: true },
  { name: 'down-reach', stage: { guide: GO, survivor: { ...DOWN, boxes: 0, reach: REACH_BOX } }, tip: true },
  { name: 'down-give', stage: { guide: HOLD, survivor: { ...DOWN, boxes: 0, bar: 3.2, reach: REACH_NONE }, gate: GATE_HELD }, at: 'gate', coach: true },
  { name: 'down-medicine', stage: { guide: GO, survivor: { ...DOWN, healing: true, heal: 0.5 } } },
  { name: 'tide-ahead', stage: { guide: GO }, events: [['campaign:tide', { index: 1, side: 'ahead', seconds: 6 }]], yaw: 0.6 },
  { name: 'tide-behind', stage: { guide: GO, use: SHUTTER }, events: [['campaign:tide', { index: 2, side: 'behind', seconds: 6 }]], yaw: 0.6 },
  { name: 'tide-left', stage: { guide: GO }, events: [['campaign:tide', { index: 3, side: 'ahead', seconds: 6 }]], yaw: 0.6 - Math.PI / 2 },
  { name: 'tide-right', stage: { guide: GO }, events: [['campaign:tide', { index: 4, side: 'behind', seconds: 6 }]], yaw: 0.6 - Math.PI / 2 },
  { name: 'hold-start', stage: { guide: HOLD, gate: GATE_HELD }, at: 'gate',
    events: [['campaign:gate', { state: 'start', step: 0, steps: 4, elapsed: 0, remaining: 60, seconds: 60 }], ['campaign:notice', { id: 'gate', n: 1, runners: 3, elapsed: 5 }]] },
  { name: 'hold-notices', stage: { guide: HOLD, gate: GATE_HELD }, at: 'gate',
    events: [['campaign:notice', { id: 'gate', n: 2, runners: 3, elapsed: 20 }], ['campaign:notice', { id: 'gate', n: 3, runners: 3, elapsed: 35 }], ['campaign:notice', { id: 'gate', n: 4, runners: 3, elapsed: 50 }]] },
  // The loudspeaker off the screen: to the left, to the right, behind, and over the view from under its pole.
  // The arrow at the edge takes the bracket's place, with the hold's toasts and a prompt beside it.
  { name: 'edge-left', stage: { guide: HOLD, gate: GATE_HELD }, at: 'gate', yaw: -1.3,
    events: [['campaign:gate', { state: 'start', step: 0, steps: 4, elapsed: 0, remaining: 60, seconds: 60 }], ['campaign:notice', { id: 'gate', n: 1, runners: 3, elapsed: 5 }]] },
  { name: 'edge-right', stage: { guide: HOLD, gate: GATE_HELD, use: SHUTTER }, at: 'gate', yaw: 1.3 },
  { name: 'edge-behind', stage: { guide: HOLD, gate: GATE_HELD }, at: 'gate', yaw: Math.PI, tip: true },
  { name: 'edge-above', stage: { guide: HOLD, gate: GATE_HELD }, at: 'pole', coach: true },
  // ... and over the view to one side, as from the control box when the hold has just begun: the sign with the
  // hold's first toast and a notice, under the objective (and, on a touch page, beside the gun strip).
  { name: 'edge-up-right', stage: { guide: HOLD, gate: GATE_HELD }, at: 'pole', yaw: -0.5,
    events: [['campaign:gate', { state: 'start', step: 0, steps: 4, elapsed: 0, remaining: 60, seconds: 60 }], ['campaign:notice', { id: 'gate', n: 1, runners: 3, elapsed: 5 }]] },
  { name: 'edge-up-left', stage: { guide: HOLD, gate: GATE_HELD }, at: 'pole', yaw: 0.5,
    events: [['campaign:gate', { state: 'start', step: 0, steps: 4, elapsed: 0, remaining: 60, seconds: 60 }], ['campaign:notice', { id: 'gate', n: 1, runners: 3, elapsed: 5 }]] },
  // The crosshair in the loudspeaker's bracket (E-7): from beside the control box, where the bracket is as large
  // as it gets, with the hold's first toasts; from before the gate with the line that says to shoot it out; from
  // the far end of the yard with the tip of an empty gun; and with the crosshair at each edge of the bracket.
  { name: 'bracket-box', stage: { guide: HOLD, gate: GATE_HELD }, sight: { from: 'box' }, bracket: true,
    events: [['campaign:gate', { state: 'start', step: 0, steps: 4, elapsed: 0, remaining: 60, seconds: 60 }], ['campaign:notice', { id: 'gate', n: 1, runners: 3, elapsed: 5 }]] },
  { name: 'bracket-gate', stage: { guide: HOLD, gate: GATE_HELD, coach: { line: 'speaker', args: { n: 15 } } }, sight: { from: 'gate' }, bracket: true,
    events: [['campaign:notice', { id: 'gate', n: 1, runners: 3, elapsed: 15 }]] },
  { name: 'bracket-far', stage: { guide: HOLD, gate: GATE_HELD }, sight: { from: 'far' }, bracket: true, tip: true },
  { name: 'bracket-edge-left', stage: { guide: HOLD, gate: GATE_HELD }, sight: { from: 'box', off: [30, 0] }, bracket: true },
  { name: 'bracket-edge-right', stage: { guide: HOLD, gate: GATE_HELD, use: SHUTTER }, sight: { from: 'box', off: [-30, 0] }, bracket: true },
  { name: 'bracket-edge-top', stage: { guide: HOLD, gate: GATE_HELD }, sight: { from: 'box', off: [0, 30] }, bracket: true, tip: true },
  { name: 'bracket-edge-bottom', stage: { guide: HOLD, gate: GATE_HELD }, sight: { from: 'box', off: [0, -30] }, bracket: true,
    events: [['campaign:notice', { id: 'gate', n: 2, runners: 3, elapsed: 20 }], ['campaign:notice', { id: 'gate', n: 3, runners: 3, elapsed: 35 }]] },
  { name: 'hold-speaker', stage: { guide: HOLD, gate: { ...GATE_HELD, speaker: { alive: false, health: 0 } } }, at: 'gate',
    events: [['campaign:notice', { id: 'gate', n: 1, runners: 3, elapsed: 5 }], ['campaign:speaker', { state: 'out', saved: 10 }], ['campaign:tide', { index: 5, side: 'behind', seconds: 6 }]] },
  { name: 'opening', stage: { guide: PASS, gate: { ...GATE_HELD, step: 3, passable: true } }, at: 'gate',
    events: [['campaign:gate', { state: 'step', step: 2, steps: 4, elapsed: 30, remaining: 30, seconds: 60 }], ['campaign:gate', { state: 'open', step: 4, steps: 4, elapsed: 60, remaining: 0, seconds: 60 }]] },
  { name: 'checkpoint', stage: { guide: GO },
    events: [['campaign:checkpoint', { ...CHECKPOINT, how: 'passed' }], ['campaign:checkpoint', { ...CHECKPOINT, how: 'refused', stored: false }], ['campaign:checkpoint', { ...CHECKPOINT, how: 'resume' }]] },
  // A run that starts as a retry says so, with the longest place and two figures of tries. (The toast is the
  // HUD's answer to the press that began the run; here its words are put up as a toast.)
  { name: 'retried', stage: { guide: GO }, say: [['campaign.toast.retried', { n: 12 }, CHECKPOINT]] },
  { name: 'things', stage: { guide: END, survivor: { ...WELL, boxes: 0, health: 30 } },
    events: [['campaign:take', { id: 'a', kind: 'grenade' }], ['campaign:take', { id: 'b', kind: 'ammo' }], ['campaign:full', { id: 'c', kind: 'box' }]] },
  { name: 'things-box', stage: { guide: END },
    events: [['campaign:take', { id: 'a', kind: 'box' }], ['weapon:unlock', { weaponId: 'sniper' }], ['campaign:take', { id: 'b', kind: 'gun', gun: 'sniper' }]] },
  // ---- the companions (design 4.6, brief 9.3) ----
  // A run of one: no plate, no arc (the tool says so if there is one).
  { name: 'alone', stage: { guide: GO, squad: [] }, plates: 0 },
  // Three on their feet: one hurt, one with a medicine box; the objective at its longest beside them.
  { name: 'squad', stage: { guide: HOLD, gate: GATE_HELD, squad: [MATE('zhou', -1.8, 1.4), MATE('hui', 1.6, 1.8, { health: 34 }), MATE('shitou', 0.3, 2.9, { boxes: 1 })] }, at: 'gate', tip: true, plates: 3, arcs: 0 },
  // One on the ground, with the seconds left and an arc turned to them; another on the way to them.
  { name: 'squad-down', stage: { guide: GO, squad: [MATE('zhou', -9, -6, ON_GROUND), MATE('hui', -3, -2, { coming: 'zhou', doing: 'lift' }), MATE('shitou', 0.3, 2.9, { boxes: 1 })] }, plates: 3, arcs: 1,
    events: [['campaign:squad:down', { who: 'zhou', count: 1, bar: 30, x: 0, z: 0 }]] },
  // All three on the ground, on three sides, with a tide from the same side as one of them, the gate's hold and its
  // notices, and a prompt: the most the ring round the crosshair carries.
  { name: 'squad-down-all', stage: { guide: HOLD, gate: GATE_HELD, use: SHUTTER,
    squad: [MATE('zhou', -9, 2, { ...ON_GROUND, bar: 9.2 }), MATE('hui', 8, 3, { ...ON_GROUND, bar: 3 }), MATE('shitou', 0.5, 12, ON_GROUND)] }, at: 'gate', plates: 3, arcs: 3,
    events: [['campaign:tide', { index: 2, side: 'behind', seconds: 6 }], ['campaign:notice', { id: 'gate', n: 2, runners: 3, elapsed: 20 }]] },
  // ... and seen from four ways round, so that the arcs stand in every quarter of the ring.
  ...[0.8, 2.4, -2.4, -0.8].map((yaw, i) => ({ name: `squad-down-turn${i + 1}`, stage: { guide: GO, squad: [MATE('zhou', -9, -6, ON_GROUND), MATE('hui', 7, -7, { ...ON_GROUND, bar: 3 }), MATE('shitou', 0.3, 2.9)] }, yaw, plates: 3, arcs: 2, tip: i % 2 === 0 })),
  // The player on the ground: who is on the way and from how far; nobody who can come, with the way out of the
  // try; and a companion's hand on the player, the ring with their name.
  { name: 'squad-you-down', stage: { guide: GO, survivor: { ...DOWN, boxes: 0 }, squad: SQUAD }, plates: 3,
    events: [['campaign:squad:coming', { who: 'hui', whom: 'you', metres: 6 }]], coach: true },
  { name: 'squad-you-far', stage: { guide: HOLD, gate: GATE_HELD, survivor: { ...DOWN, boxes: 0, reach: REACH_BOX }, squad: [MATE('zhou', -9, -6), MATE('hui', 7, -7, ON_GROUND), MATE('shitou', 0.3, 2.9, { dead: true, health: 0 })] }, at: 'gate', plates: 3, arcs: 1,
    events: [['campaign:squad:coming', { who: 'zhou', whom: 'you', metres: 28.4 }], ['campaign:downhit', { cost: 2, bar: 14 }]], coach: true },
  { name: 'squad-you-nobody', stage: { guide: GO, survivor: { ...DOWN, boxes: 0, bar: 3.2, reach: REACH_NONE }, squad: [MATE('zhou', -9, -6, ON_GROUND), MATE('hui', 7, -7, ON_GROUND), MATE('shitou', 0.3, 2.9, { dead: true, health: 0 })] }, plates: 3, arcs: 2, tip: true },
  { name: 'squad-you-lift', stage: { guide: GO, survivor: { ...DOWN, boxes: 0 }, squad: SQUAD, lift: 0.6 }, plates: 3,
    events: [['campaign:squad:coming', { who: 'zhou', whom: 'you', metres: 2 }], ['campaign:squad:lift', { phase: 'start', by: 'zhou', whom: 'you', seconds: 3 }]] },
  // One dead: their plate dark and struck through, and no arc for them.
  { name: 'squad-dead', stage: { guide: GO, squad: [MATE('zhou', -1.8, 1.4), MATE('hui', 1.6, 1.8, { dead: true, health: 0, boxes: 1 }), MATE('shitou', 0.3, 2.9, { health: 20 })] }, plates: 3, arcs: 0,
    events: [['campaign:squad:dead', { who: 'hui', x: 0, z: 0 }]] },
  // The prompt on a companion, with its ring: to lift the one with the longest name, and to give them medicine.
  { name: 'squad-lift', stage: { guide: GO, use: MATE_USE, squad: [MATE('zhou', -0.6, -1, ON_GROUND), MATE('hui', 1.6, 1.8), MATE('shitou', 0.3, 2.9)] }, plates: 3, arcs: 0,
    events: [['campaign:use', { id: 'mate:zhou', kind: 'mate', who: 'zhou', verb: 'lift' }]] },
  { name: 'squad-give', stage: { guide: HOLD, gate: GATE_HELD, use: { ...MATE_USE, verb: 'give', time: 0, progress: 0 }, squad: [MATE('zhou', -0.6, -1, { health: 22 }), MATE('hui', 1.6, 1.8), MATE('shitou', 0.3, 2.9)] }, at: 'gate', plates: 3, arcs: 0,
    events: [['campaign:use', { id: 'mate:zhou', kind: 'mate', who: 'zhou', verb: 'give' }]], tip: true },
  // The medicine box held for a companion: the ring under the crosshair keeps their name through the hold.
  { name: 'squad-give-hold', stage: { guide: HOLD, gate: GATE_HELD, survivor: { ...WELL, health: 40, healing: true, heal: 0.6 }, squad: [MATE('zhou', -0.6, -1, { health: 22 }), MATE('hui', 1.6, 1.8), MATE('shitou', 0.3, 2.9)] }, at: 'gate', plates: 3, arcs: 0,
    events: [['campaign:heal', { phase: 'start', seconds: 3, down: false, whom: 'zhou' }]], names: { '#cg-heal-verb': 'zhou' } },
  // The notice lane full of the companions' lines, the three longest of the language; and two of them under a
  // notice of the loudspeaker, with the hold's objective.
  { name: 'squad-lines', stage: { guide: GO, squad: SQUAD }, plates: 3, lines: true,
    events: [SAY(0, 'zhou', 'shitou'), SAY(1, 'hui', 'zhou'), SAY(2, 'shitou', 'zhou')] },
  { name: 'squad-lines-hold', stage: { guide: HOLD, gate: GATE_HELD, squad: [MATE('zhou', -9, 2, ON_GROUND), MATE('hui', 1.6, 1.8), MATE('shitou', 0.3, 2.9)] }, at: 'gate', plates: 3, arcs: 1, lines: true,
    events: [['campaign:notice', { id: 'gate', n: 2, runners: 3, elapsed: 20 }], SAY(0, 'hui', 'zhou'), SAY(1, 'shitou', 'zhou')] },
  // The Mole: its heap comes for the player, from the side; the ground cracks under them, with a tide's warning and
  // the notice lane full; it holds them, seen from the other way round, their magazine empty, with companions who can
  // come and with none; it has a companion, off to the side and beside the player with the prompt on them.
  { name: 'mole-comes', stage: { guide: GO, mole: MOLE('dig', 'you', 7, 5), squad: SQUAD }, plates: 3, arcs: 0, burrow: true, feet: '', tip: true, lines: true, rows: 1, events: [SAY(0, 'shitou', 'zhou')] },
  { name: 'mole-crack', stage: { guide: GO, mole: MOLE('crack', 'you', 0, 0), squad: SQUAD }, plates: 3, arcs: 0, burrow: true, feet: 'crack', tip: true, lines: true,
    events: [['campaign:tide', { index: 1, side: 'ahead', seconds: 6 }], SAY(0, 'zhou', 'shitou'), SAY(1, 'hui', 'zhou')] },
  { name: 'mole-hold', stage: { guide: GO, mole: MOLE('hold', 'you', 0, 1.15, { left: 5.2, all: 8 }), survivor: { ...WELL, health: 100, boxes: 2 }, squad: SQUAD }, plates: 3, arcs: 0, burrow: true, feet: 'hold', tip: true, lines: true,
    events: [SAY(0, 'zhou', 'shitou'), SAY(1, 'hui', 'zhou'), SAY(2, 'shitou', 'zhou')] },
  { name: 'mole-hold-alone', stage: { guide: GO, mole: MOLE('hold', 'you', 0, -1.15, { left: 5.2, all: 8 }), squad: SQUAD.map((m) => ({ ...m, dead: true, health: 0 })) }, plates: 3, arcs: 0, burrow: false, feet: 'hold', tip: true },
  { name: 'mole-mate', stage: { guide: GO, mole: MOLE('hold', 'zhou', -8, -6, { left: 5.2, all: 8 }), squad: [MATE('zhou', -8, -5, HELD), MATE('hui', 1.6, 1.8, { boxes: 1 }), MATE('shitou', 0.3, 2.9)] }, plates: 3, arcs: 1, burrow: false, feet: '', lines: true, rows: 1,
    events: [SAY(0, 'hui', 'zhou')] },
  { name: 'mole-kick', stage: { guide: GO, mole: MOLE('hold', 'zhou', -0.6, -2, { left: 5.2, all: 8 }), use: MOLE_USE, squad: [MATE('zhou', -0.6, -1, HELD), MATE('hui', 1.6, 1.8), MATE('shitou', 0.3, 2.9)] }, plates: 3, arcs: 0, burrow: false, feet: '', tip: true,
    events: [['campaign:use', { id: 'kick:mole', kind: 'kick', who: 'zhou', verb: 'kick' }]], names: { '#cg-verb': 'zhou' } },
  // The seven coach lines (src/campaign/coach.js), each with what may be up beside it (a line waits for a toast
  // to have gone, so the ones here are the worst a stand-in can show, not what a run shows). They stand where
  // the first-run hint stands, and come last: a line leaves its sentence in the hint's element.
  { name: 'coach-take', stage: { guide: RAISE, coach: { line: 'take', args: {} } }, mark: 'chain' },
  { name: 'coach-saved', stage: { guide: GO, coach: { line: 'saved', args: { n: 100 } } }, tip: true },
  // (The medicine box's line as a run of one reads it: the prologue's sentence. Among four it has other words, below.)
  { name: 'coach-box', stage: { guide: GO, squad: [], coach: { line: 'box', args: {} } }, events: [['campaign:take', { id: 'a', kind: 'box' }]], tip: true, plates: 0 },
  { name: 'coach-cap', stage: { guide: GO, survivor: { ...WELL, health: 25, regenCap: 25 }, coach: { line: 'cap', args: { n: 25 } } } },
  { name: 'coach-sleeper', stage: { guide: GO, coach: { line: 'sleeper', args: {} } }, events: [['campaign:tide', { index: 1, side: 'ahead', seconds: 6 }]], tip: true },
  { name: 'coach-gate', stage: { guide: { ...GO, id: 'start', key: 'campaign.goal.start', args: {} }, gate: GATE_IDLE, coach: { line: 'gate', args: { n: 60 } },
    use: { ...SHUTTER, id: 'gate', verb: 'campaign.use.gate', still: false, by: 'key' } }, at: 'gate' },
  { name: 'coach-speaker', stage: { guide: HOLD, gate: GATE_HELD, coach: { line: 'speaker', args: { n: 15 } } }, at: 'gate',
    events: [['campaign:notice', { id: 'gate', n: 1, runners: 3, elapsed: 15 }]] },
  // A companion's line beside a first-time line: the line of the game stays up, the companion's stands in the lane.
  { name: 'squad-lines-coach', stage: { guide: GO, squad: SQUAD, coach: { line: 'sleeper', args: {} } }, plates: 3, lines: true,
    events: [SAY(0, 'zhou', 'shitou'), SAY(1, 'hui', 'zhou')] },
  // The first-time lines of a run with companions (owner's decision I-5), each at its occasion with a companion's
  // line beside it, the longest of the language (`rows`: how many rows the notice lane holds then).
  // The medicine box's line among four, the box just taken.
  { name: 'coach-box-squad', stage: { guide: GO, squad: SQUAD, coach: { line: 'box', args: {} } }, plates: 3, lines: true, rows: 2, tip: true,
    events: [['campaign:take', { id: 'a', kind: 'box' }], SAY(0, 'shitou', 'zhou')] },
  // A companion on the ground, their arc and their seconds: the line about lifting; and with the prompt on them.
  { name: 'coach-lift', stage: { guide: GO, squad: [MATE('zhou', -9, -6, ON_GROUND), MATE('hui', 1.6, 1.8), MATE('shitou', 0.3, 2.9, { boxes: 1 })], coach: { line: 'lift', args: {} } }, plates: 3, arcs: 1, lines: true, rows: 1,
    events: [['campaign:squad:down', { who: 'zhou', count: 1, bar: 30, x: 0, z: 0 }], SAY(0, 'hui', 'zhou')] },
  { name: 'coach-lift-prompt', stage: { guide: HOLD, gate: GATE_HELD, use: MATE_USE, squad: [MATE('zhou', -0.6, -1, ON_GROUND), MATE('hui', 1.6, 1.8), MATE('shitou', 0.3, 2.9)], coach: { line: 'lift', args: {} } }, at: 'gate', plates: 3, arcs: 0, lines: true, rows: 2,
    events: [['campaign:use', { id: 'mate:zhou', kind: 'mate', who: 'zhou', verb: 'lift' }], SAY(0, 'hui', 'zhou'), SAY(1, 'shitou', 'zhou')] },
  // The player on the ground among four: the fall's line is read there, in the notice lane, beside the line of
  // the one who comes; and in the gate's hold under a notice of the loudspeaker, with the farthest way.
  { name: 'coach-down', stage: { guide: GO, survivor: { ...DOWN, boxes: 0 }, squad: SQUAD, coach: { line: 'down', args: {}, lane: true } }, plates: 3, lines: true, rows: 2,
    events: [['campaign:squad:coming', { who: 'zhou', whom: 'you', metres: 28.4 }], SAY(0, 'zhou', 'shitou')] },
  { name: 'coach-down-hold', stage: { guide: HOLD, gate: GATE_HELD, survivor: { ...DOWN, boxes: 0, reach: REACH_BOX }, squad: [MATE('zhou', -9, -6), MATE('hui', 7, -7, ON_GROUND), MATE('shitou', 0.3, 2.9)],
    coach: { line: 'down', args: {}, lane: true } }, at: 'gate', plates: 3, arcs: 1, lines: true, rows: 3,
    events: [['campaign:squad:coming', { who: 'zhou', whom: 'you', metres: 28.4 }], ['campaign:notice', { id: 'gate', n: 2, runners: 3, elapsed: 20 }], SAY(0, 'zhou', 'hui')] },
  // A companion dead, the one with the longest name: the line that says they come back, and their dark plate.
  { name: 'coach-rejoin', stage: { guide: GO, squad: [MATE('zhou', -1.8, 1.4, { dead: true, health: 0 }), MATE('hui', 1.6, 1.8), MATE('shitou', 0.3, 2.9, { health: 20 })], coach: { line: 'rejoin', args: { who: 'zhou' } } }, plates: 3, arcs: 0, lines: true, rows: 1,
    events: [['campaign:squad:dead', { who: 'zhou', x: 0, z: 0 }], SAY(0, 'hui', 'zhou')], names: { '#hud-coach': 'zhou' } },
  // The Mole's one line, while its heap travels in view.
  { name: 'coach-mole', stage: { guide: GO, mole: MOLE('dig', 'zhou', 7, -9), squad: SQUAD, coach: { line: 'mole', args: {} } }, plates: 3, arcs: 0, burrow: false, lines: true, rows: 1, tip: true, events: [SAY(0, 'shitou', 'zhou')] },
  // The two of the Route 13 bus: on the way to its door, and before the open door with two who cannot walk to it.
  { name: 'coach-bus', stage: { guide: BUS('bus', { n: 24 }), squad: SQUAD, coach: { line: 'bus', args: { n: 88 } } }, plates: 3, lines: true, rows: 1, tip: true,
    events: [SAY(0, 'zhou', 'shitou')] },
  // ... and read at the door already, whose prompt says that the one who drives has to be lifted.
  { name: 'coach-bus-door', stage: { guide: BUS('driver', { who: 'zhou' }), use: { ...BUS_USE, verb: 'campaign.use.start', who: 'zhou', blocked: 'campaign.use.driver', refused: 'driver', progress: 0 },
    squad: [MATE('zhou', -4, -2, ON_GROUND), MATE('hui', 1.6, 1.8), MATE('shitou', 0.3, 2.9)], coach: { line: 'bus', args: { n: 88 } } }, plates: 3, arcs: 1 },
  { name: 'coach-board', stage: { guide: BUS('board', {}), use: { ...BUS_USE, verb: 'campaign.use.without', who: 'hui,shitou' }, squad: [IN_BUS, MATE('hui', -9, 2, { ...ON_GROUND, bar: 3 }), MATE('shitou', 8, 3, ON_GROUND)],
    coach: { line: 'board', args: {} } }, plates: 3, arcs: 2, lines: true, rows: 2,
    events: [SAY(0, 'zhou', 'hui'), SAY(1, 'zhou', 'shitou')] },
];
for (const state of PLAY_STATES) if (!state.stage.squad) state.stage.squad = SQUAD;

// The Gong-Beater's row of the snapshot (src/campaign/special/gong.js), its place (dx, dz) metres from the player.
const GONG = (dx, dz, more = {}) => ({ made: 1, met: 1, dead: 0, alive: true, round: 'west', way: 1, killed: false, corner: 1, doing: 'round', seen: 0, runners: 0, aimed: null, rings: 0, dx, dz, ...more });
const STROKE = (dx, dz, alarm = false) => ['campaign:special:gong', { phase: 'stroke', alarm, dx, dz }];
PLAY_STATES.push(
  // It has the player in its light, the crosshair is on its brass, two rounds have rung it; their magazine is empty, a
  // companion lies on the ground on the same side, a tide is announced and the notice lane is full.
  { name: 'gong-seen', stage: { guide: GO, gong: GONG(-7, -6, { doing: 'look', seen: 0.4, aimed: 'body', rings: 2 }), squad: [MATE('zhou', -9, -6, ON_GROUND), MATE('hui', 1.6, 1.8), MATE('shitou', 0.3, 2.9)] }, plates: 3, arcs: 1, toll: true, bell: 'body', tip: true, lines: true,
    events: [['campaign:tide', { index: 1, side: 'ahead', seconds: 6 }], SAY(0, 'zhou', 'shitou'), SAY(1, 'hui', 'zhou')] },
  // The alarm's strokes, from behind, in the gate's hold; and one stroke of its round far off, at its head the crosshair.
  { name: 'gong-alarm', stage: { guide: HOLD, gate: GATE_HELD, gong: GONG(2, 12, { doing: 'call', aimed: 'body' }), squad: [MATE('zhou', -9, 2, ON_GROUND), MATE('hui', 8, 3, { ...ON_GROUND, bar: 3 }), MATE('shitou', 0.3, 2.9)] }, at: 'gate', plates: 3, arcs: 2, toll: true, bell: 'body', lines: true, rows: 1,
    events: [STROKE(2, 12, true), SAY(0, 'zhou', 'shitou')] },
  { name: 'gong-far', stage: { guide: GO, gong: GONG(2, -48, { aimed: 'head' }), squad: SQUAD }, plates: 3, arcs: 0, toll: true, bell: 'head', tip: true, events: [STROKE(2, -48)] },
  // Its one line, with a companion's beside it.
  { name: 'coach-gong', stage: { guide: GO, gong: GONG(1, -22, { aimed: 'body' }), squad: SQUAD, coach: { line: 'gong', args: {} } }, plates: 3, arcs: 0, toll: true, bell: 'body', lines: true, rows: 1, events: [STROKE(1, -22), SAY(0, 'shitou', 'zhou')] },
  // ... and read in a fight, because its light has found the player (`urgent`): a tide is announced, a box was just taken, the lane is full.
  { name: 'coach-gong-lit', stage: { guide: GO, gong: GONG(-7, -6, { doing: 'look', seen: 0.4 }), squad: SQUAD, coach: { line: 'gong', args: {}, urgent: true } }, plates: 3, arcs: 0, toll: true, lines: true, tip: true,
    events: [['campaign:tide', { index: 1, side: 'ahead', seconds: 6 }], ['campaign:take', { id: 'a', kind: 'box' }], SAY(0, 'zhou', 'shitou'), SAY(1, 'hui', 'zhou')] },
);
for (const state of PLAY_STATES) if (!state.stage.squad) state.stage.squad = SQUAD;

// The Lamp-Snuffer (src/campaign/special/snuffer.js): the prompt at a fuse box with the companion's line that says
// where one is, and the first-time line, each with the box's mark on the radar's rim.
const LAMPS_OUT = { snuffer: { alive: false, box: { id: 'fuseRoad', x: -12.5, z: -35.5, zone: 'road', out: 2 } } };
const FUSE_USE = { ...SHUTTER, id: 'fuseRoad', kind: 'fuse', verb: 'campaign.use.fuse', time: 4 };
const LAMP_SAYS = (who, line) => ['campaign:squad:say', { who, about: null, key: `campaign.squad.line.${line}` }];
PLAY_STATES.push(
  { name: 'fuse-prompt', stage: { guide: GO, use: FUSE_USE, squad: SQUAD, specials: LAMPS_OUT }, plates: 3, lines: true, tip: true,
    events: [LAMP_SAYS('hui', 'lampRight'), LAMP_SAYS('hui', 'lampBehind')] },
  { name: 'coach-lamps', stage: { guide: GO, squad: SQUAD, specials: LAMPS_OUT, coach: { line: 'lamps', args: {} } }, plates: 3, lines: true, tip: true,
    events: [LAMP_SAYS('hui', 'lampRight')] },
);

// Two and three of the journey's own at once: at a fuse box while the alarm rings from behind, one companion on the
// ground and another in the Mole's hands; the Mole beside the player with the prompt on it while the crosshair is on
// the Gong-Beater's brass; and the player held while the alarm rings and a companion lies on the ground.
PLAY_STATES.push(
  { name: 'three-fuse', stage: { guide: GO, use: FUSE_USE, gong: GONG(2, 12, { doing: 'call' }), mole: MOLE('hold', 'zhou', -8, -6, { left: 5.2, all: 8 }), specials: LAMPS_OUT,
    squad: [MATE('zhou', -8, -5, HELD), MATE('hui', 8, 3, { ...ON_GROUND, bar: 3 }), MATE('shitou', 0.3, 2.9)], coach: { line: 'lamps', args: {} } }, plates: 3, arcs: 2, toll: true, bell: '', burrow: false, feet: '', lines: true, rows: 2,
    events: [STROKE(2, 12, true), LAMP_SAYS('hui', 'lampRight'), LAMP_SAYS('shitou', 'gongAlarm')] },
  { name: 'three-kick', stage: { guide: GO, use: MOLE_USE, gong: GONG(7, -9, { doing: 'look', seen: 0.4, aimed: 'body', rings: 2 }), mole: MOLE('hold', 'zhou', -0.6, -2, { left: 5.2, all: 8 }), specials: LAMPS_OUT,
    squad: [MATE('zhou', -0.6, -1, HELD), MATE('hui', 8, 3, { ...ON_GROUND, bar: 3 }), MATE('shitou', 0.3, 2.9)], coach: { line: 'gong', args: {} } }, plates: 3, arcs: 1, toll: true, bell: 'body', burrow: false, feet: '', lines: true, rows: 2, or: 3,
    events: [['campaign:tide', { index: 1, side: 'ahead', seconds: 6 }], ['campaign:use', { id: 'kick:mole', kind: 'kick', who: 'zhou', verb: 'kick' }], STROKE(7, -9), ['campaign:squad:say', { who: 'shitou', about: 'zhou', key: 'campaign.squad.line.moleMate' }]], names: { '#cg-verb': 'zhou' } },
  { name: 'three-held', stage: { guide: GO, gong: GONG(-2, 14, { doing: 'call' }), mole: MOLE('hold', 'you', 0, 1.15, { left: 5.2, all: 8 }), specials: LAMPS_OUT,
    squad: [MATE('zhou', -9, -6, ON_GROUND), MATE('hui', 1.6, 1.8), MATE('shitou', 0.3, 2.9)], coach: { line: 'mole', args: {} } }, plates: 3, arcs: 1, toll: true, burrow: true, feet: 'hold', lines: true, rows: 2,
    events: [STROKE(-2, 14, true), SAY(0, 'zhou', 'shitou'), LAMP_SAYS('shitou', 'moleYou')] },
);

// The Lamp-Snuffer in the yard while the driver is at the wheel (src/campaign/bus.js, special/snuffer.js): two lamps
// out in the third try, the driver's words and the line that says where the box is in the lane, the first-time line
// at the foot and the box's mark on the radar; the hand at that box, one of the squad on the ground before it and
// another on the way to them; and the open door with the lamps still out.
const YARD_OUT = { snuffer: { alive: true, box: { id: 'fuseYard', x: -12.5, z: -35.5, zone: 'yard', out: 2 } } };
PLAY_STATES.push(
  { name: 'bus-dark', stage: { guide: BUS('engine', { step: 3, steps: 5, seconds: 14 }), squad: [IN_BUS, SQUAD[1], SQUAD[2]], specials: YARD_OUT, coach: { line: 'lamps', args: {} } }, plates: 3, arcs: 0, lines: true, tip: true,
    events: [LAMP_SAYS('zhou', 'busTry.zhou.2'), LAMP_SAYS('hui', 'lampRight')] },
  { name: 'bus-fuse', stage: { guide: BUS('engine', { step: 4, steps: 5, seconds: 20 }), use: { ...FUSE_USE, id: 'fuseYard' }, squad: [IN_BUS, MATE('hui', -9, 2, { ...ON_GROUND, bar: 3 }), MATE('shitou', 0.3, 2.9)], specials: YARD_OUT, coach: { line: 'bus', args: { n: 88 } } }, plates: 3, arcs: 1, lines: true, tip: true,
    events: [LAMP_SAYS('zhou', 'busTry.zhou.8'), LAMP_SAYS('shitou', 'lampBehind')] },
  { name: 'bus-open-dark', stage: { guide: BUS('board', {}), use: { ...BUS_USE, verb: 'campaign.use.without', who: 'hui' }, squad: [IN_BUS, MATE('hui', -9, 2, { ...ON_GROUND, bar: 3 }), SQUAD[2]], specials: YARD_OUT, coach: { line: 'board', args: {} } }, plates: 3, arcs: 1, lines: true, tip: true,
    events: [LAMP_SAYS('zhou', 'busDoor.zhou.2'), ['campaign:squad:say', { who: 'zhou', about: 'hui', key: 'campaign.squad.line.busWait.2' }]] },
);

// Before the sheet (chapter 2, src/campaign/film.js): the strip of film under the objective in every state it has,
// each of the film's goals at its longest, what is carried for it on the player's row and on a companion's plate, the
// refusals of its things, the word across the screen, and the first-time lines and voices beside them. The stand-in's
// clock is the one the HUD reads; what is up in a state is the most a run can put up with it.
const FILM = (state, film, more = {}) => ({ state, film, kind: 'road', number: 5, left: 0, of: 0, since: 1, carries: null, ...more });
const FILM_PLACE = { id: 'station', zh: '农机站', en: 'Farm machine station' };
const FILM_GO = { ...GO, args: { n: 188 }, place: FILM_PLACE };
const SHEET = (id, n = 118, bearing = 0.6) => ({ id: `c2.${id}`, key: `campaign.goal.c2.${id}`, args: { n }, place: FILM_PLACE, metres: 0, bearing, way: 0.6, target: null });
const FILM_USE = (verb, more = {}) => ({ id: 'show', kind: 'event', verb: `campaign.use.c2.${verb}`, who: null, time: 3, still: false, blocked: null, refused: null, by: 'key', progress: 0.5, speed: 0, ...more });
const CARRIES = (what, who) => ({ carries: { what, who } });
const FILM_SAY = (phase, more = {}) => ['campaign:film', { phase, kind: 'road', ...more }];
const FILM_LINE = (line) => ({ line, args: {} });
const TAIL = (left, film, more = {}) => FILM('tail', film, { left, of: 60, ...more });
const LAST = (left, film, more = {}) => FILM('last', film, { left, of: 70, ...more });
PLAY_STATES.push(
  { name: 'film-start', stage: { guide: SHEET('start'), film: FILM('road', 'play'), squad: SQUAD, coach: FILM_LINE('backs') }, plates: 3, tip: true, lines: true, events: [LAMP_SAYS('zhou', 'c2.openLeft'), LAMP_SAYS('hui', 'c2.backs')] },
  { name: 'film-gift', stage: { guide: SHEET('start'), film: FILM('road', 'play'), squad: SQUAD }, plates: 3, gift: { guns: ['rifle', 'sniper', 'launcher'], grenades: 4, boxes: 2 } },
  { name: 'film-power-itself', stage: { guide: SHEET('can'), film: FILM('road', 'dark'), squad: SQUAD }, plates: 3, say: [['campaign.toast.c2.powerItself', {}, FILM_PLACE]] },
  { name: 'film-kept', stage: { guide: SHEET('start'), film: FILM('road', 'play'), squad: SQUAD }, plates: 3, say: [['campaign.toast.otherKept', {}, FILM_PLACE, 'c1']] },
  { name: 'film-plays', stage: { guide: FILM_GO, film: FILM('road', 'play'), squad: SQUAD, coach: FILM_LINE('film') }, plates: 3, lines: true, events: [FILM_SAY('light'), LAMP_SAYS('shitou', 'c2.firstLight')] },
  { name: 'film-tell', stage: { guide: FILM_GO, film: FILM('road', 'tell', { since: 1.6 }), squad: SQUAD, coach: FILM_LINE('tell') }, plates: 3, lines: true, or: 3, tip: true, events: [['campaign:tide', { index: 1, side: 'ahead', seconds: 3 }], LAMP_SAYS('zhou', 'c2.tell')] },
  { name: 'film-dark', stage: { guide: FILM_GO, film: FILM('road', 'dark'), squad: [MATE('zhou', -9, 2, ON_GROUND), SQUAD[1], SQUAD[2]] }, plates: 3, arcs: 1, lines: true, tip: true, events: [FILM_SAY('dark'), LAMP_SAYS('hui', 'c2.firstDark')] },
  { name: 'film-can', stage: { guide: SHEET('can'), film: FILM('road', 'dark'), use: { ...SHUTTER, id: 'shutterS', blocked: 'campaign.use.c2.noPower', refused: 'c2.noPower', progress: 0 }, squad: SQUAD, coach: FILM_LINE('gen') }, plates: 3, lines: true, events: [LAMP_SAYS('zhou', 'c2.power')] },
  { name: 'film-no-can', stage: { guide: SHEET('can', 18), film: FILM('road', 'dark'), use: FILM_USE('gen', { id: 'gen', blocked: 'campaign.use.c2.noCan', refused: 'c2.noCan', progress: 0 }), squad: SQUAD }, plates: 3, tip: true },
  { name: 'film-gen', stage: { guide: SHEET('gen', 29), film: FILM('road', 'dark', CARRIES('can', 'you')), survivor: { ...WELL, boxes: 1 }, squad: SQUAD, coach: FILM_LINE('gen') }, plates: 3, carried: 'you', events: [FILM_SAY('can', { by: 'you' })] },
  { name: 'film-gen-use', stage: { guide: SHEET('gen', 1), film: FILM('road', 'dark', CARRIES('can', 'shitou')), use: FILM_USE('gen', { id: 'gen' }), squad: SQUAD }, plates: 3, carried: 'shitou' },
  { name: 'film-power', stage: { guide: FILM_GO, film: FILM('road', 'play'), squad: SQUAD }, plates: 3, lines: true, events: [FILM_SAY('power', { by: 'you' }), LAMP_SAYS('zhou', 'c2.powerBack')] },
  { name: 'film-village', stage: { guide: { ...GO, id: 'end', key: 'campaign.goal.end.c2', args: { n: 438 }, place: FILM_PLACE }, film: FILM('road', 'play'), squad: SQUAD }, plates: 3, tip: true, lines: true, events: [LAMP_SAYS('shitou', 'c2.parcel'), LAMP_SAYS('zhou', 'c2.wolves2'), LAMP_SAYS('zhou', 'c2.lamp2')] },
  { name: 'film-tin', stage: { guide: SHEET('tin', 24), film: TAIL(44, 'play'), squad: SQUAD }, plates: 3, lines: true, tip: true, events: [LAMP_SAYS('zhou', 'c2.line')] },
  { name: 'film-no-tin', stage: { guide: SHEET('tin', 24), film: TAIL(30, 'play', CARRIES('reel', 'zhou')), use: FILM_USE('reel', { blocked: 'campaign.use.c2.noTin', refused: 'c2.noTin', progress: 0 }), squad: SQUAD }, plates: 3, carried: 'zhou' },
  { name: 'film-table', stage: { guide: SHEET('table', 24), film: TAIL(21, 'play', CARRIES('reel', 'you')), survivor: { ...WELL, health: 100, boxes: 1 }, squad: SQUAD, coach: FILM_LINE('reel') }, plates: 3, carried: 'you', tip: true, events: [FILM_SAY('tin', { by: 'you' })] },
  { name: 'film-table-use', stage: { guide: SHEET('table', 1), film: TAIL(1.4, 'tell', CARRIES('reel', 'you')), use: FILM_USE('reel'), squad: SQUAD }, plates: 3, carried: 'you' },
  { name: 'film-change', stage: { guide: SHEET('change', 0, null), film: FILM('change', 'dark', CARRIES('reel', 'you')), use: FILM_USE('reel'), squad: [SQUAD[0], MATE('hui', -9, 2, ON_GROUND), SQUAD[2]] }, plates: 3, arcs: 1, carried: 'you', lines: true, events: [LAMP_SAYS('zhou', 'c2.hand')] },
  { name: 'film-leader', stage: { guide: SHEET('leader', 0, null), film: FILM('leader', 'white', { number: 3 }), squad: SQUAD }, plates: 3, lines: true, tip: true, events: [LAMP_SAYS('zhou', 'c2.handMate')] },
  { name: 'film-door', stage: { guide: SHEET('door', 21), film: LAST(58, 'play'), squad: SQUAD }, plates: 3, lines: true, tip: true, events: [LAMP_SAYS('zhou', 'c2.keeper')] },
  { name: 'film-snap', stage: { guide: SHEET('door', 21), film: LAST(31, 'tell'), squad: SQUAD }, plates: 3, lines: true, tip: true, events: [LAMP_SAYS('shitou', 'c2.snap')] },
  { name: 'film-break', stage: { guide: SHEET('break', 0, null), film: LAST(31, 'dark'), squad: [SQUAD[0], SQUAD[1], MATE('shitou', 8, 3, ON_GROUND)] }, plates: 3, arcs: 1, lines: true, tip: true, events: [LAMP_SAYS('zhou', 'c2.splice'), LAMP_SAYS('hui', 'c2.snap')] },
  { name: 'film-over', stage: { guide: SHEET('over', 6), film: FILM('over', 'dark'), squad: SQUAD }, plates: 3, lines: true, tip: true, word: true, rows: 1, events: [FILM_SAY('turn'), LAMP_SAYS('shitou', 'c2.over')] },
  { name: 'film-in', stage: { guide: SHEET('in', 4), film: FILM('over', 'dark'), squad: SQUAD }, plates: 3, lines: true, events: [LAMP_SAYS('inside', 'c2.doorUp')] },
  { name: 'film-down', stage: { guide: SHEET('door', 21), film: LAST(12, 'dark'), survivor: { ...DOWN, boxes: 0 }, squad: SQUAD }, plates: 3, events: [['campaign:squad:coming', { who: 'hui', whom: 'you', metres: 6 }]] },
  { name: 'film-alone', stage: { guide: SHEET('table', 24), film: TAIL(21, 'play', CARRIES('reel', 'you')), squad: [], coach: FILM_LINE('reel') }, plates: 0, carried: 'you', tip: true },
);

/** Runs in the page, once: a campaign run is begun and then held where it is. */
const PLAY_OPEN = () => {
  const G = window.__game;
  G.debug.noSpawn = true;
  G.debug.god = true;
  // The run's own coach has said everything already (src/campaign/coach.js, the save's list): the lines that
  // are measured are the stand-in snapshot's, each in its state, and the first-run hint stands where no line is.
  window.localStorage.setItem('zombie-night:campaign', JSON.stringify({ v: 1, chapters: {}, checkpoint: null, taught: ['take', 'box', 'cap', 'sleeper', 'saved', 'gate', 'speaker', 'lift', 'down', 'rejoin', 'mole', 'gong', 'lamps', 'bus', 'board'] }));
  G.start({ game: 'campaign' });
  // The states stand the player at the start and before the gate. What the run itself says on the way there
  // (the checkpoint between the two) is said now, before the first state, and not in the middle of one.
  const gate = G.campaign.chapter.level.events.find((e) => e.kind === 'gate');
  G.ctx.player.pos.set(gate.speaker.at[0] - 7, 0, gate.speaker.at[1] + 15);
  // A gun with a scope, so that the touch layer shows its scope button too. Its new-weapon plate is said now
  // and taken down by the first state's reset; the state that measures the plate says its own.
  if (G.ctx.isTouch) G.ctx.weapons.unlock('sniper');
};
const PLAY_HOLD = () => { window.__game.debug.timeScale = 0; };

/** Runs in the page: put a state up. */
const PLAY_SHOW = ({ state, touch, lines }) => {
  const G = window.__game; const ctx = G.ctx; const player = ctx.player; const level = G.campaign.chapter.level;
  G.debug.hudStage = null;
  ctx.hud.reset();
  // Where the player stands and looks: at the start, or in front of the gate with its loudspeaker in view.
  const gate = level.events.find((e) => e.kind === 'gate');
  if (state.at === 'gate' || state.at === 'pole') {
    // Before the gate with the loudspeaker in view; or 3 m from its pole, where it hangs over the view.
    const at = gate.speaker.at;
    if (state.at === 'pole') player.pos.set(at[0], 0, at[1] + 3);
    else player.pos.set(at[0] - 7, 0, at[1] + 15);
    player.yaw = Math.atan2(-(at[0] - player.pos.x), -(at[1] - player.pos.z)) + (state.yaw || 0);
  } else {
    player.pos.set(level.start.x, 0, level.start.z);
    player.yaw = state.yaw || 0;
  }
  player.pitch = 0;
  // The view on the loudspeaker itself (E-7): from beside the control box, from before the gate or from the far
  // end of the yard, the bracket's middle `off` CSS pixels to the right of and under the crosshair.
  if (state.sight) {
    const at = gate.speaker.at;
    const from = { box: [gate.x, gate.z + 1.1], gate: [at[0] - 7, at[1] + 15], far: [0, at[1] + 26] }[state.sight.from];
    const off = state.sight.off || [0, 0];
    player.pos.set(from[0], 0, from[1]);
    const dx = at[0] - from[0]; const dy = gate.speaker.height - ctx.config.player.eyeHeight; const dz = at[1] - from[1];
    const perRadian = ctx.camera.projectionMatrix.elements[5] * window.innerHeight / 2;
    player.yaw = Math.atan2(-dx, -dz) + off[0] / perRadian;
    player.pitch = Math.atan2(dy, Math.hypot(dx, dz)) + off[1] / perRadian;
  }
  // On a touch page the two held buttons are up whatever the stand-in snapshot carries (the gun with the scope
  // is in hand since PLAY_OPEN): the layout is measured with every button the layer can show. PLAY_EVENTS asks
  // again, because the run's own touch part answers the run and not the stand-in.
  if (touch) ctx.input.holdButtons({ use: true, heal: true });
  // The gun in hand: empty, so that the tip under the crosshair is up, or full.
  const cur = ctx.weapons.current;
  if (cur && cur.def) cur.mag = state.tip ? 0 : cur.def.magSize;
  const full = { use: { id: null, progress: 0 }, gate: { id: 'gate', hold: false, speaker: { alive: true } }, ...state.stage };
  // The goal's own thing, as the guide names it (src/campaign/guide.js `target`): the first shelter's chain,
  // the gate's control box, or the found gun on its table in the first room, with the view turned so that it
  // stands a little off the middle.
  if (state.mark) {
    const H = G.ctx.config.campaign.hud;
    const chain = level.doors.shutterA.chain;
    const far = (t) => Math.hypot(t.x - level.start.x, t.z - level.start.z);
    const gun = state.mark === 'gear' ? G.campaign.snapshot().items.lying.filter((t) => t.kind === 'gun').sort((a, b) => far(a) - far(b))[0] : null;
    let mark = { x: chain.x, y: H.markChain, z: chain.z };
    if (state.mark === 'box') mark = { x: gate.x, y: H.markBox, z: gate.z };
    if (gun) mark = { x: gun.x, y: gun.y + H.markThing, z: gun.z };
    full.guide = { ...full.guide, target: { x: mark.x, z: mark.z, id: gun ? gun.id : state.mark === 'box' ? gate.id : 'shutterA', mark } };
    if (state.mark === 'box') player.pos.set(gate.x - 2, 0, gate.z + 9);
    player.yaw = Math.atan2(-(mark.x - player.pos.x), -(mark.z - player.pos.z)) + 0.12;
  }
  if (!full.survivor) full.survivor = { health: 100, regenCap: 60, down: false, dead: false, bar: 0, barMax: 20, boxes: 1, carry: 1, healing: false, heal: 0, reach: null };
  // On a touch page the gate part says the loudspeaker's bracket is its target while the hold runs and the
  // loudspeaker plays (its snapshot's speaker.wide, E-7): the stand-in says what the part would.
  if (touch && full.gate.hold === true && full.gate.speaker && full.gate.speaker.alive === true) full.gate = { ...full.gate, speaker: { ...full.gate.speaker, wide: true } };
  // The survivors, as the run's snapshot lists them: the player first, then the companions where the state has them.
  const you = { id: 'you', x: player.pos.x, z: player.pos.z, yaw: player.yaw, health: full.survivor.health, down: full.survivor.down === true, dead: false, downs: 0, bar: 0, boxes: 0, slot: 0, doing: 'you' };
  full.squad = [you, ...(state.stage.squad || []).map((m) => ({ ...m, x: player.pos.x + m.dx, z: player.pos.z + m.dz }))];
  if (full.mole) {
    const m = full.mole; const x = player.pos.x + m.dx; const z = player.pos.z + m.dz;
    full.specials = { ...full.specials, mole: { ...m, x, z, fromX: m.phase === 'crack' ? x - 3 : x, fromZ: z, atX: player.pos.x, atZ: player.pos.z } };
  }
  if (full.gong) full.specials = { ...full.specials, gong: { ...full.gong, x: player.pos.x + full.gong.dx, z: player.pos.z + full.gong.dz } };
  G.debug.hudStage = full;
  // The first-run hint at the foot of the screen, which reset() has taken down: up in the states that say so.
  document.getElementById('hud-coach').classList.toggle('is-on', !!state.coach);
  window.__fitEvents = (state.events || []).map(([name, payload]) => (name === 'campaign:squad:say' && !payload.key ? [name, { who: payload.who, about: payload.about, key: lines[payload.line] }] : [name, payload]));
  for (const [name, payload] of window.__fitEvents) if (name === 'campaign:special:gong') { payload.x = player.pos.x + payload.dx; payload.z = player.pos.z + payload.dz; }
  window.__fitSay = state.say || [];
  window.__fitGift = state.gift || null;
  window.__fitTouch = touch;
};
/** ... a frame later, when the HUD has drawn the state: what happens in it. Every toast is stopped in the middle of its stay. */
const PLAY_EVENTS = () => {
  const ctx = window.__game.ctx;
  for (const [name, payload] of window.__fitEvents) ctx.events.emit(name, payload);
  // A line of the string table put up as a toast, with a place's name in the page's language.
  for (const [key, params, place, chapter] of window.__fitSay) {
    const i18n = window.__game.i18n;
    ctx.events.emit('ui:notify', { text: i18n.t(key, { ...params, name: i18n.getLanguage() === 'zh' ? place.zh : place.en, ...(chapter ? { chapter: i18n.t(`campaign.chapter.${chapter}`) } : null) }), tone: 'info' });
  }
  // What chapter 1 has given on, at its longest: the toast of the start, as the HUD words it.
  if (window.__fitGift) {
    const { t } = window.__game.i18n; const gift = window.__fitGift;
    const what = [...gift.guns.map((id) => t(`common.weapon.${id}`)), t('campaign.toast.c2.grenades', { n: gift.grenades }), t('campaign.toast.c2.boxes', { n: gift.boxes })].join(window.__game.i18n.getLanguage() === 'en' ? ', ' : '、');
    ctx.events.emit('ui:notify', { text: t('campaign.toast.c2.carry', { what }), tone: 'good' });
  }
  if (window.__fitTouch) ctx.input.holdButtons({ use: true, heal: true });
  for (const a of document.getAnimations()) {
    const el = a.effect && a.effect.target;
    if (el && el.closest && el.closest('#hud-toasts, #hud-unlock, #hud-banner') && a.playState === 'running') { a.currentTime = 700; a.pause(); }
    if (el && el.id === 'cg-toll' && a.playState === 'running') { a.currentTime = 300; a.pause(); }       // a stroke's arc, while it stands
  }
};

/**
 * ... and before the state is measured: a row of the notice lane that makes room for another moves there in
 * 0.2 s (the lane's own transition). On a loaded machine (two of these tools side by side) a frame can come
 * late and the row be measured some tenths of a pixel short of its place, on another row's edge: what is
 * still moving in the lane is put where it is going. And a toast that the HUD raised after the state's events
 * (the tide's warning comes up with the next frame) was not there to be stopped with the others: it slides
 * into its place in the first fifth of a second of its stay, and a frame that comes late finds it a pixel
 * short of it, on the row above. It is stopped in the middle of its stay like the others. Returns how many
 * rows were put in their place either way.
 */
const PLAY_SETTLE = () => {
  let moved = 0;
  for (const a of document.getAnimations()) {
    const el = a.effect && a.effect.target;
    if (!el || !el.closest || a.playState !== 'running') continue;
    if (a.transitionProperty) { if (el.closest('#hud-toasts')) { a.finish(); moved += 1; } continue; }
    if (el.closest('#hud-toasts, #hud-unlock') && typeof a.currentTime === 'number' && a.currentTime < 700) { a.currentTime = 700; a.pause(); moved += 1; }
  }
  return moved;
};

/**
 * Runs in the page: the stand-in snapshot is taken down and the run's own gate started, the player beside its
 * control box. The page's auto-fire is off from here on: it would shoot the loudspeaker out while it is measured.
 */
const BRACKET_OPEN = () => {
  const G = window.__game; const ctx = G.ctx;
  G.debug.hudStage = null;
  ctx.hud.reset();
  ctx.settings.autoFire = false;
  const gate = G.campaign.chapter.level.events.find((e) => e.kind === 'gate');
  ctx.player.pos.set(gate.x, 0, gate.z + 1.1);
  return G.campaign.part('gate').start();
};
/** ... the player stood at a place of the yard, the bracket's middle `off` CSS pixels to the right of and under the crosshair. */
const BRACKET_POSE = ({ from, off }) => {
  const G = window.__game; const ctx = G.ctx; const player = ctx.player;
  const gate = G.campaign.chapter.level.events.find((e) => e.kind === 'gate');
  const at = gate.speaker.at;
  const place = { box: [gate.x, gate.z + 1.1], gate: [at[0] - 7, at[1] + 15], far: [0, at[1] + 26] }[from];
  player.pos.set(place[0], 0, place[1]);
  const dx = at[0] - place[0]; const dy = gate.speaker.height - ctx.config.player.eyeHeight; const dz = at[1] - place[1];
  const perRadian = ctx.camera.projectionMatrix.elements[5] * window.innerHeight / 2;
  player.yaw = Math.atan2(-dx, -dz) + off[0] / perRadian;
  player.pitch = Math.atan2(dy, Math.hypot(dx, dz)) + off[1] / perRadian;
};
/** ... and what is wrong with the bracket there, a line each: nothing when it is the target's own square. */
const BRACKET_READ = () => {
  const G = window.__game; const ctx = G.ctx; const camera = ctx.camera;
  const part = G.campaign.part('gate');
  const wrong = [];
  const own = { x: 0, y: 0, size: 0, depth: 0 };
  if (!part.wide || !part.square(own)) return ['the gate part does not say the bracket is the target'];
  const el = document.getElementById('cg-mark');
  if (getComputedStyle(el).display === 'none') return ['the bracket is not up'];
  const box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (const c of el.children) { const b = c.getBoundingClientRect(); box.x0 = Math.min(box.x0, b.left); box.y0 = Math.min(box.y0, b.top); box.x1 = Math.max(box.x1, b.right); box.y1 = Math.max(box.y1, b.bottom); }
  const half = own.size / 2;
  const drawn = [box.x0, box.y0, box.x1, box.y1].map((n) => +n.toFixed(2));
  const target = [own.x - half, own.y - half, own.x + half, own.y + half];
  if (own.size < 44) wrong.push(`the target's square is ${own.size} px`);
  if (drawn.some((n, i) => Math.abs(n - target[i]) > 0.01)) wrong.push(`drawn ${drawn.join(' ')}, the target's square ${target.join(' ')}`);
  // A ray from the eye through a point of the screen, as a gun asks the chapter's drum set: half a pixel inside
  // each edge the loudspeaker; half a pixel outside nothing, but where the horns' own box reaches past the
  // bracket (a slab test against the target's box says where that is).
  const V = camera.position.constructor;
  const hw = window.innerWidth / 2; const hh = window.innerHeight / 2;
  const ray = (x, y) => new V(x / hw - 1, 1 - y / hh, 0.5).unproject(camera).sub(camera.position).normalize();
  const found = (dir) => { const hit = ctx.barrels.raycast(camera.position, dir, 200); return !!hit && hit.barrel === part.speaker; };
  const meetsBox = (dir) => {
    const o = camera.position; const b = part.speaker.box;
    let near = 0; let far = Infinity;
    for (const [axis, low, high] of [['x', b.minX, b.maxX], ['y', b.minY, b.maxY], ['z', b.minZ, b.maxZ]]) {
      if (Math.abs(dir[axis]) < 1e-12) { if (o[axis] < low || o[axis] > high) return false; continue; }
      const t0 = (low - o[axis]) / dir[axis]; const t1 = (high - o[axis]) / dir[axis];
      near = Math.max(near, Math.min(t0, t1)); far = Math.min(far, Math.max(t0, t1));
    }
    return near <= far;
  };
  for (const [sx, sy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    if (!found(ray(own.x + sx * (half - 0.5), own.y + sy * (half - 0.5)))) wrong.push(`a shot half a pixel inside its edge (${sx}, ${sy}) finds nothing`);
    const beside = ray(own.x + sx * (half + 0.5), own.y + sy * (half + 0.5));
    if (found(beside) !== meetsBox(beside)) wrong.push(`a shot half a pixel outside its edge (${sx}, ${sy}) ${meetsBox(beside) ? 'misses the horns\' own box' : 'finds the loudspeaker where neither the bracket nor its box is'}`);
  }
  return wrong;
};

SCREENS.play = {
  open: PLAY_OPEN,
  bracket: {
    open: BRACKET_OPEN, pose: BRACKET_POSE, read: BRACKET_READ,
    poses: [
      { from: 'box', off: [0, 0] }, { from: 'box', off: [29, 0] }, { from: 'box', off: [0, -29] },
      { from: 'gate', off: [0, 0] }, { from: 'gate', off: [-19, 0] }, { from: 'gate', off: [0, 19] },
      { from: 'far', off: [0, 0] }, { from: 'far', off: [19, 0] }, { from: 'far', off: [0, -19] },
    ],
  },
  states: PLAY_STATES,
  scope: '#hud-root',
  parts: ['#hud-radar', '#hud-vitals', '#hud-slots', '#hud-ammo', '.powerups .chip', '#cg-goal .wave-plate', '#cg-film', '#hud-banner-text', '#cg-mates .cg-mate', '#cg-act > *', '.toast-body', '#hud-tip', '#hud-coach', '#hud-unlock', '#cg-bell',
    '#touch-root .tc-btn', '#touch-root .tc-stick', '#touch-root .tc-pause'],
  inside: ['#cg-goal .wave-plate', '#cg-film', '#hud-banner-text', '.cg-carry', '#cg-mates .cg-mate', '#cg-act > *', '.toast-body', '#hud-vitals', '#hud-tip'],
  marks: ['#cg-tide', '#cg-mark', '#cg-pin', '#cg-edge', '.cg-arc', '.cg-feet'],
  reach: TROUBLE_REACH,
  told: [],
  controls: ['#touch-root .tc-btn', '#touch-root .tc-stick', '#touch-root .tc-pause'],
  lines: { '.toast.is-notice .toast-text': 2, '.toast:not(.is-notice) .toast-text': 2, '.cg-goal-text': 2, '.cg-how': 2, '.cg-verb': 2, '.cg-down-way': 2, '.cg-down-give span': 2, '#cg-down-mate-text': 2 },
};

/** Runs in the page: the rectangles of the parts, the crossings and the cut texts. */
const MEASURE = ({ parts, inside, scope = '#menu', marks = [], told = [], controls = [], lines = {}, touch = false, zones = false, reach = 1 }) => {
  const W = window.innerWidth; const H = window.innerHeight; const EPS = 0.5;
  const shown = (el) => { const s = getComputedStyle(el); const r = el.getBoundingClientRect(); return !el.hidden && s.display !== 'none' && s.visibility !== 'hidden' && r.width > 0 && r.height > 0 && el.offsetParent !== null; };
  const name = (el) => (el.id ? `#${el.id}` : `${el.tagName.toLowerCase()}.${String(el.className).split(' ')[0]}`);
  const list = [];
  const seen = new Set();
  // A part that is there and cannot be seen (a toast that has faded, a plate at opacity 0) is no part.
  const faint = (el) => { for (let e = el; e && e !== document.body; e = e.parentElement) if (parseFloat(getComputedStyle(e).opacity) < 0.05) return true; return false; };
  const is = (el, sels) => sels.some((sel) => el.matches(sel));
  // What of a box can be seen: an ancestor that hides what leaves it (a row of the toast stack, which its
  // layout clips to nothing while the rows above it fill the room) cuts the box down, perhaps to nothing.
  const seenBox = (el, r) => {
    const box = { x0: r.left, y0: r.top, x1: r.right, y1: r.bottom };
    for (let e = el.parentElement; e && e !== document.body; e = e.parentElement) {
      const st = getComputedStyle(e);
      if (st.overflowX === 'visible' && st.overflowY === 'visible') continue;
      const b = e.getBoundingClientRect();
      if (st.overflowX !== 'visible') { box.x0 = Math.max(box.x0, b.left); box.x1 = Math.min(box.x1, b.right); }
      if (st.overflowY !== 'visible') { box.y0 = Math.max(box.y0, b.top); box.y1 = Math.min(box.y1, b.bottom); }
    }
    return box.x1 - box.x0 > EPS && box.y1 - box.y0 > EPS ? box : null;
  };
  for (const sel of parts) for (const el of document.querySelectorAll(sel)) {
    if (seen.has(el) || !shown(el) || faint(el)) continue;
    const box = seenBox(el, el.getBoundingClientRect());
    if (!box) continue;
    seen.add(el);
    list.push({ name: name(el), ...box, told: is(el, told), control: is(el, controls) });
  }
  const crossings = [];
  const notes = [];
  const over = (a, b) => { const w = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0); const h = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0); return w > EPS && h > EPS ? `${w.toFixed(1)} by ${h.toFixed(1)} px` : ''; };
  for (let i = 0; i < list.length; i++) {
    for (let k = i + 1; k < list.length; k++) {
      const a = list[i]; const b = list[k];
      // Two controls of the touch layer are that layer's own affair: round buttons, whose boxes meet at a corner.
      if (a.control && b.control) continue;
      const by = over(a, b);
      if (by) crossings.push(`${a.name} x ${b.name}: ${by}`);
    }
  }
  // The thumbs' two rectangles on a touch page. The controls themselves live there; every other part keeps
  // out. On an upright page the buttons' begins at half the height, where the buttons begin there.
  const upright = H > W;
  const areas = zones && touch ? [
    { name: 'the stick\'s area', x0: 0, y0: H * 0.5, x1: W * 0.3, y1: H },
    { name: 'the buttons\' area', x0: W * 0.72, y0: H * (upright ? 0.5 : 0.35), x1: W, y1: H },
  ] : [];
  for (const area of areas) {
    for (const p of list) {
      if (p.control) continue;
      const by = over(p, area);
      if (by) (p.told ? notes : crossings).push(`${p.name} in ${area.name}: ${by}`);
    }
  }
  // What the HUD keeps its marks out of (src/hud.js underThumb, the same numbers): the stick's rectangle, the
  // buttons' (on a wide page from 31 % of the height, where the scope button begins), and on an upright page
  // the foot of the screen, where the stick and the lower buttons stand side by side. A mark is measured by its
  // (On the smallest phone on its side the buttons take more than those shares: no less than so many pixels.)
  // Its ink: a round one (the tide's arc, which turns) as the circle it turns in, any other as the box of its pieces.
  const keepOut = zones && touch ? [
    { name: 'the stick\'s area', x0: 0, y0: H * 0.5, x1: W * 0.3, y1: H },
    { name: 'the buttons\' area', x0: upright ? W * 0.72 : Math.min(W * 0.72, W - 187), y0: upright ? H * 0.5 : Math.min(H * 0.31, H - 252), x1: W, y1: H },
    ...(upright ? [{ name: 'the foot of the screen', x0: 0, y0: H * 0.73, x1: W, y1: H }] : []),
  ] : [];
  // ... and the stick and the buttons themselves, as they stand: a mark's ink may meet none of them.
  const thumbed = [];
  if (zones && touch) for (const el of document.querySelectorAll('#touch-root .tc-btn, #touch-root .tc-stick')) {
    if (!shown(el)) continue;
    const b = el.getBoundingClientRect();
    if (b.width > 0 && b.height > 0) thumbed.push({ name: `.${String(el.className).trim().split(/\s+/).filter((c) => c !== 'tc-btn' && c !== 'tc-hold').join('.')}`, x0: b.left, y0: b.top, x1: b.right, y1: b.bottom, pause: el.classList.contains('tc-pause') });
  }
  // Every one of them but the pause button (in its corner over the play, where no thumb rests) stands inside
  // the rectangles: the HUD draws no mark there, so none is drawn under a button or the stick wherever the
  // marked thing stands.
  const kept = (x, y) => keepOut.some((a) => x >= a.x0 - EPS && x <= a.x1 + EPS && y >= a.y0 - EPS && y <= a.y1 + EPS);
  for (const c of thumbed) {
    if (c.pause) continue;
    let out = 0;
    for (let i = 0; i <= 8; i++) for (let k = 0; k <= 8; k++) if (!kept(c.x0 + (c.x1 - c.x0) * i / 8, c.y0 + (c.y1 - c.y0) * k / 8)) out += 1;
    if (out) crossings.push(`${c.name} stands outside what the HUD keeps its marks out of (${c.x0.toFixed(1)}..${c.x1.toFixed(1)} by ${c.y0.toFixed(1)}..${c.y1.toFixed(1)} px): a mark could be drawn under it`);
  }
  for (const area of [...keepOut, ...thumbed]) {
    for (const sel of marks) for (const el of document.querySelectorAll(sel)) {
      if (!shown(el) && !el.children.length) continue;
      if (getComputedStyle(el).display === 'none' || faint(el)) continue;
      if (el.id === 'cg-tide' || el.classList.contains('cg-arc')) {
        // (a companion's trouble arc turns in the tide's square, its ink within `reach` of the radius)
        const r = el.offsetWidth / 2 * (el.id === 'cg-tide' ? 1 : reach); const b = el.getBoundingClientRect(); const cx = (b.left + b.right) / 2; const cy = (b.top + b.bottom) / 2;
        const nx = Math.max(area.x0, Math.min(cx, area.x1)); const ny = Math.max(area.y0, Math.min(cy, area.y1));
        const d = Math.hypot(cx - nx, cy - ny);
        if (d < r - EPS) crossings.push(`${name(el)} in ${area.name}: its circle reaches ${(r - d).toFixed(1)} px into it`);
      } else {
        const box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
        for (const c of el.children) { const b = c.getBoundingClientRect(); box.x0 = Math.min(box.x0, b.left); box.y0 = Math.min(box.y0, b.top); box.x1 = Math.max(box.x1, b.right); box.y1 = Math.max(box.y1, b.bottom); }
        const by = over(box, area);
        if (by) crossings.push(`${name(el)} in ${area.name}: ${by}`);
      }
    }
  }
  // The tide's arc turns on its ring, and the corner parts are read all the time (the gun strip, the ammo
  // counter, the radar, health): its band, whose ink ends at 97 % of the ring's radius, may reach none of them
  // whichever way the tide comes from.
  for (const el of marks.includes('#cg-tide') ? document.querySelectorAll('#cg-tide') : []) {
    if (getComputedStyle(el).display === 'none' || faint(el)) continue;
    const r = el.offsetWidth / 2 * 0.97; const b = el.getBoundingClientRect(); const cx = (b.left + b.right) / 2; const cy = (b.top + b.bottom) / 2;
    for (const p of list) {
      if (!['#hud-slots', '#hud-ammo', '#hud-radar', '#hud-vitals'].includes(p.name)) continue;
      const d = Math.hypot(cx - Math.max(p.x0, Math.min(cx, p.x1)), cy - Math.max(p.y0, Math.min(cy, p.y1)));
      if (d < r - EPS) crossings.push(`${name(el)} x ${p.name}: its band reaches ${(r - d).toFixed(1)} px into it`);
    }
  }
  // A companion's trouble arc turns likewise: its ink may reach none of those, nor a companion's plate, nor the
  // objective, whichever way the companion lies.
  for (const el of marks.includes('.cg-arc') ? document.querySelectorAll('.cg-arc') : []) {
    if (getComputedStyle(el).display === 'none' || faint(el)) continue;
    const r = el.offsetWidth / 2 * reach; const b = el.getBoundingClientRect(); const cx = (b.left + b.right) / 2; const cy = (b.top + b.bottom) / 2;
    for (const p of list) {
      if (!['#hud-slots', '#hud-ammo', '#hud-radar', '#hud-vitals', 'div.wave-plate'].includes(p.name) && !p.name.startsWith('#cg-mate-')) continue;
      const d = Math.hypot(cx - Math.max(p.x0, Math.min(cx, p.x1)), cy - Math.max(p.y0, Math.min(cy, p.y1)));
      if (d < r - EPS) crossings.push(`${name(el)} x ${p.name}: its ink reaches ${(r - d).toFixed(1)} px into it`);
    }
  }
  // The sign to a loudspeaker that is off the screen is placed by the HUD, not by the world: it may lie on
  // no part that is read (the objective, a toast, the gun strip, the ammo counter, the radar, health).
  for (const el of marks.includes('#cg-edge') ? document.querySelectorAll('#cg-edge') : []) {
    if (getComputedStyle(el).display === 'none' || faint(el) || !el.children.length) continue;
    const box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
    for (const c of el.children) { const b = c.getBoundingClientRect(); box.x0 = Math.min(box.x0, b.left); box.y0 = Math.min(box.y0, b.top); box.x1 = Math.max(box.x1, b.right); box.y1 = Math.max(box.y1, b.bottom); }
    for (const p of list) {
      // (A toast is judged on a mouse page, where the toasts stand in the band under the top that the sign
      // keeps out of. On a touch page they stand in a column left of the crosshair, or across an upright
      // screen, and there is no room to clear them at every size: a toast lies over the sign's corner.)
      if (p.control || !['#hud-slots', '#hud-ammo', '#hud-radar', '#hud-vitals', 'div.wave-plate', ...(touch ? [] : ['div.toast-body'])].includes(p.name)) continue;
      const by = over(box, p);
      if (by) crossings.push(`${name(el)} x ${p.name}: ${by}`);
    }
  }
  // The loudspeaker's bracket on a touch page is a thumb's target (E-7): where it is up it is at least 44 px
  // wide and high, and it lies on none of the parts that are read all the time, nor on the objective, nor on
  // a control of the touch layer.
  for (const el of touch && marks.includes('#cg-mark') ? document.querySelectorAll('#cg-mark') : []) {
    if (getComputedStyle(el).display === 'none' || faint(el) || !el.children.length) continue;
    const box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
    for (const c of el.children) { const b = c.getBoundingClientRect(); box.x0 = Math.min(box.x0, b.left); box.y0 = Math.min(box.y0, b.top); box.x1 = Math.max(box.x1, b.right); box.y1 = Math.max(box.y1, b.bottom); }
    if (box.x1 - box.x0 < 44 - EPS || box.y1 - box.y0 < 44 - EPS) crossings.push(`${name(el)}: ${(box.x1 - box.x0).toFixed(1)} by ${(box.y1 - box.y0).toFixed(1)} px, under 44`);
    for (const p of list) {
      if (!p.control && !['#hud-slots', '#hud-ammo', '#hud-radar', '#hud-vitals', 'div.wave-plate'].includes(p.name)) continue;
      const by = over(box, p);
      if (by) crossings.push(`${name(el)} x ${p.name}: ${by}`);
    }
  }
  const markList = [];
  for (const sel of marks) for (const el of document.querySelectorAll(sel)) {
    if (getComputedStyle(el).display === 'none' || faint(el)) continue;
    const b = (el.id === 'cg-tide' ? el.querySelector('path') : el.children[0] || el).getBoundingClientRect();
    markList.push({ name: name(el), x: +b.left.toFixed(1), y: +b.top.toFixed(1), w: +b.width.toFixed(1), h: +b.height.toFixed(1), transform: el.style.transform });
  }
  const cuts = [];
  // A line that may take so many lines and no more.
  for (const sel of Object.keys(lines)) for (const el of document.querySelectorAll(sel)) {
    if (!shown(el) || faint(el) || !el.textContent.trim() || !seenBox(el, el.getBoundingClientRect())) continue;
    const st = getComputedStyle(el);
    const one = parseFloat(st.lineHeight) || parseFloat(st.fontSize) * 1.2;
    const range = document.createRange(); range.selectNodeContents(el);
    const tall = range.getBoundingClientRect().height;
    const n = Math.round(tall / one);
    if (n > lines[sel]) cuts.push(`"${el.textContent.trim().slice(0, 24)}" takes ${n} lines, ${lines[sel]} allowed (${sel})`);
  }
  const menu = document.querySelector(scope);
  const boxes = [];
  for (const sel of inside) for (const el of document.querySelectorAll(sel)) if (shown(el)) boxes.push(el);
  const walker = document.createTreeWalker(menu, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  let texts = 0;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!node.nodeValue.trim() || !node.parentElement || !shown(node.parentElement)) continue;
    let hiddenAbove = false;
    for (let el = node.parentElement; el && el !== menu; el = el.parentElement) if (!shown(el)) { hiddenAbove = true; break; }
    if (hiddenAbove || faint(node.parentElement)) continue;
    range.selectNodeContents(node);
    const whole = range.getBoundingClientRect();
    if (whole.width === 0 || whole.height === 0) continue;
    // A text in a row that its layout has clipped to nothing is not on the screen now: it is no text of this state.
    let gone = false;
    for (let e = node.parentElement; e && e !== menu; e = e.parentElement) {
      const st = getComputedStyle(e);
      if (st.overflowY !== 'visible' && e.getBoundingClientRect().height < 1 && e.scrollHeight > 1) { gone = true; break; }
    }
    if (gone) continue;
    // A text's box is as deep as its font's ascent and descent, ink or no ink. Display type set
    // tighter than its own size (the title: lines of .78) has a box deeper than its line, and the
    // surplus is the empty room under capitals. Across its lines such a text is measured by the
    // line it was given, which is its element's box.
    const style = getComputedStyle(node.parentElement);
    const tight = parseFloat(style.lineHeight) < parseFloat(style.fontSize) * 0.9;
    const upright = style.writingMode.startsWith('vertical');
    const own = node.parentElement.getBoundingClientRect();
    const r = { left: whole.left, right: whole.right, top: whole.top, bottom: whole.bottom };
    if (tight && upright) { r.left = Math.max(r.left, own.left); r.right = Math.min(r.right, own.right); }
    if (tight && !upright) { r.top = Math.max(r.top, own.top); r.bottom = Math.min(r.bottom, own.bottom); }
    texts += 1;
    const said = node.nodeValue.trim().slice(0, 24);
    if (r.left < -EPS || r.top < -EPS || r.right > W + EPS || r.bottom > H + EPS) { cuts.push(`"${said}" leaves the window`); continue; }
    for (const box of boxes) {
      if (!box.contains(node)) continue;
      const b = box.getBoundingClientRect();
      if (r.left < b.left - EPS || r.right > b.right + EPS || r.top < b.top - EPS || r.bottom > b.bottom + EPS) { cuts.push(`"${said}" leaves ${name(box)}`); break; }
    }
    // A line that hides what does not fit: its own element, or the one that clips it.
    for (let p = node.parentElement, up = 0; p && p !== menu && up < 3; p = p.parentElement, up++) {
      const ps = getComputedStyle(p);
      if (ps.display === 'inline') continue;
      if (ps.overflowX !== 'visible' && p.scrollWidth > p.clientWidth + 1) { cuts.push(`"${said}" is wider than its line`); break; }
      if (ps.overflowY !== 'visible' && p.scrollHeight > p.clientHeight + 1) { cuts.push(`"${said}" is taller than its box`); break; }
      // A row clipped to nothing by its layout (max-height) shows nothing of its text.
      const b = p.getBoundingClientRect();
      if (ps.overflowY !== 'visible' && (r.bottom > b.bottom + EPS || r.top < b.top - EPS)) { cuts.push(`"${said}" is clipped by its row`); break; }
    }
  }
  const col = document.querySelector('#menu-col');
  if (col && col.scrollHeight > col.clientHeight + 1) cuts.push(`the column scrolls: ${col.scrollHeight} px of content in ${col.clientHeight} px`);
  // No separator dot at a line break. A dot is the character itself where it is shown, or the one the style
  // sheet draws behind a separator's space (.sep; at the end of a line that space has no width and shows none).
  // Its line is what can be read beside it in the box that sets the line (the nearest one above it that is not
  // inline): a dot with nothing to read on its left begins a line, one with nothing on its right ends one.
  const dots = [];
  const DOT = '\u00b7';
  const lineBox = (el) => { let e = el; while (e && e !== menu && ['inline', 'contents'].includes(getComputedStyle(e).display)) e = e.parentElement; return e || menu; };
  const readable = new Map();          // a box -> the rectangle of every character in it that is shown and no space
  const charsOf = (box) => {
    if (readable.has(box)) return readable.get(box);
    const out = [];
    const w = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
    const r = document.createRange();
    for (let node = w.nextNode(); node; node = w.nextNode()) {
      const text = node.nodeValue;
      if (!text.trim() || !node.parentElement || !shown(node.parentElement) || faint(node.parentElement)) continue;
      for (let i = 0; i < text.length; i++) {
        if (!text[i].trim()) continue;
        r.setStart(node, i); r.setEnd(node, i + 1);
        const b = r.getBoundingClientRect();
        if (b.width > 0 && b.height > 0) out.push({ c: text[i], l: b.left, r: b.right, t: b.top, b: b.bottom });
      }
    }
    readable.set(box, out);
    return out;
  };
  const judge = (dot, box) => {
    if (getComputedStyle(box).writingMode.startsWith('vertical')) return;
    let left = false; let right = false;
    const mid = (dot.l + dot.r) / 2;
    for (const c of charsOf(box)) {
      if (c === dot) continue;
      if (Math.min(c.b, dot.b) - Math.max(c.t, dot.t) < Math.min(c.b - c.t, dot.b - dot.t) / 2) continue;      // another line
      if ((c.l + c.r) / 2 < mid) left = true; else right = true;
    }
    if (left && right) return;
    const said = (box.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 28);
    dots.push(`"${said}": a dot ${left ? 'ends a line' : right ? 'begins a line' : 'stands alone in a line'} (${name(box)})`);
  };
  const scopeEl = document.querySelector(scope);
  if (scopeEl) {
    const seenBoxes = new Set();
    const w = document.createTreeWalker(scopeEl, NodeFilter.SHOW_TEXT);
    for (let node = w.nextNode(); node; node = w.nextNode()) {
      if (node.nodeValue.indexOf(DOT) < 0 || !node.parentElement) continue;
      const box = lineBox(node.parentElement);
      if (seenBoxes.has(box) || !shown(box) || faint(box) || !seenBox(box, box.getBoundingClientRect())) continue;
      seenBoxes.add(box);
      for (const c of charsOf(box)) if (c.c === DOT) judge(c, box);
    }
    for (const el of scopeEl.querySelectorAll('.sep')) {
      const box = lineBox(el.parentElement);
      if (!shown(box) || faint(box) || !seenBox(box, box.getBoundingClientRect())) continue;
      for (const b of el.getClientRects()) if (b.width > 0.5 && b.height > 0) judge({ l: b.left, r: b.right, t: b.top, b: b.bottom }, box);
    }
  }
  return { parts: list.map((p) => ({ name: p.name, x: +p.x0.toFixed(1), y: +p.y0.toFixed(1), w: +(p.x1 - p.x0).toFixed(1), h: +(p.y1 - p.y0).toFixed(1) })), marks: markList, texts, crossings, cuts, dots, notes };
};

export async function fitCase({ root, screen = 'title', width, height, touch, lang, shots = '', only = '' }) {
  const def = SCREENS[screen];
  if (!def) throw new Error(`unknown screen "${screen}"`);
  const g = await openGame({ root, width, height, mobile: touch, lang });
  try {
    if (touch) await g.page.setViewportSize({ width, height });
    await g.page.waitForFunction(() => !!(window.__game && window.__game.ctx), null, { timeout: 60000 });
    // The entrance of a screen moves its parts: they are measured where they come to rest.
    await g.page.addStyleTag({ content: '*, *::before, *::after { animation: none !important; transition: none !important; }' });
    const what = { parts: def.parts, inside: def.inside, scope: def.scope, marks: def.marks, told: def.told, controls: def.controls, lines: def.lines, touch, zones: !!def.states, reach: def.reach };
    const tag = `${width}x${height}-${touch ? 'touch' : 'mouse'}-${lang}`;
    if (!def.states) {
      // A menu screen: one page, every form in turn. The case's result is the sum of its forms'.
      const sum = { screen, width, height, touch, lang, parts: [], marks: [], texts: 0, crossings: [], cuts: [], dots: [], notes: [], states: [], shot: '' };
      for (const form of def.forms) {
        if (only && !only.split(',').includes(form.name)) continue;
        await g.page.evaluate(MENU_RESET);
        for (const [step, arg] of form.steps) { await g.page.evaluate(step, arg); await g.page.waitForTimeout(60); }
        await g.page.waitForTimeout(400);
        const m = await g.page.evaluate(MEASURE, what);
        const file = shots ? path.join(shots, `${screen}-${form.name}-${tag}.png`) : '';
        if (file) await screenshot(g.page, file);
        sum.states.push({ name: form.name, ...m, shot: file });
        sum.texts += m.texts;
        if (m.parts.length > sum.parts.length) sum.parts = m.parts;
        if (form.lamps !== undefined) {
          const lamps = await g.page.evaluate(() => [...document.querySelectorAll('#end-lamps .end-lamp')].filter((el) => !el.hidden && el.getBoundingClientRect().width > 0).map((el) => el.classList.contains('is-lit')));
          if (lamps.length !== form.lamps) sum.crossings.push(`[${form.name}] ${lamps.length} lamps are up, ${form.lamps} expected`);
          const lit = form.lit === undefined ? 3 : form.lit;
          if (form.lamps && lamps.filter(Boolean).length !== lit) sum.crossings.push(`[${form.name}] ${lamps.filter(Boolean).length} lamps are lit, ${lit} expected`);
          // The row for the audience (chapter 2): up with a number, up with none, or not there.
          const row = await g.page.evaluate(() => { const r = document.getElementById('end-show'); return r.hidden ? '' : r.classList.contains('is-none') ? 'none' : 'count'; });
          if (row !== (form.row || '')) sum.crossings.push(`[${form.name}] the row for the audience: "${row}", "${form.row || ''}" expected`);
        }
        if (form.rows !== undefined && m.parts.length !== form.rows) sum.crossings.push(`[${form.name}] ${m.parts.length} lines are up, ${form.rows} expected`);
        for (const line of m.crossings) sum.crossings.push(`[${form.name}] ${line}`);
        for (const line of m.cuts) sum.cuts.push(`[${form.name}] ${line}`);
        for (const line of m.dots) sum.dots.push(`[${form.name}] ${line}`);
      }
      sum.errors = realErrors(g.errors);
      return sum;
    }
    // A screen with states: one page, every state in turn. The case's result is the sum of its states'.
    await g.page.evaluate(def.open);
    await g.page.waitForTimeout(700);
    await g.page.evaluate(PLAY_HOLD);
    const sum = { screen, width, height, touch, lang, parts: [], marks: [], texts: 0, crossings: [], cuts: [], dots: [], notes: [], states: [], shot: '' };
    for (const state of def.states) {
      if (only && !only.split(',').includes(state.name)) continue;
      await g.page.evaluate(PLAY_SHOW, { state, touch, lines: LONG_LINES[lang] });
      await g.page.waitForTimeout(120);
      await g.page.evaluate(PLAY_EVENTS);
      await g.page.waitForTimeout(160);
      sum.settled = (sum.settled || 0) + await g.page.evaluate(PLAY_SETTLE);
      const m = await g.page.evaluate(MEASURE, what);
      const file = shots ? path.join(shots, `${screen}-${state.name}-${tag}.png`) : '';
      if (file) await screenshot(g.page, file);
      sum.states.push({ name: state.name, ...m, shot: file });
      sum.texts += m.texts;
      if (m.parts.length > sum.parts.length) sum.parts = m.parts;
      for (const line of m.crossings) sum.crossings.push(`[${state.name}] ${line}`);
      for (const line of m.cuts) sum.cuts.push(`[${state.name}] ${line}`);
      for (const line of m.dots) sum.dots.push(`[${state.name}] ${line}`);
      for (const line of m.notes) if (!sum.notes.includes(line)) sum.notes.push(line);
      // The companions' states say how many plates and arcs they show, and the lane how many lines it may hold.
      const plates = m.parts.filter((p) => p.name.startsWith('#cg-mate-')).length;
      const arcs = m.marks.filter((k) => k.name.startsWith('#cg-arc-')).length;
      if (state.plates !== undefined && plates !== state.plates) sum.crossings.push(`[${state.name}] ${plates} companions' plates are up, ${state.plates} expected`);
      if (state.arcs !== undefined && arcs !== state.arcs) sum.crossings.push(`[${state.name}] ${arcs} trouble arcs are up, ${state.arcs} expected`);
      // The Mole's: its arc is up or not, and the ring at the feet broken, closed or away.
      if (state.burrow !== undefined && m.marks.some((k) => k.name === '#cg-burrow') !== state.burrow) sum.crossings.push(`[${state.name}] the Mole's arc is ${state.burrow ? 'not up' : 'up'}`);
      if (state.feet !== undefined) {
        const feet = await g.page.evaluate(() => { const el = document.getElementById('cg-feet'); return el ? el.dataset.state : ''; });
        if (feet !== state.feet) sum.crossings.push(`[${state.name}] the ring at the feet is "${feet}", "${state.feet}" expected`);
      }
      // What is carried before the sheet: on the player's own row, or on the plate of the companion who has it; and the word across the screen.
      if (state.stage.film) {
        const up = await g.page.evaluate(() => { const own = document.querySelector('#cg-carry .icon'); const mate = document.querySelector('.cg-mate #cg-mate-carry .icon'); const el = own || mate; return !el || el.getBoundingClientRect().width < 6 ? '' : own ? 'you' : mate.closest('.cg-mate').id.slice(8); });
        if (up !== (state.carried || '')) sum.crossings.push(`[${state.name}] "${up}" carries, "${state.carried || ''}" expected`);
        if (!m.parts.some((p) => p.name === '#cg-film')) sum.crossings.push(`[${state.name}] the strip of film is not up`);
        if (state.word && !m.parts.some((p) => p.name === '#hud-banner-text')) sum.crossings.push(`[${state.name}] the word across the screen is not up`);
      }
      if (state.toll !== undefined && m.marks.some((k) => k.name === '#cg-toll') !== state.toll) sum.crossings.push(`[${state.name}] the Gong-Beater's arc is ${state.toll ? 'not up' : 'up'}`);
      if (state.bell !== undefined) {
        const bell = await g.page.evaluate(() => { const el = document.getElementById('cg-bell'); return !el || !el.classList.contains('is-on') ? '' : el.classList.contains('is-head') ? 'head' : 'body'; });
        if (bell !== state.bell) sum.crossings.push(`[${state.name}] the ring at the crosshair says "${bell}", "${state.bell}" expected`);
      }
      // A state that names a companion somewhere says where: the text there holds their name in the page's language.
      if (state.names) {
        const missing = await g.page.evaluate((names) => Object.entries(names).filter(([sel, who]) => {
          const el = document.querySelector(sel);
          return !el || !el.textContent.includes(window.__game.i18n.t(`campaign.squad.name.${who}`));
        }).map(([sel, who]) => `${sel} does not name ${who}`), state.names);
        for (const line of missing) sum.crossings.push(`[${state.name}] ${line}`);
      }
      if (state.lines) {
        const lane = await g.page.evaluate(() => ({ ...window.__game.ctx.hud.notices(), shapes: document.querySelectorAll('#hud-toasts .toast-icon .cg-shape').length }));
        const said = state.events.filter((e) => e[0] === 'campaign:squad:say' && e[1].who !== 'inside').length;
        const most = touch && height > width ? 2 : 3;
        // What the state puts into the lane: every event of it, or the number the state names (`rows`: some of its
        // events are no row, and a first-time line that is read on the ground is one).
        const rows = state.rows !== undefined ? state.rows : state.events.length;
        if (lane.limit !== most) sum.crossings.push(`[${state.name}] the notice lane's limit is ${lane.limit}, ${most} expected`);
        // (`or`: how many it may hold as well, where a companion may say a word of their own to what comes.)
        if (lane.up !== Math.min(rows, most) && !(state.or && lane.up === Math.min(state.or, most))) sum.crossings.push(`[${state.name}] the notice lane holds ${lane.up} rows, ${Math.min(rows, most)} expected`);
        if (lane.shapes < Math.min(said, most)) sum.crossings.push(`[${state.name}] ${lane.shapes} lines carry their speaker's shape, ${Math.min(said, most)} expected`);
      }
      // A state that looks at the loudspeaker has its bracket up, not the sign at the edge.
      if (state.bracket && !m.marks.some((k) => k.name === '#cg-mark')) sum.crossings.push(`[${state.name}] the loudspeaker's bracket is not up`);
    }
    // The bracket and the target (E-7), on a touch page, last: the run's own gate is started, and from three
    // places with the crosshair in the bracket's middle and near each edge the bracket that is drawn is held
    // against the square the gate part takes a shot in.
    if (touch && def.bracket && !only) {
      const started = await g.page.evaluate(def.bracket.open);
      if (!started) sum.crossings.push('[bracket] the run\'s gate did not start');
      for (const pose of started ? def.bracket.poses : []) {
        await g.page.evaluate(def.bracket.pose, pose);
        await g.page.waitForTimeout(120);
        for (const line of await g.page.evaluate(def.bracket.read)) sum.crossings.push(`[bracket from ${pose.from}, ${pose.off}] ${line}`);
        sum.brackets = (sum.brackets || 0) + 1;
      }
    }
    sum.errors = realErrors(g.errors);
    return sum;
  } finally {
    await g.close();
  }
}

const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? fallback : process.argv[i + 1]; };
const screen = arg('screen', 'title');
const shots = arg('shots', '');
const both = process.argv.includes('--both');
if (shots) fs.mkdirSync(shots, { recursive: true });
const onlySize = arg('size', '');
const onlyLang = arg('lang', '');
const onlyState = arg('state', '');
if (screen !== 'all' && !SCREENS[screen]) { console.error(`unknown screen "${screen}": ${Object.keys(SCREENS).join(', ')} or all`); process.exit(2); }
const screens = screen === 'all' ? Object.keys(SCREENS) : [screen];
/** The cases of a screen: the nine sizes (the title: and its four more), or the one size asked for. */
function casesOf(name) {
  const sizes = name === 'title' ? [...SIZES, ...TITLE_SIZES] : SIZES;
  const asked = /^(\d+)x(\d+)$/.exec(onlySize);
  const list = !onlySize ? sizes : sizes.some((size) => `${size.width}x${size.height}` === onlySize) ? sizes.filter((size) => `${size.width}x${size.height}` === onlySize)
    : asked ? [{ width: Number(asked[1]), height: Number(asked[2]), touch: process.argv.includes('--touch') }] : [];
  const cases = [];
  for (const lang of ['zh', 'en']) {
    if (onlyLang && lang !== onlyLang) continue;
    for (const size of list) {
      cases.push({ ...size, lang });
      if (both) cases.push({ ...size, touch: !size.touch, lang });
    }
  }
  return cases;
}
const results = [];
let bad = 0;
let total = 0;
const told = new Set();
for (const name of screens) {
  for (const c of casesOf(name)) {
    const r = await fitCase({ root: arg('root', undefined), screen: name, shots, only: onlyState, ...c });
    results.push(r);
    total += 1;
    const ok = r.crossings.length === 0 && r.cuts.length === 0 && r.dots.length === 0 && r.errors.length === 0;
    if (!ok) bad += 1;
    console.log(`${name} ${String(r.width).padStart(4)} x ${String(r.height).padEnd(3)} ${r.touch ? 'touch' : 'mouse'} ${r.lang}: ${r.states.length} ${SCREENS[name].states ? 'states' : 'forms'}, ${r.parts.length} parts, ${r.texts} texts, ` +
      `${r.crossings.length} crossings, ${r.cuts.length} cut texts, ${r.dots.length} dots at a line break${r.brackets ? `, the bracket against its target from ${r.brackets} views` : ''}${r.settled ? `, ${r.settled} rows of the notice lane put in their place before a measurement` : ''}${r.errors.length ? `, ${r.errors.length} page errors` : ''}`);
    for (const line of [...r.crossings, ...r.cuts, ...r.dots, ...r.errors.map((e) => e.split('\n')[0].slice(0, 200))]) console.log(`    ${line}`);
    for (const line of r.notes || []) told.add(`${r.width} x ${r.height}: ${line}`);
  }
}
if (told.size) console.log(`told, not judged (${told.size}):`);
for (const line of told) console.log(`    ${line}`);
console.log(`${total} cases, ${bad} with a crossing, a cut text, a dot at a line break or a page error`);
const json = arg('json', '');
if (json) fs.writeFileSync(json, JSON.stringify(results, null, 1));
process.exit(bad ? 1 : 0);
