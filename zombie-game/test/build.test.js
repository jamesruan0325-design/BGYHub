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

// What the tool says when it stops for its command line, by what was wrong with it.
const SAYS = {
  noOut: /^--lang writes a page of its own and needs --out <dir>$/,
  language: new RegExp(`^--lang needs one of: ${LANGUAGES.join(', ')}$`),
  directory: /^--out needs a directory$/,
  twice: (name) => new RegExp(`^--${name} is given twice$`),
  unknown: (arg) => new RegExp(`^unknown arg ${arg}$`),
  ownPage: /^--lang would rewrite the project's own index\.html/,
};

/**
 * For a test of command lines the tool must refuse: a temporary directory to run it in, and
 * refused(args, says, why), which asserts that the tool stopped as it does for a wrong command
 * line: exit code 2, the reason `says` and then the usage and no more, nothing built, the
 * project's own files as they were, and in the directory only what the test put there itself
 * (`made.entries`).
 */
function refusing(t) {
  const untouched = guardOwnFiles(t);
  const tmp = tempDir(t);
  const made = { entries: [] };
  const refused = (args, says, why) => {
    const done = run(args, tmp);
    assert.equal(done.status, REFUSED, `${why}: exit code ${done.status}, expected ${REFUSED}. ${done.stderr}`);
    const lines = done.stderr.trimEnd().split('\n');
    assert.equal(lines.length, 2, `${why}: expected two lines, the reason and the usage, and got ${JSON.stringify(done.stderr)}`);
    assert.match(lines[0], says, `${why}: the reason given`);
    assert.match(lines[1], /^usage: /, why);
    assert.equal(done.stdout, '', `${why}: nothing is built`);
    untouched(why);
    assert.deepEqual(fs.readdirSync(tmp), made.entries, `${why}: something was written`);
  };
  return { tmp, made, refused };
}

/**
 * A copy of the tool and the sources in `dir`. The tool takes the project to be the directory it
 * lies in, so the copy is another project, whose page and tables a test can change.
 * @returns {boolean} false where the copy cannot be given the packages (no symbolic links)
 */
function projectCopy(t, dir) {
  fs.mkdirSync(path.join(dir, 'tools'), { recursive: true });
  fs.copyFileSync(path.join(ROOT, TOOL), path.join(dir, TOOL));
  fs.cpSync(path.join(ROOT, 'src'), path.join(dir, 'src'), { recursive: true });
  fs.copyFileSync(OWN_PAGE, path.join(dir, 'index.html'));
  try {
    fs.symlinkSync(packages, path.join(dir, 'node_modules'), 'dir');
  } catch (err) {
    if (err.code === 'EPERM') { t.diagnostic('no symbolic links here: the case was not run'); return false; }
    throw err;
  }
  return true;
}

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

test('an option without its value, given twice or mistyped is refused, each by its own name', { skip }, (t) => {
  const { tmp, refused } = refusing(t);
  const fresh = path.join(tmp, 'never-made');
  const second = path.join(tmp, 'nor-this');
  const [lang, other] = LANGUAGES;

  // An option where a value should be is not taken for the value: the option before it lacks one.
  refused(['--lang', '--out', fresh], SAYS.language, '--lang followed by an option');
  refused(['--out', '--lang', lang], SAYS.directory, '--out followed by an option');
  refused(['--out', fresh, '--lang'], SAYS.language, '--lang as the last argument');
  refused(['--lang', lang, '--out'], SAYS.directory, '--out as the last argument');
  refused(['--lang=', `--out=${fresh}`], SAYS.language, '--lang= with nothing after it');
  refused(['--out=', `--lang=${lang}`], SAYS.directory, '--out= with nothing after it');
  refused(['--lang', '', '--out', fresh], SAYS.language, 'an empty language');
  refused(['--out', '', '--lang', lang], SAYS.directory, 'an empty directory');
  refused(['--out=--dev'], SAYS.directory, 'an option as the directory after "="');

  refused(['--lang', lang, '--lang', other, '--out', fresh], SAYS.twice('lang'), '--lang twice');
  refused(['--lang', lang, `--lang=${lang}`, '--out', fresh], SAYS.twice('lang'), '--lang twice, the same language in both spellings');
  refused(['--out', fresh, '--out', second, '--lang', lang], SAYS.twice('out'), '--out twice');
  refused([`--out=${fresh}`, '--out', fresh], SAYS.twice('out'), '--out twice, the same directory in both spellings');

  refused(['--langg', lang, '--out', fresh], SAYS.unknown('--langg'), 'a mistyped option');
  refused(['--out', fresh, lang], SAYS.unknown(lang), 'an argument that belongs to no option');
});

test('--lang is refused without --out, for an unknown language and where it would rewrite the project page', { skip }, (t) => {
  const { tmp, made, refused } = refusing(t);
  const fresh = path.join(tmp, 'never-made');

  refused(['--lang', 'en'], SAYS.noOut, '--lang without --out');
  refused(['--lang=en'], SAYS.noOut, '--lang= without --out');
  refused(['--lang', 'fr', '--out', fresh], SAYS.language, 'an unknown language');
  refused(['--lang', 'en', '--out', ROOT], SAYS.ownPage, '--out is the project');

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
  made.entries = fs.readdirSync(tmp);
  refused(['--lang', 'en', '--out', link], SAYS.ownPage, '--out is a link to the project');
  refused(['--lang', 'en', '--out', linked], SAYS.ownPage, "--out holds a link to the project's page");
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
  made.entries = fs.readdirSync(tmp);
  refused(['--lang', 'en', '--out', twin], SAYS.ownPage, "--out holds the project's page under a second name");
  assert.deepEqual(fs.readdirSync(twin), ['index.html'], 'the directory with the second name got nothing more');
});

test('a page whose head or loading lines have changed stops the build with one line, before anything is written', { skip }, (t) => {
  const tmp = tempDir(t);
  const project = path.join(tmp, 'project');
  if (!projectCopy(t, project)) return;
  const own = fs.readFileSync(OWN_PAGE, 'utf8');
  const title = place(own, PLACES.title, '<title>')[0];
  const pages = [
    [own.replace(title, title + title), /^index\.html: expected one .*title.*, found 2$/, 'two titles'],
    [own.replace(title, ''), /^index\.html: expected one .*title.*, found 0$/, 'no title'],
  ];
  // The line shown while the bundle loads: every language has one, whichever the page is built for.
  const loadingLines = [];
  for (const lang of LANGUAGES) {
    const line = `<p class="boot" lang="${HTML_LANG[lang]}">`;
    assert.equal(own.split(line).length - 1, 1, `the project's page has one loading line for ${lang}: ${line}`);
    const says = (found) => new RegExp(`^index\\.html: expected one ${line}, found ${found}$`);
    pages.push([own.replace(line, '<p class="boot">'), says(0), `no loading line for ${lang}`]);
    pages.push([own.replace(line, `${line}</p>${line}`), says(2), `two loading lines for ${lang}`]);
    loadingLines.push(line);
  }
  const out = path.join(tmp, 'out');
  for (const [page, message, why] of pages) {
    fs.writeFileSync(path.join(project, 'index.html'), page);
    for (const lang of LANGUAGES) {
      const done = run(['--lang', lang, '--out', out], tmp, project);
      assert.equal(done.status, 1, `${why}, --lang ${lang}: exit code ${done.status}. ${done.stderr}`);
      assert.match(done.stderr.trimEnd(), message, `${why}, --lang ${lang}`);
      assert.equal(done.stdout, '', `${why}, --lang ${lang}: nothing is built`);
      assert.equal(fs.existsSync(out), false, `${why}, --lang ${lang}: the directory was made`);
    }
  }
  // A copy for no language takes the page as it is: only a page for one language is held to its lines.
  fs.writeFileSync(path.join(project, 'index.html'), loadingLines.reduce((page, line) => page.replace(line, '<p class="boot">'), own));
  const plain = run(['--out', out], tmp, project);
  assert.equal(plain.status, 0, `--out without --lang, a page without loading lines: ${plain.stderr}`);
  fs.rmSync(out, { recursive: true });
  // The copy is a project that builds: what stopped the builds above was their page.
  fs.writeFileSync(path.join(project, 'index.html'), own);
  const done = run(['--lang', 'en', '--out', out], tmp, project);
  assert.equal(done.status, 0, done.stderr);
  assert.deepEqual(fs.readdirSync(out).sort(), ['dist', 'index.html']);
});

test('a title and a description with markup characters in them are written escaped', { skip }, (t) => {
  const tmp = tempDir(t);
  const project = path.join(tmp, 'project');
  if (!projectCopy(t, project)) return;
  // Everything escapeHtml() has to take care of, and "$&", which a replacement string would expand.
  const AWKWARD = ' & "<b>" $& </title>';
  const ESCAPED = ' &amp; &quot;&lt;b&gt;&quot; $&amp; &lt;/title&gt;';
  const tables = path.join(project, 'src/lang/common.js');
  const marked = LANGUAGES.map((lang) => ['common.title', 'common.description']
    .map((key) => `STRINGS.${lang}['${key}'] += ${JSON.stringify(AWKWARD)};`).join('\n')).join('\n');
  fs.writeFileSync(tables, `${fs.readFileSync(tables, 'utf8')}\n${marked}\n`);
  for (const lang of LANGUAGES) {
    const out = path.join(tmp, lang);
    const done = run(['--lang', lang, '--out', out], tmp, project);
    assert.equal(done.status, 0, `--lang ${lang}: ${done.stderr}`);
    const page = fs.readFileSync(path.join(out, 'index.html'), 'utf8');
    const title = place(page, PLACES.title, '<title>')[1];
    const description = place(page, PLACES.description, 'the claude:search description')[1];
    for (const [what, written, key] of [['title', title, 'common.title'], ['description', description, 'common.description']]) {
      assert.ok(written.endsWith(ESCAPED), `--lang ${lang}: the ${what} ends ${JSON.stringify(written.slice(-2 * ESCAPED.length))}, expected ${JSON.stringify(ESCAPED)} at its end`);
      assert.equal(unescapeHtml(written), COMMON[lang][key] + AWKWARD, `--lang ${lang}: the ${what}, read back`);
    }
    assert.equal(page.includes(AWKWARD), false, `--lang ${lang}: the page holds the characters as they are`);
  }
});

test('every bundle carries the whole licence of three.js, which is the condition for using it', { skip }, (t) => {
  const out = tempDir(t);
  assert.equal(run(['--out', out], ROOT).status, 0);
  const bundle = fs.readFileSync(path.join(out, 'dist/game.js'), 'utf8');
  const license = fs.readFileSync(path.join(packages, 'three/LICENSE'), 'utf8').trim();
  assert.ok(license.includes('Permission is hereby granted'));
  assert.equal(bundle.split(license).length - 1, 1, 'once, word for word');
});

test('--portal writes the page for a site, with the numbers it was given, and no other build has a word of it', { skip }, (t) => {
  const untouched = guardOwnFiles(t);
  const dir = tempDir(t);
  const made = (name, args) => {
    const done = run(['--out', path.join(dir, name), ...args], dir);
    assert.equal(done.status, 0, done.stderr);
    return ['index.html', 'dist/game.js'].map((file) => fs.readFileSync(path.join(dir, name, file), 'utf8'));
  };
  const [ownPage, ownBundle] = made('own', []);
  const [page, bundle] = made('y8', ['--portal', 'y8', '--y8-app', 'abc-1', '--y8-game=42']);
  const [, hooked] = made('y8-hooks', ['--portal', 'y8', '--hooks']);
  assert.ok(!/y8/i.test(ownPage) && !/y8sdk|portal-cover/.test(ownBundle), 'the ordinary build knows no site');
  assert.match(bundle, /y8sdk\.ready/);
  const lines = (text) => text.split('\n');
  assert.deepEqual(lines(page).filter((line) => !lines(ownPage).includes(line)), [
    '<link id="font-css" rel="stylesheet" media="print" href="fonts/fonts.css">',
    '<script>window.Y8_GAME = {"appId":"abc-1","gameId":"42"};</script>',
    '<script src="https://cdn.y8.com/minimal-sdk/2-0/y8.min.js" async></script>',
  ]);
  const gone = lines(ownPage).filter((line) => !lines(page).includes(line));
  assert.deepEqual(gone.map((line) => line.slice(0, 25)), ['<meta name="claude:search', '<link id="font-css" rel="'], 'and only these two lines are left out');
  assert.deepEqual([...page.matchAll(/(?:src|href)="(?:https?:)?\/\/([^/"]+)/g)].map((m) => m[1]), ['cdn.y8.com'], 'it asks nobody but the site');
  const has = (text) => /window\.__game\s*=/.test(text);
  assert.deepEqual([has(ownBundle), has(bundle), has(hooked)], [true, false, true], 'what is uploaded has no test hooks');
  const css = fs.readFileSync(path.join(dir, 'y8/fonts/fonts.css'), 'utf8');
  for (const [, file] of css.matchAll(/url\(([^)]+)\)/g)) assert.ok(fs.statSync(path.join(dir, 'y8/fonts', file)).size > 1000, file);
  assert.ok(fs.readdirSync(path.join(dir, 'y8/fonts')).some((name) => name.startsWith('OFL')), 'the fonts go with their licence');
  assert.ok(!fs.existsSync(path.join(dir, 'own/fonts')));
  const refused = (args, says) => {
    const done = run(args, dir);
    assert.equal(done.status, REFUSED, args.join(' '));
    assert.ok(done.stderr.startsWith(says), done.stderr);
  };
  refused(['--portal', 'y8'], '--portal writes a page of its own and needs --out <dir>');
  refused(['--portal', 'other', '--out', path.join(dir, 'x')], '--portal needs one of: y8');
  refused(['--portal', 'y8', '--out', ROOT], "--portal would rewrite the project's own index.html");
  refused(['--out', path.join(dir, 'x'), '--y8-app', 'abc'], '--y8-app is for --portal y8');
  refused(['--out', path.join(dir, 'x'), '--hooks'], '--hooks is for --portal');
  refused(['--portal', 'y8', '--out', path.join(dir, 'x'), '--y8-app', '"><script>'], "--y8-app needs the game's App ID");
  assert.ok(!fs.existsSync(path.join(dir, 'x')));
  untouched('--portal');
});
