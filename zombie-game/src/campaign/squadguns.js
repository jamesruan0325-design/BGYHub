// The companions' guns (design 4.4): 老周 carries the rifle, 阿慧 the shotgun, 石头 the SMG. This
// module holds what a gun is and does; the squad's part (src/campaign/squad.js) owns the bodies,
// asks once a step for each companion and tells the figure. Nothing here exists in a run of one:
// the part makes the guns when a run with companions is mustered, and only then is anything
// drawn from the game's random source.
//
//   whom          looked for every `scan` seconds, the first that matches (design 4.4):
//                   1  an infected within `close` metres of the player, or one that goes for the
//                      player (it hunts them and strikes, or is within `guard` metres) from
//                      outside the `backArc` degrees the player looks into
//                   2  an infected on a survivor who is down (within `onDowned` metres of them)
//                   3  a spitter, or the Lamp-Snuffer (src/campaign/special/snuffer.js)
//                   4  the nearest within `threat` metres of the companion itself
//                   5  the nearest awake infected it sees
//                 among equals the nearest (rule 1: the nearest to the player); the one it has
//                 is kept against another of the same rule that is only a little nearer.
//                 Before all of these two of the special infected, wherever the player aims
//                 (they are nobody's own): first the Mole that has a survivor by the legs,
//                 whoever it is; then the Gong-Beater once it has rung, for what it calls comes
//                 as long as it lives, and the touch page's auto-fire never fires at it. Until
//                 then it is left alone (isShy() in src/minds.js).
//                 Never: one that sleeps (a Stander that has not woken: so nobody fires while
//                 everything in sight sleeps); one within `leaveAim` degrees of the player's aim
//                 (that one is the player's), unless it is within `close` metres of the player
//                 or the player changes a magazine or is down, or stands in the storehouse with
//                 its shutter to pull (src/campaign/film.js, `indoors`), or it is at a companion: its
//                 prey is one and it is within `onMate` metres of them, which makes it
//                 nobody's own (the owner's decision I-3); one beyond the gun's reach (the
//                 last distance of `hit`; the shotgun's range[1]); one whose line passes within
//                 `clear` metres of another survivor nearer than it; one it does not see: a
//                 real ray on the world from the gun to the chest, which a wall or a shut door
//                 stops. At most `rays` such rays are cast in one look
//   when          `reaction` seconds after a target that is new; then by the gun: one round
//                 every `interval` seconds, the SMG in bursts of burst[0] to burst[1] rounds
//                 with a rest after each. Never sprinting, and only when its figure has turned
//                 to the target (the part says so). The magazine holds `mag` rounds; an
//                 empty one is changed in `reload` seconds, and one under half after `topUp`
//                 seconds with nobody to shoot. Spare rounds are endless
//   the round     at its moment everything is looked at again: the target still stands in sight,
//                 it has not come into the player's aim, nobody of the squad is in the line
//                 (then the round is held back and counted, and tried again `hold` seconds
//                 later), and the first body on the line is neither one that sleeps nor one
//                 that is the player's own (a round harms the first infected on its line, so
//                 one of those standing between the gun and its target holds the round back
//                 too, counted as `spared`). Then it leaves:
//                 with the chance of `hit` for the metres to the target it is a real ray
//                 (zombies.raycast, and the world's for what stands in between) that harms the
//                 first infected on it (zombies.damage, source 'squad', weaponId the gun's id);
//                 else it passes beside the body and strikes the world behind, harming nobody.
//                 No ray is ever tested against a survivor, and a drum is struck as a wall is
//   what is told  'campaign:squad:fire' when a shot or a burst begins, 'campaign:squad:reload'
//                 when a magazine is changed (src/events.js), and for every round its streak:
//                 'weapon:trace' with source 'squad', `from` the gun's own muzzle, who and index
//                 (src/effects.js draws it from there; src/campaign/sound.js sounds the gun)
//
// The random source is the game's own (ctx.rng): one number for each round (does it hit), one
// when a burst begins (its length) and one when it ends (the rest). Which side a round that
// misses passes on is not drawn: it follows the count of the gun's rounds.
import { CONFIG } from '../config.js';
import { isShy, sparesTrigger } from '../minds.js';

/** Which gun each companion carries (the ids of CONFIG.campaign.squad.guns). */
export const GUNS = { zhou: 'rifle', hui: 'shotgun', shitou: 'smg' };

const DEG = Math.PI / 180;
const GUN_HEIGHT = 1.38;        // metres above the ground a round's ray starts: the shoulder
const CHEST = 0.62;             // of a body's height: where a round is aimed
const CHEST_SUNK = 0.55;         // of what shows of a body that stands in the ground (src/minds.js): where a round at it is aimed
const KEEP = 0.75;              // the target it has counts as this much nearer than it is (and KEEP_BY metres more)
const KEEP_BY = 0.5;
const MISS = [0.45, 1.0];       // metres beside the body's edge a round that misses passes
const MISS_REACH = 70;          // metres a round that misses is followed to the world
const SOON = 1e-6;              // seconds: a clock this near its end has run out (a step's rounding is not a step more)
const SEEN_SPARE = 0.35;        // metres short of the chest a ray on the world may end and still count as free
const PAST = 2;                 // metres beyond the target's chest a round's ray on the horde is followed

/**
 * The chance that a round hits at so many metres: the table's first chance up to its first
 * distance, straight lines between its points, nothing beyond the last.
 * @param {number[][]} table  CONFIG.campaign.squad.hit: [[metres, chance], ...]
 */
export function hitChance(table, metres) {
  if (!table || table.length === 0 || !(metres >= 0)) return 0;
  if (metres <= table[0][0]) return table[0][1];
  for (let i = 1; i < table.length; i++) {
    if (metres > table[i][0]) continue;
    const a = table[i - 1];
    const b = table[i];
    return a[1] + ((b[1] - a[1]) * (metres - a[0])) / (b[0] - a[0]);
  }
  return 0;
}

/** How far a gun shoots: the last distance of the hit table, or the gun's own range when it has one. */
export function reachOf(S, gun) {
  const last = S.hit[S.hit.length - 1][0];
  return gun.range ? Math.min(last, gun.range[1]) : last;
}

/** What a round of that gun does at so many metres: a number, or for the shotgun what falls from damage[0] at range[0] to damage[1] at range[1]. */
export function roundDamage(gun, metres) {
  if (!Array.isArray(gun.damage)) return gun.damage;
  const k = (metres - gun.range[0]) / (gun.range[1] - gun.range[0]);
  return gun.damage[0] + (gun.damage[1] - gun.damage[0]) * (k < 0 ? 0 : k > 1 ? 1 : k);
}

/** Is a place within `degrees` to either side of the way somebody at (hx, hz) looks (a yaw: 0 is -Z). */
export function withinAngle(degrees, hx, hz, yaw, x, z) {
  const dx = x - hx;
  const dz = z - hz;
  const d = Math.hypot(dx, dz);
  if (d < 1e-6) return true;
  return (-Math.sin(yaw) * dx - Math.cos(yaw) * dz) / d >= Math.cos(degrees * DEG);
}

/**
 * Is an infected at (x, z) the player's own: within `leaveAim` degrees of their aim, and not
 * within `close` metres of them, while they neither change a magazine nor are down (or dead), nor
 * have the storehouse's shutter to pull (`shuts`: whoever comes in there is everybody's).
 * @param {{x: number, z: number, yaw: number, alive: boolean, down: boolean, reloading: boolean, shuts?: boolean}} human
 */
export function leftToHuman(S, human, x, z) {
  if (!human.alive || human.down || human.reloading || human.shuts) return false;
  if (Math.hypot(x - human.x, z - human.z) <= S.close) return false;
  return withinAngle(S.leaveAim, human.x, human.z, human.yaw, x, z);
}

/**
 * Is an infected at (x, z) at a companion: its prey is one (`prey` is an index into `squad`, the
 * player is 0), who lives, on their feet or on the ground, and it is within `fight.onMate`
 * metres of them. Such a one is nobody's own: any companion may shoot it, inside the player's
 * aim too. Never with onMate 0.
 * @param {{pos: {x: number, z: number}, alive: boolean}[]} squad
 */
export function atMate(S, squad, prey, x, z) {
  const within = S.fight.onMate;
  if (!(within > 0) || !(prey > 0)) return false;
  const mate = squad[prey];
  if (!mate || mate.alive === false) return false;
  return Math.hypot(x - mate.pos.x, z - mate.pos.z) <= within;
}

/**
 * Does the line from (ax, az) to (bx, bz) keep `clear` metres from every living survivor of
 * `others` who is nearer than its end. `skip`: the one who shoots.
 * @param {{pos: {x: number, z: number}, alive: boolean}[]} others
 */
export function lineClear(clear, ax, az, bx, bz, others, skip) {
  const lx = bx - ax;
  const lz = bz - az;
  const len = Math.hypot(lx, lz);
  if (len < 1e-6) return true;
  for (let i = 0; i < others.length; i++) {
    const o = others[i];
    if (o === skip || o.alive === false) continue;
    const ox = o.pos.x - ax;
    const oz = o.pos.z - az;
    const along = (ox * lx + oz * lz) / len;
    if (along <= 0 || along >= len) continue;
    if (Math.abs(ox * lz - oz * lx) / len < clear) return false;
  }
  return true;
}

/**
 * Which rule of the order an infected falls under for one companion: 1 to 5, or 0 for one it
 * never shoots (asleep, the player's own, out of the gun's reach).
 * @param {object} S      CONFIG.campaign.squad
 * @param {{x: number, z: number, reach: number}} me
 * @param {{x: number, z: number, yaw: number, alive: boolean, down: boolean, reloading: boolean, shuts?: boolean}} human
 * @param {{x: number, z: number, asleep: boolean, hunts: boolean, strikes: boolean, onDowned: boolean, spits: boolean, snuffs?: boolean, onMate?: boolean, grips?: boolean, rang?: boolean}} it
 *   hunts: its prey is the player; strikes: it is in a blow or a special attack; onMate: it is at
 *   a companion (atMate), and so is not the player's own wherever they aim; grips: it has a survivor
 *   by the legs (the Mole, src/campaign/special/mole.js); rang: it has called the others and goes on
 *   calling them (the Gong-Beater after its alarm). Both are the first of all for everybody, and nobody's own
 */
export function ruleOf(S, me, human, it) {
  if (it.asleep) return 0;
  const mine = Math.hypot(it.x - me.x, it.z - me.z);
  if (mine > me.reach) return 0;
  if (it.grips) return 1;
  if (it.rang) return 1;
  if (!it.onMate && leftToHuman(S, human, it.x, it.z)) return 0;
  if (human.alive) {
    const theirs = Math.hypot(it.x - human.x, it.z - human.z);
    if (theirs <= S.close) return 1;
    if (it.hunts && (it.strikes || theirs <= S.fight.guard) && !withinAngle(S.backArc / 2, human.x, human.z, human.yaw, it.x, it.z)) return 1;
  }
  if (it.onDowned) return 2;
  if (it.spits) return 3;
  if (it.snuffs) return 3;
  if (mine <= S.fight.threat) return 4;
  return 5;
}

/**
 * The guns of one run's companions.
 * @param {object} ctx   the shared context (zombies, world, events, rng, player, weapons)
 * @param {object} host  the frame of the run: host.squad is the survivors, the player first
 * @returns {{muster, reset, think, trigger, shoot, of, tallyOf}}
 *   muster(whos)             a run begins: one gun for each companion, in the order of host.squad after the player
 *   reset()                  everybody was stood somewhere whole: full magazines, no target, the clocks at rest
 *   think(i, dt, able)       a step's clocks and, every `scan` seconds, the look for a target; returns the gun's record
 *   trigger(i, steady, up)   does a round leave in this step: `steady` the body does not sprint, `up` its figure has turned to the target
 *   shoot(i, muzzle)         the round trigger() said yes to; `muzzle` {x, y, z} where its streak starts (null: from the shoulder)
 *   of(i)                    the record: {who, gun, def, mag, reloading (seconds left), target, targetId, rule, react, wait, burst, fired
 *                            (seconds since its last round), fires, pitch (radians up to the target), tally}
 *   tallyOf(i)               {shots, hits, kills, damage, cone, mate, held, spared, bursts, reloads} since muster: rounds fired;
 *                            rounds that struck an infected; kills; damage dealt; rounds whose target, or the body they
 *                            struck, was the player's own when they left (never: both are looked at again at every round);
 *                            rounds whose target, or the body they struck, stood in the player's aim and was at a companion,
 *                            which is nobody's own (none of them is in `cone`); rounds held back because a survivor stood in
 *                            the line; rounds held back because the first infected on the line slept or was the player's
 *                            own; shots or bursts begun; magazines changed
 */
export function createSquadGuns(ctx, host) {
  const S = CONFIG.campaign.squad;
  const F = S.fight;
  const events = ctx.events;
  const guns = [];
  const human = { x: 0, z: 0, yaw: 0, alive: true, down: false, reloading: false, shuts: false };
  const me = { x: 0, z: 0, reach: 0 };
  const it = { x: 0, z: 0, asleep: false, hunts: false, strikes: false, onDowned: false, spits: false, onMate: false, grips: false, rang: false };
  const seen = [];                 // one look's candidates: {z, rule, key, tried}, the records kept from look to look
  const origin = { x: 0, y: 0, z: 0 };
  const dir = { x: 0, y: 0, z: 0 };
  const point = { x: 0, y: 0, z: 0 };
  const from = { x: 0, y: 0, z: 0 };
  const normal = { x: 0, y: 1, z: 0 };
  const info = { source: 'squad', headshot: false, dir, point, weaponId: '', who: '' };
  const trace = { from, to: point, kind: 'none', normal: null, headshot: false, weaponId: '', source: 'squad', who: '', index: 0 };
  const rng = () => (ctx.rng ? ctx.rng() : Math.random());

  function newTally() {
    return { shots: 0, hits: 0, kills: 0, damage: 0, cone: 0, mate: 0, held: 0, spared: 0, bursts: 0, reloads: 0 };
  }

  function muster(whos) {
    guns.length = 0;
    for (let i = 0; i < whos.length; i++) {
      const id = GUNS[whos[i].id] || 'rifle';
      guns.push({
        who: whos[i].id, gun: id, def: S.guns[id], mag: S.guns[id].mag, reloading: 0, target: null, targetId: -1, rule: 0,
        react: 0, wait: 0, burst: 0, scanIn: 0, idle: 0, fired: Infinity, fires: false, pitch: 0, tally: newTally(),
      });
    }
    reset();
  }

  function reset() {
    for (let i = 0; i < guns.length; i++) {
      const g = guns[i];
      g.mag = g.def.mag;
      g.reloading = 0;
      g.target = null;
      g.targetId = -1;
      g.rule = 0;
      g.react = 0;
      g.wait = 0;
      g.burst = 0;
      g.scanIn = (F.scan * (i + 1)) / (guns.length + 1);   // not everybody looks in the same step
      g.idle = 0;
      g.fired = Infinity;
      g.fires = false;
      g.pitch = 0;
    }
  }

  /** What the rules need of the player, read now. */
  function readHuman() {
    const p = host.squad[0];
    human.x = p.pos.x;
    human.z = p.pos.z;
    human.yaw = p.yaw;
    human.alive = p.alive !== false;
    human.down = !!p.downed;
    const w = ctx.weapons;
    human.reloading = !!(w && w.current && w.current.reloading);
    const film = host.part('film');
    human.shuts = !!film && film.indoors;
    return human;
  }

  /** Metres above the ground at which a round is aimed: the chest, or the middle of what shows of one that stands in the ground. */
  const chestOf = (z) => (z.mind && z.mind.depth > 0 ? z.bodyTop * CHEST_SUNK : z.height * CHEST);

  /** Has this one a survivor by the legs (src/campaign/special/mole.js). */
  function grips(z) {
    if (!z.mind) return false;
    const brains = ctx.zombieBrains;
    const g = brains && brains.mole ? brains.mole.grip : null;
    return g !== null && g !== undefined && g.z === z;
  }

  /** The ray from a body's shoulder to an infected's chest: origin, dir; returns its metres. */
  function lineTo(b, z, sideways, up) {
    origin.x = b.pos.x;
    origin.y = b.pos.y + GUN_HEIGHT;
    origin.z = b.pos.z;
    let tx = z.pos.x - origin.x;
    const ty = z.pos.y + chestOf(z) + up - origin.y;
    let tz = z.pos.z - origin.z;
    if (sideways !== 0) {
      const flat = Math.hypot(tx, tz) || 1;
      const sx = (-tz / flat) * sideways;
      const sz = (tx / flat) * sideways;
      tx += sx;
      tz += sz;
    }
    const d = Math.sqrt(tx * tx + ty * ty + tz * tz) || 1;
    dir.x = tx / d;
    dir.y = ty / d;
    dir.z = tz / d;
    return d;
  }

  /**
   * The side on which a round at z that misses passes it, `by` metres from its middle: `side`, but at one of the
   * journey's own the other one when somebody stands there. Whom the Mole has, or had a moment ago, is a metre
   * from it, and the round would go through them.
   */
  function sideOf(b, z, side, by) {
    if (!z.mind) return side;
    const tx = z.pos.x - b.pos.x;
    const tz = z.pos.z - b.pos.z;
    const flat = Math.hypot(tx, tz) || 1;
    const free = (s) => {
      const x = z.pos.x - (tz / flat) * s * by;
      const zz = z.pos.z + (tx / flat) * s * by;
      const on = MISS_REACH / flat;
      return lineClear(F.clear, b.pos.x, b.pos.z, b.pos.x + (x - b.pos.x) * on, b.pos.z + (zz - b.pos.z) * on, host.squad, b);
    };
    return free(side) || !free(-side) ? side : -side;
  }

  /** Nothing of the world stands between the gun and the chest. */
  function sees(b, z) {
    const d = lineTo(b, z, 0, 0);
    const world = ctx.world;
    if (!world || !world.raycast) return true;
    const hit = world.raycast(origin, dir, d);
    return !hit || hit.dist >= d - SEEN_SPARE;
  }

  /**
   * The first infected on the line from a body's gun to its target's chest, when it is one no
   * round may strike: one that sleeps (nobody wakes it with a round), one that is to be left
   * alone (isShy() in src/minds.js: the journey's own infected), or one that is the player's own. null when the line is free of such a one. (The target itself is neither by
   * the time this is asked.) `human` is read anew.
   */
  function barred(b, z) {
    const d = lineTo(b, z, 0, 0);
    const first = ctx.zombies.raycast(origin, dir, d + PAST);
    if (!first) return null;
    const o = first.zombie;
    return o.dormant || isShy(o) || owned(readHuman(), o) ? o : null;
  }

  /** The Gong-Beater has rung: it is not to be left alone any more, and the player's auto-fire will not fire at it. */
  const rang = (z) => sparesTrigger(z) && !isShy(z);

  /**
   * An infected at a companion is nobody's own, wherever the player aims; nor is one that has a survivor by the
   * legs, nor the one that has rung.
   */
  function nobodys(z) {
    return grips(z) || rang(z) || atMate(S, host.squad, z.prey, z.pos.x, z.pos.z);
  }

  /** Is an infected the player's own now: in their aim, and not at a companion. */
  function owned(who, z) {
    return leftToHuman(S, who, z.pos.x, z.pos.z) && !nobodys(z);
  }

  function describe(z, squad) {
    it.x = z.pos.x;
    it.z = z.pos.z;
    it.asleep = !!z.dormant;
    it.hunts = z.prey === 0 || z.prey === undefined;
    it.strikes = z.state === 'attack' || z.state === 'special';
    it.spits = !!(z.def && z.def.spit);
    it.snuffs = z.type === 'snuffer';
    it.onDowned = false;
    it.onMate = atMate(S, squad, z.prey, z.pos.x, z.pos.z);
    it.grips = grips(z);
    it.rang = rang(z);
    const prey = z.prey > 0 ? squad[z.prey] : squad[0];
    if (prey && prey.downed && prey.alive !== false) {
      it.onDowned = Math.hypot(z.pos.x - prey.pos.x, z.pos.z - prey.pos.z) <= F.onDowned;
    }
    return it;
  }

  /** One look for a target: the first of the order that it may shoot, has a free line to and sees. */
  function look(g, b) {
    const squad = host.squad;
    const list = ctx.zombies ? ctx.zombies.list : null;
    g.target = null;
    g.rule = 0;
    if (!list) return;
    readHuman();
    me.x = b.pos.x;
    me.z = b.pos.z;
    me.reach = reachOf(S, g.def);
    let n = 0;
    for (let i = 0; i < list.length; i++) {
      const z = list[i];
      if (!z.alive || z.dormant || isShy(z)) continue;
      const rule = ruleOf(S, me, human, describe(z, squad));
      if (rule === 0) continue;
      if (n === seen.length) seen.push({ z: null, rule: 0, key: 0, tried: false });
      const c = seen[n++];
      c.z = z;
      c.rule = rule;
      c.key = it.rang ? -1 : rule === 1 ? Math.hypot(z.pos.x - human.x, z.pos.z - human.z) : Math.hypot(z.pos.x - me.x, z.pos.z - me.z);
      if (z.id === g.targetId) c.key = c.key * KEEP - KEEP_BY;
      if (it.grips) c.key = -Infinity;
      c.tried = false;
    }
    let rays = 0;
    while (rays < F.rays) {
      let best = null;
      for (let i = 0; i < n; i++) {
        const c = seen[i];
        if (c.tried) continue;
        if (best === null || c.rule < best.rule || (c.rule === best.rule && c.key < best.key)) best = c;
      }
      if (best === null) break;
      best.tried = true;
      const z = best.z;
      if (!lineClear(F.clear, me.x, me.z, z.pos.x, z.pos.z, squad, b)) continue;
      rays += 1;
      if (!sees(b, z)) continue;
      g.target = z;
      g.targetId = z.id;
      g.rule = best.rule;
      break;
    }
    for (let i = 0; i < n; i++) seen[i].z = null;            // no record of the horde is held from look to look
  }

  function drop(g) {
    g.target = null;
    g.rule = 0;
    g.scanIn = 0;
  }

  function startReload(g, b, i) {
    g.reloading = g.def.reload;
    g.burst = 0;
    g.tally.reloads += 1;
    let pressed = false;
    const list = ctx.zombies ? ctx.zombies.list : null;
    if (list) {
      for (let k = 0; k < list.length && !pressed; k++) {
        const z = list[k];
        pressed = z.alive && !z.dormant && !isShy(z) && Math.hypot(z.pos.x - b.pos.x, z.pos.z - b.pos.z) <= F.threat;
      }
    }
    events.emit('campaign:squad:reload', {
      who: g.who, index: i, gun: g.gun, seconds: g.def.reload, pressed, x: b.pos.x, y: b.pos.y + GUN_HEIGHT, z: b.pos.z,
    });
  }

  function think(i, dt, able) {
    const g = guns[i];
    const b = host.squad[i + 1];
    g.fires = false;
    g.fired += dt;
    if (g.wait > 0) g.wait -= dt;
    if (g.react > 0) g.react -= dt;
    if (g.reloading > 0) {
      g.reloading -= dt;
      if (g.reloading <= 0) { g.reloading = 0; g.mag = g.def.mag; }
    }
    if (!able) {
      g.target = null;
      g.rule = 0;
      g.burst = 0;
      g.idle = 0;
      return g;
    }
    // The horde hands a record out again: the id tells whether it is still the one that was chosen.
    const t = g.target;
    if (t && (!t.alive || t.dormant || isShy(t) || t.id !== g.targetId)) drop(g);
    g.scanIn -= dt;
    if (g.scanIn <= 0) {
      g.scanIn = F.scan;
      const had = g.target ? g.targetId : -1;
      look(g, b);
      if (g.target && g.targetId !== had) g.react = S.reaction;
      if (!g.target) g.targetId = -1;
    }
    if (g.target) {
      g.idle = 0;
      const z = g.target;
      g.pitch = Math.atan2(z.pos.y + chestOf(z) - (b.pos.y + GUN_HEIGHT), Math.hypot(z.pos.x - b.pos.x, z.pos.z - b.pos.z) || 1);
    } else {
      // A burst that lost its target is over; and with nobody to shoot a magazine under half is changed.
      if (g.burst > 0) { g.burst = 0; if (g.wait < g.def.rest[0]) g.wait = g.def.rest[0]; }
      g.idle += dt;
      if (g.idle >= F.topUp && g.reloading === 0 && g.mag < g.def.mag / 2) startReload(g, b, i);
    }
    return g;
  }

  function trigger(i, steady, up) {
    const g = guns[i];
    g.fires = false;
    const z = g.target;
    if (!z || g.reloading > 0 || g.react > SOON || g.wait > SOON || !steady || !up) return false;
    if (g.mag <= 0) { startReload(g, host.squad[i + 1], i); return false; }
    const b = host.squad[i + 1];
    if (!z.alive || z.dormant || isShy(z) || z.id !== g.targetId) { drop(g); return false; }
    // Everything is looked at again at the round's own moment: the player may have turned to it ...
    readHuman();
    if (owned(human, z)) { drop(g); return false; }
    if (Math.hypot(z.pos.x - b.pos.x, z.pos.z - b.pos.z) > reachOf(S, g.def)) { drop(g); return false; }
    // ... somebody may have stepped into the line: the round is held back ...
    if (!lineClear(F.clear, b.pos.x, b.pos.z, z.pos.x, z.pos.z, host.squad, b)) {
      g.tally.held += 1;
      g.wait = F.hold;
      g.scanIn = 0;
      return false;
    }
    // ... a wall may stand between by now ...
    if (!sees(b, z)) { drop(g); return false; }
    // ... and the first body on the line, which is the one a round harms, may be one that
    // sleeps or one that is the player's own: the round is held back for it as well.
    if (barred(b, z)) { g.tally.spared += 1; g.wait = F.hold; g.scanIn = 0; return false; }
    g.fires = true;
    return true;
  }

  function shoot(i, muzzle) {
    const g = guns[i];
    const z = g.target;
    const b = host.squad[i + 1];
    g.fires = false;
    if (!z || !b) return;
    // Between trigger() and here the rounds of the others in this step have left: one of them may
    // have felled the body that stood first on this line, and what stands first now is looked at.
    if (barred(b, z)) { g.tally.spared += 1; g.wait = F.hold; g.scanIn = 0; return; }
    const def = g.def;
    let began = true;
    if (def.burst) {
      began = g.burst <= 0;
      if (began) g.burst = def.burst[0] + Math.floor(rng() * (def.burst[1] - def.burst[0] + 1));
    }
    const shots = def.burst ? Math.min(g.burst, g.mag) : 1;
    g.mag -= 1;
    g.fired = 0;
    const t = g.tally;
    t.shots += 1;
    // In the player's aim, a body at a companion is nobody's own: such a round is counted apart.
    const aimed = leftToHuman(S, readHuman(), z.pos.x, z.pos.z);
    let free = aimed && nobodys(z);
    let own = aimed && !free;
    const metres = Math.hypot(z.pos.x - b.pos.x, z.pos.z - b.pos.z);
    const struck = rng() < hitChance(S.hit, metres);
    const targetId = z.id;
    const world = ctx.world;
    trace.kind = 'none';
    trace.normal = null;
    if (struck) {
      const d = lineTo(b, z, 0, 0);
      const zh = ctx.zombies.raycast(origin, dir, d + PAST);
      const body = zh ? zh.zombie : null;
      const far = zh ? zh.dist : d + 2;
      if (zh) { point.x = zh.point.x; point.y = zh.point.y; point.z = zh.point.z; }
      const wh = world && world.raycast ? world.raycast(origin, dir, far) : null;
      if (wh && wh.dist < far) {
        point.x = wh.point.x; point.y = wh.point.y; point.z = wh.point.z;
        normal.x = wh.normal.x; normal.y = wh.normal.y; normal.z = wh.normal.z;
        trace.kind = 'world';
        trace.normal = normal;
      } else if (body) {
        trace.kind = 'zombie';
        // The count goes by the body struck as well as by the target (brief section 6, row 10).
        if (body !== z && leftToHuman(S, human, body.pos.x, body.pos.z)) { if (nobodys(body)) free = true; else own = true; }
        const amount = roundDamage(def, far) * S.damageMul;
        const had = body.health;
        info.weaponId = g.gun;
        info.who = g.who;
        const killed = ctx.zombies.damage(body, amount, info).killed;
        t.hits += 1;
        t.damage += Math.min(amount, had > 0 ? had : 0);
        if (killed) t.kills += 1;
      } else {
        point.x = origin.x + dir.x * d; point.y = origin.y + dir.y * d; point.z = origin.z + dir.z * d;
      }
    } else {
      // Beside the body, to one side and then the other, and into whatever stands behind.
      const by = z.radius + MISS[0] + (MISS[1] - MISS[0]) * ((t.shots * 0.37) % 1);
      lineTo(b, z, sideOf(b, z, t.shots % 2 === 0 ? 1 : -1, by) * by, 0.1);
      const wh = world && world.raycast ? world.raycast(origin, dir, MISS_REACH) : null;
      if (wh) {
        point.x = wh.point.x; point.y = wh.point.y; point.z = wh.point.z;
        normal.x = wh.normal.x; normal.y = wh.normal.y; normal.z = wh.normal.z;
        trace.kind = 'world';
        trace.normal = normal;
      } else {
        point.x = origin.x + dir.x * MISS_REACH; point.y = origin.y + dir.y * MISS_REACH; point.z = origin.z + dir.z * MISS_REACH;
      }
    }
    if (own) t.cone += 1;
    else if (free) t.mate += 1;
    if (muzzle) { from.x = muzzle.x; from.y = muzzle.y; from.z = muzzle.z; } else { from.x = origin.x + dir.x * 0.6; from.y = origin.y + dir.y * 0.6; from.z = origin.z + dir.z * 0.6; }
    if (began) {
      t.bursts += 1;
      events.emit('campaign:squad:fire', { who: g.who, index: i, gun: g.gun, shots, target: targetId, x: from.x, y: from.y, z: from.z });
    }
    trace.weaponId = g.gun;
    trace.who = g.who;
    trace.index = i;
    events.emit('weapon:trace', trace);

    // The gun's own clock: the next round of a burst, the rest after it, or the next shot.
    if (def.burst) {
      g.burst -= 1;
      if (g.burst > 0 && g.mag > 0) g.wait = def.interval;
      else { g.burst = 0; g.wait = def.rest[0] + rng() * (def.rest[1] - def.rest[0]); }
    } else {
      g.wait = def.interval;
    }
    if (g.target && (!g.target.alive || g.target.id !== targetId)) drop(g);
    if (g.mag <= 0) startReload(g, b, i);
  }

  return {
    muster, reset, think, trigger, shoot,
    of: (i) => guns[i] || null,
    tallyOf: (i) => (guns[i] ? { ...guns[i].tally } : newTally()),
    get count() { return guns.length; },
  };
}
