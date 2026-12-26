/** skyWind.ts — the wind a sky preset carries (world/sceneWind.ts): the clouds' drift aloft and the ground's wind. */

/** The scene wind a sky preset carries (world/sceneWind.ts SceneWind): the surface wind and its drift aloft. */
export interface SkySceneWind {
  /** The clouds' drift: the surface wind veered with height (degrees). */
  cloudDirDeg: number;
  /** The surface wind's unit vector (world xz) and its speed near the ground (m/s): the trees' and the grass' sway. */
  dirX?: number;
  dirZ?: number;
  speed?: number;
}

/**
 * (281 follow-up, Kevin's ruling: smoke follows the trees) The sky's ground wind (m/s, world xz): its scene wind's surface
 * wind, unveered — the one wind the trees, the grass, the smoke, the dust and the near-ground clouds share near the ground.
 * sky.ts publishes it with each preset (scene.userData.surfaceWind) and fx/worldWind.ts reads it; the veer
 * (cloudDirDeg) stays aloft, on the clouds. Null for a sky without a scene wind (a harness stub, the Garage).
 */
export function skySurfaceWind(sky: { sceneWind?: SkySceneWind | null } | null | undefined): { x: number; z: number } | null {
  const w = sky?.sceneWind;
  if (!w || !Number.isFinite(w.dirX) || !Number.isFinite(w.dirZ) || !Number.isFinite(w.speed)) return null;
  return { x: (w.dirX as number) * (w.speed as number), z: (w.dirZ as number) * (w.speed as number) };
}

/** The clouds' drift under a sky preset: toward `deg` (from +X toward +Z) at `ms` aloft, over the ground wind's speed. */
export function skyCloudDrift(sky: { sceneWind?: SkySceneWind | null; sunAzimuthDeg: number }): { deg: number; ms: number } {
  return { deg: sky.sceneWind?.cloudDirDeg ?? sky.sunAzimuthDeg + 90, ms: Math.min(14, Math.max(4, (sky.sceneWind?.speed ?? 4) * 1.6)) };
}
