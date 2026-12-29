import type * as THREE from 'three';

/**
 * (submit-292) Uniforms whose value holds still through one render call. three compares a single number or vector with what
 * the program last took, but joins an array and sends it again for every material: in a 14-tank fight on Steinburg the sun's
 * shadow matrices went out 331 times a frame and the cascade splits 326 times, all unchanged.
 *
 * A name belongs here only if nothing writes its value between two draws of one render call: three writes its lights before
 * the first draw, the game writes the others between frames. A value written in a draw hook (uVehGround, uFarParts, the
 * getter-backed weapon finish) must stay out. A material with its own value under one of these names is always sent, since
 * the rule below goes by the value object. Textures stay out: three hands out their units in upload order.
 */
export const FRAME_UNIFORMS: ReadonlySet<string> = new Set([
  // three's lights (WebGLLights)
  'ambientLightColor', 'lightProbe', 'directionalLights', 'directionalLightShadows', 'directionalShadowMatrix',
  'spotLights', 'spotLightShadows', 'spotLightMatrix', 'pointLights', 'pointLightShadows', 'pointShadowMatrix',
  'hemisphereLights', 'rectAreaLights',
  // the haze layer, the clouds' shade
  'fogLayer', 'uCotCloudShade', 'uCotCloudSun',
  // the ground bounce, the gun's near field, the field dust, the night lenses, the local lights
  'uCotBounceRad', 'uCotBounceHemi', 'uCotBounceSun', 'uCotShadowDim', 'uCotMuzzleSeat', 'uCotMuzzleBore', 'uCotFieldDust',
  'nightEmissionWarm', 'nightEmissionRed', 'nightEmissionCool', 'uLocalP', 'uLocalC', 'uLocalD',
  // one tank's burn, dents and armour overlay (its materials share the objects)
  'uBurnO', 'uBurnK', 'uCrHullW', 'uCrTurW', 'uCrHull', 'uCrHullDir', 'uCrTur', 'uCrTurDir',
  'uApHullInv', 'uApTurInv', 'uApGunInv', 'uApTurMin', 'uApTurMax', 'uApHullC', 'uApTurC', 'uApHullH', 'uApTurH', 'uApGun', 'uApCounts',
]);

/** The cascade splits: three's CSM gives each material its own array with the same numbers, so these go by their numbers. */
const SPLITS = 'CSM_cascades';
/** How a uniform is judged: as three does, by its value object and render call, or by the splits' numbers. */
const BY_THREE = 0, BY_CALL = 1, BY_SPLITS = 2;

/** A program's uniform (three 0.185 WebGLUniforms), with what it last took through the rule. */
export interface ProgramUniform {
  readonly id: string | number;
  setValue(gl: unknown, value: unknown, textures: unknown): void;
  /** BY_THREE, BY_CALL or BY_SPLITS (undefined until first met). */
  cotRule?: number;
  /** The value object it last took, and the render call it took it in. */
  cotFrom?: unknown;
  cotAt?: number;
  /** The cascade splits it last took: x, y of each. */
  cotSplits?: number[] | null;
}
type UniformValues = Record<string, { value: unknown; needsUpdate?: boolean }>;
export type UniformUpload = (gl: unknown, seq: readonly ProgramUniform[], values: UniformValues, textures: unknown) => void;

/** The render call being drawn: a new number whenever the frame, camera or scene is not the last draw's; 0 outside a draw. */
let drawing = 0;
let calls = 0;

/** Whether the program already has these splits; the new ones are noted where it has not. */
function sameSplits(u: ProgramUniform, splits: readonly THREE.Vector2[]): boolean {
  const sent = u.cotSplits ??= [];
  let same = sent.length === splits.length * 2;
  sent.length = splits.length * 2;
  for (let i = 0; i < splits.length; i++) {
    const { x, y } = splits[i];
    if (sent[i * 2] !== x || sent[i * 2 + 1] !== y) { same = false; sent[i * 2] = x; sent[i * 2 + 1] = y; }
  }
  return same;
}

/**
 * three's WebGLUniforms.upload, leaving out a frame uniform the program already took from the same object in this render
 * call, and cascade splits whose numbers it already has.
 */
export const uploadFrameUniforms: UniformUpload = (gl, seq, values, textures) => {
  for (let i = 0, n = seq.length; i !== n; ++i) {
    const u = seq[i], v = values[u.id];
    if (v.needsUpdate === false) continue;
    const value = v.value;
    if (u.cotRule === undefined) {
      u.cotRule = u.id === SPLITS ? BY_SPLITS : FRAME_UNIFORMS.has(u.id as string) ? BY_CALL : BY_THREE;
      u.cotFrom = null; u.cotAt = 0; u.cotSplits = null;
    }
    if (u.cotRule === BY_SPLITS) {
      if (sameSplits(u, value as THREE.Vector2[])) continue;
    } else if (u.cotRule === BY_CALL && drawing !== 0 && typeof value === 'object') {
      if (u.cotAt === drawing && u.cotFrom === value) continue;
      u.cotFrom = value;
      u.cotAt = drawing;
    }
    u.setValue(gl, value, textures);
  }
};

interface UniformClass { upload: UniformUpload }
interface DrawnProgram { getUniforms(): { constructor: unknown } }
interface DrawProperties { get(material: THREE.Material): { currentProgram?: DrawnProgram } }

/**
 * Number the render calls around the renderer's draws and put uploadFrameUniforms in three's place. three does not export
 * the uniform class, so it is read from the first program drawn. A renderer without this wrap keeps three's behaviour: the
 * number is 0 outside a wrapped draw.
 */
export function installFrameUniforms(renderer: THREE.WebGLRenderer): void {
  const direct = renderer.renderBufferDirect;
  let installed = false, own = 0, frame = -1;
  let lastCamera: unknown = null, lastScene: unknown = null;
  renderer.renderBufferDirect = function (this: THREE.WebGLRenderer, camera, scene, geometry, material, object, group) {
    // info and properties are read when needed: three makes new ones when a lost context comes back
    const at = this.info.render.frame;
    if (at !== frame || camera !== lastCamera || scene !== lastScene || own === 0) {
      frame = at; lastCamera = camera; lastScene = scene;
      own = ++calls;
    }
    drawing = own;
    try {
      direct.call(this, camera, scene, geometry, material, object, group);
    } finally { drawing = 0; }
    if (installed) return;
    const program = (this as unknown as { properties: DrawProperties }).properties.get(material).currentProgram;
    if (!program) return;
    (program.getUniforms().constructor as UniformClass).upload = uploadFrameUniforms;
    installed = true;
  };
}
