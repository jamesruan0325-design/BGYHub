// The fonts that go with a page for a site (fonts/, tools/build.mjs --portal): cut down to what the game writes, so a
// text with a new sign needs them made again (fonts/make.py).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const css = fs.readFileSync(path.join(ROOT, 'fonts/fonts.css'), 'utf8');
const faces = [...css.matchAll(/font-family: '([^']+)'.*?font-weight: (\d+).*?url\(([^)]+)\).*?unicode-range: ([^;]+);/g)].map(([, family, weight, file, range]) => ({
  family, weight, file, range: range.split(', ').map((part) => part.slice(2).split('-').map((code) => parseInt(code, 16))),
}));
const has = (family, weight, code) => faces.some((f) => f.family === family && f.weight === weight && f.range.some(([from, to = from]) => code >= from && code <= to));

test('the fonts of a page for a site have every sign of the texts, in every weight the page asks for', () => {
  const files = [...fs.readdirSync(path.join(ROOT, 'src/lang')).map((name) => `src/lang/${name}`), 'src/hud.js', 'src/input.js'];      // the last two draw a few words of their own (the seal)
  const texts = files.map((name) => fs.readFileSync(path.join(ROOT, name), 'utf8').replace(/^\s*(\/\/|\*|\/\*).*$/gm, '')).join('');
  const signs = [...new Set(texts)].map((sign) => sign.codePointAt(0)).filter((code) => code >= 0x20);
  const missing = (family, weight, wanted) => wanted.filter((code) => !has(family, weight, code)).map((code) => String.fromCodePoint(code)).join('');
  const chinese = signs.filter((code) => code >= 0x3000);
  assert.ok(chinese.length > 400, `${chinese.length}`);
  for (const weight of ['400', '500', '700']) assert.equal(missing('Noto Sans SC', weight, signs), '', `Noto Sans SC ${weight}: run fonts/make.py`);
  assert.equal(missing('Ma Shan Zheng', '400', chinese), '', 'Ma Shan Zheng: run fonts/make.py');
  for (const family of ['Ma Shan Zheng', 'Noto Sans SC', 'Barlow Condensed']) assert.ok(has(family, family === 'Ma Shan Zheng' ? '400' : '500', 0x20), `${family} has a space: the lines are set by the first font with one`);
  for (const weight of ['500', '600', '700']) assert.equal(missing('Barlow Condensed', weight, signs.filter((code) => code < 0x100)), '', `Barlow Condensed ${weight}`);
});

test('every font file is there, and none that the style sheet does not name', () => {
  const files = fs.readdirSync(path.join(ROOT, 'fonts')).filter((name) => name.endsWith('.woff2')).sort();
  assert.deepEqual(faces.map((f) => f.file).sort(), files);
  for (const file of files) assert.equal(fs.readFileSync(path.join(ROOT, 'fonts', file)).subarray(0, 4).toString(), 'wOF2', file);
});
