// A part of a campaign run (src/campaign/index.js): what the mode sounds like (design 7.5). It
// hears the run's events and reads two of its parts, and asks the sound system for cues and for
// a bed (audio.road, src/audio.js, where every cue is built from oscillators and noise like the
// rest of the game's sound). It makes no sound itself and holds no audio node.
//
//   the bed       follows the director: the room's tube alone before the first shutter is up
//                 (road.resting), then Quiet, Dread, Tide, Lull and Hold, each crossing over to the
//                 next in CONFIG.campaign.sound.cross seconds. A finished run ends in silence; a
//                 failed one gives the night back to the wave game's music of a death
//   held cues     a sound that lasts as long as something is being done is started when it
//                 begins and stopped when it ends, whichever way: the chain and the sheet for
//                 as long as the ring fills, the gate's motor while the leaves slide, the hands
//                 on a medicine box, a notice until the loudspeaker is shot out, a tide's
//                 warning. The part counts each one's seconds in the game's time: a pause stops
//                 it, and what is left of it is taken up again when the game goes on
//   the heart     while the player is down the heartbeat is this part's: slow with a full bar,
//                 racing with an empty one. The wave game's rule (by health) is held off for
//                 that time, or a player with 1 health would hear it race from the first second
//   places        an event of the mode names a door, a chain or an event, not a place
//                 (b-interface, point 12): the places are read from the level when a run begins
//
// Nothing of the mode exists on a path of the wave game: the part subscribes to events when a run
// begins and takes every listener off again when the run is left, and the sound system makes the
// mode's nodes in open() and frees them in close(). Without sound (no Web Audio, or a context
// that failed) audio.road answers every call and does nothing.
//
// What varies from one cue to the next (which creak, where) comes from a generator of the part's
// own, so that a run draws the same numbers from the page's stream with sound and without.
import { CONFIG } from '../config.js';
import { lerp, mulberry32 } from '../mathutil.js';

/** The catalogue's sound of each of the companions' guns (CONFIG.campaign.squad.guns). */
export const GUN_SOUNDS = { smg: 'squadSmg', rifle: 'squadRifle', shotgun: 'squadShotgun' };

/**
 * @param {object} ctx   the shared context (events, player, audio once main.js has made it)
 * @param {object} host  the frame of the run; the parts 'road' and 'survivor' are read
 * @returns the part {name: 'sound', enter, leave, step, end, snapshot}. snapshot(): {open, bed,
 *   cues, peak, played, dropped, heart, held}: the sound system has the mode's sound open; the
 *   bed asked for; cues sounding now and the most at once in this run; cues played and left
 *   out; the part beats the heart; which held cues run ('work', 'motor', 'notice', 'hands',
 *   'warning'); guns {now, peak, played, dropped, own, live}: the voices the companions' guns
 *   hold now and the most they held in this run, their rounds played and left out, the most
 *   voices companions and cues held together, and the most one-shot voices of the whole pool
 *   that sounded at once in this run
 */
export function createSound(ctx, host) {
  const S = CONFIG.campaign.sound;
  const events = ctx.events;
  const player = ctx.player;
  const offs = [];                // what takes this run's listeners off the bus again
  const random = mulberry32(0x50bed);
  const dir = { x: 0, z: 0 };     // scratch: the way ahead from where the player stands
  const beat = { level: 1, tight: 0 };

  let road = null;                // audio.road while a run is on
  let on = false;
  let director = null;            // the road part's director: state, resting
  let survivor = null;
  let places = null;              // {chains: {door id: pos}, gates: {door id: pos}, boxes: {event id: pos}, horns: {event id: pos}}
  let bed = '';
  let ended = false;
  // The cues that are held until something ends, by what they are: null, or {handle, id, pos, total, left, voice}.
  const held = { work: null, motor: null, notice: null, hands: null, warning: null };
  const SLOTS = Object.keys(held);
  let down = false;
  let beatIn = 0;
  let creakIn = 0;
  let base = { peakCues: 0, played: 0, dropped: 0, guns: 0, gunsDropped: 0 };      // the sound system's counters when this run began

  const hear = (name, fn) => offs.push(events.on(name, (payload) => { if (on) fn(payload || {}); }));
  const cue = (id, params, pos) => (road ? road.cue(id, params || null, pos || null, 0) : null);

  /** Stop what a slot holds, over `fade` seconds, and forget it. */
  function drop(slot, fade) {
    const h = held[slot];
    if (!h) return;
    if (road && h.handle) road.stop(h.handle, fade || 0);
    held[slot] = null;
  }

  /**
   * Start a cue that lasts `seconds` and hold it in a slot, in place of what the slot held.
   * lead: seconds of it that come before the part that `seconds` measures (a notice's chime).
   */
  function hold(slot, id, seconds, pos, lead = 0) {
    drop(slot, 0.03);
    const handle = cue(id, { seconds, lead, from: 0, chime: true }, pos);
    held[slot] = { handle, id, pos: pos || null, total: seconds, left: seconds + lead };
  }

  /** A pause: the held cues stop where they are. What is left of each waits for the game to go on. */
  function onPause() {
    for (const slot of SLOTS) {
      const h = held[slot];
      if (!h) continue;
      if (road && h.handle) road.stop(h.handle, 0.05);
      h.handle = null;
    }
  }

  function onResume() {
    for (const slot of SLOTS) {
      const h = held[slot];
      if (!h || h.handle || h.left < 0.2) continue;
      const seconds = Math.min(h.left, h.total);
      h.handle = cue(h.id, { seconds, lead: 0, from: 1 - seconds / h.total, chime: false }, h.pos);
    }
  }

  /** Where the things an event names by id stand, from the level (y: the height they sound at). */
  function placesOf(level) {
    const found = { chains: {}, gates: {}, boxes: {}, horns: {} };
    for (const id of Object.keys(level.doors)) {
      const door = level.doors[id];
      if (door.chain) found.chains[id] = { x: door.chain.x, y: S.chainY, z: door.chain.z };
      if (door.kind === 'gate') found.gates[id] = { x: (door.r[0] + door.r[2]) / 2, y: S.gateY, z: (door.r[1] + door.r[3]) / 2 };
    }
    for (const e of level.events) {
      found.boxes[e.id] = { x: e.x, y: S.chainY, z: e.z };
      if (e.door && found.gates[e.door]) found.gates[e.id] = found.gates[e.door];
      if (e.speaker) found.horns[e.id] = { x: e.speaker.at[0], y: e.speaker.height, z: e.speaker.at[1] };
    }
    return found;
  }

  function setBed(name, seconds) {
    if (name === bed) return;
    bed = name;
    if (road) road.bed(name, seconds);
  }

  function letGo() {
    for (const slot of SLOTS) drop(slot, slot === 'warning' ? 0.1 : 0.04);
  }

  function heartOff() {
    down = false;
    if (road) road.holdHeart(false);
  }

  // ---- what the run's events sound like ------------------------------------------------------------

  /** The warning comes from the side the tide comes from: along the way, or back along it, as the listener stands. */
  function onTide(p) {
    const P = player.pos;
    const fields = host.chapter && host.chapter.fields;
    dir.x = 0;
    dir.z = -1;
    if (fields && fields.route) fields.route.sampleDir(P.x, P.z, dir);
    const sign = p.side === 'behind' ? -1 : 1;
    hold('warning', 'tideWarning', p.seconds > 0 ? p.seconds : CONFIG.campaign.director.tide.warn, {
      x: P.x + dir.x * sign * S.warnAt, y: S.wakeY, z: P.z + dir.z * sign * S.warnAt,
    });
  }

  function onRing(p) {
    if (p.kind !== 'chain') return;
    if (p.state === 'begin') hold('work', 'shutterWork', CONFIG.campaign.rules.chainTime, places.chains[p.id]);
    else drop('work', 0.03);                  // broken off, or done: the door says the rest
  }

  function onDoor(p) {
    if (p.kind === 'gate') {
      drop('motor', 0.03);
      // The last step ends with the gate's own 'open'; every one before it with a stop.
      const door = host.chapter ? host.chapter.level.doors[p.id] : null;
      if (!door || p.step < door.steps) cue('gateStop', null, places.gates[p.id]);
      return;
    }
    if (p.resumed) return;                    // nobody worked it: the run began beyond it
    drop('work', 0.03);
    cue(p.open ? 'shutterStop' : 'shutterClose', null, places.chains[p.id]);
  }

  function onGate(p) {
    if (p.state === 'start') cue('gateSwitch', null, places.boxes[p.id]);
    else if (p.state === 'step') hold('motor', 'gateMotor', CONFIG.campaign.events.gate.slide, places.gates[p.id]);
    else if (p.state === 'open') cue('gateOpen', null, places.gates[p.id]);
  }

  function onNotice(p) {
    hold('notice', 'notice', S.notice.seconds, places.horns[p.id], S.notice.lead);
  }

  function onSpeaker(p) {
    if (p.state === 'out') {
      drop('notice', 0);                      // in the middle of what it was saying, and silent from then on
      cue('speakerDie', null, places.horns[p.id]);
    } else {
      cue('speakerHit', null, places.horns[p.id]);
    }
  }

  function onHeal(p) {
    if (p.phase === 'start') hold('hands', 'healWork', p.seconds > 0 ? p.seconds : CONFIG.campaign.rules.box.time, null);
    else if (p.phase === 'refused') cue('dullTick');
    else {
      drop('hands', 0.03);
      if (p.phase === 'done') cue('healDone');
    }
  }

  function onDown() {
    down = true;
    beatIn = S.heart.first;
    if (road) road.holdHeart(true);
    cue('fall');
  }

  function onCheckpoint(p) {
    if (p.how === 'passed' && p.stored !== false) cue('checkpoint');
  }

  function onTake(p) {
    // A gun found sends the wave game's weapon:unlock, and sounds as a new weapon does there.
    if (p.kind !== 'gun') cue('take', { kind: p.kind });
  }

  function onWake(p) {
    cue('wakeStart', { type: p.type, pitch: 0.94 + 0.12 * random() }, { x: p.x, y: S.wakeY, z: p.z });
  }

  // A companion's gun (src/campaign/squadguns.js): every round it fires is told as the round's
  // streak, 'weapon:trace' with source 'squad', which names the gun, whose it is and the muzzle.
  // The sound is the gun's own, from that place; the sound system keeps the companions quieter
  // than the player's gun and to two voices each (audio.road.gun). A reload is one click.
  function onRound(p) {
    if (!p || p.source !== 'squad' || !road || !road.gun) return;
    const id = GUN_SOUNDS[p.weaponId];
    if (id) road.gun(p.index, id, p.from);
  }

  function onReload(p) {
    if (road && road.gun) road.gun(p.index, 'squadReload', p);
  }

  // ---- the part ------------------------------------------------------------------------------------

  function close() {
    for (const off of offs) off();
    offs.length = 0;
    on = false;
    for (const slot of SLOTS) held[slot] = null;       // close() below stops every cue there is
    down = false;
    bed = '';
    if (road) road.close();
    road = null;
  }

  function enter(chapter) {
    close();                                  // a restart enters again without leaving
    on = true;
    ended = false;
    places = placesOf(chapter.level);
    const roadPart = host.part('road');
    director = roadPart ? roadPart.director : null;
    survivor = host.part('survivor');
    creakIn = lerp(S.creak[0], S.creak[1], random());
    road = ctx.audio && ctx.audio.road ? ctx.audio.road : null;
    if (road) {
      road.open();
      base = { peakCues: road.stats.peakCues, played: road.stats.played, dropped: road.stats.dropped, guns: road.stats.gunsPlayed || 0, gunsDropped: road.stats.gunsDropped || 0 };
      road.stats.peakCues = 0;
      road.stats.peakGuns = 0;
      road.stats.peakOwn = 0;
      road.stats.peakLive = 0;
    }
    hear('campaign:tide', onTide);
    hear('campaign:ring', onRing);
    hear('campaign:door', onDoor);
    hear('campaign:gate', onGate);
    hear('campaign:notice', onNotice);
    hear('campaign:speaker', onSpeaker);
    hear('campaign:heal', onHeal);
    hear('campaign:full', () => cue('dullTick'));
    hear('campaign:down', onDown);
    hear('campaign:downhit', () => { beatIn = 0; });           // the heart jumps
    hear('campaign:stand', () => { heartOff(); cue('standUp'); });
    hear('campaign:dead', () => { heartOff(); cue('barOut'); });
    hear('campaign:checkpoint', onCheckpoint);
    hear('campaign:take', onTake);
    hear('campaign:wake', onWake);
    hear('weapon:trace', onRound);
    hear('campaign:squad:reload', onReload);
    hear('game:pause', onPause);
    hear('game:resume', onResume);
    setBed(director && !director.resting ? director.state : 'room', S.roomIn);
  }

  function leave() {
    close();
    places = null;
    director = null;
    survivor = null;
  }

  function step(dt) {
    if (!on || ended) return;
    for (const slot of SLOTS) {
      const h = held[slot];
      if (h && (h.left -= dt) <= 0) held[slot] = null;         // it has run its length
    }
    if (director) {
      const want = director.resting ? 'room' : director.state;
      if (want !== bed) setBed(want, want === 'lull' ? S.lullFade : S.cross);
    }
    if (down) {
      beatIn -= dt;
      if (beatIn <= 0) {
        const s = survivor ? survivor.snapshot() : null;
        const empty = s && s.barMax > 0 ? Math.min(1, Math.max(0, 1 - s.bar / s.barMax)) : 0;
        beatIn = lerp(S.heart.slow, S.heart.fast, empty);
        beat.level = lerp(S.heart.soft, S.heart.loud, empty);
        beat.tight = empty;
        cue('heartbeat', beat);
      }
    }
    if (bed === 'dread') {
      creakIn -= dt;
      if (creakIn <= 0) {
        creakIn = lerp(S.creak[0], S.creak[1], random());
        cue('roadCreak', { pitch: 0.55 + 0.4 * random(), pan: random() * 1.6 - 0.8 });
      }
    }
    if (road) road.follow();
  }

  /** The run is over. Finished: the last shutter has closed on it, and nothing sounds after that. */
  function end(result) {
    ended = true;
    letGo();
    heartOff();
    setBed(result && result.done ? 'shut' : 'none', S.cross);
  }

  function snapshot() {
    const stats = road ? road.stats : null;
    return {
      open: !!stats && stats.open, bed,
      cues: road ? road.count() : 0, peak: stats ? stats.peakCues : 0,
      played: stats ? stats.played - base.played : 0, dropped: stats ? stats.dropped - base.dropped : 0,
      heart: down, held: SLOTS.filter((slot) => held[slot]),
      guns: {
        now: road && road.guns ? road.guns() : 0, peak: stats ? stats.peakGuns || 0 : 0,
        played: stats ? (stats.gunsPlayed || 0) - base.guns : 0, dropped: stats ? (stats.gunsDropped || 0) - base.gunsDropped : 0,
        own: stats ? stats.peakOwn || 0 : 0, live: stats ? stats.peakLive || 0 : 0,
      },
    };
  }

  return { name: 'sound', enter, leave, step, end, snapshot };
}
