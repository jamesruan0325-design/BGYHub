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
//   the bus       the Route 13 bus of the yard (src/campaign/bus.js): its starter at every try, the
//                 engine that catches and then runs for as long as it runs, its door whenever that
//                 folds, and the way out. The engine is a held cue made of pieces, each coming up as
//                 the one before it goes; it stops where every held cue stops (a pause, a run that
//                 is over or left), and once the scene of the end is over it fades (S.bus.fade)
//   the heart     while the player is down the heartbeat is this part's: slow with a full bar,
//                 racing with an empty one. The wave game's rule (by health) is held off for
//                 that time, or a player with 1 health would hear it race from the first second
//   the Mole      while its heap travels something is heard digging, from where the heap is; the ground
//                 cracks where the ring opens, for as long as it stands open; it comes up with somebody or
//                 with nothing, snarls while it holds them, and squeals when it lets go
//                 (src/campaign/special/mole.js)
//   the gong      each stroke of the Gong-Beater that is near enough to be heard, from where it
//                 stands (src/campaign/special/gong.js). The next stroke damps the one before it,
//                 its death and a pause do so too
//   the film      a chapter that plays before a sheet has a sound of its own (src/campaign/filmsound.js):
//                 this part lends it its cues, its held slots and its beds, and leaves the bed to it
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
import { createFilmSound } from './filmsound.js';

/** The catalogue's sound of each of the companions' guns (CONFIG.campaign.squad.guns). */
export const GUN_SOUNDS = { smg: 'squadSmg', rifle: 'squadRifle', shotgun: 'squadShotgun' };

/**
 * @param {object} ctx   the shared context (events, player, audio once main.js has made it)
 * @param {object} host  the frame of the run; the parts 'road' and 'survivor' are read
 * @returns the part {name: 'sound', enter, leave, step, during, tell, mood, end, snapshot}. during(), tell(id, params,
 *   pos) and mood(bed, seconds): while the scene the run ends with is on. snapshot(): {open, bed,
 *   cues, peak, played, dropped, heart, held}: the sound system has the mode's sound open; the
 *   bed asked for; cues sounding now and the most at once in this run; cues played and left
 *   out; the part beats the heart; which held cues run ('work', 'motor', 'notice', 'hands',
 *   'warning', of the Mole 'dig', 'crack', 'hold', of the Lamp-Snuffer 'hook', and of the bus
 *   'engine'); guns {now, peak, played, dropped, own, live}: the voices the companions' guns hold
 *   now and the most they held in this run, their rounds played and left out, the most voices
 *   companions and cues held together, and the most one-shot voices of the whole pool that
 *   sounded at once in this run. In a chapter with a film also long, how many long voices sound and the most there
 *   were, and film, what is heard of it (src/campaign/filmsound.js)
 */
export function createSound(ctx, host) {
  const S = CONFIG.campaign.sound;
  const gong = CONFIG.campaign.specials.gong;
  const GONG_Y = 1.3;             // metres above the ground at which its gong hangs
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
  const held = { work: null, motor: null, notice: null, hands: null, warning: null, dig: null, crack: null, hold: null, hook: null, engine: null, helps: null };
  const SLOTS = Object.keys(held);
  const heap = { x: 0, y: 0.1, z: 0 };       // where the Mole's heap is now: what is heard of it follows it
  let rings = null;               // the handle of the gong's last stroke
  let bus = null;                 // the chapter's bus as the world has it, or null
  let runs = false;               // its engine runs
  let doorAt = 0;                 // how far its door was folded back a step ago, and the way it was moving
  let doorGoes = 0;
  const engine = { x: 0, y: S.bus.y, z: 0 };      // where the engine is heard from: it goes with the bus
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
   * lead: seconds of it that come before the part that `seconds` measures (a notice's chime). from: the share of
   * it that is done already.
   */
  function hold(slot, id, seconds, pos, lead = 0, from = 0) {
    drop(slot, 0.03);
    const left = seconds * (1 - from) + lead;
    const handle = cue(id, { seconds: from > 0 ? left : seconds, lead, from, chime: true }, pos);
    held[slot] = { handle, id, pos: pos || null, total: seconds, left };
  }

  const film = createFilmSound(ctx, host, { road: () => road, cue, hold, drop, random, bed: (name, seconds) => setBed(name, seconds) });

  /** A hand on the gong: what its last stroke left ringing dies away. */
  function damp(fade) {
    if (road && rings) road.stop(rings, fade);
    rings = null;
  }

  /** A pause: the held cues stop where they are. What is left of each waits for the game to go on. */
  function onPause() {
    damp(0.05);
    film.stop(0.05);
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
    const found = { chains: {}, gates: {}, boxes: {}, horns: {}, bus: null };
    for (const id of Object.keys(level.doors)) {
      const door = level.doors[id];
      if (door.chain) found.chains[id] = { x: door.chain.x, y: S.chainY, z: door.chain.z };
      if (door.kind === 'gate') found.gates[id] = { x: (door.r[0] + door.r[2]) / 2, y: S.gateY, z: (door.r[1] + door.r[3]) / 2 };
    }
    // The fuse boxes, and the heads of the lamps by their number in the level.
    found.fuses = Object.fromEntries((level.fuses || []).map((f) => [f.id, { x: f.x, y: S.chainY, z: f.z }]));
    found.lamps = (level.lamps || []).map((l) => ({ x: l.x, y: S.lampY, z: l.z }));
    for (const e of level.events) {
      found.boxes[e.id] = { x: e.x, y: S.chainY, z: e.z };
      if (e.door && found.gates[e.door]) found.gates[e.id] = found.gates[e.door];
      if (e.kind === 'bus') found.bus = { x: e.x, y: S.bus.y, z: e.z };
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
    for (const slot of SLOTS) drop(slot, slot === 'warning' || slot === 'engine' ? 0.1 : 0.04);
  }

  function heartOff() {
    down = false;
    if (road) road.holdHeart(false);
  }

  // ---- the bus --------------------------------------------------------------------------------------

  /** A sound of the engine that is held: it begins `after` seconds from now and comes up in `rise`. */
  function run(id, seconds, after, rise) {
    const handle = road ? road.cue(id, { seconds, lead: rise }, engine, after) : null;
    // (No voice to be had: asked for again in a second.)
    held.engine = { handle, id, pos: engine, total: seconds, left: handle ? seconds + after : 1 };
  }

  function onBus(p) {
    if (!bus) return;
    if (p.phase === 'try' && p.n < p.of) cue('busTry', { hope: (p.n - 1) / Math.max(1, p.of - 2) }, engine);
    else if (p.phase === 'catch') {
      cue('busCatch', null, engine);
      runs = true;
      run('busIdle', S.bus.piece, S.bus.under, S.bus.rise);
    }
  }

  /** Where the engine is now, and the door: whoever moves it, it is heard as it begins to fold. */
  function watchBus() {
    const at = bus.state;
    engine.x = at.x + S.bus.engine * Math.cos(at.ry);
    engine.z = at.z - S.bus.engine * Math.sin(at.ry);
    const goes = Math.sign(at.door - doorAt);
    doorAt = at.door;
    if (goes !== 0 && goes !== doorGoes) cue('busDoor', { open: goes > 0, seconds: CONFIG.campaign.bus.slide }, places.bus);
    doorGoes = goes;
  }

  /** The engine runs on: the next piece comes up as this one goes, and one that lost its voice is begun again. */
  function keepRunning() {
    const h = held.engine;
    if (h && h.left > S.bus.join && (!h.handle || road.sounds(h.handle))) return;
    run('busIdle', S.bus.piece, 0, S.bus.join);
  }

  /** One step of the scene the run ends with (src/campaign/busout.js, storeout.js): the run stands, and the bus goes. */
  function during() {
    if (!on) return;
    if (bus) watchBus();
    if (road) road.follow();
  }

  /** A sound of that scene. */
  function tell(id, params, pos) {
    if (on && ended) cue(id, params, pos);
  }
  function mood(name, seconds) {
    if (on && ended) setBed(name, seconds);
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
    if (p.kind === 'fuse') {
      if (p.state === 'begin') hold('work', 'fuseWork', CONFIG.campaign.rules.fuseTime, places.fuses[p.id]);
      else drop('work', 0.03);
      if (p.state === 'done') cue('fuseOn', null, places.fuses[p.id]);
      return;
    }
    if (p.kind !== 'chain') { film.ring(p); return; }
    if (p.state === 'begin') hold('work', 'shutterWork', CONFIG.campaign.rules.chainTime, places.chains[p.id]);
    else drop('work', 0.03);                  // broken off, or done: the door says the rest
  }

  /** The Lamp-Snuffer's hook is on a lamp until that lamp is out, or until it is shot down or pushed off. */
  function onLamp(p) {
    if (p.phase === 'strike') hold('hook', 'lampHook', CONFIG.campaign.specials.snuffer.strike, places.lamps[p.lamp]);
    else if (p.phase === 'lit') cue('lampLit', null, places.lamps[p.lamp]);
    else {
      drop('hook', 0.03);
      if (p.phase === 'out') cue('lampOut', null, places.lamps[p.lamp]);
    }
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
    // Behind a shutter that has come down the journey's own are gone, and what was still heard of them.
    if (!p.open) { for (const slot of ['dig', 'crack', 'hold', 'hook']) drop(slot, 0.1); damp(0.3); }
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

  const moleNow = () => { const three = host.part('specials'); return three && typeof three.alive === 'function' ? three.alive('mole') : null; };

  function onMole(p) {
    if (p.phase === 'dig') return;             // heard while the heap travels (step)
    if (p.phase === 'dead') { drop('hold', 0.03); drop('crack', 0.03); return; }
    const z = moleNow();
    if (p.phase === 'crack') { hold('crack', 'moleCrack', p.seconds, { x: p.x, y: 0.1, z: p.z }); return; }
    drop('crack', 0.02);
    const at = z ? { x: z.pos.x, y: 0.4, z: z.pos.z } : null;
    if (p.phase === 'hold') {
      cue('moleGrab', null, at);
      hold('hold', 'moleHold', p.seconds, at);
    } else if (p.phase === 'miss') cue('moleUp', null, at);
    else if (p.phase === 'free') {
      drop('hold', 0.03);
      cue('moleOff', { kick: p.by === 'kick' }, { x: p.x, y: 0.4, z: p.z });
    }
  }

  /** The digging goes on for as long as the heap travels, and stands where it is. */
  function listenToHeap() {
    const z = moleNow();
    const digs = !!z && !!z.mind && z.mind.own.phase === 'dig' && z.mind.heap > 0;
    if (!digs) { if (held.dig) drop('dig', 0.15); return; }
    heap.x = z.pos.x;
    heap.z = z.pos.z;
    if (!held.dig) hold('dig', 'moleDig', CONFIG.campaign.specials.mole.chase, heap);
  }

  function onGong(p) {
    if (p.phase === 'dead') { damp(0.04); return; }
    if (Math.hypot(p.x - player.pos.x, p.z - player.pos.z) > gong.heard) return;
    const at = { x: p.x, y: GONG_Y, z: p.z };
    if (p.phase === 'stroke') {
      damp(0.06);
      rings = cue(p.alarm ? 'gongAlarm' : 'gong', { hard: p.alarm === true }, at);
    } else if (p.phase === 'brass') cue('gongBrass', null, at);
    else if (p.phase === 'look') cue('gongLook', null, at);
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
    rings = null;
    down = false;
    runs = false;
    bus = null;
    bed = '';
    film.end();
    if (road) road.close();
    road = null;
  }

  function enter(chapter) {
    close();                                  // a restart enters again without leaving
    on = true;
    ended = false;
    places = placesOf(chapter.level);
    bus = places.bus && chapter.world ? chapter.world.bus : null;
    doorAt = bus ? bus.state.door : 0;
    doorGoes = 0;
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
      road.stats.peakLongs = 0;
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
    // (After the run's end the horde goes on behind the scene and the screens: nothing of the three is heard there.)
    for (const [name, fn] of [['mole', onMole], ['gong', onGong], ['lamp', onLamp]]) hear(`campaign:special:${name}`, (p) => { if (!ended) fn(p); });
    hear('campaign:bus', onBus);
    // The end screen is there: what was still to be heard of the bus goes with it down the road.
    hear('campaign:end', () => drop('engine', S.bus.fade));
    hear('weapon:trace', onRound);
    hear('campaign:squad:reload', onReload);
    film.begin(chapter);
    if (film.on) {
      hear('campaign:film', film.hear);
      hear('campaign:squad:say', (e) => film.say(e.who));
    }
    hear('game:pause', onPause);
    hear('game:resume', onResume);
    setBed(film.on ? 'field' : director && !director.resting ? director.state : 'room', S.roomIn);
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
    listenToHeap();
    if (bus) {
      watchBus();
      if (runs && road) keepRunning();
    }
    if (film.on) film.step(dt);
    else if (director) {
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

  /**
   * The run is over. Finished in the hall: the last shutter has closed on it, and nothing sounds after
   * that. Finished on the bus: it pulls out into the open night, and only the wind is left behind it.
   */
  function end(result) {
    ended = true;
    const leaves = !!(result && result.done && result.view === 'bus' && bus);
    letGo();
    film.end();
    damp(0.3);
    if (leaves) run('busLeave', CONFIG.campaign.bus.leave.time + S.bus.fade * 5, 0, 0);
    heartOff();
    setBed(result && result.done && !leaves ? 'shut' : 'none', S.cross);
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
      ...(film.on ? { long: { now: road && road.longs ? road.longs() : 0, peak: stats ? stats.peakLongs || 0 : 0 }, film: film.snapshot() } : null),
    };
  }

  return { name: 'sound', enter, leave, step, during, tell, mood, end, snapshot };
}
