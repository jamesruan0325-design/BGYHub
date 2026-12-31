#!/usr/bin/env node
// Two chapters of the journey in one page, played by turns: whether a chapter that was left gives
// everything back. The page goes to and fro between them, each round one start of the one and one of
// the other, some frames drawn in each; after every start the page's own books are read (the vertex
// buffers and textures of the graphics card as the page made and deleted them, what the renderer
// counts, the objects of the scene, who listens on the bus) and the script's memory after a
// collection that is asked for.
//
//   node tools/chapters.mjs [--pages desktop,touch] [--rounds 10] [--from c1] [--to c2] [--title]
//        [--preset low] [--root <built page>] [--json FILE]
//
//   --title    every start goes by way of the title, as a player's does; without it straight from one to the other
//   --root     a page built with `node tools/build.mjs --out <dir>`; this tree's own build if absent
//
// Exit code 0 when, on every page, each chapter has at the last round what it had at the second (the
// first start of a chapter also makes what is made once for the whole page: a shader, the figures) and
// the memory has grown by less than half a megabyte a round (HEAP below).
import fs from 'node:fs';
import { openGame, realErrors } from './lib/browser.mjs';

/** Megabytes of the script's memory a round may add, by the slope of a straight line through the rounds. */
export const HEAP = 0.5;

/** The slope of a straight line laid through values that stand one step apart (least squares). */
export function slope(values) {
  const n = values.length;
  if (n < 2) return 0;
  const mid = (n - 1) / 2;
  const mean = values.reduce((a, b) => a + b, 0) / n;
  let over = 0;
  let under = 0;
  for (let i = 0; i < n; i++) { over += (i - mid) * (values[i] - mean); under += (i - mid) ** 2; }
  return over / under;
}

/** What a list of readings of one chapter, one a round, says: which count is not what it was, and how the memory goes. */
export function judge(readings) {
  const settled = readings.slice(1);
  const first = settled[0] || {};
  const last = settled[settled.length - 1] || {};
  const off = Object.keys(first).filter((k) => k !== 'heap' && first[k] !== last[k]).map((k) => `${k} ${first[k]} -> ${last[k]}`);
  const grows = slope(settled.map((r) => r.heap));
  return { off, grows, ok: settled.length > 1 && off.length === 0 && grows < HEAP };
}

const invoked = process.argv[1] && import.meta.url === new URL(`file://${fs.realpathSync(process.argv[1])}`).href;
if (invoked) {
  const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? fallback : process.argv[i + 1]; };
  const rounds = Math.max(3, Number(arg('rounds', 10)));
  const turn = [arg('from', 'c1'), arg('to', 'c2')];
  const viaTitle = process.argv.includes('--title');
  const preset = arg('preset', 'low');
  const result = {};
  let failed = 0;
  for (const kind of arg('pages', 'desktop,touch').split(',')) {
    const session = await openGame({ root: arg('root', undefined), mobile: kind === 'touch', scale: 1, init: [[() => {
      // The page's own books of what it asks the graphics card for.
      const books = window.__books = { buffers: 0, textures: 0, arrays: 0, framebuffers: 0, renderbuffers: 0, programs: 0 };
      const G = window.WebGL2RenderingContext.prototype;
      for (const [name, key] of [['Buffer', 'buffers'], ['Texture', 'textures'], ['VertexArray', 'arrays'], ['Framebuffer', 'framebuffers'], ['Renderbuffer', 'renderbuffers'], ['Program', 'programs']]) {
        const make = G[`create${name}`]; const take = G[`delete${name}`]; const live = new WeakSet();
        G[`create${name}`] = function create(...a) { const o = make.apply(this, a); if (o) { live.add(o); books[key] += 1; } return o; };
        G[`delete${name}`] = function remove(o) { if (o && live.has(o)) { live.delete(o); books[key] -= 1; } return take.call(this, o); };
      }
    }]] });
    const { page } = session;
    try {
      await page.waitForFunction(() => !!(window.__game && window.__game.campaign), null, { timeout: 60000 });
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('HeapProfiler.enable');
      await page.evaluate((quality) => {
        const G = window.__game; const { events } = G.ctx;
        events.emit('ui:setting', { key: 'quality', value: quality });
        G.debug.god = true;
        window.__listens = 0;
        const on = events.on.bind(events);
        events.on = (name, fn) => { window.__listens += 1; const off = on(name, fn); let gone = false; return () => { if (!gone) { gone = true; window.__listens -= 1; } return off(); }; };
      }, preset);
      const frames = (n) => page.evaluate((count) => new Promise((done) => { let i = 0; const next = () => { i += 1; if (i < count) requestAnimationFrame(next); else done(); }; requestAnimationFrame(next); }), n);
      const read = async () => {
        for (let i = 0; i < 3; i++) await cdp.send('HeapProfiler.collectGarbage');
        const { usedSize } = await cdp.send('Runtime.getHeapUsage');
        const counts = await page.evaluate(() => {
          const G = window.__game; const { renderer, scene } = G.ctx; let objects = 0;
          scene.traverse(() => { objects += 1; });
          return { ...window.__books, geometries: renderer.info.memory.geometries, counted: renderer.info.memory.textures, objects, listeners: window.__listens, worlds: G.campaign.group.children.filter((o) => o.name !== 'squad:look').length };
        });
        return { ...counts, heap: +(usedSize / 1e6).toFixed(3) };
      };
      const readings = Object.fromEntries(turn.map((id) => [id, []]));
      for (let round = 1; round <= rounds; round++) {
        for (const id of turn) {
          if (viaTitle) { await page.evaluate(() => window.__game.ctx.events.emit('ui:quit', {})); await frames(3); }
          await page.evaluate((chapter) => window.__game.ctx.events.emit('ui:start', { game: 'campaign', chapter }), id);
          await frames(24);
          const on = await page.evaluate(() => [window.__game.ctx.game, window.__game.campaign.snapshot().chapter, window.__game.campaign.snapshot().state]);
          if (on.join() !== `campaign,${id},playing`) throw new Error(`${kind}, round ${round}: ${id} was started and ${on.join(', ')} is on`);
          readings[id].push(await read());
        }
      }
      const errors = realErrors(session.errors);
      result[kind] = { rounds, viaTitle, readings, errors };
      for (const id of turn) {
        const all = readings[id];
        const j = judge(all);
        if (!j.ok) failed += 1;
        const { heap, ...counts } = all[all.length - 1];
        console.log(`${kind} ${id}${viaTitle ? ', by way of the title' : ''}: ${j.ok ? 'ok' : 'NOT AS IT WAS'}; ${rounds} rounds: ${Object.entries(counts).map(([k, v]) => `${k} ${v}`).join(', ')}${j.off.length ? `; ${j.off.join('; ')}` : ' (each as at the second round)'}; `
          + `memory ${all[0].heap.toFixed(2)} MB at the first round, ${all[1].heap.toFixed(2)} at the second, ${heap.toFixed(2)} at the last: ${j.grows >= 0 ? '+' : ''}${j.grows.toFixed(3)} MB a round (under ${HEAP})`);
      }
      if (errors.length) { failed += 1; console.log(`${kind}: ${errors.length} errors of the page: ${errors.slice(0, 3).join(' | ')}`); }
    } finally { await session.close(); }
  }
  const json = arg('json', '');
  if (json) fs.writeFileSync(json, JSON.stringify(result, null, 1));
  process.exit(failed ? 1 : 0);
}
