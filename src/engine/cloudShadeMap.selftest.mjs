// cloudShadeMap.selftest — the clouds' shadows by one path (2026-10-03, the skies-and-atmosphere lane; the ground lane
// traced the gauntlet's stipple, arcs, weave and checkerboard to the cascade gobos' dithered depth under the PCF taps).
// Pinned: the map (undithered, on one fixed square, scheduled, published to the shared uniforms and dropped when the clouds
// cast none); the lookup (GLSL and CPU twin: up the sun's ray to the base, the
// edge and low-sun fades); the chunk patches every CSM material compiles (the vertex fetch, the varying, the sun
// cascades' light and cotSunVis); the material hook (the define off the phone tier, the opt-out, the custom shaders'
// opt-in, the shared uniforms, the sampler budget); and that no gobo, no far pass and no second shade path remain.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import {
  CLOUD_SHADE_EDGE_FADE, CLOUD_SHADE_PARS_GLSL, CLOUD_SHADE_SAMPLER_BUDGET, CLOUD_SHADE_SUN_FADE, attachCloudShadeUniforms,
  cloudSunShareAt, createCloudShadeUniforms, physicalParsWithoutDfgLut, programTextureUnits, publishCloudShade,
} from './cloudShadeMap.ts';
import { graphLabels } from '../../tools/receipt-kit.test-support.mjs';

const here = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');
const photo = here('./photoSky.ts'), lighting = here('./lighting.ts'), post = here('./post.ts');
const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} vs ${b} (tol ${tol})`);

// ---- the map: the photographed sky's overhead clouds (photoSky.ts; the pass's own geometry: photoSky.selftest.mjs), undithered,
// over one square centred on the battlefield, on a schedule, published to the shared uniforms and dropped when none are cast
const number = (name) => { const m = photo.match(new RegExp(`\\b${name} = ([0-9.]+)`)); assert.ok(m, `photoSky.ts declares ${name}`); return Number(m[1]); };
const SIZE = number('SHADE_SIZE'), SPAN_M = number('SHADE_SPAN_M'), EVERY = number('SHADE_EVERY'), CORE = number('SHADE_CORE');
assert.ok(CORE >= 0.8 && CORE < 1, 'a cloud core takes most of the sun\'s beam, never all of it');
const texel = SPAN_M / SIZE;
assert.ok(texel <= 30, `a texel (${texel.toFixed(1)} m) under a cumulus shadow's soft edge`);
assert.ok(SPAN_M / 2 >= 3300, 'the square reaches the ring and the far range (3.3 km)');
assert.ok(EVERY * 14 / 60 < texel / 4, 'between refreshes a strong wind moves the shadows well under a texel');
assert.match(photo, /gl_FragColor = vec4\( uShade\.z \* smoothstep\( 0\.25, 0\.85, cloud \), 0\.0, 0\.0, 1\.0 \);/, 'undithered: the share itself (no discard)');
assert.match(photo, /if \(\+\+this\.sinceShade < cadenceFrames\(SHADE_EVERY\)\) return;/, 'refreshed on the schedule');
assert.match(photo, /publishCloudShade\(shared, \{ texture: this\.shadeTarget\.texture, rect: this\.shadeRect, baseM: wanted\.baseM \}, this\.sunDir\);/, 'published when the map is drawn (one frame: map and square agree)');
assert.match(photo, /if \(shared\.uCotCloudShade\.value\.w !== 0\) publishCloudShade\(shared, null, this\.sunDir\);/, 'dropped when the sky casts none');
assert.match(photo, /const shared = this\.scene\.userData\.cloudShadeUniforms as CloudShadeUniforms \| undefined;/, 'the scene\'s shared uniforms (lighting.ts)');

// ---- no gobo, no far pass, no second path
for (const gone of ['GOBO_FRAGMENT', 'GOBO_VERTEX', 'customDepthMaterial', 'attachShadowCascades', 'markShadowOnly']) {
  assert.ok(!photo.includes(gone), `no cascade gobo (${gone})`);
}
assert.ok(!here('../main.ts').includes('attachShadowCascades') && !here('./sky.ts').includes('attachShadowCascades'), 'nothing hands the cascades to the clouds');
for (const gone of ['tFarShade', 'uFarShade', 'FAR_CLOUD_SHADE']) assert.ok(!post.includes(gone), `no far pass in the aerial shader (${gone})`);

// ---- the lookup: up the sun's ray to the cloud base, the map's square, the fades
const g = CLOUD_SHADE_PARS_GLSL;
assert.match(g, /vec2 p = wp\.xz \+ uCotCloudSun\.xz \* \( \( uCotCloudSun\.w - wp\.y \) \/ uCotCloudSun\.y \);/, 'the point the sun\'s ray crosses the base');
assert.match(g, /vec2 uv = \( p - uCotCloudShade\.xy \) \* uCotCloudShade\.z \+ 0\.5;/, 'in the map\'s square');
assert.match(g, /float shade = textureLod\( tCotCloudShade, uv, 0\.0 \)\.r;/, 'an explicit level (the vertex stage has no derivatives)');
assert.match(g, /if \( uCotCloudShade\.w < 0\.5 \|\| uCotCloudSun\.y < 0\.03 \) return 1\.0;/, 'off, or a grazing sun: full sun');
assert.match(g, /if \( edge >= 1\.0 \) return 1\.0;/, 'outside the square: full sun');
assert.ok(CLOUD_SHADE_EDGE_FADE > 0.6 && CLOUD_SHADE_EDGE_FADE < 0.95 && CLOUD_SHADE_SUN_FADE[0] < CLOUD_SHADE_SUN_FADE[1]);
{
  // the CPU twin over a synthetic map: a cloud core at the square's centre (in base-plane coordinates)
  const rect = { x: 100, y: -40, z: SPAN_M }, base = 1400;
  const coreAt = (u, v) => (Math.hypot(u - 0.5, v - 0.5) < 0.01 ? CORE : 0);
  const sun = new THREE.Vector3(0.3, 0.8, 0.2).normalize();
  // the ground point under the core along the sun: the core sits at the base over (100, -40)
  const ground = { x: 100 - sun.x * (base / sun.y), y: 0, z: -40 - sun.z * (base / sun.y) };
  near(cloudSunShareAt(ground, rect, base, sun, coreAt), 1 - CORE, 1e-9, 'the ground the core shades keeps 1 - core');
  near(cloudSunShareAt({ x: 100, y: 0, z: -40 }, rect, base, sun, coreAt), 1, 1e-9, 'the ground straight under the core is lit (the sun is slanted)');
  near(cloudSunShareAt(ground, rect, base, { x: 0.999, y: 0.02, z: 0 }, () => CORE), 1, 1e-9, 'a grazing sun: no cloud shade');
  near(cloudSunShareAt({ x: rect.x + rect.z, y: 0, z: rect.y }, rect, base, { x: 0, y: 1, z: 0 }, () => CORE), 1, 1e-9, 'outside the square');
  const edge = cloudSunShareAt({ x: rect.x + rect.z * 0.49, y: 0, z: rect.y }, rect, base, { x: 0, y: 1, z: 0 }, () => CORE);
  assert.ok(edge > 1 - CORE && edge < 1, `faded near the square's edge (${edge.toFixed(3)})`);
}
{
  const u = createCloudShadeUniforms();
  assert.equal(u.uCotCloudShade.value.w, 0, 'off until the clouds publish');
  const tex = new THREE.Texture();
  publishCloudShade(u, { texture: tex, rect: new THREE.Vector3(10, 20, 12000), baseM: 1500 }, new THREE.Vector3(0, 1, 0));
  assert.deepEqual(graphLabels([u.tCotCloudShade.value, ...u.uCotCloudShade.value.toArray(), u.uCotCloudSun.value.w]), graphLabels([tex, 10, 20, 1 / 12000, 1, 1500]));
  publishCloudShade(u, null, new THREE.Vector3(0, 1, 0));
  assert.equal(u.uCotCloudShade.value.w, 0, 'dropped');
  const shader = { uniforms: {} };
  attachCloudShadeUniforms(shader, u);
  assert.strictEqual(shader.uniforms.uCotCloudShade, u.uCotCloudShade, 'by reference: one update reaches every material');
}

// ---- the chunks every CSM material compiles
assert.match(lighting, /THREE\.ShaderChunk\.shadowmap_pars_vertex = `\$\{THREE\.ShaderChunk\.shadowmap_pars_vertex\}\n#if defined\( COT_CLOUD_SHADE \) && defined\( USE_SHADOWMAP \)\n\$\{CLOUD_SHADE_PARS_GLSL\}\nvarying float vCotCloudSun;\n#endif`;/,
  'the vertex stage declares the lookup and the varying');
assert.match(lighting, /THREE\.ShaderChunk\.shadowmap_vertex = `\$\{THREE\.ShaderChunk\.shadowmap_vertex\}\n#if defined\( COT_CLOUD_SHADE \) && defined\( USE_SHADOWMAP \)\n\tvCotCloudSun = cotCloudSun\( worldPosition\.xyz \);\n#endif`;/,
  'one fetch per vertex, after the shadow coordinates (appended: the chunk\'s own lines stay for the copies the terrain and the grass make)');
assert.match(lighting, /#if defined\( COT_CLOUD_SHADE \) && defined\( USE_SHADOWMAP \)\nvarying float vCotCloudSun;\n#endif\n\$\{THREE\.ShaderChunk\.lights_pars_begin\}/, 'the fragment\'s varying');
assert.match(lighting, /const COT_CLOUD_SUN_GLSL = `#if defined\( COT_CLOUD_SHADE \) && defined\( USE_SHADOWMAP \)\n\t+directLight\.color \*= vCotCloudSun;\n#endif`;/, 'the sun cascade\'s light takes the share');
assert.match(lighting, /frag = frag\.replace\(fadePrevAnchor, `\$\{COT_CLOUD_SUN_GLSL\}\n\t+\$\{fadePrevAnchor\}`\);/, 'before the shadow, on the fade path');
assert.match(lighting, /frag = frag\.replace\(noFadeAnchor, `\$\{COT_CLOUD_SUN_GLSL\}\n\t+cotPrev = directLight\.color;/, 'and on the plain path');
assert.match(lighting, /#if defined\( COT_CLOUD_SHADE \) && defined\( USE_SHADOWMAP \)\n\tcotSunVis \*= vCotCloudSun;\n\t#endif\n[\s\S]{0,700}float cotAmbVis = cotSunVis;[\s\S]{0,700}vec3 cotAmbDim = mix\( uCotShadowDim, vec3\( 1\.0 \), cotAmbVis \);/,
  'the sun visibility takes the cloud (the scene alpha, the contact shadows\' sun share, the shadowed ambient dim)');
{
  // the patched chunks really carry the code (CSM installs its own lights chunks; lighting.ts patches them once)
  const { createLighting } = await import('./lighting.ts');
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.5, 4000);
  const rig = createLighting(scene, camera, new THREE.Vector3(1, 2, 1).normalize());
  try {
    const C = THREE.ShaderChunk;
    assert.ok(C.shadowmap_vertex.includes('vCotCloudSun = cotCloudSun( worldPosition.xyz );'), 'the vertex fetch is in the chunk');
    assert.ok(C.shadowmap_vertex.includes('shadowWorldNormal * directionalLightShadows[ i ].shadowNormalBias'), 'the chunk\'s own lines stay (the terrain\'s copy anchors on them)');
    assert.ok(C.shadowmap_pars_vertex.includes('uniform sampler2D tCotCloudShade;'));
    assert.equal(C.lights_fragment_begin.split('directLight.color *= vCotCloudSun;').length - 1, 2, 'both CSM paths shade the sun cascades');
    assert.ok(C.lights_fragment_end.includes('cotSunVis *= vCotCloudSun;'));
    assert.strictEqual(scene.userData.cloudShadeUniforms?.uCotCloudShade?.value?.isVector4, true, 'the scene carries the shared uniforms');
    // the material hook: the define, the shared uniforms, the budget
    const shared = scene.userData.cloudShadeUniforms;
    // (the material's real ShaderLib sources, as three hands them to onBeforeCompile: the physical fragment declares five
    // standard maps inline under their #ifdefs — counted, they took the terrain's cloud shade away in the ground lane's lab)
    const libOf = (mat) => (mat.isMeshStandardMaterial ? THREE.ShaderLib.standard : mat.isMeshLambertMaterial ? THREE.ShaderLib.lambert : { vertexShader: '#include <common>\nvoid main() {}', fragmentShader: '#include <common>\nvoid main() {}' });
    const compile = (mat, extra) => {
      rig.setupShadowMaterial(mat, extra ?? null);
      const lib = libOf(mat);
      const shader = { uniforms: {}, vertexShader: lib.vertexShader, fragmentShader: lib.fragmentShader };
      mat.onBeforeCompile(shader, null);
      return shader;
    };
    // (2026-10-05: three's DFG LUT counted — the physical fragment's include declares it — and the units of both stages:
    // three numbers them over the whole program; textureUnits.selftest counts the expanded programs independently)
    assert.deepEqual(programTextureUnits({ vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader },
      new THREE.MeshStandardMaterial(), 4, false, false), { fragment: 5, vertex: 0, total: 5, dfg: true }, 'a bare standard material: the cascades and the DFG LUT (the inline standard maps cost nothing unset)');
    assert.equal(programTextureUnits({ vertexShader: '', fragmentShader: THREE.ShaderLib.standard.fragmentShader },
      new THREE.MeshPhysicalMaterial({ sheenColorMap: new THREE.Texture() }), 4, false, false).fragment, 6, 'a set inline map counts once');
    const swapped = physicalParsWithoutDfgLut(THREE.ShaderChunk.lights_physical_pars_fragment);
    assert.ok(swapped && !swapped.includes('dfgLUT') && swapped.split('cotDfgApprox(').length - 1 === 5, 'the analytic fit replaces the declaration and its four reads');
    const plain = new THREE.MeshStandardMaterial({ map: new THREE.Texture() });
    const s1 = compile(plain);
    assert.equal(plain.defines.COT_CLOUD_SHADE, '', 'a desktop CSM material takes the define');
    assert.strictEqual(s1.uniforms.tCotCloudShade, shared.tCotCloudShade, 'and the shared uniforms');
    assert.ok(!s1.vertexShader.startsWith('#undef COT_CLOUD_SHADE'), 'within the budget');
    const optOut = new THREE.MeshStandardMaterial(); optOut.userData.cotCloudShade = false;
    compile(optOut);
    assert.equal(optOut.defines?.COT_CLOUD_SHADE, undefined, 'a material that writes the varying itself opts out');
    const custom = new THREE.ShaderMaterial({ lights: true });
    compile(custom);
    assert.equal(custom.defines?.COT_CLOUD_SHADE, undefined, 'a custom shader opts in explicitly (its chunks must carry the varying both ways)');
    // the terrain's program: ten samplers of its own, the cascades, the DFG LUT and the scene environment: the map makes
    // seventeen, so the LUT goes (three's analytic fit) and the program binds sixteen with its cloud shade
    const terrainPatch = (shader) => {
      shader.fragmentShader = 'uniform sampler2D uAlbG, uAlbD, uAlbR, uAlbM;\nuniform sampler2D uNrmG, uNrmD, uNrmR, uNrmM;\nuniform sampler2D uMask, uNoise;\n' + shader.fragmentShader;
    };
    const cascades = rig.csm.lights.length;
    assert.equal(cascades, 4, 'four desktop cascades');
    const bare = new THREE.MeshStandardMaterial();
    const s2 = compile(bare, terrainPatch);
    assert.deepEqual(programTextureUnits(s2, bare, cascades, false, true), { fragment: 10 + cascades + 1, vertex: 1, total: 16, dfg: true },
      'no scene environment yet: sixteen with the DFG LUT, kept');
    assert.ok(!s2.vertexShader.startsWith('#undef COT_CLOUD_SHADE') && s2.fragmentShader.includes('#include <lights_physical_pars_fragment>'), 'with its cloud shade');
    scene.environment = new THREE.Texture();
    try {
      const terrainLike = new THREE.MeshStandardMaterial();
      const s2e = compile(terrainLike, terrainPatch);
      assert.deepEqual(programTextureUnits(s2e, terrainLike, cascades, true, true), { fragment: 10 + cascades + 1, vertex: 1, total: 16, dfg: false },
        'with the environment the DFG LUT made seventeen: the program took the analytic fit');
      assert.ok(!s2e.fragmentShader.includes('dfgLUT') && s2e.fragmentShader.includes('cotDfgApprox('), 'the fit in the fragment');
      assert.ok(!s2e.vertexShader.startsWith('#undef COT_CLOUD_SHADE'), 'and the terrain keeps its cloud shade');
    } finally {
      scene.environment = null;
    }
    const crowded = new THREE.MeshStandardMaterial();
    const s3 = compile(crowded, (shader) => {
      shader.fragmentShader = `uniform sampler2D ${Array.from({ length: 12 }, (_, i) => `uX${i}`).join(', ')};\n` + shader.fragmentShader;
    });
    assert.ok(s3.vertexShader.startsWith('#undef COT_CLOUD_SHADE\n') && s3.fragmentShader.startsWith('#undef COT_CLOUD_SHADE\n'),
      `a program past ${CLOUD_SHADE_SAMPLER_BUDGET} samplers with the map keeps no cloud shade (no per-draw unit warning)`);
  } finally {
    rig.dispose?.();
  }
}
assert.match(lighting, /const cloudShadeOn = !mobileTier;/, 'phones take no define (their tier draws no shade map)');

// (2026-10-05, the gauntlet's wave 93 on Whiteout: "soft dark-grey blotches ... cloud shadows that a solid overcast cannot
// cast") the aerial pass's world-anchored patchiness follows no cloud: it fades with the light model's overcast
assert.match(post, /aerial\.uniforms\.uCloudShade\.value = \(scene\.userData\.cloudShadeAmp \?\? CLOUD_SHADE_DEFAULT\)\s*\* \(1 - Math\.min\(1, Math\.max\(0, \(scene\.userData\.lightModel as \{ overcast\?: number \} \| undefined\)\?\.overcast \?\? 0\)\)\);/,
  'none under a closed deck, the whole under an open sky');

console.log(`cloudShadeMap.selftest: one undithered ${SIZE}² map over ${SPAN_M / 1000} km (a ${texel.toFixed(1)} m texel), the lookup and its twin, the CSM chunks, the material hook and its ${CLOUD_SHADE_SAMPLER_BUDGET}-sampler budget, no gobo and no far pass PASS`);
