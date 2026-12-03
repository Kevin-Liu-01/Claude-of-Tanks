import assert from 'node:assert/strict';
import { MESSAGE_TYPE } from '../wire/index.ts';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { EVENT_KIND_NAMES } from '../wire/constants.ts';
import { EVENT_RELEASE, MAX_SHOT_AUTHORITY_AGE_MS, OwnShotPredictor, ReliableEventQueue, releasesOnRenderTick } from './events.ts';

const message = (tick, kinds) => ({ type: MESSAGE_TYPE.EVENT, tick, events: kinds.map((kind, index) => ({ kind, payload: { index } })) });

// ------------------------------------------------------------ reliable queue
{
  const queue = new ReliableEventQueue();
  queue.push(message(10, ['module_state', 'tank_fire']));
  queue.push(message(12, ['shell_fired', 'shell_hit', 'tank_destroyed', 'consumable_used']));
  queue.push(message(20, ['match_ended']));
  assert.equal(queue.size, 7);
  const out = [];
  assert.equal(queue.flush(9, out), 0, 'nothing is released before its tick is presented');
  assert.equal(queue.flush(11, out), 2, 'tick 10 events are released together (both light)');
  assert.deepEqual(out.map((event) => event.kind), ['module_state', 'tank_fire']);
  out.length = 0;
  assert.equal(queue.flush(12, out), 1, 'a heavy event ends the flush');
  assert.equal(out[0].kind, 'shell_fired');
  out.length = 0;
  assert.equal(queue.flush(12, out), 1);
  assert.equal(out[0].kind, 'shell_hit');
  out.length = 0;
  assert.equal(queue.flush(12, out), 1);
  assert.equal(out[0].kind, 'tank_destroyed');
  out.length = 0;
  assert.equal(queue.flush(12, out), 1, 'the light tail follows in the next frame');
  assert.equal(out[0].kind, 'consumable_used');
  assert.equal(queue.hasKind('match_ended'), true);
  assert.equal(queue.hasKind('shell_fired'), false);
  out.length = 0;
  assert.equal(queue.flush(19, out), 0);
  assert.equal(queue.flush(20, out), 1);
  assert.equal(queue.size, 0);
  const stats = queue.stats();
  assert.equal(stats.emitted, 7);
  assert.equal(stats.peakPending, 7);
  // The budget is three light events per frame.
  queue.push(message(30, ['a', 'b', 'c', 'd', 'e']));
  out.length = 0;
  assert.equal(queue.flush(30, out), 3);
  assert.equal(queue.flush(30, out), 2);
  queue.clear();
  assert.equal(queue.size, 0);
  const tiny = new ReliableEventQueue({ maxPending: 2 });
  assert.throws(() => tiny.push(message(1, ['a', 'b', 'c'])), /backlog/);
}

// ------------------------------------------------------------ the budget's deadline (world state audit, 2026-10-01)
// A volley of heavy beats is smoothed one per frame for at most maxLateTicks past their tick; then the rest lands together,
// so no hit, impact or fall presents 13–20 ticks behind the world it belongs to.
{
  const queue = new ReliableEventQueue();
  assert.equal(queue.maxLateTicks, 4, 'one snapshot interval at 20 Hz');
  queue.push(message(100, ['shell_hit', 'shell_hit', 'shell_hit', 'shell_hit', 'shell_hit', 'shell_hit']));
  const out = [];
  assert.equal(queue.flush(100, out), 1, 'one heavy beat per frame while the volley is fresh');
  assert.equal(queue.flush(101, out), 1);
  assert.equal(queue.flush(103, out), 1);
  assert.equal(queue.flush(104, out), 3, 'four ticks on: the budget\'s one, then everything the budget still held');
  assert.equal(queue.size, 0);
  assert.equal(out.length, 6);
  queue.push(message(200, ['shell_hit']));
  queue.push(message(203, ['shell_hit', 'shell_hit', 'shell_hit']));
  out.length = 0;
  assert.equal(queue.flush(204, out), 1, 'the deadline is per beat: the tick-200 beat goes under the budget, the tick-203 ones are not yet four ticks old');
  assert.equal(queue.flush(205, out), 1, 'one tick-203 beat under the budget, two held');
  assert.equal(queue.flush(207, out), 2, 'four ticks after 203: the budget\'s one and the held one together');
  assert.equal(queue.size, 0);
  const patient = new ReliableEventQueue({ maxLateTicks: 100 });
  patient.push(message(10, ['shell_hit', 'shell_hit']));
  out.length = 0;
  assert.equal(patient.flush(60, out), 1, 'a long deadline keeps the one-per-frame smoothing');
}

// ------------------------------------------------------------ the destroyed-list guard (world state audit, 2026-10-01)
// A `world_prop_destroyed` is owed to the presentation from its arrival until the frame that presented it is done — queued
// behind the presented tick, staged by the budget, or in the frame's own event list — so the persistent destroyed list a
// snapshot carries (one interpolation delay ahead of the presented world) never lays a prop down before its fall.
{
  const queue = new ReliableEventQueue();
  const prop = (index) => ({ kind: 'world_prop_destroyed', payload: { obstacleIndex: index } });
  queue.push({ type: MESSAGE_TYPE.EVENT, tick: 40, events: [prop(5), { kind: 'shell_fired', payload: {} }, prop(5), prop(9)] });
  assert.equal(queue.isObstaclePending(5), true);
  assert.equal(queue.isObstaclePending(9), true);
  assert.equal(queue.isObstaclePending(6), false, 'an index nobody sent is not owed');
  const out = [];
  queue.flush(39, out);
  assert.equal(out.length, 0);
  assert.equal(queue.isObstaclePending(9), true, 'queued behind the presented tick: owed');
  queue.flush(40, out);
  assert.deepEqual(out.map((event) => event.kind), ['world_prop_destroyed'], 'the heavy prop event flushes alone');
  assert.equal(queue.isObstaclePending(5), true, 'in the frame being presented: still owed until the client releases it');
  queue.release(out); out.length = 0;
  assert.equal(queue.isObstaclePending(5), true, 'the second send of the same index is still staged');
  queue.flush(40, out); queue.release(out); out.length = 0; // shell_fired
  queue.flush(40, out);
  assert.equal(out[0].payload.obstacleIndex, 5);
  queue.release(out); out.length = 0;
  assert.equal(queue.isObstaclePending(5), false, 'both sends presented: no longer owed');
  assert.equal(queue.isObstaclePending(9), true);
  queue.release([prop(77)]);
  assert.equal(queue.isObstaclePending(77), false, 'releasing what was never owed is harmless');
  queue.clear();
  assert.equal(queue.isObstaclePending(9), false, 'a new socket owes nothing (its keyframe settles the list)');
}

// ------------------------------------------------------------ own-shot rule
{
  const predictor = new OwnShotPredictor();
  const ready = (tick, overrides = {}) => ({
    tick, alive: true, shellSlot: 1, reloadS: 0, ammo: 5, magazineRounds: 0, magazineCapacity: 0, guided: false,
    weaponBlocked: false, ...overrides,
  });
  assert.equal(predictor.predict(1, 1, 100), null, 'no authority: no feedback');
  predictor.observe(ready(10), 100);
  assert.equal(predictor.predict(1, 0, 110), null, 'a different slot than the authority loaded');
  assert.equal(predictor.predict(1, 1, 100 + MAX_SHOT_AUTHORITY_AGE_MS + 1), null, 'stale authority cannot vouch');
  const first = predictor.predict(1, 1, 150);
  assert.deepEqual(first, { fireSeq: 1, shellSlot: 1, confirmed: false });
  assert.equal(predictor.predict(2, 1, 160), null, 'one pending intent per ready epoch');
  assert.equal(predictor.confirm({ kind: 'shell_fired', payload: { fireIntentSeq: 1, shellSlot: 0 } }), null, 'the wrong slot confirms nothing');
  assert.equal(predictor.confirm({ kind: 'shell_fired', payload: { fireIntentSeq: 1, shellSlot: 1 } }), first);
  assert.equal(first.confirmed, true);
  assert.equal(predictor.confirm({ kind: 'shell_fired', payload: { fireIntentSeq: 1, shellSlot: 1 } }), null, 'a duplicate confirms nothing twice');
  assert.equal(predictor.predict(2, 1, 170), null, 'the same ready epoch still refuses (the authority has not shown the reload)');
  predictor.observe(ready(12, { reloadS: 2 }), 200);
  assert.equal(predictor.predict(2, 1, 210), null, 'reloading: wait for confirmation');
  predictor.observe(ready(14, { ammo: 4 }), 300);
  const second = predictor.predict(2, 1, 320);
  assert.ok(second, 'a fresh ready epoch admits the next press');
  assert.equal(predictor.confirm({ kind: 'shell_fired', payload: { fireSeq: 2, shellSlot: 1 } }), second, 'fireSeq is accepted as the intent key too');
  predictor.observe(ready(16, { alive: false }), 400);
  assert.equal(predictor.predict(3, 1, 410), null, 'dead');
  predictor.observe(ready(18, { weaponBlocked: true, ammo: 3 }), 500);
  assert.equal(predictor.predict(3, 1, 510), null, 'weapon disabled');
  predictor.observe(ready(20, { magazineCapacity: 3, magazineRounds: 0, ammo: 3 }), 600);
  assert.equal(predictor.predict(3, 1, 610), null, 'an empty magazine');
  predictor.observe(ready(22, { magazineCapacity: 3, magazineRounds: 2, ammo: 3 }), 700);
  assert.ok(predictor.predict(3, 1, 710), 'a loaded magazine');
  predictor.observe(ready(21, { ammo: 0 }), 800);
  assert.equal(predictor.authorityTick, 22, 'older authority is ignored');
  predictor.cancel();
  assert.equal(predictor.predict(4, 1, 720), null, 'cancel drops the pending intent but the epoch was used');
  assert.equal(predictor.predicted, 3);
  assert.equal(predictor.confirmed, 2);
  predictor.reset();
  assert.equal(predictor.authorityTick, -1);
}

// ------------------------------------------------------------ (pose-continuity-282 part 3) the remote world on the render clock
// A WORLD event waits for the render time to reach its tick; the own player's (its subject or cause), the HUD's and the
// global ones keep the newer frame's tick. (f) an own hull's damage (a shell_hit whose target is the own player) is
// released no later than under the newer frame's rule alone; its control (the own events on the render clock too)
// releases it later.
{
  const hit = (tick, payload) => ({ type: MESSAGE_TYPE.EVENT, tick, events: [{ kind: 'shell_hit', payload }] });
  const releaseTick = (queue, ownPlayerId) => {
    // the newer frame reaches tick 30 while the render time is 3 ticks behind it, frame after frame
    for (let newer = 24; newer <= 40; newer++) {
      const out = [];
      queue.flush(newer, out, newer - 3, ownPlayerId);
      if (out.length) return newer;
    }
    return null;
  };
  const today = new ReliableEventQueue(); today.push(hit(30, { targetId: 'me', shooterId: 'them' }));
  const todayTick = (() => { for (let newer = 24; newer <= 40; newer++) { const out = []; today.flush(newer, out); if (out.length) return newer; } return null; })();
  const own = new ReliableEventQueue(); own.push(hit(30, { targetId: 'me', shooterId: 'them' }));
  const control = new ReliableEventQueue(); control.push(hit(30, { targetId: 'me', shooterId: 'them' }));
  const ownTick = releaseTick(own, 'me'), controlTick = releaseTick(control, null);
  assert.equal(todayTick, 30, 'the newer frame\'s rule releases at the event\'s tick');
  assert.ok(ownTick !== null && ownTick <= todayTick, `(f) the own hull's damage is released no later than before (${ownTick} vs ${todayTick})`);
  assert.ok(controlTick > todayTick, `(f) control: on the render clock it would come ${controlTick - todayTick} frames later`);
  const remote = new ReliableEventQueue(); remote.push(hit(30, { targetId: 'them', shooterId: 'other' }));
  assert.equal(releaseTick(remote, 'me'), 33, 'a hit on a remote hull waits for the render time (3 ticks behind the newer frame)');
  const ownShot = new ReliableEventQueue(); ownShot.push(hit(30, { targetId: 'them', shooterId: 'me' }));
  assert.equal(releaseTick(ownShot, 'me'), 30, 'the own shot\'s hit (its cause the own player) keeps the newer frame\'s tick');
  const chat = new ReliableEventQueue(); chat.push({ type: MESSAGE_TYPE.EVENT, tick: 30, events: [{ kind: 'chat', payload: {} }] });
  assert.equal(releaseTick(chat, 'me'), 30, 'a global event keeps the newer frame\'s tick');
  assert.equal(releasesOnRenderTick({ kind: 'tank_destroyed', payload: { id: 'x', killerId: 'me' } }, 'me'), false, 'the own kill');
  assert.equal(releasesOnRenderTick({ kind: 'tank_destroyed', payload: { id: 'x', killerId: 'y' } }, 'me'), true, 'another\'s kill');
  assert.equal(releasesOnRenderTick({ kind: 'world_prop_destroyed', payload: {} }, 'me'), false, 'a fall changes the world the own prediction meets: the newer frame');
  assert.equal(releasesOnRenderTick({ kind: 'mode_strike_round', payload: {} }, 'me'), true, 'a strike round names no player: the render clock');
  assert.equal(releasesOnRenderTick({ kind: 'not_a_kind', payload: {} }, 'me'), false, 'an unknown kind keeps the newer frame\'s tick');
  // held events stay owed: a prop's fall still on its way is pending until presented
  const prop = new ReliableEventQueue(); prop.push({ type: MESSAGE_TYPE.EVENT, tick: 30, events: [{ kind: 'world_prop_destroyed', payload: { obstacleIndex: 7 } }] });
  const hitHeld = new ReliableEventQueue(); hitHeld.push(hit(30, { targetId: 'them', shooterId: 'other' }));
  const out = []; hitHeld.flush(31, out, 28, 'me');
  assert.equal(out.length, 0, 'a remote hit is held for the render time');
  assert.equal(hitHeld.size, 1, 'and still owed');
  const propOut = []; prop.flush(31, propOut, 28, 'me');
  assert.equal(propOut.length, 1, 'a prop\'s fall is released with the newer frame');
  console.log(`mp events: the remote world's events on the render clock; (f) the own hull's damage released at tick ${ownTick} (before: ${todayTick}; on the render clock ${controlTick}); own shots, HUD and global events unchanged`);
}

// ------------------------------------------------------------ (part 3) every reliable event kind has a release class
// The kinds: the wire's names (EVENT_KIND_NAMES) and every name the authority and the actor emit (emit('kind', emitFrom(id,
// 'kind', and the actor's own kind: 'chat' / 'roster'). A new kind without a class, or a WORLD kind that declares no fields,
// fails here.
{
  const root = new URL('../../../', import.meta.url).pathname;
  const files = execFileSync('git', ['ls-files', 'src/sim', 'server/match'], { cwd: root, encoding: 'utf8' }).split('\n')
    .filter((file) => file.endsWith('.ts') && !/\.(?:selftest|test-support)\./.test(file));
  const emittedIn = (source) => {
    const kinds = new Set();
    // the authority's emit, a bare call (a socket server's `.emit('connection')` is no match event)
    for (const match of source.matchAll(/(?<![.\w])emit\(\s*'([a-z_]+)'/g)) kinds.add(match[1]);
    for (const match of source.matchAll(/\bemitFrom\([^,()]+(?:\([^()]*\))?[^,()]*,\s*'([a-z_]+)'/g)) kinds.add(match[1]);
    return kinds;
  };
  const emitted = new Set(EVENT_KIND_NAMES);
  for (const file of files) for (const kind of emittedIn(readFileSync(root + file, 'utf8'))) emitted.add(kind);
  for (const match of readFileSync(root + 'server/match/matchActor.ts', 'utf8').matchAll(/kind: '([a-z_]+)'/g)) emitted.add(match[1]);
  const unclassified = (kinds) => [...kinds].filter((kind) => !EVENT_RELEASE[kind] || (EVENT_RELEASE[kind].class === 'world' && !Array.isArray(EVENT_RELEASE[kind].fields)));
  assert.ok(emitted.size >= 50, `the scan finds the emitted kinds (${emitted.size})`);
  assert.deepEqual(unclassified(emitted), [], 'every reliable event kind has a release class (events.ts EVENT_RELEASE)');
  assert.deepEqual(unclassified(new Set([...emitted, 'tank_new_thing'])), ['tank_new_thing'], 'control: a new kind without a class fails');
  assert.ok(emittedIn("emitFrom(sourceId ?? null, 'structure_stage', event)").has('structure_stage'), 'the scan reads emitFrom');
  assert.ok(!emittedIn("sockets.emit('connection', websocket)").has('connection'), 'and not a socket server\'s own events');
  console.log(`mp events: all ${emitted.size} reliable event kinds the wire names or the authority emits have a release class; a new one without fails`);
}

// ------------------------------------------------------------ (part 3) what the prediction meets is STATE
// An event releases on the clock of whatever consumes it: the own hull's prediction runs at the present, so every event
// the presentation feeds into what the prediction world collides with must keep the newer frame's tick (class STATE).
// The prediction's world inputs are read off battlePresentation's createPredictionWorld call (the world collision and the
// destruction mirror; the rest is the own hull, the hulls as presented and the mode state, no event's); every applyEvent
// case that writes one of them must be classed STATE. Planted: a WORLD kind made to write the mirror fails.
{
  const presentation = readFileSync(new URL('../presentation/battlePresentation.ts', import.meta.url), 'utf8');
  const PREDICTION_INPUTS = ['worldCollision', 'destruction'];
  const NOT_EVENT_FED = ['own', 'game', 'collidableActors', 'aircraftWreckRecords', 'Object', 'typeof', 'record', 'massTons', 'closingMps', 'value', 'heightField', 'as'];
  const call = presentation.slice(presentation.indexOf('createPredictionWorld({'), presentation.indexOf('});', presentation.indexOf('createPredictionWorld({')));
  assert.ok(call.length > 0, 'battlePresentation builds the prediction world');
  for (const input of PREDICTION_INPUTS) assert.match(call, new RegExp(`\\b${input}\\b`), `the prediction world reads ${input}`);
  // every name the call reads is a declared input or no event's: a new input fails here until it is declared
  // the names the call reads, not the properties it reads off them, nor its own keys, strings and words
  const KEYWORDS = new Set(['typeof', 'as', 'true', 'false', 'null', 'undefined', 'string', 'value']);
  const inputsOf = (text) => {
    const code = text.slice('createPredictionWorld({'.length).replace(/\/\/[^\n]*/g, '').replace(/'[^']*'/g, '').replace(/^\s*[A-Za-z]+:/gm, '');
    return new Set([...code.matchAll(/(?<![.\w])([A-Za-z_]\w*)\b/g)].map((match) => match[1]).filter((name) => !KEYWORDS.has(name)));
  };
  const undeclaredIn = (text) => [...inputsOf(text)].filter((name) => !PREDICTION_INPUTS.includes(name) && !NOT_EVENT_FED.includes(name));
  const undeclared = undeclaredIn(call);
  assert.deepEqual(undeclaredIn(`${call}\n      smoke: smokeField,`), ['smokeField'], 'control: a new prediction input fails until it is declared');
  assert.deepEqual(undeclared, [], 'every input of the prediction world is declared here (an event-fed input or none)');
  const predictionFedKinds = (source) => {
    const body = source.slice(source.indexOf('  function applyEvent('), source.indexOf('  // ------------------------------------------------------------ lifecycle'));
    const kinds = new Set();
    const parts = body.split(/\n(?=\s+(?:case '|default:))/);
    let labels = [];
    for (const part of parts) {
      const label = part.match(/^\s+case '([a-z_]+)':/);
      if (label) labels.push(label[1]);
      const rest = part.replace(/^\s+case '[a-z_]+':\s*\{?/, '');
      if (!rest.trim()) continue;
      if (PREDICTION_INPUTS.some((input) => new RegExp(`\\b${input}\\b(?:\\?)?\\.`).test(rest))) for (const kind of labels) kinds.add(kind);
      labels = [];
    }
    return kinds;
  };
  const fed = predictionFedKinds(presentation);
  const notState = (kinds) => [...kinds].filter((kind) => EVENT_RELEASE[kind]?.class !== 'state');
  assert.ok(fed.size >= 4, `the presentation feeds the prediction from events (${[...fed].join(', ')})`);
  assert.deepEqual(notState(fed), [], 'every event the prediction meets is classed STATE');
  const planted = presentation.replace("      case 'tank_fire':\n", "      case 'tank_fire':\n        destruction.applyStageEvent(payload as Record<string, unknown>);\n");
  assert.notEqual(planted, presentation, 'the plant found tank_fire');
  assert.deepEqual(notState(predictionFedKinds(planted)), ['tank_fire'], 'control: a WORLD kind made to feed the prediction fails');
  console.log(`mp events: the kinds the prediction meets (${[...fed].sort().join(', ')}) are STATE; a WORLD kind feeding it fails`);
}

console.log('mp events: tick-gated reliable delivery on a three-per-frame budget with heavy breaks, the owed destroyed-prop guard, own-shot feedback rule pass');
