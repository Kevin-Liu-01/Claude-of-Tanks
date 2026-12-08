/**
 * The one way a material hook carries a point to world space (ruinspires-gpu-step-279). three places a vertex by its
 * batch's matrix, then its instance's, then the object's (worldpos_vertex), each under its define; a hook that rebuilt
 * that chain by hand and left a step out drew a batched copy somewhere its plain mesh does not (the props grime missed
 * batchingMatrix, so a fracture body in flight laid its grime at its geometry's own origin). Every hand-built world
 * position in src runs through here, or is a row of the census in worldPositionGlsl.selftest.mjs that says why not.
 *
 * `point` names a vec4 variable in the geometry's own space (w = 1 for a place, 0 for a direction); the statements
 * rewrite it in place. `normal` names a vec3 taken through the batch's and instance's rotation with it (its model step is
 * the caller's: a hook's normal takes mat3(modelMatrix) or the normal matrix by its own law). `model: false` stops
 * before modelMatrix (a place in the object's space, as an instance's own hash wants). `early` reads the batch's matrix
 * by its pars function, for code that runs before batching_vertex declares batchingMatrix in main (color_vertex) or
 * outside main (a function after `#include <batching_pars_vertex>`).
 */
export function worldPositionGlsl(point: string, o: { normal?: string; model?: boolean; early?: boolean } = {}): string {
  const batch = o.early ? 'getBatchingMatrix( getIndirectIndex( gl_DrawID ) )' : 'batchingMatrix';
  const n = o.normal;
  return /* glsl */`
#ifdef USE_BATCHING
  ${point} = ${batch} * ${point};${n ? `\n  ${n} = mat3( ${batch} ) * ${n};` : ''}
#endif
#ifdef USE_INSTANCING
  ${point} = instanceMatrix * ${point};${n ? `\n  ${n} = mat3( instanceMatrix ) * ${n};` : ''}
#endif
${o.model === false ? '' : `  ${point} = modelMatrix * ${point};\n`}`;
}
