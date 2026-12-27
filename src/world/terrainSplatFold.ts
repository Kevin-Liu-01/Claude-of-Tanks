/**
 * terrainSplatFold.ts — the terrain program's map-constant uniforms folded into GLSL constants (2026-10-12, the perf
 * stream; back since ground-290, 2026-12-27).
 *
 * The splat material (terrain.ts SPLAT_COMMON_FRAG) carries every map's ground in one fragment shader, each feature
 * gated by a uniform that a map sets once from its splat config (`if (uSea > 0.5)`, `if (uLandA.x > 0.001)`). A uniform
 * gate skips the work at run time, but the GPU compiler still has to allocate registers for every path it might take.
 * Here each listed uniform whose value is fixed for the material's life becomes a `const` of exactly that value, so the
 * compiler folds the map's off terms out of the program and the remaining code keeps its registers.
 *
 * Exactness: a GLSL float constant written as the shortest decimal of the double JS holds rounds to the same float32 a
 * uniform upload of that double does (Float32Array conversion), so every term computes what it computed before. The
 * listed uniforms are assigned once from the map's config (terrain.ts assignSplat*Uniforms) and nothing in the runtime
 * writes them afterwards. The program cache key carries the folded values' signature, so two maps whose values differ
 * never share a program.
 *
 * Lab tools that change one of these uniforms live (a probe zeroing a term to isolate it) turn folding off with
 * `?splatfold=0`, or live with `window.__COT_SPLAT_FOLD = false` and the material's `needsUpdate`: the key and the source
 * both ask the switch when they are read, so one page draws a view both ways (the pixel A/B).
 */

/** The map-constant splat uniforms: assigned once with the material, never written again. */
export const SPLAT_FOLD_UNIFORMS: readonly string[] = Object.freeze([
  'uBank', 'uBankTint', 'uBeddedR', 'uCaprockY', 'uCliffStrata', 'uDetailGain', 'uFieldPatch',
  'uGsNear', 'uGsOpen', 'uGsTown', 'uGsWorn', 'uIceDrift', 'uIceSky', 'uJebelFace',
  'uLandA', 'uLandB', 'uLandBake', 'uLandC', 'uLandD', 'uLandE', 'uLandRot', 'uLaneK', 'uMarshGloss', 'uMaskSize',
  'uMaskStack', 'uMicroAmp', 'uMidFar', 'uMidRelief',
  'uPaveClass', 'uPaveExtra', 'uPaveGroundN', 'uPaveLow', 'uPaveSlab', 'uPaveSquare', 'uPaveTown', 'uPaveWear',
  'uPavedRock', 'uPloughLift',
  'uReduxA', 'uReduxB', 'uReduxC', 'uReduxD', 'uReduxFold', 'uReduxSnow', 'uReduxSwash',
  'uRingRock', 'uRipple', 'uRippleNear', 'uRoadClass', 'uRoadFrame', 'uRoadFromG', 'uRoadPuddle', 'uRoadRuts',
  'uRoadSurf', 'uRoadSurfB', 'uRoadTex', 'uRoadTint',
  'uRockGate', 'uSaltCrust', 'uSandMacro', 'uSea', 'uSeaFoam', 'uSeaOpeningCount', 'uSeaRamp', 'uShoulderDirt',
  'uSlopeGrassHold', 'uSoilTint', 'uStrata', 'uTerraceParam', 'uThatch', 'uTintA', 'uTintB', 'uTintC', 'uTownPave',
  'uTownWear', 'uWallWeather', 'uWornDirtStrength', 'uYardCinder',
]);

/**
 * The float and vector uniforms that stay uniforms, each with its writer. The receipt holds the two lists to the program:
 * a new uniform joins one of them.
 */
export const SPLAT_LIVE_UNIFORMS: Readonly<Record<string, string>> = Object.freeze({
  uGroundTime: 'the shoreline clock, every frame (terrain.ts groundClock)',
  uSunDirW: 'the Studio turns it with a moved sun (studioLightRuntime.ts)',
  uWallSkyLift: 'the light rig sets it (groundBounce.ts terrainWallSkyLift)',
  uLandTier: 'follows the quality preset',
  uTerrainLite: 'follows the quality preset',
  uMeanG: 'measured again when a photo set lands or changes tier',
  uMeanD: 'measured again when a photo set lands or changes tier',
  uMeanR: 'measured again when a photo set lands or changes tier',
  uMeanM: 'measured again when a photo set lands or changes tier',
  uRingDraw: 'raised for the horizon ring\'s draw alone (horizonAutumnGround.ts)',
  uRingReliefR: 'set when the ring binds its bake (horizonAutumnGround.ts)',
  uRingReliefGrad: 'set when the ring binds its bake (horizonAutumnGround.ts)',
  uRingReliefAmp: 'set when the ring binds its bake (horizonAutumnGround.ts)',
  uRingReliefWall: 'set when the ring binds its bake (horizonAutumnGround.ts)',
  uFormation: 'set by the terrain build after the material exists; folded on a map without a formation',
  uFormationLow: 'set by the terrain build after the material exists; folded on a map without a formation',
  uFormationUp: 'set by the terrain build after the material exists; folded on a map without a formation',
  uRingCap: 'set by the terrain build after the material exists; folded on a map without ring caprock',
});

/** The map's fold list: the terms its terrain build would set later are constant too where its splat never sets them. */
export function splatFoldNames(splat: { formation?: unknown; ringCaprockM?: unknown }): readonly string[] {
  return [...SPLAT_FOLD_UNIFORMS,
    ...(splat.formation ? [] : ['uFormation', 'uFormationLow', 'uFormationUp']),
    ...(splat.ringCaprockM == null ? ['uRingCap'] : [])];
}

type FoldType = 'float' | 'vec2' | 'vec3' | 'vec4';
interface ColorLike { isColor?: boolean; r: number; g: number; b: number }
interface VectorLike { x: number; y: number; z?: number; w?: number; isVector2?: boolean; isVector3?: boolean; isVector4?: boolean }
interface UniformLike { value: unknown }

/** A GLSL float literal of a JS number: the shortest decimal that round-trips, with a decimal point. */
export function glslFloat(value: number): string {
  if (!Number.isFinite(value)) throw new RangeError(`a folded splat uniform must be finite, got ${value}`);
  if (Object.is(value, -0)) return '-0.0'; // a uniform upload keeps the sign of zero, and so does the constant
  const text = String(value);
  return /[.eE]/.test(text) ? text : `${text}.0`;
}

/** The GLSL type and constant expression of a uniform value, or null when it is not a plain float or vector. */
export function splatFoldLiteral(value: unknown): [FoldType, string] | null {
  if (typeof value === 'number') return Number.isFinite(value) ? ['float', glslFloat(value)] : null;
  const v = value as VectorLike | null;
  if (!v || typeof v !== 'object') return null;
  const c = value as ColorLike;
  const parts = c.isColor ? [c.r, c.g, c.b] : v.isVector4 ? [v.x, v.y, v.z, v.w] : v.isVector3 ? [v.x, v.y, v.z] : v.isVector2 ? [v.x, v.y] : null;
  if (!parts || parts.some((n) => typeof n !== 'number' || !Number.isFinite(n))) return null;
  const type = (['', '', 'vec2', 'vec3', 'vec4'] as const)[parts.length] as FoldType;
  return [type, `${type}(${(parts as number[]).map(glslFloat).join(', ')})`];
}

/** The signature of the folded values (the program cache key's suffix): name=literal for every foldable uniform. */
export function splatFoldSignature(uniforms: Record<string, UniformLike | undefined>, names: readonly string[] = SPLAT_FOLD_UNIFORMS): string {
  let hash = 2166136261;
  let folded = 0;
  for (const name of names) {
    const literal = uniforms[name] ? splatFoldLiteral(uniforms[name]!.value) : null;
    const text = `${name}=${literal ? literal[1] : '-'};`;
    for (let i = 0; i < text.length; i++) { hash ^= text.charCodeAt(i); hash = Math.imul(hash, 16777619); }
    if (literal) folded++;
  }
  return `f${folded}-${(hash >>> 0).toString(36)}`;
}

/**
 * Rewrite every `uniform <float|vecN> a, b, c;` declaration of the fragment source: each listed name with a foldable
 * value of the declared type becomes `const <type> name = <literal>;`, the others stay uniforms (in their order).
 * Array uniforms and samplers are never touched.
 */
export function foldSplatUniforms(
  source: string,
  uniforms: Record<string, UniformLike | undefined>,
  names: readonly string[] = SPLAT_FOLD_UNIFORMS,
): { source: string; folded: string[] } {
  const foldable = new Set(names);
  const folded: string[] = [];
  const out = source.replace(/^([ \t]*)uniform (float|vec2|vec3|vec4) ([^;[\]]+);/gm, (match, indent: string, type: FoldType, list: string) => {
    const keep: string[] = [];
    const consts: string[] = [];
    for (const raw of list.split(',')) {
      const name = raw.trim();
      const uniform = foldable.has(name) ? uniforms[name] : undefined;
      const literal = uniform ? splatFoldLiteral(uniform.value) : null;
      if (literal && literal[0] === type) {
        consts.push(`const ${type} ${name} = ${literal[1]};`);
        folded.push(name);
      } else keep.push(name);
    }
    if (!consts.length) return match;
    const kept = keep.length ? `${indent}uniform ${type} ${keep.join(', ')};\n` : '';
    return `${kept}${indent}${consts.join(`\n${indent}`)}`;
  });
  return { source: out, folded };
}

/** Folding is on unless a lab tool asked for live uniforms (`?splatfold=0`, `window.__COT_SPLAT_FOLD = false`). */
export function splatFoldEnabled(): boolean {
  try {
    const flag = (globalThis as { __COT_SPLAT_FOLD?: unknown }).__COT_SPLAT_FOLD;
    if (flag === false) return false;
    const search = (globalThis as { location?: { search?: string } }).location?.search ?? '';
    return !/[?&]splatfold=0(&|$)/.test(search);
  } catch {
    return true;
  }
}
