// Score, combo and run statistics. Pure logic (no three.js, no DOM) so it is unit-testable.
import { ZOMBIE_TYPES } from './config.js';

/**
 * @param {object} cfg  CONFIG.score
 */
export function createScore(cfg) {
  const s = {
    score: 0,
    combo: 0,            // kills in the current chain
    multiplier: 1,
    comboExpiresAt: 0,   // game time at which the chain breaks
    stats: null,

    reset() {
      s.score = 0;
      s.combo = 0;
      s.multiplier = 1;
      s.comboExpiresAt = 0;
      s.stats = {
        kills: 0, headshots: 0, shots: 0, hits: 0, damageTaken: 0, bestCombo: 0,
        grenadeKills: 0, byType: Object.fromEntries(ZOMBIE_TYPES.map((t) => [t, 0])),
      };
    },

    /** Seconds left before the combo breaks (0 when there is none). */
    comboTimeLeft(time) {
      return s.combo > 0 ? Math.max(0, s.comboExpiresAt - time) : 0;
    },

    /**
     * Register a kill at game time `time`.
     * @returns {{points:number, combo:number, multiplier:number}}
     */
    onKill({ type, baseScore, headshot, source, time }) {
      s.combo = time <= s.comboExpiresAt ? s.combo + 1 : 1;
      s.comboExpiresAt = time + cfg.comboWindow;
      s.multiplier = 1 + Math.min(s.combo - 1, cfg.comboMaxSteps) * cfg.comboStep;
      const points = Math.round(baseScore * (headshot ? cfg.headshotMul : 1) * s.multiplier);
      s.score += points;

      const st = s.stats;
      st.kills += 1;
      if (headshot) st.headshots += 1;
      if (source === 'explosion') st.grenadeKills += 1;
      if (type in st.byType) st.byType[type] += 1;
      if (s.combo > st.bestCombo) st.bestCombo = s.combo;
      return { points, combo: s.combo, multiplier: s.multiplier };
    },

    /** @returns {{bonus:number}} points awarded for clearing `wave`. */
    onWaveClear(wave, flawless) {
      const bonus = cfg.waveClearBonus * wave + (flawless ? cfg.flawlessBonus : 0);
      s.score += bonus;
      return { bonus };
    },

    /**
     * Call every frame. Returns the length of the chain that just ended, or 0.
     */
    update(time) {
      if (s.combo > 0 && time > s.comboExpiresAt) {
        const ended = s.combo;
        s.combo = 0;
        s.multiplier = 1;
        return ended;
      }
      return 0;
    },

    /** Hit ratio in 0..1 (0 when nothing was fired). */
    accuracy() {
      return s.stats.shots > 0 ? Math.min(1, s.stats.hits / s.stats.shots) : 0;
    },
  };
  s.reset();
  return s;
}
