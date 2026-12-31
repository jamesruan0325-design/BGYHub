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
// and at those three sizes in both languages, in a run with companions and nothing else on the road
// (the first shutter is put up and the four are put on the street; one companion is held where a
// check needs them, and nobody but the player lifts: squad.liftFriendDelay is raised meanwhile):
//   6  USE held beside a companion on the ground, the prompt and the button naming the lift, while
//      the other thumb holds fire and drags the view: the ring fills and they stand
//   7  standing still beside them: the ring begins; the stick pushed until the player is 1.0 m from
//      where they stood empties it, with the companion still in reach
//   8  standing still again, one thumb dragging the view and one on fire: the ring fills, they stand
//   9  MED held with a hurt companion in the aim: the prompt and the button name them, the box
//      heals them and not the player
//  10  MED held with the hurt companion beside the aim: the box is the player's own
//  11  on the ground with a box and the companions on their feet, MED is not offered, and a finger
//      where it was starts nothing
// and at those three sizes in both languages, in a run with the Mole and nothing else on the road (made by the
// tool, the companions looking on):
//  12  it has a companion beside the player: standing still with one thumb on the view and one on fire
//      kicks it off, and so does USE held; the prompt and the button name the kick
//  13  the ground cracks under the player: the ring and the words are there in the next frame, and a thumb
//      that comes down on the stick 0.35 s later has the player out of the ring before it closes
//  14  it has the player: the stick moves nothing, the other thumb draws the view down and auto-fire frees them
// and in another, the Gong-Beater alone in the street with its back to the player:
//  15  a thumb drags the view across it twenty times, ten at the height of its brass and ten at its
//      head: the crosshair rests on it in every pass, the ring at the crosshair says so, and
//      auto-fire does not fire once; the fire button does, and a round in its head ends it in silence
//  16  the same passes over one that has rung: auto-fire does not fire at that either; and over a
//      walker in its place, at whom it does
// and in a third, with nothing else on the road:
//  17  at the fuse box of a street with two lamps out: the prompt and the button name it, and USE held
//      while the other thumb holds fire and drags the view fills the ring; the two lamps burn again
//  18  the same by standing still, with one thumb dragging the view and one on fire; and with every
//      lamp burning the box offers nothing
// and at those and at 800x450 and 340x720, in both languages:
//   0  both buttons lie inside the buttons' side of the screen (the right 28 % of the width, from
//      35 % of the height down), each at least 44 px across, crossing no other button
//   0b in a run with companions, with all three on the ground on three sides of the player (the
//      run's own snapshot with the companions put down, shown through debug.hudStage): every plate
//      is up and lies under no control of the layer and in neither of the thumbs' areas, and every
//      trouble arc is up and the circle its ink turns in reaches no control and neither area
// and on the title at those five and at 640x360, in both languages:
//  19  the switch between the two chapters: each half at least 44 px high and wide, inside the screen, over no
//      other control and the two not over each other; a finger near the outer edge and one near the inner edge of
//      each half chooses that half, and nothing starts
//  20  with the second half chosen a finger on the button above it starts the second chapter; a finger on the half
//      that is chosen already starts that chapter; the button carries the triangle of the wave game's
//
// Prints a line for every check and exits with 1 when one failed.
import fs from 'node:fs';
import path from 'node:path';
import { openCampaignPage } from './campaign-sim.mjs';
import { screenshot } from './lib/browser.mjs';
import { TROUBLE_REACH } from '../src/hud.js';
import { CONFIG } from '../src/config.js';
import { stringTables } from '../src/i18n.js';

const CHECKED = [[844, 390], [667, 375], [390, 844]];
const MEASURED = [[844, 390], [667, 375], [800, 450], [390, 844], [340, 720]];
const TITLE = [...MEASURED, [640, 360]];
const AREA = { fromX: 0.72, fromY: 0.35 };   // the buttons' side: the right 28 % of the width, from 35 % of the height down
const LEAST = 44;                            // px a button is across, at least
const HZ = 60;

const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? fallback : process.argv[i + 1]; };
const root = arg('root', undefined);
const shots = arg('shots', '');
if (shots) fs.mkdirSync(shots, { recursive: true });

const R = CONFIG.campaign.rules;
const TABLES = stringTables();
const tidy = (text) => String(text === null || text === undefined ? '' : text).replace(/\s+/g, ' ').trim();
/** An entry of a language's table with its parameters filled in. */
const say = (lang, key, params = {}) => tidy(String(TABLES[lang][key]).replace(/\{(\w+)\}/g, (_, k) => (k in params ? params[k] : `{${k}}`)));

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

/**
 * Runs in the page: the run's own snapshot with every companion on the ground, 9 m ahead, to the right and
 * behind, is shown in the place of the run's (src/hud.js reads debug.hudStage). False for a run of one.
 */
const MATES_DOWN = () => {
  const G = window.__game; const s = G.campaign.snapshot(); const P = G.ctx.player;
  if (!s.squad || s.squad.length < 2) return false;
  const sides = [[0, -9], [9, 0], [0, 9]];
  G.debug.hudStage = { ...s, squad: s.squad.map((m, i) => (i === 0 ? m : { ...m, down: true, dead: false, bar: 20, barMax: 30, x: P.pos.x + sides[(i - 1) % 3][0], z: P.pos.z + sides[(i - 1) % 3][1] })) };
  return true;
};
/** ... and what is wrong with the companions' plates and arcs then, a line each; `reach`: how far an arc's ink reaches in its square. */
const MATES_READ = ({ reach, fromX, fromY }) => {
  const W = window.innerWidth; const H = window.innerHeight; const EPS = 0.5;
  const seen = (el) => { const b = el.getBoundingClientRect(); const st = getComputedStyle(el); return b.width > 0 && b.height > 0 && st.display !== 'none' && st.visibility !== 'hidden' && parseFloat(st.opacity) > 0.05; };
  const box = (el, name) => { const b = el.getBoundingClientRect(); return { name, x0: b.left, y0: b.top, x1: b.right, y1: b.bottom }; };
  const controls = [...document.querySelectorAll('#touch-root .tc-btn, #touch-root .tc-stick')].filter(seen).map((el) => box(el, el.dataset.tc || String(el.className).split(' ')[0]));
  const areas = [
    { name: 'the stick\'s area', x0: 0, y0: H * 0.5, x1: W * 0.3, y1: H },
    { name: 'the buttons\' area', x0: W * fromX, y0: H * (H > W ? 0.5 : fromY), x1: W, y1: H },
  ];
  const plates = [...document.querySelectorAll('#cg-mates .cg-mate')].filter(seen);
  const arcs = [...document.querySelectorAll('.cg-arc')].filter(seen);
  const faults = [];
  for (const el of plates) {
    const p = box(el, `#${el.id}`);
    for (const c of [...controls, ...areas]) {
      const w = Math.min(p.x1, c.x1) - Math.max(p.x0, c.x0); const h = Math.min(p.y1, c.y1) - Math.max(p.y0, c.y0);
      if (w > EPS && h > EPS) faults.push(`${p.name} lies ${w.toFixed(1)} by ${h.toFixed(1)} px under ${c.name}`);
    }
    if (p.x0 < -EPS || p.y0 < -EPS || p.x1 > W + EPS || p.y1 > H + EPS) faults.push(`${p.name} leaves the screen`);
  }
  let radius = 0;
  for (const el of arcs) {
    const b = el.getBoundingClientRect(); const cx = (b.left + b.right) / 2; const cy = (b.top + b.bottom) / 2;
    const r = el.offsetWidth / 2 * reach;
    radius = r;
    for (const c of [...controls, ...areas]) {
      const d = Math.hypot(cx - Math.max(c.x0, Math.min(cx, c.x1)), cy - Math.max(c.y0, Math.min(cy, c.y1)));
      if (d < r - EPS) faults.push(`#${el.id} reaches ${(r - d).toFixed(1)} px into ${c.name}`);
    }
    // The ink itself, where the arc stands now: the band and the shape at its tip lie inside that circle.
    for (const ink of el.querySelectorAll('path, .cg-arc-tip')) {
      const k = ink.getBoundingClientRect();
      const far = Math.max(Math.hypot(k.left - cx, k.top - cy), Math.hypot(k.right - cx, k.top - cy), Math.hypot(k.left - cx, k.bottom - cy), Math.hypot(k.right - cx, k.bottom - cy));
      if (far > el.offsetWidth / 2 + EPS) faults.push(`#${el.id}: its ink reaches ${far.toFixed(1)} px from the middle, the square is ${(el.offsetWidth / 2).toFixed(1)} px`);
    }
  }
  return { plates: plates.map((el) => el.id), states: plates.map((el) => el.dataset.state).join(), arcs: arcs.map((el) => el.id), controls: controls.length, radius, faults };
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

/**
 * Runs in the page, once: what the checks among four stage with. A companion who is pinned is held where a
 * check put them before every frame; the facts of lifting, giving and healing are kept; and while `calm`
 * nothing is created on the road.
 */
const STAGE = () => {
  if (window.__four) return true;
  const G = window.__game; const ctx = G.ctx;
  const W = window.__four = { pins: {}, facts: [], calm: false };
  const spawn = ctx.zombies.spawn;
  ctx.zombies.spawn = (...a) => (W.calm ? null : spawn.apply(ctx.zombies, a));
  for (const name of ['campaign:squad:lift', 'campaign:squad:give', 'campaign:heal', 'campaign:stand']) {
    ctx.events.on(name, (e) => { W.facts.push([name.replace('campaign:', ''), e ? JSON.parse(JSON.stringify(e)) : null]); });
  }
  W.step = (n, ms) => {
    for (let i = 0; i < n; i++) {
      for (const id of Object.keys(W.pins)) { const b = ctx.survivors.find((x) => x.id === id); const at = W.pins[id]; if (b && !b.downed) { b.pos.set(at.x, 0, at.z); b.vel.set(0, 0, 0); } }
      window.__pump.run(1, ms);
    }
  };
  /** What is so among the four, and what the screen says of it. */
  W.read = () => {
    const s = G.campaign.snapshot(); const P = ctx.player; const st = ctx.input.state; const sv = G.campaign.part('survivor');
    const text = (id) => { const el = document.getElementById(id); return el ? el.textContent.replace(/\s+/g, ' ').trim() : null; };
    const holds = {};
    for (const role of ['use', 'med']) {
      const el = document.querySelector(`#touch-root .tc-${role}`);
      const b = el ? el.getBoundingClientRect() : null;
      holds[role] = el && !el.hidden && getComputedStyle(el).display !== 'none' && b.width > 0 ? { label: el.getAttribute('aria-label'), x: b.left + b.width / 2, y: b.top + b.height / 2 } : null;
    }
    const act = document.getElementById('cg-act');
    return {
      x: P.pos.x, z: P.pos.z, yaw: P.yaw, health: P.health, down: P.downed === true,
      use: st.use, heal: st.heal, fire: st.fire, push: Math.hypot(st.moveX, st.moveY),
      ring: s.use ? { id: s.use.id, kind: s.use.kind, who: s.use.who || null, verb: s.use.verb, by: s.use.by, progress: s.use.progress } : null,
      boxes: s.survivor ? s.survivor.boxes : 0, healing: s.survivor ? s.survivor.healing : false, boxFor: sv ? sv.boxFor || null : null,
      squad: Object.fromEntries(s.squad.slice(1).map((m) => [m.id, { x: m.x, z: m.z, health: m.health, down: m.down, dead: m.dead }])),
      act: act ? act.dataset.show || '' : '', verb: text('cg-verb'), how: text('cg-how'), holds, facts: W.facts.length,
    };
  };
  return true;
};

/**
 * Lifting and giving among four with real touches (design 8.6; checks 6 to 11 of the head). A run of its
 * own, begun as the title's button begins one and left at the end.
 */
async function amongFour({ p, g, hand, lang, size, frames, places, takeRoom }) {
  const WHO = 'hui';
  const name = TABLES[lang][`campaign.squad.name.${WHO}`];
  await p.evaluate(STAGE);
  const step = (n) => p.evaluate(([n, ms]) => { window.__four.step(n, ms); }, [n, g.stepMs]);
  const seconds = (s) => step(Math.round(s * HZ));
  const read = () => p.evaluate(() => window.__four.read());
  const factsFrom = (from) => p.evaluate((from) => window.__four.facts.slice(from), from);
  const put = (x, z, yaw) => p.evaluate(([x, z, yaw]) => { const P = window.__game.ctx.player; P.pos.set(x, 0, z); P.vel.set(0, 0, 0); P.yaw = yaw; P.pitch = 0; }, [x, z, yaw]);
  const pin = (id, x, z) => p.evaluate(([id, x, z]) => { window.__four.pins[id] = { x, z }; }, [id, x, z]);
  const fell = (id) => p.evaluate((id) => {
    const G = window.__game; const ctx = G.ctx;
    if (id === 'you') { const P = ctx.player; G.debug.god = false; P.damage(5000, P.pos, 'acid'); G.debug.god = true; return; }
    // (One who has just been lifted is spared every blow for some seconds: the stage does not wait them out.)
    const b = ctx.survivors.find((x) => x.id === id); b.spared = 0; b.damage(5000, b.pos, 'acid');
  }, id);
  /** A survivor on their feet is healed whole and then struck down to `health` of 100 (a companion takes a share of a blow). */
  const hurt = (id, health) => p.evaluate(([id, health]) => {
    const G = window.__game; const ctx = G.ctx;
    const b = id === 'you' ? ctx.player : ctx.survivors.find((x) => x.id === id);
    const share = id === 'you' ? 1 : ctx.config.campaign.rules.teammateDamageMul;
    if (b.health < 100) b.heal(100 - b.health);
    if (id !== 'you') b.spared = 0;
    G.debug.god = false;
    if (b.health > health) b.damage((b.health - health) / share, null, 'acid');
    G.debug.god = true;
    return b.health;
  }, [id, health]);
  const box = () => p.evaluate(() => { const sv = window.__game.campaign.part('survivor'); while (sv.boxes < 1) sv.takeBox(); });

  const begun = await p.evaluate(() => {
    const G = window.__game; const ctx = G.ctx; const W = window.__four;
    W.pins = {}; W.calm = true;
    W.kept = { delay: ctx.config.campaign.squad.liftFriendDelay, share: ctx.config.campaign.director.standers.share };
    ctx.config.campaign.director.standers.share = 0;
    ctx.config.campaign.squad.liftFriendDelay = 1e9;
    ctx.events.emit('ui:start', { game: 'campaign', chapter: 'c1' });
    G.debug.god = true; G.debug.noSpawn = true; G.debug.renderEvery = 1e9;
    return ctx.survivors.length;
  });
  await frames(30);
  const leave = async () => {
    await hand.liftAll().catch(() => {});
    await p.evaluate(() => {
      const G = window.__game; const ctx = G.ctx; const W = window.__four;
      ctx.config.campaign.squad.liftFriendDelay = W.kept.delay; ctx.config.campaign.director.standers.share = W.kept.share;
      W.pins = {}; W.calm = false; G.debug.noSpawn = false;
      ctx.events.emit('ui:quit');
    });
    await frames(10);
  };
  if (begun < 2) { note(true, size, '6 to 11 a run of one: nobody to lift and nobody to give to'); await leave(); return; }
  await takeRoom();
  // Out on the street: the first shutter is put up, the four stand past it.
  await p.evaluate(() => {
    const G = window.__game; const C = G.campaign;
    const door = C.chapter.level.doors.shutterA;
    C.setDoor('shutterA', door.steps);
    G.ctx.events.emit('campaign:door', { id: 'shutterA', kind: 'shutter', step: door.steps, open: true });
  });
  const HERE = { x: 0.5, z: -30 };
  await put(HERE.x, HERE.z, 0);
  await pin('zhou', HERE.x - 4, HERE.z - 3); await pin('shitou', HERE.x + 4, HERE.z - 3);
  await step(60);

  // ---- 6: USE held beside a companion on the ground, the other thumb on fire and dragging the view ----
  {
    // She lies 1.1 m behind the player's back; the view is turned away from her.
    await pin(WHO, HERE.x, HERE.z + 1.1);
    await step(4);
    const from = (await read()).facts;
    await fell(WHO);
    await step(20);
    const before = await read();
    const at = await places();
    const u = at.buttons.use; const f = at.buttons.fire;
    const lies = before.squad[WHO];
    const prompt = before.ring && before.ring.kind === 'mate' && before.ring.who === WHO && before.ring.verb === 'lift' && before.act === 'use'
      && before.verb === say(lang, 'campaign.squad.use.lift', { name }) && !!u && u.label === TABLES[lang]['campaign.squad.touch.lift'];
    if (!u || !f || !lies.down) note(false, size, `6 beside ${WHO} on the ground (down ${lies.down}): USE is ${u ? 'shown' : 'not shown'}, fire ${f ? 'shown' : 'not shown'}`);
    else {
      await hand.press(1, u.x, u.y);
      await hand.press(2, f.x, f.y);
      // (Looked at while they lie there: once they stand nothing is in reach, the button goes and the hold with it.)
      let held = 0; let looked = 0; let half = null;
      const N = Math.round(HZ * R.liftTime) + 20;
      for (let i = 0; i < N; i++) {
        const phase = i % 40;
        await hand.move(2, f.x - (phase < 20 ? phase : 40 - phase) * 3, f.y);
        await step(1);
        if (i % 10 === 5) {
          const now = await read();
          if (!now.squad[WHO].down) continue;
          looked += 1;
          if (now.use && now.fire && now.ring && now.ring.by === 'use') held += 1;
          if (!half && now.ring && now.ring.progress > 0.3 && now.ring.progress < 0.9) half = now;
        }
      }
      await hand.liftAll();
      await step(10);
      const after = await read();
      const facts = (await factsFrom(from)).filter((x) => x[0] === 'squad:lift').map((x) => `${x[1].phase} by ${x[1].by}`);
      const turned = !!half && Math.abs(half.yaw - before.yaw) > 1e-4;
      note(prompt && !!half && half.ring.by === 'use' && looked >= 10 && held === looked && turned && after.squad[WHO].down === false && after.squad[WHO].health === R.liftHealth
        && facts.join() === 'start by you,done by you', size,
      `6 USE held beside ${name} on the ground, the other thumb on fire and dragging the view: the prompt reads "${before.verb}", the button "${u.label}"; USE and the trigger both held, the ring by USE, in ${held} of ${looked} looks while they lay there, the view turned ${turned}; the ring at ${half ? half.ring.progress.toFixed(2) : 'nothing'} on the way; ${facts.join(', ') || 'no lift'}; they are ${after.squad[WHO].down ? 'down' : 'up'} at ${after.squad[WHO].health} health`);
    }
  }

  // ---- 7: standing still begins the ring; the stick pushed 1.0 m from where the player stood ends it ----
  // ---- 8: standing still again with both thumbs aiming and firing: they stand ---------------------------
  {
    // She lies at the player's side, as near as two bodies come, and the view is along her: a metre straight
    // ahead is a metre from where the player stood, and still within reach of her.
    await hurt(WHO, 100);
    await pin(WHO, HERE.x, HERE.z + 0.45);
    await put(HERE.x, HERE.z, Math.PI / 2);
    await step(4);
    const from = (await read()).facts;
    await fell(WHO);
    await step(Math.round(HZ * (R.still.delay + 0.8)));
    const stood = await read();
    const at = await places();
    const s = at.stick;
    await hand.press(1, s.x, s.y);
    await hand.move(1, s.x, s.y - s.width * 0.45);
    // Frame by frame, with the stick held where it is: how far from where they stood, and what the ring holds.
    const walk = await p.evaluate(([x0, z0, ms]) => {
      const G = window.__game; const P = G.ctx.player; const out = [];
      for (let i = 0; i < 90; i++) {
        window.__four.step(1, ms);
        const u = G.campaign.snapshot().use;
        out.push([Math.hypot(P.pos.x - x0, P.pos.z - z0), u ? u.progress : 0, u ? u.id : null, u ? u.by : null]);
        if (!(u && u.progress > 0)) break;
      }
      return out;
    }, [stood.x, stood.z, g.stepMs]);
    await hand.lift(1);
    await step(2);
    const ended = walk[walk.length - 1];
    const last = walk.length > 1 ? walk[walk.length - 2] : null;
    const grew = walk.length > 2 && walk[walk.length - 2][1] > walk[0][1];
    const away = await read();
    const reach = Math.hypot(away.x - away.squad[WHO].x, away.z - away.squad[WHO].z);
    note(!!stood.ring && stood.ring.id === `mate:${WHO}` && stood.ring.by === 'still' && stood.ring.progress > 0 && !!last && grew && last[0] < R.still.leave && ended[1] === 0 && ended[0] >= R.still.leave
      && ended[0] < R.still.leave + 0.25 && reach <= R.useRange && ended[2] === `mate:${WHO}` && away.squad[WHO].down === true, size,
    `7 standing still beside ${name}: the ring begins by ${stood.ring ? stood.ring.by : 'nothing'} (${stood.ring ? stood.ring.progress.toFixed(2) : '-'}); the stick pushed: it still fills at ${last ? last[0].toFixed(2) : '-'} m from where they stood (${last ? last[1].toFixed(2) : '-'}) and is empty at ${ended[0].toFixed(2)} m (the rule's ${R.still.leave} m), ${reach.toFixed(2)} m from them, within the ${R.useRange} m of reach`);

    // 8: nothing held but the view and the trigger.
    await step(Math.round(HZ * R.still.delay) + 2);
    const again = await read();
    const at2 = await places();
    const f = at2.buttons.fire; const l = at2.look;
    const lx = l.left + Math.min(60, l.width * 0.2); const ly = l.top + l.height * 0.3;
    await hand.press(1, lx, ly);
    await hand.press(2, f.x, f.y);
    let fired = 0; let looked = 0; let mid = null;
    const N = Math.round(HZ * R.liftTime) + 30;
    for (let i = 0; i < N; i++) {
      const phase = i % 40;
      await hand.move(1, lx + (phase < 20 ? phase : 40 - phase) * 3, ly);
      await step(1);
      if (i % 10 === 5) {
        const now = await read();
        looked += 1;
        if (now.fire && !now.use) fired += 1;
        if (!mid && now.ring && now.ring.progress > 0.3 && now.ring.progress < 0.9) mid = now;
      }
    }
    await hand.liftAll();
    await step(10);
    const after = await read();
    const facts = (await factsFrom(from)).filter((x) => x[0] === 'squad:lift').map((x) => `${x[1].phase} by ${x[1].by}`);
    const turned = !!mid && Math.abs(mid.yaw - again.yaw) > 1e-4;
    note(!!mid && mid.ring.by === 'still' && fired >= looked - 4 && turned && after.squad[WHO].down === false && after.squad[WHO].health === R.liftHealth
      && facts.join() === 'start by you,broken by you,start by you,done by you', size,
    `8 standing still beside ${name}, a thumb dragging the view and one on fire, USE not touched: the trigger held in ${fired} of ${looked} looks, the view turned ${turned}; the ring at ${mid ? mid.ring.progress.toFixed(2) : 'nothing'} by ${mid ? mid.ring.by : 'nobody'} on the way; the lift's facts since check 7: ${facts.join(', ') || 'none'}; they are ${after.squad[WHO].down ? 'down' : 'up'} at ${after.squad[WHO].health} health`);
  }

  // ---- 9: MED held with a hurt companion in the aim ------------------------------------------------------
  {
    const B = R.box;
    await put(HERE.x, HERE.z, 0);
    await pin(WHO, HERE.x, HERE.z - 1.2);             // straight ahead of the aim
    await step(4);
    const hers = await hurt(WHO, 30);
    const mine = await hurt('you', 50);
    await box();
    await step(6);
    const before = await read();
    const m = before.holds.med;
    const named = before.boxFor === WHO && !!before.ring && before.ring.verb === 'give' && before.ring.who === WHO && before.act === 'use'
      && before.verb === say(lang, 'campaign.squad.use.give', { name }) && before.how === say(lang, 'campaign.mate.touchGiveHow') && !!m && m.label === TABLES[lang]['campaign.squad.touch.give'];
    if (!m) note(false, size, `9 with a box carried and ${name} at ${hers} health in the aim the MED button is not shown`);
    else {
      const from = before.facts;
      await hand.press(1, m.x, m.y);
      await seconds(B.time / 2);
      const half = await read();
      await seconds(B.time / 2 + 0.2);
      await hand.lift(1);
      await step(6);
      const after = await read();
      const gave = (await factsFrom(from)).filter((x) => x[0] === 'squad:give').map((x) => `by ${x[1].by} to ${x[1].whom}`);
      note(named && half.heal && half.boxes === 1 && after.boxes === 0 && after.squad[WHO].health === Math.min(100, hers + B.heal) && after.health === mine && gave.join() === `by you to ${WHO}`, size,
        `9 MED held with ${name} at ${hers} health 1.2 m ahead in the aim: the prompt reads "${before.verb}" and "${before.how}", the button "${m.label}"; held ${B.time / 2} s: boxes ${half.boxes}; held ${B.time} s: ${gave.join(', ') || 'nothing given'}, they have ${after.squad[WHO].health} health, the player ${after.health} (${mine} before), boxes ${after.boxes}`);
    }
  }

  // ---- 10: MED held with nobody in the aim --------------------------------------------------------------
  {
    const B = R.box;
    await put(HERE.x, HERE.z, 0);
    await pin(WHO, HERE.x + 1.2, HERE.z);             // beside the player, a quarter turn from the aim, within reach
    await step(4);
    const hers = await hurt(WHO, 30);
    const mine = await hurt('you', 30);
    await box();
    await step(6);
    const before = await read();
    const m = before.holds.med;
    const reach = Math.hypot(before.x - before.squad[WHO].x, before.z - before.squad[WHO].z);
    const plain = before.boxFor === null && !(before.ring && before.ring.verb === 'give') && !!m && m.label === TABLES[lang]['campaign.touch.medName'];
    if (!m) note(false, size, '10 with a box carried the MED button is not shown');
    else {
      const from = before.facts;
      await hand.press(1, m.x, m.y);
      await seconds(B.time + 0.2);
      await hand.lift(1);
      await step(6);
      const after = await read();
      const gave = (await factsFrom(from)).filter((x) => x[0] === 'squad:give').length;
      note(plain && reach <= R.useRange && after.boxes === 0 && after.health === Math.min(100, mine + B.heal) && after.squad[WHO].health === hers && gave === 0, size,
        `10 MED held with ${name} at ${hers} health ${reach.toFixed(2)} m to the side, out of the aim: the button reads "${m.label}", the box is for ${before.boxFor || 'the player'}; held ${B.time} s: the player has ${after.health} health (${mine} before), they have ${after.squad[WHO].health}, boxes ${after.boxes}, ${gave} gifts`);
    }
  }

  // ---- 11: on the ground with a box and the companions on their feet --------------------------------------
  {
    // The three are held 18 to 20 m down the road for the moment, so that nobody's hand is on the player yet.
    await hurt(WHO, 100);
    await put(HERE.x, HERE.z, 0);
    await box();
    await step(6);
    const up = await read();
    const was = up.holds.med;
    await pin('zhou', HERE.x - 1, HERE.z + 18); await pin(WHO, HERE.x, HERE.z + 19); await pin('shitou', HERE.x + 1, HERE.z + 20);
    await step(4);
    await fell('you');
    await step(30);
    const down = await read();
    const from = down.facts;
    let touched = null;
    if (was && !down.holds.med) {
      // A finger where the button was: the page gets the touch, and nothing is started by it.
      await hand.press(1, was.x, was.y);
      await seconds(1);
      touched = await read();
      await hand.lift(1);
      await step(2);
    }
    const heals = (await factsFrom(from)).filter((x) => x[0] === 'heal').length;
    const feet = Object.values(down.squad).filter((m) => !m.down && !m.dead).length;
    note(!!was && down.down && down.boxes === 1 && feet === 3 && down.holds.med === null && !!touched && !touched.heal && !touched.healing && touched.boxes === 1 && heals === 0, size,
      `11 on the ground with ${down.boxes} box and ${feet} companions on their feet: the MED button is ${down.holds.med ? 'shown' : 'not shown'} (it was ${was ? 'shown' : 'not shown'} standing); a finger held 1 s where it was: heal ${touched ? touched.heal : '-'}, healing ${touched ? touched.healing : '-'}, boxes ${touched ? touched.boxes : '-'}, ${heals} heals begun`);
  }
  await leave();
}

/**
 * The Mole and two thumbs (owner's decision K-7; checks 12 to 14 of the head), in a run of its own: made by the
 * tool, with nothing else on the road. The companions are kept where a check needs them and neither shoot, kick
 * nor step aside: whatever frees anybody here, the player's thumbs did.
 */
async function underTheMole({ p, g, hand, lang, size, frames, places, takeRoom }) {
  const WHO = 'hui';
  const name = TABLES[lang][`campaign.squad.name.${WHO}`];
  const M = CONFIG.campaign.specials.mole;
  await p.evaluate(STAGE);
  const step = (n) => p.evaluate(([n, ms]) => { window.__four.step(n, ms); }, [n, g.stepMs]);
  const put = (x, z, yaw) => p.evaluate(([x, z, yaw]) => { const P = window.__game.ctx.player; P.pos.set(x, 0, z); P.vel.set(0, 0, 0); P.yaw = yaw; P.pitch = 0; }, [x, z, yaw]);
  const pin = (id, x, z) => p.evaluate(([id, x, z]) => { window.__four.pins[id] = { x, z }; }, [id, x, z]);
  const begun = await p.evaluate(() => {
    const G = window.__game; const ctx = G.ctx; const W = window.__four; const C = ctx.config.campaign;
    W.pins = {}; W.calm = true; W.mole = [];
    W.was = { share: C.director.standers.share, dodge: C.specials.mole.mates.dodge, kick: C.specials.mole.mates.kick, counts: ['mole', 'gong', 'snuffer'].map((id) => C.specials[id].count) };
    C.director.standers.share = 0; C.specials.mole.mates.dodge = 0; C.specials.mole.mates.kick = 0;
    for (const id of ['mole', 'gong', 'snuffer']) C.specials[id].count = id === 'mole' ? W.was.counts[0] : 0;
    if (!W.hearsMole) { W.hearsMole = true; ctx.events.on('campaign:special:mole', (e) => { W.mole.push({ ...e, by: typeof e.by === 'object' ? e.by.source : e.by, at: G.campaign.snapshot().time }); }); }
    ctx.events.emit('ui:start', { game: 'campaign', chapter: 'c1' });
    G.debug.god = true; G.debug.noSpawn = true; G.debug.renderEvery = 1e9;
    if (ctx.survivors.length > 1) { const guns = G.campaign.part('squad').guns; W.think = guns.think; guns.think = () => ({ target: null, reloading: 0 }); }
    return ctx.survivors.length;
  });
  await frames(30);
  const leave = async () => {
    await hand.liftAll().catch(() => {});
    await p.evaluate(() => {
      const G = window.__game; const ctx = G.ctx; const W = window.__four; const C = ctx.config.campaign;
      C.director.standers.share = W.was.share; C.specials.mole.mates.dodge = W.was.dodge; C.specials.mole.mates.kick = W.was.kick;
      ['mole', 'gong', 'snuffer'].forEach((id, i) => { C.specials[id].count = W.was.counts[i]; });
      if (W.think) G.campaign.part('squad').guns.think = W.think;
      W.pins = {}; W.calm = false; G.debug.noSpawn = false; ctx.events.emit('ui:quit');
    });
    await frames(10);
  };
  if (begun < 2) { note(true, size, '12 to 14 a run of one: no Mole comes'); await leave(); return; }
  await takeRoom();
  await p.evaluate(() => {
    const G = window.__game; const C = G.campaign; const door = C.chapter.level.doors.shutterA;
    C.setDoor('shutterA', door.steps);
    G.ctx.events.emit('campaign:door', { id: 'shutterA', kind: 'shutter', step: door.steps, open: true });
  });
  const HERE = { x: 0.5, z: -30 };
  await pin('zhou', HERE.x - 4, HERE.z + 3); await pin('shitou', HERE.x + 4, HERE.z + 3);
  /** One sets out for survivor `who` (an index) from eight metres up the road, and is let run until `phase`. False: it never got there. */
  const comes = (who, phase) => p.evaluate(([who, phase, x, z, ms]) => {
    const G = window.__game; const part = G.campaign.part('specials'); const W = window.__four;
    const old = part.alive('mole');
    if (old) G.ctx.zombies.remove(old);
    W.step(2, ms);
    W.mole.length = 0;
    W.calm = false;
    const m = part.make('mole', x, z - 8);
    W.calm = true;
    if (!m) return false;
    m.mind.own.whom = who;
    for (let i = 0; i < 600; i++) { if (W.mole.some((e) => e.phase === phase)) return true; W.step(1, ms); }
    return false;
  }, [who, phase, HERE.x, HERE.z, g.stepMs]);
  const read = () => p.evaluate(() => {
    const G = window.__game; const W = window.__four; const now = W.read(); const row = G.campaign.snapshot().specials.mole;
    const shown = (id) => { const el = document.getElementById(id); return !!el && getComputedStyle(el).display !== 'none' && el.getBoundingClientRect().width > 0; };
    const text = (id) => { const el = document.getElementById(id); return el ? el.textContent.replace(/\s+/g, ' ').trim() : ''; };
    const free = W.mole.filter((e) => e.phase === 'free').at(-1) || null;
    const hold = W.mole.filter((e) => e.phase === 'hold').at(-1) || null;
    const feet = document.getElementById('cg-feet');
    return { ...now, pitch: G.ctx.player.pitch, phase: row.phase, whom: row.whom, atX: row.atX, atZ: row.atZ, left: row.left, held: G.ctx.player.held === true, free: free ? { by: free.by, who: free.who || null, after: hold ? free.at - hold.at : null } : null,
      feet: feet ? feet.dataset.state : '', leg: shown('cg-leg'), title: text('cg-held-title'), moleHow: text('cg-held-how') };
  });

  // ---- 12: it has a companion beside the player: standing still, both thumbs busy; and once more with USE held ----
  {
    await pin(WHO, HERE.x + 1.1, HERE.z);
    await put(HERE.x, HERE.z, Math.PI / 2 * 3 - 0.9);
    const has = await comes(2, 'hold');
    const at = await places();
    const f = at.buttons.fire; const l = at.look;
    const lx = l.left + Math.min(60, l.width * 0.2); const ly = l.top + l.height * 0.3;
    // Away from both of them, so that no round of the player's is what frees them.
    await p.evaluate(() => { window.__game.ctx.player.yaw = Math.PI / 2; });
    await step(1);
    const before = await read();
    await hand.press(1, lx, ly);
    await hand.press(2, f.x, f.y);
    let fired = 0; let looked = 0; let mid = null; let n = 0;
    for (; n < HZ * 3; n++) {
      const phase = n % 40;
      await hand.move(1, lx + (phase < 20 ? phase : 40 - phase) * 2, ly);
      await step(1);
      if (n % 5 !== 4) continue;
      const now = await read();
      if (now.free) break;
      looked += 1;
      if (now.fire && !now.use) fired += 1;
      if (!mid && now.ring && now.ring.progress > 0.3) mid = now;
    }
    await hand.liftAll();
    await step(4);
    const after = await read();
    const wants = say(lang, 'campaign.squad.use.kick', { name });
    note(has && before.whom === WHO && before.ring && before.ring.kind === 'kick' && before.verb === wants && !!mid && mid.ring.by === 'still' && fired >= looked - 1
      && !!after.free && after.free.by === 'kick' && after.free.who === 'you' && after.free.after <= R.still.delay + R.kickTime + 0.2, size,
    `12 the Mole has ${name} beside the player: the prompt reads "${before.verb}"; standing still, a thumb dragging the view and one on fire (held in ${fired} of ${looked} looks), the ring at ${mid ? mid.ring.progress.toFixed(2) : 'nothing'} by ${mid ? mid.ring.by : 'nobody'} on the way; freed by ${after.free ? `${after.free.by} of ${after.free.who} after ${after.free.after.toFixed(2)} s` : 'nobody'}`);

    const again = await comes(2, 'hold');
    await p.evaluate(() => { window.__game.ctx.player.yaw = Math.PI / 2; });
    await step(2);
    const u = (await places()).buttons.use;
    const label = u ? u.label : '';
    if (u) { await hand.press(1, u.x, u.y); await step(Math.round(HZ * R.kickTime) + 3); await hand.lift(1); await step(2); }
    const held = await read();
    note(again && label === TABLES[lang]['campaign.squad.touch.kick'] && !!held.free && held.free.by === 'kick' && held.free.after <= R.kickTime + 0.2, size,
      `12 the same with USE ("${label}") held for ${R.kickTime} s: freed by ${held.free ? `${held.free.by} after ${held.free.after.toFixed(2)} s` : 'nobody'}`);
  }

  // ---- 13: the ground cracks under the player: a thumb that comes down on the stick 0.35 s later is out of the ring ----
  {
    await pin(WHO, HERE.x + 5, HERE.z + 4);
    await put(HERE.x, HERE.z, 0);
    const cracked = await comes(0, 'crack');
    await step(1);
    const told = await read();
    await step(Math.round(HZ * 0.35) - 1);
    const s = (await places()).stick;
    await hand.press(1, s.x, s.y);
    await hand.move(1, s.x, s.y - s.width * 0.45);
    let away = 0;
    for (let i = 0; i < HZ * 2; i++) {
      await step(1);
      const now = await read();
      if (now.phase !== 'crack') break;
      away = Math.hypot(now.x - now.atX, now.z - now.atZ);
    }
    await hand.liftAll();
    await step(3);
    const after = await read();
    note(cracked && told.feet === 'crack' && told.act === 'held' && told.title === say(lang, 'campaign.mole.crack') && after.phase === 'up' && !after.held && away > M.escape, size,
      `13 the ground cracks under the player: in the next frame the ring lies at their feet (${told.feet || 'no'}) and "${told.title}: ${told.moleHow}" stands in the prompt's place; the stick pushed 0.35 s after that: ${away.toFixed(2)} m from the ring's middle as it closes (it takes whoever is within ${M.escape} m), and it is ${after.phase} with ${after.held ? 'the player' : 'nobody'}`);
  }

  // ---- 14: it has the player: the feet do not move, the view and the gun do; the view drawn down at it, the gun frees them ----
  {
    await put(HERE.x, HERE.z, 0);
    // (With the pistol, which everybody has, and a full magazine of it. The gun of the first room's table is
    // another one from run to run: the submachine gun does it sooner, the shotgun in two shells or in three.)
    const gun = await p.evaluate(() => { const W = window.__game.ctx.weapons; W.restore({ ...W.snapshot(), current: 'pistol' }); const s = W.current; s.mag = s.def.magSize; return `${s.id}, ${s.mag} rounds`; });
    const has = await comes(0, 'hold');
    await step(1);
    const told = await read();
    const at = await places();
    const s = at.stick; const l = at.look;
    await hand.press(1, s.x, s.y);
    await hand.move(1, s.x, s.y - s.width * 0.45);
    await step(Math.round(HZ * 0.35));
    const y0 = l.top + l.height * 0.12;
    await hand.press(2, l.left + l.width * 0.3, y0);
    let down = 0; let walked = 0; let last = told;
    for (let i = 0; i < HZ * 8; i++) {
      // Down until the crosshair is on it: from the middle of the view to its body a metre before the feet.
      if (last.pitch > -0.82 && down < l.height * 0.8) { down += 5; await hand.move(2, l.left + l.width * 0.3, y0 + down); }
      await step(1);
      last = await read();
      walked = Math.max(walked, Math.hypot(last.x - told.x, last.z - told.z));
      if (last.free) break;
    }
    await hand.liftAll();
    await step(3);
    const after = await read();
    note(has && told.held && told.feet === 'hold' && told.leg && told.act === 'held' && told.title === say(lang, 'campaign.mole.hold') && told.moleHow === say(lang, 'campaign.mole.holdHow')
      && walked < 0.02 && !!last.free && last.free.by === 'shot' && last.free.who === 'you' && last.free.after <= 2.5 && !after.held && after.feet === '', size,
    `14 the Mole has the player: "${told.title}: ${told.moleHow}", the ring at the feet and the leg on the bar in the next frame; the stick pushed: ${walked.toFixed(3)} m walked; the other thumb draws the view down ${down} px to ${last.pitch.toFixed(2)} rad and auto-fire (${gun}) does the rest: freed by ${last.free ? `${last.free.by} of ${last.free.who} after ${last.free.after.toFixed(2)} s` : 'nobody'}`);
  }
  await leave();
}

/**
 * Past the Gong-Beater (design 5.2; checks 15 and 16 of the head), in a run of its own. It is made by the tool twelve
 * metres before the player and stands with its back to them; the companions are kept behind the player.
 */
async function pastTheGongBeater({ p, g, hand, size, frames, places, takeRoom }) {
  const step = (n) => p.evaluate(([n, ms]) => { window.__pump.run(n, ms); }, [n, g.stepMs]);
  const begun = await p.evaluate(() => {
    const G = window.__game; const ctx = G.ctx; const S = ctx.config.campaign.specials;
    window.__gong = { share: ctx.config.campaign.director.standers.share, within: S.gong.within, counts: ['mole', 'snuffer'].map((id) => S[id].count), fired: 0, alarms: 0 };
    ctx.config.campaign.director.standers.share = 0; S.mole.count = 0; S.snuffer.count = 0;
    S.gong.within = -1e9;                              // it comes when the tool makes it, not by its plan
    if (!window.__gongHeard) {
      window.__gongHeard = true;
      ctx.events.on('weapon:fire', () => { window.__gong.fired += 1; });
      ctx.events.on('campaign:special:gong', (e) => { if (e.phase === 'alarm') window.__gong.alarms += 1; });
    }
    ctx.events.emit('ui:start', { game: 'campaign', chapter: 'c1' });
    G.debug.god = true; G.debug.noSpawn = true; G.debug.renderEvery = 1e9;
    return ctx.survivors.length;
  });
  await frames(30);
  const leave = async () => {
    await hand.liftAll().catch(() => {});
    await p.evaluate(() => {
      const G = window.__game; const ctx = G.ctx; const S = ctx.config.campaign.specials; const was = window.__gong;
      ctx.config.campaign.director.standers.share = was.share; S.gong.within = was.within; ['mole', 'snuffer'].forEach((id, i) => { S[id].count = was.counts[i]; });
      G.debug.noSpawn = false; ctx.events.emit('ui:quit');
    });
    await frames(10);
  };
  if (begun < 2) { note(true, size, '15 and 16 a run of one: no Gong-Beater walks'); await leave(); return; }
  await takeRoom();
  /** It stands at (0, -97), the player `from` metres before it with the crosshair at `y` metres of it; `rung`: it has rung already. */
  const stand = (y, { rung = false, from = 12, walker = false } = {}) => p.evaluate(({ y, rung, from, walker }) => {
    const G = window.__game; const ctx = G.ctx; const C = G.campaign; const part = C.part('specials'); const P = ctx.player; const level = C.chapter.level;
    if (C.snapshot().doors.steps.shutterA < level.doors.shutterA.steps) {
      C.setDoor('shutterA', level.doors.shutterA.steps);
      ctx.events.emit('campaign:door', { id: 'shutterA', kind: 'shutter', step: level.doors.shutterA.steps, open: true });
    }
    P.pos.set(0, 0, -97 + from); P.vel.set(0, 0, 0); P.yaw = 0;
    P.pitch = Math.atan2(y - ctx.config.player.eyeHeight, from) || 0;
    let z = part.alive('gong');
    if (walker) {
      if (z) ctx.zombies.remove(z);
      // (Everybody else is off the street: nobody of the squad is to shoot it before the crosshair has passed.)
      ctx.zombies.spawn('walker', 0, -97, { hpMul: 1000, speedMul: 0 }, { rise: false });
      return null;
    }
    if (!z) z = part.make('gong', 0, -97);
    if (!z) return null;
    ctx.zombies.tools.place(z, 0, -97, 0);
    const own = z.mind.own;
    own.doing = rung ? 'call' : 'back'; own.t = -1e9; own.x = 0; own.z = -140; own.rings = [];
    if (rung) ctx.zombies.tools.shy(z, false);
    P.pitch = Math.atan2((y === 'head' ? z.headY : y) - ctx.config.player.eyeHeight, from);
    return { head: z.headY };
  }, { y, rung, from, walker });
  const read = () => p.evaluate(() => {
    const G = window.__game; const g = G.campaign.snapshot().specials.gong; const el = document.getElementById('cg-bell');
    return { yaw: G.ctx.player.yaw, fire: G.ctx.input.state.fire, aimed: g.aimed, alive: g.alive, fired: window.__gong.fired, alarms: window.__gong.alarms, ring: !el || !el.classList.contains('is-on') ? null : el.classList.contains('is-head') ? 'head' : 'body', auto: G.ctx.settings.autoFire };
  });
  /** `n` passes of the crosshair over it with one thumb on the glass: in how many it rested on it, and what the ring said. */
  const passes = async (n) => {
    const at = await places();
    const x = at.look.x; const y = at.look.y;
    await hand.press(1, x, y);
    let on = 0; let out = 0; let ring = 0; const said = new Set();
    let hit = false; let dx = 0; let way = 1; let turns = 0;
    for (let i = 0; i < 4000 && turns < n; i++) {
      dx += way * 2;
      await hand.move(1, x + dx, y);
      await step(1);
      const now = await read();
      if (now.aimed) { hit = true; said.add(now.aimed); if (now.ring === now.aimed) ring += 1; else out += 1; }
      // Past it by five degrees: that was a pass, and the thumb turns round.
      if (Math.abs(now.yaw) > 0.09 && Math.sign(now.yaw) === -way) { turns += 1; if (hit) on += 1; hit = false; way = -way; }
    }
    await hand.lift(1);
    return { on, turns, ring, out, said: [...said].join(' and ') };
  };

  await stand(1.1);
  await step(10);
  const before = await read();
  // (The pull at the target draws the view up to its head: each height begins where it is put.)
  const low = await passes(10);
  await stand('head');
  await step(4);
  const high = await passes(10);
  const quiet = await read();
  // The thumb's own shot from four metres, with the crosshair on its head.
  await stand('head', { from: 4 });
  await step(4);
  const f = (await places()).buttons.fire;
  await hand.press(2, f.x, f.y);
  await step(4);
  await hand.lift(2);
  await step(20);
  const shot = await read();
  note(before.auto === true && low.on === 10 && high.on === 10 && low.out + high.out <= 4 && quiet.fired === before.fired && quiet.alive && shot.fired > quiet.fired && !shot.alive && shot.alarms === 0, size,
    `15 the view dragged across the Gong-Beater ${low.turns + high.turns} times with auto-fire on: the crosshair on it in ${low.on} of ${low.turns} passes at its brass (${low.said}) and ${high.on} of ${high.turns} at its head (${high.said}), the ring at the crosshair up in ${low.ring + high.ring} of those frames and not in ${low.out + high.out}; ${quiet.fired - before.fired} shots; the fire button pressed on its head: ${shot.fired - quiet.fired} shots, it is ${shot.alive ? 'alive' : 'dead'}, ${shot.alarms} alarms`);

  await stand(1.1, { rung: true });
  await step(4);
  const rang = await read();
  const loud = await passes(4);
  const after = await read();
  await stand(1.1, { walker: true });
  await step(4);
  const none = await read();
  const others = await passes(4);
  const last = await read();
  note(loud.on === 4 && after.fired === rang.fired && last.fired > none.fired, size, `16 the same after it has rung: the crosshair on it in ${loud.on} of ${loud.turns} passes, ${after.fired - rang.fired} shots of auto-fire; over a walker in its place, ${others.turns} passes: ${last.fired - none.fired} shots`);
  await leave();
}

/**
 * The fuse box of a zone with lamps out (design 5.2 and 6.3; checks 17 and 18 of the head), in a run of its own.
 * The Lamp-Snuffer is not made: its plan is given with two lamps out and nothing left for it to do.
 */
async function atTheFuseBox({ p, g, hand, lang, size, frames, places, takeRoom }) {
  const step = (n) => p.evaluate(([n, ms]) => { window.__pump.run(n, ms); }, [n, g.stepMs]);
  const begun = await p.evaluate(() => {
    const G = window.__game; const ctx = G.ctx; const S = ctx.config.campaign.specials;
    window.__fuse = { share: ctx.config.campaign.director.standers.share, counts: ['mole', 'gong'].map((id) => S[id].count) };
    ctx.config.campaign.director.standers.share = 0; S.mole.count = 0; S.gong.count = 0;
    ctx.events.emit('ui:start', { game: 'campaign', chapter: 'c1' });
    G.debug.god = true; G.debug.noSpawn = true; G.debug.renderEvery = 1e9;
    return ctx.survivors.length;
  });
  await frames(30);
  const leave = async () => {
    await hand.liftAll().catch(() => {});
    await p.evaluate(() => {
      const G = window.__game; const ctx = G.ctx; const S = ctx.config.campaign.specials;
      ctx.config.campaign.director.standers.share = window.__fuse.share; ['mole', 'gong'].forEach((id, i) => { S[id].count = window.__fuse.counts[i]; });
      G.debug.noSpawn = false; ctx.events.emit('ui:quit');
    });
    await frames(10);
  };
  if (begun < 2) { note(true, size, '17 and 18 a run of one: no lamp goes out'); await leave(); return; }
  await takeRoom();
  // Two lamps of the first road are out, and the player stands at its box and looks at it.
  const toTheBox = (out) => p.evaluate((out) => {
    const G = window.__game; const C = G.campaign; const P = G.ctx.player; const level = C.chapter.level;
    if (C.snapshot().doors.steps.shutterA < level.doors.shutterA.steps) {
      C.setDoor('shutterA', level.doors.shutterA.steps);
      G.ctx.events.emit('campaign:door', { id: 'shutterA', kind: 'shutter', step: level.doors.shutterA.steps, open: true });
    }
    const f = level.fuses.find((x) => x.zone === 'road');
    const lamps = level.lamps.map((l, i) => (l.zone === 'road' ? i : -1)).filter((i) => i >= 0);
    G.ctx.zombieBrains.snuffer.enter({ zone: 'road', lamps, out: lamps.slice(0, out), done: true });
    P.pos.set(f.stand.x, 0, f.stand.z); P.vel.set(0, 0, 0); P.yaw = Math.atan2(P.pos.x - f.x, P.pos.z - f.z); P.pitch = 0;
  }, out);
  const read = () => p.evaluate(() => {
    const s = window.__game.campaign.snapshot(); const st = window.__game.ctx.input.state; const text = (id) => { const el = document.getElementById(id); return el ? el.textContent.replace(/\s+/g, ' ').trim() : null; };
    return { use: st.use, fire: st.fire, yaw: window.__game.ctx.player.yaw, ring: s.use && s.use.id ? { kind: s.use.kind, by: s.use.by, progress: s.use.progress } : null, out: s.specials.snuffer.out.length, box: !!s.specials.snuffer.box, verb: text('cg-verb'), act: (document.getElementById('cg-act') || { dataset: {} }).dataset.show || '' };
  });
  for (const [n, by] of [[17, 'use'], [18, 'still']]) {
    await toTheBox(2);
    await step(8);
    const before = await read();
    const at = await places();
    const u = at.buttons.use; const f = at.buttons.fire;
    if (!u || !f) { note(false, size, `${n} at the fuse box with ${before.out} lamps out: USE is ${u ? 'shown' : 'not shown'}, fire ${f ? 'shown' : 'not shown'}`); continue; }
    if (by === 'use') await hand.press(1, u.x, u.y);
    else await hand.press(1, at.look.x - at.look.width * 0.2, at.look.y);
    await hand.press(2, f.x, f.y);
    let most = 0; let wrong = 0; let whole = -1; let turned = 0;
    const N = Math.round(HZ * (R.fuseTime + R.still.delay)) + 20;
    for (let i = 0; i < N && whole < 0; i++) {
      const k = i % 40; const d = (k < 20 ? k : 40 - k) * 3;
      if (by === 'use') await hand.move(2, f.x - d, f.y); else await hand.move(1, at.look.x - at.look.width * 0.2 + d, at.look.y);
      await step(1);
      const now = await read();
      turned = Math.max(turned, Math.abs(now.yaw - before.yaw));
      if (now.ring && now.ring.kind === 'fuse') { most = Math.max(most, now.ring.progress); if (now.ring.progress > 0.02 && now.ring.by !== by) wrong += 1; } else whole = (i + 1) / HZ;
    }
    await hand.liftAll();
    await step(150);
    const after = await read();
    const named = before.verb === say(lang, 'campaign.use.fuse') && before.act === 'use' && !!before.ring && before.ring.kind === 'fuse';
    note(named && before.out === 2 && most > 0.95 && wrong === 0 && whole > 0 && turned > 0.02 && after.out === 0 && !after.box && !after.ring, size,
      `${n} at the fuse box with ${before.out} lamps out, ${by === 'use' ? 'USE held, the other thumb on fire and dragging the view' : 'standing still, one thumb dragging the view and one on fire'}: the prompt reads "${before.verb}", the ring by ${by === 'use' ? 'USE' : 'standing'} is full after ${whole.toFixed(2)} s with the view turned ${turned.toFixed(2)} rad on the way; ${after.out} lamps out 2.5 s later and the box offers ${after.ring ? after.ring.kind : 'nothing'}`);
  }
  await leave();
}

/**
 * The title's switch under a finger (checks 19 and 20). A tap becomes a click only after the finger is gone, in the
 * browser's own time: the page is asked until it has come, and at the most for two seconds.
 */
async function onTheTitle({ p, hand, lang, frames }) {
  const look = () => p.evaluate(() => {
    const box = (el) => { const b = el.getBoundingClientRect(); return { x: b.left, y: b.top, w: b.width, h: b.height }; };
    return {
      halves: [...document.querySelectorAll('#title-pick .pick-half')].map((el) => ({ id: el.dataset.chapter, on: el.getAttribute('aria-checked') === 'true', word: el.textContent.trim(), ...box(el) })),
      others: [...document.querySelectorAll('#menu-actions button:not(.pick-half)')].filter((el) => el.offsetWidth > 0).map((el) => ({ id: el.id, ...box(el) })),
      mode: window.__game.ctx.state.mode, w: window.innerWidth, h: window.innerHeight,
    };
  });
  const over = (a, b) => Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 0.5 && Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 0.5;
  const until = async (is) => { for (let i = 0; i < 40; i++) { if (is(await look())) return true; await p.waitForTimeout(50); } return false; };
  for (const [width, height] of TITLE) {
    const size = `${width}x${height} ${lang}`;
    await p.setViewportSize({ width, height });
    await frames(20);
    const at = await look();
    const crossed = at.halves.flatMap((half, i) => [...at.others, ...at.halves.slice(i + 1)].filter((el) => over(half, el)).map((el) => `${half.id} x ${el.id}`));
    note(at.mode === 'menu' && at.halves.length === 2 && at.halves.every((half) => half.w >= LEAST && half.h >= LEAST && half.x >= 0 && half.y >= 0 && half.x + half.w <= at.w && half.y + half.h <= at.h) && crossed.length === 0, size,
      `19 the title's switch: ${at.halves.map((half) => `"${half.word}" ${half.w.toFixed(0)} by ${half.h.toFixed(0)} px`).join(', ')}${crossed.length ? `; over each other: ${crossed.join(', ')}` : ''}`);
    const took = [];
    for (const edge of [6, -6]) for (const id of ['c2', 'c1']) {
      const half = (await look()).halves.find((one) => one.id === id);
      await hand.tap(1, edge > 0 ? half.x + edge : half.x + half.w + edge, half.y + half.h / 2, () => frames(2));
      took.push(await until((now) => now.halves.every((one) => one.on === (one.id === id)) && now.mode === 'menu'));
    }
    note(took.length === 4 && took.every(Boolean), size, `19 a finger 6 px inside either end of each half chooses that half and starts nothing (${took.filter(Boolean).length} of ${took.length})`);
  }
  const size = `${TITLE.at(-1).join('x')} ${lang}`;
  const half = (await look()).halves.find((one) => one.id === 'c2');
  await hand.tap(1, half.x + half.w / 2, half.y + half.h / 2, () => frames(2));
  await until((now) => now.halves.some((one) => one.id === 'c2' && one.on));
  const road = (await look()).others.find((el) => el.id === 'btn-campaign');
  await hand.tap(1, road.x + road.w / 2, road.y + road.h / 2, () => frames(2));
  await until((now) => now.mode === 'playing');
  await frames(3);
  const began = await p.evaluate(() => ({ mode: window.__game.ctx.state.mode, game: window.__game.ctx.game, chapter: window.__game.campaign.snapshot().chapter }));
  note(began.mode === 'playing' && began.game === 'campaign' && began.chapter === 'c2', size, `20 the second half chosen, a finger on the button above it starts ${began.chapter || 'nothing'} (mode ${began.mode})`);
  // Whoever has chosen a half and saw nothing start presses it again: that starts it. The button above looks the part, too.
  for (const id of ['c1', 'c2']) {
    await p.evaluate(() => { window.__game.ctx.events.emit('ui:quit'); window.localStorage.removeItem('zombie-night:campaign'); });
    await frames(20);
    const place = async () => { const one = (await look()).halves.find((h) => h.id === id); return [one.x + one.w / 2, one.y + one.h / 2, one.on]; };
    const taps = [];
    for (let i = 0; i < 3 && (await look()).mode === 'menu'; i++) {
      const [x, y, on] = await place();
      taps.push(on ? 'on' : 'off');
      await hand.tap(1, x, y, () => frames(2));
      await until((now) => (on ? now.mode === 'playing' : now.halves.some((one) => one.id === id && one.on)));
    }
    await frames(3);
    const got = await p.evaluate(() => ({ mode: window.__game.ctx.state.mode, game: window.__game.ctx.game, chapter: window.__game.campaign.snapshot().chapter }));
    note(got.mode === 'playing' && got.game === 'campaign' && got.chapter === id && taps.at(-1) === 'on' && taps.length <= 2, size, `20 a finger on the half that is chosen already starts ${got.chapter || 'nothing'} (mode ${got.mode}, after ${taps.length} tap${taps.length === 1 ? '' : 's'})`);
  }
  await p.evaluate(() => { window.__game.ctx.events.emit('ui:quit'); window.localStorage.removeItem('zombie-night:campaign'); });
  await frames(10);
  const marks = await p.evaluate(() => ['#btn-start', '#btn-campaign'].map((id) => { const el = document.querySelector(`${id} .icon`); const b = el && el.getBoundingClientRect(); return { path: el ? el.innerHTML : '', w: b ? b.width : 0 }; }));
  note(marks[0].path !== '' && marks[0].path === marks[1].path && marks[1].w >= 8, size, `20 the second game's button carries the first one's triangle, ${marks[1].w.toFixed(0)} px wide (the first one's ${marks[0].w.toFixed(0)})`);
}

async function onePage(lang, sizes, checked, squad) {
  const g = await openCampaignPage({ root, page: 'touch', preset: 'low', ratio: 1, lang });
  const p = g.page;
  const hand = fingers(g.cdp, p);
  await hand.watch();
  const frames = (n) => p.evaluate(([n, ms]) => { window.__pump.run(n, ms); }, [n, g.stepMs]);
  const seconds = (s) => frames(Math.round(s * HZ));
  const state = () => p.evaluate(STATE);
  const places = () => p.evaluate(PLACES);
  /** The first room's things are taken by walking onto them; what lay there, and what still does. */
  const takeRoom = async () => {
    const laid = await p.evaluate(() => window.__game.campaign.snapshot().items.gear.left.map((t) => ({ id: t.id, x: t.x, z: t.z })));
    for (const thing of laid) {
      await p.evaluate((t) => { const P = window.__game.ctx.player; P.pos.set(t.x, 0, t.z + 0.4); P.vel.set(0, 0, 0); }, thing);
      for (let i = 0; i < 20; i++) {
        await frames(3);
        if (!(await p.evaluate((id) => window.__game.campaign.snapshot().items.gear.left.some((t) => t.id === id), thing.id))) break;
      }
    }
    return { laid, left: await p.evaluate(() => window.__game.campaign.snapshot().items.gear.left.map((t) => t.id)) };
  };
  try {
    await onTheTitle({ p, hand, lang, frames });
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
      const { laid, left } = await takeRoom();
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
      // ---- 0b: the companions' plates and trouble arcs among the controls --------------------------
      if (await p.evaluate(MATES_DOWN)) {
        await frames(3);
        const m = await p.evaluate(MATES_READ, { reach: TROUBLE_REACH, fromX: AREA.fromX, fromY: AREA.fromY });
        await p.evaluate(() => { window.__game.debug.hudStage = null; });
        await frames(2);
        note(m.plates.length === 3 && m.states === 'down,down,down' && m.arcs.length === 3 && m.controls >= names.length && m.faults.length === 0, size,
          `0b three companions on the ground: ${m.plates.length} plates (${m.states}) and ${m.arcs.length} arcs (ink within ${m.radius.toFixed(1)} px of the middle) among ${m.controls} controls${m.faults.length ? `: ${m.faults.join('; ')}` : ', none under a control or in a thumb\'s area'}`);
      } else note(true, size, '0b a run of one: no plates and no arcs to measure');
      if (shots) {
        await p.evaluate(() => { window.__game.debug.renderEvery = 1; });
        await frames(3);
        await screenshot(p, path.join(shots, `buttons-${lang}-${width}x${height}.png`));
        await p.evaluate(() => { window.__game.debug.renderEvery = 1e9; });
      }
      const among = squad.some(([w, h]) => w === width && h === height);
      if (!both || !checked.some(([w, h]) => w === width && h === height)) {
        await p.evaluate(() => { window.__game.ctx.events.emit('ui:quit'); });
        await frames(10);
        if (among) {
          await amongFour({ p, g, hand, lang, size, frames, places, takeRoom });
          await underTheMole({ p, g, hand, lang, size, frames, places, takeRoom });
          await pastTheGongBeater({ p, g, hand, size, frames, places, takeRoom });
          await atTheFuseBox({ p, g, hand, lang, size, frames, places, takeRoom });
        }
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
      if (among) {
        await amongFour({ p, g, hand, lang, size, frames, places, takeRoom });
        await underTheMole({ p, g, hand, lang, size, frames, places, takeRoom });
        await pastTheGongBeater({ p, g, hand, size, frames, places, takeRoom });
        await atTheFuseBox({ p, g, hand, lang, size, frames, places, takeRoom });
      }
    }
    const said = g.errors();
    note(said.length === 0, `all sizes ${lang}`, `the page logged ${said.length} errors${said.length ? `: ${said[0].split('\n')[0].slice(0, 200)}` : ''}`);
  } finally { await g.close().catch(() => {}); }
}

const started = Date.now();
await onePage('zh', MEASURED, CHECKED, CHECKED);
await onePage('en', MEASURED, [], CHECKED);
const failed = results.filter((ok) => !ok).length;
console.log(`${results.length - failed} of ${results.length} checks passed in ${((Date.now() - started) / 1000).toFixed(1)} s`);
process.exit(failed ? 1 : 0);
