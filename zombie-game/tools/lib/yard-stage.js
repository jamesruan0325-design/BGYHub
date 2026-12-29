// The stage the tests of the yard play on: a run of the real campaign in Node (squad-stage.js) with the
// yard on, begun in the waiting hall with both shutters down, as a run that is taken up again there is.
import assert from 'node:assert/strict';
import { CONFIG } from '../../src/config.js';
import * as save from '../../src/campaign/save.js';
import { stage, storageStandIn, NORTH, STEP } from './squad-stage.js';

const C = CONFIG.campaign;
const R = C.rules;

/** Runs `scene` with the yard on, and puts the switch back. */
export function yard(scene) {
  const was = C.yard;
  C.yard = 1;
  try { return scene(); } finally { C.yard = was; }
}

/**
 * The run in the waiting hall, stored there, both shutters down, the way beyond it still shut; or
 * the same page opened again on `storage`.
 */
export function hall({ storage = storageStandIn(), horde = false, seed = 1 } = {}) {
  const s = stage({ guns: true, horde, storage, seed });
  s.start();
  const v = JSON.parse(storage.getItem(save.SAVE_KEY));
  Object.assign(v.checkpoint, { id: 'hall', doors: { shutterA: 1, gate: 4, shutterB: 0, shutterC: 0 } });
  storage.setItem(save.SAVE_KEY, JSON.stringify(v));
  s.start({ resume: true });
  s.step();
  return dress(s, storage);
}

/** `s` with what the scenes of the yard ask for. */
export function dress(s, storage) {
  const part = (id) => s.campaign.part(id);
  const busEvents = () => s.of('campaign:bus');
  const all = {
    ...s, storage, part, busEvents,
    snap: () => s.campaign.snapshot(),
    bus: () => s.campaign.snapshot().bus,
    row: (id) => s.campaign.snapshot().squad.find((m) => m.id === id),
    rec: (id) => part('survivor').records.find((r) => r.id === id),
    world: () => s.campaign.chapter.world.bus.state,
    phases: () => busEvents().map((e) => e.phase),
    fell: (body) => { const was = s.ctx.debug.god; s.ctx.debug.god = false; body.damage(5000, body.pos, 'acid'); s.ctx.debug.god = was; },
    until(check, max = 20) { for (let i = 0; i < max * 60; i++) { if (check()) return i * STEP; s.step(); } return Infinity; },
  };
  /** The way out goes up by its chain, and everybody stands before the bus. */
  all.go = () => {
    const c = s.campaign.chapter.level.doors.shutterC;
    s.put(c.chain.stand.x, c.chain.stand.z, NORTH);
    s.st.use = true;
    s.run(R.chainTime + 0.2);
    s.st.use = false;
    assert.equal(c.step, 1);
    all.stand();
    return all;
  };
  all.stand = () => {
    s.put(4.4, -309.4, NORTH);
    s.mates().forEach((m, i) => { if (m.alive) { m.pos.x = 1 + i * 3; m.pos.z = -306; } });
  };
  /** The hand on the door for as long as it takes; `away`: this companion is kept at the west end of the yard until the hand has worked. */
  all.use = (seconds = R.eventUseTime + 0.05, away = null) => {
    s.st.use = true;
    const m = away ? s.mate(away) : null;
    const n = busEvents().length;
    for (let i = 0; i < seconds * 60 && !(m && busEvents().length > n); i++) { if (m) { m.pos.x = -13; m.pos.z = -309; } s.step(); }
    s.st.use = false;
  };
  /** Runs until the event is where `state` says: 'seat', 'trying', 'caught', 'open', 'leaving'. */
  all.to = (state) => {
    if (state === 'waiting') return all;
    if (all.bus().state === 'waiting') all.use(undefined, 'zhou');
    if (state === 'seat') { assert.equal(all.bus().state, 'seat'); return all; }
    const wants = { trying: () => all.bus().n === 2, caught: () => all.bus().caught, open: () => all.bus().state === 'open', leaving: () => all.bus().state === 'open' }[state];
    assert.ok(all.until(wants, 110) < Infinity, `never ${state}`);
    if (state === 'leaving') {
      s.mates().forEach((m, i) => { m.pos.x = -10 - i; m.pos.z = -309; });
      s.put(4.4, -309.4, NORTH);
      all.use();
      assert.equal(all.bus().state, 'leaving');
    }
    return all;
  };
  return all;
}
