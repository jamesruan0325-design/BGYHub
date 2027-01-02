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
//  campaign:end      { chapter, done, failed, time, metres, progress, downs, retries, checkpoint, downsAll, next? }   a
//                                                      campaign run ended, finished (done) or failed; game:over is not sent
//                                                      for it. time, downs, retries are the result (time: the chapter's clock,
//                                                      which the first shutter starts; downs: times the player went
//                                                      down on the line of play that got here; retries: times the chapter
//                                                      failed and was taken up again); checkpoint: the id of the last one
//                                                      reached; downsAll: times down in every try since the chapter was
//                                                      begun, the lost ones included. A failed run has next {id, zh, en,
//                                                      beyond, health, clock}: the checkpoint the next try starts at, its
//                                                      two names, whether it lies beyond the chapter's start, and the
//                                                      health and the clock that try begins with. A chapter finished at the
//                                                      Route 13 bus has view 'bus': where its last picture is taken from
//                                                      (the level's endView, src/campaign/level.js), aboard: ['you', ...ids], who
//                                                      left with it, and left: the ids of who lay on the ground or was
//                                                      dead then. It is sent with the end screen: after the scene
//                                                      in which that bus drives away. One finished behind the storehouse's
//                                                      door has view 'store', disturbed: how many of those who watch the film
//                                                      the player has disturbed, and fewest: the fewest of any finished run
//                                                      before it, or null; neither where the run does not know its number
//  campaign:scene    { key, who, seconds }              somebody says something in the scene a chapter ends with
//                                                      (src/campaign/storeout.js): key: the line in the string table, who: whose
//                                                      name goes before it (campaign.squad.name.*), seconds: until the next one.
//                                                      key null: nothing is said any more, and what stood there goes
//  campaign:door     { id, kind:'shutter'|'gate', step, open, resumed? }   a door of the chapter has moved; open: a body
//                                                      can pass. A shutter that opens while the director rests starts the road.
//                                                      resumed: nobody worked it, the run began beyond it
//  campaign:use      { id, kind, verb, time, still, blocked, refused }   the thing in reach of the player changed (id null:
//                                                      nothing). kind 'kick'|'mate'|'fuse'|'chain'|'event'; verb and blocked are
//                                                      keys of the string table; time: seconds to work it; still: standing
//                                                      beside it works it; refused: null, or why it cannot be worked now, the
//                                                      short name of `blocked`: at the last shutter 'outside' (another
//                                                      survivor is not in yet) or 'doorway' (step further in); at the first
//                                                      shutter 'gear' (the room's found gun lies untaken), at the bus's
//                                                      door 'driver' (who is to drive lies on the ground), and at
//                                                      the shutter that leads out of a room on the way 'south' (the
//                                                      one the squad came in by still stands open)
//  campaign:ring     { id, kind, by:'use'|'still', state:'begin'|'break'|'done', progress }   the ring on that thing began
//                                                      to fill, emptied before it was full, or is full (the thing is done).
//                                                      When the thing names somebody new it breaks and begins in one step
//  campaign:gate     { id, state:'start'|'step'|'end'|'open', step, steps, elapsed, remaining, seconds, why? }   the gate's
//                                                      event: the control box was used; a step began (the leaves slide); the hold
//                                                      ended (why 'time'|'passed'); the gate stands open
//  campaign:bus      { phase, n, of, who, x, z }        the Route 13 bus in the yard (src/campaign/bus.js). phase 'seat': `who`
//                                                      is to drive and on the way to the wheel (null: nobody lives who
//                                                      could, the player turned the key; again when it passes to another
//                                                      or when the driver got out to lift the player); 'board': `who`
//                                                      ('you' or a companion) is in; 'try': try number n of `of`; 'catch':
//                                                      that one caught, the engine runs; 'door': the door opens;
//                                                      'leave': it leaves, and the run ends. x, z: its front door
//  campaign:notice   { id, n, runners, elapsed }        the loudspeaker played notice number n, which calls that many runners
//  campaign:speaker  { id, state:'hit'|'out', health, saved, amount }   the loudspeaker was hurt, or shot out (saved: seconds
//                                                      taken off the gate's remaining time)
//  campaign:state    { state, from, why, time, metres } the director changed state: 'quiet'|'dread'|'tide'|'lull'|'hold'
//                                                      why 'pass' (from 'dread' to 'quiet'): a Dread passed with no tide; no campaign:tide follows
//  campaign:tide     { index, side:'ahead'|'behind', seconds, total, metres, progress, strain }   a tide's warning: its
//                                                      first pulse comes from `side` in `seconds`
//  campaign:spawn    { type, x, z, side, why, via:'cell'|'entry' }   an ordered zombie was created on a hidden place
//  campaign:stander  { index, type, x, z, zone, lamp }  a Stander was created, asleep, on Stander spot number `index`
//  campaign:wake     { why:'near'|'view'|'hurt'|'shot'|'chain'|'alarm', index, type, x, z }   a Stander woke. In a chapter
//                                                      that plays before a sheet why is 'touch'|'shot'|'dark'|'over', and index
//                                                      null for one that was no Stander
//  campaign:cull     { why:'behind'|'lost'|'stuck', type, x, z, asleep }   a zombie was taken out without a trace
//  campaign:item     { spot, item:'box'|'ammo' }        the director wants this laid on item spot number `spot`
//  campaign:lay      { id, kind:'box'|'ammo'|'grenade'|'gun', gun, spot, x, z, tier, why:'start'|'need' }   a thing lies
//                                                      on the road now (gun: the weapon id, for a gun)
//  campaign:take     { id, kind, gun, spot, x, z, tier, time, boxes?, grenades?, share?, inHand? }   the player took it;
//                                                      inHand true: a gun that went into the hand at once
//  campaign:full     { id, kind, spot }                 the player stands on a thing there is no room for; once a visit
//  campaign:heal     { phase:'start'|'cancel'|'done'|'refused', ... }   the medicine box. start {seconds, down}: the
//                                                      hold began; cancel: let go before the end; done {healed, health,
//                                                      stood, boxes}: used; refused {why:'none'|'full'}: held with no
//                                                      box, or with nothing to heal
//  campaign:down     { count, bar, time, x, z, zone, metres, state, boxes }   the player went down: `bar` seconds to
//                                                      live, `state` the director's at that moment
//  campaign:downhit  { cost, bar }                      a blow taken while down took `cost` seconds off the bar
//  campaign:stand    { health, by:'box'|'lift', boxes, time, shoved, grace }  the player is on their feet again; shoved:
//                                                      how many infected were pushed back to make room; grace: seconds in
//                                                      which nothing harms the player
//  campaign:giveup   { }                                the player, down with no way up, held the use control to the end: the
//                                                      try is given up. 'campaign:dead' and the failed run follow at once
//  campaign:dead     { time, downs, zone, metres, state }   the bar ran out; `state`: the director's at the last going
//                                                      down. The chapter has failed
//  campaign:squad:placed { who, why:'far'|'lost', x, z, metres, from }   a companion that had lost the squad (farther
//                                                      than squad.placeBeyond metres of path from the player, or
//                                                      with no way to them for squad.placeAfter seconds) was put
//                                                      at (x, z), `metres` of path behind the player, where no
//                                                      survivor saw it; from {x, z}: where it stood
//  campaign:squad:fire   { who, index, gun:'rifle'|'shotgun'|'smg', shots, target, x, y, z }   a companion's shot or
//                         burst began (src/campaign/squadguns.js): who (its id) and its place in the squad after the
//                         player (index 0, 1, 2), the gun, the rounds the burst sets out with (1 for the rifle and the
//                         shotgun; a burst that loses its target ends early), the id of the infected shot at, and the
//                         place of the gun's muzzle. Every round of it is told as its streak: 'weapon:trace' with
//                         source 'squad' (below). A companion never sends 'weapon:fire': that is the player's shot
//  campaign:squad:reload { who, index, gun, seconds, pressed, x, y, z }   a companion began to change a magazine, which
//                         takes `seconds`; pressed: an awake infected was within CONFIG.campaign.squad.fight.threat
//                         metres of it; (x, y, z): where the gun is
//  (squad: rules. Harm, lifts and medicine among four, src/campaign/squadlife.js. `who`, `by`, `whom` are a companion's
//  id ('zhou'|'hui'|'shitou') or 'you' for the player. None of these is said in a run of one, or with
//  CONFIG.campaign.squad.armed off.)
//  campaign:squad:hurt   { who, amount, health }        a companion lost `amount` health (half of what the blow would
//                         have cost the player); on the blow that fells them 'campaign:squad:down' is said first
//  campaign:squad:down   { who, count, bar, x, z }      a companion went down: their `count`-th fall, `bar` seconds to live
//  campaign:squad:coming { who, whom, metres }          a companion has set out to lift `whom` and has `metres` of path
//                         to go (null: no way known); said again, at most every CONFIG.campaign.squad.coming seconds,
//                         while the whole metres change
//  campaign:squad:lift   { phase:'start'|'done'|'broken', by, whom, seconds }   a lift began beside the one on the ground,
//                         was finished after `seconds`, or was broken (the one on the ground is out of reach, the one
//                         who lifts went down or was called away, the player let go; a blow on the one who lifts only
//                         when CONFIG.campaign.rules.lift.blowBack is the whole ring); by 'you': the player's ring on
//                         a companion
//  campaign:squad:setback { by, whom, seconds, at, back }   a blow on the one who lifts took `back` seconds from the ring
//                         of a lift that goes on (CONFIG.campaign.rules.lift.blowBack, never under nothing): of
//                         `seconds` the ring now holds `at`. A reader that draws the ring steps it back to at / seconds
//  campaign:squad:give   { by, whom, health }           a medicine box was used on somebody else: a companion's on the
//                         player (whom 'you'), or the player's on a companion (by 'you'); health: theirs after it
//  campaign:squad:heal   { who, health }                a companion used their own box on themselves
//  campaign:squad:take   { who, kind:'box', spot }      a companion picked a medicine box up from item spot `spot`
//                         ('campaign:take' is the player's alone)
//  campaign:squad:dead   { who, x, z }                  a companion's bar ran out: dead, where they lie, until the player
//                         passes the next checkpoint
//  campaign:squad:back   { who, health, at }            a dead companion stands again, at checkpoint `at`
//  Beside a squad that can be harmed these carry more: 'campaign:use' has kind 'mate' with `who` (verb 'lift': a
//  companion on the ground in reach; verb 'give': the companion the player's medicine box would go to, time 0, no
//  ring); 'campaign:heal' has `whom` (a companion's id) on start, cancel and done when the box is for a companion, and
//  refused has why 'wait' (on the ground with a box, while a companion on their feet can lift); 'campaign:dead' has
//  why:'bar'|'giveup'|'allDown'; 'campaign:end' has lost:'bar'|'giveup'|'allDown'|'other' on a failed try and
//  arrived:['you', ...ids] on a finished chapter; 'campaign:squad:placed' has why 'door' for a companion put beside
//  the player because a door or the gate's hold had waited CONFIG.campaign.squad.doorWait seconds for them.
//  campaign:squad:say { who, key, about }             a companion says a line (src/campaign/squadtalk.js, which alone
//                                                      sends it): who 'zhou'|'hui'|'shitou'; key: the line's entry in
//                                                      the string table ('campaign.squad.line.…', filled with {who},
//                                                      the speaker's name, and {name}, the name of `about`); about: the
//                                                      companion the line names, or null. The HUD shows it in the
//                                                      notice lane and src/campaign/squadblip.js sounds its two notes
//  campaign:checkpoint { id, zh, en, time, how:'start'|'passed'|'resume'|'refused', stored }   a checkpoint was reached
//                                                      and stored (refused: storage would not take it), or a run began
//                                                      at the stored one. 'start' with stored false: a run from the
//                                                      beginning, and the save keeps a place on the way of another chapter
//  campaign:film     { phase, ... }                     the film of a chapter that plays before a sheet (src/campaign/film.js).
//                                                      `by` is 'you', 'mate' (then `who`, a companion's id) or 'itself'.
//                                                      'shed' {n, why: 'shot'|'blast'}: a shadow in a lit
//                                                      greenhouse was hit and sinks, the n-th of this try
//                                                      (src/campaign/shedlook.js).
//                                                      'tell' {kind, seconds}: it is about to stop, in so many seconds; kind
//                                                      'road'|'gen'|'tail'|'break'. 'dark' {kind}: it has stopped ('own': the
//                                                      player's hand did it, 'ran': it ran out). 'light' {kind}: it plays again,
//                                                      after a dark of that kind. 'gen': the generator coughs, and its 'tell'
//                                                      follows; if the film has stopped already, or is about to, that dark is
//                                                      the generator's from here on and no other begins ('tide': its own
//                                                      tide comes when the road's is over). 'can', 'tin'
//                                                      {by, who}: somebody has taken it. 'power' {by, who}: it runs. 'seats' {n}:
//                                                      so many of the audience are seated. 'line' {yard}: the player is on the
//                                                      threshing ground; the new reel lies in that yard. 'hand' {what:'set'|'reel',
//                                                      by, who}: a hand on the generator, the machine, for the first time. 'help'
//                                                      {what:'can'|'set'|'tin'|'reel'}: a companion sees to it. 'leader' {n}: the
//                                                      number on the sheet. 'reel' {by, who}: the last reel runs. 'splice' {who}: a
//                                                      break is mended. 'keeper' {who}: whoever minds the machine leaves it (who:
//                                                      the companion at it, null: nobody is, it runs by itself). 'over': the
//                                                      film has ended. 'turn': they all turn. 'door' {share:'line'|'hand'|'open'}:
//                                                      what one sees of the storehouse's door. 'touch' {x, z}: the player's body
//                                                      has woken one. 'shot' {n, blast, x, z}: a shot or a blast has woken n.
//                                                      'disturbed' {n, why:'touch'|'shot'|'blast'|'hurt'}: the player has woken
//                                                      one that watched while it played; n of them so far, on the way that led
//                                                      here (one event for each; none where the number is not known)
//  campaign:goal     { id, key, place, from }           what the player is to do next has changed, or the named place
//                                                      it lies at: id 'gear'|'raise'|'go'|'start'|'hold'|'pass'|'end'|'close'|
//                                                      'north'|'bus'|'engine'|'wheel'|'driver'|'back'|'door'|'board'|
//                                                      in a chapter that plays before a sheet 'c2.start'|'c2.can'|'c2.gen'|
//                                                      'c2.tin'|'c2.table'|'c2.change'|'c2.leader'|'c2.door'|'c2.break'|'c2.over'|'c2.in'|
//                                                      'none' (src/campaign/guide.js; 'north' and those of the bus only in
//                                                      a chapter with the bus yard), key: the objective line's key in
//                                                      the string table, place: the id of the next named place ahead
//  campaign:coach    { id, args }                       a coach line came up: id 'take'|'box'|'cap'|'sleeper'|'saved'|
//                                                      'gate'|'speaker', and in a run with companions 'lift'|'down'|
//                                                      'rejoin' (src/campaign/coach.js), args: what its sentence is
//                                                      filled with ('rejoin': who, the companion's id); 'sleeper'
//                                                      also has metres: how far the sleeper it was said of stood.
//                                                      Once for a save
//  campaign:special:mole  { phase, x, z, whom, by }     the Mole (src/campaign/special/mole.js): phase 'dig' (it sets
//                                                      out toward whom), 'crack' (the ground opens under whom), 'hold'
//                                                      (it has whom), 'miss' (whom got away from it), 'free' (it lets
//                                                      whom go; by: 'kick'|'shot'|'blast'|'time'|'down'|'away'|'hold', and
//                                                      who: 'you' or the companion who did it, where somebody did) or
//                                                      'dead' (by: what killed it, see below). whom: 'you' or a
//                                                      companion's id; x, z: where it is, with 'crack' the middle of the
//                                                      ring. 'crack' also has seconds, ring and escape (its measures),
//                                                      and sees: whether a companion under whom it opens notices in time;
//                                                      'hold' has seconds: how long it holds at the most
//  campaign:special:gong  { phase, x, z, by, alarm, n, of, woke }   the Gong-Beater (src/campaign/special/gong.js): phase
//                                                      'stroke' (a beat of the gong; alarm: one of the alarm's, or of
//                                                      those after it), 'look' (the player stands in its light and it has
//                                                      seen them), 'calm' (they are out of it: it goes on), 'brass' (a round
//                                                      rang on it: n of the `of` that are an alarm), 'alarm' (the last of
//                                                      the alarm's strokes has fallen; by: what set it off, 'seen' or
//                                                      'brass'; woke: how many Standers it woke) or 'dead'
//  campaign:special:lamp  { phase, x, z, zone, lamp, by }  the Lamp-Snuffer and the lamps (src/campaign/special/snuffer.js):
//                                                      phase 'strike' (it raises its hook to a lamp), 'out' (the lamp is
//                                                      out), 'lit' (a lamp burns again; x, z: that lamp's; by: who worked
//                                                      the fuse box) or
//                                                      'dead'. zone: the zone's id; lamp: its index in the level's lamps
//                                                      With 'dead', by is {source: 'bullet'|'squad'|'explosion', weapon:
//                                                      an id or null, headshot}, for all three
//  game:pause        {}        game:resume {}
//  resize            { width, height }                   viewport size in CSS pixels
//  quality:change    { quality }                         ctx.quality was replaced/mutated
//  settings:change   { key, value }                      ctx.settings[key] changed (already applied)
//  input:lockchange  { locked }                          pointer lock gained/lost (desktop only)
//
//  ui:start          { game?, chapter?, resume?, retry? }   player pressed "start" on the title menu; game 'wave' (also
//                    when left out) | 'campaign'. Of the journey: chapter: which one (every button of it says it;
//                    left out, the one the stored checkpoint is in for `resume`, the one that is loaded for `retry`,
//                    else the first); resume: from the stored checkpoint; retry: this try is given up for it
//  ui:restart        {}        "play again"/"restart": the game that is on, of the journey the chapter that is on, from
//                    its beginning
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
//                    A round of a companion's gun (the second game) is told the same way with three fields more:
//                    source:'squad', who (the companion's id) and index (its place in the squad after the player);
//                    its `from` is that gun's own muzzle, where the streak starts (the player's rounds have no `source`)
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
//  ground:dust       { position:Vec3, size }             dry earth is puffed up where something moves under the ground
//                                                        (an infected with a brain of its own: src/minds.js)
//  ground:crack      { position:Vec3, across, reach, seconds }  the ground breaks under somebody: cracks `across` metres
//                                                        wide and a red ring at `reach` metres, for so many seconds
//  ground:burst      { position:Vec3, size }             something breaks out of the ground there: earth is thrown up
//  metal:ring        { position:Vec3, dir:Vec3 }         a round struck metal that somebody carries: sparks, no blood
//
//  zombie:spawn      { zombie, quiet? }                  quiet: it has stood there all along, nothing is seen or heard of it coming
//  zombie:hit        { zombie, damage, point:Vec3, dir:Vec3, headshot, killed, source }   source: 'bullet'|'explosion',
//                    or 'squad' for a companion's round in the second game (then weaponId in zombie:killed is its gun)
//  zombie:killed     { zombie, type, position:Vec3, headshot, source, weaponId }
//  zombie:attack     { zombie, type, position:Vec3 }     melee swing started
//  zombie:groan      { type, position:Vec3 }             idle vocalisation
//  zombie:wake       { zombie, hurt }                    a dormant zombie starts to hunt; hurt: a blow woke it
//  zombie:spit       { position:Vec3 }                   spitter launched a glob
//  acid:splash       { position:Vec3, radius }
//  boss:spawn        { zombie }
//  boss:telegraph    { zombie, kind:'charge'|'slam', duration }
//  boss:slam         { position:Vec3, radius }
//
//  player:hurt       { amount, health, sourcePos:Vec3|null, kind:'melee'|'acid'|'explosion'|'slam'|'charge'|'mole' }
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
