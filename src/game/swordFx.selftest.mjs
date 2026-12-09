// swordFx.selftest — what a Sword Tanks blade throws off and leaves behind (sword-combos-283; owner 2026-12-08: "make the
// sword combat look a lot more fluid and dynamic and super cool"):
//   - game/swordFx.ts: a strike throws sparks off the struck plate (facing away from its hull), bigger the harder it
//     lands, and streaks over 8 %; a clash and a parry throw streaks; the camera kicks when the own tank lands a strike,
//     takes one, clashes or parries, and not for other tanks' blades; unbinding unhooks the bus;
//   - fx/swordTrail.ts: the ribbon is drawn while a move swings, sampled from the blade's own frame (its tip at the
//     blade's tip), and fades out after it stops; game/swordBladeVisual.ts swordTrailOn draws it from late in the windup to
//     early in the recovery and never for a guard;
//   - the hit streak (registered rule 20; fx/swordStreakLook.ts): one number drives the spark size, the camera kick,
//     the ribbon's span, the hit-stop (sim/swordMoves.ts streakScale) and the impact's pitch, each read off what is drawn
//     (the sparks thrown, the kick added, the ribbon's vertices) and each strictly increasing from 0 to the cap of 5, then
//     flat; one colour ramp (owner 2026-12-08 "yes make the streak read stronger"; registered K1-K3) runs white → amber
//     → orange-hot through the sparks and the ribbon, each step ΔE2000 10 or more from the last, with a flare at the cap
//     drawn under 0.6 alpha; control: with the streak held at 0, every one of them stays the same.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createBus } from './stateCore.ts';
import { bindSwordFx } from './swordFx.ts';
import { swordRibbonStreak, swordTrailOn } from './swordBladeVisual.ts';
import { createSwordTrail } from '../fx/swordTrail.ts';
import { SWORD_TANKS_SWORD as RULES } from '../sim/matchRuleset.ts';
import { swordStreakLook, SWORD_STREAK_RAMP } from '../fx/swordStreakLook.ts';
import { createSwordStreakFlare, FLARE_LIFE_S, FLARE_OPACITY } from '../fx/swordStreakFlare.ts';
import { deltaE2000 } from '../ui/colorVision.ts';
import { streakScale } from '../sim/swordMoves.ts';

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
  assert.equal(trail.mesh.parent?.uuid, root.uuid, 'the ribbon is drawn in the tank root\'s frame');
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
// ---- the hit streak (rule 20; registered K1-K3) ------------------------------------------------------------------------
{
  const cap = RULES.streak.cap;
  /** The ribbon's colour where the blade has passed (sample 4: past the white-hot head), as sRGB 0-255. */
  const ribbonRgb = (color) => {
    const c = new THREE.Color(color.getX(4 * 2), color.getY(4 * 2), color.getZ(4 * 2));
    const out = { r: 0, g: 0, b: 0 };
    c.getRGB(out, THREE.SRGBColorSpace);
    return [out.r, out.g, out.b].map((v) => Math.round(Math.max(0, Math.min(1, v)) * 255));
  };
  /** What a strike at `streak` draws: its sparks (size, count, colour), the own camera's kick, the ribbon's span and
   *  colour, the flare, the hit-stop and the impact's pitch. */
  const drawnAt = (streak) => {
    const bus = createBus();
    const sparks = [], kicks = [], flares = [];
    const unbind = bindSwordFx({
      bus,
      fx: () => ({
        impact: (kind, pos, normal, caliberMm) => { if (kind === 'nonpen') sparks.push({ caliberMm, count: 1, colorHex: null }); },
        bladeSparks: (pos, normal, caliberMm, colorHex, count) => sparks.push({ caliberMm, count, colorHex }),
      }),
      rig: { addTrauma: (x) => kicks.push(x) },
      ownId: () => 'me',
      tankPos: (id) => (id === 'foe' ? { x: 10, y: 0, z: 0 } : { x: 0, y: 0, z: 0 }),
      flare: () => ({ show: (pos, colorHex) => flares.push(colorHex) }),
    });
    bus.emit('tank:blade', { attackerId: 'me', targetId: 'foe', damage: 40, targetMaxHp: 2000, streak, pos: [8, 1.5, 0] });
    unbind();
    assert.equal(sparks.length, 1, `one spark fan per strike (${streak})`);
    const root = new THREE.Group(), blade = new THREE.Group();
    root.add(blade);
    const trail = createSwordTrail(root, blade, 0.5, 5.2);
    const look = swordStreakLook(streak, cap);
    trail.setStreak(look.trailSpan, look.color, look.trailLevel);
    for (let i = 0; i <= 8; i++) { blade.rotation.y = (i / 8) * Math.PI / 2; trail.update(true, 1 / 60); }
    const pos = trail.mesh.geometry.getAttribute('position'), color = trail.mesh.geometry.getAttribute('color');
    const span = new THREE.Vector3(pos.getX(0), pos.getY(0), pos.getZ(0)).distanceTo(new THREE.Vector3(pos.getX(1), pos.getY(1), pos.getZ(1)));
    return {
      spark: sparks[0].caliberMm, count: sparks[0].count, sparkHex: sparks[0].colorHex, kick: kicks[0], span,
      ribbon: ribbonRgb(color), flares, blending: trail.mesh.material.blending,
      stall: RULES.stallS * streakScale(RULES, streak, RULES.streak.stallStep), pitch: look.pitch,
    };
  };
  const rows = Array.from({ length: cap + 3 }, (_, s) => drawnAt(s));
  for (const key of ['spark', 'count', 'kick', 'span', 'stall', 'pitch']) {
    for (let s = 1; s <= cap; s++) assert.ok(rows[s][key] > rows[s - 1][key] + 1e-9, `${key} grows with the streak (${s - 1} → ${s}: ${rows[s - 1][key].toFixed(4)} → ${rows[s][key].toFixed(4)})`);
    for (let s = cap + 1; s < rows.length; s++) assert.ok(Math.abs(rows[s][key] - rows[cap][key]) < 1e-9, `${key} is flat past the cap (${s})`);
  }
  // K2 (as drawn into the ribbon's vertices; the pixel read is the stills receipt): each step's colour is ΔE2000 10 or
  // more from the one before, and flat past the cap
  const dE = [];
  for (let s = 1; s <= cap; s++) {
    dE.push(deltaE2000('normal', rows[s - 1].ribbon, rows[s].ribbon));
    assert.ok(dE[s - 1] >= 10, `the ribbon's colour steps ΔE2000 ≥ 10 (${s - 1} → ${s}: ${dE[s - 1].toFixed(1)})`);
  }
  for (let s = cap + 1; s < rows.length; s++) assert.deepEqual(rows[s].ribbon, rows[cap].ribbon, `the ribbon's colour is flat past the cap (${s})`);
  // K1 one ramp: the sparks take the ribbon's colour from the first strike in a row on, the team's sparks before it
  assert.equal(rows[0].sparkHex, null, 'the first strike throws the plain sparks');
  for (let s = 1; s < rows.length; s++) assert.equal(rows[s].sparkHex, swordStreakLook(s, cap).color, `the sparks take the ramp's colour (${s})`);
  // K3: white → amber → orange-hot → ember, from the tokens and the sparks' own ember
  assert.deepEqual(SWORD_STREAK_RAMP.slice(1).map((r) => r.color), [0xf6f3ec, 0xffd08a, 0xf0a030, 0xd55e00, 0xb81a04], 'paper-50, tungsten-300/500, out-nopen, the ember');
  // a streak's ribbon is drawn over the ground, the team's added to it
  assert.equal(rows[0].blending, THREE.AdditiveBlending, 'no streak: the team\'s ribbon glows');
  for (let s = 1; s < rows.length; s++) assert.equal(rows[s].blending, THREE.NormalBlending, `streak ${s}: drawn over the ground`);
  // the flare: at the cap only, in the cap's colour, at most FLARE_OPACITY (under K3's 0.6)
  for (let s = 0; s < rows.length; s++) {
    assert.deepEqual(rows[s].flares, s >= cap ? [0xd55e00] : [], `the flare goes off at the cap only (${s})`);
  }
  assert.ok(FLARE_OPACITY < 0.6, 'the flare is drawn under 0.6 alpha');
  {
    const parent = new THREE.Group();
    const flare = createSwordStreakFlare(parent);
    flare.show({ x: 1, y: 2, z: 3 }, 0xd55e00);
    let top = flare.sprite.material.opacity, seen = 0;
    assert.ok(flare.sprite.visible && top > 0 && top <= FLARE_OPACITY, `shown, at ${top}`);
    flare.update(0);
    assert.equal(flare.sprite.material.opacity, top, 'FX time held: the flare holds');
    for (let i = 0; i < 40; i++) { flare.update(1 / 60); top = Math.max(top, flare.sprite.material.opacity); if (flare.sprite.visible) seen++; }
    assert.ok(top <= FLARE_OPACITY && !flare.sprite.visible, `it fades out within its life, never over ${FLARE_OPACITY} (seen ${seen} frames)`);
    assert.ok(seen <= Math.ceil(FLARE_LIFE_S * 60), 'within its life');
    flare.dispose();
    assert.equal(parent.children.length, 0, 'disposed, it leaves the scene');
  }
  // control: the streak held at 0 over the same strikes draws the same thing every time, and no flare
  const still = Array.from({ length: 4 }, () => drawnAt(0));
  for (const key of ['spark', 'count', 'kick', 'span', 'stall', 'pitch']) {
    assert.ok(still.every((r) => Math.abs(r[key] - still[0][key]) < 1e-9), `control: at streak 0, ${key} holds`);
  }
  assert.ok(still.every((r) => r.flares.length === 0 && r.ribbon.join() === still[0].ribbon.join()), 'control: at streak 0, the colour holds and no flare');
  // the ribbon wears the streak its swing's strike prices at: through the follow-through of a landed strike it keeps it
  // (the landing has already counted the next), and the next swing wears the next
  assert.equal(swordRibbonStreak({ reach: 0, roll: 0, streak: 3, landed: false }), 3, 'a swing on its way wears the streak');
  assert.equal(swordRibbonStreak({ reach: 0, roll: 0, streak: 4, landed: true }), 3, 'landed at 3 (the count now 4), it keeps 3');
  assert.equal(swordRibbonStreak({ reach: 0, roll: 0, streak: 0, landed: true }), 0, 'never under 0');
  assert.equal(swordRibbonStreak(null), 0, 'no move, no streak');
  // a missing streak (an older authority's event) draws as 0
  assert.deepEqual(swordStreakLook(undefined), swordStreakLook(0), 'no streak on the event draws as none');
  console.log(`swordFx.selftest streak: spark ${rows[0].spark.toFixed(0)}→${rows[cap].spark.toFixed(0)} mm ×${rows[cap].count}, kick ${rows[0].kick.toFixed(3)}→${rows[cap].kick.toFixed(3)}, ribbon ${rows[0].span.toFixed(2)}→${rows[cap].span.toFixed(2)} m, colour steps ΔE2000 ${dE.map((d) => d.toFixed(0)).join('/')}, stop ${(rows[0].stall * 1000).toFixed(0)}→${(rows[cap].stall * 1000).toFixed(0)} ms, pitch ×${rows[cap].pitch.toFixed(2)}`);
}
console.log('swordFx.selftest: sparks and kicks by strike, clash and parry; the ribbon drawn through a swing and faded after; the hit streak drives all of it');
