import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { tankSeedId } from './tankIdAliases.ts'; // the ariete family prefix is schema-1 vocabulary
import {
  CAMO_CATALOG_PATTERN_IDS,
  CAMO_PATTERN_IDS,
  CAMO_PATTERN_LABEL,
  CAMO_TAG_IDS,
  CAMO_TAG_LABEL,
  CUSTOM_CAMO_ASSETS,
  CUSTOM_CAMO_BRUSHES,
  CUSTOM_CAMO_ID,
  CUSTOM_CAMO_STYLES,
  FACTORY_CAMO_PATTERN_BY_NATION,
  SHARED_CAMO_PRESETS,
  SIGNATURE_CAMO_TANK_IDS,
  camoNationTag,
  camoMatchesTag,
  camoPatternTags,
  customCamoPatternId,
  defaultCamoPatternId,
  factoryCamoPatternIdFor,
  stockCamoPatternIdFor, camoInCollection, camoCollectionFor, CAMO_COUNTRY_TAG_IDS,
  hasSignatureCamo,
  isBuiltInCamoId,
  networkCamoId,
  normalizeCustomCamo,
  parseCustomCamoPatternId,
  sharedCamoPreset,
  signatureCamoPatternId,
} from './camoPolicy.ts';

assert.equal(isBuiltInCamoId('summer'), true);
assert.equal(isBuiltInCamoId('gt'), true);
assert.equal(networkCamoId('gt'), 'gt');
assert.ok(CAMO_CATALOG_PATTERN_IDS.includes('gt'));
assert.deepEqual(camoPatternTags('gt'), ['geometric', 'special']);
assert.match(CAMO_PATTERN_LABEL.gt, /General Translation/);
assert.equal(isBuiltInCamoId(CUSTOM_CAMO_ID), false,
  'custom paint is never accepted as public match metadata');
assert.equal(networkCamoId(CUSTOM_CAMO_ID), 'factory');
assert.equal(networkCamoId('unknown'), 'factory');
assert.equal(networkCamoId(CAMO_PATTERN_IDS.at(-1)), CAMO_PATTERN_IDS.at(-1));
assert.equal(sharedCamoPreset(null), null);
assert.equal(sharedCamoPreset('not-a-preset'), null);
assert.equal(isBuiltInCamoId('signature'), true,
  'first-party vehicle Signature finishes are match-safe built-ins');
assert.equal(CAMO_CATALOG_PATTERN_IDS.includes('signature'), false,
  'the legacy generic Signature id stays out of the named player catalog');
assert.equal(CAMO_CATALOG_PATTERN_IDS.length, CAMO_PATTERN_IDS.length - 1);
assert.equal(defaultCamoPatternId('abramsx'), 'factory');
assert.equal(stockCamoPatternIdFor('abramsx'), 'sig_abramsx');
assert.equal(defaultCamoPatternId('t90_1992'), 'factory');
assert.equal(stockCamoPatternIdFor('t90_1992'), 'sig_t90');
assert.equal(defaultCamoPatternId('t90sm_2013'), 'factory');
assert.equal(stockCamoPatternIdFor('t90sm_2013'), 'sig_t90sm');
assert.equal(defaultCamoPatternId('t90ms_2011'), 'factory');
assert.equal(stockCamoPatternIdFor('t90ms_2011'), 'sig_t90ms');
assert.equal(defaultCamoPatternId('m1a1_abrams_hc'), 'factory');
for (const id of ['m46_patton', 'm47_patton', 'm48a5_patton', 'm2a2_bradley']) {
  assert.equal(defaultCamoPatternId(id), 'factory');
  assert.equal(stockCamoPatternIdFor(id), 'summer', `${id} should initially wear Summer camouflage`);
}
assert.ok(SIGNATURE_CAMO_TANK_IDS.length >= 45,
  'the requested personality fleet must remain explicit and substantial');
assert.ok(SHARED_CAMO_PRESETS.length >= 60,
  'service references and every requested personality colorway remain reusable');
assert.equal(new Set(SHARED_CAMO_PRESETS.map(({ id }) => id)).size, SHARED_CAMO_PRESETS.length,
  'reusable camouflage preset ids stay unique');
for (const preset of SHARED_CAMO_PRESETS) {
  assert.ok(CAMO_PATTERN_IDS.includes(preset.id), `${preset.id} is a selectable built-in pattern`);
  assert.equal(sharedCamoPreset(preset.id), preset, `${preset.id} resolves to its canonical recipe`);
  assert.ok(CAMO_PATTERN_LABEL[preset.id], `${preset.id} has a garage label`);
  assert.ok(preset.visual.base && preset.visual.weather, `${preset.id} owns a complete palette`);
}
for (const tankId of SIGNATURE_CAMO_TANK_IDS) {
  const patternId = signatureCamoPatternId(tankId);
  assert.ok(patternId, `${tankId} owns a named Signature preset`);
  assert.equal(sharedCamoPreset(patternId)?.sourceTankId, tankId,
    `${tankId} selects its own reusable colorway`);
}
assert.equal(FACTORY_CAMO_PATTERN_BY_NATION.USA, 'service_usa_desert', "round 32: Factory is the nation's service pattern again");
assert.equal(FACTORY_CAMO_PATTERN_BY_NATION.Germany, 'service_leo2a6m');
assert.equal(FACTORY_CAMO_PATTERN_BY_NATION.Russia, 'service_t90m');
assert.equal(factoryCamoPatternIdFor('USSR', 'ww2'), 'service_soviet_ww2', 'Soviet wartime hulls wear the wartime service scheme');
assert.equal(factoryCamoPatternIdFor('USSR/Russia', 'cold-war'), 'service_soviet_coldwar');
assert.equal(factoryCamoPatternIdFor('Russia', 'modern'), 'service_t90m');
assert.equal(factoryCamoPatternIdFor('Russia', 'ww2'), 'service_soviet_ww2');
assert.equal(factoryCamoPatternIdFor('Russia', 'cold-war'), 'service_soviet_coldwar');
assert.equal(FACTORY_CAMO_PATTERN_BY_NATION.France, 'service_leclerc_xlr');
assert.equal(factoryCamoPatternIdFor(null, 'modern'), null);
assert.equal(factoryCamoPatternIdFor('Atlantis', 'modern'), null);

const camoTagIds = new Set(CAMO_TAG_IDS);
assert.equal(camoTagIds.size, CAMO_TAG_IDS.length, 'camouflage tag ids stay unique');
for (const tagId of CAMO_TAG_IDS) {
  assert.ok(CAMO_TAG_LABEL[tagId], `${tagId} has a visible filter label`);
}
for (const patternId of CAMO_PATTERN_IDS) {
  const tags = camoPatternTags(patternId);
  assert.ok(tags.length > 0, `${patternId} belongs to at least one camouflage tag`);
  assert.equal(new Set(tags).size, tags.length, `${patternId} has no duplicate tags`);
  for (const tagId of tags) assert.ok(camoTagIds.has(tagId), `${patternId} uses known tag ${tagId}`);
}
assert.deepEqual(camoPatternTags('factory', 'Germany'), ['de', 'factory']);
assert.deepEqual(camoPatternTags('signature', 'Ukraine'), ['ua', 'signature', 'special']);
assert.deepEqual(camoPatternTags('service_leo2a6m'), ['de', 'woodland', 'stripes', 'factory']);
assert.deepEqual(camoPatternTags('sig_ua_t80bv'), ['ua', 'woodland', 'digital', 'signature', 'special']);
assert.deepEqual(camoPatternTags('sig_t90a_burlak'), ['ru', 'woodland', 'digital', 'signature', 'special']);
assert.deepEqual(camoPatternTags('service_soviet_coldwar'), ['ru', 'woodland', 'organic', 'historical', 'factory']);
assert.deepEqual(camoPatternTags('sig_t90ms'), ['ru', 'desert', 'geometric', 'signature', 'special']);
assert.deepEqual(camoPatternTags('sig_merkava3c'), ['il', 'desert', 'digital', 'signature', 'special']);
assert.equal(camoNationTag(null), null);
assert.equal(camoNationTag('Atlantis'), null);
assert.deepEqual(camoPatternTags(null), []);
assert.deepEqual(camoPatternTags('not-a-pattern'), []);
assert.deepEqual(camoPatternTags('factory', 'Atlantis'), ['factory']);
assert.equal(camoMatchesTag('merdc', 'France', 'usa'), true,
  'historical national association remains independent of selected tank');
assert.equal(camoMatchesTag('digitaldesert', 'USA', 'desert'), true);
assert.equal(camoMatchesTag('digitaldesert', 'USA', 'winter'), false);
assert.equal(camoMatchesTag('unknown', 'USA', 'all'), true,
  'All remains the non-destructive catalog view');
assert.equal(hasSignatureCamo('abramsx'), true);
// the M1A1 HC took its USAREUR three-tone Signature in abrams-m60-distinct-233 (715151d24c); the Marder stays without one
assert.equal(hasSignatureCamo('m1a1_abrams_hc'), true);
assert.equal(hasSignatureCamo('marder1a3'), false);
assert.equal(hasSignatureCamo(null), false);
assert.equal(signatureCamoPatternId('m1a1_abrams_hc'), 'sig_m1a1_abrams_hc');
assert.equal(signatureCamoPatternId('marder1a3'), null,
  'a service-preset source does not accidentally become a Signature default');
assert.equal(signatureCamoPatternId(null), null);
assert.equal(defaultCamoPatternId(null), 'factory');

const custom = normalizeCustomCamo({
  style: 'digital', base: '#123456', colorA: '#abcdef', colorB: '#010203', repeat: 75,
});
assert.deepEqual(custom, {
  style: 'digital', base: '#123456', colorA: '#abcdef', colorB: '#010203', repeat: 75,
  repeatX: 3, repeatY: 2, rotation: 0, mirror: true, strokes: [],
});
const encoded = customCamoPatternId(custom);
assert.equal(encoded, 'custom~digital~123456~abcdef~010203~75');
assert.deepEqual(parseCustomCamoPatternId(encoded), custom,
  'custom cache key round-trips every painter input');
const drawn = normalizeCustomCamo({
  style: 'drawn', base: '#123456', colorA: '#abcdef', colorB: '#010203',
  repeatX: 5, repeatY: 3, rotation: -45, mirror: false,
  strokes: [
    { color: 0, size: 12, brush: 'spray', points: [[4, 8], [37, 44], [91, 72]] },
    { color: 1, size: 6, brush: 'eraser', points: [[18, 90]] },
    { color: 1, size: 18, brush: 'stamp', asset: 'chevron', rotation: 30, points: [[50, 50]] },
  ],
});
const expectedDrawn = {
  style: 'drawn', base: '#123456', colorA: '#abcdef', colorB: '#010203', repeat: 55,
  repeatX: 5, repeatY: 3, rotation: -45, mirror: false,
  strokes: [
    { color: 0, size: 12, brush: 'spray', asset: 'star', rotation: 0, points: [[4, 8], [37, 44], [91, 72]] },
    { color: 1, size: 6, brush: 'eraser', asset: 'star', rotation: 0, points: [[18, 90]] },
    { color: 1, size: 18, brush: 'stamp', asset: 'chevron', rotation: 30, points: [[50, 50]] },
  ],
};
assert.deepEqual(drawn, expectedDrawn);
const encodedDrawn = 'custom3~123456~abcdef~010203~5~3~-45~0~' +
  '0,12,spray,star,0,4.8_37.44_91.72;1,6,eraser,star,0,18.90;' +
  '1,18,stamp,chevron,30,50.50';
assert.equal(customCamoPatternId(drawn), encodedDrawn);
assert.deepEqual(parseCustomCamoPatternId(encodedDrawn), expectedDrawn,
  'drawn vector tiles decode to an independent expected recipe');
assert.deepEqual(
  parseCustomCamoPatternId(encodedDrawn.replace('123456~abcdef~010203', '123456~ABCDEF~010203')),
  expectedDrawn,
  'encoded hexadecimal colors normalize to lowercase',
);
assert.deepEqual(normalizeCustomCamo(null), {
  style: 'drawn', base: '#46513d', colorA: '#252a24', colorB: '#73563a', repeat: 55,
  repeatX: 3, repeatY: 2, rotation: 0, mirror: true, strokes: [],
});
assert.deepEqual(normalizeCustomCamo({
  strokes: [null, {}, { points: [null] }, { points: [] }],
}).strokes, []);
assert.deepEqual(normalizeCustomCamo('not-an-object'), normalizeCustomCamo());
assert.deepEqual(normalizeCustomCamo({
  base: '#112233', colorA: '#445566', colorB: '#778899', mirror: false,
  strokes: [
    { color: 0, size: 4, brush: 'flat', asset: 'leaf', rotation: -12, points: [[0, 100]] },
    { color: 1, size: 9, brush: 'invalid', asset: 'invalid', rotation: 15, points: [[25, 75]] },
  ],
}), {
  style: 'drawn', base: '#112233', colorA: '#445566', colorB: '#778899', repeat: 55,
  repeatX: 3, repeatY: 2, rotation: 0, mirror: false,
  strokes: [
    { color: 0, size: 4, brush: 'flat', asset: 'leaf', rotation: -12, points: [[0, 100]] },
    { color: 1, size: 9, brush: 'round', asset: 'star', rotation: 15, points: [[25, 75]] },
  ],
});
for (const base of ['x#123456', '#123456x', '#1', '#zzzzzz']) {
  assert.equal(normalizeCustomCamo({ base }).base, '#46513d', `${base} is not an exact six-digit hex color`);
}
const overlongPoints = Array.from({ length: 97 }, (_, index) => [index % 101, index % 101]);
const overlongStrokes = Array.from({ length: 97 }, () => ({ points: [[50, 50]] }));
assert.equal(normalizeCustomCamo({ strokes: [{ points: overlongPoints }] }).strokes[0].points.length, 96);
assert.equal(normalizeCustomCamo({ strokes: overlongStrokes }).strokes.length, 96);
const mirroredDrawn = customCamoPatternId(normalizeCustomCamo());
assert.equal(mirroredDrawn.includes('~1~'), true, 'default drawn paint records mirroring');
assert.deepEqual(parseCustomCamoPatternId('custom3~123456~abcdef~010203~2~3~0~1~'), {
  style: 'drawn', base: '#123456', colorA: '#abcdef', colorB: '#010203', repeat: 55,
  repeatX: 2, repeatY: 3, rotation: 0, mirror: true, strokes: [],
});
assert.deepEqual(
  parseCustomCamoPatternId('custom3~123456~abcdef~010203~2~3~0~1~0,8,round,star,0,_10.20__30.40_')?.strokes[0].points,
  [[10, 20], [30, 40]],
  'empty point separators do not create synthetic brush points',
);
assert.equal(parseCustomCamoPatternId(`prefix-${encodedDrawn}`), null);
assert.deepEqual(parseCustomCamoPatternId(
  'custom2~123456~abcdef~010203~2~3~0~1~0,8,10.20_30.40',
), {
  style: 'drawn', base: '#123456', colorA: '#abcdef', colorB: '#010203', repeat: 55,
  repeatX: 2, repeatY: 3, rotation: 0, mirror: true,
  strokes: [{
    color: 0, size: 8, brush: 'round', asset: 'star', rotation: 0,
    points: [[10, 20], [30, 40]],
  }],
}, 'legacy custom2 recipes upgrade to the round brush');
assert.equal(parseCustomCamoPatternId(
  'prefix-custom2~123456~abcdef~010203~2~3~0~1~0,8,10.20_30.40',
), null);
assert.equal(parseCustomCamoPatternId(
  'custom2~123456~abcdef~010203~2~3~0~1~0,8,_10.20__30.40_',
)?.strokes[0].points.length, 2);
assert.deepEqual(parseCustomCamoPatternId(
  'custom2~ABCDEF~FEDCBA~123ABC~2~3~-45~0~1,8,10.20_30.40',
), {
  style: 'drawn', base: '#abcdef', colorA: '#fedcba', colorB: '#123abc', repeat: 55,
  repeatX: 2, repeatY: 3, rotation: -45, mirror: false,
  strokes: [{
    color: 1, size: 8, brush: 'round', asset: 'star', rotation: 0,
    points: [[10, 20], [30, 40]],
  }],
});
assert.deepEqual(parseCustomCamoPatternId('custom2~123456~abcdef~010203~2~3~0~1~')?.strokes, []);
assert.deepEqual(parseCustomCamoPatternId('custom~digital~ABCDEF~FEDCBA~123ABC~75'), {
  style: 'digital', base: '#abcdef', colorA: '#fedcba', colorB: '#123abc', repeat: 75,
  repeatX: 3, repeatY: 2, rotation: 0, mirror: true, strokes: [],
});
assert.equal(parseCustomCamoPatternId('prefix-custom~digital~123456~abcdef~010203~75'), null);
assert.equal(parseCustomCamoPatternId('custom~digital~123456~abcdef~010203~75-suffix'), null);
assert.equal(parseCustomCamoPatternId(null), null);
assert.equal(parseCustomCamoPatternId('custom~invalid'), null);
assert.deepEqual(normalizeCustomCamo({ style: 'bad', base: 'red', repeat: 999 }), {
  style: 'drawn', base: '#46513d', colorA: '#252a24', colorB: '#73563a', repeat: 100,
  repeatX: 3, repeatY: 2, rotation: 0, mirror: true, strokes: [],
});

// 2026-10-01 (owner: retire frozen pins): the two pinned sha256 digests of the reversed full catalog
// contract (ids, labels, palettes, tags, national/era routing) and the reversal that reached them are
// gone. Each appended paint keeps its live identity, network, label, recipe and ordering contract.
assert.equal(CAMO_PATTERN_IDS[CAMO_PATTERN_IDS.indexOf('national_usa') - 1], 'sig_amx10p_25'); // new photo IFV finishes extend the base catalog; round 31: the base list ends here; national colours and generated paints follow
assert.equal(defaultCamoPatternId('tos1a_tagil'), 'factory');
assert.equal(stockCamoPatternIdFor('tos1a_tagil'), 'sig_tos1a_tagil');
assert.equal(CAMO_PATTERN_LABEL.sig_tos1a_tagil, 'TOS-1A Steppe Bands');
// Italian defaults must reach their distinct field finishes; aliases and the
// Chinese prototype retain the same saved/network paint IDs.
for (const [tank, paint] of Object.entries({
  c1_ariete: 'service_ariete_c1', c2_ariete: 'sig_ariete_c2',
  c1_ariete_proto_serie1: 'service_ariete_c1', c2_ariete_proto: 'sig_ariete_c2',
  lrmv_lynx: 'sig_lrmv_lynx', type100: 'sig_type100',
  ztz100: 'sig_ztz100_x', ztz100_prototype: 'sig_ztz100_x', ztz20: 'sig_ztz100_x', ztz20_prototype: 'sig_ztz100_x',
})) assert.equal(stockCamoPatternIdFor(tank, tankSeedId(tank).startsWith('ariete') ? 'Italy' : undefined), paint);
// The photographic fleet appends five stock finishes after the TOS-1A signature.
const photoFinishes=['sig_dardo','sig_lrmv_lynx','sig_borsuk','sig_amx10p','sig_amx10p_25'];
assert.deepEqual(CAMO_PATTERN_IDS.slice(CAMO_PATTERN_IDS.indexOf('sig_tos1a_tagil')+1,CAMO_PATTERN_IDS.indexOf('national_usa')),photoFinishes);
for(const pattern of photoFinishes){
  const owner=pattern.slice(4);
  assert.equal(networkCamoId(pattern),pattern);
  assert.equal(stockCamoPatternIdFor(owner),pattern);
  assert.equal(sharedCamoPreset(pattern).sourceTankId,owner);
}
// The owner renamed this vehicle without changing its saved paint ID or recipe.
assert.equal(CAMO_PATTERN_LABEL.service_strv122, 'Strv 121 Splinter');
// The new American concept adds exactly one authored paint with this complete recipe.
// round 32: authored paints are named for nation and pattern, never a vehicle (the Griffin's tri-tone is a second US
// Army three-tone coat beside the Abrams family's)
assert.equal(CAMO_PATTERN_LABEL.paint_griffin_viper, 'US Army Three-Tone Woodland II');
assert.equal(networkCamoId('paint_griffin_viper'), 'paint_griffin_viper');
assert.equal(defaultCamoPatternId('griffin_viper'), 'factory');
assert.equal(hasSignatureCamo('griffin_viper'), false);
assert.deepEqual(sharedCamoPreset('paint_griffin_viper'), {
  id: 'paint_griffin_viper', sourceTankId: 'griffin_viper',
  tags: ['usa', 'woodland', 'organic', 'signature'],
  visual: { scheme: 'nato', base: '#555d42', weather: '#777864',
    patches: ['#343a32', '#827756'], camoScale: .5 },
});
// The four earlier appended paints (with the Sabra default) close the base list ahead of the TOS-1A signature.
// round 31: the national colours and the generated authored paints append after the base catalog.
const addedPaints = ['mono', 'carbon', 'prism', 'sig_sabra_mk2_x'];
const tosIndex = CAMO_PATTERN_IDS.indexOf('sig_tos1a_tagil');
assert.deepEqual(CAMO_PATTERN_IDS.slice(tosIndex - addedPaints.length, tosIndex), addedPaints);
assert.equal(CAMO_PATTERN_IDS[CAMO_PATTERN_IDS.indexOf('sig_amx10p_25') + 1], 'national_usa', 'the national colours follow the base catalog');
// 2026-10-09 (fix/camo-defaults): a paint generated after GT joined (the M6 Linebacker's desert three-tone) appends
// after GT, so every production index holds (camoCatalogProductionIndices.selftest.mjs)
const gtIndex = CAMO_PATTERN_IDS.indexOf('gt');
assert.ok(CAMO_PATTERN_IDS[gtIndex - 1].startsWith('paint_'), 'existing authored paints retain their catalog positions');
// 233 appended three Signatures (715151d24c) and the Type 10 (Dozer) its stock coat (2facf33e95) after them; release 262 the
// Christian II its Danish tri-tone, then the T-84BM Oplot-M's and Oplot-T's stock coats, then the Challenger 3 TD's, then the
// rebuilt T-84U's 2000 three-tone (263); 265 the Longwei family's four Signatures, then (the Centurion family) the
// Sho't Kal's, the Olifant Mk 2's and the Australian Mk 5/1's; the PT-84 Sokół's and Żbik's Factory coats and the
// Orzeł's sand (262) after the T-84U's three-tone; 266 the Danish coats, then the Challenger 1s' BAOR two-tone and the
// Mk 3's plain stone
assert.deepEqual(CAMO_PATTERN_IDS.slice(gtIndex), ['gt', 'paint_m6_linebacker', 'sig_m1a1_abrams_hc', 'sig_m1a1_abrams_fep',
  'sig_m60a3', 'paint_type10_dozer', 'paint_christian2', 'paint_bm_oplot_m', 'paint_bm_oplot_t', 'paint_challenger3_td',
  'paint_challenger3_td_rws', 'paint_ua_t84_oplot_m', 'paint_pt84_sokol', 'paint_pt84_zbik', 'paint_pt84_orzel',
  'sig_ztz99a2_qinglong', 'sig_vt4a1_baihu', 'sig_t72b3_zhuque', 'sig_t72b3m_xuanwu',
  'paint_shot_kal', 'paint_olifant_mk2', 'paint_centurion5_1_aus', 'paint_leo1a5dk1', 'paint_leo2a5dk',
  'paint_challenger1_mk1', 'paint_challenger1_x', 'paint_osorio_p2', 'paint_tamoyo1', 'paint_tamoyo3',
  'paint_x1a2_carcara', 'paint_osorio_p1', 'paint_ee_t3_osorio', 'paint_ee_t4_osorio', 'paint_m41dk1', 'paint_cv9035dk',
  'paint_m41_bw', 'paint_m41_jgsdf', 'paint_leo2a7dk', 'paint_centurion5_2dk', 'paint_type90b', 'paint_type10', 'paint_bmpt_terminator',
  'paint_magach3', 'paint_magach6b', 'paint_magach7c', 'paint_x1_pioneiro',
  'paint_semel', 'paint_olifant_mk1b', 'paint_olifant_mk1', 'paint_olifant_mk1a', 'paint_leopard_as1', 'paint_m113a1_fsv', 'paint_m113a1_mrv',
  'paint_tunguska_m', 'paint_pantsir_s1', 'paint_object292',
  'paint_olifant_mk1b_2', 'sig_bm_oplot_m', 'sig_bm_oplot_t', 'paint_leo1a3dk', 'paint_leo1a5dk',
  'paint_ttd_120', 'paint_ttd_140', 'paint_olifant_mk1b_optimum', 'paint_olifant_mk2_gt9', 'paint_olifant_optimum_2'],
  'GT, then later paints (266: the Danish coats, the Challenger 1 paints, the Brazilian coats, the M41 and CV9035 DK coats; 267: the 2A7 DK\'s, then the Type 90 (B), then the original BMPT Terminator\'s three-tone; 269: the plain-coat pass, then the South Africa and Australia lines; 270: the Tunguska-M\'s and the Pantsir-S1\'s coats; 272: the Object 292\'s Kubinka three-tone; 273: the Olifant Mk 1B\'s repaint; 275: the Oplots\' Ukrainian Signatures; 280: the Leopard 1 DKs\' own coats; 285: the TTD 120\'s and TTD 140\'s coats), append without shifting saved catalog indices');
assert.deepEqual(addedPaints.slice(0, 3).map(id => CAMO_PATTERN_LABEL[id]), ['Mono', 'Carbon', 'Prism']);
assert.deepEqual(['openai', 'xai', 'gemini'].map(id => CAMO_PATTERN_LABEL[id]), ['OpenAI', 'X', 'Gemini']);
assert.equal(defaultCamoPatternId('sabra_mk2'), 'factory');
assert.equal(stockCamoPatternIdFor('sabra_mk2'), 'sig_sabra_mk2_x');


// (268) the paint's spotting bonus, one rule for both drivers (sim/camoPaint.ts): a pool member or a scheme of the
// biome's season fits, AUTO always earns, factory by the stock scheme, style-only schemes and other biomes never; an
// unknown map is verdant; the vehicles paint AUTO from the same pools
{
  const { CAMO_BIOME_POOLS, CAMO_PATTERN_SEASONS, camoBiome, camoPaintFits, camoSelectionBonus } = await import('../sim/camoPaint.ts');
  const { CAMO_PAINT_BONUS } = await import('../sim/spotting.ts');
  for (const [biome, pool] of Object.entries(CAMO_BIOME_POOLS)) for (const scheme of pool) assert.ok(camoPaintFits(scheme, biome), `${scheme} fits ${biome}`);
  assert.equal(camoPaintFits('summer', 'coastal'), true, 'a season fits');
  assert.equal(camoPaintFits('winter', 'desert'), false, 'another biome does not');
  assert.equal(camoPaintFits('digital', 'verdant'), false, 'a style-only scheme never fits');
  assert.equal(camoPaintFits('factory', 'verdant'), false);
  assert.equal(camoBiome('no-such-map'), 'verdant', 'an unknown map is verdant');
  assert.equal(camoSelectionBonus('auto', null, 'moon'), CAMO_PAINT_BONUS, 'AUTO always earns');
  assert.equal(camoSelectionBonus('factory', 'desert', 'steppe'), CAMO_PAINT_BONUS, 'factory paint earns by its stock scheme');
  assert.equal(camoSelectionBonus('factory', null, 'verdant'), 0, 'with no stock scheme it earns nothing');
  assert.equal(camoSelectionBonus(null, 'summer', 'verdant'), CAMO_PAINT_BONUS, 'no choice is factory');
  assert.equal(camoSelectionBonus('nonesuch', null, 'verdant'), 0, 'an unknown scheme earns nothing');
  // (268, item 7) a custom paint scores as factory on both drivers: the wire sends it as factory (networkCamoId), and the solo
  // battle stamps the player from the same selection (game/state.ts createBattleSpotting), so a cosmetic choice never moves combat
  assert.equal(networkCamoId(CUSTOM_CAMO_ID), 'factory', 'the wire sends a custom paint as factory');
  for (const [stock, map] of [['summer', 'verdant'], ['desert', 'steppe'], ['summer', 'desert']]) {
    assert.equal(camoSelectionBonus(networkCamoId(CUSTOM_CAMO_ID), stock, map), camoSelectionBonus('factory', stock, map), `custom scores as factory (${stock} on ${map})`);
  }
  // (268, item 6) one bot paint rule: mulberry32's first draw on the bot's seed (the match seed and its roster index), AUTO
  // under 60 %, every bot on the winter and desert maps
  const { botCamoRoll } = await import('../sim/camoPaint.ts');
  const { mulberry32 } = await import('../game/ai.ts');
  let autos = 0;
  for (let index = 0; index < 400; index++) {
    const rolled = botCamoRoll(6000, index, 'verdant');
    assert.equal(rolled, mulberry32(6000 + 47000 + index * 977)() < 0.6 ? 'auto' : 'factory', `bot ${index} rolls the bot's own stream`);
    autos += rolled === 'auto';
    assert.equal(botCamoRoll(6000, index, 'winter'), 'auto');
    assert.equal(botCamoRoll(6000, index, 'desert'), 'auto');
  }
  assert.ok(autos > 200 && autos < 280, `about 60 % of bots wear AUTO (${autos} of 400)`);
  // (268) the paint keeps its copy of the tables (materials.ts BIOME_PATTERN, PATTERN_SEASON) until a release that moves the
  // fleet core anyway folds it onto camoPaint.ts (item/camo-fold-268): the paint and the bonus read the same rows
  const materials = readFileSync(new URL('./materials.ts', import.meta.url), 'utf8');
  const paintTable = (name) => {
    const block = new RegExp(`const ${name}[^=]*=\\s*\\{([\\s\\S]*?)\\n\\};`).exec(materials);
    assert.ok(block, `materials.ts ${name} is read`);
    const rows = {};
    for (const row of block[1].matchAll(/(\w+):\s*\[([^\]]*)\]/g)) rows[row[1]] = [...row[2].matchAll(/'([^']+)'/g)].map((m) => m[1]);
    return rows;
  };
  assert.deepEqual(paintTable('BIOME_PATTERN'), CAMO_BIOME_POOLS, 'the paint draws AUTO from the pools the bonus reads');
  assert.deepEqual(paintTable('PATTERN_SEASON'), CAMO_PATTERN_SEASONS, 'the paint grants its bonus by the seasons the match reads');
  assert.match(materials, /return \(PATTERN_SEASON\[pat\] \|\| \[\]\)\.includes\(activeBiome\)\s*\|\| pool\.includes\(pat\);/, 'hasCamoPaint is the same rule as camoPaintFits');
}
console.log('camoPolicy.selftest: network boundary and custom pattern codec passed');

// Every selectable finish stays reachable. Flags contain shared fleet recipes,
// not generic seasonal art that happened to carry a historical country tag.
for (const id of CAMO_CATALOG_PATTERN_IDS) {
  assert.ok(camoInCollection(id, 'default') || CAMO_COUNTRY_TAG_IDS.some(n => camoInCollection(id, n)), id);
  assert.ok(camoInCollection(id, camoCollectionFor(id)), `${id}: saved selection opens its collection`);
}
assert.equal(camoInCollection('factory', 'default'), true);
assert.equal(camoInCollection('service_t90m', 'default'), true);
assert.equal(camoInCollection('sig_merkava3d_x', 'default'), false);
assert.equal(camoInCollection('sig_merkava3d_x', 'il'), true);
assert.equal(camoInCollection('sig_merkava3d_x', 'usa'), false);
assert.equal(camoInCollection('summer', 'usa'), false);
assert.equal(camoInCollection('normandy44', 'usa'), false);
