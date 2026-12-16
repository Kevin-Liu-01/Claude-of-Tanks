// Functional recovery contract, not a source-fidelity/performance waiver.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { ensureTankBuilders, isTankBuilderReady, createTank } from './fleetFactory.ts';
import { ABRAMS_SOURCE_X_IDS } from './abramsSourceXSpecs.ts';
import { getSpec } from './specs.ts';
import { createTankState } from '../sim/movement.ts';
import { combatAnatomyCalibration } from './combatAnatomyCalibrationRegistry.ts';
import { vehicleMarkingSeats } from './vehicleMarkingSeatRegistry.ts';
import { decorManifestFor } from './decorations.ts';
import { betweenBuilds } from '../../tools/build-loop-yield.mjs';

const untouched = ['m1a1','m1a1ha','m1a1_abrams_hc','m1a1_abrams_sa','m1a1_abrams_aim','m1a1_abrams_fep','ua_m1a1','abramsx','m1a3'];
for (const id of [...ABRAMS_SOURCE_X_IDS, ...untouched]) assert.equal(isTankBuilderReady(id), false);
const originalFetch = globalThis.fetch;
globalThis.fetch = () => { throw new Error('Recovered procedural tanks must not fetch a mesh file'); };
const rows = [];
try {
  await ensureTankBuilders(ABRAMS_SOURCE_X_IDS);
  for (const id of untouched) assert.equal(isTankBuilderReady(id), false, `${id}: no original/concept builder eagerly loaded`);
  for (const quality of ['high','low']) for (const id of ABRAMS_SOURCE_X_IDS) {
    await betweenBuilds(); // the last build is free to go (tools/build-loop-yield.mjs)
    assert.ok(isTankBuilderReady(id));
    assert.ok(combatAnatomyCalibration(id), `${id}: own archived anatomy available through typed loader`);
    assert.ok(vehicleMarkingSeats(id), `${id}: own marking seats available through typed loader`);
    // 286 (stowage-kits; Main 2026-12-15): a kit vehicle's basket carries its national kit (decorations.ts stowageKitRows),
    // seeded by the vehicle and drawn from no stream, so it is the same on every draw; nothing else overlays the build
    const kitOf = (value) => decorManifestFor(getSpec(id), () => value);
    for (const value of [.13,.5,.87]) {
      assert.deepEqual(kitOf(value).filter((row) => row.kit !== 'stowkit'), [], 'authored equipment has no random cargo overlay');
      assert.deepEqual(kitOf(value), kitOf(.5), `${id}: its basket kit is the same on every draw`);
    }
    const tank = createTank(id, null, { quality, proceduralOnly:true, geometryReceipt:true, batchStatic:true, camoSeed:4242 });
    try {
      const hull = tank.root.getObjectByName('rig_hull');
      const turret = tank.root.getObjectByName('rig_turret');
      const gun = tank.root.getObjectByName('rig_gun');
      assert.ok(gun.parent === turret);
      assert.ok(hull.parent === tank.root);
      const gear = hull.userData.runningGearReceipts;
      assert.equal(gear.length, 1, 'one canonical suspension/track owner');
      for (const name of ['gearTrackBandL','gearTrackBandR','gearRoadWheelTires','gearEndWheelBody']) {
        assert.ok(tank.root.getObjectByName(name), `${id}: actual source-authored ${name}`);
      }
      let meshCount = 0, vertexCount = 0;
      tank.root.traverse(object => {
        if (!object.isMesh) return;
        meshCount++;
        const positions = object.geometry.getAttribute('position');
        assert.ok(positions?.count > 0, `${id}/${object.name}: nonempty geometry`);
        vertexCount += positions.count;
        for (const value of positions.array) assert.ok(Number.isFinite(value), `${id}: finite native position`);
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        assert.ok(materials.length && materials.every(material => material?.isMaterial));
      });
      assert.ok(meshCount > 20 && vertexCount > 10000, 'full detailed source-authored build, not fallback rig');
      const state = createTankState(getSpec(id), new THREE.Vector3(), 0);
      for (const [left,right] of [[0,0],[.37,-.21],[-.13,.49]]) {
        state.trackScroll.l = left; state.trackScroll.r = right;
        tank.syncFromState(state, 1 / 60, 20);
        tank.root.updateMatrixWorld(true);
        tank.root.traverse(object => {
          for (const value of object.matrixWorld.elements) assert.ok(Number.isFinite(value), 'finite posed frame');
        });
      }
      const bounds = new THREE.Box3().setFromObject(tank.root);
      assert.ok(!bounds.isEmpty() && [bounds.min, bounds.max].every(v => v.toArray().every(Number.isFinite)));
      rows.push({ id, quality, meshCount, vertexCount });
    } finally { tank.dispose(); }
  }
} finally { globalThis.fetch = originalFetch; }
assert.equal(rows.length, 10); // five studies x high/low (owner 2026-09-15 retired the M1A1 X / M1A1 HA X)
console.log(JSON.stringify({ pass:true, contract:'native lazy construction and articulation; not release qualification', rows }));
