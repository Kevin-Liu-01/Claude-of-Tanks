// swordMovePresenter.selftest — the drawn blade's move (sword-combos-283; game/swordMovePresenter.ts):
//   - offline the pose is the simulation's own blade's;
//   - online a remote tank's move is played from its tank_move: the windup lays the blade back, the active frames sweep it
//     across, the recovery brings it home; a clash or a parry ends it; a strike holds it for the hit-stop;
//   - the own press swings at once, before the authority answers; the authority's tank_move for that move keeps the
//     press's clock (no restart a round trip later); a refusal soon after the press undoes it, a late one does not;
//   - the hit streak online is the authority's: a strike sets the striker's to one past the streak it priced at (and
//     stretches the hit-stop by it), zeroes the struck tank's; a parry zeroes the parried attacker's, a broken guard the
//     defender's; a clash both;
//   - a destroyed tank's move is forgotten; outside the mode or offline nothing is played; dispose unhooks the bus.
import assert from 'node:assert/strict';
import { createBus } from './stateCore.ts';
import { createSwordMovePresenter } from './swordMovePresenter.ts';
import { SWORD_TANKS_SWORD as RULES } from '../sim/matchRuleset.ts';
import { createSwordMoveState } from '../sim/swordMoves.ts';

const FRAME = 1 / 60;
const SWIPE = RULES.stances[0].moves[0];
assert.equal(SWIPE.name, 'swipe');
let online = true, rules = RULES, stamina = 100;
const bus = createBus();
const presenter = createSwordMovePresenter({
  bus, rules: () => rules, online: () => online, ownId: () => 'me', ownStanceSlot: () => 0, ownStamina: () => stamina,
});
const frames = (n) => { for (let i = 0; i < n; i++) presenter.frame(FRAME); };
const remote = { id: 'r' }, own = { id: 'me' };

// ---- offline: the simulation's blade ----------------------------------------------------------------------------------
{
  const moves = createSwordMoveState(RULES);
  moves.yaw = 42;
  assert.equal(presenter.pose({ id: 'x', blade: { moves } }), moves, 'a tank with a blade draws the simulation\'s pose');
  assert.equal(presenter.pose(remote), null, 'online, nothing played yet: no pose');
}

// ---- a remote swipe, played from its tank_move ------------------------------------------------------------------------
{
  bus.emit('tank:move', { id: 'r', stance: 0, move: 0, step: 0, windupS: SWIPE.windupS, timeS: 1 });
  const yaws = [];
  for (let t = 0; t < SWIPE.windupS + SWIPE.activeS + SWIPE.recoveryS + 0.1; t += FRAME) { frames(1); yaws.push(presenter.pose(remote).yaw); }
  const windupEnd = Math.round(SWIPE.windupS / FRAME), activeEnd = Math.round((SWIPE.windupS + SWIPE.activeS) / FRAME);
  assert.ok(Math.abs(yaws[windupEnd - 1] - 60) < 8, `the windup lays the blade back to 60° (${yaws[windupEnd - 1].toFixed(1)})`);
  assert.ok(Math.abs(yaws[activeEnd - 1] + 60) < 8, `the active frames sweep it across to −60° (${yaws[activeEnd - 1].toFixed(1)})`);
  const active = yaws.slice(windupEnd, activeEnd);
  assert.ok(new Set(active.map((y) => y.toFixed(3))).size >= active.length - 1, 'every frame of the sweep draws a new pose');
  assert.equal(yaws.at(-1), 0, 'the recovery brings it home');
  // a strike holds it (the hit-stop); a clash ends it
  bus.emit('tank:move', { id: 'r', stance: 0, move: 0, step: 0, windupS: SWIPE.windupS, timeS: 2 });
  frames(Math.round(SWIPE.windupS / FRAME) + 3);
  bus.emit('tank:blade', { attackerId: 'r', targetId: 'me' });
  const held = presenter.pose(remote).yaw;
  frames(3);
  assert.equal(presenter.pose(remote).yaw, held, 'a strike holds the drawn sweep for the hit-stop');
  frames(Math.ceil(RULES.stallS / FRAME) + 1);
  assert.notEqual(presenter.pose(remote).yaw, held, 'then it sweeps on');
  bus.emit('tank:clash', { aId: 'r', bId: 'q' });
  frames(1);
  assert.equal(presenter.pose(remote).yaw, 0, 'a clash ends the drawn move');
  bus.emit('tank:move', { id: 'r', stance: 0, move: 0, step: 0, windupS: SWIPE.windupS, timeS: 3 });
  frames(5);
  bus.emit('tank:parry', { attackerId: 'r', defenderId: 'me', broken: false });
  frames(1);
  assert.equal(presenter.pose(remote).yaw, 0, 'a parry ends it');
}


// ---- the hit streak, the authority's ----------------------------------------------------------------------------------
{
  const swing = (id, t) => bus.emit('tank:move', { id, stance: 0, move: 0, step: 0, windupS: SWIPE.windupS, timeS: t });
  swing('s1', 10); swing('s2', 10);
  frames(Math.round(SWIPE.windupS / FRAME) + 2);
  bus.emit('tank:blade', { attackerId: 's2', targetId: 's1', streak: 0 });
  bus.emit('tank:blade', { attackerId: 's1', targetId: 's2', streak: 2 });
  assert.equal(presenter.pose({ id: 's1' }).streak, 3, 'a strike priced at 2 leaves its striker on 3');
  assert.equal(presenter.pose({ id: 's2' }).streak, 1, 'and the struck tank on its own (only time ends a streak)');
  // the hit-stop it stretched: held past the plain stall, sweeping on before the stretched one ends
  const held = presenter.pose({ id: 's1' }).yaw;
  frames(Math.ceil(RULES.stallS / FRAME) + 1);
  assert.equal(presenter.pose({ id: 's1' }).yaw, held, 'a streak\'s strike holds longer than the plain hit-stop');
  frames(Math.ceil(RULES.stallS * 0.4 / FRAME) + 1);
  assert.notEqual(presenter.pose({ id: 's1' }).yaw, held, 'then sweeps on');
  // control: an event without a streak (streak 0) holds the plain stop only
  bus.emit('tank:blade', { attackerId: 's1', targetId: 's2' });
  assert.equal(presenter.pose({ id: 's1' }).streak, 1, 'no streak on the event: one landing');
  bus.emit('tank:blade', { attackerId: 's1', targetId: 's2', streak: 1 });
  bus.emit('tank:parry', { attackerId: 's1', defenderId: 's2', broken: false });
  assert.equal(presenter.pose({ id: 's1' }).streak, 2, 'a parry leaves the attacker\'s streak');
  bus.emit('tank:blade', { attackerId: 's2', targetId: 's1', streak: 0 });
  bus.emit('tank:parry', { attackerId: 's1', defenderId: 's2', broken: true });
  assert.equal(presenter.pose({ id: 's2' }).streak, 1, 'a broken guard leaves the defender\'s');
  bus.emit('tank:clash', { aId: 's1', bId: 's2' });
  assert.deepEqual([presenter.pose({ id: 's1' }).streak, presenter.pose({ id: 's2' }).streak], [2, 1], 'a clash leaves both');
  frames(Math.ceil(RULES.streak.windowS / FRAME) + 2);
  assert.deepEqual([presenter.pose({ id: 's1' }).streak, presenter.pose({ id: 's2' }).streak], [0, 0], 'the window running out ends both');
  frames(20);
}
// ---- the own press swings at once ------------------------------------------------------------------------------------
{
  presenter.pressOwn(1, 0);
  frames(4);
  const pose = presenter.pose(own);
  assert.ok(pose && pose.yaw > 5, `the own click swings before the authority answers (${pose?.yaw.toFixed(1)}°)`);
  const before = pose.yaw;
  bus.emit('tank:move', { id: 'me', stance: 0, move: 0, step: 0, windupS: SWIPE.windupS, timeS: 4 });
  frames(1);
  assert.ok(presenter.pose(own).yaw >= before, 'the authority\'s tank_move for the drawn move keeps the press\'s clock');
  bus.emit('tank:swordRefused', { id: 'me', reason: 'stamina' });
  frames(1);
  assert.equal(presenter.pose(own).yaw, 0, 'a refusal soon after the press undoes the drawn move');
  // a refusal long after the press is another's: the drawn move stands
  presenter.pressOwn(1, 0);
  frames(Math.ceil(0.35 / FRAME));
  const late = presenter.pose(own).yaw;
  bus.emit('tank:swordRefused', { id: 'me', reason: 'stamina' });
  frames(1);
  assert.notEqual(presenter.pose(own).yaw, 0, `a refusal after the window leaves the move (${late.toFixed(1)}°)`);
  // the own stamina is the row's: a press it cannot pay is not drawn
  frames(60);
  stamina = 5;
  presenter.pressOwn(1, 0);
  frames(4);
  assert.equal(presenter.pose(own).yaw, 0, 'a press the stamina cannot pay is not drawn');
  stamina = 100;
}

// ---- forgetting, offline, outside the mode, dispose -------------------------------------------------------------------
{
  bus.emit('tank:destroyed', { id: 'r' });
  assert.equal(presenter.pose(remote), null, 'a destroyed tank\'s move is forgotten');
  online = false;
  bus.emit('tank:move', { id: 'r', stance: 0, move: 0, step: 0, windupS: SWIPE.windupS, timeS: 5 });
  assert.equal(presenter.pose(remote), null, 'offline the events play nothing (the simulation draws)');
  online = true; rules = null;
  bus.emit('tank:move', { id: 'r', stance: 0, move: 0, step: 0, windupS: SWIPE.windupS, timeS: 5 });
  assert.equal(presenter.pose(remote), null, 'outside the mode nothing is played');
  rules = RULES;
  presenter.reset();
  assert.equal(presenter.pose(own), null, 'reset forgets every move');
  presenter.dispose();
  bus.emit('tank:move', { id: 'r', stance: 0, move: 0, step: 0, windupS: SWIPE.windupS, timeS: 6 });
  assert.equal(presenter.pose(remote), null, 'dispose unhooks the bus');
}
console.log('swordMovePresenter.selftest: remote moves played from tank_move, the own press drawn at once and set right by the authority');
