import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { ownFittingGeometry, disposeOwnedFittingGeometry } from './ownedFittingGeometry.ts';
import { staticMergePartsOf } from './staticMergeParts.ts';
import { betweenBuilds } from '../../tools/build-loop-yield.mjs';

const files = new Map([
  [new URL('./profiles/kit.ts', import.meta.url).href, [
    "import { ownFittingGeometry } from '../ownedFittingGeometry.ts';\n",
    '    ownFittingGeometry(merged);\n',
  ]],
  [new URL('./tankFactoryCore.ts', import.meta.url).href, [
    "import { disposeOwnedFittingGeometry } from './ownedFittingGeometry.ts';\n",
    '        if (isVehicleMesh(o)) disposeOwnedFittingGeometry(o.geometry);\n',
  ]],
]);

// The control removes exactly the two import/call pairs. Current lighting,
// batching, all profiles and every other runtime byte remain in both sides.
function withoutOwnership(url) {
  let source = fs.readFileSync(new URL(url), 'utf8');
  for (const line of files.get(url)) {
    assert.equal(source.split(line).length, 2, 'exact ownership-only inverse');
    source = source.replace(line, '');
  }
  return stripTypeScriptTypes(source);
}

function attributeDigest(attribute) {
  if (!attribute) return null;
  const array = attribute.array ?? attribute.data.array;
  return { type: attribute.constructor.name, arrayType: array.constructor.name,
    itemSize: attribute.itemSize, count: attribute.count, normalized: attribute.normalized,
    usage: attribute.usage, gpuType: attribute.gpuType, offset: attribute.offset,
    stride: attribute.data?.stride,
    sha: createHash('sha256').update(Buffer.from(array.buffer, array.byteOffset, array.byteLength)).digest('hex') };
}

function digest(root) {
  const nodes = [], rows = [], materialIds = new Map(), materials = [], uuids = new Map();
  const semantic = value => {
    if (typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) {
      if (!uuids.has(value)) uuids.set(value, uuids.size);
      return `uuid:${uuids.get(value)}`;
    }
    if (Array.isArray(value)) return value.map(semantic);
    if (value && typeof value === 'object') return Object.fromEntries(
      Object.keys(value).sort().map(key => [key, semantic(value[key])]));
    return value;
  };
  root.updateMatrixWorld(true); root.traverse(node => nodes.push(node));
  const nodeIds = new Map(nodes.map((node, index) => [node, index]));
  for (const node of nodes) {
    const ids = (node.material ? (Array.isArray(node.material) ? node.material : [node.material]) : []).map(material => {
      if (!materialIds.has(material)) {
        materialIds.set(material, materials.length); materials.push(semantic(material.toJSON()));
      }
      return materialIds.get(material);
    });
    const geometry = node.geometry;
    rows.push({ name: node.name, type: node.type, parent: nodeIds.get(node.parent) ?? null,
      matrix: node.matrix.elements, world: node.matrixWorld.elements,
      visible: node.visible, layers: node.layers.mask, renderOrder: node.renderOrder,
      castShadow: node.castShadow, receiveShadow: node.receiveShadow, frustumCulled: node.frustumCulled,
      // These authored fitting metadata fields contain no timing or runtime references.
      fittingMetadata: node.userData.fittingSlot ? semantic(node.userData) : null,
      materials: ids, count: node.count, instanceMatrix: attributeDigest(node.instanceMatrix),
      instanceColor: attributeDigest(node.instanceColor),
      levels: node.levels?.map(level => [level.distance, level.hysteresis, nodeIds.get(level.object)]),
      geometry: geometry ? { type: geometry.type, groups: geometry.groups, drawRange: geometry.drawRange,
        attributes: Object.fromEntries(Object.keys(geometry.attributes).sort().map(key => [key, attributeDigest(geometry.attributes[key])])),
        morph: Object.fromEntries(Object.keys(geometry.morphAttributes).sort().map(key => [key, geometry.morphAttributes[key].map(attributeDigest)])),
        morphTargetsRelative: geometry.morphTargetsRelative, index: attributeDigest(geometry.index) } : null });
  }
  return { nodes: nodes.length, meshes: nodes.filter(node => node.isMesh).length,
    materials: materials.length, sha: createHash('sha256').update(JSON.stringify({ rows, materials })).digest('hex') };
}

function fittingRecords(root) {
  const records = new Map();
  const add = (mesh, geometry) => {
    if (records.has(geometry)) return;
    const record = { mesh, disposals: 0 };
    geometry.addEventListener('dispose', () => record.disposals++);
    records.set(geometry, record);
  };
  root.traverse(object => {
    if (!object.isMesh) return;
    // Battle builds fold contiguous same-material runs into one draw (staticDrawMerge.ts); its side table
    // keeps each source buffer, which the visual still releases exactly once.
    const parts = staticMergePartsOf(object);
    for (const part of parts) if (typeof part.userData.fittingSlot === 'string') add(object, part.geometry);
    if (!parts.length && typeof object.userData.fittingSlot === 'string') add(object, object.geometry);
  });
  // 2026-10-06 (accessory round 2): the shared machine gun's loaded feed moved the can from gunmetalAmmo to its
  // own ammoCan slot and added a cartridge-belt slot: one more owned buffer per gun (m1a1_abrams_hc 16 -> 17, challenger3 14 -> 15).
  // 2026-10-08 (tank-accessories round 5): the m1a1_abrams_hc loader's American M2 is the shared Browning construction (its can and
  // belt rounds in their own slots, as every shared gun's): one more owned buffer (m1a1_abrams_hc 17 -> 18).
  // 2026-10-16 (226 gate): VH.14 (76ef67d65, every drawn gun works) makes the m1a1_abrams_hc's guns working stations: the
  // loader's 7.62 mm M240 (body, mount and can, the can and belt riding the pitch rig) and the commander's station take
  // their own working slots, and the separate pintle can and belt slots fold into the station's; VEH-13 (TRACK-DECOR)
  // renames the spare links' slot (spareTrack -> spareLink). One owned buffer fewer (m1a1_abrams_hc 18 -> 17).
  // 2026-10-21 (715151d24c, the distinct M1A1 marks): the Heavy Common's roof jerry-can pair (m1a1hc-roof-cans) is a
  // shared fitting with its own dark and detail buffers (m1a1_abrams_hc 17 -> 19).
  // 2026-11-04 (release 268, the M1A1 shell from the owner's model, 6da16eebc0; blind A/B m1r2: "the loader's hatch
  // shows two overlapping rings"): the loader M240 station's own skate race (its ring, a detail buffer) is gone; the
  // one skate ring is the turret's, round the loader's hatch (profiles/abrams.ts tejasRoofKitTurretStage3). One owned
  // buffer fewer (m1a1_abrams_hc 19 -> 18).
  // 2026-12-30 (roof-guns-292): the remote stations' belt rounds are brass runs of the ammunition box's own mesh, and the
  // sight tower wears the box's drab: one owned buffer fewer (m1a1_abrams_hc 18 -> 17).
  assert.equal(records.size, root.getObjectByName('fitting_americanRws_standard') ? 17 : 15, 'all actual shared-kit mount and articulated weapon buffers');
  return records;
}

async function nativeChild(reference) {
  let hook; const loaded = new Set();
  if (reference) hook = registerHooks({ load(url, context, next) {
    if (!files.has(url)) return next(url, context);
    assert.ok(!loaded.has(url)); loaded.add(url);
    return { format: 'module', shortCircuit: true, source: withoutOwnership(url) };
  } });
  const { createTank } = await import('./tankFactory.ts');
  const { getSpec } = await import('./specs.ts');
  const { createTankState } = await import('../sim/movement.ts');
  const results = []; let buffers = 0, detachedCases = 0, batchCases = 0;
  for (const id of ['m1a1_abrams_hc', 'challenger3']) for (const quality of ['high', 'low']) for (const batchStatic of [false, true]) {
    await betweenBuilds(); // the last build is free to go (tools/build-loop-yield.mjs)
    const options = { quality, materialMode: 'geometry-only', proceduralOnly: true, camoSeed: 4242, decor: true,
      batchStatic, deferStaticBatch: !batchStatic, battleDetailLod: batchStatic };
    const a = createTank(id, null, options), b = createTank(id, null, options);
    const first = fittingRecords(a.root), second = fittingRecords(b.root);
    const firstDigest = digest(a.root), liveDigest = digest(b.root);
    assert.deepEqual(firstDigest, liveDigest, 'independent resident tanks retain identical authored content');
    for (const geometry of first.keys()) assert.ok(!second.has(geometry), 'different visuals own different buffers');

    // Two mesh references to one registered buffer still release it only once.
    const [aliasedGeometry, aliasedRecord] = first.entries().next().value;
    const alias = new THREE.Mesh(aliasedGeometry, aliasedRecord.mesh.material);
    alias.name = 'ownershipTestDuplicateReference'; a.root.add(alias);
    // Ordinary unregistered geometry can be borrowed by more than one visual.
    const borrowed = new THREE.BoxGeometry(.1, .1, .1); let borrowedDisposals = 0;
    borrowed.addEventListener('dispose', () => borrowedDisposals++);
    a.root.add(new THREE.Mesh(borrowed, aliasedRecord.mesh.material));

    if (batchStatic) {
      assert.ok(a.root.userData.staticBatchSavedDraws > 0, 'actual native static batching is exercised'); batchCases++;
      if (quality === 'high') {
        const groups = []; a.root.traverse(object => { if (object.userData.battleDetailGroup) groups.push(object); });
        assert.ok(groups.length > 0);
        a.syncFromState(createTankState(getSpec(id), new THREE.Vector3(), 0), 0, 150);
        assert.ok(groups.every(group => group.parent === null), 'far detail really leaves the scene');
        assert.ok([...first.values()].every(record => a.root.getObjectById(record.mesh.id)),
          'working fittings remain resident while cosmetic detail detaches');
        detachedCases++;
      }
    }
    a.dispose();
    for (const [geometry, record] of first) {
      assert.equal(record.disposals, reference ? 0 : 1, reference ? 'original missing-disposal negative witness' : 'owned buffer released once');
      assert.equal(disposeOwnedFittingGeometry(geometry), false, 'native disposal consumed the ownership registration'); buffers++;
    }
    assert.equal(borrowedDisposals, 0, 'ordinary borrowed stock is not blanket-disposed');
    for (const record of second.values()) assert.equal(record.disposals, 0, 'the resident other visual survives');
    assert.deepEqual(digest(b.root), liveDigest, 'disposing first tank cannot mutate the resident other visual');
    b.dispose();
    for (const record of second.values()) { assert.equal(record.disposals, reference ? 0 : 1); buffers++; }
    assert.equal(borrowedDisposals, 0); borrowed.dispose();
    if (reference) for (const geometry of [...first.keys(), ...second.keys()]) geometry.dispose();
    results.push({ id, quality, batchStatic, fittingBuffersPerVisual: first.size,
      batchSavedDraws: a.root.userData.staticBatchSavedDraws ?? 0, ...firstDigest });
  }
  if (reference) assert.equal(loaded.size, 2, 'both actual native source paths use the ownership-only inverse');
  hook?.deregister();
  console.log('FITTING_OWNERSHIP_NATIVE ' + JSON.stringify({ results, builds: results.length * 2, buffers, detachedCases, batchCases }));
}

if (process.argv.includes('--native-child')) {
  await nativeChild(process.argv.includes('--reference'));
} else {
  const owned = new THREE.BoxGeometry(), borrowed = new THREE.BoxGeometry();
  let releases = 0, borrowedReleases = 0;
  owned.addEventListener('dispose', () => releases++); borrowed.addEventListener('dispose', () => borrowedReleases++);
  ownFittingGeometry(owned); ownFittingGeometry(owned);
  assert.equal(disposeOwnedFittingGeometry(borrowed), false);
  assert.equal(disposeOwnedFittingGeometry(owned), true);
  assert.equal(disposeOwnedFittingGeometry(owned), false);
  assert.equal(releases, 1); assert.equal(borrowedReleases, 0); borrowed.dispose();
  const run = reference => {
    const child = spawnSync(process.execPath, [fileURLToPath(import.meta.url), '--native-child', ...(reference ? ['--reference'] : [])],
      { encoding: 'utf8', timeout: 180000, maxBuffer: 8 * 1024 * 1024 });
    assert.ifError(child.error); assert.equal(child.status, 0, child.stderr || child.stdout);
    const line = child.stdout.split('\n').find(row => row.startsWith('FITTING_OWNERSHIP_NATIVE '));
    assert.ok(line, 'complete native ownership receipt'); return JSON.parse(line.slice('FITTING_OWNERSHIP_NATIVE '.length));
  };
  const before = run(true), after = run(false);
  assert.deepEqual(after, before, 'all native geometry/material/metadata/rig/instance/LOD results stay exact');
  assert.equal(after.builds, 16); assert.equal(after.buffers, 256); // 8 builds x (17 m1a1_abrams_hc | 15 challenger3) x 2 visuals
  assert.equal(after.detachedCases, 2); assert.equal(after.batchCases, 4);
  console.log(JSON.stringify({ test: 'fitting geometry ownership', pass: true,
    nativeNodeBuilds: before.builds + after.builds, fixedBuffersReleasedOnce: after.buffers,
    originalUndisposedBufferWitnesses: before.buffers, detachedCasesPerVariant: after.detachedCases,
    actualBatchCasesPerVariant: after.batchCases, results: after.results,
    scope: 'Node procedural construction/dispose events; not GPU residency or browser switching latency' }));
}
