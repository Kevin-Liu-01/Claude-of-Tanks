// russia-ifv-285: the T-15 Armata (profiles/t15X.ts) on its Kinzhal 57 mm module (profiles/kinzhal.ts,
// kinzhalDatums.ts) and Afghanit APS (profiles/afghanitKit.ts). (The Kurganets-25 keeps its Epokha build and its own
// kurganets* receipts: Kevin, 12-14, "the previous kurganets wasnt bad".)
// Every check reads the drawn scene (rays against the visible meshes, the rigs' own transforms) or the spec the
// simulation reads, at HIGH and LOW, at each id's size factor (vehicleSizePolicy.ts). Planted controls: the side armour
// hidden, one Ataka exit moved 5 cm and the APS parts' mesh hidden must each fail the check that guards them.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createTank } from '../tankFactory.ts';
import { getSpec } from '../specs.ts';
import { tankTier } from '../tier.ts';
import { VEHICLE_SIZE_FACTORS } from '../vehicleSizePolicy.ts';
import { ensureInteriorFills } from '../interiorFills.ts';
import { KINZHAL, kinzhalAtakaMouths } from '../kinzhalDatums.ts';
import { T15_HULL } from './t15X.ts';
import { betweenBuilds } from '../../../tools/build-loop-yield.mjs';

const IDS = Object.freeze({
  t15_armata: {
    ring: T15_HULL.ring,
    wheelZs: [-2.98, -2.10, -1.28, -0.47, 0.33, 1.14, 1.95],
    // at 1.10 m: the stern's chamfered box, then four panels each in the rear, middle and front sections (t15X.ts addSides;
    // r5: the front panels lean out from their foot under the flaps, so any external armour outboard of the hull wall counts)
    sides: { y: 1.10, z0: -4.80, z1: 4.40, minX: T15_HULL.panelIn + 0.02, runs: 13 },
    aps: { radar: 4, hardKill: 4, softKill: 4 },
  },
});

// the spec: tier, the 57 mm gun, the Ataka slot and its two exits
assert.equal(tankTier('t15_armata'), 10);
assert.equal(getSpec('t15_armata').name, 'T-15 Armata');
for (const id of Object.keys(IDS)) {
  const gun = getSpec(id).gun;
  assert.equal(gun.caliberMm, 57, `${id}: the Kinzhal's 57 mm`);
  assert.deepEqual(gun.shells.map((round) => round.caliberMm), [57, 130, 57], `${id}: 57 mm, the Ataka, 57 mm`);
  assert.deepEqual(gun.shells.filter((round) => round.guided).map((round) => [round.name, round.launcherTubes]),
    [['9M120-1 Ataka-T', 2]], `${id}: the Ataka slot in the twin launcher's two tubes`);
  assert.equal(gun.launcherMuzzles.length, 2, `${id}: two Ataka exits`);
  for (const mouth of gun.launcherMuzzles) assert.deepEqual(mouth.shellSlots, [1], `${id}: each exit fires the Ataka slot`);
}

const close = (a, b, eps, label) => assert.ok(Math.abs(a - b) <= eps, `${label}: ${a} vs ${b}`);
const visibleMeshes = (root) => {
  const out = [];
  root.traverseVisible((o) => {
    if (!o.isMesh || o.userData.shadowOnly || o.userData.decal || /^(vehicleMarking|decal)/.test(o.name)) return;
    if ([].concat(o.material).every((m) => m.colorWrite === false)) return;
    out.push(o);
  });
  return out;
};
/** The first visible hit of a ray given in an owner rig's frame, with its point back in that frame. */
function firstHit(root, owner, origin, direction) {
  const o = owner.localToWorld(new THREE.Vector3(...origin));
  const d = new THREE.Vector3(...direction).transformDirection(owner.matrixWorld);
  const hit = new THREE.Raycaster(o, d).intersectObjects(visibleMeshes(root), false)[0];
  return hit ? { object: hit.object, local: owner.worldToLocal(hit.point.clone()) } : null;
}

/** The side armour's runs along each flank: a ray inward every 5 mm meets the external armour at its outer face. */
function checkSides(label, root, hull, s, cfg) {
  for (const side of [-1, 1]) {
    let runs = 0, inRun = false, runStart = 0;
    for (let z = cfg.z0; z <= cfg.z1 + 1e-9; z += 0.005) {
      const hit = firstHit(root, hull, [side * 4 * s, cfg.y * s, z * s], [-side, 0, 0]);
      const armour = hit?.object.name === 'hullExternalArmor' && Math.abs(hit.local.x) >= cfg.minX * s;
      if (armour && !inRun) { inRun = true; runStart = z; }
      if (!armour && inRun) { inRun = false; if (z - runStart > 0.10) runs++; }
    }
    if (inRun && cfg.z1 - runStart > 0.10) runs++;
    assert.equal(runs, cfg.runs, `${label}: side ${side}: drawn side armour runs`);
  }
}

/** The two Ataka exits on the module's turret rig, at the datums' mouths, each with nothing in front of it and its
 *  drawn tube mouth within 30 cm behind. */
function checkMouths(label, root, turret, s) {
  const mouths = kinzhalAtakaMouths(s);
  for (let i = 0; i < mouths.length; i++) {
    const tip = root.getObjectByName(`rig_launcher_tip_${i}`);
    assert.ok(tip?.parent === turret, `${label}: exit ${i} rides the turret rig`);
    for (const [k, axis] of ['x', 'y', 'z'].entries()) close(tip.position[axis], mouths[i][k], 1e-6, `${label}: exit ${i} ${axis}`);
    const hit = firstHit(root, turret, [mouths[i][0], mouths[i][1], mouths[i][2] + 0.5 * s], [0, 0, -1]);
    assert.ok(hit && /^turret/.test(hit.object.name), `${label}: exit ${i}: the drawn launcher behind its mouth (${hit?.object.name})`);
    assert.ok(hit.local.z <= mouths[i][2] + 0.005 * s && hit.local.z >= mouths[i][2] - 0.30 * s,
      `${label}: exit ${i}: the tube's mouth at the exit (${hit.local.z})`);
  }
  assert.equal(root.getObjectByName(`rig_launcher_tip_${mouths.length}`) === undefined, true, `${label}: no third exit`);
}

/** Each Afghanit part the builder placed (hull.userData.afghanitReceipt) is drawn there: a ray down onto its centre meets
 *  a hull equipment mesh at the part's top. */
function checkAps(label, root, hull, s, cfg) {
  const parts = hull.userData.afghanitReceipt ?? [];
  const counts = {};
  for (const part of parts) counts[part.kind] = (counts[part.kind] ?? 0) + 1;
  assert.deepEqual(counts, cfg, `${label}: Afghanit parts`);
  for (const { kind, center: authored } of parts) {
    // the builder's receipt is in authored metres; the size factor scales the built geometry after it
    const center = authored.map((v) => v * s);
    const hit = firstHit(root, hull, [center[0], center[1] + 1, center[2]], [0, -1, 0]);
    assert.ok(hit && /^hull(Detail|Dark|Glass)$/.test(hit.object.name), `${label}: ${kind} at ${center} is drawn (${hit?.object.name})`);
    assert.ok(hit.local.y >= center[1] - 0.05 * s && hit.local.y <= center[1] + 0.40 * s, `${label}: ${kind}'s top over its centre (${hit.local.y})`);
  }
}

let controls = 0;
for (const [id, cfg] of Object.entries(IDS)) {
  const s = VEHICLE_SIZE_FACTORS[id] ?? 1, spec = getSpec(id);
  await ensureInteriorFills([id]);
  for (const quality of ['high', 'low']) {
    await betweenBuilds(); // the last build is free to go (tools/build-loop-yield.mjs)
    const tank = createTank(id, null, { proceduralOnly: true, quality, geometryReceipt: true, batchStatic: false, decor: false });
    try {
      const root = tank.root, label = `${id} ${quality}`;
      root.updateMatrixWorld(true);
      const hull = root.getObjectByName('rig_hull'), turret = root.getObjectByName('rig_turret');
      const gun = root.getObjectByName('rig_gun'), muzzle = root.getObjectByName('rig_muzzle');
      for (const owner of [hull, turret, gun]) assert.deepEqual(owner.scale.toArray(), [1, 1, 1], `${label}: unit-scale rigs`);

      // the module on its ring: the drawn ring, the spec's turret pivot and the module's own receipt agree
      const ring = [0, cfg.ring.y * s, cfg.ring.z * s];
      turret.position.toArray().forEach((v, k) => close(v, ring[k], 1e-6, `${label}: ring ${k}`));
      spec.armor.turretPivot.forEach((v, k) => close(v, ring[k], 1e-6, `${label}: spec turret pivot ${k}`));
      assert.equal(turret.userData.kinzhalReceipt?.revision, 'kinzhal-285-r4', `${label}: the Kinzhal module`);

      // the 57 mm: trunnion and muzzle at the datums, the combat barrel the drawn one, the tube drawn to an open mouth
      const B = KINZHAL;
      gun.position.toArray().forEach((v, k) => close(v, [B.gun.x, B.gun.y, B.gun.z][k] * s, 1e-6, `${label}: trunnion ${k}`));
      spec.armor.gunPivot.forEach((v, k) => close(v, [B.gun.x, B.gun.y, B.gun.z][k] * s, 1e-6, `${label}: spec gun pivot ${k}`));
      close(muzzle.position.z, B.muzzleZ * s, 1e-6, `${label}: firing anchor at the drawn muzzle`);
      close(spec.armor.gunBarrel.lengthM, B.muzzleZ * s, 1e-6, `${label}: combat barrel the drawn length`);
      close(spec.armor.gunBarrel.radiusM, B.barrelR * s, 1e-6, `${label}: combat barrel radius`);
      // the jacket, the bare barrel past it and the barrel's front third
      for (const z of [0.80, 2.20, 3.40]) {
        const hit = firstHit(root, gun, [0, 0.5, z * s], [0, -1, 0]);
        assert.ok(hit && /^(gun|openTube)/.test(hit.object.name), `${label}: the tube drawn at ${z} (${hit?.object.name})`);
      }
      const bore = firstHit(root, gun, [0, 0, (B.muzzleZ + 0.3) * s], [0, 0, -1]);
      assert.equal(bore?.object.name, 'openTubeBoreBackstop', `${label}: the muzzle is open`);
      assert.ok(bore.local.z <= (B.muzzleZ - 0.15) * s, `${label}: the bore's depth (${bore.local.z})`);

      // running gear: seven road wheels a side at the authored stations, the drive sprocket at the front
      const gear = hull.userData.runningGearReceipts?.[0];
      assert.equal(root.getObjectByName('gearRoadWheelTires').count, 14, `${label}: seven road wheels a side`);
      // (the gear receipt is the builder's, in authored metres: the size factor scales the built geometry after it)
      gear.wheelZs.forEach((z, k) => close(z, cfg.wheelZs[k], 1e-6, `${label}: wheel station ${k}`));
      assert.ok(gear.sprocket.z > Math.max(...gear.wheelZs) + gear.wheelR, `${label}: front drive sprocket`);
      assert.ok(gear.idler.z < Math.min(...gear.wheelZs) - gear.wheelR, `${label}: rear idler`);

      checkSides(label, root, hull, s, cfg.sides);
      checkMouths(label, root, turret, s);
      checkAps(label, root, hull, s, cfg.aps);

      if (quality === 'high') {
        // planted controls: each guard fails on the defect it is for
        const armour = root.getObjectByName('hullExternalArmor');
        armour.visible = false;
        assert.throws(() => checkSides(label, root, hull, s, cfg.sides), assert.AssertionError, `${label}: control: hidden side armour`);
        armour.visible = true;
        const tip = root.getObjectByName('rig_launcher_tip_0');
        tip.position.x += 0.05;
        assert.throws(() => checkMouths(label, root, turret, s), assert.AssertionError, `${label}: control: a moved exit`);
        tip.position.x -= 0.05;
        const detail = root.getObjectByName('hullDetail');
        detail.visible = false;
        assert.throws(() => checkAps(label, root, hull, s, cfg.aps), assert.AssertionError, `${label}: control: undrawn APS`);
        detail.visible = true;
        controls += 3;
      }
    } finally { tank.dispose(); }
  }
}
assert.equal(controls, 3);
console.log("russiaIfv.selftest: the T-15's Kinzhal, gear, side armour, Ataka exits and APS drawn at HIGH and LOW; 3 planted controls failed as they must");
