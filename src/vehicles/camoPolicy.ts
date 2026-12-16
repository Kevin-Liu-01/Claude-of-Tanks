/**
 * Pure camouflage catalog and boundary policy.
 *
 * Keep this module DOM/WebGL-free: lobby and ranked authority import it to
 * validate public match metadata without pulling the texture painter into a
 * server process. Custom patterns are deliberately absent from the network
 * allowlist and remain local single-player presentation only.
 */

import { AUTHORED_PAINT_ENTRIES, AUTHORED_PAINT_IDS } from './authoredPaintCatalog.ts';

export const CUSTOM_CAMO_BRUSHES = Object.freeze([
  'round', 'flat', 'spray', 'pixel', 'eraser', 'stamp',
] as const);
export const CUSTOM_CAMO_ASSETS = Object.freeze([
  'star', 'chevron', 'leaf', 'hex', 'cross',
] as const);

export type CustomCamoBrush = typeof CUSTOM_CAMO_BRUSHES[number];
export type CustomCamoAsset = typeof CUSTOM_CAMO_ASSETS[number];

export interface CustomCamoStroke {
  color: 0 | 1;
  size: number;
  brush: CustomCamoBrush;
  asset: CustomCamoAsset;
  rotation: number;
  points: Array<[number, number]>;
}

export interface CustomCamo {
  style: CustomCamoStyle;
  base: string;
  colorA: string;
  colorB: string;
  repeat: number;
  repeatX: number;
  repeatY: number;
  rotation: number;
  mirror: boolean;
  strokes: CustomCamoStroke[];
}

/** Values accepted at persistence and network boundaries before validation. */
type ExternalValue = string | number | boolean | bigint | symbol | object | null | undefined;

function isExternalArray(value: ExternalValue): value is ExternalValue[] {
  return Array.isArray(value);
}

const BASE_CAMO_PATTERN_IDS = Object.freeze([
  'auto', 'factory', 'summer', 'desert', 'winter', 'digital',
  'merdc', 'tropic', 'ambushdot', 'splinter',
  'pinkdesert', 'autumn', 'urbanblock', 'washworn',
  'naval', 'dazzle',
  'flecktarn', 'amoeba', 'dpm', 'tigerstripe', 'm90',
  'chocchip', 'digitaldesert',
  'merdcwinter', 'winterbands',
  'berlin', 'oakleaf',
  'hexfield', 'midnight',
  'claude', 'spark',
  // Preserved saved IDs; xai now displays the owner-requested X platform mark.
  'openai', 'xai', 'gemini',
  'ducky', 'suits', 'flames', 'leopardprint', 'bolt',
  'stars', 'daisy', 'circuit', 'racing', 'paintball',
  'normandy44', 'berlin45', 'ardennes44', 'pacific45', 'jungleops', 'rasputitsa',
  // Append-only: Signature is the vehicle's deliberately authored identity
  // finish. It is distinct from Factory, which is the standardized national
  // delivery coat, and remains match-safe because the recipe is first-party.
  'signature',
  // Reusable first-party service references. These are the exact colorways
  // that own each nation's Factory baseline, plus the two closely related
  // Bundeswehr finishes explicitly retained alongside Leopard 2A6M.
  'service_usa_desert',
  'service_marder1a3', 'service_leo2a4m', 'service_leo2a6m',
  'service_soviet_ww2', 'service_soviet_coldwar', 'service_t90m',
  'service_challenger_3', 'service_leclerc_xlr',
  'service_type99a', 'service_ariete_c1', 'service_type10',
  'service_pl01', 'service_bmp3_rok', 'service_strv122',
  'service_merkava2d', 'service_ua_m2a3_bradley',
  // Reusable vehicle-personality finishes. The source vehicle selects its
  // own named preset by default, but every preset can be worn by every tank.
  'sig_abramsx', 'sig_m551_sheridan',
  'sig_leo2a4_otco', 'sig_mbt70', 'sig_kf51b',
  'sig_bmpt_t90', 'sig_t90', 'sig_t90sm', 'sig_t90ms',
  'sig_t90a_burlak', 'sig_t90m', 'sig_t90m_proryv',
  'sig_t90a', 'sig_t90a_vladimir',
  'sig_challenger2e', 'sig_challenger_3x', 'sig_ares_apc_x',
  'sig_amx56', 'sig_leclerc', 'sig_ariete_c2',
  'sig_type10b', 'sig_type90', 'sig_type90a',
  'sig_type59', 'sig_ztz85_iii', 'sig_type99a', 'sig_ztz99a2_prototype', 'sig_ztz99a2', 'sig_type100', 'sig_ztz100_x', 'sig_object695_x',
  'sig_pt91m', 'sig_t72m1_jaguar', 'sig_pt91_twardy', 'sig_pl01_105',
  'sig_bwp1', 'sig_upior',
  'sig_k2', 'sig_k1a1', 'sig_k2b',
  'sig_merkava1b', 'sig_merkava2b', 'sig_merkava3c', 'sig_merkava3d',
  'sig_merkava4b',
  'sig_merkava2d', 'sig_merkava3d_x', 'sig_merkava4_x', 'sig_merkava4_trophy', 'sig_merkava4_barak', 'sig_namer_ifv',
  'sig_t84', 'sig_ua_challenger2', 'sig_ua_t64bv', 'sig_ua_t80bv',
  'sig_ua_t80u_kursk', 'sig_ua_t84_oplot_m', 'sig_ua_m1a1', 'sig_leo2a6_ua',
  'mono', 'carbon', 'prism', 'sig_sabra_mk2_x', 'sig_tos1a_tagil',
  'sig_dardo', 'sig_lrmv_lynx', 'sig_borsuk', 'sig_amx10p', 'sig_amx10p_25',
] as const);

/**
 * Round 31 (owner 2026-09-20): the national colour schemes — one plain (monocolor) service colour per nation.
 * Factory itself is the vehicle's own authored paint again; these are the standardized delivery colours.
 */
export const NATIONAL_CAMO_PATTERN_IDS = Object.freeze([
  'national_usa', 'national_de', 'national_ru', 'national_uk', 'national_fr', 'national_cn', 'national_it',
  'national_jp', 'national_pl', 'national_kr', 'national_se', 'national_il', 'national_ua',
] as const);

/**
 * Authored paints generated after GT joined the catalog (fix/camo-defaults, 2026-10-09). The generated table keeps its
 * ids sorted, so a new paint would land among the earlier ones and shift every later serialized index. These sit after
 * GT instead, in the order they joined. The M6 Linebacker's own desert three-tone came with main's Linebacker rebuild
 * (030b3ff96 lineage). Production (deploy 206) lists 170 ids; those 170 keep their exact indices
 * (camoCatalogProductionIndices.selftest.mjs).
 */
const AUTHORED_PAINT_IDS_AFTER_GT = Object.freeze(['paint_m6_linebacker'] as const);
/** Authored paints that joined after the release-233 Signatures, in the order they joined: the Type 10 Kaitaku's JGSDF
 * digital came with that tank (2026-10-21), the Christian II's Danish tri-tone with it (release 262). */
const AUTHORED_PAINT_IDS_AFTER_233 = Object.freeze(['paint_type10_dozer', 'paint_christian2'] as const);
/** Release 262: the T-84BM Oplot-M's Ukrainian MM-14 digital and the Oplot-T's Thai three-tone desert came with those
 * tanks, the Challenger 3 TD's three-tone and its field fit's coat with those tanks. */
// 263: the rebuilt T-84U Oplot's 2000 Ukrainian three-tone is a distinct authored paint (gen-authored-paint-catalog), so
// it appends after GT too and no saved index moves. So do the PT-84 Sokół's digital and the Żbik's three-tone urban, their
// Factory coats (their stock stays the PL-01's digital and the urban block), and the Orzeł's sand three-tone, its stock.
const AUTHORED_PAINT_IDS_AFTER_262 = Object.freeze(['paint_bm_oplot_m', 'paint_bm_oplot_t', 'paint_challenger3_td', 'paint_challenger3_td_rws',
  'paint_ua_t84_oplot_m', 'paint_pt84_sokol', 'paint_pt84_zbik', 'paint_pt84_orzel'] as const);
/** The Centurion family (262, merged on 264c): the Sho't Kal's 1973 Sinai grey, the Olifant Mk 2's SANDF coat and
 * the Australian Mk 5/1's olive drab came with those tanks; they append after 264's saved catalog indices. */
const AUTHORED_PAINT_IDS_AFTER_264 = Object.freeze(['paint_shot_kal', 'paint_olifant_mk2', 'paint_centurion5_1_aus'] as const);
/** Release 266: the Danish line's own coats (denmarkSpecs.ts): the Leopard 1A5 DK-1's United Nations white and the 2A5 DK's
 * three-tone of the 2010s; then the owner's Challenger 1 camo pick (2026-10-31): the 1980s BAOR two-tone the Mk 1, Mk 2
 * and FV4030s wear and the Op Granby Mk 3's plain stone; then the Brazil line's own coats (brazilSpecs.ts): the Osório
 * P.2's Army two-tone bands, the Tamoyo 1's and the Tamoyo 3's 1980s three-tones and the X1A2's 6º RCB three-tone (the
 * Osório P.1's 1986 three-tone and the X1's olive drab sit within a shade of a named preset, so they paint their spec's
 * coat as Factory), the fictional EE-T3's three-tone and the EE-T4's digital woodland; then the Danish line's M41 DK-1
 * late-1980s three-tone and the CV9035 DK's lighter three-tone, and the Bundeswehr's and JGSDF's M41 period coats
 * (Gelboliv, the JGSDF's 1961-80s olive drab). They append after 265's saved catalog indices. */
const AUTHORED_PAINT_IDS_AFTER_265 = Object.freeze(['paint_leo1a5dk1', 'paint_leo2a5dk', 'paint_challenger1_mk1',
  'paint_challenger1_x', 'paint_osorio_p2', 'paint_tamoyo1', 'paint_tamoyo3', 'paint_x1a2_carcara', 'paint_osorio_p1',
  'paint_ee_t3_osorio', 'paint_ee_t4_osorio', 'paint_m41dk1', 'paint_cv9035dk', 'paint_m41_bw', 'paint_m41_jgsdf'] as const);
/** Release 267: the Danish Leopard 2A7 DK's olive under its Barracuda cover (denmarkSpecs.ts), held from 265, and the
 * Centurion Mk 5/2 DK's 1980s three-tone; then (the Japan line) the Type 90 (B)'s JGSDF two-tone in large bands, olive
 * drab under chocolate brown (the photo critic: the family's sage-and-tan service paint read as no JGSDF coat), and the
 * Type 10 paint. Appended after 266's saved catalog indices, the Danish coats first; the original BMPT Terminator's
 * Engineering Technologies 2012 three-tone desert came with that vehicle and appends last. */
const AUTHORED_PAINT_IDS_AFTER_266 = Object.freeze(['paint_leo2a7dk', 'paint_centurion5_2dk', 'paint_type90b', 'paint_type10',
  'paint_bmpt_terminator'] as const);
/** Release 269, the plain-coat pass (owner 2026-11-03: "any tank without a proper camo need a proper camoo"): the three
 * Magachs each in a field coat over the IDF's Sinai grey (they wore the Merkava 2D's plain service grey), and the X1
 * Pioneiro's olive drab under brown and black bands. The plain paints the Sho't Kal, the Challenger 1 Mk 3, the Leopard
 * 1A5 DK-1 and both M41s led keep their ids with patterned recipes. Appended after 267's saved catalog indices. */
const AUTHORED_PAINT_IDS_PLAIN_269 = Object.freeze(['paint_magach3', 'paint_magach6b', 'paint_magach7c', 'paint_x1_pioneiro'] as const);
/** Release 269: the South Africa line's coats (southAfricaSpecs.ts): the SADF's nutria brown under the bush units' field
 * disruption, a coat of its own on each of the Semel, the Olifant Mk 1 and the Mk 1A (owner 2026-11-03: no plain coats),
 * and the 1990s SANDF three-tone of the Mk 1B and the TTD; then the Australia line's disruptive three-tone (australiaSpecs.ts):
 * tan under olive and black, on the Leopard AS1, the M113AS4, both Abrams and the Redback; then the M113A1s' RAAC olive
 * drab under field disruption, a coat of its own on each. One block for both lines (both heads named it AFTER_268), the
 * South African ids first in merge order. Appended after 267's saved catalog indices. */
const AUTHORED_PAINT_IDS_AFTER_268 = Object.freeze(['paint_semel', 'paint_olifant_mk1b', 'paint_olifant_mk1',
  'paint_olifant_mk1a', 'paint_leopard_as1', 'paint_m113a1_fsv', 'paint_m113a1_mrv'] as const);
/** Release 270: the Tunguska-M's 2008 Moscow parade three-tone and the Pantsir-S1's tri-colour blotch
 * (gm352AirDefenseSpecs.ts; owner 2026-11-05: "tunguska and pantsir need camos"). Appended after 269's saved catalog
 * indices (269 is live, so its order holds). */
const AUTHORED_PAINT_IDS_AFTER_269 = Object.freeze(['paint_tunguska_m', 'paint_pantsir_s1'] as const);
/** Release 272: the Object 292's Kubinka three-tone (russia152Specs.ts; owner 2026-11-11: "give the molot and obj 292
 * actual camos"): a pale sand base under grey-green and near-black bands, the surviving tank's coat before its plain green
 * repaint. Appended after 271's saved catalog indices (271 is live, so its order holds). */
const AUTHORED_PAINT_IDS_AFTER_271 = Object.freeze(['paint_object292'] as const);
/** Release 273: the Olifant Mk 1B's own coat, the SANDF's 1994 three-colour (MRG Stone, Buffalo Green, Military Dark Earth;
 * southAfricaSpecs.ts). paint_olifant_mk1b keeps its recipe for the TTD and saved selections. Appended after 272's
 * saved catalog indices (272 is live, so its order holds). */
const AUTHORED_PAINT_IDS_AFTER_272 = Object.freeze(['paint_olifant_mk1b_2'] as const);
/** Release 280 (Kevin 2026-12-01: "keep todays camo as a unique camo"): the Leopard 1A3 DK's olive drab under black and
 * earth bands and the Leopard 1A5 DK's 1990s three-tone (denmarkSpecs.ts), each its tank's stock. Their coats sit within
 * a shade of the Challenger 2E's and the K1A1's Signatures, so they are paints by the owner's call (OWNER_OWN_PAINT_TANK_IDS). Appended after 275's Signatures, so no saved catalog index moves. */
const AUTHORED_PAINT_IDS_AFTER_275 = Object.freeze(['paint_leo1a3dk', 'paint_leo1a5dk'] as const);
/** Release 285 (south-africa-modern-285; Kevin 2026-12-14, "3 more modern level tanks for south africa"): the TTD 120's
 * SANDF bush woodland and the TTD 140's dry-season disruptive (southAfricaSpecs.ts), each its tank's stock. Named apart
 * from the Olifant lane's 284 block, so Main orders both at merge and no saved catalog index moves. */
const AUTHORED_PAINT_IDS_SA_MODERN_285 = Object.freeze(['paint_ttd_120', 'paint_ttd_140'] as const);
/** Release 285 (Kevin, 2026-12-14: the Olifant Mk 1B Optimum): the prototype's SANDF three colours in large soft blotches,
 * MRG Stone under Buffalo Green and Military Dark Earth (southAfricaSpecs.ts), told from the Mk 1B's interlocking bands
 * and the TTD's sand and greens. Appended after every saved catalog index. */
const AUTHORED_PAINT_IDS_AFTER_284 = Object.freeze(['paint_olifant_mk1b_optimum'] as const);
/** Release 285 (south-africa-gt9-285; Kevin 2026-12-14, "Mk 2 GT-9"): the Olifant Mk 2 GT-9's SANDF woodland on a pale
 * stone base (olifantMk2Specs.ts), its tank's stock. Named apart from the 284 block and the TTD marks' block
 * (south-africa-modern-285), so Main orders the three at merge and no saved catalog index moves. */
const AUTHORED_PAINT_IDS_SA_GT9_285 = Object.freeze(['paint_olifant_mk2_gt9'] as const);
/** Release 285 (optimum2-tierx; Kevin 2026-12-15, "a tier X version of the optimum"): the Olifant Optimum 2's paint. Named
 * apart from the 284 block, so its catalog index appends after the GT-9's (284 integ, Main: paints append in merge order). */
const AUTHORED_PAINT_IDS_O2_285 = Object.freeze([
  // (Kevin, 2026-12-15) the Optimum 2's hard-edged blotches, Buffalo Green and a black-brown over MRG Stone
  'paint_olifant_optimum_2'] as const);
/** The owner's own-paint calls: tanks whose coat sits within a shade of a named preset but which the owner keeps as a
 * paint of their own (Kevin 2026-12-01 on the Leopard 1A3 DK and 1A5 DK: "keep todays camo as a unique camo").
 * gen-authored-paint-catalog gives each its own entry; factoryCamo.selftest lets these, and only these, shade a preset. */
export const OWNER_OWN_PAINT_TANK_IDS: readonly string[] = Object.freeze(['leo1a3dk', 'leo1a5dk']);
type AuthoredPaintIdAfterGt = typeof AUTHORED_PAINT_IDS_AFTER_GT[number] | typeof AUTHORED_PAINT_IDS_AFTER_233[number]
  | typeof AUTHORED_PAINT_IDS_AFTER_262[number] | typeof AUTHORED_PAINT_IDS_AFTER_264[number]
  | typeof AUTHORED_PAINT_IDS_AFTER_265[number] | typeof AUTHORED_PAINT_IDS_AFTER_266[number]
  | typeof AUTHORED_PAINT_IDS_PLAIN_269[number] | typeof AUTHORED_PAINT_IDS_AFTER_268[number]
  | typeof AUTHORED_PAINT_IDS_AFTER_269[number] | typeof AUTHORED_PAINT_IDS_AFTER_271[number]
  | typeof AUTHORED_PAINT_IDS_AFTER_272[number] | typeof AUTHORED_PAINT_IDS_AFTER_275[number]
  | typeof AUTHORED_PAINT_IDS_SA_MODERN_285[number]
  | typeof AUTHORED_PAINT_IDS_AFTER_284[number] | typeof AUTHORED_PAINT_IDS_SA_GT9_285[number]
  | typeof AUTHORED_PAINT_IDS_O2_285[number];
const isAuthoredPaintIdAfterGt = (id: string): id is AuthoredPaintIdAfterGt =>
  (AUTHORED_PAINT_IDS_AFTER_GT as readonly string[]).includes(id)
  || (AUTHORED_PAINT_IDS_AFTER_233 as readonly string[]).includes(id)
  || (AUTHORED_PAINT_IDS_AFTER_262 as readonly string[]).includes(id)
  || (AUTHORED_PAINT_IDS_AFTER_264 as readonly string[]).includes(id)
  || (AUTHORED_PAINT_IDS_AFTER_265 as readonly string[]).includes(id)
  || (AUTHORED_PAINT_IDS_AFTER_266 as readonly string[]).includes(id)
  || (AUTHORED_PAINT_IDS_PLAIN_269 as readonly string[]).includes(id)
  || (AUTHORED_PAINT_IDS_AFTER_268 as readonly string[]).includes(id)
  || (AUTHORED_PAINT_IDS_AFTER_269 as readonly string[]).includes(id)
  || (AUTHORED_PAINT_IDS_AFTER_271 as readonly string[]).includes(id)
  || (AUTHORED_PAINT_IDS_AFTER_272 as readonly string[]).includes(id)
  || (AUTHORED_PAINT_IDS_AFTER_275 as readonly string[]).includes(id)
  || (AUTHORED_PAINT_IDS_SA_MODERN_285 as readonly string[]).includes(id)
  || (AUTHORED_PAINT_IDS_AFTER_284 as readonly string[]).includes(id)
  || (AUTHORED_PAINT_IDS_SA_GT9_285 as readonly string[]).includes(id)
  || (AUTHORED_PAINT_IDS_O2_285 as readonly string[]).includes(id);
/**
 * Release 233 (owner 2026-10-21: the M1A1 HA, AIM, FEP, HC and SA are "kinda samey", and the M60A1 and M60A3 likewise):
 * the marks with a patterned service paint wear it as their Signature. Appended after every earlier id, so no serialized
 * index moves. Owner 2026-10-22: "i dont like the monnocolor flat camos, just use the default americann desert for those
 * kinds of cases. i do like the new special camos": the flat HA, AIM, SA and M60A1 coats are gone and those tanks keep
 * the US desert service coat.
 */
const RELEASE_233_SIGNATURE_IDS = Object.freeze([
  'sig_m1a1_abrams_hc', 'sig_m1a1_abrams_fep', 'sig_m60a3',
] as const);
const RELEASE_233_SIGNATURE_LABEL: Readonly<Record<typeof RELEASE_233_SIGNATURE_IDS[number], string>> = Object.freeze({
  sig_m1a1_abrams_hc: 'M1A1 HC USAREUR Three-Tone',
  sig_m1a1_abrams_fep: 'M1A1 FEP USMC Woodland',
  sig_m60a3: 'M60A3 MERDC Woodland',
});
/** Release 265 (owner 2026-10-28; lane 264): the Longwei family's own Signatures, each in its symbol's colour. Appended after every
 * earlier id, so no serialized index moves. */
const RELEASE_265_SIGNATURE_IDS = Object.freeze([
  'sig_ztz99a2_qinglong', 'sig_vt4a1_baihu', 'sig_t72b3_zhuque', 'sig_t72b3m_xuanwu',
] as const);
const RELEASE_265_SIGNATURE_LABEL: Readonly<Record<typeof RELEASE_265_SIGNATURE_IDS[number], string>> = Object.freeze({
  sig_ztz99a2_qinglong: 'Qinglong Azure Digital',
  sig_vt4a1_baihu: 'Baihu Desert Digital',
  sig_t72b3_zhuque: 'Zhuque Red Earth',
  sig_t72b3m_xuanwu: 'Xuanwu Night Digital',
});
/** Release 275 (Kevin 2026-11-21: "we should save the current oplot t and oplot m camos but they need to have proper
 * ukranian colorways by default"): the T-84BM Oplot-M and Oplot-T stock in the Ukrainian Armed Forces' field colours,
 * green under brown and sand, each on its old pattern (the Oplot-M's MM-14 digital, the Oplot-T's three-tone)
 * at its old scale. Their 262 coats (paint_bm_oplot_m, paint_bm_oplot_t, the specs' own visuals) stay in the catalog at
 * their indices. Appended after every earlier id, so no serialized index moves. */
const RELEASE_275_SIGNATURE_IDS = Object.freeze(['sig_bm_oplot_m', 'sig_bm_oplot_t'] as const);
const RELEASE_275_SIGNATURE_LABEL: Readonly<Record<typeof RELEASE_275_SIGNATURE_IDS[number], string>> = Object.freeze({
  sig_bm_oplot_m: 'Oplot-M Ukrainian Digital',
  sig_bm_oplot_t: 'Oplot-T Ukrainian Three-Tone',
});
const AUTHORED_PAINT_IDS_BEFORE_GT = AUTHORED_PAINT_IDS.filter(
  (id): id is Exclude<typeof id, AuthoredPaintIdAfterGt> => !isAuthoredPaintIdAfterGt(id));

/** Append-only: base catalog, then the national colours, then every distinct authored paint (generated). */
export const CAMO_PATTERN_IDS = Object.freeze([
  ...BASE_CAMO_PATTERN_IDS, ...NATIONAL_CAMO_PATTERN_IDS, ...AUTHORED_PAINT_IDS_BEFORE_GT,
  'gt', // Append after existing IDs to preserve serialized catalog indices.
  ...AUTHORED_PAINT_IDS_AFTER_GT,
  ...RELEASE_233_SIGNATURE_IDS,
  ...AUTHORED_PAINT_IDS_AFTER_233,
  ...AUTHORED_PAINT_IDS_AFTER_262,
  ...RELEASE_265_SIGNATURE_IDS,
  ...AUTHORED_PAINT_IDS_AFTER_264,
  ...AUTHORED_PAINT_IDS_AFTER_265,
  ...AUTHORED_PAINT_IDS_AFTER_266,
  ...AUTHORED_PAINT_IDS_PLAIN_269,
  ...AUTHORED_PAINT_IDS_AFTER_268,
  ...AUTHORED_PAINT_IDS_AFTER_269,
  ...AUTHORED_PAINT_IDS_AFTER_271,
  ...AUTHORED_PAINT_IDS_AFTER_272,
  ...RELEASE_275_SIGNATURE_IDS,
  ...AUTHORED_PAINT_IDS_AFTER_275,
  ...AUTHORED_PAINT_IDS_SA_MODERN_285,
  ...AUTHORED_PAINT_IDS_AFTER_284,
  ...AUTHORED_PAINT_IDS_SA_GT9_285,
  ...AUTHORED_PAINT_IDS_O2_285,
] as const);

export type CamoPatternId = typeof CAMO_PATTERN_IDS[number];
type NationalCamoPatternId = typeof NATIONAL_CAMO_PATTERN_IDS[number];

/** Player-facing catalog; the generic Signature id remains decode-only. */
export const CAMO_CATALOG_PATTERN_IDS: readonly CamoPatternId[] = Object.freeze(
  CAMO_PATTERN_IDS.filter((patternId) => patternId !== 'signature'),
);

const BASE_CAMO_PATTERN_LABEL: Readonly<Record<typeof BASE_CAMO_PATTERN_IDS[number], string>> = Object.freeze({
  auto: 'Auto (map)', factory: 'Factory', summer: 'Summer',
  desert: 'Desert', winter: 'Winter', digital: 'Digital',
  merdc: 'MERDC', tropic: 'Tropic', ambushdot: 'Ambush', splinter: 'Splinter',
  pinkdesert: 'Desert Pink', autumn: 'Autumn', urbanblock: 'Urban Block',
  washworn: 'Whitewash', naval: 'Naval', dazzle: 'Dazzle',
  flecktarn: 'Flecktarn', amoeba: 'Amoeba', dpm: 'DPM',
  tigerstripe: 'Tiger Stripe', m90: 'M90 Splinter',
  chocchip: 'Choc-Chip', digitaldesert: 'Digital Sand',
  merdcwinter: 'MERDC Winter', winterbands: 'Winter Bands',
  berlin: 'Berlin Bde', oakleaf: 'Oak Leaf',
  hexfield: 'Hex Mesh', midnight: 'Night Ops',
  claude: 'Claude', spark: 'Claude Spark',
  openai: 'OpenAI', xai: 'X', gemini: 'Gemini',
  mono: 'Mono', carbon: 'Carbon', prism: 'Prism',
  sig_sabra_mk2_x: 'Sabra Sinai Contours',
  ducky: 'Rubber Ducky', suits: 'High Roller', flames: 'Hot Rod',
  leopardprint: 'Leopard Print', bolt: 'Thunderbolt', stars: 'Starfall',
  daisy: 'Flower Power', circuit: 'Circuit Board', racing: 'Racing Team',
  paintball: 'Paintball',
  normandy44: "Normandy '44", berlin45: "Berlin '45", ardennes44: "Ardennes '44",
  pacific45: "Pacific '45", jungleops: 'Jungle Ops', rasputitsa: "Rasputitsa '42",
  signature: 'Signature',
  service_usa_desert: 'US Desert Service',
  service_marder1a3: 'Marder Bundeswehr',
  // Signature/service labels follow the SOURCE hull's public name (owner roster pass 2026-09-15):
  // the old 2A4M is the 2A4M CAN, the old 2A6M the 2A4 OTCO, the old 2A4 OTCO the 2A3, the KF51B
  // the KF51-U, the old T-90M the T-90AM, the old K2 the XK2, the ua_m1a1 the M1A1 SA (Ukraine).
  service_leo2a4m: 'Leopard 2A4M CAN Service',
  service_leo2a6m: 'Leopard 2A4 OTCO Service',
  service_soviet_ww2: 'Soviet 4BO Field Blotch',
  service_soviet_coldwar: 'Soviet Cold War Amoeba',
  service_t90m: 'Modern Russian Service Digital',
  service_challenger_3: 'Challenger 3 Service',
  service_leclerc_xlr: 'Leclerc SXXI Service', // the legacy hull is the SXXI since 2026-09-16
  service_type99a: 'Type 99A Service Digital',
  service_ariete_c1: 'Ariete C1 Service',
  service_type10: 'Type 10 Service',
  service_pl01: 'PL-01 Service Digital',
  service_bmp3_rok: 'BMP-3 ROK Service',
  service_strv122: 'Strv 121 Splinter',
  service_merkava2d: 'Merkava 2D Sinai Gray',
  service_ua_m2a3_bradley: 'UA Bradley Digital',
  sig_abramsx: 'AbramsX Prototype',
  sig_m551_sheridan: 'M551 Sheridan Field',
  sig_leo2a4_otco: 'Leopard 2A3',
  sig_mbt70: 'MBT-70 Flecktarn',
  sig_kf51b: 'KF51-U',
  sig_bmpt_t90: 'BMPT T-90 Digital',
  sig_t90: 'T-90 obr. 1992 Field',
  sig_t90sm: 'T-90SM Export Digital',
  sig_t90ms: 'T-90MS Tagil Demonstrator',
  sig_tos1a_tagil: 'TOS-1A Steppe Bands',
  sig_t90a_burlak: 'T-90A Burlak Digital',
  sig_t90m: 'T-90AM Field Digital',
  sig_t90m_proryv: 'T-90AM II Digital',
  sig_t90a: 'T-90A Service Digital',
  sig_t90a_vladimir: 'T-90A Vladimir Digital',
  sig_challenger2e: 'Challenger 2E',
  sig_challenger_3x: 'Challenger 3',
  sig_ares_apc_x: 'Ares NATO Woodland',
  sig_amx56: 'Leclerc S1', // the legacy hull is the S1 since 2026-09-16
  sig_leclerc: 'Leclerc S2',
  sig_ariete_c2: 'Ariete C2',
  sig_amx10p: 'AMX-10P French Woodland',
  sig_amx10p_25: 'AMX-10P 25 French Woodland',
  sig_dardo: 'Dardo Woodland',
  sig_lrmv_lynx: 'LRMV Woodland',
  sig_borsuk: 'Borsuk Woodland',
  sig_type10b: 'Type 10B',
  sig_type90: 'STC-1', // a production paint (deploy 206); its tank was retired in 274, so no tank wears it by default
  sig_type90a: 'STC-2',
  sig_type59: 'Type 59',
  sig_ztz85_iii: 'ZTZ-85-III',
  sig_type99a: 'Longwei Tight Digital',
  sig_ztz99a2_prototype: 'ZTZ-99A',
  sig_ztz99a2: 'ZTZ-99A2',
  sig_type100: 'Type 100 IFV Digital',
  sig_ztz100_x: 'ZTZ-100 Digital',
  sig_object695_x: 'Object 695 Field Woodland',
  sig_pt91m: 'PT-91M Pendekar',
  sig_t72m1_jaguar: 'T-72M1 Jaguar',
  sig_pt91_twardy: 'PT-91A Twardy',
  sig_pl01_105: 'PL-01 105 Stealth',
  sig_bwp1: 'BWP-1 Polish Digital',
  sig_upior: 'Upiór Digital',
  sig_k2: 'XK2 Black Panther',
  sig_k1a1: 'K1A1',
  sig_k2b: 'K2B Stealth Digital',
  sig_merkava1b: 'Merkava 1B Desert Chip',
  sig_merkava2b: 'Merkava 2B Desert Field',
  sig_merkava3c: 'Merkava 3C Desert Digital',
  sig_merkava3d: 'Merkava 3D Sinai Caunter',
  sig_merkava4b: 'Merkava 4B Sinai Hex',
  sig_merkava2d: 'Merkava 2D Sinai Field',
  sig_merkava3d_x: 'Merkava 3D Sinai Bands',
  sig_merkava4_x: 'Merkava 4 Sinai Digital',
  sig_merkava4_trophy: 'Merkava 4M Trophy Sinai Bands',
  sig_merkava4_barak: 'Merkava 4M Barak Sinai Digital',
  sig_namer_ifv: 'Namer Sinai Field',
  sig_t84: 'Object 478DU2',
  sig_ua_challenger2: 'UA Challenger 2',
  sig_ua_t64bv: 'T-64BV mod. 2017',
  sig_ua_t80bv: 'UA T-80BV',
  sig_ua_t80u_kursk: 'T-80U Kursk',
  sig_ua_t84_oplot_m: 'T-84U Oplot',
  sig_ua_m1a1: 'M1A1 SA Ukraine',
  sig_leo2a6_ua: 'Leopard 2A6 UA',
});

const NATIONAL_CAMO_PATTERN_LABEL: Readonly<Record<NationalCamoPatternId, string>> = Object.freeze({
  national_usa: 'US Army Green', national_de: 'Bundeswehr Bronze Green', national_ru: 'Russian Khaki Green',
  national_uk: 'British Bronze Green', national_fr: 'French NATO Green', national_cn: 'PLA Green',
  national_it: 'Italian NATO Green', national_jp: 'JGSDF Dark Green', national_pl: 'Polish Khaki',
  national_kr: 'ROK Olive', national_se: 'Swedish Forest Green', national_il: 'IDF Sinai Grey', national_ua: 'Ukrainian Green',
});

export const CAMO_PATTERN_LABEL: Readonly<Record<CamoPatternId, string>> = Object.freeze({
  gt: 'GT · General Translation',
  ...BASE_CAMO_PATTERN_LABEL,
  ...NATIONAL_CAMO_PATTERN_LABEL,
  ...Object.fromEntries(AUTHORED_PAINT_ENTRIES.map((entry) => [entry.id, entry.label])),
  ...RELEASE_233_SIGNATURE_LABEL,
  ...RELEASE_265_SIGNATURE_LABEL,
  ...RELEASE_275_SIGNATURE_LABEL,
} as Record<CamoPatternId, string>);

/**
 * Browsing taxonomy for the garage camouflage catalog. Tags describe origin,
 * environment, and visual construction independently, so patterns can be
 * found without forcing each one into a single arbitrary folder.
 */
export const CAMO_TAG_IDS = Object.freeze([
  'all',
  // Service origin / national association.
  'usa', 'de', 'ru', 'uk', 'fr', 'cn', 'it', 'jp', 'pl', 'kr', 'se', 'il', 'ua',
  // Intended operating environment.
  'woodland', 'desert', 'winter', 'urban', 'tropical', 'maritime', 'night',
  // Pattern construction and catalog role.
  'digital', 'geometric', 'stripes', 'organic', 'historical',
  'factory', 'signature', 'adaptive', 'special',
] as const);

export type CamoTagId = typeof CAMO_TAG_IDS[number];

export const CAMO_TAG_LABEL: Readonly<Record<CamoTagId, string>> = Object.freeze({
  all: 'All',
  usa: 'USA', de: 'DE', ru: 'RU', uk: 'UK', fr: 'FR', cn: 'CN', it: 'IT',
  jp: 'JP', pl: 'PL', kr: 'KR', se: 'SE', il: 'IL', ua: 'UA',
  woodland: 'Woodland', desert: 'Desert', winter: 'Winter', urban: 'Urban',
  tropical: 'Tropical', maritime: 'Maritime', night: 'Night',
  digital: 'Digital', geometric: 'Geometric', stripes: 'Stripes', organic: 'Organic',
  historical: 'Historical', factory: 'Factory', signature: 'Signature',
  adaptive: 'Adaptive', special: 'Special',
});

const CAMO_NATION_TAG: Readonly<Record<string, CamoTagId>> = Object.freeze({
  USA: 'usa',
  Germany: 'de',
  Russia: 'ru',
  USSR: 'ru',
  'USSR/Russia': 'ru',
  UK: 'uk',
  France: 'fr',
  China: 'cn',
  Italy: 'it',
  Japan: 'jp',
  Poland: 'pl',
  'South Korea': 'kr',
  Sweden: 'se',
  Israel: 'il',
  Ukraine: 'ua',
});

// the same table read backwards: a flag tag's nation (its first spelling: 'ru' is Russia)
const CAMO_TAG_NATION: Readonly<Partial<Record<CamoTagId, string>>> = Object.freeze(
  Object.fromEntries(Object.entries(CAMO_NATION_TAG).reverse().map(([nation, tag]) => [tag, nation])));

/** The nation a camo flag tag names ('ua' -> 'Ukraine'), or null for any other tag. */
export function camoTagNation(tag: string): string | null {
  return CAMO_TAG_NATION[tag as CamoTagId] ?? null;
}

interface SharedCamoVisual {
  readonly scheme: string;
  readonly base: string;
  readonly weather: string;
  readonly patches: readonly string[];
  readonly camoScale?: number;
  readonly patchK?: number;
  readonly digitalCellK?: number;
  readonly solidWeatheringIntensity?: number;
}

interface SharedCamoPreset {
  readonly id: CamoPatternId;
  readonly sourceTankId: string | null;
  readonly tags: readonly CamoTagId[];
  readonly visual: SharedCamoVisual;
}

const serviceTags = (
  nation: CamoTagId,
  environment: 'woodland' | 'desert',
  style: 'digital' | 'geometric' | 'stripes' | 'organic',
): readonly CamoTagId[] => Object.freeze([nation, environment, style, 'factory']);

const signatureTags = (
  nation: CamoTagId,
  environment: 'woodland' | 'desert',
  style: 'digital' | 'geometric' | 'stripes' | 'organic',
): readonly CamoTagId[] => Object.freeze([nation, environment, style, 'signature', 'special']);

const preset = (
  id: CamoPatternId,
  sourceTankId: string | null,
  tags: readonly CamoTagId[],
  visual: SharedCamoVisual,
): SharedCamoPreset => Object.freeze({ id, sourceTankId, tags, visual: Object.freeze({
  ...visual,
  patches: Object.freeze([...visual.patches]),
}) });

const CAMO_TAG_ID_SET = new Set<string>(CAMO_TAG_IDS);
function isCamoTagId(value: string): value is CamoTagId {
  return CAMO_TAG_ID_SET.has(value);
}

const nationalTags = (nation: CamoTagId, environment: 'woodland' | 'desert' | 'urban'): readonly CamoTagId[] =>
  Object.freeze([nation, environment, 'geometric']);
const solid = (base: string, weather: string): SharedCamoVisual => ({ scheme: 'solid', base, weather, patches: [] });
/** Round 31 (owner 2026-09-20): one plain national service colour per nation (see NATIONAL_CAMO_PATTERN_IDS). */
const NATIONAL_CAMO_PRESETS: readonly SharedCamoPreset[] = Object.freeze([
  preset('national_usa', null, nationalTags('usa', 'woodland'), solid('#4a5a3a', '#56664a')),
  preset('national_de', null, nationalTags('de', 'woodland'), solid('#3f4a37', '#4a5642')),
  preset('national_ru', null, nationalTags('ru', 'woodland'), solid('#44553a', '#4f6144')),
  preset('national_uk', null, nationalTags('uk', 'woodland'), solid('#3b4a3c', '#465547')),
  preset('national_fr', null, nationalTags('fr', 'woodland'), solid('#4a5a44', '#556550')),
  preset('national_cn', null, nationalTags('cn', 'woodland'), solid('#4f5a41', '#5a664c')),
  preset('national_it', null, nationalTags('it', 'woodland'), solid('#48533e', '#53604a')),
  preset('national_jp', null, nationalTags('jp', 'woodland'), solid('#39463a', '#445144')),
  preset('national_pl', null, nationalTags('pl', 'woodland'), solid('#4a5541', '#55614c')),
  preset('national_kr', null, nationalTags('kr', 'woodland'), solid('#465341', '#51604c')),
  preset('national_se', null, nationalTags('se', 'woodland'), solid('#3a4d3f', '#455a4a')),
  preset('national_il', null, nationalTags('il', 'urban'), solid('#6f7566', '#7b8172')),
  preset('national_ua', null, nationalTags('ua', 'woodland'), solid('#4c5142', '#575d4c')),
]);

/**
 * Named, reusable fleet colorways. Service presets keep the patterned national service coats, the national
 * colours are the plain delivery colours, Signature presets preserve the explicitly requested vehicle
 * personalities, and the authored paints (generated) let any hull wear any other hull's own finish. Keeping the
 * complete painter recipe here makes the result independent of whichever tank happens to wear it.
 */
export const SHARED_CAMO_PRESETS: readonly SharedCamoPreset[] = Object.freeze([
  preset('service_usa_desert', null, serviceTags('usa', 'desert', 'organic'),
    { scheme: 'desert', base: '#b09466', weather: '#c4ad7d', patches: ['#7a5f43', '#947c52', '#cbb489'], camoScale: 0.52 }),
  preset('service_marder1a3', 'marder1a3', serviceTags('de', 'woodland', 'stripes'),
    { scheme: 'stripes', base: '#46503f', weather: '#57604b', patches: ['#28302a', '#5f5643'], camoScale: 0.5 }),
  preset('service_leo2a4m', 'leo2a4m_can', serviceTags('de', 'woodland', 'stripes'),
    { scheme: 'stripes', base: '#4a5141', weather: '#656b58', patches: ['#2b3329', '#625941', '#77705b'], camoScale: 0.42 }),
  preset('service_leo2a6m', 'leo2a4_otco', serviceTags('de', 'woodland', 'stripes'),
    { scheme: 'stripes', base: '#48503f', weather: '#626956', patches: ['#293128', '#605640', '#746d58'], camoScale: 0.4 }),
  preset('service_soviet_ww2', null,
    Object.freeze(['ru', 'woodland', 'organic', 'historical', 'factory']),
    { scheme: 'blotch', base: '#4a5635', weather: '#596343', patches: ['#2e3828', '#6b6044', '#34322a'], camoScale: 0.62 }),
  preset('service_soviet_coldwar', null,
    Object.freeze(['ru', 'woodland', 'organic', 'historical', 'factory']),
    { scheme: 'amoeba', base: '#465238', weather: '#586048', patches: ['#273128', '#71664a', '#343a30'], camoScale: 0.52, patchK: 1.22 }),
  preset('service_t90m', 't90am', serviceTags('ru', 'woodland', 'digital'),
    { scheme: 'digital', base: '#40513a', weather: '#566149', patches: ['#263228', '#6d7154', '#84785a'], camoScale: 0.42, digitalCellK: 1.35 }),
  preset('service_challenger_3', 'challenger3_proto', serviceTags('uk', 'woodland', 'stripes'),
    { scheme: 'stripes', base: '#414c38', weather: '#4a5540', patches: ['#1e201d'], camoScale: 0.48 }),
  preset('service_leclerc_xlr', 'leclerc_sxxi', serviceTags('fr', 'woodland', 'organic'),
    { scheme: 'nato', base: '#3e4d3a', weather: '#48573f', patches: ['#5b4a38', '#1d1f1c'], camoScale: 0.45 }),
  preset('service_type99a', 'ztz99_longwei', serviceTags('cn', 'woodland', 'digital'),
    { scheme: 'digital', base: '#4d573f', weather: '#57614a', patches: ['#6f684c', '#39412f', '#23261e'], camoScale: 0.42 }),
  preset('service_ariete_c1', 'c1_ariete_proto_serie1', serviceTags('it', 'woodland', 'organic'),
    { scheme: 'nato', base: '#4b563b', weather: '#5a6348', patches: ['#252b25', '#69513c'], camoScale: 0.4, patchK: 1.15 }),
  preset('service_type10', 'type10_tk_x', serviceTags('jp', 'woodland', 'stripes'),
    { scheme: 'stripes', base: '#39463a', weather: '#445144', patches: ['#63523c', '#2e392f'], camoScale: 0.5 }),
  preset('service_pl01', 'pl01', serviceTags('pl', 'woodland', 'digital'),
    { scheme: 'digital', base: '#313b38', weather: '#47504a', patches: ['#202725', '#4e5750', '#67685e'], camoScale: 0.36 }),
  preset('service_bmp3_rok', 'bmp3_rok', serviceTags('kr', 'woodland', 'digital'),
    { scheme: 'digital', base: '#465341', weather: '#5e6753', patches: ['#2d352c', '#69604b', '#81765b'], camoScale: 0.5 }),
  preset('service_strv122', 'strv121', serviceTags('se', 'woodland', 'geometric'),
    { scheme: 'splinter', base: '#34493c', weather: '#4b5b4c', patches: ['#202b26', '#5c644c', '#81745a'], camoScale: 0.42 }),
  preset('service_merkava2d', 'merkava2d', serviceTags('il', 'desert', 'organic'),
    { scheme: 'solid', base: '#6f7566', weather: '#7b8172', patches: [], camoScale: 0.46, solidWeatheringIntensity: 0.68 }),
  preset('service_ua_m2a3_bradley', 'ua_m2a3_bradley', serviceTags('ua', 'woodland', 'digital'),
    { scheme: 'digital', base: '#4c5142', weather: '#666956', patches: ['#30352d', '#625b46', '#77705a'], camoScale: 0.5 }),

  preset('sig_tos1a_tagil', 'tos1a_tagil', signatureTags('ru', 'woodland', 'organic'),
    { scheme: 'nato', base: '#596044', weather: '#797b5e', patches: ['#b5aa82', '#30382c'], camoScale: .72, patchK: 1.35 }),
  preset('sig_abramsx', 'abramsx', signatureTags('usa', 'woodland', 'organic'),
    { scheme: 'nato', base: '#373b30', weather: '#4b5144', patches: ['#232720', '#5b4d40'], camoScale: 0.45, patchK: 1.55 }),
  preset('sig_m551_sheridan', 'm551_sheridan', signatureTags('usa', 'woodland', 'organic'),
    { scheme: 'nato', base: '#4a5138', weather: '#62684d', patches: ['#252b20', '#66513a'], camoScale: 0.78 }),
  preset('sig_leo2a4_otco', 'leo2a3', signatureTags('de', 'woodland', 'stripes'),
    { scheme: 'stripes', base: '#4b5140', weather: '#666a57', patches: ['#2d3328', '#665a42', '#77725e'], camoScale: 0.44 }),
  preset('sig_mbt70', 'mbt70', signatureTags('de', 'woodland', 'organic'),
    { scheme: 'fleck', base: '#4b5142', weather: '#5b604f', patches: ['#2c332a', '#6a5640', '#1d211f'], camoScale: 0.42 }),
  // 2026-11-03 (268 r16; the owner: "give the kf51 u a better more pertinent camo"): the livery the KF51-U wore at
  // Eurosatory 2024 (Commons KF-51U_01..13), Rheinmetall's block pattern of square cells: warm light grey with mid-grey
  // fields, lime-green and charcoal blocks, the tones measured off the photographed plates (light 38 %, mid 29 %, lime
  // 19 %, charcoal 12 %). Cells of 2 m / 8 (digitalCellK 10) read as its 0.25-0.75 m blocks, not a fine pixel field.
  preset('sig_kf51b', 'kf51_u', signatureTags('de', 'woodland', 'digital'),
    { scheme: 'digital', base: '#77746d', weather: '#75726b', patches: ['#5b5a55', '#899a40', '#252729'], camoScale: 0.4, digitalCellK: 10 }),
  preset('sig_bmpt_t90', 'bmpt_t90', signatureTags('ru', 'woodland', 'digital'),
    { scheme: 'digital', base: '#414c39', weather: '#565f48', patches: ['#2b3329', '#615a43', '#6f6852'], camoScale: 0.5 }),
  preset('sig_t90', 't90_1992', signatureTags('ru', 'woodland', 'stripes'),
    { scheme: 'stripes', base: '#48563a', weather: '#5b644a', patches: ['#242c25', '#75664a', '#394431'], camoScale: 0.55, patchK: 1.28 }),
  preset('sig_t90sm', 't90sm_2013', signatureTags('ru', 'woodland', 'digital'),
    { scheme: 'digital', base: '#46533b', weather: '#5c654b', patches: ['#252f27', '#75694d', '#8b7d5c'], camoScale: 0.36, digitalCellK: 1.18 }),
  preset('sig_t90ms', 't90ms_2011', signatureTags('ru', 'desert', 'geometric'),
    { scheme: 'desert', base: '#8b805f', weather: '#9b8d69', patches: ['#514b39', '#667054', '#b0a078'], camoScale: 0.46, patchK: 1.18 }),
  // The T-90 personalities deliberately use separate digital field recipes.
  // They must not collapse back into variations of the national green service coat.
  preset('sig_t90a_burlak', 't90a_burlak_proto', signatureTags('ru', 'woodland', 'digital'),
    { scheme: 'digital', base: '#435039', weather: '#5a614a', patches: ['#252d26', '#75654a', '#927f5b'], camoScale: 0.4, digitalCellK: 1.25 }),
  preset('sig_t90m', 't90am', signatureTags('ru', 'woodland', 'digital'),
    { scheme: 'digital', base: '#3f5138', weather: '#5d6549', patches: ['#283529', '#667156', '#86795a'], camoScale: 0.34, digitalCellK: 1.1 }),
  preset('sig_t90m_proryv', 't90m_proryv', signatureTags('ru', 'woodland', 'digital'),
    { scheme: 'digital', base: '#384c35', weather: '#566247', patches: ['#202b24', '#637050', '#786c51'], camoScale: 0.3, digitalCellK: 1 }),
  preset('sig_t90a', 't90a_2004', signatureTags('ru', 'woodland', 'digital'),
    { scheme: 'digital', base: '#43553a', weather: '#5b664b', patches: ['#2c362a', '#6a7053', '#85775a'], camoScale: 0.46, digitalCellK: 1.4 }),
  preset('sig_t90a_vladimir', 't90a_2006', signatureTags('ru', 'woodland', 'digital'),
    { scheme: 'digital', base: '#3d4f36', weather: '#596348', patches: ['#273128', '#616c50', '#776c52'], camoScale: 0.38, digitalCellK: 1.2 }),
  preset('sig_challenger2e', 'challenger2e', signatureTags('uk', 'woodland', 'stripes'),
    { scheme: 'stripes', base: '#4b513d', weather: '#5c6049', patches: ['#22251f', '#615642'], camoScale: 0.48 }),
  preset('sig_challenger_3x', 'challenger3', signatureTags('uk', 'woodland', 'digital'),
    { scheme: 'digital', base: '#384436', weather: '#59624c', patches: ['#171d1a', '#69705a', '#2a322b'], camoScale: 0.4 }),
  preset('sig_ares_apc_x', 'ares_apc', signatureTags('uk', 'woodland', 'organic'),
    { scheme: 'nato', base: '#48523d', weather: '#5b644b', patches: ['#242a23', '#66533d'], camoScale: 0.46, patchK: 1.32 }),
  preset('sig_amx56', 'leclerc_s1', signatureTags('fr', 'woodland', 'organic'),
    { scheme: 'nato', base: '#35483a', weather: '#405544', patches: ['#1e2521', '#5f4b37'], camoScale: 0.45 }),
  preset('sig_leclerc', 'leclerc_s2', signatureTags('fr', 'woodland', 'organic'),
    { scheme: 'nato', base: '#394936', weather: '#4b5940', patches: ['#614d39', '#20231f'], camoScale: 0.38 }),
  preset('sig_amx10p', 'amx10p', signatureTags('fr', 'woodland', 'organic'),
    { scheme: 'nato', base: '#46543b', weather: '#70725a', patches: ['#624d38', '#222822'] }),
  preset('sig_amx10p_25', 'amx10p_25', signatureTags('fr', 'woodland', 'organic'),
    { scheme: 'nato', base: '#46543b', weather: '#70725a', patches: ['#624d38', '#222822'] }),
  preset('sig_dardo', 'dardo', signatureTags('it', 'woodland', 'organic'),
    { scheme: 'nato', base: '#4d5538', weather: '#797762', patches: ['#494235', '#252c26'] }),
  preset('sig_lrmv_lynx', 'lrmv_lynx', signatureTags('it', 'woodland', 'organic'),
    { scheme: 'nato', base: '#515d40', weather: '#636c4e', patches: ['#283029', '#756047'], camoScale: 0.42, patchK: 1.1 }),
  preset('sig_borsuk', 'borsuk', signatureTags('pl', 'woodland', 'organic'),
    { scheme: 'nato', base: '#4b553b', weather: '#797762', patches: ['#494235', '#252c26'] }),
  preset('sig_ariete_c2', 'c2_ariete_proto', signatureTags('it', 'woodland', 'organic'),
    { scheme: 'nato', base: '#424f39', weather: '#546047', patches: ['#222a24', '#66503b'], camoScale: 0.46, patchK: 1.2 }),
  // 267 (owner 2026-11-01: the 10B "need[s] to look a lot more unique"): the upgrade fit's coyote ground with olive and
  // dark brown blotches, for the green Type 10 bands it shared
  preset('sig_type10b', 'type10b', signatureTags('jp', 'woodland', 'stripes'),
    { scheme: 'nato', base: '#8f7f5c', weather: '#9c8b67', patches: ['#5b5b40', '#3f3a2b'], camoScale: 0.5 }),
  // 274: the STC-1 (type90_kyumaru) is retired into the STC-2; its production paint stays wearable, with no source tank
  preset('sig_type90', null, signatureTags('jp', 'woodland', 'stripes'),
    { scheme: 'stripes', base: '#46503d', weather: '#555d49', patches: ['#70563e', '#303a30'], camoScale: 0.48 }),
  preset('sig_type90a', 'type90a', signatureTags('jp', 'woodland', 'stripes'),
    { scheme: 'stripes', base: '#3f4c39', weather: '#5c624d', patches: ['#253127', '#6b5d3c', '#807458'], camoScale: 0.44 }),
  preset('sig_type59', 'type59', signatureTags('cn', 'woodland', 'organic'),
    { scheme: 'nato', base: '#374836', weather: '#49573f', patches: ['#2a3629', '#5c6349', '#6f684e'], camoScale: 0.52 }),
  preset('sig_ztz85_iii', 'ztz85_iii', signatureTags('cn', 'woodland', 'digital'),
    { scheme: 'digital', base: '#35483a', weather: '#4a5947', patches: ['#263229', '#59634c', '#736a4d'], camoScale: 0.5 }),
  preset('sig_type99a', 'ztz99_longwei', signatureTags('cn', 'woodland', 'digital'),
    { scheme: 'digital', base: '#4d573f', weather: '#57614a', patches: ['#6f684c', '#39412f', '#23261e'], camoScale: 0.34, digitalCellK: 1.2 }),
  preset('sig_ztz99a2_prototype', 'ztz99a', signatureTags('cn', 'woodland', 'digital'),
    { scheme: 'digital', base: '#35453a', weather: '#4a5847', patches: ['#222f28', '#59634c', '#73694f'], camoScale: 0.43 }),
  preset('sig_ztz99a2', 'ztz99a2', signatureTags('cn', 'woodland', 'digital'),
    { scheme: 'digital', base: '#36463a', weather: '#4c5a49', patches: ['#232f28', '#5e654d', '#766b52'], camoScale: 0.43 }),
  // release 264: the Longwei family, each in its symbol's colour (azure, white-sand, vermilion earth, black)
  preset('sig_ztz99a2_qinglong', 'ztz99a2_qinglong', signatureTags('cn', 'woodland', 'digital'),
    { scheme: 'digital', base: '#3d4a45', weather: '#4f5c55', patches: ['#26302d', '#5b6a5e', '#7a7558'], camoScale: 0.40 }),
  preset('sig_vt4a1_baihu', 'vt4a1_baihu', signatureTags('cn', 'desert', 'digital'),
    { scheme: 'digital', base: '#8c7f5e', weather: '#a39572', patches: ['#5e5240', '#b8a983', '#6d6a4f'], camoScale: 0.42 }),
  preset('sig_t72b3_zhuque', 't72b3_zhuque', signatureTags('cn', 'woodland', 'digital'),
    { scheme: 'digital', base: '#5b5a3f', weather: '#6c6a4c', patches: ['#7a4f36', '#333a2b', '#8d8360'], camoScale: 0.44 }),
  // (critic round 1: the darker coat lost the side modules' shape)
  preset('sig_t72b3m_xuanwu', 't72b3m_xuanwu', signatureTags('cn', 'woodland', 'digital'),
    { scheme: 'digital', base: '#3a4540', weather: '#4c5850', patches: ['#222a26', '#5a675a', '#6c6650'], camoScale: 0.42 }),
  // Broad olive/sage digital fields with subdued earth and charcoal accents.
  // Six-centimetre cells stay readable on armor without the fine grey speckle.
  preset('sig_type100', 'type100', signatureTags('cn', 'woodland', 'digital'),
    { scheme: 'digital', base: '#526044', weather: '#626d50', patches: ['#737e5b', '#73624a', '#2e3b2f'], camoScale: 0.38, digitalCellK: 2.4 }),
  preset('sig_ztz100_x', 'ztz100', signatureTags('cn', 'woodland', 'digital'),
    { scheme: 'digital', base: '#49593f', weather: '#5c684c', patches: ['#707d58', '#695f48', '#29372d'], camoScale: 0.36, digitalCellK: 2.4 }),
  preset('sig_object695_x', 'object695', signatureTags('ru', 'woodland', 'organic'),
    { scheme: 'nato', base: '#4b593d', weather: '#626c4f', patches: ['#796348', '#242f25'], camoScale: 0.48, patchK: 1.45 }),
  preset('sig_pt91m', 'pt91m', signatureTags('pl', 'woodland', 'stripes'),
    { scheme: 'stripes', base: '#394b3c', weather: '#53604a', patches: ['#202820', '#4a3b30', '#70634a'], camoScale: 0.42 }),
  preset('sig_t72m1_jaguar', 't72m1_jaguar', signatureTags('pl', 'woodland', 'organic'),
    { scheme: 'nato', base: '#46533a', weather: '#60694d', patches: ['#5a4534', '#1c211c'], camoScale: 0.44, patchK: 1.35 }),
  preset('sig_pt91_twardy', 'pt91a_twardy', signatureTags('pl', 'woodland', 'organic'),
    { scheme: 'nato', base: '#4b5a3c', weather: '#66694f', patches: ['#8a7653', '#202420'], camoScale: 0.46 }),
  preset('sig_pl01_105', 'pl01_105', signatureTags('pl', 'woodland', 'digital'),
    { scheme: 'digital', base: '#3b4641', weather: '#525c55', patches: ['#252d2a', '#56615a', '#73746a'], camoScale: 0.3 }),
  preset('sig_bwp1', 'bwp1', signatureTags('pl', 'woodland', 'digital'),
    { scheme: 'digital', base: '#3f4a3e', weather: '#535d4d', patches: ['#28312b', '#5d5948', '#706750'], camoScale: 0.5 }),
  preset('sig_upior', 'upior', signatureTags('pl', 'woodland', 'digital'),
    { scheme: 'digital', base: '#3d4639', weather: '#4b5344', patches: ['#262e26', '#565243', '#6a6252'], camoScale: 0.42 }),
  preset('sig_k2', 'xk2_black_panther', signatureTags('kr', 'woodland', 'organic'),
    { scheme: 'nato', base: '#4c5844', weather: '#56624d', patches: ['#23261f', '#5a4a38'], camoScale: 0.5 }),
  preset('sig_k1a1', 'k1e1', signatureTags('kr', 'woodland', 'organic'),
    { scheme: 'nato', base: '#4a5743', weather: '#545f4c', patches: ['#242720', '#584936'], camoScale: 0.5 }),
  preset('sig_k2b', 'k2b', signatureTags('kr', 'woodland', 'digital'),
    { scheme: 'digital', base: '#313b38', weather: '#47504a', patches: ['#202725', '#4e5750', '#67685e'], camoScale: 0.36 }),
  preset('sig_merkava1b', 'merkava1b', signatureTags('il', 'desert', 'organic'),
    { scheme: 'chip6', base: '#b39c72', weather: '#c1ab80', patches: ['#8a6f4e', '#c7b68c', '#c3c7c6', '#33342f'], camoScale: 0.56 }),
  preset('sig_merkava2b', 'merkava2b', signatureTags('il', 'desert', 'geometric'),
    { scheme: 'desert', base: '#b09466', weather: '#c4ad7d', patches: ['#7a5f43', '#947c52', '#cbb489'], camoScale: 0.52 }),
  preset('sig_merkava3c', 'merkava3c', signatureTags('il', 'desert', 'digital'),
    { scheme: 'digital', base: '#a8905f', weather: '#b59d6d', patches: ['#c6b487', '#7a6041', '#57503f'], camoScale: 0.42, digitalCellK: 1.5 }),
  // Art fixes 230 (2026-10-21; hero-card critic: "a light-blue sawtooth band runs the length of the hull side. It looks
  // like a texture glitch"): the Caunter slate patch #68757d (blue-grey) is the same-luminance Sinai olive-grey #76735f.
  // Same preset, scheme and default selection (R113); camoProductionBaseline.json re-pins its two rows.
  preset('sig_merkava3d', 'merkava3_baz', signatureTags('il', 'desert', 'stripes'),
    { scheme: 'caunter', base: '#b49a7d', weather: '#c2a98a', patches: ['#76735f', '#5c5442'], camoScale: 0.46 }),
  preset('sig_merkava4b', 'merkava4b', signatureTags('il', 'desert', 'geometric'),
    { scheme: 'hexfield', base: '#827f6a', weather: '#918d77', patches: ['#5f6254', '#aaa287'], camoScale: 0.38 }),
  // Stock Israeli liveries; the plain delivery color remains separately selectable.
  preset('sig_merkava2d', 'merkava2d', signatureTags('il', 'desert', 'organic'),
    { scheme: 'desert', base: '#858574', weather: '#aaa48a', patches: ['#5d6557', '#c0b597', '#6d604a'], camoScale: 0.52 }),
  preset('sig_merkava3d_x', 'merkava3d', signatureTags('il', 'desert', 'stripes'),
    { scheme: 'stripes', base: '#898b75', weather: '#a3a58c', patches: ['#555f52', '#b7ad8d'], camoScale: 0.5 }),
  preset('sig_merkava4_x', 'merkava4', signatureTags('il', 'desert', 'digital'),
    { scheme: 'digital', base: '#878a74', weather: '#a0a28b', patches: ['#596354', '#b9b093', '#766d56'], camoScale: 0.43 }),
  preset('sig_merkava4_trophy', 'merkava4_trophy', signatureTags('il', 'desert', 'stripes'),
    { scheme: 'stripes', base: '#7e826e', weather: '#a0a38b', patches: ['#505b4d', '#b4aa8c'], camoScale: 0.48 }),
  preset('sig_merkava4_barak', 'merkava4_barak', signatureTags('il', 'desert', 'digital'),
    { scheme: 'digital', base: '#777f6b', weather: '#929b83', patches: ['#4d5b4e', '#b1ac8f', '#8b8065'], camoScale: 0.4 }),
  preset('sig_namer_ifv', 'namer_ifv', signatureTags('il', 'desert', 'organic'),
    { scheme: 'desert', base: '#858a74', weather: '#a0a48a', patches: ['#586350', '#bcb399', '#74674f'], camoScale: 0.5 }),
  preset('sig_sabra_mk2_x', 'sabra_mk2', signatureTags('il', 'desert', 'stripes'),
    { scheme: 'stripes', base: '#9a947a', weather: '#b0a68b', patches: ['#586456', '#c4b490', '#75644d'], camoScale: 0.46 }),
  // Release 233: the M1A1 marks' and the M60A3's own patterned service paints (RELEASE_233_SIGNATURE_IDS).
  preset('sig_m1a1_abrams_hc', 'm1a1_abrams_hc', signatureTags('usa', 'woodland', 'organic'),
    { scheme: 'nato', base: '#56603a', weather: '#646e47', patches: ['#1b1d16', '#5a432d'], camoScale: 0.62 }),
  preset('sig_m1a1_abrams_fep', 'm1a1_abrams_fep', signatureTags('usa', 'woodland', 'organic'),
    { scheme: 'blotch', base: '#5f6e43', weather: '#6e7c50', patches: ['#6c5537', '#1f2219', '#968b5f'], camoScale: 0.5 }),
  preset('sig_m60a3', 'm60a3', signatureTags('usa', 'woodland', 'organic'),
    { scheme: 'nato', base: '#4f5a35', weather: '#5d6841', patches: ['#6b5a3b', '#a39363', '#1d1f19'], camoScale: 0.72 }),
  preset('sig_t84', 't84', signatureTags('ua', 'woodland', 'organic'),
    { scheme: 'nato', base: '#3a4832', weather: '#44523c', patches: ['#272d22', '#71684a'], camoScale: 0.5 }),
  preset('sig_ua_challenger2', 'ua_challenger2', signatureTags('ua', 'woodland', 'digital'),
    { scheme: 'digital', base: '#4a523d', weather: '#65684d', patches: ['#2e352b', '#77715a', '#91866d'], camoScale: 0.42 }),
  preset('sig_ua_t64bv', 't64bv_donbas', signatureTags('ua', 'woodland', 'digital'),
    { scheme: 'digital', base: '#46503d', weather: '#5a604d', patches: ['#30382f', '#655f49', '#776c52'], camoScale: 0.48 }),
  preset('sig_ua_t80bv', 'ua_t80bv', signatureTags('ua', 'woodland', 'digital'),
    { scheme: 'digital', base: '#38483b', weather: '#4b5848', patches: ['#263329', '#5c5942', '#71644b'], camoScale: 0.56 }),
  preset('sig_ua_t80u_kursk', 't80u_kursk', signatureTags('ua', 'woodland', 'digital'),
    { scheme: 'digital', base: '#4b5039', weather: '#5c5b45', patches: ['#303329', '#6b634a', '#80745a'], camoScale: 0.64 }),
  preset('sig_ua_t84_oplot_m', 't84bm_oplot_m', signatureTags('ua', 'woodland', 'digital'),
    { scheme: 'digital', base: '#42483a', weather: '#56594a', patches: ['#2d3029', '#77705b', '#8a8068'], camoScale: 0.42 }),
  preset('sig_ua_m1a1', 'ua_m1a1', signatureTags('ua', 'woodland', 'digital'),
    { scheme: 'digital', base: '#55594b', weather: '#69695a', patches: ['#393c34', '#77705b', '#82755c'], camoScale: 0.55 }),
  preset('sig_leo2a6_ua', 'leo2a6_ua', signatureTags('ua', 'woodland', 'digital'),
    { scheme: 'digital', base: '#4d5343', weather: '#686858', patches: ['#2d382f', '#6c654d', '#4b5141'], camoScale: 0.46 }),
  // release 275: the Oplot-M and Oplot-T in the Ukrainian Armed Forces' field green under brown and sand, on their 262
  // patterns and scales (paint_bm_oplot_m: MM-14 digital at 0.5, with a near-black; paint_bm_oplot_t: the three-tone at
  // 0.58, whose painter lays patches[0] as the dark bars and patches[1] as the bands: dark brown bars, sand bands)
  preset('sig_bm_oplot_m', 'bm_oplot_m', signatureTags('ua', 'woodland', 'digital'),
    { scheme: 'digital', base: '#56603a', weather: '#67704a', patches: ['#2f3626', '#6b5236', '#9a8c61'], camoScale: 0.5 }),
  preset('sig_bm_oplot_t', 'bm_oplot_t', signatureTags('ua', 'woodland', 'organic'),
    { scheme: 'nato', base: '#4f5b35', weather: '#606b44', patches: ['#3b2e22', '#9e8c5d'], camoScale: 0.58 }),
  // Round 31: the national colour schemes — plain single-colour service coats, one per nation.
  ...NATIONAL_CAMO_PRESETS,
  // Round 31: every distinct authored paint in the fleet, named after its lead vehicle (generated table).
  ...AUTHORED_PAINT_ENTRIES.map((entry) => preset(entry.id, entry.lead,
    Object.freeze(entry.tags.filter(isCamoTagId)), entry.visual as SharedCamoVisual)),
]);

const SHARED_CAMO_PRESET_BY_ID = new Map(
  SHARED_CAMO_PRESETS.map((entry) => [entry.id, entry] as const),
);

export function sharedCamoPreset(patternId: string | null | undefined): SharedCamoPreset | null {
  return SHARED_CAMO_PRESET_BY_ID.get(patternId as CamoPatternId) || null;
}

/** Era-aware service fallback; named stock overrides take precedence. */
export const FACTORY_CAMO_PATTERN_BY_NATION: Readonly<Record<string, CamoPatternId>> = Object.freeze({
  USA: 'service_usa_desert',
  Germany: 'service_leo2a6m',
  Russia: 'service_t90m',
  UK: 'service_challenger_3',
  France: 'service_leclerc_xlr',
  China: 'service_type99a',
  Italy: 'service_ariete_c1',
  Japan: 'service_type10',
  Poland: 'service_pl01',
  'South Korea': 'service_bmp3_rok',
  Sweden: 'service_strv122',
  Israel: 'service_merkava2d',
  Ukraine: 'service_ua_m2a3_bradley',
});

/** Era-aware service fallback. Soviet vehicles retain period-specific field paint. */
export function factoryCamoPatternIdFor(nation: string | undefined, era: string | null | undefined): CamoPatternId | null {
  const nationKey = nation === 'USSR' || nation === 'USSR/Russia'
    ? 'Russia'
    : nation;
  if (nationKey === 'Russia') {
    if (era === 'ww2' || era === 'interwar') return 'service_soviet_ww2';
    if (era === 'cold-war') return 'service_soviet_coldwar';
  }
  return FACTORY_CAMO_PATTERN_BY_NATION[nationKey as string] || null;
}

const CAMO_PATTERN_TAGS: Readonly<Partial<Record<CamoPatternId, readonly CamoTagId[]>>> = Object.freeze({
  auto: ['adaptive'],
  factory: ['factory'],
  summer: ['woodland', 'organic'],
  desert: ['desert', 'organic'],
  winter: ['winter', 'organic'],
  digital: ['woodland', 'digital', 'geometric'],
  merdc: ['usa', 'woodland', 'historical', 'organic'],
  tropic: ['tropical', 'woodland', 'organic'],
  ambushdot: ['de', 'woodland', 'historical', 'organic'],
  splinter: ['de', 'woodland', 'historical', 'geometric'],
  pinkdesert: ['uk', 'desert', 'historical', 'organic'],
  autumn: ['woodland', 'organic'],
  urbanblock: ['urban', 'geometric'],
  washworn: ['winter', 'historical', 'organic'],
  naval: ['maritime', 'geometric'],
  dazzle: ['maritime', 'historical', 'geometric'],
  flecktarn: ['de', 'woodland', 'organic'],
  amoeba: ['ru', 'woodland', 'historical', 'organic'],
  dpm: ['uk', 'woodland', 'historical', 'organic'],
  tigerstripe: ['tropical', 'historical', 'stripes'],
  m90: ['se', 'woodland', 'geometric'],
  chocchip: ['usa', 'desert', 'historical', 'organic'],
  digitaldesert: ['desert', 'digital', 'geometric'],
  merdcwinter: ['usa', 'winter', 'historical', 'organic'],
  winterbands: ['winter', 'stripes'],
  berlin: ['uk', 'urban', 'historical', 'geometric'],
  oakleaf: ['de', 'woodland', 'historical', 'organic'],
  hexfield: ['geometric', 'special'],
  midnight: ['night', 'special'],
  claude: ['geometric', 'special'],
  spark: ['geometric', 'special'],
  mono: ['geometric', 'special'],
  carbon: ['stripes', 'special'],
  prism: ['geometric', 'special'],
  openai: ['geometric', 'special'],
  xai: ['stripes', 'special'],
  gemini: ['geometric', 'special'],
  gt: ['geometric', 'special'],
  ducky: ['organic', 'special'],
  suits: ['geometric', 'special'],
  flames: ['stripes', 'special'],
  leopardprint: ['organic', 'special'],
  bolt: ['geometric', 'special'],
  stars: ['geometric', 'special'],
  daisy: ['organic', 'special'],
  circuit: ['geometric', 'special'],
  racing: ['stripes', 'special'],
  paintball: ['organic', 'special'],
  normandy44: ['usa', 'woodland', 'historical'],
  berlin45: ['ru', 'urban', 'historical'],
  ardennes44: ['usa', 'winter', 'historical'],
  pacific45: ['usa', 'tropical', 'historical'],
  jungleops: ['tropical', 'woodland', 'historical'],
  rasputitsa: ['ru', 'woodland', 'historical'],
  signature: ['signature', 'special'],
});

export function camoNationTag(nation: string | null): CamoTagId | null {
  return CAMO_NATION_TAG[nation as string] || null;
}

/** Tags for one swatch. Factory and Signature inherit the selected tank nation. */
export function camoPatternTags(patternId: string, nation: string | null = null): readonly CamoTagId[] {
  const shared = sharedCamoPreset(patternId);
  if (shared) return shared.tags;
  const base = CAMO_PATTERN_TAGS[patternId as CamoPatternId];
  if (!base) return [];
  const nationTag = camoNationTag(nation);
  if ((patternId === 'factory' || patternId === 'signature') && nationTag) {
    return [nationTag, ...base];
  }
  return base;
}

export function camoMatchesTag(
  patternId: string,
  nation: string | null,
  tagId: CamoTagId,
): boolean {
  return tagId === 'all' || camoPatternTags(patternId, nation).includes(tagId);
}

/**
 * Vehicles whose authored pre-standardization finish is intentional identity,
 * not an accidental substitute for their nation's Factory delivery coat.
 *
 * This registry is explicit by design. A new builder does not silently gain a
 * Signature option merely because its author picked a one-off palette.
 */
export const SIGNATURE_CAMO_TANK_IDS = Object.freeze([
  // United States
  'abramsx', 'm551_sheridan',
  'm1a1_abrams_hc', 'm1a1_abrams_fep', 'm60a3',
  // Germany
  'leo2a3', 'mbt70', 'kf51_u',
  // Russia / USSR
  'tos1a_tagil',
  'bmpt_t90', 't90_1992', 't90sm_2013', 't90ms_2011', 't90a_burlak_proto', 't90am', 't90m_proryv',
  't90a_2004', 't90a_2006',
  // United Kingdom
  'challenger2e', 'challenger3', 'ares_apc',
  // France
  'leclerc_s1', 'leclerc_s2', 'amx10p', 'amx10p_25',
  // Italy
  'c2_ariete_proto', 'dardo', 'lrmv_lynx',
  // Japan
  'type10b', 'type90a',
  // China — the full current lineup has intentionally distinct service paint.
  'type59', 'ztz85_iii', 'ztz99_longwei', 'ztz99a', 'ztz99a2', 'type100', 'ztz100',
  'ztz99a2_qinglong', 'vt4a1_baihu', 't72b3_zhuque', 't72b3m_xuanwu',
  // Russia — the Object 695 owns its own digital service paint.
  'object695',
  // Poland — PL-01 itself owns the national Factory reference.
  'borsuk', 'pt91m', 't72m1_jaguar', 'pt91a_twardy', 'pl01_105', 'bwp1', 'upior',
  // South Korea — BMP-3 ROK itself owns the national Factory reference.
  'xk2_black_panther', 'k1e1', 'k2b',
  // Israel — distinct authored defaults alongside the shared Factory coat.
  'merkava1b', 'merkava2b', 'merkava3c', 'merkava3_baz', 'merkava4b',
  'merkava2d', 'merkava3d', 'merkava4', 'merkava4_trophy', 'merkava4_barak', 'namer_ifv',
  'sabra_mk2',
  // Ukraine — the UA M2A3 Bradley owns the national Factory reference.
  't84', 'ua_challenger2', 't64bv_donbas', 'ua_t80bv', 't80u_kursk',
  't84bm_oplot_m', 'ua_m1a1', 'leo2a6_ua',
  // release 275: the Oplot-M and Oplot-T in Ukrainian colours (their 262 coats stay selectable)
  'bm_oplot_m', 'bm_oplot_t',
] as const);

const SIGNATURE_CAMO_TANK_ID_SET = new Set<string>(SIGNATURE_CAMO_TANK_IDS);
const SIGNATURE_CAMO_PATTERN_BY_TANK_ID = new Map<string, CamoPatternId>();
for (const entry of SHARED_CAMO_PRESETS) {
  if (entry.id.startsWith('sig_') && entry.sourceTankId) {
    SIGNATURE_CAMO_PATTERN_BY_TANK_ID.set(entry.sourceTankId, entry.id);
  }
}

export function hasSignatureCamo(specId: string): boolean {
  return SIGNATURE_CAMO_TANK_ID_SET.has(specId);
}

export function signatureCamoPatternId(specId: string): CamoPatternId | null {
  return SIGNATURE_CAMO_PATTERN_BY_TANK_ID.get(specId) || null;
}

// Vehicle-specific Factory defaults for variants without their own signature.
// The national service coats remain selectable, and explicit player selections
// still take precedence in materials.ts.
const DEFAULT_CAMO_PATTERN_BY_TANK_ID: Readonly<Record<string, CamoPatternId>> = Object.freeze({
  c1_ariete: 'service_ariete_c1',
  c2_ariete: 'sig_ariete_c2',
  // 269: the US M113A3 in the US Army's MERDC four-colour woodland (its CARC three-tone sits a shade from the Leclerc's)
  m113a3: 'merdc',
  m46_patton: 'summer',
  m47_patton: 'summer',
  m48a5_patton: 'summer',
  // release 266: the M48A3 in the A5's US coat; the Magach 3 and the German M48s take their nations' Factory coats
  m48a3_patton: 'summer',
  m2a2_bradley: 'summer',
  m3a2_bradley: 'summer',
  ztz100_prototype: 'sig_ztz100_x',
  // 262: the production ZTZ-20 wears its family's PLA digital woodland
  ztz20: 'sig_ztz100_x',
  ztz20_prototype: 'sig_ztz100_x',
  // 2026-10-21: the dozer Type 10 wears the green digital of the owner's reference, its own catalog paint
  type10_dozer: 'paint_type10_dozer',
  // Release 262 (owner 2026-10-28: the Mk 1 and Mk 2 "NEED TO LOOK A LOT DIFERENT FROM MK 3"): the Mk 3 is the Op Granby
  // fit, and the Granby tanks went in desert sand (the Bovington 64 KG 87). 266 (the owner's pick from the camo sheet,
  // 2026-10-31, "mix of 1980s and stone"): the Mk 3 in the Gulf tanks' plain stone; the Mk 1, Mk 2 and the FV4030/5 and
  // FV4030/6 built on them in the 1980s BAOR green with large black patches (their own authored paints).
  challenger1_mk3: 'paint_challenger1_x',
  challenger1_mk1: 'paint_challenger1_mk1',
  challenger1_mk2: 'paint_challenger1_mk1',
  challenger_x: 'paint_challenger1_mk1',
  challenger_x_sleek: 'paint_challenger1_mk1',
  // release 262: the Christian II wears its own Danish tri-tone, its own catalog paint
  christian2: 'paint_christian2',
  // 262: the T-64BM1M wears its T-64 sibling's Ukrainian digital woodland (the National Guard's machines, in service photos)
  t64bm1m: 'sig_ua_t64bv',
  t64b1v_2022: 'sig_ua_t64bv',
  // (release 262 gave the new Oplots their own stock coats here, paint_bm_oplot_m and paint_bm_oplot_t; release 275 makes
  // their Ukrainian-coloured Signatures the stock, sig_bm_oplot_m and sig_bm_oplot_t, and the 262 coats stay selectable)
  // release 262: the Challenger 3 TD wears the demonstrator's green, black and sand disruptive coat (challengerSpecs.ts)
  challenger3_td: 'paint_challenger3_td',
  challenger3_td_rws: 'paint_challenger3_td_rws',
  // release 262: the Sho't Kal wears the IDF's 1973 Sinai grey as it came (shotKalSpecs.ts)
  shot_kal: 'paint_shot_kal',
  // the Olifant Mk 2 wears the South African Army's sand, green and brown (olifantMk2Specs.ts)
  olifant_mk2: 'paint_olifant_mk2',
  // the Australian Mk 5/1 wears the RAAC's plain olive drab of Vietnam (centurionAusSpecs.ts)
  centurion5_1_aus: 'paint_centurion5_1_aus',
  // 262: the fourth batch's Leopard 2A3 wears the 2A3's stripes signature with the 2A3 OTCO
  leo2a3_b4: 'sig_leo2a4_otco',
  // the PT-84 Orzeł in its own Polish sand three-tone (262 visual bar, round 9: the Zubr family's green woodland shared
  // the Oplot-M's hue), not the PL-01's digital
  pt84_orzel: 'paint_pt84_orzel',
  // the Żbik in the urban block grey (the Sokół keeps Poland's factory coat, the PL-01's digital)
  pt84_zbik: 'urbanblock',
  // release 266: the Danish line in its own coats (the 1A3 DK's olive drab and the 1A5 DK's 1990s three-tone are near a
  // named preset, so they paint their spec's coat as Factory)
  leo1a5dk1: 'paint_leo1a5dk1',
  leo2a5dk: 'paint_leo2a5dk',
  // release 266: the Brazil line in its own coats
  osorio_p2: 'paint_osorio_p2',
  osorio_p1: 'paint_osorio_p1',
  tamoyo1: 'paint_tamoyo1',
  tamoyo3: 'paint_tamoyo3',
  x1a2_carcara: 'paint_x1a2_carcara',
  // the fictional EE-T3 (a NATO-style three-tone) and EE-T4 (a digital woodland)
  ee_t3_osorio: 'paint_ee_t3_osorio',
  ee_t4_osorio: 'paint_ee_t4_osorio',
  // release 266: the Danish M41 DK-1 and CV9035 DK in their own coats (the US M41's plain coat is near a named preset, so
  // it paints its spec's coat as Factory)
  m41dk1: 'paint_m41dk1',
  cv9035dk: 'paint_cv9035dk',
  // the Bundeswehr and JGSDF M41s in their own period coats (265 r2, the blind critics: the national presets read as a
  // modern cool green and the Type 10's two-tone): Gelboliv, and the JGSDF's olive drab of 1961 to the 1980s
  m41_bw: 'paint_m41_bw',
  m41_jgsdf: 'paint_m41_jgsdf',
  // release 267: the Danish Leopard 2A7 DK's olive under its Barracuda cover
  leo2a7dk: 'paint_leo2a7dk',
  // the Centurion Mk 5/2 DK's 1980s three-tone (olive, earth brown, black; the Stevnsfortet photograph)
  centurion5_2dk: 'paint_centurion5_2dk',
  // 267: the Type 90 (B) in the JGSDF two-tone of its own paint; the TK-X in its prototypes' pale trials finish (owner
  // 2026-11-01: the TK-X and the 10B "need to look a lot more unique" than the Type 10 and the Kaitaku)
  type90b: 'paint_type90b',
  type10_tk_x: 'paint_type10',
  // release 267: the original BMPT Terminator in the Engineering Technologies 2012 vehicle's three-tone desert
  bmpt_terminator: 'paint_bmpt_terminator',
  // release 268: the twin-cannon air defence: the PGZ-95 in the PLA green-and-sand organic coat (the Type 59's Signature
  // recipe, the museum vehicle's), the PGZ-09 in the PLA digital woodland (the ZTZ-100's Signature, the ZTZ-20's stock;
  // the 2017 parade photographs). The Gepard 1A2 wears Germany's Factory coat with the Leopard 1A5. Release 270 (owner
  // 2026-11-05: "tunguska and pantsir need camos"): the Russian pair leave the plain service green, each in a coat of its
  // own: the Tunguska-M the 2008 Moscow parade's grey-buff and black bands, the Pantsir-S1 a tri-colour blotch.
  tunguska_m: 'paint_tunguska_m',
  pantsir_s1: 'paint_pantsir_s1',
  pgz95: 'sig_type59',
  pgz09: 'sig_ztz100_x',
  // release 269, the plain-coat pass (owner 2026-11-03): the Magachs off the Merkava 2D's plain service grey, each in a
  // field coat of its own, and the X1 Pioneiro in its banded olive drab (it painted its spec's coat as Factory)
  magach3: 'paint_magach3',
  magach6b: 'paint_magach6b',
  magach7c: 'paint_magach7c',
  x1_pioneiro: 'paint_x1_pioneiro',
  // release 269: the South Africa line: the SADF's nutria brown under field disruption on the 20-pdr and 105 mm Centurions
  // of 1974-85 (the Semel's bands, the Mk 1's bush three-tone, the Mk 1A's dry-season disruptive), the 1990s SANDF
  // three-tone on the TTD; 272: the Mk 1B in the SANDF's 1994 three-colour of the Tempe tank (stone, Buffalo Green and
  // Military Dark Earth), its own paint
  semel: 'paint_semel',
  olifant_mk1: 'paint_olifant_mk1',
  olifant_mk1a: 'paint_olifant_mk1a',
  // release 285: the round cast builds kept, in the coats their marks wore (no new paint; saved catalog indices hold)
  skokiaan: 'paint_olifant_mk1',
  olifant_mk1a_cast: 'paint_olifant_mk1a',
  olifant_mk1b: 'paint_olifant_mk1b_2',
  // release 285: the Mk 1B Optimum in its own blotched three colours
  olifant_mk1b_optimum: 'paint_olifant_mk1b_optimum',
  // south-africa-gt9-285: the Mk 2 GT-9 in its own woodland on stone
  olifant_mk2_gt9: 'paint_olifant_mk2_gt9',
  // (Kevin, 2026-12-15) the Optimum 2 in its own darker blotches
  olifant_optimum_2: 'paint_olifant_optimum_2',
  ttd: 'paint_olifant_mk1b',
  // south-africa-modern-285: the production TTDs each in a paint of their own: the 120 in the SANDF's 1994 three-colour
  // (sand, olive, red-brown in hard-edged patches), the 140 in a dry-season disruptive (straw, dark earth, olive)
  ttd_120: 'paint_ttd_120',
  ttd_140: 'paint_ttd_140',
  // release 270: the second air-defence round in existing coats (no new paint; saved catalog indices hold): both Marksmen
  // in Finland's three-tone's closest coat, the CV90 Mk IV's Swedish splinter woodland (paint_cv90_mkiv: green, black and a
  // grey-green, as the photographs); the K30 Biho in the ROK woodland of the K2 (sig_k2, the photographs' four-colour
  // coat); the PZA Loara in the PT-91 Twardy's Polish green, sand and black (sig_pt91_twardy). The Type 87 wears Japan's
  // Factory coat with the Type 74 and the Type 90 (the JGSDF two-tone), the Lvkv 9040 Sweden's (the M90 splinter) with the
  // CV90.
  marksman_t55: 'paint_cv90_mkiv',
  itpsv_leopard2: 'paint_cv90_mkiv',
  k30_biho: 'sig_k2',
  pza_loara: 'sig_pt91_twardy',
  // release 269: the Australia line: the RAAC's olive drab under field disruption on the M113A1 FSV (bands) and MRV
  // (three-tone), the disruptive three-tone from the Leopard AS1 on
  m113a1_fsv: 'paint_m113a1_fsv',
  m113a1_mrv: 'paint_m113a1_mrv',
  leopard_as1: 'paint_leopard_as1',
  m113as4: 'paint_leopard_as1',
  m1a1_aim_sa_aus: 'paint_leopard_as1',
  m1a2_sepv3_aus: 'paint_leopard_as1',
  redback: 'paint_leopard_as1',
  // the 152 mm line's Soviet prototypes (release 272, owner 2026-11-11: "give the molot and obj 292 actual camos"; they
  // wore the national Russian plain): the Object 292 in the Russian Woodland the T-80U Bars-M family wears (release 275,
  // Kevin 2026-11-22: "russian woodland type camo suits obj 292 much better too"; its 272 paint, the three-tone the
  // surviving tank wore at Kubinka, pale sand under grey-green and near-black bands, stays in the catalog and is its spec's
  // Factory coat); the Molot, whose one photograph shows
  // no scheme, in the Soviet and Russian Army's three-colour deforming coat of its era (late 1980s to the 1990s: green
  // under khaki and black blotches), the Pantsir-S1's paint (no new paint)
  object292: 'paint_ru_t80u_modern',
  object477_molot: 'paint_pantsir_s1',
  // the Leopard 1 DKs' own coats as named paints (release 280, Kevin 2026-12-01: "keep todays camo as a unique camo"):
  // the same recipe as their specs' visuals; a stock paint lays out on its own stream, so the blotches move, the coat not
  leo1a3dk: 'paint_leo1a3dk',
  leo1a5dk: 'paint_leo1a5dk',
});

/** The stock appearance, independent of the player's saved selection. */
export function stockCamoPatternIdFor(specId: string, nation?: string, era?: string | null): CamoPatternId | null {
  return signatureCamoPatternId(specId) || DEFAULT_CAMO_PATTERN_BY_TANK_ID[specId]
    || factoryCamoPatternIdFor(nation, era);
}

/** Factory always restores the vehicle's stock appearance; saved selections still win. */
export function defaultCamoPatternId(_specId: string): CamoPatternId {
  return 'factory';
}

export const CAMO_COUNTRY_TAG_IDS = Object.freeze([
  'usa', 'de', 'ru', 'uk', 'fr', 'cn', 'it', 'jp', 'pl', 'kr', 'se', 'il', 'ua',
] as const);
export type CamoCountryTagId = typeof CAMO_COUNTRY_TAG_IDS[number];
export type CamoCollectionId = 'default' | CamoCountryTagId;

/** Default holds reusable field/design patterns. Flags collect fleet colorways.
 * Service paints appear in both: generic names in Default, source tank names under a flag.
 * IDs stay stable for saves and multiplayer; browsing never rewrites a selection.
 */
export function camoInCollection(patternId: string, collection: CamoCollectionId): boolean {
  if (collection === 'default') return !patternId.startsWith('sig_') && patternId !== 'signature';
  const shared = sharedCamoPreset(patternId);
  return Boolean(shared?.tags.includes(collection));
}

export function camoCollectionFor(patternId: string): CamoCollectionId {
  if (camoInCollection(patternId, 'default')) return 'default';
  return CAMO_COUNTRY_TAG_IDS.find(id => sharedCamoPreset(patternId)?.tags.includes(id)) || 'default';
}

export const CUSTOM_CAMO_ID = 'custom';
// The legacy procedural styles remain readable so existing local saves keep
// working. New authoring uses `drawn`: a compact, normalized vector tile that
// is repeated by the material painter without adding runtime textures.
export const CUSTOM_CAMO_STYLES = Object.freeze([
  'drawn', 'blotch', 'digital', 'stripes', 'splinter',
] as const);
type CustomCamoStyle = typeof CUSTOM_CAMO_STYLES[number];

const DEFAULT_CUSTOM_CAMO = Object.freeze({
  style: 'drawn',
  base: '#46513d',
  colorA: '#252a24',
  colorB: '#73563a',
  repeat: 55,
  repeatX: 3,
  repeatY: 2,
  rotation: 0,
  mirror: true,
} satisfies Omit<CustomCamo, 'strokes'>);

const BUILT_IN = new Set<CamoPatternId>(CAMO_PATTERN_IDS);
const HEX = /^#[0-9a-f]{6}$/i;

export function isBuiltInCamoId<Value>(value: Value): value is Value & CamoPatternId {
  return BUILT_IN.has(value as Value & CamoPatternId);
}

/** Match-safe public camo id. Local custom paint always degrades to Factory. */
export function networkCamoId<Value>(value: Value): CamoPatternId {
  return isBuiltInCamoId(value) ? value : 'factory';
}

function isCustomCamoStyle<Value>(value: Value): value is Value & CustomCamoStyle {
  return (CUSTOM_CAMO_STYLES as readonly string[]).includes(value as Value & string);
}

function isCustomCamoBrush<Value>(value: Value): value is Value & CustomCamoBrush {
  return (CUSTOM_CAMO_BRUSHES as readonly string[]).includes(value as Value & string);
}

function isCustomCamoAsset<Value>(value: Value): value is Value & CustomCamoAsset {
  return (CUSTOM_CAMO_ASSETS as readonly string[]).includes(value as Value & string);
}

export function normalizeCustomCamo<Value = null>(value: Value = null as Value): CustomCamo {
  const source = Object.assign({} as Record<string, ExternalValue>, value);
  const style = isCustomCamoStyle(source.style) ? source.style : DEFAULT_CUSTOM_CAMO.style;
  const color = (candidate: ExternalValue, fallback: string): string => {
    const next = String(candidate).toLowerCase();
    return HEX.test(next) ? next : fallback;
  };
  const repeat = Math.round(Number(source.repeat));
  const clamp = (candidate: ExternalValue, min: number, max: number, fallback: number): number => {
    const number = Math.round(Number(candidate));
    return Number.isFinite(number) ? Math.max(min, Math.min(max, number)) : fallback;
  };
  const strokes: CustomCamoStroke[] = isExternalArray(source.strokes)
    ? source.strokes.slice(0, 96).flatMap((candidate): CustomCamoStroke[] => {
      const stroke = Object.assign({} as Record<string, ExternalValue>, candidate);
      const points: Array<[number, number]> = isExternalArray(stroke.points)
        ? stroke.points.slice(0, 96).flatMap((point): Array<[number, number]> => (
          isExternalArray(point)
            ? [[clamp(point[0], 0, 100, 50), clamp(point[1], 0, 100, 50)]]
            : []
        ))
        : [];
      if (!points.length) return [];
      return [{
        color: stroke.color === 1 ? 1 : 0,
        size: clamp(stroke.size, 1, 40, 8),
        brush: isCustomCamoBrush(stroke.brush) ? stroke.brush : 'round',
        asset: isCustomCamoAsset(stroke.asset) ? stroke.asset : 'star',
        rotation: clamp(stroke.rotation, -180, 180, 0),
        points,
      }];
    })
    : [];
  return {
    style,
    base: color(source.base, DEFAULT_CUSTOM_CAMO.base),
    colorA: color(source.colorA, DEFAULT_CUSTOM_CAMO.colorA),
    colorB: color(source.colorB, DEFAULT_CUSTOM_CAMO.colorB),
    repeat: Number.isFinite(repeat) ? Math.max(20, Math.min(100, repeat)) : DEFAULT_CUSTOM_CAMO.repeat,
    repeatX: clamp(source.repeatX, 1, 8, DEFAULT_CUSTOM_CAMO.repeatX),
    repeatY: clamp(source.repeatY, 1, 8, DEFAULT_CUSTOM_CAMO.repeatY),
    rotation: clamp(source.rotation, -180, 180, DEFAULT_CUSTOM_CAMO.rotation),
    mirror: source.mirror == null ? DEFAULT_CUSTOM_CAMO.mirror : !!source.mirror,
    strokes,
  };
}

/** Encode all painter inputs into the cache key so old bakes stay immutable. */
export function customCamoPatternId(value: ExternalValue): string {
  const c = normalizeCustomCamo(value);
  if (c.style === 'drawn') {
    const strokes = c.strokes.map((stroke) => `${stroke.color},${stroke.size},${stroke.brush},${stroke.asset},${stroke.rotation},` +
      stroke.points.map(([x, y]) => `${x}.${y}`).join('_')).join(';');
    return `custom3~${c.base.slice(1)}~${c.colorA.slice(1)}~${c.colorB.slice(1)}~` +
      `${c.repeatX}~${c.repeatY}~${c.rotation}~${c.mirror ? 1 : 0}~${strokes}`;
  }
  return `custom~${c.style}~${c.base.slice(1)}~${c.colorA.slice(1)}~${c.colorB.slice(1)}~${c.repeat}`;
}

export function parseCustomCamoPatternId(value: string): CustomCamo | null {
  const authored = /^custom3~([0-9a-f]{6})~([0-9a-f]{6})~([0-9a-f]{6})~([1-8])~([1-8])~(-?\d{1,3})~([01])~(.*)/i
    .exec(value);
  if (authored) {
    const strokes = authored[8].split(';').map((encoded) => {
      const [color, size, brush, asset, rotation, points = ''] = encoded.split(',');
      return {
        color: Number(color), size: Number(size), brush, asset, rotation: Number(rotation),
        points: points.split('_').filter(Boolean).map((point) => point.split('.').map(Number)),
      };
    });
    return normalizeCustomCamo({
      base: `#${authored[1]}`,
      colorA: `#${authored[2]}`,
      colorB: `#${authored[3]}`,
      repeatX: Number(authored[4]),
      repeatY: Number(authored[5]),
      rotation: Number(authored[6]),
      mirror: authored[7] === '1',
      strokes,
    });
  }
  const drawn = /^custom2~([0-9a-f]{6})~([0-9a-f]{6})~([0-9a-f]{6})~([1-8])~([1-8])~(-?\d{1,3})~([01])~(.*)/i
    .exec(value);
  if (drawn) {
    const strokes = drawn[8].split(';').map((encoded) => {
      const [color, size, points = ''] = encoded.split(',');
      return {
        color: Number(color),
        size: Number(size),
        points: points.split('_').filter(Boolean).map((point) => point.split('.').map(Number)),
      };
    });
    return normalizeCustomCamo({
      base: `#${drawn[1]}`,
      colorA: `#${drawn[2]}`,
      colorB: `#${drawn[3]}`,
      repeatX: Number(drawn[4]),
      repeatY: Number(drawn[5]),
      rotation: Number(drawn[6]),
      mirror: drawn[7] === '1',
      strokes,
    });
  }
  const match = /^custom~(blotch|digital|stripes|splinter)~([0-9a-f]{6})~([0-9a-f]{6})~([0-9a-f]{6})~(\d{2,3})$/i
    .exec(value);
  if (!match) return null;
  return normalizeCustomCamo({
    style: match[1],
    base: `#${match[2]}`,
    colorA: `#${match[3]}`,
    colorB: `#${match[4]}`,
    repeat: Number(match[5]),
  });
}
