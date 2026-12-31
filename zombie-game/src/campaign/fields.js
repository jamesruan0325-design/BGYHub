// The path fields of a chapter (design 5.5). The arena has one field, whose goal is the player.
// A chapter has:
//
//   route          one field whose goal is the chapter's end, built once with every door open.
//                  It never changes, so it is the chapter's ruler: how far along the way a place
//                  is, what lies ahead of the squad and what behind, where the test bot walks.
//   bySurvivor[i]  one field for each survivor, whose goal is that survivor and which is built
//                  only so many metres of path out (src/nav.js): the level's `reach`, or else
//                  CONFIG.campaign.fields.reach. It knows the
//                  doors as they stand: what hunts a survivor cannot path through a shut door.
//                  The list is as long as the list of survivors last handed to place(): a run of
//                  one keeps one field, a squad of four keeps four, and the list object is the
//                  same for good (the campaign hands it to the horde as ctx.navs).
//
// A field is a path grid of src/nav.js, and a grid reads the colliders once, when it is made. So
// when a door moves, onDoorChange() makes the survivors' grids again; they are new objects in the
// same list. Whoever handed one out (the campaign: ctx.nav) must hand out the new one, and is
// told when: `onGrids`, if set, is called each time the grids have been made again.
//
// One survivor's field follows its survivor each `turn` seconds, the places of the squad taking
// turns, so that no field is older than turn * turns seconds, the wave game's own 0.2 s. Pure
// logic: no three.js, no DOM; the compiled level is all it needs.
import { CONFIG } from '../config.js';
import { createLevelNav } from './level.js';

/**
 * @param {object} level  a compiled level (compileLevel)
 * @param {{survivors?: number, cfg?: object}} [options]  survivors: how many fields to keep
 *   until place() is handed a list of another length (1 unless said); cfg: CONFIG.campaign.fields
 * @returns {{
 *   route: object, bySurvivor: object[], end: {x: number, z: number},
 *   update: (dt: number, survivors: object[]) => void,
 *   place: (survivors: object[]) => void,
 *   onDoorChange: () => void,
 *   onGrids: null | ((fields: object) => void),
 *   metresAt: (x: number, z: number) => number|null,
 *   stats: {rebuilds: number, ms: number, last: number, max: number, grids: number, log: number[]|null},
 *   now: () => number,
 * }}
 *   update      one step: the survivor whose turn it is gets its field moved to where it stands.
 *               A survivor is anything with {x, z} or {pos: {x, z}}; a missing one loses its turn
 *   place       move every field to its survivor now (a run begins, a checkpoint is restored);
 *               the fields are as many as these survivors from now on
 *   onDoorChange  the doors of the level have moved: the survivors' grids are made again
 *   onGrids     null, or a function the owner puts here: called with the fields after
 *               onDoorChange has made the grids again, so that no reader keeps a grid with the
 *               doors as they were
 *   metresAt    metres of the way that lie behind a place (0 at the first route point, the
 *               level's length at the last), or null where no path leads to the end
 *   stats       what following cost: fields moved, their milliseconds in all, the last one and
 *               the dearest; grids made by onDoorChange; `log`, an array a harness may put there,
 *               gets every following's milliseconds. `now` is the clock the milliseconds are
 *               read from (performance.now); a test harness that drives the page's clock itself
 *               puts a real one here
 */
export function createFields(level, options = {}) {
  const cfg = options.cfg || CONFIG.campaign.fields;
  const reach = level.reach || cfg.reach;
  let count = Math.max(1, options.survivors || 1);
  const required = level.route.filter((p) => !p.optional);
  const end = { x: required[required.length - 1].x, z: required[required.length - 1].z };

  // The route field sees every door open, whatever the doors do while it is made: they are
  // opened for the one call that reads the colliders, and put back as they stood.
  const stood = {};
  for (const id of Object.keys(level.doors)) { stood[id] = level.doors[id].step; level.setDoor(id, level.doors[id].steps); }
  const route = createLevelNav(level);
  for (const id of Object.keys(level.doors)) level.setDoor(id, stood[id]);
  route.updateTarget(end.x, end.z);

  const api = {
    route,
    bySurvivor: [],
    end,
    update,
    place,
    onDoorChange,
    onGrids: null,
    metresAt,
    stats: { rebuilds: 0, ms: 0, last: 0, max: 0, grids: 0, log: null },
    now: () => performance.now(),
  };
  // Where each field's goal was put last, so that a grid made again starts on the same goal.
  const goals = [];
  for (let i = 0; i < count; i++) goals.push({ x: level.start.x, z: level.start.z });
  let turn = 0;
  let timer = 0;

  function makeGrids() {
    for (let i = 0; i < count; i++) {
      const nav = createLevelNav(level, { reach });
      nav.updateTarget(goals[i].x, goals[i].z);
      api.bySurvivor[i] = nav;
    }
  }
  makeGrids();

  function follow(i, survivor) {
    const p = survivor.pos || survivor;
    goals[i].x = p.x;
    goals[i].z = p.z;
    const t0 = api.now();
    api.bySurvivor[i].updateTarget(p.x, p.z);
    const ms = api.now() - t0;
    const s = api.stats;
    s.rebuilds += 1;
    s.ms += ms;
    s.last = ms;
    if (ms > s.max) s.max = ms;
    if (s.log) s.log.push(ms);
  }

  function update(dt, survivors) {
    timer -= dt;
    // A long step may hold several turns; none is skipped, so every place keeps its rhythm.
    while (timer <= 0) {
      timer += cfg.turn;
      const i = turn;
      turn = (turn + 1) % cfg.turns;
      if (i < count && survivors && survivors[i]) follow(i, survivors[i]);
    }
  }

  /** As many fields as survivors: new ones are made with the doors as they stand, spare ones are dropped. */
  function keep(n) {
    const want = Math.max(1, Math.floor(n) || 1);
    for (let i = count; i < want; i++) {
      goals[i] = { x: level.start.x, z: level.start.z };
      const nav = createLevelNav(level, { reach });
      nav.updateTarget(goals[i].x, goals[i].z);
      api.bySurvivor[i] = nav;
    }
    count = want;
    goals.length = count;
    api.bySurvivor.length = count;
  }

  function place(survivors) {
    if (survivors && survivors.length !== count) keep(survivors.length);
    for (let i = 0; i < count; i++) if (survivors && survivors[i]) follow(i, survivors[i]);
    turn = 0;
    timer = cfg.turn;
  }

  function onDoorChange() {
    makeGrids();
    api.stats.grids += count;
    if (api.onGrids) api.onGrids(api);
  }

  function metresAt(x, z) {
    const d = route.distanceTo(x, z);
    return Number.isFinite(d) && level.length !== null ? level.length - d : null;
  }

  return api;
}
