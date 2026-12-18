// Screenshot tool for visual checks.
//   node tools/shot.mjs --game --out a.png [options]
//   node tools/shot.mjs --entry path/to/harness.js --out a.png [options]
// Options:
//   --size WxH             viewport, default 1280x720
//   --mobile               a touch phone in landscape, 844x390 unless --size is given
//   --pointer-lock <mode>  how the page's pointer-lock requests are answered (tools/lib/browser.mjs):
//                          emulate (default) grants them in script: the picture of a locked mouse;
//                          deny refuses them as a sandboxed frame does: the free-cursor look
//   --hint                 with deny: keep the hint box the game shows for the first seconds of the
//                          free-cursor look; it is left out of the picture otherwise
//   --lang zh|en           the browser's language, which the game takes its interface language from;
//                          default zh. ?lang= in --query and a page built for one language
//                          (build.mjs --lang) come before the browser's language
//   --query "?a=b"         appended to the page URL (--game)
//   --wait ms              pause after loading and after each --eval, default 1500
//   --eval "<js>"          run in the page (awaited) before the shot; may be repeated, runs in order
//   --logs                 also print every console line
// Console and page errors are always printed. Exits 1 if there was one, if an --eval threw, or if
// the page stopped answering (a minute without an answer, or a picture that cannot be taken).
// The page's optional web fonts failing to load is not counted; the picture then has system fonts.
import { BROWSER_LOCALES, openGame, openHarness, realErrors, screenshot, watchPage } from './lib/browser.mjs';

const LANGS = Object.keys(BROWSER_LOCALES);
const USAGE = 'usage: node tools/shot.mjs (--game | --entry file.js) --out file.png [--size WxH] [--mobile] ' +
  `[--lang ${LANGS.join('|')}] [--pointer-lock emulate|deny] [--hint] [--query "?a=b"] [--wait ms] [--eval js]... [--logs]`;
const args = process.argv.slice(2);
const opt = { evals: [], wait: 1500, size: null, pointerLock: 'emulate', lang: 'zh' };
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '--game') opt.game = true;
  else if (a === '--mobile') opt.mobile = true;
  else if (a === '--entry') opt.entry = args[++i];
  else if (a === '--out') opt.out = args[++i];
  else if (a === '--wait') opt.wait = Number(args[++i]);
  else if (a === '--size') opt.size = args[++i];
  else if (a === '--eval') opt.evals.push(args[++i]);
  else if (a === '--query') opt.query = args[++i];
  else if (a === '--lang') opt.lang = args[++i];
  else if (a === '--pointer-lock') opt.pointerLock = args[++i];
  else if (a === '--hint') opt.hint = true;
  else if (a === '--logs') opt.logs = true;
  else { console.error(`unknown arg ${a}\n${USAGE}`); process.exit(2); }
}
const size = /^(\d+)x(\d+)$/.exec(opt.size || '1280x720');
if (!opt.out || (!opt.game && !opt.entry) || !size || !(opt.wait >= 0) || opt.evals.includes(undefined) ||
    (opt.pointerLock !== 'emulate' && opt.pointerLock !== 'deny') || !LANGS.includes(opt.lang)) {
  console.error(USAGE);
  process.exit(2);
}
const width = Number(size[1]);
const height = Number(size[2]);
const view = { width, height, mobile: opt.mobile, pointerLock: opt.pointerLock, lang: opt.lang };

async function takePicture(page) {
  if (opt.mobile && opt.size) await page.setViewportSize({ width, height });
  // The hint (built by src/input.js) would sit over the scene in nearly every picture of this mode.
  if (opt.pointerLock === 'deny' && !opt.hint) await page.addStyleTag({ content: '#touch-root .tc-hint { visibility: hidden !important; }' });
  await page.waitForTimeout(opt.wait);
  for (const js of opt.evals) {
    const r = await page.evaluate(js);
    if (r !== undefined) console.log('eval →', JSON.stringify(r));
    await page.waitForTimeout(opt.wait);
  }
  await screenshot(page, opt.out);
}

const s = opt.game ? await openGame({ ...view, query: opt.query }) : await openHarness(opt.entry, view);
// A page stuck in a loop (its own, or an --eval's) answers none of the steps: the watch ends the wait.
const watch = watchPage(s.page);
let failed = false;
try {
  await Promise.race([takePicture(s.page), watch.hung]);
  console.log('saved', opt.out);
} catch (err) {
  failed = true;
  console.error(String((err && err.message) || err));
} finally {
  watch.stop();
  if (opt.logs && s.logs.length) console.log('CONSOLE:\n' + s.logs.join('\n'));
  const errors = realErrors(s.errors);
  if (errors.length) console.log('PAGE ERRORS:\n' + errors.join('\n'));
  failed = failed || errors.length > 0;
  await s.close();
}
process.exitCode = failed ? 1 : 0;
