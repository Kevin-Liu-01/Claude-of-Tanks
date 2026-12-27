// Receipt for sharedVertices.ts and propsSurfacePrograms.ts (props-291): the merged town draws the same triangles from
// fewer vertices, a write in battle shows on every triangle, and the structures' recipes are one program.
//
//   node src/world/sharedVertices.selftest.mjs
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { SHARE_WINDOW, sharePropsVertices, shareVertices } from './sharedVertices.ts';
import { createPropCrushPresentation } from './propCrushPresentation.ts';
import { alignPoolLayout, applyPlainGrime, applySharedGrime, isGrimeRecipe, whitenPool } from './propsSurfacePrograms.ts';
import { clutterLodDefaults, CLUTTER_LOD_ATTRIBUTE } from './maps/clutterKit.ts';

const run = (geometry) => { const steps = shareVertices(geometry); let step = steps.next(); while (!step.done) step = steps.next(); return step.value; };
/** Boxes and cylinders merged as the buckets are: soup, a tag a structure, a normal and a colour a corner. */
function soup(pieces = 60) {
  const lists = { position: [], normal: [], uv: [], color: [], aDamage: [] };
  for (let p = 0; p < pieces; p++) {
    const g = (p % 2 ? new THREE.CylinderGeometry(1, 1, 3, 12) : new THREE.BoxGeometry(2, 3, 2)).toNonIndexed().translate(p * 5, 0, 0);
    for (const name of ['position', 'normal', 'uv']) lists[name].push(...g.getAttribute(name).array);
    for (let i = 0; i < g.getAttribute('position').count; i++) { lists.color.push(0.5, p / pieces, 0.25); lists.aDamage.push((p >> 1) + 1); }
  }
  const out = new THREE.BufferGeometry();
  for (const [name, size] of [['position', 3], ['normal', 3], ['uv', 2], ['color', 3]]) out.setAttribute(name, new THREE.Float32BufferAttribute(lists[name], size));
  out.setAttribute('aDamage', new THREE.BufferAttribute(new Uint16Array(lists.aDamage), 1));
  return out;
}
/** Every slot whose vertex differs from the soup's own at that place, in any attribute. */
function strays(geometry) {
  let wrong = 0;
  for (let i = 0; i < geometry.index.count; i++) {
    const j = geometry.index.getX(i);
    for (const a of Object.values(geometry.attributes)) for (let k = 0; k < a.itemSize; k++) if (!Object.is(a.array[i * a.itemSize + k], a.array[j * a.itemSize + k])) { wrong++; k = 9; }
  }
  return wrong;
}

// the same triangles from fewer vertices
{
  const g = soup(), before = Object.fromEntries(Object.entries(g.attributes).map(([k, a]) => [k, a.array.slice()]));
  assert.equal(run(g), true);
  const n = g.getAttribute('position').count, drawn = new Set(g.index.array).size;
  assert.equal(g.index.count, n, 'a slot a vertex: a span of vertices is the same span of slots');
  assert.ok(drawn < n * 0.72, `the copies are skipped (${drawn} of ${n})`);
  assert.equal(strays(g), 0, 'every slot draws a vertex equal to its own in every attribute');
  for (const [k, a] of Object.entries(before)) assert.deepEqual(g.getAttribute(k).array, a, `${k} is untouched`);
  for (let i = 0; i < n; i++) { const j = g.index.getX(i); assert.ok(j <= i && i - j <= SHARE_WINDOW, 'within the window, never ahead'); }
  // the tag is compared like the rest: no slot crosses into another structure
  const tag = g.getAttribute('aDamage');
  for (let i = 0; i < n; i++) assert.equal(tag.getX(g.index.getX(i)), tag.getX(i));
  // a planted stray is seen (the check can fail)
  g.index.setX(100, 0); assert.ok(strays(g) > 0, 'the comparison sees a wrong slot');
}

// a write in battle: by range, by several, and whole
for (const mode of ['range', 'edge', 'two attributes', 'whole']) {
  const g = soup(); run(g);
  const position = g.getAttribute('position'), normal = g.getAttribute('normal'), index = g.index, version = index.version;
  const [first, count] = mode === 'edge' ? [37, 5] : [400, 90];
  for (let i = first; i < first + count; i++) position.setY(i, position.getY(i) - 0.01 * i);
  assert.ok(strays(g) > 0, 'control: unreleased, a write leaves triangles on the old corners');
  const uploads = position.version;
  if (mode !== 'whole') position.addUpdateRange(first * 3, count * 3);
  position.needsUpdate = true;
  if (mode === 'two attributes') { for (let i = first; i < first + count; i++) normal.setX(i, 0.1 * i); normal.addUpdateRange(first * 3, count * 3); normal.needsUpdate = true; }
  assert.equal(position.version, uploads + 1, 'the write still uploads');
  assert.equal(strays(g), 0, `${mode}: every triangle follows the write`);
  assert.ok(index.version > version, 'the released slots upload');
  if (mode === 'whole') { assert.ok(index.array.every((slot, i) => slot === i)); continue; }
  const lo = Math.min(...index.updateRanges.map((r) => r.start)), hi = Math.max(...index.updateRanges.map((r) => r.start + r.count));
  assert.ok(lo === first && hi === first + count + SHARE_WINDOW, 'only the written slots and the window past them');
  assert.ok(new Set(index.array).size < index.count * 0.75, 'the rest still shares');
}

// what it leaves alone
{
  for (const batches of [false, true]) {
    const group = new THREE.Group(), batch = new THREE.BatchedMesh(1, 6000, 0, new THREE.MeshBasicMaterial()), part = soup(20);
    batch.name = 'props-bucket-wall-batch'; part.deleteAttribute('aDamage'); batch.addInstance(batch.addGeometry(part)); group.add(batch);
    [...sharePropsVertices(group, batches)];
    assert.equal(batch.geometry.index !== null, batches, 'the batches only where the caller says (flat varyings: a rewritten index a part)');
  }
  const one = soup(), two = new THREE.BufferGeometry(); for (const [k, a] of Object.entries(one.attributes)) two.setAttribute(k, a);
  assert.equal(run(one), true); assert.equal(run(two), false, 'streams another geometry shares by already');
  assert.equal(run(new THREE.BoxGeometry()), false, 'an indexed geometry');
  assert.equal(run(soup(4)), false, 'a small one');
  const nan = soup(); nan.getAttribute('normal').array.fill(NaN, 0, 9); nan.getAttribute('position').array.fill(-0, 0, 3);
  run(nan); assert.equal(strays(nan), 0, 'compared bit for bit');
}

// a pool: its per-copy stream is no vertex's, and a copy run over is crushed as it was from the soup
{
  const pressed = (share) => {
    const group = new THREE.Group(), geometry = soup(12).translate(-27, 1.5, 0).scale(0.07, 0.5, 1); geometry.deleteAttribute('aDamage');
    const imI = new THREE.InstancedMesh(geometry, new THREE.MeshStandardMaterial(), 1); imI.name = 'destructible-crate'; imI.setMatrixAt(0, new THREE.Matrix4());
    geometry.setAttribute('aActive', new THREE.InstancedBufferAttribute(new Float32Array([1]), 1)); group.add(imI);
    if (share) { [...sharePropsVertices(group, false)]; assert.ok(new Set(geometry.index.array).size < geometry.index.count * 0.72, 'the pool shares'); }
    const record = { kind: 'crate', x: 0, y: 0, z: 0, r: 2, slot: 0, state: 0 }, pool = { mats4: [new THREE.Matrix4()], imI, imB: null };
    const press = createPropCrushPresentation({ group, records: [record], poolOf: () => pool, near: (a, b, c, d, out) => { out.length = 0; out.push(0); return out; }, eligible: () => true, burns: () => false, onBurn() {} });
    for (let z = -6; z < 6; z += 0.1) { press.pressHull(0.4, z, 0, 3, 1.5); press.step(1 / 60); }
    for (let i = 0; i < 40; i++) press.step(1 / 60);
    const copy = group.children.find((m) => m.name === 'crush-crate').geometry;
    assert.ok(copy.index === null, 'the copy is its own soup');
    return ['position', 'normal'].map((name) => copy.getAttribute(name).array.slice());
  };
  const was = soup(12).translate(-27, 1.5, 0).scale(0.07, 0.5, 1).getAttribute('position').array, [plain, shared] = [pressed(false), pressed(true)];
  assert.notDeepEqual(plain[0], was, 'the press moved it'); assert.deepEqual(shared, plain, 'crushed the same');
}

// the recipes: one source, the difference in the uniforms, and nothing else in the family's way
{
  const compile = (hook) => { const s = { uniforms: {}, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader }; hook(s); return s; };
  const grime = new THREE.Texture();
  const [plain, tile, wall, render] = ['grime', 'tile', 'wall', 'render'].map((recipe) => compile((s) => applySharedGrime(s, grime, false, recipe)));
  for (const other of [tile, wall, render]) {
    assert.equal(other.vertexShader, plain.vertexShader); assert.equal(other.fragmentShader, plain.fragmentShader);
    assert.deepEqual(Object.keys(other.uniforms).sort(), Object.keys(plain.uniforms).sort());
  }
  assert.deepEqual([plain, tile, wall, render].map((s) => [s.uniforms.uPropsRecipe.value, s.uniforms.uPropsLodBias.value]), [[0, 0], [0, 0.5], [1, 0], [2, 0]]);
  for (const [print, uv] of [['map', 'vMapUv'], ['normalMap', 'vNormalMapUv'], ['roughnessMap', 'vRoughnessMapUv'], ['aoMap', 'vAoMapUv']]) {
    assert.ok(plain.fragmentShader.includes(`texture2D( ${print}, ${uv}, uPropsLodBias )`), `the ${print} print reads with the bias`);
  }
  assert.ok(!/varying vec2 v(?:Normal|Ao|Roughness)MapUv/.test(plain.fragmentShader) && !plain.vertexShader.includes('uv_vertex'), 'one UV varying carries the four');
  assert.ok(!compile((s) => applyPlainGrime(s, grime, false)).fragmentShader.includes('uPropsRecipe'), 'the other hooks build on the plain grime alone');
  assert.ok(isGrimeRecipe('wall') && !isGrimeRecipe('plain') && !isGrimeRecipe('toString'));
}

// a pool joins its family's layout and draws as it did
{
  const material = new THREE.MeshStandardMaterial({ map: new THREE.Texture(), vertexColors: true });
  const pool = new THREE.InstancedMesh(soup(2), material, 3); alignPoolLayout(pool);
  assert.ok(pool.instanceColor.array.length === 9 && pool.instanceColor.array.every((v) => v === 1), 'a white tint');
  pool.setColorAt(1, new THREE.Color(0.5, 0.25, 0.125)); const tint = pool.instanceColor; alignPoolLayout(pool);
  assert.ok(pool.instanceColor === tint, 'a pool with a tint keeps it');
  const baked = new THREE.MeshStandardMaterial({ vertexColors: true }); clutterLodDefaults(baked);
  const clutter = new THREE.InstancedMesh(soup(2), baked, 1); alignPoolLayout(clutter);
  assert.ok(clutter.instanceColor === null, 'an unprinted pool takes no tint (none of its family has one)');
  assert.ok(clutter.geometry.getAttribute(CLUTTER_LOD_ATTRIBUTE).array.every((v) => v === 0), 'untagged: drawn at every distance');
  const bare = soup(2); bare.deleteAttribute('color');
  assert.equal(whitenPool(bare, new THREE.MeshStandardMaterial({ map: new THREE.Texture() })), true);
  assert.ok(bare.getAttribute('color').array.every((v) => v === 1));
  assert.equal(whitenPool(soup(2), new THREE.MeshStandardMaterial({ map: new THREE.Texture() })), false, 'colours a material ignores stay ignored');
}
console.log('sharedVertices: the same triangles from fewer vertices, writes followed; the structures\' recipes one program; pools aligned');
