// A campaign level as data: the compiler that turns one chapter's plain object into what the
// game's systems play against, and the lint that every chapter must pass before it ships.
// Pure logic (no three.js, no DOM), so both run in Node: the lint is a unit test.
//
// The data format. One plain object per chapter in src/campaign/levels/<id>.js. Metres; +X is
// east, +Z is south, and the squad travels toward -Z. A rectangle `r` is [x0, z0, x1, z1].
//
//   id, bounds {minX, maxX, minZ, maxZ}, sectorLength, drawDistance, start {x, z, yaw}
//   route   [{id, x, z, zh?, en?, optional?}]     the way through, in order
//   zones   [{id, r, zh, en, mood, rush?}]        mood: 'safe' | 'open' | 'tight' | 'hold'
//   solids  [{r, h, kind, look?}]                 kind: 'out' | 'wall' | 'building' | 'stall' | 'rail' | 'water';
//                                                 look: how it is drawn, when not as its kind (src/campaign/dress.js)
//   doors   [{id, r, h, kind, steps?, chain?}]    kind: 'shutter' | 'gate'; chain {at, stand}: the hand chain
//                                                 of a shutter and where a person stands to pull it
//   props   [{use, x, z, ry?, axis?, count?}]     built by the prop builders of src/world.js
//   dress   [{use, ...}]                          signs, banners, tables, roofs: no collider. Each entry is
//                                                 read by the builder its `use` names (src/campaign/dress.js)
//   lamps   [{x, z, zone, arm?, dead?}]           arm: 'n' | 'e' | 's' | 'w'
//   fuses   [{id, at, face, zone}]                a fuse box on a wall: `at` the point of the wall's face it
//            hangs on, `face` the way it looks ('n', 'e', 's', 'w'); it lights the lamps of `zone` again
//   snuff   [zone, ...]                           the zones whose lamps a Lamp-Snuffer may put out; each
//            has a fuse box
//   spots   {dormant [[x, z]], item [{at, tier, kind?, gear?}], weapon [{at, pick, alone?, gear?}], drum [[x, z]],
//            hold [[x, z]], entry [{at, zone}]}
//            alone: the gun of `pick` that lies at a weapon spot for somebody who walks alone,
//            whatever the run's draw gave (the draw is made all the same); left out, the draw decides.
//            gear: true marks a thing of the chapter's first room, the shelter it starts in: what
//            is laid out there for the road. Such a spot lies in the start's zone; an item spot
//            among them is 'sure' and names its kind, so that the thing always lies; at most one
//            weapon spot is among them, and the room's shutter does not go up while its gun lies
//            there (src/campaign/doors.js)
//   checkpoints [{id, at, yaw?, door?, shut?, zh?, en?, spawn [[x, z] x 4]}]   one of them is called 'start': the
//            chapter's beginning, where a run from the beginning is stored. yaw: where a run that starts there
//            looks; without one it is the start's own view. door: the door an event opens, behind
//            which the place lies. shut: a shelter's shutter, pulled down from inside behind the
//            whole squad: the place counts when it is down, and the way goes on by another door
//   events  [{id, kind, at, door?, seconds, posts?}]   kind: one of EVENT_KINDS below; posts {left, right}: the
//            places [x, z] the companions of those slots keep while the event's hold runs.
//            A 'bus' (the chapter ends when it leaves) has two places more: seat {x, y, z, yaw}, where
//            the eyes of a player who is in stand and which way they look first, in degrees; and
//            eye [x, y, z], where the yard is seen from as it drives away (src/campaign/busout.js)
//   rounds  [{id, zone, path: [[x, z], ...]}]     loops the Gong-Beater walks, from each corner straight to
//            the next and from the last to the first; it walks one of them, either way about
//   specials [id, ...]                            which of the journey's own three may come in this chapter
//            ('mole', 'gong', 'snuffer'); [] none of them, left out: all three
//   dig     {from?, never?}                       where a Mole may dig: `from` the zone from which the first
//            may come (left out: from where the way begins), `never` the zones it never digs under: a
//            bridge is stone (left out: the zones whose mood is 'safe', for a shelter has a floor)
//   director {...}                                the chapter's own numbers for the director, under the names
//            of CONFIG.campaign.director and only those that differ: they are laid over that table
//            for a run of this chapter (directorOf() in src/campaign/pacing.js), which itself is
//            never written to. A name the table does not have is an error of the level
//   reach   metres of path to which the survivors' fields are built in this chapter; whoever hunts from
//            farther walks straight at them. Left out: CONFIG.campaign.fields.reach
//   mind    [x, z]                                the place at a machine where somebody stays and works
//   film    {...}                                 a chapter that plays before a sheet: as whoever reads it
//            (src/campaign/film.js) says; it is carried through as it is written
//   endView {done?, [view]?}                      where the screen of a finished run looks from, by the
//            result's `view`, or `done` for a result that names none: {eye [x, y, z], look [x, y, z],
//            tall? [x, y, z], sway, period, fov}. The view sways `sway` metres to either side once in
//            `period` seconds, with a field of view of `fov` degrees; tall: what a page taller than
//            wide looks at instead. Left out: the view goes round the player, as after a try that failed
//   variants [{id, solids, props}]                added to the level; each must pass the lint too
//   forms   [[{id, solids?, dress?, spots?, route?}, ...], ...]   the stretches of the way that come in several forms,
//            and the forms of each: a run has one of each, and which is told by their ids, 'b-c' (formsOf, withForm).
//            The first form of a stretch is the level as it is written. What the level's solids and dress carry
//            with `stretch: 0` (1, ...) is of that first form and gives way to the solids and the dress of another.
//            spots {dormant: {[index]: [x, z]}, ...}, route {[id]: [x, z]}: what lies in another place in that form.
//            No form has a spot more or fewer: what a run has drawn for them, and what was stored of it, holds in each
//   paceTo  a route point's id: how far along a run is, for the director, is measured against the
//            way to that point (against the whole way when absent)
//   passage {south, north, z}  a room between two shutters that are never up together: what lies on one
//            side of it is not seen from the other, and is not drawn. south, north: its doors' ids;
//            z: where the room's outer south wall begins; the sectors are cut there once more
//   grown   {item?, weapon?, dormant?}            the lists of spots that were longer than this when
//            checkpoints of this chapter were already stored: how long each was before
//   lint    {sightMax?, sight?, narrow?}          what the lint lets this chapter keep:
//            sightMax  the longest line of sight, in metres (80 when absent)
//            sight     [{between: [zone, zone], max, why}]  lines from one zone to the other may be
//                      as long as max
//            narrow    [{r, min, why}]  a place inside r may be as narrow as min metres
//
// The layout rule under all of it (src/world.js says it for the arena): every solid is an
// axis-aligned box, and the gap between two solids is 0 or at least 3 m. The path grid has one
// agent radius for bodies of every width, and that rule is what makes it safe.
import { CONFIG } from '../config.js';
import { createNav } from '../nav.js';

const SOLID_KINDS = ['out', 'wall', 'building', 'stall', 'rail', 'water'];
const DOOR_KINDS = ['shutter', 'gate'];
const MOODS = ['safe', 'open', 'tight', 'hold'];
const POSTS = ['left', 'right'];    // the companions' slots an event may give a place of its own
/**
 * What an event of a level may be: the gate of a checkpoint (src/campaign/events.js), the bus a
 * chapter ends with (src/campaign/bus.js), a generator that lights a stretch of the way, a show
 * before a sheet. Each is the business of the part that looks for its kind; a chapter without one
 * leaves that part asleep.
 */
export const EVENT_KINDS = ['gate', 'bus', 'gen', 'show'];
const START_POINT = 'start';        // the checkpoint every chapter has: its beginning (src/campaign/checkpoint.js)
const ITEM_TIERS = ['sure', 'need', 'luck'];
const SPECIALS = ['mole', 'gong', 'snuffer'];
const ARMS = { n: [0, -1], e: [1, 0], s: [0, 1], w: [-1, 0] };

/**
 * The colliders the prop builders of src/world.js register, in each builder's own frame: local
 * +X is the prop's nose, and [x0, x1, z0, z1] is what the builder hands to its `collide`. They
 * are repeated here because the lint must know them without three.js. A builder whose collider
 * changes must change here too; the level world's test compares the two.
 */
const PROP_COLLIDERS = {
  carWreck: [
    { box: [-2.2, 2.2, -0.9, 0.9], maxY: 0.9, tag: 'car' },
    { box: [-1.4, 0.9, -0.8, 0.8], minY: 0.9, maxY: 1.42, solid: false, tag: 'car' },     // the glasshouse stops bullets only
  ],
  pickupWreck: [
    { box: [-2.6, 2.6, -0.95, 0.95], maxY: 1.0, tag: 'car' },
    { box: [-0.45, 1.35, -0.88, 0.88], minY: 1.0, maxY: 1.64, solid: false, tag: 'car' },
  ],
  busWreck: [{ box: [-5.75, 5.75, -1.275, 1.275], maxY: 3.05, tag: 'bus' }],
  routeBus: [{ box: [-5.75, 5.75, -1.275, 1.275], maxY: 3.05, tag: 'bus' }],                // the Route 13 bus of the bus yard (src/campaign/routebus.js)
  tankerTruck: [{ box: [-5.5, 5.5, -1.3, 1.3], maxY: 3.05, tag: 'tanker' }],
  // The container builder registers nothing (stacks share a collider); its caller does, and for
  // a level that caller is this table. 2.44 m wide and 2.59 m high, as the arena's containers are.
  container6: [{ box: [-3.03, 3.03, -1.22, 1.22], maxY: 2.59, tag: 'container' }],
  container12: [{ box: [-6.095, 6.095, -1.22, 1.22], maxY: 2.59, tag: 'container' }],
};
const BARRIER = { each: 3, halfWidth: 0.31, maxY: 0.86, count: 2, tag: 'barrier' };
const LAMP = { half: 0.16, maxY: 7.25, tag: 'lamp' };
const CAR_ON_BLOCKS_LIFT = 0.12;

// ---- the lint's own numbers ------------------------------------------------------------------
// They define the rules of the lint; they are not tuning of the game. The one number the lint
// shares with the game, the spawn band, is read from CONFIG.campaign.director.spawn.

const WALK_STEP = 0.5;              // metres between two samples of the walk from the start to the end
const WALK_STEPS_MAX = 4000;        // 2 km: a walk that long has lost its way
const WALK_ARRIVE = 0.6;            // the walk has arrived this close to the end
const PLACE_EVERY = 5;              // a squad is stood on the walk every 5 m of it
const SQUAD_SIZE = 4;
const SQUAD_GAP = 3;                // metres of walk between one survivor and the next
const SIDE_MARGIN = 6;              // a cell is "ahead" when it is this much nearer the end than the leader
const HIDDEN_MIN = 8;               // hidden cells a director needs on a side to place a pulse
const ENDS_CLEAR = 40;              // places nearer than this to either shelter are not judged
const DOOR_MIN = 3;                 // the narrowest door a squad or a horde may have to pass
const GAP_MIN = 3;                  // the layout rule: the gap between two solids is 0 or at least this
const SHELTER_DOOR_MIN = 4;         // a shelter's shutter: four survivors go through it under fire
// The eye is at 1.66 m (CONFIG.player.eyeHeight); a solid has to rise above it to end a sight line.
const SIGHT_HEIGHT = 1.7;
const SIGHT_STEP = 2;               // sight lines are tried between cells this far apart
const SIGHT_MAX_DEFAULT = 80;
// A route point stands in the middle of a door or a lane, and the shortest way hugs a jamb or a
// corner: going by the point costs a few metres more (2.8 m at most in chapter 1). A way round
// a route point that saves more than this is a short cut.
const SHORT_CUT_SLACK = 6;
const FUSE_STAND = 0.9;             // metres before its wall at which somebody stands to work a fuse box
const FUSE_WALL = 0.15;             // the wall a fuse box hangs on is no farther behind it than this ...
const FUSE_WALL_HIGH = 2;           // ... and at least this high
const LAMP_STAND = 0.95;            // metres before a lamp's post, under its arm, at which somebody stands to work it
const ROUND_LENGTH = [40, 120];     // metres once round
const ROUND_BEAT = 1;               // metres the walker of a round goes between two looks of the lint
const PASS_SPEED = 5.2;             // m/s a squad walks (CONFIG.player.walkSpeed) while it slips past
const PASS_MARGIN = 2;              // metres more than it sees that a squad keeps from the walker of a round
const FORM_WAY = 6;                 // metres by which the way may be longer or shorter in one form of the level than in another
const ERRORS_NAMED = 6;             // places named in one message before "and N more"

// ---- small helpers ---------------------------------------------------------------------------

const fmt = (n) => (Math.round(n * 10) / 10).toFixed(1);
const at = (x, z) => `(${+x.toFixed(2)}, ${+z.toFixed(2)})`;

function fail(data, message) {
  throw new Error(`level ${data && data.id ? data.id : '?'}: ${message}`);
}

function checkRect(data, r, what) {
  if (!Array.isArray(r) || r.length !== 4 || !r.every(Number.isFinite)) fail(data, `${what} needs a rectangle [x0, z0, x1, z1]`);
  if (!(r[0] < r[2]) || !(r[1] < r[3])) fail(data, `${what} has a rectangle that is not x0 < x1, z0 < z1: [${r.join(', ')}]`);
}

function checkPoint(data, p, what) {
  if (!Array.isArray(p) || p.length !== 2 || !p.every(Number.isFinite)) fail(data, `${what} needs a point [x, z]`);
}

/** A place in the air, as a view stands in one. */
function checkPlace(data, p, what) {
  if (!Array.isArray(p) || p.length !== 3 || !p.every(Number.isFinite)) fail(data, `${what} needs a place [x, y, z]`);
}

/**
 * A chapter's own numbers for the director against the table they are laid over: every name is one
 * the table has, a number stands where it has a number, a pair [a, b] where it has a pair.
 */
function checkDirector(data, own, table, path) {
  if (!own || typeof own !== 'object' || Array.isArray(own)) fail(data, `${path} must be {name: value, ...}`);
  for (const key of Object.keys(own)) {
    const what = `${path}.${key}`;
    if (!Object.hasOwn(table, key)) fail(data, `${what} is not a number of the director; there ${Object.keys(table).length === 1 ? 'is' : 'are'} ${Object.keys(table).join(', ')}`);
    const base = table[key];
    const value = own[key];
    if (Array.isArray(base)) {
      if (!Array.isArray(value) || value.length !== base.length || !value.every((v, i) => typeof v === typeof base[i] && (typeof v !== 'number' || Number.isFinite(v)))) fail(data, `${what} must be a list of ${base.length} as in the shared table`);
    } else if (base !== null && typeof base === 'object') checkDirector(data, value, base, what);
    else if (typeof value !== typeof base || (typeof value === 'number' && !Number.isFinite(value))) fail(data, `${what} must be a ${typeof base}`);
  }
}

/** One collider in the form every system of the game reads (the kit's `collide`, src/world.js). */
function collider(minX, maxX, minZ, maxZ, maxY, flags = {}) {
  return {
    minX, maxX, minY: flags.minY || 0, maxY, minZ, maxZ,
    solid: flags.solid !== false, bullets: flags.bullets !== false, active: flags.active !== false, tag: flags.tag || 'prop',
  };
}

/**
 * The frame of src/world.js's `at(cx, cz, ry)` for an angle that is a whole number of quarter
 * turns: `c` and `s` are its cosine and sine, exact, so a turned box keeps exact edges.
 */
function turned(x, z, c, s, box) {
  const xa = x + box[0] * c + box[2] * s;
  const xb = x + box[1] * c + box[3] * s;
  const za = z - box[0] * s + box[2] * c;
  const zb = z - box[1] * s + box[3] * c;
  return [Math.min(xa, xb), Math.max(xa, xb), Math.min(za, zb), Math.max(za, zb)];
}

/** The level with one of its variants laid over it: the variant's solids and props are added. */
function withVariant(data, variantId) {
  const variant = (data.variants || []).find((v) => v.id === variantId);
  if (!variant) fail(data, `no variant "${variantId}"`);
  return {
    ...data,
    solids: [...data.solids, ...(variant.solids || [])],
    props: [...(data.props || []), ...(variant.props || [])],
  };
}

/** Every form a run of this level can have, the level as it is written first: ['a-a', 'a-b', ...]; [] where its way has one. */
export function formsOf(data) {
  return (data.forms || []).reduce((all, of) => all.flatMap((ids) => of.map((form) => [...ids, form.id])), data.forms ? [[]] : []).map((ids) => ids.join('-'));
}

/** The level in one of its forms (formsOf), which the answer carries as `form`. Nothing of `data` is changed. */
export function withForm(data, form) {
  const ids = String(form).split('-');
  if (!formsOf(data).includes(ids.join('-'))) fail(data, `no form "${form}"`);
  let out = { ...data, form };
  data.forms.forEach((of, k) => {
    const mine = of.find((one) => one.id === ids[k]);
    if (mine === of[0]) return;
    const own = (list, more) => [...(list || []).filter((one) => one.stretch !== k), ...(more || [])];
    const moved = (list, places, what, lay) => {
      for (const key of Object.keys(places)) if (!list.some((one, i) => (one.id || String(i)) === key)) fail(data, `form "${mine.id}" moves ${what} "${key}", which does not exist`);
      return list.map((one, i) => { const to = places[one.id || i]; return to ? lay(one, to) : one; });
    };
    const spots = { ...out.spots };
    for (const kind of Object.keys(mine.spots || {})) {
      spots[kind] = moved(spots[kind] || [], mine.spots[kind], `the ${kind} spot`, (one, to) => (Array.isArray(one) ? to : { ...one, at: to }));
    }
    const route = moved(out.route, mine.route || {}, 'the route point', (one, [x, z]) => ({ ...one, x, z }));
    out = { ...out, solids: own(out.solids, mine.solids), dress: own(out.dress, mine.dress), spots, route };
  });
  return out;
}

// ---- compileLevel ----------------------------------------------------------------------------

/**
 * Turns a chapter's data into what the level world, the path grid, the director and the bot
 * need. Every call returns a new object with its own collider records, so two compiled copies
 * of a chapter never share a door.
 *
 * What comes back (all positions as {x, z}; `zone` is a zone id or null; `metres` is the
 * progress along the way: how much nearer the end a place is than the first route point, so 0
 * there, a little under 0 behind it in the start shelter, and null where no path leads to the end):
 *
 *   id, bounds, sectorLength, drawDistance, start {x, z, yaw, zone, metres}
 *   lint       {sightMax, sight [{between, max, why}], narrow [{r, min, why}]}: the chapter's
 *              waivers, checked (a rectangle, a zone that exists, a measure) and with their defaults
 *   grid       {cellSize, agentRadius}: what createNav takes with `bounds` and `colliders`
 *   colliders  every collider, in the game's form: solids, door leaves, props, lamps
 *   solids     [{r, h, kind, look, sector, collider}]
 *   doors      {[id]: {id, kind, r, h, steps, step, width, axis, zone, colliders, boxes, chain}};
 *              chain is null, or {x, z, stand {x, z}, zone}: the hand chain and where one stands to pull it
 *              boxes[k] are the rectangles that are shut at step k; step 0 is shut, `steps` is open
 *   setDoor(id, step)   moves a door's colliders to that step and returns the door;
 *                       the path grid does not notice: build it again (createNav) afterwards
 *   zones      [{id, index, r, minX, maxX, minZ, maxZ, area, zh, en, mood, rush}]
 *   zoneAt(x, z)        the smallest zone that holds the point, or null
 *   route      [{id, index, x, z, zh, en, optional, zone, metres}],  length: metres of the whole way
 *   legs       [{from, to, metres}] between the route points that are not optional
 *   paceLength metres of the way to the point `paceTo` names, or the length of the whole way
 *   passage    {south, north, sector}: the ids of its two doors and the sector of their room, or null
 *   grown      as given, {} when the level gives none
 *   spots      {dormant, item, weapon, drum, hold, entry}: [{x, z, zone, metres, ...own fields}];
 *              an item spot and a weapon spot carry `gear` (true: a thing of the first room)
 *   lamps      [{x, z, zone, arm, dirX, dirZ, dead, sector, collider, stand: {x, z}}]  stand: under its
 *              arm, where somebody stands to work it
 *   props      [{...own fields, angle, sector, colliders}]: `angle` is what the builder takes, in radians
 *   dress: as given, with {x, z} positions
 *   fuses [{id, x, z, face, zone, stand: {x, z}}]  stand: where somebody stands to work it
 *   snuff [{zone, lamps: [index into lamps], fuse: index into fuses or -1}]
 *   rounds [{id, zone, path: [{x, z}], length, metres: [from, to] | null}]  length: metres once
 *      round; metres: how far along the way it begins and ends
 *   checkpoints [{id, x, z, yaw (a number or null), door, shut, zh, en, zone, metres, spawn [{x, z}]}]
 *   events     [{...own fields, x, z, zone, metres, posts: {slot: {x, z}}}]
 *   specials   the ids of the three that may come, or null: all of them
 *   dig        {from: zone id or null, never: [zone id]}
 *   director   as given and checked, or null: the shared table alone
 *   reach      metres, or null: the shared number
 *   mind       {x, z, zone, metres} or null;  film: as given, or null;  endView: as given, or null
 *   form       which of its forms this is; no such field where the data says none
 *   sectors    [{index, minZ, maxZ}], counted from the start;  sectorAt(z): the index
 *
 * @param {object} data  a chapter (the format is at the top of this file)
 * @param {{variant?: string, form?: string, doors?: 'shut' | 'open'}} [options]  doors: how they stand at first
 * @throws {Error} when the data is not a level: a missing field, an unknown name, a bad rectangle
 */
export function compileLevel(data, options = {}) {
  if (!data || typeof data !== 'object') fail(data, 'no data');
  const base = options.form ? withForm(data, options.form) : data;
  const src = options.variant ? withVariant(base, options.variant) : base;
  const B = src.bounds;
  if (!B || ![B.minX, B.maxX, B.minZ, B.maxZ].every(Number.isFinite) || !(B.minX < B.maxX) || !(B.minZ < B.maxZ)) fail(src, 'bounds are missing or empty');
  if (!(src.sectorLength > 0)) fail(src, 'sectorLength must be a positive number of metres');
  if (!src.start || !Number.isFinite(src.start.x) || !Number.isFinite(src.start.z)) fail(src, 'start {x, z, yaw} is missing');
  if (!Array.isArray(src.route) || src.route.filter((p) => !p.optional).length < 2) fail(src, 'the route needs at least two points that are not optional');
  if (!Array.isArray(src.zones) || !Array.isArray(src.solids)) fail(src, 'zones and solids must be lists');

  const colliders = [];

  // ---- sectors: strips across the level, counted from the start (the south end) ----
  // A level with a passage has one cut more, before its room (`passage`, below).
  const cuts = [];
  for (let z = B.maxZ - src.sectorLength; z > B.minZ + 1e-9; z -= src.sectorLength) cuts.push(z);
  if (src.passage) {
    if (!(src.passage.z < B.maxZ && src.passage.z > B.minZ)) fail(src, 'passage needs the z where its room begins');
    cuts.push(src.passage.z);
    cuts.sort((a, b) => b - a);
  }
  const sectors = [B.maxZ, ...cuts].map((z, i) => ({ index: i, maxZ: z, minZ: i < cuts.length ? cuts[i] : B.minZ }));
  const sectorAt = (z) => { let i = 0; while (i < cuts.length && z <= cuts[i]) i++; return i; };

  // ---- zones ----
  const zones = src.zones.map((zone, index) => {
    if (!zone.id) fail(src, `zone ${index} has no id`);
    checkRect(src, zone.r, `zone "${zone.id}"`);
    if (!MOODS.includes(zone.mood)) fail(src, `zone "${zone.id}" has the mood "${zone.mood}"; it must be one of ${MOODS.join(', ')}`);
    if (!zone.zh || !zone.en) fail(src, `zone "${zone.id}" needs a name in both languages (zh, en)`);
    const [minX, minZ, maxX, maxZ] = zone.r;
    return { id: zone.id, index, r: zone.r.slice(), minX, maxX, minZ, maxZ, area: (maxX - minX) * (maxZ - minZ), zh: zone.zh, en: zone.en, mood: zone.mood, rush: zone.rush === true };
  });
  const zoneById = new Map();
  for (const zone of zones) {
    if (zoneById.has(zone.id)) fail(src, `two zones are called "${zone.id}"`);
    zoneById.set(zone.id, zone);
  }
  // A place inside a bigger place (the quarantine line across the road and the street) is listed
  // as it is, overlapping; the smaller zone is the more exact answer to "where am I".
  function zoneAt(x, z) {
    let best = null;
    for (let i = 0; i < zones.length; i++) {
      const zone = zones[i];
      if (x < zone.minX || x > zone.maxX || z < zone.minZ || z > zone.maxZ) continue;
      if (!best || zone.area < best.area) best = zone;
    }
    return best;
  }
  const zoneIdAt = (x, z) => { const zone = zoneAt(x, z); return zone ? zone.id : null; };
  const needZone = (id, what) => { if (!zoneById.has(id)) fail(src, `${what} names the zone "${id}", which does not exist`); return id; };

  // ---- solids ----
  const solids = src.solids.map((s, index) => {
    checkRect(src, s && s.r, `solid ${index}`);
    if (!SOLID_KINDS.includes(s.kind)) fail(src, `solid ${index} has the kind "${s.kind}"; it must be one of ${SOLID_KINDS.join(', ')}`);
    if (!(s.h > 0)) fail(src, `solid ${index} needs a height h above 0`);
    // Water stops a body and lets a bullet through. The collider's tag is the kind, and for
    // 'wall' that is the tag the arena's perimeter carries: a zombie does not try to slide round
    // such a collider (src/zombies.js), which is right for a wall that ends at a doorway.
    const record = collider(s.r[0], s.r[2], s.r[1], s.r[3], s.h, { tag: s.kind, bullets: s.kind !== 'water' });
    colliders.push(record);
    return { r: s.r.slice(), h: s.h, kind: s.kind, look: s.look || null, sector: sectorAt((s.r[1] + s.r[3]) / 2), collider: record };
  });

  // ---- doors ----
  const doors = {};
  for (const d of src.doors || []) {
    if (!d.id) fail(src, 'a door has no id');
    if (doors[d.id]) fail(src, `two doors are called "${d.id}"`);
    checkRect(src, d.r, `door "${d.id}"`);
    if (!DOOR_KINDS.includes(d.kind)) fail(src, `door "${d.id}" has the kind "${d.kind}"; it must be one of ${DOOR_KINDS.join(', ')}`);
    if (!(d.h > 0)) fail(src, `door "${d.id}" needs a height h above 0`);
    const [x0, z0, x1, z1] = d.r;
    const axis = x1 - x0 >= z1 - z0 ? 'x' : 'z';          // a door lies along its wall: its long side is its width
    const width = axis === 'x' ? x1 - x0 : z1 - z0;
    // A shutter is one sheet, down or up. A gate has two leaves that draw back from the middle.
    const steps = d.kind === 'gate' ? Math.max(1, Math.round(d.steps || 1)) : 1;
    const boxes = [];
    for (let k = 0; k <= steps; k++) {
      if (k === steps) { boxes.push([]); continue; }
      if (d.kind === 'shutter') { boxes.push([[x0, z0, x1, z1]]); continue; }
      const half = (k / steps) * (width / 2);
      const mid = axis === 'x' ? (x0 + x1) / 2 : (z0 + z1) / 2;
      boxes.push(axis === 'x'
        ? [[x0, z0, mid - half, z1], [mid + half, z0, x1, z1]]
        : [[x0, z0, x1, mid - half], [x0, mid + half, x1, z1]]);
    }
    // A shutter is a sheet of steel. A gate is posts and bars: it stops a body, and neither a
    // bullet nor the eye (the sight tests of spawns.js and sight.js pass what a bullet passes).
    const leaves = boxes[0].map((r) => collider(r[0], r[2], r[1], r[3], d.h, { tag: `door:${d.id}`, bullets: d.kind !== 'gate' }));
    colliders.push(...leaves);
    // What works the door, when it is worked by hand: the place of the chain, and where a person
    // stands to pull it. (A gate is worked from its event's control box.)
    let chain = null;
    if (d.chain) {
      const pair = (v) => Array.isArray(v) && v.length === 2 && Number.isFinite(v[0]) && Number.isFinite(v[1]);
      if (!pair(d.chain.at) || !pair(d.chain.stand)) fail(src, `door "${d.id}": chain needs at: [x, z] and stand: [x, z]`);
      chain = {
        x: d.chain.at[0], z: d.chain.at[1], stand: { x: d.chain.stand[0], z: d.chain.stand[1] },
        zone: zoneIdAt(d.chain.stand[0], d.chain.stand[1]),
      };
    }
    doors[d.id] = {
      id: d.id, kind: d.kind, r: d.r.slice(), h: d.h, steps, step: 0, width, axis,
      zone: zoneIdAt((x0 + x1) / 2, (z0 + z1) / 2), colliders: leaves, boxes, chain,
    };
  }
  function setDoor(id, step) {
    const door = doors[id];
    if (!door) throw new Error(`level ${src.id}: no door "${id}"`);
    const k = Math.min(door.steps, Math.max(0, Math.round(step)));
    const shut = door.boxes[k];
    door.step = k;
    for (let i = 0; i < door.colliders.length; i++) {
      const leaf = door.colliders[i];
      const r = shut[i];
      leaf.active = !!r;
      if (r) { leaf.minX = r[0]; leaf.minZ = r[1]; leaf.maxX = r[2]; leaf.maxZ = r[3]; }
    }
    return door;
  }

  // ---- props ----
  const props = (src.props || []).map((p, index) => {
    if (!Number.isFinite(p.x) || !Number.isFinite(p.z)) fail(src, `prop ${index} (${p.use}) needs x and z`);
    let c = 1;
    let s = 0;
    let parts;
    if (p.use === 'barrierLine') {
      if (p.axis !== 'x' && p.axis !== 'z') fail(src, `prop ${index} (barrierLine) needs axis 'x' or 'z'`);
      if (p.axis === 'z') { c = 0; s = 1; }
      const half = ((p.count || BARRIER.count) * BARRIER.each) / 2;
      parts = [{ box: [-half, half, -BARRIER.halfWidth, BARRIER.halfWidth], maxY: BARRIER.maxY, tag: BARRIER.tag }];
    } else {
      parts = PROP_COLLIDERS[p.use];
      if (!parts) fail(src, `prop ${index} uses "${p.use}", which is not a prop a level can place`);
      // ry is the compass heading of the nose: 0 north, 90 east. The builders take the angle of
      // their own frame, in which the nose points east at 0 and north at a quarter turn.
      const heading = (((p.ry || 0) % 360) + 360) % 360;
      if (heading % 90 !== 0) fail(src, `prop ${index} (${p.use}) is turned by ${p.ry} degrees; a collider is a box, so only quarter turns are possible`);
      [c, s] = [[0, 1], [1, 0], [0, -1], [-1, 0]][heading / 90];
    }
    const lift = p.use === 'carWreck' && p.kind === 'blocks' ? CAR_ON_BLOCKS_LIFT : 0;
    const own = parts.map((part) => {
      const [minX, maxX, minZ, maxZ] = turned(p.x, p.z, c, s, part.box);
      return collider(minX, maxX, minZ, maxZ, part.maxY + lift, { minY: part.minY ? part.minY + lift : 0, solid: part.solid, tag: part.tag });
    });
    colliders.push(...own);
    return { ...p, angle: Math.atan2(s, c), sector: sectorAt(p.z), colliders: own };
  });

  // ---- lamps ----
  const lamps = (src.lamps || []).map((lamp, index) => {
    if (!Number.isFinite(lamp.x) || !Number.isFinite(lamp.z)) fail(src, `lamp ${index} needs x and z`);
    const arm = lamp.arm || 'e';
    if (!ARMS[arm]) fail(src, `lamp ${index} has the arm "${lamp.arm}"; it must be one of n, e, s, w`);
    const record = collider(lamp.x - LAMP.half, lamp.x + LAMP.half, lamp.z - LAMP.half, lamp.z + LAMP.half, LAMP.maxY, { tag: LAMP.tag });
    colliders.push(record);
    return {
      x: lamp.x, z: lamp.z, zone: needZone(lamp.zone, `lamp ${index}`), arm, dirX: ARMS[arm][0], dirZ: ARMS[arm][1],
      dead: lamp.dead === true, sector: sectorAt(lamp.z), collider: record,
      stand: { x: lamp.x + ARMS[arm][0] * LAMP_STAND, z: lamp.z + ARMS[arm][1] * LAMP_STAND },
    };
  });

  // ---- progress along the way ----
  // Measured on the game's own path grid with every door open, toward the last route point:
  // a place's metres are how much of the way lies behind it.
  const grid = { cellSize: CONFIG.arena.navCell, agentRadius: CONFIG.arena.navAgentRadius };
  for (const id of Object.keys(doors)) setDoor(id, doors[id].steps);
  const nav = createNav({ bounds: B, colliders, cellSize: grid.cellSize, agentRadius: grid.agentRadius });
  const required = src.route.filter((p) => !p.optional);
  const first = required[0];
  const last = required[required.length - 1];
  for (const p of src.route) if (!p.id || !Number.isFinite(p.x) || !Number.isFinite(p.z)) fail(src, 'every route point needs id, x and z');
  nav.updateTarget(last.x, last.z);
  const whole = nav.distanceTo(first.x, first.z);
  const metresAt = (x, z) => {
    const d = nav.distanceTo(x, z);
    return Number.isFinite(d) && Number.isFinite(whole) ? whole - d : null;
  };
  const placed = (x, z, more) => ({ x, z, zone: zoneIdAt(x, z), metres: metresAt(x, z), ...more });

  const route = src.route.map((p, index) => ({ id: p.id, index, ...placed(p.x, p.z), zh: p.zh || null, en: p.en || null, optional: p.optional === true }));
  const legs = [];
  for (let i = 1, steps = route.filter((p) => !p.optional); i < steps.length; i++) {
    const a = steps[i - 1];
    const b = steps[i];
    legs.push({ from: a.id, to: b.id, metres: a.metres === null || b.metres === null ? null : b.metres - a.metres });
  }

  const paced = src.paceTo ? route.find((p) => p.id === src.paceTo) : null;
  if (src.paceTo && !paced) fail(src, `paceTo names the route point "${src.paceTo}", which does not exist`);
  const paceLength = paced && paced.metres > 0 ? paced.metres : Number.isFinite(whole) ? whole : null;

  // ---- spots ----
  const S = src.spots || {};
  const points = (list, what) => (list || []).map((p, i) => { checkPoint(src, p, `${what} spot ${i}`); return placed(p[0], p[1]); });
  const spots = {
    dormant: points(S.dormant, 'dormant'),
    drum: points(S.drum, 'drum'),
    hold: points(S.hold, 'hold'),
    item: (S.item || []).map((it, i) => {
      checkPoint(src, it.at, `item spot ${i}`);
      if (!ITEM_TIERS.includes(it.tier)) fail(src, `item spot ${i} has the tier "${it.tier}"; it must be one of ${ITEM_TIERS.join(', ')}`);
      // A thing of the first room is one that always lies there: a spot the director fills or a
      // draw decides could leave the room's list empty in one run and not in the next.
      if (it.gear === true && (it.tier !== 'sure' || !it.kind)) fail(src, `item spot ${i} is marked gear: a thing of the first room is 'sure' and names its kind`);
      return placed(it.at[0], it.at[1], { tier: it.tier, kind: it.kind || null, gear: it.gear === true });
    }),
    weapon: (S.weapon || []).map((w, i) => {
      checkPoint(src, w.at, `weapon spot ${i}`);
      if (!Array.isArray(w.pick) || w.pick.length === 0) fail(src, `weapon spot ${i} needs a list of guns to pick from`);
      for (const id of w.pick) if (!CONFIG.weapons[id]) fail(src, `weapon spot ${i} offers "${id}", which is not a gun of the game`);
      if (w.alone !== undefined && !w.pick.includes(w.alone)) fail(src, `weapon spot ${i} lays "${w.alone}" for somebody alone, which is not one of the guns it picks from`);
      return placed(w.at[0], w.at[1], { pick: w.pick.slice(), alone: w.alone || null, gear: w.gear === true });
    }),
    entry: (S.entry || []).map((e, i) => {
      checkPoint(src, e.at, `entry spot ${i}`);
      return { ...placed(e.at[0], e.at[1]), zone: needZone(e.zone, `entry spot ${i}`) };
    }),
  };

  const checkpoints = (src.checkpoints || []).map((cp, i) => {
    if (!cp.id) fail(src, `checkpoint ${i} has no id`);
    checkPoint(src, cp.at, `checkpoint "${cp.id}"`);
    for (const id of [cp.door, cp.shut]) if (id && !doors[id]) fail(src, `checkpoint "${cp.id}" names the door "${id}", which does not exist`);
    // The room is the one that shutter's chain hangs in: whoever pulls it is at the checkpoint.
    if (cp.shut && !(doors[cp.shut].chain && doors[cp.shut].chain.zone === zoneIdAt(cp.at[0], cp.at[1]))) fail(src, `checkpoint "${cp.id}" counts when "${cp.shut}" is down, but that shutter has no chain in its room`);
    if (!Array.isArray(cp.spawn) || cp.spawn.length !== SQUAD_SIZE) fail(src, `checkpoint "${cp.id}" needs ${SQUAD_SIZE} spawn points`);
    cp.spawn.forEach((p, k) => checkPoint(src, p, `checkpoint "${cp.id}" spawn ${k}`));
    if (cp.yaw !== undefined && !Number.isFinite(cp.yaw)) fail(src, `checkpoint "${cp.id}" has a yaw that is no number`);
    return { id: cp.id, ...placed(cp.at[0], cp.at[1]), yaw: Number.isFinite(cp.yaw) ? cp.yaw : null, door: cp.door || null, shut: cp.shut || null, zh: cp.zh || null, en: cp.en || null, spawn: cp.spawn.map((p) => ({ x: p[0], z: p[1] })) };
  });

  const events = (src.events || []).map((e, i) => {
    if (!e.id) fail(src, `event ${i} has no id`);
    checkPoint(src, e.at, `event "${e.id}"`);
    if (e.door && !doors[e.door]) fail(src, `event "${e.id}" names the door "${e.door}", which does not exist`);
    if (!EVENT_KINDS.includes(e.kind)) fail(src, `event "${e.id}" has the kind "${e.kind}"; it must be one of ${EVENT_KINDS.join(', ')}`);
    if (e.kind === 'bus') {
      if (!e.seat || !['x', 'y', 'z', 'yaw'].every((k) => Number.isFinite(e.seat[k]))) fail(src, `event "${e.id}" needs seat: {x, y, z, yaw}, the place of whoever sits in the bus`);
      checkPlace(src, e.eye, `event "${e.id}" eye`);
    }
    const posts = {};
    for (const slot of Object.keys(e.posts || {})) {
      if (!POSTS.includes(slot)) fail(src, `event "${e.id}" has a post "${slot}"; it must be one of ${POSTS.join(', ')}`);
      checkPoint(src, e.posts[slot], `event "${e.id}" post "${slot}"`);
      posts[slot] = { x: e.posts[slot][0], z: e.posts[slot][1] };
    }
    return { ...e, posts, ...placed(e.at[0], e.at[1]) };
  });

  const fuses = (src.fuses || []).map((f, i) => {
    if (!f.id) fail(src, `fuse box ${i} has no id`);
    checkPoint(src, f.at, `fuse box "${f.id}"`);
    const out = ARMS[f.face];
    if (!out) fail(src, `fuse box "${f.id}" has a face that is none of ${Object.keys(ARMS).join(', ')}`);
    return {
      id: f.id, x: f.at[0], z: f.at[1], face: f.face, zone: needZone(f.zone, `fuse box "${f.id}"`),
      stand: { x: f.at[0] + out[0] * FUSE_STAND, z: f.at[1] + out[1] * FUSE_STAND },
    };
  });

  const snuff = (src.snuff || []).map((id, i) => {
    const zone = needZone(id, `snuff ${i}`);
    return { zone, lamps: lamps.map((l, k) => (l.zone === zone ? k : -1)).filter((k) => k >= 0), fuse: fuses.findIndex((f) => f.zone === zone) };
  });

  const rounds = (src.rounds || []).map((r, i) => {
    if (!r.id) fail(src, `round ${i} has no id`);
    if (!Array.isArray(r.path) || r.path.length < 3) fail(src, `round "${r.id}" needs a path of three corners or more`);
    r.path.forEach((p, k) => checkPoint(src, p, `round "${r.id}" corner ${k}`));
    const path = r.path.map((p) => ({ x: p[0], z: p[1] }));
    const length = path.reduce((sum, p, k) => sum + Math.hypot(path[(k + 1) % path.length].x - p.x, path[(k + 1) % path.length].z - p.z), 0);
    const along = path.map((p) => metresAt(p.x, p.z)).filter((m) => m !== null);
    return { id: r.id, zone: needZone(r.zone, `round "${r.id}"`), path, length, metres: along.length ? [Math.min(...along), Math.max(...along)] : null };
  });

  // ---- the first room's things (spots marked gear) ----
  // They belong to the shelter the chapter starts in, and to nothing else: the rule that keeps
  // its shutter down asks about one gun, and it is that room's shutter it keeps down.
  const startZone = zoneIdAt(src.start.x, src.start.z);
  const gearSpots = [...spots.item.map((p, i) => [p, `item spot ${i}`]), ...spots.weapon.map((p, i) => [p, `weapon spot ${i}`])].filter(([p]) => p.gear);
  for (const [p, what] of gearSpots) {
    if (p.zone === null || p.zone !== startZone) fail(src, `${what} is marked gear and lies in ${p.zone ? `the zone "${p.zone}"` : 'no zone'}; the first room is the zone the chapter starts in${startZone ? ` ("${startZone}")` : ''}`);
  }
  if (spots.weapon.filter((p) => p.gear).length > 1) fail(src, 'more than one weapon spot is marked gear; the first room has one found gun');

  for (const id of Object.keys(doors)) setDoor(id, options.doors === 'open' ? doors[id].steps : 0);

  // ---- a room between two shutters: the world draws the two sides of it apart ----
  let passage = null;
  if (src.passage) {
    const [south, north] = [src.passage.south, src.passage.north].map((id) => { if (!doors[id]) fail(src, `passage names the door "${id}", which does not exist`); return doors[id]; });
    const sector = sectorAt((north.r[1] + north.r[3]) / 2);
    if (!(north.r[3] < south.r[1] && south.r[3] <= src.passage.z)) fail(src, 'the doors of the passage do not lie north of its z, the south one first');
    if (sectorAt((south.r[1] + south.r[3]) / 2) !== sector) fail(src, 'the two doors of the passage lie in different sectors');
    passage = { south: south.id, north: north.id, sector };
  }

  // ---- the chapter's own rules: who may come, where, and by which numbers ----
  if (src.specials !== undefined) {
    if (!Array.isArray(src.specials)) fail(src, 'specials must be a list');
    for (const id of src.specials) if (!SPECIALS.includes(id)) fail(src, `specials names "${id}"; there are ${SPECIALS.join(', ')}`);
  }
  const digs = src.dig || {};
  const dig = {
    from: digs.from ? needZone(digs.from, 'dig.from') : null,
    never: digs.never ? digs.never.map((id) => needZone(id, 'dig.never')) : zones.filter((zone) => zone.mood === 'safe').map((zone) => zone.id),
  };
  if (src.director !== undefined) checkDirector(src, src.director, CONFIG.campaign.director, 'director');
  if (src.reach !== undefined && !(Number.isFinite(src.reach) && src.reach > 0)) fail(src, 'reach must be a number of metres');
  if (src.mind !== undefined) checkPoint(src, src.mind, 'mind');
  for (const view of Object.keys(src.endView || {})) {
    const v = src.endView[view];
    checkPlace(src, v && v.eye, `endView.${view}.eye`);
    checkPlace(src, v.look, `endView.${view}.look`);
    if (v.tall !== undefined) checkPlace(src, v.tall, `endView.${view}.tall`);
    for (const key of ['sway', 'period', 'fov']) if (!Number.isFinite(v[key])) fail(src, `endView.${view} needs ${key}`);
  }

  // ---- what the lint lets this chapter keep ----
  const given = src.lint || {};
  const sightMax = given.sightMax === undefined ? SIGHT_MAX_DEFAULT : given.sightMax;
  if (!(sightMax > 0)) fail(src, 'lint.sightMax must be a positive number of metres');
  const sightWaivers = (given.sight || []).map((w, i) => {
    const what = `lint.sight ${i}`;
    if (!Array.isArray(w.between) || w.between.length !== 2) fail(src, `${what} needs between: [zone, zone]`);
    if (!(w.max > sightMax)) fail(src, `${what} needs a max over the level's ${sightMax} m`);
    if (!w.why) fail(src, `${what} needs a why`);
    return { between: [needZone(w.between[0], what), needZone(w.between[1], what)], max: w.max, why: w.why };
  });
  const narrow = (given.narrow || []).map((w, i) => {
    const what = `lint.narrow ${i}`;
    checkRect(src, w.r, what);
    if (!(w.min > 0 && w.min < GAP_MIN)) fail(src, `${what} needs a min under ${GAP_MIN} m`);
    if (!w.why) fail(src, `${what} needs a why`);
    return { r: w.r.slice(), min: w.min, why: w.why };
  });

  return {
    id: src.id, bounds: { ...B }, sectorLength: src.sectorLength, drawDistance: src.drawDistance,
    start: { yaw: 0, ...src.start, zone: zoneIdAt(src.start.x, src.start.z), metres: metresAt(src.start.x, src.start.z) },
    lint: { sightMax, sight: sightWaivers, narrow },
    grid, colliders, solids, doors, setDoor,
    zones, zoneAt,
    route, legs, length: Number.isFinite(whole) ? whole : null,
    paceLength, passage, grown: { ...(src.grown || null) },
    spots, lamps, props,
    dress: (src.dress || []).map((d) => ({ ...d })),
    fuses, snuff, rounds,
    checkpoints, events,
    specials: src.specials ? src.specials.slice() : null, dig,
    director: src.director || null,
    reach: src.reach || null,
    mind: src.mind ? placed(src.mind[0], src.mind[1]) : null,
    film: src.film || null,
    endView: src.endView || null,
    ...(src.form ? { form: src.form } : null),
    sectors, sectorAt,
  };
}

/** The game's path grid for a compiled level, as its doors stand now. `more` adds createNav options. */
export function createLevelNav(level, more = {}) {
  return createNav({ bounds: level.bounds, colliders: level.colliders, cellSize: level.grid.cellSize, agentRadius: level.grid.agentRadius, ...more });
}

/**
 * The walk from the start to the end of the way, as the game's own path field leads a body:
 * one point every half metre. `nav` must be the level's grid with its target on the last route
 * point. Returns {points: [[x, z]], arrived}; `arrived` is false when the field leads nowhere.
 */
export function traceWalk(level, nav) {
  const end = level.route.filter((p) => !p.optional).pop();
  const dir = { x: 0, z: 0 };
  const points = [];
  let x = level.start.x;
  let z = level.start.z;
  let arrived = false;
  for (let i = 0; i < WALK_STEPS_MAX; i++) {
    points.push([x, z]);
    if (Math.hypot(x - end.x, z - end.z) < WALK_ARRIVE) { arrived = true; break; }
    if (!nav.sampleDir(x, z, dir) || (dir.x === 0 && dir.z === 0)) break;
    x += dir.x * WALK_STEP;
    z += dir.z * WALK_STEP;
  }
  return { points, arrived };
}

/** Whether a line between two places at an eye's height is free of every solid that rises above it: clear(ax, az, bx, bz). */
function sightTest(level) {
  const tall = level.colliders.filter((c) => c.solid && c.active !== false && c.minY < SIGHT_HEIGHT && c.maxY >= SIGHT_HEIGHT);
  const n = tall.length;
  const box = new Float64Array(n * 4);
  tall.forEach((c, i) => { box[i * 4] = c.minX; box[i * 4 + 1] = c.maxX; box[i * 4 + 2] = c.minZ; box[i * 4 + 3] = c.maxZ; });
  // The segment against every tall box, by slabs. Touching a box's face is not crossing it.
  return function clear(ax, az, bx, bz) {
    const dx = bx - ax;
    const dz = bz - az;
    for (let i = 0; i < n * 4; i += 4) {
      let near = 0;
      let far = 1;
      if (dx !== 0) {
        let t1 = (box[i] - ax) / dx;
        let t2 = (box[i + 1] - ax) / dx;
        if (t1 > t2) { const t = t1; t1 = t2; t2 = t; }
        if (t1 > near) near = t1;
        if (t2 < far) far = t2;
      } else if (ax <= box[i] || ax >= box[i + 1]) continue;
      if (dz !== 0) {
        let t1 = (box[i + 2] - az) / dz;
        let t2 = (box[i + 3] - az) / dz;
        if (t1 > t2) { const t = t1; t1 = t2; t2 = t; }
        if (t1 > near) near = t1;
        if (t2 < far) far = t2;
      } else if (az <= box[i + 2] || az >= box[i + 3]) continue;
      if (near < far) return false;
    }
    return true;
  };
}

/**
 * The longest straight line of sight between two walkable cells, at the height of the eye: only
 * solids that rise above it end a line (a car or a counter does not). Doors count as they stand.
 * `limit` is the longest line allowed; `waivers` (the level's lint.sight: [{between: [zone,
 * zone], max}]) allow a longer one between a cell of one zone and a cell of the other.
 * Returns {metres, from, to, over, worst, waivers}: the longest line of all; `over` counts the
 * sampled pairs that see each other over more than they may; `worst` is the longest of those,
 * {metres, from, to, limit}, or null; `waivers[k]` is the longest line over `limit` that waiver k
 * covered, 0 when it covered none.
 */
export function longestSight(level, nav, limit = Infinity, waivers = []) {
  const B = level.bounds;
  const xs = [];
  const zs = [];
  const zoneOf = [];                  // the zone of each sampled cell by its index; the last index is "no zone"
  const zoneCount = level.zones.length + 1;
  for (let z = B.minZ + 0.5; z < B.maxZ; z += SIGHT_STEP) {
    for (let x = B.minX + 0.5; x < B.maxX; x += SIGHT_STEP) {
      if (!nav.isWalkable(x, z)) continue;
      const zone = level.zoneAt(x, z);
      xs.push(x); zs.push(z); zoneOf.push(zone ? zone.index : zoneCount - 1);
    }
  }
  // What a line may measure, by the zones of its two ends, and the waiver that says so.
  const limit2 = limit * limit;
  const allowed2 = new Float64Array(zoneCount * zoneCount).fill(limit2);
  const waiverOf = new Int32Array(zoneCount * zoneCount).fill(-1);
  const covered2 = new Float64Array(waivers.length);
  waivers.forEach((w, k) => {
    const a = level.zones.findIndex((zone) => zone.id === w.between[0]);
    const b = level.zones.findIndex((zone) => zone.id === w.between[1]);
    if (a < 0 || b < 0) return;
    for (const i of [a * zoneCount + b, b * zoneCount + a]) { allowed2[i] = w.max * w.max; waiverOf[i] = k; }
  });
  const clear = sightTest(level);
  let best2 = 0;
  let a = -1;
  let b = -1;
  let over = 0;
  let worst2 = 0;
  let wa = -1;
  let wb = -1;
  for (let i = 0; i < xs.length; i++) {
    for (let j = i + 1; j < xs.length; j++) {
      const d2 = (xs[i] - xs[j]) * (xs[i] - xs[j]) + (zs[i] - zs[j]) * (zs[i] - zs[j]);
      const pair = zoneOf[i] * zoneCount + zoneOf[j];
      const k = waiverOf[pair];
      // Only a pair that could change an answer is worth its test against every box: the
      // longest line, a line over what it may be, the longest line a waiver is there for.
      if (d2 <= best2 && d2 <= allowed2[pair] && (k < 0 || d2 <= limit2 || d2 <= covered2[k])) continue;
      if (!clear(xs[i], zs[i], xs[j], zs[j])) continue;
      if (k >= 0 && d2 > limit2 && d2 > covered2[k]) covered2[k] = d2;
      if (d2 > allowed2[pair]) {
        over++;
        if (d2 > worst2) { worst2 = d2; wa = i; wb = j; }
      }
      if (d2 > best2) { best2 = d2; a = i; b = j; }
    }
  }
  const worst = wa < 0 ? null : {
    metres: Math.sqrt(worst2), from: [xs[wa], zs[wa]], to: [xs[wb], zs[wb]],
    limit: Math.sqrt(allowed2[zoneOf[wa] * zoneCount + zoneOf[wb]]),
  };
  return {
    metres: Math.sqrt(best2), from: a < 0 ? null : [xs[a], zs[a]], to: b < 0 ? null : [xs[b], zs[b]], over, worst,
    waivers: Array.from(covered2, Math.sqrt),
  };
}

// ---- lintLevel -------------------------------------------------------------------------------

/**
 * Checks a chapter against the nine rules a level must keep, on the game's own path grid with
 * every door open (rule 6 alone shuts them). A rule that fails adds one message to `errors`;
 * each message starts with its rule and names the place.
 *
 *   1. Ground. No pinch cell (a walkable cell that is part of no 2 x 2 walkable block: the
 *      path grid has one cell there where a body needs two). No walkable cell with less than
 *      3 m between the solids on either side of it, measured in metres along x and along z,
 *      except in a place lint.narrow names with its measure. No walkable cell without a path
 *      to the end. Every spot, route point, checkpoint and checkpoint spawn stands on open
 *      ground with a path to the end, in a zone.
 *   2. Doors. No door under 3 m; no shelter shutter under 4 m.
 *   3. Spawn room. A squad of four, 3 m apart, is stood on the walk every 5 m. At every place
 *      more than 40 m from both ends, at least 8 cells ahead and 8 behind lie in the spawn band
 *      (14 to 34 m of path from the nearest survivor) and are hidden from all four.
 *   4. Sight. No line of sight longer than lint.sightMax between two walkable cells, counting
 *      only solids at least 1.7 m high, sampled every 2 m. lint.sight may allow a longer line
 *      between two zones it names, up to a measure of its own; every other line keeps to
 *      lint.sightMax.
 *
 * A waiver (lint.narrow, lint.sight) that the base level no longer needs is an error too: the
 * list says what the chapter is, no more.
 *   5. Short cuts. The way through the route's points is the shortest way: no leg may be
 *      beaten by a way round its far point. And the way through an entry yard (start, yard,
 *      end) is longer than the route: a yard is a dead end.
 *   6. The first room. Where spots are marked gear, the shelter the chapter starts in has a
 *      shutter with a chain inside it, and every such spot can be walked to from the start
 *      with every door shut: the shutter stays down until the room's gun is taken, so a gun
 *      that could not be reached would shut the player in.
 *   7. Lamps. Every zone of `snuff` has lamps enough to be dark (CONFIG.campaign.specials.snuffer
 *      .dark), each with open ground before it, and one fuse box. Every fuse box hangs on a wall at
 *      least 2 m high, is reached from the way, stands clear of whatever else is worked with USE
 *      (a chain, a control box, a thing of the first room), and lights a zone that has lamps.
 *   8. Rounds. Every round is a closed loop of 40 to 120 m that leads from corner to corner over
 *      open ground in its zone, and a squad gets past it: whenever they come, walking and waiting,
 *      four survivors find a way from the route point before the round to the one after it on which
 *      its walker never has a free line to them within what it sees and 2 m more, whichever way it looks.
 *   9. The beginning. One checkpoint is called 'start' and lies in the zone the chapter starts in: a run from
 *      the beginning is stored there. Without it the first checkpoint on the way would be taken for the
 *      beginning, and a try lost before it would begin again behind what nobody had walked.
 *
 * Every variant of the chapter is checked as a level of its own; its messages start with its id. So is every form,
 * and one rule more binds these:
 *  10. Forms. The way is as long in each as in the first, give or take 6 m: where on it something begins is said in
 *      metres, and the clock of a run goes by them.
 *
 * @returns {{ok: boolean, errors: string[], stats: object | null}}  stats: the base level's numbers
 *   (size, cells, walkable, pinch, narrow, gaps, unreachable, noZone, pathMetres, walkMetres,
 *   legs, places, fewAhead, fewBehind, minAhead, minBehind, spawnRoom, sight, shortCut, gear,
 *   counts, variants, forms). `narrow` counts the cells in a gap under 3 m that no waiver covers; `gaps`
 *   lists every such gap, waived or not: {axis, from, to, width, cells, between, waived}. `gear`:
 *   null, or {spots, door, farthest}: how many spots are marked gear, the first room's shutter,
 *   and the longest way from the start to one of them with the doors shut, in metres. `snuff`: for each
 *   zone its lamps and its fuse box's farthest lamp; `rounds`: for each its metres once round, and the
 *   seconds the quickest and the slowest way past it unseen take over all the places its walker may be.
 */
export function lintLevel(data) {
  const errors = [];
  let stats = null;
  try {
    stats = lintOne(data, {}, errors);
    stats.variants = {};
    stats.forms = {};
    for (const variant of data.variants || []) {
      const own = [];
      stats.variants[variant.id] = lintOne(data, { variant: variant.id }, own);
      for (const message of own) errors.push(`variant ${variant.id}: ${message}`);
    }
    const said = new Set(errors);
    for (const form of formsOf(data).slice(1)) {
      const own = [];
      const { pathMetres } = stats.forms[form] = lintOne(data, { form }, own);
      if (Math.abs(pathMetres - stats.pathMetres) > FORM_WAY) own.push(`rule 10: the way is ${fmt(pathMetres)} m long, and ${fmt(stats.pathMetres)} m in the first form; ${FORM_WAY} m apart are allowed`);
      // (what is wrong in the level as it is written is wrong in each, and is told once)
      for (const message of own) if (!said.has(message)) errors.push(`form ${form}: ${message}`);
    }
  } catch (error) {
    errors.push(`data: ${error.message}`);
  }
  return { ok: errors.length === 0, errors, stats };
}

/** One form of the level, or the level as it is written (`of`: {}), against the rules. */
function lintOne(data, of, errors) {
  const level = compileLevel(data, { ...of, doors: 'open' });
  const { variant = null, form = null } = of;
  const written = variant === null && form === null;
  const B = level.bounds;
  const size = level.grid.cellSize;
  const nav = createLevelNav(level);
  const probe = createLevelNav(level);          // a second field, moved about; `nav` keeps the way to the end
  const cols = nav.cols;
  const rows = nav.rows;
  const required = level.route.filter((p) => !p.optional);
  const end = required[required.length - 1];
  nav.updateTarget(end.x, end.z);

  const where = (x, z) => { const zone = level.zoneAt(x, z); return `${at(x, z)} in ${zone ? zone.en : 'no zone'}`; };
  const some = (list) => list.slice(0, ERRORS_NAMED).map((p) => where(p[0], p[1])).join(', ') + (list.length > ERRORS_NAMED ? ` and ${list.length - ERRORS_NAMED} more` : '');
  const cx = (c) => B.minX + (c + 0.5) * size;
  const cz = (r) => B.minZ + (r + 0.5) * size;

  // ---- the grid as the game sees it ----
  const open = new Uint8Array(cols * rows);
  const toEnd = new Float32Array(cols * rows).fill(Infinity);
  let walkable = 0;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (!nav.isWalkable(cx(c), cz(r))) continue;
      open[r * cols + c] = 1;
      toEnd[r * cols + c] = nav.distanceTo(cx(c), cz(r));
      walkable++;
    }
  }
  const isOpen = (c, r) => c >= 0 && r >= 0 && c < cols && r < rows && open[r * cols + c] === 1;
  const cellOf = (x, z) => Math.min(rows - 1, Math.max(0, Math.floor((z - B.minZ) / size))) * cols + Math.min(cols - 1, Math.max(0, Math.floor((x - B.minX) / size)));

  // ---- rule 1: ground ----
  const pinch = [];
  const cutOff = [];
  const noZone = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (!open[r * cols + c]) continue;
      // A body 1 m wide needs two cells side by side. A walkable cell that is in no 2 x 2
      // walkable block is one cell of path where two are needed.
      let block = false;
      for (let k = 0; k < 4 && !block; k++) {
        const c0 = c - (k & 1);
        const r0 = r - (k >> 1);
        block = isOpen(c0, r0) && isOpen(c0 + 1, r0) && isOpen(c0, r0 + 1) && isOpen(c0 + 1, r0 + 1);
      }
      if (!block) pinch.push([cx(c), cz(r)]);
      if (toEnd[r * cols + c] === Infinity) cutOff.push([cx(c), cz(r)]);
      if (!level.zoneAt(cx(c), cz(r))) noZone.push([cx(c), cz(r)]);
    }
  }
  if (pinch.length) errors.push(`rule 1: ${pinch.length} pinch cell${pinch.length > 1 ? 's' : ''} (a gap under 3 m) at ${some(pinch)}`);

  // The pinch rule asks the grid's question, and its answer depends on how a gap lies on the
  // grid lines: a doorway 2 m wide whose jambs stand on whole metres holds two columns of cells
  // and is no pinch. So the layout rule is also measured in metres. A body as wide as the
  // grid's agent stands on a walkable cell; the nearest solid faces on either side of it, along
  // x and along z, are the gap it stands in. The level's bounds count as faces.
  const blocks = level.colliders.filter((c) => c.solid && c.active !== false);
  const half = level.grid.agentRadius;
  const gapsByKey = new Map();
  const waiverUsed = level.lint.narrow.map(() => false);
  let narrow = 0;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (!open[r * cols + c]) continue;
      const x = cx(c);
      const z = cz(r);
      const lo = [B.minX, B.minZ];
      const hi = [B.maxX, B.maxZ];
      const loTag = ['the edge', 'the edge'];
      const hiTag = ['the edge', 'the edge'];
      for (let k = 0; k < blocks.length; k++) {
        const s = blocks[k];
        if (s.minZ < z + half && s.maxZ > z - half) {
          if (s.maxX <= x && s.maxX > lo[0]) { lo[0] = s.maxX; loTag[0] = s.tag; }
          if (s.minX >= x && s.minX < hi[0]) { hi[0] = s.minX; hiTag[0] = s.tag; }
        }
        if (s.minX < x + half && s.maxX > x - half) {
          if (s.maxZ <= z && s.maxZ > lo[1]) { lo[1] = s.maxZ; loTag[1] = s.tag; }
          if (s.minZ >= z && s.minZ < hi[1]) { hi[1] = s.minZ; hiTag[1] = s.tag; }
        }
      }
      for (let axis = 0; axis < 2; axis++) {
        const width = hi[axis] - lo[axis];
        if (width >= GAP_MIN - 1e-9) continue;
        const w = level.lint.narrow.findIndex((n) => x >= n.r[0] && x <= n.r[2] && z >= n.r[1] && z <= n.r[3] && width >= n.min - 1e-9);
        if (w >= 0) waiverUsed[w] = true; else narrow++;
        const key = `${axis} ${lo[axis]} ${hi[axis]} ${w}`;
        let gap = gapsByKey.get(key);
        if (!gap) {
          gap = { axis: axis === 0 ? 'x' : 'z', from: lo[axis], to: hi[axis], width, cells: [], between: [loTag[axis], hiTag[axis]], waived: w >= 0 };
          gapsByKey.set(key, gap);
        }
        gap.cells.push([x, z]);
      }
    }
  }
  const gaps = [...gapsByKey.values()];
  const metres = (v) => String(+v.toFixed(2));
  for (const gap of gaps) {
    if (gap.waived) continue;
    errors.push(`rule 1: a gap of ${metres(gap.width)} m, from ${gap.axis} ${metres(gap.from)} (${gap.between[0]}) to ${gap.axis} ${metres(gap.to)} (${gap.between[1]}), holds ${gap.cells.length} walkable cell${gap.cells.length > 1 ? 's' : ''} at ${some(gap.cells)}; the gap between two solids is 0 or at least ${GAP_MIN} m`);
  }
  if (written) {
    level.lint.narrow.forEach((n, i) => {
      if (!waiverUsed[i]) errors.push(`rule 1: lint.narrow [${n.r.join(', ')}] (${n.why}) covers no place under ${GAP_MIN} m and at least ${n.min} m wide: take it out, or put its measure right`);
    });
  }
  if (cutOff.length) errors.push(`rule 1: ${cutOff.length} walkable cell${cutOff.length > 1 ? 's' : ''} with no path to the end at ${some(cutOff)}`);
  if (noZone.length) errors.push(`rule 1: ${noZone.length} walkable cell${noZone.length > 1 ? 's' : ''} in no zone at ${some(noZone)}`);

  const stand = (what, p) => {
    if (!nav.isWalkable(p.x, p.z)) errors.push(`rule 1: ${what} at ${where(p.x, p.z)} is not on open ground`);
    else if (nav.distanceTo(p.x, p.z) === Infinity) errors.push(`rule 1: ${what} at ${where(p.x, p.z)} has no path to the end`);
    else if (!level.zoneAt(p.x, p.z)) errors.push(`rule 1: ${what} at ${where(p.x, p.z)} is in no zone`);
  };
  stand('the start', level.start);
  for (const p of level.route) stand(`route point "${p.id}"`, p);
  for (const kind of Object.keys(level.spots)) for (const p of level.spots[kind]) stand(`${kind} spot`, p);
  for (const cp of level.checkpoints) {
    stand(`checkpoint "${cp.id}"`, cp);
    for (const p of cp.spawn) stand(`a spawn of checkpoint "${cp.id}"`, p);
  }
  if (level.mind) stand('the place at the machine (mind)', level.mind);
  for (const e of level.events) for (const slot of Object.keys(e.posts)) stand(`the ${slot} post of event "${e.id}"`, e.posts[slot]);
  if (level.film) for (const [slot, [x, z]] of Object.entries(level.film.posts || {})) stand(`the ${slot} post of the film`, { x, z });

  // ---- rule 2: doors ----
  for (const door of Object.values(level.doors)) {
    const need = door.kind === 'shutter' ? SHELTER_DOOR_MIN : DOOR_MIN;
    const mid = [(door.r[0] + door.r[2]) / 2, (door.r[1] + door.r[3]) / 2];
    if (door.width < need - 1e-9) {
      errors.push(`rule 2: door "${door.id}" at ${where(mid[0], mid[1])} is ${fmt(door.width)} m wide; ${door.kind === 'shutter' ? 'a shelter door' : 'a door'} needs ${need} m`);
    }
  }

  // ---- rule 3: spawn room along the walk ----
  const walk = traceWalk(level, nav);
  const band = CONFIG.campaign.director.spawn.band;
  const places = [];
  if (!walk.arrived) {
    const p = walk.points[walk.points.length - 1];
    errors.push(`rule 1: the walk from the start stops at ${where(p[0], p[1])}, ${fmt((walk.points.length - 1) * WALK_STEP)} m on, and never reaches the end`);
  } else {
    const gap = Math.round(SQUAD_GAP / WALK_STEP);
    const tail = gap * (SQUAD_SIZE - 1);
    const every = Math.round(PLACE_EVERY / WALK_STEP);
    // No cell of the band is farther from the leader than the band's far edge plus the squad's length.
    const rowsOut = Math.ceil((band[1] + SQUAD_GAP * (SQUAD_SIZE - 1)) / size) + 1;
    const near = new Float32Array(cols * rows);
    for (let k = tail + Math.round(3 / WALK_STEP); k < walk.points.length; k += every) {
      const squad = [];
      for (let s = 0; s < SQUAD_SIZE; s++) squad.push(walk.points[k - s * gap]);
      const leadRow = Math.floor((squad[0][1] - B.minZ) / size);
      const r0 = Math.max(0, leadRow - rowsOut);
      const r1 = Math.min(rows - 1, leadRow + rowsOut);
      near.fill(Infinity, r0 * cols, (r1 + 1) * cols);
      for (let s = 0; s < SQUAD_SIZE; s++) {
        probe.updateTarget(squad[s][0], squad[s][1]);
        for (let r = r0; r <= r1; r++) {
          for (let c = 0; c < cols; c++) {
            const i = r * cols + c;
            if (!open[i]) continue;
            const d = probe.distanceTo(cx(c), cz(r));
            if (d < near[i]) near[i] = d;
          }
        }
      }
      const lead = toEnd[cellOf(squad[0][0], squad[0][1])];
      const rear = toEnd[cellOf(squad[SQUAD_SIZE - 1][0], squad[SQUAD_SIZE - 1][1])];
      let ahead = 0;
      let behind = 0;
      for (let r = r0; r <= r1; r++) {
        for (let c = 0; c < cols; c++) {
          const i = r * cols + c;
          if (!open[i] || near[i] < band[0] || near[i] > band[1]) continue;
          const isAhead = toEnd[i] < lead - SIDE_MARGIN;
          const isBehind = toEnd[i] > rear + SIDE_MARGIN;
          if (!isAhead && !isBehind) continue;
          let seen = false;
          for (let s = 0; s < SQUAD_SIZE && !seen; s++) seen = nav.hasLineOfSight(cx(c), cz(r), squad[s][0], squad[s][1]);
          if (seen) continue;
          if (isAhead) ahead++; else behind++;
        }
      }
      places.push({ walked: k * WALK_STEP, x: squad[0][0], z: squad[0][1], toEnd: lead, ahead, behind });
    }
  }
  const inner = places.filter((p) => p.toEnd > ENDS_CLEAR && p.walked > ENDS_CLEAR);
  for (const p of inner) {
    for (const side of ['ahead', 'behind']) {
      if (p[side] < HIDDEN_MIN) errors.push(`rule 3: ${fmt(p.walked)} m into the walk, at ${where(p.x, p.z)}, only ${p[side]} hidden cell${p[side] === 1 ? '' : 's'} ${side}; ${HIDDEN_MIN} are needed`);
    }
  }

  // ---- rule 4: sight ----
  const sightMax = level.lint.sightMax;
  const sight = longestSight(level, nav, sightMax, level.lint.sight);
  if (sight.worst) {
    const w = sight.worst;
    const may = w.limit > sightMax ? `lint.sight allows ${metres(w.limit)} m between these two zones` : `this level allows ${metres(sightMax)} m`;
    errors.push(`rule 4: a sight line of ${fmt(w.metres)} m from ${where(w.from[0], w.from[1])} to ${where(w.to[0], w.to[1])}; ${may} (${sight.over} sampled pair${sight.over === 1 ? '' : 's'} over what they may be)`);
  }
  if (written) {
    level.lint.sight.forEach((w, i) => {
      if (sight.waivers[i] === 0) errors.push(`rule 4: lint.sight between "${w.between[0]}" and "${w.between[1]}" (${w.why}) covers no line over ${metres(sightMax)} m: take it out`);
    });
  }

  // ---- rule 5: short cuts ----
  // The field to the end already holds the shortest way from everywhere. A leg a -> b of the
  // route is honest when going by b costs nothing: path(a, b) + toEnd(b) = toEnd(a).
  const pathToEnd = (p) => nav.distanceTo(p.x, p.z);
  let worstLeg = 0;
  for (let i = 1; i < required.length; i++) {
    const a = required[i - 1];
    const b = required[i];
    probe.updateTarget(b.x, b.z);
    const leg = probe.distanceTo(a.x, a.z);
    const direct = pathToEnd(a) - pathToEnd(b);
    if (!Number.isFinite(leg) || !Number.isFinite(direct)) continue;      // rule 1 has said so
    const longer = leg - direct;
    if (longer > worstLeg) worstLeg = longer;
    if (longer <= SHORT_CUT_SLACK) continue;
    // Where the shorter way runs: follow the field from a until it is as near the end as b is.
    const dir = { x: 0, z: 0 };
    let x = a.x;
    let z = a.z;
    for (let k = 0; k < WALK_STEPS_MAX && nav.distanceTo(x, z) > pathToEnd(b); k++) {
      if (!nav.sampleDir(x, z, dir)) break;
      x += dir.x * WALK_STEP;
      z += dir.z * WALK_STEP;
    }
    errors.push(`rule 5: a short cut passes route point "${b.id}" by: from "${a.id}" the way to the end is ${fmt(pathToEnd(a))} m, but by "${b.id}" at ${where(b.x, b.z)} it is ${fmt(leg + pathToEnd(b))} m; the shorter way runs through ${where(x, z)}`);
  }
  probe.updateTarget(level.start.x, level.start.z);
  const whole = pathToEnd(level.start);
  let entryDetour = Infinity;
  for (const e of level.spots.entry) {
    const through = probe.distanceTo(e.x, e.z) + pathToEnd(e);
    if (!Number.isFinite(through)) continue;                              // rule 1 has said so
    if (through - whole < entryDetour) entryDetour = through - whole;
    if (through <= whole + 1e-6) errors.push(`rule 5: the entry yard at ${where(e.x, e.z)} is a short cut, not a dead end: the way through it is ${fmt(through)} m, no longer than the route's ${fmt(whole)} m`);
  }

  // ---- rule 6: the first room ----
  const gearSpots = [...level.spots.weapon, ...level.spots.item].filter((p) => p.gear);
  let gear = null;
  if (gearSpots.length) {
    const shutter = Object.values(level.doors).find((d) => d.kind === 'shutter' && d.chain && d.chain.zone === level.start.zone) || null;
    if (!shutter) errors.push(`rule 6: ${gearSpots.length} spot${gearSpots.length > 1 ? 's are' : ' is'} marked gear, and the zone the chapter starts in has no shutter with a chain inside it to keep down`);
    // The room as it is while its things lie there: every door shut.
    const shut = compileLevel(data, { ...of, doors: 'shut' });
    const inside = createLevelNav(shut);
    inside.updateTarget(level.start.x, level.start.z);
    let farthest = 0;
    for (const p of gearSpots) {
      const d = inside.isWalkable(p.x, p.z) ? inside.distanceTo(p.x, p.z) : Infinity;
      if (!Number.isFinite(d)) errors.push(`rule 6: the spot marked gear at ${where(p.x, p.z)} cannot be walked to from the start while the doors are shut`);
      else if (d > farthest) farthest = d;
    }
    gear = { spots: gearSpots.length, door: shutter ? shutter.id : null, farthest };
  }

  // ---- rule 9: the beginning ----
  const beginning = level.checkpoints.find((cp) => cp.id === START_POINT) || null;
  if (!beginning) errors.push(`rule 9: no checkpoint is called "${START_POINT}"${level.checkpoints.length ? `: "${level.checkpoints[0].id}" at ${where(level.checkpoints[0].x, level.checkpoints[0].z)} would be taken for the chapter's beginning` : ''}`);
  else if (beginning.zone !== level.start.zone) errors.push(`rule 9: the checkpoint "${START_POINT}" at ${where(beginning.x, beginning.z)} lies in another zone than the chapter's start at ${where(level.start.x, level.start.z)}`);

  const snuff = lintLamps(level, nav, errors, where);
  const rounds = lintRounds(level, nav, errors, where);

  const count = (key) => inner.filter((p) => p[key] < HIDDEN_MIN).length;
  const least = (key) => (inner.length ? Math.min(...inner.map((p) => p[key])) : null);
  return {
    id: level.id, variant,
    size: { x: B.maxX - B.minX, z: B.maxZ - B.minZ },
    cells: cols * rows, walkable, pinch: pinch.length, narrow, gaps, unreachable: cutOff.length, noZone: noZone.length,
    pathMetres: Number.isFinite(whole) ? whole : null,
    walkMetres: walk.arrived ? (walk.points.length - 1) * WALK_STEP : null,
    legs: level.legs,
    places: inner.length, placesAll: places.length,
    fewAhead: count('ahead'), fewBehind: count('behind'), minAhead: least('ahead'), minBehind: least('behind'),
    spawnRoom: inner.map((p) => ({ walked: p.walked, x: p.x, z: p.z, ahead: p.ahead, behind: p.behind })),
    sight: { ...sight, max: sightMax, allowed: level.lint.sight.map((w, i) => ({ between: w.between, max: w.max, metres: sight.waivers[i] })) },
    shortCut: { worstLeg, entryDetour: Number.isFinite(entryDetour) ? entryDetour : null },
    gear, snuff, rounds,
    counts: {
      zones: level.zones.length, sectors: level.sectors.length, solids: level.solids.length, doors: Object.keys(level.doors).length,
      props: level.props.length, lamps: level.lamps.length, colliders: level.colliders.length,
      dormant: level.spots.dormant.length, item: level.spots.item.length, weapon: level.spots.weapon.length,
      drum: level.spots.drum.length, hold: level.spots.hold.length, entry: level.spots.entry.length,
    },
  };
}

// ---- rule 7: the lamps that can be put out, and the fuse boxes ----

function lintLamps(level, nav, errors, where) {
  const needs = CONFIG.campaign.specials.snuffer.dark;
  const uses = [
    ...Object.values(level.doors).filter((d) => d.chain).map((d) => [d.chain.stand || d.chain, `the chain of "${d.id}"`]),
    ...level.events.map((e) => [e, `the event "${e.id}"`]),
    ...[...level.spots.weapon, ...level.spots.item].filter((p) => p.gear).map((p) => [p, 'a thing of the first room']),
  ];
  const clearOf = 2 * CONFIG.campaign.rules.useRange;
  for (const f of level.fuses) {
    const [ox, oz] = ARMS[f.face];
    const wall = level.solids.some((s) => {
      if (s.h < FUSE_WALL_HIGH) return false;
      const [x0, z0, x1, z1] = s.r;
      if (ox !== 0) return Math.abs((ox > 0 ? x1 : x0) - f.x) <= FUSE_WALL && f.z >= z0 + 0.2 && f.z <= z1 - 0.2;
      return Math.abs((oz > 0 ? z1 : z0) - f.z) <= FUSE_WALL && f.x >= x0 + 0.2 && f.x <= x1 - 0.2;
    });
    if (!wall) errors.push(`rule 7: the fuse box "${f.id}" at ${where(f.x, f.z)} hangs on no wall that is ${FUSE_WALL_HIGH} m high and faces "${f.face}"`);
    if (!nav.isWalkable(f.stand.x, f.stand.z) || !Number.isFinite(nav.distanceTo(f.stand.x, f.stand.z))) {
      errors.push(`rule 7: nobody can stand before the fuse box "${f.id}", at ${where(f.stand.x, f.stand.z)}`);
    }
    for (const [p, what] of uses) {
      const d = Math.hypot(p.x - f.stand.x, p.z - f.stand.z);
      if (d < clearOf) errors.push(`rule 7: the fuse box "${f.id}" stands ${fmt(d)} m from ${what}: whoever works one is offered the other (${fmt(clearOf)} m at least)`);
    }
    if (!level.lamps.some((l) => l.zone === f.zone)) errors.push(`rule 7: the fuse box "${f.id}" is for the zone "${f.zone}", which has no lamp`);
  }
  return level.snuff.map((s) => {
    if (s.lamps.length < needs) errors.push(`rule 7: the zone "${s.zone}" has ${s.lamps.length} lamp${s.lamps.length === 1 ? '' : 's'}: a zone is dark from ${needs} on`);
    for (const i of s.lamps) {
      const l = level.lamps[i];
      const open = nav.isWalkable(l.stand.x, l.stand.z) && Number.isFinite(nav.distanceTo(l.stand.x, l.stand.z));
      if (!open) errors.push(`rule 7: no open ground before the lamp at ${where(l.x, l.z)}, under its arm: nothing on foot reaches it`);
    }
    const boxes = level.fuses.filter((f) => f.zone === s.zone);
    if (boxes.length !== 1) errors.push(`rule 7: the zone "${s.zone}" can be put out and has ${boxes.length} fuse boxes; it needs one`);
    const f = boxes[0];
    const far = f ? Math.max(...s.lamps.map((i) => Math.hypot(level.lamps[i].x - f.x, level.lamps[i].z - f.z))) : null;
    return { zone: s.zone, lamps: s.lamps.length, fuse: f ? f.id : null, farthest: far };
  });
}

// ---- rule 8: the rounds ----

/** The place `metres` along a closed loop of corners. */
export function placeOnRound(path, metres, out = { x: 0, z: 0 }) {
  let left = metres;
  for (let k = 0; k < path.length; k++) {
    const a = path[k];
    const b = path[(k + 1) % path.length];
    const d = Math.hypot(b.x - a.x, b.z - a.z);
    if (left <= d || k === path.length - 1) {
      const u = d > 0 ? Math.min(1, left / d) : 0;
      out.x = a.x + (b.x - a.x) * u;
      out.z = a.z + (b.z - a.z) * u;
      return out;
    }
    left -= d;
  }
  return out;
}

function lintRounds(level, nav, errors, where) {
  if (!level.rounds.length) return [];
  const clear = sightTest(level);
  const G = CONFIG.campaign.specials.gong;
  const speed = CONFIG.campaign.zombies.gong.speed;
  const required = level.route.filter((p) => !p.optional);
  const { cols, rows } = nav;
  const size = level.grid.cellSize;
  const cx = (c) => level.bounds.minX + ((c % cols) + 0.5) * size;
  const cz = (c) => level.bounds.minZ + (Math.floor(c / cols) + 0.5) * size;
  const cellAt = (x, z) => Math.floor((z - level.bounds.minZ) / size) * cols + Math.floor((x - level.bounds.minX) / size);
  const sides = [1, -1, cols, -cols];
  const open = new Uint8Array(cols * rows);
  for (let c = 0; c < open.length; c++) open[c] = nav.isWalkable(cx(c), cz(c)) ? 1 : 0;
  return level.rounds.map((r) => {
    const n = r.path.length;
    const zone = level.zones.find((z) => z.id === r.zone);
    if (r.length < ROUND_LENGTH[0] || r.length > ROUND_LENGTH[1]) errors.push(`rule 8: the round "${r.id}" is ${fmt(r.length)} m long; it must be ${ROUND_LENGTH[0]} to ${ROUND_LENGTH[1]} m`);
    r.path.forEach((p, k) => {
      const q = r.path[(k + 1) % n];
      const inside = p.x >= zone.r[0] && p.x <= zone.r[2] && p.z >= zone.r[1] && p.z <= zone.r[3];
      if (!nav.isWalkable(p.x, p.z) || !inside) errors.push(`rule 8: corner ${k} of the round "${r.id}", at ${where(p.x, p.z)}, is not on open ground of its zone`);
      else if (!nav.hasLineOfSight(p.x, p.z, q.x, q.z)) errors.push(`rule 8: the round "${r.id}" does not lead over open ground from corner ${k}, at ${where(p.x, p.z)}, to the next, at ${where(q.x, q.z)}`);
    });
    // Where a squad comes from and where it goes: the route points on either side of the round.
    const from = r.metres && required.filter((p) => p.metres < r.metres[0]).pop();
    const to = r.metres && required.find((p) => p.metres > r.metres[1]);
    if (!from || !to) { errors.push(`rule 8: the round "${r.id}" has no route point before it and after it`); return { id: r.id, metres: r.length, quickest: null, slowest: null }; }
    // Which cells the walker of the round sees from each metre of it, all the way about.
    const beats = Math.max(1, Math.round(r.length / ROUND_BEAT));
    const reach = G.sees + PASS_MARGIN;
    const span = Math.ceil(reach / size);
    const seen = [];
    const at = { x: 0, z: 0 };
    for (let b = 0; b < beats; b++) {
      placeOnRound(r.path, (b * r.length) / beats, at);
      const hit = new Uint8Array(cols * rows);
      const c0 = Math.floor((at.x - level.bounds.minX) / size);
      const r0 = Math.floor((at.z - level.bounds.minZ) / size);
      for (let gz = Math.max(0, r0 - span); gz <= Math.min(rows - 1, r0 + span); gz++) {
        for (let gx = Math.max(0, c0 - span); gx <= Math.min(cols - 1, c0 + span); gx++) {
          const c = gz * cols + gx;
          if (open[c] === 0) continue;
          const x = cx(c);
          const z = cz(c);
          if ((x - at.x) ** 2 + (z - at.z) ** 2 > reach * reach) continue;
          if (clear(at.x, at.z, x, z)) hit[c] = 1;
        }
      }
      seen.push(hit);
    }
    // In each beat the squad spreads over whatever it can walk to unseen; whoever is seen is gone.
    const steps = Math.max(1, Math.round((r.length / beats / speed) * PASS_SPEED / size));
    const goal = cellAt(to.x, to.z);
    const start = cellAt(from.x, from.z);
    let quickest = Infinity;
    let slowest = 0;
    const starts = Math.min(beats, 12);
    for (const about of [1, -1]) {
      for (let k = 0; k < starts; k++) {
        const first = Math.floor((k * beats) / starts);
        const live = new Uint8Array(cols * rows);
        let here = [];                 // every cell somebody of the squad may stand on by now
        let took = Infinity;
        for (let b = 0; b < beats * 3; b++) {
          const now = seen[(((first + about * b) % beats) + beats) % beats];
          if (live[start] === 0) { live[start] = 1; here.push(start); }
          let left = 0;
          for (const c of here) { if (now[c]) live[c] = 0; else here[left++] = c; }
          here.length = left;
          if (live[goal]) { took = (b * r.length) / beats / speed; break; }
          let edge = here;
          for (let step = 0; step < steps; step++) {
            const next = [];
            for (const c of edge) {
              for (const d of sides) {
                const e = c + d;
                if (e < 0 || e >= live.length || live[e] || now[e] || open[e] === 0) continue;
                live[e] = 1;
                next.push(e);
              }
            }
            here = here.concat(next);
            edge = next;
          }
        }
        if (took < quickest) quickest = took;
        if (took > slowest) slowest = took;
      }
    }
    if (!Number.isFinite(slowest)) errors.push(`rule 8: nobody gets past the round "${r.id}" unseen from "${from.id}" to "${to.id}", however long they wait`);
    return { id: r.id, metres: r.length, quickest: Number.isFinite(quickest) ? quickest : null, slowest: Number.isFinite(slowest) ? slowest : null };
  });
}
