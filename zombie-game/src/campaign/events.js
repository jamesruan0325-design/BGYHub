// The set pieces of a chapter (design 3.5). Milestone 1 has one: the checkpoint's retractable gate
// 伸缩门. This file holds its clock, which is a pure function over a plain record, and the part of
// a campaign run (src/campaign/index.js) that works the gate by it.
//
// The gate (numbers in CONFIG.campaign.events.gate, the length in the level's event):
//
//   start     the use control held for rules.eventUseTime (1 s) at the control box, once. Standing
//             still does not start it: it cannot be undone (src/campaign/use.js)
//   the clock runs for `seconds` (60 s = steps x stepTime). Every stepTime (15 s) a step begins and
//             the gate opens stepWidth (2 m) wider: step 1 at 15 s, step 2 at 30 s, step 3 at 45 s,
//             and the last when the time is up. The leaves take `slide` seconds to travel a step;
//             bodies can walk the wider opening when they have arrived
//   the hold  begins with the clock: the director is told to hold (pacing.js, gateHold). It ends
//             when the time is up, or, from step passFrom (2) on, as soon as every living survivor
//             is beyond the gate. Before that step nothing ends it: somebody who slips through the
//             first opening is still in the hold. The motor runs on to the last step either way
//   notices   while the hold runs, the loudspeaker on its pole plays a notice every noticeEvery
//             (15 s), and each calls runners (the director adds them)
//   the loudspeaker  is a target: speaker.health (60). Shot out, it takes speaker.saves (15 s) off
//             the time that remains, once: the clock jumps on, and the gate with it. No notice is
//             played after that. Shot out before anybody touched the control box, the gate starts
//             with those seconds already gone
//   on a touch page (owner's decision E-7), while the hold runs and the loudspeaker plays, a thumb
//             can shoot it out: the target is also the square the HUD draws its bracket as, at
//             least touch.bracket (44) CSS pixels wide and high wherever the player stands in the
//             yard (src/campaign/targets.js says why the hit is taken on the screen); the page's
//             auto-fire takes it while the crosshair is in that square and the line is clear
//             (sight() below, which the touch part hands to the input layer); and one shot that
//             finds it takes at least speaker.touchLeast (20) of its health. A wall on the
//             shot's way stops the shot as ever (the gate's leaves are posts and bars and stop no
//             bullet, here as anywhere: src/campaign/level.js). On a mouse page none of this is:
//             the target is its box and a shot takes what the gun gives
//
// Every time here is simulation time: the clock is moved by the step of a run and by nothing
// else, so a pause, a hidden page or a slow frame changes none of it (design 6.6).
//
// What leaves the part (src/events.js): 'campaign:gate' {state: 'start' | 'step' | 'end' | 'open'},
// 'campaign:notice', 'campaign:speaker', 'campaign:door' for the gate's own steps; and
// snapshot(), which campaign.snapshot() carries as `gate`.
import { CONFIG } from '../config.js';
import { gateHold, gateSize } from './pacing.js';
import { withTargets, squareOn, rayThroughSquare } from './targets.js';

/** Seconds of slack on a boundary of the clock, so that 900 steps of a sixtieth are fifteen seconds. */
const SLACK = 1e-9;

// The look of the event's two signals (drawing only). The control box's button blinks while the
// motor runs; the beacon over the loudspeaker flashes while the hold runs, faster for a while
// after each notice. Seconds.
const BUTTON_BLINK = 0.25;
const BEACON_FLASH = 0.4;
const BEACON_FAST = 0.12;
const NOTICE_LASTS = 6;

/** The words on the control box's prompt (a key of src/lang/campaign.js). */
const VERB_START = 'campaign.use.gate';

/** Metres along the crosshair that the page's auto-fire is answered for (sight()): farther than any gun reaches in a yard. */
const SIGHT = 250;

/**
 * A gate's clock before anybody has touched the control box.
 * {state: 'idle' | 'running' | 'over', elapsed, seconds, step, hold, notices, speaker, saved, ended}
 *   elapsed   seconds of the clock that have run (with what the loudspeaker saved)
 *   step      the step the gate is at or sliding to: 0 (shut) to steps
 *   hold      the director holds
 *   notices   notices played
 *   speaker   the loudspeaker still plays
 *   saved     seconds the loudspeaker's end took off
 *   ended     why the hold ended: null | 'time' | 'passed'
 */
export function createGateClock(seconds = 0) {
  return resetGateClock({}, seconds);
}

export function resetGateClock(clock, seconds) {
  clock.state = 'idle';
  clock.elapsed = 0;
  clock.seconds = seconds;
  clock.step = 0;
  clock.hold = false;
  clock.notices = 0;
  clock.speaker = true;
  clock.saved = 0;
  clock.ended = null;
  return clock;
}

/** The control box was used. False when the gate was started before. */
export function startGate(clock) {
  if (clock.state !== 'idle') return false;
  clock.state = 'running';
  clock.hold = true;
  return true;
}

/** Seconds until the gate stands open. */
export function gateRemaining(clock) {
  return Math.max(0, clock.seconds - clock.elapsed);
}

/**
 * The loudspeaker is out: no notice after this, and `speaker.saves` seconds off the time that
 * remains, once. Returns the seconds taken off (0 when it was out before, or the gate is open).
 * @param {object} G  CONFIG.campaign.events.gate
 */
export function silenceSpeaker(G, clock) {
  if (!clock.speaker) return 0;
  clock.speaker = false;
  if (clock.state === 'over') return 0;
  const saved = Math.min(G.speaker.saves, gateRemaining(clock));
  clock.elapsed += saved;
  clock.saved = saved;
  return saved;
}

/**
 * One step of the clock.
 * @param {object} G      CONFIG.campaign.events.gate
 * @param {object} clock  a clock of createGateClock(); it is written
 * @param {number} dt
 * @param {boolean} beyond  every living survivor is beyond the gate
 * @returns {{step: number, notice: number, ended: string|null, open: boolean}}
 *   step: the step that began in this call (0: none). notice: the number of the notice played in
 *   this call (0: none). ended: why the hold ended in this call. open: the time ran out in this
 *   call. The object is reused by the next call.
 */
export function stepGateClock(G, clock, dt, beyond) {
  ticked.step = 0;
  ticked.notice = 0;
  ticked.ended = null;
  ticked.open = false;
  if (clock.state !== 'running') return ticked;
  if (dt > 0) clock.elapsed += dt;
  const up = clock.elapsed >= clock.seconds - SLACK;
  if (up) clock.elapsed = clock.seconds;
  const step = up ? G.steps : Math.min(G.steps - 1, Math.floor((clock.elapsed + SLACK) / G.stepTime));
  if (step > clock.step) { clock.step = step; ticked.step = step; }
  if (clock.hold) {
    if (up) clock.ended = 'time';
    else if (beyond && clock.step >= G.passFrom) clock.ended = 'passed';
    if (clock.ended) { clock.hold = false; ticked.ended = clock.ended; }
    // A notice at every noticeEvery, as long as the hold lasts: none in the step that ends it.
    else if (clock.speaker && (clock.notices + 1) * G.noticeEvery <= clock.elapsed + SLACK) {
      clock.notices += 1;
      ticked.notice = clock.notices;
    }
  }
  if (up) { clock.state = 'over'; ticked.open = true; }
  return ticked;
}
const ticked = { step: 0, notice: 0, ended: null, open: false };

/**
 * The part: the gate event of a chapter that has one (level.events, kind 'gate').
 *
 * @param {object} ctx   the shared context (events, player)
 * @param {object} host  the frame of the run; the part 'use' must stand before this one in the list
 * @returns the part {name: 'gate', build, enter, leave, step, snapshot} and, for other parts:
 *   hold      what the director has to know while the hold runs (pacing.js, `inputs.hold`), or null
 *   clock     the clock of the chapter being played (read it), or null
 *   start()   what the control box does: true when the gate started now
 *   speaker   the loudspeaker as a target: {alive, health, x, y, z}, or null
 *   mark      the point of the world the HUD's bracket stands on (the loudspeaker on its pole): {x, y, z}, or null
 *   wide      true while the loudspeaker's target is also its bracket's square on the screen: a
 *             touch page, the hold running, the loudspeaker playing and near enough for the
 *             bracket (hud.bracketWithin)
 *   square(out)  that square as the camera stands now, written into `out` ({x, y, size, depth},
 *             src/campaign/targets.js squareOn): true; false when `wide` is false or the page's
 *             size is not known
 *   sight(origin, dir)  for the page's auto-fire: how far along a line from the eye a shot would
 *             find the loudspeaker while `wide` is true (its square or its box, with no drum
 *             before it); -1 otherwise. Walls and the infected are the asker's to look for
 *   door      the id of the door the gate is, or null
 *   through() true when every living survivor is beyond the gate and it counts: the event is
 *             over, or the motor has reached the step from which passing ends the hold. The
 *             checkpoint behind the gate is written by it
 *   side      which side of the gate is beyond it: {alongX, sign, edge}: with a gate that lies along x, a body at z
 *             is beyond when (z - edge) * sign is more than its radius (along z: the same of x); or null
 *   Snapshot `gate`: {id, state ('none' in a chapter without a gate), hold, step, steps, door,
 *   sliding, elapsed, remaining, seconds, notices, ended, passable, saved,
 *   speaker {alive, health, wide}}: `step` is the clock's, `door` the step the leaves have reached;
 *   `wide` is the part's own (above): the HUD draws the bracket no smaller than touch.bracket by it.
 */
export function createGateEvent(ctx, host) {
  const G = CONFIG.campaign.events.gate;
  const rules = CONFIG.campaign.rules;
  const events = ctx.events;
  const player = ctx.player;
  const byChapter = new Map();        // chapter -> what build() made for it
  let now = null;                     // that, for the chapter being played
  const clock = createGateClock();
  let slide = -1;                     // seconds the leaves have been travelling to the next step; < 0: at rest
  let sinceNotice = Infinity;
  let button = null;                  // what the two signals were last told
  let beacon = null;
  // The bracket on a touch page (E-7). The page's size in CSS pixels is the size the HUD draws by: the
  // 'resize' event's, or, before the first one this part hears, the canvas's as a run is entered.
  const T = CONFIG.campaign.touch;
  const H = CONFIG.campaign.hud;
  const bracket = { size: H.bracketSize, min: T.bracket, max: Math.max(T.bracket, H.bracketMax) };
  const drawn = { x: 0, y: 0, size: 0, depth: 0 };
  let viewW = 0;
  let viewH = 0;

  /** The hold's numbers are those of a survivor alone: one walks alone, or the companions do not fight yet (host.solo). */
  const alone = () => (host.solo !== undefined ? !!host.solo : host.squad.length <= 1);

  function payload(state, more) {
    return {
      id: now.event.id, state, step: clock.step, steps: G.steps, elapsed: clock.elapsed, remaining: gateRemaining(clock),
      seconds: clock.seconds, ...more,
    };
  }

  /**
   * True when the whole body of the player and of every companion who is on their feet is on the
   * far side of the gate (a stand-in holds nobody up, and neither does a companion who is on the
   * ground or dead: H-5).
   */
  function beyond() {
    const side = now.side;
    for (const s of host.squad) {
      if (s.alive === false || s.standIn || (s.downed && s.pos !== player.pos)) continue;
      const r = s.radius || player.radius || 0;
      const across = side.alongX ? s.pos.z : s.pos.x;
      if ((across - side.edge) * side.sign < r) return false;
    }
    return true;
  }

  /**
   * A body is through the gate for good: every living survivor is beyond it, and either the
   * event is over or the motor has reached the step from which passing ends the hold. Not before
   * the control box was used: whoever stands there then did not come through the gate.
   */
  function through() {
    if (!now || clock.state === 'idle') return false;
    return (clock.state === 'over' || clock.step >= G.passFrom) && beyond();
  }

  function start() {
    if (!now || !host.playing || !startGate(clock)) return false;
    events.emit('campaign:gate', payload('start'));
    return true;
  }

  /** The loudspeaker's target is also its bracket's square on the screen (the part's `wide`). */
  function wideNow() {
    if (ctx.isTouch !== true || !now || !now.speaker || !now.mark || !host.playing) return false;
    if (!clock.hold || !now.speaker.alive) return false;
    const dx = now.mark.x - player.pos.x;
    const dz = now.mark.z - player.pos.z;
    return dx * dx + dz * dz <= H.bracketWithin * H.bracketWithin;
  }

  /** That square as the camera stands now, into `out`; false when there is none to speak of. */
  function square(out) {
    if (!wideNow() || !ctx.camera || !(viewW > 0) || !(viewH > 0)) return false;
    squareOn(ctx.camera, viewW / 2, viewH / 2, now.mark, bracket, out);
    return true;
  }

  /** The target's second shape (src/campaign/targets.js): where a ray passes through the square, or -1. */
  function throughSquare(origin, dir, maxDist) {
    if (!square(drawn)) return -1;
    const t = rayThroughSquare(ctx.camera, viewW / 2, viewH / 2, drawn, origin, dir);
    return t <= maxDist ? t : -1;
  }

  /** The least one shot takes from the loudspeaker now (src/campaign/targets.js): a thumb's three shots, or 0. */
  const leastNow = () => (wideNow() ? G.speaker.touchLeast : 0);

  function sight(origin, dir) {
    if (!wideNow()) return -1;
    const found = now.chapter.barrels.raycast(origin, dir, SIGHT);
    return found && found.barrel === now.speaker ? found.dist : -1;
  }

  function onSpeaker(target, amount) {
    if (!now || !host.playing) return;
    if (target.alive) {
      events.emit('campaign:speaker', { id: now.event.id, state: 'hit', health: target.health, saved: 0, amount });
      return;
    }
    const saved = silenceSpeaker(G, clock);
    events.emit('campaign:speaker', { id: now.event.id, state: 'out', health: 0, saved, amount });
  }

  function build(chapter) {
    const level = chapter.level;
    const event = level.events.find((e) => e.kind === 'gate' && e.door && level.doors[e.door]);
    if (!event) return;
    const door = level.doors[event.door];
    // Which side is "beyond": the one where the way goes on. Asked of the path field once.
    const alongX = door.axis === 'x';
    const [x0, z0, x1, z1] = door.r;
    const mid = alongX ? (x0 + x1) / 2 : (z0 + z1) / 2;
    const low = alongX ? z0 : x0;
    const high = alongX ? z1 : x1;
    const metresAt = (across) => (alongX ? chapter.fields.metresAt(mid, across) : chapter.fields.metresAt(across, mid));
    const before = metresAt(high + 2);
    const after = metresAt(low - 2);
    const sign = (after === null ? -Infinity : after) > (before === null ? -Infinity : before) ? -1 : 1;
    const made = { chapter, event, door, side: { alongX, sign, edge: sign < 0 ? low : high }, speaker: null, mark: null };

    const use = host.part('use');
    if (use) {
      use.offer({
        id: event.id, kind: 'event', x: event.x, z: event.z, time: rules.eventUseTime, still: false, verb: VERB_START,
        on: () => host.chapter === chapter && host.playing && clock.state === 'idle',
        done: start,
      }, chapter);
    }
    // The loudspeaker is found by a shot the way a drum is: the chapter's drum set answers for it.
    const box = chapter.world.targetBoxes && chapter.world.targetBoxes[event.id];
    if (box) {
      if (!chapter.barrels.addTarget) chapter.barrels = withTargets(chapter.barrels);
      made.speaker = chapter.barrels.addTarget({
        id: `${event.id}:speaker`, kind: 'speaker', box, health: G.speaker.health, hit: onSpeaker, wide: throughSquare, least: leastNow,
      });
      // Where the HUD's bracket stands (src/hud.js, speakerOf): the loudspeaker's place on its pole.
      if (event.speaker && event.speaker.at) made.mark = { x: event.speaker.at[0], y: event.speaker.height || 0, z: event.speaker.at[1] };
    }
    byChapter.set(chapter, made);
  }

  function signal(id, on) {
    if (id === 'gateButton') { if (button === on) return; button = on; }
    else { if (beacon === on) return; beacon = on; }
    now.chapter.world.setSignal(id, on);
  }

  function enter(chapter) {
    now = byChapter.get(chapter) || null;
    slide = -1;
    sinceNotice = Infinity;
    button = null;
    beacon = null;
    resetGateClock(clock, now ? now.event.seconds : 0);
    api.hold = null;
    api.clock = now ? clock : null;
    api.speaker = now ? now.speaker : null;
    api.mark = now ? now.mark : null;
    api.side = now ? now.side : null;
    if (!now) return;
    if (now.speaker) now.speaker.reset();
    if (!(viewW > 0)) readView();
    // The doors part has put the gate where the run begins: shut, or, for a run that starts at
    // the checkpoint behind it (owner's decision D-1; src/campaign/checkpoint.js), open all the
    // way. A gate that stands open has had its event: no hold, no notice, the loudspeaker plays
    // nothing, and the control box is not offered.
    if (now.door.step >= now.door.steps) { clock.state = 'over'; clock.step = G.steps; clock.elapsed = clock.seconds; clock.speaker = false; }
    signal('gateButton', clock.state === 'idle');
    signal('beacon', false);
  }

  function leave() {
    if (now) {
      now.chapter.world.setDoorTravel(now.door.id, 0);
      signal('gateButton', true);
      signal('beacon', false);
    }
    now = null;
    api.hold = null;
    api.clock = null;
    api.speaker = null;
    api.mark = null;
    api.side = null;
  }

  /** The page's size as a run is entered, where no 'resize' has said it yet: the canvas's, as main.js reads it. */
  function readView() {
    const canvas = ctx.canvas;
    const page = typeof window !== 'undefined' ? window : null;
    viewW = (canvas && canvas.clientWidth) || (page && page.innerWidth) || 0;
    viewH = (canvas && canvas.clientHeight) || (page && page.innerHeight) || 0;
  }
  events.on('resize', (e) => {
    if (!e || !(e.width > 0) || !(e.height > 0)) return;
    viewW = e.width;
    viewH = e.height;
  });
  // A shot has been resolved, all its pellets (src/weapons.js sends this after them): the next
  // pellet that finds the loudspeaker is the next shot's (src/campaign/targets.js, `least`).
  events.on('weapon:fire', () => {
    if (now && now.speaker && host.playing) now.chapter.barrels.shotOver();
  });

  /** The leaves follow the clock: one step at a time, `slide` seconds each; the colliders when they arrive. */
  function moveLeaves(dt) {
    const door = now.door;
    if (slide < 0 && door.step < clock.step) slide = 0;
    if (slide < 0) return;
    slide += dt;
    if (slide < G.slide) { now.chapter.world.setDoorTravel(door.id, slide / G.slide); return; }
    slide = -1;
    host.setDoor(door.id, door.step + 1);
    now.chapter.world.setDoorTravel(door.id, 0);
    events.emit('campaign:door', { id: door.id, kind: door.kind, step: door.step, open: door.step > 0 });
    if (door.step >= door.steps) events.emit('campaign:gate', payload('open'));
  }

  function showSignals() {
    const running = clock.state === 'running' || slide >= 0;
    signal('gateButton', clock.state === 'idle' ? true : running ? Math.floor(clock.elapsed / BUTTON_BLINK) % 2 === 0 : false);
    if (!clock.hold || !clock.speaker) { signal('beacon', false); return; }
    const period = sinceNotice < NOTICE_LASTS ? BEACON_FAST : BEACON_FLASH;
    signal('beacon', Math.floor(clock.elapsed / period) % 2 === 0);
  }

  function step(dt) {
    if (!now) return;
    const t = stepGateClock(G, clock, dt, clock.hold ? beyond() : false);
    sinceNotice += dt;
    if (t.step) events.emit('campaign:gate', payload('step'));
    if (t.notice) {
      sinceNotice = 0;
      events.emit('campaign:notice', { id: now.event.id, n: t.notice, runners: gateSize(CONFIG.campaign, alone()).notice, elapsed: clock.elapsed });
    }
    if (t.ended) events.emit('campaign:gate', payload('end', { why: t.ended }));
    api.hold = clock.hold
      ? gateHold(CONFIG.campaign, { solo: alone(), step: clock.step, elapsed: clock.elapsed, seconds: clock.seconds, notices: clock.notices })
      : null;
    if (clock.state !== 'idle') moveLeaves(dt);
    showSignals();
  }

  function snapshot() {
    if (!now) return { id: null, state: 'none' };
    const s = now.speaker;
    return {
      id: now.event.id, state: clock.state, hold: clock.hold, step: clock.step, steps: G.steps, door: now.door.step, sliding: slide >= 0,
      elapsed: clock.elapsed, remaining: gateRemaining(clock), seconds: clock.seconds, notices: clock.notices,
      ended: clock.ended, passable: clock.step >= G.passFrom, saved: clock.saved,
      speaker: s ? { alive: s.alive, health: s.health, wide: wideNow() } : null,
    };
  }

  const api = {
    name: 'gate', build, enter, leave, drop: (chapter) => byChapter.delete(chapter), step, snapshot, start, through, square, sight,
    hold: null, clock: null, speaker: null, mark: null, side: null,
    get wide() { return wideNow(); },
    /** The id of the door this chapter's gate is, or null. */
    get door() { return now ? now.door.id : null; },
  };
  return api;
}
