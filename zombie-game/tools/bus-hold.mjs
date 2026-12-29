#!/usr/bin/env node
// The clock of the Route 13 bus in the built page (row 29 of the finale's bands), on the mouse page
// and on the touch page: the run stands in the waiting hall, the shutter goes up by its chain, the
// hand goes to the bus's front door, and the player, who is not hurt and does nothing more, stands
// by it. Between the second try and the third the page is paused for five seconds of its own time.
//
//   node tools/bus-hold.mjs [--root <built page>] [--page desktop|touch|both] [--pause 5]
//        [--views | --leave] [--json out.json]
//
// It reads each try, the engine's catching and the door's opening from the event 'campaign:bus', on
// the clock of the run, and says how far each is from the number of CONFIG.campaign.bus (within
// 0.05 s, always), that nothing of the event moved while the page was paused, and that the HUD's
// objective line showed the same count and seconds as the event. Then the page is loaded again in
// the middle of a second start, the stored run is taken up, and the bus must stand as it stood
// before anybody touched it. The page runs on the harness's driven clock (tools/campaign-sim.mjs).
//
// --views does not measure the clock but what the yard costs to draw at its worst (row 32): from
// before the bus's door, from the porch and from both pockets, in eight directions each, the yard's
// four lamps burning and all of them out, with 24 infected alive in the middle of the picture (a brute
// and the Lamp-Snuffer among them), three companions, the gun
// firing, the bus lit with its door open, on the touch page at preset low: draw calls and
// triangles of a frame against the budgets of tools/lib/bus-count.mjs.
//
// --leave looks at how the bus leaves (src/campaign/busout.js), with the page's own keys and touches: the
// scene stands before the end screen for as long as CONFIG.campaign.bus.leave says; a press in its
// first half second changes nothing and one after it brings the screen at once; a system that asks for
// less motion gets one picture that does not move; a page that draws no frames gets the end screen in
// the same step; and what a frame of it costs to draw stays under the same budgets.
//
// Exits 1 when one of these does not hold, or the page had an error.
import fs from 'node:fs';
import path from 'node:path';
import { openCampaignPage, HZ } from './campaign-sim.mjs';
import { BUS_LIMITS } from './lib/bus-count.mjs';

const WITHIN = 0.05;
const args = process.argv.slice(2);
const arg = (name, fallback) => { const i = args.indexOf(`--${name}`); return i < 0 ? fallback : args[i + 1]; };
const which = arg('page', 'both');
const pauseFor = Number(arg('pause', 5));
if (!['desktop', 'touch', 'both'].includes(which) || !(pauseFor > 0)) { console.error('usage: node tools/bus-hold.mjs [--root <built page>] [--page desktop|touch|both] [--pause 5] [--views | --leave] [--json out.json]'); process.exit(2); }

/** Runs in the page: a run is begun, stored in the waiting hall, and taken up there. */
const TO_THE_HALL = () => {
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
  const T = window.__bus = { at: [], lines: [] };
  G.ctx.events.on('campaign:bus', (e) => T.at.push([e.phase, e.n, G.campaign.snapshot().time]));
};
/** The body to a place, looking north, with the use control up or down. */
const STAND = ([x, z, use]) => { const { ctx } = window.__game; ctx.player.pos.set(x, 0, z); ctx.player.yaw = 0; window.__use = use; };
/** The use control is held as the page's own input would hold it: written again before every step. */
const HAND = () => {
  const G = window.__game;
  const campaign = G.campaign;
  const step = campaign.step;
  window.__use = false;
  window.__hold = false;
  campaign.step = (dt) => {
    if (window.__use) G.ctx.input.state.use = true;
    // A crowd pushes, and this is about the clock: the body is held at the door, everybody whole.
    if (window.__hold) { G.ctx.player.pos.set(4.4, 0, -309.2); for (const b of G.ctx.survivors) if (b.alive) b.health = 100; }
    return step(dt);
  };
};
const LOOK = () => { const s = window.__game.campaign.snapshot(); return { ...s.bus, time: s.time, zone: s.zone, state2: s.state, goal: s.guide.id, args: s.guide.args, line: (document.querySelector('#cg-goal-text') || {}).textContent || '' }; };

async function measure(page) {
  const faults = [];
  const say = (ok, text) => { console.log(`  ${ok ? 'ok  ' : 'FAULT'} ${text}`); if (!ok) faults.push(text); };
  const s = await openCampaignPage({ root: arg('root', undefined), seed: 5001, page, preset: 'low', ratio: 1, lang: 'zh' });
  const p = s.page;
  const run = (seconds) => s.pump(seconds * HZ, null, HZ);
  const start = async () => {
    await p.evaluate(TO_THE_HALL);
    await run(0.5);
    const chain = await p.evaluate(() => { const c = window.__game.campaign.chapter.level.doors.shutterC.chain.stand; return [c.x, c.z]; });
    await p.evaluate(STAND, [...chain, true]);
    // As long as the chain takes: beyond a shutter that is still down no line would speak of the bus.
    await run((await p.evaluate(() => window.__game.ctx.config.campaign.rules.chainTime)) + 0.5);
    const up = await p.evaluate(() => window.__game.campaign.snapshot().doors.steps.shutterC);
    if (up !== 1) throw new Error(`the chain did not raise the shutter: ${up}`);
    await p.evaluate(STAND, [4.4, -309.2, true]);
    await run(1.2);
    await p.evaluate(STAND, [4.4, -309.2, false]);
  };
  try {
    console.log(`${page}:`);
    await p.evaluate(HAND);
    await start();
    const B = await p.evaluate(() => { const { tries, open } = window.__game.ctx.config.campaign.bus; return { tries, open }; });
    await p.evaluate(() => { window.__hold = true; });
    const seen = [];
    let before = null;
    for (let t = 0; t < 130; t += 1) {
      await run(1);
      const now = await p.evaluate(LOOK);
      if (now.state === 'trying' || now.state === 'seat') {
        const clock = (v) => `${Math.floor(Math.ceil(v - 1e-6) / 60)}:${String(Math.ceil(v - 1e-6) % 60).padStart(2, '0')}`;
        const shown = now.line.replace(/\s/g, '');
        const goal = now.caught ? 'door' : 'engine';
        seen.push({ goal: now.goal, n: now.n, next: now.next, line: now.line, ok: now.goal === goal && shown.includes(clock(now.next)) && (goal === 'door' || shown.includes(`${now.n}/${now.of}`)) });
      }
      if (before === null && now.n === 2 && now.next < 12) {
        await p.evaluate(() => { window.__game.pause(); });
        before = await p.evaluate(LOOK);
        await run(pauseFor);
        const after = await p.evaluate(LOOK);
        say(after.t === before.t && after.n === before.n && after.time === before.time, `paused ${pauseFor} s at ${before.t.toFixed(2)} s of the event: the clock stood (${after.t.toFixed(2)} s)`);
        await p.evaluate(() => { window.__game.resume ? window.__game.resume() : window.__game.ctx.events.emit('ui:resume', {}); });
        await run(0.5);
        const on = await p.evaluate(LOOK);
        say(on.t > after.t, `and runs on (${on.t.toFixed(2)} s)`);
      }
      if (now.state === 'open') break;
    }
    const at = await p.evaluate(() => window.__bus.at);
    const t0 = at.find((e) => e[0] === 'seat')[2];
    const tries = at.filter((e) => e[0] === 'try').map((e) => e[2] - t0);
    const door = at.filter((e) => e[0] === 'door').map((e) => e[2] - t0);
    const off = [...tries.map((v, i) => v - B.tries[i]), ...door.map((v) => v - B.open)];
    say(tries.length === B.tries.length && door.length === 1, `${tries.length} tries, ${door.length} opening of the door`);
    say(off.length === B.tries.length + 1 && off.every((v) => Math.abs(v) <= WITHIN), `tries at ${tries.map((v) => v.toFixed(3)).join(', ')} s, door at ${door.map((v) => v.toFixed(3)).join('')} s: at most ${Math.max(...off.map(Math.abs)).toFixed(3)} s off`);
    say(seen.length > 60 && seen.every((x) => x.ok), `the objective line showed the event's count and seconds in ${seen.filter((x) => x.ok).length} of ${seen.length} looks${seen.some((x) => !x.ok) ? `; the first that did not: ${JSON.stringify(seen.find((x) => !x.ok))}` : ''}`);

    // Loaded again in the middle of a second start.
    await p.evaluate(() => { window.__hold = false; });
    await start();
    await run(12);
    const mid = await p.evaluate(LOOK);
    say(mid.state === 'trying' && mid.n === 1, `a second start: ${mid.state}, ${mid.n} of ${mid.of}`);
    await p.reload();
    for (let i = 0; i < 300; i++) { if (await p.evaluate(() => !!(window.__game && window.__game.ctx && window.__game.campaign))) break; await p.evaluate(() => { if (window.__pump) window.__pump.run(2, 16); }); await new Promise((r) => setTimeout(r, 100)); }
    await p.evaluate(() => { const G = window.__game; G.ctx.config.campaign.yard = 1; G.debug.god = true; G.start({ game: 'campaign', resume: true }); });
    await run(1);
    const back = await p.evaluate(() => {
      const c = window.__game.campaign.snapshot();
      const w = window.__game.campaign.chapter.world.bus.state;
      return { zone: c.zone, state: c.bus.state, n: c.bus.n, t: c.bus.t, aboard: c.bus.aboard, doors: c.doors.steps, up: c.squad.filter((m) => !m.down && !m.dead && !m.aboard).length, door: w.door, cabin: w.cabin, lights: w.lights, board: w.board };
    });
    say(back.zone === 'shelterB' && back.state === 'waiting' && back.n === 0 && back.t === 0 && back.aboard.length === 0 && back.up === 4 && back.door === 0 && !back.cabin && !back.lights && !back.board && back.doors.shutterB === 0 && back.doors.shutterC === 0,
      `the page loaded again: ${JSON.stringify(back)}`);
    const errors = s.errors();
    say(errors.length === 0, `page errors ${errors.length}${errors.length ? `: ${errors[0].split('\n')[0]}` : ''}`);
    return { page, tries, door, off, seen, faults };
  } finally { await s.close(); }
}

/** The places of row 32: x, z. */
const PLACES = { door: [4.4, -308.2], porch: [6.5, -287], 'west pocket': [-26, -310], 'east pocket': [26, -306] };
const YAWS = 8;
const FRAMES = 150;            // steps of a view, one in four of them drawn: long enough for the ground to fill with the fallen

async function views() {
  const s = await openCampaignPage({ root: arg('root', undefined), seed: 5001, page: 'touch', preset: 'low', ratio: 1.5, lang: 'zh' });
  const p = s.page;
  const rows = [];
  try {
    await p.evaluate(TO_THE_HALL);
    await s.pump(30, null, HZ);
    await p.evaluate(() => {
      const G = window.__game; const { ctx } = G; const { world } = G.campaign.chapter;
      ctx.config.campaign.director.aliveCap = 0;
      world.setDoor('shutterC', 1);
      world.bus.setLights(true); world.bus.setCabin(true); world.bus.setDoor(1); world.bus.setBoard('发动中 3/5');
      const smg = ctx.weapons.slots.find((x) => x.id === 'smg');
      if (smg && !smg.unlocked) ctx.weapons.unlock('smg');
      const r = ctx.renderer; const draw = r.render.bind(r); const V = window.__v = { calls: 0, triangles: 0 };
      r.render = (scene, camera) => { draw(scene, camera); V.calls += r.info.render.calls; V.triangles += r.info.render.triangles; };
    });
    for (const lit of [true, false]) for (const [name, at] of Object.entries(PLACES)) for (let k = 0; k < YAWS; k++) {
      const top = await p.evaluate(({ at, yaw, ms, FRAMES, lit }) => {
        const { ctx, debug, campaign } = window.__game; const V = window.__v; const P = ctx.player;
        campaign.chapter.level.lamps.forEach((l, i) => { if (l.zone === 'yard') campaign.chapter.world.setLamp(i, lit); });
        const f = { x: -Math.sin(yaw), z: -Math.cos(yaw) }; const q = { x: -f.z, z: f.x };
        for (const z of [...ctx.zombies.list]) ctx.zombies.remove(z);
        debug.renderEvery = 1e9;
        window.__pump.run(1, ms);   // (the specials' part learns in its step that the last view's is gone, and makes no second one before)
        const kinds = ['walker', 'runner', 'walker', 'crawler', 'walker', 'runner'];
        const best = { calls: 0, triangles: 0, alive: 0, snuffer: 0 };
        let turn = 0;
        // (Its look and its body are what is counted here, not what it does: it is kept in the picture.)
        const thin = campaign.part('specials').make('snuffer', at[0] + f.x * 6, at[1] + f.z * 6);
        for (let n = 0; n < FRAMES; n++) {
          if (thin && thin.alive) { thin.health = thin.maxHealth; thin.pos.x = at[0] + f.x * 6 + q.x; thin.pos.z = at[1] + f.z * 6 + q.z; }
          for (let i = ctx.zombies.count; i < 24; i++) {
            const d = 4 + (turn % 5) * 1.7; const u = ((turn * 7) % 9 - 4) * 0.8;
            const kind = ctx.zombies.list.some((z) => z.alive && z.type === 'brute') ? kinds[turn % 6] : 'brute';
            turn += 1;
            ctx.zombies.spawn(kind, at[0] + f.x * d + q.x * u, at[1] + f.z * d + q.z * u, null, { rise: false });
          }
          P.pos.set(at[0], 0, at[1]); P.vel.set(0, 0, 0); P.yaw = yaw + 0.2 * Math.sin(n / 5); P.pitch = 0;
          ctx.survivors.slice(1).forEach((b, i) => { b.pos.set(at[0] + f.x * 2.6 + q.x * (i - 1) * 1.1, 0, at[1] + f.z * 2.6 + q.z * (i - 1) * 1.1); });
          ctx.weapons.current.mag = Math.max(ctx.weapons.current.mag, 10);
          ctx.input.state.fire = true;
          debug.renderEvery = n % 4 === 3 ? 1 : 1e9;
          V.calls = 0; V.triangles = 0;
          window.__pump.run(1, ms);
          if (V.calls > 0 && ctx.zombies.count >= best.alive) { best.calls = Math.max(best.calls, V.calls); best.triangles = Math.max(best.triangles, V.triangles); best.alive = ctx.zombies.count; best.snuffer += thin && thin.alive ? 1 : 0; }
        }
        debug.renderEvery = 1e9;
        return best;
      }, { at, yaw: (k / YAWS) * Math.PI * 2, ms: 1000 / HZ, FRAMES, lit });
      rows.push({ name, yaw: Math.round((k / YAWS) * 360), lamps: lit ? 'lit' : 'out', ...top });
    }
    const most = (key, of = rows) => of.reduce((a, b) => (b[key] > a[key] ? b : a));
    for (const name of Object.keys(PLACES)) { const of = rows.filter((r) => r.name === name); console.log(`  ${name.padEnd(12)} most ${most('calls', of).calls} draw calls, ${most('triangles', of).triangles} triangles (${Math.min(...of.map((r) => r.alive))} to ${Math.max(...of.map((r) => r.alive))} alive); with the lamps out ${most('calls', of.filter((r) => r.lamps === 'out')).calls} and ${most('triangles', of.filter((r) => r.lamps === 'out')).triangles}`); }
    const without = rows.filter((r) => r.snuffer === 0);
    if (without.length) console.log(`  the Lamp-Snuffer was in no counted frame of ${without.length} views: ${without.slice(0, 4).map((r) => `${r.name} ${r.yaw}`).join(', ')}`);
    const c = most('calls'); const t = most('triangles');
    const bad = [c.calls > BUS_LIMITS.calls, t.triangles > BUS_LIMITS.triangles, s.errors().length > 0, without.length > 0].filter(Boolean).length;
    console.log(`  all ${rows.length} views: most ${c.calls} draw calls (${c.name}, yaw ${c.yaw}; limit ${BUS_LIMITS.calls}), ${t.triangles} triangles (${t.name}, yaw ${t.yaw}; limit ${BUS_LIMITS.triangles}); page errors ${s.errors().length}`);
    return { rows, faults: Array(bad).fill('over a budget, a view without the Lamp-Snuffer, or an error') };
  } finally { await s.close(); }
}

// ---- how it leaves ----------------------------------------------------------------------------------

/** A run on that page: the player is in the bus, all four on their feet, and the seconds run in which it waits for them. */
async function toTheDoor(s) {
  const p = s.page;
  const run = (seconds) => s.pump(Math.round(seconds * HZ), null, HZ);
  await p.evaluate(TO_THE_HALL);
  await run(0.3);
  await p.evaluate(() => {
    const G = window.__game;
    G.campaign.setDoor('shutterC', 1);
    G.ctx.survivors.slice(1).forEach((b, i) => b.pos.set(1.5 + i * 2.4, 0, -306));
  });
  await p.evaluate(STAND, [4.4, -309.2, true]);
  await run(1.3);
  await p.evaluate(STAND, [4.4, -309.2, false]);
  await run(4);
  // (The hold is not what is looked at: the clock is put to where the door opens.)
  await p.evaluate(() => { const { bus } = window.__game.ctx.config.campaign; const c = window.__game.campaign.part('bus').clock; c.n = bus.tries.length; c.caught = true; c.t = bus.open - 0.5; });
  await run(1.2);
  await p.evaluate(STAND, [4.4, -309.2, true]);
  await run(1.3);
  await p.evaluate(STAND, [4.4, -309.2, false]);
}
const SCREEN = () => ({ screen: document.getElementById('hud-root').dataset.screen, state: window.__game.campaign.snapshot().state, camera: window.__game.ctx.camera.position.toArray().map((v) => Math.round(v * 1000) / 1000), bus: window.__game.campaign.chapter.world.bus.state.x });

async function leaving(page) {
  const faults = [];
  const say = (ok, text) => { console.log(`  ${ok ? 'ok  ' : 'FAULT'} ${text}`); if (!ok) faults.push(text); };
  const s = await openCampaignPage({ root: arg('root', undefined), seed: 5001, page, preset: 'low', ratio: 1.5, lang: 'zh' });
  const p = s.page;
  const L = await p.evaluate(() => window.__game.ctx.config.campaign.bus.leave);
  /** Steps until the run is over (drawn or not from there on), then `seconds` more in steps, `each` after every one. */
  const toTheEnd = async (drawn) => {
    await toTheDoor(s);
    await p.evaluate((n) => { window.__game.debug.renderEvery = n; }, drawn ? 1 : 1e9);
    for (let i = 0; i < HZ * 8; i++) { await s.pump(1, null, 1); const now = await p.evaluate(SCREEN); if (now.state === 'done') break; }
    // (Whether a page draws is asked once, as the run ends: from here on one frame in eight is drawn, which is all that is needed.)
    await p.evaluate(() => { window.__game.debug.renderEvery = 8; });
    const now = await p.evaluate(SCREEN);
    if (now.state === 'done') return now;
    throw new Error('the bus never left');
  };
  const steps = async (n) => { let now = null; for (let i = 0; i < n; i++) { await s.pump(1, null, 1); now = await p.evaluate(SCREEN); if (now.screen !== 'scene') return { ...now, after: i + 1 }; } return { ...now, after: n }; };
  const press = () => (page === 'touch' ? p.touchscreen.tap(400, 200) : p.keyboard.press('KeyG'));
  try {
    console.log(`${page}:`);
    await p.evaluate(HAND);
    let now = await toTheEnd(false);
    say(now.screen === 'chapterend', `a page that draws nothing: '${now.screen}' in the step in which the run ends`);

    await p.evaluate(() => {
      const r = window.__game.ctx.renderer; const draw = r.render.bind(r); const V = window.__v = { calls: 0, triangles: 0, top: [0, 0] };
      r.render = (scene, camera) => { draw(scene, camera); V.top[0] = Math.max(V.top[0], r.info.render.calls); V.top[1] = Math.max(V.top[1], r.info.render.triangles); };
    });
    now = await toTheEnd(true);
    say(now.screen === 'scene', `drawn: '${now.screen}' comes first`);
    await p.evaluate(() => { window.__v.top = [0, 0]; });
    now = await steps(HZ * (L.time + 1));
    const [calls, triangles] = await p.evaluate(() => window.__v.top);
    say(now.screen === 'chapterend' && Math.abs(now.after / HZ - L.time) <= 0.1, `nobody presses anything: the end screen after ${(now.after / HZ).toFixed(2)} s (${L.time})`);
    say(calls > 0 && calls <= BUS_LIMITS.calls && triangles <= BUS_LIMITS.triangles, `its dearest frame: ${calls} draw calls (${BUS_LIMITS.calls}), ${triangles} triangles (${BUS_LIMITS.triangles})`);

    await toTheEnd(true);
    await steps(Math.round(HZ * L.skip) - 6);
    await press();
    now = await steps(3);
    say(now.screen === 'scene', `a ${page === 'touch' ? 'touch' : 'key'} at ${(L.skip - 0.1).toFixed(1)} s changes nothing: '${now.screen}'`);
    await steps(8);
    await press();
    now = await steps(4);
    say(now.screen === 'chapterend' && now.after <= 2, `another at ${(L.skip + 0.1).toFixed(1)} s brings '${now.screen}' after ${now.after} step${now.after === 1 ? '' : 's'}`);

    await p.emulateMedia({ reducedMotion: 'reduce' });
    now = await toTheEnd(true);
    const pictures = [];
    let at = now;
    for (let i = 0; i < HZ * (L.still + 1); i += 15) { at = await steps(15); if (at.screen !== 'scene') break; pictures.push(JSON.stringify([at.camera, at.bus])); }
    say(pictures.length >= 3 && new Set(pictures).size === 1 && at.screen === 'chapterend', `less motion asked for: ${pictures.length} looks at one still picture, then '${at.screen}'`);
    const rest = [];
    for (let i = 0; i < 3; i++) { await s.pump(30, null, 30); rest.push((await p.evaluate(SCREEN)).bus); }
    say(new Set(rest).size === 1, 'and behind the end screen the bus stands');
    const errors = s.errors();
    say(errors.length === 0, `page errors ${errors.length}${errors.length ? `: ${errors[0].split('\n')[0]}` : ''}`);
    return { page, calls, triangles, faults };
  } finally { await s.close(); }
}

const out = [];
if (args.includes('--leave')) for (const page of which === 'both' ? ['desktop', 'touch'] : [which]) out.push(await leaving(page));
else if (args.includes('--views')) out.push(await views());
else for (const page of which === 'both' ? ['desktop', 'touch'] : [which]) out.push(await measure(page));
const json = arg('json', '');
if (json) fs.writeFileSync(path.resolve(json), JSON.stringify(out, null, 1));
const faults = out.reduce((a, r) => a + r.faults.length, 0);
console.log(faults ? `${faults} faults` : 'holds');
process.exit(faults ? 1 : 0);
