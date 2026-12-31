// Every fact of the companions against those who read it (brief 9.3). A fact has two sides: the
// code that sends it with its fields, and the code that reads some of them. This file holds the
// agreed fields once (FACTS), reads both sides out of the sources, and fails when either side
// names a field the other does not: a field renamed where it is sent leaves a reader reading
// nothing, one renamed where it is read does the same, and neither shows in a run (a missing
// field is `undefined`, and the screen says "1 m", or nothing).
//
//   senders    every `emit('campaign:squad:<fact>', {...})` in src/ sends exactly the agreed fields
//   readers    every listener of such a fact in src/ and in the harness reads agreed fields only,
//              and the listeners are the ones listed here (READERS): a new reader is added to
//              the list, with what it reads
//   in play    the real payloads of a scene (a companion hurt, down, come to, lifted, dead; a shot,
//              a reload, a line, the thing in reach) carry the agreed fields, so that what this
//              file reads out of the sources is what is sent
//   the rows   `snapshot().squad[i]` carries what the brief names, and the HUD reads nothing of
//              a row that a row does not have
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { CONFIG } from '../src/config.js';
import { stage, noLead, NORTH } from '../tools/lib/squad-stage.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const read = (file) => readFileSync(ROOT + file, 'utf8');
const S = CONFIG.campaign.squad;
const PREFIX = 'campaign:squad:';

/** The agreed fields of each fact: the brief's (9.3), and what the code sends beside them (`more`). */
const FACTS = {
  fire:   { brief: ['who', 'gun', 'shots'], more: ['index', 'target', 'x', 'y', 'z'] },
  reload: { brief: ['who', 'gun', 'seconds', 'pressed'], more: ['index', 'x', 'y', 'z'] },
  hurt:   { brief: ['who', 'amount', 'health'], more: [] },
  down:   { brief: ['who', 'count', 'bar', 'x', 'z'], more: [] },
  lift:   { brief: ['phase', 'by', 'whom', 'seconds'], more: [] },
  give:   { brief: ['by', 'whom', 'health'], more: [] },
  heal:   { brief: ['who', 'health'], more: [] },
  take:   { brief: ['who', 'kind', 'spot'], more: [] },
  dead:   { brief: ['who', 'x', 'z'], more: [] },
  back:   { brief: ['who', 'health', 'at'], more: [] },
  coming: { brief: ['who', 'whom', 'metres'], more: [] },
  say:    { brief: ['who', 'key'], more: ['about'] },
  // Not of 9.3: a companion put somewhere (the bodies' own fact), read by the harness.
  placed: { brief: [], more: ['who', 'why', 'x', 'z', 'metres', 'from'] },
  // Not of 9.3: a blow took seconds back from a lift that goes on (10.2, I-1), read by the HUD's ring and the harness.
  setback: { brief: [], more: ['by', 'whom', 'seconds', 'at', 'back'] },
};
const fieldsOf = (fact) => [...FACTS[fact].brief, ...FACTS[fact].more].sort();

/** Who reads which fact, and which of its fields (file: {fact: [fields]}). */
const READERS = {
  'src/hud.js': { coming: ['metres', 'who', 'whom'], lift: ['by', 'phase', 'seconds', 'whom'], say: ['about', 'key', 'who'], setback: ['at', 'by', 'whom'] },
  'src/campaign/squadtalk.js': { reload: ['pressed', 'who'], down: ['who'], dead: [], coming: ['metres', 'who', 'whom'], lift: ['by', 'phase', 'whom'], give: ['by', 'whom'] },
  'src/campaign/squadblip.js': { say: ['who'] },
  'src/campaign/coach.js': { down: ['who'], dead: ['who'], lift: ['by', 'phase'] },
  'src/campaign/sound.js': { reload: ['index'], say: ['who'] },
  'src/campaign/road.js': { fire: ['x', 'z'] },
  'tools/campaign-sim.mjs': {
    hurt: ['amount', 'who'], fire: ['target', 'who'], down: ['who', 'x', 'z'], dead: ['who'], back: ['who'], heal: ['who'], take: ['who'], give: ['by', 'whom'],
    lift: ['by', 'phase', 'whom'], placed: ['who', 'why', 'x', 'z'], setback: ['by', 'whom'],
  },
};

/**
 * A listener that hands its payload on whole, and what is read of it where it goes: the sound of a
 * reload is played at the payload as a place (src/audio.js locate(pos): x, y, z).
 */
const HANDED_ON = { 'src/campaign/sound.js': { reload: ['x', 'y', 'z'] } };

// ---- reading the sources ----------------------------------------------------------------------

/** The text without its comments (strings are kept: a fact's name is one). */
function code(text) {
  let out = '';
  let i = 0;
  let quote = null;
  while (i < text.length) {
    const c = text[i];
    if (quote) {
      out += c;
      if (c === '\\') { out += text[i + 1]; i += 2; continue; }
      if (c === quote) quote = null;
      i += 1;
    } else if (c === '\'' || c === '"' || c === '`') { quote = c; out += c; i += 1; }
    else if (c === '/' && text[i + 1] === '/') { while (i < text.length && text[i] !== '\n') i += 1; }
    else if (c === '/' && text[i + 1] === '*') { i = text.indexOf('*/', i + 2) + 2; }
    else { out += c; i += 1; }
  }
  return out;
}

/** The index of the bracket that closes the one at `open`. */
function closing(text, open) {
  const pairs = { '{': '}', '(': ')', '[': ']' };
  const stack = [];
  for (let i = open; i < text.length; i++) {
    const c = text[i];
    if (pairs[c]) stack.push(pairs[c]);
    else if (c === '}' || c === ')' || c === ']') { assert.equal(c, stack.pop(), `brackets at ${i}`); if (stack.length === 0) return i; }
  }
  throw new Error('no closing bracket');
}

/** The keys of the object literal that begins at `open` (its own, not those of what it holds). */
function keysOf(text, open) {
  const end = closing(text, open);
  const keys = [];
  let depth = 0;
  let part = '';
  const take = () => {
    const m = /^\s*([A-Za-z_$][\w$]*)\s*(:|$)/.exec(part);
    if (part.trim()) { assert.ok(m, `a field that is not a plain name: "${part.trim()}"`); keys.push(m[1]); }
    part = '';
  };
  for (let i = open + 1; i < end; i++) {
    const c = text[i];
    if (c === '{' || c === '(' || c === '[') depth += 1;
    else if (c === '}' || c === ')' || c === ']') depth -= 1;
    if (c === ',' && depth === 0) take(); else part += c;
  }
  take();
  return keys.sort();
}

/** Every place in `text` that sends a fact of the companions: [{fact, keys}]. */
function sent(text) {
  const out = [];
  const re = /\.emit\(\s*'campaign:squad:([a-z]+)'\s*,\s*/g;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const at = m.index + m[0].length;
    assert.equal(text[at], '{', `the fact ${m[1]} is sent with its fields written out where it is sent`);
    out.push({ fact: m[1], keys: keysOf(text, at) });
  }
  return out;
}

/** The fields a function's text reads of its first parameter: {fields, whole} (whole: the payload itself is handed on). */
function readsOf(text, from) {
  // from: the index where the listener begins (after the comma of `on('name', `).
  let i = from;
  const name = /^([A-Za-z_$][\w$]*)\s*\)/.exec(text.slice(i));
  if (name) {
    // A listener by name: its definition is in the same file.
    const def = new RegExp(`function ${name[1]}\\(([\\w$]*)\\)\\s*\\{|const ${name[1]} = \\(([\\w$]*)\\) =>\\s*\\{`).exec(text);
    assert.ok(def, `the listener ${name[1]} is defined in the file`);
    const open = def.index + def[0].length - 1;
    return fieldsRead(text.slice(open, closing(text, open) + 1), def[1] || def[2]);
  }
  const arrow = /^\(?\s*(\{[^}]*\}|[\w$]*)\s*\)?\s*=>\s*/.exec(text.slice(i));
  assert.ok(arrow, `a listener that is a function written there: ${text.slice(i, i + 40)}`);
  assert.ok(!arrow[1].startsWith('{'), 'a listener that takes the payload apart in its head is not read by this test: name the payload');
  i += arrow[0].length;
  let body;
  if (text[i] === '{') body = text.slice(i, closing(text, i) + 1);
  else {
    // An expression: up to the bracket that closes the call.
    let depth = 0;
    let j = i;
    for (; j < text.length; j++) {
      const c = text[j];
      if (c === '(' || c === '{' || c === '[') depth += 1;
      else if (c === ')' || c === '}' || c === ']') { if (depth === 0) break; depth -= 1; }
    }
    body = text.slice(i, j);
  }
  return fieldsRead(body, arrow[1]);
}

function fieldsRead(body, param) {
  if (!param) return { fields: [], whole: false };
  const fields = new Set();
  const re = new RegExp(`(?<![\\w$.])${param.replace('$', '\\$')}\\.([A-Za-z_$][\\w$]*)`, 'g');
  for (let m = re.exec(body); m; m = re.exec(body)) fields.add(m[1]);
  // The payload handed on whole, or taken apart, would be read where this test does not look.
  const bare = new RegExp(`(?<![\\w$.])${param.replace('$', '\\$')}(?![\\w$.])`, 'g');
  let whole = false;
  for (let m = bare.exec(body); m; m = bare.exec(body)) {
    const before = body.slice(Math.max(0, m.index - 2), m.index);
    const after = body.slice(m.index + param.length, m.index + param.length + 4);
    // Asking whether there is one is not reading it: `!e`, `e &&`, `e ||`.
    if (/!$/.test(before) || /^\s*(&&|\|\|)/.test(after)) continue;
    whole = true;
  }
  return { fields: [...fields].sort(), whole };
}

/** Every listener of a fact of the companions in `text`: {fact: {fields, whole}} (two listeners of one fact are joined). */
function heard(text) {
  const out = {};
  const re = /(?:\.on|\bhear)\(\s*'campaign:squad:([a-z]+)'\s*,\s*/g;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const r = readsOf(text, m.index + m[0].length);
    const had = out[m[1]] || { fields: [], whole: false };
    out[m[1]] = { fields: [...new Set([...had.fields, ...r.fields])].sort(), whole: had.whole || r.whole };
  }
  return out;
}

function sources(dir) {
  const out = [];
  for (const entry of readdirSync(ROOT + dir, { withFileTypes: true })) {
    if (entry.isDirectory()) out.push(...sources(`${dir}/${entry.name}`));
    else if (/\.(js|mjs)$/.test(entry.name)) out.push(`${dir}/${entry.name}`);
  }
  return out;
}
const SRC = sources('src');
const { ringLeftAfter } = await import('../src/hud.js');

// ---- the tests ----------------------------------------------------------------------------------

test('reading the sources: an object\'s own fields, a listener\'s reads, a payload handed on whole', () => {
  const text = code('x.emit(\'campaign:squad:down\', { who: idOf(m), count: r.downs, bar, at: { x: 1, z: 2 }, // not: this\n z: f(a, b) });');
  assert.deepEqual(sent(text), [{ fact: 'down', keys: ['at', 'bar', 'count', 'who', 'z'] }]);
  const on = code('events.on(\'campaign:squad:lift\', (e) => { if (!e || e.whom !== YOU) return; a = e.by; });\n'
    + 'hear(\'campaign:squad:give\', (p) => keep(p));\nhear(\'campaign:squad:say\', onSay);\nfunction onSay(p) { if (p && p.who) blip(p.who, p.key); }\n'
    + 'hear(\'campaign:squad:dead\', () => { n += 1; });\nhear(\'campaign:squad:hurt\', (e) => total += e.amount);');
  assert.deepEqual(heard(on), {
    lift: { fields: ['by', 'whom'], whole: false }, give: { fields: [], whole: true }, say: { fields: ['key', 'who'], whole: false },
    dead: { fields: [], whole: false }, hurt: { fields: ['amount'], whole: false },
  });
});

test('senders: every place that sends a fact of the companions sends the agreed fields, all of them and no other', () => {
  const seen = {};
  for (const file of SRC) {
    for (const { fact, keys } of sent(code(read(file)))) {
      assert.ok(FACTS[fact], `${file} sends '${PREFIX}${fact}', which nobody has agreed`);
      assert.deepEqual(keys, fieldsOf(fact), `${file}: the fields of '${PREFIX}${fact}'`);
      (seen[fact] = seen[fact] || new Set()).add(file);
    }
  }
  assert.deepEqual(Object.keys(seen).sort(), Object.keys(FACTS).sort(), 'every agreed fact is sent somewhere');
  // Facts are sent by the code that makes them true: the guns, the rules, the squad; the lines by the talk alone.
  const from = (fact) => [...seen[fact]].sort();
  assert.deepEqual(from('fire'), ['src/campaign/squadguns.js']);
  assert.deepEqual(from('reload'), ['src/campaign/squadguns.js']);
  assert.deepEqual(from('say'), ['src/campaign/squadtalk.js']);
  assert.deepEqual(from('placed'), ['src/campaign/squad.js']);
  for (const fact of ['hurt', 'down', 'lift', 'give', 'heal', 'take', 'dead', 'back', 'coming', 'setback']) assert.deepEqual(from(fact), ['src/campaign/squadlife.js'], fact);
  // The catalogue of events names each of them.
  const catalogue = read('src/events.js');
  for (const fact of Object.keys(FACTS)) assert.ok(catalogue.includes(`${PREFIX}${fact}`), `src/events.js names '${PREFIX}${fact}'`);
});

test('readers: every listener reads agreed fields only, and the listeners are the ones this file lists', () => {
  const found = {};
  for (const file of [...SRC, 'tools/campaign-sim.mjs']) {
    const h = heard(code(read(file)));
    if (Object.keys(h).length === 0) continue;
    found[file] = {};
    for (const fact of Object.keys(h)) {
      assert.ok(FACTS[fact], `${file} listens to '${PREFIX}${fact}', which nobody sends`);
      const on = (HANDED_ON[file] || {})[fact] || null;
      assert.equal(h[fact].whole, on !== null, `${file} hands the payload of '${PREFIX}${fact}' on whole: what is read of it there is listed in HANDED_ON, or not checked`);
      for (const field of [...h[fact].fields, ...(on || [])]) assert.ok(fieldsOf(fact).includes(field), `${file} reads '${field}' of '${PREFIX}${fact}', which is sent as {${fieldsOf(fact).join(', ')}}`);
      found[file][fact] = h[fact].fields;
    }
  }
  assert.deepEqual(found, READERS);
  // Where the reload's payload goes as a place: x, y, z, and nothing else of it.
  const audio = code(read('src/audio.js'));
  const locate = /function locate\((\w+), \w+\) \{/.exec(audio);
  assert.ok(locate, 'src/audio.js locate(pos, def)');
  const open = locate.index + locate[0].length - 1;
  assert.deepEqual(fieldsRead(audio.slice(open, closing(audio, open) + 1), locate[1]).fields, HANDED_ON['src/campaign/sound.js'].reload);
});

test('in play: the payloads of a scene carry the agreed fields', () => noLead(() => {
  const s = stage({ horde: false });
  s.start();
  s.open();
  s.put(0.5, -30, NORTH);
  s.run(2);
  s.ctx.debug.god = false;
  const facts = (fact) => s.of(`${PREFIX}${fact}`);
  const until = (check, max) => { for (let i = 0; i < max * 60 && !check(); i++) s.step(); return check(); };
  const hui = s.mate('hui');
  // An infected that outlasts the scene, behind the squad and out of the player's aim: the guns speak, and one of them changes a magazine.
  const guns = s.squad().guns;
  s.spawnOne('walker', 0.5, -15, { hpMul: 500, speedMul: 0.001 }, { rise: false });
  assert.ok(until(() => facts('fire').length > 0, 6), 'a shot');
  for (let i = 0; i < 3; i++) guns.of(i).mag = 1;
  assert.ok(until(() => facts('reload').length > 0, 6), 'a reload');
  for (const z of [...s.ctx.zombies.list]) s.ctx.zombies.remove(z);
  // Hurt, down, come to, lifted by a companion.
  hui.damage(60, hui.pos, 'acid');
  hui.damage(5000, hui.pos, 'acid');
  // A blow on the one who lifts, one second into the lift: the ring steps back and the lift goes on.
  // (The player stands off, so that the hand on her is a companion's and not their own ring.)
  s.put(hui.pos.x + 5, hui.pos.z - 2, NORTH);
  assert.ok(until(() => facts('lift').some((e) => e.phase === 'start' && e.whom === 'hui' && e.by !== 'you'), S.liftFriendDelay + 12), 'a companion begins to lift a companion');
  s.run(1);
  const lifter = s.mate(facts('lift').at(-1).by);
  lifter.damage(2, lifter.pos, 'acid');
  s.step();
  assert.equal(facts('setback').length, 1, 'the step back is said once');
  assert.deepEqual([facts('setback')[0].by, facts('setback')[0].whom, facts('setback')[0].seconds], [lifter.id, 'hui', CONFIG.campaign.rules.liftTime]);
  assert.ok(until(() => facts('lift').some((e) => e.phase === 'done'), 6), 'a companion lifts a companion');
  assert.ok(!facts('lift').some((e) => e.phase === 'broken'), 'and the blow broke nothing');
  assert.ok(facts('coming').length > 0 && facts('hurt').length > 0 && facts('down').length > 0);
  // Down again (once nothing shields the one who has just stood up), and the bar runs out.
  s.run(CONFIG.campaign.rules.stand.grace + 0.2);
  hui.damage(5000, hui.pos, 'acid');
  s.step();
  assert.equal(hui.downed, true);
  s.campaign.part('survivor').records.find((r) => r.id === 'hui').bar = 0.001;
  assert.ok(until(() => facts('dead').length > 0, 1), 'dead');
  assert.ok(facts('say').length > 0, 'a line was said (the first shutter went up)');
  for (const fact of ['fire', 'reload', 'hurt', 'down', 'coming', 'lift', 'setback', 'dead', 'say']) {
    for (const e of facts(fact)) assert.deepEqual(Object.keys(e).sort(), fieldsOf(fact), `'${PREFIX}${fact}' as it was sent`);
  }
  for (const e of facts('lift')) assert.ok(['start', 'done', 'broken'].includes(e.phase));
  for (const fact of ['fire', 'reload', 'hurt', 'down', 'dead']) for (const e of facts(fact)) assert.ok(['zhou', 'hui', 'shitou'].includes(e.who));

  // The thing in reach is a companion: 'campaign:use' with kind 'mate', who, and the verb.
  const zhou = s.mate('zhou');
  zhou.damage(5000, zhou.pos, 'acid');
  s.put(zhou.pos.x, zhou.pos.z + 1, NORTH);
  s.step();
  s.step();
  const use = s.of('campaign:use').filter((e) => e.kind === 'mate');
  assert.ok(use.length > 0, 'the companion on the ground is the thing in reach');
  assert.deepEqual(Object.keys(use.at(-1)).sort(), ['blocked', 'id', 'kind', 'refused', 'still', 'time', 'verb', 'who']);
  assert.deepEqual([use.at(-1).id, use.at(-1).who, use.at(-1).verb], ['mate:zhou', 'zhou', 'lift']);
  // Its readers: the HUD (id, kind, who) and the touch buttons (id, kind, verb).
  const hud = code(read('src/hud.js'));
  const at = hud.indexOf('events.on(\'campaign:use\', ');
  assert.ok(at > 0);
  assert.deepEqual(readsOf(hud, at + 'events.on(\'campaign:use\', '.length).fields, ['id', 'kind', 'who']);
  const touch = code(read('src/campaign/touch.js'));
  const name = /export function useName\((\w+)\) \{/.exec(touch);
  assert.ok(name);
  const open = name.index + name[0].length - 1;
  assert.deepEqual(fieldsRead(touch.slice(open, closing(touch, open) + 1), name[1]).fields, ['id', 'kind', 'verb']);
}));

test('the HUD\'s ring of "X is lifting you" steps back with the fact: of the lift\'s seconds, those left after a step back to `at`', () => {
  assert.equal(ringLeftAfter(3, 1), 2, '1 s in the ring: 2 s left');
  assert.equal(ringLeftAfter(3, 0), 3, 'back to nothing: all of it left, and no more');
  assert.equal(ringLeftAfter(3, 2.5), 0.5);
  assert.equal(ringLeftAfter(3, 3.4), 0, 'never under nothing left');
  assert.equal(ringLeftAfter(3, -1), 3, 'never more than the whole');
});

test('the rows: snapshot().squad carries what the brief names, and the HUD reads nothing of a row that a row does not have', () => noLead(() => {
  const s = stage({ horde: false });
  s.start();
  s.open();
  s.run(1);
  const rows = s.campaign.snapshot().squad;
  assert.equal(rows.length, 4);
  const keys = Object.keys(rows[1]).sort();
  assert.deepEqual(Object.keys(rows[0]).sort(), keys, 'the player\'s row has the fields of a companion\'s');
  for (const field of ['id', 'x', 'z', 'yaw', 'health', 'down', 'dead', 'downs', 'bar', 'boxes', 'slot', 'doing', 'barMax', 'gun', 'mag', 'reloading', 'target', 'coming']) {
    assert.ok(keys.includes(field), `a row has '${field}'`);
  }
  assert.deepEqual(rows.map((r) => r.id), ['you', 'zhou', 'hui', 'shitou']);
  assert.deepEqual(rows.slice(1).map((r) => r.gun), ['rifle', 'shotgun', 'smg']);
  // What a companion may be doing, as the squad writes it: every word the brief names is one the code can give.
  const squad = code(read('src/campaign/squad.js'));
  const mind = code(read('src/campaign/squadmind.js')) + code(read('src/campaign/squadlife.js')) + squad;
  for (const word of ['fight', 'lift', 'give', 'heal', 'fetch', 'down', 'dead']) assert.ok(new RegExp(`'${word}'`).test(mind), `doing: '${word}'`);
  // The HUD: a row is `m` or `mate` wherever it is read there (the plates, the arcs, the radar, the
  // down view, the lamps). Two names that are not a row's: a match's index, and the strings' own keys.
  const hud = code(read('src/hud.js'));
  const NOT_ROWS = ['index', 'giveHow', 'touchGiveHow'];
  const reads = new Set();
  for (const m of hud.matchAll(/(?<![\w$.'])(?:m|mate|squad\[i\])\.([A-Za-z_$][\w$]*)/g)) if (!NOT_ROWS.includes(m[1])) reads.add(m[1]);
  assert.deepEqual([...reads].sort(), ['aboard', 'bar', 'barMax', 'boxes', 'coming', 'dead', 'down', 'health', 'held', 'id', 'x', 'z'], 'what the HUD reads of a row');
  for (const field of reads) assert.ok(keys.includes(field), `the HUD reads '${field}' of a row, and a row has {${keys.join(', ')}}`);
}));
