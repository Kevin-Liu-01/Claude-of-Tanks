// src/world/propsSurfacePrograms.ts — the props' weathering (moved out of props.ts) and what keeps its programs few (props-291).
//
// The structures' surfaces weather by one of five recipes: none (the window dark), the plain grime, a kit wall's (rain
// runs, no blotches), a rendered wall's (the runs, the mends and the bare undercoat) and a tile sheet's (the plain
// grime, its maps read half a mip softer). Each was a program, and a program is a render pipeline for every vertex
// layout it draws. Chrome's Metal backend holds a limited number of pipelines: measured on a Mac (tools and logs: the
// props-291 lane), a frame that uses a few more than about 95 has them built again on every frame, and the GPU process's
// thread goes from 2.2 ms a frame to 5.2. Urban, Desert and Verdant stood over it at a phone's chase view. So the five
// are one program (applySharedGrime), the recipe and the bias uniforms: the same arithmetic on the same texels. A pool
// drawn without an instance tint or without its family's distance tag was a pipeline apart too: alignPoolLayout gives it
// a neutral one.
import * as THREE from 'three';
import { worldPositionGlsl } from '../engine/worldPositionGlsl.ts';
import { CLUTTER_LOD_ATTRIBUTE } from './maps/clutterKit.ts';
import { VEHICLE_LOD_ATTRIBUTE } from './maps/vehicleFarForm.ts';

type MaterialShader = Parameters<THREE.Material['onBeforeCompile']>[0];

/** The recipe a surface weathers by; `bare` takes no weather, `tile` is the plain grime with the tile sheet's bias. */
export type GrimeRecipe = 'bare' | 'grime' | 'wall' | 'render' | 'tile';
const RECIPE_VALUE: Readonly<Record<GrimeRecipe, number>> = { bare: -1, grime: 0, tile: 0, wall: 1, render: 2 };

/** Whether a program family (props.ts propsProgramFamily) is one of the recipes of the shared program. */
export function isGrimeRecipe(family: string): family is GrimeRecipe {
  return Object.prototype.hasOwnProperty.call(RECIPE_VALUE, family);
}

function mustReplace(src: string, anchor: string, replacement: string): string {
  const out = src.replace(anchor, replacement);
  if (out === src) throw new Error(`propsSurfacePrograms: shader anchor missing: ${anchor}`);
  return out;
}

/**
 * (facades lane, round 7, 2026-10-07; the media critics on Steinburg: "an aliasing roof-tile pattern", "a flat checker
 * of tiles") A kit's tile sheet is fine and high in contrast — a course every ~19 texels, its shadow line near black —
 * so at 40–80 m its courses sit near the screen's Nyquist and crawl as the camera moves, anisotropy (8 on a desktop) or
 * not. The roof samples its maps half a mip level softer: no change where the sheet is magnified (a roof close by), a
 * softer course line wherever it is minified. One chunk each, as three writes it, with the bias added.
 */
const ROOF_TILE_LOD_BIAS = 0.5;
function readWithLodBias(shader: MaterialShader): void {
  const chunk = (name: 'map_fragment' | 'normal_fragment_maps' | 'roughnessmap_fragment' | 'aomap_fragment', sampler: string, uv: string) => {
    const biased = THREE.ShaderChunk[name].split(`texture2D( ${sampler}, ${uv} )`).join(`texture2D( ${sampler}, ${uv}, uPropsLodBias )`);
    shader.fragmentShader = mustReplace(shader.fragmentShader, `#include <${name}>`, biased);
  };
  chunk('map_fragment', 'map', 'vMapUv');
  chunk('normal_fragment_maps', 'normalMap', 'vNormalMapUv');
  chunk('roughnessmap_fragment', 'roughnessMap', 'vRoughnessMapUv');
  chunk('aomap_fragment', 'aoMap', 'vAoMapUv');
}

/**
 * A structure's four prints lie on the one UV under the one transform (every print is a toTexture sheet, none repeated or
 * moved), so one varying carries it. Three writes one a map: on a phone's tiled GPU every varying of every vertex is
 * worked out, stored and read back, and the three copies took a seventh of what Ruin Spires' props cost.
 */
function readOneUv(shader: MaterialShader): void {
  shader.vertexShader = mustReplace(shader.vertexShader, '#include <uv_pars_vertex>',
    '#ifdef USE_MAP\nuniform mat3 mapTransform;\nvarying vec2 vMapUv;\n#endif');
  shader.vertexShader = mustReplace(shader.vertexShader, '#include <uv_vertex>',
    '#ifdef USE_MAP\nvMapUv = ( mapTransform * vec3( MAP_UV, 1 ) ).xy;\n#endif');
  shader.fragmentShader = mustReplace(shader.fragmentShader, '#include <uv_pars_fragment>', `#ifdef USE_MAP
varying vec2 vMapUv;
#define vNormalMapUv vMapUv
#define vRoughnessMapUv vMapUv
#define vAoMapUv vMapUv
#endif`);
}

const PLAIN_GRIME = /* glsl */`
  float gB = texture2D(uGrime, vec2(vGrimeW.x + vGrimeW.z, vGrimeW.y * 1.7) * 0.055).g;
  diffuseColor.rgb *= 0.84 + gA * 0.30;
  diffuseColor.rgb *= 1.0 - smoothstep(0.58, 0.95, gB) * 0.20;`;
const WALL_GRIME = /* glsl */`
  // (the runs along the wall's own horizontal, so a wall turned 45 degrees streaks as an axis-aligned one does)
  vec2 gT = normalize(vec2(-vGrimeN.z, vGrimeN.x) + vec2(1e-3, 0.0));
  float gR = texture2D(uGrime, vec2(dot(vGrimeW.xz, gT) * 0.7, vGrimeW.y * 0.05)).g;
  diffuseColor.rgb *= 0.95 + gA * 0.10;
  diffuseColor.rgb *= 1.0 - smoothstep(0.6, 0.92, gR) * 0.07 * (1.0 - abs(vGrimeN.y));
  if (uPropsRecipe > 1.5) {
    vec2 wUv = vec2(dot(vGrimeW.xz, gT), vGrimeW.y);
    float wSide = 1.0 - smoothstep(0.35, 0.75, abs(vGrimeN.y));
    float wFine = texture2D(uGrime, wUv * 0.45 + 0.17).r - 0.5;
    float wMid = texture2D(uGrime, wUv * 0.045 + 0.53).r - 0.5;
    diffuseColor.rgb *= 1.0 + 0.30 * wFine + 0.55 * wMid;
    float wRun = texture2D(uGrime, vec2(wUv.x * 0.16, wUv.y * 0.012) + 0.31).g;
    diffuseColor.rgb *= 1.0 - 0.24 * wSide * smoothstep(0.52, 0.70, wRun) * smoothstep(0.42, 0.62, texture2D(uGrime, wUv * 0.02 + 0.77).b);
    // the tile's own cells are a twelfth to a thirtieth of it: at a fortieth of a metre a patch is 2-4 m across, and the
    // grain only frays its edge
    float wPatch = texture2D(uGrime, wUv * vec2(0.024, 0.031) + 0.37).b + wFine * 0.05;
    float wMended = wSide * smoothstep(0.640, 0.650, wPatch);
    float wLuma = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
    diffuseColor.rgb = mix(diffuseColor.rgb, mix(diffuseColor.rgb, vec3(wLuma), 0.45) * 1.20 + 0.012, wMended * 0.8);
    float wOff = texture2D(uGrime, wUv * vec2(0.035, 0.029) + 0.71).b + wFine * 0.12;
    float wBare = wSide * smoothstep(0.690, 0.698, wOff);
    diffuseColor.rgb *= 1.0 - 0.40 * wSide * smoothstep(0.672, 0.690, wOff) * (1.0 - wBare);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.175, 0.145, 0.118) * (1.0 + 1.6 * wMid + 1.2 * wFine), wBare);
  }`;

function grime(shader: MaterialShader, grimeTex: THREE.Texture, snowCap: boolean, face: string, when = ''): void {
  shader.uniforms.uGrime = { value: grimeTex };
  shader.vertexShader = mustReplace(shader.vertexShader, '#include <common>',
    '#include <common>\nvarying vec3 vGrimeW;\nvarying vec3 vGrimeN;');
  shader.vertexShader = mustReplace(shader.vertexShader, '#include <worldpos_vertex>', /* glsl */`#include <worldpos_vertex>
{
  vec4 gw = vec4(transformed, 1.0);
  vec3 gn = objectNormal;
  // (ruinspires-gpu-step-279) worldPositionGlsl: a batched copy (a fracture body in flight) lays its grime where its
  // plain mesh does, not at its geometry's own origin
${worldPositionGlsl('gw', { normal: 'gn' })}
  vGrimeW = gw.xyz;
  vGrimeN = normalize(mat3(modelMatrix) * gn);
}`);
  shader.fragmentShader = mustReplace(shader.fragmentShader, '#include <common>',
    '#include <common>\nvarying vec3 vGrimeW;\nvarying vec3 vGrimeN;\nuniform sampler2D uGrime;');
  shader.fragmentShader = mustReplace(shader.fragmentShader, '#include <map_fragment>', /* glsl */`#include <map_fragment>
${when}{
  float gA = texture2D(uGrime, vGrimeW.xz * 0.021 + vGrimeW.y * 0.013).r;
${face}
  // r3 terrain_environment: smooth ~25-60 m warm/cool + value drift so
  // adjacent buildings stop sharing one identical facade/roof tone (the
  // "whole town shares 3-4 materials" tell). Low frequency = no seams
  // across a single wall, but neighbouring houses land on different tints.
  float gC = texture2D(uGrime, vGrimeW.xz * 0.0058 + vec2(0.31, 0.67)).b;
  diffuseColor.rgb *= 0.92 + gC * 0.16;
  diffuseColor.rgb = mix(diffuseColor.rgb,
    diffuseColor.rgb * (gC > 0.5 ? vec3(1.05, 1.0, 0.93) : vec3(0.95, 0.99, 1.06)),
    abs(gC - 0.5) * 1.1);
  // Round 75 weathering law (v7), shared by every props surface:
  //  - sun fade: upward faces bleach and desaturate a little (roofs, container tops, drum lids)
  //  - rust: an ORM blue-channel mask (the steel atlas paints one; every other atlas carries zero) mixed toward
  //    rust with a world-space break-up so two identical panels never rust alike, with runs pulled down the face
  {
    float fadeUp = smoothstep(0.55, 0.92, vGrimeN.y) * 0.11;
    float luma = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(luma) * 1.06 + diffuseColor.rgb * 0.06, fadeUp);
    #ifdef USE_ROUGHNESSMAP
    float rustMask = texture2D(roughnessMap, vRoughnessMapUv).b;
    if (rustMask > 0.002) {
      float runs = texture2D(uGrime, vec2((vGrimeW.x + vGrimeW.z) * 0.9, vGrimeW.y * 0.06)).g;
      float breakup = 0.55 + 0.45 * texture2D(uGrime, vGrimeW.xz * 0.37 + vGrimeW.y * 0.21).r;
      float rust = clamp(rustMask * breakup * (0.7 + 0.6 * runs) * (1.0 - 0.5 * max(0.0, vGrimeN.y)), 0.0, 1.0);
      vec3 rustColor = mix(vec3(0.26, 0.10, 0.04), vec3(0.46, 0.20, 0.07), breakup);
      diffuseColor.rgb = mix(diffuseColor.rgb, rustColor, rust);
    }
    #endif
  }
${snowCap ? `
  // winter: slope-masked snow load on upward faces (clumpy, wind-tailed)
  {
    float swN = texture2D(uGrime, vGrimeW.xz * 0.11 + vec2(0.13, 0.71)).r;
    float sw = smoothstep(0.52, 0.80, vGrimeN.y + (swN - 0.5) * 0.22);
    sw *= 0.72 + 0.28 * texture2D(uGrime, vGrimeW.xz * 0.031).g;
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.795, 0.835, 0.90), sw * 0.88);
  }` : ''}
}`);
}

/** The plain grime alone: the hook the props' other hooks (the rock's, the poles', the vehicles'...) build on. */
export function applyPlainGrime(shader: MaterialShader, grimeTex: THREE.Texture, snowCap: boolean): void {
  grime(shader, grimeTex, snowCap, PLAIN_GRIME);
}

/** The structures' surfaces: every recipe in one program, this material's in its uniforms. */
export function applySharedGrime(shader: MaterialShader, grimeTex: THREE.Texture, snowCap: boolean, recipe: GrimeRecipe): void {
  grime(shader, grimeTex, snowCap, `
  if (uPropsRecipe > 0.5) {${WALL_GRIME}
  } else {${PLAIN_GRIME}
  }`, 'if (uPropsRecipe > -0.5) ');
  shader.uniforms.uPropsRecipe = { value: RECIPE_VALUE[recipe] };
  shader.uniforms.uPropsLodBias = { value: recipe === 'tile' ? ROOF_TILE_LOD_BIAS : 0 };
  shader.fragmentShader = mustReplace(shader.fragmentShader, '#include <common>',
    '#include <common>\nuniform float uPropsRecipe;\nuniform float uPropsLodBias;');
  readWithLodBias(shader);
  readOneUv(shader);
}

/**
 * White vertex colours on a printed pool's geometry that has none (a wall module, a bale): true when it took them, and the
 * pool then draws through a vertex-coloured copy of its material, its neighbours' program.
 */
export function whitenPool(geometry: THREE.BufferGeometry, material: THREE.MeshStandardMaterial): boolean {
  const vertices = geometry.getAttribute('position')?.count ?? 0;
  if (!vertices || !material.map || material.vertexColors || geometry.getAttribute('color')) return false;
  geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(vertices * 3).fill(1), 3));
  return true;
}

/**
 * A destructible pool's mesh in its family's one layout: a printed, vertex-coloured pool with no tint of its own takes a
 * white one, and a pool whose material reads a distance tag its geometry leaves out (it reads 0 there) carries the zeros.
 * Neutral values, so it draws as it did; the pool then shares its neighbours' program and pipeline.
 */
export function alignPoolLayout(mesh: THREE.InstancedMesh): void {
  const material = mesh.material as THREE.MeshStandardMaterial & { defaultAttributeValues?: Record<string, number[]> };
  if (Array.isArray(material)) return;
  const slots = mesh.instanceMatrix.count;
  if (material.map && material.vertexColors && !mesh.instanceColor) {
    mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(slots * 3).fill(1), 3);
  }
  const vertices = mesh.geometry.getAttribute('position')?.count ?? 0;
  for (const [name, zeros] of [[CLUTTER_LOD_ATTRIBUTE, Float32Array], [VEHICLE_LOD_ATTRIBUTE, Uint8Array]] as const) {
    if (vertices && material.defaultAttributeValues?.[name] && !mesh.geometry.getAttribute(name)) {
      mesh.geometry.setAttribute(name, new THREE.BufferAttribute(new zeros(vertices), 1));
    }
  }
}
