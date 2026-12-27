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
// and at those and at 800x450 and 340x720, in both languages:
//   0  both buttons lie inside the buttons' side of the screen (the right 28 % of the width, from
//      35 % of the height down), each at least 44 px across, crossing no other button
//   0b in a run with companions, with all three on the ground on three sides of the player (the
//      run's own snapshot with the companions put down, shown through debug.hudStage): every plate
//      is up and lies under no control of the layer and in neither of the thumbs' areas, and every
//      trouble arc is up and the circle its ink turns in reaches no control and neither area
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
        if (among) await amongFour({ p, g, hand, lang, size, frames, places, takeRoom });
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
      if (among) await amongFour({ p, g, hand, lang, size, frames, places, takeRoom });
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
