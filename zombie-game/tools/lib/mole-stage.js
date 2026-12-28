// The stage of the Mole's tests (test/campaign-mole.test.js, test/campaign-mole-told.test.js): the squad's
// stage (tools/lib/squad-stage.js) with nobody on the road but the Mole that is put there.
import assert from 'node:assert/strict';
import { CONFIG } from '../../src/config.js';
import { stage, STEP, NORTH } from './squad-stage.js';

const M = CONFIG.campaign.specials.mole;

// The other two of the journey's own stay away. (Asked anew in every step of a run: they are out for good.)
CONFIG.campaign.specials.gong.count = 0;
CONFIG.campaign.specials.snuffer.count = 0;

/** Runs `scene` with numbers of the Mole changed ({crack: 0.7, mates: {dodge: 0}}), and puts them back. */
export function withMole(numbers, scene) {
  const was = structuredClone(M);
  for (const k of Object.keys(numbers)) M[k] = numbers[k] !== null && typeof numbers[k] === 'object' && !Array.isArray(numbers[k]) ? { ...M[k], ...numbers[k] } : numbers[k];
  try { return scene(); } finally { for (const k of Object.keys(was)) M[k] = was[k]; }
}

/** The road with nobody on it but the Mole that is put there. */
export function road(options = {}) {
  const s = stage({ horde: false, guns: true, seed: 4441, ...options });
  s.ctx.zombies.spawn = (type, x, z, mods, opts) => (CONFIG.campaign.zombies[type] ? s.spawnOne(type, x, z, mods, opts) : null);
  s.start();
  s.open();
  s.special = s.campaign.part('specials');
  s.mole = () => s.special.alive('mole');
  s.brain = s.ctx.zombieBrains.mole;
  s.row = () => s.campaign.snapshot().specials.mole;
  s.phase = () => (s.mole() ? s.mole().mind.own.phase : null);
  s.said = (phase) => s.of('campaign:special:mole').filter((e) => !phase || e.phase === phase);
  s.phases = () => s.said().map((e) => e.phase);
  /** Everybody at a place: [x, z] for the player and for the three, in the order of the squad. */
  s.places = (...at) => {
    [s.player, ...s.mates()].forEach((b, i) => { b.pos.set(at[i][0], 0, at[i][1]); b.vel.set(0, 0, 0); });
    s.campaign.chapter.fields.place([s.player, ...s.mates()]);
    s.campaign.part('road').step(0);
  };
  /** The companions stay where they are put, and fire at nobody: what the player does is looked at alone. */
  s.still = () => { s.campaign.part('squad').step = () => {}; };
  s.until = (phase, most = 15, each = null) => {
    for (let i = 0; i < most / STEP; i++) { if (s.phase() === phase) return i * STEP; s.step(); if (each) each(); }
    assert.fail(`never ${phase}: ${JSON.stringify(s.phases())}`);
    return 0;
  };
  return s;
}

/** Out in Old Street with the player alone at (0, -40) and the companions together behind; the Mole has the player by the legs. */
export function heldPlayer(options = {}) {
  const s = road(options);
  s.places([0, -40], [-1, -28], [0, -28], [1, -28]);
  s.player.yaw = NORTH;
  s.still();
  s.special.make('mole', 0, -55);
  s.until('hold');
  return s;
}

/** The squad stands in Old Street as it stands by itself on a quiet road: one of them has gone ahead. */
export function ahead(options = {}) {
  const s = road(options);
  s.places([0, -28], [-1.7, -26], [1.7, -26], [0, -32]);
  s.run(2);
  return s;
}
