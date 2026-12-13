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
 * Open a URL and collect console output.
 * pointerLock: 'emulate' | 'deny' | 'real', see POINTER_LOCK_SCRIPTS.
 * @returns {{browser, context, page, logs:string[], errors:string[], close:Function}}
 */
export async function openPage(url, { width = 1280, height = 720, mobile = false, scale = 1, pointerLock = 'emulate' } = {}) {
  const browser = await launchBrowser();
  const context = await browser.newContext(mobile
    ? { viewport: { width: 844, height: 390 }, deviceScaleFactor: scale, hasTouch: true, isMobile: true,
        userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1' }
    : { viewport: { width, height }, deviceScaleFactor: scale });
  if (pointerLock !== 'real') {
    const script = POINTER_LOCK_SCRIPTS[pointerLock];
    if (!script) throw new Error(`unknown pointerLock mode: ${pointerLock}`);
    await context.addInitScript(script);
  }
  const page = await context.newPage();
  const logs = [];
  const errors = [];
  page.on('console', (m) => {
    const line = `[${m.type()}] ${m.text()}`;
    logs.push(line);
    if (m.type() === 'error') errors.push(line);
  });
  page.on('pageerror', (e) => errors.push(`[pageerror] ${e.stack || e.message}`));
  page.on('requestfailed', (r) => errors.push(`[requestfailed] ${r.url()} ${r.failure()?.errorText || ''}`));
  await page.goto(url, { waitUntil: 'load' });
  return { browser, context, page, logs, errors, close: () => browser.close() };
}

/**
 * Serve the game folder and open index.html. Remember to call close().
 * ZG_ROOT (or opts.root) points at a private build made with `node tools/build.mjs --out <dir>`.
 */
export async function openGame(opts = {}) {
  const srv = await startServer({ root: opts.root || process.env.ZG_ROOT || ROOT });
  const session = await openPage(srv.url + 'index.html' + (opts.query || ''), opts);
  const close = async () => { await session.close(); await srv.close(); };
  return { ...session, server: srv, close };
}

/**
 * Bundle a standalone harness module (it may import from ../src and 'three') into a temp
 * folder with a bare HTML page, serve it and open it. The harness owns document.body.
 */
export async function openHarness(entry, opts = {}) {
  const { build } = require('esbuild');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zg-harness-'));
  await build({
    entryPoints: [path.resolve(entry)], outfile: path.join(dir, 'harness.js'), bundle: true,
    format: 'iife', target: ['es2020'], sourcemap: 'inline', logLevel: 'warning',
    nodePaths: [path.join(ROOT, 'node_modules')],
  });
  fs.writeFileSync(path.join(dir, 'index.html'),
    '<!DOCTYPE html><html><head><meta charset="utf-8"><style>html,body{margin:0;height:100%;background:#000;overflow:hidden}canvas{display:block}</style></head><body><script src="harness.js"></script></body></html>');
  const srv = await startServer({ root: dir });
  const session = await openPage(srv.url + 'index.html', opts);
  const close = async () => { await session.close(); await srv.close(); fs.rmSync(dir, { recursive: true, force: true }); };
  return { ...session, server: srv, close };
}
