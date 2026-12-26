// src/world/mapAuthoredSky.ts — a map's authored sky: the one builder every path that shows a map's sky starts from.
//
// (281, the studio-wind lane) The sky block, the cloudscape (its `clouds` block, round 71) and the scene wind
// (world/sceneWind.ts, 2026-10-05) ride together. Four paths built this by hand: the battle atmosphere's authored preset
// and the live world's light (main.ts), the world activation's restoreAtmosphere and the Studio's light runtime. The
// Studio's copy lacked the scene wind, so its clouds and the media riding their wind (fx/worldWind.ts) drifted on the
// legacy wind (the authored sun's azimuth + 90°), nearly opposite the battle's on most maps. One builder, so the paths
// cannot diverge: studioWind.selftest holds the Studio's wind to the battle's on every map.
import type { CloudscapeConfig } from '../engine/cloudscapes.ts';
import type { MapSkyConfig } from './maps/horizon.ts';
import { photoSkyOf } from './mapPhotoSkies.ts';
import { sceneWindOf } from './sceneWind.ts';

/** The fields of a map config that make its authored sky (a stub without an id carries no scene wind). */
export interface MapSkySource {
  readonly id?: string;
  readonly sky?: MapSkyConfig | null;
  readonly clouds?: CloudscapeConfig | null;
}

/** A map's authored sky: its sky block (byte-identical to the Garage's copy), its cloudscape, its photographed skies (288)
 * and its scene wind. */
export function mapAuthoredSky(config: MapSkySource): MapSkyConfig {
  return { ...(config.sky ?? {}), ...(config.clouds ? { cloudscape: config.clouds } : {}), ...photoSkyOf(config.id), ...sceneWindOf(config) };
}
