// swordBlades.selftest.mjs — Sword Tanks' blade law (sword-tanks-281; owner 2026-12-02: "make a game mode thats like the
// tanks have swords and fight like dynamic sword tanks"; the design approved as written). Copyright (c) 2026 Kevin B. Liu.
//
// Pins, on sim/swordBlades.ts stepSwordBlades with real fleet armour:
//   - the price: a full-rate swing into a broadside costs bladeShare's side share, the rear and roof more, the glacis less;
//     a blade held still against a hull, or carried with it at 30 m/s, costs nothing (the carry control: swept in the
//     world frame instead of the target's, the same pass is priced as a 30 m/s strike);
//   - one stroke strikes once: the next tick is cooling, the striking blade stalls;
//   - no tunneling: a planted pass at the highest closing speed (both hulls boosting, 1.5 m a tick) that clips a hull's
//     corner registers the strike, though neither tick end overlaps the hull (the control: a blade traced at either end
//     alone meets no plate); with the target's own half of the motion carried, the same;
//   - the clash: two blades passing through each other in one tick at that speed clash (no damage, both stall, the hulls
//     shoved apart, the pair's strikes void), though the blades are 0.75 m apart at either end (the control);
//   - the lay is the movement's: through updateTank a casemate (the Strv 103B, a hydraulic fixed gun) turns its blade all
//     the way round to a sight astern at the mode's rate while its hull stays put (the control: without the mode the
//     gun stays laid along the hull and the hull itself turns toward the sight);
//   - determinism: a scripted 600-tick duel run twice gives the same events and hit points to the bit (the checkpoint
//     resume is windowReplay's, src/mp/host/windowReplay.selftest.mjs).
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

const DT = SIM_DT;
const MBT = 'm1a1_abrams_hc';

function hull(id, team, specId, x, z, yaw) {
  const spec = getSpec(specId);
  assert.ok(spec?.armor, `${specId} has an armour model`);
  const state = createTankState(spec, new Vector3(x, 0, z), yaw);
  return { id, team, spec, state, combat: createCombatState(spec), input: { aimPoint: null }, blade: null };
}
const aimAt = (h, x, z, y = 1.5) => { h.input.aimPoint = new Vector3(x, y, z); };
// one tick as the drivers run it: the movement lays each turret (the blade's lay), then the blades
const lay = (hulls) => { for (const h of hulls) updateSwordLay(h, RULES, DT); };
const step = (hulls, t) => { lay(hulls); return stepSwordBlades(hulls, RULES, t, DT, []); };
const hpShare = (h) => 1 - h.combat.hp / h.combat.maxHp;

// ---- the price ---------------------------------------------------------------------------------------------------
// A at the origin facing +Z, its blade laid forward and pitched down to hull height; B ahead and to the right, the face under test turned to A. A aims
// right: the blade swings clockwise at the full rate and its tip meets B's near face (x = 3.67) about 6 m ahead, moving
// into it. A sweeping blade first meets a box at a corner and enters through the face its motion runs into, so the
// target stands where the stroke runs into the face named.
function swingInto(targetYaw, label) {
  const half = { side: 1.86, end: 3.81 }; // the M1A1 HC's half width and half hull length at 1 m (traced)
  const across = Math.abs(Math.sin(targetYaw)) > 0.5 ? half.end : half.side;
  const a = hull('A', 'alpha', MBT, 0, 0, 0), b = hull('B', 'bravo', MBT, 3.67 + across, 6, targetYaw);
  aimAt(a, 0, 50);
  aimAt(b, 100, 0); // B's blade laid away from A: nothing parries
  step([a, b], 0); // lay the blade forward and remember the sweep
  // aimed low and near: the blade pitches down so its outer half sweeps at hull height (the trunnion stands at 1.9 m,
  // over an MBT's deck: a level blade meets only turrets)
  aimAt(a, 8, 0, 0.6);
  for (let i = 1; i < 60; i++) {
    const events = step([a, b], i * DT);
    const strike = events.find((e) => e.kind === 'strike');
    if (strike) return { strike, a, b, tick: i };
  }
  assert.fail(`${label}: the swing never met the hull`);
}
const side = swingInto(0, 'broadside');
assert.equal(side.strike.zone, 'side', `a swing into a broadside strikes its side (${side.strike.plate})`);
assert.ok(side.strike.speedMps > 12 && side.strike.speedMps < 25, `a full-rate swing meets the side at 12-25 m/s (${side.strike.speedMps.toFixed(2)})`);
assert.equal(side.strike.share, bladeShare(RULES, side.strike.speedMps, 'side'), 'the share is the law\'s at the swept speed');
assert.ok(Math.abs(hpShare(side.b) - side.strike.share) < 1e-12, `the side loses that share of its hit points (${hpShare(side.b).toFixed(4)})`);
assert.ok(side.strike.share > 0.05 && side.strike.share < 0.35, `a side swing costs 5-35 % (${(100 * side.strike.share).toFixed(1)} %)`);
const rear = swingInto(Math.PI / 2, 'rear');
assert.equal(rear.strike.zone, 'rear', `a swing into the stern strikes the rear (${rear.strike.plate})`);
const front = swingInto(-Math.PI / 2, 'front');
assert.equal(front.strike.zone, 'front', `a swing into the bow strikes the front (${front.strike.plate})`);
assert.ok(rear.strike.share > side.strike.share * 1.2 && front.strike.share < side.strike.share * 0.8,
  `rear > side > front at the same stroke (${[rear, side, front].map((r) => (100 * r.strike.share).toFixed(1)).join(' / ')} %)`);

// one stroke strikes once: the striking blade stalls and the pair cools
{
  const { a, b, tick } = side;
  const yaw = a.state.turretYaw, hp = b.combat.hp;
  const next = step([a, b], (tick + 1) * DT);
  assert.equal(next.filter((e) => e.kind === 'strike').length, 0, 'the next tick strikes nothing (rehit cooling)');
  assert.equal(a.state.turretYaw, yaw, 'the striking blade stands still (stall: the movement holds the turret)');
  assert.equal(b.combat.hp, hp, 'the target keeps its hit points');
}

// ---- a still blade costs nothing; carried with the target at 30 m/s it costs nothing ------------------------------
function buried(moveMps, carry) {
  // A's level blade (1.9 m up) runs through B's turret 0.18 m inside its rear face (traced at -2.03 m); the hulls move
  // together along B's heading, +Z. In B's frame the blade stands still; in the world frame the last tick's blade stands
  // 0.5 m behind, outside the rear face, so a world-frame sweep crosses it.
  const a = hull('A', 'alpha', MBT, 0, -1.85, Math.PI / 2), b = hull('B', 'bravo', MBT, 7, 0, 0);
  aimAt(a, 50, -1.85);
  aimAt(b, 7, 100);
  step([a, b], 0);
  const events = [];
  for (let i = 1; i <= 30; i++) {
    for (const h of [a, b]) h.state.pos.z += moveMps * DT;
    a.input.aimPoint.z += moveMps * DT;
    if (!carry) b.blade.ready = false; // the control: no carry, B's frame stands where it is now
    events.push(...step([a, b], i * DT).filter((e) => e.kind === 'strike'));
  }
  return { events, b };
}
{
  const still = buried(0, true);
  assert.equal(still.events.length, 0, 'a blade held still against a hull strikes nothing');
  const together = buried(30, true);
  assert.equal(together.events.length, 0, 'a blade carried with its target at 30 m/s strikes nothing');
  assert.equal(together.b.combat.hp, together.b.combat.maxHp, 'the target keeps every hit point');
  const control = buried(30, false);
  assert.ok(control.events.length > 0 && Math.abs(control.events[0].speedMps - 30) < 1,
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
  a.blade = createBladeState(RULES);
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
  b.blade = createBladeState(RULES);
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
  assert.ok(strike, `a ${chord.len.toFixed(2)} m corner chord swept at ${CLOSING_MPS} m/s in one tick registers the strike (target carrying ${split * 100} % of the motion)`);
  assert.ok(Math.abs(strike.speedMps - CLOSING_MPS) < 1, `it is priced at the closing speed (${strike.speedMps.toFixed(2)} m/s)`);
  assert.equal(strike.share, RULES.maxShare, `at the law's cap (${strike.zone})`);
}

// ---- the clash: two blades through each other inside one tick ------------------------------------------------------
function plantedClash(apartAtEndsM) {
  // B at the origin facing +X, its blade laid forward along +X; A facing it (−X), far enough that neither blade reaches
  // the other's hull; A's blade moves +Z across B's at the closing speed: z from −apart to +apart in one tick
  const b = hull('B', 'bravo', MBT, 0, 0, Math.PI / 2), a = hull('A', 'alpha', MBT, 11, 0, -Math.PI / 2);
  for (const h of [a, b]) { h.blade = createBladeState(RULES); h.blade.ready = true; }
  const sb = bladeSamples(b, RULES, []), sa0 = bladeSamples(a, RULES, []);
  // align A's blade line with B's (same height and z), then offset A's end by +apart in z
  const dy = sb[1] - sa0[1], dz = sb[2] - sa0[2];
  a.state.pos.y += dy; a.state.pos.z += dz + apartAtEndsM;
  const sa = bladeSamples(a, RULES, []);
  b.blade.prev = sb.slice(); b.blade.prevPose = [b.state.pos.x, b.state.pos.y, b.state.pos.z, b.state.yaw, 0, 0];
  a.blade.prev = sa.map((v, i) => (i % 3 === 2 ? v - 2 * apartAtEndsM : v));
  a.blade.prevPose = [a.state.pos.x, a.state.pos.y, a.state.pos.z - 2 * apartAtEndsM, a.state.yaw, 0, 0];
  a.state.turretYawRate = 1; b.state.turretYawRate = -1;
  // the control: at either end the blades stand apart by more than the clash distance
  const gap = (p, q) => Math.min(...[0, 3, 6, 9, 12, 15, 18, 21].map((i) => Math.hypot(p[i] - q[i], p[i + 1] - q[i + 1], p[i + 2] - q[i + 2])));
  const hp = [a.combat.hp, b.combat.hp], v0 = [a.state.speed, b.state.speed];
  const events = stepSwordBlades([a, b], RULES, 1, DT, []);
  return { events, a, b, hp, v0, endsApart: [gap(a.blade.prev, b.blade.prev), Math.abs(2 * apartAtEndsM)] };
}
{
  const apart = SWEEP / 2;
  const { events, a, b, hp, endsApart } = plantedClash(apart);
  assert.ok(apart > RULES.clashM, `control: the blades stand ${apart} m apart at either tick end, over the ${RULES.clashM} m clash distance`);
  const clash = events.find((e) => e.kind === 'clash');
  assert.ok(clash, `blades passing through each other at ${CLOSING_MPS} m/s inside one tick clash (${JSON.stringify(endsApart)})`);
  assert.equal(events.filter((e) => e.kind === 'strike').length, 0, 'a clash voids the pair\'s strikes');
  assert.deepEqual([a.combat.hp, b.combat.hp], hp, 'a clash costs no hit points');
  assert.ok(a.blade.stallS > 0 && b.blade.stallS > 0, 'both blades stall');
  // A stands at +X, B at the origin: apart is B toward −X, A toward +X
  const vB = hullVelocityAlong(b.state, -1, 0), vA = hullVelocityAlong(a.state, 1, 0);
  assert.ok(vB > 0 && vA > 0, `the hulls are shoved apart (B ${vB.toFixed(3)} m/s, A ${vA.toFixed(3)} m/s)`);
  const far = plantedClash(1.5);
  assert.equal(far.events.filter((e) => e.kind === 'clash').length, 1, 'a 3 m pass through each other still clashes (sub-stepped)');
}

// ---- the lay is the movement's: a casemate's blade turns all the way round, its hull stays put ---------------------
{
  const field = { getHeightAt: () => 0, getGroundType: () => 'dirt', getNormalAt: () => new Vector3(0, 1, 0) };
  const casemate = (sword) => {
    const spec = getSpec('strv103b');
    const e = { spec, state: createTankState(spec, new Vector3(0, 0, 0), 0), combat: null, modeSword: sword ? RULES : null,
      input: { throttle: 0, steer: 0, brake: false, aimPoint: new Vector3(-0.5, 1.5, -60) } };
    for (let i = 0; i < 90; i++) updateTank(e, field, DT);
    return e.state;
  };
  const sword = casemate(true);
  assert.ok(Math.abs(Math.abs(sword.turretYaw) - Math.PI) < 0.05, `the casemate's blade turns astern (${(sword.turretYaw * 180 / Math.PI).toFixed(1)}°)`);
  assert.ok(Math.abs(sword.yaw) < 1e-9, `its hull stays put (${sword.yaw})`);
  const control = casemate(false);
  assert.ok(Math.abs(control.turretYaw) < 0.2 && Math.abs(control.yaw) > 0.3,
    `control: without the mode the gun stays along the hull (${control.turretYaw.toFixed(3)}) and the hull turns (${control.yaw.toFixed(3)})`);
}

// ---- determinism: a scripted duel twice, and a checkpoint resumed ---------------------------------------------------
function duel(ticks) {
  const a = hull('A', 'alpha', MBT, -4, 0, Math.PI / 2), b = hull('B', 'bravo', 't72b3', 4, 1, -Math.PI / 2);
  const log = [];
  for (let i = 0; i < ticks; i++) {
    const t = i * DT;
    // each crew sweeps its blade across the other, 70° past and back, while the hulls circle
    const phaseA = Math.sin(t * 3.1) * 1.2, phaseB = Math.sin(t * 2.3 + 1) * 1.2;
    a.input.aimPoint = new Vector3(a.state.pos.x + 10 * Math.sin(a.state.yaw + phaseA), 1.5, a.state.pos.z + 10 * Math.cos(a.state.yaw + phaseA));
    b.input.aimPoint = new Vector3(b.state.pos.x + 10 * Math.sin(b.state.yaw + phaseB), 1.5, b.state.pos.z + 10 * Math.cos(b.state.yaw + phaseB));
    a.state.yaw += 0.01; b.state.yaw -= 0.013;
    a.state.pos.x += Math.cos(t) * 0.05; b.state.pos.z += Math.sin(t * 1.3) * 0.05;
    if (a.combat.destroyed || b.combat.destroyed) { a.combat.hp = a.combat.maxHp; b.combat.hp = b.combat.maxHp; a.combat.destroyed = b.combat.destroyed = false; }
    for (const e of step([a, b], t)) log.push(JSON.stringify(e));
    log.push(`${i}:${a.combat.hp}:${b.combat.hp}:${a.state.turretYaw}:${b.state.turretYaw}:${a.state.speed}:${b.state.speed}`);
  }
  return { log };
}
{
  const one = duel(600), two = duel(600);
  assert.deepEqual(one.log, two.log, 'a 600-tick duel runs to the same events and hit points twice');
  const strikes = one.log.filter((l) => l.startsWith('{"kind":"strike"')).length, clashes = one.log.filter((l) => l.startsWith('{"kind":"clash"')).length;
  assert.ok(strikes > 0, `the duel strikes (${strikes} strikes, ${clashes} clashes)`);
}
console.log(`swordBlades selftest: PASS (swing ${side.strike.speedMps.toFixed(1)} m/s: side ${(100 * side.strike.share).toFixed(1)} %, rear ${(100 * rear.strike.share).toFixed(1)} %, front ${(100 * front.strike.share).toFixed(1)} %)`);
