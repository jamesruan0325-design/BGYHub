// A scripted minute of a campaign run for the ear's two proofs: the Node test that counts voices
// (test/campaign-sound.test.js) and the offline mix of tools/sound-render.mjs. Both play the same
// minute through the real sound system (src/audio.js) and the real part (src/campaign/sound.js);
// only the AudioContext differs: a stand-in that counts in Node, an offline one in the browser.
//
// The minute: the room, the first chain, Quiet, Dread, a tide's warning from ahead and the tide
// with gunfire, three sleepers waking, ammunition, a medicine box, a checkpoint, the gate started,
// a hold with two notices (the second with three sleepers woken by it and a grenade picked up
// while the gate moves) and the loudspeaker shot out in the middle of that one, going down,
// a blow on the ground, standing up; and from Dread into the tide all three of the journey's own infected at
// once: the Gong-Beater's alarm, a Mole that has somebody by the legs, a lamp under the Lamp-Snuffer's hook.
// Gunfire runs through most of it: single pistol shots, the rifle and the submachine gun at their own
// rates of fire, with hits, kills and groans.
//
// With `squad` asked for, the three companions fire through all of it as well, each as fast as
// its gun fires, magazine after magazine (the submachine gun without the rests between its
// bursts): more than any tide asks of them, and what the sound system must still carry.
//
// With `finale` asked for, another script is played instead: the last three quarters of a minute of
// the yard (src/campaign/bus.js), drawn together to where most is heard at once. The fourth try and
// the one that catches, the door, the player and a companion getting in, the bus pulling out, with
// gunfire, runners, a companion down and the player's own hands on a medicine box all the way; the
// Lamp-Snuffer at one of the yard's lamps under each of the two tries and both lit again from the box, and
// the warning of a tide the road had begun before the hand was on the door.
//
// With `film` asked for: a minute of the chapter that plays before a sheet, drawn together to where most is
// heard at once (filmScript). It begins on the road beside the generator, while the film plays: the tell, the
// generator that coughs, the dark with a tide in it and all the guns, oil and three pulls, light. Then the
// ground: the machine beside the player, the reel run out, sixty that turn, the new reel, five numbers, the last
// reel with its title and its wolves, a break in it, light again, the end of it, one breath, the crowd, the
// storehouse's door. A fight goes on through all of it that is dark, a companion's box and a fall included.
//
// Plain JavaScript with no import: it runs in Node and in a page alike.

export const MINUTE_SECONDS = 60;
export const MINUTE_STEP = 1 / 60;
export const FINALE_SECONDS = 45;

/** Where the three companions stand round a player at the origin who looks north, and what each carries. */
export const MINUTE_COMPANY = [
  { id: 'zhou', gun: 'rifle', at: { x: 0, y: 1.4, z: 3.4 } },
  { id: 'hui', gun: 'shotgun', at: { x: -1.7, y: 1.4, z: 2 } },
  { id: 'shitou', gun: 'smg', at: { x: 1.7, y: 1.4, z: 2 } },
];

/** The level the stage's sound part reads its places from: one chain, one gate, one loudspeaker. */
export const MINUTE_LEVEL = {
  doors: {
    shutterA: { id: 'shutterA', kind: 'shutter', r: [-2, 7.1, 2, 7.4], steps: 1, chain: { x: 2.5, z: 7.5 } },
    gate: { id: 'gate', kind: 'gate', r: [-4, -12.8, 4, -12.2], steps: 4, chain: null },
  },
  lamps: [{ x: -6, z: -14 }],
  events: [{ id: 'gate', kind: 'gate', x: 5.5, z: -10.5, door: 'gate', speaker: { at: [9, -9], height: 5.5 } }],
};

/** The level of the finale: a bus to the player's front left, whose door is a step before them. */
export const FINALE_LEVEL = {
  doors: {},
  lamps: [{ x: -12, z: 6 }, { x: 12, z: 6 }],
  events: [{ id: 'bus', kind: 'bus', x: -1, z: -2.5 }],
};

/**
 * The finale in the form of minuteScript. One more word: 'door' ({to}), the bus's door folds back
 * (1) or shut (0), as the bus itself does it.
 */
export function finaleScript(CONFIG) {
  const list = [];
  const at = (t, what, payload) => list.push([t, what, payload || {}]);
  const shots = (from, to, weaponId) => {
    for (let t = from; t < to - 1e-9; t += 60 / CONFIG.weapons[weaponId].rpm) at(t, 'weapon:fire', { weaponId, muzzle: null, dir: null, hitZombie: true });
  };
  const B = CONFIG.campaign.bus;
  const of = B.tries.length;
  const bus = (t, phase, more) => at(t, 'campaign:bus', { phase, n: of, of, who: 'zhou', x: -1, z: -2.5, ...more });

  for (let t = 0.5; t < 34; t += 0.45) at(t, 'player:step', { sprinting: false });
  at(0, 'director', { state: 'hold', resting: false });
  at(0.5, 'door', { to: 1 });
  bus(1.2, 'board');
  at(1.3, 'door', { to: 0 });
  for (let t = 1; t < 34; t += 0.29) at(t, 'zombie:hit', { zombie: null, type: 'walker', headshot: (Math.round(t * 100) % 3) === 0, point: { x: 3, y: 1.5, z: -6 }, source: 'bullet' });
  for (let t = 1.4; t < 34; t += 1.1) at(t, 'zombie:killed', { type: 'walker', position: { x: -2, y: 1, z: -8 }, headshot: false, source: 'bullet' });
  for (let t = 1.2; t < 40; t += 0.6) at(t, 'zombie:groan', { type: (Math.round(t * 10) % 2) ? 'walker' : 'runner', position: { x: 6, y: 1, z: -14 } });
  for (let t = 1.1; t < 34; t += 0.8) at(t, 'zombie:attack', { type: 'walker', position: { x: 1, y: 1, z: -2 } });
  shots(2, 4.6, 'rifle');
  bus(5, 'try', { n: of - 1 });
  shots(5, 7.5, 'smg');
  at(5.4, 'campaign:take', { id: 'a1', kind: 'ammo', x: 0, z: -9 });
  at(6, 'campaign:heal', { phase: 'start', seconds: 3, down: false });
  at(9, 'player:heal', { amount: 60, health: 85 });
  at(9, 'campaign:heal', { phase: 'done', healed: 60, health: 85, stood: false, boxes: 0 });
  shots(9.4, 13, 'rifle');
  shots(13.4, 16, 'smg');
  at(16.6, 'campaign:heal', { phase: 'start', seconds: 3, down: false });
  // the densest seconds: the engine catches with the hands on a box, ammunition and a grenade picked up
  bus(18, 'try');
  bus(18, 'catch');
  shots(18, 21, 'rifle');
  at(18.6, 'campaign:take', { id: 'a2', kind: 'ammo', x: 0, z: -9 });
  at(19.1, 'campaign:take', { id: 'g1', kind: 'grenade', x: 0, z: -9 });
  at(19.6, 'campaign:heal', { phase: 'done', healed: 60, health: 85, stood: false, boxes: 0 });
  // The lamps go one after the other while the starter turns, and come on again under the running engine.
  const { strike } = CONFIG.campaign.specials.snuffer;
  const lamp = (t, phase, i) => at(t, 'campaign:special:lamp', { phase, lamp: i, zone: 'yard', ...FINALE_LEVEL.lamps[i] });
  for (const [t, i] of [[4.4, 0], [17.4, 1]]) { lamp(t, 'strike', i); lamp(t + strike, 'out', i); }
  lamp(20.4, 'lit', 1);
  lamp(21, 'lit', 0);
  at(17.2, 'campaign:tide', { index: 3, side: 'ahead', seconds: CONFIG.campaign.director.tide.warn, total: 9 });
  bus(21, 'door');
  at(21, 'door', { to: 1 });
  shots(21.4, 25, 'smg');
  at(25, 'health', 1);
  at(25, 'bar', { bar: 40, barMax: 40 });
  at(25, 'player:hurt', { amount: 30, health: 1, kind: 'melee' });
  at(25, 'campaign:down', { count: 1, bar: 40 });
  shots(25.6, 29, 'pistol');
  at(29.5, 'health', 25);
  at(29.5, 'campaign:stand', { health: 25, by: 'hui', boxes: 0 });
  shots(30, 33.5, 'rifle');
  bus(34, 'board', { who: 'you' });
  bus(35, 'board', { who: 'hui' });
  bus(36, 'leave');
  at(36, 'end', { done: true, view: 'bus', aboard: ['zhou', 'you', 'hui'], left: ['shitou'] });
  at(36, 'door', { to: 0 });
  at(36 + B.leave.time, 'campaign:end', { failed: false });

  list.sort((a, b) => a[0] - b[0]);
  return list;
}

export const FILM_SECONDS = 74;

/** The level of the film's minute: the things of the chapter where its own level has them, and one row of maize. */
export const FILM_LEVEL = {
  zones: [{ id: 'way', mood: 'road' }, { id: 'ground', mood: 'last' }, { id: 'store', mood: 'safe' }],
  doors: { storeDoor: { id: 'storeDoor', kind: 'shutter', r: [-19, -384.85, -15, -384.55], steps: 1, chain: { x: -14.4, z: -385.2 } } },
  lamps: [],
  solids: [{ look: 'crop', r: [1, -240, 6, -140] }],
  events: [{ id: 'gen', kind: 'gen', x: 9.6, z: -181 }, { id: 'show', kind: 'show', x: -4.5, z: -366.2 }],
  film: { sheet: { x: -4.3, z: -380.6 }, door: 'storeDoor' },
};

/**
 * The film's minute in the form of minuteScript. Three more words: 'at' ({x, z, zone}), where the player stands;
 * 'film' (what src/campaign/film-core.js would answer from then on: `since` is counted by the stage); 'backs' ({n,
 * hunting}): how many stand round the player and watch, and how many hunt.
 */
export function filmScript(CONFIG) {
  const list = [];
  const at = (t, what, payload) => list.push([t, what, payload || {}]);
  const C = CONFIG.campaign.film;
  const say = (t, phase, more) => at(t, 'campaign:film', { phase, ...more });
  const now = (t, more) => at(t, 'film', more);
  const shots = (from, to, weaponId) => {
    for (let t = from; t < to - 1e-9; t += 60 / CONFIG.weapons[weaponId].rpm) at(t, 'weapon:fire', { weaponId, muzzle: null, dir: null, hitZombie: true });
  };
  // Round the player, wherever that is: the stage puts these where the player stands.
  const fight = (from, to) => {
    for (let t = from; t < to; t += 0.31) at(t, 'zombie:hit', { zombie: null, type: 'walker', headshot: (Math.round(t * 100) % 3) === 0, point: { x: 3, y: 1.5, z: -6 }, source: 'bullet' });
    for (let t = from + 0.4; t < to; t += 1.3) at(t, 'zombie:killed', { type: 'walker', position: { x: -2, y: 1, z: -8 }, headshot: false, source: 'bullet' });
    for (let t = from + 0.2; t < to; t += 0.7) at(t, 'zombie:groan', { type: (Math.round(t * 10) % 2) ? 'walker' : 'runner', position: { x: 6, y: 1, z: -14 } });
    for (let t = from + 0.1; t < to; t += 0.9) at(t, 'zombie:attack', { type: 'walker', position: { x: 1, y: 1, z: -2 } });
  };
  const ring = (t, id, state, progress = 0) => at(t, 'campaign:ring', { id, kind: 'event', by: 'use', state, progress });
  for (let t = 0.5; t < 72; t += 0.45) at(t, 'player:step', { sprinting: false });

  // the road, beside the generator, while it plays
  at(0, 'at', { x: 6.6, z: -178, zone: 'way' });
  at(0, 'backs', { n: 6, hunting: 0 });
  now(0, { state: 'road', film: 'play', kind: null, plays: true, gen: 'runs' });
  shots(3, 4.2, 'pistol');
  say(6, 'gen');
  say(6, 'tell', { kind: 'gen', seconds: C.tell.road });
  now(6, { film: 'tell', gen: 'dies' });
  at(6, 'campaign:tide', { index: 1, side: 'ahead', seconds: C.tell.road, total: 4 });
  const dark = 6 + C.tell.road;
  say(dark, 'dark', { kind: 'gen' });
  now(dark, { film: 'dark', kind: 'gen', plays: false, gen: 'dead' });
  at(dark, 'backs', { n: 6, hunting: 10 });
  fight(dark, 22);
  shots(dark + 0.4, 12.4, 'rifle');
  say(12.6, 'can', { by: 'you' });
  at(13, 'campaign:heal', { phase: 'start', seconds: 3, down: false });
  shots(13, 15.4, 'smg');
  at(16, 'player:heal', { amount: 60, health: 85 });
  at(16, 'campaign:heal', { phase: 'done', healed: 60, health: 85, stood: false, boxes: 0 });
  // (Let go once, and taken up again where it was: the ring keeps what has been done.)
  ring(16.6, 'gen', 'begin');
  ring(17.8, 'gen', 'break', 0.4);
  ring(18.4, 'gen', 'begin', 0.4);
  say(20.2, 'power', { by: 'you' });
  ring(20.2, 'gen', 'done', 1);
  say(20.2, 'light', { kind: 'gen' });
  now(20.2, { film: 'play', kind: null, plays: true, gen: 'runs', from: 0 });
  at(24.5, 'backs', { n: 6, hunting: 0 });

  // the ground: the last minute of the reel
  at(26, 'at', { x: -3.5, z: -364, zone: 'ground' });
  at(26, 'backs', { n: 30, hunting: 0 });
  now(26, { state: 'tail', gen: 'runs' });
  say(27.5, 'tell', { kind: 'tail', seconds: C.tell.ground });
  now(27.5, { film: 'tell' });
  say(30, 'dark', { kind: 'ran' });
  now(30, { state: 'change', film: 'dark', kind: 'ran', plays: false });
  at(30.3, 'backs', { n: 24, hunting: 10 });
  fight(30.2, 39.5);
  shots(30.6, 33, 'rifle');
  say(32.4, 'tin', { by: 'mate' });
  say(33.2, 'hand', { what: 'reel', by: 'mate' });
  shots(33.4, 36, 'smg');
  say(36.2, 'reel', { by: 'mate' });
  now(36.2, { state: 'leader', film: 'dark', kind: 'own', number: 5 });
  for (let n = 5; n >= 1; n--) { say(36.2 + 5 - n, 'leader', { n }); now(36.2 + 5 - n, { number: n }); }
  shots(36.6, 40.6, 'rifle');
  say(41.2, 'light', { kind: 'own' });
  now(41.2, { state: 'last', film: 'play', kind: null, plays: true, number: null, round: ['walk', 'bridge', 'rest', 'fire'], from: -2.6 });
  at(44, 'backs', { n: 30, hunting: 2 });
  // (The wolves' scene drawn forward: the stage is told that so much of the reel has been seen.)
  at(44.4, 'seen', { seconds: 35.6 });
  fight(44, 54);
  shots(45, 48, 'pistol');
  say(52.6, 'tell', { kind: 'break', seconds: C.tell.ground });
  now(52.6, { film: 'tell' });
  say(52.6 + C.tell.ground, 'dark', { kind: 'break' });
  now(52.6 + C.tell.ground, { film: 'dark', kind: 'break', plays: false, broken: true });
  at(55.2, 'backs', { n: 24, hunting: 12 });
  shots(55.3, 58, 'rifle');
  fight(55.1, 60);
  at(56, 'health', 1);
  at(56, 'bar', { bar: 40, barMax: 40 });
  at(56, 'player:hurt', { amount: 30, health: 1, kind: 'melee' });
  at(56, 'campaign:down', { count: 1, bar: 40 });
  at(59, 'health', 25);
  at(59, 'campaign:stand', { health: 25, by: 'hui', boxes: 0 });
  say(60, 'splice', { who: 'zhou' });
  say(60, 'light', { kind: 'break' });
  now(60, { film: 'play', kind: null, plays: true, from: 0 });

  // the end of the reel, and the door
  at(62, 'at', { x: -15, z: -381, zone: 'ground' });
  say(63, 'over');
  now(63, { state: 'white', film: 'white', plays: false });
  const turn = 63 + 1.2;
  say(turn, 'turn');
  now(turn, { state: 'over', film: 'dark' });
  at(turn, 'backs', { n: 30, hunting: 0 });
  at(turn + 1.4, 'backs', { n: 16, hunting: 18 });
  const [line, hand, open] = C.over.door;
  say(turn + line, 'door', { share: 'line' });
  at(turn + line + 0.4, 'campaign:squad:say', { who: 'inside', text: 'campaign.squad.line.c2.doorUp' });
  fight(turn + 1.4, turn + open);
  shots(turn + 1.6, turn + 4.6, 'smg');
  shots(turn + 4.8, turn + open, 'rifle');
  say(turn + hand, 'door', { share: 'hand' });
  say(turn + open, 'door', { share: 'open' });
  at(turn + open, 'campaign:door', { id: 'storeDoor', kind: 'shutter', step: 1, open: true });

  list.sort((a, b) => a[0] - b[0]);
  return list;
}

/**
 * The minute as a list of [seconds, what, payload], in order of time. `what` is an event of the
 * bus, or one of the stage's own words: 'director' ({state, resting}), 'bar' ({bar, barMax}),
 * 'health' (a number).
 * @param {object} CONFIG  src/config.js: the rates of fire, the warning's seconds, the chain's time
 */
export function minuteScript(CONFIG) {
  const list = [];
  const at = (t, what, payload) => list.push([t, what, payload || {}]);
  const shots = (from, to, weaponId, every) => {
    for (let t = from; t < to - 1e-9; t += every) at(t, 'weapon:fire', { weaponId, muzzle: null, dir: null, hitZombie: true });
  };
  const fight = (from, to) => {
    for (let t = from; t < to; t += 0.31) at(t, 'zombie:hit', { zombie: null, type: 'walker', headshot: (Math.round(t * 100) % 3) === 0, point: { x: 3, y: 1.5, z: -6 }, source: 'bullet' });
    for (let t = from + 0.4; t < to; t += 1.3) at(t, 'zombie:killed', { type: 'walker', position: { x: -2, y: 1, z: -8 }, headshot: false, source: 'bullet' });
    for (let t = from + 0.2; t < to; t += 0.7) at(t, 'zombie:groan', { type: (Math.round(t * 10) % 2) ? 'walker' : 'runner', position: { x: 6, y: 1, z: -14 } });
    for (let t = from + 0.1; t < to; t += 0.9) at(t, 'zombie:attack', { type: 'walker', position: { x: 1, y: 1, z: -2 } });
  };
  const rifle = 60 / CONFIG.weapons.rifle.rpm;
  const smg = 60 / CONFIG.weapons.smg.rpm;
  const warn = CONFIG.campaign.director.tide.warn;
  const chain = CONFIG.campaign.rules.chainTime;
  const slide = CONFIG.campaign.events.gate.slide;

  for (let t = 0.5; t < 59; t += 0.45) at(t, 'player:step', { sprinting: false });

  // the room and its chain
  at(0, 'director', { state: 'quiet', resting: true });
  at(1, 'campaign:use', { id: 'shutterA', kind: 'chain' });
  at(1, 'campaign:ring', { id: 'shutterA', kind: 'chain', by: 'still', state: 'begin', progress: 0 });
  at(1 + chain, 'campaign:ring', { id: 'shutterA', kind: 'chain', by: 'still', state: 'done', progress: 1 });
  at(1 + chain, 'campaign:door', { id: 'shutterA', kind: 'shutter', step: 1, open: true });
  at(1 + chain, 'director', { state: 'quiet', resting: false });
  shots(5, 7.5, 'pistol', 0.25);

  // Dread, the warning, the tide
  at(8, 'director', { state: 'dread', resting: false });
  shots(9, 13, 'pistol', 0.21);
  fight(9, 13);
  at(14, 'campaign:tide', { index: 1, side: 'ahead', seconds: warn, total: 9 });
  at(14 + warn, 'director', { state: 'tide', resting: false });
  shots(17.2, 19.2, 'rifle', rifle);
  shots(19.6, 21.4, 'pistol', 0.19);
  shots(21.8, 24.6, 'rifle', rifle);
  fight(17.2, 26);
  at(20, 'campaign:wake', { why: 'shot', index: 3, type: 'walker', x: 4, z: -18 });
  at(20.4, 'campaign:wake', { why: 'chain', index: 4, type: 'walker', x: 7, z: -20 });
  at(20.8, 'campaign:wake', { why: 'chain', index: 5, type: 'runner', x: -3, z: -21 });
  at(22, 'campaign:take', { id: 'a1', kind: 'ammo', x: 0, z: -9 });
  at(23, 'campaign:heal', { phase: 'start', seconds: 3, down: false });
  at(26, 'player:heal', { amount: 60, health: 85 });
  at(26, 'campaign:heal', { phase: 'done', healed: 60, health: 85, stood: false, boxes: 0 });
  at(26, 'director', { state: 'lull', resting: false });
  at(27, 'campaign:take', { id: 'b1', kind: 'box', x: 0, z: -10 });
  at(27.6, 'campaign:take', { id: 'g1', kind: 'grenade', x: 0, z: -10 });
  at(28, 'campaign:checkpoint', { id: 'market', how: 'passed', stored: true });
  at(28.8, 'campaign:heal', { phase: 'refused', why: 'full' });

  // the gate: started, a hold with two notices, the loudspeaker shot out in the middle of the second
  at(30, 'campaign:ring', { id: 'gate', kind: 'event', by: 'use', state: 'begin', progress: 0 });
  at(31, 'campaign:ring', { id: 'gate', kind: 'event', by: 'use', state: 'done', progress: 1 });
  at(31, 'campaign:gate', { id: 'gate', state: 'start', step: 0, steps: 4 });
  at(31, 'director', { state: 'hold', resting: false });
  shots(32, 35.5, 'smg', smg);
  fight(32, 51.5);
  at(36, 'campaign:gate', { id: 'gate', state: 'step', step: 1, steps: 4 });
  at(36, 'campaign:notice', { id: 'gate', n: 1, runners: 2 });
  at(36 + slide, 'campaign:door', { id: 'gate', kind: 'gate', step: 1, open: true });
  shots(37, 40, 'pistol', 0.19);
  shots(40.4, 43.4, 'rifle', rifle);
  shots(43.8, 45.6, 'smg', smg);
  at(46, 'campaign:gate', { id: 'gate', state: 'step', step: 2, steps: 4 });
  at(46, 'campaign:notice', { id: 'gate', n: 2, runners: 2 });
  // the densest second of the minute: the notice, the motor, three sleepers woken by it, a grenade picked up
  at(46.3, 'campaign:wake', { why: 'notice', index: 9, type: 'runner', x: 5, z: -16 });
  at(46.6, 'campaign:wake', { why: 'notice', index: 10, type: 'runner', x: -6, z: -15 });
  at(46.9, 'campaign:wake', { why: 'notice', index: 11, type: 'walker', x: 2, z: -19 });
  at(47.0, 'campaign:take', { id: 'g2', kind: 'grenade', x: 0, z: -11 });
  at(46 + slide, 'campaign:door', { id: 'gate', kind: 'gate', step: 2, open: true });
  shots(47.6, 49.9, 'pistol', 0.19);
  at(48, 'campaign:speaker', { id: 'gate', state: 'hit', health: 44 });
  at(48.6, 'campaign:speaker', { id: 'gate', state: 'hit', health: 28 });
  at(49.2, 'campaign:speaker', { id: 'gate', state: 'hit', health: 12 });
  at(49.8, 'campaign:speaker', { id: 'gate', state: 'out', health: 0, saved: 15 });
  shots(50.2, 51.6, 'rifle', rifle);

  // down, a blow on the ground, up again with the box
  at(52, 'health', 1);
  at(52, 'bar', { bar: 40, barMax: 40 });
  at(52, 'player:hurt', { amount: 30, health: 1, kind: 'melee' });
  at(52, 'campaign:down', { count: 1, bar: 40 });
  shots(52.6, 55.9, 'pistol', 0.3);
  at(54, 'bar', { bar: 14, barMax: 40 });
  at(54, 'player:hurt', { amount: 10, health: 1, kind: 'melee' });
  at(54, 'campaign:downhit', { cost: 1.5, bar: 14 });
  at(55, 'bar', { bar: 6, barMax: 40 });
  at(56, 'campaign:heal', { phase: 'start', seconds: 3, down: true });
  at(58, 'bar', { bar: 2, barMax: 40 });
  at(59, 'health', 25);
  at(59, 'campaign:stand', { health: 25, by: 'box', boxes: 0 });
  at(59, 'player:heal', { amount: 24, health: 25 });
  at(59, 'campaign:heal', { phase: 'done', healed: 24, health: 25, stood: true, boxes: 0 });

  // The Gong-Beater, from Dread into the tide: it comes nearer, sees somebody, wakes the street and beats on,
  // two rounds on its brass, and it is dead.
  const gong = (t, phase, more) => at(t, 'campaign:special:gong', { phase, x: -4, z: -26, ...more });
  for (const t of [9.2, 11.6]) gong(t, 'stroke', { alarm: false });
  gong(12.2, 'look');
  for (const t of [13.4, 14, 14.6, 15.8, 17, 18.2, 19.4]) gong(t, 'stroke', { alarm: true });
  gong(14.6, 'alarm', { by: 'seen', woke: 2 });
  gong(16.2, 'brass', { n: 1, of: 3 });
  gong(16.9, 'brass', { n: 2, of: 3 });
  gong(20, 'dead', { by: 'squad' });
  // The Mole, whose ring was open when the alarm began: it has somebody, and is kicked off.
  const mole = (t, phase, more) => at(t, 'campaign:special:mole', { phase, whom: 'you', x: 0, z: 0, ...more });
  mole(14.3, 'crack', { seconds: CONFIG.campaign.specials.mole.crack });
  mole(14.3 + CONFIG.campaign.specials.mole.crack, 'hold', { seconds: CONFIG.campaign.specials.mole.hold });
  mole(17.6, 'free', { by: 'kick', who: 'zhou' });
  // And the Lamp-Snuffer at the lamp over it.
  const lamp = (t, phase) => at(t, 'campaign:special:lamp', { phase, lamp: 0, zone: 'road', x: -6, z: -14 });
  lamp(16.4, 'strike');
  lamp(16.4 + CONFIG.campaign.specials.snuffer.strike, 'out');

  list.sort((a, b) => a[0] - b[0]);
  return list;
}

/**
 * The minute's stage: the real sound system and the real sound part on a bus, with a stand-in
 * for the rest of the game. The caller brings the modules (so this file imports nothing) and
 * moves the audio clock itself.
 * @param {{CONFIG, createEvents, createAudio, createSound}} modules
 * @param {{campaign?: boolean}} [options]  campaign false: the same minute with the mode's part
 *   left out, so that only the wave game's sounds are heard (what the mix is compared with).
 *   squad true: the three companions fire through the whole minute (their rounds' streaks and
 *   their reloads are sent as the game sends them); `squad` of the stage then counts
 *   {rounds, reloads} sent.
 *   finale true: the script of the yard, finaleScript(), in the minute's place. film true: the one of
 *   the chapter that plays before a sheet, filmScript(); `film` of the stage is what its part answers
 * @returns {{ctx, events, audio, part, script, squad, begin(), frame(time, dt): number, end()}}
 *   begin: the run is entered. frame: send what the script holds up to `time`, step the part and
 *   the sound system; returns how many entries were sent. end: the run is left
 */
export function createMinuteStage(modules, options = {}) {
  const { CONFIG, createEvents, createAudio, createSound } = modules;
  const events = createEvents();
  const director = { state: 'quiet', resting: true };
  const survivor = { bar: 0, barMax: 0, snapshot() { return { bar: this.bar, barMax: this.barMax }; } };
  const player = { pos: { x: 0, y: 0, z: 0 }, yaw: 0, health: 100, maxHealth: 100, alive: true };
  const ctx = {
    config: CONFIG, events, settings: { volume: CONFIG.settingsDefaults.volume, muted: false },
    state: { mode: 'playing' }, camera: { position: { x: 0, y: 1.7, z: 0 }, rotation: { y: 0 } },
    player, zombies: null, audio: null,
  };
  ctx.audio = createAudio(ctx);
  // The bus as the sound part reads it: where it stands and how far its door is folded back.
  const bus = options.finale ? { state: { door: 0, x: -3.5, z: -4, ry: 0 } } : null;
  const chapter = { level: options.finale ? FINALE_LEVEL : options.film ? FILM_LEVEL : MINUTE_LEVEL, world: { bus }, fields: { route: { sampleDir(x, z, out) { out.x = 0; out.z = -1; return true; } } } };
  // The film's part as the sound part reads it, and those who stand about.
  const film = options.film ? { snap: { state: 'road', film: 'play', kind: null, plays: true, since: 0, number: null, broken: false, gen: 'runs', programme: ['ferry', 'rain', 'bridge', 'rest'], round: ['walk', 'ferry', 'rain', 'fire'], from: 35 } } : null;
  const filmPart = film ? { on: true, core: { snapshot: () => film.snap, get plays() { return film.snap.plays; } } } : null;
  if (film) ctx.zombies = { list: [] };
  const host = {
    run: { time: 0, zone: null }, chapter, playing: true,
    part: (name) => (name === 'road' ? { director } : name === 'survivor' ? survivor : name === 'film' ? filmPart : null),
  };
  const part = options.campaign === false ? null : createSound(ctx, host);
  const script = options.finale ? finaleScript(CONFIG) : options.film ? filmScript(CONFIG) : minuteScript(CONFIG);
  let next = 0;
  let doorTo = 0;
  let ahead = 0;
  let over = false;
  // The companions' guns, when asked for: when each fires next, and what its magazine holds.
  const squad = { rounds: 0, reloads: 0 };
  const guns = options.squad && part ? MINUTE_COMPANY.map((w) => ({ ...w, def: CONFIG.campaign.squad.guns[w.gun], next: 0, left: CONFIG.campaign.squad.guns[w.gun].mag })) : [];

  function fireSquad(time) {
    for (let i = 0; i < guns.length; i++) {
      const g = guns[i];
      if (time < g.next - 1e-9) continue;
      const from = film ? { x: g.at.x + player.pos.x, y: g.at.y, z: g.at.z + player.pos.z } : g.at;
      events.emit('weapon:trace', { from, to: { x: 0, y: 1, z: -20 }, kind: 'zombie', normal: null, headshot: false, weaponId: g.gun, source: 'squad', who: g.id, index: i });
      squad.rounds += 1;
      g.left -= 1;
      g.next = time + g.def.interval;
      if (g.left > 0) continue;
      events.emit('campaign:squad:reload', { who: g.id, index: i, gun: g.gun, seconds: g.def.reload, pressed: true, ...from });
      squad.reloads += 1;
      g.left = g.def.mag;
      g.next = time + g.def.reload;
    }
  }

  /** `n` who watch in rings round the player, the first of them near enough to touch, and `hunting` who come. */
  function stand({ n, hunting }) {
    const list = ctx.zombies.list;
    list.length = 0;
    for (let i = 0; i < n + hunting; i++) {
      const a = i * 2.4;
      const d = i < n ? 1.6 + 0.9 * i : 3 + 1.6 * (i - n);
      list.push({ alive: true, dormant: i < n, mind: null, type: i % 5 === 4 ? 'runner' : 'walker', pos: { x: player.pos.x + d * Math.sin(a), z: player.pos.z - d * Math.cos(a) } });
    }
  }

  /** An event's place as the scripts write it is round a player at the origin. */
  function placed(payload) {
    for (const key of ['position', 'point']) {
      const p = payload[key];
      if (p) return { ...payload, [key]: { x: p.x + player.pos.x, y: p.y, z: p.z + player.pos.z } };
    }
    return payload;
  }

  function begin() {
    ctx.audio.unlock();
    if (part) part.enter(chapter, {});
    events.emit('game:start', {});
  }

  function frame(time, dt) {
    let sent = 0;
    while (next < script.length && script[next][0] <= time + 1e-9) {
      const [, what, payload] = script[next++];
      sent += 1;
      if (what === 'director') Object.assign(director, payload);
      else if (what === 'bar') Object.assign(survivor, payload);
      else if (what === 'health') player.health = payload;
      else if (what === 'door') doorTo = payload.to;
      else if (what === 'at') {
        player.pos.x = ctx.camera.position.x = payload.x;
        player.pos.z = ctx.camera.position.z = payload.z;
        host.run.zone = payload.zone;
      } else if (what === 'film') Object.assign(film.snap, payload, payload.film ? { since: 0 } : null);
      else if (what === 'seen') ahead = payload.seconds;
      else if (what === 'backs') stand(payload);
      else if (what === 'end') { over = true; if (part) part.end(payload); }
      else if (part || !what.startsWith('campaign:')) events.emit(what, film ? placed(payload) : payload);
    }
    if (film) film.snap.since += dt;
    if (guns.length && !over) fireSquad(time);
    host.run.time = time;
    if (bus) {
      const by = dt / CONFIG.campaign.bus.slide;
      bus.state.door = doorTo > bus.state.door ? Math.min(doorTo, bus.state.door + by) : Math.max(doorTo, bus.state.door - by);
      if (over) bus.state.x += dt * 3;
    }
    // What has been seen of the reel is what the part has counted: it is stepped over what the script leaves out.
    if (part && ahead > 0) { part.step(ahead); ahead = 0; }
    if (part && over) part.during();
    else if (part) part.step(dt);
    ctx.audio.update(dt);
    return sent;
  }

  function end() {
    if (part) part.leave();
  }

  return { ctx, events, audio: ctx.audio, part, script, squad, director, survivor, host, chapter, bus, film, begin, frame, end };
}
