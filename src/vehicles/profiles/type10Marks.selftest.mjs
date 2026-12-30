// Release 267 (Main 2026-10-31, the Japan line: "one base"): the Type 10 marks draw the one modern Type 10
// (profiles/type10X.ts) at its true size. 'type10_tk_x' is the TK-X prototype (the base's prototype forms and its trials
// rack), 'type10b' the later production tank with the upgrade programme's fit (a remote station, active protection and
// reactive armour), each with the Type 10's combat frame (type10FamilyFrames.ts). This receipt is both marks' photo
// packet fixture (docs/references/photos/type10-tk-x-20261031.json, type10b-20261031.json).
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createTank } from '../tankFactory.ts';
import { getSpec } from '../specs.ts';
import { TYPE10B_WEDGE as WEDGE, type10bRidgeZ } from '../type10MarkArmor.ts';
import { tankPoseFromState, traceTank } from '../../sim/armor.ts';
import { betweenBuilds } from '../../../tools/build-loop-yield.mjs';

// the build's smoke sockets (vehicleAuxiliaryGeometry.ts: one per marked discharger aperture, on the merged meshes)
const smokeApertures = (root) => { let n = 0; root.traverse((o) => { n += o.userData.smokeSockets?.length ?? 0; }); return n; };
const named = (root, name) => root.getObjectByName(name);

// the frames: the Type 10's structural dimensions and rig, each mark's own plates
const type10 = getSpec('type10');
for (const id of ['type10_tk_x', 'type10b']) {
  const spec = getSpec(id);
  for (const key of ['hullLengthM', 'overallLengthM', 'widthM', 'heightM']) assert.equal(spec.dims[key], type10.dims[key], `${id}: the Type 10's ${key}`);
  assert.equal(spec.gun.caliberMm, 120, `${id}: the 120 mm gun`);
  assert.equal(spec.armor.crew.length, 3, `${id}: three crew`);
}
// the 10B's reactive seeds, fitted by the anatomy pass one plate per cassette it draws: eight a side on the hull's skirt,
// seven a side over the turret's side blocks
for (const [list, seed, perSide] of [['hullPlates', 'skirt', 8], ['turretPlates', 'turret', 7]]) {
  for (const tag of ['L', 'R']) {
    const n = getSpec('type10b').armor[list].filter((p) => p.name === `type10b_${seed}_era_${tag}`).length;
    assert.equal(n, perSide, `type10b: ${perSide} ${seed} cassettes fitted on its ${tag} side (${n})`);
  }
}

// 292 (Kevin 12-30: "do the orzel chevron fix on the type 10 b as well"): the wedge's ridge runs level across each cheek, and a
// level shot meets the wedge's plate where the wedge is drawn, above and below the ridge
const rest = tankPoseFromState({ pos: new THREE.Vector3(), yaw: 0, visualPitch: 0, visualRoll: 0, turretYaw: 0, gunPitch: 0 });
function checkWedge(tank, label) {
  const drawn = [], ray = new THREE.Raycaster();
  tank.root.traverse((o) => { if (o.isMesh && o.name === 'turretDetail') drawn.push(o); });
  for (const side of [-1, 1]) for (const x of [0.60, 0.95, 1.30]) for (const dy of [-0.15, -0.06, 0.06, 0.15]) {
    const from = new THREE.Vector3(side * x, WEDGE.ridgeY + dy, 5), at = `${label}: the wedge at (${side * x}, ${dy})`;
    const half = dy > 0 ? WEDGE.y1 - WEDGE.ridgeY : WEDGE.ridgeY - WEDGE.y0, z = type10bRidgeZ(x) - WEDGE.reach * Math.abs(dy) / half;
    ray.set(from, new THREE.Vector3(0, 0, -1));
    const seen = ray.intersectObjects(drawn, false)[0];
    assert.ok(seen && Math.abs(seen.point.z - z) < 0.003, `${at} is drawn at ${seen?.point.z.toFixed(3)}, expected ${z.toFixed(3)}`);
    const hit = traceTank(from, new THREE.Vector3(side * x, from.y, -5), rest, tank.spec?.armor ?? getSpec('type10b').armor)
      .find((h) => h.kind === 'plate' && h.plate.name.startsWith('type10b_wedge_'));
    assert.ok(hit && Math.abs(hit.point.z - z) < 0.003, `${at} is hit at ${hit?.point.z.toFixed(3)}, expected ${z.toFixed(3)}`);
    assert.deepEqual([hit.plate.kind, hit.plate.physicalMm, hit.plate.keMm, hit.plate.ceMm], ['spaced', 90, 279, 953], `${at}: its values`);
  }
}

for (const quality of ['high', 'low']) {
  await betweenBuilds(); // the last build is free to go (tools/build-loop-yield.mjs)
  const build = (id) => createTank(id, null, { quality, proceduralOnly: true, geometryReceipt: true, camoSeed: 4242 });
  const tanks = Object.fromEntries(['type10', 'type10_tk_x', 'type10b', 'type10_dozer'].map((id) => [id, build(id)]));
  try {
    for (const [id, tank] of Object.entries(tanks)) {
      tank.root.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(tank.root);
      assert.ok(Math.abs(box.max.z - box.min.z - 9.42) < 0.002, `${quality}: ${id} keeps the Type 10's 9.42 m (${(box.max.z - box.min.z).toFixed(4)})`);
      // four 76 mm dischargers a side: the base's own in the front blocks, or the Kaitaku's banks on its appliqué
      assert.equal(smokeApertures(tank.root), 8, `${quality}: ${id} fires eight smoke charges`);
    }
    // the roof weapons: the base's manual M2 on the TK-X and the Type 10, the 10B's remote station in its place
    assert.ok(named(tanks.type10.root, 'type10RemoteM2') && named(tanks.type10_tk_x.root, 'type10RemoteM2'), `${quality}: the Type 10 and the TK-X keep the ring M2`);
    assert.ok(!named(tanks.type10b.root, 'type10RemoteM2') && named(tanks.type10b.root, 'type10bRemoteM2'), `${quality}: the 10B carries its remote station instead`);
    checkWedge(tanks.type10b, `${quality}: the 10B`);
    const rws = named(tanks.type10b.root, 'type10bRemoteM2');
    assert.ok(rws.getObjectByName('auxiliaryWeaponPitch'), `${quality}: the 10B's station pitches its gun`);
    // the TK-X's prototype forms and the production parts it lacks: the base's TK-X draws fewer meshes on its sides, no
    // basket mesh, and carries the trials rack
    let tkxWires = 0, t10Wires = 0;
    tanks.type10_tk_x.root.traverse((o) => { if (o.isMesh && /OpenLattice/.test(o.name)) tkxWires++; });
    tanks.type10.root.traverse((o) => { if (o.isMesh && /OpenLattice/.test(o.name)) t10Wires++; });
    assert.ok(tkxWires <= t10Wires, `${quality}: the TK-X's open basket fence carries no more lattice than the production basket`);
  } finally { for (const tank of Object.values(tanks)) tank.dispose(); }
}
console.log('type10Marks.selftest: the TK-X and the Type 10B draw the modern Type 10 at 9.42 m with its frame; eight smoke charges on every mark; the 10B\'s remote station in the ring M2\'s place');
