// Bundles src/main.js (+ three.js) into one classic script: dist/game.js.
// A classic (non-module) script loads from file://, any static host and sandboxed frames alike.
import { build, context } from 'esbuild';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

//   node tools/build.mjs [--dev | --watch] [--out <dir>] [--lang <language>]
//                        [--portal <site> [--y8-app <id>] [--y8-game <id>] [--hooks]]
// --out builds a private copy (<dir>/index.html + <dir>/dist/game.js) and leaves dist/ alone;
// point the test tools at it with ZG_ROOT=<dir>.
// --lang makes that copy a page for one language (one of LANGUAGES in src/i18n.js): its title,
// its description and the line shown while it loads are in that language, and the game starts in
// it unless the player chose another on that page. The bundle is the same one, with every
// language in it. The project's own index.html is the page that follows the browser's language
// and is never rewritten, so --lang needs --out. Such a page does not follow the browser: the
// smoke test passes on it only when told its language (smoke.mjs --lang).
// --portal makes that copy one for a site that shows advertising (one of PORTALS): its bundle has src/portal/ in
// it, and its page loads the site's script and names the game's numbers there. It needs --out too. Without
// the numbers the page is whole and shows no advertisement. Such a copy is made to be given away: it carries its fonts
// (fonts/) and asks nobody but the site for anything, and it has no window.__game. --hooks leaves that in, for the
// tools that try the page (smoke.mjs, portal-check.mjs); what is uploaded is built without it.
// Anything else on the command line stops the tool before it writes: a mistyped flag must not
// end as a build of another kind into dist/, the bundle that ships. So does --out or --lang left
// without its value, or given twice: which of two values was meant is not for the tool to guess.
import fs from 'node:fs';
import { STRINGS as COMMON } from '../src/lang/common.js';
import { HTML_LANG, LANGUAGES } from '../src/i18n.js';

// The sites, and what the head of a page for each gets before the game's own script.
const PORTALS = {
  y8: (opt) => `<script>window.Y8_GAME = ${JSON.stringify({ appId: opt['y8-app'] || '', gameId: opt['y8-game'] || '' })};</script>\n<script src="https://cdn.y8.com/minimal-sdk/2-0/y8.min.js" async></script>`,
};
const FONTS = 'fonts';           // the directory beside index.html with the faces it names, for a page that brings its own
const USAGE = `usage: node tools/build.mjs [--dev | --watch] [--out <dir>] [--lang <${LANGUAGES.join('|')}>] [--portal <${Object.keys(PORTALS).join('|')}>] [--y8-app <id>] [--y8-game <id>] [--hooks]`;
const refuse = (message) => { console.error(`${message}\n${USAGE}`); process.exit(2); };
const args = process.argv.slice(2);
const opt = { dev: false, watch: false, hooks: false, out: null, lang: null, portal: null, 'y8-app': null, 'y8-game': null };
// The options that take a value: what fits as one, and what the option is said to need.
const VALUED = {
  out: { fits: (value) => !value.startsWith('--'), needs: 'a directory' },
  lang: { fits: (value) => LANGUAGES.includes(value), needs: `one of: ${LANGUAGES.join(', ')}` },
  portal: { fits: (value) => Object.hasOwn(PORTALS, value), needs: `one of: ${Object.keys(PORTALS).join(', ')}` },
  'y8-app': { fits: (value) => /^[\w-]+$/.test(value) && !value.startsWith('--'), needs: "the game's App ID" },
  'y8-game': { fits: (value) => /^[\w-]+$/.test(value) && !value.startsWith('--'), needs: "the game's Game ID" },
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
  else if (a === '--hooks') opt.hooks = true;
  else {
    const name = Object.keys(VALUED).find((each) => a === `--${each}` || a.startsWith(`--${each}=`));
    if (!name) refuse(`unknown arg ${a}`);
    take(name, a === `--${name}` ? args[++i] : a.slice(name.length + 3));
  }
}
for (const name of ['lang', 'portal']) if (opt[name] !== null && opt.out === null) refuse(`--${name} writes a page of its own and needs --out <dir>`);
for (const name of ['y8-app', 'y8-game']) if (opt[name] !== null && opt.portal !== 'y8') refuse(`--${name} is for --portal y8`);
if (opt.hooks && opt.portal === null) refuse('--hooks is for --portal: every other build has them');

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

/**
 * The same page for a site. What the site needs is the last of its head; the fonts come with the page; and the line that
 * describes the game to another place is not for this one. As above, a page that has changed stops the build.
 */
function pageOf(html, site) {
  let page = html;
  for (const [pattern, text] of [
    [/<meta name="claude:search" content="[^"]*">\n/g, ''],
    [/(?<=<link id="font-css" rel="stylesheet" media="print" href=")https:[^"]*(?=">)/g, `${FONTS}/fonts.css`],
    [/<\/head>/g, `${PORTALS[site](opt)}\n</head>`],
  ]) {
    const found = (page.match(pattern) || []).length;
    if (found !== 1) throw new Error(`index.html: expected one ${pattern.source}, found ${found}`);
    page = page.replace(pattern, () => text);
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
for (const name of ['lang', 'portal']) {
  if (opt[name] !== null && samePlace(outPage, ownPage)) refuse(`--${name} would rewrite the project's own index.html: give --out another directory`);
}
// The page is made before anything is written: one that cannot be made leaves no directory behind.
let page = null;
if (opt.lang !== null || opt.portal !== null) {
  try {
    page = fs.readFileSync(ownPage, 'utf8');
    if (opt.lang !== null) page = pageFor(page, opt.lang);
    if (opt.portal !== null) page = pageOf(page, opt.portal);
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }
}
fs.mkdirSync(outRoot, { recursive: true });
if (page !== null) {
  fs.writeFileSync(outPage, page);
  if (opt.portal !== null) {
    fs.mkdirSync(path.join(outRoot, FONTS), { recursive: true });
    for (const name of fs.readdirSync(path.join(root, FONTS))) {
      if (/\.(css|woff2|txt)$/.test(name)) fs.copyFileSync(path.join(root, FONTS, name), path.join(outRoot, FONTS, name));
    }
  }
} else if (!samePlace(outRoot, root)) {
  fs.copyFileSync(ownPage, outPage);
}

// three.js may be used and sold in a game on one condition: its copyright and permission notice goes with every copy.
const license = fs.readFileSync(path.join(root, 'node_modules/three/LICENSE'), 'utf8');

const options = {
  entryPoints: [path.join(root, 'src/main.js')],
  outfile,
  bundle: true,
  format: 'iife',
  target: ['es2020'],
  minify: !dev,
  define: {
    ZG_PORTAL: JSON.stringify(opt.portal || ''),      // '' leaves src/portal/ out of the bundle
    ZG_HOOKS: JSON.stringify(opt.portal === null || opt.hooks),      // false leaves window.__game out
  },
  charset: 'utf8',              // Chinese as it is written, three bytes a sign and not six: the page says it is UTF-8 (index.html)
  sourcemap: dev ? 'inline' : false,
  legalComments: 'none',        // three.js's own short line goes with the comments; its whole licence comes below instead
  footer: { js: `/*! This file contains three.js (https://threejs.org), under this licence:\n\n${license.trim()}\n*/` },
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
