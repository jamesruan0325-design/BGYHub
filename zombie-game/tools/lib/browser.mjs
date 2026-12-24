// Headless-Chromium helpers shared by the smoke test and the screenshot tool.
// Playwright is resolved with require() so a globally installed copy (NODE_PATH) is found.
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { startServer } from '../serve.mjs';

const require = createRequire(import.meta.url);
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

/** Launch Chromium with software WebGL enabled (works without a GPU). */
export async function launchBrowser() {
  const { chromium } = require('playwright');
  return chromium.launch({
    args: [
      '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
      '--ignore-gpu-blocklist', '--enable-webgl', '--autoplay-policy=no-user-gesture-required',
    ],
  });
}

/**
 * Pointer lock stand-ins, installed before any page script runs.
 *
 * Headless Chromium that really holds the pointer lock floods the page with coalesced
 * mouse-move events: frames drop to a trickle and the renderer process grows until the
 * OOM killer takes it. So the tools never take the real lock unless a test asks for it.
 *   'emulate' (default) the lock is granted and tracked in script; Esc releases it and is
 *             not delivered to the page; mouse moves still carry movementX/Y.
 *   'deny'    every request is refused, as inside a sandboxed frame: the game then uses
 *             its free-cursor look fallback.
 *   'real'    no stand-in (only for a check that lasts a few seconds).
 */
const POINTER_LOCK_SCRIPTS = {
  emulate: () => {
    let el = null;
    const changed = () => document.dispatchEvent(new Event('pointerlockchange'));
    Object.defineProperty(Document.prototype, 'pointerLockElement', { configurable: true, get() { return el; } });
    Element.prototype.requestPointerLock = function requestPointerLock() {
      el = this;
      queueMicrotask(changed);
      return Promise.resolve();
    };
    Document.prototype.exitPointerLock = function exitPointerLock() {
      if (!el) return;
      el = null;
      queueMicrotask(changed);
    };
    window.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || !el) return;
      e.stopImmediatePropagation();
      document.exitPointerLock();
    }, true);
  },
  deny: () => {
    Element.prototype.requestPointerLock = function requestPointerLock() {
      queueMicrotask(() => document.dispatchEvent(new Event('pointerlockerror')));
      return Promise.reject(new DOMException('Pointer lock is not available here.', 'SecurityError'));
    };
  },
};

/**
 * Error lines that are no defect of the page: software-GL noise, and the optional web fonts
 * (the sheet linked in index.html and the files it names) failing to arrive, which the page
 * is built to do without.
 */
const NOT_DEFECTS = [/GPU stall due to ReadPixels/i, /Automatic fallback to software WebGL/i, /fonts\.g(oogleapis|static)\.com/i];

/** The lines of a session's `errors` that count against the page. */
export const realErrors = (lines) => lines.filter((line) => !NOT_DEFECTS.some((re) => re.test(line)));

// How long the tools wait for what a page fetches besides its scripts, which for the game is the
// web fonts alone. A font host that never answers would otherwise keep `load` from firing and
// every screenshot from being taken.
const FONT_WAIT_MS = 5000;
/** openPage's `lang` → the browser's language: one entry per language of the game (LANGUAGES in src/i18n.js). */
export const BROWSER_LOCALES = { zh: 'zh-CN', en: 'en-US' };

/**
 * Open a URL and collect console output. If anything fails on the way, the browser is closed
 * again before the error is passed on.
 * pointerLock: 'emulate' | 'deny' | 'real', see POINTER_LOCK_SCRIPTS.
 * mobile: a touch phone in landscape; its viewport is always 844x390, width and height are
 * for the desktop page (page.setViewportSize() resizes either afterwards).
 * init: [[function, argument], ...] run in the page before any of its scripts (a harness's clock).
 * lang: one of BROWSER_LOCALES, 'zh' unless given: the browser's own language, which the page
 * takes its interface language from (src/i18n.js) unless the address or the page says otherwise.
 * `errors` holds every console error, page error and failed request; realErrors() leaves out
 * the ones that are not the page's fault.
 * @returns {{browser, context, page, logs:string[], errors:string[], close:Function}}
 */
export async function openPage(url, { width = 1280, height = 720, mobile = false, scale = 1, pointerLock = 'emulate', lang = 'zh', init = [] } = {}) {
  if (pointerLock !== 'real' && !Object.hasOwn(POINTER_LOCK_SCRIPTS, pointerLock)) {
    throw new Error(`unknown pointerLock mode: ${pointerLock}`);
  }
  if (!Object.hasOwn(BROWSER_LOCALES, lang)) throw new Error(`unknown lang: ${lang}`);
  const locale = BROWSER_LOCALES[lang];
  const browser = await launchBrowser();
  try {
    const context = await browser.newContext(mobile
      ? { viewport: { width: 844, height: 390 }, deviceScaleFactor: scale, hasTouch: true, isMobile: true, locale,
          userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1' }
      : { viewport: { width, height }, deviceScaleFactor: scale, locale });
    if (pointerLock !== 'real') await context.addInitScript(POINTER_LOCK_SCRIPTS[pointerLock]);
    for (const [script, arg] of init) await context.addInitScript(script, arg);
    const page = await context.newPage();
    const logs = [];
    const errors = [];
    page.on('console', (m) => {
      const isError = m.type() === 'error';
      // Chromium's own "Failed to load resource" does not say which resource: the location does.
      const from = isError && m.location().url ? ` (${m.location().url})` : '';
      const line = `[${m.type()}] ${m.text()}${from}`;
      logs.push(line);
      if (isError) errors.push(line);
    });
    page.on('pageerror', (e) => errors.push(`[pageerror] ${e.stack || e.message}`));
    page.on('requestfailed', (r) => errors.push(`[requestfailed] ${r.url()} ${r.failure()?.errorText || ''}`));
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    await page.waitForLoadState('load', { timeout: FONT_WAIT_MS }).catch((err) => {
      if (err.name !== 'TimeoutError') throw err;
    });
    return { browser, context, page, logs, errors, close: () => browser.close() };
  } catch (err) {
    await browser.close().catch(() => {});
    throw err;
  }
}

// page.evaluate() has no time limit of its own: put to a page whose main thread is stuck in a
// loop, it never comes back. So the two helpers below keep time on this side as well.
const ANSWER_WAIT_MS = 5000;   // allowed on top of a wait that the page ends by itself
const PICTURE_WAIT_MS = 30000; // page.screenshot()'s time limit; stated here because the page is told when it ends
const PULSE_MS = 5000;         // how often a watched page is asked whether it still answers

/**
 * Save a picture of the page. Playwright holds a screenshot back until every font the page has
 * asked for is in, so font files still on their way get FONT_WAIT_MS; after that the page's
 * pending fetches are cut off and the picture shows the fonts there are. A page that does not
 * answer at all is not waited for beyond that: page.screenshot() then fails by its own time limit.
 * A page that was only busy gets round to the question late. The cut still helps then while the
 * picture is being waited for (it is held back for the same fonts). Once that wait must be over
 * too, the page leaves alone whatever it is fetching by then; it is told the moment as a time of
 * day, browser and tool reading the same clock.
 */
export async function screenshot(page, file) {
  const wait = FONT_WAIT_MS + ANSWER_WAIT_MS;
  const fontsSettled = page.evaluate(({ ms, until }) => new Promise((done) => {
    const cutOff = setTimeout(() => {
      if (Date.now() < until) window.stop();
      done();
    }, ms);
    document.fonts.ready.then(() => { clearTimeout(cutOff); done(); });
  }), { ms: FONT_WAIT_MS, until: Date.now() + wait + PICTURE_WAIT_MS }).catch(() => {});
  let giveUp = null;
  await Promise.race([fontsSettled, new Promise((done) => { giveUp = setTimeout(done, wait); })]);
  clearTimeout(giveUp);
  await page.screenshot({ path: file, timeout: PICTURE_WAIT_MS });
}

/**
 * Keep asking a page a trivial question. `hung` rejects once an answer is `hangMs` overdue; a
 * page that is merely slow, or busy with something it awaits, still answers in between. Race the
 * work on the page against `hung` and call stop() when the work is over.
 * @returns {{hung: Promise<never>, stop: Function}}
 */
export function watchPage(page, hangMs = 60000) {
  let pulse = null;
  let alarm = null;
  let stopped = false;
  const hung = new Promise((_, reject) => {
    const ask = () => {
      alarm = setTimeout(() => reject(new Error(`the page has not answered for ${hangMs / 1000} s`)), hangMs);
      page.evaluate(() => 0).catch(() => {}).then(() => {
        clearTimeout(alarm);
        if (!stopped) pulse = setTimeout(ask, PULSE_MS);
      });
    };
    ask();
  });
  return { hung, stop() { stopped = true; clearTimeout(pulse); clearTimeout(alarm); } };
}

/**
 * Start a static server on `root`, open its index.html and return the session; `cleanup` runs
 * after the server has stopped. close() ends the browser and the server even when one of the
 * steps fails, and so does a failure to open the page.
 */
async function openServed(root, query, opts, cleanup = () => {}) {
  const srv = await startServer({ root });
  const shutdown = async () => { await srv.close(); cleanup(); };
  let session;
  try {
    session = await openPage(srv.url + 'index.html' + query, opts);
  } catch (err) {
    await shutdown();
    throw err;
  }
  const close = async () => {
    try { await session.close(); } finally { await shutdown(); }
  };
  return { ...session, server: srv, close };
}

/**
 * Serve the game folder and open index.html. Remember to call close().
 * ZG_ROOT (or opts.root) points at a private build made with `node tools/build.mjs --out <dir>`.
 */
export function openGame(opts = {}) {
  return openServed(opts.root || process.env.ZG_ROOT || ROOT, opts.query || '', opts);
}

/**
 * Bundle a standalone harness module (it may import from ../src and 'three') into a temp
 * folder with a bare HTML page, serve it and open it. The harness owns document.body.
 */
export async function openHarness(entry, opts = {}) {
  const { build } = require('esbuild');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zg-harness-'));
  const removeDir = () => fs.rmSync(dir, { recursive: true, force: true });
  try {
    await build({
      entryPoints: [path.resolve(entry)], outfile: path.join(dir, 'harness.js'), bundle: true,
      format: 'iife', target: ['es2020'], sourcemap: 'inline', logLevel: 'warning',
      nodePaths: [path.join(ROOT, 'node_modules')],
    });
    fs.writeFileSync(path.join(dir, 'index.html'),
      '<!DOCTYPE html><html><head><meta charset="utf-8"><style>html,body{margin:0;height:100%;background:#000;overflow:hidden}canvas{display:block}</style></head><body><script src="harness.js"></script></body></html>');
  } catch (err) {
    removeDir();
    throw err;
  }
  return openServed(dir, '', opts, removeDir);
}
