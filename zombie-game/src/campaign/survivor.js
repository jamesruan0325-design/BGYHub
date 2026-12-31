// A part of a campaign run (src/campaign/index.js): the rules the player lives by on the road
// (design 6.1, 6.2). It wires the pure rules of src/campaign/survivors.js to the player's body:
//
//   health    regeneration stops at rules.regenCap (25) while a run is on
//   medicine  one box is carried. The heal control (input.state.heal: F, and the touch button a
//             later stage draws) held for box.time seconds gives box.heal health. Letting go
//             starts it again from nothing. It needs health below the most, and it never starts
//             by itself. Whom it began for (the player, or the hurt companion under the aim) has
//             it to the end
//   down      a blow that would kill stops at 1 health and the player goes down: alive, crawling
//             (rules.crawlSpeed), the pistol only (src/weapons.js), the eye low (rules.downEye).
//             A bar runs out: rules.downBars, the first time, the second, every later time. A
//             hit taken while down costs rules.downHitCost seconds of it
//   alone     a downed player may use their own box, by the same hold, and stands with
//             rules.liftHealth. The gun that was in the hand is in the hand again (src/weapons.js)
//   standing up clears a space (owner's decision D-5): every infected that is awake within
//             rules.stand.shove metres is moved rules.stand.push metres straight away from the
//             player, stopping at whatever stands in its way, and does not strike for
//             rules.stand.calm seconds; the player takes no harm for rules.stand.grace seconds
//   in reach  while the player is down, the nearest medicine box that lies where a crawl gets to
//             in the time left on the bar (D-6): the metres are those of the way, read from the
//             human's own path field, never the straight line through a wall
//   giving up down, with no box carried, none in reach and nobody standing who could lift: the
//             use control held rules.giveUpTime seconds ends the try at once. Letting go empties
//             the ring, and so does a pause. In every other case the use control does nothing on
//             the ground
//   dead      the bar is empty: the player dies, and the chapter has failed
//
// Health itself stays where it always was, in src/player.js: the rules work on a record that is
// brought up to date from the body at every step. What the mode sets on the player (regenCap,
// floor, crawlSpeed, downEye, downed, and damage(), which the mode stands in front of for the
// seconds of grace) is given back in leave(), on every way out of a run.
//
// What leaves this part (src/events.js): 'campaign:down', 'campaign:downhit', 'campaign:stand',
// 'campaign:dead', 'campaign:heal', 'campaign:giveup'; snapshot(), which campaign.snapshot()
// carries as `survivor`; and at the end of a run `downs` in its result. Nothing is drawn or
// sounded here.
import { CONFIG } from '../config.js';
import { resolveCircleAABB } from '../mathutil.js';
import { createSurvivorRules } from './survivors.js';

const PUSH_STEP = 0.1;         // metres: a shoved body travels in steps this long, each tried against the world
const TRACE_STEP = 0.5;        // metres between two points of the way from a box to the player

/**
 * @param {object} ctx   the shared context (events, player, weapons, input)
 * @param {object} host  the frame of the run (src/campaign/index.js)
 * @returns the part {name: 'survivor', enter, leave, step, end, snapshot} and, for the parts that
 *   work with it:
 *     boxes        medicine boxes carried now;  carry: the most that can be
 *     takeBox()    one more box, if there is room: true when it was taken
 *     down         true while the player is on the ground
 *     downs        times the player went down in this run (the result's count)
 *     store()      what a checkpoint keeps of the survivors: [{id, health, downs, boxes, dead}]
 *     held         down: the id of the gun that was in the hand on going down; null on the feet
 *     records      the records the rules work on (src/campaign/survivors.js), the human's first;
 *                  beside a squad that can be harmed, the companions' after it (the squad's part
 *                  keeps them: src/campaign/squadlife.js), so that a box finds whom it is for,
 *                  giving up is offered only with nobody on their feet, and a squad that is on
 *                  the ground to the last one has lost the try
 *     boxFor       null, or the id of the companion the player's box would be used on now (while it
 *                  is being held: the one it is held for)
 *     boxWaits     the player is down with a box while a companion is on their feet: the rules
 *                  refuse the box then (their hand is the way up), and no control offers it
 *     healing      a box is being used now
 *     lost         null, or why the try was lost: 'bar' (the bar ran out), 'giveup', 'allDown'
 *     lifted()     somebody else's hand puts the player on their feet, with rules.liftHealth
 *                  and what standing up brings (the space, the grace): true when it did. The own
 *                  box does the same by itself
 *   Snapshot `survivor`: {health, regenCap, down, dead, bar, barMax, nextBar, downs, boxes, carry,
 *   healing, heal, lastDown, grace, reach}. grace: seconds left in which nothing harms the
 *   player. reach: null on the feet; on the ground {box, giveUp}:
 *     box      null, or {x, z, metres, bearing}: the nearest lying medicine box whose way fits
 *              rules.crawlSpeed times the seconds left on the bar times rules.reachShare, the
 *              metres of that way, and which way to crawl as the yaw of a view that looks there
 *              (the measure of player.yaw): straight at the box where the ground between is
 *              open, else at the farthest point of the way that is. null as well while there is
 *              no room for another box: the one carried is the way up
 *     giveUp   {offered, ring}: giving up is offered; 0 to 1 of the hold on the use control
 */
export function createSurvivor(ctx, host) {
  const R = CONFIG.campaign.rules;
  const rules = createSurvivorRules(R);
  const events = ctx.events;
  const player = ctx.player;
  const me = rules.makeSurvivor({ id: 'human', human: true });
  const list = [me];            // everybody the rules know: the player, then the companions that can be harmed
  const own = [me];             // the player alone: what a checkpoint keeps, and whose bar this part runs

  let on = false;               // a run is on: the player's fields are the mode's
  let downs = 0;                // times down in this run
  let lastDown = null;          // the last going down: {count, time, bar, zone, metres, state}
  let healing = false;          // the heal control is held and a box is being used
  let progress = 0;             // 0 to 1 of that hold
  let refused = false;          // the control is held and there is nothing to use: said once
  let dead = false;             // the bar has run out
  let ending = false;           // the death in progress is this part's own
  let held = null;              // down: the id of the gun that was in the hand on going down
  let grace = 0;                // seconds left in which nothing harms the player
  let bodyDamage = null;        // the player's own damage(), while this part stands in front of it
  const pushed = [];            // the infected a standing-up has shoved, still travelling: {z, ux, uz, left}
  let box = null;               // down: the box in reach, {x, z, metres, bearing}, or null
  let lookIn = 0;               // seconds until the next look for one
  let lookedWith = 0;           // boxes carried at the last look
  let offered = false;          // down: giving up is offered
  let giving = 0;               // seconds the use control has been held for it
  let boxFor = null;            // the id of the companion the player's box would go to now
  let boxWaits = false;         // down with a box that is nobody's to use now: somebody on their feet is the way up
  let healFor = null;           // the id of the companion the box in work is for; null: the player
  let lostWhy = null;           // why the try was lost
  const probe = { x: 0, z: 0 };
  const dir = { x: 0, z: 0 };

  const director = () => {
    const road = host.part('road');
    return road && road.director ? (road.director.resting ? 'rest' : road.director.state) : null;
  };

  /** The record follows the body: regeneration and blows happen in src/player.js. */
  function mirror() {
    me.x = player.pos.x;
    me.z = player.pos.z;
    me.yaw = player.yaw;
    me.health = player.health;
    me.maxHealth = player.maxHealth;
  }

  /**
   * player.floor: called by the player's damage() for the blow that is cut short at 1 health and
   * for every blow after it. The first puts the player down; the later ones cost bar.
   */
  function floor() {
    if (!on || dead) return;
    mirror();
    if (!me.down) {
      if (!rules.goDown(me)) return;
      // The guns put this one away for the pistol; it is the one in the hand again on standing.
      held = ctx.weapons && ctx.weapons.current ? ctx.weapons.current.id : null;
      player.downed = true;
      downs += 1;
      healing = false;
      progress = 0;
      const run = host.run;
      lastDown = { count: downs, time: run.time, bar: me.bar, zone: run.zone, metres: run.metres, state: director() };
      // What is in reach is known from the first frame on the ground: no view says "none" for a beat.
      look();
      events.emit('campaign:down', { ...lastDown, x: player.pos.x, z: player.pos.z, boxes: me.boxes });
    } else {
      const cost = rules.hitWhileDown(me);
      events.emit('campaign:downhit', { cost, bar: me.bar });
    }
  }

  /**
   * player.damage while a run is on: for the seconds of grace after standing up nothing harms
   * the player, whatever it is (a blow, a glob, a blast); at every other time it is the body's own.
   */
  function shielded(amount, sourcePos, kind) {
    if (grace > 0) return 0;
    const bus = host.part('bus');
    if (bus && bus.safe) return 0;             // the player is in (src/campaign/bus.js)
    return bodyDamage.call(player, amount, sourcePos, kind);
  }

  function enter() {
    on = true;
    downs = 0;
    lastDown = null;
    healing = false;
    progress = 0;
    refused = false;
    dead = false;
    ending = false;
    held = null;
    grace = 0;
    pushed.length = 0;
    box = null;
    lookIn = 0;
    offered = false;
    giving = 0;
    boxFor = null;
    boxWaits = false;
    healFor = null;
    lostWhy = null;
    Object.assign(me, rules.makeSurvivor({ id: 'human', human: true }));
    // The companions' records stand beside the player's while they can be harmed.
    list.length = 1;
    const squad = host.part('squad');
    if (squad && typeof squad.records === 'function') for (const r of squad.records()) list.push(r);
    // A start at a checkpoint: what was carried there, on the feet (also when it was written
    // from the ground, D-3), with at least resumeHealth beyond the chapter's start (D-2) and
    // with full health at the start itself. The bar's step is the stored one. The guns are the
    // stored ones, loaded beyond the chapter's start (E-4): the checkpoint part says with what.
    const checkpoint = host.part('checkpoint');
    const resume = checkpoint ? checkpoint.resume : null;
    if (resume) {
      rules.restore(own, resume.survivors, checkpoint.beyond ? R.resumeHealth : Infinity);
      player.health = me.health;
      if (ctx.weapons && typeof ctx.weapons.restore === 'function') ctx.weapons.restore(checkpoint.armed || resume.weapons);
      downs = resume.tally ? resume.tally.downs : 0;
    } else if (checkpoint && checkpoint.kit) {
      // The beginning of a chapter that is not begun with the pistol alone.
      me.boxes = Math.min(me.carry, checkpoint.kit.boxes);
      if (ctx.weapons && typeof ctx.weapons.restore === 'function') ctx.weapons.restore(checkpoint.armed);
    }
    player.regenCap = R.regenCap;
    player.floor = floor;
    player.crawlSpeed = R.crawlSpeed;
    player.downEye = R.downEye;
    player.downed = false;
    // A run started over without being left (a retry) finds the part in front of damage() already.
    if (player.damage !== shielded && typeof player.damage === 'function') { bodyDamage = player.damage; player.damage = shielded; }
    mirror();
  }

  /** Every way out of a run comes through here: the player is the wave game's again. */
  function leave() {
    on = false;
    healing = false;
    progress = 0;
    grace = 0;
    pushed.length = 0;
    box = null;
    offered = false;
    giving = 0;
    boxFor = null;
    boxWaits = false;
    healFor = null;
    list.length = 1;
    const P = ctx.config.player;
    player.regenCap = P.regenCap;
    player.floor = null;
    player.crawlSpeed = 0;
    player.downEye = 0;
    player.downed = false;
    if (player.damage === shielded) { player.damage = bodyDamage; bodyDamage = null; }
  }

  // ---- standing up clears a space (D-5) ----

  /** True when a body of that record could stand at (x, z): inside the world and in nothing solid. */
  function standsFree(z, x, zz) {
    const world = ctx.world;
    if (!world) return true;
    const r = z.radius;
    const b = world.bounds;
    if (b && (x < b.minX + r || x > b.maxX - r || zz < b.minZ + r || zz > b.maxZ - r)) return false;
    const cols = world.colliders;
    if (!cols) return true;
    for (let i = 0; i < cols.length; i++) {
      const c = cols[i];
      // What stops a body is what stops it in its own step (src/zombies.js, settle()).
      if (!c.solid || c.active === false || c.minY >= z.height || c.maxY <= 0.05) continue;
      if (x + r <= c.minX || x - r >= c.maxX || zz + r <= c.minZ || zz - r >= c.maxZ) continue;
      probe.x = x;
      probe.z = zz;
      if (resolveCircleAABB(probe, r, c)) return false;
    }
    return true;
  }

  /** Moves a shoved body up to `metres` along its line, a short step at a time; false when it has met something. */
  function travel(p, metres) {
    const z = p.z;
    const nav = ctx.nav;
    const walkable = nav && typeof nav.isWalkable === 'function' ? nav : null;
    while (metres > 1e-9) {
      const d = Math.min(PUSH_STEP, metres);
      const x = z.pos.x + p.ux * d;
      const zz = z.pos.z + p.uz * d;
      // Not into a solid, and not off the ground bodies walk on from a place that is on it.
      if (!standsFree(z, x, zz)) return false;
      if (walkable && walkable.isWalkable(z.pos.x, z.pos.z) && !walkable.isWalkable(x, zz)) return false;
      z.pos.x = x;
      z.pos.z = zz;
      metres -= d;
      p.left -= d;
    }
    return true;
  }

  /** The shoved travel on: `push` metres in `glide` seconds, each until it has arrived or met something. */
  function glide(dt) {
    const S = R.stand;
    const metres = S.glide > 0 ? (S.push * dt) / S.glide : Infinity;
    for (let i = pushed.length - 1; i >= 0; i--) {
      const p = pushed[i];
      if (!p.z.alive || !travel(p, Math.min(p.left, metres)) || p.left <= 1e-9) pushed.splice(i, 1);
    }
  }

  /**
   * Every infected that is awake within `shove` metres is pushed straight away from the player
   * and kept from striking for `calm` seconds. Returns how many.
   * It is cut short the way a blow cuts it short (src/zombies.js, damage(): the stagger), so a
   * swing or a spit in its wind-up does not land, and its own clocks for the next one are held
   * back. Bodies that cannot be staggered at all (the big ones, which the prologue does not
   * have) only wait.
   */
  function clearSpace() {
    const S = R.stand;
    pushed.length = 0;
    const horde = ctx.zombies && Array.isArray(ctx.zombies.list) ? ctx.zombies.list : [];
    const px = player.pos.x;
    const pz = player.pos.z;
    let n = 0;
    for (const z of horde) {
      // (One with a brain of its own stands where its brain puts it: src/minds.js.)
      if (!z.alive || z.dormant || z.mind) continue;
      const dx = z.pos.x - px;
      const dz = z.pos.z - pz;
      const d = Math.hypot(dx, dz);
      if (d > S.shove) continue;
      // One that stands on the very spot goes the way the player looks.
      const ux = d > 1e-4 ? dx / d : -Math.sin(player.yaw);
      const uz = d > 1e-4 ? dz / d : -Math.cos(player.yaw);
      if (z.state !== 'rising' && z.def && z.def.staggerChance > 0) {
        z.state = 'stagger';
        z.stateT = 0;
        z.sub = 0;
        z.acting = false;
        z.flinch = 1;
      }
      for (const clock of ['atkCd', 'spitCd', 'chargeCd', 'slamCd']) if (!(z[clock] > S.calm)) z[clock] = S.calm;
      pushed.push({ z, ux, uz, left: S.push });
      n += 1;
    }
    return n;
  }

  /** On the feet again, by the own box or by a lift: the space, the grace, and the word of it. */
  function standUp(by) {
    player.downed = false;
    held = null;
    box = null;
    offered = false;
    giving = 0;
    grace = R.stand.grace;
    const shoved = clearSpace();
    events.emit('campaign:stand', { health: player.health, by, boxes: me.boxes, time: host.run.time, shoved, grace });
  }

  // ---- down and alone without a box (D-6) ----

  /**
   * Which way to crawl to a thing that lies `metres` of the way off: the human's own path field
   * leads from the thing to the player, so the way is walked from the thing, and the answer is
   * the first of its points, counted from the thing, that the player can crawl straight to.
   */
  function wayTo(thing, metres) {
    const nav = ctx.nav;
    const px = player.pos.x;
    const pz = player.pos.z;
    let tx = thing.x;
    let tz = thing.z;
    let x = thing.x;
    let z = thing.z;
    for (let i = 0, n = Math.ceil(metres / TRACE_STEP) + 8; i < n; i++) {
      if (nav.hasLineOfSight(px, pz, x, z)) { tx = x; tz = z; break; }
      if (!nav.sampleDir(x, z, dir) || (dir.x === 0 && dir.z === 0)) break;
      x += dir.x * TRACE_STEP;
      z += dir.z * TRACE_STEP;
      tx = x;
      tz = z;
      if (Math.hypot(x - px, z - pz) <= TRACE_STEP) break;
    }
    return Math.atan2(-(tx - px), -(tz - pz));
  }

  /**
   * The nearest lying medicine box the crawl can reach in the time left on the bar, and whether
   * giving up is offered. The metres are read from the human's path field as it stands (the
   * frame keeps it; nothing is built here, so it costs the path fields nothing).
   */
  function look() {
    lookIn = R.reachBeat;
    lookedWith = me.boxes;
    box = null;
    const items = host.part('items');
    const nav = ctx.nav;
    if (me.down && items && me.boxes < me.carry && nav && typeof nav.distanceTo === 'function') {
      const budget = R.crawlSpeed * me.bar * R.reachShare;
      let best = null;
      let least = Infinity;
      for (const t of items.lying) {
        // The way is never shorter than the straight line: what that rules out is not asked.
        if (t.kind !== 'box' || Math.hypot(t.x - player.pos.x, t.z - player.pos.z) > budget) continue;
        const metres = nav.distanceTo(t.x, t.z);
        if (metres <= budget && metres < least) { best = t; least = metres; }
      }
      if (best) box = { x: best.x, z: best.z, metres: least, bearing: wayTo(best, least) };
    }
    offer();
  }

  /** Giving up is offered to a player who is down with no box carried, none in reach and nobody standing. */
  function offer() {
    offered = me.down && me.boxes <= 0 && box === null && rules.alone(me, list);
  }

  /** The use control on the ground: held for giveUpTime while giving up is offered, it ends the try. */
  function giveUp(dt) {
    const held = offered && !!(ctx.input && ctx.input.state && ctx.input.state.use);
    if (!held) { giving = 0; return false; }
    giving += dt;
    if (giving < R.giveUpTime - 1e-9) return false;
    // The reach is worked out once a beat, and a try is not ended on a look that may be a second
    // old: in the step the ring would be full the player's reach is looked at again, and a box
    // that has come into it since (laid by the director, or lying where the crawl now leads)
    // takes the offer back and empties the ring.
    look();
    if (!offered) { giving = 0; return false; }
    giving = R.giveUpTime;
    events.emit('campaign:giveup', {});
    die('giveup');
    return true;
  }

  function cancel() {
    if (!healing) return;
    healing = false;
    progress = 0;
    rules.stop(me);
    events.emit('campaign:heal', { phase: 'cancel' });
  }

  /** The box has been used: the record has its health already, the body gets it now. */
  function used(result) {
    healing = false;
    progress = 0;
    refused = true;             // the control is still held: that asks for nothing more until it is let go
    if (result.target !== me) {
      // The box was for a companion under the aim: the squad's part gives their body what the
      // record has, and says who gave whom.
      healFor = null;
      const squad = host.part('squad');
      if (squad && squad.life) squad.life.given(result.target, result);
      events.emit('campaign:heal', { phase: 'done', healed: result.healed, health: player.health, stood: false, boxes: me.boxes, bar: rules.barFor(me.downs), whom: result.target.id });
      return;
    }
    const before = player.health;
    if (result.stood) player.downed = false;
    // Through the player's own heal(), so that whoever shows or sounds a heal hears of it.
    if (me.health > before) player.heal(me.health - before);
    mirror();
    if (result.stood) standUp('box');
    events.emit('campaign:heal', { phase: 'done', healed: player.health - before, health: player.health, stood: result.stood, boxes: me.boxes, bar: result.bar });
  }

  function medicine(dt) {
    const held = !!(ctx.input && ctx.input.state && ctx.input.state.heal) && player.alive;
    if (!held) { cancel(); refused = false; return; }
    const hold = rules.work(me, 'box', list, dt);
    if (!hold.target) {
      // Nothing to use, or nothing to heal: said once for each press, for whoever shows it.
      cancel();
      if (!refused) {
        refused = true;
        // ('wait': on the ground with somebody on their feet, the box is not the way up: they are.)
        events.emit('campaign:heal', { phase: 'refused', why: me.boxes <= 0 ? 'none' : me.down && list.length > 1 ? 'wait' : 'full' });
      }
      return;
    }
    const whom = hold.target === me ? null : hold.target.id;
    // The one it was held for cannot take it any more: the hold has begun again, for another.
    if (healing && whom !== healFor) { healing = false; events.emit('campaign:heal', { phase: 'cancel' }); }
    if (!healing) {
      healing = true;
      healFor = whom;
      events.emit('campaign:heal', whom ? { phase: 'start', seconds: R.box.time, down: me.down, whom } : { phase: 'start', seconds: R.box.time, down: me.down });
    }
    progress = hold.progress;
    if (hold.done && hold.result) used(hold.result);
  }

  /**
   * The bar is empty, or the player gave up, or the whole squad is on the ground: the body dies
   * as any body does, and the chapter has failed. `why`: 'bar', 'giveup' or 'allDown'.
   */
  function die(why) {
    dead = true;
    ending = true;
    lostWhy = why;
    const said = { time: host.run.time, downs, zone: host.run.zone, metres: host.run.metres, state: lastDown ? lastDown.state : null };
    // (Said beside a squad only: a run of one tells its death as it always did.)
    if (list.length > 1) said.why = why;
    events.emit('campaign:dead', said);
    player.floor = null;
    grace = 0;
    player.damage(player.health + 1, null, 'bar');
    ending = false;
    host.fail();
  }

  function step(dt) {
    if (!on || dead) return;
    mirror();
    // (A hair of a second left over by the sum of the steps is no grace.)
    if (grace > 0) { grace -= dt; if (grace < 1e-9) grace = 0; }
    if (pushed.length) glide(dt);
    // The medicine before the bar: a hold that ends in this step stands the player up.
    medicine(dt);
    // Whom the box goes to now, for the prompt that names them (src/campaign/use.js): the one it is
    // being held for, else the one under the aim.
    if (list.length > 1) {
      const t = me.boxes > 0 && !me.down ? rules.heldFor(me) || rules.boxTarget(me, list) : null;
      boxFor = t && t !== me ? t.id : null;
      // On the ground the box is the way up only for one whom nobody can come to: until then the heal
      // control is refused ('wait' above), and whoever shows the control is told so.
      boxWaits = me.down && me.boxes > 0 && rules.boxTarget(me, list) === null;
    }
    if (!me.down) return;
    // The player's bar runs (the companions' run in the squad's part). The chapter fails by the
    // human's own bar, not by another record's; and when everybody is on the ground at once,
    // because nobody is left to lift anybody (H-4).
    rules.update(dt, own);
    if (me.dead) { die('bar'); return; }
    if (list.length > 1 && rules.failed(list) === 'allDown') { die('allDown'); return; }
    // The way to a box is asked once a beat (and when a box was taken or used: the answer has
    // changed); who carries one and who stands is known at every step.
    lookIn -= dt;
    if (lookIn <= 0 || me.boxes !== lookedWith) look();
    else offer();
    giveUp(dt);
  }

  // A ring in progress starts again from zero after a pause (design 6.6): so does this one.
  events.on('game:pause', () => { if (host.playing) giving = 0; });

  // With the floor in place nothing else kills in a run; if something does (a rule to come, a
  // tool), a dead player has failed the chapter all the same. The death comes out of the middle
  // of somebody's step, so the frame ends the run at the start of the next.
  events.on('player:died', () => {
    if (host.playing && !ending) host.endAtNextStep('failed');
  });

  function end(result) {
    result.downs = downs;
    // Beside a squad the result says why a try was lost.
    if (result.failed && list.length > 1) result.lost = lostWhy || 'other';
  }

  function snapshot() {
    return {
      health: player.health, regenCap: player.regenCap, down: me.down, dead,
      bar: me.down ? me.bar : 0, barMax: me.down ? me.barMax : 0, nextBar: rules.barFor(me.downs),
      downs, boxes: me.boxes, carry: me.carry,
      healing, heal: progress, lastDown: lastDown ? { ...lastDown } : null,
      grace,
      reach: me.down ? { box: box ? { ...box } : null, giveUp: { offered, ring: Math.min(1, giving / R.giveUpTime) } } : null,
    };
  }

  return {
    name: 'survivor',
    enter, leave, step, end, snapshot,
    takeBox: () => rules.takeBox(me),
    /** The player as a checkpoint keeps them. (The companions are the squad's part's: its store().) */
    store: () => { mirror(); return rules.store(own); },
    /**
     * A checkpoint is passed, and beside companions a checkpoint is a shelter: the next fall of
     * everybody, the player among them, has the first and longest bar. `downs`, what the result
     * counts, is as it was. A player who walks alone has no such rule: their falls go on counting
     * past a checkpoint, as they did before there were companions.
     */
    shelter() { if (on && list.length > 1) rules.shelter(list); },
    /**
     * Somebody lifts the player (a companion: src/campaign/squadlife.js): on the feet with at least
     * rules.liftHealth, and with what standing up brings. False when the player is not down.
     */
    lifted() {
      if (!on || dead || !me.down) return false;
      mirror();
      me.down = false;
      me.bar = 0;
      me.act = null;
      healing = false;
      progress = 0;
      if (player.health < R.liftHealth) player.heal(R.liftHealth - player.health);
      mirror();
      standUp('lift');
      return true;
    },
    get boxes() { return me.boxes; },
    get carry() { return me.carry; },
    get down() { return me.down; },
    get downs() { return downs; },
    /** The records the rules work on: the human's first, then the companions' while they can be harmed. */
    get records() { return list; },
    get boxFor() { return boxFor; },
    /** The heal control is held and a box is being used. */
    get healing() { return healing; },
    /** Down, a box in the pack, and somebody on their feet: the box is not used now (the heal control is refused). */
    get boxWaits() { return boxWaits; },
    get lost() { return lostWhy; },
    /** Down: the id of the gun that was in the hand when the player went down; else null. */
    get held() { return me.down ? held : null; },
  };
}
