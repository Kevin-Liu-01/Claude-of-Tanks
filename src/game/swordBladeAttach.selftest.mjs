// swordBladeAttach.selftest — Sword Tanks' blade stays on the gun as drawn, and the blade the simulation traces is the one
// drawn (sword-combos-283; owner 2026-12-08: "make sure his sword is attached to the gun instead of floating as you can
// see"). A thrust's reach slid the guard and grip out with the blade, up to 3 m off the mantlet; and the guard sat 1.2 m
// out on every hull (the face estimate counted the barrel's shadow proxy, which runs to the muzzle), up to 0.9 m in front
// of a T-80U's mantlet. On nine hulls (two casemates), through every move of every stance, the turret and gun swung as
// battlePresentationRuntime swungPose draws them:
//   - the grip's back end stays where it sat on the drawn trunnion (the gun's, a casemate's roof post) within 3 cm;
//   - the grip runs back into the drawn mantlet (its back end no further out than the mantlet's far face, met by rays
//     along the bore at the drawn turret and gun, 3 cm), and the guard sits on that face (within 25 cm of it);
//   - drawn steel bridges the guard and the blade wherever the reach puts the blade out (the ram);
//   - the simulation's traced points (swordBlades.ts bladeSamples) lie on the drawn blade within 3 cm.
// Controls: the hilt carried in the slide (the 4e9faea3a0 build), a hilt 10 cm off the bore, and a drawn blade 5 cm off
// the simulation's each fail; so does the old face (1.2 m) on the T-80U.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createTank } from '../vehicles/tankFactory.ts';
import { getSpec } from '../vehicles/specs.ts';
import { createTankState } from '../sim/movement.ts';
import { bladeSamples, createBladeState } from '../sim/swordBlades.ts';
import { movePose } from '../sim/swordMoves.ts';
import { syncSwordBlade, armSwordBlade } from './swordBladeVisual.ts';
import { SWORD_TANKS_SWORD as RULES } from '../sim/matchRuleset.ts';
import { betweenBuilds } from '../../tools/build-loop-yield.mjs';

const HULLS = ['m1a1_abrams_hc', 'm1a2_abrams_sepv3', 't90am', 't72b3', 't80u', 'leo2a6', 'k1a1', 'strv103b', 'jpz_e100'];
const DEG = Math.PI / 180;
const TOL = 0.03;

/** Every move of every stance at `n` points over its whole timeline (windup, active, recovery). */
function moveSet(n = 9) {
  const poses = [];
  RULES.stances.forEach((stance, s) => stance.moves.forEach((move, m) => {
    const total = move.windupS + move.activeS + move.recoveryS;
    for (let i = 0; i <= n; i++) {
      const state = { moveT: (total * i) / n, windupS: move.windupS, fromYaw: 0, fromPitch: 0, fromReach: 0 };
      const out = { yaw: 0, pitch: 0, reach: 0, roll: 0 };
      movePose(move, state, out);
      poses.push({ label: `${stance.name}.${move.name}#${m}@${i}/${n}`, s, ...out });
    }
  }));
  return poses;
}
const POSES = moveSet();
assert(POSES.some((p) => p.reach > 2.5), 'the move set reaches out past 2.5 m (the flèche)');
assert(POSES.some((p) => p.reach < -0.5), 'and draws back into the mantlet (the guards)');

function build(id) {
  const spec = getSpec(id);
  const visual = createTank(id, null, { proceduralOnly: true, geometryReceipt: true, batchStatic: true, battleDetailLod: true });
  const state = createTankState(spec, new THREE.Vector3(3, 0.4, -2), 0.6);
  state.visualPitch = 0.03; state.visualRoll = -0.02;
  const fitted = armSwordBlade(visual.root, spec.armor, RULES);
  assert(fitted, `${id}: the blade fits`);
  return { id, spec, visual, state, fitted, hull: { state, spec, blade: createBladeState(RULES) } };
}

/** Draw a pose as the battle frame does (swungPose: the move's yaw and pitch on the turret and gun; its reach and roll
 *  on the blade) and give the simulation the same. */
function pose(t, p, aimYaw = 0.35, aimPitch = 0.04) {
  const drawnYaw = aimYaw + p.yaw * DEG, drawnPitch = aimPitch + p.pitch * DEG;
  const drawn = Object.create(t.state);
  drawn.turretYaw = drawnYaw; drawn.gunPitch = drawnPitch;
  t.state.turretYaw = aimYaw; t.state.gunPitch = aimPitch;
  t.visual.syncFromState(t.state, 0, 20, drawn);
  syncSwordBlade(t.visual.root, t.spec.armor, RULES, true, drawnYaw, drawnPitch, { reach: p.reach, roll: p.roll }, 0);
  t.visual.root.updateMatrixWorld(true);
  const moves = t.hull.blade.moves;
  moves.yaw = p.yaw; moves.pitch = p.pitch; moves.reach = p.reach; moves.roll = p.roll;
}

/** The mantlet's far face along the bore (gun-frame z): rays out from the trunnion on a ring round the bore, through the
 *  drawn turret and gun (both faces), the furthest surface each meets within 1.6 m; the median. Its own method, not the
 *  fitter's (which casts back from outside). */
function drawnFaceZ(t) {
  const root = t.visual.root, mount = t.fitted.mount;
  const recoil = root.getObjectByName('rig_recoil');
  const turret = root.getObjectByName('rig_turret');
  const list = [];
  turret.traverse((o) => {
    if (!o.isMesh) return;
    for (let a = o; a && a !== turret.parent; a = a.parent) if (!a.visible || a === recoil || a.name.startsWith('sword_')) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    if (mats.every((m) => !m || m.colorWrite === false)) return;
    for (const m of mats) if (m) m.side = THREE.DoubleSide;
    list.push(o);
  });
  const far = [];
  const d = new THREE.Vector3(0, 0, 1).transformDirection(mount.matrixWorld);
  for (const r of [0.18, 0.24]) for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2;
    const from = mount.localToWorld(new THREE.Vector3(Math.cos(a) * r, Math.sin(a) * r, 0));
    const hits = new THREE.Raycaster(from, d, 0, 1.6).intersectObjects(list, false);
    if (hits.length) far.push(hits[hits.length - 1].distance);
  }
  far.sort((x, y) => x - y);
  return far.length ? far[far.length >> 1] : null;
}

/** What a pose breaks: the grip off where it sat on the trunnion, no steel between guard and blade, the simulation's
 *  points off the drawn blade. */
function poseErrors(t, gripRest) {
  const errors = [];
  const { mount, hilt, blade } = t.fitted;
  const grip = hilt.getObjectByName('sword_hilt_grip');
  const back = grip.localToWorld(new THREE.Vector3(0, -grip.geometry.parameters.height / 2, 0));
  const gripLocal = mount.worldToLocal(back.clone());
  if (gripLocal.distanceTo(gripRest) > TOL) errors.push(`grip ${gripLocal.distanceTo(gripRest).toFixed(3)} m off the trunnion's seat`);
  const ram = mount.getObjectByName('sword_ram');
  const baseZ = mount.worldToLocal(blade.localToWorld(new THREE.Vector3(0, 0, blade.userData.swordBaseZ))).z;
  const guardFront = hilt.userData.guardFrontZ;
  if (baseZ > guardFront + 0.01) {
    const ramFrom = ram.position.z, ramTo = ram.position.z + ram.scale.z;
    if (!ram.visible || ramFrom > guardFront + 0.001 || ramTo < baseZ - TOL)
      errors.push(`no steel from the guard (${guardFront.toFixed(2)}) to the blade (${baseZ.toFixed(2)})`);
  }
  const s = bladeSamples(t.hull, RULES, []);
  const n = RULES.samples;
  for (let i = 0; i < n; i++) {
    const along = RULES.guardM + (RULES.lengthM - RULES.guardM) * (n > 1 ? i / (n - 1) : 1);
    const drawn = blade.localToWorld(new THREE.Vector3(0, 0, along));
    const e = drawn.distanceTo(new THREE.Vector3(s[i * 3], s[i * 3 + 1], s[i * 3 + 2]));
    if (e > TOL) { errors.push(`sample ${i} ${e.toFixed(3)} m off the drawn blade`); break; }
  }
  return errors;
}

function gripRestOf(t) {
  pose(t, { yaw: 0, pitch: 0, reach: 0, roll: 0 });
  const grip = t.fitted.hilt.getObjectByName('sword_hilt_grip');
  return t.fitted.mount.worldToLocal(grip.localToWorld(new THREE.Vector3(0, -grip.geometry.parameters.height / 2, 0)));
}

const summary = [];
for (const id of HULLS) {
  const t = build(id);
  const roofPost = t.fitted.mount.name === 'sword_roof_trunnion';
  // the seat: the grip in the mantlet, the guard on its face (a casemate's on its roof post's drum)
  pose(t, { yaw: 0, pitch: 0, reach: 0, roll: 0 });
  const gripBack = t.fitted.hilt.userData.gripBackZ;
  let face = null;
  if (!roofPost) {
    face = drawnFaceZ(t);
    assert(face !== null, `${id}: the rays meet the drawn mantlet`);
    assert(gripBack <= face + TOL, `${id}: the grip runs back into the mantlet (grip back ${gripBack.toFixed(2)} m, face ${face.toFixed(2)} m)`);
    assert(Math.abs(t.fitted.faceZ - face) < 0.25, `${id}: the guard sits on the mantlet's face (${t.fitted.faceZ.toFixed(2)} vs ${face.toFixed(2)} m)`);
  } else {
    assert(gripBack < 0.05, `${id}: a casemate's grip starts in its roof post's drum`);
  }
  const rest = gripRestOf(t);
  let worst = 0;
  for (const p of POSES) {
    pose(t, p);
    const errors = poseErrors(t, rest);
    assert.deepEqual(errors, [], `${id} ${p.label}: ${errors.join('; ')}`);
    worst = Math.max(worst, Math.abs(p.reach));
  }
  summary.push(`${id}${roofPost ? ' (roof post)' : ''}: face ${face?.toFixed(2) ?? '-'} m, guard at ${t.fitted.faceZ.toFixed(2)} m, grip back ${gripBack.toFixed(2)} m, ${POSES.length} poses to ${worst.toFixed(2)} m reach`);
  await betweenBuilds(); // the last build is free to go (tools/build-loop-yield.mjs)

  if (id === 't80u' || id === 'm1a1_abrams_hc') {
    // control: the old face (1.2 m, the shadow proxy's) leaves the grip out in front of this mantlet
    assert(Math.max(0.02, 1.2 - 0.35) > face + TOL, `${id} control: the 1.2 m face leaves a gap the receipt sees`);
  }
  if (id === 'm1a1_abrams_hc' || id === 'strv103b') {
    const thrust = POSES.filter((p) => p.reach > 1.5);
    // control: the hilt carried in the slide (the 4e9faea3a0 build) leaves the trunnion on a thrust
    const slide = t.fitted.mount.getObjectByName('sword_slide');
    const REST = { yaw: 0, pitch: 0, reach: 0, roll: 0 };
    pose(t, REST);
    slide.attach(t.fitted.hilt);
    assert(thrust.some((p) => { pose(t, p); return poseErrors(t, rest).some((e) => e.startsWith('grip')); }),
      `${id} control: a hilt in the slide is caught off the trunnion`);
    pose(t, REST);
    t.fitted.mount.attach(t.fitted.hilt);
    // control: a hilt 10 cm off the bore
    t.fitted.hilt.position.x += 0.1;
    pose(t, POSES[0]);
    assert(poseErrors(t, rest).some((e) => e.startsWith('grip')), `${id} control: a hilt 10 cm off is caught`);
    t.fitted.hilt.position.x -= 0.1;
    // control: a drawn blade 5 cm off the simulation's
    t.fitted.blade.position.y += 0.05;
    pose(t, POSES[3]);
    assert(poseErrors(t, rest).some((e) => e.startsWith('sample')), `${id} control: a blade 5 cm off the traced one is caught`);
    t.fitted.blade.position.y -= 0.05;
    pose(t, POSES[3]);
    assert.deepEqual(poseErrors(t, rest), [], `${id}: the controls undone, clean again`);
  }
  t.visual.dispose?.();
}
console.log(`swordBladeAttach: ${HULLS.length} hulls x ${POSES.length} poses\n  ${summary.join('\n  ')}`);
