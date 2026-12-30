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
// - (pipelines-292) a whole near hull draw: from the lens to the far LOD, every level of detail and the wheels in it;
// - (battle-growth-281) the vehicle's dispose ends the draw as it is then: its rebuilt geometry, material and records.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import * as THREE from 'three';
import { installCanvasFixture } from './canvasFixture.test-support.mjs';
import { betweenBuilds } from '../../tools/build-loop-yield.mjs';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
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
const { FAR_HULL_MAX_PARTS, RECORD_TEXELS, farHullDrawOf, setFarHullDrawEnabled } = await import('./farHullDraw.ts');
const { useBattleHullDraws } = await import('./battleHullDraws.ts');
const { giveHullDraws, hullDraws, wholeNearDraws, withWholeNearDraw } = await import('./hullDraws.ts');
const { staticImportClosure } = await import('../../tools/static-import-closure.mjs');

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
const build = (id, geometryQuality = 'low') => createTank(id, null, { camoSeed: 7, quality: 'ai', geometryQuality, batchStatic: true,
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

/** Step a vehicle at 10 m until its near draw shows (built a slice a frame); its draws then. */
const settleNear = async (visual, state) => {
  const near = () => draws(visual, 10).some((mesh) => mesh.name === 'nearHullDraw');
  await holdsWithin(async () => { await settle(visual, state, 10, 1); return near(); }, 30_000, { pollMs: 0 });
  assert.ok(near(), 'the near draw shows');
  return draws(visual, 10);
};

const rows = [];
let samplingSeen = 0;
// (pipelines-292) the merged draws are the battle's (hullDraws.ts): no page that only builds a vehicle loads their code, the battle's
// presentation gives them, and until then a vehicle draws its parts and its far LOD's stand-ins; one built before takes them after
{
  const root = fileURLToPath(new URL('../../', import.meta.url));
  const reached = (entry) => [...staticImportClosure(entry, { root }).keys()].map(String);
  const holds = (files, name) => files.some((file) => file.endsWith(`src/vehicles/${name}.ts`));
  const factory = reached('src/vehicles/fleetFactory.ts'), battle = reached('src/game/battlePresentationRuntime.ts');
  assert.ok(holds(factory, 'tankFactoryCore'), 'the closure reaches the factory');
  for (const name of ['farHullDraw', 'nearHullDraw', 'hullTextureLayers']) {
    assert.ok(!holds(factory, name), `the factory does not import ${name}`);
    assert.ok(holds(battle, name), `the battle's presentation does`);
  }
  assert.equal(hullDraws(), null, 'nobody gave the draws yet');
  await ensureTankBuilder('t90m');
  noteFarLodBuild(0, 0);
  const visual = build('t90m'), state = createTankState(getSpec('t90m'), new THREE.Vector3(0, 0, 0), 0);
  await holdsWithin(async () => { await settle(visual, state, 200, 1); return Boolean(visual.root.userData.farLod); }, 30_000, { pollMs: 0 });
  await settle(visual, state, 200, 4);
  assert.ok(draws(visual, 200).some((mesh) => mesh.name === 'farLodHull') && !visual.root.getObjectByName('farLodHullDraw'), 'no draws given: the stand-ins at 200 m');
  await settle(visual, state, 10);
  const parts = draws(visual, 10);
  assert.ok(!parts.some((mesh) => mesh.name === 'nearHullDraw'), 'no draws given: the parts at 10 m');
  assert.equal(visual.asParts(() => 7), 7, 'no draws given: a clone reads the parts');
  useBattleHullDraws();
  assert.ok((await settleNear(visual, state)).length < parts.length, 'given: it shows, on a vehicle built before');
  assert.ok((await settleFar(visual, state)).hullDraw.carried > 0, 'given: the one far draw too');
  visual.dispose();
  // control: taken away again, a new vehicle has none
  giveHullDraws(null);
  const bare = build('t90m');
  await settle(bare, state, 10, 60);
  assert.ok(!bare.root.getObjectByName('nearHullDraw'), 'control: taken away, none');
  bare.dispose();
  useBattleHullDraws();
}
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
  // the rubber's broken tile, read from layers, is materials.ts's own to the letter
  {
    const tile = (file, name) => {
      const text = readFileSync(new URL(file, import.meta.url), 'utf8'), at = text.indexOf('float cotRbHash('), end = text.indexOf('}', text.indexOf(`vec4 ${name}(`, at));
      assert.ok(at > 0 && end > at, `${file}: ${name}`);
      return text.slice(at, end);
    };
    const own = tile('./materials.ts', 'cotRubberTexture'), layered = tile('./farHullDraw.ts', 'cotRubberLayer');
    assert.equal(layered.replace('cotRubberLayer( float layer,', 'cotRubberTexture( sampler2D t,').replace(/texture\( uHullData, vec3\( (\w+), layer \)/g, 'texture( t, $1'), own, 'the layered tile');
  }
  const { SHADOW_ONLY_LAYER } = await import('../engine/renderLayers.ts');
  const { programVariantOrigin } = await import('../engine/programVariants.ts');
  const { createThermalVehicles, heatPartOf } = await import('../engine/thermalVehicles.ts');
  const { clearJuggernautVisual, syncTankEnergyVisual } = await import('../game/juggernautVisual.ts');
  const { isImpactDecalSkin } = await import('../fx/impactDecals.ts');
  const { pieceFramesOf } = await import('../engine/pieceFrames.ts');
  const { setWholeNearHull } = await import('./farHullDraw.ts');
  setWholeNearHull('0'); // (the prototype draws a whole one, held below)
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
    assert.equal(mesh.material.customProgramCacheKey(), `thermal-vehicle-v3|pieces${pieceFramesOf(mesh).maxParts}`);
    assert.ok(/transformed = \( pieceFrame\(\) \* vec4\( transformed, 1\.0 \) \)\.xyz;/.test(shader.vertexShader)
      && /objectNormal = mat3\( pieceFrame\(\) \) \* objectNormal;/.test(shader.vertexShader), 'the heat reads the pieces\' frames');
    assert.ok(!/uHeatPart/.test(shader.fragmentShader) && /vPieceHeat > 1\.5/.test(shader.fragmentShader), 'and their own parts');
    const records = shader.uniforms.uFarRecords.value.image.data;
    draw.pieces.forEach((piece, row) => assert.equal((records[row * RECORD_TEXELS * 4 + 7] >> 4) & 3, heatPartOf(piece.object, root), `${piece.object.name}: its heat part`));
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
  draw.pieces.forEach((piece, row) => assert.equal(draw.textures[0].image.data[row * RECORD_TEXELS * 4 + 13], piece.object === edited ? 0 : piece.object.visible ? 1 : 0, `${piece.object.name}: shown once`));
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
  setWholeNearHull(null);
  rows.push(`near hull draw: ${id} ${detail} draws -> ${merged} at 50 m, ${draw.pieces.length} parts in one, thermal, skin and marks kept`);
}
// (pipelines-292) the shared layers: a map's own texels, repeated to the layer's size, one layer an image, freed by its last user
{
  const { hullColorArray, hullDataArray, layerable, leaseLayer } = await import('./hullTextureLayers.ts');
  const map = (side, srgb, alpha = 255) => {
    const texels = new Uint8Array(side * side * 4).map((_, i) => (i % 4 === 3 ? alpha : (i * 7 + side) & 255));
    const texture = new THREE.DataTexture(texels, side, side);
    Object.assign(texture, { colorSpace: srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace, wrapS: THREE.RepeatWrapping,
      wrapT: THREE.RepeatWrapping, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter });
    return texture;
  };
  for (const [side, srgb, array] of [[128, true, hullColorArray()], [64, true, hullColorArray()], [256, false, hullDataArray()]]) {
    const source = map(side, srgb), lease = leaseLayer(source, srgb), size = array.image.width;
    assert.equal(lease.tiling, size / side);
    for (const [x, y] of [[0, 0], [side - 1, 3], [size - 1, size - 1], [size - 5, 9]]) {
      const at = ((lease.layer * size + y) * size + x) * 4, from = ((y % side) * side + (x % side)) * 4;
      assert.deepEqual([...array.image.data.subarray(at, at + 4)], [...source.image.data.subarray(from, from + 4)], `${side} px: texel ${x}, ${y}`);
    }
    const again = leaseLayer(Object.assign(source.clone(), { image: source.image }), srgb), other = leaseLayer(map(side, srgb), srgb);
    assert.ok(again.layer === lease.layer && other.layer !== lease.layer, 'one layer an image');
    lease.release(); lease.release();
    const third = leaseLayer(map(side, srgb), srgb);
    assert.notEqual(third.layer, lease.layer, 'a layer with a user left is not given away');
    again.release();
    const reused = leaseLayer(map(side, srgb), srgb);
    assert.equal(reused.layer, lease.layer, 'its last user frees it');
    for (const l of [other, third, reused]) l.release();
  }
  // a map painted again: its lease says so, and the next one copies the new texels into the same layer
  {
    const kit = map(128, true), first = leaseLayer(kit, true), at = first.layer * 128 * 128 * 4;
    assert.equal(first.stale(), false);
    kit.image.data[0] = 77; kit.needsUpdate = true;
    assert.ok(first.stale(), 'a repaint is seen');
    const again = leaseLayer(kit, true);
    assert.ok(again.layer === first.layer && !again.stale() && hullColorArray().image.data[at] === 77, 'and taken');
    first.release(); again.release();
  }
  assert.equal(leaseLayer(map(128, true, 200), true), null, 'a map with alpha keeps its own draw');
  assert.equal(layerable(map(256, true), true), false, 'a map larger than a layer too');
  assert.equal(layerable(map(128, false), true), false, 'and one of the other colour space');
  assert.equal(layerable(Object.assign(map(128, true), { wrapS: THREE.ClampToEdgeWrapping }), true), false, 'and one that does not repeat');
}
// (pipelines-292) the whole near hull draw: it stands from the lens to the far LOD, holds every corner of the parts on
// every level of detail and the end wheels, and each set of wheels is one instanced draw that rides the wheels' own matrices
{
  const { NEAR_HULL_ENTER_M } = await import('./farLod.ts');
  const { SHADOW_ONLY_LAYER } = await import('../engine/renderLayers.ts');
  const { setWholeNearHull } = await import('./farHullDraw.ts');
  const { wholeNearHullFor } = await import('./nearHullDraw.ts');
  const { armorPaintMode } = await import('./materials.ts');
  const { programVariantOrigin } = await import('../engine/programVariants.ts');
  const id = 't90m';
  await betweenBuilds();
  const state = createTankState(getSpec(id), new THREE.Vector3(0, 0, 0), 0), visual = build(id, 'high'), root = visual.root;
  new THREE.Group().add(root);
  const at = (d, frames = 1) => settle(visual, state, d, frames);
  setWholeNearHull('0');
  assert.equal(wholeNearHullFor(id), false);
  await at(10, 2);
  const parts = draws(visual, 10), sign = (list) => list.map((mesh) => mesh.uuid).sort();
  // the dark steel's draws, plain and instanced, one vertex layout (a layout is a GPU pipeline)
  {
    const layouts = new Set();
    root.traverse((o) => { if (o.isMesh && !o.isBatchedMesh && o.material?.name === 'cot:gunmetal' && armorPaintMode(o.material) < 1) layouts.add(['uv', 'apZone'].map((name) => !!o.geometry.getAttribute(name)).join()); });
    root.traverse((o) => { if (o.isMesh && !o.isInstancedMesh && !o.isBatchedMesh && o.material?.name === 'cot:gunmetal') layouts.add(['uv', 'apZone'].map((name) => !!o.geometry.getAttribute(name)).join()); });
    assert.deepEqual([...layouts], ['true,true'], 'the dark steel draws through one layout');
  }
  // what the whole draw takes for the rubber's broken tile (the marker its maps come with) is what the rubber draws with
  {
    let rubber = 0;
    root.traverse((o) => { for (const m of [o.material].flat()) if (m?.map) { assert.equal(m.defines?.COT_RUBBER_TILES !== undefined, m.userData.rubberSurface === true, `${o.name}: ${m.name}`); rubber += m.userData.rubberSurface ? 1 : 0; } });
    assert.ok(rubber > 0, 'some rubber');
  }
  setWholeNearHull(null);
  assert.equal(wholeNearHullFor(id), true);
  assert.equal(wholeNearHullFor('m1a2_sepv3'), false, 'the prototype alone');
  visual.prepareFarLod();
  const whole = await settleNear(visual, state);
  const nearDraws = (list) => list.filter((mesh) => /^nearHull/.test(mesh.name)).sort((a, b) => a.name.localeCompare(b.name)); // (the hull's first)
  let [hull, ...wheels] = nearDraws(whole);
  assert.ok(hull?.name === 'nearHullDraw' && wheels.length >= 1, 'the whole draw and its wheels show at 10 m');
  assert.ok(whole.length * 2 <= parts.length, `half the draws gone (${parts.length} -> ${whole.length})`);
  const drawn = [hull, ...wheels].map((mesh) => farHullDrawOf(mesh)), carried = new Set(drawn.flatMap((draw) => draw.pieces.map((piece) => piece.object)));
  for (const mesh of parts) assert.ok(carried.has(mesh) !== whole.includes(mesh), `${mesh.name}: drawn once`);
  for (const object of carried) assert.equal(object.layers.mask, 1 << SHADOW_ONLY_LAYER, `${object.name}: off the camera's layer, still on the shadows'`);
  assert.ok([...carried].some((mesh) => mesh.parent.isLOD || mesh.parent.parent?.isLOD), 'the parts a level of detail switches are in it');
  // every corner: no clustering, so its triangles are its pieces'
  const count = (g) => (g.index ?? g.getAttribute('position')).count / 3;
  let draw = drawn[0];
  const plain = draw.pieces.filter((piece) => !piece.follow && !piece.range);
  assert.ok(count(hull.geometry) >= plain.reduce((sum, piece) => sum + count(piece.geometry), 0) * 0.98, 'at full detail');
  for (const mesh of wheels) {
    const layers = farHullDrawOf(mesh).pieces.map((piece) => piece.object);
    let rides = false; // (the layer they are read from can be one the draw leaves out: the rubber, where no canvas can be read)
    root.traverse((o) => { rides ||= o !== mesh && o.isInstancedMesh && o.instanceMatrix === mesh.instanceMatrix; });
    assert.ok(rides && layers.length > 1 && layers.every((layer) => layer.count === mesh.count), 'the wheels ride a wheel layer\'s own matrices');
  }
  // the gear stage takes the wheels out and gives them back; the far LOD takes the draw's place
  await at(100, 2);
  if (root.userData.farLod) assert.ok(!draws(visual, 100).some((mesh) => mesh.name === 'nearHullWheels') || !draws(visual, 100).some((mesh) => mesh.name === 'farLodRunningGear'),
    'the far wheels or the near ones');
  await at(NEAR_HULL_ENTER_M, 2);
  assert.deepEqual(sign(draws(visual, NEAR_HULL_ENTER_M)).length, whole.length, 'and back');
  // the switch, an inspection view and a wreck: the parts' own draws, exactly
  setWholeNearHull('0');
  await at(10);
  assert.deepEqual(sign(draws(visual, 10)), sign(parts), 'the switch gives every part its draw');
  setWholeNearHull(null);
  await at(10);
  assert.deepEqual(sign(draws(visual, 10)), sign(whole));
  await at(undefined);
  assert.deepEqual(sign(draws(visual, 10)), sign(parts), 'an inspection view draws the parts');
  await at(10);
  // a clone of the vehicle (the damage panel's plan) is taken of its parts, and the draw stands again after it
  visual.asParts(() => assert.deepEqual(sign(draws(visual, 10)), sign(parts), 'a clone reads the parts'));
  assert.deepEqual(sign(draws(visual, 10)), sign(whole), 'and the draw is back');
  // a camouflage repaint tints the fittings: the draw that copied the old tint is dropped and built again
  const paint = programVariantOrigin(draw.pieces.find((piece) => piece.object.name === 'hullExternalArmor').material), tint = paint.color.getHex();
  paint.color.setHex(0x123456);
  await holdsWithin(async () => { await at(10); return draws(visual, 10).some((mesh) => mesh.name === 'nearHullDraw' && mesh !== hull); }, 30_000, { pollMs: 0 });
  assert.ok(!hull.parent, 'the old draw is gone');
  paint.color.setHex(tint);
  await holdsWithin(async () => { await at(10); return draws(visual, 10).some((mesh) => mesh.name === 'nearHullDraw') && draws(visual, 10).length === whole.length; }, 30_000, { pollMs: 0 });
  [hull, ...wheels] = nearDraws(draws(visual, 10));
  draw = farHullDrawOf(hull);
  // an edited part goes back to its own draw
  const edited = draw.pieces.find((piece) => piece.object.name === 'hullExternalArmor').object;
  edited.geometry.getAttribute('position').needsUpdate = true;
  await at(10);
  assert.ok(draw.evicted === 1 && edited.layers.mask === 1, 'an edited part draws itself');
  visual.setDestroyed({ ageS: 30 });
  await at(10);
  assert.ok(!hull.visible && wheels.every((mesh) => !mesh.visible), 'a wreck draws its parts');
  for (const object of carried) assert.notEqual(object.layers.mask, 1 << SHADOW_ONLY_LAYER, `a wreck: ${object.name} is given back`);
  const ended = new Set();
  for (const mesh of [hull, ...wheels]) for (const owned of [mesh.geometry, mesh.material]) owned.addEventListener('dispose', () => ended.add(owned));
  visual.dispose();
  assert.equal(ended.size, 2 * (1 + wheels.length), 'the dispose ends its geometries and materials');
  // the Garage's hero lent to battle: the parts on the pedestal, the whole draw once the battle syncs it, nothing left of it at home
  {
    await betweenBuilds();
    const hero = createTank(id, null, { camoSeed: 4200, quality: 'ai', staticPreview: true, batchStatic: true, eraVisualBindingReceipt: false });
    new THREE.Group().add(hero.root);
    hero.prepareForSimulation();
    hero.syncFromState(state, 1 / 30);
    const own = sign(draws(hero, 10));
    const lent = await settleNear(hero, state);
    assert.ok(lent.length * 2 <= own.length, `the lent hero: ${own.length} draws -> ${lent.length}`);
    hero.resetForGaragePresentation();
    assert.deepEqual(sign(draws(hero, 10)), own, 'home again it draws its parts');
    let left = 0;
    hero.root.traverse((o) => { if (/^nearHull/.test(o.name)) left++; });
    assert.equal(left, 0, 'and keeps nothing of the draw');
    hero.dispose();
    rows.push(`the lent hero: ${own.length} draws -> ${lent.length}`);
  }
  // (entry-292) a covered load builds it a slice a step, hidden, and a warm's step alone shows it; the battle then builds nothing
  {
    await betweenBuilds();
    const loaded = build(id, 'high'), steps = loaded.prepareNearHull();
    let slices = 0, step;
    while (!(step = steps.next()).done) { slices++; assert.ok(!draws(loaded, 10).some((mesh) => /^nearHull/.test(mesh.name)), 'the parts draw meanwhile'); }
    assert.ok(step.value === true && slices > 1, `built over ${slices} steps`);
    const near = wholeNearDraws.get(loaded.root);
    assert.deepEqual(near.map((mesh) => mesh.name), nearDraws(whole).map((mesh) => mesh.name), 'the battle\'s own draws');
    assert.ok(near.every((mesh) => !mesh.visible), 'hidden');
    withWholeNearDraw(loaded.root, () => assert.ok(near.every((mesh) => mesh.visible), 'shown to a warm\'s step'));
    assert.throws(() => withWholeNearDraw(loaded.root, () => { throw new Error('draw'); }), /draw/);
    assert.ok(near.every((mesh) => !mesh.visible), 'and hidden again, a failed step too');
    assert.equal(loaded.prepareNearHull().next().value, true, 'asked again it is there already');
    const shown = nearDraws(await settleNear(loaded, state));
    assert.ok(shown.every((mesh) => near.includes(mesh)), 'the battle shows those draws');
    loaded.resetForGaragePresentation();
    loaded.dispose();
    const plainOne = build('m1a2_abrams_sepv3');
    assert.equal(plainOne.prepareNearHull(), null, 'a vehicle without a whole draw has none to build');
    plainOne.dispose();
  }
  // no frame draws a program that is still linking (a first draw waits for its link inside the frame): the battle links them a step
  // a frame, one draw at a time in its own look and in the heat sight's, and each draw's parts draw until it is ready
  {
    await betweenBuilds();
    const asked = [], heat = new THREE.MeshStandardMaterial({ name: 'heat' });
    let pending = Infinity, status = { status: 'complete', pending: 0 };
    useBattleHullDraws({ heatOf: () => heat, forward: { *prepareSceneSteps({ objects: [mesh, ...more] }) {
      assert.ok(mesh.visible && !more.length, 'one mesh, shown to its link');
      asked.push([mesh.name, mesh.material === heat]);
      while (pending > 0) { pending--; yield; assert.ok(mesh.visible && (mesh.material === heat) === asked.at(-1)[1], 'in its look at every step'); }
      return status;
    } } });
    const linking = build(id, 'high');
    new THREE.Group().add(linking.root);
    const plain = async (label) => {
      await settle(linking, state, 10);
      assert.ok(!draws(linking, 10).some((mesh) => /^nearHull/.test(mesh.name)) && draws(linking, 10).length === parts.length, `${label}: the parts draw`);
    };
    await holdsWithin(async () => { await settle(linking, state, 10, 1); return asked.length > 0; }, 30_000, { pollMs: 0 });
    await plain('linking');
    [pending, status] = [0, { status: 'incomplete', pending: 1, reason: 'budget' }];
    await plain('a link that ran out of time');
    assert.ok(asked.length > 1 && asked.every(([name, hot]) => name === 'nearHullDraw' && !hot), 'and it is asked again');
    status = { status: 'complete', pending: 0 };
    asked.length = 0;
    const own = draws(linking, 10);
    const first = nearDraws(await settleNear(linking, state)).length, all = nearDraws(whole).length;
    assert.ok(all > 1 && first === 1, 'the hull alone first: no frame meets two new draws');
    const staged = draws(linking, 10), took = new Set(farHullDrawOf(nearDraws(staged)[0]).pieces.map((piece) => piece.object));
    for (const mesh of own) assert.ok(took.has(mesh) !== staged.includes(mesh), `${mesh.name}: drawn once meanwhile`);
    let seen = first;
    await holdsWithin(async () => {
      await settle(linking, state, 10, 1);
      const now = nearDraws(draws(linking, 10)).length;
      assert.ok(now <= seen + 1, 'then one more at a time');
      seen = now;
      return now === all;
    }, 30_000, { pollMs: 0 });
    const shown = draws(linking, 10);
    assert.deepEqual(asked, nearDraws(shown).flatMap((mesh) => [[mesh.name, false], [mesh.name, true]]), 'each in both looks');
    for (const mesh of nearDraws(shown)) assert.ok(mesh.material !== heat, `${mesh.name}: its own look again`);
    assert.equal(shown.length, whole.length, 'then the whole draw');
    const count = asked.length;
    await settle(linking, state, 10, 4);
    assert.equal(asked.length, count, 'linked once');
    linking.dispose();
    useBattleHullDraws();
  }
  rows.push(`whole near hull draw: ${id} ${parts.length} draws -> ${whole.length} at 10 m, ${carried.size} parts in ${drawn.length}`);
}
// (weld-292) the weld's work grows with the corners, wherever they stand: a spent ERA cluster's all stand at one place,
// and compared each with all, 24,768 of them took 190 ms of one frame
{
  const { weldGeometry } = await import('./farHullDraw.ts');
  const COUNT = 30_000;
  const made = (spent) => {
    const g = new THREE.BufferGeometry(), p = new Float32Array(COUNT * 3), n = new Float32Array(COUNT * 3);
    for (let i = 0; i < COUNT; i++) { p.set(spent ? [0, 1, 0] : [i, 1, 0], i * 3); n.set([Math.cos(i), Math.sin(i), 0], i * 3); }
    return g.setAttribute('position', new THREE.BufferAttribute(p, 3)).setAttribute('normal', new THREE.BufferAttribute(n, 3));
  };
  const took = (g) => { const from = performance.now(); assert.equal(weldGeometry(g).getAttribute('position').count, COUNT); return performance.now() - from; };
  const apartGeometry = made(false), spentGeometry = made(true);
  let apart = Infinity, spent = Infinity;
  // (the best of up to 8 runs: a busy machine only ever adds time; compared each with all it is over a hundred times)
  for (let i = 0; i < 8 && (i < 3 || spent > apart * 8); i++) { apart = Math.min(apart, took(apartGeometry)); spent = Math.min(spent, took(spentGeometry)); }
  assert.ok(spent <= apart * 8, `corners at one place weld as fast as corners apart (${spent.toFixed(1)} against ${apart.toFixed(1)} ms)`);
  rows.push(`weld: ${COUNT} corners ${apart.toFixed(1)} ms apart, ${spent.toFixed(1)} ms at one place`);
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
