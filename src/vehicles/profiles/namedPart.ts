import type { BufferGeometry } from 'three';

/**
 * A part a receipt reads by name after the bucket merge (marksman-t55-skirts-280, Main 2026-11-30: "tag the skirt parts at
 * build ... and have the rays read that tag", not the material). Drawn into an ordinary bucket, the merge keeps its span
 * (the mesh's userData.namedPartRanges: corner slots, as stowageRanges); a ray's hit names it through
 * namedPartAt(mesh, faceIndex). Tagging only: no position, material or seat-role change.
 */
export function namedPart<G extends BufferGeometry>(geometry: G, name: string): G {
  geometry.userData.namedPart = name;
  return geometry;
}

interface NamedPartRange { readonly start: number; readonly count: number; readonly kind?: string }

/** The named part a merged mesh's triangle belongs to, or null. */
export function namedPartAt(mesh: { userData: Record<string, unknown> }, faceIndex: number | null | undefined): string | null {
  const ranges = mesh.userData.namedPartRanges as readonly NamedPartRange[] | undefined;
  if (!ranges || faceIndex == null) return null;
  const slot = faceIndex * 3;
  for (const r of ranges) if (slot >= r.start && slot < r.start + r.count) return r.kind ?? null;
  return null;
}
