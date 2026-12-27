// A staged scene of the companions' guns: what one gun deals in a second, sustained.
//
//   node tools/squad-range.mjs [--seeds 3241-3246] [--seconds 180] [--from 20] [--at-once 1]
//                              [--type walker] [--json <file>]
//
// One companion stands in its place behind a player who looks away up the road. Infected come
// walking at the companion from `--from` metres behind it, on a free line, `--at-once` of them at
// a time; whenever one falls another is put at the start. The companion carries each of the
// three guns in turn (CONFIG.campaign.squad.guns) and fights as it does in a run: the real part
// `squad` on the real chapter, the real horde, the game's seeded source for the chance to hit
// (tools/lib/squad-stage.js). Nothing harms a survivor here (squad.armed is not asked for).
//
// For each gun, over the seeds: damage a second over the whole scene (magazines, reloads, the
// bursts' rests, the reaction to each new target and the misses all inside): the damage of the
// rounds that struck, and the health they took (a round that fells an infected takes no more
// than it had left: the game's own count); the first over the seconds it had a target; rounds,
// the share that struck, kills, and the metres from which its rounds were fired. The design
// aims at about 22 a second for each gun (design 4.3).
import { writeFileSync } from 'node:fs';
import { CONFIG } from '../src/config.js';
import { stage, withSquad, noLead, NORTH, STEP } from './lib/squad-stage.js';
import { GUNS } from '../src/campaign/squadguns.js';

const args = process.argv.slice(2);
const arg = (name, fallback) => { const i = args.indexOf(`--${name}`); return i >= 0 && i + 1 < args.length ? args[i + 1] : fallback; };
const seedList = (text) => text.split(',').flatMap((part) => {
  const [a, b] = part.trim().split('-').map(Number);
  return b === undefined ? [a] : Array.from({ length: b - a + 1 }, (_, k) => a + k);
});
const seeds = seedList(arg('seeds', '3241-3246'));
const seconds = Number(arg('seconds', 180));
const from = Number(arg('from', 20));
const atOnce = Number(arg('at-once', 1));
const type = arg('type', 'walker');
const jsonFile = arg('json', null);

const mean = (list) => {
  const n = list.length;
  const m = list.reduce((a, v) => a + v, 0) / Math.max(1, n);
  const se = n > 1 ? Math.sqrt(list.reduce((a, v) => a + (v - m) * (v - m), 0) / (n - 1) / n) : 0;
  return { n, mean: m, se };
};
const told = (m, digits = 1) => `${m.mean.toFixed(digits)} ± ${m.se.toFixed(digits)} (n ${m.n})`;

/** One scene: the companion `who` with `gun`, for `seconds`. */
function scene(gun, seed) {
  const who = 'zhou';
  const was = GUNS[who];
  GUNS[who] = gun;
  try {
    return withSquad({ size: 2 }, () => noLead(() => {
      const s = stage({ horde: false, seed });
      s.start();
      s.open();
      s.put(0.5, -30, NORTH);
      s.run(2);
      const mate = s.mate(who);
      const nav = s.campaign.chapter.fields.bySurvivor[0];
      // A place `from` metres from the companion, behind the player, on open ground with a free line to it.
      const place = () => {
        for (let k = 0; k < 40; k++) {
          const a = Math.PI / 2 + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.03;      // +Z is behind them; then a little to either side
          const x = mate.pos.x + Math.cos(a) * from; const z = mate.pos.z + Math.sin(a) * from;
          if (nav.isWalkable(x, z) && nav.hasLineOfSight(mate.pos.x, mate.pos.z, x, z)) return { x, z };
        }
        return null;
      };
      const out = { gun, seed, seconds, damage: 0, rounds: 0, hits: 0, kills: 0, made: 0, fight: 0, metres: [], reached: 0, noPlace: 0 };
      const alive = new Set();
      s.events.on('zombie:hit', (e) => { if (e.source === 'squad') { out.damage += e.damage; out.hits += 1; } });
      s.events.on('zombie:killed', (e) => { if (alive.delete(e.zombie) && e.source === 'squad') out.kills += 1; });
      s.events.on('weapon:trace', (e) => {
        if (e.source !== 'squad') return;
        out.rounds += 1;
        const g = s.squad().guns.of(e.index);
        const t = g && g.target ? g.target : null;
        if (t) out.metres.push(Math.hypot(t.pos.x - mate.pos.x, t.pos.z - mate.pos.z));
      });
      const before = s.squad().tally().find((x) => x.id === who).seconds.fight;
      const steps = Math.round(seconds / STEP);
      for (let i = 0; i < steps; i++) {
        while (alive.size < atOnce) {
          const p = place();
          if (!p) { out.noPlace += 1; break; }
          const z = s.spawnOne(type, p.x, p.z, {}, { rise: false });
          if (!z) break;
          alive.add(z);
          out.made += 1;
        }
        s.step();
        for (const z of alive) if (z.alive && Math.hypot(z.pos.x - mate.pos.x, z.pos.z - mate.pos.z) < 1.5) { out.reached += STEP; break; }
      }
      const t = s.squad().tally().find((x) => x.id === who);
      out.fight = t.seconds.fight - before;
      out.tally = { shots: t.shots, hits: t.hits, kills: t.kills, damage: t.damage, reloads: t.reloads, held: t.held, cone: t.cone };
      return out;
    }));
  } finally {
    GUNS[who] = was;
  }
}

const result = { seeds, seconds, from, atOnce, type, guns: {} };
console.log(`one companion, ${type}s walking at it from ${from} m, ${atOnce} at a time, ${seconds} s a scene, seeds ${seeds.join(', ')}`);
for (const gun of Object.keys(CONFIG.campaign.squad.guns)) {
  const runs = seeds.map((seed) => scene(gun, seed));
  const all = runs.flatMap((r) => r.metres);
  const band = (lo, hi) => all.filter((m) => m >= lo && m < hi).length;
  const line = {
    perSecond: mean(runs.map((r) => r.damage / r.seconds)),
    taken: mean(runs.map((r) => r.tally.damage / r.seconds)),
    whileFighting: mean(runs.map((r) => (r.fight > 0 ? r.damage / r.fight : 0))),
    rounds: runs.reduce((a, r) => a + r.rounds, 0), hits: runs.reduce((a, r) => a + r.hits, 0), kills: runs.reduce((a, r) => a + r.kills, 0),
    made: runs.reduce((a, r) => a + r.made, 0), fight: mean(runs.map((r) => r.fight)), reached: mean(runs.map((r) => r.reached)),
    metres: mean(all), bands: { '0-8': band(0, 8), '8-12': band(8, 12), '12-20': band(12, 20), '20+': band(20, Infinity) },
    agrees: runs.every((r) => r.tally.shots === r.rounds && r.tally.hits === r.hits && r.tally.kills === r.kills && r.tally.damage <= r.damage + 1e-6),
    noPlace: runs.reduce((a, r) => a + r.noPlace, 0),
  };
  result.guns[gun] = { ...line, runs: runs.map(({ metres, ...rest }) => rest) };
  console.log(`  ${gun.padEnd(8)} ${told(line.perSecond)} damage a second over the scene (health taken: ${told(line.taken)}); ${told(line.whileFighting)} over the ${told(line.fight)} s it had a target; ` +
    `${line.rounds} rounds, ${line.hits} struck (${((100 * line.hits) / Math.max(1, line.rounds)).toFixed(1)} %), ${line.kills} kills of ${line.made} made; ` +
    `rounds fired from ${told(line.metres)} m (under 8 m ${line.bands['0-8']}, 8 to 12 m ${line.bands['8-12']}, 12 to 20 m ${line.bands['12-20']}, beyond ${line.bands['20+']}); ` +
    `an infected at arm's length ${told(line.reached)} s a scene; the game's own count ${line.agrees ? 'agrees' : 'DIFFERS'}${line.noPlace ? `; NO PLACE ${line.noPlace} times` : ''}`);
}
if (jsonFile) writeFileSync(jsonFile, JSON.stringify(result, null, 1));
