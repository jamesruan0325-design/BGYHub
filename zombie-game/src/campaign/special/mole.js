// The Mole (design 5.2, owner's decisions K-5 and K-7): it comes through the ground, a heap of earth
// travelling at 6 m/s, and takes one survivor by the legs. What this file gives and what it is given
// is written in src/campaign/specials.js; its tools in src/minds.js; its numbers are
// CONFIG.campaign.specials.mole and CONFIG.campaign.zombies.mole.
//
// Its plan: {at: [metres, ...]}, the places of the way at which the Moles that are still to come
// come, the nearest first. From the zone `from` on the way is cut into as many stretches as there may
// be Moles, and each comes somewhere in its own stretch: once the player has got that far, at least
// `every` seconds after the last one was gone and `first` seconds into the try, while the director is
// in none of the states `notIn` and nobody lies on the ground; and not while the Gong-Beater walks near
// the player or rings its alarm: whoever stands in the dark until it has passed is left standing there.
//
// What it does, phase by phase (z.mind.own.phase, and `phase` of its row in the snapshot):
//
//   dig     its heap travels to the survivor who stands farthest from any other (of several alike
//           the rearmost), along the ground they walk on: round houses, walls and stalls, not under
//           them, and never under a zone the level's `dig.never` names. It takes nobody who is down, held, in such a
//           zone, or busy with a lift or a medicine box, nor the player with a hand on anything (a fuse
//           box, a chain). With nobody to take, or no way to them, it waits `patience` seconds and goes;
//           whom it cannot catch in `chase` seconds it leaves, and an alarm sends it away
//   crack   its heap has reached them: the ground cracks in a ring where they stand. The ring stays
//           there for `crack` seconds and closes. Whoever is `escape` metres from its middle then is not held
//   hold    it is up before their feet and has them by the legs: they stay where they are and can do
//           everything else (`held` on the body, src/player.js). It bites twice a second. It ends when
//           somebody free kicks it off, when it is shot dead (the held one's own rounds count half), when
//           something bursts near it, when they go down, or after `hold` seconds
//   up      they got away: it is up in the middle of the ring with nothing in its hands, open to fire
//   stun    something burst near it: it is up, or comes up, and hangs there open to fire
//   down    it sinks. After a miss it may dig once more (`again`); otherwise it is gone, and does not
//           come back up (K-7)
//
// Being held, the kick and the way out are told by the row and by the events 'campaign:special:mole'
// (src/events.js); the companions' part in it is in src/campaign/squadlife.js.
import { CONFIG } from '../../config.js';

const ROUND = [0, 30, -30, 60, -60, 90, -90, 135, -135, 180];   // degrees from straight before its victim at which it looks for a place to come up
const STRAIGHT = 5;          // metres: nearer than this, with nothing between, its heap goes straight at them
const ALIKE = 0.5;           // metres: two who stand alone by no more than this much of a difference stand alone alike
const MOVED = 1;             // metres from where it took them at which it no longer has them (a tool or a door put them elsewhere)

/**
 * Whom the Mole goes for: of the survivors `may(i)` allows, the one whose nearest companion is
 * farthest away; of those within ALIKE metres of that, the one farthest back on the way. -1: nobody.
 * @param {{x: number, z: number, alive: boolean}[]} survivors  everybody, the player first
 * @param {(i: number) => boolean} may
 * @param {(x: number, z: number) => number|null} metresAt  how far along the way a place is
 */
export function loneliest(survivors, may, metresAt) {
  const alone = survivors.map((s, i) => {
    if (!may(i)) return -1;
    let near = Infinity;
    for (let k = 0; k < survivors.length; k++) {
      const o = survivors[k];
      if (k === i || !o.alive) continue;
      near = Math.min(near, Math.hypot(o.x - s.x, o.z - s.z));
    }
    return near;
  });
  const most = Math.max(...alone);
  if (most < 0) return -1;
  let best = -1;
  let least = Infinity;
  for (let i = 0; i < alone.length; i++) {
    if (alone[i] < 0 || (alone[i] !== most && alone[i] < most - ALIKE)) continue;
    const at = metresAt(survivors[i].x, survivors[i].z);
    const metres = at === null ? Infinity : at;
    if (best < 0 || metres < least) { best = i; least = metres; }
  }
  return best;
}

export function createMole(ctx, host, desk) {
  const M = CONFIG.campaign.specials.mole;
  const R = CONFIG.campaign.rules;
  const events = ctx.events;
  const dir = { x: 0, z: 0 };
  const spot = { x: 0, y: 0, z: 0 };
  let plan = { at: [] };
  let next = 0;                  // the run's seconds before which none comes
  let offered = false;           // the kick was made known to the use part
  let has = null;                // {k, who, z, t}: whom it has by the legs (the survivor's index and name), the Mole that has them, and for how long

  const mayDig = (x, z) => !desk.level.dig.never.includes(desk.zoneAt(x, z));
  const mole = () => desk.alive('mole');
  const own = () => { const z = mole(); return z ? z.mind.own : null; };
  const stateNow = () => { const road = host.part('road'); return road && road.director ? road.director : null; };
  /** The gate is held or the squad rests in a shelter: there is nothing to dig in, and no Mole. */
  const shut = () => { const d = stateNow(); return !!d && (d.resting || d.state === 'hold'); };
  /** The Gong-Beater's alarm rings: what runs up is trouble enough. */
  const alarm = () => { const gong = desk.other('gong'); return !!gong && !!gong.rings && gong.rings(); };
  /** ... or it walks so near that the player may be waiting for it to pass. */
  const gongNear = () => { const gong = desk.other('gong'); return !!gong && !!gong.near && gong.near(M.fromGong); };
  const nobodyDown = () => host.squad.every((b) => b.alive === false || !b.downed);

  /** Survivor i is getting somebody up. */
  function lifts(i) {
    if (i === 0) {
      const ring = host.part('use') ? host.part('use').ring : null;
      return !!ring && ring.by !== null && ring.id.startsWith('mate:');
    }
    return host.part('squad').life.lifting(i);
  }

  /** Survivor i has their hands full: with a lift or a medicine box, and the player with whatever they work. */
  function busy(i) {
    if (lifts(i)) return true;
    if (i === 0 && host.part('use') && host.part('use').ring.by !== null) return true;
    return i === 0 ? !!host.part('survivor') && host.part('survivor').healing : host.part('squad').life.healing(i);
  }

  /** May it have survivor i at all: on their feet, free, on ground it can dig. */
  function takeable(i) {
    const s = desk.survivors[i];
    const body = host.squad[i];
    return !!s && !!body && body.alive !== false && !body.downed && !body.held && mayDig(body.pos.x, body.pos.z);
  }

  /** The survivor it digs for (see above), or -1. */
  const chosen = () => loneliest(desk.survivors, (i) => takeable(i) && !busy(i), (x, z) => desk.fields.metresAt(x, z));

  function begin(o, phase) {
    o.phase = phase;
    o.t = 0;
  }

  /** Earth breaks up where it comes out of the ground. */
  function burst(x, z, size) {
    spot.x = x; spot.z = z;
    events.emit('ground:burst', { position: spot, size });
  }

  /** It sets out: `whom` or nobody yet, and says so. */
  function setOut(z, tools) {
    const o = z.mind.own;
    begin(o, 'dig');
    o.lost = 0;                  // seconds without anybody to dig for
    o.dug = 0;                   // metres since the last loose earth it left behind it
    o.whom = chosen();
    o.x = z.pos.x;               // where it was a step ago
    o.z = z.pos.z;
    o.fromX = z.pos.x;           // a point it came by, for whoever is told where it comes from
    o.fromZ = z.pos.z;
    tools.sink(z, tools.whole(z), 0);
    tools.rest(z);
    desk.say('mole', 'dig', { whom: desk.nameOf(o.whom) });
  }

  // ---- in the ground ------------------------------------------------------------------------------

  function dig(z, dt, tools) {
    const o = z.mind.own;
    if (shut() || alarm()) { tools.heap(z, 0); tools.leave(z); return; }
    // Whom it came for it stays with; only when it may not have them any more does it look for another.
    if (o.whom < 0 || !takeable(o.whom) || busy(o.whom)) o.whom = chosen();
    const s = o.whom >= 0 && nobodyDown() ? desk.survivors[o.whom] : null;
    const d = s ? Math.hypot(s.x - z.pos.x, s.z - z.pos.z) : Infinity;
    if (s && d <= M.under) { crack(z, tools, s); return; }

    let way = false;
    if (s) {
      const field = desk.fields.bySurvivor[o.whom];
      if (d <= STRAIGHT && field.hasLineOfSight(z.pos.x, z.pos.z, s.x, s.z)) {
        dir.x = (s.x - z.pos.x) / d;
        dir.z = (s.z - z.pos.z) / d;
        way = true;
      } else way = field.sampleDir(z.pos.x, z.pos.z, dir) && (dir.x !== 0 || dir.z !== 0);
      // It does not dig where it may not: at a bridge's end it waits for them to come back, and goes.
      way = way && mayDig(z.pos.x + dir.x, z.pos.z + dir.z);
    }
    if (!way) {
      tools.heap(z, 0);
      o.lost += dt;
      if (o.lost >= M.patience) tools.leave(z);
      return;
    }
    o.lost = 0;
    if (o.t >= M.chase) { tools.heap(z, 0); tools.leave(z); return; }
    tools.heap(z, M.heap);
    o.dug += Math.hypot(z.pos.x - o.x, z.pos.z - o.z);
    o.x = z.pos.x;
    o.z = z.pos.z;
    if (o.dug >= M.trail.every) {
      o.dug -= M.trail.every;
      tools.mound(z.pos.x, z.pos.z, M.trail.across, M.trail.life);
      tools.dust(z.pos.x, z.pos.z, 1);
    }
    o.fromX = z.pos.x - dir.x * 3;
    o.fromZ = z.pos.z - dir.z * 3;
    tools.quick(z, 3, 1);
    tools.toward(z, z.pos.x + dir.x * 2, z.pos.z + dir.z * 2, z.def.speed);
  }

  /** The ring opens where its victim stands, and stays there. */
  function crack(z, tools, s) {
    const o = z.mind.own;
    begin(o, 'crack');
    o.x = s.x;
    o.z = s.z;
    tools.heap(z, 0);
    tools.place(z, s.x, s.z);
    tools.dust(s.x, s.z, 1.2);
    // Whether a companion looks at the ground in this second is the Mole's draw: the run's stream is not touched.
    const sees = o.whom > 0 ? tools.draw(z) < M.mates.dodge : undefined;
    spot.x = o.x; spot.z = o.z;
    events.emit('ground:crack', { position: spot, across: 2 * M.ring, reach: M.escape, seconds: M.crack });
    desk.say('mole', 'crack', { whom: desk.nameOf(o.whom), x: o.x, z: o.z, seconds: M.crack, ring: M.ring, escape: M.escape, ...(sees === undefined ? null : { sees }) });
  }

  /** The ring closes. */
  function close(z, tools) {
    const o = z.mind.own;
    const body = host.squad[o.whom];
    const away = Math.hypot(body.pos.x - o.x, body.pos.z - o.z);
    // (A box that is being used is no way out of the ring: that goes on while one is held. A hand that is on
    // somebody is left there.)
    if (away < M.escape && takeable(o.whom) && !lifts(o.whom) && !shut()) {
      take(z, tools, body);
      return;
    }
    begin(o, 'up');
    burst(o.x, o.z, 1);
    tools.sink(z, M.up, M.rise);
    tools.act(z, 'reach', Infinity);
    desk.say('mole', 'miss', { whom: desk.nameOf(o.whom) });
  }

  // ---- it has somebody -----------------------------------------------------------------------------

  /** Where it comes up: before its victim's feet as they look, or the nearest open ground to either side of that. */
  function before(body) {
    const nav = desk.fields.bySurvivor[0];
    for (const deg of ROUND) {
      const yaw = body.yaw + (deg * Math.PI) / 180;
      const x = body.pos.x - Math.sin(yaw) * M.grip;
      const z = body.pos.z - Math.cos(yaw) * M.grip;
      if (!nav.isWalkable(x, z) || !nav.hasLineOfSight(body.pos.x, body.pos.z, x, z)) continue;
      return { x, z, yaw };
    }
    return { x: body.pos.x - Math.sin(body.yaw) * M.grip, z: body.pos.z - Math.cos(body.yaw) * M.grip, yaw: body.yaw };
  }

  function take(z, tools, body) {
    const o = z.mind.own;
    begin(o, 'hold');
    o.bite = 0;
    o.x = body.pos.x;
    o.z = body.pos.z;
    const at = before(body);
    tools.place(z, at.x, at.z, at.yaw + Math.PI);
    burst(at.x, at.z, 1.1);
    tools.sink(z, M.up, M.rise);
    tools.act(z, 'hold', Infinity);
    body.held = true;
    has = { k: o.whom, who: desk.nameOf(o.whom), z, t: 0 };
    desk.say('mole', 'hold', { whom: desk.nameOf(o.whom), seconds: M.hold });
  }

  /** It lets go of whom it has. by: what made it; who: who did, where somebody did. */
  function letGo(by, who) {
    if (!has) return false;
    const { k, who: whom, z } = has;
    has = null;
    // (Taken out of the run by somebody else it has no mind any more, and it is for this one to let go.)
    if (z.mind) begin(z.mind.own, 'down');
    if (host.squad[k]) host.squad[k].held = false;
    desk.say('mole', 'free', { whom, by, x: z.pos.x, z: z.pos.z, ...(who ? { who } : null) });
    return true;
  }

  /** It sinks. again: it came up with nothing, and may dig once more. */
  function down(z, tools, again = false) {
    begin(z.mind.own, 'down');
    z.mind.own.more = again;
    tools.rest(z);
    tools.dust(z.pos.x, z.pos.z, 1.1);
  }

  function hold(z, dt, tools) {
    const o = z.mind.own;
    const body = host.squad[o.whom];
    has.t = o.t;
    const ends = (by) => { letGo(by); down(z, tools); };
    if (!body || body.alive === false || body.downed) { ends('down'); return; }
    if (Math.hypot(body.pos.x - o.x, body.pos.z - o.z) > MOVED) { ends('away'); return; }
    if (shut()) { ends('hold'); return; }
    if (o.t >= M.hold) { ends('time'); return; }
    tools.face(z, body.pos.x, body.pos.z);
    o.bite += dt;
    if (o.bite >= M.bite - 1e-9) {
      o.bite -= M.bite;
      body.damage(z.def.damage * M.bite, z.pos, 'mole');
      if (body.alive === false || body.downed) ends('down');
    }
  }

  /** Somebody free has kicked it off (`who`: 'you' or a companion's id): it lets go and is gone. */
  function kick(who) {
    const z = mole();
    if (!z || !letGo('kick', who)) return false;
    down(z, ctx.zombies.tools);
    return true;
  }

  // Whatever bursts near it stuns it: in the ground it comes up, and whom it had it lets go.
  events.on('explosion', (e) => {
    const z = mole();
    if (!z || !e || !e.position || !host.playing) return;
    if (Math.hypot(e.position.x - z.pos.x, e.position.z - z.pos.z) > M.stun.within) return;
    const o = z.mind.own;
    const tools = ctx.zombies.tools;
    if (o.phase === 'down') return;
    if (o.phase === 'hold') letGo('blast');
    else if (o.phase === 'crack') desk.say('mole', 'miss', { whom: desk.nameOf(o.whom), by: 'blast' });
    if (z.mind.under) burst(z.pos.x, z.pos.z, 1);
    begin(o, 'stun');
    tools.heap(z, 0);
    tools.sink(z, M.up, M.rise);
    tools.act(z, 'stun', Infinity);
  });

  // The player's kick at the one that has a companion (src/campaign/use.js: first in its order, and no button is needed).
  const kickThing = {
    id: 'kick:mole', kind: 'kick', time: R.kickTime, still: true, verb: 'kick',
    get who() { return has ? has.who : null; },
    /** Of the Mole and whom it has, the nearer to the player: beside either one can reach it. */
    get near() {
      if (!has) return null;
      const a = has.z.pos;
      const b = host.squad[has.k].pos;
      const p = host.squad[0].pos;
      return Math.hypot(a.x - p.x, a.z - p.z) <= Math.hypot(b.x - p.x, b.z - p.z) ? a : b;
    },
    get x() { const at = this.near; return at ? at.x : 0; },
    get z() { const at = this.near; return at ? at.z : 0; },
    on: () => has !== null && has.k > 0 && host.playing,
    done() { kick('you'); },
  };

  return {
    id: 'mole',
    event: 'mole',

    plan(rand, level) {
      const zone = level.zones.find((one) => one.id === level.dig.from) || null;
      const inZone = level.route.filter((p) => !p.optional && p.metres !== null && (!zone || p.z <= zone.r[3]));
      const from = inZone.length ? inZone[0].metres : 0;
      // (To where the road ends: beyond it none may dig, and the third of three would never come.)
      const step = (level.paceLength - from) / M.count;
      const at = [];
      for (let i = 0; i < M.count; i++) at.push(Math.round((from + (i + rand()) * step) * 10) / 10);
      return { at };
    },
    fits: (p, level) => p.at.length <= M.count && p.at.every((m, i) => m <= level.length && (i === 0 || m >= p.at[i - 1])),
    enter(p) {
      plan = p;
      next = M.first;
      has = null;
      const use = host.part('use');
      if (use && !offered) { use.offer(kickThing); offered = true; }
    },
    leave() { has = null; },       // (nobody is held any more: src/campaign/specials.js sees to the bodies)
    store: () => ({ at: plan.at.slice() }),
    /**
     * {toCome, next, phase, whom, left, all, x, z, fromX, fromZ, atX, atZ}: phase and whom as above (null while
     * none lives); left and all: the seconds this phase still has and has altogether (0 while it digs); x, z: the
     * Mole itself; from: a place its heap came by; at: the middle of the ring, or where whom it has stands.
     */
    row() {
      const o = own();
      const r = { toCome: plan.at.length, next, phase: null, whom: null, left: 0, all: 0, x: null, z: null, fromX: null, fromZ: null, atX: null, atZ: null };
      if (!o || !o.phase) return r;
      r.phase = o.phase;
      r.x = mole().pos.x;
      r.z = mole().pos.z;
      r.whom = o.whom >= 0 ? desk.nameOf(o.whom) : null;
      r.all = o.phase === 'crack' ? M.crack : o.phase === 'hold' ? M.hold : o.phase === 'up' ? M.rise + M.exposed : o.phase === 'stun' ? M.stun.seconds : 0;
      r.left = Math.max(0, r.all - o.t);
      r.fromX = o.fromX;
      r.fromZ = o.fromZ;
      if (o.phase !== 'dig') { r.atX = o.x === undefined ? null : o.x; r.atZ = o.z === undefined ? null : o.z; }
      return r;
    },

    due(facts) {
      if (plan.at.length === 0 || facts.metres < plan.at[0] || facts.time < next) return null;
      if (facts.resting || M.notIn.includes(facts.state) || desk.level.dig.never.includes(facts.zone)) return null;
      if (gongNear() || alarm()) return null;
      if (!nobodyDown() || chosen() < 0) return null;
      const at = desk.hidden('mole', desk.random('mole') < 0.5 ? 'ahead' : 'behind', M.band);
      return at && mayDig(at.x, at.z) ? at : null;
    },

    made(z, tools) {
      z.mind.own.tries = 0;      // times it has dug again after a miss
      setOut(z, tools);
    },

    think(z, dt, tools) {
      const o = z.mind.own;
      o.t += dt;
      if (o.phase === 'dig') { dig(z, dt, tools); return; }
      if (o.phase === 'crack') { if (o.t >= M.crack - 1e-9) close(z, tools); return; }
      if (o.phase === 'hold') { hold(z, dt, tools); return; }
      if (o.phase === 'up') {
        const s = desk.survivors[o.whom];
        if (s && s.alive) tools.face(z, s.x, s.z);
        if (o.t >= M.rise + M.exposed) down(z, tools, true);
      } else if (o.phase === 'stun') {
        if (o.t >= M.stun.seconds) down(z, tools);
      } else if (tools.sink(z, tools.whole(z), M.sink) === 0) {
        // Once more after a miss, when there is somebody to dig for; else it is gone.
        if (o.more && o.tries < M.again && !shut() && !alarm() && nobodyDown() && chosen() >= 0) {
          o.tries += 1;
          setOut(z, tools);
        } else tools.leave(z);
      }
    },

    // The rounds of the one it holds count `victimMul`. A round that ends it frees them, and says so first.
    harm(z, amount, info) {
      if (!has) return amount;
      const who = info && info.source === 'squad' ? info.who : info && info.source === 'bullet' ? 'you' : null;
      const counts = who === has.who ? amount * M.victimMul : amount;
      if (z.health - counts <= 0) letGo(who === null ? 'blast' : 'shot', who);
      return counts;
    },

    // However it went, it is one Mole less; one that was put there by a tool is none of the plan's.
    gone(z, how, asked) {
      letGo('away');
      if (!asked) plan.at.shift();
      next = host.run.time + M.every;
    },

    // ---- for the others: the companions (src/campaign/squadlife.js), their guns, the tests ----

    /**
     * The one it holds: {k: the index among the survivors, who: 'you' or the id, z: the Mole itself, t: for how many
     * seconds}; null while it holds nobody.
     */
    get grip() { return has; },
    kick,
  };
}
