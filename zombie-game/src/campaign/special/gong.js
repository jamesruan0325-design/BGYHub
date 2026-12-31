// The Gong-Beater (design 5.2, owner's decisions K-5 and K-8): it walks a round in Old Street with a
// lantern and a gong, and hurts nobody. Seen in time it is a choice: wait until it has passed and go
// behind it, walk round it by a back lane, or put one shot in its head. What this file gives and what
// it is given is written in src/campaign/specials.js; its tools in src/minds.js; its numbers are
// CONFIG.campaign.specials.gong and CONFIG.campaign.zombies.gong.
//
// Its plan: {round, from, way, dead}: the id of one of the level's `rounds`, the metre of it where it
// is first looked for a place to stand, which way about it walks (1: as the round is written, -1: the
// other), and whether it was killed. It is made when the player is within `within` metres of the
// round's beginning, on the first metre of its round from `from` on that no survivor sees and that is
// farther from all of them than it sees; when the player is past the round before there was one, it
// does not come.
//
// What it does, by `doing`:
//
//   round    it walks from corner to corner and beats its gong every `stroke` seconds. Its lantern
//            lights the ground `sees` metres ahead and `view` degrees to either side, up to the
//            first wall (gonglight.js), and what the light falls on it sees
//   back     a round has struck it: it looks back to where that came from for `turn` seconds
//   look     the player stands in its light. It has stopped, turns to them and lifts its stick. Out of
//            the light before `notice` seconds are up, they are forgotten and it goes on
//   alarm    `strokes` strokes, `gap` seconds apart. Nothing has happened yet: killed now, it has
//            woken nobody
//   call     it has rung: the Standers near it are awake, a tide comes, and runners as long as it
//            lives. It stands, turned to the player, and beats on
//
// Whom it sees. The player alone, on their feet: with the Standers it is the same (owner's decision
// H-6). A companion in its light sets nothing off, nor does somebody who lies on the ground. The
// companions keep out of the light all the same as long as it has not rung (dodge() below;
// src/campaign/squad.js asks). It has no ears: neither the squad's shots nor its steps give it away.
//
// What strikes it. A round in the head kills it, from every gun and from any distance, before the
// alarm and after it: that is what the one line about it says. A round from behind it hurts it as a
// round does. One that comes from before it strikes the gong, which hangs before its chest: it rings
// (one ring a cartridge, whatever number of pellets), and hurts nothing; `rings` of them within
// `within` seconds are an alarm as well. Only a round the player means counts, and makes it look round:
// one that was fired with the crosshair on it. What strays from a fight before it rings and is over. A
// companion's round neither rings the gong nor hurts what carries it (they hold their fire:
// src/campaign/squadguns.js). A blast hurts it as it hurts anybody. When it has rung, the gong stops no
// round any more and it is the companions' first target.
//
// What the player is shown of it (src/hud.js, from its row of the snapshot and its events): an arc for
// each stroke that is heard, one that stands while it has seen them, its lantern on the radar, and at
// the crosshair whether that rests on the brass or on the head (`aimed`), and how often the brass has
// rung (`rings`): it is never fired at unasked.
//
// The director does not count it, before the alarm or after it: it hurts nobody, and neither a Quiet
// nor the end of a tide waits for it. An alarm in a tide or in an event's hold starts no second tide.
import * as THREE from 'three';
import { CONFIG } from '../../config.js';
import { placeOnRound } from '../level.js';
import { createGongLight, createReach } from './gonglight.js';

const THERE = 0.35;          // metres from a corner at which it has reached it
const LOOK = 2;              // metres of the round between two places that are tried when it is made
const HELD_UP = 2.5;         // seconds it stands against something before it turns back
const BACKSWING = 0.42;      // seconds the stick is drawn back before a stroke of its round lands
const LIFTED = 0.35;         // ... and before one of the alarm does
const CARTRIDGE = 0.03;      // seconds within which what strikes the brass is one cartridge
const BACK = -0.5;           // cosine of the angle from the way it faces beyond which its back is turned on somebody
const MEANT = 0.3;           // seconds after the crosshair was on it in which a round is still meant for it (a gun that kicks has thrown it up)
const TURNS = 2.2;           // times as fast as by itself it turns to somebody in its light
const eye = new THREE.Vector3();
const aim = new THREE.Vector3();

export function createGong(ctx, host, desk) {
  const G = CONFIG.campaign.specials.gong;
  const half = Math.cos((G.view * Math.PI) / 180);
  let plan = null;
  let round = null;              // the level's record of its round
  let light = null;              // the light on the ground, for one run
  let reach = null;              // how far light goes from where it stands
  let calls = null;              // what an alarm goes on calling: {left: runners to come, in: seconds, sent}
  let clock = 0;                 // seconds of the run, for the rings
  let aimed = null;              // what of it the player's crosshair rests on: 'head', 'body' or nothing
  let onIt = -Infinity;          // when the crosshair was on it last, by the clock above
  const spot = { x: 0, z: 0 };

  /** The corner it walks to from a place of the round, going its way. */
  function cornerAfter(metres) {
    let at = 0;
    for (let k = 0; k < round.path.length; k++) {
      const a = round.path[k];
      const b = round.path[(k + 1) % round.path.length];
      at += Math.hypot(b.x - a.x, b.z - a.z);
      if (metres < at - 1e-6) return plan.way > 0 ? (k + 1) % round.path.length : k;
    }
    return 0;
  }

  /** The metre of the round nearest to a place. */
  function metreAt(x, z) {
    let best = 0;
    let bestD = Infinity;
    for (let m = 0; m < round.length; m += 0.5) {
      placeOnRound(round.path, m, spot);
      const d = Math.hypot(spot.x - x, spot.z - z);
      if (d < bestD) { bestD = d; best = m; }
    }
    return best;
  }

  /** Does its light fall on a place: near enough, before it, and no wall between. metres, degrees: that much more than it lights. */
  function lights(z, x, zz, metres = 0, degrees = 0) {
    const dx = x - z.pos.x;
    const dz = zz - z.pos.z;
    const d = Math.hypot(dx, dz);
    if (d > G.sees + metres) return false;
    if (d < 1e-3) return true;
    const ahead = (dx * z.fx + dz * z.fz) / d;
    if (ahead < (degrees > 0 ? Math.cos(((G.view + degrees) * Math.PI) / 180) : half)) return false;
    reach.stand(z.pos.x, z.pos.z, G.sees + metres);
    return reach.along(dx / d, dz / d, d) >= d;
  }

  /** The player, when its light falls on them and they stand on their feet; else null. */
  function whoIsThere(z) {
    const you = desk.survivors[0];
    return you && you.alive && !you.down && lights(z, you.x, you.z) ? you : null;
  }

  const walks = (own) => own.doing === 'round' || own.doing === 'back' || own.doing === 'look';

  function does(z, own, what) {
    own.doing = what;
    own.t = 0;
  }

  /** The stick goes up: the first stroke of the alarm lands in `seconds`. */
  const lift = (z, tools, seconds) => tools.act(z, 'alarm', seconds, 0.08, 0.14);

  /** The alarm begins, with the stroke that is on its way. */
  function ring(z, own, by) {
    own.by = by;
    own.strokes = 0;
    own.beat = Infinity;
    own.next = own.beats;
    does(z, own, 'alarm');
  }

  /** The last stroke of the alarm has fallen: the street wakes. */
  function wake(z, own, tools) {
    does(z, own, 'call');
    tools.shy(z, false);
    calls = { left: G.alarm.most, in: 0, sent: 0 };
    const woke = host.part('road').alarm(z.pos.x, z.pos.z, G.alarm.wake);
    desk.say('gong', 'alarm', { by: own.by, woke });
  }

  /** A stroke has landed. */
  function beaten(z, own, tools) {
    if (own.doing === 'look') ring(z, own, 'seen');       // the moment was over
    own.beats += 1;
    if (own.doing === 'alarm') {
      own.strokes += 1;
      desk.say('gong', 'stroke', { alarm: true });
      if (own.strokes >= G.alarm.strokes) wake(z, own, tools);
    } else desk.say('gong', 'stroke', { alarm: own.doing === 'call' });
  }

  /** On its round: to the next corner, a moment there, and on; back the way it came where it is held up. */
  function walk(z, own, dt, tools) {
    const n = round.path.length;
    const c = round.path[own.corner];
    if (own.wait > 0) {
      own.wait -= dt;
      tools.face(z, c.x, c.z);
      return;
    }
    const d = tools.toward(z, c.x, c.z, z.def.speed);
    if (d < own.best - 0.05) { own.best = d; own.still = 0; } else own.still += dt;
    const turnsBack = own.still >= HELD_UP;
    if (d > THERE && !turnsBack) return;
    if (turnsBack) plan.way = -plan.way;
    own.corner = (own.corner + plan.way + n) % n;
    own.wait = G.wait;
    own.best = Infinity;
    own.still = 0;
  }

  function think(z, dt, tools) {
    const own = z.mind.own;
    own.t += dt;
    if (tools.landed(z) && (tools.acting(z) === 'stroke' || tools.acting(z) === 'alarm')) beaten(z, own, tools);
    if (own.doing === 'alarm' || own.doing === 'call') {
      const you = desk.survivors[0];
      if (you && you.alive && Math.hypot(you.x - z.pos.x, you.z - z.pos.z) <= G.alarm.far) tools.face(z, you.x, you.z);
      const every = own.doing === 'alarm' ? G.alarm.gap : G.alarm.beat;
      own.beat -= dt;
      // The next backswing begins so that its stroke lands `every` seconds after the last one.
      if (own.beats !== own.next) { own.next = own.beats; own.beat = every - LIFTED; } else if (own.beat <= 0 && !tools.acting(z)) { own.beat = Infinity; lift(z, tools, LIFTED); }
      return;
    }

    const you = whoIsThere(z);
    own.seen = Math.max(0, own.seen + (you ? dt : -dt));
    if (you) { own.x = you.x; own.z = you.z; }
    if (own.doing !== 'look' && own.seen > 0) {
      does(z, own, 'look');
      own.lifted = false;
      tools.act(z, 'look', Infinity);
      desk.say('gong', 'look', {});
    }
    if (own.doing === 'look') {
      tools.quick(z, TURNS, 1);
      tools.face(z, own.x, own.z);
      // The stick goes up so that the first stroke lands when the moment is over. Out of the light, it comes down again.
      if (you && !own.lifted && own.seen >= G.notice - LIFTED) { own.lifted = true; lift(z, tools, Math.max(0.05, G.notice - own.seen)); }
      if (!you && own.lifted) { own.lifted = false; tools.act(z, 'look', Infinity); }
      if (own.seen > 0) return;
      tools.rest(z);
      desk.say('gong', 'calm', {});
      does(z, own, 'round');
      own.best = Infinity;
      own.beat = Math.max(own.beat, 0.8);
    }
    if (own.doing === 'back') {
      if (own.t >= G.turn) { does(z, own, 'round'); own.best = Infinity; own.still = 0; } else { tools.quick(z, TURNS, 1); tools.face(z, own.x, own.z); return; }
    }
    walk(z, own, dt, tools);
    own.beat -= dt;
    if (own.beat <= BACKSWING && !tools.acting(z)) {
      own.beat += G.stroke;
      tools.act(z, 'stroke', BACKSWING, 0.12, 0.5);
    }
  }

  /** What a blow counts (src/minds.js): see "What strikes it" above. */
  function harm(z, amount, info) {
    const own = z.mind.own;
    const source = info ? info.source : 'bullet';
    if (source === 'explosion') return amount;
    if (source === 'squad' && own.doing !== 'call') return 0;
    if (info && info.headshot) return Math.max(amount, z.health);
    if (own.doing === 'call' || !info || !info.dir) return amount;
    const back = { x: z.pos.x - info.dir.x * 10, z: z.pos.z - info.dir.z * 10 };
    if (info.dir.x * z.fx + info.dir.z * z.fz >= 0) {
      startled(z, own, back);
      return amount;
    }
    if (clock - own.struck > CARTRIDGE) {
      const meant = clock - onIt <= MEANT;
      own.rings = own.rings.filter((t) => clock - t < G.brass.within);
      if (meant) own.rings.push(clock);
      ctx.events.emit('metal:ring', { position: info.point, dir: info.dir });
      desk.say('gong', 'brass', { n: own.rings.length, of: G.brass.rings });
      if (meant && own.doing !== 'alarm') {
        const tools = ctx.zombies.tools;
        if (own.rings.length >= G.brass.rings) { ring(z, own, 'brass'); lift(z, tools, LIFTED); }
        else { startled(z, own, back); if (own.doing === 'back') tools.act(z, 'brass', 0.16, 0, 0.5); }
      }
    }
    own.struck = clock;
    return 0;
  }

  /** It looks back to where that came from. (Not while it has the player in its light: they are what it looks at.) */
  function startled(z, own, at) {
    if (own.doing !== 'round' && own.doing !== 'back') return;
    does(z, own, 'back');
    own.x = at.x;
    own.z = at.z;
  }

  /** The runners of an alarm: some at once, some again as long as it lives and the player is near enough to hear it. */
  function call(dt) {
    const z = desk.alive('gong');
    const you = desk.survivors[0];
    if (!z || Math.hypot(you.x - z.pos.x, you.z - z.pos.z) > G.alarm.far) { hush(); return; }
    calls.in -= dt;
    if (calls.in > 0) return;
    calls.in += G.alarm.every;
    const n = Math.min(G.alarm.runners, calls.left);
    // From before the player and from behind them by turns: from which side first is its own stream's to say.
    const first = desk.random('gong') < 0.5 ? 0 : 1;
    for (let i = 0; i < n; i++) host.part('road').spawns.take([{ kind: 'spawn', type: 'runner', side: (i + first) % 2 ? 'behind' : 'ahead', why: 'gong' }]);
    calls.left -= n;
    calls.sent += n;
    if (calls.left <= 0) calls.in = Infinity;
  }

  /** Nobody is called any more, nor does anybody still come who has found no place yet. */
  function hush() {
    if (!calls) return;
    calls = null;
    const road = host.part('road');
    if (road && road.spawns) road.spawns.take([{ kind: 'drop', why: 'gong' }]);
  }

  /** The light on the ground: as long as it lives and has not rung. */
  function shine() {
    const z = desk.alive('gong');
    if (!z || !walks(z.mind.own)) { light.hide(); return; }
    reach.stand(z.pos.x, z.pos.z, G.sees);
    light.show(z.pos.x, z.pos.z, z.yaw, reach, Math.min(1, z.mind.own.seen / G.notice));
  }

  /** What of it the player's crosshair rests on, with nothing solid between: 'head', 'body' or null. */
  function underCrosshair() {
    const z = desk.alive('gong');
    const player = ctx.player;
    if (!z || !player.alive || typeof player.getAimDirection !== 'function') return null;       // (a test's stand-in has no eyes)
    player.getEyePosition(eye);
    player.getAimDirection(aim);
    // Most of the time it stands nowhere near the crosshair: no ray is cast then.
    const dx = z.pos.x - eye.x;
    const dz = z.pos.z - eye.z;
    const flat = Math.hypot(aim.x, aim.z);
    const along = (dx * aim.x + dz * aim.z) / (flat || 1);
    if (along < 0 || along > G.heard || Math.abs(dx * aim.z - dz * aim.x) > 2 * z.radius * flat) return null;
    const hit = ctx.zombies.raycast(eye, aim, G.heard);
    if (!hit || hit.zombie !== z) return null;
    const { dist, headshot } = hit;                  // the result is scratch: read before the next ray
    const wall = ctx.world && typeof ctx.world.raycast === 'function' ? ctx.world.raycast(eye, aim, dist) : null;
    if (wall && wall.dist < dist) return null;
    return headshot ? 'head' : 'body';
  }

  /** How many rings of the last `brass.within` seconds count towards an alarm. */
  function rung(own) {
    let n = 0;
    if (own && walks(own)) for (let i = 0; i < own.rings.length; i++) if (clock - own.rings[i] < G.brass.within) n += 1;
    return n;
  }

  return {
    id: 'gong',
    event: 'gong',

    plan(rand, level) {
      const r = level.rounds[Math.floor(rand() * level.rounds.length)];
      return { round: r ? r.id : null, from: Math.floor(rand() * (r ? r.length : 1)), way: rand() < 0.5 ? 1 : -1, dead: false };
    },
    fits: (p, level) => level.rounds.some((r) => r.id === p.round && p.from < r.length),
    enter(p) {
      plan = p;
      round = desk.level.rounds.find((r) => r.id === p.round) || null;
      calls = null;
      clock = 0;
      aimed = null;
      onIt = -Infinity;
      reach = createReach(desk.level);
      if (light) light.remove();
      light = createGongLight(ctx, desk.world.group || ctx.scene, G);
    },
    leave() {
      calls = null;
      aimed = null;
      if (light) light.remove();
      light = null;
    },
    /** The chapter goes for good, with its rounds and its walls. */
    drop() { round = null; reach = null; },
    store: () => ({ ...plan }),
    row() {
      const z = desk.alive('gong');
      const own = z ? z.mind.own : null;
      return {
        round: plan.round, way: plan.way, killed: plan.dead, corner: own ? own.corner : null,
        doing: own ? own.doing : null, seen: own ? own.seen : 0, runners: calls ? calls.sent : 0,
        aimed: own ? aimed : null, rings: rung(own),
      };
    },

    shut: hush,                // (what its alarm still calls would have to come by a shut door)

    due(facts) {
      if (!round || plan.dead || facts.metres < round.metres[0] - G.within || facts.metres > round.metres[1]) return null;
      for (let m = 0; m < round.length; m += LOOK) {
        const at = (((plan.from + plan.way * m) % round.length) + round.length) % round.length;
        placeOnRound(round.path, at, spot);
        if (desk.survivors.some((s) => s.alive && Math.hypot(s.x - spot.x, s.z - spot.z) <= G.sees)) continue;
        if (desk.seen(spot.x, spot.z)) continue;
        const to = round.path[cornerAfter(at)];
        return { x: spot.x, z: spot.z, yaw: Math.atan2(-(to.x - spot.x), -(to.z - spot.z)) };
      }
      return null;
    },

    made(z) {
      const own = z.mind.own;
      own.corner = cornerAfter(metreAt(z.pos.x, z.pos.z));
      own.wait = 0;              // seconds it still stands at a corner
      own.best = Infinity;       // the nearest it has been to the corner it walks to ...
      own.still = 0;             // ... and the seconds since it got any nearer
      own.doing = 'round';
      own.t = 0;                 // seconds it has been doing that
      own.beat = 1;              // seconds to its next stroke
      own.beats = 0;             // strokes that have landed
      own.next = 0;              // ... of them, those the next has been waited for since
      own.seen = 0;              // seconds the player has stood in its light, and less for those since they left it
      own.x = 0; own.z = 0;      // where it looks when it looks at something
      own.lifted = false;
      own.rings = [];            // when the brass rang, the last few seconds
      own.struck = -1;           // when it was struck last
      own.strokes = 0;           // strokes of the alarm so far
      own.by = null;             // what set the alarm off
    },

    think, harm,

    step(dt) {
      clock += dt;
      if (calls) call(dt);
      aimed = underCrosshair();
      if (aimed !== null) onIt = clock;
      shine();
    },

    gone(z, how, asked) {
      if (how === 'dead' && !asked) plan.dead = true;      // (and in the next step nobody is called any more: call())
    },

    /**
     * For the companions (src/campaign/squad.js): is a place none of theirs now, because its light falls
     * on it or is about to. False as soon as it has rung.
     */
    dodge(x, z) {
      const g = desk.alive('gong');
      return !!g && walks(g.mind.own) && lights(g, x, z, G.squad.spare[0], G.squad.spare[1]);
    },
    /** Its alarm rings, or has begun to: for as long as it lives and the player is near enough to be called on. */
    rings() {
      const g = desk.alive('gong');
      if (!g || walks(g.mind.own)) return false;
      return Math.hypot(desk.survivors[0].x - g.pos.x, desk.survivors[0].z - g.pos.z) <= G.alarm.far;
    },
    /**
     * Does it walk within `within` metres of the player and has not turned its back on them? So near that
     * nobody of the squad goes ahead of the player, unless another number is asked for (the Mole's own:
     * special/mole.js). Who walks on behind it has their company before them again.
     */
    near(within = G.squad.lead) {
      const g = desk.alive('gong');
      if (!g || !walks(g.mind.own)) return false;
      const dx = desk.survivors[0].x - g.pos.x;
      const dz = desk.survivors[0].z - g.pos.z;
      const d = Math.hypot(dx, dz);
      return d <= within && dx * g.fx + dz * g.fz >= BACK * d;
    },
  };
}
