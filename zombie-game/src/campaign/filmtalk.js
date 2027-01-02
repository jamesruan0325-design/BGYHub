// What the companions say in a chapter that plays before a sheet (src/campaign/film.js): its lines, and
// when each is true. It is no part of its own: src/campaign/squadtalk.js, which holds the rules of who speaks,
// how often and what comes first, puts these lines beside its own and asks this module for their occasions. In
// a chapter without a film it is never begun, and chapter 1 says word for word what it said.
//
// Chapter 1 speaks of the dead as sleepers: they stand under a lamp, they wake by a noise, a tide is called
// where it comes from. None of that is so here: they watch, a shot turns three, and whoever comes comes because
// the film has stopped. The lines of the road that would say otherwise are not said here (SILENT), and the
// film's own stand in their place:
//
//   open        "stay close"               which of the four openings: who was left behind at the end of chapter 1
//   standers    "some are standing there"  `backs`
//   hush        "not a sound"              nothing: they hear no step and no voice; what does turn them is `shot`
//   tide        "they're coming! wall!"    `tell`: when the tide is called the film still plays, and nobody comes yet
//   behind      "behind us!"               the same
//
// An occasion of the story waits for a moment at which it is true and nothing else goes on; one of the law, of
// the machine or of the storehouse is said when it happens. Three rules hold beside those of createTalk:
//
//   between the line on the ground and the changed reel (the clock's states tail, change, leader) two lines are
//       spoken and no more, and only those of the ground and of somebody who has fallen: the picture is what
//       tells there
//   nobody says that one may breathe while the film does not play (`lull`)
//   what belongs to the story is said once: a try that begins again where the last one was lost does not tell
//       it a second time (`story`)
//
// Some lines are about what is not in every run: those who walk along the dyke, those behind the plastic of the lit
// greenhouses, the pictures of the film one after another. Each asks what the film says of this run
// (src/campaign/film.js: walkers, shades; the picture on the sheet by its name) and is not said where there is none.
// They are asides: they wait until nobody has spoken for a while, and one picture is spoken of in a run, not each.
//
// Nobody is scolded for having disturbed some of those who watch. Whoever comes to the village without having
// disturbed one hears that it was seen (`c2.quiet`), and not right after a fight: those who came in a dark were of them too.
//
// `inside` is a voice behind the storehouse door, and none of the three: it is said whoever is left to hear it,
// also to a player who walks alone.
import { CONFIG } from '../config.js';
import { pictureOf } from './filmlook.js';

/**
 * The lines, in the form of LINES (src/campaign/squadtalk.js). story: said once, however often the way is tried
 * again. keep: seconds the occasion waits, where the class's own do not hold. soon: seconds after another line at
 * which it may be said, where the squad's `every` would be too late: the glow warns for three. most: how often in a try.
 */
export const FILM_LINES = {
  'c2.open':           { by: 'zhou',   rank: 'talk', keep: 8, story: true },
  'c2.openLeft':       { by: 'zhou',   rank: 'talk', keep: 8, story: true },
  'c2.openLeft.zhou':  { by: 'shitou', rank: 'talk', keep: 8, story: true, own: true },
  'c2.openLeft.all':   { by: 'hui',    rank: 'talk', keep: 8, story: true, own: true },
  'c2.wasLeft.1':      { by: 'hui',    rank: 'talk', keep: 8, story: true, own: true },
  'c2.wasLeft.zhou':   { by: 'zhou',   rank: 'talk', keep: 8, story: true, own: true },
  'c2.shots':          { by: 'shitou', rank: 'talk', story: true },
  'c2.backs':          { by: 'hui',    rank: 'tide', story: true },
  'c2.firstDark':      { by: 'hui',    rank: 'special', story: true },
  'c2.firstLight':     { by: 'shitou', rank: 'special', story: true },
  'c2.tell':           { by: 'zhou',   rank: 'special', keep: 1.6, soon: 1, most: 2 },
  'c2.shot':           { by: 'hui',    rank: 'special' },
  'c2.slab':           { by: 'zhou',   rank: 'talk', keep: 5, story: true },
  'c2.power':          { by: 'zhou',   rank: 'special', keep: 10 },
  'c2.powerBack':      { by: 'zhou',   rank: 'special' },
  'c2.powerItself':    { by: 'zhou',   rank: 'special' },
  'c2.sheet':          { by: 'shitou', rank: 'tide', story: true },
  'c2.eight':          { by: 'zhou',   rank: 'talk', story: true, own: true },
  'c2.walkers':        { by: 'hui',    rank: 'talk', soon: 7, story: true },
  'c2.sheds':          { by: 'zhou',   rank: 'talk', story: true },
  'c2.sheds.shot':     { by: 'hui',    rank: 'talk', story: true },
  'c2.scene.ferry':    { by: 'zhou',   rank: 'talk', soon: 5, story: true },
  'c2.scene.rain':     { by: 'hui',    rank: 'talk', soon: 5, story: true },
  'c2.scene.rest':     { by: 'shitou', rank: 'talk', soon: 5, story: true },
  'c2.scene.bridge':   { by: 'zhou',   rank: 'talk', soon: 5, story: true, own: true },
  'c2.quiet':          { by: 'hui',    rank: 'talk', story: true },
  'c2.wolves':         { by: 'shitou', rank: 'talk', story: true },
  'c2.wolves2':        { by: 'zhou',   rank: 'talk', keep: 6, soon: 2, story: true },
  'c2.parcel':         { by: 'shitou', rank: 'talk', story: true, own: true },
  'c2.lamp':           { by: 'shitou', rank: 'talk', story: true },
  'c2.lamp2':          { by: 'zhou',   rank: 'talk', keep: 6, soon: 2, story: true },
  'c2.line':           { by: 'zhou',   rank: 'special', keep: 10 },
  'c2.hand':           { by: 'zhou',   rank: 'special' },
  'c2.handMate':       { by: 'zhou',   rank: 'special', own: true },
  'c2.keeper':         { by: 'zhou',   rank: 'special', own: true },
  'c2.snap':           { by: 'zhou',   rank: 'special', keep: 1.6, soon: 1, repeat: 0, most: 2 },
  'c2.splice':         { by: 'zhou',   rank: 'special', keep: 3, own: true, repeat: 0, most: 2 },
  'c2.keeperGo':       { by: 'zhou',   rank: 'special', own: true },
  'c2.over':           { by: 'shitou', rank: 'special' },
};

/** The line behind the storehouse door, and who says it: nobody of the squad (src/hud.js shows it without a shape). */
export const DOOR_VOICE = 'inside';
export const DOOR_LINE = 'c2.doorUp';

/** The road's own lines that a chapter with a film does not say (what stands for each: see above). */
export const SILENT = new Set(['open', 'standers', 'hush', 'tide', 'behind']);
/** How often in a try one of the road's lines is said there: it has a dark every minute, and breath is caught after each. */
export const FILM_MOST = { lull: 2 };
/** Those of them whose occasion waits longer there: when the generator runs again, that is said first. */
export const FILM_KEEP = { inside: 12 };

/** What is said of a picture of the film: its line is this and the picture's name. */
const SCENE = 'c2.scene.';
const SCENE_LINES = Object.keys(FILM_LINES).filter((name) => name.startsWith(SCENE));

/** The states of the clock between the line on the ground and the changed reel; what may be said in them, and how often. */
const AT_THE_MACHINE = new Set(['tail', 'change', 'leader']);
const SAID_THERE = new Set(['c2.line', 'c2.hand', 'c2.handMate', 'mateDown', 'hang']);
export const MOST_THERE = 2;
/** s: so long after they have gone by one who watches they may still be spoken of. */
const MET = 5;

/**
 * Which of the four openings, and who says it: by the companions that chapter 1's last finished run left behind.
 * @param {string[]} left   their ids
 * @param {string[]} order  all three, in the order another speaker is looked for
 * @returns {{open: [name, who], was: [name, who]|null}}  `was`: what one who was left says at the first maize
 */
export function openingOf(left, order) {
  const gone = order.filter((id) => left.includes(id));
  if (gone.length === 0) return { open: ['c2.open', null], was: null };
  // Nobody was on the bus but the player, who has turned it round alone.
  if (gone.length === order.length) return { open: ['c2.openLeft.all', 'hui'], was: ['c2.wasLeft.zhou', 'zhou'] };
  // Whoever drives was left: another has driven, and says so.
  if (gone.includes('zhou')) return { open: ['c2.openLeft.zhou', gone.includes('shitou') ? 'hui' : 'shitou'], was: ['c2.wasLeft.zhou', 'zhou'] };
  return { open: ['c2.openLeft', null], was: ['c2.wasLeft.1', gone[0]] };
}

/**
 * @param {object} ctx   the shared context
 * @param {object} host  the frame of the run; the parts 'film' and 'checkpoint' are asked
 * @param {{
 *   raise: (name: string, who?: string|null, about?: string|null, still?: Function) => boolean,
 *   said: (name: string) => boolean, able: (id: string) => boolean,
 *   nearest: (x: number, z: number, reach: number) => object|null,
 *   voice: (who: string, name: string) => void, order: string[],
 * }} talk  what squadtalk.js lends: an occasion of a line; was it said in this try; can that companion speak; the
 *   companion on their feet nearest to a place; a line of nobody among the three; the three
 * @param {(film: object, t: number) => string|number|null} picture  which picture is on the sheet (src/campaign/cloth.js)
 * @returns {{begin, hear, look, shot, step, may, told, end}}
 *   begin(chapter, sees)  a run of a chapter with a film. hear(e): 'campaign:film'. look(): what lies and stands about,
 *   called as often as squadtalk looks. shot(): somebody of the squad has fired. step(dt). may(name): is this line said now at all? told(name): it was said.
 */
export function createFilmTalk(ctx, host, talk, picture = pictureOf) {
  const T = CONFIG.campaign.squadHud.talk.film;
  const player = ctx.player;
  const heard = new Set();        // what of the story this page has told since the way was last begun anew
  let level = null;
  let sees = null;
  let opening = null;
  let clock = 0;
  let met = -Infinity;            // when one who watches stood before the player last
  let fired = -Infinity;          // when somebody of the squad fired last
  let played = 0;                 // s of the film since it was last light, or since the run began in the middle of it
  let there = 0;                  // lines said between the line on the ground and the changed reel
  let darks = 0;
  let lit = false;                // the light after the first dark is on, and nothing was said of it yet: it waits for one whom it holds in mid-step
  let lamp = null;                // the village's lamp
  let slab = null;                // where the way crosses the water
  let held = 0;                   // how many a light had held when the last dark began
  let leaver = null;              // who has left the machine and has not said so yet
  let store = null;               // the middle of the storehouse's door

  const film = () => host.part('film');
  const now = () => { const part = film(); return part && part.on ? part.core.snapshot() : null; };
  const plays = () => { const part = film(); return !!part && part.on && part.core.plays; };
  const near = (x, z, reach) => Math.hypot(x - player.pos.x, z - player.pos.z) <= reach;
  /** Is the place before the player, within half the round's third to either side? What is said of something seen needs it. */
  const ahead = (x, z) => {
    const off = Math.atan2(-(x - player.pos.x), -(z - player.pos.z)) - (player.yaw || 0);
    return Math.abs(Math.atan2(Math.sin(off), Math.cos(off))) <= T.view;
  };
  const zone = () => host.run.zone;
  /** The companion who stands nearest to the player, by the id; null: the line's own speaker, or whoever can. */
  const beside = () => { const b = talk.nearest(player.pos.x, player.pos.z, T.beside); return b ? b.id : null; };
  /** A line of the story, while `is` holds: it waits for its turn for as long as that. */
  function tale(name, is, who) {
    if (heard.has(name) || talk.said(name) || !is()) return;
    talk.raise(name, who || null, null, is);
  }
  /** The bus is still behind the player's back, and why they walk is news. */
  const atBus = () => zone() === 'road' || zone() === 'maize1';
  /** That comes first: nobody calls the rounds that lie beside the bus before it. */
  const first = () => opening !== null && clock < T.first + 3 && !talk.said(opening.open[0]) && atBus();
  /** One who watches stands before the player, near enough to be spoken of. */
  function backAhead() {
    if (!plays()) return false;
    for (const z of ctx.zombies.list) {
      if (!z.alive || !z.dormant || z.mind || !near(z.pos.x, z.pos.z, T.backs) || !ahead(z.pos.x, z.pos.z)) continue;
      if (!sees || sees(z.pos.x, z.pos.z, player.pos.x, player.pos.z)) return true;
    }
    return false;
  }
  /** The sheet stands before the player, and there is a picture on it. (It is higher than all that stands between it and the last legs of the dyke.) */
  const sheetSeen = () => plays() && near(level.film.sheet.x, level.film.sheet.z, T.sheet) && ahead(level.film.sheet.x, level.film.sheet.z);
  const scene = () => { const s = now(); return s && s.film === 'play' ? picture(s, played) : null; };
  /** The film's wolves are on, and the old man has fired: it is heard (src/campaign/filmsound.js), far off for somebody's shot, near for his. */
  const shoots = () => scene() === 'fire' && picture(now(), played - CONFIG.campaign.sound.film.shotAt) === 'fire';

  /** One of those who walk while they watch is before the player. */
  const walkerAhead = () => plays() && (film().snapshot().walkers || []).some((w) => w.state === 'walks' && near(w.x, w.z, T.walkers) && ahead(w.x, w.z));
  /**
   * The lamps of the greenhouses are on, and there are some in them who stand behind the plastic. In the dark too: that is
   * when they have turned and lay their hands on it, and when somebody would waste a magazine on them.
   */
  const shades = () => zone() === 'sheds' && film().snapshot().shades > 0;
  /** The player has come to the village, and not one of those who watch has been disturbed by them. */
  const quiet = () => zone() === 'village' && plays() && clock - fired >= T.calm && beforeLine() && film().snapshot().disturbed === 0;
  /** So far before the line that what is said now is over when the machine has to be spoken of. */
  const beforeLine = () => player.pos.z - level.film.line > T.before;
  /** Has whoever is meant come to the storehouse's door? From there nobody calls that they are on their way. */
  const atStore = (id) => store !== null && host.squad.some((s) => s.id === id && Math.hypot(s.pos.x - store.x, s.pos.z - store.z) < T.store);

  /** The shot that is taken for people was spoken of, in this try or in one before it. */
  const shotTold = () => talk.said('c2.shots') || heard.has('c2.shots');
  /**
   * It is still to come: the run begins as the old man takes aim. It is what one goes on for, and the first back
   * stands on the way a moment before it: what is said of that one waits the few seconds, and is said then though they
   * have gone by.
   */
  const shotDue = () => !shotTold() && scene() === 'fire';

  function begin(chapter, sight) {
    level = chapter.level;
    sees = sight;
    clock = 0;
    met = fired = -Infinity;
    played = 0;
    there = darks = held = 0;
    lit = false;
    leaver = null;
    lamp = level.lamps.find((l) => l.zone === 'village') || null;
    slab = level.route.find((p) => p.id === 'slab') || null;
    const door = level.doors[level.film.door];
    store = door ? { x: (door.r[0] + door.r[2]) / 2, z: (door.r[1] + door.r[3]) / 2 } : null;
    opening = null;
  }

  /** The other parts have entered: what this run is begun with is known now. */
  function ready() {
    const point = host.part('checkpoint');
    const again = !!point && point.retries > 0;
    if (!again) heard.clear();
    // Only who begins the chapter is told why they walk. (A start taken up again has no kit, and is told so all the same.)
    const start = !point || point.reached === 'start' || point.reached === undefined;
    opening = start && !again ? openingOf((point && point.kit && point.kit.left) || [], talk.order) : null;
  }

  function look() {
    if (!level) return;
    const s = now();
    if (!s || s.state !== 'road') return;
    if (opening) {
      const [name, who] = opening.open;
      if (clock >= T.first) tale(name, atBus, who);
      if (opening.was && zone() === 'maize1') tale(opening.was[0], () => zone() === 'maize1' && plays(), opening.was[1]);
    }
    tale('c2.shots', () => !talk.said('c2.sheet') && s.state === 'road' && shoots());
    if (backAhead()) met = clock;
    tale('c2.backs', () => !shotDue() && plays() && clock - met < MET);
    if (lit && plays() && film().snapshot().held > held) { lit = false; tale('c2.firstLight', plays); }
    if (slab) tale('c2.slab', () => near(slab.x, slab.z, T.slab) && zone() === 'canal');
    tale('c2.sheet', () => sheetSeen() && zone() !== 'canal' && zone() !== 'stationYard');
    if (talk.said('c2.sheet') || heard.has('c2.sheet')) {
      tale('c2.eight', sheetSeen);
      // (It answers whoever took the shots for people: where nobody did there is nothing to answer.)
      if (talk.said('c2.eight') && shotTold()) tale('c2.wolves', () => sheetSeen() && shoots());
    }
    if (!heard.has('c2.sheds.shot')) tale('c2.sheds', shades);
    tale('c2.walkers', walkerAhead);
    // One picture is spoken of in a run. (The sheet and what is shown on it are named before that: an aside waits longer.)
    if (!SCENE_LINES.some((name) => heard.has(name))) {
      const name = SCENE + scene();
      if (SCENE_LINES.includes(name)) tale(name, () => SCENE + scene() === name && sheetSeen());
    }
    tale('c2.quiet', quiet);
    // (After that one the parcel is late: whoever walks on hears of the machine in its place.)
    tale('c2.parcel', () => zone() === 'village' && plays() && (!talk.said('c2.quiet') || beforeLine()));
    if (lamp && (talk.said('c2.parcel') || !talk.able('shitou'))) tale('c2.lamp', () => near(lamp.x, lamp.z, T.lamp) && zone() === 'village' && plays());
  }

  function hear(e) {
    if (!level) return;
    const by = e.who || null;
    switch (e.phase) {
      case 'tell':
        // The first time nobody knows yet what it means. The generator's has a line of its own, and the tail's is on the ground.
        if (e.kind === 'road' && (darks > 0 || heard.has('c2.firstDark'))) talk.raise('c2.tell', beside(), null, () => { const s = now(); return !!s && s.film === 'tell'; });
        else if (e.kind === 'break') talk.raise('c2.snap', beside(), null, () => { const s = now(); return !!s && s.film === 'tell'; });
        break;
      case 'dark':
        if (e.kind !== 'road' && e.kind !== 'gen') break;
        darks += 1;
        lit = false;
        held = film().snapshot().held;
        if (darks === 1 && !heard.has('c2.firstDark')) talk.raise('c2.firstDark', null, null, () => !plays());
        break;
      case 'light':
        played = 0;
        if (e.kind === 'road' || e.kind === 'gen') lit = darks === 1;
        break;
      case 'shot':
        if (!e.blast) talk.raise('c2.shot');
        break;
      case 'gen':
        talk.raise('c2.power', null, null, () => { const s = now(); return !!s && s.can === 'lies' && s.gen !== 'runs'; });
        break;
      case 'power': talk.raise(e.by === 'itself' ? 'c2.powerItself' : 'c2.powerBack'); break;
      // (A round that has flown there out of the maize is not spoken of: nobody has seen the greenhouses yet, and they are still to be explained.)
      case 'shed': tale('c2.sheds.shot', shades); break;
      case 'line': there = 0; talk.raise('c2.line', null, null, () => { const s = now(); return !!s && s.state === 'tail' && s.tin === 'lies'; }); break;
      case 'hand':
        if (e.what !== 'reel') break;
        if (e.by === 'mate') talk.raise('c2.handMate', by, null, () => { const s = now(); return !!s && s.state === 'change'; });
        else talk.raise('c2.hand', beside(), null, () => { const s = now(); return !!s && s.state === 'change'; });
        break;
      case 'reel': {
        const s = film().snapshot();
        if (s.keeper) talk.raise('c2.keeper', s.keeper, null, () => { const k = now(); return !!k && k.keeping; });
        break;
      }
      case 'splice': if (by) talk.raise('c2.splice', by, null, plays); break;
      case 'keeper':
        // (When the film is over in that moment, or before it is their turn to speak, the end is told first. Whoever has
        // come to the door by then does not say any more that they are coming.)
        leaver = by;
        if (by) talk.raise('c2.keeperGo', by, null, () => { const s = now(); return !!s && s.state === 'last' && !atStore(by); });
        break;
      case 'turn':
        talk.raise('c2.over');
        if (leaver && !talk.said('c2.keeperGo')) talk.raise('c2.keeperGo', leaver, null, (w) => !atStore(w.who));
        break;
      case 'door': if (e.share === 'open') talk.voice(DOOR_VOICE, DOOR_LINE); break;
      default:
    }
  }

  return {
    begin, ready, look, hear,
    shot() { fired = clock; },
    step(dt) {
      if (!level) return;
      clock += dt;
      if (plays()) played += dt;
    },
    /** Is the line said here at all, and now? */
    may(name) {
      if (!level) return true;
      if (SILENT.has(name)) return false;
      // ("Breathe" is for the light. The road's director finds its lull also in a dark in which nobody is near for a
      // moment; the next of them are on their way then, and at a dead generator a tide of its own is called.)
      if (name === 'lull' && !plays()) return false;
      if (first() && name !== opening.open[0]) return false;
      const s = now();
      return !s || !AT_THE_MACHINE.has(s.state) || (there < MOST_THERE && SAID_THERE.has(name));
    },
    /** A line was said: what follows it, and what is told once. */
    told(name, who) {
      if (!level) return;
      const s = now();
      if (s && AT_THE_MACHINE.has(s.state)) there += 1;
      if (FILM_LINES[name] && FILM_LINES[name].story) heard.add(name);
      // An answer comes from another than the one who asked.
      const other = () => (who === 'zhou' ? talk.order.find((id) => id !== who && talk.able(id)) : 'zhou');
      if (name === 'c2.wolves' && other()) talk.raise('c2.wolves2', other(), who);
      else if (name === 'c2.lamp' && other()) talk.raise('c2.lamp2', other(), who);
    },
    end() { level = null; sees = null; opening = null; lamp = slab = store = null; },
  };
}
