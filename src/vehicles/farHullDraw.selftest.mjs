// One draw per far hull (far-hull-273, farHullDraw.ts): past FAR_LOD_ENTER_M a battle build draws its far LOD's stand-ins,
// its far running gear and every live draw one program can carry as one mesh in a copy of its own armour paint. Held here:
// - at 200 m one far hull draw shows; the stand-ins and gear it carries hide, the live draws it carries park, and what it
//   leaves out keeps its own draw, each counted by reason; the colour draws fall well under the far LOD's own;
// - the switch (?farHullDraw=0, window.__FAR_HULL_DEBUG): off, the far LOD draws exactly as it did; on again, the one draw;
// - a live piece's edit is copied in (the merged vertices are the piece's own in its owner's frame), a hidden piece is
//   flagged in its record, and every owner index fits the uniform array;
// - (274) a paint that is a night lens (a searchlight in its mesh) still carries; its copy skips the mask;
// - the program: the far material's whole compile chain then the patch run over three's physical sources without a
//   miss, the vertex stage reads the owner's frame for every model matrix, the vehicle switches become branches, the
//   records drive the paint, roughness, metalness, normal scale, sky light and armour-paint mode;
// - back near, the build draws what the identity build draws (farLod.selftest holds the rest of the near law);
// - (battle-growth-281) the vehicle's dispose ends the draw as it is then: its rebuilt geometry, material and records.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import * as THREE from 'three';
import { installCanvasFixture } from './canvasFixture.test-support.mjs';
import { betweenBuilds } from '../../tools/build-loop-yield.mjs';
import { readFileSync } from 'node:fs';
import { holdsWithin } from '../../tools/receipt-wait.mjs';

// (279, far-hull-279-fb) The vehicle switches: every define materials.ts copies with a vehicle material
// (VEHICLE_SHADER_SWITCHES, read from its text) is one the far program expresses from a piece's record (farHullDraw.ts
// SWITCHES) or one that only changes how a map is sampled, which the far draw replaces with the map's mean. farHullDraw.ts
// names no switch of the second kind (a shader-text region sets it: tools/changed-only/shader-text.mjs), so this list
// is where a new switch is classified, or this receipt fails.
const SAMPLING_ONLY = new Map([['COT_RUBBER_TILES', 'the rubber\'s broken-up tile (materials.ts RUBBER_TILES_GLSL): it re-samples the maps']]);
const listed = (file, name) => {
  const text = readFileSync(new URL(file, import.meta.url), 'utf8');
  const body = text.match(new RegExp(`const ${name} = \\[([\\s\\S]*?)\\] as const`))?.[1];
  assert.ok(body, `${file}: ${name} found`);
  return (body.replace(/\/\/.*$/gm, '').match(/'(COT_[A-Z0-9_]+)'/g) ?? []).map((q) => q.slice(1, -1));
};
const VEHICLE_SWITCHES = listed('./materials.ts', 'VEHICLE_SHADER_SWITCHES');
const EXPRESSED = listed('./farHullDraw.ts', 'SWITCHES');
assert.deepEqual([...VEHICLE_SWITCHES].sort(), [...EXPRESSED, ...SAMPLING_ONLY.keys()].sort(),
  'every vehicle switch is expressed by the far program or listed here as sampling only');

const restoreCanvas = installCanvasFixture();
const { createTank, ensureTankBuilder } = await import('./fleetFactory.ts');
const { getSpec } = await import('./specs.ts');
const { createTankState } = await import('../sim/movement.ts');
const { FAR_LOD_PARKED_LAYER, noteFarLodBuild } = await import('./farLod.ts');
const { FAR_HULL_MAX_PARTS, farHullDrawOf, setFarHullDrawEnabled } = await import('./farHullDraw.ts');

/** The colour draws a camera on layer 0 would make at `dist` (the visible chain, the LOD level the distance picks). */
function draws(visual, dist) {
  visual.root.updateMatrixWorld(true);
  const out = [];
  const visit = (o) => {
    if (!o.visible) return;
    if (o.isLOD) { let pick = o.levels[0]; for (const l of o.levels) if (dist >= l.distance) pick = l; if (pick) visit(pick.object); return; }
    if (o.isMesh && o.layers.isEnabled(0)) {
      const materials = Array.isArray(o.material) ? o.material : [o.material];
      const groups = Array.isArray(o.material) && o.geometry.groups.length ? o.geometry.groups.length : 1;
      if (materials.some((m) => m.visible && m.colorWrite !== false)) for (let g = 0; g < groups; g++) out.push(o);
    }
    for (const c of o.children) visit(c);
  };
  visit(visual.root);
  return out;
}
const camera = new THREE.PerspectiveCamera(55, 16 / 9, 0.1, 4000);
const build = (id) => createTank(id, null, { camoSeed: 7, quality: 'ai', geometryQuality: 'low', batchStatic: true,
  battleDetailLod: true, eraVisualBindingReceipt: false, staticDrawMerge: 'dual' });
const settle = async (visual, state, dist, frames = 2) => {
  for (let i = 0; i < frames; i++) { visual.syncFromState(state, 1 / 30, dist); await new Promise((r) => setTimeout(r, 20)); }
};
const settleFar = async (visual, state, dist = 200) => {
  // (the one draw builds in a later frame than the stand-ins, each when claimFarLodBuild lets it; arch-38: bounded by the
  // time this receipt had, tools/receipt-wait.mjs; each poll steps a frame)
  await holdsWithin(async () => { await settle(visual, state, dist, 1); return Boolean(visual.root.userData.farLod?.hullDraw); }, 30_000, { pollMs: 0 });
  return visual.root.userData.farLod;
};

const rows = [];
let samplingSeen = 0;
// (274) t80u: its paint carries a searchlight lens (the night mask), and still carries the draw
for (const id of ['m1a2_abrams_sepv3', 't90m', 't80u']) {
  await betweenBuilds(); // the last build is free to go (tools/build-loop-yield.mjs)
  noteFarLodBuild(0, 0);
  await ensureTankBuilder(id);
  const state = createTankState(getSpec(id), new THREE.Vector3(0, 0, 0), 0);
  const identity = build(id), dual = build(id);
  await settle(identity, state, 10);
  const info = await settleFar(dual, state);
  assert.ok(info, `${id}: the far LOD was built at 200 m`);
  assert.ok(info.hullDraw && !info.hullDraw.refusal, `${id}: the far hull draw was built (${JSON.stringify(info.hullDraw)})`);
  const mesh = dual.root.getObjectByName('farLodHullDraw');
  const builtGeometry = mesh?.geometry;
  assert.ok(mesh?.visible, `${id}: the one draw shows at 200 m`);
  const shown = draws(dual, 200);
  assert.ok(shown.includes(mesh), `${id}: it draws`);
  // what it carries hides (a stand-in, the gear) or parks (a live draw); what it leaves keeps its draw, counted
  const total = Object.values(info.hullDraw.fallbacks).reduce((sum, n) => sum + n, 0);
  assert.equal(info.hullDraw.left.length + Object.entries(info.hullDraw.fallbacks).filter(([k]) => k.startsWith('kind:'))
    .reduce((sum, [, n]) => sum + n, 0), total, `${id}: every fallback is counted by reason`);
  assert.ok(info.hullDraw.live > 0, `${id}: live draws are carried (${info.hullDraw.live})`);
  let parked = 0;
  dual.root.traverse((o) => { if (o.isMesh && o.layers.mask === 1 << FAR_LOD_PARKED_LAYER) parked++; });
  assert.ok(parked >= info.hullSources + info.gearParked + 1, `${id}: the carried live draws park too (${parked})`);
  // the switch: off draws the far LOD as it was, on again the one draw
  setFarHullDrawEnabled(false);
  const before = draws(dual, 200);
  assert.ok(!mesh.visible && before.length > shown.length, `${id}: off, the far LOD's own draws (${before.length} vs ${shown.length})`);
  assert.ok(before.some((o) => o.name === 'farLodHull') && before.some((o) => o.name === 'farLodRunningGear'), `${id}: off, the stand-ins and the gear`);
  setFarHullDrawEnabled(true);
  assert.equal(draws(dual, 200).length, shown.length, `${id}: on again, the same draws`);
  assert.ok(shown.length <= before.length / 3, `${id}: a third of the far LOD's draws or fewer (${before.length} -> ${shown.length})`);
  // the records: every owner fits the uniform array; the merged vertices are the pieces' own
  const piece = mesh.geometry.getAttribute('farPiece');
  let maxPiece = 0;
  for (let i = 0; i < piece.count; i++) maxPiece = Math.max(maxPiece, piece.getX(i));
  assert.ok(maxPiece + 1 === info.hullDraw.carried, `${id}: one record row a carried piece (${maxPiece + 1} / ${info.hullDraw.carried})`);
  // a live edit is copied in: move one vertex of a carried live draw and the merged vertex follows
  {
    const livePiece = farHullDrawOf(mesh).pieces.find((p) => p.live && !p.range && !p.deforming && p.geometry.getAttribute('position').count > 3);
    const live = livePiece?.object;
    assert.ok(live, `${id}: a live piece to edit`);
    {
      const p = live.geometry.getAttribute('position');
      // (a piece with a transform of its own is baked into its owner's frame)
      const target = new THREE.Vector3(p.getX(0) + 0.123, p.getY(0), p.getZ(0)).applyMatrix4(livePiece.baked ? live.matrix : new THREE.Matrix4());
      // (an edit rebuilds the draw: read its geometry after)
      const found = () => { const merged = mesh.geometry.getAttribute('position'); for (let i = 0; i < merged.count; i++) if (Math.abs(merged.getX(i) - target.x) < 1e-5 && Math.abs(merged.getY(i) - target.y) < 1e-5 && Math.abs(merged.getZ(i) - target.z) < 1e-5) return true; return false; };
      const was = p.getX(0);
      p.setX(0, p.getX(0) + 0.123); p.needsUpdate = true;
      await settle(dual, state, 200, 1);
      assert.ok(found(), `${id}: an edit of ${live.name} is taken in`);
      assert.ok(farHullDrawOf(mesh).rebuilds >= 1, `${id}: by one rebuild`);
      p.setX(0, was); p.needsUpdate = true;
      await settle(dual, state, 200, 1);
    }
  }
  // (draw-batching-287) a new pose of a deforming piece (a track band the gear left moved) is written into its own range
  // of the draw: the same geometry, no rebuild, that range alone uploaded
  {
    const band = farHullDrawOf(mesh).pieces.find((p) => p.deforming);
    assert.ok(band && /^gearTrackBand/.test(band.object.name), `${id}: the bands are carried as deforming pieces`);
    const p = band.object.geometry.getAttribute('position'), held = mesh.geometry, before = farHullDrawOf(mesh).rebuilds;
    const merged = held.getAttribute('position'), rows = held.getAttribute('farPiece'), row = farHullDrawOf(mesh).pieces.indexOf(band);
    let first = 0; while (rows.getX(first) !== row) first++;
    merged.clearUpdateRanges();
    const was = p.getY(5);
    p.setY(5, was + 0.05); p.needsUpdate = true;
    const posed = new THREE.Vector3().fromBufferAttribute(p, 5).applyMatrix4(band.baked ? band.object.matrix : new THREE.Matrix4());
    await settle(dual, state, 200, 1);
    assert.ok(mesh.geometry === held && farHullDrawOf(mesh).rebuilds === before, `${id}: a band's pose rebuilds nothing`);
    assert.ok(posed.distanceTo(new THREE.Vector3().fromBufferAttribute(merged, first + 5)) < 1e-6, `${id}: the pose is written vertex for vertex`);
    assert.deepEqual(merged.updateRanges, [{ start: first * 3, count: p.count * 3 }], `${id}: and its range alone uploaded`);
    p.setY(5, was); p.needsUpdate = true;
    await settle(dual, state, 200, 1);
  }
  // (279) the copy holds only three's and the registration's defines: none of the carrier's switches, so its defines are
  // the carrier's less the switches (what the far draw deleted before), and no piece is left over a switch
  {
    const own = Object.keys(mesh.material.defines ?? {});
    for (const name of VEHICLE_SWITCHES) assert.ok(!own.includes(name), `${id}: the far copy holds no ${name}`);
    let carrier = null;
    dual.root.traverse((o) => {
      if (carrier || o === mesh || !o.isMesh) return;
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) if (m.name === mesh.material.name && m.isMeshStandardMaterial === true) { carrier = m; break; }
    });
    assert.ok(carrier, `${id}: the carrier (${mesh.material.name}) is found on the visual`);
    assert.deepEqual(own.sort(), Object.keys(carrier.defines ?? {}).filter((k) => !VEHICLE_SWITCHES.includes(k)).sort(),
      `${id}: the far copy's defines are the carrier's less its switches`);
    assert.deepEqual(info.hullDraw.left.filter((name) => /\|define:/.test(name)), [], `${id}: no piece is left over a define`);
    let sampled = 0;
    dual.root.traverse((o) => { if (o.isMesh) for (const m of Array.isArray(o.material) ? o.material : [o.material]) for (const k of SAMPLING_ONLY.keys()) if (k in (m.defines ?? {})) sampled++; });
    samplingSeen += sampled;
  }
  // the program: the chain and the patch over three's physical sources
  {
    const shader = { uniforms: {}, vertexShader: THREE.ShaderLib.physical.vertexShader, fragmentShader: THREE.ShaderLib.physical.fragmentShader };
    mesh.material.onBeforeCompile(shader, null);
    // (as three compiles it: every chunk expanded, so a matrix a chunk reads is checked too)
    const expand = (t, d = 0) => d > 8 ? t : t.replace(/#include <(\w+)>/g, (w, n) => THREE.ShaderChunk[n] === undefined ? w : expand(THREE.ShaderChunk[n], d + 1));
    const vs = expand(shader.vertexShader), fs = expand(shader.fragmentShader);
    const body = vs.slice(vs.search(/void\s+main\s*\(\s*\)\s*\{/));
    assert.ok(/mat4 farModel = modelMatrix \* uFarParts/.test(body), `${id}: the owner's frame`);
    assert.equal(body.replace(/mat4 farModel = modelMatrix/, '').match(/\bmodelMatrix\b/g), null, `${id}: no model matrix but the owner's in the vertex stage`);
    assert.ok(!/\bmodelViewMatrix\b|\bnormalMatrix\b/.test(body), `${id}: the owner's model-view and normal matrices`);
    for (const token of ['mvPosition = farModelView * mvPosition', 'worldPosition = farModel * worldPosition', 'transformedNormal = farNormalMatrix * transformedNormal']) {
      assert.ok(body.includes(token), `${id}: three's chunks read the owner's frame (${token})`);
    }
    for (const name of ['COT_WHEEL_PAINT_READABILITY', 'COT_GEAR_CAVITY', 'COT_VEHICLE_FLOORLESS', 'COT_NO_FIELD_DUST']) {
      assert.ok(!fs.includes(name), `${id}: ${name} is a branch, not a define`);
    }
    for (const token of ['vFarSurfA.x )', 'roughness * vFarSurfA.y', 'metalness * vFarSurfA.z', 'normalScale * vFarSurfB.y',
      '#define uVehEnvScale vFarSurfA.w', 'farSwitch( 3 )', 'farWeaponDust', 'uFarNightEmissive[ farNight ]', 'nightEmissionTint']) assert.ok(fs.includes(token), `${id}: the fragment reads ${token}`);
    assert.ok(Array.isArray(shader.uniforms.uFarParts.value) && shader.uniforms.uFarParts.value.length === FAR_HULL_MAX_PARTS, `${id}: the owners' uniform`);
    // the branches balance (every brace the switches opened is closed)
    // (over the hooks' text before three's chunks: a chunk's #if branches may each open one function)
    const raw = shader.fragmentShader;
    const opened = (raw.match(/\{/g) ?? []).length, closed = (raw.match(/\}/g) ?? []).length;
    assert.equal(opened, closed, `${id}: the fragment's braces balance`);
    assert.equal((raw.match(/#if/g) ?? []).length, (raw.match(/#endif/g) ?? []).length, `${id}: every #if closes`);
    // a night lens that carries: its copy skips the mask (the lens lights in an emission slot), so no second night block
    assert.equal(mesh.material.userData.nightEmissionMask === true, false, `${id}: the copy is not a night-mask material`);
    assert.ok(!/attribute float nightEmissionMask/.test(shader.vertexShader), `${id}: the program declares no night mask attribute`);
    assert.equal((fs.match(/uniform vec3 nightEmissionWarm/g) ?? []).length, 1, `${id}: the night uniforms declared once`);
    if (id === 't80u') {
      assert.equal(mesh.material.name, 'cot:armor-paint', `${id}: the armour paint carries though it is a night lens`);
      assert.equal(mesh.material.userData.nightEmissionMask, false, `${id}: its copy skips the mask`);
    }
  }
  // the articulation: turn the turret's rig and the draw's owner matrix for it follows (the uniform the program reads)
  {
    const turret = farHullDrawOf(mesh).pieces.find((p) => /turret/i.test(p.owner.name))?.owner;
    assert.ok(turret, `${id}: a piece rides the turret`);
    const shader = { uniforms: {}, vertexShader: THREE.ShaderLib.physical.vertexShader, fragmentShader: THREE.ShaderLib.physical.fragmentShader };
    mesh.material.onBeforeCompile(shader, null);
    const was = turret.rotation.y;
    turret.rotation.y = was + 0.7;
    dual.root.updateMatrixWorld(true);
    mesh.onBeforeRender(null, null, camera, mesh.geometry, mesh.material, null);
    const expected = new THREE.Matrix4().copy(dual.root.matrixWorld).invert().multiply(turret.matrixWorld);
    const parts = shader.uniforms.uFarParts.value;
    assert.ok(parts.some((m) => m.elements.every((v, i) => Math.abs(v - expected.elements[i]) < 1e-6)), `${id}: the turret's owner matrix follows its turn`);
    turret.rotation.y = was;
    dual.root.updateMatrixWorld(true);
  }
  // back near: what the identity build draws
  await settle(dual, state, 10);
  // (every draw's geometry bytes, world matrix, materials and layers: the parked live draws are given back as they were)
  const sign = (o) => {
    const g = o.geometry, digest = createHash('sha256');
    for (const name of Object.keys(g.attributes).sort()) digest.update(name).update(Buffer.from(g.attributes[name].array.buffer, g.attributes[name].array.byteOffset, g.attributes[name].array.byteLength));
    if (g.index) digest.update(Buffer.from(g.index.array.buffer, g.index.array.byteOffset, g.index.array.byteLength));
    const materials = Array.isArray(o.material) ? o.material : [o.material];
    return `${o.name}|${digest.digest('hex').slice(0, 12)}|${o.matrixWorld.elements.map((v) => v.toFixed(5)).join(',')}|${materials.map((m) => m.name).join('+')}|${o.layers.mask}`;
  };
  assert.deepEqual(draws(dual, 10).map(sign), draws(identity, 10).map(sign), `${id}: back near, the identity build's draws to the byte`);
  rows.push(`${id}: far LOD ${before.length} draws -> ${shown.length} (carried ${info.hullDraw.carried} of ${info.hullDraw.of}, live ${info.hullDraw.live}, fallbacks ${JSON.stringify(info.hullDraw.fallbacks)})`);
  // (battle-growth-281) the vehicle ends its draw as the draw is then: a rebuild swapped the build's geometry for a new
  // one, and the vehicle's dispose ends that one, the draw's material and its records (the vehicle listed a snapshot of
  // the build's geometry, which the rebuild itself disposed: the swapped-in geometry had no owner, and three kept its
  // binding state, a VAO and its attribute buffers, for the page's life). The rebuild above is the case's precondition.
  const ended = new Set();
  const current = mesh.geometry, ownMaterial = mesh.material, records = farHullDrawOf(mesh).textures;
  assert.ok(farHullDrawOf(mesh).rebuilds >= 1 && current !== builtGeometry, `${id}: the draw holds a rebuilt geometry`);
  for (const resource of [current, ownMaterial, ...records]) resource.addEventListener('dispose', () => ended.add(resource));
  identity.dispose(); dual.dispose();
  assert.ok(ended.has(current), `${id}: the vehicle's dispose ends the geometry its far hull draw holds then (a rebuilt one)`);
  assert.ok(ended.has(ownMaterial) && records.every((t) => ended.has(t)), `${id}: and the draw's material and records`);
  rows.push(`${id}: dispose ends the rebuilt far hull geometry`);
}
// (draw-batching-287) the near hull draw: from NEAR_HULL_ENTER_M to the far LOD the parts the hull's own paint can express
// draw as one, each texture its own; the rest keep their draws; what it carries casts as before. Held here too: the views
// that swap a merged draw's material (the thermal sight, a mode's skin) take its pieces' frames.
{
  const { NEAR_HULL_ENTER_M, NEAR_HULL_RETURN_M } = await import('./farLod.ts');
  const { SHADOW_ONLY_LAYER } = await import('../engine/renderLayers.ts');
  const { programVariantOrigin } = await import('../engine/programVariants.ts');
  const { createThermalVehicles, heatPartOf } = await import('../engine/thermalVehicles.ts');
  const { clearJuggernautVisual, syncTankEnergyVisual } = await import('../game/juggernautVisual.ts');
  const { isImpactDecalSkin } = await import('../fx/impactDecals.ts');
  const id = 't90m';
  await betweenBuilds();
  const state = createTankState(getSpec(id), new THREE.Vector3(0, 0, 0), 0), visual = build(id), root = visual.root;
  new THREE.Group().add(root); // (the thermal sight heats a vehicle that stands in a scene)
  const nearest = (d) => settle(visual, state, d, 1);
  await nearest(10);
  const detail = draws(visual, 10).length;
  await nearest(NEAR_HULL_ENTER_M + 20);
  await holdsWithin(async () => { await nearest(NEAR_HULL_ENTER_M + 20); return Boolean(root.userData.nearHullDraw); }, 30_000, { pollMs: 0 });
  await nearest(NEAR_HULL_ENTER_M + 20);
  const mesh = root.getObjectByName('nearHullDraw'), draw = farHullDrawOf(mesh);
  assert.ok(mesh.visible && draws(visual, 50).includes(mesh), 'the near hull draw shows at 50 m');
  const merged = draws(visual, 50).length;
  assert.ok(merged <= detail * 0.65, `a third of the draws gone (${detail} -> ${merged})`);
  const carrier = draw.pieces.map((p) => programVariantOrigin(p.material)).find((m) => m.map && m.isMeshPhysicalMaterial);
  for (const { object, material } of draw.pieces) {
    const m = programVariantOrigin(material);
    for (const slot of ['map', 'normalMap', 'roughnessMap']) assert.ok(!m[slot] || m[slot] === carrier[slot], `${object.name}: its ${slot} is the carrier's own, never a mean`);
    assert.ok(!m.metalnessMap && !m.userData.weaponWear, `${object.name}: no weapon finish`);
    assert.equal(object.layers.mask, 1 << SHADOW_ONLY_LAYER, `${object.name}: off the camera's layer, still on the shadows'`);
  }
  assert.equal(mesh.castShadow, false, 'the parts cast, not the draw');
  // the switch, and the band
  const { setNearHullDrawEnabled } = await import('./farHullDraw.ts');
  setNearHullDrawEnabled(false);
  assert.ok(!mesh.visible && draws(visual, 50).length > merged, 'the switch gives every part its draw');
  setNearHullDrawEnabled(true);
  assert.equal(draws(visual, 50).length, merged);
  // a mark still seats on a carried part, never on the merged draw
  assert.equal(isImpactDecalSkin(root, mesh), false, 'no mark seats on the merged draw');
  assert.equal(isImpactDecalSkin(root, draw.pieces[0].object), true, 'a carried part still takes one');
  // the thermal sight: the draw's stand-in moves each piece by its owner and heats it by its own part
  {
    const heat = createThermalVehicles();
    heat.begin([{ team: 'enemy', visual: { root }, combat: {} }], true, 'ally');
    const shader = { uniforms: {}, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader };
    mesh.material.onBeforeCompile(shader, null);
    assert.equal(mesh.material.customProgramCacheKey(), 'thermal-vehicle-v3|pieces');
    assert.ok(/transformed = \( pieceFrame\(\) \* vec4\( transformed, 1\.0 \) \)\.xyz;/.test(shader.vertexShader)
      && /objectNormal = mat3\( pieceFrame\(\) \) \* objectNormal;/.test(shader.vertexShader), 'the heat reads the pieces\' frames');
    assert.ok(!/uHeatPart/.test(shader.fragmentShader) && /vPieceHeat > 1\.5/.test(shader.fragmentShader), 'and their own parts');
    const records = shader.uniforms.uFarRecords.value.image.data;
    draw.pieces.forEach((piece, row) => assert.equal(records[row * 24 + 7] >> 4, heatPartOf(piece.object, root), `${piece.object.name}: its heat part`));
    assert.ok(draw.pieces.some((p) => heatPartOf(p.object, root) === 2), 'a gun piece among them');
    heat.end();
    // a draw built after the sight's first look is hot too
    const late = createThermalVehicles(), actors = [{ team: 'enemy', visual: { root }, combat: {} }];
    late.begin(actors, true, 'ally'); late.end();
    visual.prepareFarLod();
    await holdsWithin(async () => { await nearest(200); return Boolean(root.userData.farLod?.hullDraw); }, 30_000, { pollMs: 0 });
    const far = root.getObjectByName('farLodHullDraw'), paint = far.material;
    late.begin(actors, true, 'ally');
    assert.ok(far.material !== paint, 'the far draw built since is listed');
    late.end();
    assert.ok(far.material === paint, 'and given its paint back');
  }
  await nearest(NEAR_HULL_ENTER_M + 20);
  // a mode's skin over the draw writes its pattern in the pieces' frames
  syncTankEnergyVisual(root, getSpec(id).dims, 1.12, 100, 100, 0);
  {
    const shader = { uniforms: {}, vertexShader: THREE.ShaderLib.physical.vertexShader, fragmentShader: THREE.ShaderLib.physical.fragmentShader };
    mesh.material.onBeforeCompile(shader, null);
    assert.match(shader.vertexShader, /vJuggernautPosition = \(juggernautRootInverse \* farModel \* vec4\(transformed, 1\.0\)\)\.xyz;/);
  }
  clearJuggernautVisual(root);
  // an edited part goes back to its own draw; nothing is rebuilt
  const edited = draw.pieces[0].object, geometry = mesh.geometry;
  edited.geometry.getAttribute('position').needsUpdate = true;
  await nearest(NEAR_HULL_ENTER_M + 20);
  assert.ok(draw.evicted === 1 && draw.rebuilds === 0 && mesh.geometry === geometry, 'an edit rebuilds nothing');
  assert.equal(edited.layers.mask, 1, 'the edited part draws itself');
  mesh.onBeforeRender(null, null, camera, mesh.geometry, mesh.material, null);
  draw.pieces.forEach((piece, row) => assert.equal(draw.textures[0].image.data[row * 24 + 13], piece.object === edited ? 0 : piece.object.visible ? 1 : 0, `${piece.object.name}: shown once`));
  // nearer, a wreck, an inspection view: every part its own
  for (const [what, act] of [['nearer', () => nearest(NEAR_HULL_RETURN_M - 1)], ['no distance', () => nearest(undefined)],
    ['far', () => nearest(200)], ['a wreck', async () => { visual.setDestroyed({ ageS: 30 }); await nearest(50); }]]) {
    await nearest(NEAR_HULL_ENTER_M + 20);
    assert.ok(mesh.visible);
    await act();
    assert.ok(!mesh.visible, `${what}: no near hull draw`);
    if (what !== 'far') for (const { object } of draw.pieces) assert.notEqual(object.layers.mask, 1 << SHADOW_ONLY_LAYER, `${what}: ${object.name} is given back`);
  }
  visual.dispose();
  rows.push(`near hull draw: ${id} ${detail} draws -> ${merged} at 50 m, ${draw.pieces.length} parts in one, thermal, skin and marks kept`);
}
// (279) a sampling-only switch was on these visuals' materials, and no piece was left over a define: the loose rule ran
assert.ok(samplingSeen > 0, `a sampling-only switch was met (${samplingSeen} materials)`);

// (far-hull-278) the battle law: every vehicle that shows the full far LOD ends up with its one draw built or a stated
// refusal, and the gear stage (90-180 m) is not the far LOD. The census is the one tools/frame-thread-cpu.mjs and
// tools/far-hull-truth.mjs read in the page (it counted the gear stage as far, so 3 frozen allies in the band read as far
// tanks with no draw). Six vehicles share the one-build-at-a-time claim: three start in the gear band and drive out past
// 180 m, one goes near and out again, one syncs on the off-screen cadence (every 4th frame). The control: with the build
// switched off the census must report the full-far vehicles as missing (the receipt can fail).
{
  const { farLodCensus } = await import('../../tools/far-poses.mjs');
  const ids = ['c1_ariete', 'olifant_mk1', 'type59', 't90m', 'kv2', 'leo2a6'];
  const fleet = [];
  for (const id of ids) {
    await betweenBuilds(); // the last build is free to go (tools/build-loop-yield.mjs)
    await ensureTankBuilder(id);
    fleet.push({ id, visual: build(id), state: createTankState(getSpec(id), new THREE.Vector3(0, 0, 0), 0) });
  }
  const census = () => farLodCensus(fleet.map((v) => v.visual.root));
  let frame = 0;
  const step = async (distOf) => {
    frame++;
    for (const [i, v] of fleet.entries()) if (i !== 5 || frame % 4 === 0) v.visual.syncFromState(v.state, 1 / 30, distOf(v.id, i));
    await new Promise((r) => setTimeout(r, 20));
  };
  const until = async (distOf, done, label) => {
    let c;
    // (arch-38) bounded by the time this receipt had (tools/receipt-wait.mjs); each poll steps the battle
    await holdsWithin(async () => { await step(distOf); c = census(); return done(c); }, 30_000, { pollMs: 0 });
    assert.ok(done(c), `battle: ${label} (${JSON.stringify({ far: c.far, gear: c.gear, built: c.built, refused: c.refused, missing: c.missing })})`);
    return c;
  };
  // the band: three in the gear stage (120 m), three past the far LOD (250 m)
  const band = (id, i) => (i < 3 ? 120 : 250);
  let c = await until(band, (x) => x.gear === 3 && x.far === 3 && x.missing.length === 0, 'three in the gear stage, three far and built');
  assert.equal(c.records.filter((r) => r.stage === 'gear').map((r) => r.name).join(), 'tank_c1_ariete,tank_olifant_mk1,tank_type59',
    'battle: the gear stage is not the far LOD');
  // the control: the build off, the band drives out; the census sees them far and missing
  setFarHullDrawEnabled(false);
  const out = (id, i) => (i === 4 ? 50 : 230);
  c = await until(out, (x) => x.far === 5 && x.gear === 0, 'control: the band past 180 m');
  assert.deepEqual(c.missing, ['tank_c1_ariete', 'tank_olifant_mk1', 'tank_type59'], 'control: with no build the census reports them missing');
  setFarHullDrawEnabled(true);
  c = await until(out, (x) => x.far === 5 && x.missing.length === 0, 'every far vehicle built or refused');
  c = await until((id, i) => 230, (x) => x.far === 6 && x.missing.length === 0, 'back out again, built or refused');
  assert.equal(c.built + c.refused, 6, 'battle: six far, six with a record');
  rows.push(`battle: 6 vehicles, ${c.built} built, ${c.refused} refused, 0 missing; gear stage 3 counted apart; control (build off) 3 missing`);
  for (const v of fleet) v.visual.dispose();
}
restoreCanvas();
console.log(`farHullDraw.selftest: ${rows.join('; ')}`);
