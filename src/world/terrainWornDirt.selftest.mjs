import { assertTerrainFetchExpressionCensus } from './terrainMaskShaderTestOracle.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { getMapConfig, MAP_IDS } from './maps/index.ts';
import { historicalPaletteConfig } from './shorelineHistoryTestOracle.mjs';
import { terrainSourceText } from './terrainSourceText.mjs'; // (terrain.ts with roadSurfaceShader.ts's road chunks in place)

const source = terrainSourceText();
const vegetation = readFileSync(new URL('./vegetation.ts', import.meta.url), 'utf8');
const compact = text => text.replace(/\s+/g, '');
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const stringify = value => JSON.stringify(value, (_key, item) => typeof item === 'function' ? String(item) : item);
const before = MAP_IDS.map(id => stringify(getMapConfig(id)));

function scalar(text, name) {
  const match = text.match(new RegExp(`float ${name} = ([^;]+);`));
  assert.ok(match, `actual shader owns ${name}`);
  return match[1];
}
function compileCoverage(text) {
  // Execute the actual uploaded scalar expressions, not a handwritten copy
  // of the new policy. GLSL clamp/max have identical scalar JS definitions.
  const uniform = text.match(/shader\.uniforms\.uWornDirtStrength = \{ value: ([^}]+) \};/);
  assert.ok(uniform, 'authored setting must reach the shader uniform');
  const strength = new Function('S', 'clamp', `return ${uniform[1]};`);
  // map pass 2026-09-12: the bare road shoulder carries its own authored
  // scale (uShoulderDirt, default 1) so snow passes keep white verges; every
  // legacy case below still executes with that scale at its default.
  const shoulderUniform = text.match(/shader\.uniforms\.uShoulderDirt = \{ value: ([^}]+) \};/);
  assert.ok(shoulderUniform, 'authored shoulder scale must reach the shader uniform');
  const shoulderScale = new Function('S', 'clamp', `return ${shoulderUniform[1]};`);
  // (wave 71, the ground lane: the ambient term is the worn patch's soil weight — wornCore, the whole patch on the arid
  // and snow maps, its trodden core on a meadow — so the policy below runs with that weight as its `worn`)
  // (2026-10-07, the ground lane's pads: a hardstand pad is the carriageway's packed ground, so the shoulder's dirt stands
  // down over its stamp — apronRim, 0 off a pad; every case below runs off a pad, and the pad's own case after them)
  const blend = new Function('wornCore', 'shoulder', 'mk', 'uTownWear', 'n1', 'uWornDirtStrength', 'uShoulderDirt', 'apronRim', 'clamp', 'max',
    `return ${scalar(text, 'fD')};`);
  return {
    strength: settings => strength(settings, clamp),
    shoulderScale: settings => shoulderScale(settings, clamp),
    blend: (settings, worn, shoulder, town, wear, noise, rim = 0) =>
      blend(worn, shoulder, { a: town }, wear, noise, strength(settings, clamp), shoulderScale(settings, clamp), rim, clamp, Math.max),
  };
}

// Frozen d6cc60fe3 fD policy. Only the worn coefficient is intentionally
// changed; full road/town coverage and its competition with wear stay valid.
const legacy = (worn, shoulder, town, wear, noise) =>
  clamp(Math.max(worn * .84, Math.max(shoulder, town * wear * (.35 + .65 * noise))), 0, 1);

function checkCoverageCase(actual, worn, shoulder, town, wear, noise) {
  const previous = legacy(worn, shoulder, town, wear, noise);
  assert.equal(actual.blend({}, worn, shoulder, town, wear, noise), previous);
  const current = actual.blend({ wornDirtStrength: .22 }, worn, shoulder, town, wear, noise);
  const protectedWear = Math.max(shoulder, town * wear * (.35 + .65 * noise));
  assert.ok(current >= protectedWear, 'road/town weight is never scaled with ambient wear');
  assert.ok(current <= previous && current >= 0 && current <= 1);
  if (protectedWear >= worn * .84) assert.equal(current, previous, 'authored dominant coverage remains exact');
  // Snow-pass shoulders: only the shoulder term scales; ambient wear and town wear are untouched.
  const snowy = actual.blend({ shoulderDirt: .3 }, worn, shoulder, town, wear, noise);
  assert.equal(snowy, clamp(Math.max(worn * .84, Math.max(shoulder * .3, town * wear * (.35 + .65 * noise))), 0, 1),
    'the shoulder scale multiplies the shoulder term alone');
  assert.equal(actual.blend({ shoulderDirt: 1 }, worn, shoulder, town, wear, noise), previous, 'a full shoulder is the legacy policy');
}
function checkCoverage(text) {
  const actual = compileCoverage(text);
  assert.equal(actual.strength({}), .84, 'all unauthored maps retain the exact legacy default');
  assert.equal(actual.shoulderScale({}), 1, 'all unauthored maps keep their full bare shoulder');
  assert.equal(actual.shoulderScale({ shoulderDirt: 1.7 }), 1, 'the shoulder scale is clamped to a full shoulder');
  assert.equal(actual.strength({ wornDirtStrength: 0 }), 0, 'explicit zero is not a missing setting');
  assert.equal(actual.strength({ wornDirtStrength: -1 }), 0);
  assert.equal(actual.strength({ wornDirtStrength: 2 }), 1);
  assert.equal(actual.blend({ wornDirtStrength: .22 }, 1, 0, 0, 1, .5), .22,
    'unrelated inland wear cannot become almost pure pale beach sand');
  // a pad's stamp: the shoulder term stands down (no ring of bare ground round the pad); the worn and town terms stay
  assert.equal(actual.blend({}, 0, 1, 0, 1, .5, 1), 0, 'a pad carries no shoulder dirt');
  assert.equal(actual.blend({}, 0, 1, 0, 1, .5, .5), .5, 'its feather half of it');
  assert.equal(actual.blend({}, .5, 1, 1, 1, 1, 1), 1, 'the town\'s wear and the worn patch are the pad\'s own');
  for (const worn of [0, .1, .5, .8, 1]) for (const shoulder of [0, .1, .22, .4, .84, 1]) {
    for (const town of [0, .3, 1]) for (const wear of [0, .8, 1]) for (const noise of [0, .5, 1]) {
      checkCoverageCase(actual, worn, shoulder, town, wear, noise);
    }
  }
  return actual;
}
const actual = checkCoverage(source);
assert.throws(() => checkCoverage(source.replace('S.wornDirtStrength ?? 0.84', '0.84')),
  'discarding the authored setting must fail');
assert.throws(() => checkCoverage(source.replace('S.wornDirtStrength ?? 0.84', 'S.wornDirtStrength ?? 0.22')),
  'a global reduction on dry biomes must fail');
assert.throws(() => checkCoverage(source.replace(scalar(source, 'fD'),
  scalar(source, 'fD') + ' * uWornDirtStrength')), 'scaling road/town coverage after max must fail');

function checkMapScope(resolve) {
  // (the Redrock lane, round 10: Redrock Divide authors 0.3 — the gauntlet's wave 270 read its worn sand patches as
  // "swirly red blotches like painted decals"); mr2 round 4 (2026-10-07, wave 189: Nordhavn's fields "a dead-flat
  // bare-earth plane"): Nordhavn authors .35, the fields' worn breakup grazed turf and the dirt on its tracks and yards
  // look-288: the airfield authors .45, its grass between the runways mown turf and not bare earth
  assert.deepEqual(MAP_IDS.filter(id => resolve(id).splat?.wornDirtStrength !== undefined), ['coastal', 'fjord', 'badlands', 'airfield', 'saltwind']);
  // (item 31, the map revival, 2026-10-11: Olympus Basin's tracks are its regolith packed under the wheels, splat.roadLayer
  // 'ground', and their verges keep most of it, a 0.4 bare shoulder; Earthrise Basin takes Mars's splat)
  assert.deepEqual(MAP_IDS.filter(id => resolve(id).splat?.shoulderDirt !== undefined), ['alpine', 'mars', 'moon'],
    'map pass 2026-09-12: only Glacier Pass authors a snowy road shoulder (and, since item 31, the two regolith maps)');
  assert.equal(resolve('alpine').splat.shoulderDirt, .3);
  for (const id of ['mars', 'moon']) {
    assert.equal(resolve(id).splat.shoulderDirt, .4, `${id}: the regolith tracks' verges keep most of the ground`);
    assert.equal(resolve(id).splat.roadLayer, 'ground', `${id}: the shoulder belongs to tracks packed from the base layer`);
  }
  for (const id of MAP_IDS) {
    // map pass 2026-09-12: the coastal wear breakup returns toward the reference (.32,
    // short of the .45 that opened beach-sand islands); Saltwind inherits the coastal splat.
    // (2026-10-07, the map-revival lane; wave 184: Saltmere's grazed turf closes over most of it, .18; Saltwind keeps .32)
    assert.equal(actual.strength(resolve(id).splat ?? {}), id === 'coastal' ? .18 : id === 'saltwind' ? .32 : id === 'badlands' ? .3 : id === 'fjord' ? .35 : id === 'airfield' ? .45 : .84);
  }
}
checkMapScope(getMapConfig);
assert.throws(() => checkMapScope(id => id === 'desert'
  ? { ...getMapConfig(id), splat: { ...getMapConfig(id).splat, wornDirtStrength: .22 } } : getMapConfig(id)),
  'desert/oasis-style dry palettes cannot inherit the coastal setting');

// A historical palette view deliberately hides this later visual setting;
// the actual current map-scope gate above must independently reject its drift.
const coastal = getMapConfig('coastal');
const changed = { ...coastal, splat: { ...coastal.splat, wornDirtStrength: .84 } };
assert.equal(stringify(historicalPaletteConfig(changed)), stringify(historicalPaletteConfig(coastal)));
assert.throws(() => checkMapScope(id => id === 'coastal' ? changed : getMapConfig(id)));

assert.equal(compact(scalar(source, 'worn')), 'smoothstep(0.55,0.80,n2w+(n1w-0.5)*0.45)',
  'raw worn field retains its existing grass-scatter correlation');
assert.ok(compact(vegetation).includes('constdirtPatch=smoothstepJs(0.55,0.80,sn.n2+(sn.n1-0.5)*0.45);'));
assert.doesNotMatch(vegetation, /wornDirtStrength/, 'no change to CPU scatter admission, RNG or resources');
// terrain v2 (2026-10-01): the soil samples take the layer's measured mean (the far variant's tile mean) and the
// normal mixes sit behind the far-band switch; the statements are otherwise unchanged
for (const statement of [
  'a = mix(a, groundSamp(uAlbD, uMeanD, uv * 0.210, df, mipB), seaSand);',
  'n = mix(n, groundNrm(uNrmD, uv * 0.210, df, mipB), seaSand);',
  'a = mix(a, groundSamp(uAlbD, uMeanD, uv * 0.210, df, mipB), driftW * 0.85);',
  // road pass 2026-09-12: smoothed, not deep; item 31 (the map revival, 2026-10-11): a map whose tracks are its base layer
  // (splat.roadLayer 'ground', uRoadFromG) packs them from it at the same mip bias, every other map from the dirt layer
  'vec3 packedRoad = uRoadFromG > 0.5 ? groundSamp(uAlbG, uMeanG, uv * 0.240, df, mipB + 4.0).rgb\n        : groundSamp(uAlbD, uMeanD, uv * 0.210, df, mipB + 4.0).rgb;',
]) assert.ok(compact(source).includes(compact(statement)), 'beach, shoal and road detail paths remain unchanged');
assertTerrainFetchExpressionCensus(source);
assert.deepEqual(source.match(/texSize\(\d+\)/g), [...Array(6).fill('texSize(256)'), 'texSize(512)']);
assert.match(source, /uniform float [^;]*\buWornDirtStrength\b[^;]*;/, 'exactly one new scalar uniform, not a sampler');
assert.equal((source.match(/shader\.uniforms\.uWornDirtStrength\s*=/g) ?? []).length, 1);
assert.match(source, /world-terrain-splat-v54-/, 'material-owned detail advances the fragment program key'); // terrain v3 (2026-10-02): v54; terrain v2 (2026-10-01): v53 // relief pass 2 (2026-09-12); round 49 (2026-09-23): v38 jointed strata; round 55 (2026-09-24): v39 analytic wall crag on the bedded maps; round 73b (2026-09-26): v43 the borders and the strand in metres
assert.deepEqual(MAP_IDS.map(id => stringify(getMapConfig(id))), before, 'projections and controls never mutate live authoring');
console.log('terrainWornDirt: coastal-only authored blend, 810 scalar combinations, legacy dry response, protected coverage and mutation/resource gates PASS');
