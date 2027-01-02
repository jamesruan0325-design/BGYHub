// What a chapter that plays before a sheet (src/campaign/film.js) sounds like. It is no part of its own:
// src/campaign/sound.js, which holds the beds and the cues of every chapter, begins it with a run of such a
// chapter, steps it, and hands it 'campaign:film'. In chapter 1 it is never begun, and nothing of it exists.
//
// The one thing it has to say is said by what is not heard. While the film plays a loudspeaker by the sheet
// plays its tune, the crickets are out, and it is quiet; when the film is about to fail the tune sinks, in pitch
// and in speed at once; when it has failed there is neither, and they turn round. Whoever looks at the corner
// where the next one comes from and not at the sky hears it all the same.
//
//   three long voices   and never more (audio.road keeps to that too): the loudspeaker; whichever runs near by, the
//                       machine or the generator, which stand 190 m apart; the crickets
//   the tune            goes with the picture. Its strains are as long as the scenes (src/campaign/filmtape.js), one
//                       begins as its scene does, and it stands at the second of the scene at which the picture
//                       stands: after a pause it goes on where the picture goes on, and a page that draws slowly
//                       hears no strain run away from it by more than a scene
//   the only shot       in the film falls at the same second of its scene as on the sheet (S.film.shotAt)
//   the crowd           whoever hunted groans once more as it is light again, one after another, each farther one
//                       later: the noise goes out like lamps in a village
//
// Nothing here changes the game, and what varies comes from the sound part's own numbers.
import { CONFIG } from '../config.js';
import { clamp01, lerp } from '../mathutil.js';
import { STRAINS, tapeOrder } from './filmtape.js';
import { FIRST, TALES, pictureOf, reelsOf } from './filmscenes.js';

/** The strain that goes with a picture: `last`: of the last reel; `round`: how often people have walked on the sheet before. Null: none. */
export function strainOf(picture, last, round) {
  if (picture === 'title') return 'title';
  if (picture === 'fire' || TALES.includes(picture)) return picture;
  if (picture !== 'walk') return null;
  return last ? 'last' : round % 2 ? 'walk2' : 'walk';
}

/** At what speed the film runs, `since` s into a tell of `lasts`: it sinks evenly to `sink`. */
export function tellRate(since, lasts, sink) {
  return 1 - (1 - sink) * clamp01(since / Math.max(0.01, lasts));
}

/** How far (x, z) is from a rectangle [x0, z0, x1, z1]; 0 within it. */
export function fromRect(r, x, z) {
  const dx = Math.max(r[0] - x, 0, x - r[2]);
  const dz = Math.max(r[1] - z, 0, z - r[3]);
  return Math.hypot(dx, dz);
}

const AGAIN = 0.5;               // s before a long voice that was not to be had is asked for again

/**
 * @param {object} ctx   the shared context (player, zombies)
 * @param {object} host  the frame of the run; the part 'film' is read
 * @param {{road: () => object|null, cue: Function, hold: Function, drop: Function, bed: Function, random: () => number}} ears
 *   what the sound part lends: the sound system's road, and its own ways to play, to hold and to let go
 * @returns {{begin, step, hear, ring, say, stop, hush, end, on, snapshot}}
 *   begin(chapter)  a run of a chapter with a film. step(dt). hear(e): 'campaign:film'. ring(p): the player's hand
 *   at the generator or the machine; true when it was one of them. say(who): who said a line. stop(fade): the long
 *   voices stop where they are, and go on with the next step. end(): the run is over, or left
 */
export function createFilmSound(ctx, host, ears) {
  const S = CONFIG.campaign.sound.film;
  const player = ctx.player;
  const { cue, hold, drop, bed, random } = ears;

  let level = null;
  let moods = null;              // zone id -> its mood
  let sheet = null;
  let gen = null;                // where the generator, the machine and the storehouse's door are heard from, and what the hand's ring calls the first two
  let show = null;
  let door = null;
  let rows = [];                 // the maize: whoever walks along it brushes it
  let laid = false;
  let order = [];                // of the tapes of this run's film
  let clock = 0;

  const long = { tune: null, near: null, crickets: null };        // handles of the three
  const wait = { tune: 0, near: 0, crickets: 0 };                 // s until one that is wanted is asked for
  let played = 0;                // s of the film since it was last light, or since the run began
  let scene = null;              // the picture, the seconds it has been on, and the strain with it
  let sceneT = 0;
  let strain = null;
  let at = 0;                    // s of the strain that have been heard
  let rounds = 0;
  let begun = false;             // the tune has been heard in this run
  let lasts = 3;                 // s of the tell that is on
  let nearBy = '';               // which of the two runs near by, and what off which tape
  let caught = 0;                // s until the generator's own sound follows the one that caught it
  let handOn = false;            // somebody's hand is at the machine
  let roll = -1;                 // s until the door goes all the way up
  let sinking = [];              // whoever still has a last groan: [{in, type, pos}]
  let leavesIn = 0;              // m to the next brush of leaves
  let breaths = new WeakMap();   // who breathed at the player, and when
  let shots = 0;
  let sheds = null;
  const was = { x: 0, z: 0 };

  const film = () => host.part('film');
  const far = (p) => Math.hypot(p.x - player.pos.x, p.z - player.pos.z);

  function begin(chapter) {
    stop(0);
    level = chapter.level && chapter.level.film ? chapter.level : null;
    if (!level) return;
    const F = level.film;
    moods = Object.fromEntries((level.zones || []).map((z) => [z.id, z.mood]));
    sheet = { x: F.sheet.x, y: S.hornY, z: F.sheet.z };
    const event = (kind, y) => { const e = level.events.find((v) => v.kind === kind); return { id: e.id, x: e.x, y, z: e.z }; };
    gen = event('gen', S.genY);
    show = event('show', S.machineY);
    const r = level.doors[F.door].r;
    door = { x: (r[0] + r[2]) / 2, y: 1.5, z: (r[1] + r[3]) / 2 };
    rows = (level.solids || []).filter((s) => s.look === 'crop').map((s) => s.r);
    laid = false;
    order = [];
    clock = sceneT = at = caught = played = 0;
    rounds = shots = 0;
    scene = strain = null;
    begun = handOn = false;
    lasts = 3;
    roll = -1;
    sinking = [];
    leavesIn = S.leaves.metres[0];
    breaths = new WeakMap();
    was.x = player.pos.x;
    was.z = player.pos.z;
    // Whoever stands in a lit greenhouse: fingers on the film, and how they turn (src/campaign/shedlook.js says when).
    sheds = (chapter.world && chapter.world.sheds) || null;
    if (sheds) sheds.onCue = (id, params, pos) => cue(id, params, pos);
  }

  /** One of the three stops, over `fade` seconds. */
  function quiet(slot, fade) {
    const road = ears.road();
    if (road && long[slot]) road.stop(long[slot], fade);
    long[slot] = null;
    wait[slot] = 0;
  }

  /** All three stop where they are. The next step begins them again there. */
  function stop(fade) {
    for (const slot of Object.keys(long)) quiet(slot, fade);
    nearBy = '';
  }

  /** One of the three is to sound: true when it does. `make` starts it, when it has none and may ask for one. */
  function sound(slot, dt, make) {
    const road = ears.road();
    if (!road) return false;
    if (long[slot] && road.sounds(long[slot])) return true;
    long[slot] = null;
    wait[slot] -= dt;
    if (wait[slot] > 0) return false;
    long[slot] = make();
    if (!long[slot]) wait[slot] = AGAIN;
    return !!long[slot];
  }

  // ---- the loudspeaker ------------------------------------------------------------------------------

  /** The tune, wherever the picture stands. */
  function tune(dt, s, rate) {
    const road = ears.road();
    const name = pictureOf(s, played);
    if (name !== scene) {
      scene = name;
      sceneT = at = 0;
      strain = strainOf(name, s.state === 'last', rounds);
      if (name === 'walk') rounds += 1;
      quiet('tune', 0.04);
    } else {
      if (sceneT < S.shotAt && sceneT + dt >= S.shotAt && scene === 'fire') { shots += 1; cue('filmShot', null, sheet); }
      sceneT += dt;
      at += rate * dt;
    }
    if (!strain || !road || at > STRAINS[strain].seconds - 0.15 || !(laid || road.ready(strain))) return;
    sound('tune', dt, () => {
      const handle = cue('filmTune', { strain, from: at, rate, rise: !begun ? S.rise : at > 0.05 ? 0.25 : 0.012 }, sheet);
      if (handle) begun = true;
      if (handle && s.film === 'tell') road.turn(handle, S.sink, lasts - s.since);
      return handle;
    });
  }

  // ---- what runs near by ------------------------------------------------------------------------------

  /** The machine or the generator, or neither. */
  function near(dt, s, rate) {
    let want = '';
    if (far(show) <= S.machine) {
      if (core().plays || s.state === 'leader') want = 'projector';
      else if ((s.state === 'change' && s.kind === 'ran' && !handOn) || s.state === 'last') want = 'flap';
    } else if ((s.gen === 'off' || s.gen === 'runs') && caught <= 0 && far(gen) <= S.gen) want = 'diesel';
    if (want !== nearBy) { quiet('near', 0.05); nearBy = want; }
    if (!want) return;
    sound('near', dt, () => (want === 'diesel'
      ? cue('genRun', { tape: 'diesel', rise: 0.7 }, gen)
      : cue('projector', { tape: want, rate: want === 'projector' ? rate : 1, rise: 0.08 }, show)));
  }

  const core = () => film().core;

  // ---- the crickets -------------------------------------------------------------------------------------

  function crickets(dt, plays, inside) {
    if (!plays) return;
    const road = ears.road();
    if (sound('crickets', dt, () => {
      if (!(laid || road.ready('crickets'))) return null;
      return cue('crickets', { tape: 'crickets', from: random() * 8, rise: S.crickets.rise });
    })) road.level(long.crickets, inside ? S.crickets.inside : 1, 0.6);
  }

  // ---- those who watch, and those who come ------------------------------------------------------------------

  const stands = (z) => z.alive && z.dormant && !z.mind;

  /** They turn: heard from the middle of those near enough to be heard, and by how many they are. */
  function turns(reach) {
    let n = 0;
    let x = 0;
    let z = 0;
    for (const one of ctx.zombies.list) {
      if (!stands(one) || far(one.pos) > reach) continue;
      n += 1;
      x += one.pos.x;
      z += one.pos.z;
    }
    if (n > 0) cue('crowdTurn', { n }, { x: x / n, y: 1.4, z: z / n });
  }

  /** Light: the nearest of those who hunted, each with a last groan of its own. */
  function falls() {
    const list = [];
    for (const z of ctx.zombies.list) if (z.alive && !z.dormant && !z.mind && far(z.pos) <= S.crowd.reach) list.push(z);
    list.sort((a, b) => far(a.pos) - far(b.pos));
    sinking = list.slice(0, S.crowd.last).map((z, i) => ({ in: 0.12 + i * S.crowd.every * lerp(0.85, 1.15, random()), type: z.type, zombie: z }));
  }

  function sink(dt) {
    for (const one of sinking) {
      if ((one.in -= dt) > 0 || !one.zombie.alive) continue;
      cue('lastGroan', { type: one.type, pitch: lerp(0.9, 1.1, random()) }, { x: one.zombie.pos.x, y: 1.5, z: one.zombie.pos.z });
      one.zombie = NOBODY;
    }
    if (sinking.length) sinking = sinking.filter((one) => one.zombie.alive);
  }

  /** Whoever watches and has the player at their back breathes in, once: the player is about to touch them. */
  function breathe() {
    const shows = CONFIG.campaign.film.touch.shows;
    for (const z of ctx.zombies.list) {
      if (!stands(z) || far(z.pos) > shows || clock - (breaths.get(z) ?? -Infinity) < S.breath) continue;
      breaths.set(z, clock);
      cue('nearBreath', null, { x: z.pos.x, y: 1.6, z: z.pos.z });
      return;
    }
  }

  /** Leaves at the player's sleeve, by the metres walked along a row. */
  function brush(dt) {
    const P = player.pos;
    const went = Math.hypot(P.x - was.x, P.z - was.z);
    was.x = P.x;
    was.z = P.z;
    if (went < S.leaves.speed * dt || went > 1) return;
    let close = false;
    for (let i = 0; i < rows.length && !close; i++) close = fromRect(rows[i], P.x, P.z) <= (player.radius || 0.35) + S.leaves.reach;
    if (!close) return;
    leavesIn -= went;
    if (leavesIn > 0) return;
    leavesIn = lerp(S.leaves.metres[0], S.leaves.metres[1], random());
    cue('leaves', { pitch: lerp(0.8, 1.2, random()), pan: random() * 1.2 - 0.6 });
  }

  // ---- what the film's events sound like ----------------------------------------------------------------------

  function hear(e) {
    if (!level) return;
    const road = ears.road();
    switch (e.phase) {
      case 'tell':
        lasts = e.seconds;
        if (!road) break;
        road.turn(long.tune, S.sink, e.seconds);
        if (nearBy === 'projector') road.turn(long.near, S.sink, e.seconds);
        break;
      case 'dark':
        // The tape runs down in a third of a second, and what the wall sends back of it is the last of the film.
        if (road) road.turn(long.tune, 0.25, 0.35);
        quiet('tune', 0.11);
        quiet('crickets', 0.12);
        scene = strain = null;
        turns(S.crowd.near);
        break;
      case 'light':
        played = 0;
        scene = strain = null;
        wait.crickets = S.crickets.after;
        falls();
        break;
      case 'gen':
        quiet('near', 0.05);
        nearBy = '';
        cue('genCough', { seconds: CONFIG.campaign.film.tell.road }, gen);
        break;
      case 'power':
        drop('helps', 0.03);
        cue('genCatch', null, gen);
        caught = S.caught;
        break;
      case 'hand':
        handOn = handOn || e.what === 'reel';
        if (e.by !== 'mate') break;          // (the player's own is the ring's: it can be let go)
        if (e.what === 'set') hold('helps', 'genWork', CONFIG.campaign.film.gen.time, gen);
        else hold('helps', 'reelWork', CONFIG.campaign.film.change.time, show);
        break;
      case 'can': if (e.by === 'you') cue('take', { kind: 'grenade' }); break;
      case 'tin': if (e.by === 'you') cue('take', { kind: 'box' }); break;
      case 'leader':
        drop('helps', 0.03);
        cue('filmTone', { last: e.n === 1 }, sheet);
        break;
      case 'over':
        // E16: nothing at all, for as long as the ground is white, but one's own breath.
        stop(0.015);
        drop('helps', 0.02);
        sinking = [];
        scene = strain = null;
        cue('ownBreath');
        break;
      case 'turn': turns(S.crowd.ground); break;
      case 'door':
        if (e.share === 'open') break;       // (it has gone up: the door says so itself)
        cue('storeDoor', { share: e.share }, door);
        if (e.share === 'hand') { const times = CONFIG.campaign.film.over.door; roll = times[2] - times[1] - S.roll; }
        break;
      default:
    }
  }

  /** The ring of the player's hand (use.js) at the generator or the machine: oil and three pulls, or a reel off and one on. */
  function ring(p) {
    if (!level || (p.id !== gen.id && p.id !== show.id)) return false;
    drop('work', 0.03);
    if (p.state !== 'begin') return true;
    const set = p.id === gen.id;
    const seconds = set ? CONFIG.campaign.film.gen.time : CONFIG.campaign.film.change.time;
    hold('work', set ? 'genWork' : 'reelWork', seconds, set ? gen : show, 0, clamp01(p.progress || 0));
    return true;
  }

  /** A voice behind the storehouse's door: words that one reads, and that somebody lives in there. */
  function say(who) {
    if (level && who === 'inside') cue('voice', { n: 4, pitch: 0.86, wall: true }, door);
  }

  function step(dt) {
    if (!level) return;
    clock += dt;
    const part = film();
    const road = ears.road();
    if (!part || !part.on) return;
    const s = part.core.snapshot();
    if (!order.length) order = tapeOrder(reelsOf(s.programme || FIRST));
    if (!laid && road) laid = road.tapes(order, S.lay);
    const plays = s.plays;
    const inside = moods[host.run.zone] === 'safe';
    const rate = s.film === 'tell' ? tellRate(s.since, lasts, S.sink) : 1;
    if (caught > 0) caught -= dt;
    if (plays) {
      tune(dt, s, rate);
      played += dt;
      breathe();
    }
    if (s.state === 'white') { bed('hush', 0.1); return; }
    near(dt, s, rate);
    crickets(dt, plays, inside);
    if (plays || s.state === 'leader') bed(inside ? 'indoors' : 'field', S.cross);
    else bed('night', S.cross / 2);
    sink(dt);
    brush(dt);
    if (roll >= 0 && (roll -= dt) < 0) cue('storeDoor', { share: 'open', seconds: S.roll }, door);
  }

  function end() {
    stop(0.1);
    if (sheds) sheds.onCue = null;
    sheds = null;
    level = null;
    sinking = [];
    roll = -1;
  }

  return {
    begin, step, hear, ring, say, stop, end,
    get on() { return !!level; },
    get places() { return { sheet, gen, show, door }; },
    snapshot: () => (level ? {
      scene, strain, at, shots, near: nearBy, tapes: laid,
      long: Object.keys(long).filter((slot) => { const road = ears.road(); return !!long[slot] && !!road && road.sounds(long[slot]); }),
    } : null),
  };
}
const NOBODY = { alive: false };
