// studioWind.selftest — the Studio's wind is the battle's, and both are the trees' (281, the studio-wind lane; found by the
// media-281 lane).
//
// The media drift on worldWind (fx/worldWind.ts). The Studio's light runtime derived its sky from a hand-built copy of the
// authored sky without the map's scene wind, so its smoke and dust drifted on the legacy wind (the authored sun's azimuth
// + 90°), nearly opposite the battle's on 26 of the 33 maps. Both now start from one builder (world/mapAuthoredSky.ts).
//
// (281 follow-up, Kevin's ruling: smoke follows the trees) Two wind fields near the ground: the trees and the grass swayed
// on the map's surface wind (world/sceneWind.ts) while the media took the cloud layer's wind aloft brought down (veered
// 25°, at 0.4 of the layer's speed). The sky now publishes its scene wind's surface wind as the one ground wind
// (cloudPresets.ts skySurfaceWind → scene.userData.surfaceWind, sky.ts); worldWind reads it, and the veer stays aloft.
//
// Pass rule, registered before the publish was measured: on every map, the battle's worldWind and the Studio's at every
// Studio time (the exact authored day, the day with the sun moved, and each other time) equal the map's surface wind —
// sceneWindFor(id).dirX/dirZ × speed, the trees' sway — within 1e-9 m/s in x and z; the clouds aloft keep the veered
// drift (cloudDirDeg), the Studio's the battle's. Controls: without the publish all 33 maps fail; the Studio's copy
// without the scene wind failed 26 of 33 (the 7 legacy-row maps agreed by construction).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MAP_IDS } from '../world/maps/mapIds.ts';
import { getMapConfig } from '../world/maps/index.ts';
import { sceneWindFor } from '../world/sceneWind.ts';
import { mapAuthoredSky } from '../world/mapAuthoredSky.ts';
import { deriveCloudLayerPreset, loadCloudscapeLayers, skySurfaceWind } from '../engine/cloudPresets.ts';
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
/** What a scene shows once sky.ts has applied `preset`: its published ground wind and its volumetric layer (both over the
 *  default preset), and the worldWind the media drift on. */
const sceneOf = (preset) => {
  const sky = { ...DEFAULT_SKY_PRESET, ...preset };
  const layer = deriveCloudLayerPreset(sky);
  return { aloftDeg: norm(layer.windDirRad * 180 / Math.PI), wind: surfaceWindOf({ surfaceWind: skySurfaceWind(sky), volumetricClouds: { currentPreset: layer } }, { x: 0, z: 0 }) };
};
const fmt = (w) => `${norm(Math.atan2(w.z, w.x) * 180 / Math.PI).toFixed(0)}° ${Math.hypot(w.x, w.z).toFixed(2)} m/s`;

// ---- the battle's wind (the battle atmosphere's authored day, as main.ts wires it) and the Studio's, on every map
const failing = [];
let checked = 0;
for (const id of MAP_IDS) {
  const config = getMapConfig(id);
  const scene = sceneWindFor(id);
  const want = { x: scene.dirX * scene.speed, z: scene.dirZ * scene.speed };
  const off = (w) => Math.abs(w.x - want.x) > 1e-9 || Math.abs(w.z - want.z) > 1e-9;
  let applied = null;
  const battle = createBattleAtmosphereRuntime({
    getAuthoredPreset: () => mapAuthoredSky(config),
    applyPreset: (preset) => { applied = preset; },
    getGameMode: () => 'standard',
  });
  battle.prepare(undefined, id);
  battle.dispose();
  const fought = sceneOf(applied);
  // aloft, the battle's clouds drift on the scene wind veered with height
  assert.ok(apart(fought.aloftDeg, scene.cloudDirDeg) < 1e-6, `${id}: the battle's clouds drift toward ${fought.aloftDeg.toFixed(1)}°, its scene wind's ${scene.cloudDirDeg}°`);
  const wrong = [];
  checked++;
  if (off(fought.wind)) wrong.push(`battle ${fmt(fought.wind)}`);

  const world = { mapId: id, group: null, config };
  const authored = studioAuthoredSky(world);
  const clouds = studioCloudIdentity(authored);
  const plans = [
    ...studioTimesFor(id).map((time) => [time, planStudioLight(id, authored, time, null, clouds)]),
    ['day, sun moved', planStudioLight(id, authored, 'day', { sunAzimuthDeg: norm((authored.sunAzimuthDeg ?? 115) + 40), sunElevationDeg: 30 }, clouds)],
  ];
  for (const [label, plan] of plans) {
    const shown = sceneOf(plan.sky);
    checked++;
    assert.ok(apart(shown.aloftDeg, fought.aloftDeg) < 1e-6, `${id} ${label}: the Studio's clouds drift toward ${shown.aloftDeg.toFixed(1)}°, the battle's ${fought.aloftDeg.toFixed(1)}°`);
    if (off(shown.wind)) wrong.push(`${label} ${fmt(shown.wind)}`);
  }
  if (wrong.length) failing.push(`${id} (trees ${fmt(want)}): ${wrong.join('; ')}`);
}
assert.equal(failing.length, 0, `the media's ground wind is not the trees' on ${failing.length} of ${MAP_IDS.length} maps:\n  ${failing.join('\n  ')}`);

// ---- the sky publishes the ground wind on every preset it applies; the battle's Mars sky carries the map's scene wind
assert.match(here('../engine/sky.ts'), /scene\.userData\.surfaceWind = skySurfaceWind\(preset\);/, 'sky.ts publishes the ground wind with each preset');
assert.match(here('../engine/battleAtmosphereRuntime.ts'), /\{ \.\.\.MARS_SKY_PRESET, \.\.\.\(nextAuthored\.sceneWind \? \{ sceneWind: nextAuthored\.sceneWind \} : \{\}\) \}/, 'the battle\'s Mars sky keeps the map\'s scene wind');

// ---- every path that shows a map's sky starts from the one builder (no hand-built copy left to drift)
const main = here('../main.ts');
assert.match(main, /getAuthoredPreset: \(\) => \{[^}]*return config \? mapAuthoredSky\(config\) : \{\};/, 'the battle atmosphere\'s authored preset');
assert.match(main, /config\.sky === skyConfig \? mapAuthoredSky\(config\) as T : skyConfig/, 'the live world\'s light');
assert.match(here('../world/worldActivationRuntime.ts'), /const skyConfig = mapAuthoredSky\(world\.config\) as SkyConfig;/, 'the world activation\'s restoreAtmosphere');
assert.match(here('./studioLightRuntime.ts'), /return mapAuthoredSky\(world\.config\);/, 'the Studio\'s light runtime');
for (const [file, src] of [['main.ts', main], ['worldActivationRuntime.ts', here('../world/worldActivationRuntime.ts')], ['studioLightRuntime.ts', here('./studioLightRuntime.ts')]]) {
  assert.doesNotMatch(src, /cloudscape: [a-zA-Z.]*clouds \}/, `${file}: no hand-built authored sky`);
}

console.log(`studioWind.selftest: ${MAP_IDS.length} maps, ${checked} battle and Studio skies — each worldWind the trees' surface wind, the clouds aloft veered PASS`);
