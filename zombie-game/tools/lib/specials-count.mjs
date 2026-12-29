// What a run of the journey says of its three infected of its own, the Mole, the Gong-Beater and the
// Lamp-Snuffer: the block `specials` of a run file (tools/campaign-sim.mjs) and the rows 22, 24, 26
// and 27 of the band table (tools/campaign-band.mjs). Pure: plain records in, plain records and
// lines of text out. Everything in it is read from the events 'campaign:special:*' as src/events.js
// lists them, from the log of the part `specials` and from what the page's harness saw; a creature
// whose rules send no event yet has zeros and rows that say so, and they fill as the events come.
//
// The records the harness collects in the page, over all tries of a run (T.special):
//   made    [{try, id, made, met, end, how, by, x, z, zone, asked, away, inView, edgeInView}]: the log of
//           the part with the zone it was made in, the metres of path to the nearest survivor then and
//           whether a free line led to it from anybody's eye
//   events  [[try, time, 'mole' | 'gong' | 'lamp', payload]]
//   hurts   [[try, time, who, amount, kind]]: harm to the player ('you') and to companions
//   downs   [[try, time, who]]
//   near    [{try, time, type, x, z, away, zone, dark}]: every infected the road made from a hidden place
//           nearer than director.spawn.band[0] metres of path, or by an entry nearer than its entryClear;
//           dark: that many lamps of the zone were out
//   left    [[try, time]]: when the player was first too far from a Gong-Beater that had rung to be called on
//   ends    [{try, time, failed}]: how each try ended
//
// A hold runs from 'hold' to the next 'free' (its `by`: 'kick', 'shot', 'time', ... as the game says)
// or 'dead' of the Mole. What it cost the player is the harm of the kind 'mole' in it; what it cost a
// companion is all harm in it, because a companion's harm carries no kind.

/** Seconds after the Gong-Beater's death (or after an alarm it did not live to see) that still count as the alarm's. */
export const ALARM_TAIL = 30;

/** What the rows are judged by (the brief of the milestone, 6.2). share: per cent of runs; hold: seconds; health: the player's. */
export const SPECIAL_LIMITS = {
  mole: { heldShare: 50, hold: 3, health: 25 },
  gong: { alarmShare: [15, 60], lostShare: 20 },
  met: { kinds: 2, share: 70 },
};

/** The zone in which a hold asks for a Lamp-Snuffer of its own (src/campaign/bus.js): row 26 tells of that one apart. */
const YARD = 'yard';

const round = (v, d = 2) => (typeof v === 'number' ? +v.toFixed(d) : v);

/** The block of a run file from the records of the page. */
export function specialsOf(raw) {
  if (!raw) return null;
  const { made = [], events = [], hurts = [], downs = [], near = [], left = [], ends = [] } = raw;
  const of = (kind) => events.filter((e) => e[2] === kind).map(([t, at, , e]) => ({ try: t, at, ...e }));
  const harm = (t, from, to, pick) => hurts.filter((h) => h[0] === t && h[1] >= from && h[1] <= to && pick(h)).reduce((a, h) => a + h[3], 0);
  const endOf = (t) => { const e = ends.find((x) => x.try === t); return e ? e.time : Infinity; };

  // ---- the Mole ----
  const mole = { cracks: 0, missed: 0, holds: [] };
  let open = null;
  const close = (e, by) => {
    if (!open) return;
    const to = e ? e.at : endOf(open.try);
    const until = Number.isFinite(to) ? to : open.at;
    const you = open.whom === 'you';
    mole.holds.push({
      try: open.try, at: round(open.at), whom: open.whom, seconds: round(until - open.at),
      harm: round(harm(open.try, open.at, until, (h) => h[2] === open.whom && (!you || h[4] === 'mole')), 1), by,
    });
    open = null;
  };
  for (const e of of('mole')) {
    if (open && open.try !== e.try) close(null, 'the try ended');
    if (e.phase === 'crack') mole.cracks += 1;
    else if (e.phase === 'miss') mole.missed += 1;
    else if (e.phase === 'hold') { close(e, 'another hold'); open = e; }
    else if (e.phase === 'free') close(e, typeof e.by === 'string' ? e.by : 'not told');
    else if (e.phase === 'dead') close(e, 'killed');
  }
  close(null, 'the run ended');

  // ---- the Gong-Beater ----
  const gong = { strokes: 0, brass: 0, looks: 0, calms: 0, alarms: [] };
  for (const e of of('gong')) {
    if (e.phase === 'stroke') gong.strokes += 1;
    else if (e.phase === 'brass') gong.brass += 1;
    else if (e.phase === 'look') gong.looks += 1;           // the player stood in its light ...
    else if (e.phase === 'calm') gong.calms += 1;           // ... and was out of it in time
    else if (e.phase === 'alarm') {
      // It costs what is lost until it is silent, or calls nobody any more because the player is far
      // away, and for a while after: who leaves it behind them alive and falls at the gate has not
      // fallen to its alarm.
      const one = made.find((m) => m.id === 'gong' && m.try === e.try && m.made <= e.at && (m.end === null || m.end >= e.at));
      const silent = one && one.end !== null && one.how === 'dead' ? one.end : null;
      const away = left.find((l) => l[0] === e.try && l[1] >= e.at);
      const last = Math.min(silent === null ? endOf(e.try) : silent, away ? away[1] : Infinity);
      const until = Math.min(endOf(e.try), (Number.isFinite(last) ? last : e.at) + ALARM_TAIL);
      const end = ends.find((x) => x.try === e.try);
      gong.alarms.push({
        try: e.try, at: round(e.at), by: typeof e.by === 'string' ? e.by : 'not told', x: round(e.x, 1), z: round(e.z, 1),
        silent: silent === null ? null : round(silent - e.at),
        harm: round(harm(e.try, e.at, until, () => true), 1), downs: downs.filter((d) => d[0] === e.try && d[1] >= e.at && d[1] <= until).length,
        lost: !!end && end.failed && end.time <= until + 1e-6,
      });
    }
  }

  // ---- the Lamp-Snuffer ----
  const lamp = { strikes: 0, out: [], lit: [], relit: [] };
  for (const e of of('lamp')) {
    if (e.phase === 'strike') lamp.strikes += 1;
    else if (e.phase === 'out') lamp.out.push({ try: e.try, at: round(e.at), zone: e.zone, lamp: e.lamp });
    else if (e.phase === 'lit') {
      lamp.lit.push({ try: e.try, at: round(e.at), zone: e.zone, lamp: e.lamp, by: e.by === undefined ? null : e.by });
      if (!lamp.relit.some((r) => r.try === e.try && r.zone === e.zone)) lamp.relit.push({ try: e.try, zone: e.zone, at: round(e.at) });
    }
  }

  return {
    made: made.map((m) => ({ ...m, made: round(m.made), met: round(m.met), end: round(m.end), x: round(m.x, 1), z: round(m.z, 1), away: Number.isFinite(m.away) ? round(m.away, 1) : null })),
    met: ['mole', 'gong', 'snuffer'].filter((id) => made.some((m) => m.id === id && !m.asked && m.met !== null)),
    inView: made.filter((m) => m.inView).length,
    mole, gong, lamp,
    near: near.map((n) => ({ ...n, time: round(n.time), x: round(n.x, 1), z: round(n.z, 1), away: round(n.away, 1) })),
    tries: ends.map((e) => ({ try: e.try, failed: !!e.failed, time: round(e.time) })),
  };
}

const share = (k, n) => ({ k, n, share: n > 0 ? (100 * k) / n : null });
const said = (r) => (r.n > 0 ? `${r.share.toFixed(1)} % ± ${(100 * Math.sqrt(((r.k / r.n) * (1 - r.k / r.n)) / r.n)).toFixed(1)} (${r.k} of ${r.n})` : '0 of 0');
const middle = (values) => {
  if (!values.length) return null;
  const v = values.slice().sort((a, b) => a - b);
  const m = v.length >> 1;
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
};
const tally = (list) => list.reduce((a, k) => { a[k] = (a[k] || 0) + 1; return a; }, {});
const counted = (o) => (Object.keys(o).length ? Object.keys(o).sort().map((k) => `${k} ${o[k]}`).join(', ') : 'none');

/** What the bus yard's own Lamp-Snuffer did, a try each; null where none ever came. `lit`: lamps out in the tries in which the box was worked. */
function yardOf(S) {
  const tries = [];
  for (const s of S) {
    for (const m of s.made.filter((one) => one.id === 'snuffer' && one.zone === YARD && !one.asked)) {
      const out = s.lamp.out.filter((o) => o.try === m.try && o.zone === YARD);
      tries.push({ out: out.length, met: m.met !== null, killed: m.how === 'dead', lit: s.lamp.relit.some((r) => r.try === m.try && r.zone === YARD), after: out.length ? out[out.length - 1].at - m.made : null });
    }
  }
  if (!tries.length) return null;
  return {
    n: tries.length, met: tries.filter((t) => t.met).length, killed: tries.filter((t) => t.killed).length, lit: tries.filter((t) => t.lit).length,
    out: tally(tries.map((t) => t.out)), last: middle(tries.filter((t) => t.after !== null).map((t) => t.after)),
  };
}

/**
 * The numbers of the rows 22, 24, 26 and 27 over the runs that have the block. `rows`: rows of the
 * band table ({done, bot, specials}). judged: whether a row is held to its limit here (22 and 24 are
 * the newcomer's), ok: whether it keeps it, null where nothing was there to judge.
 */
export function specialsAmong(rows) {
  const mine = rows.filter((r) => r.specials);
  const S = mine.map((r) => r.specials);
  const newcomers = mine.length > 0 && mine.every((r) => r.bot === 'newcomer');
  const all = (pick) => S.flatMap(pick);
  const within = (v, limit) => (v === null ? null : v <= limit);
  const both = (...oks) => { const known = oks.filter((o) => o !== null); return known.length ? known.every(Boolean) : null; };

  const holds = all((s) => s.mole.holds);
  const yours = holds.filter((h) => h.whom === 'you');
  const L = SPECIAL_LIMITS;
  const mole = {
    met: share(S.filter((s) => s.met.includes('mole')).length, S.length),
    made: all((s) => s.made.filter((m) => m.id === 'mole' && !m.asked)).length,
    cracks: S.reduce((a, s) => a + s.mole.cracks, 0),
    avoided: share(S.reduce((a, s) => a + s.mole.missed, 0), S.reduce((a, s) => a + s.mole.cracks, 0)),
    held: share(S.filter((s) => s.mole.holds.some((h) => h.whom === 'you')).length, S.length),
    yours: yours.length, theirs: holds.length - yours.length,
    seconds: middle(holds.map((h) => h.seconds)), yourSeconds: middle(yours.map((h) => h.seconds)),
    health: middle(yours.map((h) => h.harm)), theirHealth: middle(holds.filter((h) => h.whom !== 'you').map((h) => h.harm)),
    by: tally(holds.map((h) => h.by)),
  };
  mole.judged = newcomers;
  mole.ok = both(newcomers && holds.length ? within(mole.held.share, L.mole.heldShare) : null, within(mole.seconds, L.mole.hold), within(mole.health, L.mole.health));

  const alarms = all((s) => s.gong.alarms);
  const lost = all((s) => s.tries.filter((t) => t.failed));
  const gong = {
    met: share(S.filter((s) => s.met.includes('gong')).length, S.length),
    killed: all((s) => s.made.filter((m) => m.id === 'gong' && m.how === 'dead' && !m.asked)).length,
    made: all((s) => s.made.filter((m) => m.id === 'gong' && !m.asked)).length,
    strokes: S.reduce((a, s) => a + s.gong.strokes, 0), brass: S.reduce((a, s) => a + s.gong.brass, 0),
    looks: S.reduce((a, s) => a + (s.gong.looks || 0), 0), calms: S.reduce((a, s) => a + (s.gong.calms || 0), 0),
    alarms: alarms.length, runs: share(S.filter((s) => s.gong.alarms.length > 0).length, S.length),
    by: tally(alarms.map((a) => a.by)),
    silent: middle(alarms.filter((a) => a.silent !== null).map((a) => a.silent)),
    harm: middle(alarms.map((a) => a.harm)), downs: alarms.reduce((a, x) => a + x.downs, 0),
    lost: share(alarms.filter((a) => a.lost).length, lost.length),
  };
  gong.judged = newcomers;
  gong.ok = both(newcomers && gong.strokes + alarms.length > 0 ? gong.runs.share >= L.gong.alarmShare[0] && gong.runs.share <= L.gong.alarmShare[1] : null, newcomers && alarms.length ? within(gong.lost.share, L.gong.lostShare) : null);

  const near = all((s) => s.near);
  const snuffers = all((s) => s.made.filter((m) => m.id === 'snuffer' && !m.asked));
  const lamp = {
    met: share(S.filter((s) => s.met.includes('snuffer')).length, S.length),
    made: snuffers.length, killed: snuffers.filter((m) => m.how === 'dead').length,
    strikes: S.reduce((a, s) => a + s.lamp.strikes, 0),
    out: S.reduce((a, s) => a + s.lamp.out.length, 0),
    outEach: snuffers.length ? S.reduce((a, s) => a + s.lamp.out.length, 0) / snuffers.length : null,
    relit: S.reduce((a, s) => a + s.lamp.relit.length, 0),
    near: near.length, bright: near.filter((n) => !n.dark).length,
    yard: yardOf(S),
  };
  lamp.judged = true;
  lamp.ok = near.length ? lamp.bright === 0 : null;

  const arrived = mine.filter((r) => r.done);
  const met = {
    share: share(arrived.filter((r) => r.specials.met.length >= L.met.kinds).length, arrived.length),
    kinds: tally(mine.map((r) => `${r.specials.met.length} of 3`)),
  };
  met.judged = arrived.length > 0;
  met.ok = met.judged ? met.share.share >= L.met.share : null;
  return { runs: mine.length, newcomers, mole, gong, lamp, met, inView: S.reduce((a, s) => a + s.inView, 0) };
}

/** The four rows as lines of the band table; none when no run has the block. */
export function specialsLines(b) {
  if (!b || b.runs === 0) return [];
  const { mole: m, gong: g, lamp: l, met } = b;
  const L = SPECIAL_LIMITS;
  const mark = (row) => (row.ok === false ? ' !' : '');
  const s = (v, unit, d = 1) => (v === null ? 'none' : `${v.toFixed(d)} ${unit}`);
  const told = (row) => (row.judged ? '' : ' (told: the shares are the newcomer\'s)');
  return [
    `  22 the Mole                         met in ${said(m.met)} of the runs, ${m.made} made; cracks ${m.cracks}, got away from ${said(m.avoided)}; ` +
      `the player held in ${said(m.held)} of the runs (at most ${L.mole.heldShare} %)${told(m)}, holds of the player ${m.yours}, of a companion ${m.theirs}, median ${s(m.seconds, 's')} (at most ${L.mole.hold} s; the player's ${s(m.yourSeconds, 's')}); ` +
      `health a hold cost, median: the player ${s(m.health, '', 0).trim()} (at most ${L.mole.health}), a companion ${s(m.theirHealth, '', 0).trim()}; freed by: ${counted(m.by)}${mark(m)}`,
    `  24 the Gong-Beater                  met in ${said(g.met)} of the runs, ${g.killed} of ${g.made} killed; strokes ${g.strokes}, rounds on its brass ${g.brass}; the player in its light ${g.looks} times, out of it in time ${g.calms}; ` +
      `an alarm in ${said(g.runs)} of the runs (${L.gong.alarmShare[0]} to ${L.gong.alarmShare[1]} %)${told(g)}, set off by: ${counted(g.by)}; silent after a median ${s(g.silent, 's')}; ` +
      `what an alarm cost: health of all four, median ${s(g.harm, '', 0).trim()}, falls ${g.downs}, lost tries ${said(g.lost)} (at most ${L.gong.lostShare} %)${mark(g)}`,
    `  26 the Lamp-Snuffer                 met in ${said(l.met)} of the runs, ${l.killed} of ${l.made} killed; strikes ${l.strikes}, lamps out ${l.out} (${l.outEach === null ? 'none made' : `${l.outEach.toFixed(2)} each`}), zones lit again ${l.relit}; ` +
      `infected made nearer than the band's 14 m, or by an entry nearer than 12: ${l.near}, of them outside a dark zone ${l.bright} (0, always)${mark(l)}` +
      (l.yard ? `; in the bus yard ${l.yard.n} came, ${l.yard.met} seen, ${l.yard.killed} killed, lamps out: ${Object.keys(l.yard.out).sort().map((k) => `${k} in ${l.yard.out[k]}`).join(', ')}, the last a median ${s(l.yard.last, 's')} after it came; lit again in ${l.yard.lit}` : ''),
    `  27 the three in a run               at least ${L.met.kinds} of them met in ${said(met.share)} of the runs that arrived (at least ${L.met.share} %)${mark(met)}; kinds met, all runs: ${counted(met.kinds)}; made in view ${b.inView}${b.inView > 0 ? ' !' : ''}`,
  ];
}
