// The body of the phone player (botKind 'thumbs', src/campaign/bot.js): two thumbs on the glass.
//
// It writes nothing into ctx.input.state and never turns the player's view. Whatever a habit
// wishes for becomes touch events of the kind the page's touch layer listens to (src/input.js),
// sent to the layer's own elements at the places where the controls are on this screen: the
// stick under the left thumb; the view, the fire button, reload, the weapon button, 用 / USE and
// 药 / MED under the right. What the page makes of them (its sensitivity, its aim help, its
// auto-fire) is the page's, as it is for a person.
//
// The limits below are the owner's. They describe a person with
// two thumbs and are never tuned; test/campaign-touch.test.js holds each of them over a recorded
// run of the whole chapter, read from the events that arrived at the layer.
//
// A try that failed is taken up again by the same thumbs (owner's decision D-22): the failed
// screen stands for RETRY_WAIT seconds, then the right thumb taps its first button, on the
// button itself. The thumbs are the same thumbs in the next try: a new run forgets what the
// habits wished for, and keeps where the right thumb is and when it lifted, so that nothing
// begins sooner after a retry than the limits allow.
import { angleDelta, clamp } from '../../mathutil.js';
import { sparesTrigger } from '../../minds.js';

export const LIMITS = {
  REACTION: 0.45,        // seconds between a thing being there to notice and the thumbs acting on it
  DRAG_MAX: 240,         // px: no drag of the view is longer
  DRAG_SPEED: 1000,      // px a second: no drag is faster
  DRAG_REST: 0.12,       // seconds the thumb is up between two drags
  TRAVEL: 0.15,          // seconds a thumb takes from one control to another, doing nothing
  PRESSES: 4,            // presses of a button a second, for one thumb, at most
  AIM_ERROR: 0.05,       // radians, one standard deviation: where a drag ends is off by this, each way, drawn anew for every drag
};

// What the thumbs have learnt of this page: how far a drag turns the view (src/input.js; the test
// measures a drag on the real layer against these). A person knows it by feel.
const LOOK_RAD_PER_PX = 0.005; // at sensitivity 1, a slow drag
const LOOK_FAST_FROM = 250;    // px a second from which a drag turns the view more...
const LOOK_FAST_SPAN = 1500;   // ...over this many px a second...
const LOOK_FAST_GAIN = 0.6;    // ...up to this much more
const STICK_REACH = 0.8 / 2.2; // how far the knob travels, as a share of the width of the stick as it is drawn

// How this player uses its thumbs. Numbers of a person, like every habit's.
const WALK_PUSH = 0.85;        // share of the stick's travel the left thumb holds to walk: from 0.9 on the stick runs
const KNOB_SPEED = 600;        // px a second the left thumb moves on the stick
const DRAG_TIME = 0.12;        // seconds a short drag takes: the speed of a drag is its length over this, within the limit
const DRAG_SLOW = 60;          // px a second: no drag is slower than this
const LOOK_SLACK = 0.15;       // radians: a view this near the way it wants to look along is left alone
const THING_WITHIN = 0.02;     // radians: this near a mark that is no body and no target of the page the view is on it
const TAP_TIME = 0.08;         // seconds a thumb stays on a button it taps
const TAP_PATIENCE = 0.5;      // seconds after a tap on reload or the weapon button before it presses again
const GUN_PATIENCE = 3;        // seconds a gun that was asked for is still wanted
const STUBBORN = 0.6;          // seconds, beyond what the gun takes between two shots, that the crosshair lies on something awake and no shot comes before the thumb goes to the fire button
const SEE = 60;                // metres the crosshair is followed to
const RETRY_WAIT = 2;          // seconds the failed screen stands before the thumb presses its first button: what a person needs to take it in
const EDGE = 6;                // px a thumb keeps from the edge of the zone it comes down in
const CLEAR = 4;               // px a thumb that starts a drag keeps from every button

const LEFT = 0;                // the touch identifiers of the two thumbs
const RIGHT = 1;

/**
 * @param {object} ctx  the shared context (player, zombies, world, weapons, settings)
 * @param {object} me   the bot's senses and its own random numbers (src/campaign/bot.js)
 * @returns the body's hands, as createBot's `me` hands the habits' wishes on (see createKeys there)
 */
export function createThumbs(ctx, me) {
  const eye = { x: 0, y: 0, z: 0, set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; } };
  const aim = { x: 0, y: 0, z: 0, set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; } };
  const wish = { view: null, move: null, fire: null, reload: false, heal: false, use: false };
  const left = { id: LEFT, down: false, x: 0, y: 0, el: null, last: null, ox: 0, oy: 0, travel: 0 };
  const right = { id: RIGHT, down: false, x: 0, y: 0, el: null, last: null, at: null, job: null, liftedAt: -Infinity, pressedAt: -Infinity, dragEndedAt: -Infinity };
  let now = 0;                 // seconds this body has played
  let wantGun = null;          // the slot asked for, until it is in the hand or forgotten
  let wantGunUntil = 0;
  let reloadQuiet = 0;         // no tap on reload before this time
  let swapQuiet = 0;           // nor on the weapon button
  let firePressed = false;     // the fire button was pressed for a pull since pull() was last asked
  let onSince = null;          // since when the crosshair has lain on the awake zombie the view is put on
  let lastShot = -Infinity;    // when the gun in the hand last fired
  let lastSlot = null;
  let lastMag = 0;
  let canFire = false;         // the gun in the hand has a round in it and is not being reloaded
  let cycle = 0;               // seconds the gun in the hand takes between two shots
  let stats = null;
  let retry = null;            // the timer of the press on the failed screen that is on its way

  function fresh() {
    // What the thumbs did, for the harness: counts, the error drawn for every drag (radians, yaw and
    // pitch), how long the zombie a drag was for had been there to notice, and how often a thumb
    // found no control where it meant to press.
    stats = { drags: 0, taps: 0, holds: 0, missed: 0, errors: [], reactions: [] };
    me.stats.thumbs = stats;
  }

  /**
   * A run begins. What the habits wished for is forgotten; the thumbs are not new ones: where the
   * right thumb is, and when it last lifted, pressed and ended a drag, stay (as times before this
   * run's first step), so the first drag and the first press of a try keep the limits against
   * the last touch of the try before, the press on the failed screen included. The body's clock
   * stands while nobody plays, so the rest it counts is never longer than the one that was.
   */
  function reset() {
    letGo();
    forget();
    wish.view = null; wish.move = null; wish.fire = null; wish.reload = false; wish.heal = false; wish.use = false;
    right.job = null;
    right.liftedAt -= now; right.pressedAt -= now; right.dragEndedAt -= now;
    now = 0;
    wantGun = null;
    reloadQuiet = 0;
    swapQuiet = 0;
    firePressed = false;
    onSince = null;
    lastShot = -Infinity;
    lastSlot = null;
    canFire = false;
    cycle = 0;
    fresh();
  }

  // ---- the page: the layer's own elements, where they are now ------------------------------------

  /** The touch layer while it is shown, or null: no touch controls on this page, or a menu is up. */
  function layerNow() {
    const doc = globalThis.document;
    const root = doc && typeof doc.getElementById === 'function' ? doc.getElementById('touch-root') : null;
    const layer = root && typeof root.querySelector === 'function' ? root.querySelector('.tc-layer') : null;
    return layer && !layer.hidden ? layer : null;
  }

  /** A control of the layer by its role, when it is there to be touched: {el, rect}; else null. */
  function control(layer, role) {
    const el = layer.querySelector(`[data-tc="${role}"]`);
    if (!el || el.hidden) return null;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0 ? { el, rect } : null;
  }

  /**
   * The element a finger at (x, y) would really come down on, when it is `el` or a part of it;
   * null when something else lies there. A page that cannot be asked is taken at its word.
   */
  function under(el, x, y) {
    const doc = globalThis.document;
    if (!doc || typeof doc.elementFromPoint !== 'function') return el;
    const found = doc.elementFromPoint(x, y);
    return found && (found === el || el.contains(found)) ? found : null;
  }

  // ---- touch events -------------------------------------------------------------------------------

  function send(type, thumb, x, y) {
    const el = thumb.el;
    const touch = new globalThis.Touch({
      identifier: thumb.id, target: el, clientX: x, clientY: y, pageX: x, pageY: y, screenX: x, screenY: y,
      radiusX: 11, radiusY: 11, rotationAngle: 0, force: type === 'touchend' ? 0 : 0.5,
    });
    const other = thumb === left ? right : left;
    const touches = [];
    if (other.down && other.last) touches.push(other.last);
    if (type !== 'touchend') touches.push(touch);
    thumb.last = type === 'touchend' ? null : touch;
    thumb.x = x;
    thumb.y = y;
    el.dispatchEvent(new globalThis.TouchEvent(type, {
      bubbles: true, cancelable: true, composed: true,
      touches, targetTouches: touches.filter((t) => t.target === el), changedTouches: [touch],
    }));
  }

  /** A thumb comes down on a control at (x, y). False, and counted, when the control is not what lies there. */
  function down(thumb, el, x, y) {
    const target = under(el, x, y);
    if (!target) { stats.missed += 1; return false; }
    thumb.el = target;
    thumb.down = true;
    send('touchstart', thumb, x, y);
    return true;
  }

  function up(thumb) {
    if (!thumb.down) return;
    thumb.down = false;
    send('touchend', thumb, thumb.x, thumb.y);
  }

  /** Both thumbs off the glass: nobody plays, or the controls are not shown. */
  function letGo() {
    const can = typeof globalThis.TouchEvent === 'function' && typeof globalThis.Touch === 'function';
    for (const thumb of [left, right]) {
      if (thumb.down && can && thumb.el) up(thumb);
      thumb.down = false;
      thumb.last = null;
    }
    if (right.job) {
      if (right.job.kind === 'drag' || right.job.kind === 'lift') right.dragEndedAt = now;
      right.liftedAt = now;
      right.job = null;
    }
  }

  // ---- between two tries: the failed screen -----------------------------------------------------------

  /** The first button of the failed screen while that screen is up: {el, x, y} of its middle, or null. */
  function firstButton() {
    const doc = globalThis.document;
    const root = doc && typeof doc.getElementById === 'function' ? doc.getElementById('hud-root') : null;
    if (!root || !root.dataset || root.dataset.screen !== 'chapterend' || root.dataset.end !== 'failed') return null;
    for (const el of root.querySelectorAll('button')) {
      if (el.hidden || el.disabled) continue;
      const rect = el.getBoundingClientRect();
      if (!(rect.width > 0 && rect.height > 0)) continue;
      return { el, x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    }
    return null;
  }

  function forget() {
    if (retry !== null && typeof globalThis.clearTimeout === 'function') globalThis.clearTimeout(retry);
    retry = null;
  }

  /**
   * The try this body played has failed. After RETRY_WAIT seconds the right thumb taps the first
   * button of the failed screen: it comes down on what lies at the button's middle, lifts
   * TAP_TIME later, and the button gets the click a browser makes of a tap (a touch a script
   * sends makes none by itself). `still()` is asked before the press: false, and nothing is pressed.
   */
  function failed(still = () => true) {
    forget();
    if (typeof globalThis.setTimeout !== 'function' || typeof globalThis.TouchEvent !== 'function' || typeof globalThis.Touch !== 'function') return;
    letGo();
    retry = globalThis.setTimeout(() => {
      retry = null;
      const button = still() ? firstButton() : null;
      if (!button || right.down) return;
      if (!stats) fresh();
      if (!down(right, button.el, button.x, button.y)) return;
      stats.taps += 1;
      stats.retries = (stats.retries || 0) + 1;
      retry = globalThis.setTimeout(() => {
        retry = null;
        // The thumb is over that button now, and has just pressed and lifted: the next try's first
        // touch is a travel and a press's rest away.
        up(right);
        right.at = 'retry';
        right.job = null;
        right.pressedAt = now;
        right.liftedAt = now;
        const pressed = button.el;
        if (still() && firstButton() && typeof pressed.click === 'function') pressed.click();
      }, TAP_TIME * 1000);
    }, RETRY_WAIT * 1000);
  }

  // ---- what the player sees ------------------------------------------------------------------------

  const isBody = (mark) => !!mark && typeof mark.radius === 'number' && !!mark.pos;

  /** Does the crosshair lie on this zombie, with nothing solid before it? */
  function crosshairOn(zombie) {
    const player = ctx.player;
    if (!ctx.zombies || typeof ctx.zombies.raycast !== 'function') return false;
    player.getEyePosition(eye);
    player.getAimDirection(aim);
    const hit = ctx.zombies.raycast(eye, aim, SEE);
    if (!hit || hit.zombie !== zombie) return false;
    const dist = hit.dist;
    const wall = ctx.world && typeof ctx.world.raycast === 'function' ? ctx.world.raycast(eye, aim, dist) : null;
    return !wall || wall.dist >= dist;
  }

  /** A thing a shot can find that is no body: a target of the chapter's drum set (the gate's loudspeaker). */
  const isThing = (mark) => !!mark && mark.target === true;

  /**
   * Does the crosshair lie on this thing: would a shot along it find the thing, with nothing solid before
   * it? Asked of the page as a gun asks (the drum set of the place), so on this page it is the thing's
   * bracket that counts while the page says so (src/campaign/events.js).
   */
  function crosshairOnThing(thing) {
    const player = ctx.player;
    if (!ctx.barrels || typeof ctx.barrels.raycast !== 'function') return false;
    player.getEyePosition(eye);
    player.getAimDirection(aim);
    const hit = ctx.barrels.raycast(eye, aim, SEE);
    if (!hit || hit.barrel !== thing) return false;
    const dist = hit.dist;
    const wall = ctx.world && typeof ctx.world.raycast === 'function' ? ctx.world.raycast(eye, aim, dist) : null;
    return !wall || wall.dist >= dist;
  }

  /** The page's auto-fire is on (its default), so the gun fires by itself at what is awake under the crosshair. */
  const autoFire = () => !ctx.settings || ctx.settings.autoFire !== false;

  /**
   * Is `mark` something the page's auto-fire shoots by itself when the crosshair is on it? A body that is
   * awake (but for one whose definition spares it: the journey's Gong-Beater); and the gate's loudspeaker
   * while the gate part says its bracket is its target (`wide`).
   */
  function firesByItself(mark) {
    if (!autoFire()) return false;
    if (isBody(mark)) return !mark.dormant && !sparesTrigger(mark);
    if (!isThing(mark)) return false;
    const gate = ctx.campaign && ctx.campaign.part ? ctx.campaign.part('gate') : null;
    return !!gate && gate.speaker === mark && gate.wide === true;
  }

  /**
   * The gun does not fire by itself though it could: the crosshair has lain on something awake (or
   * on a thing the page's auto-fire takes), the gun is loaded, and more time has gone by than it
   * takes between two shots (a rifle held from the hip beyond its reach, for one). A person presses
   * the button then; nobody presses it at an empty gun or between two shells of a pump gun.
   */
  const refuses = () => canFire && onSince !== null && now - onSince > STUBBORN && now - lastShot > STUBBORN + cycle;

  // ---- the left thumb: the stick ---------------------------------------------------------------------

  function stepLeft(dt, layer) {
    if (!left.down) {
      if (!wish.move) return;
      const zone = control(layer, 'move');
      const stick = layer.querySelector('.tc-stick');
      if (!zone || !stick) { stats.missed += 1; return; }
      // Where the stick is drawn at rest is where the thumb comes down.
      const drawn = stick.getBoundingClientRect();
      const x = clamp(drawn.left + drawn.width / 2, zone.rect.left + EDGE, zone.rect.right - EDGE);
      const y = clamp(drawn.top + drawn.height / 2, zone.rect.top + EDGE, zone.rect.bottom - EDGE);
      if (!down(left, zone.el, x, y)) return;
      left.ox = x;
      left.oy = y;
      left.travel = drawn.width * STICK_REACH;
      return;                    // the push begins with the next frame
    }
    // Up the glass is forward. A stop is the knob back in the middle, the thumb resting on it.
    const push = wish.move ? left.travel * (wish.move.sprint ? 1 : WALK_PUSH) : 0;
    const tx = left.ox + (wish.move ? wish.move.x * push : 0);
    const ty = left.oy - (wish.move ? wish.move.y * push : 0);
    const dx = tx - left.x;
    const dy = ty - left.y;
    const d = Math.hypot(dx, dy);
    if (d < 0.05) return;
    const k = Math.min(1, (KNOB_SPEED * dt) / d);
    send('touchmove', left, left.x + dx * k, left.y + dy * k);
  }

  // ---- the right thumb: the view and the buttons ----------------------------------------------------

  /** Radians a drag of `length` px at `speed` px a second turns the view on this page. */
  function turnOf(length, speed) {
    const sens = ctx.settings && ctx.settings.sensitivity > 0 ? +ctx.settings.sensitivity : 1;
    const boost = clamp((speed - LOOK_FAST_FROM) / LOOK_FAST_SPAN, 0, 1);
    return length * LOOK_RAD_PER_PX * sens * (1 + LOOK_FAST_GAIN * boost);
  }
  const speedOf = (length) => clamp(length / DRAG_TIME, DRAG_SLOW, LIMITS.DRAG_SPEED);

  /** The px a drag must be long to turn the view by `angle`, at the speed a drag of that length has; DRAG_MAX at most. */
  function lengthFor(angle) {
    if (turnOf(LIMITS.DRAG_MAX, speedOf(LIMITS.DRAG_MAX)) <= angle) return LIMITS.DRAG_MAX;
    let lo = 0;
    let hi = LIMITS.DRAG_MAX;
    for (let i = 0; i < 24; i++) {
      const mid = (lo + hi) / 2;
      if (turnOf(mid, speedOf(mid)) < angle) lo = mid; else hi = mid;
    }
    return hi;
  }

  const bell = () => (me.rand() + me.rand() + me.rand() - 1.5) * 2;

  /**
   * The drag the view wish asks for now, or null when the view is where it should be: the
   * crosshair on the body it is being put on, or near enough the way it wants to look along.
   * Where the drag ends is off by the thumb's error, drawn here, before the page's aim help.
   */
  function planDrag(layer) {
    const view = wish.view;
    if (!view) return null;
    const player = ctx.player;
    let dyaw = angleDelta(player.yaw, view.yaw);
    let dpitch = view.pitch - player.pitch;
    if (isBody(view.mark)) {
      if (crosshairOn(view.mark)) return null;
    } else if (isThing(view.mark) && crosshairOnThing(view.mark)) {
      return null;               // in its bracket, or on the thing itself: the thumb rests
    } else if (Math.hypot(dyaw, dpitch) <= (view.mark ? THING_WITHIN : LOOK_SLACK)) {
      return null;
    }
    const zone = control(layer, 'look');
    if (!zone) { stats.missed += 1; return null; }
    const ex = bell() * LIMITS.AIM_ERROR;
    const ey = bell() * LIMITS.AIM_ERROR;
    dyaw += ex;
    dpitch += ey;
    const angle = Math.hypot(dyaw, dpitch);
    if (angle < 1e-6) return null;
    let length = lengthFor(angle);
    const speed = speedOf(length);
    // A drag to the right turns the view to the right (the yaw falls); a drag down looks down.
    const flip = ctx.settings && ctx.settings.invertY ? -1 : 1;
    const ux = -dyaw / angle;
    const uy = (-dpitch / angle) * flip;

    // Where the thumb comes down: so that the middle of the drag lies on the free part of the view's
    // side, on the zone itself and clear of every button; and it ends on the glass.
    const page = layer.getBoundingClientRect();
    const z = zone.rect;
    const homeX = z.left + Math.min(z.width * 0.3, 130);
    const homeY = z.top + z.height * 0.45;
    let sx = clamp(homeX - (ux * length) / 2, z.left + EDGE, z.right - EDGE);
    let sy = clamp(homeY - (uy * length) / 2, z.top + EDGE, z.bottom - EDGE);
    const buttons = [];
    for (const el of layer.querySelectorAll('.tc-btn')) {
      if (el.hidden) continue;
      const r = el.getBoundingClientRect();
      if (r.width > 0) buttons.push(r);
    }
    const onButton = (x, y) => buttons.some((r) => x > r.left - CLEAR && x < r.right + CLEAR && y > r.top - CLEAR && y < r.bottom + CLEAR);
    for (let tries = 0; onButton(sx, sy) && tries < 12; tries++) sx -= 20;
    if (onButton(sx, sy) || sx < z.left + EDGE) { stats.missed += 1; return null; }
    // The end stays on the glass: a drag that would leave it is as long as there is room for.
    let room = 1;
    if (ux > 0) room = Math.min(room, (page.right - EDGE - sx) / (ux * length));
    if (ux < 0) room = Math.min(room, (page.left + EDGE - sx) / (ux * length));
    if (uy > 0) room = Math.min(room, (page.bottom - EDGE - sy) / (uy * length));
    if (uy < 0) room = Math.min(room, (page.top + EDGE - sy) / (uy * length));
    length *= clamp(room, 0, 1);
    if (length < 0.2) return null;
    let since = null;
    if (isBody(view.mark)) {
      for (const list of [me.awake, me.asleep]) for (const e of list) if (e.z === view.mark) since = e.since;
    }
    return { el: zone.el, sx, sy, ux, uy, length, speed, ex, ey, since };
  }

  /** Lift the right thumb from what it is on; it stays over that control. */
  function lift() {
    const job = right.job;
    up(right);
    right.liftedAt = now;
    if (job && (job.kind === 'drag' || job.kind === 'lift')) right.dragEndedAt = now;
    right.job = null;
  }

  /** What the right thumb would do next, most pressing first: {role, kind, plan?} or null. */
  function choose(layer) {
    if (wish.heal && control(layer, 'med')) return { role: 'med', kind: 'hold' };
    if (wish.use && control(layer, 'use')) return { role: 'use', kind: 'hold' };
    if (wish.reload && now >= reloadQuiet && control(layer, 'reload')) return { role: 'reload', kind: 'tap' };
    if (wantGun !== null && now >= swapQuiet && control(layer, 'swap')) return { role: 'swap', kind: 'tap' };
    if (wish.fire && control(layer, 'fire')) return { role: 'fire', kind: wish.fire.held ? 'hold' : 'tap' };
    const plan = planDrag(layer);
    return plan ? { role: 'look', kind: 'drag', plan } : null;
  }

  const stillHeld = (role) => (role === 'med' ? wish.heal : role === 'use' ? wish.use : role === 'fire' ? !!(wish.fire && wish.fire.held) : false);

  function stepRight(dt, layer) {
    const job = right.job;
    if (job) {
      if (job.kind === 'travel') {
        if (now < job.until) return;
        right.at = job.to;        // over the control it went for; what it does there is chosen afresh
        right.job = null;
      } else if (job.kind === 'drag') {
        const step = Math.min(job.left, job.speed * dt);
        job.left -= step;
        send('touchmove', right, right.x + job.ux * step, right.y + job.uy * step);
        if (job.left <= 1e-6) job.kind = 'lift';
        return;
      } else if (job.kind === 'lift') {
        lift();
        return;
      } else if (job.kind === 'tap') {
        if (now >= job.until) lift();
        return;
      } else if (job.kind === 'hold') {
        // Held for as long as it is wished for and the button is there.
        if (!stillHeld(job.role) || !control(layer, job.role)) lift();
        return;
      }
    }

    const want = choose(layer);
    if (!want) return;
    if (right.at !== null && right.at !== want.role) {
      right.job = { kind: 'travel', to: want.role, until: Math.max(now, right.liftedAt) + LIMITS.TRAVEL };
      return;
    }
    if (want.kind === 'drag') {
      if (now - right.dragEndedAt < LIMITS.DRAG_REST) return;
      const p = want.plan;
      if (!down(right, p.el, p.sx, p.sy)) return;
      right.at = 'look';
      right.job = { kind: 'drag', ux: p.ux, uy: p.uy, left: p.length, speed: p.speed };
      stats.drags += 1;
      stats.errors.push([+p.ex.toFixed(5), +p.ey.toFixed(5)]);
      if (p.since !== null) stats.reactions.push(+p.since.toFixed(3));
      return;
    }
    if (now - right.pressedAt < 1 / LIMITS.PRESSES) return;
    const button = control(layer, want.role);
    if (!button) return;
    const x = button.rect.left + button.rect.width / 2;
    const y = button.rect.top + button.rect.height / 2;
    if (!down(right, button.el, x, y)) return;
    right.at = want.role;
    right.pressedAt = now;
    if (want.kind === 'hold') {
      right.job = { kind: 'hold', role: want.role };
      stats.holds += 1;
    } else {
      right.job = { kind: 'tap', until: now + TAP_TIME };
      stats.taps += 1;
      if (want.role === 'reload') reloadQuiet = now + TAP_PATIENCE;
      if (want.role === 'swap') swapQuiet = now + TAP_PATIENCE;
    }
    if (want.role === 'fire') firePressed = true;
  }

  // ---- the body, as the bot asks it -------------------------------------------------------------------

  return {
    reset,
    failed,
    begin(dt) {
      if (!stats || me.stats.thumbs !== stats) fresh();
      now += dt;
      wish.view = null; wish.move = null; wish.fire = null; wish.reload = false; wish.heal = false; wish.use = false;
    },
    idle() { letGo(); },
    end(dt) {
      const layer = layerNow();
      if (!layer || typeof globalThis.TouchEvent !== 'function' || typeof globalThis.Touch !== 'function') { letGo(); return; }
      // What the player sees of its gun: whether it has just fired, and which one it is.
      const weapons = ctx.weapons;
      const slot = weapons ? weapons.current : null;
      if (slot) {
        if (slot === lastSlot && slot.mag < lastMag) lastShot = now;
        // A gun just taken into the hand has not refused anything yet.
        if (slot !== lastSlot) lastShot = now;
        lastSlot = slot;
        lastMag = slot.mag;
        canFire = slot.mag > 0 && !slot.reloading;
        cycle = slot.def && slot.def.rpm > 0 ? 60 / slot.def.rpm : 0;
        if (wantGun !== null && (weapons.slots[wantGun] === slot || now > wantGunUntil)) wantGun = null;
      }
      const mark = wish.view ? wish.view.mark : null;
      const lies = isBody(mark) ? !mark.dormant && crosshairOn(mark) : firesByItself(mark) && crosshairOnThing(mark);
      if (lies) { if (onSince === null) onSince = now; } else onSince = null;
      stepLeft(dt, layer);
      stepRight(dt, layer);
    },

    turn(yaw, pitch, dt, mark) {
      wish.view = { yaw, pitch, mark: mark || null };
      return Math.hypot(angleDelta(ctx.player.yaw, yaw), pitch - ctx.player.pitch);
    },
    walk(wx, wz, sprint) {
      // The stick is pushed as the view stands: forward is (-sin yaw, -cos yaw), right is (cos yaw, -sin yaw).
      const sin = Math.sin(ctx.player.yaw);
      const cos = Math.cos(ctx.player.yaw);
      wish.move = { x: wx * cos - wz * sin, y: -wx * sin - wz * cos, sprint: !!sprint };
    },
    stop() { wish.move = null; },
    pull(mark) {
      const was = firePressed;
      firePressed = false;
      // What is awake under the crosshair the gun shoots by itself, and the gate's loudspeaker in its
      // bracket while the hold runs. The thumb goes to the fire button for what sleeps, for any other
      // thing that is no body, and when the gun stubbornly does not fire.
      if (!firesByItself(mark) || refuses()) wish.fire = { held: false };
      return was;
    },
    hold(mark) {
      if (!firesByItself(mark) || refuses()) wish.fire = { held: true };
      const was = firePressed;
      firePressed = false;
      return was;
    },
    onMark(leftOver, within, mark) {
      if (isBody(mark)) return crosshairOn(mark);
      return (isThing(mark) && crosshairOnThing(mark)) || leftOver <= Math.max(within, THING_WITHIN);
    },
    aimError() { return 0; },
    reload() { wish.reload = true; },
    gun(index) { wantGun = index; wantGunUntil = now + GUN_PATIENCE; },
    // This player has no use for the scope button: its sights stay down.
    sights() {},
    use() { wish.use = true; },
    heal() { wish.heal = true; },
  };
}
