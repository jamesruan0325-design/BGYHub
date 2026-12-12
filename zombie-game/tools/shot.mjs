// Screenshot tool for visual checks.
//   node tools/shot.mjs --game --out a.png [--wait 2000] [--eval "<js run in page>"] [--mobile]
//   node tools/shot.mjs --entry path/to/harness.js --out a.png [--wait 1500] [--size 1280x720]
// --eval may be repeated; each runs (awaited) in order after the first wait, then --wait again.
// --logs also prints every console line. Prints console errors; exits 1 if any page error occurred.
import { openGame, openHarness } from './lib/browser.mjs';

const args = process.argv.slice(2);
const opt = { evals: [], wait: 1500, size: '1280x720' };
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
  else if (a === '--logs') opt.logs = true;
  else { console.error('unknown arg', a); process.exit(2); }
}
if (!opt.out || (!opt.game && !opt.entry)) {
  console.error('usage: node tools/shot.mjs (--game | --entry file.js) --out file.png [--wait ms] [--eval js]... [--size WxH] [--mobile]');
  process.exit(2);
}
const [width, height] = opt.size.split('x').map(Number);
const s = opt.game
  ? await openGame({ width, height, mobile: opt.mobile, query: opt.query })
  : await openHarness(opt.entry, { width, height, mobile: opt.mobile });
try {
  await s.page.waitForTimeout(opt.wait);
  for (const js of opt.evals) {
    const r = await s.page.evaluate(js);
    if (r !== undefined) console.log('eval →', JSON.stringify(r));
    await s.page.waitForTimeout(opt.wait);
  }
  await s.page.screenshot({ path: opt.out });
  console.log('saved', opt.out);
} finally {
  if (opt.logs && s.logs.length) console.log('CONSOLE:\n' + s.logs.join('\n'));
  if (s.errors.length) console.log('PAGE ERRORS:\n' + s.errors.join('\n'));
  const failed = s.errors.length > 0;
  await s.close();
  process.exitCode = failed ? 1 : 0;
}
