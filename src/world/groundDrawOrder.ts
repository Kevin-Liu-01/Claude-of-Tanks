import { LessDepth, type Mesh, type Object3D } from 'three';

/**
 * The ground's place in the opaque list (ground-order-292): after everything of render order 0, before the overlays' 1.
 * The opaque sort goes by program (engine/opaqueProgramOrder.ts) and the ground's program links first, so its costly
 * pixels were shaded behind every building, tank and tree that then covered them. Drawn last, the depth test drops them.
 */
export const GROUND_RENDER_ORDER = 0.5;

/**
 * Give the terrain's ground (the meshes drawn with its splat material: the chunks and the horizon ring) that place.
 * What stands in the ground crosses it at depths equal to the bit, and the surface drawn last wins such a tie, so the
 * ground also has to be nearer, not as near, to cover: a plant's foot and a wall's keep the pixels they had.
 */
export function drawGroundLast(terrain: Object3D): void {
  terrain.traverse((object) => {
    const mesh = object as Mesh;
    if (!mesh.isMesh || Array.isArray(mesh.material) || !mesh.material.userData.groundClock) return;
    mesh.renderOrder = GROUND_RENDER_ORDER;
    mesh.material.depthFunc = LessDepth;
  });
}
