// garageWeather.selftest.mjs — a Garage yard's sky: its battlefield's photographed skies on every yard (288), and the fair
// weather over the overcast battlefields' yards (2026-10-15, the SKY lane; the garage critic re-judge: Cinder, Ironworks and
// Frosthollow "no clouds", "a white mound on a white sky").
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { GARAGE_WEATHER, withGarageWeather } from './garageWeather.ts';
import { GARAGE_SKY_PRESETS, getGarageSkyPreset } from './garageSkyPresets.ts';
import { photoSkyFor } from '../engine/photoSkyCatalog.ts';
import { resolveOvercast } from '../engine/lightModelCore.ts';
import { resolveCloudBase } from '../engine/cloudBase.ts';
import { CLOUDSCAPE_REGIMES } from '../engine/cloudscapes.ts';
import { DEFAULT_SKY_PRESET } from '../engine/sky.ts';
import { getMapConfig } from '../world/maps/index.ts';
import { MAP_PHOTO_SKIES, photoSkyOf } from '../world/mapPhotoSkies.ts';

const DECLARED = ['winter', 'railyard', 'foundry'];
assert.deepEqual(Object.keys(GARAGE_WEATHER).sort(), [...DECLARED].sort(), 'Frosthollow, Cinder Junction and Ironworks alone');

// the weather only: the decks and the cloudscape; never the sun (the Garage's elevation and azimuth trim is the garage
// lane's, garageSkyPresets.ts), the scattering, the fog, the light or the grade
const WEATHER_KEYS = new Set(['cloudOpacity2', 'cloudAltM', 'cloudShadowAmp', 'cloudscape']);
for (const [id, w] of Object.entries(GARAGE_WEATHER)) {
  for (const key of Object.keys(w)) assert.ok(WEATHER_KEYS.has(key), `${id}: ${key} is not weather`);
  assert.equal(w.cloudscape.regime, 'fair-weather-cumulus', `${id}: Verdant's cloud, the owner's reference`);
  assert.ok(CLOUDSCAPE_REGIMES[w.cloudscape.regime], `${id}: a known regime`);
  assert.ok(w.cloudscape.coverage >= 0.3 && w.cloudscape.coverage <= 0.5, `${id}: scattered cumulus, not a deck`);
  if (id === 'railyard') {
    const pick = (c) => ['regime', 'coverage', 'baseM'].map((k) => c[k]);
    assert.deepEqual(pick(w.cloudscape), pick(getMapConfig('railyard').clouds), 'Cinder Junction: the yard stands under the battlefield\'s own cumulus');
  }
  assert.ok(Object.isFrozen(w) && Object.isFrozen(w.cloudscape));
}

// every other destination is its battlefield's sky, with its photographed skies
for (const id of Object.keys(GARAGE_SKY_PRESETS)) {
  if (DECLARED.includes(id)) continue;
  assert.deepEqual(withGarageWeather(id, getGarageSkyPreset(id)), { ...getGarageSkyPreset(id), ...photoSkyOf(id) }, `${id} untouched but for its photographs`);
}

// the suns the Garage may stand its yards under: the battlefield's own and the Garage trim's range (28-38 degrees, the
// three-quarter back lights at azimuth 163 and 283): every yard shows its battlefield's day
const SUNS = [{}, { sunElevationDeg: 28, sunAzimuthDeg: 163 }, { sunElevationDeg: 38, sunAzimuthDeg: 283 }];
for (const id of Object.keys(GARAGE_SKY_PRESETS)) {
  for (const sun of SUNS.slice(DECLARED.includes(id) ? 0 : 1)) {
    const sky = { ...DEFAULT_SKY_PRESET, ...withGarageWeather(id, getGarageSkyPreset(id)), ...sun };
    assert.equal(photoSkyFor(sky), MAP_PHOTO_SKIES[id]?.day ?? null, `${id}: the yard's sky is its battlefield's by day`);
    if (!DECLARED.includes(id)) continue;
    assert.equal(withGarageWeather(id, getGarageSkyPreset(id)), withGarageWeather(id, getGarageSkyPreset(id)), 'one frozen copy');
    assert.equal(resolveCloudBase({ clouds: sky.cloudscape, sky }).deck, false, `${id}: no stratus sheet`);
    assert.equal(resolveOvercast(sky), 0, `${id}: the sun lights the yard (the cumulus regime casts shadows)`);
    // (the battlefield's own sky block is the overcast for Frosthollow; Cinder Junction's battlefield is the same hazy
    // summer cumulus its yard draws: the coordinator's ruling, 2026-10-16; Ironworks' since the 228 census, 2026-10-18)
    if (id === 'winter') assert.ok(resolveOvercast({ ...getGarageSkyPreset(id), ...sun }) > 0.5, `${id}: (the battlefield's own sky is the overcast)`);
  }
}

// every Garage sky read takes the weather: one function (main.ts garageSkyFor) for the presentation preset, the Garage sky
// config and the per-pack environment bakes (garage-env-276)
const main = readFileSync(new URL('../main.ts', import.meta.url), 'utf8');
assert.equal(main.split('withGarageWeather(variant.mapId, getGarageSkyPreset(variant.mapId))').length - 1, 1, 'one Garage sky read');
assert.equal(main.split('getGarageSkyPreset(variant.mapId)').length - 1, 1, 'no Garage sky read without the weather');
assert.match(main, /return garageSkyFor\(variant\);/, 'the Garage sky config reads it');
assert.match(main, /sky\.applyPresentationPreset\(garageSkyFor\(variant\), scene\);/, 'the presentation preset reads it');
assert.match(main, /presetFor: garageSkyFor,/, 'the per-pack environment bakes read it');
console.log(`garageWeather.selftest: ${Object.keys(GARAGE_SKY_PRESETS).length} yards under their battlefields' photographed days; ${DECLARED.join(', ')} under fair-weather cumulus, the light model's sun clear at ${SUNS.length} suns each PASS`);
