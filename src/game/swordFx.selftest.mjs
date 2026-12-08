// swordFx.selftest — what a Sword Tanks blade throws off and leaves behind (sword-combos-283; owner 2026-12-08: "make the
// sword combat look a lot more fluid and dynamic and super cool"):
//   - game/swordFx.ts: a strike throws sparks off the struck plate (facing away from its hull), bigger the harder it
//     lands, and streaks over 8 %; a clash and a parry throw streaks; the camera kicks when the own tank lands a strike,
//     takes one, clashes or parries, and not for other tanks' blades; unbinding unhooks the bus;
//   - fx/swordTrail.ts: the ribbon is drawn while a move swings, sampled from the blade's own frame (its tip at the
//     blade's tip), and fades out after it stops; game/swordBladeVisual.ts swordTrailOn draws it from late in the windup to
//     early in the recovery and never for a guard.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createBus } from './stateCore.ts';
import { bindSwordFx } from './swordFx.ts';
import { swordTrailOn } from './swordBladeVisual.ts';
import { createSwordTrail } from '../fx/swordTrail.ts';
import { SWORD_TANKS_SWORD as RULES } from '../sim/matchRuleset.ts';

// ---- the sparks and the kick -------------------------------------------------------------------------------------------
{
  const bus = createBus();
  const impacts = [], kicks = [];
  const tanks = new Map([['me', { x: 0, y: 0, z: 0 }], ['foe', { x: 10, y: 0, z: 0 }]]);
  const unbind = bindSwordFx({
    bus,
    fx: () => ({ impact: (kind, pos, normal, caliberMm) => impacts.push({ kind, pos: pos.clone(), normal: normal.clone(), caliberMm }) }),
    rig: { addTrauma: (x) => kicks.push(x) },
    ownId: () => 'me',
    tankPos: (id) => tanks.get(id) ?? null,
  });
  // a graze by the own tank on the foe's near (−X) side
  bus.emit('tank:blade', { attackerId: 'me', targetId: 'foe', damage: 50, targetMaxHp: 2000, pos: [8, 1.5, 0] });
  assert.equal(impacts.length, 1, 'a graze throws sparks only');
  assert.equal(impacts[0].kind, 'nonpen');
  assert.ok(impacts[0].normal.x < -0.8, `the sparks fly off the struck plate, away from its hull (${impacts[0].normal.x.toFixed(2)})`);
  assert.equal(kicks.length, 1, 'landing a strike kicks the own camera');
  const graze = { caliber: impacts[0].caliberMm, kick: kicks[0] };
  // a hard hit: bigger sparks, streaks, a bigger kick
  impacts.length = 0; kicks.length = 0;
  bus.emit('tank:blade', { attackerId: 'me', targetId: 'foe', damage: 400, targetMaxHp: 2000, pos: [8, 1.5, 0] });
  assert.deepEqual(impacts.map((i) => i.kind), ['nonpen', 'ricochet'], 'a 20 % strike throws sparks and streaks');
  assert.ok(impacts[0].caliberMm > graze.caliber, 'the harder strike throws bigger sparks');
  assert.ok(kicks[0] > graze.kick, 'and kicks harder');
  // taken: the own tank struck
  impacts.length = 0; kicks.length = 0;
  bus.emit('tank:blade', { attackerId: 'foe', targetId: 'me', damage: 200, targetMaxHp: 2000, pos: [2, 1.5, 0] });
  assert.equal(kicks.length, 1, 'a strike taken kicks the own camera');
  // another tank's strike: sparks, no kick
  impacts.length = 0; kicks.length = 0;
  bus.emit('tank:blade', { attackerId: 'foe', targetId: 'other', damage: 200, targetMaxHp: 2000, pos: [2, 1.5, 0] });
  assert.ok(impacts.length >= 1, 'another tank\'s strike throws sparks too');
  assert.equal(kicks.length, 0, 'but kicks nobody\'s camera');
  // a clash and a parry: streaks and a kick for the own tank
  impacts.length = 0; kicks.length = 0;
  bus.emit('tank:clash', { aId: 'me', bId: 'foe', speedMps: 40, pos: [5, 2, 0] });
  assert.ok(impacts.some((i) => i.kind === 'ricochet') && kicks.length === 1, 'a clash throws streaks and kicks');
  impacts.length = 0; kicks.length = 0;
  bus.emit('tank:parry', { attackerId: 'foe', defenderId: 'me', broken: false, pos: [3, 2, 0] });
  assert.ok(impacts.filter((i) => i.kind === 'ricochet').length >= 2 && kicks.length === 1, 'a parry throws a shower and kicks');
  // no point, no effect
  impacts.length = 0; kicks.length = 0;
  bus.emit('tank:blade', { attackerId: 'me', targetId: 'foe', damage: 400, targetMaxHp: 2000 });
  assert.equal(impacts.length + kicks.length, 0, 'an event without a point throws nothing');
  unbind();
  bus.emit('tank:clash', { aId: 'me', bId: 'foe', speedMps: 40, pos: [5, 2, 0] });
  assert.equal(impacts.length + kicks.length, 0, 'unbound: nothing');
}

// ---- the ribbon --------------------------------------------------------------------------------------------------------
{
  const root = new THREE.Group(), turret = new THREE.Group(), blade = new THREE.Group();
  root.position.set(30, 0, -20);
  turret.position.set(0, 2, 1);
  root.add(turret); turret.add(blade);
  const trail = createSwordTrail(root, blade, 0.5, 5.2);
  assert.equal(trail.mesh.parent, root, 'the ribbon is drawn in the tank root\'s frame');
  trail.update(false, 1 / 60);
  assert.equal(trail.mesh.visible, false, 'no swing: no ribbon');
  // a swing: the turret turns through 90° over 9 frames
  for (let i = 0; i <= 8; i++) { turret.rotation.y = (i / 8) * Math.PI / 2; trail.update(true, 1 / 60); }
  assert.equal(trail.mesh.visible, true, 'a swing draws the ribbon');
  const pos = trail.mesh.geometry.getAttribute('position');
  const tip = new THREE.Vector3(pos.getX(1), pos.getY(1), pos.getZ(1));
  // the newest tip: the blade's tip at the turret's last pose (90° round: +X), in the root's frame
  assert.ok(tip.distanceTo(new THREE.Vector3(5.2, 2, 1)) < 1e-4, `the ribbon's head is the blade's tip (${tip.toArray().map((v) => v.toFixed(2))})`);
  const drawn = trail.mesh.geometry.drawRange.count;
  assert.ok(drawn >= 6 * 8, `it spans the swing's frames (${drawn / 6} quads)`);
  const color = trail.mesh.geometry.getAttribute('color');
  assert.ok(color.getW(1) > color.getW(2 * 6 + 1), 'it fades behind the blade');
  // the swing stops: the ribbon fades out within its life
  for (let i = 0; i < 12; i++) trail.update(false, 1 / 60);
  assert.equal(trail.mesh.visible, false, 'stopped, it fades out');
}

// ---- when a move draws it ----------------------------------------------------------------------------------------------
{
  const sabre = RULES.stances[0];
  const swipe = sabre.moves.findIndex((m) => m.name === 'swipe'), guard = sabre.moves.findIndex((m) => m.guard);
  const S = sabre.moves[swipe];
  const at = (t, move = swipe) => swordTrailOn(RULES, { reach: 0, roll: 0, stance: 0, move, moveT: t, windupS: sabre.moves[move].windupS });
  assert.equal(at(0), false, 'not at the windup\'s start');
  assert.equal(at(S.windupS * 0.9), true, 'late in the windup, as the blade starts through');
  assert.equal(at(S.windupS + S.activeS / 2), true, 'through the active frames');
  assert.equal(at(S.windupS + S.activeS + S.recoveryS * 0.3), true, 'into the follow-through');
  assert.equal(at(S.windupS + S.activeS + S.recoveryS * 0.9), false, 'not as it settles');
  assert.equal(at(sabre.moves[guard].windupS + 0.1, guard), false, 'never a guard');
  assert.equal(swordTrailOn(RULES, { reach: 0, roll: 0, move: -1 }), false, 'no move, no ribbon');
  assert.equal(swordTrailOn(null, { reach: 0, roll: 0, stance: 0, move: swipe, moveT: 0.2 }), false, 'outside the mode, none');
}
console.log('swordFx.selftest: sparks and kicks by strike, clash and parry; the ribbon drawn through a swing and faded after');
