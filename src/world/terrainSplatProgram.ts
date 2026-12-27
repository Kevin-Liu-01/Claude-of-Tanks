/**
 * terrainSplatProgram.ts — the ground's program compiled per map (ground-290): the map's fixed terms fold into constants
 * (terrainSplatFold.ts), the blocks they switch off leave the source (terrainSplatPrune.ts), and the folded values'
 * signature keys the program, so two maps, or two builds of one map, share a program only when every folded value agrees.
 */
import type * as THREE from 'three';
import { foldSplatUniforms, splatFoldEnabled, splatFoldNames, splatFoldSignature } from './terrainSplatFold.ts';
import { foldedSplatConstants, pruneFoldedSplatBranches } from './terrainSplatPrune.ts';

type MaterialShader = Parameters<THREE.MeshStandardMaterial['onBeforeCompile']>[0];

/**
 * @param assign binds every uniform of the program to a shader (run once here to read the folded values, and per compile)
 */
export function perMapSplatProgram(
  mat: THREE.Material,
  splat: Parameters<typeof splatFoldNames>[0],
  assign: (shader: MaterialShader) => void,
): { key(): string; compiled(write: (shader: MaterialShader) => void): (shader: MaterialShader) => void } {
  const names = splatFoldNames(splat);
  // the assignments also hand the compiled program's uniforms to userData: a read of the values puts those back
  const { sunDirUniform, splatUniforms } = mat.userData;
  const probe = { uniforms: {} } as unknown as MaterialShader;
  assign(probe);
  if (sunDirUniform === undefined) delete mat.userData.sunDirUniform; else mat.userData.sunDirUniform = sunDirUniform;
  if (splatUniforms === undefined) delete mat.userData.splatUniforms; else mat.userData.splatUniforms = splatUniforms;
  const signature = splatFoldSignature(probe.uniforms as Record<string, { value: unknown }>, names);
  return {
    key: () => (splatFoldEnabled() ? `-${signature}` : ''),
    compiled: (write) => (shader) => {
      assign(shader);
      write(shader);
      if (!splatFoldEnabled()) return;
      const folded = foldSplatUniforms(shader.fragmentShader, shader.uniforms, names).source;
      shader.fragmentShader = pruneFoldedSplatBranches(folded, foldedSplatConstants(folded, names)).source;
    },
  };
}
