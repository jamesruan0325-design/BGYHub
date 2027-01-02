#!/usr/bin/env node
// Those who walk to the film on the dyke of chapter 2 (src/campaign/filmwalk.js), in the built page, in scenes
// that are set up on purpose: what a player can do to them, and whether they still arrive.
//
//   node tools/walk-scenes.mjs [--root <built page>] [--seeds 7413,7414,...] [--only alone,stand,...]
//        [--jobs 2] [--json out.json]
//
//   alone    nobody is near: all of them from the north shutter to their places, over every cross way
//   stand    the player stands still in their way, at five places of it, each at a bend or on a leg, until the last has passed
//   follow   the player goes after them at three metres, for a minute
//   pass     the player runs past all of them on the other edge, with the squad and alone
//   width    the four stand across the whole dyke for 25 s, and give way
//   lift     a companion lies in their way, and another lifts them there
//   shot     one round among them
//   grenade  one is thrown at their feet
//   dark     the dark of the dyke over them, and light again
//   tries    a try lost on the dyke, taken up in the station; and one lost in the village, taken up there
//
// In all but the last two no dark comes. One line a finding, "ok" or "FAULT"; "told" is judged by nobody.
// The page runs on the harness's driven clock (tools/campaign-sim.mjs). Exits 1 on a fault or a page error.
import fs from 'node:fs';
import { openCampaignPage, HZ } from './campaign-sim.mjs';
import { CONFIG } from '../src/config.js';

const args = process.argv.slice(2);
const arg = (name, fallback) => { const i = args.indexOf(`--${name}`); return i < 0 ? fallback : args[i + 1]; };
const seeds = arg('seeds', '7413,7414,7415,7416').split(',').map(Number);
const jobs = Number(arg('jobs', 2));
const NAMES = ['alone', 'stand', 'follow', 'pass', 'width', 'lift', 'shot', 'grenade', 'dark', 'tries'];
const only = arg('only', NAMES.join(',')).split(',');
if (seeds.some((s) => !Number.isInteger(s)) || !(jobs >= 1) || only.some((n) => !NAMES.includes(n))) {
  console.error(`usage: node tools/walk-scenes.mjs [--root <built page>] [--seeds 7413,...] [--only ${NAMES.join(',')}] [--jobs 2] [--json out.json]`);
  process.exit(2);
}
const FILM = CONFIG.campaign.film;

/** Runs in the page, once: how the scenes are set, and what is measured in every step of them. */
const HAND = ({ ms }) => {
  const G = window.__game;
  const { ctx } = G;
  const Z = ctx.zombies;
  const C = ctx.config.campaign;
  const K = window.__walk = { said: [], t: 0 };
  const frame = () => window.__pump.run(1, ms);
  for (const name of ['campaign:wake', 'campaign:film', 'campaign:squad:lift', 'campaign:end', 'campaign:stander', 'campaign:cull']) {
    ctx.events.on(name, (e) => K.said.push({ name, t: K.t, why: e.why, phase: e.phase, kind: e.kind, index: e.index, by: e.by, failed: e.failed, x: e.x, z: e.z }));
  }
  ctx.events.on('zombie:wake', (e) => K.said.push({ name: 'up', t: K.t, id: e.zombie.id, hurt: e.hurt }));
  const part = () => G.campaign.part('film');
  const level = () => G.campaign.chapter.level;
  K.all = (x, z) => ctx.survivors.forEach((b, i) => { b.pos.set(x + [0, 1.6, -1.6, 0][i], 0, z + [0, 1.4, 1.4, 2.4][i]); if (b.vel) b.vel.set(0, 0, 0); });
  K.me = (x, z, yaw) => { const p = ctx.player; p.pos.set(x, 0, z); p.vel.set(0, 0, 0); if (yaw !== undefined) p.yaw = yaw; };
  K.ground = (x, z, by = 0) => level().film.walk.ground.some((r) => x >= r[0] + by && x <= r[2] - by && z >= r[1] + by && z <= r[3] - by);
  /** The squad in the station, the generator has run, the file made by the road, the south shutter down. */
  K.start = ({ size = 4, armed = false, dark = false, x = 5, z = -197.5 } = {}) => {
    C.squad.size = size; C.squad.armed = armed;
    G.debug.god = true; G.debug.bot = false;
    localStorage.removeItem('zombie-night:campaign');
    K.said.length = 0;
    G.start({ game: 'campaign', chapter: 'c2' });
    K.run(0.2);
    for (const q of Z.list.slice()) if (q.alive) Z.remove(q);
    K.all(0, -181); K.run(0.05);
    part().leave(); G.campaign.part('road').calm(); part().ready(G.campaign.chapter);
    K.run(1.5);
    K.all(x, z); G.campaign.setDoor('shutterS', 0);
    if (!dark) part().core.step = () => [];
    K.file = Z.list.filter((q) => q.alive && q.dormant && q.pos.z < -205 && q.pos.z > -235).sort((a, b) => b.pos.z - a.pos.z);
    K.ids = K.file.map((q) => q.id);
    // (Whom the road has put up in the moment before the generator was made to run, the film has forgotten with that.)
    if (K.states().length < K.file.length) for (const q of K.file) part().seat(q, K.said.find((e) => e.name === 'campaign:stander' && Math.hypot(e.x - q.pos.x, e.z - q.pos.z) < 0.01).index);
    K.run(0.5);
    K.said.length = 0;
    return K.file.length;
  };
  K.rise = () => { G.campaign.setDoor('shutterN', level().doors.shutterN.steps); ctx.events.emit('campaign:door', { id: 'shutterN', kind: 'shutter', step: 1, open: true }); };
  const mine = (q, i) => q.alive && q.id === K.ids[i];
  K.on = () => K.file.filter((q, i) => mine(q, i) && q.dormant);
  K.states = () => part().snapshot().walkers.map((w) => w.state);
  /** So many seconds; what has been seen of the file in them is in K.seen. `each` may say that it is enough. */
  K.run = (seconds, each = null) => {
    for (let i = 0; i < seconds * 60; i++) {
      frame(); K.t += 1 / 60;
      if (K.seen) K.look();
      if (each && each()) return (i + 1) / 60;
    }
    return seconds;
  };
  K.watch = () => { K.seen = { near: 9, mate: 9, pair: 9, off: 0, idle: 0, jam: null, was: new Map() }; };
  K.look = () => {
    const S = K.seen;
    K.file.forEach((q, i) => {
      if (!mine(q, i) || !q.dormant) return;
      ctx.survivors.forEach((b, k) => { if (b.alive === false) return; const d = Math.hypot(b.pos.x - q.pos.x, b.pos.z - q.pos.z); if (k === 0) S.near = Math.min(S.near, d); else S.mate = Math.min(S.mate, d); });
      for (const o of K.file) if (o !== q && o.alive && o.dormant) S.pair = Math.min(S.pair, Math.hypot(o.pos.x - q.pos.x, o.pos.z - q.pos.z));
      if (!K.ground(q.pos.x, q.pos.z)) S.off += 1;
    });
    // One that is said to walk gets on: half a metre in eight seconds.
    const all = part().snapshot().walkers;
    for (const [i, q] of K.file.entries()) {
      const w = mine(q, i) && all.find((o) => Math.abs(o.x - q.pos.x) < 1e-6 && Math.abs(o.z - q.pos.z) < 1e-6);
      let m = S.was.get(i);
      if (!w || w.state !== 'walks' || !m || Math.hypot(q.pos.x - m.x, q.pos.z - m.z) > 0.5) { if (!m || !w || w.state !== 'waits') { m = { x: q.pos.x, z: q.pos.z, t: 0 }; S.was.set(i, m); } } else { m.t += 1 / 60; if (m.t > S.idle) { S.idle = m.t; S.jam = [q.pos.x, q.pos.z].map((v) => +v.toFixed(1)); } }
    }
  };
  K.told = () => { const S = K.seen; const r = { near: S.near, mate: S.mate, pair: S.pair, off: S.off, idle: S.idle, jam: S.jam, woke: K.said.filter((e) => e.name === 'campaign:wake').map((e) => e.why) }; return r; };
  /** Keys held while the player looks toward the places of a way, one after the other. */
  K.go = (way, keys, max, each = null) => {
    const step = G.campaign.step; const p = ctx.player; const u = p.update;
    let k = 0;
    const set = () => { while (k < way.length - 1 && Math.hypot(way[k][0] - p.pos.x, way[k][1] - p.pos.z) < 1) k++; p.yaw = Math.atan2(-(way[k][0] - p.pos.x), -(way[k][1] - p.pos.z)); Object.assign(ctx.input.state, keys); };
    p.update = (dt) => { set(); return u.call(p, dt); };
    G.campaign.step = (dt) => { Object.assign(ctx.input.state, keys); return step(dt); };
    try { return K.run(max, () => (each && each()) || (k === way.length - 1 && Math.hypot(way[k][0] - p.pos.x, way[k][1] - p.pos.z) < 1)); } finally {
      G.campaign.step = step; p.update = u;
      for (const n of Object.keys(keys)) ctx.input.state[n] = typeof keys[n] === 'number' ? 0 : false;
    }
  };
  K.press = (name) => { const w = ctx.weapons.update; let on = true; ctx.weapons.update = (dt) => { if (on) { ctx.input.state[name] = true; on = false; } return w.call(ctx.weapons, dt); }; return () => { ctx.weapons.update = w; ctx.input.state[name] = false; }; };
  /** How far along its way each is: metres of the level's line. */
  K.home = () => K.file.filter((q, i) => mine(q, i) && q.dormant && level().film.walk.stands.some((s) => Math.hypot(s[0] - q.pos.x, s[1] - q.pos.z) < 0.7)).length;
};

// ---- the scenes: each runs in the page and answers with plain data ----------------------------------------

const SCENES = {
  alone: () => {
    const K = window.__walk;
    const n = K.start({ size: 1 });
    K.rise(); K.watch();
    const t = K.run(330, () => K.home() === n);
    return { n, t, home: K.home(), ...K.told(), states: K.states() };
  },

  stand: () => {
    const K = window.__walk;
    return [[4.6, -232.5], [-4, -231.5], [-12, -246], [-11.5, -257], [3.3, -266]].map(([x, z]) => {
      const n = K.start({ size: 1 });
      const far = () => { const d = K.on().map((q) => Math.hypot(q.pos.x - x, q.pos.z - z)); return d.every((v) => v > 3.5) && d.some((v) => v < 9); };
      const way = window.__game.campaign.chapter.fields;
      // (Put there when the first of them comes near: whoever is far behind the player and unseen is taken out.)
      K.rise(); K.run(0.1); K.run(150, far);
      K.me(x, z, Math.PI); K.watch(); K.said.length = 0;
      const before = K.on().length;
      // Passed: farther along the way than the player by three metres, as the crow flies over the dyke.
      const at = way.metresAt(x, z);
      const t = K.run(110, () => K.on().every((q) => way.metresAt(q.pos.x, q.pos.z) > at + 2));
      return { x, z, n, before, t, still: K.on().length, passed: K.on().filter((q) => way.metresAt(q.pos.x, q.pos.z) > at + 2).length, ...K.told() };
    });
  },

  follow: () => {
    const K = window.__walk; const { ctx } = window.__game;
    const n = K.start({ size: 4, armed: true });
    K.rise(); K.run(3); K.all(4, -207.5); K.watch(); K.said.length = 0;
    const p = ctx.player; const way = window.__game.campaign.chapter.fields;
    // Three metres behind the last: stands still when nearer.
    const last = () => K.on().reduce((a, q) => (a && Math.hypot(a.pos.x - p.pos.x, a.pos.z - p.pos.z) < Math.hypot(q.pos.x - p.pos.x, q.pos.z - p.pos.z) ? a : q), null);
    const from = way.metresAt(last().pos.x, last().pos.z);
    for (let i = 0; i < 75 * 4; i++) { const q = last(); if (!q) break; const d = Math.hypot(q.pos.x - p.pos.x, q.pos.z - p.pos.z); if (d > 3.2) K.go([[q.pos.x, q.pos.z]], { moveY: Math.min(1, (d - 3) * 0.8) }, 0.25); else K.run(0.25); }
    return { n, metres: way.metresAt(last().pos.x, last().pos.z) - from, left: K.on().length, ...K.told() };
  },

  pass: () => {
    const K = window.__walk; const { ctx } = window.__game;
    return [[4, true], [1, true], [4, false]].map(([size, sprint]) => {
      const n = K.start({ size, armed: true });
      K.rise(); K.run(8); K.all(6.6, -207); K.watch(); K.said.length = 0;
      // The other edge of each leg, across the file's way once at the first bend.
      const way = [[6.9, -216], [6.9, -233.8], [-3, -233.9], [-8.9, -234], [-8.9, -240], [-8.9, -252]];
      const t = K.go(way, { moveY: 1, sprint }, 60);
      const told = K.told();
      K.run(20);
      return { size, sprint, n, t, mates: ctx.survivors.slice(1).filter((b) => b.pos.z < -236).length, left: K.on().length, later: K.told().woke.length, ...told };
    });
  },

  width: () => {
    const K = window.__walk; const { ctx } = window.__game;
    const n = K.start({ size: 4, armed: false });
    K.rise(); K.run(0.1); K.watch(); K.said.length = 0;
    const line = (on) => ctx.survivors.forEach((b, i) => { b.pos.set(on ? 2.5 + i * 1.7 : 5 + (i % 2), 0, on ? -229.8 : -199 + i); if (b.vel) b.vel.set(0, 0, 0); });
    K.run(25, () => { line(true); return false; });
    const waits = K.states(); const z = K.on().map((q) => q.pos.z);
    const told = K.told();
    K.run(30, () => { line(false); return false; });
    return { n, waits, behind: z.filter((v) => v > -229).length, after: K.on().filter((q) => q.pos.z < -230.5 || q.pos.x < 1.5).length, ...told };
  },

  lift: () => {
    const K = window.__walk; const { ctx } = window.__game; const G = window.__game;
    const n = K.start({ size: 4, armed: true });
    K.rise(); K.run(1); K.all(4, -227); K.watch(); K.said.length = 0;
    G.debug.god = false;
    const [me, b] = ctx.survivors;
    b.pos.set(3.2, 0, -225);
    for (let i = 0; i < 5 && !b.downed; i++) { if (b.spared) b.spared = 0; b.damage(1000, b.pos, 'melee'); K.run(1 / 60); }
    const fell = b.downed;
    const t = K.run(40, () => !b.downed);
    void me;
    const up = !b.downed && b.alive !== false;
    const broken = K.said.filter((e) => e.phase === 'broken' || e.phase === 'setback').length;
    G.debug.god = true;
    K.all(5, -198);                       // (the others stood round them, and barred the way)
    K.run(40);
    return { n, fell, t, up, broken, left: K.on().length, by: K.on().filter((q) => q.pos.z < -229 || q.pos.x < 1.5).length, ...K.told() };
  },

  shot: () => {
    const K = window.__walk; const { ctx } = window.__game;
    const n = K.start({ size: 1 });
    K.rise(); K.run(8); const q = K.on()[0]; const at = q.pos.z + 4; K.me(5.5, at, 0); K.watch(); K.said.length = 0;      // (a shot is heard by who stands within eight metres of it)
    ctx.player.yaw = Math.atan2(-(q.pos.x - 5.5), -(q.pos.z - at)) + 0.25; ctx.player.pitch = 0;
    const p = ctx.player; K.go([[p.pos.x - Math.sin(p.yaw) * 50, p.pos.z - Math.cos(p.yaw) * 50]], { fire: true, firePressed: true }, 0.05);
    K.run(6);
    return { n, left: K.on().length, walks: K.states(), ...K.told() };
  },

  grenade: () => {
    const K = window.__walk; const { ctx } = window.__game;
    const n = K.start({ size: 1 });
    K.rise(); K.run(8); K.me(5.5, -205, 0); K.watch(); K.said.length = 0;
    ctx.weapons.grenades = Math.max(2, ctx.weapons.grenades);
    const q = K.on()[0]; ctx.player.yaw = Math.atan2(-(q.pos.x - 5.5), -(q.pos.z + 205)); ctx.player.pitch = 0.05;
    const off = K.press('grenadePressed'); K.run(0.2); off();
    K.run(9);
    return { n, alive: K.file.filter((z, i) => z.alive && z.id === K.ids[i]).length, left: K.on().length, walks: K.states(), ...K.told() };
  },

  dark: () => {
    const K = window.__walk; const G = window.__game; const { ctx } = G;
    const n = K.start({ size: 4, armed: true, dark: true });
    K.rise(); K.run(8); K.all(5.5, -208); K.watch(); K.said.length = 0;
    const film = G.campaign.part('film'); const p = ctx.player;
    // On along the other edge until the film says so, and in the dark the squad stands and fires.
    const way = [[6.9, -216], [6.9, -233.8], [-3, -233.9], [-8.9, -234], [-8.9, -240], [-8.9, -256], [4, -256]];
    const toTell = K.go(way, { moveY: 0.6 }, 70, () => film.snapshot().film !== 'play');
    const tell = { film: film.snapshot().film, at: [p.pos.x, p.pos.z], states: K.states() };
    K.run(4, () => film.snapshot().film === 'dark');
    const dark = K.on().length;
    K.run(3);
    const turned = { walkers: K.states(), up: K.file.filter((q, i) => q.alive && q.id === K.ids[i] && !q.dormant).length, all: G.ctx.zombies.list.filter((q) => q.alive && !q.dormant).length };
    const long = K.run(40, () => film.snapshot().film === 'play');
    film.core.step = () => [];
    K.all(5, -198);
    K.run(2.5);
    const held = { alive: K.file.filter((q, i) => q.alive && q.id === K.ids[i]).length, still: K.on().length, others: G.ctx.zombies.list.filter((q) => q.alive && !q.dormant).length };
    const from = K.on().map((q) => [q.pos.x, q.pos.z]); const they = K.on();
    K.run(14);
    return { n, toTell, tell, dark, turned, long, held, on: they.filter((q, i) => Math.hypot(q.pos.x - from[i][0], q.pos.z - from[i][1]) > 1.5).length, states: K.states(), ...K.told() };
  },

  tries: () => {
    const K = window.__walk; const G = window.__game; const { ctx } = G; const Z = ctx.zombies;
    K.seen = null;
    const lose = (metres) => {
      Object.assign(ctx.config.campaign.squad, { size: 4, armed: true });
      localStorage.removeItem('zombie-night:campaign');
      G.start({ game: 'campaign', chapter: 'c2' });
      G.campaign.botKind = 'shooter'; G.debug.bot = true; G.debug.god = true;
      K.said.length = 0;
      let i = 0;
      while (i < 60 * 420 && G.campaign.snapshot().metres < metres) { window.__pump.run(10, 1000 / 60); i += 10; }
      const first = K.said.filter((e) => e.name === 'campaign:stander' && e.index >= 23).map((e) => e.index).sort();
      G.debug.god = false; G.debug.bot = false;
      for (let k = 0; k < 400 && G.campaign.snapshot().state === 'playing'; k++) { for (const b of ctx.survivors) if (b.alive !== false && !b.downed) b.damage(1000, b.pos, 'melee'); K.run(0.25); }
      const lost = G.campaign.snapshot().metres;
      K.said.length = 0;
      G.start({ game: 'campaign', chapter: 'c2', resume: true });
      K.run(0.1);
      const metresFrom = G.campaign.snapshot().metres;
      G.debug.bot = true; G.debug.god = true;
      let walked = 0; let t = 0;
      while (t < 60 * 420 && G.campaign.snapshot().state === 'playing') { window.__pump.run(10, 1000 / 60); t += 10; walked = Math.max(walked, (G.campaign.part('film').snapshot() || { walkers: [] }).walkers.filter((w) => w.state === 'walks').length); }
      const then = K.said.filter((e) => e.name === 'campaign:stander' && e.index >= 23).map((e) => e.index).sort();
      const state = G.campaign.snapshot().state;
      G.debug.bot = false;
      return { first, lost, metresFrom, then, walked, state, clock: t / 60 };
    };
    void Z;
    return [lose(318), lose(462)];
  },
};

// ---- what is asked of each ----------------------------------------------------------------------------------

const f = (v, n = 1) => (typeof v === 'number' ? v.toFixed(n) : String(v));
const whole = (o, say) => {
  say(o.off === 0, `never off the dyke (${o.off} steps)`);
  say(o.idle < 8, `nobody walks without getting on: at the longest ${f(o.idle)} s${o.jam ? ` at ${o.jam}` : ''}`);
};
const JUDGE = {
  alone(o, say) {
    say(o.n >= 3 && o.home === o.n, `${o.home} of ${o.n} at their places after ${f(o.t, 0)} s`);
    say(o.woke.length === 0, `nobody woken (${o.woke})`);
    say(o.pair > 0.8, `no nearer to each other than ${f(o.pair, 2)} m`);
    whole(o, say);
  },
  stand(rows, say, told) {
    for (const o of rows) {
      say(o.passed === o.still && o.passed > 0, `the player at ${o.x}, ${o.z}: ${o.passed} of ${o.still} have passed after ${f(o.t, 0)} s, no nearer than ${f(o.near, 2)} m, woken: ${o.woke.length}`);
      say(o.near > FILM.touch.shows && o.woke.length === 0, 'and no head comes round');
      whole(o, say);
    }
    told(`left more than ${FILM.behind.metres} m behind and taken out unseen: ${rows.reduce((a, o) => a + o.before - o.still - o.woke.length, 0)}`);
  },
  follow(o, say) {
    say(o.woke.length === 0 && o.left === o.n, `75 s after them at 3 m, ${o.n} walk before, ${o.left} still do; nearest ${f(o.near, 2)} m, a companion ${f(o.mate, 2)} m; woken: ${o.woke}`);
    say(o.metres > 25, `the last of them has walked ${f(o.metres, 0)} m of the way meanwhile`);
    whole(o, say);
  },
  pass(rows, say, told) {
    for (const o of rows) {
      const t = `${o.size === 1 ? 'alone' : 'with the squad'}, ${o.sprint ? 'running' : 'walking'}: past ${o.n} in ${f(o.t)} s, nearest ${f(o.near, 2)} m, a companion ${f(o.mate, 2)} m, woken ${o.woke.length} (${o.woke})`;
      say(o.woke.length <= 1, t);
      whole(o, say);
      if (o.size > 1) told(`${o.mates} of 3 companions have come after`);
    }
  },
  width(o, say) {
    say(o.behind === o.n && o.woke.length === 0, `four across the dyke: ${o.behind} of ${o.n} stand before them, nearest ${f(Math.min(o.near, o.mate), 2)} m, woken: ${o.woke.length} (${o.waits})`);
    say(o.after === o.n, `30 s after they gave way ${o.after} of ${o.n} are past`);
    whole(o, say);
  },
  lift(o, say) {
    say(o.fell && o.up, `a companion down in their way is lifted after ${f(o.t)} s, set back ${o.broken} times`);
    say(o.left === o.n && o.woke.length === 0, `woken: ${o.woke.length} (${o.woke}); nearest to a companion ${f(o.mate, 2)} m`);
    say(o.by === o.n, `40 s after the squad has gone back ${o.by} of ${o.n} are past`);
    whole(o, say);
  },
  shot(o, say) {
    say(o.woke.length > 0 && o.woke.length <= 3, `one round among ${o.n}: ${o.woke.length} turn (${o.woke}), ${o.left} go on (${o.walks})`);
  },
  grenade(o, say, told) {
    say(o.left < o.n, `one grenade among ${o.n}: ${o.alive} live, ${o.left} go on (${o.walks}); woken: ${o.woke}`);
    told(`${o.n - o.alive} dead of it`);
  },
  dark(o, say, told) {
    say(o.tell.film === 'tell', `the tell after ${f(o.toTell)} s at ${o.tell.at.map((v) => f(v))}; they ${o.tell.states}`);
    say(o.turned.walkers.length === 0, `3 s into the dark ${o.dark - o.turned.walkers.length} of ${o.dark} have turned and ${o.turned.up} come, with the others ${o.turned.all} (no more than ${FILM.free.per} a survivor are set free)`);
    say(o.held.others === 0, `2.5 s after the light ${o.held.still} of ${o.held.alive} who live of the file stand, hunting: ${o.held.others}`);
    say(o.on === o.held.still, `14 s later ${o.on} of ${o.held.still} have walked on (${o.states})`);
    told(`the dark was ${f(o.long + 3)} s long`);
  },
  tries(rows, say) {
    for (const o of rows) {
      const again = o.metresFrom < 300;
      say(o.state === 'done' && (again ? String(o.then) === String(o.first) && o.walked > 0 : o.then.length === 0 && o.walked === 0),
        `lost at ${f(o.lost, 0)} m with ${o.first.length} on the dyke (${o.first}), again from ${again ? 'the station' : 'the village'}, ${f(o.metresFrom, 0)} m: ${o.then.length} (${o.then}), at most ${o.walked} seen to walk; ${o.state} after ${f(o.clock, 0)} s`);
    }
  },
};

const results = {};
let faults = 0;
async function play(seed) {
  const lines = [`seed ${seed}`];
  const s = await openCampaignPage({ root: arg('root', undefined), seed, page: 'desktop', preset: 'low', ratio: 1, lang: 'en' });
  const out = results[seed] = {};
  try {
    await s.page.evaluate(HAND, { ms: s.stepMs });
    await s.page.evaluate(() => { const G = window.__game; G.debug.renderEvery = 1e9; G.ctx.debug.renderEvery = 1e9; });
    for (const name of NAMES) {
      if (!only.includes(name)) continue;
      out[name] = await s.page.evaluate(SCENES[name], { seed });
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
