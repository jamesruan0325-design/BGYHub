// The companions' share of the rules of harm (design 4.3 and 6; the owner's decisions H-1 to
// H-5), for the squad's part (src/campaign/squad.js), which makes one of these and asks it in
// every step. The rules themselves are src/campaign/survivors.js, the same that the player's
// wiring uses (src/campaign/survivor.js): a companion's record stands beside the player's in one
// list, so that a box finds whom it is for and "alone" means what it says.
//
//   harm        a companion's body (src/campaign/squadbody.js) takes rules.teammateDamageMul of
//               what reaches it. At 1 health it goes down with the player's bars (40, 25, 12 s), a
//               blow on the ground costs 1.5 s, an empty bar is death. On the ground it lies, crawls
//               toward the player and does not shoot (the squad's part moves and draws it)
//   a burst     an infected's burst harms every companion it reaches, as it does the player (the
//               page's own blast asks only the player): this module hears 'explosion' with the
//               source 'exploder'. A survivor's grenade, shell or drum harms no companion
//   the order   what the mind (src/campaign/squadmind.js) decided is done here: the way to
//               somebody on the ground and the 3 s beside them, the box brought to the player or
//               used on itself, the box picked up. A blow on the one who lifts takes
//               rules.lift.blowBack seconds back from the lift, never under nothing, and the lift
//               goes on (the owner's decision I-1); it is broken, and begins again, when the one
//               on the ground is out of reach. With blowBack at rules.liftTime or more a blow
//               breaks it, as before that decision
//   the Mole    (src/campaign/special/mole.js) has somebody by the legs: the nearest companion within
//               specials.mole.mates.kick metres of way who is on their feet and free runs there and
//               kicks it off (rules.kickTime seconds within reach). A companion under whom the ground
//               cracks, when the Mole's event says they saw it, runs out of the ring mates.after seconds later
//   the player  their USE lifts a companion (a thing of src/campaign/use.js, kind 'mate'); their
//               medicine box goes to a companion under the aim who is worse off than they are (the rules' boxTarget)
//   dead        until the player passes the next checkpoint: there they stand again with
//               rules.liftHealth
//   the save    a checkpoint keeps every companion's health, count of falls, boxes and whether
//               they were dead when it was passed (store()); a try that starts there has them as
//               stored, on their feet, with at least rules.resumeHealth (restore())
//
// Nothing here is asked while CONFIG.campaign.squad.armed is false (0), or in a run of one.
//
// What leaves this module (src/events.js): 'campaign:squad:hurt', ':down', ':lift', ':give',
// ':heal', ':take', ':dead', ':back', ':coming', ':setback'.
import { CONFIG } from '../config.js';
import { explosionFalloff, blastCoverHeight, blastSheltered } from '../mathutil.js';
import { createSurvivorRules } from './survivors.js';
import { isShy } from '../minds.js';

const ERRAND_AT = 0.15;         // metres from where it wants to stand at which it stands
const FAR = 1e6;                // metres: a way the field does not know is longer than any it knows
const LEFT_BEHIND = 4;          // metres short of squad.placeBeyond: nobody sets out for somebody that far from the player
const KICK_FROM = [70, -70];     // degrees round the Mole, from straight beyond it as whom it has sees it, at which a companion stands to kick it
const OFF_YOU = 0.45;           // metres beyond squad.keep from the player at which a place beside a companion is free of them
const ROUND = [30, -30, 60, -60, 90, -90, 120, -120, 150, -150, 180];   // degrees round the one on the ground a place is looked for, from the body's own side

/** What a companion counts of itself in a try. */
function newCount() {
  return { downs: 0, deaths: 0, liftsGiven: 0, liftsTaken: 0, boxesGiven: 0, boxesUsed: 0, boxesTaken: 0, boxesGot: 0, secondsDown: 0, harm: 0, blows: 0, back: 0, broken: 0, eased: 0 };
}

/**
 * @param {object} ctx   the shared context
 * @param {object} host  the frame of the run
 * @param {{mates: object[], grid: () => object, fieldOf: (k: number) => object, put: (m: object) => void, left?: (x: number, z: number) => boolean,
 *   called?: (m: object) => boolean}} squad
 *   the squad's part: its companions' records, the player's path field, the field that leads to
 *   survivor k, "put this one in its place now" (somebody who is back), and "this place is
 *   outside the shelter the player stands in" (nobody goes there for a lift or a box); and "this
 *   one has to run to the bus now" (they set out for nobody); and "this one is posted where that
 *   one lies" (they lift them, called or not and however far the player has gone)
 */
export function createSquadLife(ctx, host, squad) {
  const S = CONFIG.campaign.squad;
  const R = CONFIG.campaign.rules;
  const rules = createSurvivorRules(R);
  const events = ctx.events;
  const player = ctx.player;
  const mates = squad.mates;
  const left = squad.left || (() => false);   // a place outside the shelter the player stands in: left there
  const recs = [];                // the companions' records, in the order of the mates
  const pair = [null, null];      // a list of two for the rules: who uses a box, and on whom
  const from = { x: 0, y: 0, z: 0 };
  const ray = { x: 0, y: 0, z: 0 };
  let toYou = null;               // the companion who goes to lift the player
  let giver = null;               // the companion whose turn it is to bring the player a box
  let lifts = [];                 // who lifted the player in this try: ids
  let waited = [];                // seconds from the player's going down to each lift's start
  let downAt = -1;                // run time from which the player, on the ground, has had somebody on their feet; -1: not so
  let counted = false;            // the wait of this time on the ground has been written down
  let ringOn = null;              // the companion the player's ring is filling on
  let kicker = null;              // the companion who kicks the Mole off whom it has

  const on = () => !!S.armed && mates.length > 0;
  const human = () => host.part('survivor');
  const youRec = () => { const h = human(); return h && h.records ? h.records[0] : null; };
  const able = (m) => m.body.alive !== false && !m.body.downed && !m.lost;
  /** Called to the bus (src/campaign/bus.js): they run there and do nothing else. */
  const called = (m) => !!squad.called && squad.called(m);
  /** Posted where d lies (src/campaign/film.js): d is theirs to lift. */
  const posted = (m, d) => !!squad.minds && squad.minds(m, d.body);
  /** Able, and free to go somewhere: the Mole does not have them by the legs. */
  const goes = (m) => able(m) && m.body.held !== true;
  /** The Mole that has somebody, and whom: {k, who, z, t}, or null (src/campaign/special/mole.js). */
  const grip = () => { const b = ctx.zombieBrains; return b && b.mole ? b.mole.grip : null; };
  const idOf = (m) => m.body.id;

  // ---- the records --------------------------------------------------------------------------------

  /** The run's companions are known (the squad's muster): a record for each. */
  function enlist() {
    recs.length = 0;
    for (const m of mates) {
      const id = idOf(m);
      const rec = rules.makeSurvivor({ id, human: false });
      m.care = {
        rec, act: null, errand: null, way: { x: 0, z: 0, k: 0, run: false, body: null }, coming: null, told: 0, said: -1, downFor: 0, lifter: null, mate: null,
        struck: 0, hurtNow: 0, kneel: false, kicks: 0, faceX: 0, faceZ: 0, facing: false, threat: Infinity, box: null,
        ring: 0, eased: false, count: newCount(), crack: null,
      };
      recs.push(rec);
      const b = m.body;
      b.struck = (dealt) => struck(m, dealt);
      b.guard = () => guard(m);
    }
  }

  /** The boxes a companion starts with: the squad's number, or the bus's own in the chapter that ends there. */
  function boxesAtStart(id) {
    const toBus = !!host.chapter && host.chapter.level.events.some((e) => e.kind === 'bus');
    const more = toBus ? CONFIG.campaign.bus.boxes : null;
    return (more && more[id] !== undefined ? more[id] : S.boxes && S.boxes[id]) || 0;
  }

  /** A try begins: everybody whole, on their feet, with the boxes they start with. */
  function fresh() {
    toYou = null;
    giver = null;
    lifts = [];
    waited = [];
    downAt = -1;
    counted = false;
    ringOn = null;
    kicker = null;
    for (const m of mates) {
      const c = m.care;
      const b = m.body;
      const id = idOf(m);
      const carry = S.carry && S.carry[id] > 0 ? S.carry[id] : R.box.carry;
      Object.assign(c.rec, rules.makeSurvivor({ id, human: false, carry, boxes: Math.min(carry, boxesAtStart(id)) }));
      c.rec.maxHealth = b.maxHealth;
      c.rec.health = b.health;
      c.act = null; c.errand = null; c.coming = null; c.told = 0; c.said = -1; c.downFor = 0; c.lifter = null; c.mate = null;
      c.struck = 0; c.hurtNow = 0; c.kneel = false; c.kicks = 0; c.facing = false; c.threat = Infinity; c.box = null; c.ring = 0; c.eased = false; c.crack = null;
      c.count = newCount();
      b.downed = false;
      b.spared = 0;
      // The body's rules are the player's in a run: the same cap on what comes back by itself,
      // the same floor, the same crawl. Unarmed, nothing reaches it and none of this is asked.
      b.regenCap = R.regenCap;
      b.crawlSpeed = R.crawlSpeed;
      b.floor = S.armed ? () => floor(m) : null;
    }
  }

  /** The companions' records, for the list the player's rules work on; none while unarmed. */
  function records() {
    return on() ? recs : [];
  }

  const mateOf = (rec) => mates[recs.indexOf(rec)] || null;
  const byId = (id) => mates.find((m) => idOf(m) === id) || null;

  // ---- harm ---------------------------------------------------------------------------------------

  function struck(m, dealt) {
    const c = m.care;
    c.struck += 1;
    c.count.harm += dealt;
    c.count.blows += 1;
    events.emit('campaign:squad:hurt', { who: idOf(m), amount: dealt, health: m.body.health });
  }

  /** The body's floor: the blow that was cut short at 1 health, and every blow after it. */
  function floor(m) {
    const c = m.care;
    const b = m.body;
    const r = c.rec;
    if (r.dead || !host.playing) return;
    r.health = b.health;
    if (r.down) { rules.hitWhileDown(r); return; }
    if (!rules.goDown(r)) return;
    b.downed = true;
    c.downFor = 0;
    c.count.downs += 1;
    quit(m, true);
    events.emit('campaign:squad:down', { who: idOf(m), count: r.downs, bar: r.bar, x: b.pos.x, z: b.pos.z });
  }

  function die(m) {
    const c = m.care;
    const b = m.body;
    b.alive = false;
    b.downed = false;
    b.health = 0;
    b.vel.set(0, 0, 0);
    c.count.deaths += 1;
    c.lifter = null;
    quit(m, true);
    events.emit('campaign:squad:dead', { who: idOf(m), x: b.pos.x, z: b.pos.z });
  }

  /** On their feet again: the body follows the record. `spare`: with the moment in which nothing harms them. */
  function raise(m, spare) {
    const c = m.care;
    const b = m.body;
    b.downed = false;
    if (c.rec.health > b.health) b.heal(c.rec.health - b.health);
    c.rec.health = b.health;
    c.downFor = 0;
    c.lifter = null;
    if (spare) b.spared = R.stand.grace;
  }

  // An infected's burst (H-2): the page's blast harms the player; here it harms the companions
  // it reaches, by the same falloff and behind the same cover. Nothing else that bursts does.
  events.on('explosion', (e) => {
    if (!e || e.source !== 'exploder' || !host.playing || !on()) return;
    const type = CONFIG.zombies.exploder;
    const most = type && type.explode ? type.explode.playerDamage : 0;
    const world = ctx.world;
    if (!(most > 0) || !world) return;
    const x = e.position.x;
    const y = e.position.y;
    const z = e.position.z;
    const eye = CONFIG.player.eyeHeight;
    let fromY = null;
    for (const m of mates) {
      const b = m.body;
      if (b.alive === false) continue;
      const mid = b.pos.y + eye * 0.5;
      const f = explosionFalloff(Math.hypot(b.pos.x - x, mid - y, b.pos.z - z), e.radius);
      if (!(f > 0)) continue;
      if (fromY === null) fromY = blastCoverHeight(world, x, y, z, from, ray);
      if (blastSheltered(world, x, fromY, z, b.pos.x, b.pos.z, b.radius, mid, b.pos.y + eye, from, ray)) continue;
      from.x = x; from.y = y; from.z = z;
      b.damage(most * f, from, 'explosion');
    }
  });

  // ---- the Mole (src/campaign/special/mole.js) ----------------------------------------------------

  // The ground cracks under a companion. Whether they see it in time is the Mole's draw (`sees`);
  // then they run out of the ring, mates.after seconds later, and until it has closed.
  events.on('campaign:special:mole', (e) => {
    if (e.phase !== 'crack' || !e.sees || !host.playing || !on()) return;
    const m = byId(e.whom);
    if (m) m.care.crack = { x: e.x, z: e.z, after: CONFIG.campaign.specials.mole.mates.after, left: e.seconds, reach: e.escape };
  });

  /** Who kicks it off: the nearest by the way of those who can go, kept while they can and are not much farther. */
  function chooseKicker() {
    const g = grip();
    if (!g) { kicker = null; return; }
    const N = CONFIG.campaign.specials.mole.mates;
    const within = g.t >= N.late ? N.come : N.kick;
    const near = (m) => (m && goes(m) && m.body !== host.squad[g.k] && !(m === toYou && g.k !== 0) && !m.care.crack ? wayTo(g.k, m.body) : Infinity);
    if (kicker && near(kicker) <= within + 2) return;
    kicker = null;
    let least = within;
    for (const m of mates) {
      const d = near(m);
      if (d <= least) { least = d; kicker = m; }
    }
  }

  /** Out of the ring: straight away from its middle, or the nearest open ground to either side of that. */
  function dodge(m) {
    const c = m.care;
    const b = m.body;
    if (!c.act || c.act.kind !== 'dodge') {
      quit(m, true);
      let ux = b.pos.x - c.crack.x;
      let uz = b.pos.z - c.crack.z;
      let d = Math.hypot(ux, uz);
      // The ring opened under them: away from the player, so that they run neither into them nor into their aim.
      if (d < 0.3) { ux = b.pos.x - player.pos.x; uz = b.pos.z - player.pos.z; d = Math.hypot(ux, uz) || 1; }
      ux /= d;
      uz /= d;
      const nav = squad.grid();
      const out = c.crack.reach + 1;
      const e = c.way;
      e.x = b.pos.x; e.z = b.pos.z;
      for (const deg of [0, ...ROUND]) {
        const a = (deg * Math.PI) / 180;
        const x = c.crack.x + (ux * Math.cos(a) - uz * Math.sin(a)) * out;
        const z = c.crack.z + (ux * Math.sin(a) + uz * Math.cos(a)) * out;
        if (!nav.isWalkable(x, z) || !nav.hasLineOfSight(b.pos.x, b.pos.z, x, z) || left(x, z)) continue;
        e.x = x;
        e.z = z;
        break;
      }
      c.act = { kind: 'dodge', whom: null, t: 0, begun: false };
    }
    const e = c.errand = c.way;
    e.k = -1; e.run = true; e.body = null;
  }

  /**
   * Where the kick is given from: squad.beside metres from the Mole at `at`, to one side of the line from
   * whom it has (`tb`) to it and a little beyond. There whoever is held sees the kick at the side of
   * their view and can go on shooting at what is before their feet: nobody stands in the way of that, and
   * nobody's back fills their screen. The side that is nearer to the one who comes, or the other. False:
   * neither is free (against a wall), and any place beside it will do.
   */
  function besideMole(m, at, tb, k) {
    const c = m.care;
    const b = m.body;
    const d = Math.hypot(at.x - tb.pos.x, at.z - tb.pos.z) || 1;
    const ux = (at.x - tb.pos.x) / d;
    const uz = (at.z - tb.pos.z) / d;
    let least = Infinity;
    for (const deg of KICK_FROM) {
      const a = (deg * Math.PI) / 180;
      const x = at.x + (ux * Math.cos(a) - uz * Math.sin(a)) * S.beside;
      const z = at.z + (ux * Math.sin(a) + uz * Math.cos(a)) * S.beside;
      const far = Math.hypot(b.pos.x - x, b.pos.z - z);
      if (far >= least || !placeFree(m, k, x, z)) continue;
      least = far;
      c.way.x = x;
      c.way.z = z;
    }
    if (least === Infinity) return false;
    const e = c.errand = c.way;
    e.k = k; e.run = true; e.body = tb;
    c.faceX = at.x;
    c.faceZ = at.z;
    return true;
  }

  /** To the Mole that has somebody, and the kick: rules.kickTime seconds beside it. */
  function kickOff(m, dt) {
    const c = m.care;
    const g = grip();
    if (!g) { quit(m, true); return; }
    if (!c.act || c.act.kind !== 'free') { quit(m, true); c.act = { kind: 'free', whom: g.who, t: 0, begun: false }; }
    const tb = host.squad[g.k];
    const b = m.body;
    const at = g.z.pos;
    const near = besideMole(m, at, tb, g.k) ? Math.hypot(b.pos.x - at.x, b.pos.z - at.z)
      : Math.min(beside(m, at.x, at.z, g.k, true), Math.hypot(b.pos.x - tb.pos.x, b.pos.z - tb.pos.z));
    if (near > R.useRange) { c.act.t = 0; return; }
    c.facing = true;
    c.act.t += dt;
    c.kicks = Math.min(1, c.act.t / R.kickTime);
    if (c.act.t < R.kickTime - 1e-9) return;
    c.act = null;
    ctx.zombieBrains.mole.kick(idOf(m));
  }

  // ---- what is known before anybody decides -----------------------------------------------------

  /** Metres of the way from a body to survivor k, by the field that leads to them; FAR and the straight line where it does not know. */
  function wayTo(k, b) {
    const field = squad.fieldOf(k);
    const metres = field ? field.distanceTo(b.pos.x, b.pos.z) : Infinity;
    const to = host.squad[k];
    return Number.isFinite(metres) ? metres : FAR + Math.hypot(b.pos.x - to.pos.x, b.pos.z - to.pos.z);
  }

  /** The nearest awake infected to a body, metres. */
  function threatTo(b) {
    const list = ctx.zombies ? ctx.zombies.list : null;
    let best = Infinity;
    if (!list) return best;
    for (let i = 0; i < list.length; i++) {
      const z = list[i];
      if (!z.alive || z.dormant || isShy(z)) continue;
      const d = Math.hypot(z.pos.x - b.pos.x, z.pos.z - b.pos.z);
      if (d < best) best = d;
    }
    return best;
  }

  /** The nearest lying medicine box within squad.fetchWithin of a companion's place that it can walk straight to. */
  function boxBy(m) {
    const items = host.part('items');
    if (!items || !items.lying) return null;
    const nav = squad.grid();
    const b = m.body;
    let best = null;
    let least = S.fetchWithin;
    for (const t of items.lying) {
      if (t.kind !== 'box') continue;
      const d = Math.hypot(t.x - m.goal.x, t.z - m.goal.z);
      if (d > least || left(t.x, t.z) || !nav.isWalkable(t.x, t.z) || !nav.hasLineOfSight(b.pos.x, b.pos.z, t.x, t.z)) continue;
      best = t;
      least = d;
    }
    return best;
  }

  /**
   * Once a step, before anybody decides: the records follow the bodies, the bars run, and who
   * goes to whom is settled (one companion for the player, one for each companion on the ground).
   */
  function begin(dt) {
    if (!on()) return;
    const you = youRec();
    for (const m of mates) {
      const c = m.care;
      const b = m.body;
      const r = c.rec;
      r.x = b.pos.x;
      r.z = b.pos.z;
      r.yaw = m.face;
      if (!r.dead) r.health = b.health;
      r.maxHealth = b.maxHealth;
      c.hurtNow = c.struck;
      c.struck = 0;
      c.kneel = false;
      c.kicks = 0;
      c.facing = false;
      c.errand = null;
      if (c.crack) {
        c.crack.after -= dt;
        c.crack.left -= dt;
        if (c.crack.left <= 1e-9 || b.held === true) c.crack = null;
      }
      if (b.spared > 0) { b.spared -= dt; if (b.spared < 1e-9) b.spared = 0; }
      if (r.down) { c.downFor += dt; c.count.secondsDown += dt; }
    }
    for (const change of rules.update(dt, recs)) die(mateOf(change.survivor));

    // Who lifts the player: the one on their feet with the shortest way, kept while they can.
    const youDown = !!you && you.down && !you.dead && player.alive;
    // (Not whoever has to run to the bus, src/campaign/bus.js: it asks for nobody the player needs.)
    if (!youDown) toYou = null;
    else if (!toYou || !goes(toYou) || (called(toYou) && !lifting(toYou))) {
      toYou = null;
      let least = Infinity;
      for (const m of mates) {
        if (!goes(m) || called(m)) continue;
        const d = wayTo(0, m.body);
        if (d < least) { least = d; toYou = m; }
      }
    }
    // The seconds the player waits on the ground for somebody who could come (the harness's row).
    if (!youDown) { downAt = -1; counted = false; } else if (toYou && downAt < 0) downAt = host.run.time;

    // Who lifts each companion on the ground: the nearest on their feet who has nothing of the
    // kind to do yet and may lift (no awake infected within squad.liftClear of them: the mind's
    // rule); the one chosen keeps it while they may, and gives it to the nearest who may when
    // an infected comes that near them. While nobody may, whoever had it keeps it and waits.
    // Nobody sets out for one the squad has left far behind, but whoever is posted there.
    for (const m of mates) {
      m.care.mate = null;
      m.care.threat = able(m) ? threatTo(m.body) : Infinity;
    }
    const may = (m) => m.care.threat > S.liftClear;
    const nav = squad.grid();
    for (const d of mates) {
      const c = d.care;
      if (!c.rec.down) { c.lifter = null; continue; }
      if (left(d.body.pos.x, d.body.pos.z)) { c.lifter = null; continue; }
      const near = nav.distanceTo(d.body.pos.x, d.body.pos.z) < S.placeBeyond - LEFT_BEHIND;
      const setsOut = (m) => posted(m, d) || (near && !called(m));
      if (c.lifter && (!goes(c.lifter) || c.lifter === toYou || c.lifter.care.mate || !(setsOut(c.lifter) || (near && lifting(c.lifter))))) c.lifter = null;
      if (!c.lifter || !may(c.lifter)) {
        const k = host.squad.indexOf(d.body);
        let free = null;
        let least = Infinity;
        for (const m of mates) {
          if (m === d || m === toYou || m.care.mate || !goes(m) || !may(m) || !setsOut(m)) continue;
          const metres = wayTo(k, m.body);
          if (metres < least) { least = metres; free = m; }
        }
        c.lifter = free || c.lifter;
      }
      if (c.lifter) c.lifter.care.mate = d;
    }

    // Whose turn it is to bring the player a box: the medic when they carry one, else whoever
    // carries one and is nearest.
    giver = null;
    let near = Infinity;
    for (const m of mates) {
      if (!goes(m) || m.care.rec.boxes <= 0 || called(m)) continue;
      const d = idOf(m) === S.medic ? -1 : Math.hypot(m.body.pos.x - player.pos.x, m.body.pos.z - player.pos.z);
      if (d < near) { near = d; giver = m; }
    }
    for (const m of mates) {
      const c = m.care;
      c.box = goes(m) && c.rec.boxes <= 0 ? boxBy(m) : null;
    }
    chooseKicker();
  }

  /** The facts of one companion for the mind, into `f`. */
  function facts(m, f) {
    const c = m.care;
    const live = on();
    const you = live ? youRec() : null;
    f.health = m.body.health;
    f.boxes = live ? c.rec.boxes : 0;
    f.threat = live ? c.threat : Infinity;
    f.youDown = live && !!you && you.down && !you.dead && player.alive;
    f.youHealth = player.alive ? player.health : 0;
    f.nearestToYou = live && toYou === m;
    f.mateDown = live && !!c.mate;
    f.mateDownFor = live && c.mate ? c.mate.care.downFor : 0;
    f.giver = live && giver === m;
    f.boxNear = live && !!c.box && !f.waiting;
    f.cracks = live && !!c.crack && c.crack.after <= 1e-9;
    f.held = m.body.held === true;
    f.frees = live && kicker === m;
    if (!live) f.health = Infinity;       // unarmed, nothing has harmed it and nothing is used
    return f;
  }

  // ---- what is done -------------------------------------------------------------------------------

  /**
   * Seconds one blow on the one who lifts takes back from the ring (rules.lift.blowBack). At
   * rules.liftTime or more a blow takes the whole ring: the lift is broken and begins again.
   */
  function blowBack() {
    const back = R.lift ? R.lift.blowBack : R.liftTime;
    return back > 0 ? back : 0;
  }

  /**
   * `blows` blows on the one who lifts: the seconds in the ring after them, never under nothing.
   * Said as 'campaign:squad:setback' when they took something, so that a ring drawn elsewhere
   * steps back with it.
   */
  function setBack(by, whom, seconds, blows) {
    const at = Math.max(0, seconds - blowBack() * blows);
    if (at < seconds) events.emit('campaign:squad:setback', { by, whom, seconds: R.liftTime, at, back: seconds - at });
    return at;
  }

  /**
   * The share of a blow a companion takes just now (rules.lift.guard; 1 without the number): while
   * the ring of a lift it gives is filling it is bent over somebody and cannot fight, and it takes
   * less. On its way there, and once the lift is over, it takes what it always takes.
   */
  function guard(m) {
    const share = R.lift ? R.lift.guard : 1;
    return lifting(m) && share >= 0 ? share : 1;
  }

  /** The ring of a lift this companion gives is filling: its hand is on somebody. */
  function lifting(m) {
    const a = m.care ? m.care.act : null;
    return !!a && a.kind === 'lift' && a.begun;
  }

  /**
   * Does the body of `o` press this companion aside? Not while its hand is on somebody, and no one
   * who lies on the ground presses one who comes to lift. (The player always does: they are not asked for here.)
   */
  function gives(m, o) {
    const a = m.care ? m.care.act : null;
    return !a || a.kind !== 'lift' || !(a.begun || o.downed);
  }

  /** The act in hand is given up. A lift that had begun is said to be broken. */
  function quit(m, forGood) {
    const c = m.care;
    const a = c.act;
    if (a && a.kind === 'lift' && a.begun) {
      c.count.broken += 1;
      events.emit('campaign:squad:lift', { phase: 'broken', by: idOf(m), whom: a.whom, seconds: R.liftTime });
    }
    if (a) { a.t = 0; a.begun = false; }
    if (forGood) { c.act = null; c.coming = null; c.said = -1; }
  }

  /** Would a companion beside survivor k stand on another one at (x, z), who lies there too or has a hand on somebody? */
  function onSomebody(m, k, x, z) {
    for (const o of mates) {
      const b = o.body;
      if (o === m || b === host.squad[k] || b.alive === false || !(b.downed || lifting(o))) continue;
      if (Math.hypot(x - b.pos.x, z - b.pos.z) < S.keep) return true;
    }
    return false;
  }

  /**
   * Is (x, z) a place for a companion beside survivor k? On open ground: the path grid calls a
   * straight walk into a wall free when the ground before the wall is, and a body sent into one
   * stays there. Not the player's own, unless it is they who lie there: nobody walks onto it
   * (everybody keeps squad.keep from them, and would stand short of it, out of reach of the one
   * on the ground). And nobody else's.
   */
  function placeFree(m, k, x, z) {
    if (!squad.grid().isWalkable(x, z)) return false;
    if (k !== 0 && Math.hypot(x - player.pos.x, z - player.pos.z) < S.keep + OFF_YOU) return false;
    return !onSomebody(m, k, x, z);
  }

  /**
   * A place to stand beside somebody, from where the body is: squad.beside metres from them, on
   * the body's side, or the nearest round them where one can stand (placeFree).
   */
  function beside(m, tx, tz, k, run) {
    const b = m.body;
    const dx = b.pos.x - tx;
    const dz = b.pos.z - tz;
    const d = Math.hypot(dx, dz);
    const c = m.care;
    const e = c.errand = c.way;
    if (d < 1e-6 || (d <= S.beside + ERRAND_AT && !onSomebody(m, k, b.pos.x, b.pos.z))) { e.x = b.pos.x; e.z = b.pos.z; } else {
      const ux = dx / d;
      const uz = dz / d;
      e.x = tx + ux * S.beside;
      e.z = tz + uz * S.beside;
      if (!placeFree(m, k, e.x, e.z)) {
        for (let i = 0; i < ROUND.length; i++) {
          const a = (ROUND[i] * Math.PI) / 180;
          const x = tx + (ux * Math.cos(a) - uz * Math.sin(a)) * S.beside;
          const z = tz + (ux * Math.sin(a) + uz * Math.cos(a)) * S.beside;
          if (!placeFree(m, k, x, z)) continue;
          e.x = x;
          e.z = z;
          break;
        }
      }
    }
    e.k = k;
    e.run = run;
    e.body = k >= 0 ? host.squad[k] : null;
    c.faceX = tx;
    c.faceZ = tz;
    return d;
  }

  /** How far a companion who has set out still has to go: said when it sets out, then at most every squad.coming seconds while it changes. */
  function tell(m, whom, metres, dt) {
    const c = m.care;
    c.coming = whom;
    c.told -= dt;
    const round = Math.max(0, Math.round(metres));
    if (c.said >= 0 && (c.told > 0 || round === c.said)) return;
    c.told = S.coming;
    c.said = round;
    events.emit('campaign:squad:coming', { who: idOf(m), whom, metres: Math.min(metres, FAR) < FAR ? metres : null });
  }

  /** The way to somebody on the ground, and the seconds beside them. `d` is the companion on the ground, or null for the player. */
  function lift(m, d, dt) {
    const c = m.care;
    const whom = d ? idOf(d) : 'you';
    const k = d ? host.squad.indexOf(d.body) : 0;
    const tb = host.squad[k];
    if (!c.act || c.act.kind !== 'lift' || c.act.whom !== whom) { quit(m, true); c.act = { kind: 'lift', whom, t: 0, begun: false }; }
    const a = c.act;
    const gap = beside(m, tb.pos.x, tb.pos.z, k, true);
    if (gap > R.useRange) {
      // Not there yet, or the one on the ground was pushed away: what was begun is broken.
      quit(m, false);
      tell(m, whom, wayTo(k, m.body), dt);
      return;
    }
    c.coming = whom;
    c.facing = true;
    if (c.hurtNow) {
      // With the whole ring for a blow, the blow breaks the lift; it begins again with the next step.
      if (blowBack() >= R.liftTime) { quit(m, false); return; }
      // Else each blow takes its seconds back and the lift goes on.
      if (a.begun) {
        const at = setBack(idOf(m), whom, a.t, c.hurtNow);
        if (at < a.t) c.count.eased += 1;
        a.t = at;
      }
    }
    if (!a.begun) {
      a.begun = true;
      if (!d && downAt >= 0 && !counted) { waited.push(host.run.time - downAt); counted = true; }
      events.emit('campaign:squad:lift', { phase: 'start', by: idOf(m), whom, seconds: R.liftTime });
    }
    c.kneel = true;
    a.t += dt;
    if (a.t < R.liftTime - 1e-9) return;
    let stood = false;
    if (d) {
      stood = rules.lift(c.rec, d.care.rec);
      if (stood) { raise(d, true); d.care.count.liftsTaken += 1; }
    } else {
      const h = human();
      stood = !!h && h.lifted();
      if (stood) lifts.push(idOf(m));
    }
    if (!stood) { quit(m, false); return; }
    c.count.liftsGiven += 1;
    c.act = null;
    c.coming = null;
    c.said = -1;
    c.kneel = false;
    events.emit('campaign:squad:lift', { phase: 'done', by: idOf(m), whom, seconds: R.liftTime });
  }

  /** A box brought to the player and used on them: rules.box.time seconds within reach. */
  function bring(m, dt) {
    const c = m.care;
    const you = youRec();
    if (!you) return;
    if (!c.act || c.act.kind !== 'give') { quit(m, true); c.act = { kind: 'give', whom: 'you', t: 0, begun: false }; }
    const a = c.act;
    const gap = beside(m, player.pos.x, player.pos.z, 0, Math.hypot(player.pos.x - m.body.pos.x, player.pos.z - m.body.pos.z) > S.slots.rear + 1);
    if (gap > R.useRange) { a.t = 0; return; }
    c.facing = true;
    a.t += dt;
    if (a.t < R.box.time - 1e-9) return;
    // They came for the player: it is the player's, however hurt the giver is.
    const r = c.rec;
    r.yaw = Math.atan2(-(you.x - r.x), -(you.z - r.z));
    pair[0] = r;
    pair[1] = you;
    c.act = null;
    if (!rules.canTreat(r, you)) return;
    const result = rules.useBox(r, pair, you);
    if (!result) return;
    if (result.healed > 0) player.heal(result.healed);
    c.count.boxesGiven += 1;
    events.emit('campaign:squad:give', { by: idOf(m), whom: 'you', health: player.health });
  }

  /** Its own box on itself. */
  function mend(m, dt) {
    const c = m.care;
    if (!c.act || c.act.kind !== 'heal') { quit(m, true); c.act = { kind: 'heal', whom: idOf(m), t: 0, begun: false }; }
    c.act.t += dt;
    if (c.act.t < R.box.time - 1e-9) return;
    c.act = null;
    pair[0] = c.rec;
    pair[1] = c.rec;
    const result = rules.boxTarget(c.rec, pair) === c.rec ? rules.useBox(c.rec, pair) : null;
    if (!result) return;
    if (result.healed > 0) m.body.heal(result.healed);
    c.rec.health = m.body.health;
    c.count.boxesUsed += 1;
    events.emit('campaign:squad:heal', { who: idOf(m), health: m.body.health });
  }

  /** A box that lies by its place: it walks there and takes it as the player takes one. */
  function fetch(m) {
    const c = m.care;
    const t = c.box;
    if (!t) { quit(m, true); return; }
    if (!c.act || c.act.kind !== 'fetch') { quit(m, true); c.act = { kind: 'fetch', whom: null, t: 0, begun: false }; }
    const e = c.errand = c.way;
    e.x = t.x; e.z = t.z; e.k = -1; e.run = false; e.body = null;
    if (Math.hypot(t.x - m.body.pos.x, t.z - m.body.pos.z) > R.takeRadius) return;
    c.errand = null;
    c.act = null;
    const items = host.part('items');
    if (!items || c.rec.boxes >= c.rec.carry || !items.fetched(t, idOf(m))) return;
    rules.takeBox(c.rec);
    c.count.boxesTaken += 1;
    events.emit('campaign:squad:take', { who: idOf(m), kind: 'box', spot: t.spot });
  }

  /** What the mind decided for this companion is done for this step. Returns what `doing` says of it, or null. */
  function act(m, what, dt) {
    if (!on()) return null;
    const c = m.care;
    if (what === 'dodge') { dodge(m); return 'sprint'; }
    if (what === 'free') { kickOff(m, dt); return 'free'; }
    if (what === 'liftYou') { lift(m, null, dt); return 'lift'; }
    if (what === 'liftMate' && c.mate) { lift(m, c.mate, dt); return 'lift'; }
    if (what === 'give') { bring(m, dt); return 'give'; }
    if (what === 'heal') { mend(m, dt); return 'heal'; }
    if (what === 'fetch') { fetch(m); return c.errand ? 'fetch' : null; }
    if (c.act || c.coming) quit(m, true);
    return null;
  }

  /** Somebody is lifting this companion now: it lies still for it. */
  function held(d) {
    if (ringOn === d) return true;
    return !!d.care.lifter && lifting(d.care.lifter);
  }

  // ---- the player's hands -------------------------------------------------------------------------

  /**
   * The thing the player's USE works on a companion (src/campaign/use.js): on the ground, the
   * lift (the ring of rules.liftTime, by the control or by standing beside them); on their feet
   * and the one the player's box would go to now, the gift, which the medicine control works
   * and USE does not.
   */
  function thingFor(who) {
    const mine = () => (on() ? byId(who) : null);
    const giving = () => { const h = human(); return !!h && h.boxFor === who; };
    const thing = {
      id: `mate:${who}`, kind: 'mate', who, time: R.liftTime, still: true,
      get x() { const m = mine(); return m ? m.body.pos.x : 0; },
      get z() { const m = mine(); return m ? m.body.pos.z : 0; },
      get verb() { const m = mine(); return m && m.care.rec.down ? 'lift' : 'give'; },
      get inert() { const m = mine(); return !(m && m.care.rec.down); },
      on() { const m = mine(); return !!m && host.playing && m.body.alive !== false && (m.care.rec.down || giving()); },
      work(progress, by) {
        const m = mine();
        if (!m) return;
        const c = m.care;
        if (!(progress > 0) || !by) {
          if (c.ring > 0) events.emit('campaign:squad:lift', { phase: 'broken', by: 'you', whom: who, seconds: R.liftTime });
          c.ring = 0;
          c.eased = false;
          if (ringOn === m) ringOn = null;
          return;
        }
        // A ring that a blow on the player stepped back goes on from there: nothing begins again.
        if (c.eased && c.ring > 0) c.ring = Math.min(c.ring, progress);
        c.eased = false;
        // A ring that is emptier than it was has begun again (a blow that takes the whole ring empties it).
        if (c.ring > 0 && progress < c.ring) events.emit('campaign:squad:lift', { phase: 'broken', by: 'you', whom: who, seconds: R.liftTime });
        if (!(c.ring > 0) || progress < c.ring) events.emit('campaign:squad:lift', { phase: 'start', by: 'you', whom: who, seconds: R.liftTime });
        c.ring = progress;
        ringOn = m;
      },
      done() {
        const m = mine();
        if (!m) return;
        const c = m.care;
        c.ring = 0;
        if (ringOn === m) ringOn = null;
        const you = youRec();
        if (!you || !c.rec.down) return;
        // The reach was the ring's: the rule lifts whoever is on the ground beside the player.
        you.x = player.pos.x; you.z = player.pos.z;
        c.rec.x = m.body.pos.x; c.rec.z = m.body.pos.z;
        if (!rules.lift(you, c.rec)) return;
        raise(m, true);
        c.count.liftsTaken += 1;
        events.emit('campaign:squad:lift', { phase: 'done', by: 'you', whom: who, seconds: R.liftTime });
      },
    };
    return thing;
  }

  /** The player's box was used on a companion (the rules have written the record): the body follows. */
  function given(rec, result) {
    const m = mateOf(rec);
    if (!m) return false;
    const c = m.care;
    if (result.stood) raise(m, true);
    else if (rec.health > m.body.health) m.body.heal(rec.health - m.body.health);
    rec.health = m.body.health;
    c.count.boxesGot += 1;
    events.emit('campaign:squad:give', { by: 'you', whom: idOf(m), health: m.body.health });
    return true;
  }

  /**
   * A blow on the player takes rules.lift.blowBack seconds back from the ring of a lift they are
   * giving, never under nothing, and the ring fills on from there. With the whole ring for a blow
   * it is empty: the lift is broken and begins again.
   */
  events.on('player:hurt', (e) => {
    if (!ringOn || !host.playing || !e || !(e.amount > 0)) return;
    const use = host.part('use');
    if (!use || !use.ring) return;
    if (blowBack() >= R.liftTime) { use.ring.seconds = 0; return; }
    const was = use.ring.seconds;
    if (!(was > 0)) return;
    const at = setBack('you', idOf(ringOn), was, 1);
    if (!(at < was)) return;
    use.ring.seconds = at;
    ringOn.care.eased = true;
  });

  // ---- dead, and back ------------------------------------------------------------------------------

  /** The player has passed a checkpoint: whoever was dead stands again, with rules.liftHealth, in their place. */
  function back(at) {
    if (!on()) return 0;
    let n = 0;
    // In a room on the way whose shutter has just come down (the waiting hall before the bus
    // yard) whoever was left on the ground outside it is as lost as the dead, and is back with
    // them: nobody can go out for them any more, and the squad goes on from here.
    const cp = host.chapter ? host.chapter.level.checkpoints.find((c) => c.id === at) : null;
    const shut = !!cp && !!cp.shut;
    for (const m of mates) {
      const r = m.care.rec;
      if (!r.dead && !(shut && r.down && left(m.body.pos.x, m.body.pos.z))) continue;
      const b = m.body;
      r.dead = false;
      r.down = false;
      r.bar = 0;
      r.act = null;
      r.health = R.liftHealth;
      b.alive = true;
      b.downed = false;
      b.health = R.liftHealth;
      b.vel.set(0, 0, 0);
      b.spared = R.stand.grace;
      m.care.downFor = 0;
      m.care.count.back += 1;
      squad.put(m);
      n += 1;
      events.emit('campaign:squad:back', { who: idOf(m), health: b.health, at });
    }
    return n;
  }
  events.on('campaign:checkpoint', (e) => {
    if (host.playing && e && (e.how === 'passed' || e.how === 'refused')) back(e.id);
  });

  // ---- what a checkpoint keeps ---------------------------------------------------------------------

  /**
   * The companions as a checkpoint keeps them: plain data in the form of the player's own
   * (src/campaign/survivors.js, store), or null when there is nobody the rules know (a run of
   * one, or unarmed). Whoever lies dead is kept as dead: they come back after the place is passed.
   */
  function store() {
    if (!on()) return null;
    // A blow or what came back since this step's reading is on the body.
    for (const m of mates) if (!m.care.rec.dead) m.care.rec.health = m.body.health;
    return rules.store(recs);
  }

  /**
   * A try begins at a checkpoint beyond the chapter's start (after fresh()): every companion
   * `block` names has the boxes and the count of falls that were kept, and what was kept of their
   * health, at least rules.resumeHealth. Everybody is on their feet, the dead among them. A
   * companion it does not name, and everybody when there is no block, stays fresh.
   */
  function restore(block) {
    if (!on() || !Array.isArray(block)) return;
    for (const m of mates) {
      const r = m.care.rec;
      const kept = block.find((k) => k && k.id === r.id);
      if (!kept) continue;
      rules.restore([r], [kept], R.resumeHealth);
      m.body.health = r.health;
    }
  }

  // ---- what is told -------------------------------------------------------------------------------

  /** The fields of a companion's row in the squad's snapshot that this module knows. */
  function row(m) {
    const c = m.care;
    const r = c.rec;
    const live = on();
    return {
      downs: live ? r.downs : 0, bar: live && r.down ? r.bar : 0, barMax: live && r.down ? r.barMax : 0,
      boxes: live ? r.boxes : 0, coming: live ? c.coming : null,
    };
  }

  /** Survivor i, a companion, has a hand on somebody who is being got up; or a medicine box in its hands. */
  const ofBody = (i) => mates.find((m) => m.body === host.squad[i]) || null;
  const handOn = (i) => { const m = ofBody(i); return !!m && lifting(m); };
  const healing = (i) => { const m = ofBody(i); const a = m && m.care ? m.care.act : null; return !!a && (a.kind === 'heal' || a.kind === 'give'); };

  /** What each companion counted in this try, and what the player's rescue took. */
  function tally() {
    return {
      mates: mates.map((m) => ({ id: idOf(m), ...m.care.count })),
      lifted: lifts.slice(), waited: waited.slice(),
    };
  }

  return {
    /** Does this one lift somebody now? (By their record; `lifting` below asks by the place in the squad's list.) */
    atLift: lifting,
    /** A companion leaves the yard for the bus: what it was about is given up, and nobody is on their way to it. */
    rest(m) { quit(m, true); m.care.errand = null; m.care.kneel = false; m.care.facing = false; m.care.lifter = null; m.care.mate = null; },
    enlist, fresh, records, begin, facts, act, held, gives, thingFor, given, back, store, restore, row, tally,
    lifting: handOn, healing,
    /** The companion who goes to kick the Mole off whom it has, by id, or null. */
    get kicker() { return kicker ? idOf(kicker) : null; },
    /** The field that leads to survivor k. */
    fieldTo: (k) => squad.fieldOf(k),
    get lifter() { return toYou ? idOf(toYou) : null; },
  };
}
