import type { Matrix4, Object3D, Texture } from 'three';

/**
 * pieceFrames.ts (draw-batching-287): what another material must know to draw a vehicle's merged hull draw
 * (vehicles/farHullDraw.ts). Its vertices sit in their pieces' own frames (the hull, the turret, the gun) and name their
 * piece; the draw's own program moves each by its owner's matrix. A view that swaps the material for the draw (the
 * thermal sight's heat stand-ins) takes the same frames from here, or every turret would fall onto the hull's origin.
 */
export interface PieceFrames {
  readonly maxParts: number;
  readonly uniforms: { readonly uFarParts: { value: Matrix4[] }; readonly uFarRecords: { value: Texture } };
}

/** The record's switch bits that hold a piece's part in the heat map (heatPartOf: 0 to 2). */
export const HEAT_PART_SHIFT = 4;

/** Where three's project_vertex stood in the merged draw's expanded vertex stage (`farModel` is the piece's model matrix):
 * a skin over the vehicle's materials (game/juggernautVisual.ts) writes its varying there. */
export const PIECE_PROJECTED = '/* cot:piece-projected */';

const frames = new WeakMap<Object3D, PieceFrames>();
export function setPieceFrames(mesh: Object3D, of: PieceFrames): void { frames.set(mesh, of); }
export function pieceFramesOf(mesh: Object3D): PieceFrames | undefined { return frames.get(mesh); }

/** The frames in a program that still includes three's chunks: position and normal by the piece's owner, a hidden piece out
 * of the clip volume, a wheel layer out from its wheel's plane, the piece's heat part in `vPieceHeat`. */
export function installPieceFrames(shader: { uniforms: Record<string, unknown>; vertexShader: string }, of: PieceFrames): void {
  Object.assign(shader.uniforms, of.uniforms);
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>
attribute float farPiece;
uniform highp sampler2D uFarRecords;
uniform mat4 uFarParts[ ${of.maxParts} ];
flat varying float vPieceHeat;
vec4 pieceRecord( int texel ) { return texelFetch( uFarRecords, ivec2( texel, int( farPiece + 0.5 ) ), 0 ); }
mat4 pieceFrame() { return uFarParts[ int( pieceRecord( 2 ).x + 0.5 ) ]; }`)
    .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
  objectNormal = mat3( pieceFrame() ) * objectNormal;`)
    .replace('#include <begin_vertex>', `#include <begin_vertex>
  transformed = ( pieceFrame() * vec4( transformed, 1.0 ) ).xyz;
  #ifdef USE_INSTANCING
    transformed.x += sign( instanceMatrix[ 3 ].x ) * pieceRecord( 6 ).x;
  #endif
  vPieceHeat = float( ( int( pieceRecord( 1 ).w + 0.5 ) >> ${HEAT_PART_SHIFT} ) & 3 );`)
    .replace('#include <clipping_planes_vertex>', `#include <clipping_planes_vertex>
  if ( pieceRecord( 3 ).y < 0.5 ) gl_Position = vec4( 0.0, 0.0, 2.0, 1.0 );`);
}

/** A mesh's part in the heat map: 0 the hull and turret, 1 the running gear, 2 the gun (its recoiling barrel). */
const GEAR_NAME = /gear|track|wheel|sprocket|idler|roller|bogie|suspension|tire|tyre/i;
/** the hull's own plates over the running gear (track guards, fenders, skirts) and the fittings stowed on it */
const HULL_OVER_GEAR = /guard|fender|skirt|mudflap/i;
export function heatPartOf(mesh: Object3D, root: Object3D): number {
  let gear = false, hull = false;
  for (let o: Object3D | null = mesh; o && o !== root; o = o.parent) {
    const n = o.name || '';
    if (n === 'rig_gun' || n === 'rig_recoil' || n === 'rig_muzzle') return 2;
    if (n === 'rig_turret' || n.startsWith('fitting') || HULL_OVER_GEAR.test(n)) hull = true;
    if (GEAR_NAME.test(n)) gear = true;
  }
  return gear && !hull ? 1 : 0;
}

/** How many times a vehicle gained meshes after its build (its far stand-ins, its merged draws): a view that keeps a list
 * of its meshes lists them again when this moves. */
const meshRevisions = new WeakMap<Object3D, number>();
export function noteVehicleMeshes(root: Object3D): void { meshRevisions.set(root, vehicleMeshRevision(root) + 1); }
export function vehicleMeshRevision(root: Object3D): number { return meshRevisions.get(root) ?? 0; }
