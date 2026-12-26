import type { MapSkyConfig } from '../world/maps/horizon.ts';
import { photoSkyOf } from '../world/mapPhotoSkies.ts';

/**
 * garageWeather.ts — a Garage yard's sky: its battlefield's photographed skies (288; world/mapPhotoSkies.ts), and fair
 * weather over the yards whose battlefields are overcast (2026-10-15, the SKY lane; the garage critic re-judge,
 * CRITIC-REJUDGE-20261015: Cinder "no clouds (owner rule)", Ironworks "no cumulus", Frosthollow "a white mound on a white
 * sky. No cumulus").
 *
 * The Garage reads its sky from garageSkyPresets.ts without the battlefield's cloudscape. Frosthollow's, Cinder Junction's
 * and Ironworks' authored overcast (both decks near opaque under a turbid sky) sets the light model's overcast to 0.8,
 * which takes the sun's direct light away (the critics' "light is flat"). A Garage is a presentation scene, and the
 * owner's reference cloud is Verdant's fair-weather cumulus, so these yards take that regime's cloudscape (a
 * shadow-casting cumulus regime is no overcast, so the sun lights the yard). The scattering, fog, sun and grade stay the
 * battlefield's.
 */
type GarageWeather = Readonly<Partial<MapSkyConfig>>;

/** The fair-weather deck fields: thin high cloud, no authored deck altitude, the shade the light model derives. */
const FAIR_DECKS = Object.freeze({ cloudOpacity2: 0.6, cloudAltM: undefined, cloudShadowAmp: undefined });

export const GARAGE_WEATHER: Readonly<Record<string, GarageWeather>> = Object.freeze({
  winter: Object.freeze({ ...FAIR_DECKS, cloudscape: Object.freeze({ regime: 'fair-weather-cumulus', coverage: 0.40 }) }),
  // (2026-10-16: the battlefield's own sky is this cumulus now — the coordinator's ruling, Cinder Junction cumulus everywhere)
  railyard: Object.freeze({ ...FAIR_DECKS, cloudscape: Object.freeze({ regime: 'fair-weather-cumulus', coverage: 0.45, baseM: 1100 }) }),
  foundry: Object.freeze({ ...FAIR_DECKS, cloudscape: Object.freeze({ regime: 'fair-weather-cumulus', coverage: 0.42 }) }),
});

const merged = new WeakMap<object, Readonly<MapSkyConfig>>();

/** The Garage's sky for a destination: its battlefield's (garageSkyPresets.ts), its photographed skies, the fair weather. */
export function withGarageWeather(mapId: string, sky: Readonly<MapSkyConfig>): Readonly<MapSkyConfig> {
  let out = merged.get(sky);
  if (!out) {
    out = Object.freeze({ ...sky, ...photoSkyOf(mapId), ...GARAGE_WEATHER[mapId] }) as Readonly<MapSkyConfig>;
    merged.set(sky, out);
  }
  return out;
}
