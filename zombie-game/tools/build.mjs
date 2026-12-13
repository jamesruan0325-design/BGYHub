// Bundles src/main.js (+ three.js) into one classic script: dist/game.js.
// A classic (non-module) script loads from file://, any static host and sandboxed frames alike.
import { build, context } from 'esbuild';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

//   node tools/build.mjs [--dev | --watch] [--out <dir>]
// --out builds a private copy (<dir>/index.html + <dir>/dist/game.js) and leaves dist/ alone;
// point the test tools at it with ZG_ROOT=<dir>.
import fs from 'node:fs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const watch = process.argv.includes('--watch');
const dev = watch || process.argv.includes('--dev');
const outArg = process.argv.indexOf('--out');
const outRoot = outArg > 0 ? path.resolve(process.argv[outArg + 1]) : root;
if (outRoot !== root) {
  fs.mkdirSync(outRoot, { recursive: true });
  fs.copyFileSync(path.join(root, 'index.html'), path.join(outRoot, 'index.html'));
}

const options = {
  entryPoints: [path.join(root, 'src/main.js')],
  outfile: path.join(outRoot, 'dist/game.js'),
  bundle: true,
  format: 'iife',
  target: ['es2020'],
  minify: !dev,
  sourcemap: dev ? 'inline' : false,
  legalComments: 'none',
  logLevel: 'info',
};

if (watch) {
  const ctx = await context(options);
  await ctx.watch();
  console.log('watching src/ …');
} else {
  await build(options);
}
