// Bundles src/main.js (+ three.js) into one classic script: dist/game.js.
// A classic (non-module) script loads from file://, any static host and sandboxed frames alike.
import { build, context } from 'esbuild';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

//   node tools/build.mjs [--dev | --watch] [--out <dir>] [--lang <language>]
// --out builds a private copy (<dir>/index.html + <dir>/dist/game.js) and leaves dist/ alone;
// point the test tools at it with ZG_ROOT=<dir>.
// --lang makes that copy a page for one language (one of LANGUAGES in src/i18n.js): its title,
// its description and the line shown while it loads are in that language, and the game starts in
// it unless the player chose another on that page. The bundle is the same one, with every
// language in it. The project's own index.html is the page that follows the browser's language
// and is never rewritten, so --lang needs --out. Such a page does not follow the browser: the
// smoke test passes on it only when told its language (smoke.mjs --lang).
// Anything else on the command line stops the tool before it writes: a mistyped flag must not
// end as a build of another kind into dist/, the bundle that ships. So does --out or --lang left
// without its value, or given twice: which of two values was meant is not for the tool to guess.
import fs from 'node:fs';
import { STRINGS as COMMON } from '../src/lang/common.js';
import { HTML_LANG, LANGUAGES } from '../src/i18n.js';

const USAGE = `usage: node tools/build.mjs [--dev | --watch] [--out <dir>] [--lang <${LANGUAGES.join('|')}>]`;
const refuse = (message) => { console.error(`${message}\n${USAGE}`); process.exit(2); };
const args = process.argv.slice(2);
const opt = { dev: false, watch: false, out: null, lang: null };
// The options that take a value: what fits as one, and what the option is said to need.
const VALUED = {
  out: { fits: (value) => !value.startsWith('--'), needs: 'a directory' },
  lang: { fits: (value) => LANGUAGES.includes(value), needs: `one of: ${LANGUAGES.join(', ')}` },
};
/**
 * Take the value of --out or --lang: the argument after it, or what follows its "=". The value is
 * judged here, as the option is read. Left for later, an option without its value has taken the
 * next option for it, and the complaint is about some argument further on that was left over.
 */
function take(name, value) {
  if (opt[name] !== null) refuse(`--${name} is given twice`);
  if (!value || !VALUED[name].fits(value)) refuse(`--${name} needs ${VALUED[name].needs}`);
  opt[name] = value;
}
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '--dev') opt.dev = true;
  else if (a === '--watch') opt.watch = true;
  else if (a === '--out') take('out', args[++i]);
  else if (a.startsWith('--out=')) take('out', a.slice('--out='.length));
  else if (a === '--lang') take('lang', args[++i]);
  else if (a.startsWith('--lang=')) take('lang', a.slice('--lang='.length));
  else refuse(`unknown arg ${a}`);
}
if (opt.lang !== null && opt.out === null) refuse('--lang writes a page of its own and needs --out <dir>');

/**
 * Whether two paths lead to the same place. Asked of the file system, because the project can be
 * reached through a symbolic link, and so can its dist/; a file can also be there under a second
 * name (a hard link, as a copy made of links has them), which only its number in the file system
 * tells. A path with nothing at its end leads nowhere.
 */
function samePlace(a, b) {
  try {
    if (fs.realpathSync(a) === fs.realpathSync(b)) return true;
    const one = fs.statSync(a, { bigint: true });
    const other = fs.statSync(b, { bigint: true });
    // A file system that numbers nothing reports 0 for every file.
    return one.ino !== 0n && one.ino === other.ino && one.dev === other.dev;
  } catch (err) {
    if (err.code === 'ENOENT') return false;
    throw err;
  }
}

function escapeHtml(text) {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/**
 * The page for one language, from the project's page. Each of the three places must be found
 * exactly once: a page that has changed its head stops the build instead of shipping a page
 * that is half in another language. So must the line shown while the bundle loads, once for
 * every language: the style sheet shows the one <html lang> names, and a page for one language
 * can still be opened in another (?lang=, the player's choice on it).
 */
function pageFor(html, lang) {
  const once = (found, what) => {
    if (found !== 1) throw new Error(`index.html: expected one ${what}, found ${found}`);
  };
  const edits = [
    [/<html lang="[^"]*">/g, `<html lang="${HTML_LANG[lang]}" data-lang="${lang}">`],
    [/<title>[^<]*<\/title>/g, `<title>${escapeHtml(COMMON[lang]['common.title'])}</title>`],
    [/<meta name="claude:search" content="[^"]*">/g,
      `<meta name="claude:search" content="${escapeHtml(COMMON[lang]['common.description'])}">`],
  ];
  let page = html;
  for (const [pattern, replacement] of edits) {
    const found = page.match(pattern);
    once(found ? found.length : 0, pattern.source);
    page = page.replace(pattern, () => replacement);
  }
  for (const each of LANGUAGES) {
    const line = `<p class="boot" lang="${HTML_LANG[each]}">`;
    once(page.split(line).length - 1, line);
  }
  return page;
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const watch = opt.watch;
const dev = watch || opt.dev;
const outRoot = opt.out === null ? root : path.resolve(opt.out);
const outfile = path.join(outRoot, 'dist/game.js');
const ownPage = path.join(root, 'index.html');
const outPage = path.join(outRoot, 'index.html');
// Asked of the page and not of the directory: a directory that is another one can still hold the
// project's page, as a link of either kind, and writing to it there would rewrite that page all
// the same.
if (opt.lang !== null && samePlace(outPage, ownPage)) {
  refuse(`--lang would rewrite the project's own index.html: give --out another directory`);
}
// The page is made before anything is written: one that cannot be made leaves no directory behind.
let page = null;
if (opt.lang !== null) {
  try {
    page = pageFor(fs.readFileSync(ownPage, 'utf8'), opt.lang);
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }
}
fs.mkdirSync(outRoot, { recursive: true });
if (page !== null) {
  fs.writeFileSync(outPage, page);
} else if (!samePlace(outRoot, root)) {
  fs.copyFileSync(ownPage, outPage);
}

const options = {
  entryPoints: [path.join(root, 'src/main.js')],
  outfile,
  bundle: true,
  format: 'iife',
  target: ['es2020'],
  minify: !dev,
  charset: 'utf8',              // Chinese as it is written, three bytes a sign and not six: the page says it is UTF-8 (index.html)
  sourcemap: dev ? 'inline' : false,
  legalComments: 'none',
  logLevel: 'info',
};

// The project's own dist/game.js is the file that gets committed and published, and nothing else
// tells a development bundle left there from the real one: say so after every such build. Where
// the bundle went is looked up once it is written: --out may name the project in another way.
if (dev) {
  const shipped = path.join(root, 'dist/game.js');
  const notice = '\n  dist/game.js is now an unminified development bundle with an inline source map:\n'
    + '  run `npm run build` before committing or publishing it\n';
  options.plugins = [{
    name: 'dev-bundle-notice',
    setup(b) {
      b.onEnd((result) => { if (result.errors.length === 0 && samePlace(outfile, shipped)) console.warn(notice); });
    },
  }];
}

if (watch) {
  const ctx = await context(options);
  await ctx.watch();
  console.log('watching src/ …');
} else {
  await build(options);
}
