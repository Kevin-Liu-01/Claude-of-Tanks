// Receipt for the fracture's body batches (ruinspires-gpu-step-279, src/fx/fractureBatch.ts): an adopted body mesh is
// parked (never drawn itself) and drawn as an instance of its geometry in its material's batch, under its own parent, at
// its world matrix (the parent's times its own), with its visibility; a sync carries every change the fracture makes —
// a pose, a hide, a shadow flag, a material, a geometry edited in place, a mesh let go or disposed — and audit() finds
// every way the two can disagree: planted desyncs (a pose not synced, a mesh removed or disposed behind the batch's back,
// an instance deleted under it, a geometry edited) each fail it, a sync clears all but the planted bug. A long churn of
// fractures keeps each batch's room within four times the most it held at once and stops growing (compaction), and an
// empty batch is disposed. The
// parked layer is the far LOD's (no camera renders it).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { PARKED_LAYER } from '../engine/renderLayers.ts';
import { createFractureBatch, layoutSignature } from './fractureBatch.ts';

// the parked layer is the far LOD's: one number no camera renders
{
  const farLod = readFileSync(new URL('../vehicles/farLod.ts', import.meta.url), 'utf8');
  const m = farLod.match(/export const FAR_LOD_PARKED_LAYER = (\d+);/);
  assert.ok(m, 'farLod.ts declares FAR_LOD_PARKED_LAYER');
  assert.equal(PARKED_LAYER, Number(m[1]), 'the fracture parks on the far LOD\'s layer');
}

// a body's geometry as structureFracture builds it: position, normal, uv, colour interleaved in one buffer
function bodyGeometry(n = 36, seed = 1) {
  const stride = 11, list = new Float32Array(n * stride);
  for (let v = 0; v < n; v++) {
    list[v * stride] = (v % 3) * 0.3 + seed; list[v * stride + 1] = ((v / 3) | 0) * 0.05; list[v * stride + 2] = seed * 0.1;
    list[v * stride + 5] = 1; list[v * stride + 6] = 0.5; list[v * stride + 8] = 0.8;
  }
  const buffer = new THREE.InterleavedBuffer(list, stride);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.InterleavedBufferAttribute(buffer, 3, 0));
  g.setAttribute('normal', new THREE.InterleavedBufferAttribute(buffer, 3, 3));
  g.setAttribute('uv', new THREE.InterleavedBufferAttribute(buffer, 2, 6));
  g.setAttribute('color', new THREE.InterleavedBufferAttribute(buffer, 3, 8));
  return g;
}

// the signature: an interleaved body and the same layout in separate attributes key the same batch; an index none
{
  const a = bodyGeometry();
  const b = new THREE.BufferGeometry();
  for (const [name, size] of [['position', 3], ['normal', 3], ['uv', 2], ['color', 3]]) b.setAttribute(name, new THREE.BufferAttribute(new Float32Array(36 * size), size));
  assert.equal(layoutSignature(a), layoutSignature(b));
  const indexed = new THREE.BoxGeometry(1, 1, 1);
  assert.equal(layoutSignature(indexed), null, 'an indexed geometry is not batched');
}

function rig({ instances, vertices } = {}) {
  const scene = new THREE.Scene();
  const parent = new THREE.Group();
  parent.position.set(5, 0, -3);
  parent.updateMatrixWorld(true);
  scene.add(parent);
  const plain = [new THREE.MeshStandardMaterial({ name: 'stone' }), new THREE.MeshStandardMaterial({ name: 'wood' })];
  const unbatched = new THREE.MeshStandardMaterial({ name: 'glass' });
  const variants = new Map(plain.map((m) => [m, Object.assign(m.clone(), { name: `${m.name}-batch` })]));
  const batch = createFractureBatch({ parent, variantOf: (m) => variants.get(m) ?? ([...variants.values()].includes(m) ? m : null), instances, vertices });
  const body = (material = plain[0], seed = 1, n = 36) => {
    const mesh = new THREE.Mesh(bodyGeometry(n, seed), material);
    mesh.name = `body-${seed}`;
    mesh.matrixAutoUpdate = false;
    mesh.castShadow = true;
    parent.add(mesh);
    return mesh;
  };
  const batches = () => parent.children.filter((c) => c.isBatchedMesh);
  return { scene, parent, plain, unbatched, variants, batch, body, batches };
}
const clean = (batch, why) => assert.deepEqual(batch.audit().problems, [], why);
const pose = (mesh, x, y, z, yaw = 0) => {
  mesh.matrix.compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw), new THREE.Vector3(1, 1, 1));
  mesh.matrixWorldNeedsUpdate = true;
};

// adoption: parked, drawn as an instance at its world matrix in its material's variant, under its parent
{
  const { parent, plain, unbatched, variants, batch, body, batches } = rig();
  const a = body(plain[0], 1);
  pose(a, 1, 2, 3, 0.4);
  assert.equal(batch.adopt(a), true);
  assert.equal(a.layers.mask, 1 << PARKED_LAYER, 'the mesh itself is parked: drawn once, by its batch');
  assert.equal(batches().length, 1);
  assert.ok(batches()[0].material === variants.get(plain[0]), 'the batch draws the material\'s batching variant');
  assert.equal(batches()[0].castShadow, true);
  clean(batch, 'in step at adoption');
  const read = new THREE.Matrix4();
  batches()[0].getMatrixAt(0, read);
  const want = new THREE.Matrix4().multiplyMatrices(parent.matrixWorld, a.matrix);
  read.elements.forEach((v, k) => assert.ok(Math.abs(v - want.elements[k]) < 1e-6, 'its instance stands where the mesh would'));
  // not adoptable: another parent, a material with no variant, an indexed geometry
  const stray = new THREE.Mesh(bodyGeometry(), plain[0]);
  assert.equal(batch.adopt(stray), false, 'a mesh outside the parent draws as it is');
  const glass = body(unbatched, 2);
  assert.equal(batch.adopt(glass), false, 'a material with no variant draws as it is');
  assert.equal(glass.layers.mask, 1, 'and is not parked');
  // a second material and a non-casting body: batches of their own
  const b = body(plain[1], 3);
  const c = body(plain[0], 4);
  c.castShadow = false;
  batch.adopt(b); batch.adopt(c);
  assert.equal(batches().length, 3, 'one batch a material and shadow flag');
  clean(batch, 'three batches in step');
}

// the sync carries every change; each planted desync fails the audit until synced (the bug planted under it, always)
{
  const { plain, batch, body, batches } = rig();
  const meshes = [1, 2, 3, 4].map((s) => body(plain[0], s));
  for (const m of meshes) { pose(m, m.id, 1, 0); batch.adopt(m); }
  batch.sync();
  clean(batch, 'in step');

  // 1. a pose the batch has not seen (the fracture's writePose, no sync after it)
  pose(meshes[0], 9, 9, 9, 1.1);
  assert.match(batch.audit().problems.join('|'), /body-1: matrix differs/, 'an unsynced pose fails the audit');
  batch.sync();
  clean(batch, 'the sync carries the pose');

  // 2. a hide and a shadow flag
  meshes[1].visible = false;
  meshes[2].castShadow = false;
  const probs = batch.audit().problems.join('|');
  assert.match(probs, /body-2: visibility differs/);
  assert.match(probs, /body-3: in the wrong batch/);
  batch.sync();
  clean(batch, 'the sync carries the hide and the shadow flag');
  assert.equal(batches().length, 2, 'the non-casting body moved to a batch of its own');

  // 3. a material swapped (to another variant's plain), and one with no variant: let go to draw as it is
  meshes[3].material = plain[1];
  assert.match(batch.audit().problems.join('|'), /body-4: its material changed/);
  batch.sync();
  clean(batch, 'the sync re-homes a swapped material');
  meshes[3].material = new THREE.MeshBasicMaterial();
  batch.sync();
  assert.equal(meshes[3].layers.mask, 1, 'a mesh no batch can draw is unparked');
  assert.equal(batch.stats().adopted, 3);
  clean(batch, 'in step after letting one go');

  // 4. a geometry edited in place (a plate laid flat: uprightPlates writes its interleaved buffer)
  const g = meshes[0].geometry;
  g.attributes.position.setY(0, 7.5);
  g.attributes.position.data.needsUpdate = true;
  assert.match(batch.audit().problems.join('|'), /body-1: its geometry changed/, 'an unsynced edit fails the audit');
  batch.sync();
  clean(batch, 'the sync copies the edit');
  const bm = batches().find((x) => x.castShadow);
  const range = bm.getGeometryRangeAt(bm.getGeometryIdAt(0));
  assert.equal(bm.geometry.attributes.position.getY(range.vertexStart), 7.5, 'the batch holds the edited vertex');

  // 5. a mesh removed behind the batch's back (the bake's merge: removeFromParent + dispose)
  meshes[1].removeFromParent();
  assert.match(batch.audit().problems.join('|'), /body-2: out of its parent, still batched/, 'a removed mesh still drawn fails the audit');
  batch.sync();
  clean(batch, 'the sync lets a removed mesh go');
  assert.equal(meshes[1].layers.mask, 1, 'a mesh let go is unparked');

  // 6. a geometry disposed with its mesh still in place
  meshes[2].geometry.dispose();
  assert.match(batch.audit().problems.join('|'), /body-3: geometry disposed, still batched/, 'a disposed geometry still drawn fails the audit');
  batch.sync();
  clean(batch, 'the sync lets a disposed geometry go');

  // 7. a planted bug: an instance deleted under the batch (no sync repairs a batch that lost track: the audit must say)
  const live = batches().find((x) => x.instanceCount > 0);
  const id = [...Array(live.maxInstanceCount).keys()].find((i) => { try { live.getGeometryIdAt(i); return true; } catch { return false; } });
  live.deleteInstance(id);
  assert.match(batch.audit().problems.join('|'), /its instance is gone/, 'an instance deleted under the batch fails the audit');
}

// an empty batch is disposed; a long churn of fractures keeps the batch's room within four times the most it held at once,
// and the room stops growing once the churn has seen its largest burst
{
  const { plain, batch, body, batches } = rig({ instances: 8, vertices: 1024 });
  const keep = [1, 2, 3].map((s) => { const m = body(plain[0], s); batch.adopt(m); return m; });
  let peakLive = 0, capacityAt20 = 0;
  for (let round = 0; round < 60; round++) {
    const burst = Array.from({ length: 10 + (round % 7) * 6 }, (_, i) => { const m = body(plain[0], 100 + i, 36 + (i % 5) * 12); batch.adopt(m); return m; });
    batch.sync();
    const s = batch.stats();
    peakLive = Math.max(peakLive, s.usedVertices);
    if (round === 20) capacityAt20 = s.capacityVertices;
    assert.ok(s.reservedVertices <= s.capacityVertices);
    clean(batch, `round ${round} in step`);
    for (const m of burst) { m.removeFromParent(); m.geometry.dispose(); }
    batch.sync();
  }
  const s = batch.stats();
  assert.ok(s.compactions > 0, 'freed space is compacted');
  assert.ok(s.capacityVertices <= 4 * peakLive + 96, `the room stays within four times the most held (room ${s.capacityVertices}, held ${peakLive})`);
  assert.equal(s.capacityVertices, capacityAt20, 'the churn at one size stopped growing the batch');
  assert.equal(s.adopted, 3);
  clean(batch, 'the three kept bodies in step after the churn');
  for (const m of keep) m.removeFromParent();
  batch.sync();
  assert.equal(batches().length, 0, 'a batch with no body left is disposed');
  assert.ok(batch.stats().disposedBatches >= 1);
}

// under a static shadow root (the settled faces): a custom depth material through its variant; the cache's epoch moves on
// every change and on the owner's; an owner's epoch moved unseen fails the audit; a mesh drawing part of its geometry stays
{
  const { parent, plain, variants, batch, body, batches } = rig();
  const depth = Object.assign(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }), { name: 'props-structure-depth-stone' });
  const depthVariant = Object.assign(depth.clone(), { name: 'props-structure-depth-stone-batch' });
  variants.set(depth, depthVariant);
  const owner = { userData: { cotShadowEpoch: 3 } };
  const face = body(plain[0], 1);
  face.customDepthMaterial = depth;
  face.userData.cotShadowEpochOf = owner;
  assert.equal(batch.adopt(face), true);
  const fb = batches().find((b) => b.customDepthMaterial);
  assert.ok(fb?.customDepthMaterial === depthVariant, 'the batch casts through the depth material\'s variant');
  const plainBody = body(plain[0], 2);
  batch.adopt(plainBody);
  assert.equal(batches().length, 2, 'a face with its own depth and a body with three\'s are batches apart');
  clean(batch, 'in step with a custom depth');
  // the static cache reads the batch's epoch: a pose, a hide, the owner's epoch each move it
  const epoch = () => fb.userData.cotShadowEpoch;
  let e0 = epoch();
  pose(face, 2, 0, 0); batch.sync();
  assert.ok(epoch() > e0, 'a pose moves the cache\'s epoch'); e0 = epoch();
  batch.sync();
  assert.equal(epoch(), e0, 'nothing changed: the epoch holds (the cached layer is reused)');
  owner.userData.cotShadowEpoch = 4;
  assert.match(batch.audit().problems.join('|'), /body-1: its shadow owner's epoch moved unseen/, 'an owner\'s change unsynced fails the audit');
  batch.sync();
  assert.ok(epoch() > e0, 'the owner\'s epoch moves the batch\'s');
  clean(batch, 'in step after the owner moved');
  // a depth material with no variant: not adoptable; a face whose room ceilings a draw range took: let go
  const odd = body(plain[0], 3);
  odd.customDepthMaterial = new THREE.MeshDepthMaterial();
  assert.equal(batch.adopt(odd), false, 'a depth material with no variant draws as it is');
  face.geometry.setDrawRange(0, 12);
  batch.sync();
  assert.equal(face.layers.mask, 1, 'a mesh drawing part of its geometry is let go to draw as it is');
  clean(batch, 'in step after letting the part-drawn mesh go');
  void parent;
}

// reset: every batch gone, every adopted mesh unparked
{
  const { plain, batch, body, batches } = rig();
  const m = body(plain[0], 1);
  batch.adopt(m);
  batch.reset();
  assert.equal(batches().length, 0);
  assert.equal(m.layers.mask, 1);
  assert.equal(batch.stats().adopted, 0);
}

// (ruinspires-gpu-step-281) a warm's caster: the batch it is the first into is made at the floor size (8 instances, 1024
// vertices: about 80 such at a Ruinspires entry tripped the tree guard at full room), a body joining it grows it to the
// bodies' room in one step, and a body's own batch is made at that room as before
{
  const { plain, batch, body, batches } = rig();
  const warm = body(plain[0], 1, 3);
  assert.equal(batch.adopt(warm, true), true);
  // the room as allocated: the batch geometry's vertex count (what three uploads), and its instance room
  const room = (b) => b.geometry.getAttribute('position').count;
  const w = batches()[0];
  assert.ok(room(w) === 1024 && w.maxInstanceCount === 8, `a warm's batch at the floor: ${room(w)} vertices, ${w.maxInstanceCount} instances`);
  clean(batch, 'a warm caster in step');
  const grows0 = batch.stats().grows;
  const real = body(plain[0], 2, 2000);
  assert.equal(batch.adopt(real), true);
  assert.ok(batches().length === 1 && batches()[0] === w, 'a body of the same key joins the warm\'s batch');
  assert.ok(room(w) >= 65536, `the warm's batch grown to the bodies' room at once: ${room(w)}`);
  assert.equal(batch.stats().grows - grows0, 1, 'one grow, not a doubling a step');
  clean(batch, 'a body in a warm\'s batch in step');
  const other = body(plain[1], 3, 36);
  assert.equal(batch.adopt(other), true);
  const o = batches().find((b) => b !== w);
  assert.ok(room(o) === 65536 && o.maxInstanceCount === 256, `a body's own batch at the bodies' room: ${room(o)}, ${o.maxInstanceCount}`);
  batch.reset();
}

console.log('fractureBatch: adoption, sync of every change, planted desyncs caught, bounded churn, reset, a warm caster\'s batch at the floor');
