// A part of a campaign run (src/campaign/index.js): what the companions say (design 4.5, owner's
// decision H-7). Twenty-seven occasions on the road with a line each, as text in the notice lane with a two-note
// blip before it; no voice is recorded or made. One occasion has two wordings (owner's decision
// I-5): a medicine box handed to the player is 'give' while the giver has another and 'giveLast'
// when it was their last, so nobody says "there's more in the box" over an empty one. One has
// four: a lamp that went out is said with where its fuse box is, ahead, behind, left or right.
//
// The end of the chapter at the Route 13 bus has seven occasions of its own (BUS_LINES). They come
// round again with every new try of the yard, so each has several wordings and a try begins with
// others than the one before it (wordingOf); who drives speaks in their own voice, and is heard
// from the wheel, where they are neither about nor hunted.
//
// A chapter that plays before a sheet (src/campaign/film.js) has occasions of its own, and does not say those of
// the road that would speak against its law: src/campaign/filmtalk.js holds both, and what stands here asks it.
//
// The part listens to the run's facts and looks at the road, and each thing worth a line is an
// OCCASION: its line, who would say it, who it is about. The choosing is a small thing of its
// own (createTalk below, no page needed) and holds the rules:
//
//   one line at a time, and at most one every `every` seconds (CONFIG.campaign.squad.lines)
//   the same line not again within `repeat` seconds
//   of the occasions that wait, the most important first: rescue, then a special infected,
//       then a tide and what else threatens, then small talk; of two alike the older
//   an occasion waits only as long as it is worth a line (squadHud.talk.keep, by its class):
//       a warning said ten seconds late is not said
//   an occasion that is over is not spoken of: the one who gives it may say how to tell that it
//       still holds (`still`), and a line whose occasion has ended while it waited is dropped.
//       Nobody says "Lao Zhou is down!" of somebody who stands again, "I'm coming" to a player
//       who is up, "Reloading!" with the magazine in, "Breathe." into the next tide
//   no small talk while somebody of the four lies on the ground, nor for squadHud.talk.after seconds
//       after a companion's death: nobody says "Breathe." in the second a friend dies
//   a companion who is down or dead says nothing. A line that is theirs alone ("Reloading!",
//       "Owe you one.") is dropped with them; any other is taken by the next companion on
//       their feet, never by the one it is about
//   nothing is said while the game is paused (the part is not stepped then) or once the try
//       is over
//
// What leaves the part: 'campaign:squad:say' {who, key, about} (src/events.js), which the HUD
// shows and the blips (src/campaign/squadblip.js) sound, and snapshot(): {lines, said {line: n},
// silence, waiting, last}.
//
// In a run of one there is nobody to speak: the part hears nothing and does nothing (but for the voice behind the
// storehouse door of such a chapter, which calls whoever is left). It makes
// no object of the scene and draws no number from the page's random stream.
import { CONFIG } from '../config.js';
import { isShy } from '../minds.js';
import { createBodySight } from './sight.js';
import { FILM_KEEP, FILM_LINES, FILM_MOST, DOOR_LINE, DOOR_VOICE, createFilmTalk } from './filmtalk.js';

/** The companions, in the order another speaker is looked for. */
export const SPEAKERS = ['zhou', 'hui', 'shitou'];
/** The classes of an occasion, the least important first. */
export const RANKS = ['talk', 'tide', 'special', 'rescue'];
/** Before a line's name stands this, and the whole is its key in the string table. */
export const LINE_KEY = 'campaign.squad.line.';

/**
 * The lines. by: who says it as the design writes it. rank: its class. own: the line is the
 * speaker's about themselves, and nobody else can say it. An occasion may name its speaker
 * (the one who reloads, who comes, who lifts) and the companion it is about (the one down).
 */
export const LINES = {
  open:     { by: 'zhou',   rank: 'talk' },
  standers: { by: 'shitou', rank: 'tide' },
  hush:     { by: 'hui',    rank: 'tide' },
  tide:     { by: 'zhou',   rank: 'tide' },
  behind:   { by: 'hui',    rank: 'tide' },
  reload:   { by: 'zhou',   rank: 'tide', own: true },
  mateDown: { by: 'hui',    rank: 'rescue' },
  hang:     { by: 'shitou', rank: 'rescue', own: true },
  lifting:  { by: 'hui',    rank: 'rescue', own: true },
  thanks:   { by: 'zhou',   rank: 'rescue', own: true },
  low:      { by: 'shitou', rank: 'rescue' },
  give:     { by: 'shitou', rank: 'rescue', own: true },
  giveLast: { by: 'shitou', rank: 'rescue', own: true },
  burster:  { by: 'zhou',   rank: 'special' },
  butcher:  { by: 'shitou', rank: 'special' },
  spitter:  { by: 'hui',    rank: 'special' },
  far:      { by: 'zhou',   rank: 'talk' },
  supplies: { by: 'shitou', rank: 'talk' },
  gate:     { by: 'zhou',   rank: 'tide' },
  lull:     { by: 'zhou',   rank: 'talk' },
  inside:   { by: 'hui',    rank: 'talk' },
  // The Mole (src/campaign/special/mole.js): its heap comes; it has the player, and the speaker is the one
  // who aims at it; it has one of the three.
  mole:     { by: 'shitou', rank: 'special' },
  moleYou:  { by: 'zhou',   rank: 'rescue', own: true },
  moleMate: { by: 'hui',    rank: 'rescue' },
  // The Gong-Beater (src/campaign/special/gong.js): its gong is heard, it stands in sight, it has rung.
  gong:      { by: 'hui',    rank: 'special' },
  gongSeen:  { by: 'shitou', rank: 'special' },
  gongAlarm: { by: 'zhou',   rank: 'special' },
  // A lamp went out, and where its fuse box is from where the player looks: one occasion, four wordings.
  lampAhead:  { by: 'hui',  rank: 'special' },
  lampBehind: { by: 'hui',  rank: 'special' },
  lampLeft:   { by: 'hui',  rank: 'special' },
  lampRight:  { by: 'hui',  rank: 'special' },
  // The bus (src/campaign/bus.js). `ways`: how many wordings the line has, or how many each speaker
  // has. `wheel`: it can be said from the bus. `repeat`: seconds, where the rule's own do not hold.
  busGo:    { by: 'zhou',   rank: 'special', own: true, wheel: true, repeat: 0, ways: { zhou: 2, hui: 2, shitou: 2 } },
  busTry:   { by: 'zhou',   rank: 'special', own: true, wheel: true, repeat: 0, ways: { zhou: 8, hui: 5, shitou: 5 } },
  busCatch: { by: 'zhou',   rank: 'special', own: true, wheel: true, repeat: 0, ways: { zhou: 2, hui: 2, shitou: 2 } },
  busDoor:  { by: 'zhou',   rank: 'special', own: true, wheel: true, repeat: 0, ways: { zhou: 2, hui: 2, shitou: 2 } },
  busWait:  { by: 'zhou',   rank: 'rescue',  wheel: true, repeat: 12, ways: 3 },
  busSit:   { by: 'zhou',   rank: 'special', own: true, wheel: true, repeat: 0, ways: { zhou: 2, hui: 2, shitou: 2 } },
  // Before the sheet: `keep`, seconds the occasion waits, where the class's do not hold; `soon`, seconds after another
  // line at which this one may be said already, where it is no use later.
  ...FILM_LINES,
};

/** The lines of the bus: what no run without the yard says. */
export const BUS_LINES = Object.keys(LINES).filter((name) => name.startsWith('bus'));

/**
 * Which wording of a line with several is said: '.zhou.3', '.2', or '' for a line with one.
 * @param {string} name   a key of LINES
 * @param {string} who    the speaker
 * @param {number} yard   how often the bus was begun before on this page (0: this is the first time)
 * @param {number} n      which of the line's own turns this is, from 0 (the tries of the starter: n - 1)
 */
export function wordingOf(name, who, yard, n) {
  const ways = LINES[name].ways;
  if (!ways) return '';
  // (Four turns to a try of the yard: the next begins where the last one ended.)
  if (typeof ways === 'number') return `.${1 + ((yard + n) % ways)}`;
  const step = name === 'busTry' ? 4 : 1;
  return `.${who}.${1 + ((yard * step + n) % ways[who])}`;
}

/**
 * Which of the four a place at (x, z) asks for, seen by `eye` {x, z, yaw}: a quarter of the round
 * each. It is asked in the moment the line is said: whoever has turned meanwhile is told what is so now.
 */
export function lampLine(eye, x, z) {
  // The player looks along (-sin yaw, -cos yaw) (src/player.js); a positive angle is to the left.
  const off = Math.atan2(-(x - eye.x), -(z - eye.z)) - eye.yaw;
  const a = Math.atan2(Math.sin(off), Math.cos(off));
  if (Math.abs(a) <= Math.PI / 4) return 'lampAhead';
  if (Math.abs(a) >= (Math.PI * 3) / 4) return 'lampBehind';
  return a > 0 ? 'lampLeft' : 'lampRight';
}

/**
 * The line for a medicine box that was handed over: `left` is what the giver carries after it.
 * 'give' ("There's more in the box.") only while that is true.
 */
export const giveLine = (left) => (left > 0 ? 'give' : 'giveLast');

/**
 * Who says a line: the one the occasion names, or the one the design gives it, when they can
 * speak; for a line that is not the speaker's own, otherwise the next who can and whom the
 * line is not about. null: nobody, and the line is not said.
 * @param {(id: string) => boolean} able  can that companion speak (on their feet, alive)?
 */
export function speakerOf(line, wanted, about, able) {
  const first = wanted || line.by;
  if (first !== about && able(first)) return first;
  if (line.own) return null;
  for (const id of SPEAKERS) if (id !== first && id !== about && able(id)) return id;
  return null;
}

/**
 * The choosing. Times are seconds on any one clock that stands still while the game is paused.
 * @param {{every: number, repeat: number, keep: {[rank: string]: number}, longer?: (name: string) => number|undefined}} rules
 *   longer: where a line's occasion waits longer than its class's do, by its name
 * @returns {{raise, choose, clear, waiting}}
 *   raise(name, now, who?, about?, still?)  an occasion for the line `name`; who: the companion
 *       who would say it, where the occasion knows; about: the companion it names; still: a
 *       function that answers whether the occasion holds yet (asked while it waits: once it
 *       answers false the occasion is gone). An occasion that waits already is not doubled (who,
 *       about and still are brought up to date). false when the line was said less than
 *       `repeat` seconds ago and the occasion is not taken
 *   choose(now, able, grave?)  the line to say now, {name, who, about}, or null. able(id, name): can
 *       that companion say that line now. Said is said: the
 *       clock of the `every` seconds and of the line's `repeat` run from `now`. grave: this is no
 *       moment for small talk (the class 'talk' waits, and is dropped when its time is over)
 *   clear()            nothing waits and nothing was said (a run begins)
 *   waiting()          how many occasions wait
 */
export function createTalk(rules) {
  const waiting = [];
  const said = {};
  let last = -Infinity;
  /** The line was said, and too short a time ago to be said again. */
  const fresh = (name, now) => name in said && now - said[name] < (LINES[name].repeat === undefined ? rules.repeat : LINES[name].repeat);

  function raise(name, now, who, about, still) {
    const line = LINES[name];
    if (!line) return false;
    if (fresh(name, now)) return false;
    for (const w of waiting) {
      if (w.name !== name) continue;
      w.who = who || w.who;
      w.about = about || w.about;
      w.still = still || w.still;
      return true;
    }
    waiting.push({ name, who: who || null, about: about || null, still: still || null, at: now, until: now + (line.keep || (rules.longer && rules.longer(name)) || rules.keep[line.rank]), rank: RANKS.indexOf(line.rank) });
    return true;
  }

  function choose(now, able, grave = false) {
    // What has waited too long, and what is no longer so, is not said.
    for (let i = waiting.length - 1; i >= 0; i--) {
      const w = waiting[i];
      if (now > w.until || (w.still && !w.still(w))) waiting.splice(i, 1);
    }
    const since = now - last;
    let best = null;
    let who = null;
    for (const w of waiting) {
      if (since < (LINES[w.name].soon || rules.every) || fresh(w.name, now)) continue;
      if (grave && LINES[w.name].rank === 'talk') continue;
      if (best && (w.rank < best.rank || (w.rank === best.rank && w.at >= best.at))) continue;
      const speaker = speakerOf(LINES[w.name], w.who, w.about, (id) => able(id, w.name));
      if (!speaker) continue;
      best = w;
      who = speaker;
    }
    if (!best) return null;
    waiting.splice(waiting.indexOf(best), 1);
    said[best.name] = now;
    last = now;
    return { name: best.name, who, about: best.about };
  }

  function clear() {
    waiting.length = 0;
    for (const name of Object.keys(said)) delete said[name];
    last = -Infinity;
  }

  return { raise, choose, clear, waiting: () => waiting.length };
}

/** The whole body of one who stands at `pos` is inside the zone. */
function within(zone, pos, radius) {
  return !(pos.x < zone.minX + radius || pos.x > zone.maxX - radius || pos.z < zone.minZ + radius || pos.z > zone.maxZ - radius);
}

/**
 * @param {object} ctx   the shared context (events, player, zombies)
 * @param {object} host  the frame of the run; the parts 'road', 'doors' and 'items' are read
 * @returns the part {name: 'squadtalk', enter, leave, step, end, snapshot, raise}. raise(name,
 *   who?, about?): an occasion from outside (a tool that stages a line; the run's own come from
 *   its facts).
 */
export function createSquadTalk(ctx, host) {
  const L = CONFIG.campaign.squad.lines;
  const T = CONFIG.campaign.squadHud.talk;
  const events = ctx.events;
  const player = ctx.player;
  let before = null;              // the lines of a chapter that plays before a sheet, while one is played
  const talk = createTalk({ every: L.every, repeat: L.repeat, keep: T.keep, longer: (name) => (before ? FILM_KEEP[name] : undefined) });
  const offs = [];                // what takes this run's listeners off the bus again
  const sights = new Map();       // chapter -> the sight test over its level
  const able = (id, name) => {
    if (before && name && !before.may(name)) return false;
    for (const s of host.squad) if (s.id === id) return (s.alive !== false && !s.downed) || (s.aboard === true && !!name && LINES[name].wheel === true);
    return false;
  };

  let on = false;                 // a run with companions is being played
  let clock = 0;                  // seconds of play in this run
  let lookIn = 0;
  let sees = null;
  let endZone = null;             // the shelter the last shutter closes
  let endDoor = null;             // that shutter's id
  let opened = false;             // the first shutter has gone up (or stood open)
  let tide = false;               // the director's state is a tide
  let comingSaid = false;         // "I'm coming" was raised for this time on the ground
  let lull = false;               // the director's state is a lull
  let liftBy = null;              // the companion whose hand is on the player now ('campaign:squad:lift')
  // What was called already and is not called again while it lasts: the player low, the player
  // far away, Standers in sight and near, each special in reach, everybody inside.
  const flags = { low: false, far: false, standers: false, hush: false, burster: false, butcher: false, spitter: false, inside: false, mole: false, moleYou: false, moleMate: false, gongSeen: false };
  let farFor = 0;
  let diedAt = -Infinity;         // when a companion died last
  const called = new Set();       // rounds on the road that were called, by the thing's id
  let yard = -1;                  // how often the bus was begun before this time, on this page
  let begun = false;              // it was begun in this try
  let turn = 0;                   // which of the starter's tries is spoken of
  const failing = { n: 0, at: 0 };      // the try the starter is at now (0: none), and when it is over
  const waits = { times: 0, for: '', next: 0 };      // how often it was said that the bus waits, for whom, and when it may be said again
  const stats = { lines: 0, said: {}, silence: 0, last: 0 };

  const hear = (name, fn) => offs.push(events.on(name, (e) => { if (on) fn(e || {}); }));
  // (A line that has been said as often as a try may hear it, T.most, is not raised again.)
  const mostOf = (name) => LINES[name] && LINES[name].most || (before && FILM_MOST[name]) || T.most[name];
  const raise = (name, who, about, still) => (on && !((stats.said[name] || 0) >= mostOf(name)) ? talk.raise(name, clock, who, about, still) : false);
  /** One of the three, by the id a fact carries (not the player, and nobody unknown). */
  const mate = (id) => (SPEAKERS.includes(id) ? id : null);
  /** The medicine boxes companion `id` carries now (the squad's records; where there are none to ask, none). */
  const boxesOf = (id) => {
    const squad = host.part('squad');
    const recs = squad && typeof squad.records === 'function' ? squad.records() : null;
    if (recs) for (const r of recs) if (r.id === id) return r.boxes > 0 ? r.boxes : 0;
    return 0;
  };

  // ---- does an occasion still hold? (asked of a line that waits; see `still` above) ----
  const youDown = () => player.alive !== false && player.downed === true;
  /** The companion `id` lies on the ground, alive. */
  const lies = (id) => {
    for (const s of host.squad) if (s.id === id) return s.alive !== false && s.downed === true;
    return false;
  };
  /** The companion `id` is changing a magazine (the squad's guns say; where there are none to ask, nobody is). */
  const reloads = (id) => {
    const squad = host.part('squad');
    const guns = squad ? squad.guns : null;
    if (!guns || typeof guns.of !== 'function') return false;
    for (let i = 0; i < SPEAKERS.length; i++) { const g = guns.of(i); if (g && g.who === id) return g.reloading > 0; }
    return false;
  };
  /** The Mole's own answers, where a run has one: what it does now, and whom it has. */
  const moleDoes = () => (ctx.zombieBrains && ctx.zombieBrains.mole ? ctx.zombieBrains.mole.row() : null);
  const moleHas = () => (ctx.zombieBrains && ctx.zombieBrains.mole ? ctx.zombieBrains.mole.grip : null);
  /** The companion `id` aims at the Mole that has somebody, and does not go to kick it. */
  const aimsAtMole = (id) => {
    const grip = moleHas();
    const squad = host.part('squad');
    if (!grip || !squad || !squad.guns || squad.life.kicker === id || !able(id)) return false;
    const g = squad.guns.of(SPEAKERS.indexOf(id));
    return !!g && g.target === grip.z;
  };
  /** The Gong-Beater while it walks its round, and has not rung; else null. */
  const gongWalks = () => {
    const part = host.part('specials');
    const z = part && typeof part.alive === 'function' ? part.alive('gong') : null;
    return z && isShy(z) ? z : null;
  };
  /** The fuse box that is wanted (src/campaign/special/snuffer.js), or null. */
  const fuseBox = () => {
    const three = host.part('specials');
    const row = three ? three.snapshot().snuffer : null;
    return row ? row.box : null;
  };
  /** What the bus says of itself, or null where there is none. */
  const bus = () => {
    const part = host.part('bus');
    return part && part.clock ? part : null;
  };
  /** The first companion who lies on the ground, alive; null: nobody does. */
  const fallen = () => {
    for (let i = 1; i < host.squad.length; i++) if (host.squad[i].alive !== false && host.squad[i].downed === true) return host.squad[i].id;
    return null;
  };
  const STILL = {
    mole: () => flags.mole && moleDoes().phase === 'dig',
    moleYou: (w) => moleHas() !== null && moleHas().k === 0 && aimsAtMole(w.who),
    moleMate: (w) => moleHas() !== null && moleHas().who === w.about,
    gong: () => gongWalks() !== null,
    gongSeen: () => flags.gongSeen && gongWalks() !== null,
    lamp: () => fuseBox() !== null,
    // No try made yet; the try failed and none has caught since; the engine runs, the door shut;
    // the door open with nobody on the ground; the same with somebody there; the player in, nobody left.
    busGo: () => { const b = bus(); return !!b && b.clock.n === 0; },
    busTry: () => { const b = bus(); return !!b && !b.clock.caught; },
    busCatch: () => { const b = bus(); return !!b && b.clock.caught && b.clock.state === 'trying'; },
    busDoor: () => { const b = bus(); return !!b && b.clock.state === 'open' && fallen() === null; },
    busWait: (w) => { const b = bus(); return !!b && b.clock.state === 'open' && lies(w.about); },
    busSit: () => { const b = bus(); return !!b && b.clock.state === 'leaving' && fallen() === null; },
    mateDown: (w) => lies(w.about),
    // "I'm coming" is for the way there: once a hand is on the player the other line is the one.
    hang: () => youDown() && liftBy === null,
    lifting: (w) => youDown() && liftBy !== null && liftBy === w.who,
    reload: (w) => reloads(w.who),
    lull: () => lull,
    low: () => flags.low,
    far: () => flags.far,
    standers: () => flags.standers,
    hush: () => flags.hush,
    burster: () => flags.burster,
    butcher: () => flags.butcher,
    spitter: () => flags.spitter,
  };

  function listen() {
    hear('campaign:door', (e) => {
      if (opened || e.kind !== 'shutter' || e.open !== true) return;
      opened = true;
      if (!e.resumed) raise('open');
    });
    hear('campaign:tide', (e) => raise(e.side === 'behind' ? 'behind' : 'tide'));
    hear('campaign:state', (e) => {
      tide = e.state === 'tide';
      lull = e.state === 'lull';
      if (lull) raise('lull', null, null, STILL.lull);
    });
    hear('campaign:gate', (e) => { if (e.state === 'start') raise('gate'); });
    hear('campaign:special:gong', (e) => {
      if (e.phase === 'alarm') raise('gongAlarm');
      else if (e.phase === 'stroke' && !e.alarm && Math.hypot(e.x - player.pos.x, e.z - player.pos.z) <= CONFIG.campaign.specials.gong.heard) raise('gong', null, null, STILL.gong);
    });
    hear('campaign:down', () => { comingSaid = false; liftBy = null; });
    hear('campaign:stand', () => { liftBy = null; });
    // The rules' facts (brief 9.3). A line needs the companion the fact names.
    hear('campaign:squad:reload', (e) => { if (e.pressed === true && mate(e.who)) raise('reload', e.who, null, STILL.reload); });
    hear('campaign:squad:down', (e) => { if (mate(e.who)) raise('mateDown', null, e.who, STILL.mateDown); });
    hear('campaign:squad:dead', () => { diedAt = clock; });
    hear('campaign:squad:coming', (e) => {
      // Said by one who has a way to go: from beside the player it is the hand that speaks ("Up you get").
      if (e.whom !== 'you' || !mate(e.who) || comingSaid || liftBy !== null) return;
      if (typeof e.metres === 'number' && e.metres < T.hangFrom) return;
      comingSaid = raise('hang', e.who, null, STILL.hang);
    });
    hear('campaign:squad:lift', (e) => {
      if (e.whom === 'you') liftBy = e.phase === 'start' && mate(e.by) ? e.by : null;
      if (e.phase === 'start' && e.whom === 'you' && mate(e.by)) raise('lifting', e.by, null, STILL.lifting);
      else if (e.phase === 'done' && e.by === 'you' && mate(e.whom)) raise('thanks', e.whom);
    });
    // The first lamp of a zone to go out is called, near enough to be the player's trouble; those that follow it are not.
    hear('campaign:special:lamp', (e) => {
      if (e.phase !== 'out') return;
      const box = fuseBox();
      const lamp = host.chapter.level.lamps[e.lamp];
      if (box && box.zone === e.zone && box.out === 1 && Math.hypot(lamp.x - player.pos.x, lamp.z - player.pos.z) <= CONFIG.campaign.specials.snuffer.tell) raise('lampAhead', null, null, STILL.lamp);
    });
    hear('campaign:bus', (e) => {
      if (e.phase === 'seat') {
        if (!begun) { begun = true; yard += 1; }
        // (Whoever got out to lift the player goes back without a word.)
        if (mate(e.who) && e.n === 0) raise('busGo', e.who, null, STILL.busGo);
      } else if (e.phase === 'try' && e.n < e.of) {
        failing.n = e.n;
        failing.at = clock + CONFIG.campaign.bus.tryTime;
      } else if (e.phase === 'catch') raise('busCatch', mate(e.who), null, STILL.busCatch);
      else if (e.phase === 'door') raise('busDoor', mate(e.who), null, STILL.busDoor);
      else if (e.phase === 'board' && e.who === 'you') raise('busSit', driving(), null, STILL.busSit);
    });
    // The fact comes when the box has left the giver's pack: what they carry now is what is left.
    hear('campaign:squad:give', (e) => { if (e.whom === 'you' && mate(e.by)) raise(giveLine(boxesOf(e.by)), e.by); });
  }

  /** Who sits at the wheel, or null. */
  const driving = () => { const b = bus(); return b ? mate(b.driver) : null; };

  /** The starter has stopped and coughed: only now does whoever drives know what became of the try, and says so. */
  function lookAtTry() {
    if (failing.n === 0 || clock < failing.at) return;
    const who = driving();
    if (who && raise('busTry', who, null, STILL.busTry)) turn = failing.n - 1;
    failing.n = 0;
  }

  /**
   * The door stands open and a friend lies outside: whoever drives says that the bus waits, for
   * each who fell once, and again every T.busWait seconds for as long as they lie there.
   */
  function lookAtBus() {
    const b = bus();
    const who = b && b.clock.state === 'open' ? fallen() : null;
    if (who === null) { waits.for = ''; return; }
    if (waits.for === who && clock < waits.next) return;
    if (!raise('busWait', driving(), who, STILL.busWait)) return;
    waits.for = who;
    waits.next = clock + T.busWait;
  }

  /** An occasion that lasts is raised once, when it begins; it may be raised again when it has ended and begun anew. */
  function lasting(flag, is, name, who) {
    if (is && !flags[flag]) raise(name, who, null, STILL[name]);
    flags[flag] = is;
  }

  /** The companion on their feet who stands nearest to (x, z) within `reach` metres, or null. */
  function nearestMate(x, z, reach) {
    let best = null;
    let least = reach * reach;
    for (let i = 1; i < host.squad.length; i++) {
      const s = host.squad[i];
      if (s.alive === false || s.downed) continue;
      const d = (s.pos.x - x) * (s.pos.x - x) + (s.pos.z - z) * (s.pos.z - z);
      if (d <= least) { least = d; best = s; }
    }
    return best;
  }

  /** A look at the road: what stands and lies there that somebody would speak of. */
  function look() {
    const squad = host.squad;
    const me = squad[0];
    const px = player.pos.x;
    const pz = player.pos.z;
    const up = me.alive !== false && !me.downed;

    lookAtBus();
    if (before) before.look();

    // The player is hurt, no tide is on, and they carry a medicine box: time to use it. (To a
    // player who carries none the line would ask for what they cannot do; the box that is
    // brought to them then has a line of its own.)
    const survivor = host.part('survivor');
    const carries = !!survivor && survivor.boxes > 0;
    lasting('low', up && me.health > 0 && me.health < T.low && !tide && carries, 'low');

    // The player has walked away from everybody who could follow.
    const anybody = squad.some((s, i) => i > 0 && s.alive !== false && !s.downed);
    const alone = up && anybody && nearestMate(px, pz, T.far) === null;
    farFor = alone ? farFor + T.look : 0;
    lasting('far', alone && farFor >= T.farFor, 'far');

    // The infected: Standers that can be seen from where the player is, and the specials that are awake.
    let standers = false;
    let hush = false;
    let burster = false;
    let butcher = false;
    let spitter = false;
    const list = ctx.zombies ? ctx.zombies.list : null;
    if (list) {
      for (let i = 0; i < list.length; i++) {
        const z = list[i];
        if (!z || z.alive === false || !z.pos) continue;
        const d = Math.hypot(z.pos.x - px, z.pos.z - pz);
        if (z.dormant === true) {
          if (d > T.standers || (standers && (hush || d > T.hush))) continue;
          if (sees && !sees(z.pos.x, z.pos.z, px, pz)) continue;
          standers = true;
          if (d <= T.hush) hush = true;
        } else if (z.type === 'exploder') burster = burster || d <= T.burster;
        else if (z.type === 'brute') butcher = butcher || d <= T.butcher;
        else if (z.type === 'spitter') spitter = spitter || d <= T.spitter;
      }
    }
    // Close to them nobody calls out that they are ahead: the one line is "not a sound".
    lasting('hush', hush, 'hush');
    lasting('standers', standers && !hush, 'standers');
    lasting('burster', burster, 'burster');
    lasting('butcher', butcher, 'butcher');
    lasting('spitter', spitter, 'spitter');
    // The Mole: called while its heap comes. "I'll shoot it" is for who has it in their sights; whom it has is named.
    const digs = moleDoes();
    lasting('mole', !!digs && digs.phase === 'dig' && Math.hypot(digs.x - px, digs.z - pz) <= T.mole, 'mole');
    const grip = moleHas();
    const gun = grip && grip.k === 0 ? SPEAKERS.find(aimsAtMole) : null;
    lasting('moleYou', !!gun, 'moleYou', gun);
    if (grip && grip.k > 0 && !flags.moleMate) raise('moleMate', null, grip.who, STILL.moleMate);
    flags.moleMate = !!grip && grip.k > 0;
    const gong = gongWalks();
    lasting('gongSeen', !!gong && Math.hypot(gong.pos.x - px, gong.pos.z - pz) <= T.gong && (!sees || sees(gong.pos.x, gong.pos.z, px, pz)), 'gongSeen');

    // Rounds that lie on the road, called by the companion who stands at them. What lies on the
    // tables of the first room is the objective's (E-5), and nobody calls it.
    const items = opened ? host.part('items') : null;
    const lying = items ? items.lying : null;
    if (lying) {
      for (let i = 0; i < lying.length; i++) {
        const thing = lying[i];
        if (thing.kind !== 'ammo' || thing.gear === true || called.has(thing.id)) continue;
        const by = nearestMate(thing.x, thing.z, T.supplies);
        if (!by) continue;
        called.add(thing.id);
        raise('supplies', by.id, null, () => lying.includes(thing));       // not of rounds somebody has picked up since
        break;
      }
    }

    // Everybody who lives stands in the last shelter, and its shutter is still up. (The chain asks
    // less while the companions only walk: it does not wait for them. The line does, and it waits for
    // the shutter's power where that has gone, src/campaign/film.js: nobody is told to pull what does not move.)
    const doors = endZone ? host.part('doors') : null;
    const film = host.part('film');
    if (doors && !flags.inside && opened && !doors.snapshot().closed && !(film && film.refuses(endDoor))) {
      let all = true;
      for (const s of squad) {
        if (s.alive === false) continue;
        if (!within(endZone, s.pos, s.radius || player.radius || 0)) { all = false; break; }
      }
      if (all) { flags.inside = true; raise('inside', null, null, () => !doors.snapshot().closed); }
    }
  }

  /** A line of nobody among the three, said over whatever else waits. */
  function voice(who, name) {
    stats.said[name] = (stats.said[name] || 0) + 1;
    events.emit('campaign:squad:say', { who, key: LINE_KEY + name, about: null });
  }
  const filmTalk = createFilmTalk(ctx, host, { raise, voice, able, nearest: nearestMate, said: (name) => stats.said[name] > 0, order: SPEAKERS });

  /** Somebody of the four lies on the ground, or a companion has just died. */
  const grave = () => clock - diedAt < T.after || host.squad.some((s) => s.alive !== false && s.downed === true);

  function quiet() {
    for (const off of offs) off();
    offs.length = 0;
    on = false;
  }

  return {
    name: 'squadtalk',
    raise,

    enter(chapter) {
      quiet();                    // a retry enters again without leaving
      talk.clear();
      clock = 0;
      lookIn = 0;
      opened = false;
      tide = false;
      lull = false;
      liftBy = null;
      comingSaid = false;
      farFor = 0;
      diedAt = -Infinity;
      for (const name of Object.keys(flags)) flags[name] = false;
      called.clear();
      begun = false;
      turn = 0;
      failing.n = 0;
      waits.for = '';
      waits.times = 0;
      stats.lines = 0;
      stats.said = {};
      stats.silence = 0;
      stats.last = 0;
      sees = null;
      endZone = null;
      endDoor = null;
      before = null;
      filmTalk.end();
      if (host.squad.length <= 1) {            // nobody walks with the player: nothing is heard, nothing is said
        if (chapter.level.film) offs.push(events.on('campaign:film', (e) => { if (host.playing && e.phase === 'door' && e.share === 'open') voice(DOOR_VOICE, DOOR_LINE); }));
        return;
      }
      on = true;
      if (!sights.has(chapter)) sights.set(chapter, createBodySight(chapter.level, CONFIG.campaign.road.body));
      sees = sights.get(chapter);
      if (chapter.level.film) {
        before = filmTalk;
        before.begin(chapter, sees);
        hear('campaign:film', before.hear);
        for (const name of ['weapon:fire', 'campaign:squad:fire']) hear(name, before.shot);
      }
      const doors = host.part('doors');
      const close = doors ? doors.chains(chapter).find((c) => c.role === 'close') : null;
      endZone = close ? chapter.level.zones.find((zone) => zone.id === close.zone) || null : null;
      endDoor = close ? close.id : null;
      listen();
    },

    /** Every part has entered: what the run is begun with is known. */
    ready() { if (before) before.ready(); },

    leave() {
      quiet();
      talk.clear();
      before = null;
      filmTalk.end();
    },

    /** The chapter goes for good: nothing of its level is kept. */
    drop(chapter) {
      sights.delete(chapter);
      sees = null;
      endZone = null;
      endDoor = null;
    },

    step(dt) {
      if (!on) return;
      clock += dt;
      if (before) before.step(dt);
      lookIn -= dt;
      if (lookIn <= 0) { lookIn = T.look; look(); }
      lookAtTry();
      const line = talk.choose(clock, able, grave());
      if (!line) return;
      if (clock - stats.last > stats.silence) stats.silence = clock - stats.last;
      stats.last = clock;
      stats.lines += 1;
      // The lamp's line says where the box is from where the player looks now; at the bus each speaker has wordings.
      const box = line.name === 'lampAhead' ? fuseBox() : null;
      const name = box ? lampLine({ x: player.pos.x, z: player.pos.z, yaw: player.yaw }, box.x, box.z) : line.name;
      stats.said[name] = (stats.said[name] || 0) + 1;
      if (before) before.told(name, line.who);
      const nth = line.name === 'busTry' ? turn : line.name === 'busWait' ? waits.times++ : 0;
      events.emit('campaign:squad:say', { who: line.who, key: LINE_KEY + name + wordingOf(line.name, line.who, Math.max(0, yard), nth), about: line.about });
    },

    /** The try is over, either way: nobody says anything more. */
    end() {
      if (on && clock - stats.last > stats.silence) stats.silence = clock - stats.last;
      quiet();
    },

    snapshot() {
      // `lane`: what the HUD's notice lane holds, may hold and has held at the most since the run began
      // (src/hud.js notices()); null where there is no HUD (the tests in Node).
      const lane = ctx.hud && typeof ctx.hud.notices === 'function' ? ctx.hud.notices() : null;
      return { lines: stats.lines, said: { ...stats.said }, silence: stats.silence, last: stats.last, waiting: talk.waiting(), lane };
    },
  };
}
