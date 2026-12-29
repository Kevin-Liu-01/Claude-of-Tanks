// src/vehicles/hullTextureLayers.ts — the tanks' small shared maps as the layers of two array textures (pipelines-292).
//
// A tank's stowage and rubber draw with maps of their own (jerry cans, canvas, the rubber's grime, roughness and pebble
// grain), and a map of its own is a draw of its own. The whole near hull draw (nearHullDraw.ts) reads them as layers of
// one array instead, so those parts join it. A layer holds the map's own texels: a map smaller than the layer is
// repeated across it (its UVs times `tiling`), so every texel, wrap and mip down to the map's last is the map's own.
// The painters share their canvases across the fleet, so a layer is keyed by its image and counted by its users.
import * as THREE from 'three';

interface Layers { readonly texture: THREE.DataArrayTexture; readonly size: number; readonly held: Map<object, { layer: number; users: number; version: number }> }
/** The colour maps (sRGB), 128 px: the stowage's; the data maps (linear), 256 px: the rubber's three. */
const COLOR = { size: 128, layers: 32, colorSpace: THREE.SRGBColorSpace };
const DATA = { size: 256, layers: 6, colorSpace: THREE.NoColorSpace };
let color: Layers | null = null, data: Layers | null = null;

function create({ size, layers, colorSpace }: typeof COLOR | typeof DATA): Layers {
  const texture = new THREE.DataArrayTexture(new Uint8Array(size * size * 4 * layers), size, size, layers);
  texture.colorSpace = colorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return { texture, size, held: new Map() };
}
const colorLayers = (): Layers => color ??= create(COLOR);
const dataLayers = (): Layers => data ??= create(DATA);
/** The two arrays, for the program's samplers. */
export const hullColorArray = (): THREE.DataArrayTexture => colorLayers().texture;
export const hullDataArray = (): THREE.DataArrayTexture => dataLayers().texture;

export interface LayerLease {
  readonly layer: number;
  readonly tiling: number;
  /** The map was painted again since (a camouflage repaint draws the kit's canvas anew): lease it again. */
  stale(): boolean;
  release(): void;
}

const sideOf = (map: THREE.Texture): number => {
  const image = map.image as { width?: number; height?: number } | null;
  return image && image.width === image.height ? image.width ?? 0 : 0;
};
/** Whether a layer can stand in for `map` texel for texel. */
export function layerable(map: THREE.Texture, srgb: boolean): boolean {
  const side = sideOf(map), size = srgb ? COLOR.size : DATA.size;
  return side > 0 && size % side === 0 && (map.colorSpace === THREE.SRGBColorSpace) === srgb && !(map as THREE.CompressedTexture).isCompressedTexture
    && map.wrapS === THREE.RepeatWrapping && map.wrapT === THREE.RepeatWrapping && map.channel === 0
    && map.repeat.x === 1 && map.repeat.y === 1 && map.offset.x === 0 && map.offset.y === 0 && map.rotation === 0
    && map.minFilter === THREE.LinearMipmapLinearFilter && map.magFilter === THREE.LinearFilter;
}

/** The map's texels, first row first as the GPU holds them, or null when they cannot be read or are not opaque. */
function texelsOf(map: THREE.Texture, side: number): Uint8ClampedArray | Uint8Array | null {
  const image = map.image as { data?: Uint8Array | Uint8ClampedArray };
  let texels: Uint8ClampedArray | Uint8Array | null = null;
  if (image.data) {
    if (image.data.length === side * side * 4) texels = image.data;
  } else {
    const canvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(side, side)
      : Object.assign(document.createElement('canvas'), { width: side, height: side });
    const context = canvas.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
    if (!context) return null;
    context.drawImage(map.image as CanvasImageSource, 0, 0);
    texels = context.getImageData(0, 0, side, side).data;
  }
  if (!texels) return null;
  for (let i = 3; i < texels.length; i += 4) if (texels[i] !== 255) return null;
  if (!map.flipY) return texels;
  const flipped = new Uint8Array(texels.length), row = side * 4;
  for (let y = 0; y < side; y++) flipped.set(texels.subarray((side - 1 - y) * row, (side - y) * row), y * row);
  return flipped;
}

/** Take a layer for `map` (null: no layer can stand in for it, or none is free). */
export function leaseLayer(map: THREE.Texture, srgb: boolean): LayerLease | null {
  if (!layerable(map, srgb)) return null;
  const { texture, size, held } = srgb ? colorLayers() : dataLayers(), key = map.image as object, side = sideOf(map);
  let entry = held.get(key);
  const version = map.source.version;
  if (!entry || entry.version < version) {
    const used = new Set([...held.values()].map(({ layer }) => layer));
    let layer = entry?.layer ?? 0;
    while (!entry && used.has(layer)) layer++;
    if (layer >= texture.image.depth) return null;
    const texels = texelsOf(map, side);
    if (!texels) return null;
    const out = texture.image.data as Uint8Array, start = layer * size * size * 4, row = side * 4;
    for (let y = 0; y < size; y++) {
      const from = (y % side) * row;
      for (let x = 0; x < size; x += side) out.set(texels.subarray(from, from + row), start + (y * size + x) * 4);
    }
    texture.addLayerUpdate(layer);
    texture.needsUpdate = true;
    held.set(key, entry = { layer, users: entry?.users ?? 0, version });
  }
  entry.users++;
  let released = false;
  return { layer: entry.layer, tiling: size / side, stale: () => map.source.version > version,
    release() {
      if (released) return;
      released = true;
      const holds = held.get(key);
      if (holds && --holds.users === 0) held.delete(key);
    } };
}
