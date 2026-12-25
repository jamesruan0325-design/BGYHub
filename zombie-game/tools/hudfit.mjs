// Does a screen fit? (design 8.6) Opens the built page at eight sizes in both languages, puts a
// screen up, and measures every part of it: no part may cross another, and no text may be cut.
//
//   node tools/hudfit.mjs [--screen title|play|pause|result|all] [--root <built page>] [--shots <dir>]
//        [--json out.json] [--both] [--size 390x844] [--lang zh|en] [--state <name>]
//
//   --screen   which screen: the title (the default), the play HUD of a campaign run (`play`), the
//              pause screen (`pause`), the screen a chapter ends on (`result`), or `all` four
//   --shots    also save a picture of every case there (title-fresh-1280x720-mouse-zh.png,
//              play-<state>-1280x720-mouse-zh.png)
//   --both     every size on the mouse page and on the touch page (32 cases), not only on the
//              page a screen of that size normally is (16)
//   --size, --lang, --state   only that size, language or state: for the edit loop
//
// A part is one thing the player reads or presses: a line, a button, the card. Two parts cross
// when their rectangles share more than half a pixel each way. A text is cut when a piece of it
// lies outside the window, outside the button or card it belongs to, in a line that hides what
// does not fit, or in a column that has to be scrolled to see it (how a text is measured: see
// MEASURE). Exits 1 if any case has a crossing or a cut text, or the page an error.
//
// A menu screen has forms (the title with and without a stored checkpoint, the result of a chapter
// that was lost and of one that was finished, ...): each is put up in turn on one page, from a
// title that has stored nothing of a run, and measured like a screen.
//
// The play screen has many states (a prompt, a player who is down, the hold of the gate, ...):
// each is put up in turn on one page, at its longest wording, and measured like a screen. A
// touch page has two more rectangles, which no part of the HUD may enter: the stick's (the left
// 30 % of the width, the lower half) and the buttons' (the right 28 %, from 35 % of the height
// down). What is drawn and not read (the tide's arc, the loudspeaker's bracket) is a mark: it is
// measured against those two rectangles and not against the parts, which lie over it. One mark more:
// the tide's arc, which turns on a ring, may not reach the corner parts that are read all the time
// (the gun strip, the ammo counter, the radar, health), on any page. And the sign to a loudspeaker
// that is off the screen, which the HUD places, may lie on none of those, nor on the objective, nor
// (on a mouse page) on a toast.
// On a touch page every state is measured with every button the layer can show at once: the two
// held buttons of a campaign run (用 / USE and 药 / MED, the input layer's own holdButtons) and
// the scope button (a gun with a scope in hand). A part that meets one of them is a crossing.
import fs from 'node:fs';
import path from 'node:path';
import { openGame, realErrors, screenshot } from './lib/browser.mjs';

/** The sizes of design 8.6, each with the page a screen of that size normally is. */
export const SIZES = [
  { width: 1280, height: 720, touch: false },
  { width: 640, height: 360, touch: false },
  { width: 844, height: 390, touch: true },
  { width: 667, height: 375, touch: true },
  { width: 800, height: 450, touch: false },
  { width: 390, height: 844, touch: true },
  { width: 340, height: 720, touch: true },
  { width: 1024, height: 768, touch: true },
];

// ---- the menu screens -----------------------------------------------------------------------
// The parts of any menu screen: the spine's title and seal, every line, figure and button of the
// column, and the controls card. `inside` names the boxes a text must stay within.
const MENU = {
  scope: '#menu',
  parts: ['#menu-title', '.seal', '#menu-main > p', '#menu-main > section > *', '#menu-actions > button', '#manual'],
  inside: ['#menu-actions > button', '#manual', '#menu-col'],
};

/** Runs in the page before each form: the title of a page that has stored nothing of a run, and nothing that moves. */
const MENU_RESET = () => {
  const G = window.__game;
  G.debug.noSpawn = true;
  G.debug.god = true;
  window.localStorage.removeItem('zombie-night:campaign');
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
// A chapter that was finished, with nothing stored past its start: the title's third form, under the longest time.
const FINISHED = () => {
  window.localStorage.setItem('zombie-night:campaign', JSON.stringify({ v: 1, chapters: { c1: { done: true, lamps: 0, time: 5999, best: 5999 } }, checkpoint: null, taught: [] }));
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
    ],
  },
  pause: {
    ...MENU,
    forms: [
      { name: 'wave', steps: [[() => { window.__game.start(); }], [PAUSE]] },   // the wave game's own, as released
      { name: 'road', steps: [[ROAD], [PAUSE]] },                               // a campaign run with nothing beyond the start stored: one way back, with its cost
      { name: 'market', steps: [[AT_MARKET], [PAUSE]] },                        // ... and with a checkpoint to go back to: two, each with its cost
      { name: 'sure', steps: [[AT_MARKET], [PAUSE], [PRESS, 'btn-chapter']] },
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
const GATE_IDLE = { id: 'gate', state: 'idle', hold: false, step: 0, steps: 4, speaker: { alive: true, health: 1 } };
const GATE_HELD = { id: 'gate', state: 'running', hold: true, step: 2, steps: 4, speaker: { alive: true, health: 1 } };
const CHECKPOINT = { id: 'market', zh: '农贸市场北门', en: 'Market north door', time: 200, stored: true };

export const PLAY_STATES = [
  { name: 'road', stage: { guide: GO }, tip: true },
  { name: 'prompt', stage: { guide: { ...END, key: 'campaign.goal.close', id: 'close', args: {} }, use: SHUTTER }, coach: true },
  { name: 'prompt-hold', stage: { guide: { ...GO, id: 'start', key: 'campaign.goal.start', args: {} }, use: { ...SHUTTER, id: 'gate', verb: 'campaign.use.gate', still: false, by: 'key' } }, tip: true },
  // The last shutter refuses, as the use part says it (`blocked`: the key of the reason, `refused`: its short name;
  // the prompt says 'campaign.use.<refused>'): another survivor is outside, or the player stands in the doorway.
  { name: 'prompt-blocked', stage: { guide: END, use: { ...SHUTTER, blocked: 'campaign.use.outside', refused: 'outside', progress: 0 } } },
  { name: 'prompt-doorway', stage: { guide: END, use: { ...SHUTTER, blocked: 'campaign.use.doorway', refused: 'doorway', progress: 0 } } },
  // The three objectives that name their thing, each with the mark on it: the chain in the first shelter, the
  // gate's control box, and the chain again (the last shelter's line is the first's with another verb).
  { name: 'mark-chain', stage: { guide: RAISE }, mark: 'chain', coach: true },
  { name: 'mark-box', stage: { guide: START, gate: GATE_IDLE }, mark: 'box', at: 'gate' },
  { name: 'mark-close', stage: { guide: { ...RAISE, id: 'close', key: 'campaign.goal.close' } }, mark: 'chain', tip: true },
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
  // The seven coach lines (src/campaign/coach.js), each with what may be up beside it (a line waits for a toast
  // to have gone, so the ones here are the worst a stand-in can show, not what a run shows). They stand where
  // the first-run hint stands, and come last: a line leaves its sentence in the hint's element.
  { name: 'coach-take', stage: { guide: RAISE, coach: { line: 'take', args: {} } }, mark: 'chain' },
  { name: 'coach-saved', stage: { guide: GO, coach: { line: 'saved', args: { n: 100 } } }, tip: true },
  { name: 'coach-box', stage: { guide: GO, coach: { line: 'box', args: {} } }, events: [['campaign:take', { id: 'a', kind: 'box' }]], tip: true },
  { name: 'coach-cap', stage: { guide: GO, survivor: { ...WELL, health: 25, regenCap: 25 }, coach: { line: 'cap', args: { n: 25 } } } },
  { name: 'coach-sleeper', stage: { guide: GO, coach: { line: 'sleeper', args: {} } }, events: [['campaign:tide', { index: 1, side: 'ahead', seconds: 6 }]], tip: true },
  { name: 'coach-gate', stage: { guide: { ...GO, id: 'start', key: 'campaign.goal.start', args: {} }, gate: GATE_IDLE, coach: { line: 'gate', args: { n: 60 } },
    use: { ...SHUTTER, id: 'gate', verb: 'campaign.use.gate', still: false, by: 'key' } }, at: 'gate' },
  { name: 'coach-speaker', stage: { guide: HOLD, gate: GATE_HELD, coach: { line: 'speaker', args: { n: 15 } } }, at: 'gate',
    events: [['campaign:notice', { id: 'gate', n: 1, runners: 3, elapsed: 15 }]] },
];

/** Runs in the page, once: a campaign run is begun and then held where it is. */
const PLAY_OPEN = () => {
  const G = window.__game;
  G.debug.noSpawn = true;
  G.debug.god = true;
  // The run's own coach has said everything already (src/campaign/coach.js, the save's list): the lines that
  // are measured are the stand-in snapshot's, each in its state, and the first-run hint stands where no line is.
  window.localStorage.setItem('zombie-night:campaign', JSON.stringify({ v: 1, chapters: {}, checkpoint: null, taught: ['take', 'box', 'cap', 'sleeper', 'saved', 'gate', 'speaker'] }));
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
const PLAY_SHOW = ({ state, touch }) => {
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
  // On a touch page the two held buttons are up whatever the stand-in snapshot carries (the gun with the scope
  // is in hand since PLAY_OPEN): the layout is measured with every button the layer can show. PLAY_EVENTS asks
  // again, because the run's own touch part answers the run and not the stand-in.
  if (touch) ctx.input.holdButtons({ use: true, heal: true });
  // The gun in hand: empty, so that the tip under the crosshair is up, or full.
  const cur = ctx.weapons.current;
  if (cur && cur.def) cur.mag = state.tip ? 0 : cur.def.magSize;
  const full = { use: { id: null, progress: 0 }, gate: { id: 'gate', hold: false, speaker: { alive: true } }, ...state.stage };
  // The goal's own thing, as the guide names it (src/campaign/guide.js `target`): the first shelter's chain or
  // the gate's control box, with the view turned so that it stands a little off the middle.
  if (state.mark) {
    const H = G.ctx.config.campaign.hud;
    const chain = level.doors.shutterA.chain;
    const mark = state.mark === 'box' ? { x: gate.x, y: H.markBox, z: gate.z } : { x: chain.x, y: H.markChain, z: chain.z };
    full.guide = { ...full.guide, target: { x: mark.x, z: mark.z, id: state.mark === 'box' ? gate.id : 'shutterA', mark } };
    if (state.mark === 'box') player.pos.set(gate.x - 2, 0, gate.z + 9);
    player.yaw = Math.atan2(-(mark.x - player.pos.x), -(mark.z - player.pos.z)) + 0.12;
  }
  if (!full.survivor) full.survivor = { health: 100, regenCap: 60, down: false, dead: false, bar: 0, barMax: 20, boxes: 1, carry: 1, healing: false, heal: 0, reach: null };
  G.debug.hudStage = full;
  // The first-run hint at the foot of the screen, which reset() has taken down: up in the states that say so.
  document.getElementById('hud-coach').classList.toggle('is-on', !!state.coach);
  window.__fitEvents = state.events || [];
  window.__fitSay = state.say || [];
  window.__fitTouch = touch;
};
/** ... a frame later, when the HUD has drawn the state: what happens in it. Every toast is stopped in the middle of its stay. */
const PLAY_EVENTS = () => {
  const ctx = window.__game.ctx;
  for (const [name, payload] of window.__fitEvents) ctx.events.emit(name, payload);
  // A line of the string table put up as a toast, with a place's name in the page's language.
  for (const [key, params, place] of window.__fitSay) {
    const i18n = window.__game.i18n;
    ctx.events.emit('ui:notify', { text: i18n.t(key, { ...params, name: i18n.getLanguage() === 'zh' ? place.zh : place.en }), tone: 'info' });
  }
  if (window.__fitTouch) ctx.input.holdButtons({ use: true, heal: true });
  for (const a of document.getAnimations()) {
    const el = a.effect && a.effect.target;
    if (el && el.closest && el.closest('#hud-toasts, #hud-unlock') && a.playState === 'running') { a.currentTime = 700; a.pause(); }
  }
};

SCREENS.play = {
  open: PLAY_OPEN,
  states: PLAY_STATES,
  scope: '#hud-root',
  parts: ['#hud-radar', '#hud-vitals', '#hud-slots', '#hud-ammo', '.powerups .chip', '#cg-goal .wave-plate', '#cg-act > *', '.toast-body', '#hud-tip', '#hud-coach', '#hud-unlock',
    '#touch-root .tc-btn', '#touch-root .tc-stick', '#touch-root .tc-pause'],
  inside: ['#cg-goal .wave-plate', '#cg-act > *', '.toast-body', '#hud-vitals', '#hud-tip'],
  marks: ['#cg-tide', '#cg-mark', '#cg-pin', '#cg-edge'],
  told: [],
  controls: ['#touch-root .tc-btn', '#touch-root .tc-stick', '#touch-root .tc-pause'],
  lines: { '.toast.is-notice .toast-text': 2, '.toast:not(.is-notice) .toast-text': 2, '.cg-goal-text': 2, '.cg-how': 2, '.cg-verb': 2, '.cg-down-way': 2, '.cg-down-give span': 2 },
};

/** Runs in the page: the rectangles of the parts, the crossings and the cut texts. */
const MEASURE = ({ parts, inside, scope = '#menu', marks = [], told = [], controls = [], lines = {}, touch = false, zones = false }) => {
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
  // The thumbs' two rectangles on a touch page. The controls themselves live there; every other part, and
  // every mark, keeps out. A mark is measured by its ink: a round one (the tide's arc, which turns) as the
  // circle it turns in, any other as the box of its pieces.
  const areas = zones && touch ? [
    { name: 'the stick\'s area', x0: 0, y0: H * 0.5, x1: W * 0.3, y1: H },
    { name: 'the buttons\' area', x0: W * 0.72, y0: H * 0.35, x1: W, y1: H },
  ] : [];
  for (const area of areas) {
    for (const p of list) {
      if (p.control) continue;
      const by = over(p, area);
      if (by) (p.told ? notes : crossings).push(`${p.name} in ${area.name}: ${by}`);
    }
    for (const sel of marks) for (const el of document.querySelectorAll(sel)) {
      if (!shown(el) && !el.children.length) continue;
      if (getComputedStyle(el).display === 'none' || faint(el)) continue;
      if (el.id === 'cg-tide') {
        const r = el.offsetWidth / 2; const b = el.getBoundingClientRect(); const cx = (b.left + b.right) / 2; const cy = (b.top + b.bottom) / 2;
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
  return { parts: list.map((p) => ({ name: p.name, x: +p.x0.toFixed(1), y: +p.y0.toFixed(1), w: +(p.x1 - p.x0).toFixed(1), h: +(p.y1 - p.y0).toFixed(1) })), marks: markList, texts, crossings, cuts, notes };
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
    const what = { parts: def.parts, inside: def.inside, scope: def.scope, marks: def.marks, told: def.told, controls: def.controls, lines: def.lines, touch, zones: !!def.states };
    const tag = `${width}x${height}-${touch ? 'touch' : 'mouse'}-${lang}`;
    if (!def.states) {
      // A menu screen: one page, every form in turn. The case's result is the sum of its forms'.
      const sum = { screen, width, height, touch, lang, parts: [], marks: [], texts: 0, crossings: [], cuts: [], notes: [], states: [], shot: '' };
      for (const form of def.forms) {
        if (only && form.name !== only) continue;
        await g.page.evaluate(MENU_RESET);
        for (const [step, arg] of form.steps) { await g.page.evaluate(step, arg); await g.page.waitForTimeout(60); }
        await g.page.waitForTimeout(400);
        const m = await g.page.evaluate(MEASURE, what);
        const file = shots ? path.join(shots, `${screen}-${form.name}-${tag}.png`) : '';
        if (file) await screenshot(g.page, file);
        sum.states.push({ name: form.name, ...m, shot: file });
        sum.texts += m.texts;
        if (m.parts.length > sum.parts.length) sum.parts = m.parts;
        for (const line of m.crossings) sum.crossings.push(`[${form.name}] ${line}`);
        for (const line of m.cuts) sum.cuts.push(`[${form.name}] ${line}`);
      }
      sum.errors = realErrors(g.errors);
      return sum;
    }
    // A screen with states: one page, every state in turn. The case's result is the sum of its states'.
    await g.page.evaluate(def.open);
    await g.page.waitForTimeout(700);
    await g.page.evaluate(PLAY_HOLD);
    const sum = { screen, width, height, touch, lang, parts: [], marks: [], texts: 0, crossings: [], cuts: [], notes: [], states: [], shot: '' };
    for (const state of def.states) {
      if (only && state.name !== only) continue;
      await g.page.evaluate(PLAY_SHOW, { state, touch });
      await g.page.waitForTimeout(120);
      await g.page.evaluate(PLAY_EVENTS);
      await g.page.waitForTimeout(160);
      const m = await g.page.evaluate(MEASURE, what);
      const file = shots ? path.join(shots, `${screen}-${state.name}-${tag}.png`) : '';
      if (file) await screenshot(g.page, file);
      sum.states.push({ name: state.name, ...m, shot: file });
      sum.texts += m.texts;
      if (m.parts.length > sum.parts.length) sum.parts = m.parts;
      for (const line of m.crossings) sum.crossings.push(`[${state.name}] ${line}`);
      for (const line of m.cuts) sum.cuts.push(`[${state.name}] ${line}`);
      for (const line of m.notes) if (!sum.notes.includes(line)) sum.notes.push(line);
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
const cases = [];
for (const lang of ['zh', 'en']) {
  if (onlyLang && lang !== onlyLang) continue;
  for (const size of SIZES) {
    if (onlySize && `${size.width}x${size.height}` !== onlySize) continue;
    cases.push({ ...size, lang });
    if (both) cases.push({ ...size, touch: !size.touch, lang });
  }
}
if (screen !== 'all' && !SCREENS[screen]) { console.error(`unknown screen "${screen}": ${Object.keys(SCREENS).join(', ')} or all`); process.exit(2); }
const screens = screen === 'all' ? Object.keys(SCREENS) : [screen];
const results = [];
let bad = 0;
let total = 0;
const told = new Set();
for (const name of screens) {
  for (const c of cases) {
    const r = await fitCase({ root: arg('root', undefined), screen: name, shots, only: onlyState, ...c });
    results.push(r);
    total += 1;
    const ok = r.crossings.length === 0 && r.cuts.length === 0 && r.errors.length === 0;
    if (!ok) bad += 1;
    console.log(`${name} ${String(r.width).padStart(4)} x ${String(r.height).padEnd(3)} ${r.touch ? 'touch' : 'mouse'} ${r.lang}: ${r.states.length} ${SCREENS[name].states ? 'states' : 'forms'}, ${r.parts.length} parts, ${r.texts} texts, ` +
      `${r.crossings.length} crossings, ${r.cuts.length} cut texts${r.errors.length ? `, ${r.errors.length} page errors` : ''}`);
    for (const line of [...r.crossings, ...r.cuts, ...r.errors.map((e) => e.split('\n')[0].slice(0, 200))]) console.log(`    ${line}`);
    for (const line of r.notes || []) told.add(`${r.width} x ${r.height}: ${line}`);
  }
}
if (told.size) console.log(`told, not judged (${told.size}):`);
for (const line of told) console.log(`    ${line}`);
console.log(`${total} cases, ${bad} with a crossing, a cut text or a page error`);
const json = arg('json', '');
if (json) fs.writeFileSync(json, JSON.stringify(results, null, 1));
process.exit(bad ? 1 : 0);
