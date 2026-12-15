// Bundles src/main.js (+ three.js) into one classic script: dist/game.js.
// A classic (non-module) script loads from file://, any static host and sandboxed frames alike.
import { build, context } from 'esbuild';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

//   node tools/build.mjs [--dev | --watch] [--out <dir>]
// --out builds a private copy (<dir>/index.html + <dir>/dist/game.js) and leaves dist/ alone;
// point the test tools at it with ZG_ROOT=<dir>.
// Anything else on the command line stops the tool before it writes: a mistyped flag must not
// end as a build of another kind into dist/, the bundle that ships.
import fs from 'node:fs';

const USAGE = 'usage: node tools/build.mjs [--dev | --watch] [--out <dir>]';
const args = process.argv.slice(2);
const opt = { dev: false, watch: false, out: null };
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '--dev') opt.dev = true;
  else if (a === '--watch') opt.watch = true;
  else if (a === '--out') opt.out = args[++i];
  else if (a.startsWith('--out=')) opt.out = a.slice('--out='.length);
  else { console.error(`unknown arg ${a}\n${USAGE}`); process.exit(2); }
}
if (opt.out !== null && (!opt.out || opt.out.startsWith('--'))) {
  console.error(`--out needs a directory\n${USAGE}`);
  process.exit(2);
}

/**
 * Whether two paths lead to the same place. Asked of the file system, because the project can be
 * reached through a symbolic link, and so can its dist/. A path with nothing at its end leads nowhere.
 */
function samePlace(a, b) {
  try {
    return fs.realpathSync(a) === fs.realpathSync(b);
  } catch (err) {
    if (err.code === 'ENOENT') return false;
    throw err;
  }
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const watch = opt.watch;
const dev = watch || opt.dev;
const outRoot = opt.out === null ? root : path.resolve(opt.out);
const outfile = path.join(outRoot, 'dist/game.js');
fs.mkdirSync(outRoot, { recursive: true });
if (!samePlace(outRoot, root)) fs.copyFileSync(path.join(root, 'index.html'), path.join(outRoot, 'index.html'));

const options = {
  entryPoints: [path.join(root, 'src/main.js')],
  outfile,
  bundle: true,
  format: 'iife',
  target: ['es2020'],
  minify: !dev,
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
