// Tests in Node of what is said at the Route 13 bus: the companions' lines from the hand at the door to
// the bus's leaving (src/campaign/squadtalk.js, BUS_LINES), the two first-time lines
// (src/campaign/coach.js, 'bus' and 'board') and the objective of a yard whose driver lies on the ground.
//
// What it pins: every line has all its wordings in both languages; whoever drives speaks in their
// own voice and from the wheel; no try of the starter has the words of the one before it, nor a new
// try of the yard those of the last; no line outlives what it speaks of; the bus waits for a friend by
// name, and nobody says "sit tight" over one who is left behind.
// Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/config.js';
import { stringTables } from '../src/i18n.js';
import { noLead, NORTH } from '../tools/lib/squad-stage.js';
import { yard, hall } from '../tools/lib/yard-stage.js';

const { BUS_LINES, LINES, LINE_KEY, SPEAKERS, wordingOf } = await import('../src/campaign/squadtalk.js');
const { COACH_LINES } = await import('../src/campaign/coach.js');
const B = CONFIG.campaign.bus;
const inYard = (name, scene) => test(name, () => yard(() => noLead(scene)));
const said = (s) => s.of('campaign:squad:say').filter((e) => e.key.startsWith(`${LINE_KEY}bus`)).map((e) => ({ who: e.who, line: e.key.slice(LINE_KEY.length), about: e.about }));
const coached = (s) => s.of('campaign:coach').map((e) => e.id);

/** Who dies for good, before the bus is begun. */
function without(s, ...ids) {
  for (const id of ids) { s.fell(s.mate(id)); s.rec(id).bar = 0.01; }
  s.run(0.3);
  for (const id of ids) assert.equal(s.mate(id).alive, false, `${id} is dead`);
}

// ---- the table ---------------------------------------------------------------------------------------------

test('bus lines: every wording of every line is in both languages, begins with the speaker, names a friend only where one is meant, and is short', () => {
  const tables = stringTables();
  const want = [];
  for (const name of BUS_LINES) {
    const { ways } = LINES[name];
    if (typeof ways === 'number') for (let i = 1; i <= ways; i++) want.push(`${name}.${i}`);
    else for (const who of SPEAKERS) for (let i = 1; i <= ways[who]; i++) want.push(`${name}.${who}.${i}`);
    assert.ok((typeof ways === 'number' ? [ways] : SPEAKERS.map((who) => ways[who])).every((n) => n >= 2), `${name}: at least two wordings a speaker`);
  }
  for (const lang of ['zh', 'en']) {
    const have = Object.keys(tables[lang]).filter((key) => key.startsWith(`${LINE_KEY}bus`)).map((key) => key.slice(LINE_KEY.length));
    assert.deepEqual(have.sort(), [...want].sort(), lang);
    const words = want.map((line) => tables[lang][LINE_KEY + line]);
    assert.equal(new Set(words).size, words.length, `${lang}: no two alike`);
    want.forEach((line, i) => {
      assert.ok(words[i].startsWith(lang === 'zh' ? '{who}：' : '{who}: '), `${lang} ${line}`);
      assert.equal(words[i].includes('{name}'), line.startsWith('busWait'), `${lang} ${line}`);
      // The notice lane takes a line in one row on the narrowest page: with the longest name before it.
      const long = words[i].replace('{who}', 'Lao Zhou').replace('{name}', 'Lao Zhou').length;
      assert.ok(long <= (lang === 'zh' ? 28 : 60), `${lang} ${line}: ${long} characters`);
    });
  }
});

test('bus lines: the four tries of a yard have four wordings, and the next yard has others at the same tries', () => {
  for (const who of SPEAKERS) {
    const first = [0, 1, 2, 3].map((n) => wordingOf('busTry', who, 0, n));
    const next = [0, 1, 2, 3].map((n) => wordingOf('busTry', who, 1, n));
    assert.equal(new Set(first).size, 4, who);
    first.forEach((w, n) => assert.notEqual(w, next[n], `${who}, try ${n + 1}`));
    for (const name of ['busGo', 'busCatch', 'busDoor', 'busSit']) assert.notEqual(wordingOf(name, who, 0, 0), wordingOf(name, who, 1, 0), `${who} ${name}`);
  }
  assert.equal(wordingOf('busTry', 'zhou', 0, 0), '.zhou.1');
  assert.equal(wordingOf('busTry', 'zhou', 1, 0), '.zhou.5', 'the second four are for a second yard');
  assert.equal(wordingOf('busTry', 'zhou', 2, 0), '.zhou.1');
  assert.deepEqual([wordingOf('busWait', 'zhou', 0, 0), wordingOf('busWait', 'zhou', 0, 1)], ['.1', '.2'], 'said again, it is said in other words');
  assert.equal(wordingOf('tide', 'zhou', 3, 2), '', 'a line of the road has one');
});

// ---- in the yard --------------------------------------------------------------------------------------------

inYard('bus lines: from the hand at the door to the way out whoever drives speaks: they go, four tries fail, it catches, the door, sit tight', () => {
  const s = hall().go();
  s.to('open');
  s.run(5);
  s.stand();
  s.use();
  assert.ok(s.until(() => s.ended.length > 0, 10) < Infinity);
  assert.deepEqual(said(s), ['busGo.zhou.1', 'busTry.zhou.1', 'busTry.zhou.2', 'busTry.zhou.3', 'busTry.zhou.4', 'busCatch.zhou.1', 'busDoor.zhou.1', 'busSit.zhou.1']
    .map((line) => ({ who: 'zhou', line, about: null })));
});

inYard('bus lines: what is said of a try is said when it is over: not a word of it while the starter turns, and before the next', () => {
  const s = hall().go();
  s.stand();
  s.use();
  const tries = () => said(s).filter((l) => l.line.startsWith('busTry')).length;
  for (let n = 1; n <= 4; n++) {
    assert.ok(s.until(() => s.bus().n === n, 60) < Infinity);
    s.run(B.tryTime - 0.1);
    assert.equal(tries(), n - 1, `try ${n}: the bus still shakes`);
    s.run(1.2);
    assert.equal(tries(), n, `try ${n}: and now it is known`);
  }
  // The one that catches is no failed one, and has its own word.
  assert.ok(s.until(() => s.bus().caught, 30) < Infinity);
  s.run(4);
  assert.equal(tries(), 4);
});

inYard('bus lines: with the driver of the Route 13 dead the next one drives, and says so in their own words', () => {
  const s = hall().go();
  without(s, 'zhou');
  s.stand();
  s.use();
  assert.ok(s.until(() => s.bus().n === 2, 60) < Infinity);
  s.run(B.tryTime + 1);
  assert.deepEqual(said(s).map((l) => [l.who, l.line]), [['hui', 'busGo.hui.1'], ['hui', 'busTry.hui.1'], ['hui', 'busTry.hui.2']]);
});

inYard('bus lines: when nobody else lives the player turns the key, and nobody speaks', () => {
  const s = hall().go();
  without(s, 'zhou', 'hui', 'shitou');
  s.stand();
  s.use();
  assert.ok(s.until(() => s.bus().state === 'open', 100) < Infinity);
  s.run(3);
  assert.deepEqual(said(s), []);
});

inYard('bus lines: a friend on the ground before the open door: the driver says that the bus waits, by name, again after a while in other words, and no more once they stand', () => {
  const s = hall().go().to('open');
  s.fell(s.mate('hui'));
  s.mate('hui').pos.x = -9; s.mate('hui').pos.z = -309;
  s.rec('hui').bar = 100;
  s.mate('shitou').pos.x = 14;
  const keep = () => { s.mate('shitou').pos.x = 14; s.mate('shitou').pos.z = -309; s.rec('hui').bar = 100; };      // (nobody lifts them)
  for (let i = 0; i < 60 * 9; i++) { keep(); s.step(); }
  const waits = () => said(s).filter((l) => l.line.startsWith('busWait'));
  assert.deepEqual(waits(), [{ who: 'zhou', line: 'busWait.1', about: 'hui' }]);
  assert.ok(!said(s).some((l) => l.line.startsWith('busDoor')), 'nobody says "get on" over somebody on the ground');
  for (let i = 0; i < 60 * (CONFIG.campaign.squadHud.talk.busWait + 4); i++) { keep(); s.step(); }
  assert.deepEqual(waits().map((l) => l.line), ['busWait.1', 'busWait.2']);
  s.mate('hui').downed = false;
  s.rec('hui').down = false;
  s.run(40);
  assert.equal(waits().length, 2);
});

inYard('bus lines: boarding with a friend left on the ground, nobody says "sit tight"', () => {
  const s = hall().go().to('open');
  s.run(5);
  s.fell(s.mate('shitou'));
  s.mate('shitou').pos.x = -13;
  s.rec('shitou').bar = 100;
  s.mate('hui').pos.x = 3; s.mate('hui').pos.z = -309;
  s.put(4.4, -309.4, NORTH);
  s.use();
  assert.ok(s.until(() => s.ended.length > 0, 10) < Infinity);
  assert.deepEqual(s.ended[0].left, ['shitou']);
  assert.ok(!said(s).some((l) => l.line.startsWith('busSit')), JSON.stringify(said(s)));
});

inYard('bus lines: a yard that is begun anew after a lost try has other words from the first to the last', () => {
  const s = hall().go();
  s.stand();
  s.use();
  assert.ok(s.until(() => s.bus().n === 1, 30) < Infinity);
  s.run(4.2);
  const first = said(s).map((l) => l.line);
  assert.deepEqual(first, ['busGo.zhou.1', 'busTry.zhou.1']);
  s.start({ resume: true });
  s.step();
  s.go();
  s.use();
  assert.ok(s.until(() => s.bus().n === 1, 30) < Infinity);
  s.run(4.2);
  assert.deepEqual(said(s).map((l) => l.line).slice(first.length), ['busGo.zhou.2', 'busTry.zhou.5']);
});

// ---- the first-time lines and the objective -------------------------------------------------------------------

inYard('first-time lines: on the way to a bus nobody has started, what it needs; said once', () => {
  assert.ok(COACH_LINES.includes('bus') && COACH_LINES.includes('board'));
  const s = hall().go();
  s.run(12);
  const lines = s.of('campaign:coach').filter((e) => e.id === 'bus');
  assert.equal(lines.length, 1);
  assert.deepEqual(lines[0].args, { n: B.open }, 'with the seconds from the hand to the door');
  s.run(20);
  assert.equal(coached(s).filter((id) => id === 'bus').length, 1);
});

inYard('first-time lines: with the door open, that boarding leaves behind who is down: said when somebody is, and only then', () => {
  const s = hall().go().to('open');
  s.run(8);
  assert.ok(!coached(s).includes('board'), 'nobody is down: nothing to say');
  s.fell(s.mate('hui'));
  s.rec('hui').bar = 100;
  for (let i = 0; i < 60 * 16; i++) { s.rec('hui').bar = 100; s.mate('hui').pos.x = -9; s.mate('hui').pos.z = -309; s.mate('shitou').pos.x = 14; s.mate('shitou').pos.z = -309; s.step(); }
  assert.equal(coached(s).filter((id) => id === 'board').length, 1);
});

inYard('first-time lines: at the open door what boarding costs comes before how a friend is lifted, which gives way to it at once and is said when that has been', () => {
  const s = hall().go().to('open');
  const [hui, shitou] = [s.mate('hui'), s.mate('shitou')];
  // They lie by the door, and nobody else can come to them.
  const keep = (seconds) => { for (let i = 0; i < 60 * seconds; i++) { s.rec('hui').bar = 100; hui.pos.x = 5.2; hui.pos.z = -307.5; shitou.pos.x = 20; shitou.pos.z = -300; s.step(); } };
  assert.ok(!coached(s).includes('lift') && !coached(s).includes('board'));
  s.fell(hui);
  keep(1);
  assert.deepEqual(coached(s).filter((id) => id === 'lift' || id === 'board'), ['board']);
  keep(CONFIG.campaign.coach.show + CONFIG.campaign.coach.gap + 1);
  assert.deepEqual(coached(s).filter((id) => id === 'lift' || id === 'board'), ['board', 'lift']);
});

inYard('first-time lines: one on how a friend is lifted that is up when the door opens gives way to the one on boarding', () => {
  const s = hall().go().to('caught');
  const [hui, shitou] = [s.mate('hui'), s.mate('shitou')];
  const keep = () => { s.rec('hui').bar = 100; hui.pos.x = 5.2; hui.pos.z = -307.5; shitou.pos.x = 20; shitou.pos.z = -300; };
  s.stand();
  s.fell(hui);
  for (let i = 0; i < 60 * 1.5; i++) { keep(); s.step(); }
  const up = () => s.snap().coach.line;
  assert.equal(up(), 'lift');
  while (s.bus().state !== 'open') { keep(); s.step(); }
  for (let i = 0; i < 60 * (CONFIG.campaign.coach.least + CONFIG.campaign.coach.gap + 1) && up() !== 'board'; i++) { keep(); s.step(); if (i > CONFIG.campaign.coach.least * 60) assert.notEqual(up(), 'lift'); }
  assert.equal(up(), 'board');
});

inYard('first-time lines: the one on boarding goes when nobody lies there any more, with time of its own left', () => {
  const s = hall().go().to('open');
  s.stand();
  const [hui, shitou] = [s.mate('hui'), s.mate('shitou')];
  const { least, show } = CONFIG.campaign.coach;
  const keep = () => { hui.pos.x = -9; hui.pos.z = -309; shitou.pos.x = 14; shitou.pos.z = -309; };
  s.fell(hui);
  let shown = 0;
  for (let i = 0; i < 60 * (least + 0.5); i++) { s.rec('hui').bar = 100; keep(); s.step(); if (s.snap().coach.line === 'board') shown += 1 / 60; }
  assert.equal(s.snap().coach.line, 'board');
  assert.ok(shown < show - 1, `it has ${(show - shown).toFixed(1)} s left`);
  hui.downed = false;
  s.rec('hui').down = false;
  for (let i = 0; i < 30; i++) { keep(); s.step(); }
  assert.notEqual(s.snap().coach.line, 'board');
});

inYard('first-time lines: the player who is in the bus is told nothing more: the line that is up goes with the step they are in, and none comes on the way out', () => {
  const s = hall().go().to('open');
  s.stand();
  const hui = s.mate('hui');
  hui.pos.x = -9; hui.pos.z = -309;
  s.fell(hui);
  s.st.use = true;
  const n = () => s.of('campaign:coach').length;
  let last = null;
  for (let i = 0; i < 120 && s.bus().state === 'open'; i++) { last = s.snap().coach.line; s.rec('hui').bar = 100; s.step(); }
  s.st.use = false;
  assert.equal(s.bus().state, 'leaving');
  assert.equal(last, 'board', 'it was up as the hand was on the door');
  const before = n();
  assert.deepEqual([s.snap().coach.line, s.snap().coach.waiting], [null, []]);
  while (s.ended.length === 0) { assert.equal(s.snap().coach.line, null); s.step(); }
  assert.equal(n(), before);
});

test('first-time lines: both have their words in both languages, two short clauses at the most', () => {
  const tables = stringTables();
  for (const lang of ['zh', 'en']) {
    for (const id of ['bus', 'board']) {
      const words = tables[lang][`campaign.coach.${id}`];
      assert.ok(words && words.length <= (lang === 'zh' ? 32 : 92), `${lang} ${id}`);
      assert.ok(words.split(/[·.:：]/).filter((part) => part.trim()).length <= 3, `${lang} ${id}: ${words}`);
    }
    assert.ok(tables[lang]['campaign.coach.bus'].includes('{n}'));
  }
});

inYard('objective: while whoever would drive lies on the ground before a bus nobody has started, it is to lift them, and points at them', () => {
  const s = hall().go();
  s.run(1);
  const goal = () => s.snap().guide;
  assert.equal(goal().id, 'bus');
  s.fell(s.mate('zhou'));
  s.rec('zhou').bar = 100;
  s.mate('zhou').pos.x = -9; s.mate('zhou').pos.z = -309;
  s.step(); s.step();
  assert.equal(s.bus().needs, 'zhou');
  assert.equal(goal().id, 'driver');
  assert.deepEqual(goal().args, { who: 'zhou' });
  assert.equal(goal().target.id, 'mate:zhou');
  s.rec('zhou').bar = 0.01;
  s.run(0.3);
  assert.equal(s.mate('zhou').alive, false);
  assert.equal(goal().id, 'bus', 'dead, the next one drives: the way to the bus again');
});
