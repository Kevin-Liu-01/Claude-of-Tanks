import PLATES from '../../public/minimaps/plates.json' with { type: 'json' };

type PlateIndex = { plates: Readonly<Record<string, { sha256: string }>> };

/**
 * A plate's cache version: the first 12 hex of its bytes' sha256, read from the plate index the bake writes
 * (tools/minimap-plates.mjs, arch-37). A re-baked plate gets a new URL and every unchanged plate keeps its cache entry
 * (until arch-37 one shared revision moved every URL or none, so a single re-baked plate reached players only once the
 * hour-long cache and its day of stale-while-revalidate ran out). '' for a map with no row.
 */
export function minimapPlateVersion(mapId: string, index: PlateIndex = PLATES): string {
  return Object.hasOwn(index.plates, mapId) ? index.plates[mapId].sha256.slice(0, 12) : '';
}

/** Shared by intent prefetch and world activation; `version` overrides the plate's own (capture and test fixtures). */
export function minimapAssetUrl(mapId: string, baseUrl = '/', version?: string): string {
  const assetVersion = version || minimapPlateVersion(mapId);
  return `${baseUrl || '/'}minimaps/${encodeURIComponent(mapId)}.webp${assetVersion ? `?v=${assetVersion}` : ''}`;
}
