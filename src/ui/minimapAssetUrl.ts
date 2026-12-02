import VERSIONS from './minimapPlateVersions.generated.json' with { type: 'json' };

/**
 * A plate's cache version: the first 12 hex of its bytes' sha256, which the bake writes beside its plate index
 * (tools/minimap-plates.mjs, arch-37). A re-baked plate gets a new URL and every unchanged plate keeps its cache entry
 * (until arch-37 one shared revision moved every URL or none, so a single re-baked plate reached players only once the
 * hour-long cache and its day of stale-while-revalidate ran out). The game ships these versions alone, so the chunk that
 * carries them changes only when a plate's bytes do. '' for a map with no version.
 */
export function minimapPlateVersion(mapId: string, versions: Readonly<Record<string, string>> = VERSIONS): string {
  return Object.hasOwn(versions, mapId) ? versions[mapId] : '';
}

/** Shared by intent prefetch and world activation; `version` overrides the plate's own (capture and test fixtures). */
export function minimapAssetUrl(mapId: string, baseUrl = '/', version?: string): string {
  const assetVersion = version || minimapPlateVersion(mapId);
  return `${baseUrl || '/'}minimaps/${encodeURIComponent(mapId)}.webp${assetVersion ? `?v=${assetVersion}` : ''}`;
}
