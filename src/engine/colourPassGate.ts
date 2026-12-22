/**
 * colourPassGate.ts (2026-12-21, occlusion-cull-287): the slot the world on screen puts its view gate in (engine/
 * viewGate.ts, loaded with the world). A live battle frame opens it round its draws (mainFrameRuntime.ts) and the scene
 * pass asks it before and after its one `renderer.render` (sceneSourcePass.ts); a warm, a capture, the Studio and the
 * killcam never open it and draw everything. This module rides the entry chunk, so it holds the slot alone.
 */
import type { Camera, Object3D, WebGLRenderer } from 'three';

export interface GatedVehicle {
  readonly isPlayer?: boolean;
  readonly combat?: { readonly destroyed?: boolean } | null;
  readonly visual?: { readonly root?: Object3D | null } | null;
}
export interface ColourPassGate {
  /** Take what cannot reach the screen out of the render about to start (`vehicles` null: no vehicle may be left out). */
  before(renderer: WebGLRenderer, camera: Camera, vehicles: readonly GatedVehicle[] | null): void;
  /** Everything is back (the shadow maps' render has seen to it already, unless the render threw). */
  after(): void;
}

export const colourPass: { gate: ColourPassGate | null; open: boolean; vehicles: readonly GatedVehicle[] | null } = {
  gate: null, open: false, vehicles: null,
};
