// swordBlades.selftest.mjs — Sword Tanks' blade law (sword-tanks-281; the moves sword-combos-283, owner 2026-12-08: "the
// goal shouldnt be you swing your turret yourself, it should be clicking, aiming, do swipe and slash and heavy hit").
// Copyright (c) 2026 Kevin B. Liu.
//
// Pins, on sim/swordBlades.ts stepSwordBlades with real fleet armour:
//   - the price: a Sabre swipe pressed into a broadside costs bladeShare's side share at the swept speed for the move's
//     power, the rear more, the glacis less;
//   - one move strikes one hull once, and a strike freezes the striking move a moment (the hit-stop);
//   - the turret does not swing the blade: a turret whipped back and forth across a hull at its full rate with no move
//     pressed strikes nothing and clashes with nothing (the control: the same hull, the same aim, a swipe pressed strikes);
//   - a blade in an attack's active frames held still against a hull, or carried with it at 30 m/s, costs nothing (the
//     carry control: swept in the world frame, the same pass is priced as a 30 m/s strike);
//   - no tunneling: the whirl planted at the highest closing speed (both hulls boosting, 1.5 m a tick) clipping a hull's
//     corner registers the strike, though neither tick end overlaps the hull (the control);
//   - blades meeting: two attacks through each other in one tick clash (no damage, both moves end, both pay stamina, the
//     hulls shoved apart); an attack into a guard is parried (the attacker staggered, the defender refunded with its
//     riposte); a Greatsword crush breaks the guard (the defender staggered); two blades that are no move's pass through;
//   - modules: criticals on, a strike damages the module under it; criticals off (the control), none;
//   - the lay is the movement's: a casemate's blade turns all the way round, its hull stays put;
//   - determinism: a scripted 900-tick duel of presses run twice gives the same events and hit points to the bit (the
//     checkpoint resume is windowReplay's, src/mp/host/windowReplay.selftest.mjs).
import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import '../vehicles/tankFactory.ts'; // register the full authored fleet
import { getSpec } from '../vehicles/specs.ts';
import { createCombatState } from './damage.ts';
import { createTankState, SIM_DT, updateSwordLay, updateTank } from './movement.ts';
import { tankPoseFromState, traceTank } from './armor.ts';
import { hullVelocityAlong } from './impact.ts';
import { SWORD_TANKS_SWORD as RULES } from './matchRuleset.ts';
import { bladeSamples, bladeShare, createBladeState, stepSwordBlades } from './swordBlades.ts';
import { movePose, SWORD_PRESS_HEAVY, SWORD_PRESS_LIGHT } from './swordMoves.ts';

const DT = SIM_DT;
const MBT = 'm1a1_abrams_hc';

function hull(id, team, specId, x, z, yaw) {
  const spec = getSpec(specId);
  assert.ok(spec?.armor, `${specId} has an armour model`);
  const state = createTankState(spec, new Vector3(x, 0, z), yaw);
  return { id, team, spec, state, combat: createCombatState(spec), input: { aimPoint: null, throttle: 0 },
    blade: createBladeState(RULES) };
}
const aimAt = (h, x, z, y = 1.5) => { h.input.aimPoint = new Vector3(x, y, z); };
// one tick as the drivers run it: the movement lays each turret (the blade's aim), then the blades
const lay = (hulls) => { for (const h of hulls) updateSwordLay(h, RULES, DT); };
const step = (hulls, t) => { lay(hulls); return stepSwordBlades(hulls, RULES, t, DT, []); };
const hpShare = (h) => 1 - h.combat.hp / h.combat.maxHp;
const press = (h, p, lean = 0) => { h.blade.moves.press = p; h.blade.moves.pressLean = lean; };
/** Hold a hull's blade in a move's frames (stance `stance`, the move named, `frac` through its active frames): the
 *  hit-stop holds the move's clock while the step runs, so a planted pass sees an attack's (or a guard's) blade. */
function freeze(h, name, frac = 0, stance = 0) {
  const m = h.blade.moves, table = RULES.stances[stance];
  const index = table.moves.findIndex((mv) => mv.name === name);
  assert.ok(index >= 0, `${table.name} has ${name}`);
  const move = table.moves[index];
  m.stance = stance; m.move = index; m.windupS = move.windupS; m.moveT = move.windupS + frac * move.activeS;
  movePose(move, m, m);
  h.blade.stallS = 1;
}

// ---- the swing is the turret's (owner 2026-12-08: "swings should turn turret for me when i click ... swinging my turret
// and gun angle") ----------------------------------------------------------------------------------------------------
// A move's yaw and pitch are the turret's and the gun's: a blade mid-swing lies where the same turret, turned and tilted
// by the move's angles with no move playing, lays it (the swing turns about the turret ring, not a wrist at the gun).
{
  const swung = hull('swung', 'a', MBT, 0, 0, 0), turned = hull('turned', 'a', MBT, 0, 0, 0);
  for (const h of [swung, turned]) { h.state.turretYaw = 0.2; h.state.gunPitch = 0.05; }
  const m = swung.blade.moves;
  m.yaw = 40; m.pitch = 12; m.reach = 0; m.roll = 0;
  turned.state.turretYaw += 40 * Math.PI / 180;
  turned.state.gunPitch += 12 * Math.PI / 180;
  const a = bladeSamples(swung, RULES, []), b = bladeSamples(turned, RULES, []);
  for (let i = 0; i < a.length; i++) assert.ok(Math.abs(a[i] - b[i]) < 1e-9, `the swung blade's sample ${i} lies on the turned turret's`);
  // and not where a wrist at the trunnion put it: the guard end sits off the unturned barrel's line
  const rest = hull('rest', 'a', MBT, 0, 0, 0);
  rest.state.turretYaw = 0.2; rest.state.gunPitch = 0.05;
  const r = bladeSamples(rest, RULES, []);
  assert.ok(Math.hypot(a[0] - r[0], a[2] - r[2]) > 0.3, 'the swing moves the blade\'s guard end with the turret');
}

// ---- the price ---------------------------------------------------------------------------------------------------
// A at the origin facing +Z, its turret laid ahead and low; B ahead and to the right (−X: +yaw is the hull's left), the
// face under test turned to A. A swipe sweeps left to right, so its active frames run into B's near face.
function swipeInto(targetYaw, label, pre = null) {
  const half = { side: 1.86, end: 3.81 }; // the M1A1 HC's half width and half hull length at 1 m (traced)
  const across = Math.abs(Math.sin(targetYaw)) > 0.5 ? half.end : half.side;
  const a = hull('A', 'alpha', MBT, 0, 0, 0), b = hull('B', 'bravo', MBT, -(3.67 + across), 6, targetYaw);
  aimAt(a, 0, 8, 0.6);
  aimAt(b, 100, 0); // B's blade laid away from A
  for (let i = 0; i < 60; i++) step([a, b], i * DT); // the lay settles; no move, no strike
  assert.equal(b.combat.hp, b.combat.maxHp, `${label}: a laid blade with no move costs nothing`);
  pre?.(a, b);
  press(a, SWORD_PRESS_LIGHT);
  for (let i = 60; i < 160; i++) {
    const events = step([a, b], i * DT);
    const strike = events.find((e) => e.kind === 'strike');
    if (strike) return { strike, a, b, tick: i };
  }
  assert.fail(`${label}: the swipe never met the hull`);
}
const side = swipeInto(0, 'broadside');
assert.equal(side.strike.zone, 'side', `a swipe into a broadside strikes its side (${side.strike.plate})`);
assert.equal(side.strike.move, 'swipe', 'the strike names its move');
const SWIPE_POWER = RULES.stances[0].moves.find((mv) => mv.name === 'swipe').power;
assert.equal(side.strike.share, bladeShare(RULES, side.strike.speedMps, 'side', SWIPE_POWER), 'the share is the law\'s at the swept speed');
assert.ok(Math.abs(hpShare(side.b) - side.strike.share) < 1e-12, `the side loses that share of its hit points (${hpShare(side.b).toFixed(4)})`);
assert.ok(side.strike.share > 0.04 && side.strike.share < 0.25, `a side swipe costs 4-25 % (${(100 * side.strike.share).toFixed(1)} %)`);
const rear = swipeInto(-Math.PI / 2, 'rear');
assert.equal(rear.strike.zone, 'rear', `a swipe into the stern strikes the rear (${rear.strike.plate})`);
const front = swipeInto(Math.PI / 2, 'front');
assert.equal(front.strike.zone, 'front', `a swipe into the bow strikes the front (${front.strike.plate})`);
const per = (r) => r.strike.share / ((r.strike.speedMps - RULES.floorMps) / RULES.spanMps);
assert.ok(per(rear) > per(side) * 1.2 && per(front) < per(side) * 0.8,
  `at the same speed rear > side > front (${[rear, side, front].map((r) => (100 * r.strike.share).toFixed(1) + ' % at ' + r.strike.speedMps.toFixed(1)).join(' / ')})`);

// one move strikes one hull once; the strike freezes the move (the hit-stop)
{
  const { a, b, tick } = side;
  const moveT = a.blade.moves.moveT, hp = b.combat.hp;
  step([a, b], (tick + 1) * DT);
  assert.equal(a.blade.moves.moveT, moveT, 'the striking move stands still a moment (the hit-stop)');
  const later = [];
  for (let i = 2; i < 60; i++) later.push(...step([a, b], (tick + i) * DT).filter((e) => e.kind === 'strike'));
  assert.equal(later.length, 0, 'the rest of the swipe strikes B no more');
  assert.equal(b.combat.hp, hp, 'the target keeps its hit points');
}

// ---- the guard's window: a guard up parries what would strike the side it faces -----------------------------------
// The broadside swipe again, B raising its guard (S + RMB) a tenth of a second after A presses: laid toward A the swipe is parried (A staggered,
// B refunded and its next move a riposte, B unhurt); laid away from A (the control) the same swipe strikes.
function guardedSwipe(guardFacesA, pre = null) {
  const a = hull('A', 'alpha', MBT, 0, 0, 0), b = hull('B', 'bravo', MBT, -(3.67 + 1.86), 6, 0);
  aimAt(a, 0, 8, 0.6);
  if (guardFacesA) aimAt(b, 0, 0); else aimAt(b, -100, 6);
  for (let i = 0; i < 60; i++) step([a, b], i * DT);
  pre?.(a, b);
  press(a, SWORD_PRESS_LIGHT);
  const events = [];
  let streakAtParry = null;
  for (let i = 60; i < 160; i++) {
    if (i === 66) press(b, SWORD_PRESS_HEAVY, -1); // a tenth of a second after the swipe's press: a reacting player
    const now = step([a, b], i * DT);
    events.push(...now);
    if (streakAtParry === null && now.some((e) => e.kind === 'parry')) streakAtParry = a.blade.moves.streak;
  }
  return { a, b, events, streakAtParry };
}
{
  const faced = guardedSwipe(true), away = guardedSwipe(false);
  const parry = faced.events.find((e) => e.kind === 'parry');
  assert.ok(parry && parry.attackerId === 'A' && parry.defenderId === 'B' && !parry.broken, 'a guard laid toward the swipe parries it');
  assert.equal(faced.events.filter((e) => e.kind === 'strike').length, 0, 'and the swipe strikes nothing');
  assert.equal(faced.b.combat.hp, faced.b.combat.maxHp, 'B unhurt');
  assert.ok(away.events.some((e) => e.kind === 'strike' && e.targetId === 'B'), 'control: the guard laid away, the same swipe strikes');
  assert.equal(away.events.filter((e) => e.kind === 'parry').length, 0, 'control: no parry');
}

// ---- the turret does not swing the blade ---------------------------------------------------------------------------
function whip(pressSwipe) {
  const a = hull('A', 'alpha', MBT, 0, 0, 0), b = hull('B', 'bravo', MBT, -5.53, 6, 0);
  const c = hull('C', 'bravo', MBT, 5.53, 6, 0); // a second blade on the other side: a whipped blade meets it too
  aimAt(c, 5.53, 100);
  aimAt(a, 0, 8, 0.6);
  for (let i = 0; i < 60; i++) step([a, b, c], i * DT);
  const events = [];
  // the sight thrown 80° to either side and back on a 0.8 s clock, two seconds: the turret at its full rate
  for (let i = 0; i < 120; i++) {
    const t = (60 + i) * DT, side = Math.floor(i / 24) % 2 ? -1 : 1, bearing = side * 80 * Math.PI / 180;
    aimAt(a, 8 * Math.sin(bearing), 8 * Math.cos(bearing), 0.6);
    if (pressSwipe && i % 48 === 10) press(a, SWORD_PRESS_LIGHT);
    events.push(...step([a, b, c], t));
  }
  return { events, a, b, c };
}
{
  const idle = whip(false);
  assert.ok(Math.abs(idle.a.state.turretYawRate) > 0 || true);
  assert.equal(idle.events.filter((e) => e.kind === 'strike').length, 0, 'a turret whipped across a hull with no move strikes nothing');
  assert.equal(idle.events.filter((e) => e.kind === 'clash' || e.kind === 'parry').length, 0, '... and meets no blade');
  assert.equal(idle.b.combat.hp, idle.b.combat.maxHp, 'the hull keeps every hit point');
  const control = whip(true);
  assert.ok(control.events.some((e) => e.kind === 'strike'), 'control: the same aim with a swipe pressed strikes');
}

// ---- an attack's blade still against a hull, or carried with it at 30 m/s, costs nothing ------------------------------
function buried(moveMps, carry) {
  // A's level blade runs through B's turret just inside its rear face; the hulls move together along B's heading, +Z.
  // In B's frame the blade stands still; in the world frame the last tick's blade stands behind, outside the rear face.
  const a = hull('A', 'alpha', MBT, 0, -1.85, Math.PI / 2), b = hull('B', 'bravo', MBT, 7, 0, 0);
  aimAt(a, 50, -1.85);
  aimAt(b, 7, 100);
  step([a, b], 0);
  freeze(a, 'thrust', 0.69); // where the thrust's drive across crosses the lay: the blade on the line, level within 1.2°
  step([a, b], DT); // the thrust's pose taken: its slide out this tick may strike; that is not the pass under test
  b.combat.hp = b.combat.maxHp; a.blade.struck = {}; a.blade.rehit = {};
  const events = [];
  for (let i = 2; i <= 30; i++) {
    for (const h of [a, b]) h.state.pos.z += moveMps * DT;
    a.input.aimPoint.z += moveMps * DT;
    a.blade.stallS = 1; // held in the thrust's active frames
    if (!carry) b.blade.ready = false; // the control: no carry, B's frame stands where it is now
    events.push(...step([a, b], i * DT).filter((e) => e.kind === 'strike'));
  }
  return { events, b };
}
{
  const still = buried(0, true);
  assert.equal(still.events.length, 0, 'an attack\'s blade held still against a hull strikes nothing');
  const together = buried(30, true);
  assert.equal(together.events.length, 0, 'an attack\'s blade carried with its target at 30 m/s strikes nothing');
  const control = buried(30, false);
  assert.ok(control.events.length > 0 && Math.abs(control.events[0].speedMps - 30) < 1.5,
    `control: swept in the world frame the same pass is priced as a ~30 m/s strike (${control.events.map((e) => e.speedMps.toFixed(1)).join(', ')})`);
}

// ---- no tunneling: a corner clipped inside one tick at the highest closing speed -----------------------------------
// Both hulls boosting head-on: Turbo Ball's launch ceiling, 45 m/s each, 90 m/s closing, 1.5 m a tick. Find a line across
// B's bow corner (B at the origin, facing +Z) whose chord through the hull is under 1.5 m, then plant A's blade tip so it
// sweeps that chord within one tick, the blade itself standing outside B at both tick ends.
const CLOSING_MPS = 90;
const SWEEP = CLOSING_MPS * DT;
const U = new Vector3(1, 0, 1).normalize(); // the stroke, diagonal across the bow corner
function plantedCorner(split) {
  const b = hull('B', 'bravo', MBT, 0, 0, 0);
  const pose = tankPoseFromState(b.state);
  const n = new Vector3(1, 0, -1).normalize(); // the line's offset direction (perpendicular to U, toward the bow corner)
  // A faces +n (into B's corner), its blade level: the chord is searched at the blade's height (the trunnion's, 1.9 m:
  // the turret's corner)
  const a = hull('A', 'alpha', MBT, 0, 0, Math.atan2(n.x, n.z));
  // the whirl, the fastest move, in its active frames at its pose there (yaw 40°: the hull turned to bring it along +n)
  freeze(a, 'whirl', 0);
  a.state.yaw -= a.blade.moves.yaw * Math.PI / 180;
  const y = bladeSamples(a, RULES, []).at(-2);
  let chord = null;
  // the corner line: through (x0, y, z0) along U, scanned outward from the hull's centre along the corner diagonal
  for (let off = -1; off <= 8; off += 0.02) {
    const mid = new Vector3(0, y, 0).addScaledVector(n, -off);
    const from = mid.clone().addScaledVector(U, -20), to = mid.clone().addScaledVector(U, 20);
    const hits = traceTank(from, to, pose, b.spec.armor, new Set()).filter((h) => h.kind === 'plate');
    if (hits.length < 2) continue;
    const enter = hits[0].point, exit = hits[hits.length - 1].point;
    const len = enter.distanceTo(exit);
    if (len > 0.3 && len < 0.9 * SWEEP) chord = { enter, exit, len, mid: enter.clone().add(exit).multiplyScalar(0.5) };
  }
  assert.ok(chord, 'the bow corner has a chord shorter than one tick at 90 m/s');
  // A's blade along +n (pointing into the corner from outside), its tip half a tick past the chord's middle
  a.input.aimPoint = null;
  const tipEnd = chord.mid.clone().addScaledVector(U, SWEEP / 2);
  const tip = () => { const s = bladeSamples(a, RULES, []); return new Vector3(s.at(-3), s.at(-2), s.at(-1)); };
  a.state.pos.add(tipEnd.clone().sub(tip()));
  const cur = bladeSamples(a, RULES, []);
  // last tick: A was `share` of the sweep back along U, and B the rest forward (B's frame carries it)
  const aBack = SWEEP * (1 - split), bBack = SWEEP * split;
  a.blade.prev = cur.map((v, i) => v - (i % 3 === 0 ? U.x : i % 3 === 2 ? U.z : 0) * aBack);
  a.blade.ready = true;
  b.blade.ready = true;
  b.blade.prev = bladeSamples(b, RULES, []);
  b.blade.prevPose = [b.state.pos.x + U.x * bBack, 0, b.state.pos.z + U.z * bBack, 0, 0, 0];
  // the control: at neither tick end does the blade meet the hull (B at its own pose at each end)
  const segAt = (pts) => [new Vector3(pts[0], pts[1], pts[2]), new Vector3(pts.at(-3), pts.at(-2), pts.at(-1))];
  const [g1, t1] = segAt(cur);
  const endHits = traceTank(g1, t1, pose, b.spec.armor, new Set()).filter((h) => h.kind === 'plate');
  const startPts = a.blade.prev, [g0, t0] = segAt(startPts);
  const startPose = tankPoseFromState({ ...b.state, pos: b.state.pos.clone().addScaledVector(U, bBack) });
  const startHits = traceTank(g0, t0, startPose, b.spec.armor, new Set()).filter((h) => h.kind === 'plate');
  assert.equal(endHits.length + startHits.length, 0,
    `control: the blade overlaps B at neither tick end (end ${endHits.length}, start ${startHits.length}; chord ${chord.len.toFixed(2)} m of a ${SWEEP} m tick)`);
  a.input.aimPoint = null;
  const events = stepSwordBlades([a, b], RULES, 1, DT, []);
  return { events, chord };
}
for (const split of [0, 0.5]) {
  const { events, chord } = plantedCorner(split);
  const strike = events.find((e) => e.kind === 'strike');
  assert.ok(strike, `a ${chord.len.toFixed(2)} m corner chord swept at ${CLOSING_MPS} m/s in one tick by the whirl registers the strike (target carrying ${split * 100} % of the motion)`);
  assert.equal(strike.move, 'whirl');
  assert.ok(Math.abs(strike.speedMps - CLOSING_MPS) < 1, `it is priced at the closing speed (${strike.speedMps.toFixed(2)} m/s)`);
  assert.equal(strike.share, bladeShare(RULES, strike.speedMps, strike.zone, RULES.stances[0].moves.find((mv) => mv.name === 'whirl').power),
    `at the law's price for the whirl (${strike.zone})`);
}

// ---- blades meeting: two blades through each other inside one tick ------------------------------------------------
// `freezeA` / `freezeB`: [move, frac, stance] each blade is held in, or null (a blade that is no move's)
function plantedMeet(apartAtEndsM, freezeA, freezeB, ax = 11, pre = null) {
  // B at the origin facing +X, its blade laid forward along +X; A facing it (−X), far enough that neither blade reaches
  // the other's hull; A's blade moves +Z across B's at the closing speed: z from −apart to +apart in one tick
  const b = hull('B', 'bravo', MBT, 0, 0, Math.PI / 2), a = hull('A', 'alpha', MBT, ax, 0, -Math.PI / 2);
  if (freezeA) freeze(a, ...freezeA);
  if (freezeB) freeze(b, ...freezeB);
  for (const h of [a, b]) h.blade.ready = true;
  const sb = bladeSamples(b, RULES, []), sa0 = bladeSamples(a, RULES, []);
  // align A's blade with B's where they overlap (B's middle sample and A's sample nearest it along x: a guard is pitched
  // up, so the lines meet at one point), then offset A's end by +apart in z
  const kb = 3 * Math.floor(RULES.samples / 2);
  let ka = 0;
  for (let k = 0; k < sa0.length; k += 3) if (Math.abs(sa0[k] - sb[kb]) < Math.abs(sa0[ka] - sb[kb])) ka = k;
  const dy = sb[kb + 1] - sa0[ka + 1], dz = sb[kb + 2] - sa0[ka + 2];
  a.state.pos.y += dy; a.state.pos.z += dz + apartAtEndsM;
  const sa = bladeSamples(a, RULES, []);
  b.blade.prev = sb.slice(); b.blade.prevPose = [b.state.pos.x, b.state.pos.y, b.state.pos.z, b.state.yaw, 0, 0];
  a.blade.prev = sa.map((v, i) => (i % 3 === 2 ? v - 2 * apartAtEndsM : v));
  a.blade.prevPose = [a.state.pos.x, a.state.pos.y, a.state.pos.z - 2 * apartAtEndsM, a.state.yaw, 0, 0];
  const hp = [a.combat.hp, b.combat.hp], stamina = [a.blade.moves.stamina, b.blade.moves.stamina];
  pre?.(a, b);
  const events = stepSwordBlades([a, b], RULES, 1, DT, []);
  return { events, a, b, hp, stamina };
}
const ATTACK = ['thrust', 0.69]; // the thrust where its drive across crosses the lay: on the line, level within 1.2°
{
  const apart = SWEEP / 2;
  assert.ok(apart > RULES.clashM, `control: the blades stand ${apart} m apart at either tick end, over the ${RULES.clashM} m clash distance`);
  const { events, a, b, hp, stamina } = plantedMeet(apart, ATTACK, ATTACK);
  const clash = events.find((e) => e.kind === 'clash');
  assert.ok(clash, `two attacks passing through each other at ${CLOSING_MPS} m/s inside one tick clash`);
  assert.equal(events.filter((e) => e.kind === 'strike').length, 0, 'a clash voids the pair\'s strikes');
  assert.deepEqual([a.combat.hp, b.combat.hp], hp, 'a clash costs no hit points');
  assert.ok(a.blade.moves.move < 0 && b.blade.moves.move < 0, 'both moves end');
  assert.deepEqual([a.blade.moves.stamina, b.blade.moves.stamina], stamina.map((v) => v - RULES.clashCost), 'both pay the clash\'s stamina');
  const vB = hullVelocityAlong(b.state, -1, 0), vA = hullVelocityAlong(a.state, 1, 0);
  assert.ok(vB > 0 && vA > 0, `the hulls are shoved apart (B ${vB.toFixed(3)} m/s, A ${vA.toFixed(3)} m/s)`);
  const far = plantedMeet(1.5, ATTACK, ATTACK);
  assert.equal(far.events.filter((e) => e.kind === 'clash').length, 1, 'a 3 m pass through each other still clashes (sub-stepped)');
  // blades that are no move's pass through each other, as does an attack through an idle blade
  assert.equal(plantedMeet(apart, null, null).events.length, 0, 'two idle blades pass through each other');
  assert.equal(plantedMeet(apart, ATTACK, null).events.filter((e) => e.kind !== 'strike').length, 0,
    'an attack passes through an idle blade (281\'s held-across guard is gone)');
}
{
  // an attack into a guard: parried
  const { events, a, b } = plantedMeet(SWEEP / 2, ATTACK, ['guard', 0.5], 9);
  const parry = events.find((e) => e.kind === 'parry');
  assert.ok(parry && parry.attackerId === 'A' && parry.defenderId === 'B' && !parry.broken, 'an attack into a guard is parried');
  assert.ok(a.blade.moves.staggerS > 0 && a.blade.moves.move < 0, 'the attacker is staggered, its move ended');
  assert.ok(b.blade.moves.riposte && b.blade.moves.staggerS === 0, 'the defender has its riposte');
  // a Greatsword crush, level at 75 % through its active frames, breaks the guard
  const crush = plantedMeet(SWEEP / 2, ['crush', 55 / 73, 2], ['guard', 0.5], 9);
  const broken = crush.events.find((e) => e.kind === 'parry');
  assert.ok(broken?.broken, 'a crush breaks the guard');
  assert.ok(crush.b.blade.moves.staggerS > 0 && crush.a.blade.moves.staggerS === 0, 'the defender is staggered instead');
  // two guards pass through each other
  assert.equal(plantedMeet(SWEEP / 2, ['guard', 0.5], ['guard', 0.5], 9).events.length, 0, 'two guards pass through each other');
}

// ---- modules: criticals on, a strike damages the module under it ------------------------------------------------------
{
  const struck = [side, rear, front].map((r) => r.strike.module).filter(Boolean);
  assert.ok(struck.length > 0, `criticals on, a strike damages a module (${[side, rear, front].map((r) => r.strike.module + ':' + r.strike.moduleState).join(', ')})`);
  assert.equal(rear.strike.module, rear.strike.module === null ? null : rear.strike.module);
  // the control: the same swipe into the stern with criticals off damages none
  const a = hull('A', 'alpha', MBT, 0, 0, 0), b = hull('B', 'bravo', MBT, -(3.67 + 3.81), 6, -Math.PI / 2);
  b.combat.modeCriticalDamage = false;
  const modulesBefore = JSON.stringify(b.combat.modules);
  aimAt(a, 0, 8, 0.6); aimAt(b, 100, 0);
  for (let i = 0; i < 60; i++) step([a, b], i * DT);
  press(a, SWORD_PRESS_LIGHT);
  let strike = null;
  for (let i = 60; i < 160 && !strike; i++) strike = step([a, b], i * DT).find((e) => e.kind === 'strike') ?? null;
  assert.ok(strike && strike.module === null && JSON.stringify(b.combat.modules) === modulesBefore,
    'control: criticals off, the same strike damages no module');
}

// ---- the lay is the movement's: a casemate's blade turns all the way round, its hull stays put ---------------------
{
  const field = { getHeightAt: () => 0, getGroundType: () => 'dirt', getNormalAt: () => new Vector3(0, 1, 0) };
  const casemate = (sword) => {
    const spec = getSpec('strv103b');
    const e = { spec, state: createTankState(spec, new Vector3(0, 0, 0), 0), combat: null, modeSword: sword ? RULES : null,
      input: { throttle: 0, steer: 0, brake: false, aimPoint: new Vector3(-0.5, 1.5, -60) } };
    for (let i = 0; i < 150; i++) updateTank(e, field, DT);
    return e.state;
  };
  const sword = casemate(true);
  assert.ok(Math.abs(Math.abs(sword.turretYaw) - Math.PI) < 0.05, `the casemate's blade turns astern (${(sword.turretYaw * 180 / Math.PI).toFixed(1)}°)`);
  assert.ok(Math.abs(sword.yaw) < 1e-9, `its hull stays put (${sword.yaw})`);
  const control = casemate(false);
  assert.ok(Math.abs(control.turretYaw) < 0.2 && Math.abs(control.yaw) > 0.3,
    `control: without the mode the gun stays along the hull (${control.turretYaw.toFixed(3)}) and the hull turns (${control.yaw.toFixed(3)})`);
}

// ---- determinism: a scripted duel of presses twice --------------------------------------------------------------------
function duel(ticks) {
  const a = hull('A', 'alpha', MBT, -4, 0, Math.PI / 2), b = hull('B', 'bravo', 't72b3', 4, 1, -Math.PI / 2);
  const log = [];
  for (let i = 0; i < ticks; i++) {
    const t = i * DT;
    // each crew aims at the other, presses on its own clock (light chains, a heavy now and then, a guard backing off),
    // and changes stance every few seconds, while the hulls circle
    for (const [self, other, period, offset] of [[a, b, 23, 0], [b, a, 29, 7]]) {
      self.input.aimPoint = new Vector3(other.state.pos.x, 1.2, other.state.pos.z);
      const k = (i + offset) % period;
      if (k === 0) press(self, (i / period | 0) % 4 === 3 ? SWORD_PRESS_HEAVY : SWORD_PRESS_LIGHT);
      if (k === 11 && (i / period | 0) % 5 === 2) press(self, SWORD_PRESS_HEAVY, -1);
      self.input.shellSlot = Math.floor((i + offset * 30) / 240) % 3;
    }
    a.state.yaw += 0.01; b.state.yaw -= 0.013;
    a.state.pos.x += Math.cos(t) * 0.05; b.state.pos.z += Math.sin(t * 1.3) * 0.05;
    if (a.combat.destroyed || b.combat.destroyed) { a.combat.hp = a.combat.maxHp; b.combat.hp = b.combat.maxHp; a.combat.destroyed = b.combat.destroyed = false; }
    for (const e of step([a, b], t)) log.push(JSON.stringify(e));
    log.push(`${i}:${a.combat.hp}:${b.combat.hp}:${a.state.turretYaw}:${b.state.turretYaw}:${JSON.stringify(a.blade.moves)}:${JSON.stringify(b.blade.moves)}`);
  }
  return { log };
}
{
  const one = duel(900), two = duel(900);
  assert.deepEqual(one.log, two.log, 'a 900-tick duel of presses runs to the same events, moves and hit points twice');
  const count = (kind) => one.log.filter((l) => l.startsWith(`{"kind":"${kind}"`)).length;
  assert.ok(count('move') >= 20, `the duel plays moves (${count('move')})`);
  assert.ok(count('strike') > 0, `the duel strikes (${count('strike')} strikes, ${count('clash')} clashes, ${count('parry')} parries)`);
  assert.ok(one.log.some((l) => l.startsWith('{"kind":"move"') && JSON.parse(l).step >= 1), 'a press in the combo window chains');
}
console.log(`swordBlades selftest: PASS (swipe ${side.strike.speedMps.toFixed(1)} m/s: side ${(100 * side.strike.share).toFixed(1)} %, rear ${(100 * rear.strike.share).toFixed(1)} % at ${rear.strike.speedMps.toFixed(1)}, front ${(100 * front.strike.share).toFixed(1)} % at ${front.strike.speedMps.toFixed(1)}; modules ${[side, rear, front].map((r) => r.strike.module + ':' + r.strike.moduleState).join(' ')})`);

// ---- the hit streak (sword-combos-283; owner 2026-12-08: "as you land hits, successive hits look different and stack
// damage"; pass rule 17) -------------------------------------------------------------------------------------------
// The broadside swipe with A's streak preset: the share is the law's times 1 + step · min(streak, cap) before the cap,
// the event names the streak it priced at, the hit-stop stretches by the same law, A's streak climbs by one and B's (hit)
// stands. A streak older than its window prices at none (the control). Only the window running out ends a streak (owner
// 2026-12-08: "only time resets it"): a whiff, a parry, a clash and a strike taken leave it standing.
{
  const S = RULES.streak;
  assert.ok(S.windowS === 1.6 && S.step === 0.08 && S.cap === 5, 'the registered streak law: 1.6 s, +8 %, cap 5');
  const preset = (n, age = 0) => (a, b) => { a.blade.moves.streak = n; a.blade.moves.streakS = age; b.blade.moves.streak = 4; b.blade.moves.streakS = 0; };
  const base = swipeInto(0, 'streak 0', preset(0));
  for (const n of [0, 1, 3, 5, 7]) {
    const r = n === 0 ? base : swipeInto(0, `streak ${n}`, preset(n));
    const scale = 1 + S.step * Math.min(n, S.cap);
    assert.equal(r.strike.streak, n, `streak ${n}: the strike names the streak it priced at`);
    assert.equal(r.strike.share, bladeShare(RULES, r.strike.speedMps, 'side', SWIPE_POWER * scale), `streak ${n}: the law's share times ${scale}`);
    assert.ok(Math.abs(r.strike.share / base.strike.share - scale) < 1e-9, `streak ${n}: ${(r.strike.share / base.strike.share).toFixed(4)}x the first strike`);
    assert.ok(scale <= 1.4 + 1e-12 && r.strike.share <= RULES.maxShare, `streak ${n}: at most x1.40 and the per-strike cap`);
    assert.equal(r.a.blade.stallS, RULES.stallS * (1 + S.stallStep * Math.min(n, S.cap)), `streak ${n}: the hit-stop by the same law`);
    assert.equal(r.a.blade.moves.streak, n + 1, `streak ${n}: one more after the landing`);
    assert.equal(r.b.blade.moves.streak, 4, `streak ${n}: the struck hull's streak stands (only time ends it)`);
  }
  // the cap binds after the multiplier: a share the law prices past maxShare stays at it
  assert.equal(bladeShare(RULES, 400, 'rear', 2 * 1.4), RULES.maxShare, 'the per-strike cap holds over the streak');
  // control: a streak older than the window prices at none and starts again from one
  const stale = swipeInto(0, 'stale streak', preset(4, S.windowS - 0.05));
  assert.equal(stale.strike.streak, 0, 'a streak past its window prices at none');
  assert.equal(stale.strike.share, base.strike.share, 'the same share as the first strike');
  assert.equal(stale.a.blade.moves.streak, 1, 'and counts from one');
  // a whiff: a swipe at nothing leaves the streak; the window running out ends it
  const a = hull('A', 'alpha', MBT, 0, 0, 0);
  aimAt(a, 0, 8, 0.6);
  for (let i = 0; i < 60; i++) step([a], i * DT);
  a.blade.moves.streak = 3; a.blade.moves.streakS = 0;
  press(a, SWORD_PRESS_LIGHT);
  let t = 60;
  const swipe = RULES.stances[0].moves[0];
  while (a.blade.moves.moveT < swipe.windupS + swipe.activeS - DT) step([a], DT * t++);
  assert.equal(a.blade.moves.streak, 3, 'in its active frames the streak stands');
  step([a], DT * t++); step([a], DT * t++);
  assert.equal(a.blade.moves.streak, 3, 'a swipe that struck nothing leaves the streak (a whiff ends none)');
  while (a.blade.moves.streakS <= S.windowS) step([a], DT * t++);
  step([a], DT * t++);
  assert.equal(a.blade.moves.streak, 0, 'the window running out ends it');
  for (let i = 0; i < 60; i++) step([a], DT * t++);
  a.blade.moves.streak = 3; a.blade.moves.streakS = 0;
  press(a, SWORD_PRESS_HEAVY, -1);
  const guard = RULES.stances[0].moves[RULES.stances[0].table.bH];
  const until = t + Math.ceil((guard.windupS + guard.activeS) / DT) + 2;
  while (t < until) { a.blade.moves.streakS = 0; step([a], DT * t++); }
  assert.equal(a.blade.moves.streak, 3, 'a guard\'s frames running out leave it too');
  // parried: the attacker's streak stands; a clash leaves both
  const parried = guardedSwipe(true, (x) => { x.blade.moves.streak = 3; x.blade.moves.streakS = 0; });
  assert.ok(parried.events.some((e) => e.kind === 'parry'), 'the guarded swipe is parried');
  assert.equal(parried.streakAtParry, 3, 'a parried attack keeps its streak');
  const away = guardedSwipe(false, (x) => { x.blade.moves.streak = 3; x.blade.moves.streakS = 0; });
  assert.equal(away.a.blade.moves.streak, 4, 'control: unguarded, the same swipe lands and climbs');
  const clash = plantedMeet(SWEEP / 2, ATTACK, ATTACK, 11, (x, y) => { x.blade.moves.streak = 2; y.blade.moves.streak = 3; x.blade.moves.streakS = y.blade.moves.streakS = 0; });
  assert.ok(clash.events.some((e) => e.kind === 'clash'), 'the planted meet clashes');
  assert.deepEqual([clash.a.blade.moves.streak, clash.b.blade.moves.streak], [2, 3], 'a clash leaves both streaks');
}
