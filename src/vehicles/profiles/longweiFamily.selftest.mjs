// The Longwei family (release 264, owner 2026-10-28: "make 4 new chinnese tannks combining variations of vt4a1, qilin,
// kunlun, annd ztz 99a2 with modernized versions of the lonngwei turret which i like the shape of";
// src/vehicles/longweiFamilyConfig.ts): the native fixture of the four concepts, at both qualities. Each is its host's
// hull under the Longwei's arrowhead turret with its own kit: the hull is the host's (its hull mesh's bounds), the turret
// is the Longwei's shape (its receipt's datums) on the kit's ring, the kit is the configured one, and its roof gun is
// the kit's. The Longwei itself still builds with its own kit.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createTank } from '../tankFactory.ts';
import { ensureInteriorFills } from '../interiorFills.ts';
import { getSpec } from '../specs.ts';
import { LONGWEI_FAMILY } from '../longweiFamilyConfig.ts';
import { betweenBuilds } from '../../../tools/build-loop-yield.mjs';

const near = (actual, expected, label, tolerance = 0.002) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${label}: ${actual.toFixed(4)}, expected ${expected}`);
const box = (object) => new THREE.Box3().setFromObject(object);

await ensureInteriorFills([...LONGWEI_FAMILY.flatMap((m) => [m.id, m.host]), 'ztz99_longwei']);

function build(id, quality) {
  const tank = createTank(id, null, { proceduralOnly: true, geometryReceipt: true, quality, camoSeed: 4242 });
  tank.root.updateMatrixWorld(true);
  return tank;
}

const longwei = build('ztz99_longwei', 'high');
const reference = longwei.root.getObjectByName('rig_turret').userData.longweiTurretReceipt;
assert.equal(reference.architecture, 'longwei-arrowhead-r262', 'the Longwei keeps its own kit');
assert.deepEqual(reference.kit, { faceEra: 'pair', sideEra: false, roofGun: 'pintle', protection: 'gl5', bustle: 'bins', bustleCage: false,
  floodlight: false, blockCamo: false });
assert.equal(reference.gunShield, 'cast', 'the Longwei keeps its cast mantlet');
longwei.dispose();

const DEG = Math.PI / 180;
/** 292 (Kevin 12-29: "a gun assembly that matches the slope and angles of the turret cheeks and plates"): with the gun level
 * a ray down onto the shield beside the housing meets the plane the cheek's top carries across the throat, and the shield
 * keeps clear of the throat's walls and under the roof line at both ends of travel. */
function checkShield(tank, m, label) {
  const gun = tank.root.getObjectByName('rig_gun'), turret = tank.root.getObjectByName('rig_turret'), spec = getSpec(m.id);
  const mount = [];
  gun.traverse((o) => { if (o.isMesh && o.name === 'gunMount') mount.push(o); });
  assert.ok(mount.length, `${label}: the gun mount`);
  const local = new THREE.Vector3(), into = new THREE.Matrix4();
  const points = (visit) => {
    tank.root.updateMatrixWorld(true);
    for (const mesh of mount) {
      into.copy(turret.matrixWorld).invert().multiply(mesh.matrixWorld);
      const position = mesh.geometry.attributes.position;
      for (let i = 0; i < position.count; i++) visit(local.fromBufferAttribute(position, i).applyMatrix4(into));
    }
  };
  const rest = gun.rotation.x;
  for (const pitch of [-spec.gunDepressionDeg, 0, spec.gunElevationDeg]) {
    gun.rotation.x = -pitch * DEG;
    let wide = 0, high = -Infinity;
    points((p) => { if (p.z < 1.5 && p.y < 0.79) wide = Math.max(wide, Math.abs(p.x)); if (p.z < 0.75) high = Math.max(high, p.y); });
    assert.ok(wide < 0.30 - 0.02, `${label} at ${pitch}: the shield is ${wide.toFixed(3)} m wide a side in a 0.30 m throat`);
    if (!m.kit.floodlight) assert.ok(high < 0.78, `${label} at ${pitch}: the crown stands at ${high.toFixed(3)} under the 0.78 m roof`);
  }
  gun.rotation.x = 0;
  tank.root.updateMatrixWorld(true);
  const ray = new THREE.Raycaster(), down = new THREE.Vector3(0, -1, 0).transformDirection(turret.matrixWorld);
  for (const x of [-0.268, 0.268]) for (const z of [1.10, 1.30, 1.45]) {
    ray.set(turret.localToWorld(new THREE.Vector3(x, 3, z)), down);
    const hit = ray.intersectObjects(mount, false)[0];
    // the cheek's top plane (longwei.ts): the front line 1.55 - 0.741 (|x| - 0.30), its top edge 0.28 at the throat, 1.4 run per rise
    const tipZ = 1.55 - (Math.abs(x) - 0.30) * (0.83 / 1.12), tipY = 0.28 + (Math.abs(x) - 0.30) * (0.34 / 1.27);
    assert.ok(hit, `${label}: the shield under (${x}, ${z})`);
    near(turret.worldToLocal(hit.point.clone()).y, tipY + (tipZ - z) / 1.4, `${label}: the cheek's top plane across the shield at (${x}, ${z})`, 0.003);
  }
  gun.rotation.x = rest;
  tank.root.updateMatrixWorld(true);
}

for (const m of LONGWEI_FAMILY) {
  let envelope = null;
  for (const quality of ['high', 'low']) {
    await betweenBuilds(); // the last build is free to go (tools/build-loop-yield.mjs)
    const tank = build(m.id, quality), host = build(m.host, quality);
    try {
      const turretRig = tank.root.getObjectByName('rig_turret');
      const receipt = turretRig.userData.longweiTurretReceipt;
      assert.ok(receipt, `${m.id} ${quality}: the Longwei turret's receipt`);
      // the Longwei's shape: its cheek tips, sweep, width over the side modules, length, throat and roof
      for (const key of ['cheekTipZ', 'cheekSweepDeg', 'widthOverModulesM', 'lengthM', 'throatHalfWidthM', 'roofLocalY']) {
        near(receipt[key], reference[key], `${m.id} ${quality} ${key}`, 1e-9);
      }
      assert.deepEqual(receipt.trunnionLocalM, reference.trunnionLocalM, `${m.id}: the Longwei's trunnion`);
      // the kit and its ring
      assert.equal(receipt.architecture, m.kit.revision);
      assert.deepEqual(receipt.kit, { faceEra: m.kit.faceEra, sideEra: m.kit.sideEra, roofGun: m.kit.roofGun,
        protection: m.kit.protection, bustle: m.kit.bustle, bustleCage: m.kit.bustleCage, floodlight: m.kit.floodlight,
        blockCamo: m.kit.blockCamo },
        `${m.id}: its own kit`);
      assert.equal(receipt.gunShield, 'cheek-matched', `${m.id}: its gun shield`);
      checkShield(tank, m, `${m.id} ${quality}`);
      // the shield's plates lie on its slope, lift with the gun and keep the Longwei's strengths
      for (const name of ['mantlet', 'turret_brow']) {
        const laid = getSpec(m.id).armor.turretPlates.find((p) => p.name === name);
        const cast = getSpec('ztz99_longwei').armor.turretPlates.find((p) => p.name === name);
        for (const key of ['physicalMm', 'keMm', 'ceMm']) {
          assert.ok(laid[key] > 0, `${m.id}: ${name} ${key}`);
          assert.equal(laid[key], cast[key], `${m.id}: ${name} keeps the Longwei's ${key}`);
        }
        assert.ok(laid.gunFollow, `${m.id}: ${name} lifts with the gun`);
      }
      // the floodlight on the gun mount when the kit carries one
      assert.equal(Boolean(tank.root.getObjectByName('rig_gun')?.userData.gunFloodlight), m.kit.floodlight, `${m.id}: floodlight`);
      turretRig.position.toArray().forEach((v, i) => near(v, m.kit.pivot[i], `${m.id} ${quality} ring[${i}]`, 1e-6));
      // the host's hull, unchanged
      const hull = box(tank.root.getObjectByName('hull')), hostHull = box(host.root.getObjectByName('hull'));
      [...hull.min.toArray(), ...hull.max.toArray()].forEach((v, i) =>
        near(v, [...hostHull.min.toArray(), ...hostHull.max.toArray()][i], `${m.id} ${quality} hull bound ${i}`));
      // the kit's roof gun
      const gun = m.kit.roofGun === 'pintle' ? 'fitting_browningDerived_qjc88' : 'Longwei remote 12.7 mm station';
      assert.ok(turretRig.getObjectByName(gun), `${m.id}: its ${m.kit.roofGun} roof gun`);
      // its protection: radar faces and launchers with the hard-kill suite, none without it
      assert.equal(receipt.radarFaces, m.kit.protection.startsWith('gl5') ? 4 : 0, `${m.id}: radar faces`);
      // one design at both qualities
      const b = box(tank.root), values = [...b.min.toArray(), ...b.max.toArray()];
      if (envelope) values.forEach((v, i) => near(v, envelope[i], `${m.id} ${quality} envelope[${i}]`));
      else envelope = values;
    } finally {
      tank.dispose();
      host.dispose();
    }
  }
}
console.log('longweiFamily.selftest: four hosts\' hulls under the Longwei turret with their own kits and roof guns at both qualities; the Longwei unchanged');
