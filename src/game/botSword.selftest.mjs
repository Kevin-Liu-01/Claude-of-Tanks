// botSword.selftest — the bot's melee layer in Sword Tanks (sword-tanks-281's drive, sword-combos-283's moves;
// game/botSword.ts), on planted hulls whose blades step the real move machine (sim/swordMoves.ts):
//   - the stance by target: the Greatsword on a broken track or a heavier hull, the Rapier on a faster or lighter one,
//     else the Sabre;
//   - the combos: every press string is a chain the stance's table plays, finishers only last;
//   - the skill: a hard bot plays its combo through (pressing in the active frames, chained at the cancel point), a
//     normal bot chains two, an easy bot single-hits;
//   - stamina: under the floor, or short of the combo's price, no opener (the drive stands off);
//   - the guard: a hard bot guards an enemy attack about to swing at it, at about its chance; an easy bot never; a windup
//     aimed elsewhere, or just begun, is not the moment;
//   - the forward thrust from just outside reach, driving in, below the hard tier; nothing while the lay is off the target;
//   - stateless: the same hulls and clock make the same choice; the drive stands off when told to.
// Whole matches: server/swordBots.selftest.mjs.
import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import { BOT_SWORD, BOT_SWORD_COMBOS, BOT_SWORD_SKILLED_COMBOS, hullGap, swordBotKey, swordCombo, swordDrive, swordFight, swordStance } from './botSword.ts';
import { SWORD_TANKS_SWORD as RULES } from '../sim/matchRuleset.ts';
import { createSwordMoveState, pressSword, stepSwordMoves, swordTokens } from '../sim/swordMoves.ts';

const DT = 1 / 60;
const BITS = { light: 1, heavy: 2 };
const hull = (id, x, z, yaw, extra = {}) => ({
  id, state: { pos: new Vector3(x, 0, z), yaw, turretYaw: 0, speed: 0, ...(extra.state ?? {}) },
  blade: { moves: createSwordMoveState(RULES) },
  spec: { weightTons: 40, topSpeedKmh: 50, ...(extra.spec ?? {}) },
  combat: { modules: extra.modules ?? {} },
  input: { throttle: 0 },
});
const out = () => ({ actionBits: 0, throttle: 0 });

const KEY = swordBotKey('bot-7', 1);

// ---- the stance by target ---------------------------------------------------------------------------------------------
{
  const me = hull('a', 0, 0, 0);
  assert.equal(swordStance(me, hull('b', 0, 6, 0)), 0, 'a like hull: the Sabre');
  assert.equal(swordStance(me, hull('b', 0, 6, 0, { modules: { trackL: { state: 'red' } } })), 2, 'a broken track: the Greatsword');
  assert.equal(swordStance(me, hull('b', 0, 6, 0, { spec: { weightTons: 55 } })), 2, 'a heavier hull: the Greatsword');
  assert.equal(swordStance(me, hull('b', 0, 6, 0, { spec: { topSpeedKmh: 60 } })), 1, 'a faster hull: the Rapier');
  assert.equal(swordStance(me, hull('b', 0, 6, 0, { spec: { weightTons: 30 } })), 1, 'a lighter hull: the Rapier');
}

// ---- the combos are the table's chains --------------------------------------------------------------------------------
[...BOT_SWORD_COMBOS, ...BOT_SWORD_SKILLED_COMBOS].forEach((combos, i) => {
  const stance = i % BOT_SWORD_COMBOS.length;
  const table = RULES.stances[stance];
  for (const combo of combos) {
    const tokens = swordTokens(combo);
    for (let i = 1; i <= tokens.length; i++) {
      const key = tokens.slice(0, i).join('');
      const index = table.table[key];
      assert.ok(index !== undefined, `${table.name} ${combo}: ${key} is in the table`);
      if (i < tokens.length) assert.ok(!table.moves[index].finisher, `${table.name} ${combo}: only the last press may be a finisher`);
    }
  }
});

// ---- the skill: how far a combo runs ----------------------------------------------------------------------------------
/** A bot against a planted target 6 m ahead, laid on it, for `seconds`: the longest chain (steps) and the moves pressed. */
function duel(skill, seconds = 6, id = 'bot-7', targetSpec = undefined, fullStamina = false, seed = 1) {
  const key = swordBotKey(id, seed);
  const me = hull(id, 0, 0, 0), them = hull('enemy', 0, 6, Math.PI / 2, targetSpec ? { spec: targetSpec } : undefined);
  const step = { started: -1, startedStep: 0, refused: null };
  let longest = 0, moves = 0;
  const distinct = new Set();
  for (let t = 0; t < seconds; t += DT) {
    const o = out();
    if (fullStamina) me.blade.moves.stamina = RULES.stamina.max;
    swordFight(me, them, RULES, t, skill, BITS, o, key);
    me.input.throttle = o.throttle;
    me.input.steer = o.steer ?? 0;
    if (o.actionBits) pressSword(me, RULES, o.actionBits & BITS.heavy ? 2 : 1);
    stepSwordMoves(RULES, me.blade.moves, o.stanceSlot ?? 0, false, 1, DT, step);
    if (step.started >= 0) { moves++; longest = Math.max(longest, step.startedStep); distinct.add(`${me.blade.moves.stance}:${step.started}`); }
  }
  return { longest, moves, distinct };
}
{
  // (a hard bot's combos are its id's: the longest over a few bots)
  const hard = { longest: Math.max(...['bot-1', 'bot-2', 'bot-7'].map((id) => duel(1, 6, id).longest)) };
  const normal = duel(0.6), easy = duel(0);
  assert.ok(hard.longest >= 2, `a hard bot plays combos through (longest chain step ${hard.longest})`);
  assert.equal(normal.longest, 1, `a normal bot chains two (longest step ${normal.longest})`);
  assert.equal(easy.longest, 0, 'an easy bot single-hits');
  // stamina held full: how soon each sees its opening, not what it can pay for (a hard bot's whole combos drain it)
  const easyFull = duel(0, 6, 'bot-7', undefined, true), hardFull = duel(1, 6, 'bot-7', undefined, true);
  assert.ok(easyFull.moves >= 2 && easyFull.moves < hardFull.moves, `an easy bot opens, slower than a hard one (${easyFull.moves} to ${hardFull.moves})`);
  assert.equal(swordTokens(swordCombo(KEY, 0, 4, 0)).length, 1);
  const serials = Array.from({ length: 20 }, (_, s) => s);
  assert.ok(serials.every((s) => swordTokens(swordCombo(KEY, 0, s, 0.6)).length <= 2), 'a normal bot\'s combos are cut at two');
  assert.ok(serials.some((s) => swordTokens(swordCombo(KEY, 0, s, 1)).length >= 3), 'a hard bot\'s run whole');
  // (sword-combos-283) the rolls are the bot's id under the match seed: the same seed and id play the same, another seed
  // rolls apart (hashed with the id alone, one bot slot won 18 of 20 duels with the seats swapped)
  const seq = (id, seed) => Array.from({ length: 40 }, (_, s) => swordCombo(swordBotKey(id, seed), 0, s, 1)).join(' ');
  assert.equal(seq('bot-a', 1), seq('bot-a', 1), 'the same seed and id: the same combos');
  assert.notEqual(seq('bot-a', 1), seq('bot-a', 2), 'another seed: other combos');
  assert.notEqual(seq('bot-a', 1), seq('bot-b', 1), 'another id: other combos');
  const once = duel(1, 20, 'bot-a', undefined, false, 1), again = duel(1, 20, 'bot-a', undefined, false, 1);
  assert.deepEqual([again.longest, again.moves, [...again.distinct]], [once.longest, once.moves, [...once.distinct]],
    'the same seed and id: the same duel');
}

// ---- the branches (owner 2026-12-08: "a larger variety of moves"): a hard bot plays at least 6 moves a stance --------
for (const [name, spec] of [['sabre', undefined], ['rapier', { topSpeedKmh: 60 }], ['greatsword', { weightTons: 55 }]]) {
  const seen = new Set();
  for (const id of ['bot-1', 'bot-2', 'bot-3', 'bot-4']) for (const key of duel(1, 40, id, spec).distinct) seen.add(key);
  assert.ok(seen.size >= 6, `${name}: hard bots play at least 6 of its moves (${seen.size})`);
}

// ---- stamina ----------------------------------------------------------------------------------------------------------
{
  const me = hull('a', 0, 0, 0), them = hull('b', 0, 6, 0);
  me.blade.moves.stamina = BOT_SWORD.regenFloor - 1;
  const o = out();
  assert.equal(swordFight(me, them, RULES, 1, 1, BITS, o, KEY), 'regen', 'under the floor: no opener');
  assert.equal(o.actionBits, 0);
  // over the floor but short of the whole combo: a hard bot does not open what it cannot finish
  me.blade.moves.stamina = BOT_SWORD.regenFloor + 1;
  let regen = 0;
  for (let serial = 0; serial < 20; serial++) {
    me.blade.moves.serial = serial;
    if (swordFight(me, them, RULES, 1, 1, BITS, out(), KEY) === 'regen') regen++;
  }
  assert.ok(regen > 0, `a combo dearer than the bar waits for it (${regen} of 20 openers)`);
}

// ---- the guard --------------------------------------------------------------------------------------------------------
{
  const guards = (skill, aimAway = false, moveT = 0.12) => {
    let n = 0;
    for (let serial = 0; serial < 200; serial++) {
      const me = hull('bot-1', 0, 0, 0), them = hull('enemy', 0, 6, Math.PI, { state: { turretYaw: aimAway ? 1.2 : 0 } });
      const m = them.blade.moves;
      m.move = 0; m.moveT = moveT; m.windupS = 0.16; m.serial = serial; m.stance = 0; m.seq = 'L';
      const o = out();
      if (swordFight(me, them, RULES, 1, skill, BITS, o, KEY) === 'guard') {
        assert.equal(o.actionBits, BITS.heavy); assert.equal(o.throttle, -1, 'the guard is S + RMB');
        n++;
      }
    }
    return n;
  };
  const hard = guards(1);
  assert.ok(hard > 200 * BOT_SWORD.guardChance * 0.75 && hard < 200 * BOT_SWORD.guardChance * 1.25, `a hard bot guards about ${BOT_SWORD.guardChance} of windups (${hard}/200)`);
  assert.equal(guards(0), 0, 'an easy bot never guards');
  assert.equal(guards(1, true), 0, 'a windup aimed elsewhere is no threat');
  assert.equal(guards(1, false, 0.02), 0, 'a windup just begun is not yet the moment (the guard would close before the blow)');
  // the guard it presses plays: S + RMB is the stance's bH
  const me = hull('g', 0, 0, 0);
  me.input.throttle = -1; pressSword(me, RULES, 2);
  const step = { started: -1, startedStep: 0, refused: null };
  stepSwordMoves(RULES, me.blade.moves, 0, false, 1, DT, step);
  assert.equal(me.blade.moves.seq, 'bH', 'the press plays the guard');
}

// ---- the thrust from outside reach, and the lay ----------------------------------------------------------------------
{
  // the gap to the target's hull (its stern toward the bot: half a default hull length off its centre) past the reach
  const reach = RULES.guardM + RULES.lengthM - BOT_SWORD.reachMarginM;
  const me = hull('a', 0, 0, 0, { state: { speed: 6 } }), far = hull('b', 0, BOT_SWORD.defaultLengthM / 2 + reach + 1, 0);
  assert.ok(Math.abs(hullGap(me, far) - (reach + 1)) < 1e-9, 'the gap is to the hull, not its centre');
  assert.equal(swordFight(me, far, RULES, 1, 1, BITS, out(), KEY), 'wait', 'a hard bot drives on into reach (sword-combos-283 rule 9)');
  // (a normal bot sees its opening on some tick of a second, not each)
  let o = out(), seen = 'wait';
  for (let t = 1; t < 2 && seen === 'wait'; t += DT) { o = out(); seen = swordFight(me, far, RULES, t, 0.6, BITS, o, KEY); }
  assert.equal(seen, 'lunge', 'just outside reach, driving in: the forward thrust');
  assert.equal(o.throttle, 1);
  me.input.throttle = o.throttle; pressSword(me, RULES, 1);
  const step = { started: -1, startedStep: 0, refused: null };
  stepSwordMoves(RULES, me.blade.moves, 0, false, 1, DT, step);
  assert.equal(me.blade.moves.seq, 'fL', 'it plays the stance\'s fL');
  const off = hull('c', 0, 0, 0, { state: { turretYaw: 1.2 } });
  assert.equal(swordFight(off, hull('b', 0, 6, 0), RULES, 1, 1, BITS, out(), KEY), 'wait', 'the lay off the target: no press');
}

// ---- stateless, and the stand-off -------------------------------------------------------------------------------------
{
  const a = out(), b = out();
  swordFight(hull('bot-3', 0, 0, 0), hull('e', 0, 6, 0), RULES, 3.21, 0.6, BITS, a, KEY);
  swordFight(hull('bot-3', 0, 0, 0), hull('e', 0, 6, 0), RULES, 3.21, 0.6, BITS, b, KEY);
  assert.deepEqual(a, b, 'the same hulls and clock: the same choice');
  // the target 30 m ahead facing +X: the regen stand-off's point lies further out than the flank point
  const self = hull('a', 0, 0, 0, { state: { speed: 0 } }), target = hull('b', 0, 30, Math.PI / 2);
  const near = { throttle: 0, steer: 0, brake: false }, back = { throttle: 0, steer: 0, brake: false };
  swordDrive(self, target, near); swordDrive(self, target, back, BOT_SWORD.regenStandoffM);
  assert.ok(near.steer < 0, `it steers toward the stern side (${near.steer.toFixed(2)})`);
  assert.notEqual(near.steer, back.steer, 'the stand-off drives to another point');
  const close = hull('a', 0, 24, 0, { state: { speed: 20 } });
  swordDrive(close, target, near);
  assert.equal(near.brake, true, 'close in at 20 m/s it brakes');
}
console.log('botSword.selftest: stance by target, the table\'s combos run by skill, stamina held, the guard a skilled bot\'s, the thrust from outside reach');
