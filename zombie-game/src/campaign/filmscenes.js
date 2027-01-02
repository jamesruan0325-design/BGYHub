// What is on the film 《赶夜路的人》, and when: its scenes, how long each lasts, and which of them a run shows.
// Pure: no three.js, no page, and every draw from the generator that is handed in.
//
// The film is a round: people walk, two scenes that come and go, the bit with the wolves, and again. The
// walkers and the wolves are in every run, for the story, the voices and the tune hang on them. Of the others
// (TALES) a run has a programme, four names: the first two are on the film that plays when the run begins, the
// other two on the reel that is put on at the end, which is a new one and shows what was not seen before.
//
// The save keeps the programme (src/campaign/save.js). Whoever plays the chapter for the first time has
// FIRST. After that neither of the two that one sees all the way along the dyke was there the time before. A run that is
// taken up again shows what it showed.
//
// The film does not begin again when it has stopped: it goes on. What was hardly seen comes once more, from
// its first second; what was seen has been, and the next scene begins (goesOn). So whoever walks through four
// darks sees four pictures, and not four times the same one. The last reel breaks after some seven seconds and is
// over soon after that: there the torn piece is gone, and what is mended goes on with the next scene, one that
// has not been seen. A run begins in the middle, with the wolves: the first thing heard over the maize is a shot.

/** How long each scene lasts, in seconds. */
export const LASTS = { walk: 14, ferry: 11, rain: 10, rest: 12, bridge: 11, fire: 8 };
/** The scenes that come and go. */
export const TALES = ['ferry', 'rain', 'rest', 'bridge'];
/** What whoever plays it for the first time sees: two on the road, two on the last reel. */
export const FIRST = ['ferry', 'rain', 'bridge', 'rest'];
/** The second of the wolves' scene at which the old man fires: the only shot in the film. */
export const SHOT_AT = 5;
/** s the title stands when the last reel begins. */
export const TITLE = 2.6;
export const SEEN = 0.5;                // the share of a scene that has to have been on for it to have been seen

/** The round of a reel with two of the tales in it, by their names. */
export const roundOf = ([one, other]) => ['walk', one, other, 'fire'];
/** The two reels of a programme: {road, last}. */
export const reelsOf = (programme) => ({ road: roundOf(programme.slice(0, 2)), last: roundOf(programme.slice(2, 4)) });
const ROUND = roundOf(FIRST);

/** Is that a programme? Four of the tales, none of them twice. */
export const isProgramme = (list) => Array.isArray(list) && list.length === 4 && list.every((name, i) => TALES.includes(name) && list.indexOf(name) === i);

/**
 * The programme of a run that begins: `before` is the last one's, or null when there was none.
 * The two of the road are drawn from those that were not on the road then, the two of the last reel from what is left.
 */
export function drawProgramme(before, rand) {
  if (!isProgramme(before)) return FIRST.slice();
  const some = (from, n) => { const left = from.slice(); return Array.from({ length: n }, () => left.splice(Math.min(left.length - 1, Math.floor(rand() * left.length)), 1)[0]); };
  const road = some(TALES.filter((name) => !before.slice(0, 2).includes(name)), 2);
  return [...road, ...some(TALES.filter((name) => !road.includes(name)), 2)];
}

/**
 * A programme written as a number, for the tools (CONFIG.campaign.programme): a figure for each of the tales, in the
 * order of TALES, from 1 on. 31 is the third and the first on the road, and the others after them. 0, or what is none: null.
 */
export function programmeNamed(number) {
  const named = [...String(Math.floor(number) || '')].map((figure) => TALES[Number(figure) - 1]);
  if (named.length === 0 || named.length > TALES.length || named.some((name, i) => !name || named.indexOf(name) !== i)) return null;
  return [...named, ...FIRST.filter((name) => !named.includes(name))];
}

/** How long a round is, in seconds. */
export const roundLasts = (round) => round.reduce((sum, name) => sum + LASTS[name], 0);
/** The second of a round at which a scene begins. */
export const beginsAt = (round, name) => round.slice(0, round.indexOf(name)).reduce((sum, one) => sum + LASTS[one], 0);

/** The scene that is on at second `t` of a round, and how many seconds of it have gone: [name, seconds]. */
export function sceneAt(round, t) {
  let left = Math.max(0, t) % roundLasts(round);
  for (const name of round) { if (left < LASTS[name]) return [name, left]; left -= LASTS[name]; }
  return [round[0], 0];
}

/** The second of a round at which a film goes on that has stopped at second `t`; `seen`: the share of a scene that is not shown again (0: none is). */
export function goesOn(round, t, seen = SEEN) {
  const at = Math.max(0, t) % roundLasts(round);
  const [name, gone] = sceneAt(round, at);
  return (at - gone + (gone <= LASTS[name] * seen ? 0 : LASTS[name])) % roundLasts(round);
}

/**
 * The scene on the sheet from the clock's snapshot (src/campaign/film-core.js), `t` seconds into the light, and
 * how many seconds of it have gone. `film.round`: the scenes of the reel that is on; `film.from`: the second of it at which
 * it was light again, less than 0 while its title stands. Without them: the first programme's, from its beginning.
 */
export const onSheet = (film, t) => {
  const at = (film.from || 0) + t;
  return at < 0 ? ['title', at + TITLE] : sceneAt(film.round || ROUND, at);
};

/** What is on the sheet, from the clock's snapshot, `t` seconds into the light: a scene, 'title', 'end', a number of the leader, or null: nothing. */
export function pictureOf(film, t) {
  if (film.state === 'leader') return film.number >= 1 && film.number <= 5 ? film.number : 1;
  if (film.film === 'white') return 'end';
  if (film.film === 'dark') return film.state === 'over' ? 'end' : null;
  return onSheet(film, t)[0];
}
