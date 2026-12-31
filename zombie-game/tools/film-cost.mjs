#!/usr/bin/env node
// What a frame costs on the threshing ground of chapter 2, where the film plays: draw calls and triangles
// against the budgets of a frame (tools/lib/bus-count.mjs), and what the page's own frame function takes on
// the real clock. From seven places of the ground, in every direction, each time with 24 of them alive in
// front of the view (a brute among them), three companions two and a half metres ahead, the gun firing, on
// the touch page at preset low. The audience, the film and its light are the run's own. With --at road the same
// is measured from twelve places between the bus and the lane of the village; with --at yard in chapter 1's yard with the bus
// running, and with --at street along chapter 1's streets, for holding the one against the other.
//
//   node tools/film-cost.mjs [--at ground|road|yard|street] [--views 16] [--steps 60] [--seed 1] [--cpu 1] [--drawn]
//        [--root <built page>] [--json FILE]
//
//   --views   directions from each place, evenly round
//   --steps   steps of the game a view; one in four is drawn
//   --cpu     the page's processor so many times slower. Compare runs of one hour only: what else the
//             machine does is in it
//   --drawn   every drawn frame is waited for to its last point, at the page's full size. A machine without
//             a graphics card then measures how much there is to paint
//
// Exit code 1 when a view needs more calls or triangles than the budget, had fewer than 24 alive, or the
// page had an error.
import fs from 'node:fs';
import { openCampaignPage, HZ } from './campaign-sim.mjs';
import { BUS_LIMITS } from './lib/bus-count.mjs';

const args = process.argv.slice(2);
const arg = (name, fallback) => { const i = args.indexOf(`--${name}`); return i < 0 ? fallback : args[i + 1]; };
const where = arg('at', 'ground');
const views = Number(arg('views', 16));
const steps = Number(arg('steps', 60));
const cpu = Number(arg('cpu', 1));
const drawn = args.includes('--drawn');
if (!['ground', 'road', 'yard', 'street'].includes(where) || !(views >= 1) || !(steps >= 24) || !(cpu >= 1)) {
  console.error('usage: node tools/film-cost.mjs [--at ground|road|yard|street] [--views 16] [--steps 60] [--seed 1] [--cpu 1] [--drawn] [--root <built page>] [--json FILE]');
  process.exit(2);
}

const PLACES = {
  ground: { gap: [-4, -352.5], benches: [-3, -359], table: [-3.5, -365.4], corridor: [-3, -373.9], 'under the cloth': [8, -378.7], 'before the door': [-16.8, -380], 'east yard': [24.6, -362] },
  road: {
    'county road': [-3, 13.5], bus: [17, 12.5], 'first row': [-3, 0.5], 'in the maize': [2, -20], 'before the sheds': [0, -58.8], 'between the sheds': [-2.5, -72],
    'second maize': [1.5, -122], canal: [-1.8, -160], yard: [-2, -179.5], 'first dyke': [5, -208], 'last crossing': [-8.5, -300.5], lane: [5, -324.5],
  },
  street: { road: [0, 2], 'down the road': [0, -30], arch: [-1, -58], market: [18, -150], bridge: [0, -185], checkpoint: [0, -220], forecourt: [0, -250] },
  yard: { door: [4.4, -308.2], porch: [6.5, -287], 'west pocket': [-26, -310], 'east pocket': [26, -306] },
}[where];
const ALIVE = 24;
const BEHIND = -202;           // north of the station its south shutter is down and its north one up, as for everybody who has come through it

/** Runs in the page: chapter 2 with its road behind it, the audience in its places, the player in the gap. */
const TO_THE_GROUND = (ms) => {
  const G = window.__game;
  const { ctx } = G;
  G.debug.god = true;
  G.debug.bot = false;
  localStorage.removeItem('zombie-night:campaign');
  G.start({ game: 'campaign', chapter: 'c2' });
  window.__pump.run(12, ms);
  const film = G.campaign.part('film');
  const { chapter } = G.campaign;
  ctx.player.pos.set(4.6, 0, -330);
  window.__pump.run(6, ms);
  film.leave();
  G.campaign.part('road').calm();
  film.ready(chapter);
  window.__pump.run(12, ms);
  ctx.player.pos.set(-4, 0, -352.4);
  // As everybody comes out of the station: its south shutter is down behind them, its north one up.
  G.campaign.setDoor('shutterS', 0);
  G.campaign.setDoor('shutterN', 1);
  window.__pump.run(30, ms);
};

/** Runs in the page: a chapter from its beginning, and who moves in it is only who is put there. */
const TO_THE_START = ({ chapter, ms }) => {
  const G = window.__game;
  G.debug.god = true;
  G.debug.bot = false;
  localStorage.removeItem('zombie-night:campaign');
  G.start({ game: 'campaign', chapter });
  window.__pump.run(12, ms);
};

/** Runs in the page: chapter 1 at the bus, its engine and its lights on and its door open. */
const TO_THE_BUS = (ms) => {
  const G = window.__game;
  G.ctx.config.campaign.yard = 1;
  G.debug.god = true;
  G.debug.bot = false;
  G.start({ game: 'campaign' });
  const key = 'zombie-night:campaign';
  const kept = JSON.parse(localStorage.getItem(key));
  Object.assign(kept.checkpoint, { id: 'hall', doors: { shutterA: 1, gate: 4, shutterB: 0, shutterC: 0 } });
  localStorage.setItem(key, JSON.stringify(kept));
  G.start({ game: 'campaign', resume: true });
  window.__pump.run(30, ms);
  const { world } = G.campaign.chapter;
  world.setDoor('shutterC', 1);
  world.bus.setLights(true);
  world.bus.setCabin(true);
  world.bus.setDoor(1);
};

/** Runs in the page: nobody new comes by themselves, the gun is there, and every picture is counted. */
const COUNT = (wait) => {
  const { ctx } = window.__game;
  ctx.config.campaign.director.aliveCap = 0;
  const smg = ctx.weapons.slots.find((s) => s.id === 'smg');
  if (smg && !smg.unlocked) ctx.weapons.unlock('smg');
  const r = ctx.renderer;
  const draw = r.render.bind(r);
  const gl = r.getContext();
  const point = new Uint8Array(4);
  const V = window.__cost = { calls: 0, triangles: 0 };
  r.render = (scene, camera) => {
    draw(scene, camera);
    if (wait) gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, point);
    V.calls += r.info.render.calls;
    V.triangles += r.info.render.triangles;
  };
};

/** Runs in the page: one place, one direction. */
const VIEW = ({ at, yaw, ms, steps, alive }) => {
  const { ctx, debug } = window.__game;
  const V = window.__cost;
  const P = ctx.player;
  const f = { x: -Math.sin(yaw), z: -Math.cos(yaw) };
  const q = { x: -f.z, z: f.x };
  for (const z of [...ctx.zombies.list]) ctx.zombies.remove(z);
  debug.renderEvery = 1e9;
  window.__pump.run(1, ms);
  const kinds = ['walker', 'runner', 'walker', 'crawler', 'walker', 'runner'];
  const most = { calls: 0, triangles: 0, alive: 0, costs: [] };
  let turn = 0;
  for (let n = 0; n < steps; n++) {
    for (let i = ctx.zombies.count; i < alive; i++) {
      const d = 4 + (turn % 5) * 1.7;
      const u = ((turn * 7) % 9 - 4) * 0.8;
      const kind = ctx.zombies.list.some((z) => z.alive && z.type === 'brute') ? kinds[turn % 6] : 'brute';
      turn += 1;
      ctx.zombies.spawn(kind, at[0] + f.x * d + q.x * u, at[1] + f.z * d + q.z * u, null, { rise: false });
    }
    P.pos.set(at[0], 0, at[1]);
    P.vel.set(0, 0, 0);
    P.yaw = yaw + 0.2 * Math.sin(n / 5);
    P.pitch = 0;
    ctx.survivors.slice(1).forEach((b, i) => { b.pos.set(at[0] + f.x * 2.6 + q.x * (i - 1) * 1.1, 0, at[1] + f.z * 2.6 + q.z * (i - 1) * 1.1); });
    ctx.weapons.current.mag = Math.max(ctx.weapons.current.mag, 10);
    ctx.input.state.fire = true;
    debug.renderEvery = n % 4 === 3 ? 1 : 1e9;
    V.calls = 0;
    V.triangles = 0;
    window.__pump.run(1, ms);
    if (!V.calls) continue;
    if (n > 20) most.costs.push(window.__pump.cost);
    if (ctx.zombies.count < most.alive) continue;
    most.calls = Math.max(most.calls, V.calls);
    most.triangles = Math.max(most.triangles, V.triangles);
    most.alive = ctx.zombies.count;
  }
  debug.renderEvery = 1e9;
  return most;
};

const s = await openCampaignPage({ root: arg('root', undefined), seed: Number(arg('seed', 1)), page: 'touch', preset: 'low', ratio: 1.5, lang: 'zh', cpu });
let failed = false;
try {
  const p = s.page;
  // What is counted does not hang on the size of the page: a sixteenth of the points at the same angle.
  if (!drawn) { await p.setViewportSize({ width: 211, height: 98 }); await p.waitForTimeout(200); }
  const ms = 1000 / HZ;
  if (where === 'yard' || where === 'ground') await p.evaluate(where === 'yard' ? TO_THE_BUS : TO_THE_GROUND, ms);
  else await p.evaluate(TO_THE_START, { chapter: where === 'road' ? 'c2' : 'c1', ms });
  await p.evaluate(COUNT, drawn);
  const rows = [];
  for (const [place, at] of Object.entries(PLACES)) {
    if (where === 'road' && at[1] < BEHIND) await p.evaluate(() => { window.__game.campaign.setDoor('shutterS', 0); window.__game.campaign.setDoor('shutterN', 1); });
    for (let k = 0; k < views; k++) rows.push({ place, yaw: Math.round((k / views) * 360), ...await p.evaluate(VIEW, { at, yaw: (k / views) * Math.PI * 2, ms, steps, alive: ALIVE }) });
  }
  const most = (list, key) => Math.max(...list.map((r) => r[key]));
  const share = (list, u) => { const all = list.flatMap((r) => r.costs).sort((a, b) => a - b); return all.length ? all[Math.min(all.length - 1, Math.floor(all.length * u))] : NaN; };
  for (const place of Object.keys(PLACES)) {
    const of = rows.filter((r) => r.place === place);
    console.log(`  ${place.padEnd(16)} ${most(of, 'calls')} calls, ${most(of, 'triangles')} triangles, ${Math.min(...of.map((r) => r.alive))} alive; a frame ${share(of, 0.5).toFixed(1)} ms in the middle`);
  }
  const calls = most(rows, 'calls');
  const triangles = most(rows, 'triangles');
  const errors = s.errors();
  failed = calls > BUS_LIMITS.calls || triangles > BUS_LIMITS.triangles || rows.some((r) => r.alive < ALIVE) || errors.length > 0;
  console.log(`${where}, ${rows.length} views: at most ${calls} calls (${BUS_LIMITS.calls}) and ${triangles} triangles (${BUS_LIMITS.triangles}); a frame of ${rows.flatMap((r) => r.costs).length} at cpu x${cpu}${drawn ? ', drawn to the end' : ''}: median ${share(rows, 0.5).toFixed(2)} ms, 95 of 100 under ${share(rows, 0.95).toFixed(2)}; errors on the page: ${errors.length}`);
  for (const e of errors.slice(0, 3)) console.log(`  ${e}`);
  const json = arg('json', null);
  if (json) fs.writeFileSync(json, JSON.stringify({ where, cpu, drawn, calls, triangles, rows, errors }));
} finally {
  await s.close();
}
process.exit(failed ? 1 : 0);
