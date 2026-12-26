// mapPhotoSkies.selftest — every battlefield's photographed skies (288; world/mapPhotoSkies.ts, engine/photoSkyCatalog.ts).
// Every map has a photo for the day, the sunset and the night, the space maps keep their own skies, and the time a battle,
// the Studio or the Garage lights picks its photo. The shipped files are the catalog's and no others, at both sizes, inside
// the download a battle may cost; the encoder writes the same list, and each photo is credited in docs/ATTRIBUTION.md.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { PHOTO_SKIES, photoSkyFor, photoSkyUrl } from '../engine/photoSkyCatalog.ts';
import { battleTimePreset } from '../engine/battleAtmosphereRuntime.ts';
import { BATTLE_TIMES } from '../engine/battleWeatherPolicy.ts';
import { DEFAULT_SKY_PRESET } from '../engine/sky.ts';
import { MARS_SKY_PRESET } from '../engine/marsAtmosphere.ts';
import { STUDIO_TIMES, planStudioLight } from '../game/studioLight.ts';
import { getMapConfig } from './maps/index.ts';
import { MAP_IDS } from './maps/mapIds.ts';
import { mapAuthoredSky } from './mapAuthoredSky.ts';
import { MAP_PHOTO_SKIES, photoSkyOf } from './mapPhotoSkies.ts';

const root = new URL('../../', import.meta.url), text = (file) => readFileSync(new URL(file, root), 'utf8');
const ids = Object.keys(PHOTO_SKIES);
/** Skies with the sun low in them, for the sunsets; the others for the days and, dimmed to moonlight, the nights. */
const LOW_SUN = ids.filter((id) => PHOTO_SKIES[id].sunEl < 10);

// ---- the table
assert.deepEqual(Object.keys(MAP_PHOTO_SKIES).sort(), [...MAP_IDS].sort(), 'every map has a row');
assert.deepEqual(MAP_IDS.filter((id) => MAP_PHOTO_SKIES[id] === null).sort(), ['mars', 'moon'], 'the space maps keep the skies they have');
const used = new Set();
for (const id of MAP_IDS) {
  const set = MAP_PHOTO_SKIES[id];
  if (!set) { assert.deepEqual(photoSkyOf(id), {}, `${id}: no photo`); continue; }
  for (const time of BATTLE_TIMES) {
    assert.ok(ids.includes(set[time]), `${id} at ${time}: a photo of the catalog (${set[time]})`);
    used.add(set[time]);
    // (Whiteout's closed overcast hides its sun: one sky for every hour)
    if (id !== 'whiteout') assert.equal(LOW_SUN.includes(set[time]), time === 'sunset', `${id} at ${time}: ${set[time]} is a sky of that hour`);
  }
}
assert.deepEqual([...used].sort(), [...ids].sort(), 'no photo ships unused');
for (const stranger of ['unknown', null, undefined, 'toString']) assert.deepEqual(photoSkyOf(stranger), {}, `${stranger}: no photo`);

// ---- the hour's photo, through the presets a battle and the Studio apply
for (const id of MAP_IDS) {
  const authored = { ...DEFAULT_SKY_PRESET, ...(id === 'mars' ? MARS_SKY_PRESET : mapAuthoredSky(getMapConfig(id))) };
  const set = MAP_PHOTO_SKIES[id];
  for (const time of BATTLE_TIMES) {
    assert.equal(photoSkyFor(battleTimePreset(authored, time === 'day' ? null : time)), set?.[time] ?? null, `${id}: a ${time} battle's photo`);
  }
  if (!set) continue;
  for (const time of STUDIO_TIMES) {
    const photo = photoSkyFor(planStudioLight(id, authored, time, null).sky);
    if (Object.hasOwn(set, time)) assert.equal(photo, set[time], `${id}: the Studio's ${time} is the battle's`);
    assert.ok(Object.values(set).includes(photo), `${id}: the Studio's ${time} stays in the map's set`);
  }
}

// ---- the files: the catalog's, at both sizes, and nothing else
/** A WebP's size, from its VP8, VP8L or VP8X header. */
function webpSize(bytes) {
  assert.equal(bytes.toString('latin1', 0, 4) + bytes.toString('latin1', 8, 12), 'RIFFWEBP', 'a WebP file');
  const kind = bytes.toString('latin1', 12, 16);
  if (kind === 'VP8 ') return [bytes.readUInt16LE(26) & 0x3fff, bytes.readUInt16LE(28) & 0x3fff];
  if (kind === 'VP8X') return [bytes.readUIntLE(24, 3) + 1, bytes.readUIntLE(27, 3) + 1];
  const bits = bytes.readUInt32LE(21);
  return [(bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1];
}
const dir = new URL('public/textures/sky/', root);
const listed = (at) => readdirSync(at).filter((name) => name !== 'half' && !name.startsWith('.')).sort();
const files = ids.map((id) => `${id}.webp`).sort();
assert.deepEqual(listed(dir), files, 'the full skies are the catalog\'s');
assert.deepEqual(listed(new URL('half/', dir)), files, 'and so are the halves');
let fullMax = 0, halfMax = 0;
for (const id of ids) {
  for (const [half, size, cap] of [[false, [8192, 2048], 1.2e6], [true, [4096, 1024], 0.45e6]]) {
    const file = new URL(`public${photoSkyUrl(id, half)}`, root), bytes = statSync(file).size;
    assert.deepEqual(webpSize(readFileSync(file)), size, `${id}: ${size.join(' x ')}`);
    assert.ok(bytes <= cap, `${id}: ${(bytes / 1e6).toFixed(2)} MB of ${cap / 1e6} (a battle downloads one sky)`);
    if (half) halfMax = Math.max(halfMax, bytes); else fullMax = Math.max(fullMax, bytes);
  }
}

// ---- the encoder's list and the credits
const encoder = text('tools/encode-photo-sky.py');
const skies = [...encoder.slice(encoder.indexOf('SKIES = ('), encoder.indexOf(')', encoder.indexOf('SKIES = ('))).matchAll(/'([a-z0-9_]+)'/g)].map((m) => m[1]);
assert.deepEqual(skies.sort(), [...ids].sort(), 'tools/encode-photo-sky.py writes the catalog');
const credits = text('docs/ATTRIBUTION.md');
for (const id of ids) {
  assert.ok(credits.split('\n').some((line) => line.includes(`public/textures/sky/{,half/}${id}.webp`) && line.includes('CC0 1.0') && line.includes('https://polyhaven.com/a/')),
    `${id}: credited in docs/ATTRIBUTION.md`);
}

console.log(`mapPhotoSkies.selftest: ${MAP_IDS.length} maps, ${ids.length} photographs, every one shown, credited and shipped at both sizes `
  + `(at most ${(fullMax / 1e6).toFixed(2)} MB, ${(halfMax / 1e6).toFixed(2)} MB on phones) PASS`);
