// Synchronous event bus. Systems talk to each other through it whenever the sender does not
// need an answer (visuals, sound, HUD feedback, statistics).
//
// RULES
//  * emit() calls listeners immediately, in subscription order, inside the caller's stack.
//    (Menu clicks rely on this: 'ui:start' reaches pointer-lock/audio code inside the user gesture.)
//  * Vector3 values in payloads may be scratch objects owned by the emitter:
//    read them inside the listener, .clone()/.copy() if you need them later.
//  * Listeners must never throw; a throwing listener is caught and logged, the rest still run.
//    The log is rationed (see report() below): a listener bound to a frequent event fails many times
//    a second, and one line says as much as a thousand.
//
// EVENT CATALOGUE (name → payload). `Vec3` = THREE.Vector3 in world space.
//
//  game:start        {}                                  a new run began (everything was reset)
//  game:over         { stats }                           run ended; stats as built by main.js
//  game:pause        {}        game:resume {}
//  resize            { width, height }                   viewport size in CSS pixels
//  quality:change    { quality }                         ctx.quality was replaced/mutated
//  settings:change   { key, value }                      ctx.settings[key] changed (already applied)
//  input:lockchange  { locked }                          pointer lock gained/lost (desktop only)
//
//  ui:start          {}        player pressed "start" on the title menu
//  ui:restart        {}        "play again"/"restart"
//  ui:resume         {}        "continue" on the pause menu
//  ui:quit           {}        "back to title" from pause/game over
//  ui:setting        { key, value }                      player changed a setting in a menu
//  ui:click          {}        a menu button without its own ui:* event was pressed (settings, back)
//  ui:notify         { text, tone, word? }               tone: 'info' | 'good' | 'warn' — HUD toast; word() gives
//                                                        the text again in the language then in use
//
//  wave:start        { wave, total, isBoss }
//  wave:clear        { wave, intermission, bonus, flawless }
//  wave:countdown    { wave, seconds }                   whole seconds left before `wave` starts (3,2,1)
//
//  weapon:fire       { weaponId, muzzle:Vec3, dir:Vec3, hitZombie:boolean }   one trigger pull, after its pellets resolved
//  weapon:trace      { from:Vec3, to:Vec3, kind:'zombie'|'world'|'barrel'|'none', normal:Vec3|null, headshot:boolean, weaponId }
//  weapon:hit        { weaponId }                        a launcher shell's blast hurt a zombie (a bullet's hit is weapon:fire's hitZombie)
//  weapon:dryfire    { weaponId }
//  weapon:reload     { weaponId, duration }              reload started
//  weapon:reloaded   { weaponId }
//  weapon:switch     { weaponId }
//  weapon:unlock     { weaponId }
//  weapon:denied     { what:'slot'|'grenade', index }    the player asked for something not there: the key of a slot
//                                                        still locked (index = that slot), or a grenade with none left (index −1)
//  grenade:throw     { position:Vec3 }
//  grenade:bounce    { position:Vec3 }
//  explosion         { position:Vec3, radius, source:'grenade'|'barrel'|'exploder'|'launcher' }
//  shell:trail       { position:Vec3, vel:Vec3 }         a launcher shell in flight passed this point (one per few
//                                                        tens of cm of its path): where its trail of sparks goes
//
//  zombie:spawn      { zombie }
//  zombie:hit        { zombie, damage, point:Vec3, dir:Vec3, headshot, killed, source }   source: 'bullet'|'explosion'
//  zombie:killed     { zombie, type, position:Vec3, headshot, source, weaponId }
//  zombie:attack     { zombie, type, position:Vec3 }     melee swing started
//  zombie:groan      { type, position:Vec3 }             idle vocalisation
//  zombie:spit       { position:Vec3 }                   spitter launched a glob
//  acid:splash       { position:Vec3, radius }
//  boss:spawn        { zombie }
//  boss:telegraph    { zombie, kind:'charge'|'slam', duration }
//  boss:slam         { position:Vec3, radius }
//
//  player:hurt       { amount, health, sourcePos:Vec3|null, kind:'melee'|'acid'|'explosion'|'slam'|'charge' }
//  player:heal       { amount, health }
//  player:died       {}
//  player:step       { sprinting }                       footstep
//  player:jump       {}        player:land { speed }
//
//  pickup:spawn      { kind, position:Vec3 }             kind: 'ammo'|'health'|'grenade'|'double'|'infinite'|'crate'
//  pickup:collect    { kind, position:Vec3, weaponId?:string, label:string, word?:()=>string }  word: as in ui:notify
//  powerup:start     { kind:'double'|'infinite', duration }
//  powerup:end       { kind }
//  barrel:hit        { position:Vec3 }
//
//  score:add         { amount, reason:'kill'|'wave'|'flawless', headshot?:boolean, combo, multiplier, total }
//  combo:end         { count }

const REPORT_LIMIT = 20;          // console reports of throwing listeners in one session, before repeats are held back

export function createEvents() {
  /** @type {Map<string, Function[]>} */
  const map = new Map();
  /** @type {WeakMap<Function, string>} the failure each listener was last reported with */
  const reported = new WeakMap();
  let reports = 0;
  let heldBack = false;

  /**
   * Log a listener's failure. Its first one always is, at once: whoever looks for a broken listener must
   * find every one of them. The same failure again is not, and a listener that goes on failing in new
   * ways is reported only until the session has REPORT_LIMIT reports; one line then says so.
   */
  function report(name, fn, err) {
    const message = err instanceof Error ? err.message : typeof err === 'string' ? err : '';
    // Something registered by mistake that is no function cannot be a key: it is logged every time.
    const keyed = typeof fn === 'function' || (fn !== null && typeof fn === 'object');
    const known = keyed && reported.has(fn);
    if (known && reported.get(fn) === message) return;
    if (known && reports >= REPORT_LIMIT) {
      if (!heldBack) {
        heldBack = true;
        console.error(`[events] listeners keep throwing: after ${REPORT_LIMIT} reports only a listener's first failure is logged`);
      }
      return;
    }
    reports += 1;
    if (keyed) reported.set(fn, message);
    console.error(`[events] listener for "${name}" threw`, err);
  }

  function on(name, fn) {
    let list = map.get(name);
    if (!list) { list = []; map.set(name, list); }
    list.push(fn);
    return () => off(name, fn);
  }

  function off(name, fn) {
    const list = map.get(name);
    if (!list) return;
    const i = list.indexOf(fn);
    if (i >= 0) list.splice(i, 1);
  }

  function emit(name, payload) {
    const list = map.get(name);
    if (!list || list.length === 0) return;
    // Iterate over a snapshot so listeners may unsubscribe while being called.
    const snapshot = list.length === 1 ? list : list.slice();
    for (let i = 0; i < snapshot.length; i++) {
      const fn = snapshot[i];       // held here: a lone listener that unsubscribes itself empties the array it came from
      try {
        fn(payload);
      } catch (err) {
        report(name, fn, err);
      }
    }
  }

  return { on, off, emit };
}
