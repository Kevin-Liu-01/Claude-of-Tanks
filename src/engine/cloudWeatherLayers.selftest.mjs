// 2026-10-01 (the clouds-and-skyboxes lane): the sky's weather beyond the volumetric slab, pinned without a GPU — the
// deterministic placement of the contrails, the uniform packing, the gating of every layer in the
// trace's GLSL, the time of day of cloudPresets.ts (the diurnal law of convective cloud, the per-time knobs, the
// moonlit albedo, the key light's hue, the ground's glow), and the composite's single dimming of the sky light.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import {
  CLOUD_CONTRAIL_MAX, applyCloudWeatherPreset, cloudContrails, createCloudWeatherUniforms,
} from './cloudWeatherLayers.ts';
import {
  cloudLayerKey, cloudNightAmount, cloudTimeOfDay, deriveCloudLayerPreset, loadCloudscapeLayers,
} from './cloudPresets.ts';
import { CLOUD_DIURNAL, CLOUD_CONTRAILS_ON } from './cloudscapeLayer.ts';

import { CLOUDSCAPE_REGIMES } from './cloudscapes.ts';
import { DEFAULT_SKY_PRESET } from './sky.ts';
import { getMapConfig } from '../world/maps/index.ts';
import { MAP_IDS } from '../world/maps/catalog.ts';

await loadCloudscapeLayers(); // a map's cloudscape resolves behind the battle entry (2026-10-02, the boot weight)

const here = (file) => readFileSync(new URL(file, import.meta.url), 'utf8');

// ---- placement: deterministic per map, bounded, sane
{
  const base = { contrails: 6, contrailAge: 0.6, offset: [0.37, 0.71] };
  const a = cloudContrails(base), b = cloudContrails({ ...base });
  assert.deepEqual(a, b, 'the trails are a pure function of the preset');
  assert.equal(a.length, CLOUD_CONTRAIL_MAX);
  assert.notDeepEqual(cloudContrails({ ...base, offset: [0.12, 0.9] }), a, 'another map flies other trails');
  for (const t of a) {
    assert.ok(Math.abs(Math.hypot(...t.dir) - 1) < 1e-9, 'unit headings');
    assert.ok(t.headAge <= t.tailAge && t.tailAge <= 1 && t.headAge >= 0, 'a trail is younger at its head');
    // (2026-10-03, the gauntlet's wave 5: "a bright, perfectly straight diagonal streak spans almost the entire sky"):
    // 14–44 km long, a fresh trail's optical depth 0.2–0.38 (a thin veil, not a glaring line)
    assert.ok(Math.abs(t.offsetM) <= 13000 && Math.abs(t.centreM) <= 9000 && t.halfLengthM >= 7000 && t.halfLengthM <= 22000);
    assert.ok(t.depth >= 0.2 && t.depth <= 0.38);
  }
  assert.equal(cloudContrails({ ...base, contrails: 0 }).length, 0);
  assert.equal(cloudContrails({ ...base, contrails: 9 }).length, CLOUD_CONTRAIL_MAX, 'never past the uniform arrays');
}

// ---- uniform packing: a layer the preset turns off is zero in the trace
{
  const u = createCloudWeatherUniforms();
  const verdant = deriveCloudLayerPreset({ ...DEFAULT_SKY_PRESET, ...getMapConfig('verdant').sky, cloudscape: { regime: 'fair-weather-cumulus' } });
  applyCloudWeatherPreset(u, verdant);
  assert.equal(u.uContrails.value, 0);
  assert.equal(u.uRain.value.x, 0);
  assert.equal(u.uFogBank.value.x, 0);
  const rich = { ...verdant, contrails: 3, rain: 0.6, fogBank: 0.3 };
  applyCloudWeatherPreset(u, rich);
  assert.deepEqual([u.uContrails.value, u.uRain.value.x, u.uFogBank.value.x], [3, 0.6, 0.3]);
  assert.ok(u.uContrailA.value[2].length() > 0 && u.uContrailA.value[3].x === 0 && u.uContrailA.value[3].y === 0, 'three trails packed, the rest left empty');
  assert.ok(u.uContrailA.value.length === CLOUD_CONTRAIL_MAX && u.uRain.value instanceof THREE.Vector4);
}

// ---- the GLSL: every layer gated by its own uniform, no pow on a signed base, the mipmapped fields at level zero in loops
{
  // (the layers' GLSL is written in the trace program, so the build's minifier strips its comments with the program's;
  // Clouds 2.0: the sky beyond the medium is volumetricClouds.ts's CLOUD_SKY_WEATHER_GLSL, handed to the trace's builder)
  const src = here('./volumetricClouds.ts');
  const sky = src.slice(src.indexOf('const CLOUD_SKY_WEATHER_GLSL'), src.indexOf('const COPY_FRAGMENT'));
  const glsl = sky.slice(sky.indexOf('// ---- the weather layers'), sky.indexOf('vec4 cirrusLayer('));
  assert.ok(glsl.length > 2500, 'the trace program carries the weather layers');
  for (const name of ['contrailDepth', 'slabRain', 'cloudPrecip', 'seaFogBank', 'cloudOver']) {
    assert.ok(new RegExp(`\\b${name}\\(`).test(glsl), `the weather GLSL defines ${name}`);
  }
  // (2026-10-02: the mid layer and the distant storm cells were removed after the labs — pancakes and mushroom clouds)
  for (const gone of ['midLayer', 'midThickness', 'stormCells', 'stormDensity', 'cloudCylinderSpan', 'uMid', 'uStorm']) assert.ok(!src.includes(gone), `${gone} is gone`);
  assert.match(glsl, /float\( i \) >= uContrails/, 'the trails by their count');
  // a trail persists only in supersaturated air: segments of a few kilometres with dry gaps, its own phase per trail
  assert.match(glsl, /peak \*= smoothstep\( 0\.3, 0\.55, textureLod\( tWeather, vec2\( along \/ 30000\.0 \+ float\( i \) \* 0\.173, 0\.29 \+ float\( i \) \* 0\.137 \), 0\.0 \)\.b \);/,
    'the persistence segments along each trail');
  assert.match(glsl, /float w = mix\( 40\.0, 1500\.0, age \* age \);/, 'a fresh trail 40 m wide');
  assert.match(glsl, /float peak = B\.w \* sqrt\( 40\.0 \/ w \) \* \( w \/ wf \);/, 'its depth spreads with its width');
  assert.match(glsl, /if \( uRain\.x <= 0\.0/, 'the rain by its amount');
  // 2026-10-15 (Monsoon's "see-through box"): the rain's run follows the ray down to the scene, ramps in, out and under the base
  assert.ok(glsl.includes("dir.y < ( uRainSoft > 0.5 ? -0.3 : -0.03 )"), 'no level cut under the eye');
  assert.ok(glsl.includes('if ( uRainSoft > 0.5 ) rho *= smoothstep( tStart, tStart + 1500.0, t ) * ( 1.0 - smoothstep( ${f(CLOUD_RAIN_RANGE_M[1] * 0.75)}, ${f(CLOUD_RAIN_RANGE_M[1])}, t ) )'), 'no near or far wall');
  assert.ok(glsl.includes('* smoothstep( 0.0, 60.0, fall );'), 'no hard top at the base plane');
  assert.match(glsl, /if \( uFogBank\.x <= 0\.0/, 'the fog bank by its amount');
  assert.doesNotMatch(glsl, /pow\( \(/, 'no pow of a signed difference (undefined in GLSL for a negative base)');
  assert.doesNotMatch(glsl, /texture\( tWeather|texture\( tStreets|texture2D\( tWeather/, 'the mipmapped weather fields are read at level zero (divergent loops pick unrelated mips)');
  for (const u of ['uContrailA', 'uContrailB', 'uContrails', 'uUpperDrift', 'uRain', 'uFogBank']) {
    assert.match(glsl, new RegExp(`uniform [a-z0-9]+ ${u}\\b`), `${u} is declared`);
    assert.ok(u in createCloudWeatherUniforms(), `${u} has a uniform object`);
  }
}

// ---- the trace: the layered composite, the halo without pow, placement once per preset, the sky light dimmed once
{
  const layer = here('./volumetricClouds.ts');
  const shaders = here('./cloudShaders.ts');
  const trace = shaders.slice(shaders.indexOf('export function cloud2TraceFragment'), shaders.indexOf('export const CLOUD2_RESOLVE_FRAGMENT'));
  assert.ok(trace.indexOf('${weatherGlsl}') > 0 && trace.indexOf('${weatherGlsl}') < trace.indexOf('void main()'), 'the weather GLSL is part of the trace program, ahead of its main');
  assert.ok(layer.includes('fragmentShader: cloud2TraceFragment(defs, ATMOSPHERE_SKY_GLSL, weather),') && layer.includes('const weather = CLOUD_SKY_WEATHER_GLSL;'), 'the trace is built with the sky beyond the medium');
  assert.ok(trace.includes('acc = cloudOver( cloudOver( fogL, rainL ), acc );'), 'the fog bank and the rain stand in front of the medium');
  assert.ok(trace.includes('acc = cloudOver( acc, cirrusLayer( dir, cosT, rayDx, rayDy, sceneT ) );'), 'the cirrus (with the trails) last');
  assert.ok(!layer.includes('farBandLayer') && !trace.includes('farBandLayer'), 'no far band: the curved shells carry the field to the horizon (2026-10-06)');
  assert.ok(trace.includes('vec4 fogL = seaFogBank( dir, jitter, sceneT );') && trace.includes('vec4 rainL = slabRain( dir, cosT, jitter, sceneT, tRain );'), 'the bank and the rain end at the scene (2026-10-03)');
  assert.ok(layer.includes('float halo = exp( -hx * hx ) * 0.10;'), 'the 22° halo squares its argument');
  assert.match(layer, /if \(key !== this\.presetKey\) \{[\s\S]*?if \(preset\) \{\s*applyCloudWeatherPreset\(this\.traceMaterial\.uniforms, preset\);/, 'the trails are placed once per preset');
  assert.equal(layer.match(/applyCloudWeatherPreset\(/g)?.length, 1, 'never per frame');
  assert.ok(layer.includes('const undim = 1 / Math.max(1e-3, a.skyIntensity);'), 'the summary\'s sky intensity is undone before the composite applies it once');
  assert.ok(layer.includes('...createCloudWeatherUniforms(),'));
}

// ---- lightning (night storms only, deterministic, drawn in the composite), the shadows' clear radius, the slab's new laws
{
  const { VolumetricCloudLayer } = await import('./volumetricClouds.ts');
  const layer = new VolumetricCloudLayer({}, new THREE.Scene(), {}, new THREE.Vector3(1, 1, 1));
  // a night storm front: Monsoon's sky over the front regime's own anvil (Monsoon's clouds became congestus with a 0.15
  // anvil in 233, under the 0.5 that makes a front stormy)
  const night = deriveCloudLayerPreset({ ...DEFAULT_SKY_PRESET, ...getMapConfig('monsoon').sky, skyIntensity: 0.08, sunColorHex: 0xafc3ec,
    cloudscape: { ...getMapConfig('monsoon').clouds, anvil: CLOUDSCAPE_REGIMES['cumulonimbus-front'].anvil } });
  assert.ok(night.anvil >= 0.5, 'the front stands as a storm');
  const day = { ...night, timeOfDay: 'day' };
  applyCloudWeatherPreset(layer.traceMaterial.uniforms, night);
  const run = (preset, seconds) => {
    const flash = layer.domeMaterial.uniforms.uFlash.value;
    let lit = 0, peak = 0;
    for (let t = 0; t < seconds; t += 1 / 60) { layer.updateLightning(preset, 1 / 60); if (flash.w > 0) { lit++; peak = Math.max(peak, flash.w); } }
    return { lit, peak, dir: flash.clone() };
  };
  const a = run(night, 60);
  assert.ok(a.lit > 10 && a.lit < 60 * 60 * 0.1, `strikes light the night front a few times a minute (${a.lit} lit frames)`);
  assert.ok(a.peak > 0.3 && a.peak <= 1.0, 'a stroke peaks under the composite\'s ceiling');
  assert.ok(Math.abs(Math.hypot(a.dir.x, a.dir.y, a.dir.z) - 1) < 1e-6 && a.dir.y > -0.2, 'a unit direction toward a tower, over the horizon');
  assert.equal(run(day, 60).lit, 0, 'no lightning by day');
  assert.equal(run({ ...night, anvil: 0 }, 60).lit, 0, 'no lightning without a front');
  layer.dispose();
  const layerSrc = here('./volumetricClouds.ts');
  assert.ok(layerSrc.includes('uniform vec4 uFlash;') && layerSrc.includes('this.updateLightning(preset, step);'), 'the flash is drawn in the composite at the frame rate');
  const shadersSrc = here('./cloudShaders.ts');
  assert.ok(!shadersSrc.includes('uFlash'), 'never in the trace (the history would smear it)');
  // Clouds 2.0: a front's clear radius is the medium's (its weather fades to nothing near the camera), so the towers and
  // their shadows, which the Beer shadow map marches from the same medium, stand off alike
  assert.ok(shadersSrc.includes('if ( uClear2.z > 0.0 ) w *= smoothstep( uClear2.z * 0.6, uClear2.z * 1.4, length( xz - uClear2.xy ) );'), 'a front\'s clear radius holds the towers and their shadows off the camera');
  assert.ok(layerSrc.includes("(m.uClear2.value as THREE.Vector3).set(C.pos.x, C.pos.z, preset.clearRadiusM * lightTune('CLOUD_CLEAR_RADIUS_SHARE', CLOUD_CLEAR_RADIUS_SHARE));"), 'the clear centre follows the camera');
  // (2026-10-07, waves 198 and W on Monsoon: the towers stood round a sunlit field) no clear zone: the towers over the
  // battlefield shade it
  assert.match(layerSrc, /export const CLOUD_CLEAR_RADIUS_SHARE = 0;/);
  assert.ok(layerSrc.includes('float patchC = 0.35 + 1.3 * cw.b;'), 'the cirrus comes in patches (the same mean coverage)');
  assert.ok(shadersSrc.includes('vec4 base = uLayerBase - thick * uLayerHang * k;'), 'a deck\'s cell cores hang under its base (a lumpy underside)');
  assert.ok(layerSrc.includes('ns.y = wrapDrift(ns.y - CLOUD_BOIL_M_PER_S'), 'the billows boil');
  // (2026-10-02: a capture zeroes the drifts; the positive modulo jumped a whole wrap on the next frame — a seam for the
  // boiling noise, whose vertical period follows the slab's thickness — and every captured cloud ghosted)
  assert.ok(!/% (CLOUD_[A-Z_]+_M|wrap) \+ (CLOUD_[A-Z_]+_M|wrap)\)/.test(layerSrc), 'no drift wraps by a positive modulo');
  // (2026-10-09, media r5's scene-time clouds: Clouds 2.0's scene setter wraps every drift with wrapDrift inside
  // .set(...) calls, so the frame step's eight assignments stay the count)
  assert.equal(layerSrc.match(/= wrapDrift\(/g)?.length, 8, 'the weather, noise (with the boil), cirrus and upper drifts run through zero');
  assert.ok(layerSrc.includes('(m.uShapeShift.value as THREE.Vector3).copy(ns);'), 'the medium\'s shape rides the same drift');
}

// ---- every path that shows a map's sky carries its cloudscape (the battle's getAuthoredPreset, and the world activation's
// restore for the shots, the Studio staging and the census — which showed the legacy layer of the sky block alone)
{
  // (2026-10-05: and the scene wind beside it, world/sceneWind.ts — sceneWind.selftest pins the drift it gives; 281: one
  // builder for every path, world/mapAuthoredSky.ts — studioWind.selftest pins its four callers, the Studio's among them)
  assert.match(here('../world/mapAuthoredSky.ts'), /return \{ \.\.\.\(config\.sky \?\? \{\}\), \.\.\.\(config\.clouds \? \{ cloudscape: config\.clouds \} : \{\}\), \.\.\.sceneWindOf\(config\) \};/, 'the authored sky carries config.clouds and the scene wind');
  assert.match(here('../world/worldActivationRuntime.ts'), /mapAuthoredSky\(world\.config\)/, 'restoreAtmosphere builds it');
  assert.match(here('../main.ts'), /return config \? mapAuthoredSky\(config\) : \{\};/, 'the battle path builds it');
  assert.match(here('../main.ts'), /\? mapAuthoredSky\(config\) as T : skyConfig;/, 'and the live world\'s light');
}

// ---- the time of day
assert.equal(cloudTimeOfDay({ skyIntensity: 1, sunElevationDeg: 32 }), 'day');
assert.equal(cloudTimeOfDay({ skyIntensity: 0.72, sunElevationDeg: 7 }), 'sunset', 'the battle runtime\'s sunset preset');
assert.equal(cloudTimeOfDay({ skyIntensity: 0.08, sunElevationDeg: 24 }), 'night', 'the battle runtime\'s night preset');
assert.equal(cloudTimeOfDay({ skyIntensity: 1, sunElevationDeg: 13 }), 'day', 'whiteout\'s authored low polar sun is a day sky');
assert.deepEqual([cloudNightAmount(0.08), cloudNightAmount(0.3), cloudNightAmount(1)], [1, 0, 0], 'sky.ts\'s night law');
const skyOf = (id, time = 'day') => {
  const config = getMapConfig(id);
  const sky = { ...DEFAULT_SKY_PRESET, ...(config.sky ?? {}), cloudscape: config.clouds ?? null };
  if (time === 'sunset') Object.assign(sky, { sunElevationDeg: 7, skyIntensity: 0.72, cloudTintHex: 0xeab492, sunColorHex: 0xffbf80 });
  if (time === 'night') Object.assign(sky, { skyIntensity: 0.08, sunElevationDeg: 24, sunColorHex: 0xafc3ec, cloudTintHex: 0x3a4d68 });
  return sky;
};
{
  // a cumuliform sky follows the surface heating: thinner and flatter at sunset, mostly gone by night
  const scape = { regime: 'fair-weather-cumulus', coverage: 0.36 };
  const at = (time) => deriveCloudLayerPreset({ ...skyOf('verdant', time), cloudscape: scape });
  const day = at('day'), dusk = at('sunset'), night = at('night');
  assert.equal(+(dusk.coverage / day.coverage).toFixed(4), CLOUD_DIURNAL.sunset.coverage);
  assert.equal(+(night.coverage / day.coverage).toFixed(4), CLOUD_DIURNAL.night.coverage);
  assert.ok(dusk.thicknessM < day.thicknessM && night.thicknessM < dusk.thicknessM && night.towers < day.towers);
  assert.deepEqual([day.timeOfDay, dusk.timeOfDay, night.timeOfDay], ['day', 'sunset', 'night']);
  // decks, sheets and fronts keep their cloud through the evening (a front's towers live through the night)
  for (const regime of ['stratocumulus-deck', 'industrial-stratocumulus', 'cumulonimbus-front', 'low-stratus']) {
    const d = deriveCloudLayerPreset({ ...skyOf('verdant'), cloudscape: { regime } });
    const n = deriveCloudLayerPreset({ ...skyOf('verdant', 'night'), cloudscape: { regime } });
    assert.deepEqual([n.coverage, n.thicknessM, n.towers], [d.coverage, d.thicknessM, d.towers], `${regime} is not diurnal`);
  }
  // a map's own knobs for its time win over the law; an authored constant sky opts out
  const own = deriveCloudLayerPreset({ ...skyOf('verdant', 'sunset'), cloudscape: { ...scape, sunset: { contrails: 0.5, coverage: 0.2 } } });
  // (2026-10-03: contrails are off on every map — cloudscapeLayer.ts CLOUD_CONTRAILS_ON; the per-time override still applies)
  assert.deepEqual([own.contrails, own.coverage], [CLOUD_CONTRAILS_ON ? 3 : 0, 0.2]);
  const constant = deriveCloudLayerPreset({ ...skyOf('verdant', 'night'), cloudscape: { ...scape, diurnal: false } });
  assert.equal(constant.coverage, day.coverage, 'diurnal: false keeps the day\'s cloud');
  // the evening keeps the preset's warm deck tint (the captures without it: grey-white front-lit cumulus at sunset)
  assert.ok(dusk.tint[0] > dusk.tint[2] + 0.2, `a sunset cloud keeps the warm deck tint (${dusk.tint.map((c) => c.toFixed(2))})`);
  // the moonlit albedo: grey-white, not the night preset's dark blue deck colour; an authored tint is kept
  assert.ok(night.tint.every((c) => c > 0.85), `a moonlit cloud is a grey-white diffuser (${night.tint.map((c) => c.toFixed(2))})`);
  const tinted = deriveCloudLayerPreset({ ...skyOf('verdant', 'night'), cloudscape: { ...scape, tintHex: 0x808080 } });
  assert.ok(tinted.tint[0] < 0.6, 'an authored tint survives the night');
  // the key light: white by day, the moonlight's hue at luminance one by night
  assert.deepEqual(day.keyTint, [1, 1, 1]);
  const lum = 0.2126 * night.keyTint[0] + 0.7152 * night.keyTint[1] + 0.0722 * night.keyTint[2];
  assert.ok(Math.abs(lum - 1) < 1e-6 && night.keyTint[2] > night.keyTint[0], 'a cool moonlight of the same luminance');
  // the ground's glow: none by day, the town's colour by night
  const glowScape = { ...scape, nightGlow: 0.8 };
  assert.deepEqual(deriveCloudLayerPreset({ ...skyOf('verdant'), cloudscape: glowScape }).groundGlow, [0, 0, 0]);
  const glow = deriveCloudLayerPreset({ ...skyOf('verdant', 'night'), cloudscape: glowScape }).groundGlow;
  assert.ok(glow[0] > glow[1] && glow[1] > glow[2] && glow[0] <= 0.8 + 1e-9, 'sodium: red over green over blue');
  assert.notEqual(cloudLayerKey(day), cloudLayerKey(dusk), 'the time re-keys the history');
}
{
  // the regime rows' weather defaults
  for (const [name, row] of Object.entries(CLOUDSCAPE_REGIMES)) assert.ok(row.rain >= 0 && row.rain <= 1 && row.virga >= 0 && row.virga <= 1, name);
  assert.ok(CLOUDSCAPE_REGIMES['cumulonimbus-front'].rain > 0.5, 'a front brings rain');
  assert.ok(CLOUDSCAPE_REGIMES['cumulus-humilis'].virga > 0.5, 'dry-air cumulus hangs virga');
  // a sky block alone (the Garage) has no weather beyond its slab
  const legacy = deriveCloudLayerPreset({ ...DEFAULT_SKY_PRESET, ...getMapConfig('verdant').sky });
  assert.deepEqual([legacy.contrails, legacy.rain, legacy.fogBank, ...legacy.groundGlow], [0, 0, 0, 0, 0, 0]);
}
{
  // every shipped map resolves at all three times with finite numbers
  for (const id of MAP_IDS) {
    if (id === 'moon') continue;
    for (const time of ['day', 'sunset', 'night']) {
      const p = deriveCloudLayerPreset(skyOf(id, time));
      for (const [k, v] of Object.entries(p)) {
        if (typeof v === 'number') assert.ok(Number.isFinite(v), `${id} ${time} ${k}`);
        else if (Array.isArray(v)) assert.ok(v.every(Number.isFinite), `${id} ${time} ${k}`);
      }
    }
  }
}
console.log('cloudWeatherLayers.selftest: contrail placement, uniform packing, the gated GLSL, the layered composite, the time of day (diurnal law, per-time knobs, moonlit albedo, key hue, ground glow) pinned');
