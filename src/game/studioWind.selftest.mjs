// studioWind.selftest — the Studio's wind is the battle's (281, the studio-wind lane; found by the media-281 lane).
//
// The media drift on worldWind (fx/worldWind.ts): the cloud layer's wind aloft brought down to the ground. The battle's
// layer carries the map's scene wind (world/sceneWind.ts: the surface wind veered 25°); the Studio's light runtime
// derived its layer from a hand-built copy of the authored sky without it, so its smoke and dust drifted on the legacy wind
// (the authored sun's azimuth + 90°), nearly opposite the battle's on 26 of the 33 maps. Both now start from one builder
// (world/mapAuthoredSky.ts).
//
// Pass rule, registered before the fix was measured: on every map, at every Studio time (the exact authored day, the day
// with the sun moved, and each other time), the worldWind of the sky the Studio applies equals the battle's worldWind
// (x and z within 1e-9 m/s), and its direction is the map's scene wind as the battle's clouds carry it (cloudDirDeg).
// The control — the Studio's copy without the scene wind — fails on 26 of the 33 maps (the 7 legacy-row maps agree by
// construction: their scene wind is the legacy drift).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MAP_IDS } from '../world/maps/mapIds.ts';
import { getMapConfig } from '../world/maps/index.ts';
import { sceneWindFor } from '../world/sceneWind.ts';
import { mapAuthoredSky } from '../world/mapAuthoredSky.ts';
import { deriveCloudLayerPreset, loadCloudscapeLayers } from '../engine/cloudPresets.ts';
import { DEFAULT_SKY_PRESET } from '../engine/sky.ts';
import { createBattleAtmosphereRuntime } from '../engine/battleAtmosphereRuntime.ts';
import { surfaceWindOf } from '../fx/worldWind.ts';
import { planStudioLight, studioTimesFor } from './studioLight.ts';
import { studioAuthoredSky } from './studioLightRuntime.ts';
import { studioCloudIdentity } from './studioCloudIdentity.ts';

await loadCloudscapeLayers();
const here = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');
const norm = (d) => ((d % 360) + 360) % 360;
const apart = (a, b) => Math.abs(((a - b) % 360 + 540) % 360 - 180);
/** The worldWind a scene shows once sky.ts has applied `preset` (its volumetric layer derived over the default preset). */
const windOf = (preset) => surfaceWindOf({ volumetricClouds: { currentPreset: deriveCloudLayerPreset({ ...DEFAULT_SKY_PRESET, ...preset }) } }, { x: 0, z: 0 });

// ---- the battle's wind (the battle atmosphere's authored day, as main.ts wires it) and the Studio's, on every map
const failing = [];
let checked = 0;
for (const id of MAP_IDS) {
  const config = getMapConfig(id);
  let applied = null;
  const battle = createBattleAtmosphereRuntime({
    getAuthoredPreset: () => mapAuthoredSky(config),
    applyPreset: (preset) => { applied = preset; },
    getGameMode: () => 'standard',
  });
  battle.prepare(undefined, id);
  battle.dispose();
  const want = windOf(applied);
  const drift = norm(Math.atan2(want.z, want.x) * 180 / Math.PI);
  // the battle's drift is its scene wind's (Mars' own sky agrees: its scene wind is its legacy drift)
  assert.ok(apart(drift, sceneWindFor(id).cloudDirDeg) < 1e-6, `${id}: the battle drifts toward ${drift.toFixed(1)}°, its scene wind's ${sceneWindFor(id).cloudDirDeg}°`);

  const world = { mapId: id, group: null, config };
  const authored = studioAuthoredSky(world);
  const clouds = studioCloudIdentity(authored);
  const plans = [
    ...studioTimesFor(id).map((time) => [time, planStudioLight(id, authored, time, null, clouds)]),
    ['day, sun moved', planStudioLight(id, authored, 'day', { sunAzimuthDeg: norm((authored.sunAzimuthDeg ?? 115) + 40), sunElevationDeg: 30 }, clouds)],
  ];
  const wrong = [];
  for (const [label, plan] of plans) {
    const got = windOf(plan.sky);
    checked++;
    if (Math.abs(got.x - want.x) > 1e-9 || Math.abs(got.z - want.z) > 1e-9) {
      const deg = norm(Math.atan2(got.z, got.x) * 180 / Math.PI);
      wrong.push(`${label} ${deg.toFixed(0)}° ${Math.hypot(got.x, got.z).toFixed(2)} m/s`);
    }
  }
  if (wrong.length) failing.push(`${id} (battle ${drift.toFixed(0)}° ${Math.hypot(want.x, want.z).toFixed(2)} m/s): ${wrong.join('; ')}`);
}
assert.equal(failing.length, 0, `the Studio's wind is not the battle's on ${failing.length} of ${MAP_IDS.length} maps:\n  ${failing.join('\n  ')}`);

// ---- every path that shows a map's sky starts from the one builder (no hand-built copy left to drift)
const main = here('../main.ts');
assert.match(main, /getAuthoredPreset: \(\) => \{[^}]*return config \? mapAuthoredSky\(config\) : \{\};/, 'the battle atmosphere\'s authored preset');
assert.match(main, /config\.sky === skyConfig \? mapAuthoredSky\(config\) as T : skyConfig/, 'the live world\'s light');
assert.match(here('../world/worldActivationRuntime.ts'), /const skyConfig = mapAuthoredSky\(world\.config\) as SkyConfig;/, 'the world activation\'s restoreAtmosphere');
assert.match(here('./studioLightRuntime.ts'), /return mapAuthoredSky\(world\.config\);/, 'the Studio\'s light runtime');
for (const [file, src] of [['main.ts', main], ['worldActivationRuntime.ts', here('../world/worldActivationRuntime.ts')], ['studioLightRuntime.ts', here('./studioLightRuntime.ts')]]) {
  assert.doesNotMatch(src, /cloudscape: [a-zA-Z.]*clouds \}/, `${file}: no hand-built authored sky`);
}

console.log(`studioWind.selftest: ${MAP_IDS.length} maps, ${checked} Studio skies — each Studio worldWind the battle's, its drift the scene wind's PASS`);
