// The two held buttons of a campaign run, 用 / USE and 药 / MED, tried with the browser's own
// touch input (design 8.6): fingers are put on the glass through the browser's input pipeline
// (DevTools' Input.dispatchTouchEvent), which finds the element under each finger itself and
// sends the page what a phone would. Nothing here calls the page's listeners or writes its input.
//
//   node tools/touch-check.mjs [--root <built page>] [--shots <dir>]
//
//   --root   a page built with `node tools/build.mjs --out <dir>`; this tree's own build if absent
//   --shots  a folder for pictures of the play screen with both buttons showing, one for every
//            size and language measured
//
// A run is set up through the page's test interface (window.__game): the chapter is started as
// the title's button starts it, the player is put where a check needs them, given a medicine box
// or hurt. The page runs on the campaign harness's clock (tools/campaign-sim.mjs), so a check
// takes the same frames on a loaded machine as on an idle one.
//
// At 844x390, 667x375 and 390x844:
//   1  USE held while the other finger moves the stick: both are read in the same frames
//   2  standing still by a chain while one finger drags the view and one presses fire: the ring
//      fills and the shutter rises (the first room's things are taken from its tables before:
//      while one lies untaken, standing still at that chain raises nothing)
//   3  MED held with a box and less than full health: let go at 2 s, not healed and the box
//      kept; held 3 s, healed and the box gone. A finger that slides off the button has let go
//   4  standing still by the gate's control box for 5 s does not start the gate; USE held 1 s does
//   5  after the run is left neither button is there, nor their style
// and at those and at 800x450 and 340x720, in both languages:
//   0  both buttons lie inside the buttons' side of the screen (the right 28 % of the width, from
//      35 % of the height down), each at least 44 px across, crossing no other button
//
// Prints a line for every check and exits with 1 when one failed.
import fs from 'node:fs';
import path from 'node:path';
import { openCampaignPage } from './campaign-sim.mjs';
import { screenshot } from './lib/browser.mjs';

const CHECKED = [[844, 390], [667, 375], [390, 844]];
const MEASURED = [[844, 390], [667, 375], [800, 450], [390, 844], [340, 720]];
const AREA = { fromX: 0.72, fromY: 0.35 };   // the buttons' side: the right 28 % of the width, from 35 % of the height down
const LEAST = 44;                            // px a button is across, at least
const HZ = 60;

const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? fallback : process.argv[i + 1]; };
const root = arg('root', undefined);
const shots = arg('shots', '');
if (shots) fs.mkdirSync(shots, { recursive: true });

const results = [];
function note(ok, size, text) {
  results.push(ok);
  console.log(`${ok ? 'pass' : 'FAIL'}  ${size}  ${text}`);
}

/**
 * Fingers on the glass: every call is one message to the browser's input pipeline. The page is
 * asked afterwards whether the finger's event arrived, so that a browser that reads the messages
 * another way fails the check with a plain word and not with a wrong result.
 */
function fingers(cdp, page) {
  const down = new Map();
  const point = (id) => ({ id, x: down.get(id).x, y: down.get(id).y, radiusX: 9, radiusY: 9, force: 0.5 });
  const send = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
  const arrived = async (type, id) => {
    const got = await page.evaluate(() => window.__touched.splice(0));
    if (!got.includes(`${type}:${id}`)) throw new Error(`the browser was told ${type} of finger ${id}; the page got ${got.join(' ') || 'nothing'}`);
  };
  return {
    /** Listen at the document, before anything of the page: what the browser really sent. */
    watch: () => page.evaluate(() => {
      window.__touched = [];
      for (const type of ['touchstart', 'touchmove', 'touchend', 'touchcancel']) {
        document.addEventListener(type, (e) => { for (const t of e.changedTouches) window.__touched.push(`${type}:${t.identifier}`); }, true);
      }
    }),
    async press(id, x, y) { down.set(id, { x, y }); await send('touchStart', [...down.keys()].map(point)); await arrived('touchstart', id); },
    async move(id, x, y) {
      const was = down.get(id);
      if (was.x === x && was.y === y) return;        // a finger that has not moved says nothing
      down.set(id, { x, y });
      await send('touchMove', [...down.keys()].map(point));
      await arrived('touchmove', id);
    },
    /** A short press of a button. */
    async tap(id, x, y, between) { await this.press(id, x, y); await between(); await this.lift(id); },
    // The finger that leaves is the one the message names; the others stay where they are.
    async lift(id) { const p = point(id); down.delete(id); await send('touchEnd', [p]); await arrived('touchend', id); },
    async liftAll() { for (const id of [...down.keys()]) await this.lift(id); },
  };
}

/** Runs in the page: where the layer's controls are, by role; null for one that is not shown. */
const PLACES = () => {
  const out = { width: window.innerWidth, height: window.innerHeight, buttons: {} };
  const layer = document.querySelector('#touch-root .tc-layer');
  const shown = (el) => !!el && !el.hidden && getComputedStyle(el).display !== 'none' && el.getBoundingClientRect().width > 0;
  const rect = (el) => { const r = el.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height, x: r.left + r.width / 2, y: r.top + r.height / 2 }; };
  out.layer = shown(layer);
  if (!layer) return out;
  for (const el of layer.querySelectorAll('.tc-btn')) if (shown(el)) out.buttons[el.dataset.tc] = { ...rect(el), text: el.textContent.trim(), label: el.getAttribute('aria-label') };
  const stick = layer.querySelector('.tc-stick');
  out.stick = stick ? rect(stick) : null;
  const look = layer.querySelector('[data-tc="look"]');
  out.look = look ? rect(look) : null;
  out.style = !!document.getElementById('touch-holds-style');
  out.made = [...document.querySelectorAll('#touch-root .tc-use, #touch-root .tc-med')].length;
  return out;
};

/** Runs in the page: what the checks read of the game. */
const STATE = () => {
  const G = window.__game; const s = G.campaign.snapshot(); const st = G.ctx.input.state;
  return {
    mode: G.ctx.state.mode, game: G.ctx.game,
    use: st.use, heal: st.heal, fire: st.fire, push: Math.hypot(st.moveX, st.moveY),
    health: G.ctx.player.health, boxes: s.survivor ? s.survivor.boxes : 0, healing: s.survivor ? s.survivor.healing : false,
    ring: s.use ? { id: s.use.id, by: s.use.by, progress: s.use.progress } : null,
    doors: s.doors ? s.doors.steps : {}, gate: s.gate ? s.gate.state : 'none',
    yaw: G.ctx.player.yaw, x: G.ctx.player.pos.x, z: G.ctx.player.pos.z,
  };
};

async function onePage(lang, sizes, checked) {
  const g = await openCampaignPage({ root, page: 'touch', preset: 'low', ratio: 1, lang });
  const p = g.page;
  const hand = fingers(g.cdp, p);
  await hand.watch();
  const frames = (n) => p.evaluate(([n, ms]) => { window.__pump.run(n, ms); }, [n, g.stepMs]);
  const seconds = (s) => frames(Math.round(s * HZ));
  const state = () => p.evaluate(STATE);
  const places = () => p.evaluate(PLACES);
  try {
    for (const [width, height] of sizes) {
      const size = `${width}x${height} ${lang}`;
      await p.setViewportSize({ width, height });
      await frames(20);
      // A run, started as the title's button starts one; nothing can hurt the player while the checks run.
      await p.evaluate(() => {
        const G = window.__game;
        G.ctx.events.emit('ui:start', { game: 'campaign', chapter: 'c1' });
        G.debug.god = true;
        G.debug.renderEvery = 1e9;
      });
      await frames(30);
      const begun = await state();
      if (begun.mode !== 'playing' || begun.game !== 'campaign') { note(false, size, `the run did not start (mode ${begun.mode}, game ${begun.game})`); continue; }
      const fresh = await places();
      note(!fresh.buttons.use && !fresh.buttons.med, size, 'at the start of a run, with nothing in reach and no box, neither button is shown');

      // The room's things are taken from its tables first, the way a player takes them (by walking onto them): while
      // one of them lies untaken, standing still at the room's chain raises nothing (only the held USE does), and
      // check 2 is of standing still.
      const laid = await p.evaluate(() => window.__game.campaign.snapshot().items.gear.left.map((t) => ({ id: t.id, x: t.x, z: t.z })));
      for (const thing of laid) {
        await p.evaluate((t) => { const P = window.__game.ctx.player; P.pos.set(t.x, 0, t.z + 0.4); P.vel.set(0, 0, 0); }, thing);
        for (let i = 0; i < 20; i++) {
          await frames(3);
          if (!(await p.evaluate((id) => window.__game.campaign.snapshot().items.gear.left.some((t) => t.id === id), thing.id))) break;
        }
      }
      const left = await p.evaluate(() => window.__game.campaign.snapshot().items.gear.left.map((t) => t.id));
      note(laid.length === 3 && left.length === 0, size, `the first room's ${laid.length} things are taken from its tables by walking onto them${left.length ? `; still lying: ${left.join(', ')}` : ''}`);

      // By the chain of the first shutter, with a box, hurt, the scoped rifle in the hand: every button there is.
      const chain = await p.evaluate(() => {
        const G = window.__game; const C = G.campaign; const P = G.ctx.player;
        const level = C.chapter.level;
        const zone = level.zoneAt(P.pos.x, P.pos.z);
        const c = C.part('doors').chains().find((x) => x.zone === zone.id && x.role === 'open');
        P.pos.set(c.stand.x, 0, c.stand.z); P.vel.set(0, 0, 0);
        if (C.snapshot().survivor.boxes === 0) C.part('survivor').takeBox();
        G.debug.god = false; P.damage(50, null, 'acid'); G.debug.god = true;
        G.ctx.weapons.unlock('sniper');
        return c.id;
      });
      // The rifle is taken into the hand with the weapon button; its scope button is shown once it is there.
      await seconds(1);
      for (let i = 0; i < 6; i++) {
        if (await p.evaluate(() => window.__game.ctx.weapons.current.id === 'sniper')) break;
        const swap = (await places()).buttons.swap;
        await hand.tap(1, swap.x, swap.y, () => frames(3));
        await seconds(1);
      }
      await p.evaluate((id) => {
        const G = window.__game; const P = G.ctx.player;
        const c = G.campaign.part('doors').chains().find((x) => x.id === id && x.role === 'open');
        P.pos.set(c.stand.x, 0, c.stand.z); P.vel.set(0, 0, 0);
      }, chain);
      await frames(1);
      let at = await places();

      // ---- 0: where the buttons are ----------------------------------------------------------------
      const names = Object.keys(at.buttons);
      const both = at.buttons.use && at.buttons.med;
      if (!both) note(false, size, `by a chain with a box carried, shown are only: ${names.join(', ')}`);
      else {
        const faults = [];
        for (const role of ['use', 'med']) {
          const r = at.buttons[role];
          if (r.width < LEAST - 0.01 || r.height < LEAST - 0.01) faults.push(`${role} is ${r.width.toFixed(1)} x ${r.height.toFixed(1)} px`);
          if (r.left < at.width * AREA.fromX - 0.01 || r.top < at.height * AREA.fromY - 0.01 || r.right > at.width + 0.01 || r.bottom > at.height + 0.01) {
            faults.push(`${role} at ${r.left.toFixed(1)}..${r.right.toFixed(1)}, ${r.top.toFixed(1)}..${r.bottom.toFixed(1)} leaves the area from ${(at.width * AREA.fromX).toFixed(1)}, ${(at.height * AREA.fromY).toFixed(1)}`);
          }
          for (const other of names) {
            if (other === role) continue;
            const o = at.buttons[other];
            const gapX = Math.max(o.left - r.right, r.left - o.right);
            const gapY = Math.max(o.top - r.bottom, r.top - o.bottom);
            if (gapX < 0 && gapY < 0) faults.push(`${role} crosses ${other}`);
          }
        }
        const gaps = ['use', 'med'].map((role) => {
          const r = at.buttons[role];
          let least = Infinity; let who = '';
          for (const other of names) {
            if (other === role) continue;
            const o = at.buttons[other];
            const d = Math.hypot(Math.max(0, o.left - r.right, r.left - o.right), Math.max(0, o.top - r.bottom, r.top - o.bottom));
            if (d < least) { least = d; who = other; }
          }
          return `${role} ${r.width.toFixed(1)} px across at ${r.left.toFixed(1)}, ${r.top.toFixed(1)}, "${r.text}" ("${r.label}"), nearest ${who} ${least.toFixed(1)} px away`;
        });
        note(faults.length === 0 && names.includes('scope'), size, `0 the buttons' places among ${names.length} buttons (${names.join(' ')}): ${gaps.join('; ')}${faults.length ? `; ${faults.join('; ')}` : ''}`);
      }
      if (shots) {
        await p.evaluate(() => { window.__game.debug.renderEvery = 1; });
        await frames(3);
        await screenshot(p, path.join(shots, `buttons-${lang}-${width}x${height}.png`));
        await p.evaluate(() => { window.__game.debug.renderEvery = 1e9; });
      }
      if (!both || !checked.some(([w, h]) => w === width && h === height)) {
        await p.evaluate(() => { window.__game.ctx.events.emit('ui:quit'); });
        await frames(10);
        continue;
      }

      // ---- 1: USE held while the other finger moves the stick ---------------------------------------
      {
        const u = at.buttons.use; const s = at.stick;
        await hand.press(1, s.x, s.y);
        await hand.move(1, s.x, s.y - s.width * 0.2);       // a push forward, a little over half of the stick's travel
        await hand.press(2, u.x, u.y);
        let together = 0; const N = 12;
        for (let i = 0; i < N; i++) { await frames(1); const now = await state(); if (now.use && now.push > 0.3) together += 1; }
        await hand.lift(2);
        await frames(2);
        const after = await state();
        await hand.lift(1);
        await frames(2);
        const rest = await state();
        note(together === N && !after.use && after.push > 0.3 && rest.push === 0, size,
          `1 USE held and the stick pushed: both read in ${together} of ${N} frames; USE let go, the stick still pushed: use ${after.use}, push ${after.push.toFixed(2)}; both up: push ${rest.push.toFixed(2)}`);
      }

      // ---- 2: standing still by a chain, one finger on the view and one on fire ---------------------
      {
        await p.evaluate((id) => {
          const G = window.__game; const P = G.ctx.player;
          const c = G.campaign.part('doors').chains().find((x) => x.id === id && x.role === 'open');
          P.pos.set(c.stand.x, 0, c.stand.z); P.vel.set(0, 0, 0);
        }, chain);
        await frames(2);
        at = await places();
        const f = at.buttons.fire; const l = at.look;
        const before = await state();
        const lx = l.left + Math.min(60, l.width * 0.2); const ly = l.top + l.height * 0.3;
        await hand.press(1, lx, ly);
        await hand.press(2, f.x, f.y);
        let filling = 0; let fired = 0; let mid = null;
        for (let i = 0; i < 230; i++) {
          // The view finger goes to and fro, a few pixels a frame, for as long as the ring takes.
          const phase = i % 40;
          await hand.move(1, lx + (phase < 20 ? phase : 40 - phase) * 3, ly);
          await frames(1);
          if (i % 10 === 0) {
            const now = await state();
            if (now.ring && now.ring.by === 'still' && now.ring.progress > 0 && now.ring.progress < 1) { filling += 1; if (!mid) mid = now; }
            if (now.fire) fired += 1;
          }
        }
        await hand.liftAll();
        await frames(30);
        const after = await state();
        const turned = Math.abs(after.yaw - before.yaw) > 1e-4 || !!(mid && Math.abs(mid.yaw - before.yaw) > 1e-4);
        note(filling >= 5 && fired >= 5 && turned && after.doors[chain] > (before.doors[chain] || 0), size,
          `2 standing still by the chain, a finger dragging the view and one on fire: the ring was seen filling ${filling} times of 23 looked, the trigger held ${fired} times, the view turned ${turned}; shutter ${chain} at step ${before.doors[chain] || 0} before and ${after.doors[chain]} after`);
      }

      // ---- 3: MED ------------------------------------------------------------------------------------
      {
        at = await places();
        const m = at.buttons.med;
        const before = await state();
        if (!m) note(false, size, '3 with a box carried the MED button is not shown');
        else {
          await hand.press(1, m.x, m.y);
          await seconds(2);
          const held = await state();
          await hand.lift(1);
          await seconds(0.5);
          const let2 = await state();
          // A finger that slides off the button has let go: held a second, then well off it for three more.
          await hand.press(1, m.x, m.y);
          await seconds(1);
          await hand.move(1, m.x - m.width * 1.5, m.y);
          await frames(2);
          const slid = await state();
          await seconds(3);
          const off = await state();
          await hand.lift(1);
          await frames(2);
          await hand.press(1, m.x, m.y);
          await seconds(3.1);
          const done = await state();
          await hand.lift(1);
          await frames(3);
          const gone = await places();
          note(held.heal && held.healing && !let2.heal && let2.health === before.health && let2.boxes === 1 &&
            !slid.heal && off.health === before.health && off.boxes === 1 &&
            done.health > before.health && done.boxes === 0 && !gone.buttons.med, size,
            `3 MED with a box at ${before.health} health: held 2 s (healing ${held.healing}) and let go: health ${let2.health}, boxes ${let2.boxes}; slid off after 1 s and kept down 3 s: held ${slid.heal}, health ${off.health}, boxes ${off.boxes}; held 3 s: health ${done.health}, boxes ${done.boxes}, button still shown ${!!gone.buttons.med}`);
        }
      }

      // ---- 4: the gate's control box --------------------------------------------------------------------
      {
        const box = await p.evaluate(() => {
          const G = window.__game; const C = G.campaign; const P = G.ctx.player;
          const level = C.chapter.level;
          const e = level.events.find((x) => x.kind === 'gate');
          // A standing place within reach of the box, on the side the road comes from.
          const fields = C.chapter.fields;
          let best = null;
          for (let a = 0; a < 16; a++) {
            const x = e.x + Math.cos(a * Math.PI / 8) * 0.9; const z = e.z + Math.sin(a * Math.PI / 8) * 0.9;
            const m = fields.metresAt(x, z);
            if (m !== null && (!best || m < best.m)) best = { x, z, m };
          }
          if (!best) best = { x: e.x, z: e.z };
          P.pos.set(best.x, 0, best.z); P.vel.set(0, 0, 0);
          return { id: e.id, x: best.x, z: best.z };
        });
        await frames(6);
        const there = await state();
        at = await places();
        const u = at.buttons.use;
        if (!u || !there.ring || there.ring.id !== box.id) note(false, size, `4 by the control box the thing in reach is ${there.ring ? there.ring.id : 'nothing'} and the USE button is ${u ? 'shown' : 'not shown'}`);
        else {
          await seconds(5);
          const stood = await state();
          await hand.press(1, u.x, u.y);
          await seconds(0.5);
          const half = await state();
          await seconds(0.6);
          const held = await state();
          await hand.lift(1);
          await frames(3);
          note(stood.gate === 'idle' && half.gate === 'idle' && half.use && held.gate !== 'idle', size,
            `4 by the control box "${at.buttons.use.label}": after 5 s of standing still the gate is ${stood.gate}; USE held 0.5 s: ${half.gate}; held 1.1 s: ${held.gate}`);
        }
      }

      // ---- 5: the run is left ---------------------------------------------------------------------------
      {
        // With USE in reach and a box in the hand again, so that both are there to be taken away.
        await p.evaluate(() => { window.__game.campaign.part('survivor').takeBox(); });
        await frames(3);
        const before = await places();
        await p.evaluate(() => { window.__game.ctx.events.emit('ui:quit'); });
        await frames(10);
        const after = await places();
        const st = await p.evaluate(() => ({ mode: window.__game.ctx.state.mode, game: window.__game.ctx.game, use: window.__game.ctx.input.state.use, heal: window.__game.ctx.input.state.heal }));
        note(before.made === 2 && before.style && after.made === 0 && !after.style && !st.use && !st.heal, size,
          `5 in the run the layer holds ${before.made} held buttons and their style (${before.style}); after it is left (mode ${st.mode}, game ${st.game}): ${after.made} buttons, style ${after.style}`);
      }
    }
    const said = g.errors();
    note(said.length === 0, `all sizes ${lang}`, `the page logged ${said.length} errors${said.length ? `: ${said[0].split('\n')[0].slice(0, 200)}` : ''}`);
  } finally { await g.close().catch(() => {}); }
}

const started = Date.now();
await onePage('zh', MEASURED, CHECKED);
await onePage('en', MEASURED, []);
const failed = results.filter((ok) => !ok).length;
console.log(`${results.length - failed} of ${results.length} checks passed in ${((Date.now() - started) / 1000).toFixed(1)} s`);
process.exit(failed ? 1 : 0);
