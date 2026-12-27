/**
 * photoSkyCatalog.ts — the photographed skies the game ships (288; CC0, Poly Haven, docs/ATTRIBUTION.md), one row per
 * panorama under public/textures/sky/ (and its half-size copy under public/textures/sky/half/), written by
 * tools/encode-photo-sky.py. Pure: no three, so the map table (world/mapPhotoSkies.ts), the tools and the receipts read it.
 */

/** One photo: where its sun stands (degrees; azimuth along +u), whether the game draws the sun's disc over it, and its brightness over the common level. */
export interface PhotoSkySpec {
  readonly sunEl: number;
  readonly sunAz: number;
  readonly disc: boolean;
  readonly level?: number;
  /** How openly its sun shines, for the lens flare and the sun shafts (0 behind its clouds .. 1, a drawn disc's). */
  readonly open?: number;
  /** The red over blue under which its sky is clear blue (PHOTO_SKY_BLUE); lower where its clouds are blue-grey. */
  readonly blue?: number;
  /** Its clouds' shadows on the ground, over the common depth: less under a cover the light model already dims the sun for. */
  readonly shade?: number;
}

/** The common clear blue (photoSky.ts photoClearOf). */
export const PHOTO_SKY_BLUE = 0.55;

export const PHOTO_SKIES = {
  // by day
  kloofendal_48d_partly_cloudy: { sunEl: 48.0, sunAz: 214.3, disc: true },
  kloofendal_38d_partly_cloudy: { sunEl: 37.8, sunAz: 216.0, disc: true },
  clarens_midday: { sunEl: 26.9, sunAz: 216.0, disc: false, open: 0.3, blue: 0.48 },
  sunflowers: { sunEl: 43.1, sunAz: 216.0, disc: true, blue: 0.48 },
  ingwe_beach_sunny: { sunEl: 67.3, sunAz: 216.0, disc: true },
  waterkloof_farm: { sunEl: 35.3, sunAz: 216.0, disc: true, level: 1.4 },
  quarry_cloudy: { sunEl: 56.8, sunAz: 267.7, disc: false, level: 0.68, blue: 0.4, shade: 0.5 },
  snow_field: { sunEl: 16.7, sunAz: 223.4, disc: false },
  // at sunset
  kloppenheim_06: { sunEl: 4.8, sunAz: 220.6, disc: false, open: 0.7 },
  grasslands_sunset: { sunEl: 4, sunAz: 215.5, disc: false, open: 0.7 },
  klippad_dawn_2: { sunEl: 4, sunAz: 215.5, disc: false, open: 0.7 },
  citrus_orchard_road: { sunEl: 3.3, sunAz: 208.7, disc: false, open: 0.7 },
  umhlanga_sunrise: { sunEl: 5.4, sunAz: 231.5, disc: false, open: 0.7 },
  industrial_sunset: { sunEl: 4.0, sunAz: 216.4, disc: false, open: 0.7 },
} as const satisfies Record<string, PhotoSkySpec>;

export type PhotoSkyId = keyof typeof PHOTO_SKIES;

/** A map's three photos, one per time of day. */
export interface PhotoSkySet {
  readonly day: PhotoSkyId;
  readonly sunset: PhotoSkyId;
  readonly night: PhotoSkyId;
}

/** The encoding's shoulder: a texel holds (r / (r + SHOULDER))^(1/2.2), r the radiance over the photo's own anti-sun horizon. */
export const PHOTO_SKY_SHOULDER = 3;

/** The sun elevation (degrees) up to which a sky is a sunset's or a sunrise's, and the dome brightness under which it is a night's. */
const SUNSET_MAX_ELEVATION_DEG = 10;
const NIGHT_MAX_INTENSITY = 0.19;

/** The photo a sky preset shows: its set's night under a dimmed dome, its sunset under a low sun, its day otherwise. */
export function photoSkyFor(sky: {
  readonly photoSky?: PhotoSkySet | null; readonly skyIntensity: number; readonly sunElevationDeg: number;
}): PhotoSkyId | null {
  const set = sky.photoSky;
  if (!set) return null;
  if (sky.skyIntensity <= NIGHT_MAX_INTENSITY) return set.night;
  return sky.sunElevationDeg <= SUNSET_MAX_ELEVATION_DEG ? set.sunset : set.day;
}

/** Where a photo is served: the full panorama (8192 x 2048) or its half (4096 x 1024). */
export function photoSkyUrl(id: PhotoSkyId, half: boolean): string {
  return `/textures/sky/${half ? 'half/' : ''}${id}.webp`;
}
