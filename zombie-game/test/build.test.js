// Unit tests for the build tool (tools/build.mjs): the page it writes for one language, and what
// it refuses to do. Every case runs the tool as the command line does, into a temporary directory.
// Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { HTML_LANG, LANGUAGES } from '../src/i18n.js';
import { STRINGS as COMMON } from '../src/lang/common.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TOOL = 'tools/build.mjs';
const OWN_PAGE = path.join(ROOT, 'index.html');
const OWN_BUNDLE = path.join(ROOT, 'dist/game.js');
const REFUSED = 2;
// The tool does not start without esbuild, so where the project's packages are not installed the
// cases that run it are skipped, by name and with the reason.
let skip = false;
let packages = null;      // the node_modules directory esbuild is installed in
try {
  const main = createRequire(import.meta.url).resolve('esbuild');
  packages = main.slice(0, main.lastIndexOf(`${path.sep}esbuild${path.sep}`));
} catch {
  skip = 'esbuild is not installed: run npm install';
}

// The three places of the page that a build for one language rewrites.
const PLACES = {
  html: /<html\b[^>]*>/g,
  title: /<title>([^<]*)<\/title>/g,
  description: /<meta name="claude:search" content="([^"]*)">/g,
};

/** Run the build tool of the project, or of a copy of the project at `project`. */
function run(args, cwd, project = ROOT) {
  return spawnSync(process.execPath, [path.join(project, TOOL), ...args], { cwd, encoding: 'utf8' });
}

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zg-build-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** The content of a file and when it was last written: a rewrite with the same bytes shows too. */
function stamp(file) {
  if (!fs.existsSync(file)) return null;
  return { sha256: createHash('sha256').update(fs.readFileSync(file)).digest('hex'), mtimeMs: fs.statSync(file).mtimeMs };
}

/**
 * Watch over the project's own page and bundle for one test: untouched() asserts that neither was
 * written since the test began. Should a case ever get through to them (it would be the tool's
 * defect), they are put back as they were when the test ends, so that the failure does not
 * leave the project with another language's page.
 */
function guardOwnFiles(t) {
  const files = [OWN_PAGE, OWN_BUNDLE];
  const before = files.map(stamp);
  const bytes = files.map((file) => (fs.existsSync(file) ? fs.readFileSync(file) : null));
  t.after(() => {
    files.forEach((file, i) => {
      const now = stamp(file);
      if (bytes[i] && (!now || now.sha256 !== before[i].sha256)) fs.writeFileSync(file, bytes[i]);
    });
  });
  return function untouched(when) {
    assert.deepEqual(files.map(stamp), before, `${when}: the project's own index.html or dist/game.js was written`);
  };
}

/** The one match of `pattern` in `html`: the whole of it, and what its group caught. */
function place(html, pattern, what) {
  const found = [...html.matchAll(pattern)];
  assert.equal(found.length, 1, `${what}: found ${found.length} times in the page`);
  return found[0];
}

const unescapeHtml = (text) => text.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const withoutPlaces = (html) => Object.values(PLACES).reduce((page, pattern) => page.replace(pattern, ''), html);

test('--lang writes a page for one language: its mark, title and description, the rest and the bundle unchanged', { skip }, (t) => {
  const untouched = guardOwnFiles(t);
  const tmp = tempDir(t);
  const own = fs.readFileSync(OWN_PAGE, 'utf8');
  const bundles = [];
  for (const lang of LANGUAGES) {
    const out = path.join(tmp, lang);
    // Each option can be written in two ways: the first language is built with the one, the rest with the other.
    const done = run(lang === LANGUAGES[0] ? ['--lang', lang, '--out', out] : [`--lang=${lang}`, `--out=${out}`], tmp);
    assert.equal(done.status, 0, `--lang ${lang}: ${done.stderr}`);
    untouched(`--lang ${lang}`);
    assert.deepEqual(fs.readdirSync(out).sort(), ['dist', 'index.html'], `--lang ${lang}: what the directory holds`);
    assert.deepEqual(fs.readdirSync(path.join(out, 'dist')), ['game.js']);

    const page = fs.readFileSync(path.join(out, 'index.html'), 'utf8');
    assert.equal(place(page, PLACES.html, '<html>')[0], `<html lang="${HTML_LANG[lang]}" data-lang="${lang}">`);
    assert.equal(unescapeHtml(place(page, PLACES.title, '<title>')[1]), COMMON[lang]['common.title']);
    assert.equal(unescapeHtml(place(page, PLACES.description, 'the claude:search description')[1]), COMMON[lang]['common.description']);
    for (const [name, pattern] of Object.entries(PLACES)) place(own, pattern, `${name} in the project's page`);
    assert.ok(withoutPlaces(page) === withoutPlaces(own), `--lang ${lang}: the page differs from index.html outside the three places`);

    const bundle = fs.readFileSync(path.join(out, 'dist/game.js'));
    assert.ok(bundle.length > 0, `--lang ${lang}: the bundle is empty`);
    bundles.push(bundle);
  }
  for (const bundle of bundles) assert.ok(bundle.equals(bundles[0]), 'every language gets the same bundle');
});

test('the project page says in its own language what the tables say', () => {
  const own = fs.readFileSync(OWN_PAGE, 'utf8');
  const marked = /^<html lang="([^"]*)">$/.exec(place(own, PLACES.html, '<html>')[0]);
  assert.ok(marked, 'the project page names its language and no default: <html lang="…">');
  const lang = LANGUAGES.find((l) => HTML_LANG[l] === marked[1]);
  assert.ok(lang, `<html lang="${marked[1]}"> is no language of the game`);
  assert.equal(unescapeHtml(place(own, PLACES.title, '<title>')[1]), COMMON[lang]['common.title']);
  assert.equal(unescapeHtml(place(own, PLACES.description, 'the claude:search description')[1]), COMMON[lang]['common.description'],
    'index.html and src/lang/common.js each carry the description: change them together');
});

test('--lang is refused without --out, for an unknown language and where it would rewrite the project page', { skip }, (t) => {
  const untouched = guardOwnFiles(t);
  const tmp = tempDir(t);
  const fresh = path.join(tmp, 'never-made');
  let entries = [];     // what the temporary directory holds by the test's own doing
  const refused = (args, why) => {
    const done = run(args, tmp);
    assert.equal(done.status, REFUSED, `${why}: exit code ${done.status}, expected ${REFUSED}. ${done.stderr}`);
    assert.match(done.stderr, /usage:/, why);
    assert.equal(done.stdout, '', `${why}: nothing is built`);
    untouched(why);
    assert.deepEqual(fs.readdirSync(tmp), entries, `${why}: something was written`);
  };

  refused(['--lang', 'en'], '--lang without --out');
  refused(['--lang=en'], '--lang= without --out');
  refused(['--lang', 'fr', '--out', fresh], 'an unknown language');
  refused(['--lang', '', '--out', fresh], 'an empty language');
  refused(['--out', fresh, '--lang'], '--lang without a value');
  refused(['--lang', 'en', '--out', ROOT], '--out is the project');

  // The project reached another way: a link to it, and a directory of its own whose page is a link.
  const link = path.join(tmp, 'project');
  const linked = path.join(tmp, 'linked-page');
  try {
    fs.symlinkSync(ROOT, link, 'dir');
    fs.mkdirSync(linked);
    fs.symlinkSync(OWN_PAGE, path.join(linked, 'index.html'), 'file');
  } catch (err) {
    if (err.code === 'EPERM') { t.diagnostic('no symbolic links here: the linked cases were not run'); return; }
    throw err;
  }
  entries = fs.readdirSync(tmp);
  refused(['--lang', 'en', '--out', link], '--out is a link to the project');
  refused(['--lang', 'en', '--out', linked], "--out holds a link to the project's page");
  assert.deepEqual(fs.readdirSync(linked), ['index.html'], 'the directory with the linked page got nothing more');
  assert.ok(fs.lstatSync(path.join(linked, 'index.html')).isSymbolicLink());

  // The project's page under a second name, as a copy of the project made of hard links holds it.
  const twin = path.join(tmp, 'second-name');
  fs.mkdirSync(twin);
  try {
    fs.linkSync(OWN_PAGE, path.join(twin, 'index.html'));
  } catch (err) {
    if (err.code === 'EXDEV' || err.code === 'EPERM') { t.diagnostic('no hard link from the temporary directory to the project: that case was not run'); return; }
    throw err;
  }
  entries = fs.readdirSync(tmp);
  refused(['--lang', 'en', '--out', twin], "--out holds the project's page under a second name");
  assert.deepEqual(fs.readdirSync(twin), ['index.html'], 'the directory with the second name got nothing more');
});

test('a page whose head has changed stops the build with one line, before anything is written', { skip }, (t) => {
  const tmp = tempDir(t);
  // The tool takes the project to be the directory it lies in: a copy of the tool and the sources
  // with a page of its own is another project, whose page can be changed.
  const project = path.join(tmp, 'project');
  fs.mkdirSync(path.join(project, 'tools'), { recursive: true });
  fs.copyFileSync(path.join(ROOT, TOOL), path.join(project, TOOL));
  fs.cpSync(path.join(ROOT, 'src'), path.join(project, 'src'), { recursive: true });
  try {
    fs.symlinkSync(packages, path.join(project, 'node_modules'), 'dir');
  } catch (err) {
    if (err.code === 'EPERM') { t.diagnostic('no symbolic links here: the case was not run'); return; }
    throw err;
  }
  const own = fs.readFileSync(OWN_PAGE, 'utf8');
  const title = place(own, PLACES.title, '<title>')[0];
  const pages = [
    [own.replace(title, title + title), /^index\.html: expected one .*title.*, found 2$/, 'two titles'],
    [own.replace(title, ''), /^index\.html: expected one .*title.*, found 0$/, 'no title'],
  ];
  for (const [page, message, why] of pages) {
    fs.writeFileSync(path.join(project, 'index.html'), page);
    const out = path.join(tmp, 'out');
    const done = run(['--lang', 'en', '--out', out], tmp, project);
    assert.equal(done.status, 1, `${why}: exit code ${done.status}. ${done.stderr}`);
    assert.match(done.stderr.trimEnd(), message, why);
    assert.equal(done.stdout, '', `${why}: nothing is built`);
    assert.equal(fs.existsSync(out), false, `${why}: the directory was made`);
  }
  // The copy is a project that builds: what stopped the two builds above was their page.
  fs.writeFileSync(path.join(project, 'index.html'), own);
  const out = path.join(tmp, 'out');
  const done = run(['--lang', 'en', '--out', out], tmp, project);
  assert.equal(done.status, 0, done.stderr);
  assert.deepEqual(fs.readdirSync(out).sort(), ['dist', 'index.html']);
});
