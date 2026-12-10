// 2026-12-10 (283 merge: sword-combos-283's moves wired to sfx-coverage-283's sword recordings, Main's ruling P2): every
// move of every stance in the Sword Tanks ruleset sounds (actionSounds.ts swordMoveSound), and the 17 sword recordings the
// census names are all reachable; then, on the engine itself, what each moment plays: a hull's first move draws the
// blade, a move cuts the air by its stance's weight after its windup, another hull's stance change is heard ahead of its
// next move, our own stance key is heard as it is pressed (and only when it changes the stance), a strike by weight with
// the streak's finisher at the top of the ramp, a clash, a parry and a broken guard, a refused press, and a new battle
// draws the blade again.
// Controls: a planted move with no kind is reported unmapped; a planted press of the stance already held plays no swap,
// so the own-key check fails on it.
import assert from 'node:assert/strict';
import { createBus } from '../game/stateCore.ts';
import { installFetch, namedContext, terrain, tank, listener, probeOf, mark, since, count, settle } from './engineHarness.test-support.mjs';
import { SWORD_SOUND, SWORD_SOUNDS, swordMoveSound } from './actionSounds.ts';
import { SOUND_CENSUS } from './soundCensus.ts';
import { matchRulesetFor } from '../sim/matchRuleset.ts';
import { SWORD_STREAK_RAMP } from '../fx/swordStreakLook.ts';

// 1. the tables: every move of every stance resolves, and the reachable set is the census's sword recordings exactly
const stances = matchRulesetFor('sword_tanks').sword.stances;
assert.deepEqual(stances.map((s) => s.name), ['sabre', 'rapier', 'greatsword'], 'the ruleset\'s stances, slots 1-3');
const unmapped = (list) => list.flatMap((st) => st.moves.filter((m) => !swordMoveSound(st.name, m.name)).map((m) => `${st.name}/${m.name}`));
assert.deepEqual(unmapped(stances), [], 'every move of every stance has a sound');
assert.deepEqual(unmapped([{ name: 'sabre', moves: [{ name: 'nonesuch' }] }]), ['sabre/nonesuch'], 'control: a planted move with no kind is reported');
const reachable = new Set([...stances.flatMap((st) => st.moves.map((m) => swordMoveSound(st.name, m.name))), ...Object.values(SWORD_SOUND)]);
assert.deepEqual([...SWORD_SOUNDS].sort(), [...reachable].sort(), 'the warm set is every reachable recording');
const censusSword = new Set(SOUND_CENSUS.filter((r) => r.ability === 'sword' && r.ids).flatMap((r) => r.ids));
assert.equal(censusSword.size, 17, 'the census names 17 sword recordings');
assert.deepEqual([...reachable].sort(), [...censusSword].sort(), 'the wiring reaches every census sword recording and no other');

// 2. the engine
globalThis.window = {};
installFetch();
const { createAudio } = await import('./audioEngine.ts');
const ctx = namedContext();
const audio = createAudio({ context: ctx, getMapId: () => 'verdant', getGameMode: () => 'sword_tanks', getTerrain: () => terrain, tier: 'desktop' });
const bus = createBus();
audio.bindBus(bus);
audio.resume();
const probe = probeOf();
await probe.libraryIdle();
const me = tank('me', { isPlayer: true });
const foe = tank('foe', { team: 'enemy', x: 12 });
const frames = (seconds) => { for (let t = 0; t < seconds - 1e-9; t += 1 / 30) { ctx.advance(1 / 30); audio.update(1 / 30, listener, [me, foe]); } };
bus.emit('phase:change', { phase: 'battle' });
await audio.warmBattleEvents(['t72b3m_2022']);
await probe.libraryIdle();
frames(0.3);
bus.emit('battle:rollout', {});
frames(0.1);
const heard = async (emit, seconds = 0.5) => { const m = mark(); emit(); await settle(); await probe.libraryIdle(); frames(seconds); await settle(); return since(m); };
const sabreSwipe = stances[0].moves.findIndex((m) => m.name === 'swipe');
const greatThrust = stances[2].moves.findIndex((m) => swordMoveSound('greatsword', m.name) === 'sword_thrust_heavy');
const rapierJab = stances[1].moves.findIndex((m) => m.name === 'jab');

let names = await heard(() => bus.emit('tank:move', { id: 'foe', stance: 0, move: sabreSwipe, step: 0, windupS: 0.16 }));
assert.equal(count(names, 'sword_draw'), 1, 'a hull\'s first move draws its blade');
assert.equal(count(names, 'sword_swing_medium'), 1, 'a Sabre swing cuts the air at medium weight');
assert.equal(count(names, 'sword_stance_swap'), 0, 'no swap before a hull has a stance');
names = await heard(() => bus.emit('tank:move', { id: 'foe', stance: 0, move: sabreSwipe, step: 1, windupS: 0.12 }));
assert.equal(count(names, 'sword_draw'), 0, 'the blade is drawn once a battle');
names = await heard(() => bus.emit('tank:move', { id: 'foe', stance: 2, move: greatThrust, step: 0, windupS: 0.24 }));
assert.equal(count(names, 'sword_stance_swap'), 1, 'another hull\'s stance change is heard ahead of its next move');
assert.equal(count(names, 'sword_thrust_heavy'), 1, 'a Greatsword thrust is heavy');
names = await heard(() => bus.emit('tank:move', { id: 'foe', stance: 1, move: rapierJab, step: 0, windupS: 0.08 }));
assert.equal(count(names, 'sword_thrust_light'), 1, 'a Rapier jab is a light thrust');

// our own stance key: heard at the press when it changes the stance; the control presses the stance already held
const ownKeyHeard = async (slot) => count(await heard(() => bus.emit('ui:stanceSelect', { slot }), 0.2), 'sword_stance_swap') === 1;
assert.equal(await ownKeyHeard(1), true, 'our own stance key is heard as a swap when it changes the stance');
assert.equal(await ownKeyHeard(1), false, 'control: a press of the stance already held plays no swap (the own-key check fails on it)');
names = await heard(() => bus.emit('tank:move', { id: 'me', stance: 1, move: rapierJab, step: 0, windupS: 0.08 }));
assert.equal(count(names, 'sword_stance_swap'), 0, 'our own move in the stance just keyed plays no second swap');

// strikes, the finisher, clash, parry, refused
const top = SWORD_STREAK_RAMP.findIndex((step) => step.flare != null);
assert.ok(top > 0, 'the ramp has a flare step');
names = await heard(() => bus.emit('tank:blade', { attackerId: 'foe', targetId: 'me', speedMps: 6, streak: 0, pos: [0, 1.5, 4] }));
assert.equal(count(names, 'sword_strike_light'), 1, 'a slow strike is light');
assert.equal(count(names, 'sword_streak'), 0, 'no finisher without the streak\'s flare');
assert.equal(count(names, 'pen_heavy') + count(names, 'hit_metal'), 0, 'cutover: a blade no longer plays a shell\'s hit');
names = await heard(() => bus.emit('tank:blade', { attackerId: 'me', targetId: 'foe', speedMps: 28, streak: top, pos: [0, 1.5, 6] }));
assert.equal(count(names, 'sword_strike_heavy'), 1, 'a fast strike is heavy');
assert.equal(count(names, 'sword_streak'), 1, 'the streak\'s flare rings the finisher');
names = await heard(() => bus.emit('tank:clash', { aId: 'me', bId: 'foe', speedMps: 20, pos: [0, 2, 6] }));
assert.equal(count(names, 'sword_clash'), 1, 'two blades clash');
assert.equal(count(names, 'ricochet_heavy'), 0, 'cutover: a clash no longer plays a ricochet');
names = await heard(() => bus.emit('tank:parry', { attackerId: 'foe', defenderId: 'me', broken: false, pos: [0, 2, 3] }));
assert.equal(count(names, 'sword_parry'), 1, 'a parry');
names = await heard(() => bus.emit('tank:parry', { attackerId: 'foe', defenderId: 'me', broken: true, pos: [0, 2, 3] }));
assert.equal(count(names, 'sword_guard_break'), 1, 'a broken guard');
names = await heard(() => bus.emit('tank:swordRefused', { id: 'me', reason: 'stamina' }), 0.2);
assert.equal(count(names, 'sword_refused'), 1, 'our refused press');
const guardIndex = stances[0].moves.findIndex((m) => m.name === 'guard');
names = await heard(() => bus.emit('tank:move', { id: 'foe', stance: 0, move: guardIndex, step: 0, windupS: 0.06 }));
assert.equal(count(names, 'sword_guard_raise'), 1, 'a guard raised');

// a new battle draws the blade again
bus.emit('phase:change', { phase: 'battle' });
frames(0.2);
names = await heard(() => bus.emit('tank:move', { id: 'foe', stance: 0, move: sabreSwipe, step: 0, windupS: 0.16 }));
assert.equal(count(names, 'sword_draw'), 1, 'a new battle draws the blade again');

console.log(`swordSounds.selftest: ${stances.reduce((n, st) => n + st.moves.length, 0)} moves over ${stances.length} stances sound; the 17 census recordings reachable; draw, swings by weight, remote and own swaps, strikes, finisher, clash, parry, guard break, refused, guard and a new battle's draw played; controls fail as they must — PASS`);
