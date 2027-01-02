// The page of tools/sound-render.mjs: bundled with the game's own sound code (src/audio.js) and
// opened in headless Chromium, it renders sounds offline through the same builders the game
// plays them with, measures them and draws what they look like. The tool asks for one cue at a
// time and writes the files.
//
// How a sound is rendered. A cue is its builder into a gain that stands for the mix: the sound's
// own gain times the level of its bus (MIX_LEVELS), which is what reaches the master chain when
// the sound is heard at its source, with no distance and no reverb send. One offline context,
// three channels of the same performance:
//   0  that signal: peak, length, the band its energy lies in, the picture
//   1  the same K-weighted (the two filters of ITU-R BS.1770 with the standard's own numbers for
//      48 kHz: a +4 dB shelf above 1.7 kHz and a high-pass near 38 Hz): loudness. The tool first
//      reads a 997 Hz tone of known level through this graph and says what the measure makes of it
//   2  the same after the game's master chain at full volume (limiter, trim, soft clip): the WAV,
//      which is the cue as a player hears it alone
//
// The measures:
//   peak    highest sample of channel 0, dBFS (0 dBFS is a full-scale sine's peak before the master chain)
//   loud    the loudest momentary loudness: the K-weighted mean square over a 400 ms window, the
//           highest such window of the cue, as −0.691 + 10·log10, in LUFS. A cue shorter than
//           400 ms is measured with the silence that fills its window, as a meter would read it
//   punch   the same over 50 ms windows: how hard the loudest instant is
//   level   beds only: the K-weighted mean square over the whole steady render, in LUFS
//   length  seconds until the signal stays 60 dB under its peak
//   band    the frequencies below which 5 % and 95 % of the energy lie, and the centre of gravity
// Numbers are the mean of REPEATS performances (noise starts at a random point, the notice's
// voice is different every time); the peak is the highest of them. The first performance is
// the one that is written and drawn, with a seeded random stream, so that the files are the
// same from one run of the tool to the next: the same sound and the same picture. Not always the
// same bytes: the browser's renderer rounds a few samples of some sounds the other way (two
// runs, six sounds: 1, 2 and 24 samples of three WAVs one step of their sixteen bits apart, and
// 2 to 21 of a picture's 450 800 pixels one shade of 255 apart; the printed numbers were equal).
import {
  SOUNDS, VOICES, ROAD_BEDS, MIX_LEVELS, createRoadBed, createAmbientBed, createMasterChain, createAudio,
} from '../../src/audio.js';
import { CONFIG } from '../../src/config.js';
import { createEvents } from '../../src/events.js';
import { mulberry32 } from '../../src/mathutil.js';
import { createSound } from '../../src/campaign/sound.js';
import { STRAINS, pitchOf } from '../../src/campaign/filmtape.js';
import { createMinuteStage, FILM_SECONDS, FINALE_SECONDS, MINUTE_SECONDS, MINUTE_STEP } from './sound-minute.js';

const RATE = 48000;
const REPEATS = 4;
const random = Math.random;
const S = CONFIG.campaign.sound;

// ---- what there is to render --------------------------------------------------------------------

/** A catalogue sound at the level it reaches the master chain with. */
function cue(id, params) {
  const def = SOUNDS[id];
  return (ac, dest) => {
    const level = ac.createGain();
    level.gain.value = def.gain * MIX_LEVELS[def.bus];
    level.connect(dest);
    return def.build(ac, level, 0.02, params || def.demos[0]) + 0.02;
  };
}

/** A bed of the mode for `seconds`, alone or with as much of the night's own wind as it lets through. */
function bed(name, seconds, wind) {
  return (ac, dest) => {
    const bus = ac.createGain();
    bus.gain.value = MIX_LEVELS.roadBed;
    bus.connect(dest);
    createRoadBed(ac, bus).set(name, 0);
    if (wind && ROAD_BEDS[name].wind > 0) {
      const ambient = ac.createGain();
      ambient.gain.value = MIX_LEVELS.ambient * ROAD_BEDS[name].wind;
      ambient.connect(dest);
      createAmbientBed(ac, ambient);
    }
    return seconds;
  };
}

/** The beds one after another as the director would call them, each crossing over as the game does. */
function bedStates(ac, dest) {
  const bus = ac.createGain();
  bus.gain.value = MIX_LEVELS.roadBed;
  bus.connect(dest);
  const road = createRoadBed(ac, bus);
  road.set('room', 0);
  const plan = [[3, 'quiet', S.cross], [7, 'dread', S.cross], [12, 'tide', S.cross], [17, 'lull', S.lullFade], [24, 'hold', S.cross]];
  return { seconds: 31, at: plan.map(([t, name, cross]) => [t, () => road.set(name, cross)]) };
}

/** The heart of a player who is down while the bar runs from full to empty in `seconds`, as the part beats it. */
function heartDown(seconds) {
  const def = SOUNDS.heartbeat;
  return (ac, dest) => {
    const level = ac.createGain();
    level.gain.value = def.gain * MIX_LEVELS[def.bus];
    level.connect(dest);
    let t = S.heart.first;
    while (t < seconds) {
      const empty = Math.min(1, t / seconds);
      def.build(ac, level, t, { level: S.heart.soft + (S.heart.loud - S.heart.soft) * empty, tight: empty });
      t += S.heart.slow + (S.heart.fast - S.heart.slow) * empty;
    }
    return seconds + 0.4;
  };
}

/** A notice whose loudspeaker is shot out `at` seconds in: the voice ends as the game ends it, and the horn dies. */
function noticeShot(at) {
  return (ac, dest) => {
    const notice = SOUNDS.notice;
    const voice = ac.createGain();
    voice.gain.value = notice.gain * MIX_LEVELS[notice.bus];
    voice.connect(dest);
    notice.build(ac, voice, 0.02, { seconds: S.notice.seconds, lead: S.notice.lead });
    voice.gain.setTargetAtTime(0, at, 0.012);              // what audio.road.stop() does to a cue
    const die = SOUNDS.speakerDie;
    const level = ac.createGain();
    level.gain.value = die.gain * MIX_LEVELS[die.bus];
    level.connect(dest);
    die.build(ac, level, at, {});
    return S.notice.lead + S.notice.seconds + 0.2;
  };
}

/** A tide's warning heard from behind: what locate() does to a sound at the listener's back, 25 m off. */
function warningBehind(ac, dest) {
  const def = SOUNDS.tideWarning;
  const level = ac.createGain();
  level.gain.value = def.gain * MIX_LEVELS[def.bus] * (1 - 0.18);
  const back = ac.createBiquadFilter();
  back.type = 'lowpass';
  back.frequency.value = 1500;
  back.Q.value = 0.5;
  back.connect(level);
  level.connect(dest);
  return def.build(ac, back, 0.02, { seconds: CONFIG.campaign.director.tide.warn }) + 0.02;
}

/** A stroke of the gong as far off as it is heard: what locate() does to a sound `metres` ahead. */
function gongFar(metres) {
  return (ac, dest) => {
    const def = SOUNDS.gong;
    const x = (metres - def.near) / (def.far - def.near);
    const level = ac.createGain();
    level.gain.value = def.gain * MIX_LEVELS[def.bus] * Math.max(def.floor, (1 - x) * (1 - x) / (1 + 3 * x));
    const air = ac.createBiquadFilter();
    air.type = 'lowpass';
    air.frequency.value = 18000 * Math.exp(-metres / 24);
    air.Q.value = 0.5;
    air.connect(level);
    level.connect(dest);
    return def.build(ac, air, 0.02, { hard: false }) + 0.02;
  };
}

/**
 * A sound as it is heard from `metres` in front of the listener: what locate() does to it, for as many `seconds` of
 * it as are asked for (a sound that goes round has no end of its own). change: [[s, what is done to its sources]].
 */
function heardFrom(id, params, metres, seconds, change) {
  return (ac, dest) => {
    const def = SOUNDS[id];
    const x = def.far > 0 ? Math.min(1, Math.max(0, (metres - def.near) / (def.far - def.near))) : 0;
    const level = ac.createGain();
    level.gain.value = def.gain * MIX_LEVELS[def.bus] * Math.max(def.floor, (1 - x) * (1 - x) / (1 + 3 * x));
    level.connect(dest);
    let into = level;
    const cutoff = 18000 * Math.exp(-metres / def.air);
    if (cutoff < 16000) {
      into = ac.createBiquadFilter();
      into.type = 'lowpass';
      into.frequency.value = Math.max(700, cutoff);
      into.Q.value = 0.5;
      into.connect(level);
    }
    // (The tape's source is what the change is done to: it is caught as the builder makes it.)
    const made = [];
    const make = ac.createBufferSource;
    ac.createBufferSource = () => { const s = make.call(ac); made.push(s); return s; };
    const lasts = def.build(ac, into, 0.02, params);
    delete ac.createBufferSource;
    for (const [t, act] of change || []) for (const s of made) act(s, t);
    return Math.min(seconds || Infinity, lasts + 0.02);
  };
}

/** A strain that fails: the tell from 3 s on, the dark `lasts` later, as the sound part and audio.road do both. */
function sunk(lasts) {
  const turn = (rate, seconds) => (s, t) => {
    const from = rate === S.film.sink ? 1 : S.film.sink;
    s.playbackRate.setValueAtTime(from, t);
    s.playbackRate.linearRampToValueAtTime(rate, t + seconds);
  };
  return (ac, dest) => {
    const gate = ac.createGain();
    gate.gain.setValueAtTime(1, 0);
    gate.gain.setTargetAtTime(0, 3 + lasts, 0.05);
    gate.connect(dest);
    return heardFrom('filmTune', { strain: 'last' }, 20, 3 + lasts + 1.2, [[3, turn(S.film.sink, lasts)], [3 + lasts, turn(0.25, 0.35)]])(ac, gate);
  };
}

/** Several of these at once: [[scene, ...]]. As long as the longest, or `seconds`. */
const together = (scenes, seconds) => (ac, dest) => Math.min(seconds, Math.max(...scenes.map((scene) => scene(ac, dest))));

// How far it is, in the chapter's own level, from the sheet to where the bus stands, to the generator, and to a place before the audience.
const TO_BUS = 385;
const TO_GEN = 200;
const ON_GROUND = 18;
const WALK = pitchesOf('walk');
function pitchesOf(strain) {
  const names = new Set([STRAINS[strain].bow, STRAINS[strain].reed].join(' ').match(/[A-G]#?\d/g));
  return [...names].map(pitchOf).sort((a, b) => a - b).filter((hz, i, all) => i === 0 || hz / all[i - 1] > 1.09);
}

const WARN = CONFIG.campaign.director.tide.warn;
const A = 'the mode';
const W = 'the wave game';

/**
 * Everything the tool renders. kind: 'cue' (a sound with an end) or 'bed' (a steady one).
 * marks: frequencies the picture names on its right edge. role: what a check of the tool reads it as.
 */
const LIST = [
  { name: 'tide-warning', of: A, kind: 'cue', scene: cue('tideWarning', { seconds: WARN }), marks: [92.5, 138.75], role: 'warning', cueOf: 'tideWarning' },
  { name: 'tide-warning-behind', of: A, kind: 'cue', scene: warningBehind, role: 'warningBehind', cueOf: 'tideWarning' },
  { name: 'bed-room', of: A, kind: 'bed', scene: bed('room', 8, true), marks: [100] },
  { name: 'bed-quiet', of: A, kind: 'bed', scene: bed('quiet', 12, true), marks: [100] },
  { name: 'bed-dread', of: A, kind: 'bed', scene: bed('dread', 12, true), marks: [46, 100], role: 'dread' },
  { name: 'bed-tide', of: A, kind: 'bed', scene: bed('tide', 12, true), marks: [46, 640] },
  { name: 'bed-lull', of: A, kind: 'bed', scene: bed('lull', 12, true), marks: [100] },
  { name: 'bed-hold', of: A, kind: 'bed', scene: bed('hold', 12, true), marks: [46, 330] },
  { name: 'bed-dread-alone', of: A, kind: 'bed', scene: bed('dread', 8, false), marks: [46, 92] },
  { name: 'bed-states', of: A, kind: 'states', scene: bedStates, marks: [46, 100] },
  { name: 'road-creak', of: A, kind: 'cue', scene: cue('roadCreak', { pitch: 0.7 }) },
  { name: 'shutter-work', of: A, kind: 'cue', scene: cue('shutterWork', { seconds: CONFIG.campaign.rules.chainTime }) },
  { name: 'shutter-stop', of: A, kind: 'cue', scene: cue('shutterStop') },
  { name: 'shutter-close', of: A, kind: 'cue', scene: cue('shutterClose') },
  { name: 'gate-switch', of: A, kind: 'cue', scene: cue('gateSwitch') },
  { name: 'gate-motor', of: A, kind: 'cue', scene: cue('gateMotor', { seconds: CONFIG.campaign.events.gate.slide }), marks: [2350] },
  { name: 'gate-stop', of: A, kind: 'cue', scene: cue('gateStop') },
  { name: 'gate-open', of: A, kind: 'cue', scene: cue('gateOpen'), marks: [2350] },
  { name: 'bus-try-first', of: A, kind: 'cue', scene: cue('busTry', { hope: 0 }) },
  { name: 'bus-try-fourth', of: A, kind: 'cue', scene: cue('busTry', { hope: 1 }) },
  { name: 'bus-catch', of: A, kind: 'cue', scene: cue('busCatch') },
  { name: 'bus-idle', of: A, kind: 'cue', scene: cue('busIdle', { seconds: 6 }), marks: [27, 162] },
  { name: 'bus-door-opens', of: A, kind: 'cue', scene: cue('busDoor', { open: true }) },
  { name: 'bus-door-shuts', of: A, kind: 'cue', scene: cue('busDoor', { open: false }) },
  { name: 'bus-leave', of: A, kind: 'cue', scene: cue('busLeave', { seconds: CONFIG.campaign.bus.leave.time + 3 }) },
  { name: 'notice', of: A, kind: 'cue', scene: cue('notice', { seconds: S.notice.seconds, lead: S.notice.lead }), marks: [528, 660], role: 'notice' },
  { name: 'notice-shot-out', of: A, kind: 'cue', scene: noticeShot(S.notice.lead + 2.6), marks: [528, 660] },
  { name: 'speaker-hit', of: A, kind: 'cue', scene: cue('speakerHit') },
  { name: 'speaker-die', of: A, kind: 'cue', scene: cue('speakerDie') },
  { name: 'heal-work', of: A, kind: 'cue', scene: cue('healWork', { seconds: CONFIG.campaign.rules.box.time }) },
  { name: 'heal-done', of: A, kind: 'cue', scene: cue('healDone') },
  { name: 'dull-tick', of: A, kind: 'cue', scene: cue('dullTick') },
  { name: 'fall', of: A, kind: 'cue', scene: cue('fall') },
  { name: 'heart-down', of: A, kind: 'cue', scene: heartDown(10) },
  { name: 'stand-up', of: A, kind: 'cue', scene: cue('standUp') },
  { name: 'bar-out', of: A, kind: 'cue', scene: cue('barOut') },
  { name: 'checkpoint', of: A, kind: 'cue', scene: cue('checkpoint'), marks: [220, 329.63] },
  { name: 'take-box', of: A, kind: 'cue', scene: cue('take', { kind: 'box' }) },
  { name: 'take-ammo', of: A, kind: 'cue', scene: cue('take', { kind: 'ammo' }) },
  { name: 'take-grenade', of: A, kind: 'cue', scene: cue('take', { kind: 'grenade' }) },
  { name: 'mole-dig', of: A, kind: 'cue', scene: cue('moleDig', { seconds: 4 }) },
  { name: 'mole-crack', of: A, kind: 'cue', scene: cue('moleCrack', { seconds: CONFIG.campaign.specials.mole.crack }) },
  { name: 'mole-grab', of: A, kind: 'cue', scene: cue('moleGrab') },
  { name: 'mole-up', of: A, kind: 'cue', scene: cue('moleUp') },
  { name: 'mole-hold', of: A, kind: 'cue', scene: cue('moleHold', { seconds: 4 }) },
  { name: 'mole-kick', of: A, kind: 'cue', scene: cue('moleOff', { kick: true }) },
  { name: 'mole-off', of: A, kind: 'cue', scene: cue('moleOff', { kick: false }) },
  ...Object.keys(VOICES).filter((type) => type !== 'boss').map((type) => (
    { name: `wake-${type}`, of: A, kind: 'cue', scene: cue('wakeStart', { type, pitch: 1 }) }
  )),
  { name: 'gong', of: A, kind: 'cue', scene: cue('gong'), marks: [180, 266, 364] },
  { name: 'gong-far', of: A, kind: 'cue', scene: gongFar(CONFIG.campaign.specials.gong.heard), marks: [180, 266, 364] },
  { name: 'gong-alarm', of: A, kind: 'cue', scene: cue('gongAlarm'), marks: [180, 266, 364] },
  { name: 'gong-brass', of: A, kind: 'cue', scene: cue('gongBrass'), marks: [488, 972] },
  { name: 'gong-look', of: A, kind: 'cue', scene: cue('gongLook') },
  { name: 'wave-pistol', of: W, kind: 'cue', scene: cue('pistol', { pitch: 1 }), role: 'pistol' },
  { name: 'wave-groan', of: W, kind: 'cue', scene: cue('groan') },
  { name: 'wave-start', of: W, kind: 'cue', scene: cue('waveStart', { boss: false }) },
  // The Lamp-Snuffer's hook at a lamp, the lamp that breaks, and the fuse box that lights them again.
  { name: 'lamp-hook', of: A, kind: 'cue', scene: cue('lampHook', { seconds: CONFIG.campaign.specials.snuffer.strike }), marks: [100] },
  { name: 'lamp-out', of: A, kind: 'cue', scene: cue('lampOut') },
  { name: 'fuse-work', of: A, kind: 'cue', scene: cue('fuseWork', { seconds: CONFIG.campaign.rules.fuseTime }), marks: [100] },
  { name: 'fuse-on', of: A, kind: 'cue', scene: cue('fuseOn'), marks: [100] },
  { name: 'lamp-lit', of: A, kind: 'cue', scene: cue('lampLit'), marks: [100, 880] },
  // The chapter that plays before a sheet. What has a place is measured at it, and at the places it is heard from.
  { name: 'film-walk', of: A, kind: 'cue', scene: heardFrom('filmTune', { strain: 'walk' }, ON_GROUND), marks: WALK, role: 'tune' },
  { name: 'film-walk-again', of: A, kind: 'cue', scene: heardFrom('filmTune', { strain: 'walk2' }, ON_GROUND), marks: WALK, role: 'horn' },
  { name: 'film-wolves', of: A, kind: 'cue', scene: heardFrom('filmTune', { strain: 'fire' }, ON_GROUND), marks: pitchesOf('fire'), role: 'horn' },
  { name: 'film-ferry', of: A, kind: 'cue', scene: heardFrom('filmTune', { strain: 'ferry' }, ON_GROUND), marks: pitchesOf('ferry'), role: 'horn' },
  { name: 'film-rain', of: A, kind: 'cue', scene: heardFrom('filmTune', { strain: 'rain' }, ON_GROUND), marks: pitchesOf('rain'), role: 'horn' },
  { name: 'film-rest', of: A, kind: 'cue', scene: heardFrom('filmTune', { strain: 'rest' }, ON_GROUND), marks: pitchesOf('rest'), role: 'horn' },
  { name: 'film-bridge', of: A, kind: 'cue', scene: heardFrom('filmTune', { strain: 'bridge' }, ON_GROUND), marks: pitchesOf('bridge'), role: 'horn' },
  { name: 'film-title', of: A, kind: 'cue', scene: heardFrom('filmTune', { strain: 'title' }, ON_GROUND), marks: pitchesOf('title'), role: 'horn' },
  { name: 'film-last', of: A, kind: 'cue', scene: heardFrom('filmTune', { strain: 'last' }, ON_GROUND), marks: pitchesOf('last'), role: 'horn' },
  { name: 'film-walk-gen', of: A, kind: 'cue', scene: heardFrom('filmTune', { strain: 'walk' }, TO_GEN), marks: WALK },
  { name: 'film-walk-bus', of: A, kind: 'cue', scene: heardFrom('filmTune', { strain: 'walk' }, TO_BUS), marks: WALK, role: 'tuneFar' },
  { name: 'film-fails', of: A, kind: 'cue', scene: sunk(CONFIG.campaign.film.tell.ground), marks: pitchesOf('last'), role: 'sinks' },
  { name: 'film-shot', of: A, kind: 'cue', scene: heardFrom('filmShot', {}, ON_GROUND), role: 'filmShot' },
  { name: 'film-shot-bus', of: A, kind: 'cue', scene: heardFrom('filmShot', {}, TO_BUS) },
  { name: 'film-tone', of: A, kind: 'cue', scene: heardFrom('filmTone', {}, ON_GROUND), marks: [830] },
  { name: 'film-tone-last', of: A, kind: 'cue', scene: heardFrom('filmTone', { last: true }, ON_GROUND), marks: [1245] },
  { name: 'crickets', of: A, kind: 'cue', scene: heardFrom('crickets', { tape: 'crickets' }, 0, 9) },
  { name: 'gen-run', of: A, kind: 'cue', scene: heardFrom('genRun', { tape: 'diesel' }, 4, 6) },
  { name: 'gen-cough', of: A, kind: 'cue', scene: heardFrom('genCough', { seconds: CONFIG.campaign.film.tell.road }, 5) },
  { name: 'gen-work', of: A, kind: 'cue', scene: heardFrom('genWork', { seconds: CONFIG.campaign.film.gen.time }, 1.5) },
  { name: 'gen-catch', of: A, kind: 'cue', scene: heardFrom('genCatch', {}, 1.5) },
  { name: 'projector', of: A, kind: 'cue', scene: heardFrom('projector', { tape: 'projector' }, 1.5, 5) },
  { name: 'projector-flap', of: A, kind: 'cue', scene: heardFrom('projector', { tape: 'flap' }, 1.5, 5) },
  { name: 'reel-work', of: A, kind: 'cue', scene: heardFrom('reelWork', { seconds: CONFIG.campaign.film.change.time }, 1.5) },
  { name: 'crowd-turn', of: A, kind: 'cue', scene: heardFrom('crowdTurn', { n: 6 }, 12) },
  { name: 'last-groan-walker', of: A, kind: 'cue', scene: heardFrom('lastGroan', { type: 'walker' }, 8) },
  { name: 'last-groan-runner', of: A, kind: 'cue', scene: heardFrom('lastGroan', { type: 'runner' }, 8) },
  { name: 'near-breath', of: A, kind: 'cue', scene: heardFrom('nearBreath', {}, 1.7) },
  { name: 'own-breath', of: A, kind: 'cue', scene: cue('ownBreath') },
  { name: 'shed-hands', of: A, kind: 'cue', scene: heardFrom('shedHands', { n: 4, pitch: 1 }, 2) },
  { name: 'shed-turn', of: A, kind: 'cue', scene: heardFrom('shedTurn', { n: 5 }, 4) },
  { name: 'leaves', of: A, kind: 'cue', scene: cue('leaves', { pitch: 1 }) },
  { name: 'store-door-line', of: A, kind: 'cue', scene: heardFrom('storeDoor', { share: 'line' }, 5) },
  { name: 'store-door-hand', of: A, kind: 'cue', scene: heardFrom('storeDoor', { share: 'hand' }, 5) },
  { name: 'store-door-open', of: A, kind: 'cue', scene: heardFrom('storeDoor', { share: 'open', seconds: S.film.roll }, 5) },
  { name: 'knock', of: A, kind: 'cue', scene: cue('knock', { n: 4 }) },
  { name: 'voice', of: A, kind: 'cue', scene: cue('voice', { n: 5, pitch: 1 }) },
  { name: 'voice-wall', of: A, kind: 'cue', scene: cue('voice', { n: 4, pitch: 0.86, wall: true }) },
  { name: 'lamp-oil', of: A, kind: 'cue', scene: cue('lampOil') },
  { name: 'bed-field', of: A, kind: 'bed', scene: bed('field', 12, true) },
  { name: 'bed-indoors', of: A, kind: 'bed', scene: bed('indoors', 12, true), marks: [100] },
  { name: 'bed-night', of: A, kind: 'bed', scene: bed('night', 12, true), marks: [46, 640] },
  // What the two states of the road sound like where the bus stands: everything that is always there, with nobody near.
  { name: 'road-light', of: A, kind: 'bed', scene: together([bed('field', 14, true), heardFrom('crickets', { tape: 'crickets' }, 0, 14), heardFrom('filmTune', { strain: 'walk' }, TO_BUS)], 14), role: 'light' },
  { name: 'road-light-no-tune', of: A, kind: 'bed', scene: together([bed('field', 14, true), heardFrom('crickets', { tape: 'crickets' }, 0, 14)], 14), role: 'lightAlone' },
  { name: 'road-dark', of: A, kind: 'bed', scene: bed('night', 14, true), role: 'dark' },
  // The other guns are measured for the loudest shot there is; they are not written or drawn.
  ...['shotgun', 'rifle', 'smg', 'sniper', 'launcher'].map((id) => (
    { name: `gun-${id}`, of: W, kind: 'cue', scene: cue(id, { pitch: 1 }), role: 'gun', quiet: true }
  )),
];

// ---- rendering ------------------------------------------------------------------------------------

// The K weighting of ITU-R BS.1770 as the standard gives it for 48 kHz: a shelf that lifts the
// highs by 4 dB, then a high-pass at 38 Hz. Feedforward and feedback coefficients of each.
const K_SHELF = [[1.53512485958697, -2.69169618940638, 1.19839281085285], [1, -1.69065929318241, 0.73248077421585]];
const K_HIGHPASS = [[1, -2, 1], [1, -1.99004745483398, 0.99007225036621]];

async function perform(item, seed) {
  Math.random = mulberry32(seed);
  try {
    // A first pass on a context that renders nothing tells how long the sound is.
    const probe = new OfflineAudioContext(1, 1024, RATE);
    const sized = item.scene(probe, probe.createGain());
    const seconds = (typeof sized === 'number' ? sized : sized.seconds) + (item.kind === 'cue' ? 0.35 : 0);

    Math.random = mulberry32(seed);
    const ac = new OfflineAudioContext(3, Math.ceil(RATE * seconds), RATE);
    const merger = ac.createChannelMerger(3);
    merger.connect(ac.destination);
    const mix = ac.createGain();
    mix.connect(merger, 0, 0);
    const shelf = ac.createIIRFilter(K_SHELF[0], K_SHELF[1]);
    const highpass = ac.createIIRFilter(K_HIGHPASS[0], K_HIGHPASS[1]);
    mix.connect(shelf);
    shelf.connect(highpass);
    highpass.connect(merger, 0, 1);
    const heard = ac.createGain();
    heard.connect(merger, 0, 2);
    const chain = createMasterChain(ac, heard);
    chain.master.gain.value = 1;
    mix.connect(chain.master);

    const made = item.scene(ac, mix);
    if (typeof made !== 'number') {
      for (const [t, change] of made.at) ac.suspend(t).then(() => { change(); ac.resume(); });
    }
    const buffer = await ac.startRendering();
    return { seconds, dry: buffer.getChannelData(0), weighted: buffer.getChannelData(1), heard: buffer.getChannelData(2) };
  } finally {
    Math.random = random;
  }
}

function peakOf(x) {
  let peak = 0;
  for (let i = 0; i < x.length; i++) { const a = Math.abs(x[i]); if (a > peak) peak = a; }
  return peak;
}

/** The highest mean square of any window of n samples. */
function windowMax(x, n) {
  let acc = 0;
  let best = 0;
  const size = Math.min(n, x.length);
  for (let i = 0; i < x.length; i++) {
    acc += x[i] * x[i];
    if (i >= size) acc -= x[i - size] * x[i - size];
    if (i >= size - 1 && acc / n > best) best = acc / n;
  }
  return best;
}

function meanSquare(x, from, to) {
  let acc = 0;
  for (let i = from; i < to; i++) acc += x[i] * x[i];
  return acc / Math.max(1, to - from);
}

const db = (v) => (v > 0 ? 20 * Math.log10(v) : -200);
const lufs = (ms) => (ms > 0 ? -0.691 + 10 * Math.log10(ms) : -200);

/**
 * The measure, measured: a 997 Hz sine of peak 0.1 through the same graph. The loudness standard
 * reads such a tone in one channel at -3.01 LUFS for full scale, so -23.01 here; the peak is -20.
 */
async function calibrate() {
  const tone = {
    kind: 'bed',
    scene(ac, dest) {
      const osc = ac.createOscillator();
      osc.frequency.value = 997;
      const gain = ac.createGain();
      gain.gain.value = 0.1;
      osc.connect(gain);
      gain.connect(dest);
      osc.start(0);
      return 2;
    },
  };
  const take = await perform(tone, 1);
  const from = Math.floor(RATE * 0.5);
  return {
    peak: +db(peakOf(take.dry.subarray(from))).toFixed(2),
    level: +lufs(meanSquare(take.weighted, from, take.weighted.length)).toFixed(2),
    loud: +lufs(windowMax(take.weighted.subarray(from), Math.round(RATE * 0.4))).toFixed(2),
    punch: +lufs(windowMax(take.weighted.subarray(from), Math.round(RATE * 0.05))).toFixed(2),
    expected: { peak: -20, level: -23.01 },
  };
}

// ---- a spectrum ------------------------------------------------------------------------------------

/** In-place radix-2 FFT of real and imaginary parts. */
function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { const a = re[i]; re[i] = re[j]; re[j] = a; const b = im[i]; im[i] = im[j]; im[j] = b; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = -2 * Math.PI / len;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const ur = re[i + k];
        const ui = im[i + k];
        const vr = re[i + k + len / 2] * cr - im[i + k + len / 2] * ci;
        const vi = re[i + k + len / 2] * ci + im[i + k + len / 2] * cr;
        re[i + k] = ur + vr;
        im[i + k] = ui + vi;
        re[i + k + len / 2] = ur - vr;
        im[i + k + len / 2] = ui - vi;
        const nr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = nr;
      }
    }
  }
}

/**
 * Power spectrum of the samples of x from `start` on, under a Hann window: n of them, or only
 * the first `taken` with nothing after them up to n (a short moment read on a fine scale).
 */
function spectrumAt(x, start, n, taken = n) {
  const re = new Float32Array(n);
  const im = new Float32Array(n);
  for (let i = 0; i < taken; i++) {
    const s = start + i;
    re[i] = s >= 0 && s < x.length ? x[s] * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / (taken - 1))) : 0;
  }
  fft(re, im);
  const power = new Float32Array(n / 2);
  for (let i = 0; i < n / 2; i++) power[i] = re[i] * re[i] + im[i] * im[i];
  return power;
}

/** The frequency of the strongest partial between lo and hi Hz in the samples from `start`, between bins by a parabola. */
function strongest(x, start, n, lo, hi, taken = n) {
  const power = spectrumAt(x, start, n, taken);
  const hz = RATE / n;
  let best = Math.max(1, Math.floor(lo / hz));
  for (let i = best; i <= Math.min(n / 2 - 2, Math.ceil(hi / hz)); i++) if (power[i] > power[best]) best = i;
  const a = Math.log(power[best - 1] + 1e-30);
  const b = Math.log(power[best] + 1e-30);
  const c = Math.log(power[best + 1] + 1e-30);
  const shift = a - 2 * b + c !== 0 ? 0.5 * (a - c) / (a - 2 * b + c) : 0;
  return (best + shift) * hz;
}

/** Short-time spectra of x: frames of n samples every `hop`. */
function stft(x, n, hop) {
  const frames = [];
  for (let start = -n / 2; start + n / 2 < x.length; start += hop) frames.push(spectrumAt(x, start, n));
  return frames;
}

/** Below which frequencies 5 % and 95 % of the energy lie, and its centre of gravity. */
function bandOf(frames, n) {
  const sum = new Float64Array(n / 2);
  for (const f of frames) for (let i = 1; i < n / 2; i++) sum[i] += f[i];
  let total = 0;
  let moment = 0;
  const hz = RATE / n;
  for (let i = 1; i < n / 2; i++) { total += sum[i]; moment += sum[i] * i * hz; }
  let acc = 0;
  let low = 0;
  let high = 0;
  for (let i = 1; i < n / 2; i++) {
    acc += sum[i];
    if (!low && acc >= total * 0.05) low = i * hz;
    if (!high && acc >= total * 0.95) { high = i * hz; break; }
  }
  return { low: Math.round(low), high: Math.round(high), centre: Math.round(total > 0 ? moment / total : 0) };
}

// ---- the picture -----------------------------------------------------------------------------------

const F_LOW = 30;
const F_HIGH = 16000;
const FLOOR_DB = -84;
// From silence to the loudest point: black, violet, red, orange, pale yellow.
const PALETTE = [[0, 0, 0, 4], [0.25, 60, 15, 110], [0.5, 170, 40, 95], [0.75, 245, 125, 30], [1, 252, 250, 190]];

function shade(v, out, at) {
  let k = 1;
  while (k < PALETTE.length - 1 && v > PALETTE[k][0]) k++;
  const a = PALETTE[k - 1];
  const b = PALETTE[k];
  const u = Math.min(1, Math.max(0, (v - a[0]) / (b[0] - a[0])));
  out[at] = a[1] + (b[1] - a[1]) * u;
  out[at + 1] = a[2] + (b[2] - a[2]) * u;
  out[at + 2] = a[3] + (b[3] - a[3]) * u;
  out[at + 3] = 255;
}

/**
 * Draw the spectrogram of a performance: time left to right, frequency on a logarithmic axis
 * from 30 Hz to 16 kHz, 84 dB from black to the loudest point of this sound.
 * @returns the PNG as base64
 */
function draw(item, x, seconds, frames, n, hop, title) {
  const width = 980;
  const height = 460;
  const left = 58;
  const right = 62;
  const top = 34;
  const bottom = 36;
  const w = width - left - right;
  const h = height - top - bottom;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const g = canvas.getContext('2d');
  g.fillStyle = '#101014';
  g.fillRect(0, 0, width, height);

  let max = 1e-30;
  for (const f of frames) for (let i = 1; i < f.length; i++) if (f[i] > max) max = f[i];
  const image = g.createImageData(w, h);
  const hz = RATE / n;
  for (let px = 0; px < w; px++) {
    const t = (px + 0.5) / w * seconds;
    const frame = frames[Math.min(frames.length - 1, Math.max(0, Math.round(t * RATE / hop)))];
    for (let py = 0; py < h; py++) {
      const f0 = F_LOW * Math.pow(F_HIGH / F_LOW, (h - py - 1) / h);
      const f1 = F_LOW * Math.pow(F_HIGH / F_LOW, (h - py) / h);
      const b0 = f0 / hz;
      const b1 = f1 / hz;
      let p = 0;
      if (b1 - b0 < 1) {                     // below a bin's width: between the two bins it lies in
        const i = Math.min(frame.length - 2, Math.floor((b0 + b1) / 2));
        const u = (b0 + b1) / 2 - i;
        p = frame[i] * (1 - u) + frame[i + 1] * u;
      } else {
        for (let i = Math.floor(b0); i <= Math.min(frame.length - 1, Math.ceil(b1)); i++) if (frame[i] > p) p = frame[i];
      }
      const level = 10 * Math.log10(p / max + 1e-30);
      shade(1 - level / FLOOR_DB, image.data, (py * w + px) * 4);
    }
  }
  g.putImageData(image, left, top);

  g.font = '12px sans-serif';
  g.fillStyle = '#c8c8d0';
  g.strokeStyle = '#c8c8d0';
  g.textBaseline = 'middle';
  g.textAlign = 'right';
  const yOf = (f) => top + h - h * Math.log(f / F_LOW) / Math.log(F_HIGH / F_LOW);
  for (const f of [50, 100, 200, 500, 1000, 2000, 5000, 10000]) {
    const y = yOf(f);
    g.fillRect(left - 5, y, 5, 1);
    g.fillText(f >= 1000 ? `${f / 1000} kHz` : `${f} Hz`, left - 8, y);
  }
  g.textAlign = 'left';
  g.fillStyle = '#7fe0ff';
  for (const f of item.marks || []) {
    const y = yOf(f);
    g.fillRect(left + w, y, 7, 1);
    g.fillText(`${Math.round(f * 10) / 10}`, left + w + 10, y);
  }
  g.fillStyle = '#c8c8d0';
  g.textAlign = 'center';
  g.textBaseline = 'top';
  const every = seconds > 20 ? 5 : seconds > 6 ? 1 : seconds > 2.5 ? 0.5 : seconds > 0.8 ? 0.1 : 0.05;
  for (let k = 0; k * every <= seconds + 1e-9; k++) {
    const t = k * every;
    const xAt = left + t / seconds * w;
    g.fillRect(xAt, top + h, 1, 5);
    if (every >= 0.5 || k % 2 === 0) g.fillText(`${Math.round(t * 100) / 100}`, xAt, top + h + 8);
  }
  g.textAlign = 'right';
  g.fillText('s', left + w + 14, top + h + 8);
  g.textAlign = 'left';
  g.textBaseline = 'alphabetic';
  g.font = 'bold 14px sans-serif';
  g.fillStyle = '#ffffff';
  g.fillText(item.name, left, 21);
  const named = g.measureText(item.name).width;
  g.font = '12px sans-serif';
  g.fillStyle = '#c8c8d0';
  g.fillText(title, left + named + 16, 21);
  return canvas.toDataURL('image/png').split(',')[1];
}

// ---- files -----------------------------------------------------------------------------------------

function base64(bytes) {
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(text);
}

/** 16-bit PCM WAV of one or two channels, as base64. */
function wav(channels) {
  const n = channels[0].length;
  const count = channels.length;
  const bytes = new Uint8Array(44 + n * count * 2);
  const view = new DataView(bytes.buffer);
  const text = (at, s) => { for (let i = 0; i < s.length; i++) bytes[at + i] = s.charCodeAt(i); };
  text(0, 'RIFF');
  view.setUint32(4, 36 + n * count * 2, true);
  text(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, count, true);
  view.setUint32(24, RATE, true);
  view.setUint32(28, RATE * count * 2, true);
  view.setUint16(32, count * 2, true);
  view.setUint16(34, 16, true);
  text(36, 'data');
  view.setUint32(40, n * count * 2, true);
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < count; c++) {
      const v = Math.max(-1, Math.min(1, channels[c][i]));
      view.setInt16(44 + (i * count + c) * 2, Math.round(v * 32767), true);
    }
  }
  return base64(bytes);
}

// ---- what a sound is, in numbers -------------------------------------------------------------------

/** Facts the tool prints beside a cue so that what its picture shows is also written down. */
function factsOf(item, x) {
  if (item.role === 'notice') {
    // The two chime notes: the strongest partial between 400 and 800 Hz in each note's first third of a second.
    const first = strongest(x, Math.round(0.05 * RATE), 16384, 400, 800);
    const second = strongest(x, Math.round(0.5 * RATE), 16384, 400, 800);
    // The voice: in every 20 ms of it that sounds, where the strongest partial lies in each formant's range.
    const lead = S.notice.lead;
    const n = 2048;
    const f1 = [];
    const f2 = [];
    let bursts = 0;
    let on = false;
    let loudest = 0;
    const frames = [];
    for (let t = lead; t < lead + S.notice.seconds; t += 0.02) {
      const start = Math.round(t * RATE);
      const e = meanSquare(x, start, Math.min(x.length, start + Math.round(0.02 * RATE)));
      frames.push([start, e]);
      if (e > loudest) loudest = e;
    }
    for (const [start, e] of frames) {
      const sounding = e > loudest * 0.02;
      if (sounding && !on) bursts += 1;
      on = sounding;
      if (!sounding) continue;
      f1.push(strongest(x, start - n / 2, n, 250, 950));
      f2.push(strongest(x, start - n / 2, n, 950, 2600));
    }
    const range = (list) => { const s = list.slice().sort((a, b) => a - b); return [Math.round(s[Math.floor(s.length * 0.05)]), Math.round(s[Math.floor(s.length * 0.95)])]; };
    let jumps = 0;
    for (let i = 1; i < f2.length; i++) if (Math.abs(f2[i] - f2[i - 1]) > 250) jumps += 1;
    return { chime: [Math.round(first * 10) / 10, Math.round(second * 10) / 10], bursts, f1: range(f1), f2: range(f2), jumps, sounding: Math.round(f1.length * 0.02 * 100) / 100 };
  }
  if (item.role === 'sinks') {
    // The strain against what is written: the bow's long A5 before the tell, and its D5 in the last moment before the dark.
    const lasts = CONFIG.campaign.film.tell.ground;
    const n = 8192;
    const read = (t, lo, hi) => strongest(x, Math.round(t * RATE) - n / 2, 32768, lo, hi, n);
    const share = (hz, name) => Math.round(hz / pitchOf(name) * 1000) / 1000;
    const before = read(2.4, 800, 960);
    const end = read(3 + lasts - 0.12, 380, 480);
    return { before: Math.round(before * 10) / 10, beforeShare: share(before, 'A5'), end: Math.round(end * 10) / 10, endShare: share(end, 'D5'), asked: Math.round((S.film.sink + (1 - S.film.sink) * 0.12 / lasts) * 1000) / 1000 };
  }
  if (item.role === 'warning') {
    // The fundamental of the three low voices, read in a tenth of a second at seven moments of the rise.
    const taken = Math.round(0.1 * RATE);
    const track = [];
    for (let k = 0; k <= 6; k++) {
      const t = 0.02 + 0.06 + (WARN - 0.12) * k / 6;
      const expected = 92.5 * Math.pow(1.5, (t - 0.02) / WARN);
      track.push([Math.round(t * 100) / 100, Math.round(strongest(x, Math.round(t * RATE) - taken / 2, 32768, expected * 0.8, expected * 1.25, taken) * 10) / 10]);
    }
    const from = track[0];
    const to = track[track.length - 1];
    const cents = 1200 * Math.log2(to[1] / from[1]);
    // The level over the rise: the mean square of its first and its last half second.
    const early = meanSquare(x, Math.round(0.1 * RATE), Math.round(0.6 * RATE));
    const late = meanSquare(x, Math.round((WARN - 0.48) * RATE), Math.round((WARN + 0.02) * RATE));
    return {
      track, cents: Math.round(cents), over: Math.round((to[0] - from[0]) * 100) / 100,
      wholeRise: Math.round(cents * WARN / (to[0] - from[0])),            // at the same rate over all its seconds
      swell: Math.round(10 * Math.log10(late / early) * 10) / 10,
    };
  }
  return null;
}

/** What lies between 400 and 3200 Hz, where the loudspeaker speaks: its loudest 400 ms and its mean, in dB of the same scale for every sound over 1.6 s. */
function hornLevel(frames, n, hop) {
  const hz = RATE / n;
  const each = frames.map((f) => { let sum = 0; for (let i = Math.ceil(400 / hz); i <= 3200 / hz; i++) sum += f[i]; return sum / n / n; });
  const wide = Math.max(1, Math.round(0.4 * RATE / hop));
  let best = 0;
  for (let i = 0; i + wide <= each.length; i++) { let sum = 0; for (let k = 0; k < wide; k++) sum += each[i + k]; best = Math.max(best, sum / wide); }
  const db10 = (v) => Math.round(100 * Math.log10(v + 1e-20)) / 10;
  return { loud: db10(best), level: db10(each.reduce((a, b) => a + b, 0) / each.length) };
}

async function measure(item, files) {
  const out = { name: item.name, of: item.of, kind: item.kind, role: item.role || '', cueOf: item.cueOf || '', peak: -200, loud: 0, punch: 0, level: 0, length: 0, heard: -200, seconds: 0 };
  let first = null;
  for (let r = 0; r < REPEATS; r++) {
    const p = await perform(item, 1000 + r * 7919);
    if (r === 0) first = p;
    const peak = peakOf(p.dry);
    let last = 0;
    for (let i = 0; i < p.dry.length; i++) if (Math.abs(p.dry[i]) > peak * 0.001) last = i;
    out.peak = Math.max(out.peak, db(peak));
    out.heard = Math.max(out.heard, db(peakOf(p.heard)));
    out.loud += lufs(windowMax(p.weighted, Math.round(RATE * 0.4))) / REPEATS;
    out.punch += lufs(windowMax(p.weighted, Math.round(RATE * 0.05))) / REPEATS;
    // A bed: from its second second on, when its filters have settled.
    out.level += lufs(meanSquare(p.weighted, Math.min(p.weighted.length - 1, RATE), p.weighted.length)) / REPEATS;
    out.length += (last / RATE) / REPEATS;
    out.seconds = p.seconds;
  }
  const long = first.seconds > 1.6;
  const n = long ? 4096 : 1024;
  const hop = long ? 512 : 96;
  const frames = stft(first.dry, n, hop);
  out.band = bandOf(frames, n);
  out.facts = factsOf(item, first.dry);
  if (long) out.horn = hornLevel(frames, n, hop);
  for (const k of ['peak', 'loud', 'punch', 'level', 'heard', 'length', 'seconds']) out[k] = Math.round(out[k] * 100) / 100;
  if (item.kind === 'cue') delete out.level;
  if (files && !item.quiet) {
    const title = item.kind === 'cue'
      ? `${out.length} s   peak ${out.peak} dBFS   loudest 400 ms ${out.loud} LUFS   energy ${out.band.low}–${out.band.high} Hz`
      : `peak ${out.peak} dBFS   level ${out.level} LUFS   loudest 400 ms ${out.loud} LUFS   energy ${out.band.low}–${out.band.high} Hz`;
    out.png = draw(item, first.dry, first.seconds, frames, n, hop, title);
    out.wav = wav([first.heard]);
  }
  return out;
}

// ---- the scripted minute, through the game's own sound system --------------------------------------

/**
 * Play the minute of tools/lib/sound-minute.js through createAudio() into an offline context
 * that stands in for the page's AudioContext, at full volume, frame by frame at 60 a second.
 * campaign false: the same minute without the mode's part (the wave game's sounds alone).
 * squad true: with the three companions firing through all of it (createMinuteStage's `squad`).
 * finale true: the yard's last three quarters of a minute instead (its `finale`). film true: the minute of the
 * chapter that plays before a sheet (its `film`).
 * What comes back is measured on the output, which is the signal after the master chain, and
 * counted by the sound system itself (its stats and those of its road).
 */
async function minute(campaign, files, squad, finale, film) {
  const whole = finale ? FINALE_SECONDS : film ? FILM_SECONDS : MINUTE_SECONDS;
  const seconds = whole + 3;
  const real = new OfflineAudioContext(2, Math.ceil(RATE * seconds), RATE);
  const standIn = new Proxy(real, {
    get(target, key) {
      if (key === 'state') return 'running';
      if (key === 'resume' || key === 'suspend' || key === 'close') return () => Promise.resolve();
      const value = target[key];
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
  const Kept = window.AudioContext;
  window.AudioContext = function OfflineStandIn() { return standIn; };
  Math.random = mulberry32(60);
  try {
    const stage = createMinuteStage({ CONFIG, createEvents, createAudio, createSound }, { campaign, squad: !!squad, finale: !!finale, film: !!film });
    stage.ctx.settings.volume = 1;
    stage.begin();
    const frames = Math.round(whole / MINUTE_STEP);
    const tail = Math.round(2.5 / MINUTE_STEP);
    let frame = 0;
    const next = () => {
      frame += 1;
      if (frame > frames + tail) return;
      const t = frame * MINUTE_STEP;
      real.suspend(t).then(() => {
        if (frame <= frames) stage.frame(t, MINUTE_STEP);
        else {
          if (frame === frames + 1) stage.end();           // the run is left; what rings on is the wave game's
          stage.audio.update(MINUTE_STEP);
        }
        next();
        real.resume();
      });
    };
    next();
    const buffer = await real.startRendering();
    const l = buffer.getChannelData(0);
    const r = buffer.getChannelData(1);
    const stats = { ...stage.audio.stats, live: undefined };
    const road = { ...stage.audio.road.stats };

    // K-weighted copy of the output for its loudness.
    const k = new OfflineAudioContext(2, buffer.length, RATE);
    const src = k.createBufferSource();
    src.buffer = buffer;
    const shelf = k.createIIRFilter(K_SHELF[0], K_SHELF[1]);
    const highpass = k.createIIRFilter(K_HIGHPASS[0], K_HIGHPASS[1]);
    src.connect(shelf);
    shelf.connect(highpass);
    highpass.connect(k.destination);
    src.start();
    const weighted = await k.startRendering();
    const wl = weighted.getChannelData(0);
    const wr = weighted.getChannelData(1);
    const both = new Float32Array(wl.length);
    for (let i = 0; i < wl.length; i++) both[i] = Math.sqrt(wl[i] * wl[i] + wr[i] * wr[i]);     // the two channels' power summed

    const peak = Math.max(peakOf(l), peakOf(r));
    let knee = 0;
    let full = 0;
    let peakAt = 0;
    for (let i = 0; i < l.length; i++) {
      const a = Math.max(Math.abs(l[i]), Math.abs(r[i]));
      if (a > 0.75) knee += 1;
      if (a >= 0.999) full += 1;
      if (a === peak) peakAt = i / RATE;
    }
    const out = {
      name: finale ? 'finale-squad' : film ? 'film-squad' : !campaign ? 'minute-wave-only' : squad ? 'minute-squad' : 'minute', seconds,
      peak: Math.round(db(peak) * 100) / 100, peakSample: Math.round(peak * 1e4) / 1e4, peakAt: Math.round(peakAt * 100) / 100,
      knee: Math.round(knee / l.length * 1e6) / 1e4, full,
      loud: Math.round(lufs(windowMax(both, Math.round(RATE * 0.4))) * 100) / 100,
      level: Math.round(lufs(meanSquare(both, 0, Math.round(whole * RATE))) * 100) / 100,
      played: stats.played, dropped: stats.dropped, stolen: stats.stolen, peakVoices: stats.peakVoices,
      cues: road.played, cuePeak: road.peakCues, cuesLeftOut: road.dropped, cuesGaveWay: road.stolen,
      // The companions' guns: rounds and reloads sent, played and left out, the most voices they held at once,
      // the most they and the cues held together, and the most one-shot voices alive at once while the run was on.
      squadSent: stage.squad.rounds + stage.squad.reloads, squadRounds: stage.squad.rounds, squadReloads: stage.squad.reloads,
      guns: road.gunsPlayed, gunsLeftOut: road.gunsDropped, gunPeak: road.peakGuns, ownPeak: road.peakOwn, livePeak: road.peakLive, longPeak: road.peakLongs,
    };
    if (files) {
      const mono = new Float32Array(l.length);
      for (let i = 0; i < l.length; i++) mono[i] = (l[i] + r[i]) / 2;
      const frames4 = stft(mono, 4096, 2048);
      out.band = bandOf(frames4, 4096);
      out.png = draw({ name: out.name, marks: [46, 100, 528, 660] }, mono, seconds, frames4, 4096, 2048,
        `after the master chain at full volume   peak ${out.peak} dBFS   whole minute ${out.level} LUFS   loudest 400 ms ${out.loud} LUFS`);
      out.wav = wav([l, r]);
    }
    return out;
  } finally {
    Math.random = random;
    window.AudioContext = Kept;
  }
}

window.__sound = {
  list: () => LIST.map((item) => ({ name: item.name, of: item.of, kind: item.kind, role: item.role || '', quiet: !!item.quiet })),
  measure: (name, files) => measure(LIST.find((item) => item.name === name), files),
  minute,
  about: () => ({ rate: RATE, repeats: REPEATS, levels: MIX_LEVELS, cap: S.cueVoices }),
  calibrate,
};
