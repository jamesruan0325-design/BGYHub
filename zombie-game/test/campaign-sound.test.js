// Scene tests in Node of the second game's sound: the part of a run that asks for it
// (src/campaign/sound.js), what the sound system does for it (audio.road in src/audio.js), and the
// lamps that dip before a tide (src/campaign/omens.js, on the real chapter world). The real
// modules run against a stand-in AudioContext that makes no sound and keeps count: every node
// made, what it is connected to, whether it was started, stopped and let go, and where each of
// its parameters was last sent.
//
// What it pins:
//   - nothing of the mode exists before a campaign run begins: no node, no buffer, no listener
//   - a scripted minute (tools/lib/sound-minute.js: a tide's warning, a hold with two notices, a
//     chain, gunfire) never has more than four of the mode's cues sounding, and no shot of the
//     player's gun goes unheard in it; without the cap the same minute would have more
//   - the bed is nodes of its own: it takes no voice of the pool, and a change of bed makes nothing
//   - when the run is left, what is alive in the sound system is what a fresh page has
//   - a paused run is silent; the heart and the bed are back when it goes on, and a long cue is
//     taken up again where it stood
//   - volume and mute reach every new sound: none has a way to the output past the master
//   - a lamp dips twice in a warning's seconds and is as it was after it, after the run's end,
//     after leaving and at the next start; a lamp that is out stays out; nothing is created
// Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CONFIG } from '../src/config.js';
import { createEvents } from '../src/events.js';
import { mulberry32 } from '../src/mathutil.js';
import { compileLevel } from '../src/campaign/level.js';
import { LEVEL } from '../src/campaign/levels/c1-oldstreet.js';
import { createSound } from '../src/campaign/sound.js';
import { createOmens, dipLevel } from '../src/campaign/omens.js';
import { createMinuteStage, FILM_SECONDS, FINALE_SECONDS, MINUTE_COMPANY, MINUTE_SECONDS, MINUTE_STEP } from '../tools/lib/sound-minute.js';

// ---- a stand-in for Web Audio that keeps count ------------------------------------------------

const METHODS = ['setValueAtTime', 'linearRampToValueAtTime', 'exponentialRampToValueAtTime', 'setTargetAtTime'];

/** A parameter of a node: `target` is the value it was last sent to. */
function makeParam(value = 0) {
  const p = { value, target: value, writes: 0 };
  for (const m of METHODS) p[m] = (v) => { p.target = v; p.writes += 1; return p; };
  p.setValueCurveAtTime = (curve) => { p.target = curve[curve.length - 1]; p.writes += 1; return p; };
  p.cancelScheduledValues = () => p;
  p.cancelAndHoldAtTime = () => p;
  return p;
}

const PARAMS = {
  gain: ['gain'], oscillator: ['frequency', 'detune'], filter: ['frequency', 'Q', 'gain', 'detune'], source: ['playbackRate', 'detune'],
  panner: ['pan'], delay: ['delayTime'], compressor: ['threshold', 'knee', 'ratio', 'attack', 'release'], shaper: [], convolver: [], destination: [],
};
const START = { gain: 1, frequency: 440, Q: 1, playbackRate: 1 };

class CountingContext {
  constructor() {
    this.state = 'running';
    this.currentTime = 1;
    this.sampleRate = 8000;
    this.made = [];                 // every node, in the order it was made
    this.buffers = 0;
    this.tag = '';                  // whoever is at work marks what is made meanwhile
    this.destination = this.node('destination');
    CountingContext.last = this;
  }

  node(kind) {
    const context = this;
    // outs: what it is connected to now. wired: everything it was ever connected to (a node let go keeps that record).
    const n = { kind, tag: this.tag, index: this.made.length, outs: [], wired: [], started: false, stopped: false, gone: false };
    for (const name of PARAMS[kind]) n[name] = makeParam(START[name] || 0);
    n.connect = (to) => { n.outs.push(to); n.wired.push(to); return to; };
    n.disconnect = () => { n.outs.length = 0; n.gone = true; };
    if (kind === 'oscillator' || kind === 'source') {
      n.start = () => { n.started = true; };
      n.stop = () => { n.stopped = true; };
    }
    context.made.push(n);
    return n;
  }

  createGain() { return this.node('gain'); }
  createOscillator() { return this.node('oscillator'); }
  createBiquadFilter() { return this.node('filter'); }
  createBufferSource() { return this.node('source'); }
  createStereoPanner() { return this.node('panner'); }
  createDelay() { return this.node('delay'); }
  createDynamicsCompressor() { return this.node('compressor'); }
  createWaveShaper() { return this.node('shaper'); }
  createConvolver() { return this.node('convolver'); }
  createBuffer(channels, length, rate) {
    this.buffers += 1;
    const data = Array.from({ length: channels }, () => new Float32Array(length));
    return { numberOfChannels: channels, length, sampleRate: rate, duration: length / rate, getChannelData: (c) => data[c] };
  }
  resume() { return Promise.resolve(); }
  suspend() { return Promise.resolve(); }
  close() { return Promise.resolve(); }

  /** The nodes that were made and not let go. */
  alive() { return this.made.filter((n) => !n.gone); }
}

globalThis.window = { AudioContext: CountingContext, addEventListener() {} };
const { createAudio, SOUNDS, ROAD_BEDS, MIX_LEVELS } = await import('../src/audio.js');

// The chapter's world paints its textures on a canvas: in Node one that takes every call.
const paint = new Proxy({}, { get: (o, k) => (k in o ? o[k] : () => paint), set: (o, k, v) => { o[k] = v; return true; } });
if (typeof globalThis.document === 'undefined') {
  globalThis.document = { hidden: false, addEventListener() {}, createElement: () => ({ width: 0, height: 0, style: {}, getContext: () => paint }) };
}
const { createLevelWorld } = await import('../src/campaign/levelworld.js');

const S = CONFIG.campaign.sound;
const MODULES = { CONFIG, createEvents, createAudio, createSound };
/** The sounds only the mode plays: the catalogue from its first cue on. */
const ROAD_CUES = Object.keys(SOUNDS).slice(Object.keys(SOUNDS).indexOf('tideWarning'));
const GUNS = ['pistol', 'rifle', 'smg'];

/** A bus that counts its listeners. */
function countingEvents() {
  const events = createEvents();
  const on = events.on;
  events.listeners = 0;
  events.on = (name, fn) => {
    const off = on(name, fn);
    events.listeners += 1;
    let done = false;
    return () => { if (!done) { done = true; events.listeners -= 1; off(); } };
  };
  return events;
}

/**
 * The minute's stage with the page's random stream replaced by a seeded one while it is built
 * (the wave game's beds draw from it), a counting bus, and a mark on every node the mode makes.
 */
function minuteStage(options) {
  const random = Math.random;
  Math.random = mulberry32(20240);
  try {
    const stage = createMinuteStage({ ...MODULES, createEvents: countingEvents }, options);
    stage.audio.unlock();
    stage.fake = stage.audio.context;
    const road = stage.audio.road;
    for (const name of ['open', 'cue']) {
      const call = road[name];
      road[name] = (...args) => {
        stage.fake.tag = 'road';
        try { return call(...args); } finally { stage.fake.tag = ''; }
      };
    }
    stage.begin();
    /** Play the script from one of its seconds to another, frame by frame. */
    stage.run = (from, to, each) => {
      const frames = Math.round((to - from) / MINUTE_STEP);
      for (let i = 0; i < frames; i++) {
        stage.fake.currentTime += MINUTE_STEP;
        stage.frame(from + (i + 1) * MINUTE_STEP, MINUTE_STEP);
        if (each) each(from + (i + 1) * MINUTE_STEP);
      }
    };
    /** Let seconds pass with nothing of the script: the part and the sound system are stepped, no event is sent. */
    stage.idle = (seconds) => {
      for (let i = 0; i < Math.round(seconds / MINUTE_STEP); i++) {
        stage.fake.currentTime += MINUTE_STEP;
        if (stage.part) stage.part.step(MINUTE_STEP);
        stage.audio.update(MINUTE_STEP);
      }
    };
    return stage;
  } finally {
    Math.random = random;
  }
}

/** Watch a sound of the catalogue: how often its builder ran. Returns what puts the builder back. */
function watch(ids, counts) {
  const kept = ids.map((id) => SOUNDS[id].build);
  ids.forEach((id, i) => {
    counts[id] = 0;
    SOUNDS[id].build = (...args) => { counts[id] += 1; return kept[i](...args); };
  });
  return () => ids.forEach((id, i) => { SOUNDS[id].build = kept[i]; });
}

// ---- nothing on a wave path -------------------------------------------------------------------

test('campaign sound: nothing of the mode exists before a run begins: no node, no buffer, no listener, no sound system', () => {
  const events = countingEvents();
  const ctx = { config: CONFIG, events, settings: { volume: 0.8, muted: false }, state: { mode: 'title' }, camera: null, player: { pos: { x: 0, y: 0, z: 0 }, health: 100, maxHealth: 100, alive: true }, audio: null };
  ctx.audio = createAudio(ctx);
  const listening = events.listeners;
  const host = { run: {}, chapter: null, playing: false, part: () => null };
  const sound = createSound(ctx, host);
  const omens = createOmens(ctx, host);
  assert.equal(events.listeners, listening, 'making the two parts, as the page does at its start, listens to nothing');
  assert.equal(ctx.audio.context, null, 'and wakes no sound system');
  assert.deepEqual(sound.snapshot(), { open: false, bed: '', cues: 0, peak: 0, played: 0, dropped: 0, heart: false, held: [], guns: { now: 0, peak: 0, played: 0, dropped: 0, own: 0, live: 0 } });
  assert.deepEqual(omens.snapshot(), { dipping: false, lamps: 0, level: 1, warnings: 0 });

  // A wave run: the sound system is up, and a minute of the wave game's own events is heard.
  ctx.audio.unlock();
  const fake = ctx.audio.context;
  ctx.state.mode = 'playing';
  events.emit('game:start', {});
  const nodes = () => fake.made.length;
  const before = { nodes: nodes(), buffers: fake.buffers };
  const road = ctx.audio.road;
  assert.equal(road.stats.open, false);
  assert.equal(road.cue('notice', { seconds: 6 }, { x: 0, y: 0, z: 0 }, 0), null, 'a cue asked for with no run open is not played');
  assert.equal(road.bed('dread', 2), false, 'nor a bed');
  road.follow();
  road.holdHeart(true);
  road.stop(null, 0);
  road.close();
  assert.equal(road.count(), 0);
  assert.deepEqual({ nodes: nodes(), buffers: fake.buffers }, before, 'none of those calls made a node or a buffer');
  // The events of the mode, were one to stray into a wave run, are heard by nobody of the mode.
  for (const name of ['campaign:tide', 'campaign:notice', 'campaign:ring', 'campaign:door', 'campaign:gate', 'campaign:heal', 'campaign:down', 'campaign:take', 'campaign:wake']) {
    events.emit(name, { id: 'gate', kind: 'chain', state: 'begin', phase: 'start', side: 'ahead', seconds: 3, type: 'walker', x: 0, z: 0 });
  }
  sound.step(1 / 60);
  omens.step(1 / 60);
  assert.deepEqual({ nodes: nodes(), buffers: fake.buffers }, before);
  assert.equal(events.listeners, listening);

  // The wave game's heart is its own: with 10 % health it beats, held by nobody.
  const counts = {};
  const restore = watch(['heartbeat'], counts);
  try {
    ctx.player.health = 10;
    for (let i = 0; i < 120; i++) { fake.currentTime += 1 / 60; ctx.audio.update(1 / 60); }
    assert.ok(counts.heartbeat >= 2, `the wave game's heartbeat: ${counts.heartbeat} beats in two seconds`);
  } finally {
    restore();
  }
});

// ---- the scripted minute ----------------------------------------------------------------------

test('campaign sound: in the scripted minute never more than four cues sound at once, and every shot of the gun is heard', () => {
  const counts = {};
  const restore = watch([...GUNS, ...ROAD_CUES, 'heartbeat'], counts);
  try {
    const stage = minuteStage();
    const road = stage.audio.road;
    const stats = stage.audio.stats;
    const shots = { pistol: 0, rifle: 0, smg: 0 };
    for (const [, what, payload] of stage.script) if (what === 'weapon:fire') shots[payload.weaponId] += 1;
    assert.ok(shots.pistol > 60 && shots.rifle > 60 && shots.smg > 60, 'gunfire of three guns');

    let peak = 0;                   // counted here, frame by frame: cue voices that still sound
    let peakShots = 0;
    const beds = [];
    stage.run(0, MINUTE_SECONDS, () => {
      peak = Math.max(peak, road.count());
      peakShots = Math.max(peakShots, stats.live[0] + stats.live[1]);
      if (beds[beds.length - 1] !== road.stats.bed) beds.push(road.stats.bed);
    });

    assert.equal(S.cueVoices, 4, 'the cap is the design\'s');
    assert.ok(road.stats.peakCues <= 4, `the sound system saw ${road.stats.peakCues} cues at once`);
    assert.ok(peak <= 4, `counted frame by frame: ${peak}`);
    assert.equal(road.stats.peakCues, 4, 'and the minute is dense enough to reach the cap');
    assert.ok(road.stats.dropped + road.stats.stolen > 0, 'which then held a cue back or ended one early');
    for (const id of GUNS) assert.equal(counts[id], shots[id], `${id}: every one of its ${shots[id]} shots was played`);
    assert.ok(peakShots <= 24, `one-shot voices at once: ${peakShots} of 24`);

    // What the minute was made of: each of these was heard at least once.
    for (const id of ['tideWarning', 'shutterWork', 'shutterStop', 'gateSwitch', 'gateMotor', 'gateStop', 'speakerHit', 'speakerDie', 'healWork', 'healDone', 'dullTick', 'fall', 'standUp', 'checkpoint', 'take', 'wakeStart']) {
      assert.ok(counts[id] >= 1, `${id} was played`);
    }
    assert.equal(counts.notice, 2, 'two notices');
    assert.equal(counts.tideWarning, 1);
    // All three of the journey's own in the tide's first seconds: what the player has to act on is heard.
    for (const id of ['moleCrack', 'moleGrab', 'moleOff', 'gongLook', 'lampHook', 'lampOut']) assert.equal(counts[id], 1, `${id} was played`);
    assert.equal(counts.gongAlarm, stage.script.filter(([, what, p]) => what === 'campaign:special:gong' && p.phase === 'stroke' && p.alarm).length, 'every stroke of the alarm');
    assert.ok(counts.take >= 3, 'ammunition, a box, a grenade');
    assert.ok(counts.heartbeat >= 8, `the heart while down: ${counts.heartbeat} beats in seven seconds`);
    assert.deepEqual(beds, ['room', 'quiet', 'dread', 'tide', 'lull', 'hold'], 'the bed followed the director');
    stage.end();
  } finally {
    restore();
  }
});

test('campaign sound: it is the cap that holds the minute to four: with the cap lifted the same minute has more', () => {
  const kept = S.cueVoices;
  S.cueVoices = 24;
  try {
    const stage = minuteStage();
    stage.run(0, MINUTE_SECONDS);
    assert.ok(stage.audio.road.stats.peakCues > 4, `uncapped: ${stage.audio.road.stats.peakCues} cues at once`);
    stage.end();
  } finally {
    S.cueVoices = kept;
  }
});

test('campaign sound: no cue can take a voice from the gun, however many there are', () => {
  // The pool's 24 one-shot voices full of shots, and then every cue of the mode asked for.
  const counts = {};
  const restore = watch(['pistol'], counts);
  const build = SOUNDS.pistol.build;
  SOUNDS.pistol.build = (...args) => { build(...args); return 5; };       // shots that ring for five seconds
  try {
    const stage = minuteStage();
    const stats = stage.audio.stats;
    const road = stage.audio.road;
    for (let i = 0; i < 40; i++) {
      stage.fake.currentTime += 0.04;
      stage.events.emit('weapon:fire', { weaponId: 'pistol', muzzle: null, dir: null, hitZombie: false });
    }
    assert.equal(stats.live[0], 24, 'the one-shot voices are all taken by shots');
    assert.equal(counts.pistol, 24);
    const stolen = stats.stolen;
    const played = stats.played;
    for (const id of ROAD_CUES) road.cue(id, null, { x: 0, y: 1, z: -1 }, 0);
    assert.equal(stats.played, played, 'no cue was played');
    assert.equal(stats.stolen, stolen, 'and no shot gave its voice up');
    assert.equal(road.stats.dropped, ROAD_CUES.length, 'each was left out');
    // By the catalogue: the nearest cue there can be still ranks below a shot.
    for (const id of [...GUNS, 'shotgun', 'sniper', 'launcher']) assert.ok(ROAD_CUES.every((cue) => SOUNDS[cue].prio + 0.5 < SOUNDS[id].prio), `${id} outranks every cue, however near`);
    stage.end();
  } finally {
    restore();
  }
});

// ---- the companions' guns (brief section 6, row 15) -----------------------------------------------

const SQUAD_GUNS = ['squadRifle', 'squadShotgun', 'squadSmg'];
/** Where the three stand round a player at the origin who looks north, and what each carries (the minute's own company). */
const COMPANY = MINUTE_COMPANY;
const round = (i) => ({ from: COMPANY[i].at, to: { x: 0, y: 1, z: -20 }, kind: 'zombie', normal: null, headshot: false, weaponId: COMPANY[i].gun, source: 'squad', who: COMPANY[i].id, index: i });

test('campaign sound: the scripted minute with all three companions firing through all of it: never more than 24 one-shot voices, companions and cues never hold more than 16 of them, and every shot of the player\'s gun is heard', (t) => {
  const counts = {};
  const restore = watch([...GUNS, ...SQUAD_GUNS, 'squadReload'], counts);
  try {
    // The minute's own company (tools/lib/sound-minute.js): each fires as fast as its gun fires,
    // magazine after magazine, for the whole minute (the SMG without the rests between its
    // bursts): more than any tide asks of them.
    const stage = minuteStage({ squad: true });
    const road = stage.audio.road;
    const stats = stage.audio.stats;
    const shots = { pistol: 0, rifle: 0, smg: 0 };
    for (const [, what, payload] of stage.script) if (what === 'weapon:fire') shots[payload.weaponId] += 1;
    let peakLive = 0;
    let peakGuns = 0;
    let peakOwn = 0;
    stage.run(0, MINUTE_SECONDS, () => {
      const guns = road.guns();
      peakLive = Math.max(peakLive, stats.live[0] + stats.live[1]);
      peakGuns = Math.max(peakGuns, guns);
      peakOwn = Math.max(peakOwn, guns + road.count());
    });
    const sent = stage.squad.rounds;
    const reloads = stage.squad.reloads;
    const R = road.stats;
    t.diagnostic(`row 15, the scripted minute with three companions firing: ${sent} rounds and ${reloads} reloads of theirs sent, ${R.gunsPlayed} played, ${R.gunsDropped} left out; one-shot voices at once ${R.peakLive} of 24 (frame by frame ${peakLive}); companions' voices at once ${R.peakGuns} (frame by frame ${peakGuns}); companions and cues together ${R.peakOwn} (frame by frame ${peakOwn}), so ${24 - R.peakOwn} voices were never theirs; cues at once ${R.peakCues}; the player's shots ${shots.pistol + shots.rifle + shots.smg}, all played`);
    assert.ok(sent > 300 && reloads > 10, `${sent} rounds, ${reloads} reloads`);
    assert.equal(R.gunsPlayed + R.gunsDropped, sent + reloads, 'every round and every reload of theirs was asked for');
    assert.equal(counts.squadRifle + counts.squadShotgun + counts.squadSmg + counts.squadReload, R.gunsPlayed);
    assert.ok(R.gunsPlayed > 0.9 * (sent + reloads), 'and nearly all were played');
    assert.ok(R.peakLive <= 24 && peakLive <= 24, `one-shot voices at once: ${R.peakLive} of 24`);
    assert.ok(R.peakGuns <= 6 && peakGuns <= 6, `the companions held ${R.peakGuns} voices at once`);
    assert.ok(R.peakGuns >= 4, 'and the scene is dense enough to show it');
    assert.ok(R.peakCues <= 4);
    assert.ok(R.peakOwn <= 16 && peakOwn <= 16, `companions and cues together held ${R.peakOwn}: ${24 - R.peakOwn} of the 24 were never theirs`);
    for (const id of GUNS) assert.equal(counts[id], shots[id], `${id}: every one of its ${shots[id]} shots was played`);
    assert.deepEqual(stage.part.snapshot().guns, { now: road.guns(), peak: R.peakGuns, played: R.gunsPlayed, dropped: R.gunsDropped, own: R.peakOwn, live: R.peakLive });
    stage.end();
  } finally {
    restore();
  }
});

test('campaign sound: a companion\'s gun holds two voices and its third round takes the place of its own oldest; it sounds at 0.6 of the player\'s gun from where the companion stands, and gives its voice to the player\'s shot, never the other way round', () => {
  assert.deepEqual(CONFIG.campaign.squad.sound, { gain: 0.6, voicesEach: 2 });
  assert.deepEqual(SQUAD_GUNS.map((id) => [SOUNDS[id].build, SOUNDS[id].gain]), ['rifle', 'shotgun', 'smg'].map((id) => [SOUNDS[id].build, SOUNDS[id].gain]), 'the guns\' own sounds');
  for (const id of [...SQUAD_GUNS, 'squadReload']) assert.ok(SOUNDS[id].prio < 9 && SOUNDS[id].far > 0, `${id} is placed, and below a gun`);
  const kept = [...SQUAD_GUNS, 'pistol'].map((id) => SOUNDS[id].build);
  [...SQUAD_GUNS, 'pistol'].forEach((id, i) => { SOUNDS[id].build = (...args) => { kept[i](...args); return 5; }; });   // every one rings for five seconds
  try {
    const stage = minuteStage();
    const road = stage.audio.road;
    const stats = stage.audio.stats;
    const fake = stage.fake;
    const fire = (i) => { fake.currentTime += 0.05; stage.events.emit('weapon:trace', round(i)); };
    // Five rounds of the rifle: two voices, and each new round ended the oldest.
    for (let n = 0; n < 5; n++) fire(0);
    assert.equal(road.guns(), 2);
    assert.deepEqual([road.stats.gunsPlayed, road.stats.gunsDropped], [5, 0], 'all five were played');
    // Its level: the first gain made for a round is the voice's own. From 3 m ahead of the
    // listener, within the 5 m of full level, it is 0.6 of the gun's; from behind it is less.
    const before = fake.made.length;
    fake.currentTime += 0.05;
    stage.events.emit('weapon:trace', { ...round(0), from: { x: 0, y: 1.7, z: -3 } });
    const out = fake.made.slice(before).find((n) => n.kind === 'gain');
    assert.ok(Math.abs(out.gain.value - 0.6 * SOUNDS.rifle.gain) < 1e-9, `level ${out.gain.value}`);
    assert.equal(road.guns(), 2);
    assert.ok(out.gain.value < Math.min(...GUNS.map((id) => SOUNDS[id].gain)), 'quieter than any gun in the player\'s hands');
    // Farther off it is quieter still, and beyond earshot it is not played.
    const far = { ...round(0), from: { x: 0, y: 1.4, z: -60 } };
    const mark = fake.made.length;
    fake.currentTime += 0.05;
    stage.events.emit('weapon:trace', far);
    const quiet = fake.made.slice(mark).find((n) => n.kind === 'gain');
    assert.ok(quiet.gain.value > 0 && quiet.gain.value < 0.3 * SOUNDS.rifle.gain, `60 m off: ${quiet.gain.value}`);
    const played = road.stats.gunsPlayed;
    stage.events.emit('weapon:trace', { ...round(0), from: { x: 0, y: 1.4, z: 500 } });
    assert.equal(road.stats.gunsPlayed, played, 'out of earshot');
    // The other two: two each, six together; a round that is not the squad's is none of this.
    for (let n = 0; n < 4; n++) { fire(1); fire(2); }
    assert.deepEqual([road.guns(), road.stats.peakGuns], [6, 6]);
    const theirs = road.stats.gunsPlayed;
    stage.events.emit('weapon:trace', { ...round(0), source: undefined });
    assert.deepEqual([road.guns(), road.stats.gunsPlayed], [6, theirs], 'the streak of the player\'s own round is no voice of theirs');
    assert.equal(road.count(), 0, 'and they are no cues');
    // Eighteen shots of the player fill the pool beside them; the next takes a companion's voice.
    const shot = () => { fake.currentTime += 0.04; stage.events.emit('weapon:fire', { weaponId: 'pistol', muzzle: null, dir: null, hitZombie: false }); };
    for (let n = 0; n < 18; n++) shot();
    assert.equal(stats.live[0], 24, 'the pool is full: 18 shots and 6 voices of the companions');
    const stolen = stats.stolen;
    const all = stats.played;
    shot();
    assert.deepEqual([stats.played - all, stats.stolen - stolen, road.guns()], [1, 1, 5], 'the player\'s shot was played, in a companion\'s place');
    // The pool full of the player's shots: a companion's round is left out, and no shot gives way.
    for (let n = 0; n < 30; n++) shot();
    assert.equal(road.guns(), 0);
    const dropped = road.stats.gunsDropped;
    const taken = stats.stolen;
    fire(2);
    assert.deepEqual([road.stats.gunsDropped - dropped, stats.stolen - taken, road.guns()], [1, 0, 0]);
    stage.end();
    assert.equal(road.guns(), 0, 'nothing of them outlives the run');
  } finally {
    [...SQUAD_GUNS, 'pistol'].forEach((id, i) => { SOUNDS[id].build = kept[i]; });
  }
});

// ---- the bed ----------------------------------------------------------------------------------

/** Of the mode's nodes, a bus is a gain whose one output is a node the mode did not make. */
const leadsOut = (mine) => (n) => n.kind === 'gain' && n.outs.length === 1 && !!n.outs[0].kind && !mine.includes(n.outs[0]);

test('campaign sound: the bed is two voices of its own, takes none of the pool\'s, and a change of bed makes nothing', () => {
  const stage = minuteStage();
  const fake = stage.fake;
  const road = stage.audio.road;
  const stats = stage.audio.stats;
  const mine = fake.made.filter((n) => n.tag === 'road');
  // Two buses, and the bed: its nodes end in two gains on the bed's bus, the hum's and the drone's.
  const buses = mine.filter(leadsOut(mine));
  assert.equal(buses.length, 2, 'the mode\'s two buses lead out of what it made');
  const bedBus = buses.find((b) => mine.some((n) => n.outs.includes(b)));
  const voices = mine.filter((n) => n.outs.includes(bedBus));
  assert.equal(voices.length, 2, 'two voices sound into the bed\'s bus');
  assert.ok(voices.every((v) => v.kind === 'gain' && v.gain.value === 0), 'both silent until a bed is named');
  const sources = mine.filter((n) => n.kind === 'oscillator');
  assert.equal(sources.length, 6, 'made of six oscillators: a buzz and its waver, three for the drone and its swell');
  assert.ok(sources.every((n) => n.started && !n.stopped));
  assert.equal(mine.filter((n) => n.kind === 'source').length, 0, 'and no noise: the wind is the night\'s own');
  assert.equal(stats.voices, 0, 'no voice of the pool is taken by the bed');
  assert.deepEqual([...stats.live], [0, 0, 0]);

  const made = fake.made.length;
  const [hum, drone] = voices;
  const level = { hum: 'hum', drone: 'drone' };
  for (const name of Object.keys(ROAD_BEDS)) {
    assert.equal(road.bed(name, 2), true, name);
    assert.equal(hum.gain.target, ROAD_BEDS[name][level.hum], `${name}: the hum`);
    assert.equal(drone.gain.target, ROAD_BEDS[name][level.drone], `${name}: the drone`);
  }
  assert.equal(fake.made.length, made, 'as many beds as there are, and not a node more');
  assert.equal(road.bed('no such bed', 2), false);
  // The states the design names, as it names them.
  assert.ok(ROAD_BEDS.room.hum > 0 && ROAD_BEDS.room.drone === 0 && ROAD_BEDS.room.wind === 0, 'the room: the tube\'s hum alone');
  assert.ok(ROAD_BEDS.quiet.hum > 0 && ROAD_BEDS.quiet.drone === 0 && ROAD_BEDS.quiet.wind > 0.5, 'Quiet: wind and lamp hum');
  assert.ok(ROAD_BEDS.dread.drone > 0 && ROAD_BEDS.tide.open > ROAD_BEDS.dread.open * 3, 'Dread: the drone; Tide: it opens');
  assert.ok(ROAD_BEDS.lull.drone === 0 && ROAD_BEDS.hold.drone > 0 && ROAD_BEDS.hold.pulse > 0 && ROAD_BEDS.dread.pulse === 0, 'Lull: it fades; Hold: it pulses');
  assert.ok(ROAD_BEDS.shut.hum === 0 && ROAD_BEDS.shut.drone === 0 && ROAD_BEDS.shut.wind === 0, 'the last shutter down: nothing');
  assert.ok(ROAD_BEDS.none.hum === 0 && ROAD_BEDS.none.drone === 0 && ROAD_BEDS.none.wind === 1, 'a failed run: the night as the wave game has it');
  assert.ok(ROAD_BEDS.dread.wind < ROAD_BEDS.quiet.wind, 'the wind drops as the dread comes');
  stage.end();
});

test('campaign sound: the bed crosses over in the config\'s seconds and the night\'s own wind follows it', () => {
  const stage = minuteStage();
  const fake = stage.fake;
  const calls = [];
  const road = stage.audio.road;
  const bed = road.bed;
  road.bed = (name, seconds) => { calls.push([name, seconds]); return bed(name, seconds); };
  // Entered a second time, as a restart does: the room again, and the same two buses' worth of nodes.
  const first = fake.made.filter((n) => n.tag === 'road').length;
  stage.part.enter(stage.chapter, {});
  assert.equal(fake.made.filter((n) => n.tag === 'road' && !n.gone).length, first * 2, 'the old bed is still fading');
  fake.currentTime += 0.5;
  stage.audio.update(0.016);
  assert.equal(fake.made.filter((n) => n.tag === 'road' && !n.gone).length, first, 'and then gone: one bed, not two');
  assert.deepEqual(calls, [['room', S.roomIn]]);

  stage.director.resting = false;
  stage.part.step(0.016);
  stage.director.state = 'dread';
  stage.part.step(0.016);
  stage.director.state = 'tide';
  stage.part.step(0.016);
  stage.director.state = 'lull';
  stage.part.step(0.016);
  stage.part.step(0.016);
  assert.deepEqual(calls.slice(1), [['quiet', S.cross], ['dread', S.cross], ['tide', S.cross], ['lull', S.lullFade]]);
  assert.equal(S.cross, 2, 'a change crosses in about two seconds');

  // The ambient bus of the wave game is the wind: silent in the room, let through on the road as far as the bed says.
  const lull = MIX_LEVELS.ambient * ROAD_BEDS.lull.wind;
  const ambient = fake.made.find((n) => n.kind === 'gain' && n.tag === '' && Math.abs(n.gain.target - lull) < 1e-9);
  assert.ok(ambient, 'the night\'s ambience at the Lull\'s share of its level');
  road.bed('room', 0);
  assert.equal(ambient.gain.target, 0, 'no wind in the room');
  road.bed('dread', 2);
  assert.equal(ambient.gain.target, MIX_LEVELS.ambient * ROAD_BEDS.dread.wind);
  road.bed('none', 2);
  assert.equal(ambient.gain.target, MIX_LEVELS.ambient, 'a failed run: all of it');
  stage.part.end({ done: true, failed: false });
  assert.deepEqual(calls[calls.length - 1], ['shut', S.cross], 'a finished run ends in nothing');
  assert.equal(ambient.gain.target, 0);
  stage.part.leave();
  assert.equal(ambient.gain.target, MIX_LEVELS.ambient, 'left: the wave game has its ambience back');
});

// ---- leaving ----------------------------------------------------------------------------------

/** What is alive in a sound system and belongs to no voice of the pool: kind and where its parameters stand. */
function standing(stage) {
  const pool = stage.audio.stats.nodes;
  const alive = stage.fake.alive();
  const fixed = alive.slice(0, alive.length - pool);
  return fixed.map((n) => {
    const params = PARAMS[n.kind].map((name) => `${name}=${Math.round(n[name].target * 1e4) / 1e4}`).join(' ');
    return `${n.kind} ${params} →${n.outs.length}`;
  });
}

test('campaign sound: when the run is left every cue and the bed stop, and what is alive is what a fresh page has', () => {
  // A fresh page: the sound system woken, the title screen.
  const fresh = minuteStage({ campaign: false });
  fresh.ctx.state.mode = 'title';
  fresh.events.emit('ui:quit', {});
  for (let i = 0; i < 60; i++) { fresh.fake.currentTime += 1 / 60; fresh.audio.update(1 / 60); }

  // A page that went 46.95 seconds into the minute: a notice is being read out, the gate's motor
  // runs, sleepers are waking, the bed is the hold's.
  const visited = minuteStage();
  const fake = visited.fake;
  const road = visited.audio.road;
  visited.run(0, 46.95);
  assert.equal(road.count(), 4, 'four cues are sounding when the run is left');
  assert.equal(road.stats.bed, 'hold');
  const mine = fake.made.filter((n) => n.tag === 'road');
  assert.ok(mine.filter((n) => !n.gone).length > 40, `nodes of the mode alive in the run: ${mine.filter((n) => !n.gone).length}`);
  assert.ok(visited.events.listeners >= fresh.events.listeners + 15, 'the part has listeners of its own while the run is on');

  // Left as the page leaves a run: the campaign's parts first, then the title.
  visited.end();
  visited.ctx.state.mode = 'title';
  visited.events.emit('ui:quit', {});
  assert.equal(road.stats.open, false);
  assert.equal(road.count(), 0, 'no cue counts as sounding from the moment of leaving');
  assert.equal(visited.part.snapshot().open, false);
  for (let i = 0; i < 60; i++) { fake.currentTime += 1 / 60; visited.audio.update(1 / 60); }

  const left = mine.filter((n) => !n.gone);
  assert.equal(left.length, 0, `${left.length} nodes of the mode are still alive a second after leaving`);
  assert.ok(mine.filter((n) => n.kind === 'oscillator' || n.kind === 'source').every((n) => n.stopped), 'every source the mode started was stopped');
  assert.equal(visited.events.listeners, fresh.events.listeners, 'as many listeners on the bus as a fresh page has');

  // What stands in the sound system now, node for node, against the fresh page.
  assert.deepEqual(standing(visited), standing(fresh));
  assert.equal(standing(fresh).length, fresh.fake.alive().length - fresh.audio.stats.nodes);
  // The buses that fade on a pause are the fresh page's: no fader of the mode is left behind.
  const fadedBy = (stage) => {
    const before = stage.fake.alive().map((n) => (n.gain ? n.gain.writes : 0));
    stage.events.emit('game:pause', {});
    const after = stage.fake.alive().map((n) => (n.gain ? n.gain.writes : 0));
    stage.events.emit('game:resume', {});
    return after.filter((w, i) => w !== before[i]).length;
  };
  assert.equal(fadedBy(visited), fadedBy(fresh));
  // And the heart is the wave game's again.
  const counts = {};
  const restore = watch(['heartbeat'], counts);
  try {
    visited.ctx.state.mode = 'playing';
    visited.ctx.player.health = 5;
    for (let i = 0; i < 90; i++) { fake.currentTime += 1 / 60; visited.audio.update(1 / 60); }
    assert.ok(counts.heartbeat >= 2, 'held by nobody');
  } finally {
    restore();
  }
});

test('campaign sound: left at any moment of the minute, nothing of the mode outlives it; a run entered again starts clean', () => {
  for (const at of [0.5, 2.5, 15.5, 24, 37, 47, 53.5, 60]) {
    const stage = minuteStage();
    stage.run(0, at);
    stage.end();
    stage.fake.currentTime += 0.5;
    stage.audio.update(1 / 60);
    const left = stage.fake.made.filter((n) => n.tag === 'road' && !n.gone).length;
    assert.equal(left, 0, `left at ${at} s: ${left} nodes of the mode alive half a second later`);
    assert.equal(stage.audio.road.count(), 0);
    assert.deepEqual(stage.part.snapshot().held, []);
    // In again: one bed, the room's, and the counters of this run.
    stage.director.resting = true;
    stage.part.enter(stage.chapter, {});
    assert.equal(stage.audio.road.stats.bed, 'room');
    assert.equal(stage.part.snapshot().peak, 0);
    stage.end();
  }
});

// ---- pause ------------------------------------------------------------------------------------

test('campaign sound: a paused run is silent; the heart, the bed and a long cue are back when it goes on', () => {
  const counts = {};
  const restore = watch(['heartbeat', 'tideWarning', 'notice'], counts);
  try {
    const stage = minuteStage();
    const fake = stage.fake;
    const road = stage.audio.road;
    const mine = () => fake.made.filter((n) => n.tag === 'road');
    const buses = mine().filter(leadsOut(mine()));
    const bedBus = buses.find((b) => mine().some((n) => n.outs.includes(b)));
    const cueBus = buses.find((b) => b !== bedBus);

    // Down, 15.2 s in: the warning has been rising for 1.2 of its 3 seconds, and for 2.2 when the game is paused.
    stage.run(0, 15.2);
    stage.survivor.bar = 20;
    stage.survivor.barMax = 40;
    stage.ctx.player.health = 1;
    stage.events.emit('campaign:down', { count: 1, bar: 20 });
    stage.idle(1);
    assert.ok(counts.heartbeat >= 1, 'the heart beats while down');
    assert.deepEqual(stage.part.snapshot().held, ['warning']);
    assert.equal(bedBus.gain.target, MIX_LEVELS.roadBed);
    assert.equal(cueBus.gain.target, MIX_LEVELS.road);

    // Paused: the page stops stepping the run; the sound system goes on being asked.
    stage.ctx.state.mode = 'paused';
    stage.events.emit('game:pause', {});
    assert.equal(bedBus.gain.target, 0, 'the bed fades out with the wave game\'s buses');
    assert.equal(cueBus.gain.target, 0, 'and the mode\'s own cues');
    const beats = counts.heartbeat;
    const played = road.stats.played;
    for (let i = 0; i < 600; i++) { fake.currentTime += 1 / 60; stage.audio.update(1 / 60); }
    assert.equal(counts.heartbeat, beats, 'no beat in ten seconds of pause: neither the mode\'s nor the wave game\'s');
    assert.equal(road.stats.played, played, 'and no cue');
    assert.equal(road.count(), 0, 'the warning was stopped, not left running out of hearing');

    // On again: the buses rise, the warning is taken up where it stood, the heart beats.
    stage.ctx.state.mode = 'playing';
    stage.events.emit('game:resume', {});
    assert.equal(bedBus.gain.target, MIX_LEVELS.roadBed);
    assert.equal(cueBus.gain.target, MIX_LEVELS.road);
    assert.equal(counts.tideWarning, 2, 'the warning again');
    assert.equal(road.count(), 1);
    stage.run(16.2, 17.2);
    assert.ok(counts.heartbeat > beats, 'the heart is back');
    assert.equal(road.stats.bed, 'tide', 'and the bed went on to the tide\'s');
    stage.end();

    // What a warning taken up again is asked for: the rest of its seconds, and how far it had risen.
    const asked = [];
    const again = minuteStage();
    const cue = again.audio.road.cue;
    again.audio.road.cue = (id, params, pos, delay) => { asked.push([id, { ...params }]); return cue(id, params, pos, delay); };
    again.run(0, 15);
    again.events.emit('game:pause', {});
    again.events.emit('game:resume', {});
    const last = asked.filter((a) => a[0] === 'tideWarning').pop();
    assert.ok(Math.abs(last[1].seconds - 2) < 0.05 && Math.abs(last[1].from - 1 / 3) < 0.02, `2 s left, a third risen: ${JSON.stringify(last[1])}`);
    // A notice 3 s into its voice: the rest of the voice, without its chime.
    again.run(15, 36 + S.notice.lead + 3);
    again.events.emit('game:pause', {});
    again.events.emit('game:resume', {});
    const notice = asked.filter((a) => a[0] === 'notice').pop();
    assert.equal(notice[1].chime, false);
    assert.ok(Math.abs(notice[1].seconds - 3) < 0.05, `3 s of the voice left: ${notice[1].seconds}`);
    again.end();
  } finally {
    restore();
  }
});

// ---- the heart, the loudspeaker, the hands ----------------------------------------------------

test('campaign sound: the heart is the bar\'s while down: slow with a full bar, racing with an empty one, the wave game\'s rule held off', () => {
  const beats = [];
  const build = SOUNDS.heartbeat.build;
  SOUNDS.heartbeat.build = (ac, dest, t0, p) => { beats.push({ t: ac.currentTime, level: p.level, tight: p.tight }); return build(ac, dest, t0, p); };
  try {
    const stage = minuteStage();
    stage.director.resting = false;
    stage.ctx.player.health = 1;
    stage.survivor.bar = 40;
    stage.survivor.barMax = 40;
    stage.events.emit('campaign:down', { count: 1, bar: 40 });
    const go = (seconds) => stage.idle(seconds);
    const gaps = () => beats.slice(1).map((b, i) => b.t - beats[i].t);
    go(5);
    const full = gaps();
    assert.ok(full.length >= 3 && full.every((g) => Math.abs(g - S.heart.slow) < 0.04), `a full bar: a beat every ${S.heart.slow} s (${full.map((g) => g.toFixed(2))})`);
    assert.ok(beats.every((b) => b.tight === 0 && b.level === S.heart.soft));
    // With 1 health the wave game's rule would beat every 0.43 s from the first second: it is held off.
    beats.length = 0;
    stage.survivor.bar = 2;
    go(4);
    const empty = gaps().slice(1);
    assert.ok(empty.every((g) => g < S.heart.fast + 0.08), `an emptying bar: ${empty.map((g) => g.toFixed(2))}`);
    assert.ok(beats[beats.length - 1].tight > 0.9 && beats[beats.length - 1].level > 0.95);
    // A blow on the ground: the next beat comes at once (here a quarter of a second after the last one).
    let n = beats.length;
    while (beats.length === n) go(1 / 60);
    go(0.25);
    n = beats.length;
    stage.events.emit('campaign:downhit', { cost: 1.5, bar: 1 });
    go(0.05);
    assert.equal(beats.length, n + 1);
    // Up again: the heart is the wave game's, which beats by health.
    stage.events.emit('campaign:stand', { health: 25, by: 'box' });
    stage.ctx.player.health = 100;
    beats.length = 0;
    go(3);
    assert.equal(beats.length, 0, 'standing with full health: no heart');
    stage.ctx.player.health = 10;
    go(2);
    assert.ok(beats.length >= 2, 'standing with 10 % health: the wave game\'s heart');
    stage.end();
  } finally {
    SOUNDS.heartbeat.build = build;
  }
});

test('campaign sound: a loudspeaker shot out dies in the middle of its notice and stays silent; hands let go stop the working sound', () => {
  const stage = minuteStage();
  const fake = stage.fake;
  const road = stage.audio.road;
  const live = () => fake.made.filter((n) => n.tag === 'road' && !n.gone && n.kind === 'oscillator').length;
  stage.director.resting = false;
  stage.idle(0.5);
  const bed = live();

  stage.events.emit('campaign:notice', { id: 'gate', n: 1, runners: 2 });
  assert.deepEqual(stage.part.snapshot().held, ['notice']);
  assert.ok(live() > bed, 'the notice sounds');
  stage.idle(3);
  assert.equal(road.count(), 1, 'three seconds in, it is still being read out');
  stage.events.emit('campaign:speaker', { id: 'gate', state: 'out', health: 0, saved: 15 });
  assert.deepEqual(stage.part.snapshot().held, []);
  // The voice's throat is an oscillator; the loudspeaker's death is over in 0.6 s. After that: the bed alone.
  stage.idle(0.2);
  assert.equal(road.count(), 1, 'what sounds now is the loudspeaker dying');
  stage.idle(1.3);
  assert.equal(live(), bed, 'the voice is gone, more than two seconds before its end');
  assert.equal(road.count(), 0);
  // A notice left alone runs its length and is then nobody's to hold.
  stage.events.emit('campaign:notice', { id: 'gate', n: 2, runners: 2 });
  stage.idle(S.notice.lead + S.notice.seconds - 0.3);
  assert.equal(road.count(), 1);
  stage.idle(0.8);
  assert.equal(road.count(), 0);
  assert.deepEqual(stage.part.snapshot().held, []);

  // Medicine: begun, let go after a second.
  stage.events.emit('campaign:heal', { phase: 'start', seconds: 3, down: false });
  assert.deepEqual(stage.part.snapshot().held, ['hands']);
  assert.equal(road.count(), 1);
  stage.idle(1);
  stage.events.emit('campaign:heal', { phase: 'cancel' });
  stage.idle(0.3);
  assert.equal(road.count(), 0, 'the working sound stopped with the hands');
  // A chain: begun, broken off.
  stage.events.emit('campaign:ring', { id: 'shutterA', kind: 'chain', state: 'begin', progress: 0 });
  stage.idle(0.7);
  assert.equal(road.count(), 1);
  stage.events.emit('campaign:ring', { id: 'shutterA', kind: 'chain', state: 'break', progress: 0.2 });
  stage.idle(0.3);
  assert.equal(road.count(), 0, 'the rattle stops when the ring breaks');
  // The ring of something that is no chain (the control box) rattles nothing.
  stage.events.emit('campaign:ring', { id: 'gate', kind: 'event', state: 'begin', progress: 0 });
  assert.equal(road.count(), 0);
  // The two refusals are one tick; a gun found is the wave game's sound, not the mode's.
  const played = road.stats.played;
  stage.events.emit('campaign:heal', { phase: 'refused', why: 'full' });
  assert.equal(road.stats.played, played + 1);
  stage.idle(0.3);
  stage.events.emit('campaign:full', { id: 'b2', kind: 'box' });
  assert.equal(road.stats.played, played + 2);
  stage.events.emit('campaign:take', { id: 'w1', kind: 'gun', weapon: 'rifle' });
  assert.equal(road.stats.played, played + 2, 'a gun: the mode plays nothing of its own');
  // A checkpoint that is only the start, or was not stored, is not announced.
  stage.events.emit('campaign:checkpoint', { id: 'start', how: 'start' });
  stage.events.emit('campaign:checkpoint', { id: 'market', how: 'refused' });
  stage.events.emit('campaign:checkpoint', { id: 'market', how: 'resume' });
  assert.equal(road.stats.played, played + 2);
  stage.events.emit('campaign:checkpoint', { id: 'market', how: 'passed' });
  assert.equal(road.stats.played, played + 3);
  stage.end();
});

test('campaign sound: the warning is placed toward the side the tide comes from, and a long cue stays where it is as the listener turns', () => {
  const stage = minuteStage();
  const fake = stage.fake;
  stage.director.resting = false;
  stage.idle(0.2);
  const panOf = (side, yaw) => {
    stage.ctx.camera.rotation.y = yaw;
    const from = fake.made.length;
    stage.events.emit('campaign:tide', { index: 1, side, seconds: 3, total: 9 });
    const panner = fake.made.slice(from).find((n) => n.kind === 'panner');
    return panner;
  };
  // The way ahead is −z. Looking along it (yaw 0) a tide from ahead is in the middle; looking
  // toward +x (yaw −90°), ahead is to the left and behind is to the right.
  assert.ok(Math.abs(panOf('ahead', 0).pan.value) < 0.01, 'ahead, facing ahead: centred');
  assert.ok(panOf('ahead', -Math.PI / 2).pan.value < -0.5, 'ahead, facing right of the way: from the left');
  const behind = panOf('behind', -Math.PI / 2);
  assert.ok(behind.pan.value > 0.5, 'behind, facing right of the way: from the right');
  // The listener turns round while it sounds: the warning moves to the other ear.
  stage.ctx.camera.rotation.y = Math.PI / 2;
  stage.idle(0.1);
  assert.ok(behind.pan.target < -0.5, `followed to the left: ${behind.pan.target}`);
  stage.end();
});

// ---- settings ---------------------------------------------------------------------------------

test('campaign sound: volume and mute act on every new sound: none reaches the output but through the master gain', () => {
  const stage = minuteStage();
  const fake = stage.fake;
  stage.run(0, MINUTE_SECONDS, null);
  // Every cue once more at the end, so that each kind has nodes made in this context.
  for (const id of ROAD_CUES) {
    fake.currentTime += 3;
    stage.audio.road.cue(id, null, { x: 2, y: 1, z: -3 }, 0);
  }
  const mine = fake.made.filter((n) => n.tag === 'road');
  assert.ok(mine.length > 500, `${mine.length} nodes of the mode`);
  // The master gain is the node the settings write to.
  const before = fake.made.map((n) => (n.gain ? n.gain.writes : 0));
  stage.ctx.settings.muted = true;
  stage.events.emit('settings:change', { key: 'muted', value: true });
  const wrote = fake.made.filter((n, i) => n.gain && n.gain.writes !== before[i]);
  assert.equal(wrote.length, 1, 'mute writes to one gain');
  const master = wrote[0];
  assert.equal(master.gain.target, 0, 'muted: the master is at nothing');
  stage.ctx.settings.muted = false;
  stage.ctx.settings.volume = 0.25;
  stage.events.emit('settings:change', { key: 'volume', value: 0.25 });
  assert.equal(master.gain.target, Math.pow(0.25, 1.5), 'volume: the same gain');

  // Wiring as it was made (a node let go has no outputs left, so the graph is read from a record of every connection).
  const reach = (start, without) => {
    const seen = new Set([start]);
    const queue = [start];
    while (queue.length) {
      const n = queue.pop();
      if (n === fake.destination) return true;
      for (const to of n.wired) if (to !== without && !seen.has(to) && to.wired) { seen.add(to); queue.push(to); }
    }
    return false;
  };
  const wired = fake.made.filter((n) => n.wired && n.wired.length > 0);
  assert.ok(wired.length > 0);
  let checked = 0;
  for (const n of mine) {
    if (!n.wired || n.wired.length === 0) continue;
    // A node that drives a parameter (an LFO's depth) leads nowhere by itself; one that leads to the output must pass the master.
    if (reach(n, null)) {
      checked += 1;
      assert.equal(reach(n, master), false, `a ${n.kind} of the mode reaches the output past the master`);
    }
  }
  assert.ok(checked > 400, `${checked} nodes of the mode lead to the output, each through the master`);
  stage.end();
});

// ---- the bus (src/campaign/bus.js, busout.js) ----------------------------------------------------

const BUS_CUES = ['busTry', 'busCatch', 'busIdle', 'busDoor', 'busLeave'];

/** The finale's stage (tools/lib/sound-minute.js), with every call of one of the bus's cues written down: [second, id, params, from now]. */
function finaleStage(options = {}) {
  const stage = minuteStage({ finale: true, ...options });
  stage.calls = [];
  const { road } = stage.audio;
  const { cue } = road;
  road.cue = (id, params, pos, delay) => {
    const handle = cue(id, params, pos, delay);
    if (id.startsWith('bus')) stage.calls.push([Math.round((stage.fake.currentTime - 1) * 100) / 100, id, { ...params }, delay, handle, pos]);
    return handle;
  };
  /** How many of the engine's cues sound now. */
  stage.engines = () => stage.calls.filter(([, id, , , handle]) => id !== 'busDoor' && id !== 'busTry' && id !== 'busCatch' && road.sounds(handle)).length;
  return stage;
}

test('campaign sound: the end in the yard at its loudest, with the three companions firing, two lamps going out and coming on, a tide\'s warning: never more than 24 one-shot voices, 8 of them never the companions\' or a cue\'s, never more than four cues, and every shot heard', () => {
  const counts = {};
  const LAMPS = ['lampHook', 'lampOut', 'lampLit'];
  const restore = watch([...GUNS, ...BUS_CUES, ...LAMPS], counts);
  try {
    const stage = finaleStage({ squad: true });
    const { road } = stage.audio;
    const { stats } = stage.audio;
    const shots = { pistol: 0, rifle: 0, smg: 0 };
    for (const [, what, payload] of stage.script) if (what === 'weapon:fire') shots[payload.weaponId] += 1;
    let live = 0;
    stage.run(0, FINALE_SECONDS, () => { live = Math.max(live, stats.live[0] + stats.live[1]); });
    assert.ok(live <= 24, `one-shot voices at once: ${live} of 24`);
    assert.ok(road.stats.peakOwn <= 16, `companions and cues together: ${road.stats.peakOwn} of 16`);
    assert.ok(road.stats.peakCues <= 4 && road.stats.peakCues >= 3, `cues at once: ${road.stats.peakCues}`);
    for (const id of GUNS) assert.equal(counts[id], shots[id], `${id}: every one of its shots was played`);
    assert.deepEqual(BUS_CUES.map((id) => counts[id]), [1, 1, 1, 4, 1], 'one try that fails, one that catches, the engine, the door four times, the way out');
    assert.deepEqual(LAMPS.map((id) => counts[id]), [2, 2, 2], 'and each of the two lamps: the hook, the dark, the light again');
    stage.end();
  } finally { restore(); }
});

test('campaign sound: a try is heard at every try, more hopeful each time; the one that catches is the catch and the engine under it', () => {
  const stage = finaleStage();
  const of = CONFIG.campaign.bus.tries.length;
  const tell = (phase, n) => stage.events.emit('campaign:bus', { phase, n, of, who: 'zhou', x: 0, z: 0 });
  for (let n = 1; n < of; n++) { tell('try', n); stage.idle(3); }
  assert.deepEqual(stage.calls.map(([, id, p]) => [id, Math.round(p.hope * 100) / 100]), [['busTry', 0], ['busTry', 0.33], ['busTry', 0.67], ['busTry', 1]]);
  assert.equal(stage.engines(), 0);
  stage.calls.length = 0;
  tell('try', of);
  tell('catch', of);
  assert.deepEqual(stage.calls.map(([, id, , delay]) => [id, delay || 0]), [['busCatch', 0], ['busIdle', S.bus.under]], 'one sound, not two on top of each other');
  assert.ok(stage.part.snapshot().held.includes('engine'));
  stage.end();
});

test('campaign sound: the running engine never stops by itself: its pieces join, never more than two at once; one that loses its voice begins again', () => {
  const stage = finaleStage();
  const { road } = stage.audio;
  stage.events.emit('campaign:bus', { phase: 'catch', n: 5, of: 5, who: 'zhou', x: 0, z: 0 });
  let least = 9;
  let most = 0;
  for (let i = 0; i < 60 * 100; i++) {
    stage.idle(1 / 60);
    const n = stage.engines();
    least = Math.min(least, n);
    most = Math.max(most, n);
  }
  assert.deepEqual([least, most], [1, 2], 'through a hundred seconds with the door open');
  assert.equal(stage.calls.filter(([, id]) => id === 'busIdle').length, 3, 'in three pieces');
  // The pool takes its voice (or the cap does): it is back at the next step.
  const last = stage.calls.at(-1)[4];
  road.stop(last, 0);
  assert.equal(stage.engines(), 0);
  stage.idle(2 / 60);
  assert.equal(stage.engines(), 1);
  // It is heard from the engine, which goes with the bus.
  const pos = stage.calls.at(-1)[5];
  const was = { ...pos };
  stage.bus.state.x += 5;
  stage.idle(1 / 60);
  assert.ok(Math.abs(pos.x - was.x - 5) < 1e-9, 'and with it');
  stage.end();
});

test('campaign sound: the engine stops with a pause and is back after it; it ends with a lost try, when the run is left, and after the scene of the end', () => {
  const running = () => {
    const stage = finaleStage();
    stage.events.emit('campaign:bus', { phase: 'catch', n: 5, of: 5, who: 'zhou', x: 0, z: 0 });
    stage.idle(5);
    assert.equal(stage.engines(), 1);
    return stage;
  };
  let s = running();
  s.events.emit('game:pause', {});
  s.fake.currentTime += 0.5;
  s.audio.update(1 / 60);
  assert.equal(s.engines(), 0, 'paused: silent');
  s.events.emit('game:resume', {});
  assert.equal(s.engines(), 1, 'and on again');

  s.part.end({ done: false, failed: true });
  s.fake.currentTime += 1;
  s.audio.update(1 / 60);
  assert.equal(s.engines(), 0, 'a lost try');
  assert.equal(s.audio.road.stats.bed, 'none');
  s.part.enter(s.chapter, { resume: true });
  s.idle(3);
  assert.equal(s.engines(), 0, 'and the next begins with a bus that is still');
  s.end();

  s = running();
  s.end();
  s.fake.currentTime += 1;
  s.audio.update(1 / 60);
  assert.equal(s.engines(), 0, 'left for the title');
  assert.ok(!s.fake.alive().some((n) => n.tag === 'road'), 'with every node of it');

  // The end: the way out takes over from the engine, the wind stays, and with the end screen the bus is lost in the night.
  s = running();
  s.part.end({ done: true, view: 'bus', aboard: ['zhou', 'you'], left: [] });
  assert.deepEqual([s.calls.at(-1)[1], s.engines()], ['busLeave', 1]);
  assert.equal(s.audio.road.stats.bed, 'none', 'out in the open: the night\'s wind, not the silence behind a shutter');
  for (let i = 0; i < 60 * CONFIG.campaign.bus.leave.time; i++) { s.fake.currentTime += 1 / 60; s.part.during(); s.audio.update(1 / 60); }
  assert.equal(s.engines(), 1, 'through the whole of the scene');
  s.events.emit('campaign:end', { failed: false });
  assert.equal(s.engines(), 0, 'fading');
  s.fake.currentTime += S.bus.fade * 6 + 0.1;
  s.audio.update(1 / 60);
  assert.equal(s.audio.road.count(), 0);
  s.end();
});

test('campaign sound: what is held of the Mole, the Gong-Beater and the Lamp-Snuffer ends when a shutter comes down behind the squad, and after the run\'s end nothing of them is heard at all', () => {
  const stage = finaleStage();
  const { events, part, audio } = stage;
  const begin = () => {
    events.emit('campaign:special:mole', { phase: 'crack', whom: 'you', x: 0, z: 0, seconds: 3 });
    events.emit('campaign:special:lamp', { phase: 'strike', lamp: 0, zone: 'yard', x: -12, z: 6 });
  };
  const held = () => part.snapshot().held.filter((slot) => ['dig', 'crack', 'hold', 'hook'].includes(slot));
  begin();
  assert.deepEqual(held().sort(), ['crack', 'hook']);
  events.emit('campaign:door', { id: 'shutterC', kind: 'shutter', step: 1, open: true });
  assert.deepEqual(held().sort(), ['crack', 'hook'], 'one that goes up ends nothing');
  events.emit('campaign:door', { id: 'shutterB', kind: 'shutter', step: 0, open: false });
  assert.deepEqual(held(), []);
  part.end({ done: true, view: 'bus', aboard: ['zhou', 'you'], left: [] });
  let cues = 0;
  const { cue } = audio.road;
  audio.road.cue = (...how) => { cues += 1; return cue(...how); };
  begin();
  for (const phase of ['out', 'lit']) events.emit('campaign:special:lamp', { phase, lamp: 0, zone: 'yard', x: -12, z: 6 });
  events.emit('campaign:special:gong', { phase: 'stroke', x: -4, z: -26, n: 1, of: 3, loud: 1 });
  assert.deepEqual([cues, held()], [0, []]);
  stage.end();
});

test('campaign sound: the bus\'s door is heard whenever it begins to fold, whoever moves it, once each way', () => {
  const stage = finaleStage();
  const door = (to) => { for (let i = 0; i < 60; i++) { const d = stage.bus.state.door; stage.bus.state.door = to > d ? Math.min(to, d + 1 / 42) : Math.max(to, d - 1 / 42); stage.idle(1 / 60); } };
  door(1);
  stage.idle(2);
  door(0);
  assert.deepEqual(stage.calls.map(([, id, p]) => [id, p.open]), [['busDoor', true], ['busDoor', false]]);
  // Turned round half way, it is heard turning.
  stage.bus.state.door = 0.3; stage.idle(1 / 60);
  stage.bus.state.door = 0.2; stage.idle(1 / 60);
  assert.deepEqual(stage.calls.slice(2).map(([, id, p]) => [id, p.open]), [['busDoor', true], ['busDoor', false]]);
  stage.end();

  // A chapter without a bus: nothing of this.
  const road = minuteStage();
  let asked = 0;
  const { cue } = road.audio.road;
  road.audio.road.cue = (id, ...rest) => { if (id.startsWith('bus')) asked += 1; return cue(id, ...rest); };
  road.events.emit('campaign:bus', { phase: 'try', n: 1, of: 5 });
  road.events.emit('campaign:bus', { phase: 'catch', n: 5, of: 5 });
  road.part.during();
  road.idle(1);
  assert.equal(asked, 0);
  road.end();
});

// ---- the lamps before a tide ------------------------------------------------------------------

const D = S.dip;

test('omens: the shape of a dip: twice in the warning\'s seconds, down to the config\'s depth, full again between and after', () => {
  assert.equal(D.reach, 60, 'lamps within 60 m');
  assert.equal(D.at.length, 2, 'twice');
  const seconds = CONFIG.campaign.director.tide.warn;
  const samples = [];
  for (let t = 0; t <= seconds + 0.5; t += 1 / 120) samples.push(dipLevel(D, t, seconds));
  assert.ok(samples.every((v) => v >= D.depth - 1e-9 && v <= 1));
  // Count the dips: runs of samples below full.
  let dips = 0;
  for (let i = 1; i < samples.length; i++) if (samples[i] < 1 && samples[i - 1] === 1) dips += 1;
  assert.equal(dips, 2);
  assert.ok(Math.abs(Math.min(...samples) - D.depth) < 0.01, 'each reaches the depth');
  assert.equal(dipLevel(D, 0, seconds), 1);
  assert.equal(dipLevel(D, (D.at[0] + D.width + D.at[1]) / 2 * seconds, seconds), 1, 'full between the two');
  assert.ok(D.at[1] + D.width < 1, 'the second dip is over before the tide is there');
  assert.equal(dipLevel(D, seconds, seconds), 1);
  assert.equal(dipLevel(D, seconds + 1, seconds), 1);
  assert.equal(dipLevel(D, -1, seconds), 1);
  assert.equal(dipLevel(D, 1, 0), 1, 'a warning of no length dips nothing');
});

/** The real chapter world on a stand-in arena, with the omens part of a run on it. */
function omenStage() {
  const materials = {};
  for (const name of ['concrete', 'metal', 'wood', 'paint', 'matte', 'glow', 'signGlow', 'signLit', 'signFlicker']) materials[name] = new THREE.MeshBasicMaterial();
  const lights = [];
  for (let i = 0; i < 6; i++) lights.push({ x: 0, y: 0, z: 0, intensity: -1, distance: 0, writes: 0 });
  const moon = new THREE.DirectionalLight();
  const shared = {
    materials, lampCount: 6, moon,
    setLamp(i, x, y, z, color, distance, intensity) { Object.assign(lights[i], { x, y, z, distance, intensity }); lights[i].writes += 1; },
  };
  const arenaWorld = { shared, colliders: [], barrelSpots: [], bounds: { minX: -45, maxX: 45, minZ: -45, maxZ: 45 }, playerStart: { x: 0, z: 0, yaw: 0 }, setVisible() {}, raycast: () => null };
  const events = countingEvents();
  const player = { pos: new THREE.Vector3(0, 0, -60), yaw: 0 };
  const ctx = {
    config: CONFIG, events, scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(),
    renderer: { capabilities: { getMaxAnisotropy: () => 1 } }, world: arenaWorld, player, rng: mulberry32(7),
  };
  ctx.arena = { world: arenaWorld };
  const level = compileLevel(LEVEL);
  const world = createLevelWorld(ctx, level);
  ctx.camera.position.set(0, 1.6, -60);
  world.setVisible(true);
  const host = { run: {}, chapter: { level, world }, playing: true, part: () => null };
  const omens = createOmens(ctx, host);
  const glass = world.group.getObjectByName('level:glows');
  const halos = world.group.getObjectByName('level:halos');
  const color = new THREE.Color();
  const bright = (head) => { glass.getColorAt(head.glow, color); return color.r + color.g + color.b; };
  const halo = (head) => {
    if (!world.glows[head.glow].halo) return -1;
    const c = halos.geometry.attributes.color;
    const k = world.glows.slice(0, head.glow + 1).filter((g) => g.halo).length - 1;
    return c.getX(k) + c.getY(k) + c.getZ(k);
  };
  const look = () => world.lampHeads.map((h) => (h.glow < 0 ? 'dead' : `${h.lit} ${h.level} ${bright(h).toFixed(4)} ${halo(h).toFixed(4)}`));
  const power = () => lights.map((l) => Math.round(l.intensity * 1e4) / 1e4);
  const count = () => {
    let objects = 0;
    const kinds = new Set();
    ctx.scene.traverse((o) => { objects += 1; if (o.material) kinds.add(o.material); if (o.geometry) kinds.add(o.geometry); });
    return { objects, resources: kinds.size, lights: lights.length };
  };
  return { ctx, events, player, level, world, host, omens, lights, bright, halo, look, power, count };
}

test('omens: the burning lamps within 60 m dip twice in a warning: glass, halo and pooled light; nothing is created and all is as it was after', () => {
  const s = omenStage();
  const { world, omens, events, player } = s;
  const seconds = CONFIG.campaign.director.tide.warn;
  for (let i = 0; i < 30; i++) world.update(0.1);
  const before = { look: s.look(), power: s.power(), count: s.count() };
  const near = world.lampHeads.map((h, i) => i).filter((i) => world.lampHeads[i].lit && Math.hypot(world.lampHeads[i].x - player.pos.x, world.lampHeads[i].z - player.pos.z) <= D.reach);
  const far = world.lampHeads.map((h, i) => i).filter((i) => world.lampHeads[i].lit && !near.includes(i));
  assert.ok(near.length >= 3 && far.length >= 3, `${near.length} lamps in reach, ${far.length} beyond it`);

  const listening = events.listeners;
  omens.enter(s.host.chapter, {});
  assert.equal(events.listeners, listening + 1, 'it listens for the warning while a run is on');
  events.emit('campaign:tide', { index: 1, side: 'ahead', seconds, total: 9 });
  assert.deepEqual(omens.snapshot(), { dipping: true, lamps: near.length, level: 1, warnings: 1 });

  // Step through the warning at the game's frame rate and watch one lamp in reach and its pooled light.
  const lamp = world.lampHeads[near.find((i) => world.glows[world.lampHeads[i].glow].halo)];
  const full = { glass: s.bright(lamp), halo: s.halo(lamp) };
  const slot = () => s.lights.find((l) => l.x === lamp.x && l.z === lamp.z);
  assert.ok(slot() && slot().intensity === lamp.power, 'one of the six lights stands on it');
  const seen = [];
  let lowest = { glass: 9, halo: 9, power: 9 };
  for (let t = 0; t < seconds + 0.2; t += 1 / 60) {
    omens.step(1 / 60);
    world.update(1 / 60);
    seen.push(lamp.level);
    lowest = { glass: Math.min(lowest.glass, s.bright(lamp) / full.glass), halo: Math.min(lowest.halo, s.halo(lamp) / full.halo), power: Math.min(lowest.power, slot().intensity / lamp.power) };
    for (const i of far) assert.equal(world.lampHeads[i].level, 1, 'a lamp beyond reach does not dip');
    assert.deepEqual(s.count(), before.count, 'no object, material or geometry more in the scene, and six lights');
  }
  let dips = 0;
  for (let i = 1; i < seen.length; i++) if (seen[i] < 1 && seen[i - 1] === 1) dips += 1;
  assert.equal(dips, 2, 'it dipped twice');
  for (const what of ['glass', 'halo', 'power']) assert.ok(Math.abs(lowest[what] - D.depth) < 0.02, `${what} fell to ${lowest[what].toFixed(3)} of itself`);

  // The warning over: every lamp, every halo and every light as before it.
  assert.deepEqual(omens.snapshot(), { dipping: false, lamps: 0, level: 1, warnings: 1 });
  assert.deepEqual(s.look(), before.look);
  assert.deepEqual(s.power(), before.power);
  omens.leave();
  assert.equal(events.listeners, listening);
});

test('omens: every lamp is as it was when the run ends, when it is left and at the next start; a lamp that is out stays out', () => {
  const s = omenStage();
  const { world, omens, events, player } = s;
  const seconds = CONFIG.campaign.director.tide.warn;
  for (let i = 0; i < 30; i++) world.update(0.1);
  const before = { look: s.look(), power: s.power() };
  const deep = () => { for (let t = 0; t < (D.at[0] + D.width / 2) * seconds; t += 1 / 60) { omens.step(1 / 60); world.update(1 / 60); } };
  const dipped = () => world.lampHeads.filter((h) => h.level < 1).length;

  // In the middle of a dip the run ends.
  omens.enter(s.host.chapter, {});
  events.emit('campaign:tide', { index: 1, side: 'ahead', seconds, total: 9 });
  deep();
  assert.ok(dipped() >= 3, `${dipped()} lamps are down`);
  omens.end({ done: false, failed: true });
  world.update(1 / 60);
  assert.equal(dipped(), 0);
  assert.deepEqual(s.look(), before.look, 'ended in a dip');
  assert.deepEqual(s.power(), before.power);

  // In the middle of a dip the run is left.
  events.emit('campaign:tide', { index: 2, side: 'behind', seconds, total: 9 });
  deep();
  assert.ok(dipped() >= 3);
  omens.leave();
  world.update(1 / 60);
  assert.deepEqual(s.look(), before.look, 'left in a dip');
  assert.deepEqual(s.power(), before.power);
  events.emit('campaign:tide', { index: 3, side: 'ahead', seconds, total: 9 });
  assert.equal(omens.snapshot().dipping, false, 'left: a warning is nobody\'s business');

  // A run is started again from a checkpoint without the last one being left (a restart), in the middle of a dip.
  omens.enter(s.host.chapter, {});
  events.emit('campaign:tide', { index: 1, side: 'ahead', seconds, total: 9 });
  deep();
  assert.ok(dipped() >= 3);
  omens.enter(s.host.chapter, { resume: true });
  world.update(1 / 60);
  assert.deepEqual(s.look(), before.look, 'started again in a dip');
  assert.deepEqual(s.power(), before.power);
  assert.equal(omens.snapshot().warnings, 0);
  assert.equal(events.listeners, 1, 'and it listens once, not twice');
  // Whatever left a lamp low (a level the part does not remember): a start puts it back.
  const stray = world.lampHeads.findIndex((h) => h.lit && h.glow >= 0);
  world.setLampLevel(stray, 0.4);
  omens.enter(s.host.chapter, {});
  assert.equal(world.lampHeads[stray].level, 1);

  // A lamp put out for another reason, before the warning and in the middle of it: out through the dip and after.
  const near = world.lampHeads.map((h, i) => i).filter((i) => world.lampHeads[i].lit && Math.hypot(world.lampHeads[i].x - player.pos.x, world.lampHeads[i].z - player.pos.z) <= D.reach);
  const [first, second] = near;
  world.setLamp(first, false);
  const out = s.bright(world.lampHeads[first]);
  events.emit('campaign:tide', { index: 1, side: 'ahead', seconds, total: 9 });
  assert.equal(omens.snapshot().lamps, near.length - 1, 'a lamp that is out is not among those that dip');
  deep();
  world.setLamp(second, false);
  assert.equal(s.bright(world.lampHeads[second]), out, 'put out in the middle of a dip: dark at once');
  for (let t = 0; t < seconds; t += 1 / 60) { omens.step(1 / 60); world.update(1 / 60); }
  for (const i of [first, second]) {
    assert.equal(world.lampHeads[i].lit, false, 'still out when the warning is over');
    assert.equal(s.bright(world.lampHeads[i]), out);
    assert.equal(world.lampHeads[i].level, 1);
  }
  assert.ok(!s.lights.some((l) => l.intensity > 0 && near.slice(0, 2).some((i) => world.lampHeads[i].x === l.x && world.lampHeads[i].z === l.z)), 'no pooled light on either');
  // Lit again later, it burns at its full level.
  world.setLamp(second, true);
  assert.equal(`${world.lampHeads[second].lit} ${s.bright(world.lampHeads[second]).toFixed(4)}`, before.look[second].split(' ').filter((_, k) => k !== 1 && k !== 3).join(' '));
  // A dead lamp, and a lamp the chapter does not have.
  const dead = world.lampHeads.findIndex((h) => h.glow < 0);
  if (dead >= 0) assert.equal(world.setLampLevel(dead, 0.5), false);
  assert.equal(world.setLampLevel(999, 0.5), false);
  omens.leave();
});

// ---- the chapter that plays before a sheet (src/campaign/filmsound.js) ---------------------------------

const LONG = ['filmTune', 'crickets', 'genRun', 'projector'];
const FILM_CUES = [...LONG, 'filmShot', 'filmTone', 'genCough', 'genWork', 'genCatch', 'reelWork', 'crowdTurn', 'lastGroan', 'nearBreath', 'ownBreath', 'leaves', 'storeDoor', 'voice'];

/** Note every call of the sound system's road: [seconds of the stage, id, params, place]. */
function noteCues(stage) {
  const list = [];
  const road = stage.audio.road;
  const cue = road.cue;
  road.cue = (id, params, pos, after) => {
    const handle = cue(id, params, pos, after);
    list.push({ t: stage.fake.currentTime - 1, id, params: params || {}, pos, handle });
    return handle;
  };
  return list;
}

test('film sound: in the scripted minute of the last reel never more than three long voices, four cues, sixteen of the mode and twenty-four in all, with the companions firing all the way; every shot of the gun is heard', (t) => {
  const counts = {};
  const restore = watch([...GUNS, ...FILM_CUES], counts);
  try {
    const stage = minuteStage({ squad: true, film: true });
    const road = stage.audio.road;
    const stats = stage.audio.stats;
    const shots = { pistol: 0, rifle: 0, smg: 0 };
    for (const [, what, payload] of stage.script) if (what === 'weapon:fire') shots[payload.weaponId] += 1;
    let peakLive = 0;
    let peakLong = 0;
    stage.run(0, FILM_SECONDS, () => {
      peakLive = Math.max(peakLive, stats.live[0] + stats.live[1]);
      peakLong = Math.max(peakLong, road.longs());
    });
    const R = road.stats;
    t.diagnostic(`the film's minute: one-shot voices at once ${R.peakLive} of 24 (frame by frame ${peakLive}); long ${R.peakLongs} of 3; cues ${R.peakCues} of 4, ${R.dropped} left out, ${R.stolen} given way; the companions ${R.peakGuns}; companions, cues and long together ${R.peakOwn} of 16; of the player's shots ${shots.pistol + shots.rifle + shots.smg}`);
    assert.ok(R.peakLongs === 3 && peakLong === 3, `long voices at once: ${R.peakLongs}`);
    assert.ok(R.peakCues <= 4, `cues at once: ${R.peakCues}`);
    assert.ok(R.peakLive <= 24 && peakLive <= 24, `one-shot voices at once: ${R.peakLive}`);
    assert.ok(R.peakOwn <= 16, `of the mode at once: ${R.peakOwn}, so ${24 - R.peakOwn} are never its`);
    for (const id of GUNS) assert.equal(counts[id], shots[id], `${id}: every one of its ${shots[id]} shots was played`);
    for (const id of FILM_CUES) assert.ok(counts[id] >= (id === 'leaves' ? 0 : 1), `${id} was played`);
    assert.equal(counts.filmTone, 5, 'five numbers, five tones');
    assert.equal(counts.filmShot, 2, 'one shot in the film, heard as the run begins and again on the last reel');
    stage.end();
    stage.fake.currentTime += 0.5;
    stage.audio.update(1 / 60);
    assert.equal(stage.fake.made.filter((n) => n.tag === 'road' && !n.gone).length, 0, 'and nothing of it is left when the run is');
  } finally {
    restore();
  }
});

test('film sound: the tune is there while the film plays and at no other time: it sinks with the tell, ends with the dark, and stands where the picture stands', () => {
  const stage = minuteStage({ film: true });
  const road = stage.audio.road;
  const cues = noteCues(stage);
  const sounding = () => cues.some((c) => c.id === 'filmTune' && c.handle && road.sounds(c.handle));
  const turns = [];
  const turn = road.turn;
  road.turn = (handle, rate, seconds) => { turns.push([stage.fake.currentTime - 1, rate, seconds]); turn(handle, rate, seconds); };
  const wrong = [];
  let frames = 0;
  let since = 9;
  let was = false;
  stage.run(0, FILM_SECONDS, (time) => {
    const s = stage.film.snap;
    since = s.plays === was ? since + MINUTE_STEP : 0;
    was = s.plays;
    // (The hundredth parts of a second in which it ends or begins; and the chapter's first ones, in which its tape is laid.)
    if (since < 0.15 || !cues.some((c) => c.id === 'filmTune')) return;
    frames += 1;
    // Where the strain has run out before its scene has, the script has skipped: it is not asked for there.
    if (sounding() && !s.plays) wrong.push(`${time.toFixed(2)} heard`);
    if (!sounding() && s.plays && stage.part.snapshot().film.strain && stage.part.snapshot().film.at < 7.5) wrong.push(`${time.toFixed(2)} not`);
  });
  assert.ok(frames > 3000 && wrong.length === 0, `${wrong.length} of ${frames} frames in which the tune was heard in the dark, or not in the light: ${wrong.slice(0, 9)}`);
  // Three seconds before the generator stands still, down to seven tenths; and then all the way.
  const told = turns.filter(([, rate]) => rate === S.film.sink);
  assert.ok(told.length >= 3 && Math.abs(told[0][0] - 6) < 0.05 && told[0][2] === CONFIG.campaign.film.tell.road, `the first tell: ${told[0]}`);
  // The strains are the scenes: two round the road, the last reel's own on the last reel, the wolves with their shot.
  const strains = cues.filter((c) => c.id === 'filmTune').map((c) => c.params.strain);
  assert.equal(strains[0], 'fire', 'the run begins in the middle of the film: with its wolves');
  assert.ok(cues.find((c) => c.id === 'filmTune').t < 3, 'the first of them as soon as its tape is laid');
  assert.ok(strains.includes('walk2') && strains.includes('last') && strains.includes('fire'), strains.join(' '));
  assert.ok(strains.indexOf('last') > strains.lastIndexOf('walk2'));
  const wolves = cues.find((c) => c.id === 'filmTune' && c.params.strain === 'fire');
  const shot = cues.find((c) => c.id === 'filmShot');
  const into = shot.t - wolves.t + (wolves.params.from || 0);
  assert.ok(Math.abs(into - S.film.shotAt) < 0.05, `the film's shot ${into} s into its scene`);
  assert.ok(cues.filter((c) => c.id === 'filmTune').every((c) => c.pos && c.pos.z === -380.6), 'and it comes from the sheet');
  stage.end();
});

test('film sound: light is quieter than the dark, the crowd falls silent one after another, and between the end and the turn there is one breath', () => {
  const stage = minuteStage({ film: true });
  const cues = noteCues(stage);
  const beds = [];
  stage.run(0, FILM_SECONDS, (time) => {
    const bed = stage.audio.road.stats.bed;
    if (!beds.length || beds[beds.length - 1][1] !== bed) beds.push([time, bed]);
  });
  assert.deepEqual(beds.map((b) => b[1]), ['field', 'night', 'field', 'night', 'field', 'night', 'field', 'hush', 'night'], beds.map((b) => `${b[0].toFixed(1)} ${b[1]}`).join(', '));
  assert.ok(ROAD_BEDS.hush.hum === 0 && ROAD_BEDS.hush.drone === 0 && ROAD_BEDS.hush.wind === 0, 'nothing at all');
  // The nearest four of ten who hunted, from near to far, none on top of another.
  const last = cues.filter((c) => c.id === 'lastGroan' && c.t < 26);
  assert.equal(last.length, S.film.crowd.last);
  for (let i = 1; i < last.length; i++) {
    assert.ok(last[i].t - last[i - 1].t > 0.3, 'one after another');
    const far = (c) => Math.hypot(c.pos.x - 6.6, c.pos.z + 178);
    assert.ok(far(last[i]) >= far(last[i - 1]) - 1e-9, 'and each farther than the last');
  }
  // From the end to the turn: the breath, and nothing else of the mode begins.
  const over = 63;
  const quiet = cues.filter((c) => c.t > over - 0.01 && c.t < over + 1.15);
  assert.deepEqual(quiet.map((c) => c.id), ['ownBreath']);
  assert.ok(cues.some((c) => c.id === 'crowdTurn' && c.t > over + 1.15), 'and then they turn');
  // Whoever is about to be touched breathes, and not twice in a moment.
  const breaths = cues.filter((c) => c.id === 'nearBreath');
  assert.ok(breaths.length >= 1);
  stage.end();
});

test('film sound: a pause in the middle of a strain is silent, and the tune goes on where it stood, sunk as far as it had sunk', () => {
  const stage = minuteStage({ film: true });
  const road = stage.audio.road;
  const cues = noteCues(stage);
  stage.run(0, 7.2);                                    // 1.2 of the three seconds of the tell
  assert.equal(road.longs(), 2, 'the loudspeaker and the crickets: the generator is coughing, which is no long voice');
  const before = stage.part.snapshot().film;
  stage.ctx.state.mode = 'paused';
  stage.events.emit('game:pause', {});
  stage.fake.currentTime += 0.3;
  stage.audio.update(1 / 60);
  assert.equal(road.longs(), 0, 'none of the three sounds');
  stage.fake.currentTime += 20;
  stage.ctx.state.mode = 'playing';
  stage.events.emit('game:resume', {});
  const mark = cues.length;
  stage.idle(0.05);
  const again = cues.slice(mark).find((c) => c.id === 'filmTune');
  assert.ok(again && again.handle, 'and it sounds again');
  assert.ok(Math.abs(again.params.from - before.at) < 0.1, `it stood at ${before.at} s and goes on at ${again.params.from}`);
  assert.ok(again.params.rate < 0.92 && again.params.rate > 0.8, `at ${again.params.rate} of its speed`);
  stage.end();
});

test('film sound: the ring at the generator and at the machine is heard, taken up again where it was let go, and a companion\'s hand likewise', () => {
  const stage = minuteStage({ film: true });
  const cues = noteCues(stage);
  stage.run(0, FILM_SECONDS);
  const work = cues.filter((c) => c.id === 'genWork');
  assert.equal(work.length, 2);
  assert.equal(work[0].params.from, 0);
  assert.ok(Math.abs(work[1].params.from - 0.4) < 1e-9 && Math.abs(work[1].params.seconds - 0.6 * CONFIG.campaign.film.gen.time) < 1e-9, JSON.stringify(work[1].params));
  assert.equal(cues.filter((c) => c.id === 'genCatch').length, 1);
  const reel = cues.filter((c) => c.id === 'reelWork');
  assert.equal(reel.length, 1, 'the companion\'s');
  const door = cues.filter((c) => c.id === 'storeDoor').map((c) => [c.params.share, c.t]);
  assert.deepEqual(door.map((d) => d[0]), ['line', 'hand', 'open']);
  const [, hand, open] = CONFIG.campaign.film.over.door;
  assert.ok(Math.abs(door[2][1] - door[1][1] - (open - hand - S.film.roll)) < 0.05, 'the door is heard to go up as it is seen to');
  stage.end();
});

test('film sound: in chapter 1 nothing of it is made: no tape, no long voice, no word of it in the part\'s answer', () => {
  const counts = {};
  const restore = watch(FILM_CUES, counts);
  try {
    const stage = minuteStage({ squad: true });
    const buffers = stage.fake.buffers;
    stage.run(0, MINUTE_SECONDS);
    assert.deepEqual(counts, Object.fromEntries(FILM_CUES.map((id) => [id, 0])));
    assert.equal(stage.fake.buffers, buffers, 'no buffer was laid');
    assert.equal(stage.audio.road.stats.peakLongs, 0);
    assert.equal('film' in stage.part.snapshot(), false);
    stage.end();
  } finally {
    restore();
  }
});
