/**
 * mapPhotoSkies.ts — each map's photographed skies by the hour (288; engine/photoSkyCatalog.ts). mapAuthoredSky.ts puts a
 * map's set on its sky preset and the Garage its yard's (game/garageWeather.ts); sky.ts shows the one of the hour.
 *
 * The owner's rulings the choices keep: fair-weather cumulus is the reference cloud; the grey broken stratocumulus (Fjord's
 * once) returns nowhere; Mars and the Moon keep the skies they have (null). The arid maps take high cirrus over a clear sky,
 * the monsoon the storm's towers, Whiteout the closed overcast its light is.
 */
import type { PhotoSkySet } from '../engine/photoSkyCatalog.ts';
import type { MapId } from './maps/mapIds.ts';

const set = (day: PhotoSkySet['day'], sunset: PhotoSkySet['sunset'], night: PhotoSkySet['night']): PhotoSkySet =>
  Object.freeze({ day, sunset, night });

export const MAP_PHOTO_SKIES: Readonly<Record<MapId, PhotoSkySet | null>> = Object.freeze({
  verdant: set('kloofendal_48d_partly_cloudy', 'kloppenheim_06', 'clarens_midday'),
  orchard: set('sunflowers', 'grasslands_sunset', 'kloofendal_48d_partly_cloudy'),
  reservoir: set('clarens_midday', 'kloppenheim_06', 'sunflowers'),
  autumn: set('clarens_midday', 'klippad_dawn_2', 'kloofendal_48d_partly_cloudy'),
  frontier: set('sunflowers', 'klippad_dawn_2', 'clarens_midday'),
  steppe: set('ingwe_beach_sunny', 'kloppenheim_06', 'kloofendal_48d_partly_cloudy'),
  cliffbridge: set('kloofendal_48d_partly_cloudy', 'grasslands_sunset', 'clarens_midday'),
  longleaf: set('kloofendal_48d_partly_cloudy', 'citrus_orchard_road', 'clarens_midday'),
  airfield: set('ingwe_beach_sunny', 'industrial_sunset', 'sunflowers'),
  urban: set('sunflowers', 'industrial_sunset', 'kloofendal_48d_partly_cloudy'),
  railyard: set('clarens_midday', 'klippad_dawn_2', 'clarens_midday'),
  foundry: set('kloofendal_48d_partly_cloudy', 'industrial_sunset', 'clarens_midday'),
  blackglass: set('clarens_midday', 'kloppenheim_06', 'kloofendal_48d_partly_cloudy'),
  ruinspires: set('clarens_midday', 'industrial_sunset', 'clarens_midday'),
  skybridge: set('sunflowers', 'kloppenheim_06', 'kloofendal_48d_partly_cloudy'),
  desert: set('waterkloof_farm', 'kloppenheim_06', 'kloofendal_38d_partly_cloudy'),
  oasis: set('waterkloof_farm', 'grasslands_sunset', 'kloofendal_38d_partly_cloudy'),
  badlands: set('waterkloof_farm', 'grasslands_sunset', 'kloofendal_48d_partly_cloudy'),
  titan_gorge: set('ingwe_beach_sunny', 'kloppenheim_06', 'kloofendal_48d_partly_cloudy'),
  caldera: set('kloofendal_38d_partly_cloudy', 'umhlanga_sunrise', 'kloofendal_38d_partly_cloudy'),
  copper_mesa: set('sunflowers', 'klippad_dawn_2', 'kloofendal_48d_partly_cloudy'),
  coastal: set('clarens_midday', 'kloppenheim_06', 'clarens_midday'),
  saltwind: set('ingwe_beach_sunny', 'grasslands_sunset', 'kloofendal_48d_partly_cloudy'),
  fjord: set('kloofendal_48d_partly_cloudy', 'grasslands_sunset', 'clarens_midday'),
  polders: set('ingwe_beach_sunny', 'umhlanga_sunrise', 'sunflowers'),
  delta: set('kloofendal_48d_partly_cloudy', 'citrus_orchard_road', 'clarens_midday'),
  mangrove: set('clarens_midday', 'umhlanga_sunrise', 'kloofendal_48d_partly_cloudy'),
  monsoon: set('quarry_cloudy', 'citrus_orchard_road', 'quarry_cloudy'),
  winter: set('sunflowers', 'kloppenheim_06', 'clarens_midday'),
  alpine: set('kloofendal_38d_partly_cloudy', 'grasslands_sunset', 'kloofendal_38d_partly_cloudy'),
  whiteout: set('snow_field', 'snow_field', 'snow_field'),
  mars: null,
  moon: null,
});

/** The photographed skies a sky preset carries for a map config: none without a catalog map id (a stub, a receipt's harness). */
export function photoSkyOf(id: string | null | undefined): { photoSky: PhotoSkySet } | Record<string, never> {
  const photoSky = id && Object.hasOwn(MAP_PHOTO_SKIES, id) ? MAP_PHOTO_SKIES[id as MapId] : null;
  return photoSky ? { photoSky } : {};
}
