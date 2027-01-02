// The campaign's save (src/campaign/save.js), against a stand-in for window.localStorage, through
// the real src/storage.js. What it pins: a checkpoint written and read back is equal, magazines
// and reserves included; damaged or foreign input reads as "no save" and throws nothing; the
// version field decides; and only the key zombie-night:campaign is ever touched. A save of the
// preview (the build that went out before the best time and every try's times down were kept)
// reads with defaults for what it lacks, under the same version. And the guns a start at a stored
// checkpoint gives (resumeGuns in src/campaign/checkpoint.js, owner's decision E-4), as a table:
// the rule adds nothing to what is stored, so a checkpoint is the bytes it was. Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';

/** A stand-in for localStorage that records every key it was asked about. */
function standIn(initial = {}) {
  const data = new Map(Object.entries(initial));
  const touched = new Set();
  return {
    data, touched,
    getItem(k) { touched.add(k); return data.has(k) ? data.get(k) : null; },
    setItem(k, v) { touched.add(k); data.set(k, String(v)); },
    removeItem(k) { touched.add(k); data.delete(k); },
  };
}
const hadWindow = 'window' in globalThis;
const realWindow = globalThis.window;
function withStorage(storage, run) {
  globalThis.window = { localStorage: storage };
  try { return run(); } finally { if (hadWindow) globalThis.window = realWindow; else delete globalThis.window; }
}

const save = await import('../src/campaign/save.js');
const { saveJSON } = await import('../src/storage.js');
const { resumeGuns } = await import('../src/campaign/checkpoint.js');
const { CONFIG } = await import('../src/config.js');

const KEY = 'zombie-night:campaign';
const BEST = '{"score":4936,"wave":7}';
const SETTINGS = '{"lang":"zh","quality":"low"}';

/** A checkpoint as the game writes one at the market's north door. */
function checkpoint() {
  return {
    chapter: 'c1-oldstreet', id: 'market', time: 187.25,
    draws: { guns: ['smg', 'rifle', 'sniper'], standers: ['walker', null, 'runner', null, 'walker'], items: ['box', 'ammo', null, 'grenade', 'box'] },
    survivors: [{ id: 'human', health: 61, downs: 2, boxes: 1, dead: false }],
    weapons: {
      current: 'smg', grenades: 3,
      guns: [{ id: 'pistol', mag: 7, reserve: null }, { id: 'smg', mag: 23, reserve: 148 }, { id: 'rifle', mag: 0, reserve: 60 }],
    },
    taken: [0, 1, 4],
    doors: { shutterA: 1, gate: 0 },
    tally: { downs: 3, retries: 1, downsAll: 5 },
  };
}

test('the key is the prefix of src/storage.js and the name "campaign"', () => {
  const storage = standIn();
  withStorage(storage, () => saveJSON(save.SAVE_NAME, 1));
  assert.deepEqual([...storage.data.keys()], [save.SAVE_KEY]);
  assert.equal(save.SAVE_KEY, KEY);
});

test('a checkpoint written and read back is equal, magazines and reserves included', () => {
  const storage = standIn();
  withStorage(storage, () => {
    const written = save.writeCheckpoint(checkpoint());
    assert.ok(written, 'the checkpoint was written');
    const back = save.readCheckpoint();
    assert.deepEqual(back, checkpoint());
    assert.equal(back.weapons.guns[1].mag, 23);
    assert.equal(back.weapons.guns[1].reserve, 148);
    assert.equal(back.weapons.guns[0].reserve, null, 'the pistol keeps its endless reserve as null');
    assert.equal(back.weapons.grenades, 3);
    assert.deepEqual(save.readSave(), { v: 1, chapters: {}, checkpoint: checkpoint(), taught: [] });
  });
  // What lies in storage is one JSON value, under 4 kB (design section 9).
  const raw = storage.data.get(KEY);
  assert.deepEqual(JSON.parse(raw).checkpoint, checkpoint());
  assert.ok(raw.length < 4096, `${raw.length} bytes`);
});

test('a checkpoint of the whole first chapter (47 Standers, 14 items, 4 survivors, 6 guns) stays under 4 kB', async () => {
  const { CONFIG } = await import('../src/config.js');
  const c = checkpoint();
  c.draws.standers = Array.from({ length: 47 }, (_, i) => (i % 3 ? 'walker' : 'runner'));
  c.draws.items = Array.from({ length: 14 }, () => 'grenade');
  c.survivors = ['human', 'laozhou', 'xiaoman', 'shitou'].map((id) => ({ id, health: 100, downs: 2, boxes: 2, dead: false }));
  c.weapons.guns = CONFIG.weaponOrder.map((id) => ({ id, mag: 100, reserve: 999 }));
  c.taken = Array.from({ length: 14 }, (_, i) => i);
  const storage = standIn();
  withStorage(storage, () => {
    assert.ok(save.writeCheckpoint(c));
    for (const id of ['chain', 'box', 'down', 'lift', 'gate']) save.markTaught(id);
    save.finishChapter('c0', { lamps: 4, time: 300.5 });
    assert.deepEqual(save.readCheckpoint(), c);
  });
  assert.ok(storage.data.get(KEY).length < 4096, `${storage.data.get(KEY).length} bytes`);
});

test('damaged or foreign input reads as "no save" and never throws', () => {
  const good = JSON.stringify({ v: 1, chapters: {}, checkpoint: checkpoint(), taught: [] });
  const cases = {
    'nothing stored': undefined,
    'an empty string': '',
    'not JSON': '{"v":1,"chapters":',
    'a write cut short': good.slice(0, good.length - 9),
    'the word null': 'null',
    'a number': '42',
    'a string': '"campaign"',
    'a list': '[1,2,3]',
    'another game\'s object': '{"score":4936,"wave":0}',
    'no version': '{"chapters":{},"checkpoint":null,"taught":[]}',
    'a version as text': '{"v":"1","chapters":{},"checkpoint":null,"taught":[]}',
  };
  for (const [name, raw] of Object.entries(cases)) {
    const storage = standIn(raw === undefined ? {} : { [KEY]: raw });
    withStorage(storage, () => {
      assert.equal(save.readSave(), null, name);
      assert.equal(save.readCheckpoint(), null, name);
      assert.equal(save.wasTaught('chain'), false, name);
    });
  }
});

test('a checkpoint is all or nothing: one damaged part drops it and keeps the rest of the save', () => {
  const broken = {
    'health is not a number': (c) => { c.survivors[0].health = 'full'; },
    'health is missing': (c) => { delete c.survivors[0].health; },
    'health is negative': (c) => { c.survivors[0].health = -5; },
    'no survivors': (c) => { c.survivors = []; },
    'survivors is not a list': (c) => { c.survivors = { 0: {} }; },
    'dead is not a flag': (c) => { c.survivors[0].dead = 'no'; },
    'a magazine is a fraction': (c) => { c.weapons.guns[1].mag = 2.5; },
    'a magazine is negative': (c) => { c.weapons.guns[1].mag = -1; },
    'a reserve is text': (c) => { c.weapons.guns[1].reserve = 'many'; },
    'a gun has no id': (c) => { delete c.weapons.guns[2].id; },
    'guns is not a list': (c) => { c.weapons.guns = 'pistol'; },
    'no weapons': (c) => { delete c.weapons; },
    'grenades missing': (c) => { delete c.weapons.grenades; },
    'no draws': (c) => { c.draws = null; },
    'a Stander draw is a number': (c) => { c.draws.standers[0] = 7; },
    'the time is negative': (c) => { c.time = -1; },
    'the time is not finite': (c) => { c.time = 1e999; },
    'no chapter': (c) => { c.chapter = ''; },
    'the checkpoint id is a number': (c) => { c.id = 3; },
    'taken holds a negative index': (c) => { c.taken = [0, -1]; },
    'doors is a list': (c) => { c.doors = ['gate']; },
    'a door step is text': (c) => { c.doors.gate = 'open'; },
    'the tally is a number': (c) => { c.tally = 4; },
    'a count of the tally is negative': (c) => { c.tally.retries = -1; },
    'a count of the tally is missing': (c) => { delete c.tally.downs; },
    'every try\'s times down is text': (c) => { c.tally.downsAll = 'many'; },
    'every try\'s times down is a fraction': (c) => { c.tally.downsAll = 4.5; },
    'a list with a hundred thousand entries': (c) => { c.taken = Array.from({ length: 100000 }, (_, i) => i % 9); },
  };
  for (const [name, damage] of Object.entries(broken)) {
    const c = checkpoint();
    damage(c);
    assert.equal(save.validateCheckpoint(c), null, name);
    const storage = standIn({ [KEY]: JSON.stringify({ v: 1, chapters: { 'c1-oldstreet': { done: true, lamps: 3, time: 281 } }, checkpoint: c, taught: ['chain'] }) });
    withStorage(storage, () => {
      assert.equal(save.readCheckpoint(), null, name);
      assert.deepEqual(save.readSave(), { v: 1, chapters: { 'c1-oldstreet': { done: true, lamps: 3, time: 281, best: 281 } }, checkpoint: null, taught: ['chain'] }, name);
      assert.equal(save.writeCheckpoint(c), null, `${name}: a damaged checkpoint is not written either`);
    });
  }
});

test('fields this build does not know are not carried along', () => {
  const c = { ...checkpoint(), cheat: 'yes' };
  c.survivors[0].godMode = true;
  c.weapons.guns[0].damage = 9999;
  assert.deepEqual(save.validateCheckpoint(c), checkpoint());
  assert.deepEqual(save.validateSave({ v: 1, chapters: {}, checkpoint: null, taught: [], extra: 1 }), { v: 1, chapters: {}, checkpoint: null, taught: [] });
});

test('the version field: only this build\'s version is read', () => {
  assert.equal(save.SAVE_VERSION, 1);
  assert.equal(save.emptySave().v, 1);
  for (const v of [0, 2, 1.5, -1, '1', null, true]) {
    const storage = standIn({ [KEY]: JSON.stringify({ v, chapters: {}, checkpoint: checkpoint(), taught: ['chain'] }) });
    withStorage(storage, () => assert.equal(save.readSave(), null, `v = ${JSON.stringify(v)}`));
  }
  const storage = standIn();
  withStorage(storage, () => {
    save.writeCheckpoint(checkpoint());
    assert.equal(JSON.parse(storage.data.get(KEY)).v, 1);
    assert.equal(save.writeSave({ v: 2, chapters: {}, checkpoint: null, taught: [] }), false, 'a save of another version is not written');
    assert.equal(JSON.parse(storage.data.get(KEY)).v, 1);
  });
});

test('it never touches another key: best and settings stay byte for byte', () => {
  const storage = standIn({ 'zombie-night:best': BEST, 'zombie-night:settings': SETTINGS, 'other-site': 'x' });
  withStorage(storage, () => {
    save.readSave();
    save.writeCheckpoint(checkpoint());
    save.readCheckpoint();
    save.markTaught('chain');
    save.wasTaught('chain');
    save.finishChapter('c1-oldstreet', { lamps: 4, time: 250 });
    save.clearCheckpoint();
    save.writeSave(save.emptySave());
    save.clearSave();
    save.readSave();
  });
  assert.deepEqual([...storage.touched], [KEY]);
  assert.equal(storage.data.get('zombie-night:best'), BEST);
  assert.equal(storage.data.get('zombie-night:settings'), SETTINGS);
  assert.equal(storage.data.get('other-site'), 'x');
});

test('clear removes the key itself, so that storage is as it was before the campaign', () => {
  const storage = standIn({ 'zombie-night:best': BEST });
  withStorage(storage, () => {
    save.writeCheckpoint(checkpoint());
    assert.ok(storage.data.has(KEY));
    assert.equal(save.clearSave(), true);
    assert.equal(save.readSave(), null);
  });
  assert.deepEqual([...storage.data.keys()], ['zombie-night:best']);
});

test('a checkpoint written before the result was counted reads with a tally of nothing', () => {
  const c = checkpoint();
  delete c.tally;
  assert.deepEqual(save.validateCheckpoint(c).tally, { downs: 0, retries: 0, downsAll: 0 });
});

test('a save of the preview: a tally without every try\'s times down reads with its own, a finished chapter without a best time with its time', () => {
  const c = checkpoint();
  c.tally = { downs: 3, retries: 1 };
  assert.deepEqual(save.validateCheckpoint(c).tally, { downs: 3, retries: 1, downsAll: 3 });
  // Never fewer than the line's own, whatever was stored.
  c.tally = { downs: 3, retries: 1, downsAll: 1 };
  assert.deepEqual(save.validateCheckpoint(c).tally, { downs: 3, retries: 1, downsAll: 3 });
  const old = { v: 1, chapters: { c1: { done: true, lamps: 1, time: 249.5 }, c2: { done: false, lamps: 0, time: null } }, checkpoint: null, taught: [] };
  const read = save.validateSave(old);
  assert.deepEqual(read.chapters, { c1: { done: true, lamps: 1, time: 249.5, best: 249.5 }, c2: { done: false, lamps: 0, time: null, best: null } });
  // A best time that is not a number of seconds is not believed.
  const odd = save.validateSave({ v: 1, chapters: { c1: { done: true, lamps: 1, time: 249.5, best: -3 } }, checkpoint: null, taught: [] });
  assert.equal(odd.chapters.c1.best, 249.5);
  const storage = standIn({ [KEY]: JSON.stringify(old) });
  withStorage(storage, () => {
    assert.deepEqual(save.chapterRecord('c1'), { done: true, best: 249.5, lamps: 1 });
    assert.deepEqual(save.chapterRecord('c2'), { done: false, best: null, lamps: 0 });
    assert.equal(save.chapterRecord('c9'), null, 'a chapter never played');
    // The next write keeps the version.
    save.markTaught('box');
    assert.equal(JSON.parse(storage.data.get(KEY)).v, 1);
  });
  withStorage(standIn(), () => assert.equal(save.chapterRecord('c1'), null, 'no save at all'));
});

test('a failed run adds one retry to the stored checkpoint and changes nothing else', () => {
  const storage = standIn();
  withStorage(storage, () => {
    assert.equal(save.countRetry('c1-oldstreet'), null, 'nothing stored, nothing counted');
    save.writeCheckpoint(checkpoint());
    assert.equal(save.countRetry('c2'), null, 'another chapter');
    assert.deepEqual(save.readCheckpoint(), checkpoint());
    assert.ok(save.countRetry('c1-oldstreet'));
    assert.ok(save.countRetry('c1-oldstreet'));
    assert.deepEqual(save.readCheckpoint(), { ...checkpoint(), tally: { downs: 3, retries: 3, downsAll: 5 } });
  });
});

test('a failed run leaves its times down on the stored checkpoint: every try\'s count grows and never shrinks', () => {
  const storage = standIn();
  withStorage(storage, () => {
    save.writeCheckpoint(checkpoint());
    // The try that failed went down twice after the checkpoint: 5 before it, 7 with it.
    assert.ok(save.countRetry('c1-oldstreet', 7));
    assert.deepEqual(save.readCheckpoint().tally, { downs: 3, retries: 2, downsAll: 7 });
    // A count that is smaller, or no count at all, takes nothing away.
    assert.ok(save.countRetry('c1-oldstreet', 6));
    assert.ok(save.countRetry('c1-oldstreet', -1));
    assert.ok(save.countRetry('c1-oldstreet', 'many'));
    assert.deepEqual(save.readCheckpoint().tally, { downs: 3, retries: 5, downsAll: 7 });
    // A chapter begun anew writes its start, with a tally of nothing.
    save.writeCheckpoint({ ...checkpoint(), id: 'start', tally: { downs: 0, retries: 0, downsAll: 0 } });
    assert.deepEqual(save.readCheckpoint().tally, { downs: 0, retries: 0, downsAll: 0 });
  });
});

test('clearing the checkpoint keeps the chapters and the coach lines', () => {
  const storage = standIn();
  withStorage(storage, () => {
    save.finishChapter('c0', { lamps: 2, time: 400 });
    save.markTaught('chain');
    save.writeCheckpoint(checkpoint());
    assert.equal(save.clearCheckpoint(), true);
    assert.deepEqual(save.readSave(), { v: 1, chapters: { c0: { done: true, lamps: 2, time: 400, best: 400 } }, checkpoint: null, taught: ['chain'] });
    assert.equal(save.clearCheckpoint(), true, 'clearing nothing is no error');
  });
});

test('a coach line is new once per save', () => {
  const storage = standIn();
  withStorage(storage, () => {
    assert.equal(save.wasTaught('chain'), false);
    assert.equal(save.markTaught('chain'), true);
    assert.equal(save.markTaught('chain'), false);
    assert.equal(save.markTaught('box'), true);
    assert.equal(save.wasTaught('chain'), true);
    assert.deepEqual(save.readSave().taught, ['chain', 'box']);
    assert.equal(save.markTaught(''), false);
    save.clearSave();
    assert.equal(save.markTaught('chain'), true, 'after the save is cleared the line is new again');
  });
});

test('finishing a chapter keeps the better result and forgets that chapter\'s checkpoint', () => {
  const storage = standIn();
  withStorage(storage, () => {
    save.writeCheckpoint(checkpoint());
    save.finishChapter('c1-oldstreet', { lamps: 2, time: 300 });
    assert.equal(save.readCheckpoint(), null);
    assert.deepEqual(save.readSave().chapters['c1-oldstreet'], { done: true, lamps: 2, time: 300, best: 300 });
    save.finishChapter('c1-oldstreet', { lamps: 1, time: 100 });
    assert.deepEqual(save.readSave().chapters['c1-oldstreet'], { done: true, lamps: 2, time: 300, best: 100 }, 'fewer lamps do not replace more; the least clock is kept beside them');
    save.finishChapter('c1-oldstreet', { lamps: 2, time: 280 });
    assert.deepEqual(save.readSave().chapters['c1-oldstreet'], { done: true, lamps: 2, time: 280, best: 100 }, 'the same lamps in less time do');
    save.finishChapter('c1-oldstreet', { lamps: 4, time: 500 });
    assert.deepEqual(save.readSave().chapters['c1-oldstreet'], { done: true, lamps: 4, time: 500, best: 100 });
    save.finishChapter('c1-oldstreet', { lamps: 1, time: 99.5 });
    assert.deepEqual(save.readSave().chapters['c1-oldstreet'], { done: true, lamps: 4, time: 500, best: 99.5 }, 'the least clock of any finished run');
    assert.deepEqual(save.chapterRecord('c1-oldstreet'), { done: true, best: 99.5, lamps: 4 }, 'and the most who arrived in one run');
    const other = { ...checkpoint(), chapter: 'c2' };
    save.writeCheckpoint(other);
    save.finishChapter('c1-oldstreet', { lamps: 4, time: 500 });
    assert.deepEqual(save.readCheckpoint(), other, 'another chapter\'s checkpoint stays');
  });
});

test('a chapter\'s record is one of the chapter as it ends now: what was finished in the hall is no result of the way to the bus, and the first arrival there begins a new best', () => {
  // As previews 1 to 5 wrote it: four in the hall, and a least clock nobody can have at the bus.
  const hall = { done: true, lamps: 4, time: 246, best: 148.5 };
  const storage = standIn({ [KEY]: JSON.stringify({ v: 1, chapters: { c1: hall }, checkpoint: null, taught: ['box'] }) });
  withStorage(storage, () => {
    assert.deepEqual(save.chapterRecord('c1', 'bus'), { done: false, best: null, lamps: 0 });
    assert.deepEqual(save.chapterRecord('c1'), { done: true, best: 148.5, lamps: 4 }, 'and stands for the chapter that ends there');
    save.markTaught('lift');
    assert.deepEqual(JSON.parse(storage.data.get(KEY)).chapters.c1, hall, 'nothing is taken from the save by reading or writing it');
    save.finishChapter('c1', { lamps: 2, time: 501.8 }, 'bus');
    assert.deepEqual(save.readSave().chapters.c1, { done: true, lamps: 2, time: 501.8, best: 501.8, end: 'bus' });
    assert.deepEqual(save.chapterRecord('c1', 'bus'), { done: true, best: 501.8, lamps: 2 });
    // From there on the best is kept as ever.
    save.finishChapter('c1', { lamps: 1, time: 430 }, 'bus');
    save.finishChapter('c1', { lamps: 4, time: 480 }, 'bus');
    assert.deepEqual(save.readSave().chapters.c1, { done: true, lamps: 4, time: 480, best: 430, end: 'bus' });
    assert.deepEqual(save.readSave().taught, ['box', 'lift']);
  });
  // A field that is no name is not believed: the record is one of the hall.
  for (const end of [3, '', null, {}, 'x'.repeat(60)]) assert.deepEqual(save.validateSave({ v: 1, chapters: { c1: { ...hall, end } }, checkpoint: null, taught: [] }).chapters.c1, hall);
  // Played and never finished, it is that with either end.
  withStorage(standIn({ [KEY]: JSON.stringify({ v: 1, chapters: { c1: { done: false, lamps: 0, time: null } }, checkpoint: null, taught: [] }) }), () => {
    for (const end of [null, 'bus']) assert.deepEqual(save.chapterRecord('c1', end), { done: false, best: null, lamps: 0 });
  });
});

test('how many were disturbed: kept with a place and read back as it was, and where it is no number it is not known and nothing else is lost', () => {
  const storage = standIn();
  withStorage(storage, () => {
    for (const disturbed of [0, 3, 128]) {
      save.writeCheckpoint({ ...checkpoint(), disturbed });
      assert.deepEqual(save.readCheckpoint(), { ...checkpoint(), disturbed });
      save.countRetry('c1-oldstreet', 7);
      assert.equal(save.readCheckpoint().disturbed, disturbed, 'a try that is lost leaves it');
    }
    // A chapter without a film has none, and its place is the bytes it was.
    save.writeCheckpoint(checkpoint());
    assert.equal(storage.data.get(KEY).includes('disturbed'), false);
  });
  const done = { done: true, lamps: 4, time: 500, best: 480, end: 'store' };
  for (const disturbed of [-1, 1.5, '3', null, true, [], {}, NaN, Infinity]) {
    const read = save.validateSave({ v: 1, chapters: { c2: { ...done, disturbed } }, checkpoint: { ...checkpoint(), disturbed }, taught: ['box'] });
    assert.deepEqual(read, { v: 1, chapters: { c2: done }, checkpoint: checkpoint(), taught: ['box'] }, String(disturbed));
  }
});

test('how many were disturbed: a chapter keeps the fewest of any finished run, whatever else that run was; one that does not know its number changes nothing', () => {
  withStorage(standIn(), () => {
    const finish = (lamps, time, disturbed) => { save.finishChapter('c2', { lamps, time, ...(disturbed === undefined ? null : { disturbed }) }, 'store'); return save.readSave().chapters.c2; };
    assert.equal('disturbed' in finish(4, 500), false, 'begun from a place of an older version');
    assert.deepEqual(save.chapterRecord('c2', 'store'), { done: true, best: 500, lamps: 4 });
    assert.equal(finish(4, 490, 7).disturbed, 7);
    assert.deepEqual(finish(1, 900, 2), { done: true, lamps: 4, time: 490, best: 490, disturbed: 2, end: 'store' }, 'a worse result with fewer of them');
    assert.equal(finish(4, 400, 11).disturbed, 2, 'a better one with more');
    assert.equal(finish(4, 390).disturbed, 2, 'and one that does not know');
    assert.equal(finish(2, 800, 0).disturbed, 0);
    assert.deepEqual(save.chapterRecord('c2', 'store'), { done: true, best: 390, lamps: 4, disturbed: 0 });
    // What was finished at another end is no record of this one.
    save.finishChapter('c2', { lamps: 1, time: 700, disturbed: 9 }, 'elsewhere');
    assert.deepEqual(save.chapterRecord('c2', 'elsewhere'), { done: true, best: 700, lamps: 1, disturbed: 9 });
  });
});

test('storage that is missing, or that refuses, is "no save" and false, never an error', () => {
  // No window at all (Node, or a frame without storage).
  const had = 'window' in globalThis;
  const real = globalThis.window;
  delete globalThis.window;
  try {
    assert.equal(save.readSave(), null);
    assert.equal(save.writeCheckpoint(checkpoint()), null);
    assert.equal(save.writeSave(save.emptySave()), false);
    assert.equal(save.markTaught('chain'), true);
    assert.equal(save.clearCheckpoint(), true);
    assert.equal(save.clearSave(), false);
  } finally { if (had) globalThis.window = real; }
  // A storage that throws on every call (blocked, or full).
  const angry = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('quota'); }, removeItem() { throw new Error('blocked'); } };
  withStorage(angry, () => {
    assert.equal(save.readSave(), null);
    assert.equal(save.writeCheckpoint(checkpoint()), null);
    assert.equal(save.finishChapter('c1', { lamps: 1, time: 1 }), null);
    assert.equal(save.clearSave(), false);
  });
});

// ---- loaded guns at a start from a checkpoint (owner's decision E-4) ---------------------------

test('loaded guns: the store is not asked to hold the rule: a checkpoint is the 565 bytes it was in the second preview, with the same fields', () => {
  const storage = standIn();
  withStorage(storage, () => save.writeCheckpoint(checkpoint()));
  const raw = storage.data.get(KEY);
  // Measured with the save code of the second preview (commit 2678e9e) on this same checkpoint.
  assert.equal(raw.length, 565);
  const kept = JSON.parse(raw);
  assert.deepEqual(Object.keys(kept), ['v', 'chapters', 'checkpoint', 'taught']);
  assert.deepEqual(Object.keys(kept.checkpoint), ['chapter', 'id', 'time', 'draws', 'survivors', 'weapons', 'taken', 'doors', 'tally']);
  assert.deepEqual(Object.keys(kept.checkpoint.weapons), ['current', 'grenades', 'guns']);
  assert.deepEqual(kept.checkpoint.weapons.guns.map((g) => Object.keys(g).join()), ['id,mag,reserve', 'id,mag,reserve', 'id,mag,reserve']);
  assert.equal(kept.v, 1);
  // What it holds is what was carried: 7 in the pistol, an empty rifle.
  assert.deepEqual(kept.checkpoint.weapons, checkpoint().weapons);
});

test('loaded guns: beyond the chapter\'s start every magazine is full and the reserve is what was stored and at least one magazine\'s worth; at the start, what was stored', () => {
  assert.deepEqual(CONFIG.campaign.rules.resumeAmmo, { magazines: 1 });
  const stored = Object.freeze(checkpoint().weapons);
  for (const g of stored.guns) Object.freeze(g);
  Object.freeze(stored.guns);
  // The checkpoint of this file: the pistol at 7, the submachine gun at 23 and 148, the rifle empty with 60 behind it.
  assert.deepEqual(resumeGuns(stored, true), {
    current: 'smg', grenades: 3,
    guns: [{ id: 'pistol', mag: 12, reserve: null }, { id: 'smg', mag: 35, reserve: 148 }, { id: 'rifle', mag: 30, reserve: 60 }],
  });
  assert.deepEqual(resumeGuns(stored, false), checkpoint().weapons, 'at the chapter\'s start nothing is added');
  assert.notEqual(resumeGuns(stored, false), stored, 'a record of its own');
  assert.deepEqual(stored, checkpoint().weapons, 'and what was stored is not changed');
  // Every gun of the game, empty: [gun, reserve given beyond the start].
  const W = CONFIG.weapons;
  const empty = { current: 'pistol', grenades: 0, guns: CONFIG.weaponOrder.map((id) => ({ id, mag: 0, reserve: Number.isFinite(W[id].reserveMax) ? 0 : null })) };
  const given = resumeGuns(empty, true);
  assert.deepEqual(given.guns.map((g) => [g.id, g.mag, g.reserve]).sort((a, b) => a[1] - b[1]),
    [['launcher', 4, 4], ['sniper', 5, 5], ['shotgun', 6, 6], ['pistol', 12, null], ['rifle', 30, 30], ['smg', 35, 35]]);
  assert.deepEqual([given.current, given.grenades], ['pistol', 0], 'no grenade is given');
  // A table of single guns: [stored magazine, stored reserve, magazines of the rule] -> [magazine, reserve].
  const one = (id, mag, reserve, magazines) => { const g = resumeGuns({ current: id, grenades: 0, guns: [{ id, mag, reserve }] }, true, magazines).guns[0]; return [g.mag, g.reserve]; };
  const table = [
    ['smg', 0, 0, 1, [35, 35]], ['smg', 0, 34, 1, [35, 35]], ['smg', 0, 35, 1, [35, 35]], ['smg', 9, 36, 1, [35, 36]], ['smg', 35, 280, 1, [35, 280]],
    ['smg', 0, 0, 2, [35, 70]], ['smg', 0, 0, 0, [35, 0]], ['smg', 0, 0, 100, [35, 280]],          // more or fewer magazines, and never past the gun's most
    ['launcher', 0, 0, 1, [4, 4]], ['launcher', 1, 11, 1, [4, 11]], ['launcher', 0, 0, 5, [4, 12]],
    ['shotgun', 3, 51, 1, [6, 51]], ['sniper', 0, 2, 1, [5, 5]],
    ['pistol', 0, null, 1, [12, null]], ['pistol', 1, null, 3, [12, null]],                         // an endless reserve is endless
    ['smg', 99, 9999, 1, [35, 280]], ['smg', -4, -1, 1, [35, 35]], ['smg', 2.9, 40.7, 1, [35, 40]], // a save that says more than a gun holds
  ];
  for (const [id, mag, reserve, magazines, wants] of table) assert.deepEqual(one(id, mag, reserve, magazines), wants, `${id} stored with ${mag} and ${reserve}, ${magazines} magazine(s)`);
  // At the chapter's start a count is cut to what the gun holds and nothing else is done to it.
  assert.deepEqual(resumeGuns({ current: 'smg', grenades: 2, guns: [{ id: 'smg', mag: 99, reserve: 9999 }, { id: 'pistol', mag: 3, reserve: null }] }, false).guns,
    [{ id: 'smg', mag: 35, reserve: 280 }, { id: 'pistol', mag: 3, reserve: null }]);
  // A gun this build does not have is left out, as the guns pass it over; no record, no answer.
  assert.deepEqual(resumeGuns({ current: 'pistol', grenades: 1, guns: [{ id: 'crossbow', mag: 1, reserve: 5 }, { id: 'pistol', mag: 2, reserve: null }] }, true).guns, [{ id: 'pistol', mag: 12, reserve: null }]);
  assert.equal(resumeGuns(null, true), null);
  assert.equal(resumeGuns({ current: 'pistol', grenades: 0 }, true), null);
});
