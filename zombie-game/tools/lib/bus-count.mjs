// What a run of the journey says of its end at the Route 13 bus (src/campaign/bus.js): the block
// `bus` of a run file (tools/campaign-sim.mjs, tools/bus-hold.mjs) and the rows 29 to 35 of the band
// table (tools/campaign-band.mjs). Row 29 (the clock with a pause in it), row 32 (the yard's drawing
// budget) and row 33 (a player who does nothing) are measured by tools of their own and only
// named here.
//
// The records, over all tries of a run (collectBus below; it stands alone, because the harness
// carries its text into the page):
//   tries   [{try, from (the place the try began at: 'start' or a checkpoint's id), events: [[time,
//           phase, n, who]], clock (the chapter's clock at the USE), health ({at: the player's at the
//           USE, door: at the door's opening, board: at theirs}), falls [[time, who]], dead [the
//           same], hurts [[time, amount, kind]], ends: {time, failed, lost, t, state, aboard, left},
//           samples [[seconds of the event's clock, health, x, z, awake, nearest, companions on
//           their feet]]}]
//   made    infected made in the yard, and of them in somebody's view (or an edge of them)
//   stuck   infected in the yard that hunted for ten seconds and more without moving half a metre
//
// A try's own clock is the run's, seconds since the try was entered; "of the event" is the bus's
// clock, which counts from the USE and waits when it has to. In the block (busOf) what happened in a
// try is told in seconds of the run since the USE.

/** What the rows are judged by (the brief of the finale, section 12). */
export const BUS_LIMITS = {
  leave: { bot: 90, newcomer: 80 },         // per cent of those who start the bus and leave with it at that first try
  four: [50, 90],                           // per cent of the newcomer's finished runs in which all four leave
  retry: 25,                                // seconds from a try's start in the hall to the USE at the bus
  calls: 54, triangles: 87000,              // of a frame in the yard at its worst (tools/bus-hold.mjs --views)
};

/**
 * Collects the records in the page of a run. It must hold everything it needs.
 * @param {{hear: Function, now: () => number, tryNo: () => number, campaign: object, ctx: object}} api
 * @returns {{step: () => void, end: () => void, records: object}}  step: once a simulation step or a drawn frame;
 *   end: a try has ended (called before the next begins)
 */
export function collectBus(api) {
  const { hear, now, tryNo, campaign, ctx } = api;
  const records = { tries: [], made: [], stuck: [] };
  const marks = new Map();
  let cur = null;
  let sampled = -1;
  const part = () => campaign.part('bus');
  const clock = () => { const b = part(); return b && b.clock ? b.clock : null; };
  const zoneAt = (x, z) => { const c = campaign.chapter; const zone = c ? c.level.zoneAt(x, z) : null; return zone ? zone.id : null; };
  /** The yard: the zone the chapter's bus stands in. */
  const inYard = (x, z) => { const e = campaign.chapter && campaign.chapter.level.events.find((one) => one.kind === 'bus'); return !!e && zoneAt(x, z) === e.zone; };
  const r1 = (v) => +v.toFixed(1);
  const mine = () => {
    if (!cur || cur.try !== tryNo()) {
      const cp = campaign.snapshot().checkpoint;
      cur = { try: tryNo(), from: cp && cp.resumed ? cp.reached : 'start', events: [], clock: null, health: { at: null, door: null, board: null }, falls: [], dead: [], hurts: [], ends: null, samples: [] };
      records.tries.push(cur);
      sampled = -1;
      marks.clear();
    }
    return cur;
  };
  const running = () => { const c = clock(); return !!c && c.state !== 'waiting'; };
  hear('campaign:bus', (e) => {
    const t = mine();
    t.events.push([now(), e.phase, e.n, e.who]);
    const health = Math.round(ctx.player.health);
    if (e.phase === 'seat' && t.clock === null) { t.clock = r1(campaign.snapshot().clock); t.health.at = health; }
    if (e.phase === 'door') t.health.door = health;
    if (e.phase === 'board' && e.who === 'you') t.health.board = health;
  });
  const fell = (list, who) => { if (running()) mine()[list].push([now(), who]); };
  hear('campaign:down', () => fell('falls', 'you'));
  hear('campaign:squad:down', (e) => fell('falls', e.who));
  hear('campaign:squad:dead', (e) => fell('dead', e.who));
  hear('player:hurt', (e) => { if (running()) mine().hurts.push([now(), r1(e.amount), e.kind || '']); });
  hear('campaign:end', (e) => {
    const c = clock();
    const t = mine();
    t.ends = { time: now(), failed: !!e.failed, lost: e.lost || null, t: c ? r1(c.t) : 0, state: c ? c.state : 'none', aboard: e.aboard || null, left: e.left || null };
  });
  return {
    records,
    /** An infected was made at (x, z); view, edge: whether its middle, or an edge of it, stood in somebody's view. */
    made(x, z, view, edge) { if (inYard(x, z)) records.made.push([tryNo(), now(), r1(x), r1(z), view ? 1 : 0, edge ? 1 : 0]); },
    step() {
      const c = clock();
      if (!c) return;
      const t = mine();
      if (c.state === 'waiting' || c.state === 'left') return;
      const time = now();
      const p = ctx.player;
      if (Math.floor(time) !== sampled) {
        sampled = Math.floor(time);
        let awake = 0;
        let near = Infinity;
        for (const z of ctx.zombies.list) {
          if (!z.alive || z.dormant) continue;
          awake += 1;
          near = Math.min(near, Math.hypot(z.pos.x - p.pos.x, z.pos.z - p.pos.z));
        }
        const up = ctx.survivors.filter((b, i) => i > 0 && b.alive !== false && !b.downed).length;
        t.samples.push([r1(c.t), Math.round(p.health), r1(p.pos.x), r1(p.pos.z), awake, Number.isFinite(near) ? r1(near) : null, up]);
      }
      for (const z of ctx.zombies.list) {
        const d = Math.hypot(z.pos.x - p.pos.x, z.pos.z - p.pos.z);
        const waits = !z.alive || z.dormant || z.state !== 'chase' || d < 3 || !inYard(z.pos.x, z.pos.z) || (z.def.spit && d <= z.def.spit.maxRange);
        let m = marks.get(z);
        if (!m || m.id !== z.id) { m = { id: z.id, x: z.pos.x, z: z.pos.z, t: time, told: false }; marks.set(z, m); }
        if (waits || Math.hypot(z.pos.x - m.x, z.pos.z - m.z) >= 0.5) { m.x = z.pos.x; m.z = z.pos.z; m.t = time; m.told = false; continue; }
        if (time - m.t >= 10 && !m.told) { m.told = true; records.stuck.push([tryNo(), time, z.type, r1(z.pos.x), r1(z.pos.z)]); }
      }
    },
  };
}

const at = (t, phase, who) => { const e = t.events.find((x) => x[1] === phase && (who === undefined || x[3] === who)); return e ? e[0] : null; };
const r2 = (v) => (typeof v === 'number' ? +v.toFixed(2) : v);

/** The block of a run file from the records; null for a run that never saw a bus. */
export function busOf(raw) {
  if (!raw || !raw.tries.length) return null;
  const tries = raw.tries.map((t) => {
    const began = at(t, 'seat');
    const you = at(t, 'board', 'you');
    const door = at(t, 'door');
    return {
      try: t.try, from: t.from, began: r2(began), clock: t.clock,
      driver: began === null ? null : t.events.filter((e) => e[1] === 'seat').map((e) => e[3]),
      tries: t.events.filter((e) => e[1] === 'try').map((e) => r2(e[0] - began)),
      door: door === null ? null : r2(door - began), aboardAt: you === null ? null : r2(you - began),
      left: at(t, 'leave') !== null, aboard: t.ends && t.ends.aboard, behind: t.ends && t.ends.left,
      health: t.health, falls: t.falls.map((f) => [f[0], began === null ? null : r2(f[0] - began), f[1]]), dead: t.dead.map((f) => [f[0], began === null ? null : r2(f[0] - began), f[1]]), harm: Math.round(t.hurts.reduce((a, h) => a + h[1], 0)),
      ends: t.ends, most: t.samples.reduce((a, s) => Math.max(a, s[4]), 0), samples: t.samples, last: t.hurts.slice(-12),
    };
  });
  return { tries, made: raw.made.length, inView: raw.made.filter((m) => m[4]).length, edgeInView: raw.made.filter((m) => m[5]).length, seen: raw.made.filter((m) => m[4] || m[5]), stuck: raw.stuck };
}

const share = (k, n) => ({ k, n, share: n > 0 ? (100 * k) / n : null });
const said = (r) => (r.n > 0 ? `${r.share.toFixed(1)} % ± ${(100 * Math.sqrt(((r.k / r.n) * (1 - r.k / r.n)) / r.n)).toFixed(1)} (${r.k} of ${r.n})` : '0 of 0');
const middle = (values) => {
  if (!values.length) return null;
  const v = values.slice().sort((a, b) => a - b);
  const m = v.length >> 1;
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
};
const spread = (v, unit) => (v.length ? `${middle(v).toFixed(0)} ${unit} (${Math.min(...v).toFixed(0)} to ${Math.max(...v).toFixed(0)}, n ${v.length})` : 'none');

/** The numbers of the rows over the runs that have the block. `rows`: rows of the band table ({done, bot, bus}). */
export function busAmong(rows) {
  const mine = rows.filter((r) => r.bus);
  const newcomers = mine.length > 0 && mine.every((r) => r.bot === 'newcomer');
  const fights = mine.length > 0 && mine.every((r) => r.bot !== 'idle');
  // The first try of a run in which the bus was begun.
  const firsts = mine.map((r) => r.bus.tries.find((t) => t.began !== null)).filter(Boolean);
  const finished = mine.filter((r) => r.done).map((r) => r.bus.tries.at(-1)).filter((t) => t.left && t.aboard);
  const all = mine.flatMap((r) => r.bus.tries);
  const begun = all.filter((t) => t.began !== null);
  const L = BUS_LIMITS;
  const leave = share(firsts.filter((t) => t.left).length, firsts.length);
  const limit = newcomers ? L.leave.newcomer : L.leave.bot;
  const four = share(finished.filter((t) => t.aboard.length === 4).length, finished.length);
  const count = {};
  for (const t of finished) count[t.aboard.length] = (count[t.aboard.length] || 0) + 1;
  // From the start of a try in the hall to the hand at the bus.
  const again = all.filter((t) => t.from === 'hall' && t.began !== null).map((t) => t.began);
  const lost = {};
  for (const t of begun) if (!t.left) { const k = t.ends && t.ends.lost ? t.ends.lost : 'not ended'; lost[k] = (lost[k] || 0) + 1; }
  const falls = {};
  for (const t of begun) for (const f of t.falls) falls[f[2]] = (falls[f[2]] || 0) + 1;
  return {
    runs: mine.length, newcomers, begun: begun.length,
    leave, limit, leaveOk: fights && leave.n ? leave.share >= limit : null,
    four, fourJudged: newcomers, fourOk: newcomers && four.n ? four.share >= L.four[0] && four.share <= L.four[1] : null, count,
    falls, dead: begun.reduce((a, t) => a + t.dead.length, 0), lost,
    healthAt: begun.map((t) => t.health.at), healthDoor: begun.filter((t) => t.health.door !== null).map((t) => t.health.door),
    aboardAfter: begun.filter((t) => t.aboardAt !== null && t.door !== null).map((t) => t.aboardAt - t.door),
    most: begun.map((t) => t.most),
    made: mine.reduce((a, r) => a + r.bus.made, 0), inView: mine.reduce((a, r) => a + r.bus.inView, 0), edgeInView: mine.reduce((a, r) => a + r.bus.edgeInView, 0),
    stuck: mine.reduce((a, r) => a + r.bus.stuck.length, 0),
    again, againOk: again.length ? Math.max(...again) <= L.retry : null,
    clocks: firsts.map((t) => t.clock),
  };
}

/** The rows as lines of the band table; none when no run has the block. */
export function busLines(b) {
  if (!b || b.runs === 0) return [];
  const L = BUS_LIMITS;
  const mark = (ok) => (ok === false ? ' !' : '');
  const names = (o) => (Object.keys(o).length ? Object.keys(o).sort().map((k) => `${k} ${o[k]}`).join(', ') : 'none');
  return [
    `  30 leaving with the bus             of those who started it, at their first try there ${said(b.leave)} (at least ${b.limit} %)${mark(b.leaveOk)}; all four aboard in ${said(b.four)} of the finished runs` +
      `${b.fourJudged ? ` (${L.four[0]} to ${L.four[1]} %)` : ' (told: the band is the newcomer\'s)'}${mark(b.fourOk)}, by number aboard: ${names(b.count)}; falls in the yard with the bus started, ${b.begun} tries: ${names(b.falls)}, dead companions ${b.dead}; tries lost there: ${names(b.lost)}; ` +
      `the player's health at the hand on the door ${spread(b.healthAt, '')}, when it opens ${spread(b.healthDoor, '')}; in after the door ${spread(b.aboardAfter, 's')}; most awake ${spread(b.most, '')}`,
    `  31 the yard                         ${b.made} infected made there, in view ${b.inView} (an edge ${b.edgeInView}; 0, always)${b.inView > 0 ? ' !' : ''}; stuck for 10 s and more ${b.stuck} (0)${b.stuck > 0 ? ' !' : ''}`,
    `  34 a lost try to the next hand      from the start in the hall to the hand at the bus ${spread(b.again, 's')} (at most ${L.retry} s)${mark(b.againOk)}`,
    `  35 the clock at the bus             the chapter's clock at the first hand on its door: ${spread(b.clocks, 's')}`,
  ];
}
