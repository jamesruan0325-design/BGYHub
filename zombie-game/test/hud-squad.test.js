// The companions on the screen (src/hud.js; design 4.6, owner's decisions H-7 and H-10): what a plate
// shows of a companion, where a trouble arc stands, how the prompt names a companion, what the view of a
// player who is down says of them, which lamps of the result are lit, and how many rows the notice lane
// may hold. The rules are the HUD's own functions; the page itself is measured by tools/hudfit.mjs and
// played by tools/smoke.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { CONFIG } from '../src/config.js';
import { setLanguage, getLanguage, stringTables } from '../src/i18n.js';
import { SPEAKERS } from '../src/campaign/squadtalk.js';
import {
  SQUAD_MARKS, SQUAD_ORDER, SQUAD_MARK_KEY, TROUBLE_REACH, plateOf, helperOf, bearingOf, troubleDeg, promptOnMate, downWord, lampsOf, laneLimit, squadMarkup,
  helpStands, comingMetres, marksHit, boxWaits, markOf, coachKey, coachParams, leftLine, END_WORDS, PICK_CHAPTERS,
} from '../src/hud.js';

const H = CONFIG.campaign.squadHud;
const MAX = CONFIG.player.maxHealth;
const mate = (id, more = {}) => ({ id, x: 0, z: 0, yaw: 0, health: MAX, down: false, dead: false, downs: 0, bar: 0, barMax: 30, boxes: 0, slot: 0, doing: 'follow', coming: null, ...more });
const you = (more = {}) => mate('you', more);
const page = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');

test('each companion has a shape of their own, and the plates stand in the speakers\' order', () => {
  assert.deepEqual(SQUAD_ORDER, ['zhou', 'hui', 'shitou']);
  assert.deepEqual(SQUAD_ORDER, SPEAKERS);
  assert.deepEqual(SQUAD_MARKS, { zhou: { shape: 'square' }, hui: { shape: 'tri' }, shitou: { shape: 'dot' } });
  assert.equal(new Set(SQUAD_ORDER.map((id) => SQUAD_MARKS[id].shape)).size, 3);
});

test('the character on a plate is the page\'s: the character of the name in Chinese, the initial in English (I-5)', () => {
  const was = getLanguage();
  try {
    setLanguage('zh');
    assert.deepEqual(SQUAD_ORDER.map(markOf), ['周', '慧', '石']);
    setLanguage('en');
    assert.deepEqual(SQUAD_ORDER.map(markOf), ['Z', 'H', 'S']);
    assert.equal(markOf('you'), '', 'the player has no plate');
    assert.equal(markOf('nobody'), '');
  } finally { setLanguage(was); }
  // One place decides it: the string tables, under one key for each companion, and nothing else in the HUD's source.
  const tables = stringTables();
  for (const lang of ['zh', 'en']) {
    const marks = SQUAD_ORDER.map((id) => tables[lang][SQUAD_MARK_KEY + id]);
    assert.equal(new Set(marks).size, 3, `${lang}: three different marks`);
    for (const mark of marks) assert.equal(Array.from(mark).length, 1, `${lang}: one character, ${mark}`);
    assert.deepEqual(Object.keys(tables[lang]).filter((key) => key.startsWith(SQUAD_MARK_KEY)).sort(), SQUAD_ORDER.map((id) => SQUAD_MARK_KEY + id).sort());
    // The mark is of the name the same page shows: its last character in Chinese, the initial of the given name in English.
    for (const id of SQUAD_ORDER) {
      const name = tables[lang][`campaign.squad.name.${id}`];
      const mark = tables[lang][SQUAD_MARK_KEY + id];
      if (lang === 'zh') assert.ok(name.includes(mark), `${name} has ${mark}`);
      else assert.ok(name.split(/[ -]/).some((word) => word[0] === mark), `${name} has a word that begins with ${mark}`);
    }
  }
  for (const mark of SQUAD_ORDER.map((id) => tables.en[SQUAD_MARK_KEY + id])) assert.match(mark, /^[A-Z]$/, 'no Chinese on the English page');
  const source = fs.readFileSync(new URL('../src/hud.js', import.meta.url), 'utf8');
  assert.ok(!/glyph: '/.test(source) && !/['"`][周慧石]['"`]/.test(source), 'the HUD\'s source holds no character of its own for a plate');
});

test('the colours of the screen are the colours of the figures\' lamps', () => {
  for (const id of SQUAD_ORDER) {
    const found = new RegExp(`--mate-${id}: (#[0-9a-f]{6});`).exec(page);
    assert.ok(found, `index.html has no --mate-${id}`);
    assert.equal(found[1], `#${CONFIG.campaign.squadLook.colours[id].toString(16).padStart(6, '0')}`, id);
  }
});

test('a plate shows health as a bar, and says hurt under the share the configuration names', () => {
  assert.deepEqual(plateOf(mate('zhou'), MAX, H.hurt), { box: false, secs: -1, fill: 1, state: 'up' });
  assert.deepEqual(plateOf(mate('zhou', { health: MAX * 0.75 }), MAX, H.hurt), { box: false, secs: -1, fill: 0.75, state: 'up' });
  assert.equal(plateOf(mate('zhou', { health: MAX * H.hurt }), MAX, H.hurt).state, 'up', 'at the share itself a companion is not yet hurt');
  assert.equal(plateOf(mate('zhou', { health: MAX * H.hurt - 1 }), MAX, H.hurt).state, 'hurt');
  assert.equal(plateOf(mate('zhou', { health: MAX * 2 }), MAX, H.hurt).fill, 1, 'the bar is never longer than its track');
  assert.equal(plateOf(mate('zhou', { health: -5 }), MAX, H.hurt).fill, 0);
  assert.equal(plateOf(mate('zhou'), 0, H.hurt).fill, 0, 'no health to measure by: an empty bar, not a fault');
});

test('a plate shows a dot for a medicine box that is carried', () => {
  assert.equal(plateOf(mate('hui', { boxes: 1 }), MAX, H.hurt).box, true);
  assert.equal(plateOf(mate('hui', { boxes: 2 }), MAX, H.hurt).box, true);
  assert.equal(plateOf(mate('hui', { boxes: 0 }), MAX, H.hurt).box, false);
  assert.equal(plateOf(mate('hui'), MAX, H.hurt).box, false);
});

test('a plate of a companion who is down shows the seconds left, and the bar counts them down', () => {
  const p = plateOf(mate('shitou', { down: true, health: 1, bar: 23.4, barMax: 30 }), MAX, H.hurt);
  assert.equal(p.state, 'down');
  assert.equal(p.secs, 24, 'whole seconds, the one that is running counted');
  assert.ok(Math.abs(p.fill - 23.4 / 30) < 1e-9);
  assert.equal(plateOf(mate('shitou', { down: true, bar: 30, barMax: 30 }), MAX, H.hurt).secs, 30);
  assert.equal(plateOf(mate('shitou', { down: true, bar: 0.2, barMax: 30 }), MAX, H.hurt).secs, 1);
  assert.deepEqual(plateOf(mate('shitou', { down: true, bar: 0, barMax: 30 }), MAX, H.hurt), { box: false, secs: 0, state: 'down', fill: 0 });
  // A snapshot that does not say how long the bar was (the names are the other lane's to fill): the bar is full while seconds are left.
  const bare = plateOf({ id: 'shitou', health: 1, down: true, dead: false, bar: 12 }, MAX, H.hurt);
  assert.equal(bare.fill, 1);
  assert.equal(bare.secs, 12);
  // Health says nothing while a companion is down: the state is 'down', not 'hurt'.
  assert.equal(plateOf(mate('shitou', { down: true, health: MAX, bar: 5 }), MAX, H.hurt).state, 'down');
});

test('a plate of a dead companion is dark: no bar, no seconds, no box', () => {
  assert.deepEqual(plateOf(mate('hui', { dead: true, down: true, health: 40, bar: 9, boxes: 1 }), MAX, H.hurt), { box: false, secs: -1, state: 'dead', fill: 0 });
});

test('a plate is written into the object it is given', () => {
  const out = { state: 'down', fill: 0.3, secs: 7, box: true };
  assert.equal(plateOf(mate('zhou'), MAX, H.hurt, out), out);
  assert.deepEqual(out, { state: 'up', fill: 1, secs: -1, box: false });
});

test('the plate of one who is down names who is on the way to them', () => {
  const squad = [you(), mate('zhou', { down: true, bar: 20 }), mate('hui', { coming: 'zhou' }), mate('shitou')];
  assert.equal(helperOf(squad, 'zhou'), 'hui');
  assert.equal(helperOf(squad, 'shitou'), '');
  // One who is down or dead themselves is not on the way to anybody; nobody is on the way to themselves.
  assert.equal(helperOf([you(), mate('zhou', { down: true }), mate('hui', { coming: 'zhou', down: true }), mate('shitou')], 'zhou'), '');
  assert.equal(helperOf([you(), mate('zhou', { down: true }), mate('hui', { coming: 'zhou', dead: true }), mate('shitou', { coming: 'zhou' })], 'zhou'), 'shitou');
  assert.equal(helperOf([you(), mate('zhou', { down: true, coming: 'zhou' })], 'zhou'), '');
});

test('a trouble arc points to where the companion lies, as the view sees it', () => {
  const S = H.arc.step;
  // Facing up the road (yaw 0 looks to -z): ahead, right, behind, left.
  assert.equal(troubleDeg(0, 0, 0, 0, -10, S, H.arc.near), 0);
  assert.equal(troubleDeg(0, 0, 0, 10, 0, S, H.arc.near), 90);
  assert.equal(troubleDeg(0, 0, 0, 0, 10, S, H.arc.near), 180);
  assert.equal(troubleDeg(0, 0, 0, -10, 0, S, H.arc.near), 270);
  // Turned a quarter to the left (yaw grows to the left), what was ahead is on the right.
  assert.equal(troubleDeg(0, 0, Math.PI / 2, 0, -10, S, H.arc.near), 90);
  assert.equal(troubleDeg(0, 0, Math.PI, 0, -10, S, H.arc.near), 180);
  // From where the player stands, not from the origin.
  assert.equal(troubleDeg(5, -40, 0, 15, -40, S, H.arc.near), 90);
  assert.equal(troubleDeg(5, -40, 0, 5, -60, S, H.arc.near), 0);
  // The same angle as the bearing every other sign of the HUD uses.
  const deg = troubleDeg(3, 7, 0.4, -6, -2, 1, H.arc.near);
  let want = Math.round(bearingOf(-9, -9, 0.4) * 180 / Math.PI);
  if (want < 0) want += 360;
  assert.equal(deg, want);
});

test('a trouble arc turns in steps, stays within a turn, and is not shown beside the companion', () => {
  const S = H.arc.step;
  assert.ok(S >= 1 && Number.isInteger(S));
  for (let i = 0; i < 360; i += 7) {
    const a = i * Math.PI / 180;
    const deg = troubleDeg(0, 0, 0, 20 * Math.sin(a), -20 * Math.cos(a), S, H.arc.near);
    assert.ok(deg >= 0 && deg < 360, `${deg} for ${i}`);
    assert.equal(deg % S, 0);
    const off = Math.abs(((deg - i + 540) % 360) - 180);
    assert.ok(off <= S / 2 + 1e-6, `${deg} for ${i}`);
  }
  assert.equal(troubleDeg(0, 0, 0, -0.01, -30, S, H.arc.near), 0, 'a hair to the left of ahead is ahead, not 360');
  assert.equal(troubleDeg(0, 0, 0, 0, -(H.arc.near - 0.1), S, H.arc.near), null);
  assert.equal(troubleDeg(0, 0, 0, 0, -(H.arc.near + 0.1), S, H.arc.near), 0);
  assert.equal(troubleDeg(2, 2, 1, 2, 2, S, H.arc.near), null);
});

test('the arcs\' ink ends inside the tide\'s, and the tool measures it by the same number', () => {
  assert.ok(TROUBLE_REACH <= 0.78, 'the tide\'s wedges begin at 78 % of its ring');
  const arc = squadMarkup(['zhou']).fx;
  // Every radius the band is drawn with is within the reach.
  const radii = [...arc.matchAll(/A([\d.]+) [\d.]+ 0 0 [01]/g)].map((m) => Number(m[1]));
  assert.ok(radii.length === 2 && Math.max(...radii) <= TROUBLE_REACH * 100, radii.join());
});

test('the prompt on a companion names them, in both languages', () => {
  setLanguage('zh');
  assert.equal(promptOnMate('lift', 'zhou'), '扶起 老周');
  assert.equal(promptOnMate('give', 'hui'), '给 阿慧 用药');
  assert.equal(promptOnMate('lift', 'shitou'), '扶起 石头');
  // The medicine's ring while the box is held for a companion: their name stays through the hold.
  assert.equal(promptOnMate('giving', 'hui'), '给 阿慧 用药中');
  setLanguage('en');
  assert.equal(promptOnMate('giving', 'hui'), 'Treating A-Hui');
  assert.equal(promptOnMate('giving', 'zhou'), 'Treating Lao Zhou');
  assert.equal(promptOnMate('giving', 'you'), '');
  assert.equal(promptOnMate('lift', 'zhou'), 'Lift Lao Zhou');
  assert.equal(promptOnMate('give', 'hui'), 'Medicine for A-Hui');
  assert.equal(promptOnMate('give', 'shitou'), 'Medicine for Shitou');
  // A verb the rules do not have, or somebody who is no companion: nothing, not a key or half a sentence.
  assert.equal(promptOnMate('campaign.use.open', 'zhou'), '');
  assert.equal(promptOnMate('lift', 'you'), '');
  assert.equal(promptOnMate('lift', undefined), '');
  assert.equal(promptOnMate(undefined, 'zhou'), '');
  setLanguage('zh');
});

test('the view of a player who is down says who lifts, who comes, or that nobody can', () => {
  const up = [you({ down: true }), mate('zhou'), mate('hui'), mate('shitou')];
  assert.equal(downWord(up, '', ''), '', 'companions who stand and have not set out: nothing is said');
  assert.equal(downWord(up, 'hui', ''), 'coming');
  assert.equal(downWord(up, 'hui', 'hui'), 'lifting');
  assert.equal(downWord(up, 'zhou', 'hui'), 'lifting', 'a hand on the player comes before one on the way');
  // One who was on the way and went down, or died: they are not coming.
  assert.equal(downWord([you({ down: true }), mate('zhou'), mate('hui', { down: true }), mate('shitou')], 'hui', ''), '');
  assert.equal(downWord([you({ down: true }), mate('zhou'), mate('hui', { dead: true }), mate('shitou')], 'hui', 'hui'), '');
  // Nobody on their feet.
  assert.equal(downWord([you({ down: true }), mate('zhou', { down: true }), mate('hui', { dead: true }), mate('shitou', { down: true })], '', ''), 'nobody');
  assert.equal(downWord([you({ down: true }), mate('zhou', { down: true }), mate('hui', { dead: true }), mate('shitou', { down: true })], 'zhou', 'zhou'), 'nobody');
  assert.equal(downWord([you({ down: true }), mate('zhou', { dead: true })], '', ''), 'nobody');
  // A run of one has no companions to speak of.
  assert.equal(downWord([you({ down: true })], '', ''), '');
  assert.equal(downWord(null, 'hui', 'hui'), '');
  assert.equal(downWord(undefined, '', ''), '');
});

test('the view of a player who is down names no medicine box while a companion stands who can lift', () => {
  // The rules refuse the box then (src/campaign/survivors.js boxTarget: on the ground a box is for nobody
  // unless nobody is left to lift): the view must not say "hold F, your box gets you up".
  assert.equal(helpStands([you({ down: true }), mate('zhou'), mate('hui'), mate('shitou')]), true);
  assert.equal(helpStands([you({ down: true }), mate('zhou', { down: true }), mate('hui', { dead: true }), mate('shitou')]), true, 'one is enough');
  assert.equal(helpStands([you({ down: true }), mate('zhou', { down: true }), mate('hui', { dead: true }), mate('shitou', { down: true })]), false, 'nobody stands: the box is the way up again');
  assert.equal(helpStands([you({ down: true })]), false, 'a run of one: the box, as it always was');
  assert.equal(helpStands([you()]), false);
  assert.equal(helpStands(null), false);
  // The player's own row is never the help.
  assert.equal(helpStands([you(), mate('zhou', { dead: true })]), false);
});

test('the medicine chip shows no key while the box waits: down, a box in the pack, and somebody on their feet', () => {
  const four = [you({ down: true }), mate('zhou'), mate('hui'), mate('shitou')];
  assert.equal(boxWaits({ down: true, boxes: 1 }, four), true);
  assert.equal(boxWaits({ down: true, boxes: 0 }, four), false, 'no box: the chip is dimmed by its own rule');
  assert.equal(boxWaits({ down: false, boxes: 1 }, four), false, 'on the feet the key works');
  assert.equal(boxWaits({ down: true, boxes: 1 }, [you({ down: true }), mate('zhou', { down: true }), mate('hui', { dead: true }), mate('shitou', { dead: true })]), false, 'nobody can come: the box is the way up, and its key is shown');
  assert.equal(boxWaits({ down: true, boxes: 2 }, [you({ down: true })]), false, 'a walk alone: as it always was');
  assert.equal(boxWaits(null, four), false);
  // The page: the key is hidden in its place (the chip keeps its width), by the class the HUD sets.
  assert.match(page, /\.cg-med\.is-waiting \.cg-key \{ visibility: hidden; \}/);
  assert.match(fs.readFileSync(new URL('../src/hud.js', import.meta.url), 'utf8'), /setFlag\(cg\.medWaits, boxWaits\(survivor, cgNow\.squad\)\)/);
});

test('the metres of the one who comes are the fact\'s, and the straight line where the fact knew no way', () => {
  const squad = [you({ down: true }), mate('zhou', { x: 3, z: 4 }), mate('hui', { x: 0, z: -20.4 }), mate('shitou')];
  assert.equal(comingMetres(6.4, squad, 'zhou', 0, 0), 6);
  assert.equal(comingMetres(28.5, squad, 'zhou', 0, 0), 29);
  assert.equal(comingMetres(0.2, squad, 'zhou', 0, 0), 1, 'never "0 m": they are not there yet');
  assert.equal(comingMetres(0, squad, 'zhou', 0, 0), 1);
  // No way known ('campaign:squad:coming' with metres null): not "1 m", but how far they are.
  assert.equal(comingMetres(null, squad, 'zhou', 0, 0), 5);
  assert.equal(comingMetres(null, squad, 'hui', 0, 0), 20);
  assert.equal(comingMetres(undefined, squad, 'hui', 0, -20), 1);
  assert.equal(comingMetres(NaN, squad, 'zhou', 0, 0), 5);
  assert.equal(comingMetres(null, squad, 'nobody', 0, 0), -1);
  assert.equal(comingMetres(null, null, 'zhou', 0, 0), -1);
});

test('the hit marker is the player\'s: a companion\'s round does not light it', () => {
  assert.equal(marksHit({ zombie: {}, damage: 9, killed: false, source: 'squad', weaponId: 'smg' }), false);
  assert.equal(marksHit({ zombie: {}, damage: 9, killed: true, source: 'squad' }), false, 'nor a companion\'s kill');
  assert.equal(marksHit({ zombie: {}, damage: 20, killed: false, source: 'bullet' }), true);
  assert.equal(marksHit({ zombie: {}, damage: 20, killed: false, source: 'explosion' }), true, 'a blast is the released game\'s, as it was');
  assert.equal(marksHit({ zombie: {}, damage: 20 }), true);
  assert.equal(marksHit(null), false);
});

test('the result lights a lamp for each survivor who arrived', () => {
  const squad = [you(), mate('zhou'), mate('hui', { down: true }), mate('shitou', { dead: true })];
  // The result's own word, where it has one.
  assert.deepEqual(lampsOf(squad, ['you', 'hui']), [{ id: 'you', lit: true }, { id: 'zhou', lit: false }, { id: 'hui', lit: true }, { id: 'shitou', lit: false }]);
  assert.deepEqual(lampsOf(squad, []).map((l) => l.lit), [false, false, false, false]);
  // Otherwise whoever is alive and on their feet (H-5: one who is down or dead outside is left behind).
  assert.deepEqual(lampsOf(squad, undefined), [{ id: 'you', lit: true }, { id: 'zhou', lit: true }, { id: 'hui', lit: false }, { id: 'shitou', lit: false }]);
  assert.deepEqual(lampsOf([you(), mate('zhou'), mate('hui'), mate('shitou')]).map((l) => l.lit), [true, true, true, true]);
  // A run of one has no lamps: its result is the prologue's.
  assert.deepEqual(lampsOf([you()], ['you']), []);
  assert.deepEqual(lampsOf(null, ['you']), []);
});

test('the notice lane holds three rows, and two on an upright phone in a campaign run', () => {
  const most = CONFIG.campaign.squad.lines.uprightMax;
  assert.equal(most, 2);
  assert.equal(laneLimit(true, true, true, 3, most), 2);
  assert.equal(laneLimit(true, false, true, 3, most), 3, 'a phone on its side');
  assert.equal(laneLimit(false, true, true, 3, most), 3, 'an upright window with a mouse');
  assert.equal(laneLimit(true, true, false, 3, most), 3, 'the wave game is as it was released');
  assert.equal(laneLimit(true, true, true, 1, most), 1, 'never more than the lane has rows');
});

test('a companion\'s line is gone before the next may be said', () => {
  assert.ok(H.line > 0 && H.line < CONFIG.campaign.squad.lines.every, `${H.line} s against one line every ${CONFIG.campaign.squad.lines.every} s`);
});

test('the companions\' nodes: a plate and an arc each by the agreed names, the character in the page\'s language under its key, and no picture of a face', () => {
  const was = getLanguage();
  let parts;
  try {
    for (const lang of ['en', 'zh']) {
      setLanguage(lang);
      parts = squadMarkup(SQUAD_ORDER);
      for (const id of SQUAD_ORDER) {
        assert.equal(parts.plates.split(`id="cg-mate-${id}"`).length, 2, `one plate for ${id}`);
        assert.equal(parts.fx.split(`id="cg-arc-${id}"`).length, 2, `one arc for ${id}`);
        // The key stands on the node, so that a change of language words it again (localize(), src/i18n.js).
        assert.ok(parts.plates.includes(`<b class="cg-glyph" aria-hidden="true" data-i18n="${SQUAD_MARK_KEY}${id}">${markOf(id)}</b>`), `${lang}: the character of ${id}`);
      }
      assert.ok(!/lang="/.test(parts.plates), `${lang}: the character is the page's own language, and is not marked as another`);
      assert.equal(/[\u4e00-\u9fff]/.test(parts.plates), lang === 'zh', `${lang}: Chinese on the Chinese page only`);
    }
  } finally { setLanguage(was); }
  assert.ok(parts.plates.indexOf('cg-mate-zhou') < parts.plates.indexOf('cg-mate-hui') && parts.plates.indexOf('cg-mate-hui') < parts.plates.indexOf('cg-mate-shitou'));
  assert.equal(parts.plates.split('class="cg-mate ').length, 4);
  assert.equal(parts.fx.split('class="cg-arc ').length, 4);
  assert.ok(parts.down.includes('id="cg-down-mate"'));
  for (const piece of [parts.plates, parts.fx, parts.down]) assert.ok(!/<img|<image|url\(/.test(piece), 'drawn shapes only');
  // Fewer companions, fewer nodes; none, none.
  const two = squadMarkup(['zhou', 'shitou']);
  assert.equal(two.plates.split('class="cg-mate ').length, 3);
  assert.ok(!two.plates.includes('cg-mate-hui') && !two.fx.includes('cg-arc-hui'));
  const none = squadMarkup([]);
  assert.equal(none.fx, '');
  assert.ok(!none.plates.includes('cg-mate-'));
});

// ---- the first-time lines of a run with companions (owner's decision I-5) --------------------------------

test('the medicine box\'s first-time line reads by the run: among four it can be given and gets nobody up; a run of one keeps its sentence', () => {
  const tables = stringTables();
  // A run of one, keys and touch: the prologue's sentence.
  assert.equal(coachKey('box', false, false), 'campaign.coach.box');
  assert.equal(coachKey('box', true, false), 'campaign.coach.touchBox');
  // Among four: the line that names the companion.
  assert.equal(coachKey('box', false, true), 'campaign.coach.squadBox');
  assert.equal(coachKey('box', true, true), 'campaign.coach.squadTouchBox');
  assert.equal(tables.zh['campaign.coach.squadBox'], '药箱只能带一个 · 按住 F 回血 · 对着比你伤得重的队友按住，就给对方用');
  assert.equal(tables.en['campaign.coach.squadBox'], 'One box at a time. Hold F to heal. Aim at a companion worse hurt than you to heal them');
  assert.equal(tables.zh['campaign.coach.squadTouchBox'], '药箱只能带一个 · 按住「药」回血 · 对着比你伤得重的队友按住，就给对方用');
  assert.equal(tables.en['campaign.coach.squadTouchBox'], 'One box at a time. Hold MED to heal. Aim at a companion worse hurt than you to heal them');
  for (const lang of ['zh', 'en']) {
    for (const key of ['campaign.coach.squadBox', 'campaign.coach.squadTouchBox']) assert.ok(!/站起来|gets you up/.test(tables[lang][key]), `${lang} ${key}: among four the box is not what gets the player up`);
    for (const key of ['campaign.coach.box', 'campaign.coach.touchBox']) assert.ok(/站起来|gets you up/.test(tables[lang][key]), `${lang} ${key}: alone it is`);
  }
  // The button a touch page names is the one its layer shows (src/lang/campaign.js, the held buttons; the page
  // sets a button's word in capitals, and so do the sentences that name one).
  assert.ok(tables.zh['campaign.coach.squadTouchBox'].includes(`「${tables.zh['campaign.touch.med']}」`));
  assert.ok(tables.en['campaign.coach.squadTouchBox'].includes(tables.en['campaign.touch.med'].toUpperCase()));
  // Every other line has one sentence for both kinds of run.
  for (const line of ['take', 'cap', 'sleeper', 'saved', 'gate', 'speaker', 'lift', 'down', 'rejoin']) {
    assert.equal(coachKey(line, false, true), coachKey(line, false, false), line);
    assert.equal(coachKey(line, true, true), coachKey(line, true, false), line);
  }
  assert.equal(coachKey('nothing', false, true), '');
});

test('the three first-time lines of a run with companions: their words in both languages, the control by the page, the name by the language', () => {
  const tables = stringTables();
  assert.equal(coachKey('lift', false, true), 'campaign.coach.lift');
  assert.equal(coachKey('lift', true, true), 'campaign.coach.touchLift');
  assert.equal(coachKey('down', false, true), 'campaign.coach.down');
  assert.equal(coachKey('down', true, true), 'campaign.coach.down', 'no control is named: one sentence for both pages');
  assert.equal(coachKey('rejoin', false, true), 'campaign.coach.rejoin');
  assert.equal(coachKey('rejoin', true, true), 'campaign.coach.rejoin');
  assert.equal(tables.zh['campaign.coach.lift'], '队友倒了 · 站到身边别动，或按住 E');
  assert.equal(tables.en['campaign.coach.lift'], 'A companion is down. Stand still beside them, or hold E');
  assert.equal(tables.zh['campaign.coach.touchLift'], '队友倒了 · 站到身边别动，或按住「用」');
  assert.equal(tables.en['campaign.coach.touchLift'], 'A companion is down. Stand still beside them, or hold USE');
  assert.equal(tables.zh['campaign.coach.down'], '倒地了 · 手枪还能打 · 队友会来扶你');
  assert.equal(tables.en['campaign.coach.down'], 'You are down. The pistol still fires. A companion will come');
  assert.equal(tables.zh['campaign.coach.rejoin'], '{name} 没撑住 · 到下一个存档点会归队');
  assert.equal(tables.en['campaign.coach.rejoin'], '{name} is out for now. They rejoin at the next checkpoint');
  // The touch page names the button its layer shows.
  assert.ok(tables.zh['campaign.coach.touchLift'].includes(`「${tables.zh['campaign.touch.use']}」`));
  assert.ok(tables.en['campaign.coach.touchLift'].includes(tables.en['campaign.touch.use'].toUpperCase()));
  // ... and says it as the prompt beside a companion on the ground does.
  assert.ok(tables.en['campaign.coach.touchLift'].endsWith(tables.en['campaign.prompt.touchStill'].replace(/^Stand still, /, '')));
  assert.ok(tables.zh['campaign.coach.touchLift'].endsWith(tables.zh['campaign.prompt.touchStill'].replace(/^站着别动，/, '')));
  for (const lang of ['zh', 'en']) for (const key of ['campaign.coach.touchLift', 'campaign.coach.squadTouchBox']) assert.ok(!/\b[EF]\b/.test(tables[lang][key]), `${lang} ${key}: no key of a keyboard on a touch page`);
  // The name of the one who died, in the language in use.
  const was = getLanguage();
  try {
    setLanguage('zh');
    assert.deepEqual(coachParams({ who: 'shitou' }), { who: 'shitou', name: '石头' });
    setLanguage('en');
    assert.deepEqual(coachParams({ who: 'hui' }), { who: 'hui', name: 'A-Hui' });
    assert.deepEqual(coachParams({ n: 25 }), { n: 25 }, 'a line with numbers keeps them');
    assert.equal(coachParams(null), null);
  } finally { setLanguage(was); }
});

test('the result of a chapter that ends on the bus names whoever is not on it: one, two or three, and nobody when all are', () => {
  const was = getLanguage();
  try {
    setLanguage('zh');
    assert.deepEqual([leftLine([]), leftLine(undefined), leftLine(['hui']), leftLine(['hui', 'shitou'])], ['', '', '没上车：阿慧', '没上车：阿慧、石头']);
    setLanguage('en');
    assert.equal(leftLine([]), '');
    for (const left of [['zhou'], ['hui'], ['shitou'], ['zhou', 'hui', 'shitou']]) {
      const line = leftLine(left);
      for (const id of SQUAD_ORDER) assert.equal(line.includes(stringTables().en[`campaign.squad.name.${id}`].replace(/ /g, '\u00a0')), left.includes(id), `${line} / ${id}`);
    }
  } finally { setLanguage(was); }
  // And the end screen has the line from there, for every such chapter.
  const hud = fs.readFileSync(new URL('../src/hud.js', import.meta.url), 'utf8');
  assert.match(hud, /else if \(byBus\) \{\s*line = leftLine\(end\.left\);/);
});

test('chapter 2 ends under words of its own, every one of them in both languages; the first keeps its own', () => {
  const was = getLanguage();
  try {
    setLanguage('zh');
    assert.equal(leftLine(['hui'], END_WORDS.c2.left), '没进来：阿慧');
    assert.equal(leftLine([], END_WORDS.c2.left), '');
    setLanguage('en');
    assert.equal(leftLine(['hui', 'shitou'], END_WORDS.c2.left), 'Not inside: A-Hui, Shitou');
  } finally { setLanguage(was); }
  assert.equal('c1' in END_WORDS, false);
  for (const lang of ['zh', 'en']) for (const key of [END_WORDS.c2.word, END_WORDS.c2.lamps, END_WORDS.c2.left]) assert.ok(stringTables()[lang][key], `${lang}: ${key}`);
});

test('the title\'s switch has a half for every chapter there is, in their order, each with its two lines, and one word on what it is', async () => {
  const levels = fs.readFileSync(new URL('../src/campaign/index.js', import.meta.url), 'utf8');
  const list = /export const CHAPTERS = \{([\s\S]*?)\n\};/.exec(levels)[1];
  assert.deepEqual([...list.matchAll(/^ {2}(?:get )?(c\d+)/gm)].map((m) => m[1]), PICK_CHAPTERS);
  for (const table of Object.values(stringTables())) {
    assert.ok(table['campaign.title.pick']);
    PICK_CHAPTERS.forEach((id, i) => {
      assert.ok(table[`campaign.title.pick.${id}`].endsWith(table[`campaign.chapter.${id}`]), id);
      const [about, done] = i === 0 ? ['campaign.squad.title.aboutBus', 'campaign.squad.title.doneBus'] : [`campaign.squad.title.${id}.about`, `campaign.squad.title.${id}.done`];
      for (const key of [about, done]) assert.ok(table[key].includes(table[`campaign.chapter.${id}`]), key);
      assert.match(table[done], /\{n\}.*\{time\}/);
    });
  }
});
