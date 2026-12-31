#!/usr/bin/env node
// The film of chapter 2 in the built page, in scenes that are set up on purpose. The first seven are of
// holding and turning (hold and turn in src/zombies.js): light, dark and light again over those who hunt the
// squad. In them the tool is the film. In the others the film is the game's own (src/campaign/film.js).
//
//   node tools/film-scenes.mjs [--root <built page>] [--seeds 6021,6022,...] [--only crowd,states,...]
//        [--jobs 2] [--json out.json]
//
//   crowd    24 hunt four survivors for five seconds; light, dark, light, dark, light. In every light all of
//            them stand within the time a blow takes, none of them strikes, walks or drifts, and all look at the sheet;
//            in every dark nobody sets out before CONFIG.campaign.film.turn.time, and then they all come,
//            none sideways
//   states   one by one, caught in each state there is: at four moments of a blow, staggered, thrown by a
//            blast, climbing out of the ground at three moments, spitting, dead in the step before and in the
//            step after, and the kinds that are never held or not before they are done
//   guns     ten hunt a squad that shoots: the light comes while the companions' bursts are in the air
//   down     the player is on the ground, twelve around them: light, a companion lifts them, dark
//   lift     the light comes, and later the dark, in the middle of a companion's lift
//   grenade  one is thrown at eight who hunt; the light comes while it flies
//   gap      two are held side by side in an opening of the maize and step aside in their turn, and the player
//            has to pass, at a walk and running, with nobody in the way for comparison, alone and with the squad
//
//   pass     the player walks past one that watches, 40 times with 1.1 m between them, 40 times with 0.9; and stands
//            still that near, 40 times: who wakes, and for how long its head was seen to come round before that
//   shots    among twelve that watch: one round, a second of the SMG, and the companions' rounds at somebody who hunts
//   dark     the player puts the film out at the machine: the first step of anybody, the first blow, who hunts at most
//   pause    five seconds of a pause in a dark, in the leader and at the end: the film's clock, on both pages
//   tries    a try lost before the generator, one lost in the station's yard after it and one lost on the ground: each
//            is taken up again where it was stored and played to the end by the mouse bot; from the start of the try on
//            the ground to the hand on the machine
//   nobody   who walks and never fires, with companions and alone; and who stands still at the generator, at the
//            line, at the machine and before the storehouse: what the companions do, what a survivor alone meets
//
// In the first seven the film is not asked: this tool lets it be light and dark by hand, before each step of
// the campaign, as the part `film` does, with that part's numbers and its draws (src/campaign/film-core.js).
// The page runs on the harness's driven clock (tools/campaign-sim.mjs). One line a finding, "ok" or
// "FAULT"; "told" is a finding that is reported and judged by nobody. Exits 1 on a fault or a page error.
import fs from 'node:fs';
import { openCampaignPage, HZ } from './campaign-sim.mjs';
import { CONFIG } from '../src/config.js';
import { mulberry32 } from '../src/mathutil.js';
import { drawReturn, drawTurn, stepAside } from '../src/campaign/film-core.js';

const args = process.argv.slice(2);
const arg = (name, fallback) => { const i = args.indexOf(`--${name}`); return i < 0 ? fallback : args[i + 1]; };
const seeds = arg('seeds', '6021,6022,6023,6024,6025,6026,6027,6028,6029,6030,6031,6032').split(',').map(Number);
const jobs = Number(arg('jobs', 2));
const NAMES = ['crowd', 'states', 'guns', 'down', 'lift', 'grenade', 'gap', 'pass', 'shots', 'dark', 'pause', 'tries', 'nobody'];
const only = arg('only', NAMES.join(',')).split(',');
if (seeds.some((s) => !Number.isInteger(s)) || !(jobs >= 1) || only.some((n) => !NAMES.includes(n))) {
  console.error(`usage: node tools/film-scenes.mjs [--root <built page>] [--seeds 6021,...] [--only ${NAMES.join(',')}] [--jobs 2] [--json out.json]`);
  process.exit(2);
}
const FILM = CONFIG.campaign.film;
const DRIFT = 0.02;       // m one that is held may move
const HELD_IN = 1.25;     // s after the light within which everybody who hunts stands: a blow to its end, and a stagger after it
const FACING = 0.05;      // rad off the sheet at which one counts as turned to it

/** Runs in the page, once: the film's hand, and what the scenes measure with. */
const HAND = ({ ms, draws, turnTime, aside }) => {
  const G = window.__game;
  const { ctx } = G;
  const Z = ctx.zombies;
  const C = ctx.config.campaign;
  Object.assign(C.director.standers, { share: 0, max: 0 });
  Object.assign(C.director.quiet, { length: [1e6, 1e6], afterShutter: [1e6, 1e6], dwell: 1e9 });
  C.director.tide.firstAfter = { metres: 9999, clock: 1e9 };
  C.specials.on = false;
  C.road.cullBeat = 1e9;                 // nobody is taken out who has been left behind: they are put where they are looked at
  const { standerBeat } = C.road;
  G.debug.bot = false;
  const F = window.__film = { on: 'none', since: 0, waiting: new Map(), turned: [], held: [], k: 0, before: null, blows: [], woken: [], said: [], own: new Map(), opening: null };
  const stepAside = new Function(`return ${aside}`)();
  const pump = (seconds) => window.__pump.run(Math.max(1, Math.round(seconds * 60)), ms);
  const sheet = () => G.campaign.chapter.level.film.sheet;
  const yawTo = (z, x, zz) => Math.atan2(-(x - z.pos.x), -(zz - z.pos.z));
  const off = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
  const near = (z) => { let who = null; let d = Infinity; for (const s of ctx.survivors) { if (s.alive === false) continue; const k = Math.hypot(s.pos.x - z.pos.x, s.pos.z - z.pos.z); if (k < d) { d = k; who = s; } } return who; };
  const step = G.campaign.step;
  G.campaign.step = (dt) => {
    F.since += dt;
    if (F.on === 'light') {
      for (const [z, w] of [...F.waiting]) {
        if (!z.alive || z.id !== w.id) { F.waiting.delete(z); F.held.push({ ...w, gone: true }); continue; }
        if (!Z.hold(z, C.film.held.foot)) continue;
        F.waiting.delete(z);
        const s = sheet();
        Z.turn(z, s.x, s.z, 0, draws.back[F.k++ % draws.back.length], true);
        const dx = F.opening ? stepAside(C.film, z.pos.x, F.opening[0], F.opening[1], z.radius) : 0;
        if (dx !== 0) Z.shift(z, dx, 0);
        F.held.push({ ...w, z, struck: z.health < w.health, after: F.since - dt, x: z.pos.x + dx, y: z.pos.z });
      }
    } else if (F.on === 'dark' && F.since >= turnTime - 1e-9) {
      for (const [z, id] of F.turned) if (z.alive && z.id === id && z.dormant) Z.wake(z);
      F.turned = [];
    }
    if (F.before) F.before(dt);
    return step(dt);
  };
  F.light = () => {
    F.on = 'light'; F.since = 0; F.held = []; F.turned = [];
    F.waiting = new Map(Z.list.filter((z) => z.alive && !z.dormant).map((z) => [z, { id: z.id, type: z.type, state: z.state, acting: z.acting, health: z.health }]));
    const s = sheet();
    for (const z of Z.list) if (z.dormant) Z.turn(z, s.x, s.z, 0, draws.back[F.k++ % draws.back.length], true);
  };
  F.dark = () => {
    F.on = 'dark'; F.since = 0; F.waiting.clear(); F.turned = [];
    for (const z of Z.list) {
      if (!z.alive || !z.dormant) continue;
      const s = near(z);
      const d = draws.turn[F.k++ % draws.turn.length];
      Z.turn(z, s.pos.x, s.pos.z, d.wait, d.time);
      F.turned.push([z, z.id]);
    }
  };
  /**
   * A fresh run, everybody at (x, z) looking along yaw: `size` survivors, armed (they shoot and lift) or not; a
   * blow is counted, and hurts nobody while they are `whole`.
   */
  F.start = ({ x, z, yaw = 0, size = 4, armed = false, whole = true, film = false }) => {
    F.on = 'none'; F.before = null; F.opening = null; F.waiting.clear(); F.turned = []; F.held = []; F.blows = []; F.woken = []; F.said = [];
    for (const [b, own] of F.own) b.damage = own;       // (before the mode puts its own shield before it again)
    F.own.clear();
    C.squad.size = size;
    C.squad.armed = armed;
    G.debug.god = false;
    localStorage.removeItem('zombie-night:campaign');
    G.start({ game: 'campaign', chapter: 'c2' });
    C.road.standerBeat = film ? standerBeat : 1e9;
    if (!film) G.campaign.part('film').leave();         // (the tool is the film)
    pump(0.2);
    // (The first of the maize stand there in every run, the level says so: a scene that puts up its own wants none of them.)
    if (!film) for (const z of Z.list.slice()) if (z.alive) Z.remove(z);
    const p = ctx.player;
    ctx.survivors.forEach((b, i) => {
      b.pos.set(x + [0, 1.6, -1.6, 0][i], 0, z + [0, 1.2, 1.2, 2.2][i]);
      if (b.vel) b.vel.set(0, 0, 0);
      const own = b.damage;
      F.own.set(b, own);
      b.damage = (amount, from, source) => { F.blows.push([F.since, b.id || 'you', source]); return whole ? 0 : own.call(b, amount, from, source); };
    });
    p.yaw = yaw; p.pitch = 0;
    pump(0.1);
  };
  /** Somebody at (x, z), whom the companions' rounds do not kill. */
  F.put = (type, x, z, opts = { rise: false }) => { const q = Z.spawn(type, x, z, undefined, opts); if (q) q.health = q.maxHealth = 1e6; return q; };
  /** The player falls to the ground. */
  F.fell = () => F.own.get(ctx.player).call(ctx.player, 1000, new ctx.player.pos.constructor(2, 1, 10), 'walker');
  /** Open ground for a body of radius r. */
  F.free = (x, z, r) => { const c = G.campaign.chapter; return z < 21.4 && c.level.zoneAt(x, z) !== null && c.fields.metresAt(x, z) !== null && !c.world.colliders.some((o) => o.active && x > o.minX - r && x < o.maxX + r && z > o.minZ - r && z < o.maxZ + r); };
  /** The bodies a survivor leans on, themselves or through others: they give way, and that is no drift. */
  F.leant = () => {
    const seen = new Set(); const next = ctx.survivors.slice();
    while (next.length) { const s = next.pop(); for (const z of Z.list) if (!seen.has(z) && Math.hypot(s.pos.x - z.pos.x, s.pos.z - z.pos.z) < s.radius + z.radius + 0.05) { seen.add(z); next.push(z); } }
    return seen;
  };
  F.where = () => { const leant = F.leant(); return F.held.filter((h) => h.z).map((h) => ({ d: h.z.alive && h.z.id === h.id ? Math.hypot(h.z.pos.x - h.x, h.z.pos.z - h.y) : null, dormant: h.z.dormant && h.z.id === h.id,
    touched: leant.has(h.z), off: off(h.z.yaw, yawTo(h.z, sheet().x, sheet().z)), move: h.z.move, sidestep: Math.abs(h.z.sidestep), stuck: h.z.stuckN, state: h.z.state, act: h.z.act })); };
  /**
   * The game's own film on the ground: the generator has run, the audience sits, the player is at the line.
   * `hand`: the new reel has been fetched, and they stand at the machine.
   */
  F.ground = (how = {}, hand = false) => {
    F.start({ x: 3, z: -300, ...how, film: true });
    const c = G.campaign.chapter;
    // A place of the way so many metres on.
    const spot = (metres) => { let at = [0, 0, Infinity]; for (const [x, z] of c.level.route.slice(1).flatMap((b, i) => { const a = c.level.route[i]; return Array.from({ length: 60 }, (_, k) => [a.x + (b.x - a.x) * k / 60, a.z + (b.z - a.z) * k / 60]); })) { const m = c.fields.metresAt(x, z); if (m !== null && Math.abs(m - metres) < at[2]) at = [x, z, Math.abs(m - metres)]; } return at; };
    const before = spot(424); F.place(before[0], before[1]); pump(0.1);
    const part = G.campaign.part('film');
    part.leave(); G.campaign.part('road').calm(); pump(0.1); for (const z of Z.list.slice()) if (z.alive) Z.remove(z);
    part.ready(c);                        // (begun on the far side of the generator, with nobody seated yet)
    const at = spot(438); F.place(at[0], at[1]); pump(0.1);
    F.place(-4, -352.4); pump(0.1);
    if (hand) { const t = part.snapshot().tinAt; F.place(t.x, t.z); pump(0.1); F.place(-4.5, -365.4); }
    return part;
  };
  /** The player and the companions, somewhere else. */
  F.place = (x, z) => ctx.survivors.forEach((b, i) => { b.pos.set(x + [0, 1.6, -1.6, 0][i], 0, z + [0, 1.4, 1.4, 2.4][i]); if (b.vel) b.vel.set(0, 0, 0); });
  /** One that has watched all along. */
  F.back = (type, x, z) => { const q = Z.spawn(type, x, z, undefined, { rise: false, dormant: true, quiet: true }); if (q) { G.campaign.part('film').seat(q); q.health = q.maxHealth = 1e6; } return q; };
  F.empty = () => { for (const z of Z.list.slice()) if (z.alive) Z.damage(z, 1e9, { source: 'scene' }); pump(0.1); };
  /** Holds keys for so long; `each` is asked after every step and may say that it is enough. */
  F.hold = (keys, seconds, each = null) => {
    const step = G.campaign.step; const u = ctx.player.update;
    ctx.player.update = (dt) => { Object.assign(ctx.input.state, keys); return u.call(ctx.player, dt); };
    G.campaign.step = (dt) => { Object.assign(ctx.input.state, keys); return step(dt); };
    let t = 0;
    try { for (; t < seconds * 60; t++) { pump(1 / 60); if (each && each()) break; } } finally {
      G.campaign.step = step; ctx.player.update = u;
      for (const k of Object.keys(keys)) ctx.input.state[k] = typeof keys[k] === 'number' ? 0 : false;
    }
    return t / 60;
  };
  F.pump = pump;
  F.off = off;
  F.yawTo = yawTo;
  F.sheet = sheet;
  ctx.events.on('zombie:wake', (e) => F.woken.push({ t: F.since, on: F.on, id: e.zombie.id, hurt: e.hurt }));
  for (const name of ['campaign:film', 'campaign:end', 'campaign:checkpoint', 'campaign:wake', 'campaign:down', 'campaign:up', 'campaign:squad:lift', 'campaign:squad:setback', 'campaign:squad:down', 'explosion', 'campaign:squad:fire']) ctx.events.on(name, (e) => F.said.push({ name, t: F.since, on: F.on, phase: e.phase, by: e.by, whom: e.whom, source: e.source, why: e.why, kind: e.kind, what: e.what, how: e.how, failed: e.failed, n: e.n, x: e.x, z: e.z }));
};

// ---- the scenes: each runs in the page and answers with plain data ----------------------------------------

const SCENES = {
  crowd: ({ n, seed }) => {
    const F = window.__film; const { ctx } = window.__game; const Z = ctx.zombies;
    const places = [[2, 14], [-3, -369.6], [0, -374.2], [5, -256]];
    const [x, z] = places[seed % places.length];
    F.start({ x, z });
    let k = 0;
    for (let i = 1; k < n && i < 4000; i++) {
      const r = 5 + 13 * ((i * 0.618034) % 1); const a = i * 2.399963;
      const px = x + Math.cos(a) * r; const pz = z + Math.sin(a) * r;
      if (r > 4 && F.free(px, pz, 0.5) && F.put(k % 5 === 4 ? 'runner' : 'walker', px, pz)) k++;
    }
    F.pump(5);
    const out = { n: k, place: [x, z], lights: [], darks: [] };
    const light = () => {
      const states = {}; for (const q of Z.list) states[q.state] = (states[q.state] || 0) + 1;
      F.blows = []; F.woken = []; F.light();
      F.pump(2.5);
      const last = Math.max(...F.held.map((h) => h.after));
      // (Who is shot again before they stand staggers again, and here nobody dies of it: told, and not held against the light.)
      const free = Math.max(0, ...F.held.filter((h) => !h.struck).map((h) => h.after)); const struck = F.held.filter((h) => h.struck).length;
      const mid = F.where();
      F.pump(4);
      const now = F.where();
      out.lights.push({ states, held: F.held.length, waiting: F.waiting.size, last, free, struck, blows: F.blows.length, blowsAfter: F.blows.filter((b) => b[0] > last + 0.02).length, woken: F.woken.length,
        drift: Math.max(...now.map((w) => w.d)), crept: Math.max(0, ...now.filter((w, i) => !w.touched && !mid[i].touched).map((w) => w.d - mid[now.indexOf(w)].d)), shoved: Math.max(0, ...now.filter((w) => w.touched).map((w) => w.d)), touched: now.filter((w) => w.touched).length, off: Math.max(0, ...now.filter((w) => !w.touched).map((w) => w.off)), offShoved: Math.max(0, ...now.filter((w) => w.touched).map((w) => w.off)), moving: now.filter((w) => !w.touched && w.move > 0.02).length,
        side: now.filter((w) => w.sidestep > 0).length, stuck: now.filter((w) => w.stuck > 0).length, busy: now.filter((w) => w.act !== 0 || w.state !== 'chase').length, dormant: now.filter((w) => w.dormant).length });
    };
    const dark = (seconds) => {
      F.blows = []; F.dark();
      const all = F.turned.map(([q, id]) => ({ q, id, x: q.pos.x, z: q.pos.z, first: null }));
      let alert = 0; let sideways = 0;
      for (let i = 0; i < seconds * 60; i++) {
        F.pump(1 / 60);
        const leant = F.leant();
        for (const e of all) if (e.first === null && Math.hypot(e.q.pos.x - e.x, e.q.pos.z - e.z) > 0.04) {
          // (Whoever the squad leans on in this moment gives way, and that is no step: looked at anew from there.)
          if (e.q.dormant && leant.has(e.q)) { e.x = e.q.pos.x; e.z = e.q.pos.z; } else e.first = F.since;
        }
        if (i === 70) { alert = all.filter((e) => Z.alert(e.q)).length; }
        if (i === 73) sideways = all.filter((e) => Math.abs(e.q.sidestep) > 0.05).length;
      }
      const firsts = all.map((e) => e.first).filter((t) => t !== null);
      const reach = all.map((e) => Math.min(...ctx.survivors.map((s) => Math.hypot(s.pos.x - e.q.pos.x, s.pos.z - e.q.pos.z))));
      out.darks.push({ n: all.length, first: Math.min(...firsts), blow: F.blows.length ? F.blows[0][0] : null, alert, sideways, awake: all.filter((e) => !e.q.dormant).length, idle: all.filter((e, i) => reach[i] > 3 && Math.hypot(e.q.pos.x - e.x, e.q.pos.z - e.z) < 1 && !(e.q.queue > 0) && !e.q.blocked).length, preyless: all.filter((e) => e.q.prey < 0).length });
    };
    light(); dark(6); light(); dark(3); light();
    return out;
  },

  states: () => {
    const F = window.__film; const { ctx } = window.__game; const Z = ctx.zombies;
    const V = ctx.player.pos.constructor;
    const rows = [];
    const at = { x: 4, z: 15 };            // (on the road: every distance is along it)
    /** `make` puts one up and answers with it; `ready(z)` says when the light comes. */
    const one = (name, make, ready, expect = 'held', then = null) => {
      F.start({ ...at, size: 1 });
      const z = make();
      let waited = 0;
      while (z && !ready(z) && waited < 600) { F.pump(1 / 60); waited++; }
      if (!z || waited >= 600) { rows.push({ name, expect, never: true }); return; }
      const { id } = z; const state = z.state;
      F.blows = []; F.woken = []; F.light();
      if (then) then(z);
      const p = [z.pos.x, z.pos.z];
      F.pump(3);
      const h = F.held.find((e) => e.z === z && e.id === id) || null;
      const same = z.id === id && z.alive;
      const from = h ? [h.x, h.y] : p;
      const o = { name, expect, state, held: !!h, after: h ? h.after : null, stands: same && z.dormant === true, alive: same, blows: F.blows.length, blowsAfter: h ? F.blows.filter((b) => b[0] > h.after + 0.02).length : null, drift: same ? Math.hypot(z.pos.x - from[0], z.pos.z - from[1]) : null,
        off: same ? F.off(z.yaw, F.yawTo(z, F.sheet().x, F.sheet().z)) : null, up: same ? z.state : null, stance: same ? z.stance !== null : z.stance !== null && z.id === id };
      if (o.stands) {
        F.dark(); F.pump(1.15);
        o.early = Math.hypot(z.pos.x - from[0], z.pos.z - from[1]) - o.drift;
        F.pump(1.5);
        o.comes = !z.dormant && (Math.hypot(z.pos.x - from[0], z.pos.z - from[1]) > 0.5 || F.blows.length > o.blows);
      }
      rows.push(o);
    };
    const W = ctx.config.zombies.walker;
    for (const share of [0.05, 0.6, 1.02, 1.3]) {
      one(`blow ${Math.round(share * 100)}% of its wind-up`, () => F.put('walker', at.x - 1.6, at.z), (z) => z.state === 'attack' && z.acting !== undefined && z.stateT >= W.attackWindup * share && z.stateT > 0);
    }
    one('runner in a blow', () => F.put('runner', at.x - 1.6, at.z), (z) => z.state === 'attack' && z.stateT > 0.1);
    one('stagger', () => { const z = F.put('walker', at.x - 9, at.z); return z; }, (z) => { if (z.state === 'stagger') return true; Z.damage(z, 0.5, { source: 'bullet' }); return z.state === 'stagger'; });
    one('thrown by a blast', () => { const z = F.put('walker', at.x - 9, at.z); F.pump(1); ctx.explode(new V(z.pos.x, 0.5, z.pos.z + 2.6), { radius: 6, damage: 40, source: 'grenade' }); return z; }, () => true);
    for (const t of [0.1, 0.65, 1.2]) one(`climbs, ${t} s of it`, () => F.put('walker', at.x - 9, at.z, {}), (z) => z.state === 'rising' && z.riseT >= t);
    one('spits', () => F.put('spitter', at.x - 9, at.z), (z) => z.state !== 'chase' && z.state !== 'rising', 'told');
    one('a burster, walking', () => F.put('exploder', at.x - 12, at.z), (z) => z.move > 0.5);
    one('a burster about to burst', () => F.put('exploder', at.x - 3, at.z), (z) => z.acting && z.state !== 'chase', 'told');
    one('a brute in a blow', () => F.put('brute', at.x - 2.2, at.z), (z) => z.state === 'attack');
    one('a boss', () => F.put('boss', at.x - 14, at.z), (z) => z.move > 0.3, 'never');
    one('dead in the step before', () => F.put('walker', at.x - 6, at.z), (z) => z.move > 0.5, 'dead', (z) => { Z.damage(z, 1e9, { source: 'bullet' }); });
    one('dead in the step of the light', () => F.put('walker', at.x - 6, at.z), (z) => z.move > 0.5, 'dead', (z) => { F.before = () => { F.before = null; Z.damage(z, 1e9, { source: 'bullet' }); }; });
    one('struck in the step of the light', () => F.put('walker', at.x - 6, at.z), (z) => z.move > 0.5, 'woken', (z) => { F.before = () => { F.before = null; Z.damage(z, 3, { source: 'bullet' }); }; });
    return rows;
  },

  guns: () => {
    const F = window.__film; const { ctx } = window.__game; const Z = ctx.zombies;
    F.start({ x: 2, z: 14, armed: true });
    for (let i = 0; i < 10; i++) { const z = F.put(i % 4 === 3 ? 'runner' : 'walker', -12 + i * 2.8, 10 - Math.abs(i - 4.5)); if (!z) throw new Error('no room'); }
    F.pump(1);
    // The light comes right after a companion has begun to shoot, with somebody staggering.
    let i = 0;
    while (i < 900) { F.said = []; F.pump(1 / 60); i++; if (F.said.some((e) => e.name === 'campaign:squad:fire') && Z.list.some((z) => z.state === 'stagger')) break; }
    const states = {}; for (const q of Z.list) states[q.state] = (states[q.state] || 0) + 1;
    F.said = []; F.woken = []; F.blows = []; F.light();
    F.pump(4);
    return { states, found: i < 900, held: F.held.filter((h) => h.z).length, waiting: F.waiting.size, last: Math.max(...F.held.map((h) => h.after)), woken: F.woken.filter((w) => w.hurt).length, wokenAt: F.woken.map((w) => w.t),
      firedAfter: F.said.filter((e) => e.name === 'campaign:squad:fire' && e.t > 0.05).length, awake: Z.list.filter((z) => !z.dormant).length, blows: F.blows.length };
  },

  down: () => {
    const F = window.__film; const G = window.__game; const { ctx } = G; const Z = ctx.zombies;
    F.start({ x: 2, z: 14, armed: true, whole: false });
    for (let i = 0; i < 12; i++) F.put('walker', 2 + Math.cos(i * 0.52) * 8, 14.5 + Math.sin(i * 0.52) * 5.5);
    F.pump(2.5);
    for (const b of ctx.survivors.slice(1)) b.damage = () => 0;       // (the companions stay on their feet)
    F.fell();
    F.pump(1);
    const down = ctx.player.downed;
    const rec = () => { const r = G.campaign.part('survivor'); return r.records ? r.records[0].bar : null; };
    F.blows = []; F.said = []; F.light();
    F.pump(1);
    const last = Math.max(...F.held.map((h) => h.after));
    const bar = rec();
    let up = null;
    for (let i = 0; i < 60 * 14 && up === null; i++) { F.pump(1 / 60); if (!ctx.player.downed) up = F.since; }
    const w = F.where();
    const o = { down, held: F.held.length, waiting: F.waiting.size, last, blowsAfter: F.blows.filter((b) => b[0] > last + 0.02).length, bar, up, alive: ctx.player.alive, broken: F.said.filter((e) => e.phase === 'broken' && e.t > last).length, drift: Math.max(...w.map((e) => e.d)), awake: w.filter((e) => !e.dormant).length, said: F.said.map((e) => [+e.t.toFixed(2), e.name.replace('campaign:', ''), e.phase || '', e.by || '']) };
    // And the dark falls over one who lies on the ground.
    F.fell();
    F.pump(1.5);
    if (!ctx.player.downed) F.fell();
    F.pump(0.2);
    o.downAgain = ctx.player.downed;
    F.blows = []; F.dark();
    F.pump(6);
    o.firstBlow = F.blows.length ? F.blows[0][0] : null;
    o.all = Z.list.filter((z) => !z.dormant && z.prey >= 0).length;
    return o;
  },

  lift: () => {
    const F = window.__film; const { ctx } = window.__game; const Z = ctx.zombies;
    const run = (when) => {
      F.start({ x: 2, z: 15, armed: true, whole: false });
      // (A companion feels a blow, and stays on their feet.)
      for (const b of ctx.survivors.slice(1)) { const own = F.own.get(b); b.damage = (...a) => { F.blows.push([F.since, b.id]); b.health = 100; return own.apply(b, a); }; }
      F.fell();
      let i = 0; let by = null;
      while (i < 1200 && !by) { F.pump(1 / 60); i++; by = F.said.find((e) => e.name === 'campaign:squad:lift' && e.phase === 'start') || null; }
      if (!by) return { when, never: true };
      // Five at arm's length of whoever lifts: they hunt until the light, or stand there until the dark.
      const lifter = ctx.survivors.find((b) => b.id === by.by).pos;
      F.pump(0.5);
      for (let k = 0; k < 5; k++) {
        const a = Math.atan2(lifter.z - ctx.player.pos.z, lifter.x - ctx.player.pos.x) + (k - 2) * 0.62;
        const z = F.put('walker', lifter.x + Math.cos(a) * 1.35, lifter.z + Math.sin(a) * 1.35, { rise: false, dormant: when === 'dark' });
        if (when === 'dark') Z.watch(z, F.sheet().x, F.sheet().z);
      }
      F.since = 0; F.blows = [];
      F.pump(when === 'light' ? 0.75 : 0.3);
      const before = F.blows.length;
      F.said = []; F.blows = [];
      const states = {}; for (const q of Z.list) states[q.state] = (states[q.state] || 0) + 1;
      if (when === 'light') F.light(); else F.dark();
      let up = null;
      for (let k = 0; k < 60 * 12 && up === null; k++) { F.pump(1 / 60); if (!ctx.player.downed) up = F.since; }
      const hindered = F.said.filter((e) => e.phase === 'broken' || e.name === 'campaign:squad:setback').map((e) => e.t);
      return { when, states, before, up, hindered, held: F.held.length, waiting: F.waiting.size, last: when === 'light' ? Math.max(...F.held.map((h) => h.after)) : null, blows: F.blows.map((b) => b[0]), n: Z.list.length };
    };
    return [run('light'), run('dark')];
  },

  grenade: () => {
    const F = window.__film; const { ctx } = window.__game; const Z = ctx.zombies;
    F.start({ x: 25, z: 15, yaw: Math.PI / 2, size: 1 });       // looking along the road
    ctx.weapons.grenades = Math.max(2, ctx.weapons.grenades);
    const all = [];
    for (let i = 0; i < 8; i++) { const z = F.put('walker', 25 - 9 - Math.floor(i / 4) * 9, 15 + (i % 4 - 1.5) * 1.9); all.push(z); }
    const w = ctx.weapons.update;
    let press = true;
    ctx.weapons.update = (dt) => { if (press) { ctx.input.state.grenadePressed = true; press = false; } return w.call(ctx.weapons, dt); };
    let flies = 0;
    ctx.player.yaw = Math.PI / 2; ctx.player.pitch = 0.05;
    while (flies < 120 && !ctx.weapons.grenadesInFlight.some((g) => g.active)) { F.pump(1 / 60); flies++; }
    F.pump(0.3);
    F.said = []; F.woken = []; F.blows = []; F.light();
    F.pump(0.6);
    const before = { held: F.held.length, waiting: F.waiting.size };
    let t = null; let hurt = [];
    const seen = all.map((z) => z.health);
    for (let i = 0; i < 300 && t === null; i++) { F.pump(1 / 60); if (F.said.some((e) => e.name === 'explosion')) { t = F.since; hurt = all.map((z, k) => z.health < seen[k]); } }
    ctx.weapons.update = w;
    const spots = all.map((z) => [z.pos.x, z.pos.z]);
    const o = { flies, before, blast: t, hurt: hurt.filter(Boolean).length, hurtAsleep: all.filter((z, k) => hurt[k] && z.dormant).length, others: all.filter((z, k) => !hurt[k]).length, othersAwake: all.filter((z, k) => !hurt[k] && !z.dormant).length };
    F.pump(1.5);
    o.othersMoved = Math.max(0, ...all.map((z, k) => (hurt[k] ? 0 : Math.hypot(z.pos.x - spots[k][0], z.pos.z - spots[k][1]))));
    o.hurtCome = all.filter((z, k) => hurt[k] && Math.hypot(z.pos.x - spots[k][0], z.pos.z - spots[k][1]) > 0.5).length;
    return o;
  },

  gap: () => {
    const F = window.__film; const G = window.__game; const { ctx } = G; const Z = ctx.zombies;
    const rows = [];
    // [the opening's x from, x to, and where along z the two stand], one of 4 m and two of 3 m
    for (const [x0, x1, zMid] of [[4, 8, -11.5], [12, 15, -22], [-18, -15, -11.5]]) {
      const mid = (x0 + x1) / 2;
      for (const how of ['walk', 'run']) for (const size of [1, 4]) for (const two of [0, 2]) {
        F.start({ x: mid, z: zMid + 5.3, size });
        const pair = [];
        if (two) {
          // They hunt the player through the opening, side by side, and are held in the middle of it.
          for (const side of [-1, 1]) { const z = F.put('walker', mid + side * 0.42, zMid - 1.5); z.speed = 1.5; pair.push(z); }
          for (let i = 0; i < 240 && pair[0].pos.z < zMid; i++) F.pump(1 / 60);
          F.opening = [x0, x1];
          F.light(); F.pump(2.2);
        }
        const p = ctx.player;
        const T = { near: 0, longest: 0, run: 0, t: 0, least: Infinity };
        const u = ctx.player.update;
        ctx.player.update = (dt) => {
          const s = ctx.input.state;
          s.moveY = 1; s.sprint = how === 'run'; p.yaw = 0;
          // As a person would: where there is the most room, left of the two, between them or right of them.
          if (two && p.pos.z > zMid - 1.2) {
            const edges = [x0 - pair[0].radius, ...pair.map((z) => z.pos.x).sort((a, b) => a - b), x1 + pair[0].radius];
            let to = mid; let most = 0;
            for (let i = 0; i < 3; i++) if (edges[i + 1] - edges[i] > most) { most = edges[i + 1] - edges[i]; to = (edges[i + 1] + edges[i]) / 2; }
            s.moveX = Math.max(-1, Math.min(1, (to - p.pos.x) * 2));
          } else s.moveX = Math.max(-1, Math.min(1, (mid - p.pos.x) * 2));
          return u.call(p, dt);
        };
        const from = p.pos.z; let done = null;
        for (let i = 0; i < 60 * 15 && done === null; i++) {
          F.pump(1 / 60);
          const d = Math.min(Infinity, ...pair.map((z) => Math.hypot(z.pos.x - p.pos.x, z.pos.z - p.pos.z)));
          T.least = Math.min(T.least, d);
          if (d <= ctx.config.campaign.film.touch.near) { T.near += 1 / 60; T.run += 1 / 60; T.longest = Math.max(T.longest, T.run); } else T.run = 0;
          if (p.pos.z < zMid - 5.3) done = (i + 1) / 60;
        }
        ctx.player.update = u;
        ctx.input.state.moveY = 0; ctx.input.state.moveX = 0;
        F.pump(5);
        rows.push({ opening: `${x0}..${x1}`, how, size, two, seconds: done, metres: from - (zMid - 5.3), near: T.near, longest: T.longest, least: Number.isFinite(T.least) ? T.least : null, pushed: two ? Math.max(...F.where().map((w) => w.d)) : 0, apart: two ? Math.abs(pair[0].pos.x - pair[1].pos.x) : null,
          mates: ctx.survivors.slice(1).filter((b) => b.pos.z < zMid - 1).length, held: F.held.length });
      }
    }
    return rows;
  },

  pass: () => {
    const F = window.__film; const G = window.__game; const { ctx } = G; const Z = ctx.zombies;
    const film = F.ground({ size: 1 });
    // On open ground of the village, with nobody else there; the reel is far from its end.
    const lane = { x: 6, z: -340 };
    F.empty(); F.pump(4);
    const T = ctx.config.campaign.film.touch;
    const { look } = Z;
    let first = null;
    Z.look = (z, x, zz, share) => { if (share > 0.02 && first === null) first = F.t; return look(z, x, zz, share); };
    const rows = [];
    const one = (d, how, i) => {
      if (film.snapshot().film !== 'play' || film.snapshot().left < 12) { Z.look = look; F.ground({ size: 1 }); F.empty(); F.pump(4); Z.look = (z, x, zz, share) => { if (share > 0.02 && first === null) first = F.t; return look(z, x, zz, share); }; }
      const side = i % 2 ? 1 : -1;
      const z = F.back(i % 5 === 4 ? 'runner' : 'walker', lane.x + side * d, lane.z);
      const p = ctx.player;
      first = null; F.t = 0; F.said = [];
      let near = 0; let woke = null; let least = Infinity; let where = null;
      const each = () => {
        F.t += 1 / 60;
        const k = Math.hypot(z.pos.x - p.pos.x, z.pos.z - p.pos.z);
        if (k < least) { least = k; where = [z.pos.x, z.pos.z, p.pos.x, p.pos.z, Z.list.filter((o) => o.alive).length].map((v) => +v.toFixed(2)); }
        if (k <= T.near) near += 1 / 60;
        if (woke === null && !z.dormant) woke = F.t;
        return p.pos.z < lane.z - 4 || woke !== null;
      };
      if (how === 'stand') { p.pos.set(lane.x + side * (d - 2.5), 0, lane.z); p.vel.set(0, 0, 0); p.yaw = side > 0 ? -Math.PI / 2 : Math.PI / 2; for (let k = 0; k < 60 && Math.abs(z.pos.x - p.pos.x) > d; k++) { p.pos.x += side * 0.05; F.pump(1 / 60); each(); } p.vel.set(0, 0, 0); F.hold({ moveY: 0 }, 2, () => { p.pos.x = z.pos.x - side * d; p.pos.z = z.pos.z; return each(); }); }
      else { p.pos.set(lane.x, 0, lane.z + 5); p.vel.set(0, 0, 0); p.yaw = 0; F.hold({ moveY: how === 'half' ? 0.5 : 1, sprint: how === 'run' }, 8, each); }
      rows.push({ d, how, where, woke, tell: woke !== null && first !== null ? woke - first : null, near, least, why: F.said.filter((e) => e.name === 'campaign:wake').map((e) => e.why) });
      Z.remove(z);                     // (a body that falls would lie in the next one's way)
    };
    for (let i = 0; i < 40; i++) one(1.1, ['walk', 'half', 'run'][i % 3], i);
    for (let i = 0; i < 40; i++) one(0.9, ['walk', 'half', 'run'][i % 3], i);
    for (let i = 0; i < 40; i++) one(1.1, 'stand', i);
    for (let i = 0; i < 40; i++) one(0.9, 'stand', i);
    Z.look = look;
    return rows;
  },

  shots: () => {
    const F = window.__film; const G = window.__game; const { ctx } = G; const Z = ctx.zombies;
    const ring = () => { for (let i = 0; i < 12; i++) F.back(i % 4 === 3 ? 'runner' : 'walker', 6 + Math.cos(i * 0.524) * (3 + (i % 3) * 2), -340 + Math.sin(i * 0.524) * (3 + (i % 3) * 2)); };
    const W = ctx.weapons;
    const set = (id, seconds) => {
      F.ground({ size: 1 }); F.empty(); F.place(6, -340); F.pump(0.2);
      ring(); F.pump(0.2);
      const slot = W.slots.findIndex((s) => s.def.id === id || s.id === id);
      W.unlock(id);
      F.hold({ switchTo: slot }, 0.02); ctx.input.state.switchTo = null; F.pump(1.5);
      const gun = W.current.id || W.current.def.id;
      ctx.player.pitch = 1.2;                       // over their heads: nobody is hit
      F.said = []; let fired = 0; const count = () => { fired += 1; };
      ctx.events.on('weapon:fire', count);
      F.hold({ fire: true }, seconds, seconds ? null : () => fired > 0);
      ctx.events.off('weapon:fire', count);
      const n = fired;
      F.pump(0.3);
      return { id: gun, seconds, fired: n, woke: F.said.filter((e) => e.name === 'campaign:wake').map((e) => e.why) };
    };
    const out = { one: set('pistol', 0.03), smg: set('smg', 1) };
    // The companions shoot at one who hunts, over the heads and between them.
    F.ground({ size: 4, armed: true }); F.empty(); F.place(6, -340); F.pump(0.2);
    ring();
    F.said = [];
    for (let k = 0; k < 4; k++) { const z = Z.spawn('walker', -14 - k, -336, undefined, { rise: false }); if (z) z.health = z.maxHealth = 4000; }
    F.hold({ moveY: 0 }, 5);
    out.mates = { bursts: F.said.filter((e) => e.name === 'campaign:squad:fire').length, woke: F.said.filter((e) => e.name === 'campaign:wake').map((e) => e.why) };
    return out;
  },

  dark: () => {
    const F = window.__film; const G = window.__game; const { ctx } = G; const Z = ctx.zombies;
    const rows = [];
    for (const size of [4, 1]) {
      F.ground({ size, armed: false }, true);
      F.pump(0.2);
      const film = G.campaign.part('film');
      F.said = [];
      F.hold({ use: true }, 2, () => F.said.some((e) => e.phase === 'dark'));
      const all = Z.list.filter((z) => z.alive && z.dormant).map((z) => ({ z, id: z.id, x: z.pos.x, y: z.pos.z }));
      F.since = 0; F.blows = [];
      let first = null; let most = 0; let turned = 0;
      F.hold({ moveY: 0 }, 6, () => {
        if (first === null && all.some((e) => e.z.id === e.id && Math.hypot(e.z.pos.x - e.x, e.z.pos.z - e.y) > 0.04)) first = F.since;
        most = Math.max(most, all.filter((e) => e.z.id === e.id && e.z.alive && !e.z.dormant).length);
        turned = Math.max(turned, film.snapshot().turned);
        return film.snapshot().film !== 'dark';
      });
      rows.push({ size, backs: all.length, first, blow: F.blows.length ? F.blows[0][0] : null, most, turned, state: film.snapshot().state });
    }
    return rows;
  },

  pause: ({ page }) => {
    const F = window.__film; const G = window.__game;
    const rows = [];
    const film = F.ground({ size: 4, armed: false }, true);
    const at = (when) => {
      F.pump(0.3);
      const a = film.snapshot();
      G.pause(); F.pump(5);
      const b = film.snapshot();
      G.resume(); F.pump(1 / 60);
      rows.push({ page, when, moved: b.time - a.time, light: b.light - a.light, state: a.state, after: b.state, mode: G.snapshot().mode, on: film.snapshot().time - b.time });
    };
    F.hold({ use: true }, 2, () => film.snapshot().film === 'dark');
    at('in the dark');
    F.hold({ moveY: 0 }, 12, () => film.snapshot().state === 'leader');
    at('in the leader');
    F.hold({ moveY: 0 }, 12, () => film.snapshot().state === 'last');
    F.place(-16.5, -383.2);
    F.hold({ moveY: 0 }, 40, () => film.snapshot().state === 'over');
    at('at the end');
    return rows;
  },

  tries: ({ seed }) => {
    const F = window.__film; const G = window.__game; const { ctx } = G; const Z = ctx.zombies;
    const rows = [];
    const lose = (metres, state) => {
      // A run of the mouse bot, whom nobody can hurt until it is where the try is to be lost.
      const C = ctx.config.campaign;
      Object.assign(C.squad, { size: 4, armed: true });
      F.start({ x: 2, z: 13, armed: true, film: true });
      for (const [b, own] of F.own) b.damage = own; F.own.clear();
      G.campaign.botKind = 'shooter'; G.debug.bot = true; G.debug.god = true;
      let i = 0;
      const film = G.campaign.part('film');
      while (i < 60 * 420 && !(G.campaign.snapshot().metres >= metres && (!state || film.snapshot().state === state))) { F.pump(1 / 6); i += 10; }
      G.debug.god = false; G.debug.bot = false;
      F.said = [];
      for (let k = 0; k < 400 && G.campaign.snapshot().state === 'playing'; k++) { for (const b of ctx.survivors) if (b.alive !== false && !b.downed) b.damage(1000, b.pos, 'melee'); F.pump(0.25); }
      const lost = { at: +G.campaign.snapshot().metres.toFixed(0), after: +(i / 60).toFixed(0), state: G.campaign.snapshot().state };
      F.said = [];
      G.start({ game: 'campaign', chapter: 'c2', resume: true });
      F.pump(0.1);
      const from = { chapter: G.campaign.chapter.id, metres: +G.campaign.snapshot().metres.toFixed(0), checkpoint: G.campaign.snapshot().checkpoint, film: film.snapshot() && { state: film.snapshot().state, gen: film.snapshot().gen } };
      G.debug.bot = true;
      let t = 0; let hand = null; let falls = 0;
      while (t < 60 * 420 && G.campaign.snapshot().state === 'playing') { F.pump(1 / 6); t += 10; if (hand === null && F.said.some((e) => e.phase === 'hand' && e.what === 'reel')) hand = t / 60; }
      falls = F.said.filter((e) => e.name === 'campaign:down').length;
      const seats = film.snapshot() ? film.snapshot().seats : null;
      G.debug.bot = false;
      rows.push({ lost, from, state: G.campaign.snapshot().state, clock: +(t / 60).toFixed(0), hand, falls, seats });
    };
    void seed; void Z;
    lose(150, null); lose(330, null); lose(470, 'tail');
    return rows;
  },

  nobody: () => {
    const F = window.__film; const G = window.__game; const { ctx } = G;
    const rows = [];
    // Stands where they are put and touches nothing; the companions are armed and mortal, and so is the player.
    const stand = (name, size, set, max) => {
      set(size);
      for (const [b, own] of F.own) b.damage = own; F.own.clear();
      F.said = []; F.since = 0;
      const film = G.campaign.part('film');
      let t = 0;
      const said = () => F.said.filter((e) => e.name === 'campaign:film').map((e) => `${e.t.toFixed(0)} ${e.phase}${e.kind ? ` ${e.kind}` : e.what ? ` ${e.what}` : ''}${e.by ? ` ${e.by}` : ''}`);
      while (t < max && G.campaign.snapshot().state === 'playing' && film.snapshot().door !== 'open') { F.pump(0.5); t += 0.5; }
      const p = ctx.player;
      rows.push({ name, size, seconds: t, state: G.campaign.snapshot().state, health: Math.round(p.health), downed: !!p.downed, falls: F.said.filter((e) => e.name === 'campaign:down').length, mates: ctx.survivors.slice(1).map((b) => (b.alive === false ? 'dead' : b.downed ? 'down' : Math.round(b.health))), film: film.snapshot() && film.snapshot().state, gen: film.snapshot() && film.snapshot().gen, said: said().filter((q) => /power|can|tin|reel|ran|over|open|hand|line|dark/.test(q)).slice(0, 24) });
    };
    for (const size of [4, 1]) {
      stand('at the generator', size, (n) => { F.start({ x: 2, z: -178, size: n, armed: true, whole: false, film: true }); }, 90);
      stand('at the line', size, (n) => { F.ground({ size: n, armed: true, whole: false }); }, 240);
      stand('at the machine', size, (n) => { F.ground({ size: n, armed: true, whole: false }, true); F.hold({ use: true }, 0.2); }, 180);
    }
    return rows;
  },
};

// ---- the judge --------------------------------------------------------------------------------------------

const f = (v, n = 2) => (v === null || v === undefined ? '-' : (+v).toFixed(n));
const JUDGE = {
  crowd(o, say) {
    o.lights.forEach((l, i) => {
      const states = Object.entries(l.states).map(([k, v]) => `${v} ${k}`).join(', ');
      say(l.held === o.n && l.waiting === 0 && l.dormant === o.n && l.woken === 0, `light ${i + 1} over ${o.n} (${states}): ${l.dormant} stand, ${l.waiting} do not`);
      say(l.free <= HELD_IN, `light ${i + 1}: the last of them after ${f(l.free)} s (${l.struck} shot again on the way, the last after ${f(l.last)})`);
      say(l.blowsAfter === 0, `light ${i + 1}: ${l.blows} blows that had begun, ${l.blowsAfter} after the last was held`);
      say(l.crept <= DRIFT && l.moving === 0 && l.busy === 0 && l.side === 0 && l.stuck === 0, `light ${i + 1}: none walks or drifts (${f(l.crept, 3)} m in 4 s; since it was held at most ${f(l.drift, 3)} m, ${l.touched} leant on by the squad), ${l.moving + l.busy} with anything on, ${l.side} with a sidestep, ${l.stuck} with a count of the watchdog`);
      say(l.off <= FACING, `light ${i + 1}: all look at the sheet (at most ${f(l.off, 3)} rad off; who was shoved aside by the squad ${f(l.offShoved, 3)})`);
    });
    o.darks.forEach((d, i) => {
      say(d.first >= FILM.turn.time - 1e-6, `dark ${i + 1}: the first step after ${f(d.first)} s, the first blow after ${f(d.blow)} s`);
      say(d.alert === d.n && d.awake === d.n && d.sideways === 0 && d.preyless === 0, `dark ${i + 1}: ${d.alert} of ${d.n} have eyes for somebody before that, ${d.awake} hunt, ${d.sideways} sideways, ${d.preyless} hunt nobody`);
      say(d.idle === 0, `dark ${i + 1}: ${d.idle} neither got on, nor stand by somebody, nor wait behind those who do`);
    });
  },
  states(rows, say, told) {
    for (const r of rows) {
      const line = `${r.name}: caught in '${r.state}', held ${r.held ? `after ${f(r.after)} s` : 'never'}, ${r.stands ? 'stands' : r.alive ? 'awake' : 'dead'}, blows ${r.blows}${r.blowsAfter ? ` (${r.blowsAfter} after that)` : ''}, moved ${f(r.drift, 3)} m`;
      if (r.never) { say(false, `${r.name}: the state never came`); continue; }
      if (r.expect === 'told') { told(line); continue; }
      if (r.expect === 'held') say(r.held && r.stands && r.after <= HELD_IN && r.blowsAfter === 0 && r.drift <= DRIFT && r.off <= FACING && r.up === 'chase' && r.early <= DRIFT && r.comes, `${line}; in the dark ${r.comes ? 'it comes' : 'it does not come'}`);
      if (r.expect === 'never') say(!r.held && !r.stands, line);
      if (r.expect === 'dead') say(!r.alive && !r.stands, line);
      if (r.expect === 'woken') say(r.held && !r.stands && r.alive, line);
    }
  },
  guns(o, say, told) {
    say(o.found && o.waiting === 0, `the light over ${Object.entries(o.states).map(([k, v]) => `${v} ${k}`).join(', ')}, a burst in the air: ${o.held} held, the last after ${f(o.last)} s`);
    say(o.woken === 0, `${o.woken} of them were woken again by a companion's round${o.woken ? ` (${o.wokenAt.map((t) => f(t)).join(', ')} s)` : ''}`);
    say(o.awake === o.woken, `${o.awake} awake after 4 s`);
    told(`bursts begun after the light: ${o.firedAfter}`);
  },
  down(o, say, told) {
    say(o.down && o.waiting === 0 && o.last <= HELD_IN, `the player on the ground: ${o.held} held, the last after ${f(o.last)} s`);
    say(o.blowsAfter === 0 && o.awake === 0 && o.drift <= 0.35, `${o.blowsAfter} blows after that; a body that was pushed by those who came to lift moved at most ${f(o.drift, 3)} m, ${o.awake} awake`);
    say(o.up !== null && o.alive && o.broken === 0, `lifted ${f(o.up)} s after the light, ${o.broken} lifts broken`);
    say(o.firstBlow === null || o.firstBlow >= FILM.turn.time, `the dark over one who lies there: first blow after ${f(o.firstBlow)} s, ${o.all} hunt`);
    if (!o.downAgain) told('the player did not go down a second time');
  },
  lift(rows, say) {
    for (const r of rows) {
      if (r.never) { say(false, `the lift before the ${r.when} never began`); continue; }
      const at = (list) => (list.length ? ` (${list.map((t) => f(t)).join(', ')} s)` : '');
      if (r.when === 'light') say(r.up !== null && r.waiting === 0 && r.blows.every((t) => t <= r.last + 0.02) && r.hindered.every((t) => t <= r.last + 0.02),
        `the light in the middle of a lift, ${r.n} at arm's length (${Object.entries(r.states).map(([k, v]) => `${v} ${k}`).join(', ')}): the last held after ${f(r.last)} s, ${r.blows.length} blows${at(r.blows)}, the lift set back ${r.hindered.length} times, done after ${f(r.up)} s`);
      else say(r.blows.every((t) => t >= FILM.turn.time) && r.up !== null, `the dark in the middle of a lift, ${r.n} at arm's length: ${r.blows.length} blows${at(r.blows.slice(0, 4))}, set back ${r.hindered.length} times, done after ${f(r.up)} s`);
    }
  },
  grenade(o, say) {
    say(o.blast !== null && o.before.waiting === 0 && o.before.held === 8, `the light while it flies: ${o.before.held} held before it goes off, ${f(o.blast)} s after the light`);
    say(o.hurt > 0 && o.hurtAsleep === 0 && o.hurtCome === o.hurt, `${o.hurt} hurt by it, ${o.hurtAsleep} of them still stand, ${o.hurtCome} come`);
    say(o.others > 0, `${o.others} out of its reach`);
    say(o.othersAwake === 0 && o.othersMoved <= DRIFT, `${o.others} not hurt: ${o.othersAwake} awake, moved ${f(o.othersMoved, 3)} m`);
  },
  gap(rows, say, told) {
    for (const r of rows.filter((q) => q.two)) {
      const free = rows.find((q) => !q.two && q.opening === r.opening && q.how === r.how && q.size === r.size);
      say(r.held === 2 && r.seconds !== null && r.seconds <= free.seconds + 1.5, `opening x ${r.opening}, ${r.how}, ${r.size === 1 ? 'alone' : 'four'}: through in ${f(r.seconds)} s, ${f(free.seconds)} s without the two (${f(r.apart)} m apart)`);
      say(r.longest < FILM.touch.hold, `   nearest ${f(r.least)} m, at most ${f(r.longest)} s on end within ${FILM.touch.near} m, one pushed ${f(r.pushed)} m`);
      if (r.size > 1) told(`   ${r.mates} of 3 companions through 5 s later, ${free.mates} without the two`);
    }
  },
  pass(rows, say, told) {
    const of = (d, stands) => rows.filter((r) => r.d === d && (r.how === 'stand') === stands);
    const woke = (list) => list.filter((r) => r.woke !== null);
    for (const stands of [false, true]) {
      const far = of(1.1, stands);
      say(woke(far).length === 0, `${stands ? 'stands' : 'walks past'} with 1.1 m between them, ${far.length} times: ${woke(far).length} wake (nearest ${f(Math.min(...far.map((r) => r.least)))} m)`);
    }
    const near = of(0.9, true);
    const tells = woke(near).map((r) => r.tell);
    say(woke(near).length === near.length && near.every((r) => r.why.length === 1 && r.why[0] === 'touch'), `stands with 0.9 m between them, ${near.length} times: ${woke(near).length} wake, each it alone`);
    say(Math.min(...tells) >= FILM.touch.hold - 0.02, `its head comes round at least ${f(Math.min(...tells))} s before it is awake (at most ${f(Math.max(...tells))})`);
    const by = of(0.9, false);
    for (const how of ['walk', 'half', 'run']) told(`goes past with 0.9 m between them, ${how}: ${woke(by.filter((r) => r.how === how)).length} of ${by.filter((r) => r.how === how).length} wake, within ${FILM.touch.near} m for ${f(Math.max(...by.filter((r) => r.how === how).map((r) => r.near)))} s at most`);
  },
  shots(o, say, told) {
    say(o.one.fired === 1 && o.one.woke.length === 3 && o.one.woke.every((w) => w === 'shot'), `${o.one.fired} round of the ${o.one.id}: ${o.one.woke.length} turn`);
    say(o.smg.fired > 5 && o.smg.woke.length >= 3 && o.smg.woke.length <= 6 && o.smg.woke.every((w) => w === 'shot'), `a second of the ${o.smg.id}, ${o.smg.fired} rounds: ${o.smg.woke.length} turn`);
    say(o.mates.bursts > 3 && o.mates.woke.filter((w) => w !== 'hurt').length === 0, `the companions' ${o.mates.bursts} bursts: ${o.mates.woke.filter((w) => w !== 'hurt').length} turn at the sound`);
    told(`struck by a companion's round that was meant for somebody else: ${o.mates.woke.filter((w) => w === 'hurt').length}`);
  },
  dark(rows, say) {
    for (const r of rows) {
      say(r.first !== null && r.first >= FILM.turn.time - 1e-6, `${r.size === 1 ? 'alone' : 'four'} at the machine, ${r.backs} watch: the film stops, the first step of anybody after ${f(r.first)} s`);
      say(r.blow === null || r.blow >= 1.6, `   the first blow after ${f(r.blow)} s`);
      say(r.most <= FILM.free.per * r.size, `   at most ${r.most} of them hunt at once, ${r.turned} have turned`);
    }
  },
  pause(rows, say) {
    for (const r of rows) say(Math.abs(r.moved) <= 0.05 && r.state === r.after, `${r.page}, a pause of 5 s ${r.when} ('${r.state}'): the film's clock moves ${f(r.moved, 3)} s, the light ${f(r.light, 3)}`);
  },
  tries(rows, say, told) {
    rows.forEach((r, i) => {
      const at = r.from.checkpoint && typeof r.from.checkpoint === 'object' ? r.from.checkpoint.reached : r.from.checkpoint;
      // (The crowd of the road's last dark may leave the audience a few places short; from the village on there is none.)
      say(r.from.chapter === 'c2' && at === ['start', 'station', 'village'][i] && r.lost.state === 'failed' && r.state === 'done' && (i < 2 || r.seats === FILM.seats.n), `lost at metre ${r.lost.at} (${r.lost.after} s in), begun again in ${r.from.chapter} at '${at}' (metre ${r.from.metres}, the generator ${r.from.film && r.from.film.gen}): ${r.state} after ${r.clock} s, ${r.falls} falls, ${r.seats} watch`);
      if (i === 2) say(r.hand !== null && r.hand <= 40, `   from the start of that try to the hand on the machine ${f(r.hand, 1)} s`);
    });
    told('the bot of these runs is the mouse player');
  },
  nobody(rows, say, told) {
    for (const r of rows) {
      const line = `${r.size === 1 ? 'alone' : 'with three companions'}, stands ${r.name} and does nothing: ${r.state} after ${f(r.seconds, 0)} s, ${r.falls} falls, health ${r.health}${r.mates.length ? `, companions ${r.mates.join(' ')}` : ''}, ${r.film}, generator ${r.gen}; ${r.said.join(', ')}`;
      if (r.name === 'at the generator') say(r.gen === 'runs' || r.state === 'failed', line);
      else told(line);
    }
  },
};

const results = {};
let faults = 0;
/** A page in which the scenes can be played. */
async function open(seed, page) {
  const s = await openCampaignPage({ root: arg('root', undefined), seed, page, preset: 'low', ratio: 1, lang: 'en' });
  const rand = mulberry32(seed);
  const draws = { turn: Array.from({ length: 256 }, () => drawTurn(FILM, rand)), back: Array.from({ length: 256 }, () => drawReturn(FILM, rand)) };
  await s.page.evaluate(HAND, { ms: s.stepMs, draws, turnTime: FILM.turn.time, aside: stepAside.toString() });
  return s;
}
async function onPhone(seed) {
  const s = await open(seed, 'touch');
  try { return await s.page.evaluate(SCENES.pause, { page: 'phone' }); } finally { await s.close(); }
}
async function play(seed) {
  const lines = [`seed ${seed}`];
  const s = await open(seed, 'desktop');
  const out = results[seed] = {};
  try {
    for (const name of NAMES) {
      if (!only.includes(name)) continue;
      out[name] = await s.page.evaluate(SCENES[name], { n: 24, seed, page: 'desktop' });
      if (name === 'pause') out[name].push(...await onPhone(seed));
      lines.push(`  ${name}`);
      JUDGE[name](out[name], (ok, text) => { if (!ok) faults++; lines.push(`    ${ok ? 'ok   ' : 'FAULT'} ${text}`); }, (text) => lines.push(`    told  ${text}`));
    }
    const errors = s.errors();
    if (errors.length) { faults += errors.length; lines.push(...errors.slice(0, 3).map((e) => `    FAULT the page: ${e.split('\n').slice(0, 3).join(' | ')}`)); }
  } catch (err) { faults++; lines.push(`    FAULT ${err.message.split('\n').slice(0, 4).join(' | ')}`); } finally { await s.close(); }
  console.log(lines.join('\n'));
}
const queue = seeds.slice();
await Promise.all(Array.from({ length: Math.min(jobs, seeds.length) }, async () => { while (queue.length) await play(queue.shift()); }));
if (arg('json', null)) fs.writeFileSync(arg('json'), JSON.stringify(results, null, 1));
console.log(`\n${seeds.length} seeds at ${HZ} steps a second: ${faults ? `${faults} faults` : 'no fault'}`);
process.exit(faults ? 1 : 0);
