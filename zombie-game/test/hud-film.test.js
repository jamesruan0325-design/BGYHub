// Tests in Node of what the play HUD shows before the sheet (src/hud.js; the whole of it in a page is measured by
// tools/hudfit.mjs and played by tools/smoke.mjs): the strip of film, from the real clock's snapshots.
//
// What it pins: that the strip is full while the way decides how long the film plays, runs out in the seconds in which
// the glow browns, and is what is left of the reel where that is known; that each state of the clock has its own look,
// by shape and length and not by colour alone; that nothing of it is on a page that plays no film; what was carried out
// of chapter 1, in words; and that every line and goal of the film stands in both languages.
// Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { CONFIG } from '../src/config.js';
import { audienceOf, coachKey, filmMarkup, giftOf, startNotice, stripOf } from '../src/hud.js';
import { FILM_COACH } from '../src/campaign/coach.js';
import { setLanguage, stringTables } from '../src/i18n.js';

const FILM = CONFIG.campaign.film;
const TELL = FILM.tell.road;
const strip = (film) => { const s = stripOf({ state: 'road', film: 'play', since: 5, number: 5, left: 0, of: 0, ...film }, TELL); return [s.state, Math.round(s.fill * 1000) / 1000]; };

test('strip: on the road it is full while the film plays and runs out while the glow browns; stopped, it is empty', () => {
  assert.deepEqual(strip({}), ['play', 1]);
  assert.deepEqual(strip({ since: Infinity }), ['play', 1], 'at the beginning of a run as well');
  assert.deepEqual(strip({ film: 'tell', since: 0 }), ['tell', 1]);
  assert.deepEqual(strip({ film: 'tell', since: TELL / 2 }), ['tell', 0.5]);
  assert.deepEqual(strip({ film: 'tell', since: TELL + 1 }), ['tell', 0]);
  assert.deepEqual(strip({ film: 'dark', since: 1 }), ['dark', 0]);
});

test('strip: on the ground it is what is left of the reel; a break leaves it where it was and looks otherwise; the numbers fill it for the last one', () => {
  assert.deepEqual(strip({ state: 'tail', left: 45, of: 60 }), ['play', 0.75]);
  assert.deepEqual(strip({ state: 'tail', film: 'tell', left: 2, of: 60 }), ['tell', 0.033]);
  assert.deepEqual(strip({ state: 'change', film: 'dark' }), ['dark', 0]);
  assert.deepEqual([5, 4, 3, 2, 1].map((number) => strip({ state: 'leader', film: 'white', number })), [0.2, 0.4, 0.6, 0.8, 1].map((fill) => ['lead', fill]));
  assert.deepEqual(strip({ state: 'last', left: 70, of: 70 }), ['play', 1]);
  assert.deepEqual(strip({ state: 'last', film: 'tell', left: 35, of: 70 }), ['tell', 0.5]);
  assert.deepEqual(strip({ state: 'last', film: 'dark', left: 35, of: 70 }), ['torn', 0.5]);
  assert.deepEqual([strip({ state: 'white', film: 'white' }), strip({ state: 'over', film: 'dark' })], [['over', 0], ['over', 0]]);
  // It ends at the door, with most of it unshown: what is left runs out as the sheet goes white.
  assert.deepEqual([0, 0.15, 0.3, 2].map((since) => strip({ state: 'white', film: 'white', left: 56, of: 70, since })), [0.8, 0.4, 0, 0].map((fill) => ['over', fill]));
});

test('strip: every look of it differs from the one that plays by more than its colour, and the beat stands still where motion is not wanted', () => {
  const page = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const { strip: markup } = filmMarkup();
  assert.ok(markup.includes('id="cg-film"') && !page.includes('id="cg-film"'), 'built with a run that has a film, and not before');
  // (An edge round it, or its length: 'lead' fills up where 'play' empties.)
  for (const state of ['tell', 'dark', 'torn', 'over']) assert.match(page, new RegExp(`\\.cg-film[^{]*\\[data-state="${state}"\\][^{:]*\\{ box-shadow: 0 0 0 1px`), state);
  const still = page.slice(page.indexOf('.cg-tide.is-on, .cg-film['), page.indexOf('.cg-tide.is-on, .cg-film[') + 300);
  assert.match(still, /\.cg-film\[data-state="tell"\] \.cg-film-lit[^{]*\{ animation: none; \}/);
  const beat = page.match(/\.cg-film\[data-state="tell"\] \.cg-film-lit \{[^}]*throb ([\d.]+)s/);
  assert.ok(beat && 1 / Number(beat[1]) <= 4, 'four times a second at the most');
});

test('what was carried out of chapter 1 is said by name and number, and nothing is said of nothing', () => {
  try {
    setLanguage('zh');
    assert.equal(giftOf({ guns: [], grenades: 0, boxes: 0 }), '');
    assert.equal(giftOf({ guns: ['rifle'], grenades: 4, boxes: 0 }), `${stringTables().zh['common.weapon.rifle']}、手雷 4`);
    setLanguage('en');
    assert.equal(giftOf({ guns: ['rifle', 'sniper'], grenades: 0, boxes: 2 }), `${stringTables().en['common.weapon.rifle']}, ${stringTables().en['common.weapon.sniper']}, 2 medkits`);
    assert.equal(giftOf({ guns: [], grenades: 1, boxes: 1 }), '1 grenade, 1 medkit');
  } finally { setLanguage('zh'); }
});

test('a start says one thing: the other chapter\'s place that is still there, or else what was carried here', () => {
  const added = { guns: ['rifle'], grenades: 0, boxes: 0 };
  const nothing = { guns: [], grenades: 0, boxes: 0 };
  assert.equal(startNotice(null, null), null);
  assert.equal(startNotice(null, nothing), null, 'nothing is said of nothing');
  assert.equal(startNotice(null, added).key, 'campaign.toast.c2.carry');
  assert.deepEqual(startNotice(null, added).args(), { what: giftOf(added) });
  const both = startNotice({ chapter: 'c1', place: 'yard' }, added);
  assert.equal(both.key, 'campaign.toast.otherKept', 'what can still be lost goes first, and alone');
  assert.deepEqual(both.args(), { chapter: stringTables().zh['campaign.chapter.c1'] });
});

test('the result\'s row for the audience: none is a record with a name; a number stands beside the best of the runs before it, by that name too, or is the fewest yet; where the run does not know it there is no row', () => {
  const t = stringTables().zh;
  const bare = (n, turned) => ({ none: false, turned, key: '', args: null });
  for (const n of [undefined, null, -1, 1.5, '3', NaN]) assert.equal(audienceOf(n, 3), null, String(n));
  for (const fewest of [undefined, null, 0, 7]) assert.deepEqual(audienceOf(0, fewest), { none: true, turned: 0, key: '', args: null });
  for (const none of [null, undefined]) assert.deepEqual(audienceOf(3, none), { ...bare(3, 3), key: 'campaign.result.c2.disturbed.fewer' }, 'the first number there is: what it is good for');
  assert.deepEqual(audienceOf(3, 3), bare(3, 3), 'as many as at the best');
  assert.deepEqual(audienceOf(3, 9), { ...bare(3, 3), key: 'campaign.result.c2.disturbed.fewest' });
  setLanguage('zh');
  assert.deepEqual(audienceOf(128, 12), { ...bare(128, 5), key: 'campaign.result.c2.disturbed.best', args: { what: t['campaign.result.c2.disturbed.count'].replace('{n}', '12') } }, 'no more heads turn than there are');
  assert.deepEqual(audienceOf(1, 0), { ...bare(1, 1), key: 'campaign.result.c2.disturbed.best', args: { what: t['campaign.result.c2.disturbed.full'] } });
});

test('a generator that catches by itself is told so in a line of the lane, also to whoever walks alone; one that somebody has filled as it was', () => {
  const hud = fs.readFileSync(new URL('../src/hud.js', import.meta.url), 'utf8');
  assert.match(hud, /case 'power': say\(e\.by === 'itself' \? 'campaign\.toast\.c2\.powerItself' : 'campaign\.toast\.c2\.power', /);
});

test('the film\'s words: every first-time line of it has a sentence on every page, and none is worded for keys or thumbs alone', () => {
  const tables = stringTables();
  for (const id of FILM_COACH) {
    for (const touch of [true, false]) for (const squad of [true, false]) {
      const key = coachKey(id, touch, squad);
      assert.equal(key, `campaign.coach.${id}`);
      for (const lang of ['zh', 'en']) assert.ok(tables[lang][key], `${lang} ${key}`);
    }
  }
});
