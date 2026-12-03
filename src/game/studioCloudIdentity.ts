// src/game/studioCloudIdentity.ts — the cloud layer the Studio derives from a map's authored sky, and the identity it
// pins across Studio times (its weather offset and its wind). (281, the media lane) One source for the Studio (main.ts's
// light runtime) and for tools/media-r5/fx-veil.mjs, whose model of a take's dust and smoke drifts on the wind the
// Studio's media drift on (fx/worldWind.ts reads that layer's wind aloft brought down to the ground): a leaf, so Node
// imports it without the light runtime's chunk.
import { deriveCloudLayerPreset, type CloudLayerPreset } from '../engine/cloudPresets.ts';
import { DEFAULT_SKY_PRESET } from '../engine/sky.ts';
import type { MapSkyConfig } from '../world/maps/horizon.ts';
import type { StudioCloudIdentity } from './studioLight.ts';

/** The cloud layer derived from a map's authored sky (studioLightRuntime.ts studioAuthoredSky) over the default preset. */
export function studioCloudLayer(authored: MapSkyConfig): CloudLayerPreset {
  return deriveCloudLayerPreset({ ...DEFAULT_SKY_PRESET, ...authored } as Parameters<typeof deriveCloudLayerPreset>[0]);
}

/** The identity the Studio pins across its times: the layer's weather offset and its wind direction. */
export function studioCloudIdentity(authored: MapSkyConfig): StudioCloudIdentity {
  const layer = studioCloudLayer(authored);
  return { offset: [layer.offset[0], layer.offset[1]], windDirRad: layer.windDirRad };
}
