// 2026-10-13 (the owner, on the site's map wall: "for clouds, the ones that have been good are the ones depicted in this
// verdant and bad is fjord. no more of the cloud type depicted in fjord pls"): the broken stratocumulus — a lumpy grey deck
// with breaks and heavy dark bases — is banned. This receipt keeps it out of every path that can put clouds in a sky. (288:
// the clouds are photographs) A map's sky is its row of world/mapPhotoSkies.ts: no photo of a broken grey deck is in the
// catalog, only Whiteout shows a closed overcast, and the maps that once carried the deck show the owner's reference sky's
// kind, sun-lit cumulus over blue, at every time, in battle, in the Studio and in their Garage. The regime vocabulary still
// sets the light, the far country's cap and the wind (cloudBase.ts, lightModelCore.ts), so it stays clean of the deck too.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CLOUDSCAPE_REGIMES, CLOUDSCAPE_REGIME_NAMES, isCloudscapeRegime } from './cloudscapes.ts';
import { DEFAULT_SKY_PRESET } from './sky.ts';
import { MARS_SKY_PRESET } from './marsAtmosphere.ts';
import { PHOTO_SKIES, photoSkyFor } from './photoSkyCatalog.ts';
import { BATTLE_WEATHER_BIOMES, battleTimePreset, createBattleAtmosphereRuntime } from './battleAtmosphereRuntime.ts';
import { BATTLE_TIMES } from './battleWeatherPolicy.ts';
import { resolveOvercast } from './lightModelCore.ts';
import { resolveCloudBase } from './cloudBase.ts';
import { MAP_IDS } from '../world/maps/catalog.ts';
import { getMapConfig } from '../world/maps/index.ts';
import { mapAuthoredSky } from '../world/mapAuthoredSky.ts';
import { resolveTreeWind } from '../world/treeClimate.ts';
import { horizonPanoramaDeckM } from '../world/maps/horizon.ts';
import { GARAGE_SKY_PRESETS } from '../game/garageSkyPresets.ts';
import { withGarageWeather } from '../game/garageWeather.ts';
import { STUDIO_TIMES, planStudioLight } from '../game/studioLight.ts';

const BANNED = 'broken-stratocumulus';
/** The maps that carried the deck, and those the 2026-10-15 enforcement and after moved off a broken or closed grey one. */
const FORMER = Object.freeze(['fjord', 'polders', 'copper_mesa']);
const MOVED = Object.freeze(['blackglass', 'urban', 'railyard', 'foundry', 'winter']);
/** The photos under a closed or a storm sky; every other shows its clouds sun-lit over blue (or a sunset's). */
const CLOSED_PHOTO = 'snow_field', STORM_PHOTO = 'quarry_cloudy';
const here = (file) => readFileSync(new URL(file, import.meta.url), 'utf8');

// ---- the vocabulary: the regime is gone from the union, the table and the guard
assert.ok(!isCloudscapeRegime(BANNED), 'broken-stratocumulus is no cloudscape regime');
assert.ok(!Object.hasOwn(CLOUDSCAPE_REGIMES, BANNED) && !CLOUDSCAPE_REGIME_NAMES.includes(BANNED), 'and has no row');
assert.doesNotMatch(here('./cloudscapes.ts').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, ''), /broken-stratocumulus/,
  'cloudscapes.ts names it only in its history note');

// the sky a battle starts from (main.ts getAuthoredPreset; the battle atmosphere applies Mars' preset itself)
const authoredOf = (id) => ({ ...DEFAULT_SKY_PRESET, ...(id === 'mars' ? MARS_SKY_PRESET : mapAuthoredSky(getMapConfig(id))) });
const skyMaps = MAP_IDS.filter((id) => id !== 'moon' && id !== 'mars'); // (the space maps keep their own skies: mapPhotoSkies.selftest)
/** The photo a sky shows, held to the ruling. */
const shown = (id, preset, at) => {
  const photo = photoSkyFor(preset);
  assert.ok(photo && Object.hasOwn(PHOTO_SKIES, photo), `${at}: a photograph of the catalog (${photo})`);
  assert.equal(photo === CLOSED_PHOTO, id === 'whiteout', `${at}: a closed overcast over Whiteout alone (${photo})`);
  assert.ok(photo !== STORM_PHOTO || id === 'monsoon', `${at}: the storm over the monsoon alone (${photo})`);
  return photo;
};

// ---- every map at every battle time
for (const id of skyMaps) {
  const cfg = getMapConfig(id);
  assert.ok(cfg.clouds && isCloudscapeRegime(cfg.clouds.regime) && cfg.clouds.regime !== BANNED, `${id} authors a known regime`);
  for (const time of ['sunset', 'night']) {
    assert.ok(!cfg.clouds[time] || !Object.hasOwn(cfg.clouds[time], 'regime'), `${id}: a ${time} override cannot switch the regime`);
  }
  const base = resolveCloudBase(cfg);
  assert.ok(!base.deck || base.closed, `${id}: a deck is closed or the sky is cumulus (the light of a broken grey deck is banned with its look)`);
  for (const time of BATTLE_TIMES) shown(id, battleTimePreset(authoredOf(id), time === 'day' ? null : time), `${id} at ${time}`);
}

// ---- the battle weather variants: every seed's pick on every map, through the runtime that applies it
{
  let current = null;
  const applied = [];
  const runtime = createBattleAtmosphereRuntime({ getAuthoredPreset: () => current, applyPreset: (preset) => applied.push(preset) });
  const seen = new Set();
  for (const id of MAP_IDS) {
    current = authoredOf(id);
    for (let seed = 1; seed <= 24; seed++) {
      runtime.prepare(seed * 7919, id);
      const weather = runtime.weather;
      assert.deepEqual(Object.keys(weather).filter((k) => /cloud|scape/i.test(k)), ['cloudOpacityMultiplier'], 'a variant names no cloud type');
      assert.equal(weather.cloudOpacityMultiplier, 1, 'a variant never thickens the sky');
      seen.add(`${BATTLE_WEATHER_BIOMES[id]}:${weather.timeOfDay}`);
      if (skyMaps.includes(id)) shown(id, { ...DEFAULT_SKY_PRESET, ...applied.at(-1) }, `${id} seed ${seed} (${weather.timeOfDay})`);
    }
    runtime.reset();
  }
  runtime.dispose();
  for (const time of BATTLE_TIMES) assert.ok([...seen].some((k) => k.endsWith(`:${time}`)), `the seeds reach a ${time} battle`);
}

// ---- Scene Studio's time plans, and the Garage's yards
for (const id of skyMaps) {
  for (const time of STUDIO_TIMES) {
    const plan = planStudioLight(id, authoredOf(id), time, null);
    assert.notEqual(plan.sky.cloudscape?.regime, BANNED, `Studio ${id} ${time}: the plan's cloudscape`);
    shown(id, plan.sky, `Studio ${id} ${time}`);
  }
}
for (const [id, sky] of Object.entries(GARAGE_SKY_PRESETS)) {
  if (skyMaps.includes(id)) shown(id, { ...DEFAULT_SKY_PRESET, ...withGarageWeather(id, sky) }, `Garage ${id}`);
}

// ---- the maps off the deck: the owner's cumulus sky, the sun not cut, the far summits and the wind as they were
for (const id of [...FORMER, ...MOVED]) {
  const cfg = getMapConfig(id);
  assert.equal(cfg.clouds.regime, 'fair-weather-cumulus', `${id} authors Verdant's regime`);
  assert.equal(resolveOvercast({ ...cfg.sky, cloudscape: cfg.clouds }), 0, `${id}: the sun is not cut`);
}
for (const id of FORMER) {
  const cfg = getMapConfig(id);
  assert.equal(horizonPanoramaDeckM(cfg, 1100), 2600, `${id}: scattered clouds lift the panorama's deck`);
  assert.equal(cfg.clouds.windSpeed, 7, `${id}: 7 m/s aloft`);
  assert.equal(resolveTreeWind(cfg).strength, 1, `${id}: the trees sway as before`);
}

console.log(`cloudsBan.selftest: the broken grey deck banned — ${skyMaps.length} maps x ${BATTLE_TIMES.length} times and ${STUDIO_TIMES.length} Studio times, ${MAP_IDS.length} maps x 24 weather seeds, `
  + `${Object.keys(GARAGE_SKY_PRESETS).length} Garage skies; a closed overcast over Whiteout alone; ${[...FORMER, ...MOVED].join(', ')} under sun-lit cumulus PASS`);
