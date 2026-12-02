// Receipt for the props surfaces' batching variants (ruinspires-gpu-step-279, world/props.ts batchVariantOf): on a real map
// build (Ruinspires, the map whose fractures the lane batched), every fine-detail batch draws its kind's one variant (the
// same object batchVariantOf hands the fracture's body batches); every structure bucket's plain surface has one variant,
// the same at every call, wearing the plain one's program key and kind, not the plain material itself; a variant is its
// own; a material a later hook changed (the night fixtures' emission mask) and one the build did not make have none.
import assert from 'node:assert/strict';
import * as THREE from 'three';

const { installWorldBuildFixture, buildWorldCollisionData } = await import('../../tools/headlessWorldCollision.mjs');
installWorldBuildFixture();

let checked = 0, batches = 0, nights = 0, depthChecked = 0;
await buildWorldCollisionData('ruinspires', { inspect({ dressing }) {
  assert.equal(typeof dressing.batchVariantOf, 'function', 'the props build hands out batchVariantOf');
  const plains = new Set(), seen = new Set();
  dressing.group.traverse((o) => {
    if (!o.isMesh || !/^props-bucket-/.test(o.name)) return;
    const m = o.material;
    if (Array.isArray(m) || seen.has(m)) return;
    seen.add(m);
    if (o.isBatchedMesh) {
      batches++;
      assert.ok(dressing.batchVariantOf(m) === m, `${o.name}: a batch's material is its own variant`);
      return;
    }
    plains.add(m);
  });
  assert.ok(batches >= 2, `Ruinspires builds fine-detail batches (${batches})`);
  for (const plain of plains) {
    const kind = plain.userData.propsKind;
    if (typeof kind !== 'string') continue;
    const v = dressing.batchVariantOf(plain);
    if (plain.userData.nightLightKind !== undefined) {
      assert.equal(v, null, `${kind}: a night fixture's surface has no variant (a clone would lose its emission mask)`);
      nights++;
      continue;
    }
    assert.ok(v, `${kind}: a structure surface has a batching variant`);
    assert.notEqual(v, plain, `${kind}: the variant is its own material (three keeps one program a material)`);
    assert.equal(dressing.batchVariantOf(plain), v, `${kind}: one variant a kind`);
    assert.equal(dressing.batchVariantOf(v), v, `${kind}: a variant is its own`);
    assert.equal(v.userData.propsKind, kind);
    assert.equal(v.customProgramCacheKey(), plain.customProgramCacheKey(), `${kind}: the variant wears the plain one's program key (its hook)`);
    assert.equal(v.type, plain.type);
    checked++;
  }
  // the fine-detail batches' materials are the very variants the plain surfaces get
  dressing.group.traverse((o) => {
    if (!o.isBatchedMesh || !/^props-bucket-/.test(o.name)) return;
    const kind = o.material.userData.propsKind;
    const plain = [...plains].find((p) => p.userData.propsKind === kind);
    // (a kind whose plain surface took a night mask after its batch was made keeps that batch's own copy; its bodies draw
    // as meshes: no variant, above)
    if (plain && plain.userData.nightLightKind === undefined) assert.ok(dressing.batchVariantOf(plain) === o.material, `${o.name}: the batch and the fracture share the ${kind} variant`);
  });
  assert.equal(dressing.batchVariantOf(new THREE.MeshStandardMaterial()), null, 'a material the build did not make has none');
  // the structures' depth materials (a settled fracture face casts through its bucket's): one variant each, its own copy
  const depths = new Set();
  dressing.group.traverse((o) => { if (o.customDepthMaterial && /^props-structure-depth-/.test(o.customDepthMaterial.name)) depths.add(o.customDepthMaterial); });
  assert.ok(depths.size >= 2, `structure depth materials found (${depths.size})`);
  for (const d of depths) {
    const v = dressing.batchVariantOf(d);
    assert.ok(v && v !== d, `${d.name}: a depth variant of its own`);
    assert.equal(dressing.batchVariantOf(d), v, `${d.name}: one variant`);
    assert.equal(dressing.batchVariantOf(v), v, `${d.name}: a variant is its own`);
    assert.equal(v.depthPacking, d.depthPacking, `${d.name}: the same packing`);
    depthChecked++;
  }
  assert.equal(dressing.batchVariantOf(new THREE.MeshDepthMaterial({ name: 'props-structure-depth-stone' })), null, 'a depth material the build did not make has none');
} });
assert.ok(checked >= 4, `structure surfaces checked (${checked})`);
console.log(`batchVariant: ${checked} structure surfaces with one variant each (program key kept), ${batches} batches drawing theirs, ${nights} night fixtures without, ${depthChecked} structure depth materials with theirs`);
