// Tests in Node of what the companions say (src/campaign/squadtalk.js), of the two notes before
// a line (src/campaign/squadblip.js) and of the name the touch page's USE button takes for a
// companion in reach (src/campaign/touch.js).
//
// What it pins. The choosing: at most one line every `every` seconds; the same line not again
// within `repeat`; rescue before a special before a tide before small talk, and of two alike the
// older; an occasion that has waited longer than its class keeps it is not said late; a
// companion who is down or dead says nothing, a line that is theirs alone is dropped with them
// and any other is taken by the next on their feet, never by the one it is about. The table:
// twenty-three occasions and twenty-four lines (a box handed over has two wordings, by whether the
// giver has another), every one in both languages with the speaker's name before it, and the
// wordings the owner gave (I-5) word for word. The part in the
// real campaign: every occasion raises its line and nothing else does, from the facts that exist
// today (the first shutter, a tide and its side, the gate, a lull, Standers seen and near, the
// three specials, the player low, the player far away, rounds on the road, everybody inside) and
// from the rules' facts as the brief names them, sent here by the test; nothing while the game
// is not stepped, nothing after the try has ended, nothing in a run of one.
// Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CONFIG } from '../src/config.js';
import { createEvents } from '../src/events.js';
import { createGames } from '../src/games.js';
import { createZombies } from '../src/zombies.js';
import { createPlayer } from '../src/player.js';
import { mulberry32 } from '../src/mathutil.js';
import { stringTables, t, setLanguage, getLanguage } from '../src/i18n.js';
import { BUS_LINES, LINES, LINE_KEY, RANKS, SPEAKERS, createTalk, speakerOf, giveLine } from '../src/campaign/squadtalk.js';
import { blipNotes, blipGain } from '../src/campaign/squadblip.js';
import { useName, healName } from '../src/campaign/touch.js';

// The arena's kit and the drums paint textures on a canvas: in Node one that takes every call.
const paint = new Proxy({}, { get: (o, k) => (k in o ? o[k] : () => paint), set: (o, k, v) => { o[k] = v; return true; } });
if (typeof globalThis.document === 'undefined') {
  globalThis.document = { createElement: () => ({ width: 0, height: 0, style: {}, getContext: () => paint }) };
}
const { createCampaign, PARTS } = await import('../src/campaign/index.js');

const STEP = 1 / 60;
const S = CONFIG.campaign.squad;
const T = CONFIG.campaign.squadHud.talk;
const RULES = { every: S.lines.every, repeat: S.lines.repeat, keep: T.keep };
// (The lines at the bus are in test/campaign-busline.test.js, those before the sheet in test/campaign-filmtalk.test.js.)
const NAMES = Object.keys(LINES).filter((name) => !BUS_LINES.includes(name) && !name.startsWith('c2.'));
const everyone = () => true;
/** Those of the three who can speak when the ones named cannot. */
const without = (...out) => (id) => !out.includes(id);

// ---- the table ------------------------------------------------------------------------------------------

/** The four wordings of a lamp that went out: one occasion, by the side its fuse box is on (test/campaign-snuffer.test.js). */
const LAMP = ['lampAhead', 'lampBehind', 'lampLeft', 'lampRight'];

test('lines: twenty-seven occasions and thirty-one lines, each with a speaker of the three and a class', () => {
  assert.equal(NAMES.length, 31);
  // The one occasion with two wordings: both are the giver's own, of the same class, by the same speaker.
  assert.deepEqual(LINES.giveLast, LINES.give);
  assert.equal(NAMES.filter((name) => name !== 'giveLast' && !LAMP.slice(1).includes(name)).length, 27);
  for (const name of LAMP) assert.deepEqual(LINES[name], LINES.lampAhead);
  assert.deepEqual(SPEAKERS, ['zhou', 'hui', 'shitou']);
  assert.deepEqual(RANKS, ['talk', 'tide', 'special', 'rescue']);
  for (const name of NAMES) {
    assert.ok(SPEAKERS.includes(LINES[name].by), `${name}: said by one of the three`);
    assert.ok(RANKS.includes(LINES[name].rank), `${name}: has a class`);
    assert.ok(T.keep[LINES[name].rank] > 0, `${name}: its class keeps an occasion for a time`);
  }
  // The speakers as the design's table gives them.
  const by = (who) => NAMES.filter((name) => LINES[name].by === who).sort();
  assert.deepEqual(by('zhou'), ['burster', 'far', 'gate', 'gongAlarm', 'lull', 'moleYou', 'open', 'reload', 'thanks', 'tide']);
  assert.deepEqual(by('hui'), ['behind', 'gong', 'hush', 'inside', ...LAMP, 'lifting', 'mateDown', 'moleMate', 'spitter']);
  assert.deepEqual(by('shitou'), ['butcher', 'give', 'giveLast', 'gongSeen', 'hang', 'low', 'mole', 'standers', 'supplies']);
  // The lines that are the speaker's about themselves.
  assert.deepEqual(NAMES.filter((name) => LINES[name].own).sort(), ['give', 'giveLast', 'hang', 'lifting', 'moleYou', 'reload', 'thanks']);
  // The classes: what is a rescue, what a special, what small talk.
  const of = (rank) => NAMES.filter((name) => LINES[name].rank === rank).sort();
  assert.deepEqual(of('rescue'), ['give', 'giveLast', 'hang', 'lifting', 'low', 'mateDown', 'moleMate', 'moleYou', 'thanks']);
  assert.deepEqual(of('special'), ['burster', 'butcher', 'gong', 'gongAlarm', 'gongSeen', ...LAMP, 'mole', 'spitter']);
  assert.deepEqual(of('talk'), ['far', 'inside', 'lull', 'open', 'supplies']);
});

test('lines: both languages have every line, with the speaker\'s name before it', () => {
  const tables = stringTables();
  const was = getLanguage();
  try {
    for (const lang of ['zh', 'en']) {
      const keys = Object.keys(tables[lang]).filter((key) => key.startsWith(LINE_KEY) && !key.startsWith(`${LINE_KEY}bus`) && !key.startsWith(`${LINE_KEY}c2.`));
      assert.deepEqual(keys.map((key) => key.slice(LINE_KEY.length)).sort(), [...NAMES].sort(), `${lang}: the table's lines are the code's`);
      setLanguage(lang);
      for (const name of NAMES) {
        const raw = tables[lang][LINE_KEY + name];
        assert.ok(raw.startsWith(lang === 'zh' ? '{who}：' : '{who}: '), `${lang} ${name}: the speaker's name comes first`);
        assert.equal(raw.includes('{name}'), name === 'mateDown' || name === 'moleMate', `${lang} ${name}: only the line about a companion names one`);
        for (const who of SPEAKERS) {
          const line = t(LINE_KEY + name, { who: t(`campaign.squad.name.${who}`), name: t('campaign.squad.name.zhou') });
          assert.ok(line.startsWith(t(`campaign.squad.name.${who}`)) && !/[{}]/.test(line), `${lang} ${name}: ${line}`);
        }
      }
    }
    setLanguage('zh');
    assert.equal(t(`${LINE_KEY}mateDown`, { who: t('campaign.squad.name.hui'), name: t('campaign.squad.name.zhou') }), '阿慧：老周倒了！');
    assert.equal(t(`${LINE_KEY}open`, { who: t('campaign.squad.name.zhou') }), '老周：跟紧，别走散。');
    setLanguage('en');
    assert.equal(t(`${LINE_KEY}mateDown`, { who: t('campaign.squad.name.hui'), name: t('campaign.squad.name.zhou') }), 'A-Hui: Lao Zhou is down!');
    assert.equal(t(`${LINE_KEY}hang`, { who: t('campaign.squad.name.shitou') }), "Shitou: Hold on, I'm on my way!");
  } finally { setLanguage(was); }
});

test('lines: the wordings the owner gave (I-5) stand word for word, and no line names an infected by a word the screen never shows', () => {
  const tables = stringTables();
  const zh = (name) => tables.zh[LINE_KEY + name];
  const en = (name) => tables.en[LINE_KEY + name];
  assert.deepEqual([zh('reload'), en('reload')], ['{who}：换子弹！', '{who}: Changing magazine!']);
  assert.equal(en('hang'), "{who}: Hold on, I'm on my way!");
  assert.equal(en('standers'), '{who}: Some standing still ahead.');
  assert.equal(en('low'), '{who}: Use your medicine box.');
  assert.deepEqual([zh('burster'), en('burster')], ['{who}：会炸的，别近打！', '{who}: It bursts. Not up close!']);
  assert.deepEqual([zh('butcher'), en('butcher')], ['{who}：大块头！一起打！', '{who}: Big one! Everyone on it!']);
  assert.deepEqual([zh('give'), en('give')], ['{who}：拿着，箱里还有。', "{who}: Take it. There's more in the box."]);
  // The last one: said of the giver's own boxes (another companion may carry one still).
  assert.deepEqual([zh('giveLast'), en('giveLast')], ['{who}：拿着，我就这一个了。', "{who}: Take it. That's my last one."]);
  // The names the design gives the infected are the makers' words: a player has never read them on the screen.
  for (const name of NAMES) {
    assert.ok(!/爆裂者|屠夫|站桩/.test(zh(name)), `zh ${name}: ${zh(name)}`);
    assert.ok(!/Burster|Butcher|Stander/i.test(en(name)), `en ${name}: ${en(name)}`);
  }
});

test('lines: a box handed over is "there\'s more" only while the giver has another', () => {
  assert.equal(giveLine(2), 'give');
  assert.equal(giveLine(1), 'give');
  assert.equal(giveLine(0), 'giveLast');
  assert.equal(giveLine(undefined), 'giveLast', 'where nobody can say what is left, nothing is promised');
});

// ---- who says a line ------------------------------------------------------------------------------------

test('speaker: the design\'s, or the one the occasion names; another takes a line that is not theirs alone', () => {
  assert.equal(speakerOf(LINES.tide, null, null, everyone), 'zhou');
  assert.equal(speakerOf(LINES.reload, 'shitou', null, everyone), 'shitou', 'the one who reloads says so');
  // The design's speaker cannot: the next on their feet, in the order of the three.
  assert.equal(speakerOf(LINES.tide, null, null, without('zhou')), 'hui');
  assert.equal(speakerOf(LINES.tide, null, null, without('zhou', 'hui')), 'shitou');
  assert.equal(speakerOf(LINES.behind, null, null, without('hui')), 'zhou');
  assert.equal(speakerOf(LINES.tide, null, null, () => false), null, 'nobody can: nothing is said');
  // A line that is the speaker's own is dropped with them.
  for (const name of ['reload', 'hang', 'lifting', 'thanks', 'give', 'giveLast']) {
    assert.equal(speakerOf(LINES[name], 'hui', null, without('hui')), null, `${name}: nobody says it for them`);
    assert.equal(speakerOf(LINES[name], 'hui', null, everyone), 'hui');
  }
  // Nobody says of themselves that they are down, and the one who is down does not speak anyway.
  assert.equal(speakerOf(LINES.mateDown, null, 'zhou', without('zhou')), 'hui');
  assert.equal(speakerOf(LINES.mateDown, null, 'hui', without('hui')), 'zhou');
  assert.equal(speakerOf(LINES.mateDown, null, 'hui', everyone), 'zhou', 'the line is never said by the one it is about');
  assert.equal(speakerOf(LINES.mateDown, null, 'zhou', without('zhou', 'hui')), 'shitou');
  assert.equal(speakerOf(LINES.mateDown, null, 'shitou', without('zhou', 'hui', 'shitou')), null);
});

// ---- the choosing ---------------------------------------------------------------------------------------

test('choosing: one line, then none for the length of the gap', () => {
  const talk = createTalk(RULES);
  assert.equal(talk.choose(0, everyone), null, 'nothing waits: nothing is said');
  talk.raise('tide', 10);
  assert.deepEqual(talk.choose(10, everyone), { name: 'tide', who: 'zhou', about: null });
  talk.raise('gate', 10.5);
  assert.equal(talk.choose(10.5, everyone), null);
  assert.equal(talk.choose(10 + RULES.every - 0.01, everyone), null, 'a moment short of the gap');
  assert.deepEqual(talk.choose(10 + RULES.every, everyone), { name: 'gate', who: 'zhou', about: null }, 'at the gap');
  assert.equal(talk.waiting(), 0);
});

test('choosing: the same line is not said again inside the repeat time, and is after it', () => {
  const talk = createTalk(RULES);
  assert.equal(talk.raise('tide', 0), true);
  assert.ok(talk.choose(0, everyone));
  assert.equal(talk.raise('tide', RULES.repeat - 0.01), false, 'not taken: said too lately');
  assert.equal(talk.waiting(), 0);
  assert.equal(talk.choose(RULES.repeat - 0.01, everyone), null);
  assert.equal(talk.raise('tide', RULES.repeat), true);
  assert.deepEqual(talk.choose(RULES.repeat, everyone), { name: 'tide', who: 'zhou', about: null });
  // Another line is free meanwhile.
  assert.equal(talk.raise('behind', RULES.repeat + RULES.every), true);
  assert.equal(talk.choose(RULES.repeat + RULES.every, everyone).name, 'behind');
});

test('choosing: an occasion that waits is not doubled, and takes the newer speaker', () => {
  const talk = createTalk(RULES);
  talk.raise('reload', 0, 'zhou');
  talk.raise('reload', 0.2, 'shitou');
  assert.equal(talk.waiting(), 1);
  assert.deepEqual(talk.choose(0.3, everyone), { name: 'reload', who: 'shitou', about: null });
  assert.equal(talk.raise('nothing', 1), false, 'a line the table does not have is no occasion');
});

test('choosing: rescue before a special before a tide before small talk; of two alike the older', () => {
  const talk = createTalk({ ...RULES, keep: { rescue: 99, special: 99, tide: 99, talk: 99 } });
  const order = [];
  talk.raise('lull', 0);
  talk.raise('supplies', 0.1);
  talk.raise('behind', 0.2);
  talk.raise('tide', 0.3);
  talk.raise('spitter', 0.4);
  talk.raise('burster', 0.5);
  talk.raise('low', 0.6);
  talk.raise('mateDown', 0.7, null, 'zhou');
  for (let now = 1; talk.waiting() > 0 && now < 200; now += RULES.every) order.push(talk.choose(now, everyone).name);
  assert.deepEqual(order, ['low', 'mateDown', 'spitter', 'burster', 'behind', 'tide', 'lull', 'supplies']);
});

test('choosing: an occasion is kept as long as its class says, and no longer', () => {
  for (const rank of RANKS) {
    const name = NAMES.find((n) => LINES[n].rank === rank && !LINES[n].own);
    const kept = createTalk(RULES);
    kept.raise(name, 5);
    assert.equal(kept.choose(5 + T.keep[rank], everyone).name, name, `${rank}: still said at the end of its time`);
    const late = createTalk(RULES);
    late.raise(name, 5);
    assert.equal(late.choose(5 + T.keep[rank] + 0.01, everyone), null, `${rank}: not said late`);
    assert.equal(late.waiting(), 0, 'and it waits no more');
  }
  assert.ok(T.keep.rescue >= T.keep.special && T.keep.special >= T.keep.tide && T.keep.tide >= T.keep.talk);
  // Behind a line that was just said, small talk waits out the gap only if its time allows: it does not.
  assert.ok(T.keep.talk < RULES.every);
  const talk = createTalk(RULES);
  talk.raise('tide', 0);
  talk.raise('lull', 0);
  assert.equal(talk.choose(0, everyone).name, 'tide');
  assert.equal(talk.choose(RULES.every, everyone), null, 'the lull was not worth a line four seconds late');
});

test('choosing: an occasion that says how to tell it still holds is dropped once it does not, said while it does', () => {
  const talk = createTalk(RULES);
  let holds = true;
  const asked = [];
  const still = (w) => { asked.push([w.name, w.who, w.about]); return holds; };
  talk.raise('tide', 10);
  assert.ok(talk.choose(10, everyone));
  // It waits out the gap; while it holds it stays, and it is asked with who and about.
  talk.raise('mateDown', 10.5, null, 'hui', still);
  assert.equal(talk.choose(11, everyone), null);
  assert.equal(talk.waiting(), 1);
  assert.deepEqual(asked.at(-1), ['mateDown', null, 'hui']);
  assert.deepEqual(talk.choose(10 + RULES.every, everyone), { name: 'mateDown', who: 'zhou', about: 'hui' }, 'still so at the gap: said');
  // The same again, and the occasion ends while it waits: gone at the next look, not said at the gap, not counted as said.
  const t = 10 + RULES.every + RULES.repeat + 1;
  talk.raise('tide', t);
  assert.ok(talk.choose(t, everyone));
  talk.raise('mateDown', t + 0.5, null, 'hui', still);
  holds = false;
  assert.equal(talk.choose(t + 1, everyone), null);
  assert.equal(talk.waiting(), 0, 'dropped as soon as it is no longer so');
  holds = true;
  assert.equal(talk.choose(t + RULES.every, everyone), null, 'and not brought back by becoming so again');
  assert.equal(talk.raise('mateDown', t + RULES.every, null, 'hui', still), true, 'a line that was dropped was not said: its occasion may come again at once');
  // An occasion without the question is said as before; one raised again brings its question up to date.
  talk.clear();
  talk.raise('gate', 0);
  talk.raise('gate', 0.1, null, null, () => false);
  assert.equal(talk.choose(0.2, everyone), null, 'the newer question counts');
  assert.equal(talk.waiting(), 0);
});

test('choosing: in a grave moment there is no small talk; what else waits is said, and small talk that outlived its time is not said after', () => {
  const talk = createTalk(RULES);
  talk.raise('lull', 0);
  talk.raise('tide', 0);
  assert.equal(talk.choose(0, everyone, true).name, 'tide');
  talk.raise('supplies', 10);
  assert.equal(talk.choose(10, everyone, true), null);
  assert.equal(talk.choose(10 + T.keep.talk - 0.1, everyone, false).name, 'supplies', 'over in time: said');
  talk.raise('far', 20);
  assert.equal(talk.choose(20, everyone, true), null);
  assert.equal(talk.choose(20 + T.keep.talk + 0.1, everyone, false), null);
  assert.equal(talk.waiting(), 0);
});

test('choosing: the down and the dead are silent', () => {
  // Their own line is dropped; a line that is anybody's is said by the next.
  const talk = createTalk(RULES);
  talk.raise('reload', 0, 'zhou');
  talk.raise('tide', 0);
  assert.deepEqual(talk.choose(0, without('zhou')), { name: 'tide', who: 'hui', about: null });
  assert.equal(talk.choose(RULES.every, without('zhou')), null, '"Reloading!" was theirs alone');
  // The line about the one who is down is said by another, with their name.
  const other = createTalk(RULES);
  other.raise('mateDown', 0, null, 'hui');
  assert.deepEqual(other.choose(0, without('hui')), { name: 'mateDown', who: 'zhou', about: 'hui' });
  // Nobody on their feet: nothing, and the occasion runs out.
  const none = createTalk(RULES);
  none.raise('tide', 0);
  assert.equal(none.choose(0, () => false), null);
  assert.equal(none.choose(T.keep.tide + 1, everyone), null);
  // A line nobody could say does not use up the gap for the next.
  const free = createTalk(RULES);
  free.raise('thanks', 0, 'zhou');
  assert.equal(free.choose(0, without('zhou')), null);
  free.raise('behind', 0.5);
  assert.equal(free.choose(0.5, without('zhou')).name, 'behind');
});

test('choosing: clear() forgets what waits and what was said', () => {
  const talk = createTalk(RULES);
  talk.raise('tide', 0);
  talk.choose(0, everyone);
  talk.raise('lull', 1);
  talk.clear();
  assert.equal(talk.waiting(), 0);
  assert.equal(talk.raise('tide', 1), true, 'the repeat time is forgotten');
  assert.equal(talk.choose(1, everyone).name, 'tide', 'and so is the gap');
});

// ---- the blips and the button's name --------------------------------------------------------------------

test('blips: two notes a speaker, the second higher, low for the first and high for the third', () => {
  const B = CONFIG.campaign.squadHud.blip;
  const first = [];
  for (const who of SPEAKERS) {
    const notes = blipNotes(who);
    assert.equal(notes.length, 2, `${who}: two notes`);
    assert.equal(notes[0].at, 0);
    assert.equal(notes[1].at, B.gap);
    assert.ok(notes[1].hz > notes[0].hz, `${who}: the second is higher`);
    assert.ok(notes.every((n) => n.seconds === B.note && n.seconds > 0));
    first.push(notes[0].hz, notes[1].hz);
  }
  assert.deepEqual(first, [...first].sort((a, b) => a - b), 'the three do not overlap: each begins above the last one\'s second note');
  assert.deepEqual(blipNotes('you'), [], 'the player has none');
  assert.ok(B.gap + B.note < 0.3, 'a blip is over before the line is read');
  // Quiet under the guns, and with the page's volume: silent when muted, the master's curve otherwise.
  assert.ok(B.gain <= 0.1);
  assert.equal(blipGain({ muted: true, volume: 1 }), 0);
  assert.equal(blipGain({ muted: false, volume: 1 }), B.gain);
  assert.equal(blipGain({ muted: false, volume: 0 }), 0);
  assert.ok(Math.abs(blipGain({ volume: 0.25 }) - B.gain * 0.125) < 1e-9);
});

test('touch: a companion on the ground names the USE button, the one the box would go to names the MED button', () => {
  const tables = stringTables();
  assert.equal(useName(null), null);
  assert.equal(useName({ id: null, kind: 'mate', verb: 'lift' }), null, 'nothing in reach');
  assert.equal(useName({ id: 'shutterA', kind: 'chain', verb: 'campaign.use.open' }), 'campaign.use.open', 'a thing keeps its verb');
  assert.equal(useName({ id: 'x', kind: 'chain' }), true);
  assert.equal(useName({ id: 'mate:hui', kind: 'mate', who: 'hui', verb: 'lift' }), 'campaign.squad.touch.lift');
  // USE does not work a gift (the box is given with MED): a button that would do nothing is not put up.
  assert.equal(useName({ id: 'mate:hui', kind: 'mate', who: 'hui', verb: 'give' }), null);
  assert.equal(useName({ id: 'mate:hui', kind: 'mate', who: 'hui', verb: 'wave' }), null, 'a verb USE does not know on a companion: no button');
  assert.equal(useName({ id: 'kick:mole', kind: 'kick', who: 'hui', verb: 'kick' }), 'campaign.squad.touch.kick', 'the Mole that has one is kicked off');
  assert.equal(healName(0, null), false, 'no box, no button');
  assert.equal(healName(0, 'hui'), false);
  assert.equal(healName(1, null), true, 'the player\'s own: the button\'s own name');
  assert.equal(healName(2, 'hui'), 'campaign.squad.touch.give', 'a hold would give the box to a companion: the button says so');
  assert.equal(healName(1, null, true), false, 'on the ground with somebody on their feet the box is refused: the button is not up');
  assert.equal(healName(1, null, false), true);
  for (const lang of ['zh', 'en']) for (const verb of ['lift', 'give', 'kick']) assert.ok(tables[lang][`campaign.squad.touch.${verb}`]);
});

// ---- the part in the real campaign ----------------------------------------------------------------------

const MATERIALS = ['concrete', 'metal', 'wood', 'paint', 'matte', 'glow', 'signGlow', 'signLit', 'signFlicker'];

function storageStandIn() {
  const data = new Map();
  return { getItem: (k) => (data.has(k) ? data.get(k) : null), setItem: (k, v) => { data.set(k, String(v)); }, removeItem: (k) => { data.delete(k); } };
}

/** A page without a page: the campaign registered with every part, the real horde (which creates nothing by itself here), the player's real body. */
function stage() {
  globalThis.window = { localStorage: storageStandIn() };
  const materials = {};
  for (const name of MATERIALS) materials[name] = new THREE.MeshBasicMaterial();
  const shared = { materials, lampCount: 6, moon: new THREE.DirectionalLight(), setLamp() {} };
  const arenaWorld = {
    shared, colliders: [], barrelSpots: [], bounds: { minX: -45, maxX: 45, minZ: -45, maxZ: 45 }, playerStart: { x: 0, z: 0, yaw: 0 },
    setVisible() {}, raycast: () => null,
  };
  const events = createEvents();
  const said = [];
  events.on('campaign:squad:say', (e) => said.push(e));
  // The road's own director runs in this run and would say when it likes that a tide comes or the
  // road is calm. What the part hears of the director here is what a scene sends (send below):
  // the director's own word is kept from the bus, so that a scene holds whatever the pacing is.
  const DIRECTOR = ['campaign:state', 'campaign:tide'];
  const emit = events.emit;
  let sending = false;
  events.emit = (name, payload) => (!sending && DIRECTOR.includes(name) ? undefined : emit.call(events, name, payload));
  const send = (name, payload) => { sending = true; try { events.emit(name, payload); } finally { sending = false; } };
  const rand = mulberry32(1);
  const input = { state: {
    moveX: 0, moveY: 0, lookX: 0, lookY: 0, fire: false, ads: false, sprint: false, use: false, heal: false, jumpPressed: false,
    reloadPressed: false, grenadePressed: false, switchTo: null, switchDelta: 0,
  } };
  const ctx = {
    config: CONFIG, events, scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(75, 16 / 9, 0.05, 300),
    quality: CONFIG.quality.low,
    state: { mode: 'playing' }, debug: { god: true },
    rng: () => rand(),
    world: arenaWorld, nav: { name: 'arena nav' },
    barrels: { name: 'arena barrels', setActive() {}, overlaps: () => false, raycast: () => null, damage() {} },
    pickups: { damageMultiplier: 1, infiniteAmmo: false },
    explode: () => {}, input,
  };
  ctx.arena = { world: arenaWorld, nav: ctx.nav, barrels: ctx.barrels };
  const player = createPlayer(ctx);
  ctx.player = player;
  ctx.zombies = createZombies(ctx);
  ctx.renderer = { capabilities: { getMaxAnisotropy: () => 1 } };
  const spawnOne = ctx.zombies.spawn;
  ctx.zombies.spawn = () => null;                    // the road creates nothing: a scene puts what it wants there
  ctx.endRun = () => {};
  const games = createGames(ctx);
  const campaign = games.register(createCampaign(ctx, PARTS));
  const start = (payload = {}) => { games.enter('campaign'); ctx.zombies.reset(); player.reset(); campaign.enter(payload); };
  const step = (dt = STEP) => { player.update(dt); campaign.step(dt); ctx.zombies.update(dt); };
  const run = (seconds) => { for (let i = 0, n = Math.round(seconds / STEP); i < n; i++) step(); };
  /** The first shutter goes up as the chain raises it: the door moves and the doors' fact is sent, with no `resumed` on it. */
  const open = () => {
    const door = campaign.chapter.level.doors.shutterA;
    campaign.setDoor('shutterA', door.steps);
    events.emit('campaign:door', { id: 'shutterA', kind: 'shutter', step: door.steps, open: true });
    step();
  };
  const mate = (id) => ctx.survivors.find((b) => b.id === id);
  const talk = () => campaign.part('squadtalk');
  /** The gun of the companion `id` (src/campaign/squadguns.js). */
  const gun = (id) => { const guns = campaign.part('squad').guns; for (let i = 0; i < SPEAKERS.length; i++) if (guns.of(i).who === id) return guns.of(i); return null; };
  /** What was said since the last call, as the lines' names. */
  let read = 0;
  const lines = () => { const out = said.slice(read).map((e) => e.key.slice(LINE_KEY.length)); read = said.length; return out; };
  /** Lets the gap and the repeat time pass with nothing on the road, so that the next occasion is free. */
  const rest = () => { run(S.lines.repeat + 1); lines(); };
  return { ctx, events, send, said, player, campaign, start, step, run, open, mate, talk, gun, lines, rest, spawnOne };
}

test('part: a run of four says the first line when the first shutter goes up, as the fact is sent', () => {
  const s = stage();
  s.start();
  s.run(1);
  assert.deepEqual(s.lines(), [], 'nothing before the shutter is up');
  s.open();
  s.run(0.1);
  assert.equal(s.said.length, 1);
  assert.deepEqual(s.said[0], { who: 'zhou', key: 'campaign.squad.line.open', about: null });
  const snap = s.campaign.snapshot().squadtalk;
  assert.equal(snap.lines, 1);
  assert.deepEqual(snap.said, { open: 1 });
});

test('part: the occasions of the road as it is today, each from its own fact', () => {
  const s = stage();
  s.start();
  s.open();
  s.rest();
  // A tide and its side, the gate, a lull: the director's and the gate's own events.
  s.send('campaign:tide', { index: 1, side: 'ahead', seconds: 3 });
  s.run(0.1);
  assert.deepEqual(s.lines(), ['tide']);
  s.rest();
  s.send('campaign:tide', { index: 2, side: 'behind', seconds: 3 });
  s.run(0.1);
  assert.deepEqual(s.lines(), ['behind']);
  s.rest();
  s.events.emit('campaign:gate', { id: 'gate', state: 'step', step: 1 });
  s.run(0.1);
  assert.deepEqual(s.lines(), [], 'a step of the gate is no occasion');
  s.events.emit('campaign:gate', { id: 'gate', state: 'start', remaining: 60 });
  s.run(0.1);
  assert.deepEqual(s.lines(), ['gate']);
  s.rest();
  s.send('campaign:state', { state: 'lull', from: 'tide' });
  s.run(0.1);
  assert.deepEqual(s.lines(), ['lull']);
  s.rest();
  s.send('campaign:state', { state: 'quiet', from: 'lull' });
  s.run(1);
  assert.deepEqual(s.lines(), [], 'a road gone quiet is no occasion');
});

test('part: Standers are called when they can be seen, hushed when near; the specials by their kind', () => {
  const s = stage();
  s.start();
  s.open();
  s.rest();
  const at = (d) => [s.player.pos.x, s.player.pos.z - d];
  // Out of the distance: nothing.
  const far = s.spawnOne('walker', ...at(T.standers + 3), null, { rise: false, dormant: true });
  assert.ok(far && far.dormant);
  s.run(1);
  assert.deepEqual(s.lines(), []);
  // Inside it, in the open: "Standers ahead", once for as long as they stand there.
  far.pos.set(...[at(T.standers - 2)[0], 0, at(T.standers - 2)[1]]);
  s.run(1);
  assert.deepEqual(s.said.at(-1), { who: 'shitou', key: 'campaign.squad.line.standers', about: null });
  assert.deepEqual(s.lines(), ['standers']);
  s.rest();
  assert.deepEqual(s.lines(), [], 'not again while the same ones stand in sight');
  // Near: "Not a sound", and not the other line.
  far.pos.set(at(T.hush - 1)[0], 0, at(T.hush - 1)[1]);
  s.run(1);
  assert.deepEqual(s.lines(), ['hush']);
  s.ctx.zombies.remove(far);
  s.rest();
  // Others further up the road, long after: called once more, and then no more in this try (T.most).
  assert.equal(T.most.standers, 2);
  for (const [n, lines] of [[2, ['standers']], [3, []], [4, []]]) {
    const more = s.spawnOne('walker', ...at(T.standers - 2), null, { rise: false, dormant: true });
    s.run(1);
    assert.deepEqual(s.lines(), lines, `the Standers seen for the ${n}. time`);
    s.ctx.zombies.remove(more);
    s.rest();
  }
  // The three specials, awake, each inside its own distance and not outside it.
  for (const [type, line, within] of [['exploder', 'burster', T.burster], ['brute', 'butcher', T.butcher], ['spitter', 'spitter', T.spitter]]) {
    const z = s.spawnOne(type, ...at(within + 4), null, { rise: false });
    assert.ok(z && !z.dormant, type);
    const hold = (d) => { const p = at(d); for (let i = 0; i < 70; i++) { z.pos.set(p[0], 0, p[1]); s.step(); } };
    hold(within + 4);
    assert.deepEqual(s.lines().filter((name) => name === line), [], `${type}: not from ${within + 4} m`);
    hold(within - 1);
    assert.ok(s.lines().includes(line), `${type}: called from ${within - 1} m`);
    s.ctx.zombies.remove(z);
    s.rest();
  }
  // A walker that is awake is nobody's line.
  const walker = s.spawnOne('walker', ...at(4), null, { rise: false });
  for (let i = 0; i < 90; i++) { walker.pos.set(at(4)[0], 0, at(4)[1]); s.step(); }
  assert.deepEqual(s.lines(), []);
});

test('part: the player low with no tide on and a medicine box of their own, and the player far from everybody', () => {
  const s = stage();
  s.start();
  s.open();
  s.rest();
  const survivor = s.campaign.part('survivor');
  s.player.health = T.low;
  s.run(1);
  assert.deepEqual(s.lines(), [], 'at the mark the player is not low');
  // Low, and no box of their own: nobody tells them to use what they do not carry.
  assert.equal(survivor.boxes, 0);
  s.player.health = T.low - 1;
  s.run(1.5);
  assert.deepEqual(s.lines().filter((name) => name === 'low'), [], 'the player carries no box: the line is not said');
  // They pick one up: now it is said.
  assert.equal(survivor.takeBox(), true);
  s.player.health = T.low - 1;
  s.run(1);
  assert.deepEqual(s.said.at(-1), { who: 'shitou', key: 'campaign.squad.line.low', about: null });
  assert.deepEqual(s.lines(), ['low']);
  s.rest();
  assert.deepEqual(s.lines(), [], 'once for as long as it lasts');
  // Well again and low again while a tide is on: not said; said when the tide is over.
  s.player.health = 100;
  s.run(1);
  s.send('campaign:state', { state: 'tide', from: 'dread' });
  s.player.health = T.low - 5;
  s.run(2);
  assert.deepEqual(s.lines(), []);
  s.send('campaign:state', { state: 'quiet', from: 'tide' });
  s.run(1);
  assert.deepEqual(s.lines(), ['low']);
  s.player.health = 100;
  s.rest();

  // Far away: every companion farther than the mark for the seconds it takes. The player stands up the
  // road and the three are held on it behind them, each step, wherever their legs would take them.
  s.player.pos.set(0, 0, -30);
  const mates = s.ctx.survivors.slice(1);
  const away = (d, seconds) => {
    for (let i = 0, n = Math.round(seconds / STEP); i < n; i++) {
      mates.forEach((b, k) => b.pos.set(k - 1, 0, s.player.pos.z + d));
      s.step();
    }
  };
  away(T.far - 2, T.farFor + 2);
  assert.deepEqual(s.lines(), [], 'inside the mark nobody is far');
  away(T.far + 4, T.farFor - 1);
  assert.deepEqual(s.lines(), [], 'not before the seconds are up');
  away(T.far + 4, 2);
  assert.deepEqual(s.said.at(-1), { who: 'zhou', key: 'campaign.squad.line.far', about: null });
  assert.deepEqual(s.lines(), ['far']);
  // Nobody on their feet is nobody to be far from.
  s.rest();
  away(T.far - 2, 1);
  for (const b of mates) b.downed = true;
  away(T.far + 4, T.farFor + 2);
  assert.deepEqual(s.lines(), []);
});

test('part: rounds on the road are called by the companion who stands at them; everybody inside the last shelter', () => {
  const s = stage();
  s.start();
  s.open();
  s.rest();
  const items = s.campaign.part('items');
  const level = s.campaign.chapter.level;
  // What lies on the first room's tables is the objective's, and nobody calls it, however near they stand.
  assert.ok(items.lying.some((thing) => thing.kind === 'ammo' && thing.gear === true), 'the first room has rounds on a table');
  assert.equal(s.campaign.snapshot().squadtalk.said.supplies, undefined);
  // Rounds that lie on the road: the companion within the distance says so, once for that thing.
  const rounds = items.lying.find((thing) => thing.kind === 'ammo' && thing.gear !== true);
  assert.ok(rounds, 'the road has rounds lying on it when a run begins');
  const hui = s.mate('hui');
  const hold = (x, z, seconds) => { for (let i = 0, n = Math.round(seconds / STEP); i < n; i++) { hui.pos.set(x, 0, z); s.step(); } };
  hold(rounds.x + T.supplies + 3, rounds.z, 1.2);
  assert.deepEqual(s.lines(), [], 'not from beyond the distance');
  hold(rounds.x + T.supplies - 1, rounds.z, 1.2);
  assert.deepEqual(s.said.at(-1), { who: 'hui', key: 'campaign.squad.line.supplies', about: null });
  assert.deepEqual(s.lines(), ['supplies']);
  s.rest();
  hold(rounds.x + 1, rounds.z, 1.2);
  assert.deepEqual(s.lines(), [], 'the same rounds are not called twice');

  // Everybody who lives stands in the last shelter with its shutter up: said once.
  const end = level.zones.find((zone) => zone.id === 'shelterB');
  const cx = (end.minX + end.maxX) / 2;
  const cz = (end.minZ + end.maxZ) / 2;
  const all = s.ctx.survivors;
  const inside = (seconds, out) => {
    for (let i = 0, n = Math.round(seconds / STEP); i < n; i++) {
      all.forEach((b, k) => { if (b === out) b.pos.set(cx, 0, end.maxZ + 6); else b.pos.set(cx + (k - 1.5) * 1.2, 0, cz); b.vel.set(0, 0, 0); });
      s.step();
    }
  };
  // (The four come to the end of the road first, all of them before the shelter: a player who is put
  // 300 m up the road has the companions put after them, wherever that is.)
  for (let i = 0; i < 90; i++) { all.forEach((b, k) => { b.pos.set(cx + (k - 1.5) * 1.2, 0, end.maxZ + 6); b.vel.set(0, 0, 0); }); s.step(); }
  assert.deepEqual(s.lines().filter((name) => name === 'inside'), [], 'nobody is inside yet');
  inside(1.2, s.mate('zhou'));
  assert.deepEqual(s.lines().filter((name) => name === 'inside'), [], 'one of them is still on the road');
  inside(1.2, null);
  assert.deepEqual(s.said.at(-1), { who: 'hui', key: 'campaign.squad.line.inside', about: null });
  assert.equal(s.lines().filter((name) => name === 'inside').length, 1);
  s.rest();
  inside(1.2, null);
  assert.deepEqual(s.lines().filter((name) => name === 'inside'), [], 'once');
});

test('part: the rules\' facts, as the brief names them: reloading, down, coming, lifting, lifted, a box handed over', () => {
  const s = stage();
  s.start();
  s.open();
  s.rest();
  const say = (name, e) => { s.events.emit(name, e); s.run(0.1); const out = s.said.slice(-1)[0]; const names = s.lines(); return names.length ? out : null; };
  // (A fact is sent here by hand; what it says is made so first, as the code that sends it has: a line is
  // said of what is so, see the next test.)
  const magOut = (id, seconds = 2.2) => { s.gun(id).reloading = seconds; };
  assert.equal(say('campaign:squad:reload', { who: 'hui', gun: 'rifle', seconds: 2.2, pressed: false }), null, 'a reload with nobody near is no line');
  assert.equal(say('campaign:squad:reload', { who: 'you', gun: 'pistol', seconds: 1, pressed: true }), null, 'the player\'s reload is no line');
  magOut('hui');
  assert.deepEqual(say('campaign:squad:reload', { who: 'hui', gun: 'rifle', seconds: 2.2, pressed: true }), { who: 'hui', key: 'campaign.squad.line.reload', about: null });
  s.rest();
  s.mate('zhou').downed = true;
  assert.deepEqual(say('campaign:squad:down', { who: 'zhou', count: 1, bar: 30, x: 0, z: 0 }), { who: 'hui', key: 'campaign.squad.line.mateDown', about: 'zhou' });
  s.mate('zhou').downed = false;
  s.rest();
  assert.equal(say('campaign:squad:down', { who: 'you', count: 1, bar: 30, x: 0, z: 0 }), null, 'the player going down is said by the one who comes');
  // Coming: once for a time on the ground, by the one who comes, and from some way off.
  s.player.downed = true;
  s.events.emit('campaign:down', { count: 1, bar: 30 });
  assert.equal(say('campaign:squad:coming', { who: 'hui', whom: 'zhou', metres: 6 }), null, 'coming to a companion: no line to the player');
  assert.deepEqual(say('campaign:squad:coming', { who: 'hui', whom: 'you', metres: 6 }), { who: 'hui', key: 'campaign.squad.line.hang', about: null });
  s.rest();
  assert.equal(say('campaign:squad:coming', { who: 'hui', whom: 'you', metres: 3 }), null, 'said once, however often the metres are sent');
  s.events.emit('campaign:down', { count: 2, bar: 30 });
  assert.equal(T.hangFrom, 3);
  assert.equal(say('campaign:squad:coming', { who: 'shitou', whom: 'you', metres: T.hangFrom - 0.1 }), null, 'from beside the player nobody calls that they are coming');
  assert.deepEqual(say('campaign:squad:coming', { who: 'shitou', whom: 'you', metres: 9 }), { who: 'shitou', key: 'campaign.squad.line.hang', about: null }, 'and again the next time down');
  s.rest();
  s.events.emit('campaign:down', { count: 3, bar: 30 });
  assert.deepEqual(say('campaign:squad:coming', { who: 'zhou', whom: 'you', metres: null }), { who: 'zhou', key: 'campaign.squad.line.hang', about: null }, 'one who knows no way yet has a way to go');
  s.rest();
  assert.deepEqual(say('campaign:squad:lift', { phase: 'start', by: 'hui', whom: 'you', seconds: 3 }), { who: 'hui', key: 'campaign.squad.line.lifting', about: null });
  s.events.emit('campaign:squad:lift', { phase: 'done', by: 'hui', whom: 'you', seconds: 3 });
  s.player.downed = false;
  s.events.emit('campaign:stand', { by: 'lift' });
  s.rest();
  assert.equal(say('campaign:squad:lift', { phase: 'start', by: 'hui', whom: 'zhou', seconds: 3 }), null, 'a companion lifting a companion says nothing to the player');
  assert.equal(say('campaign:squad:lift', { phase: 'broken', by: 'you', whom: 'zhou', seconds: 3 }), null);
  assert.deepEqual(say('campaign:squad:lift', { phase: 'done', by: 'you', whom: 'zhou', seconds: 3 }), { who: 'zhou', key: 'campaign.squad.line.thanks', about: null });
  s.rest();
  assert.equal(say('campaign:squad:give', { by: 'you', whom: 'hui', health: 70 }), null, 'the player handing a box says nothing');
  assert.deepEqual(say('campaign:squad:give', { by: 'shitou', whom: 'you', health: 70 }), { who: 'shitou', key: 'campaign.squad.line.give', about: null });
});

test('part: a box handed over is said by what the giver has left: "there\'s more" with another in the pack, "my last one" with none', () => {
  const s = stage();
  s.start();
  s.open();
  s.rest();
  const say = (name, e) => { s.events.emit(name, e); s.run(0.1); const out = s.said.slice(-1)[0]; const names = s.lines(); return names.length ? out : null; };
  const rec = (id) => s.campaign.part('squad').records().find((r) => r.id === id);
  // The fact comes when the box has left the pack (src/campaign/squadlife.js): the record holds what is left.
  assert.deepEqual([rec('shitou').boxes, rec('hui').boxes, rec('zhou').boxes], [S.boxes.shitou, CONFIG.campaign.bus.boxes.hui, 0]);
  assert.equal(S.boxes.shitou, 2);
  rec('shitou').boxes = 1;
  assert.deepEqual(say('campaign:squad:give', { by: 'shitou', whom: 'you', health: 70 }), { who: 'shitou', key: 'campaign.squad.line.give', about: null }, 'one of two given');
  // The second, a moment later: the other wording, which the repeat time of the first does not hold back.
  s.run(S.lines.every + 0.1);
  s.lines();
  rec('shitou').boxes = 0;
  assert.deepEqual(say('campaign:squad:give', { by: 'shitou', whom: 'you', health: 90 }), { who: 'shitou', key: 'campaign.squad.line.giveLast', about: null }, 'the last of two');
  s.rest();
  // A companion who took one box from the road and gives it: their last.
  rec('hui').boxes = 0;
  assert.deepEqual(say('campaign:squad:give', { by: 'hui', whom: 'you', health: 60 }), { who: 'hui', key: 'campaign.squad.line.giveLast', about: null });
  assert.deepEqual(s.campaign.snapshot().squadtalk.said.give, 1);
  assert.deepEqual(s.campaign.snapshot().squadtalk.said.giveLast, 2);
});

test('part: a line is said of what is so: an occasion that ended while its line waited is not spoken of', () => {
  const s = stage();
  s.start();
  s.open();
  s.rest();
  const tide = (n) => s.send('campaign:tide', { index: n, side: 'ahead', seconds: 3 });
  /** A tide is called first, so that what the scene raises next has to wait out the gap; `then` ends the occasion while it waits. */
  const waits = (n, raise, then) => {
    tide(n);
    s.run(0.1);
    assert.deepEqual(s.lines(), ['tide']);
    raise();
    s.run(1);
    assert.equal(s.talk().snapshot().waiting, 1, 'the line waits for the gap');
    then();
    s.run(S.lines.every + T.keep.rescue);
    const said = s.lines();
    s.rest();
    return said;
  };
  assert.ok(T.keep.rescue > S.lines.every && T.keep.talk < S.lines.every, 'a rescue outlasts the gap, small talk does not');

  // A companion went down and is on their feet again (lifted) before anybody could say so; or is dead.
  const zhou = s.mate('zhou');
  const down = () => { zhou.downed = true; s.events.emit('campaign:squad:down', { who: 'zhou', count: 1, bar: 30, x: 0, z: 0 }); };
  assert.deepEqual(waits(1, down, () => {}), ['mateDown'], 'still on the ground when the gap is over: said, late');
  zhou.downed = false;
  assert.deepEqual(waits(2, down, () => { zhou.downed = false; }), [], '"Lao Zhou is down!" is not said of one who stands again');
  assert.deepEqual(waits(3, down, () => { zhou.alive = false; }), [], 'nor of one who has died');
  zhou.alive = true;
  zhou.downed = false;

  // "Hang on, I'm coming!": the player is up again, or the hand is on them already.
  const youDown = (n) => { s.player.downed = true; s.events.emit('campaign:down', { count: n, bar: 30 }); s.events.emit('campaign:squad:coming', { who: 'hui', whom: 'you', metres: 9 }); };
  const youUp = () => { s.player.downed = false; s.events.emit('campaign:stand', { by: 'lift' }); };
  assert.deepEqual(waits(4, () => youDown(1), () => {}), ['hang']);
  youUp();
  assert.deepEqual(waits(5, () => youDown(2), youUp), [], 'not to a player who stands');
  assert.deepEqual(waits(6, () => youDown(3), () => { s.events.emit('campaign:squad:lift', { phase: 'start', by: 'hui', whom: 'you', seconds: 3 }); }), ['lifting'],
    'with the hand on the player the other line is said, and "I\'m coming" no more');
  youUp();

  // "Up you get. I have you.": the lift was broken, or done.
  const lift = () => { s.player.downed = true; s.events.emit('campaign:down', { count: 1, bar: 30 }); s.events.emit('campaign:squad:lift', { phase: 'start', by: 'hui', whom: 'you', seconds: 3 }); };
  assert.deepEqual(waits(7, lift, () => { s.events.emit('campaign:squad:lift', { phase: 'broken', by: 'hui', whom: 'you', seconds: 3 }); }), [], 'a lift that was broken');
  youUp();
  assert.deepEqual(waits(8, lift, () => { s.events.emit('campaign:squad:lift', { phase: 'done', by: 'hui', whom: 'you', seconds: 3 }); youUp(); }), [], 'a lift that is done');

  // "Reloading!": the magazine is in.
  const reload = () => { s.gun('shitou').reloading = 30; s.events.emit('campaign:squad:reload', { who: 'shitou', gun: 'smg', seconds: 30, pressed: true }); };
  assert.ok(T.keep.tide > S.lines.every, 'a reload\'s line outlasts the gap');
  assert.deepEqual(waits(9, reload, () => {}), ['reload']);
  s.gun('shitou').reloading = 0;
  assert.deepEqual(waits(10, reload, () => { s.gun('shitou').reloading = 0; }), [], 'not with the magazine in');

  // A special that is gone again, the player healed, the next tide on: the flags' lines.
  const at = (d) => [s.player.pos.x, s.player.pos.z - d];
  let spit = null;
  const seen = () => { spit = s.spawnOne('spitter', ...at(T.spitter - 2), { hpMul: 50, speedMul: 0.001 }, { rise: false }); };
  assert.deepEqual(waits(11, seen, () => {}), ['spitter']);
  s.ctx.zombies.remove(spit);
  s.rest();
  assert.deepEqual(waits(12, seen, () => { s.ctx.zombies.remove(spit); }), [], 'not of a Spitter that is dead by then');
});

test('part: "Breathe." is not said into the next tide, nor "You need the medicine box" to a player who has used it', () => {
  // Small talk waits 3 s at the most, less than the gap: it is said at once or not at all. So the gap is
  // made short for this scene, and the time a line is kept long, and the line waits behind another.
  // (Nobody hands the hurt player a box here: the scene is about the line.)
  const every = S.lines.every;
  const keep = T.keep.talk;
  const giveBelow = S.giveBelow;
  S.lines.every = 1;
  T.keep.talk = 6;
  S.giveBelow = 0;
  try {
    const s2 = stage();
    s2.start();
    s2.open();
    s2.run(S.lines.repeat + 1);
    s2.lines();
    const behind = (raise, then) => {
      s2.events.emit('campaign:gate', { id: 'gate', state: 'start', remaining: 60 });
      s2.run(0.05);
      assert.deepEqual(s2.lines(), ['gate']);
      raise();
      s2.run(0.6);
      then();
      s2.run(3);
      const said = s2.lines();
      s2.run(S.lines.repeat + 1);
      s2.lines();
      return said;
    };
    const lull = () => s2.send('campaign:state', { state: 'lull', from: 'tide' });
    assert.deepEqual(behind(lull, () => {}), ['lull']);
    assert.deepEqual(behind(lull, () => s2.send('campaign:state', { state: 'tide', from: 'lull' })), [], 'the lull is over');
    s2.send('campaign:state', { state: 'quiet', from: 'tide' });
    s2.campaign.part('survivor').takeBox();          // the line is for a player who carries a box
    const low = () => { s2.player.health = T.low - 5; };
    assert.deepEqual(behind(low, () => {}), ['low']);
    s2.player.health = 100;
    s2.run(S.lines.repeat + 1);
    assert.deepEqual(behind(low, () => { s2.player.health = 100; }), [], 'healed before the line was free');
  } finally { S.lines.every = every; T.keep.talk = keep; S.giveBelow = giveBelow; }
});

test('part: a companion who is down or dead says nothing, and a rescue goes before a tide', () => {
  const s = stage();
  s.start();
  s.open();
  s.rest();
  // The design's speaker of a tide is down: the next says it.
  s.mate('zhou').downed = true;
  s.send('campaign:tide', { index: 1, side: 'ahead', seconds: 3 });
  s.run(0.1);
  assert.deepEqual(s.said.at(-1), { who: 'hui', key: 'campaign.squad.line.tide', about: null });
  s.lines();
  s.rest();
  // Their own line goes with them.
  s.gun('zhou').reloading = 60;
  s.events.emit('campaign:squad:reload', { who: 'zhou', gun: 'smg', seconds: 60, pressed: true });
  s.run(T.keep.tide + 1);
  assert.deepEqual(s.lines(), []);
  s.mate('zhou').downed = false;
  s.run(1);
  assert.deepEqual(s.lines(), [], 'and it is not said late when they are up again');
  // Dead: the same.
  s.mate('hui').alive = false;
  s.send('campaign:tide', { index: 2, side: 'behind', seconds: 3 });
  s.run(0.1);
  assert.deepEqual(s.said.at(-1), { who: 'zhou', key: 'campaign.squad.line.behind', about: null });
  s.lines();
  s.mate('hui').alive = true;
  s.rest();
  // Two occasions in one step: the rescue is said, the tide four seconds later if it is still worth it.
  s.send('campaign:tide', { index: 3, side: 'ahead', seconds: 3 });
  s.mate('shitou').downed = true;
  s.events.emit('campaign:squad:down', { who: 'shitou', count: 1, bar: 30, x: 0, z: 0 });
  s.run(0.1);
  assert.deepEqual(s.lines(), ['mateDown']);
  s.run(S.lines.every - 0.2);
  assert.deepEqual(s.lines(), [], 'nothing inside the gap');
  s.run(0.3);
  assert.deepEqual(s.lines(), T.keep.tide >= S.lines.every ? ['tide'] : []);
});

test('part: no small talk while somebody lies on the ground, the player or a companion, nor in the 5 s after a companion\'s death', () => {
  assert.equal(T.after, 5);
  const s = stage();
  s.start();
  s.open();
  s.rest();
  const lull = () => { s.send('campaign:state', { state: 'lull', from: 'tide' }); s.run(T.keep.talk + 0.5); s.send('campaign:state', { state: 'quiet', from: 'lull' }); return s.lines(); };
  assert.deepEqual(lull(), ['lull'], 'everybody stands');
  s.rest();
  for (const body of [s.mate('shitou'), s.player]) {
    body.downed = true;
    assert.deepEqual(lull(), [], `${body.id || 'you'} on the ground`);
    body.downed = false;
    s.rest();
  }
  // A death: the second it happens, and up to the 5 s; what threatens is said all the same.
  const dies = () => { s.mate('hui').alive = false; s.events.emit('campaign:squad:dead', { who: 'hui', why: 'bar', x: 0, z: 0 }); };
  dies();
  s.send('campaign:state', { state: 'lull', from: 'tide' });
  s.run(T.after - 0.1);
  assert.deepEqual(s.lines(), []);
  s.send('campaign:tide', { index: 1, side: 'ahead', seconds: 3 });
  s.run(0.1);
  assert.deepEqual(s.lines(), ['tide']);
  s.rest();
  assert.deepEqual(lull(), ['lull'], 'and later it is said again, with one of them dead');
  // A new try begins without the death of the last.
  dies();
  s.start();
  s.open();
  s.run(0.1);
  assert.deepEqual(s.lines(), ['open']);
});

test('part: nothing is said while the game is not stepped, after the try has ended, or in a run of one', () => {
  const s = stage();
  s.start();
  s.open();
  s.rest();
  // Paused: the campaign is not stepped. A fact that arrives waits, and is said when play goes on, if it is still worth it.
  s.send('campaign:tide', { index: 1, side: 'ahead', seconds: 3 });
  assert.deepEqual(s.lines(), [], 'no line without a step');
  s.step();
  assert.deepEqual(s.lines(), ['tide']);
  s.rest();
  // The try is over: nothing more, whatever happens.
  s.campaign.fail();
  s.step();
  s.send('campaign:tide', { index: 2, side: 'behind', seconds: 3 });
  s.events.emit('campaign:squad:down', { who: 'zhou', count: 1, bar: 30, x: 0, z: 0 });
  for (let i = 0; i < 30; i++) s.campaign.step(STEP);
  assert.deepEqual(s.lines(), []);
  assert.equal(s.talk().raise('tide'), false, 'and nothing is taken from outside either');

  // A run of one: no companion, no line, no listener.
  const size = S.size;
  S.size = 1;
  try {
    const one = stage();
    one.start();
    one.open();
    one.send('campaign:tide', { index: 1, side: 'ahead', seconds: 3 });
    one.events.emit('campaign:gate', { id: 'gate', state: 'start', remaining: 60 });
    one.player.health = 5;
    one.run(3);
    assert.deepEqual(one.said, []);
    assert.equal(one.talk().raise('tide'), false);
    assert.deepEqual(one.campaign.snapshot().squadtalk, { lines: 0, said: {}, silence: 0, last: 0, waiting: 0, lane: null });
  } finally { S.size = size; }
});

test('part: a retry starts with nothing said and nothing waiting', () => {
  const s = stage();
  s.start();
  s.open();
  s.run(0.1);
  assert.deepEqual(s.lines(), ['open']);
  s.send('campaign:state', { state: 'lull', from: 'tide' });
  s.start();                      // entered again without being left, as a retry is
  s.run(1);
  assert.deepEqual(s.lines(), [], 'what waited in the last try is not said in this one');
  assert.equal(s.campaign.snapshot().squadtalk.lines, 0);
  s.open();
  s.run(0.1);
  assert.deepEqual(s.lines(), ['open'], 'the repeat time of the last try does not hold the first line back');
});
