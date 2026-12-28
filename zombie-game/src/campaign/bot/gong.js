// A habit of the campaign's bots (src/campaign/bot.js): the Gong-Beater (src/campaign/special/gong.js).
// It is left alone: nobody shoots at it before it has rung. What a person does who has seen its
// lantern is keep out of the light, wait until it has gone by, and walk on behind it. When it has
// rung it is awake like any other, and the fight habit has it.
//
// The bot knows of it what a player can see. The figure, where it stands and which way it faces, as
// long as it is in the picture and nothing is between (me.shy, src/campaign/bot.js). Its lantern on
// the radar, through walls too, and which way that has moved in the last second. The light on the
// ground, which has the shape of what it sees. And the arc that stays on the screen while it has the
// player in its light, which says from which side. It does not know the round.
//
// It judges where the light will be in the next seconds as if the figure walked straight on, and it
// does not come within the light's length of it from the front or the side, where the next turn of
// the round would find it: it lets it go by and follows. All of that a moment late. What is new it
// notices as late as this player notices anything (me.reaction), and what changes about a thing it
// has its eye on it answers half as late. A newcomer, who needs a second, is therefore often seen;
// a practised player seldom.
import { CONFIG } from '../../config.js';
import { isShy } from '../../minds.js';

const LOOKS = [0, 1, 2];       // seconds ahead at which the light is judged
const MARGIN = 1.5;            // metres farther than the light goes that are kept clear of
const EDGE = (8 * Math.PI) / 180;  // ... and radians beside it
const STEPS = [2.5, 5, 8, 11]; // metres of the way ahead that must stay dark before it walks on
const NEXT = 8;                // ... and metres of it that must not lead within its light's length from the front
const RADAR = 40;              // metres the radar shows (src/hud.js)
const TREND = 1;               // seconds over which a point of the radar is seen to move ...
const MOVED = 0.4;             // ... and metres: less than that, and it stands and may face anywhere
const REFUGE = [1.5, 3, 5, 8, 12]; // metres at which it looks for a dark place, in WAYS directions
const WAYS = 16;
const PATIENCE = 20;           // seconds it waits in one try before it walks on whatever comes
const BUSY = 8;                // metres: with something awake this near, that is what it deals with
const BEHIND = -0.5;           // cosine of the angle from the way it faces beyond which one is behind it
const WATCHED = 0.5;           // share of the reaction an answer takes about a thing the eye is on already
const AGAIN = 0.4;             // seconds it holds to the dark place it has picked
const KNOWN = 3;               // seconds the place where it was seen last still counts
const EYE = 1.5;               // metres above the ground at which its light is judged

export function createGong(ctx, me) {
  const G = CONFIG.campaign.specials.gong;
  const G_SPEED = CONFIG.campaign.zombies.gong.speed;
  const from = { x: 0, y: EYE, z: 0, set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; } };
  const ray = { x: 0, y: 0, z: 0 };
  const way = { x: 0, z: 0 };
  const cosEdge = Math.cos((G.view * Math.PI) / 180 + EDGE);
  let known = null;            // {x, z, fx, fz, at}: where it stood and faced when it was seen last
  let told = null;             // the same from the arc: it has the player in its light
  let answer = '';             // 'hide', 'wait' or '' (walk on): what would be right now ...
  let since = 0;               // ... and for how long that has been so
  let doing = '';              // what the bot has got round to
  let waited = 0;
  let refuge = null;
  let refugeFor = 0;
  const dot = { z: null, first: 0, x: 0, zz: 0, at: 0, seenX: 0, seenZ: 0, fx: 0, fz: 0 };     // its point on the radar
  if (ctx.events && typeof ctx.events.on === 'function') {
    ctx.events.on('campaign:special:gong', (e) => {
      if (!e || !ctx.player) return;
      if (e.phase === 'look') {
        const d = Math.hypot(ctx.player.pos.x - e.x, ctx.player.pos.z - e.z) || 1;
        told = { x: e.x, z: e.z, fx: (ctx.player.pos.x - e.x) / d, fz: (ctx.player.pos.z - e.z) / d, at: 0 };
      } else if (e.phase !== 'stroke' && e.phase !== 'brass') told = null;
    });
  }

  function reset() {
    known = null;
    told = null;
    answer = '';
    since = 0;
    doing = '';
    waited = 0;
    refuge = null;
    refugeFor = 0;
    dot.z = null;
  }

  /** Its point on the radar: where it is, and the way it has gone in the last second (none: 0, 0). False: not there, or not noticed yet. */
  function onRadar() {
    const pos = ctx.player.pos;
    const z = ctx.zombies.list.find((one) => one.type === 'gong' && one.alive && isShy(one) && Math.hypot(one.pos.x - pos.x, one.pos.z - pos.z) <= RADAR);
    if (!z) { dot.z = null; return false; }
    dot.x = z.pos.x; dot.zz = z.pos.z;
    if (dot.z !== z) { dot.z = z; dot.first = dot.at = me.time; dot.seenX = dot.x; dot.seenZ = dot.zz; dot.fx = dot.fz = 0; }
    if (me.time - dot.at >= TREND) {
      const dx = dot.x - dot.seenX;
      const dz = dot.zz - dot.seenZ;
      const d = Math.hypot(dx, dz);
      if (d >= MOVED) { dot.fx = dx / d; dot.fz = dz / d; }
      dot.at = me.time; dot.seenX = dot.x; dot.seenZ = dot.zz;
    }
    return me.time - dot.first >= me.reaction;
  }

  /** Is there a wall between two places, at the height of its light? */
  function walled(ax, az, bx, bz) {
    const dx = bx - ax;
    const dz = bz - az;
    const d = Math.hypot(dx, dz);
    if (d < 0.05) return false;
    from.set(ax, EYE, az);
    ray.x = dx / d; ray.y = 0; ray.z = dz / d;
    const hit = ctx.world.raycast(from, ray, d);
    return !!hit && hit.dist < d - 0.05;
  }

  /** Does its light fall on a place now or in the next seconds, as far as can be told from how it walks? */
  function willBeLit(g, x, z) {
    for (const t of LOOKS) {
      const gx = g.x + g.fx * G_SPEED * t;
      const gz = g.z + g.fz * G_SPEED * t;
      const dx = x - gx;
      const dz = z - gz;
      const d = Math.hypot(dx, dz);
      if (d > G.sees + MARGIN) continue;
      if (d > 0.5 && (dx * g.fx + dz * g.fz) / d < cosEdge) continue;
      if (!walled(gx, gz, x, z)) return true;
    }
    return false;
  }

  /** Is a place within the length of its light, in front of it or beside it, with nothing between? */
  function inReach(g, x, z) {
    const dx = x - g.x;
    const dz = z - g.z;
    const d = Math.hypot(dx, dz);
    if (d > G.sees + MARGIN || (dx * g.fx + dz * g.fz) < BEHIND * d) return false;
    return !walled(g.x, g.z, x, z);
  }

  /** The nearest place in the dark that can be walked to straight, or null. */
  function darkPlace(g) {
    const pos = ctx.player.pos;
    const ground = me.chapter.fields.bySurvivor && me.chapter.fields.bySurvivor[0] ? me.chapter.fields.bySurvivor[0] : me.chapter.fields.route;
    for (const r of REFUGE) {
      let best = null;
      let bestAway = -Infinity;
      for (let k = 0; k < WAYS; k++) {
        const a = (k / WAYS) * Math.PI * 2;
        const x = pos.x + Math.sin(a) * r;
        const z = pos.z + Math.cos(a) * r;
        if (!ground.isWalkable(x, z) || !ground.isWalkable((x + pos.x) / 2, (z + pos.z) / 2)) continue;
        if (walled(pos.x, pos.z, x, z) || willBeLit(g, x, z)) continue;
        const away = Math.hypot(x - g.x, z - g.z);
        if (away > bestAway) { bestAway = away; best = { x, z }; }
      }
      if (best) return best;
    }
    return null;
  }

  function step(dt) {
    let g = null;
    for (const e of me.shy) {
      if (e.z.type !== 'gong' || !e.seen) continue;
      if (!known) known = { x: 0, z: 0, fx: 0, fz: 0, at: 0 };
      known.x = e.z.pos.x; known.z = e.z.pos.z; known.fx = e.z.fx; known.fz = e.z.fz; known.at = me.time;
    }
    if (onRadar() && (!known || known.at !== me.time)) {
      if (!known) known = { x: 0, z: 0, fx: 0, fz: 0, at: 0 };
      known.x = dot.x; known.z = dot.zz; known.fx = dot.fx; known.fz = dot.fz; known.at = me.time;
    }
    if (known && me.time - known.at > KNOWN) known = null;
    if (known) g = known;
    else if (told) g = told;
    if (!g) { answer = ''; since = 0; doing = ''; refuge = null; return false; }

    // ---- what would be right now ----
    const pos = ctx.player.pos;
    let right = '';
    if (told || willBeLit(g, pos.x, pos.z)) right = 'hide';
    else if (waited < PATIENCE) {
      me.chapter.fields.route.sampleDir(pos.x, pos.z, way);
      const within = inReach(g, pos.x, pos.z);
      for (const m of STEPS) {
        const x = pos.x + way.x * m;
        const z = pos.z + way.z * m;
        if (willBeLit(g, x, z) || (!within && m <= NEXT && inReach(g, x, z))) right = 'wait';
      }
    }
    if (right !== answer) { answer = right; since = 0; } else since += dt;
    if (doing !== answer && since >= me.reaction * WATCHED) { doing = answer; refuge = null; }
    if (doing === '') return false;
    // Something awake at arm's length, or in sight while it only waits: that comes first.
    const near = me.awake[0];
    if (near && (near.d < BUSY || doing === 'wait')) return false;

    me.turn(Math.atan2(-(g.x - pos.x), -(g.z - pos.z)), 0, dt);
    if (doing === 'wait') { waited += dt; me.stop(); return true; }
    refugeFor -= dt;
    if (!refuge || refugeFor <= 0) { refuge = darkPlace(g); refugeFor = AGAIN; }
    let wx = pos.x - g.x;                      // no dark place to be found: away from it
    let wz = pos.z - g.z;
    if (refuge) { wx = refuge.x - pos.x; wz = refuge.z - pos.z; }
    const len = Math.hypot(wx, wz);
    if (len > 0.15) me.walk(wx / len, wz / len, true); else me.stop();
    return true;
  }

  return { name: 'gong', reset, step };
}
