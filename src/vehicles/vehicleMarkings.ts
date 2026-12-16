import { flagIconCode } from '../ui/flagCodes.ts';
import { tankSeedId } from './tankIdAliases.ts';
import { glacisSetsMarking, glacisWidth, traceGlacis } from '../ui/glacisText.ts';
import * as detMath from '../sim/detMath.ts';
export { vehicleMarkingSeats } from './vehicleMarkingSeatRegistry.ts';

export interface VehicleMarkingAnchor {
  readonly schemaVersion: number;
  readonly owner: 'hull' | 'turret';
  readonly side: 'left' | 'right';
  readonly longitudinal: number;
  readonly vertical: number;
  readonly sizeM: number;
  readonly designationDirection: -1 | 1;
}

interface CountryMarking {
  readonly countryLabel: string;
  readonly filterLabel: string;
  readonly insignia: string;
  readonly designation: string;
}

interface VehicleMarkingSpec {
  readonly id?: string;
  readonly nation?: string;
  readonly visual?: { readonly number?: string; readonly insignia?: string };
}

export interface VehicleMarkingRecord {
  readonly schemaVersion: number;
  readonly countryCode: string;
  readonly countryLabel: string;
  readonly filterLabel: string;
  readonly insignia: string;
  readonly tacticalNumber: string;
  readonly designation: string;
  readonly markingCode: string;
}

interface CanvasBounds {
  readonly x?: number;
  readonly y?: number;
  readonly width?: number;
  readonly height?: number;
}

const VEHICLE_MARKING_SCHEMA_VERSION = 1;

const VEHICLE_MARKING_ANCHOR_SCHEMA_VERSION = 1;

export const SURFACE_MARKING_STYLE = Object.freeze({
  surfaceLiftM: 0.006,
  minimumReadableSizeM: 0.20,
  visibilitySampleCount: 9,
  minimumClearSamples: 6,
  visibilityRayLengthM: 8.0,
  visibilityOcclusionToleranceM: 0.002,
  visibilityToleranceM: 0.018,
  minimumSeparationM: 0.05,
  markingPigment: '#d8d5c9',
  markingOutline: '#171815',
  bareMetal: '#d6dce4',
  impactHole: '#030202',
  impactHeat: '#fa923e',
  wearSeedSalt: 0x4d41524b,
});

const COUNTRY_MARKINGS: Readonly<Record<string, CountryMarking>> = Object.freeze({
  us: Object.freeze({ countryLabel: 'United States', filterLabel: 'US', insignia: 'us-star', designation: 'US' }),
  de: Object.freeze({ countryLabel: 'Germany', filterLabel: 'DE', insignia: 'de-cross', designation: 'BW' }),
  ru: Object.freeze({ countryLabel: 'Russia', filterLabel: 'RU', insignia: 'ru-star', designation: 'RU' }),
  gb: Object.freeze({ countryLabel: 'United Kingdom', filterLabel: 'UK', insignia: 'gb-roundel', designation: 'UK' }),
  fr: Object.freeze({ countryLabel: 'France', filterLabel: 'FR', insignia: 'fr-roundel', designation: 'FR' }),
  cn: Object.freeze({ countryLabel: 'China', filterLabel: 'CN', insignia: 'cn-star', designation: 'CN' }),
  il: Object.freeze({ countryLabel: 'Israel', filterLabel: 'IL', insignia: 'il-star', designation: 'IDF' }),
  it: Object.freeze({ countryLabel: 'Italy', filterLabel: 'IT', insignia: 'it-shield', designation: 'EI' }),
  jp: Object.freeze({ countryLabel: 'Japan', filterLabel: 'JP', insignia: 'jp-roundel', designation: 'JGSDF' }),
  pl: Object.freeze({ countryLabel: 'Poland', filterLabel: 'PL', insignia: 'pl-checker', designation: 'PL' }),
  kr: Object.freeze({ countryLabel: 'South Korea', filterLabel: 'KR', insignia: 'kr-taeguk', designation: 'ROK' }),
  se: Object.freeze({ countryLabel: 'Sweden', filterLabel: 'SE', insignia: 'se-crowns', designation: 'SE' }),
  dk: Object.freeze({ countryLabel: 'Denmark', filterLabel: 'DK', insignia: 'dk-dannebrog', designation: 'DK' }),
  ua: Object.freeze({ countryLabel: 'Ukraine', filterLabel: 'UA', insignia: 'ua-trident', designation: 'UA' }),
  za: Object.freeze({ countryLabel: 'South Africa', filterLabel: 'ZA', insignia: 'za-castle', designation: 'SA' }),
  au: Object.freeze({ countryLabel: 'Australia', filterLabel: 'AU', insignia: 'au-kangaroo', designation: 'AUS' }),
  // release 266: the Brazilian Army (Exército Brasileiro) line
  br: Object.freeze({ countryLabel: 'Brazil', filterLabel: 'BR', insignia: 'br-eb-arms', designation: 'EB' }),
  xx: Object.freeze({ countryLabel: 'Workshop', filterLabel: 'XX', insignia: 'workshop-shield', designation: 'COT' }),
});

// Canonical marking seats are deliberately keyed per playable vehicle.  The
// values are surface-search hints, not final XYZ coordinates: tankFactory
// ray-seats each hint against that vehicle's authored armor after the builder
// has finished.  This keeps an insignia physically on a real plate while
// still allowing related family members to choose different turret/hull
// stations.  `longitudinal` runs rear (0) -> bow (1); `vertical` runs bottom
// (0) -> roof (1) inside the selected articulation owner.
const anchor = (
  owner: VehicleMarkingAnchor['owner'],
  side: VehicleMarkingAnchor['side'],
  longitudinal: number,
  vertical: number,
  sizeM: number,
  designationDirection: VehicleMarkingAnchor['designationDirection'] = -1,
): VehicleMarkingAnchor => Object.freeze({
  schemaVersion: VEHICLE_MARKING_ANCHOR_SCHEMA_VERSION,
  owner,
  side,
  longitudinal,
  vertical,
  sizeM,
  designationDirection,
});

export const VEHICLE_MARKING_ANCHORS: Readonly<Record<string, VehicleMarkingAnchor>> = Object.freeze({
  griffin_viper: anchor('hull', 'left', .52, .58, .20, 1),
  tos1a_tagil: anchor('hull', 'left', .52, .58, .20, 1),
  // Independent second-wave bodies: these are per-ID surface-search hints,
  // not borrowed donor coordinates or permission to paint removable ERA.
  // The focused high/low audit checks the actual complete paint footprints
  // against permanent armor before damage, after depletion and after reset.
  leo2a6: anchor('hull', 'left', .22, .80, .24, 1),
  k1a1: anchor('turret', 'left', .35, .45, .24, 1),
  amx30b: anchor('turret', 'left', .40, .36, .24, 1),
  t62mv1: anchor('turret', 'left', .45, .25, .24, -1),
  t72b_1987: anchor('turret', 'right', .34, .34, .24, -1),
  t80u: anchor('turret', 'left', .33, .32, .24, -1),
  leclerc_xlr: anchor('turret', 'right', .26, .44, .24, 1),
  amx56: anchor('turret', 'left', .30, .44, .24, 1),
  // (main-reds-259: from .30/.39; there the re-solved insignia's film covered 71-74 % of its footprint, cut by the bustle's
  // plate edges; at .40/.40 it stands whole on the flank, 100 %, its nine sightlines clear)
  chieftain_mk10: anchor('turret', 'right', .40, .40, .24, 1),
  t72b3: anchor('turret', 'left', .31, .33, .24, -1),
  jpz_e100: anchor('hull', 'right', .38, .69, .28, 1),
  t95: anchor('hull', 'right', 0.62, 0.42, 0.26, 1),
  type10: anchor('turret', 'right', .30, .44, .24, 1),
  type90: anchor('hull', 'left', .24, .82, .24, 1),
  type90b: anchor('hull', 'left', .24, .82, .24, 1), // the Type 90's hull seat (type90)
  // release 262: the Christian II's Dannebrog and number on its middle side module, painted on the drape over it
  christian2: anchor('turret', 'left', .42, .50, .24, 1),
  amx40: anchor('turret', 'right', .34, .40, .24, -1),
  // 266: the Army plaque on the Vickers turret's flank. glacis-269 (Main, 2026-11-04): forward of the slat cage, which
  // stood over the plaque and the number at .22 (the "01" read "U1" from eye height; the nine-ray receipt passed between
  // the slats), both clear from eye height here
  osorio_p1: anchor('turret', 'left', .68, .45, .30, 1),
  // (low on the wall aft of the basket, its number further aft: the dischargers and the basket's rail covered them in the
  // rear three-quarter view; blind critics, rounds 9 and 10)
  osorio_p2: anchor('turret', 'left', .17, .30, .22, -1),
  ee_t3_osorio: anchor('turret', 'left', .17, .30, .22, -1),
  ee_t4_osorio: anchor('turret', 'left', .10, .30, .22, 1), // (the pair between the rear radar and the basket, the number ahead)
  // 266: the Army plaque on the Tamoyos' turret flanks (Vesp's profiles: amidships, behind the cheek)
  tamoyo1: anchor('turret', 'right', .50, .40, .22, 1), // the tank's left (+x), as Vesp's profiles
  tamoyo3: anchor('turret', 'right', .50, .45, .22, 1),
  // 266: the plaque on the BT-90's flank ahead of the bustle
  x1_pioneiro: anchor('turret', 'right', .66, .45, .32, 1), // 'right' seats on +x, the tank's left (Gaydos' profiles)
  x1a2_carcara: anchor('turret', 'right', .58, .45, .32, 1),
  c1_ariete: anchor('turret', 'left', .31, .43, .24, 1),
  c2_ariete: anchor('turret', 'left', .31, .43, .24, 1),
  strv122: anchor('hull', 'right', .26, .82, .24, 1),
  // The genuine middle missing-skirt interval exposes the fixed tub above
  // the road wheels. Its right-insignia / left-designation pair is deliberate
  // and sourceXSecondWaveMarkings pins both centers; two same-side full-size
  // quads do not fit. The wraparound turret cases are not paintable armor.
  // 2026-09-14: the fender-to-skirt gap that exposed the hull tub is closed (owner ruling), so the
  // markings move to the turret cheek like the T-72B 1987 X; the right cheek is the clear one (the
  // left carries the smoke launchers).
  t72b3m_2016: anchor('turret', 'right', .34, .34, .24, 1),
  challenger1_mk3: anchor('turret', 'left', .60, .40, .24, 1),
  t72bu: anchor('turret', 'right', .31, .32, .24, -1),
  chieftain5: anchor('turret', 'left', .33, .40, .24, -1),
  t90: anchor('turret', 'right', .40, .26, .24, 1),
  t90a_burlak: anchor('turret', 'left', .19, .56, .24, 1),
  t90ms_tagil: anchor('turret', 'right', .23, .47, .24, 1),
  // X rebuilds choose their own actual skirt stations; these normalized
  // hints are ray-seated on the new geometry, never inherited turret decals.
  m1a2_abrams: anchor('turret', 'left', .25, .70, .24, 1),
  m1a2_abrams_tusk: anchor('turret', 'right', .32, .81, .24, 1),
  m1a2_abrams_sepv2: anchor('turret', 'right', .32, .81, .24, 1),
  m1a2_abrams_sepv3: anchor('turret', 'left', .25, .70, .24, 1),
  ua_m1a2_abrams: anchor('turret', 'left', .25, .70, .24, 1),
  t90a: anchor('hull', 'right', .3985, .5722, .24, -1),
  t90a_vladimir: anchor('hull', 'left', .3918, .5509, .24, 1),
  t90m: anchor('turret', 'left', .1509, .5880, .24, 1),
  t90sm: anchor('turret', 'left', .14, .65, .24, 1),
  t14_armata: anchor('turret', 'left', .22, .60, .24, 1),
  // release 269: the 152 mm line (the 292 on its welded box's flank, the Molot and the 195 on their skirts, the T-14 152
  // where the T-14 carries it)
  object292: anchor('turret', 'left', .62, .50, .24, 1),
  object477_molot: anchor('hull', 'left', .42, .55, .24, 1),
  object195: anchor('hull', 'left', .45, .55, .26, 1),
  t14_152: anchor('turret', 'left', .22, .60, .24, 1),
  leo2a7v: anchor('hull', 'left', .192, .493, .24, 1),
  leo2a6m: anchor('hull', 'left', .192, .493, .22, 1),
  leo2a5m: anchor('hull', 'right', .655, .54, .22, -1),
  leo2a5: anchor('hull', 'left', .758, .484, .22, -1),
  // 265: the Danish flag on the hull side ahead of the bar-armour cages / under the Barracuda drapes' cut
  leo2a5dk: anchor('hull', 'left', .62, .484, .20, -1),
  leo2a7dk: anchor('hull', 'left', .192, .493, .22, 1),
  merkava4: anchor('hull', 'left', .55132, .48234, .24, 1),
  // Source-built variants use exposed permanent armor: Trophy’s turret cheek
  // clears its outer skirts; Barak and Namer retain clear hull-side fields.
  merkava4_trophy: anchor('turret', 'left', .55, .48, .24, 1),
  merkava4_barak: anchor('hull', 'left', .55, .48, .24, 1),
  namer_ifv: anchor('hull', 'left', .52, .60, .24, 1),
  merkava3d: anchor('hull', 'left', .56041, .49104, .24, 1),
  k2_black_panther: anchor('hull', 'left', .67977, .51807, .24, 1),
  warrior_tes_h: anchor('hull', 'left', .52, .58, .20, 1),
  griffin50mm: anchor('hull', 'left', .52, .58, .20, 1),
  ajax: anchor('hull', 'left', .52, .58, .20, 1),
  aft10: anchor('hull', 'left', .52, .58, .20, 1),
  bmp3m_dragun125: anchor('hull', 'left', .52, .58, .20, 1),
  k21: anchor('hull', 'left', .52, .58, .20, 1),
  type96b: anchor('hull', 'left', .52, .58, .20, 1),
  kf41_lynx: anchor('hull', 'left', .52, .58, .20, 1),
  puma_s1: anchor('hull', 'left', .38, .60, .24, 1),
  amx10p: anchor('hull', 'left', .42, .64, .17, 1),
  // Visible outer face of the permanent standoff skirt, below its cargo.
  amx10p_25: anchor('hull', 'left', .52, .84, .12, 1),
  dardo: anchor('hull', 'left', .42, .58, .20, 1),
  lrmv_lynx: anchor('hull', 'left', .42, .64, .22, 1),
  borsuk: anchor('hull', 'left', .45, .60, .22, 1),
  cv9040c: anchor('hull', 'left', .52, .58, .20, 1),
  ua_cv9040c: anchor('hull', 'left', .52, .58, .20, 1),
  type89: anchor('hull', 'left', .45, .38, .20, 1),
  type96_72_long: anchor('turret','left',.33,.42,.23,1),
  type96_80_feng: anchor('turret','left',.36,.42,.23,1),
  type96_72m_lei: anchor('turret','left',.40,.42,.23,1),
  t72_rys: anchor('turret','left',.35,.35,.24,-1),
  cv90_mk4: anchor('hull', 'left', .52, .58, .20, 1),
  cv90105_tml: anchor('hull', 'left', .52, .58, .20, 1),
  sabra_mk2: anchor('hull', 'left', .52, .58, .20, 1),
  kurganets25: anchor('hull', 'left', .58, .57, .22, 1),
  t15_armata: anchor('hull', 'left', .62, .57, .22, 1),
  kf51_panther: anchor('turret', 'left', .30, .50, .24, 1),
  m1a1_abrams_hc: anchor('turret', 'left', 0.43, 0.43, 0.27, 1),
  mbt70: anchor('turret', 'right', 0.24, 0.43, 0.26, -1),
  // Sheridan's skirt ERA occupies nearly the full hull flank, so its unit
  // star uses the forward turret casting while the authored 551 numerals
  // remain on their mirrored aft-cheek stations.
  m551_sheridan: anchor('turret', 'right', 0.62, 0.46, 0.24, 1),
  m551a1_tts: anchor('turret', 'right', 0.28, 0.44, 0.22, 1),
  // T-62 keeps its own left-rear casting seat; the adjacent T-64 uses the
  // opposite cheek so the Soviet family does not repeat one decal template.
  t62_1975: anchor('turret', 'left', 0.48, 0.46, 0.23, 1),
  t55a: anchor('turret', 'left', 0.45, 0.48, 0.23, 1),
  t64bv1: anchor('turret', 'right', 0.46, 0.48, 0.24, -1),
  t72b3m_2022: anchor('turret', 'left', 0.40, 0.50, 0.23, 1),
  t72bu_1989: anchor('turret', 'right', 0.43, 0.47, 0.24, -1),
  pt91m: anchor('turret', 'left', 0.38, 0.47, 0.22, 1),
  t80: anchor('turret', 'right', 0.46, 0.45, 0.23, -1),
  t80b: anchor('turret', 'left', 0.44, 0.46, 0.23, 1),
  t80bv: anchor('turret', 'right', 0.41, 0.49, 0.23, -1),
  t80uk: anchor('turret', 'left', 0.39, 0.48, 0.24, 1),
  t84: anchor('turret', 'right', 0.36, 0.49, 0.24, -1),
  t90_1992: anchor('turret', 'left', 0.43, 0.46, 0.23, 1),
  t90a_2004: anchor('turret', 'right', 0.45, 0.45, 0.23, -1),
  t90a_2006: anchor('turret', 'left', 0.40, 0.48, 0.23, 1),
  t90a_burlak_proto: anchor('turret', 'right', 0.35, 0.47, 0.23, -1),
  t90sm_2013: anchor('turret', 'left', 0.37, 0.48, 0.24, 1),
  t90ms_2011: anchor('turret', 'right', 0.34, 0.49, 0.24, -1),
  t90am: anchor('turret', 'left', 0.36, 0.46, 0.24, 1),
  t90m_proryv: anchor('turret', 'left', 0.36, 0.46, 0.24, 1),
  udes03: anchor('hull', 'right', 0.45, 0.84, 0.22, -1),
  strv103b: anchor('hull', 'right', 0.46, 0.66, 0.27, -1),
  strv103a: anchor('hull', 'left', 0.44, 0.64, 0.27, 1),
  strv103e: anchor('hull', 'right', 0.46, 0.66, 0.27, -1),
  strv103b_net: anchor('hull', 'right', 0.46, 0.66, 0.27, -1),
  strv152: anchor('hull', 'right', 0.46, 0.66, 0.27, -1),
  strv81: anchor('turret', 'left', 0.42, 0.48, 0.25, 1),
  strv121: anchor('turret', 'right', 0.34, 0.44, 0.25, -1),
  cv90: anchor('hull', 'left', 0.39, 0.60, 0.24, 1),
  cv9035dk: anchor('hull', 'left', .52, .58, .20, 1),
  cv90_mk4_concept: anchor('hull', 'left', 0.36, 0.59, 0.23, 1),
  // Polish family deliberately uses three different, source-appropriate
  // seats: Jaguar on the cast turret flank, Twardy on the opposite ERAWA
  // cheek, and PL-01 on its broad faceted hull-side armor.
  t72m1_jaguar: anchor('turret', 'left', 0.39, 0.46, 0.23, 1),
  pt91a_twardy: anchor('turret', 'right', 0.36, 0.45, 0.23, -1),
  pl01: anchor('hull', 'left', 0.44, 0.61, 0.26, 1),
  pl01_105: anchor('hull', 'left', 0.44, 0.61, 0.26, 1),
  kv2: anchor('turret', 'left', 0.43, 0.48, 0.32, 1),
  chieftain3: anchor('turret', 'left', 0.43, 0.48, 0.25, 1),
  chieftain_mk9: anchor('turret', 'right', 0.39, 0.49, 0.25, -1),
  // The Mk 1's low turret has little clear flank around the mantlet and
  // bustle, so seat its roundel on the broad right sponson ahead of the
  // builder-authored V1 designation.
  vickers_mk1: anchor('hull', 'right', 0.58, 0.58, 0.23, -1),
  // release 262: the Mk 1 and Mk 2 on the Mk 3's supplied-file build take its anchor; the fictional X tanks keep the
  // rebuilt turret's
  challenger1_mk1: anchor('turret', 'left', .60, .40, .24, 1),
  challenger1_mk2: anchor('turret', 'left', .60, .40, .24, 1),
  challenger_x: anchor('turret', 'left', 0.39, 0.45, 0.26, 1),
  challenger_x_sleek: anchor('turret', 'left', 0.39, 0.45, 0.26, 1),
  fv4034: anchor('turret', 'left', 0.39, 0.45, 0.25, 1),
  challenger2: anchor('turret', 'right', 0.37, 0.44, 0.26, -1),
  challenger2e: anchor('turret', 'right', 0.35, 0.44, 0.24, -1),
  ua_challenger2: anchor('hull', 'left', 0.40, 0.60, 0.24, 1),
  challenger3_proto: anchor('turret', 'left', 0.35, 0.46, 0.26, 1),
  challenger3: anchor('turret', 'left', 0.32, 0.46, 0.24, 1),
  challenger3_td: anchor('turret', 'left', 0.34, 0.47, 0.25, 1),
  challenger3_td_rws: anchor('turret', 'left', 0.34, 0.47, 0.25, 1),
  xk2_black_panther: anchor('turret', 'left', .35, .45, .24, 1),
  k1e1: anchor('turret', 'left', 0.42, 0.46, 0.24, 1),
  // K2B (§5.299): the resurrected pre-§5.248 pl01 geometry — reuse that
  // build's proven seat on its broad faceted hull-side armor.
  k2b: anchor('hull', 'left', 0.44, 0.61, 0.26, 1),
  type74: anchor('turret', 'right', 0.45, 0.47, 0.23, -1),
  type10_tk_x: anchor('turret', 'right', 0.37, 0.44, 0.23, -1),
  // Japanese prototype and upgrade marks use different, physically seated
  // armor faces: STB-1 on its cast left flank, Type 90A on the right NERA
  // cheek, and Type 10B on the high left modular skirt course.
  stb1: anchor('turret', 'left', 0.41, 0.47, 0.22, 1),
  type90a: anchor('turret', 'right', 0.35, 0.44, 0.24, -1),
  type10b: anchor('hull', 'left', 0.39, 0.61, 0.23, 1),
  type10_dozer: anchor('turret', 'right', .30, .44, .24, 1), // the modern Type 10's turret seat (type10)
  m2a2_bradley: anchor('hull', 'left', 0.43, 0.64, 0.25, 1),
  m3a2_bradley: anchor('hull', 'left', 0.43, 0.64, 0.25, 1), // the M2A2's hull seat (268: the shared hull)
  bmp2: anchor('hull', 'right', 0.45, 0.65, 0.23, -1),
  spz_puma: anchor('hull', 'left', 0.40, 0.62, 0.25, 1),
  marder2: anchor('hull', 'left', .38, .60, .24, 1),
  spz_wotan: anchor('hull', 'left', 0.38, 0.60, 0.24, 1),
  hayate_ifv: anchor('hull', 'right', 0.42, 0.64, 0.23, -1),
  raiju_ifv: anchor('hull', 'left', 0.38, 0.60, 0.24, 1),
  carro45t: anchor('turret', 'right', 0.46, 0.47, 0.24, -1),
  c1_ariete_preserie: anchor('turret', 'left', 0.41, 0.45, 0.25, 1),
  c1_ariete_proto_serie1: anchor('turret', 'right', 0.43, 0.41, 0.23, -1),
  // 269 (the C2 prototype's new turret, profiles/arieteProtoTurret.ts): its walls carry the add-on boxes and the smoke
  // rows; the insignia seats on the bare wall over the row, the designation aft of it on the wall plate behind the row
  // (round 2, blind A/B arieter269t: the designation had found the roof's eave ahead, "a plate on the roof"; the deeper
  // boxes then drew the insignia onto the roof's slope, so the anchor stands on the wall over the row)
  c2_ariete_proto: anchor('turret', 'right', 0.28, 0.53, 0.23, -1),
  amx40_proto: anchor('turret', 'right', 0.39, 0.47, 0.24, -1),
  leo1a5: anchor('turret', 'left', 0.43, 0.47, 0.24, 1),
  leo1a2a1: anchor('turret', 'left', 0.43, 0.47, 0.24, 1),
  // 265: the Danish flag on the welded turret's flank, ahead of the tactical number
  leo1a3dk: anchor('turret', 'left', 0.50, 0.40, 0.20, 1),
  // release 269: the AS1's kangaroo on the right (its left cheek carries the SABCA laser's drum)
  leopard_as1: anchor('turret', 'right', 0.50, 0.40, 0.20, -1),
  redback: anchor('hull', 'right', 0.62, 0.55, 0.30, -1),
  // 285: the UK offer's CT40 Redback on the same hull, the same field on its right side
  redback_uk_40: anchor('hull', 'right', 0.62, 0.55, 0.30, -1),
  // the M113s (2026-11-03: the release check found no seat on their small turrets): the FSV's on the bare left hull side
  // above the track; the MRV's buoyancy pods and the AS4's appliqué hold their hull sides, so theirs go on the turret's
  // left flank (the TOW launcher is on the right)
  m113a1_fsv: anchor('hull', 'left', 0.40, 0.70, 0.30, 1),
  // (269: the US M113A3's star and number on its bare left hull side, as the FSV's)
  m113a3: anchor('hull', 'left', 0.40, 0.70, 0.30, 1),
  // (269: the M163 VADS's on the same bare left hull side of the M741; photo 03 carries the division's patch there)
  m163_vads: anchor('hull', 'left', 0.40, 0.70, 0.30, 1),
  m113a1_mrv: anchor('turret', 'left', 0.35, 0.45, 0.22, 1),
  m113as4: anchor('turret', 'left', 0.30, 0.50, 0.20, 1),
  // the kangaroo on the turret's forward flank, as on the 2024-26 photographs
  m1a1_aim_sa_aus: anchor('turret', 'right', 0.40, 0.44, 0.27, -1),
  m1a2_sepv3_aus: anchor('turret', 'right', .25, .70, .24, -1),
  m41dk1: anchor('turret', 'left', 0.62, 0.40, 0.18, 1),
  t49: anchor('turret', 'right', 0.62, 0.46, 0.24, 1),
  m41a3: anchor('turret', 'left', 0.62, 0.40, 0.24, 1),
  m41_bw: anchor('turret', 'left', 0.62, 0.40, 0.22, 1),
  m41_jgsdf: anchor('turret', 'left', 0.62, 0.40, 0.20, 1),
  leo1a5dk: anchor('turret', 'left', 0.50, 0.40, 0.20, 1),
  leo1a5dk1: anchor('turret', 'left', 0.50, 0.40, 0.20, 1),
  leopard2_proto: anchor('turret', 'right', 0.42, 0.43, 0.25, -1),
  leo2a2: anchor('turret', 'left', 0.40, 0.44, 0.25, 1),
  leo2a4_v: anchor('turret', 'right', 0.38, 0.43, 0.25, -1),
  leo2a4m: anchor('turret', 'right', 0.34, 0.42, 0.24, -1),
  leo2a4: anchor('turret', 'left', 0.37, 0.45, 0.25, 1),
  // German derivatives use separate, surface-seated stations so their
  // markings remain readable around each distinct applique/slat package.
  // glacis-269 (Main, 2026-11-04): the 2A3's turret flanks are its stowage boxes (turretEquipment, not armour), so the
  // turret seats sat on the strip of armour under them, their tops cut by the boxes' lower edge from eye height; the
  // hull side under the turret reads clear (as the 2A4M CAN's)
  leo2a3: anchor('hull', 'left', 0.45, 0.62, 0.24, -1),
  leo2a3_b4: anchor('turret', 'right', 0.40, 0.42, 0.24, -1),
  leo2a4m_can: anchor('hull', 'left', 0.40, 0.62, 0.24, 1),
  leo2a4_otco: anchor('turret', 'left', 0.32, 0.43, 0.24, 1),
  // 2026-10-05: on the turret, where the surface search always landed. The ghillie side drape hides both hull sides,
  // so a hull anchor sent every receipt build through 724 occluded candidates first (167-325 s).
  // 264: the rebuilt UA keeps its 2A6's seat on the rear hull wall, above the skirt cassettes; its turret is screened
  leo2a6_ua: anchor('hull', 'left', .22, .80, .24, 1),
  leo2_revolution_proto: anchor('turret', 'right', 0.34, 0.43, 0.25, -1),
  leo2_revolution: anchor('turret', 'right', 0.34, 0.43, 0.25, -1),
  leo2_improved: anchor('turret', 'left', 0.35, 0.44, 0.25, 1),
  leclerc_s2: anchor('turret', 'right', 0.38, 0.44, 0.24, -1),
  leclerc_sxxi: anchor('turret', 'left', 0.34, 0.43, 0.24, 1),
  leclerc_s1: anchor('turret', 'right', 0.31, 0.45, 0.24, -1),
  ztz99_longwei: anchor('turret', 'left', 0.39, 0.45, 0.24, 1),
  // release 264: the Longwei family carries the Longwei turret's anchor
  ztz99a2_qinglong: anchor('turret', 'left', 0.39, 0.45, 0.24, 1),
  vt4a1_baihu: anchor('turret', 'left', 0.39, 0.45, 0.24, 1),
  t72b3_zhuque: anchor('turret', 'left', 0.39, 0.45, 0.24, 1),
  t72b3m_xuanwu: anchor('turret', 'left', 0.39, 0.45, 0.24, 1),
  vt4a1: anchor('turret', 'left', 0.39, 0.45, 0.24, 1),
  type100: anchor('hull', 'left', 0.33, 0.77, 0.26, 1),
  // The missile banks leave the aft spine visible; the former mid-turret
  // number was hidden below their sides in ordinary quarter views.
  ztz100_prototype: anchor('turret', 'left', 0.18, 0.32, 0.24, 1),
  ztz100: anchor('hull', 'left', 0.30, 0.52, 0.26, 1),
  ztz20: anchor('hull', 'left', 0.30, 0.52, 0.26, 1),
  ztz20_prototype: anchor('hull', 'left', 0.30, 0.52, 0.26, 1),
  // The shallow rotating base cannot carry a flush readable emblem. Use
  // the permanent forward hull modules, clear of their seams and fittings.
  object695: anchor('hull', 'left', 0.60, 0.52, 0.26, 1),
  ztz85_iii: anchor('turret', 'right', 0.44, 0.47, 0.23, -1),
  ztz99a2: anchor('turret', 'left', 0.34, 0.45, 0.25, 1),
  ztz99a: anchor('turret', 'left', 0.34, 0.45, 0.25, 1),
  object148_proto: anchor('turret', 'right', 0.36, 0.45, 0.24, -1),
  m1a1: anchor('turret', 'left', 0.45, 0.44, 0.27, 1),
  m1a1_abrams_sa: anchor('turret', 'right', 0.42, 0.43, 0.27, -1),
  kf51_evo: anchor('turret', 'left', 0.36, 0.43, 0.25, 1),
  kf51_u: anchor('turret', 'left', 0.34, 0.42, 0.24, 1),
  abramsx: anchor('turret', 'left', 0.38, 0.42, 0.26, 1),
  fv510: anchor('hull', 'right', 0.44, 0.66, 0.24, -1),
  ares_apc: anchor('hull', 'right', 0.46, 0.68, 0.22, -1),
  // Separate left-flank seat clears the MILAN's outer modular armor course;
  // the base Warrior keeps its right-side troop-hull designation.
  fv510_milan: anchor('hull', 'left', 0.38, 0.62, 0.22, 1),
  m1a1ha: anchor('turret', 'left', 0.42, 0.44, 0.27, 1),
  m1a1_abrams_aim: anchor('turret', 'right', 0.40, 0.43, 0.27, -1),
  // 2026-10-21 (the owner: "the FEP's star should be on the turret, not the hull"): the right turret flank ahead of the
  // add-on side armour; 2026-10-23 ("Paint it on the drape"): painted on its ULCANS drape (vehicleMarkingPaintsOnSuit),
  // no window cut in the cloth; the designation keeps the left flank's drape
  m1a1_abrams_fep: anchor('turret', 'right', 0.48, 0.44, 0.27, 1),
  // 2026-10-28 (m1e3-264): the demonstrator's star on its left star skirt panel, behind the flag panel
  m1a3: anchor('hull', 'left', 0.66, 0.54, 0.50, -1),
  m60a1: anchor('turret', 'right', 0.44, 0.48, 0.25, -1),
  merkava1b: anchor('turret', 'left', 0.40, 0.45, 0.25, 1),
  merkava2b: anchor('turret', 'right', 0.39, 0.46, 0.25, -1),
  merkava2d: anchor('turret', 'left', 0.37, 0.45, 0.25, 1),
  // The Mk 3C/D turrets have deep undercuts and rear chain racks that
  // leave no broad ray-stable flank at the generic mid-height seat.  Their
  // IDF markings instead use separate, physically ray-seated skirt plates:
  // right-forward on 3C and left-rear on 3D.
  merkava3c: anchor('hull', 'right', 0.57, 0.58, 0.25, -1),
  merkava3_baz: anchor('hull', 'left', 0.40, 0.58, 0.25, 1),
  merkava4b: anchor('turret', 'right', 0.38, 0.44, 0.24, -1),
  type59: anchor('turret', 'right', 0.45, 0.48, 0.23, -1),
  amx30: anchor('turret', 'left', 0.43, 0.47, 0.24, 1),
  amx30b2: anchor('turret', 'right', 0.41, 0.48, 0.24, -1),
  m48a5_patton: anchor('turret', 'left', 0.43, 0.48, 0.25, 1),
  m48a3_patton: anchor('turret', 'left', 0.43, 0.48, 0.25, 1),
  magach3: anchor('hull', 'left', 0.52, 0.58, 0.20, 1),
  m48a2ga2: anchor('turret', 'left', 0.43, 0.48, 0.25, 1),
  m48_super: anchor('hull', 'left', 0.52, 0.58, 0.20, 1),
  magach6b: anchor('hull', 'left', 0.52, 0.58, 0.20, 1),
  magach7c: anchor('hull', 'left', 0.52, 0.58, 0.20, 1),
  m60a2: anchor('turret', 'right', 0.41, 0.46, 0.25, -1),
  centurion3: anchor('turret', 'left', 0.44, 0.48, 0.25, 1),
  centurion5_2: anchor('turret', 'right', 0.42, 0.49, 0.25, -1),
  // 267: the Danish flag smaller than the Mk 5/2's roundel (critics dk1: its ends stood off the curved turret side)
  centurion5_2dk: anchor('turret', 'right', 0.42, 0.49, 0.16, -1),
  shot_kal: anchor('turret', 'left', 0.42, 0.49, 0.25, 1),
  centurion13: anchor('turret', 'right', 0.42, 0.49, 0.25, -1),
  strv105: anchor('turret', 'right', 0.42, 0.49, 0.25, -1),
  olifant_mk2: anchor('turret', 'right', 0.42, 0.55, 0.25, -1),
  olifant_mk2_gt9: anchor('turret', 'right', 0.42, 0.55, 0.25, -1),
  // release 269: the South African Centurions (the skirtless Mk 1 and Mk 1A carry the castle on the turret's side bin)
  semel: anchor('turret', 'right', 0.42, 0.49, 0.25, -1),
  olifant_mk1: anchor('turret', 'right', 0.42, 0.49, 0.25, -1),
  olifant_mk1a: anchor('turret', 'right', 0.42, 0.49, 0.25, -1),
  // release 285: the round cast builds kept
  skokiaan: anchor('turret', 'right', 0.42, 0.49, 0.25, -1),
  olifant_mk1a_cast: anchor('turret', 'right', 0.42, 0.49, 0.25, -1),
  olifant_mk1b: anchor('turret', 'right', 0.42, 0.55, 0.25, -1),
  olifant_mk1b_optimum: anchor('turret', 'right', 0.42, 0.55, 0.25, -1),
  olifant_optimum_2: anchor('turret', 'right', 0.42, 0.55, 0.25, -1),
  ttd: anchor('turret', 'right', 0.30, 0.62, 0.22, -1),
  ttd_120: anchor('turret', 'right', 0.30, 0.62, 0.22, -1),
  ttd_140: anchor('turret', 'right', 0.30, 0.62, 0.22, -1),
  centurion5_avre: anchor('hull', 'right', 0.62, 0.55, 0.30, -1),
  centurion5_1_aus: anchor('turret', 'left', 0.47, 0.49, 0.25, 1),
  m46_patton: anchor('turret', 'left', 0.43, 0.48, 0.25, 1),
  m47_patton: anchor('turret', 'right', 0.41, 0.49, 0.25, -1),
  m60a3: anchor('turret', 'left', 0.40, 0.49, 0.25, 1),
  t64bv_donbas: anchor('turret', 'right', 0.38, 0.47, 0.23, -1),
  t64bm1m: anchor('turret', 'right', 0.36, 0.42, 0.22, -1),
  t64bv: anchor('turret', 'right', 0.38, 0.44, 0.22, -1),
  t64b1v_2022: anchor('turret', 'right', 0.38, 0.44, 0.22, -1),
  pt64_tur: anchor('turret', 'right', 0.38, 0.44, 0.22, -1),
  ua_t80bv: anchor('hull', 'left', 0.42, 0.63, 0.24, 1),
  t80u_kursk: anchor('turret', 'left', 0.35, 0.46, 0.24, 1),
  t84bm_oplot_m: anchor('turret', 'right', 0.32, 0.45, 0.25, -1),
  bm_oplot_m: anchor('turret', 'right', 0.33, 0.46, 0.24, -1),
  bm_oplot_t: anchor('turret', 'right', 0.33, 0.46, 0.24, -1),
  // the Orzeł's flank carries its Krata grid and the housing its Tellur bank: the checker goes on the right bin's face
  pt84_orzel: anchor('turret', 'right', 0.16, 0.46, 0.34, -1),
  pt84_sokol: anchor('turret', 'right', 0.16, 0.46, 0.34, -1),
  pt84_zbik: anchor('turret', 'right', 0.16, 0.46, 0.34, -1),
  ua_m1a1: anchor('hull', 'right', 0.40, 0.65, 0.27, -1),
  // AFV family: every marking uses a different physically ray-seated face.
  // Tall slab vehicles use their broad appliqué flanks; compact stations use
  // turret cheeks that remain clear of weapons, sights and missile boxes.
  // round 269: the ROK fit's radio mast, its bracket and the stowage bin crowd the left flank; the right flank (plain
  // on the ROK photographs) takes both markings, on its flat side plate and the rear quarter (was 'right', 0.43, 0.46)
  bmp3_rok: anchor('turret', 'left', 0.43, 0.52, 0.21, -1),
  ua_m2a3_bradley: anchor('hull', 'left', 0.39, 0.63, 0.24, 1),
  bmpt_terminator2: anchor('turret', 'right', 0.36, 0.48, 0.21, -1),
  // §5.363 bmpt_t90: the station walls sit behind the quad Ataka columns —
  // the broad §5.350 skirt-ERA panel field carries the painted designation.
  bmpt_t90: anchor('hull', 'left', 0.44, 0.60, 0.22, 1),
  // 267 bmpt_terminator: the Kazakh vehicles' place for it (photos 13-15), the side boxes' face over the skirt rows
  bmpt_terminator: anchor('hull', 'right', 0.46, 0.82, 0.22, -1),
  bwp1: anchor('hull', 'right', 0.41, 0.64, 0.24, -1),
  marder1a3: anchor('hull', 'left', 0.46, 0.62, 0.23, 1),
  m6_linebacker: anchor('hull', 'left', 0.39, 0.45, 0.23, 1),
  // 268: the twin-cannon air defence. The photographs carry the Russian pair's numbers and the PLA star on the hull side
  // and the Bundeswehr cross on the Gepard's turret side (its number on the turret, "422", Munster); the guns, radars
  // and launchers ride the turret sides of the others
  tunguska_m: anchor('hull', 'left', 0.52, 0.58, 0.22, 1),
  pantsir_s1: anchor('hull', 'left', 0.52, 0.58, 0.22, 1),
  // the cross high on the upper body's flank ahead of the gun bay's cover (photos 08, 11, 12; builder G)
  gepard_1a2: anchor('turret', 'left', 0.78, 0.75, 0.24, 1),
  pgz95: anchor('hull', 'left', 0.52, 0.58, 0.22, 1),
  pgz09: anchor('hull', 'left', 0.52, 0.58, 0.22, 1),
  // 269: the second air-defence round. The photographs carry the numbers on the hull: the Type 87's "96-5192" plates
  // (its turret sides carry the guns), the ItPsv 90's "Ps465-22" on the hull side (photo 01), the K30's "312" (photo 01)
  // and the Loara's "370" (photo 02) on the hull front's flank, the Lvkv 9040's unit lozenge on the hull side (photo 01,
  // the CV90's anchor); the guns and radars ride the turret sides
  type87_aw: anchor('hull', 'left', 0.52, 0.58, 0.22, 1),
  marksman_t55: anchor('hull', 'left', 0.52, 0.58, 0.22, 1),
  itpsv_leopard2: anchor('hull', 'left', 0.52, 0.58, 0.22, 1),
  lvkv9040: anchor('hull', 'left', .52, .58, .20, 1), // the CV90 Mk IV hull's (cv90_mk4)
  k30_biho: anchor('hull', 'left', 0.52, 0.58, 0.22, 1),
  pza_loara: anchor('hull', 'left', 0.52, 0.58, 0.22, 1),
  m3a3_bradley: anchor('turret', 'left', 0.39, 0.45, 0.23, 1),
  // §5.248 ground-up wave: flat authored faces per build — bmp3 turret dome
  // flank, upiór skirt panel field (bmpt removed by §5.304 owner order).
  bmp3: anchor('turret', 'right', 0.44, 0.47, 0.20, -1),
  upior: anchor('hull', 'right', 0.42, 0.60, 0.22, -1),
  // Concept bustle side faces, clear of the forward SM cheek and roof station.
  t72b3m_hetman_ii: anchor('turret', 'left', .14, .65, .24, 1),
  t72b3_zubr_ii: anchor('turret', 'left', .14, .65, .24, 1),
  t80u_zoria: anchor('turret', 'left', .14, .65, .24, 1),
  t72b3m_hetman: anchor('turret', 'left', .14, .65, .24, 1),
  t72b3_sich: anchor('turret', 'left', .14, .65, .24, 1),
  t80u_husarz: anchor('turret', 'left', .14, .65, .24, 1),
  t72b3m_wilk: anchor('turret', 'left', .14, .65, .24, 1),
  t80u_irbis: anchor('turret', 'left', .14, .65, .24, 1),
  t72b3m_szabla: anchor('turret', 'left', .14, .65, .24, 1),
  t72b3_baszta: anchor('turret', 'left', .14, .65, .24, 1),
  t72b3_zubr: anchor('turret', 'left', .14, .65, .24, 1),
  t80u_yun: anchor('turret', 'left', .14, .65, .24, 1),
  t72b3m_kunlun: anchor('turret', 'left', .14, .65, .24, 1),
  t72b3_qilin: anchor('turret', 'left', .14, .65, .24, 1),
  t80u_bars_m: anchor('turret', 'left', .14, .65, .24, 1),
  t72b3m_bulat_m: anchor('turret', 'left', .14, .65, .24, 1),
  t72b3_bastion_m: anchor('turret', 'left', .14, .65, .24, 1),
});

export function vehicleMarkingAnchor(
  specOrId: string | Pick<VehicleMarkingSpec, 'id'> | null | undefined,
): VehicleMarkingAnchor | null {
  const id = typeof specOrId === 'string' ? specOrId : specOrId?.id;
  return VEHICLE_MARKING_ANCHORS[id as string] || null;
}

/**
 * Markings painted on the vehicle's camouflage suit rather than the armour under it (2026-10-23, the owner on the M1A1
 * FEP's star: "Paint it on the drape"): its suit's net carries the paint (ghillieSuit.ts tags it backsMarkingPaint), the
 * solver seats on it and the visibility receipt reads the cloth as the paint's backing (vehicleMarkingSeating.ts).
 */
export function vehicleMarkingPaintsOnSuit(
  specOrId: string | Pick<VehicleMarkingSpec, 'id'> | null | undefined,
): boolean {
  const id = typeof specOrId === 'string' ? specOrId : specOrId?.id;
  // release 262: the Christian II's heavy suit covers its turret walls; its markings are painted on the drape
  return id === 'm1a1_abrams_fep' || id === 'christian2';
}

/** Continuous side modules may carry markings outside the core hull. Release 264: the ZTZ-99 Longwei's numbers stand on
 * its skirt band, spaced armour since the envelope fix (profiles/longwei.ts addSkirts). */
export function vehicleMarkingIncludesPermanentHullArmor(
  specOrId: string | Pick<VehicleMarkingSpec, 'id'> | null | undefined,
): boolean {
  const id = typeof specOrId === 'string' ? specOrId : specOrId?.id;
  return id === 'object695' || id === 'amx10p_25' || id === 'ztz99_longwei';
}

/**
 * Return the release-verified, geometry-local paint seats for a vehicle.
 *
 * The expensive surface search runs only in tools/gen-vehicle-marking-seats.mjs
 * (update, and --check: the seats' drift guard). Every build consumes these
 * generated receipts directly, receipt builds included (2026-10-05), instead
 * of ray-testing every armor triangle again on each garage switch, bot spawn
 * or fleet pass.
 */
function stableNumber(id: string | null | undefined): string {
  let hash = 0x811c9dc5;
  // The schema-1 spelling (tankIdAliases.ts): an id rename keeps the hull number.
  for (const ch of String(id ? tankSeedId(id) : 'tank')) {
    hash ^= ch.charCodeAt(0);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return String(100 + (hash % 900));
}

function cleanTacticalNumber(
  value: string | null | undefined,
  id: string | null | undefined,
): string {
  const text = String(value || '').toUpperCase().replace(/[^A-Z0-9 -]/g, '').replace(/\s+/g, ' ').trim();
  return text || stableNumber(id);
}

export function vehicleMarkingRecord(
  spec: VehicleMarkingSpec | null | undefined,
): VehicleMarkingRecord {
  const countryCode = flagIconCode(spec?.nation as string);
  const country = COUNTRY_MARKINGS[countryCode] || COUNTRY_MARKINGS.xx;
  const tacticalNumber = cleanTacticalNumber(spec?.visual?.number, spec?.id);
  const designationPrefix = spec?.nation === 'USSR' ? 'SU' : country.designation;
  // An export livery (the Oplot-T's Thai flag) paints its own insignia; the country, its filter and designation stay
  // the building nation's.
  const insignia = spec?.visual?.insignia && NATIONAL_INSIGNIA_PAINTERS[spec.visual.insignia]
    ? spec.visual.insignia : country.insignia;
  return Object.freeze({
    schemaVersion: VEHICLE_MARKING_SCHEMA_VERSION,
    countryCode,
    countryLabel: country.countryLabel,
    filterLabel: country.filterLabel,
    insignia,
    tacticalNumber,
    designation: `${designationPrefix}-${tacticalNumber}`,
    markingCode: `${countryCode.toUpperCase()}:${insignia}:${tacticalNumber}`,
  });
}

function starPath(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outer: number,
  inner = outer * 0.42,
  points = 5,
): void {
  ctx.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const angle = -Math.PI / 2 + i * Math.PI / points;
    const radius = i % 2 ? inner : outer;
    const x = cx + detMath.cos(angle) * radius;
    const y = cy + detMath.sin(angle) * radius;
    if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
  }
  ctx.closePath();
}

function crossPath(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  arm = 0.31,
): void {
  const h = size / 2, a = size * arm / 2;
  ctx.beginPath();
  ctx.moveTo(cx - a, cy - h); ctx.lineTo(cx + a, cy - h);
  ctx.lineTo(cx + a, cy - a); ctx.lineTo(cx + h, cy - a);
  ctx.lineTo(cx + h, cy + a); ctx.lineTo(cx + a, cy + a);
  ctx.lineTo(cx + a, cy + h); ctx.lineTo(cx - a, cy + h);
  ctx.lineTo(cx - a, cy + a); ctx.lineTo(cx - h, cy + a);
  ctx.lineTo(cx - h, cy - a); ctx.lineTo(cx - a, cy - a);
  ctx.closePath();
}

function ring(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  color: string,
): void {
  ctx.fillStyle = color;
  ctx.beginPath(); ctx.arc(cx, cy, radius, 0, Math.PI * 2); ctx.fill();
}

interface InsigniaPainterArgs {
  ctx: CanvasRenderingContext2D;
  cx: number;
  cy: number;
  size: number;
  radius: number;
}

type InsigniaPainter = (args: InsigniaPainterArgs) => void;

function drawUsStar({ ctx, cx, cy, size, radius }: InsigniaPainterArgs): void {
  ctx.strokeStyle = '#e2dfd2';
  ctx.lineWidth = size * 0.07;
  ctx.beginPath();
  ctx.arc(cx, cy, radius * 0.9, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = '#e2dfd2';
  starPath(ctx, cx, cy, radius * 0.72);
  ctx.fill();
}

function drawGermanCross({ ctx, cx, cy, size }: InsigniaPainterArgs): void {
  ctx.strokeStyle = '#d6d2c5';
  ctx.lineWidth = size * 0.13;
  ctx.fillStyle = '#1d1f1d';
  crossPath(ctx, cx, cy, size * 0.9, 0.36);
  ctx.stroke();
  ctx.fill();
}

function drawRedStar(
  { ctx, cx, cy, size, radius }: InsigniaPainterArgs,
  outline: string,
): void {
  ctx.strokeStyle = outline;
  ctx.lineWidth = size * 0.07;
  ctx.fillStyle = '#b6322e';
  starPath(ctx, cx, cy, radius * 0.86);
  ctx.stroke();
  ctx.fill();
}

function drawRoundel(
  { ctx, cx, cy, radius }: InsigniaPainterArgs,
  colors: readonly [string, string, string],
): void {
  ring(ctx, cx, cy, radius * 0.9, colors[0]);
  ring(ctx, cx, cy, radius * 0.61, colors[1]);
  ring(ctx, cx, cy, radius * 0.31, colors[2]);
}

function drawIsraelStar({ ctx, cx, cy, size, radius }: InsigniaPainterArgs): void {
  ctx.strokeStyle = '#5677a8';
  ctx.lineWidth = size * 0.075;
  for (const flip of [0, Math.PI]) {
    ctx.beginPath();
    for (let index = 0; index < 3; index++) {
      const angle = flip - Math.PI / 2 + index * Math.PI * 2 / 3;
      const x = cx + detMath.cos(angle) * radius * 0.85;
      const y = cy + detMath.sin(angle) * radius * 0.85;
      if (index) ctx.lineTo(x, y); else ctx.moveTo(x, y);
    }
    ctx.closePath();
    ctx.stroke();
  }
}

function drawItalyShield({ ctx, cx, cy, size, radius }: InsigniaPainterArgs): void {
  ctx.beginPath();
  ctx.moveTo(cx - radius * 0.72, cy - radius * 0.8);
  ctx.lineTo(cx + radius * 0.72, cy - radius * 0.8);
  ctx.lineTo(cx + radius * 0.58, cy + radius * 0.48);
  ctx.lineTo(cx, cy + radius * 0.9);
  ctx.lineTo(cx - radius * 0.58, cy + radius * 0.48);
  ctx.closePath();
  ctx.save();
  ctx.clip();
  ctx.fillStyle = '#318351';
  ctx.fillRect(cx - radius, cy - radius, radius * 0.67, size);
  ctx.fillStyle = '#ece8db';
  ctx.fillRect(cx - radius * 0.33, cy - radius, radius * 0.67, size);
  ctx.fillStyle = '#b93636';
  ctx.fillRect(cx + radius * 0.34, cy - radius, radius * 0.67, size);
  ctx.restore();
  ctx.strokeStyle = '#d7d3c6';
  ctx.lineWidth = size * 0.05;
  ctx.stroke();
}

function drawJapanRoundel({ ctx, cx, cy, radius }: InsigniaPainterArgs): void {
  ring(ctx, cx, cy, radius * 0.82, '#b63838');
}

function drawPolandChecker({ ctx, cx, cy, size, radius }: InsigniaPainterArgs): void {
  const side = radius * 0.82;
  ctx.fillStyle = '#e7e2d5';
  ctx.fillRect(cx - side, cy - side, side, side);
  ctx.fillRect(cx, cy, side, side);
  ctx.fillStyle = '#bb3b40';
  ctx.fillRect(cx, cy - side, side, side);
  ctx.fillRect(cx - side, cy, side, side);
  ctx.strokeStyle = '#e7e2d5';
  ctx.lineWidth = size * 0.05;
  ctx.strokeRect(cx - side, cy - side, side * 2, side * 2);
}

function drawKoreaTaeguk({ ctx, cx, cy, radius }: InsigniaPainterArgs): void {
  ring(ctx, cx, cy, radius * 0.78, '#ece8dc');
  ctx.fillStyle = '#b63b3f';
  ctx.beginPath(); ctx.arc(cx, cy, radius * 0.62, Math.PI, 0); ctx.fill();
  ctx.fillStyle = '#345888';
  ctx.beginPath(); ctx.arc(cx, cy, radius * 0.62, 0, Math.PI); ctx.fill();
  ring(ctx, cx - radius * 0.31, cy, radius * 0.31, '#345888');
  ring(ctx, cx + radius * 0.31, cy, radius * 0.31, '#b63b3f');
}

function drawSwedenCrowns({ ctx, cx, cy, radius }: InsigniaPainterArgs): void {
  ctx.fillStyle = '#dfbd55';
  for (const [dx, dy] of [[-0.34, -0.28], [0.34, -0.28], [0, 0.35]]) {
    const x = cx + dx * radius;
    const y = cy + dy * radius;
    const width = radius * 0.54;
    ctx.beginPath();
    ctx.moveTo(x - width / 2, y + width * 0.22);
    ctx.lineTo(x - width * 0.42, y - width * 0.25);
    ctx.lineTo(x, y + width * 0.02);
    ctx.lineTo(x + width * 0.42, y - width * 0.25);
    ctx.lineTo(x + width / 2, y + width * 0.22);
    ctx.closePath();
    ctx.fill();
  }
}

/** Release 262 (the Christian II): a small Dannebrog, the white Nordic cross on red, its upright off the hoist. */
function drawBundeswehrFlaredCross({ ctx, cx, cy, size, radius }: InsigniaPainterArgs): void {
  const L = radius * 0.86, a = L * 0.17, b = L * 0.44;
  const pts: [number, number][] = [[-a, -a], [-b, -L], [b, -L], [a, -a], [L, -b], [L, b], [a, a], [b, L], [-b, L], [-a, a],
    [-L, b], [-L, -b]];
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(cx + x, cy + y) : ctx.moveTo(cx + x, cy + y)));
  ctx.closePath();
  ctx.strokeStyle = '#e4e0d4';
  ctx.lineWidth = size * 0.09;
  ctx.lineJoin = 'miter';
  ctx.stroke();
  ctx.fillStyle = '#1d1f1d';
  ctx.fill();
}

function drawJgsdfSakura({ ctx, cx, cy, radius }: InsigniaPainterArgs): void {
  const r = radius * 0.84;
  ctx.fillStyle = '#ebe7db';
  // (r5, critics: round petals read as a generic flower): each petal drawn with the cherry blossom's notch in its tip
  for (let k = 0; k < 5; k++) {
    const t = -Math.PI / 2 + k * (Math.PI * 2) / 5, ux = detMath.cos(t), uy = detMath.sin(t), vx = -uy, vy = ux;
    const at = (u: number, v: number): [number, number] => [cx + (ux * u + vx * v) * r, cy + (uy * u + vy * v) * r];
    ctx.beginPath();
    ctx.moveTo(...at(0.10, 0));
    ctx.quadraticCurveTo(...at(0.30, 0.44), ...at(0.74, 0.33));
    ctx.quadraticCurveTo(...at(1.03, 0.25), ...at(0.98, 0.10));
    ctx.lineTo(...at(0.80, 0));
    ctx.lineTo(...at(0.98, -0.10));
    ctx.quadraticCurveTo(...at(1.03, -0.25), ...at(0.74, -0.33));
    ctx.quadraticCurveTo(...at(0.30, -0.44), ...at(0.10, 0));
    ctx.closePath();
    ctx.fill();
  }
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.22, 0, Math.PI * 2);
  ctx.fill();
  // (r4, critics: a red star read Soviet or Chinese; the blossom keeps a plain dark heart)
  ctx.fillStyle = '#3a3f2c';
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.16, 0, Math.PI * 2);
  ctx.fill();
}

function drawDenmarkDannebrog({ ctx, cx, cy, radius }: InsigniaPainterArgs): void {
  const w = radius * 1.7, h = radius * 1.28, x0 = cx - w / 2, y0 = cy - h / 2, bar = h * 0.16;
  ctx.fillStyle = '#b8343a';
  ctx.fillRect(x0, y0, w, h);
  ctx.fillStyle = '#ece8dc';
  ctx.fillRect(x0 + w * 0.36 - bar / 2, y0, bar, h);
  ctx.fillRect(x0, cy - bar / 2, w, bar);
}

// the Dannebrog seen from the flag's other face (release 265, r7 critics: the far face showed the cross toward the fly):
// the cross stays at the hoist, so from that side it stands right of centre
function drawDenmarkDannebrogReverse({ ctx, cx, cy, radius }: InsigniaPainterArgs): void {
  const w = radius * 1.7, h = radius * 1.28, x0 = cx - w / 2, y0 = cy - h / 2, bar = h * 0.16;
  ctx.fillStyle = '#b8343a';
  ctx.fillRect(x0, y0, w, h);
  ctx.fillStyle = '#ece8dc';
  ctx.fillRect(x0 + w * 0.64 - bar / 2, y0, bar, h);
  ctx.fillRect(x0, cy - bar / 2, w, bar);
}

// the Leopard 1A5 DK's blanked rangefinder port (the Aalborg turret): a white perforated cover round a dark centre hole
function drawLeo1RangefinderBlank({ ctx, cx, cy, radius }: InsigniaPainterArgs): void {
  const r = radius * 0.92;
  ctx.fillStyle = '#e4e2da';
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#2a2c26';
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.42, 0, Math.PI * 2);
  ctx.fill();
  // (r8 critics: a pin-dot centre in a thin ring read as a target roundel: a larger hole, a thick dark collar)
  ctx.lineWidth = r * 0.14;
  ctx.strokeStyle = '#3c4232';
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.93, 0, Math.PI * 2);
  ctx.stroke();
  for (let ring = 0; ring < 1; ring++) {
    const rr = r * 0.63, n = 12;
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2;
      ctx.beginPath();
      ctx.arc(cx + detMath.cos(a) * rr, cy + detMath.sin(a) * rr, r * 0.05, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function drawUkraineTrident({ ctx, cx, cy, size, radius }: InsigniaPainterArgs): void {
  ctx.strokeStyle = '#e0bd4c';
  ctx.lineWidth = size * 0.09;
  ctx.beginPath();
  ctx.moveTo(cx - radius * 0.55, cy - radius * 0.62);
  ctx.lineTo(cx - radius * 0.32, cy + radius * 0.4);
  ctx.lineTo(cx, cy + radius * 0.78);
  ctx.lineTo(cx + radius * 0.32, cy + radius * 0.4);
  ctx.lineTo(cx + radius * 0.55, cy - radius * 0.62);
  ctx.moveTo(cx, cy - radius * 0.72);
  ctx.lineTo(cx, cy + radius * 0.78);
  ctx.stroke();
}

/** Release 266 (the Brazilian Army line; Bastos, "100 Anos de Blindados no EB", 2022, prints both plates): the Army's
 *  vehicle emblem from 1998, its coat of arms at game scale: a shield halved red and blue under a steel helmet, the gold
 *  griffin rising across it with the silver eight-pointed star. */
function drawBrazilArmyArms({ ctx, cx, cy, radius }: InsigniaPainterArgs): void {
  const w = radius * 1.18, top = cy - radius * 0.46, bottom = cy + radius * 0.92;
  const shield = (): void => {
    ctx.beginPath();
    ctx.moveTo(cx - w / 2, top); ctx.lineTo(cx + w / 2, top); ctx.lineTo(cx + w / 2, cy + radius * 0.30);
    ctx.lineTo(cx + w * 0.36, cy + radius * 0.68); ctx.lineTo(cx, bottom); ctx.lineTo(cx - w * 0.36, cy + radius * 0.68);
    ctx.lineTo(cx - w / 2, cy + radius * 0.30);
    ctx.closePath();
  };
  ctx.save();
  shield(); ctx.clip();
  ctx.fillStyle = '#b8343a'; ctx.fillRect(cx - w / 2, top, w / 2, bottom - top);
  ctx.fillStyle = '#2d4f8f'; ctx.fillRect(cx, top, w / 2, bottom - top);
  ctx.restore();
  ctx.strokeStyle = '#ece8dc'; ctx.lineWidth = radius * 0.08; shield(); ctx.stroke();
  // the griffin, a gold wedge rising from the base to the star
  ctx.fillStyle = '#e0bd4c';
  ctx.beginPath();
  ctx.moveTo(cx - w * 0.30, bottom - radius * 0.22); ctx.lineTo(cx + w * 0.10, cy - radius * 0.10);
  ctx.lineTo(cx + w * 0.28, cy - radius * 0.20); ctx.lineTo(cx + w * 0.18, cy + radius * 0.20); ctx.lineTo(cx - w * 0.08, bottom - radius * 0.18);
  ctx.closePath(); ctx.fill();
  starPath(ctx, cx - w * 0.16, cy - radius * 0.10, radius * 0.22, radius * 0.10, 8);
  ctx.fillStyle = '#ece8dc'; ctx.fill();
  // the helmet over the shield
  ctx.fillStyle = '#c9c6bc';
  ctx.beginPath(); ctx.arc(cx, top - radius * 0.02, radius * 0.30, Math.PI, 0); ctx.fill();
}

/** Release 266: the Brazilian vehicles' emblem of 1983-1998 (the 1980s Bernardini and Engesa tanks): a dark green plaque
 *  carrying the Army's upright oval with the Southern Cross. */
function drawBrazilSouthernCross({ ctx, cx, cy, size, radius }: InsigniaPainterArgs): void {
  const w = size * 0.70, h = size * 0.92;
  ctx.fillStyle = '#3d6a3a';
  ctx.fillRect(cx - w / 2, cy - h / 2, w, h);
  ctx.strokeStyle = '#ece8dc';
  ctx.lineWidth = radius * 0.08;
  ctx.beginPath();
  for (let k = 0; k <= 24; k++) {
    const a = (k / 24) * Math.PI * 2, x = cx + detMath.cos(a) * radius * 0.40, y = cy + detMath.sin(a) * radius * 0.66;
    if (k === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.stroke();
  ctx.fillStyle = '#ece8dc';
  for (const [dx, dy, r] of [[0, -0.40, 0.10], [0, 0.42, 0.11], [-0.20, 0.0, 0.09], [0.18, -0.08, 0.08], [0.07, 0.14, 0.05]] as const) {
    starPath(ctx, cx + dx * radius, cy + dy * radius, r * radius, r * radius * 0.42);
    ctx.fill();
  }
}

/** Release 266: the emblem the surviving Osório P.1 carries on its turret (the 2015 museum and 2024 Curitiba
 *  photographs): a white ring with an upright oval inside it, a short stencil block under it. */
function drawOsorioEmblem({ ctx, cx, cy, radius }: InsigniaPainterArgs): void {
  const ey = cy - radius * 0.14;
  ctx.strokeStyle = '#ece8dc';
  ctx.fillStyle = '#ece8dc';
  ctx.lineWidth = radius * 0.11;
  ctx.beginPath();
  ctx.arc(cx, ey, radius * 0.62, 0, Math.PI * 2);
  ctx.stroke();
  ctx.lineWidth = radius * 0.09;
  ctx.beginPath();
  for (let k = 0; k <= 24; k++) {
    const a = (k / 24) * Math.PI * 2, x = cx + detMath.cos(a) * radius * 0.20, y = ey + detMath.sin(a) * radius * 0.40;
    if (k === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.stroke();
  ctx.fillRect(cx - radius * 0.46, cy + radius * 0.66, radius * 0.92, radius * 0.14);
}

// The white ring the Bernardini X1 and X1A2 carry on the turret's left side (Gaydos' profiles after the 1970s-80s
// photographs): a ring, four short ticks inward and a centre dot, on the bare paint.
function drawBrazilTurretRing({ ctx, cx, cy, radius }: InsigniaPainterArgs): void {
  ctx.strokeStyle = '#ece8dc';
  ctx.fillStyle = '#ece8dc';
  ctx.lineWidth = radius * 0.12;
  ctx.beginPath();
  ctx.arc(cx, cy, radius * 0.84, 0, Math.PI * 2);
  ctx.stroke();
  ctx.lineWidth = radius * 0.10;
  ctx.beginPath();
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
    ctx.moveTo(cx + dx * radius * 0.78, cy + dy * radius * 0.78);
    ctx.lineTo(cx + dx * radius * 0.42, cy + dy * radius * 0.42);
  }
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy, radius * 0.11, 0, Math.PI * 2);
  ctx.fill();
}

// Ukraine's white tactical triangle (release 265, the owner's photograph of a 21st Mechanized Brigade CV90, 2024): an
// upright open outline in white on the vehicle's flanks.
function drawUkraineTriangle({ ctx, cx, cy, size }: InsigniaPainterArgs): void {
  const r = Math.min(size, 256) * 0.40;
  ctx.strokeStyle = '#ecebe4';
  // (ua2: ua1 critics, both: a hairline at game distance; the photograph's stroke about twice as heavy)
  ctx.lineWidth = r * 0.30;
  ctx.lineJoin = 'miter';
  ctx.beginPath();
  ctx.moveTo(cx, cy - r);
  ctx.lineTo(cx + r * 0.95, cy + r * 0.66);
  ctx.lineTo(cx - r * 0.95, cy + r * 0.66);
  ctx.closePath();
  ctx.stroke();
}

// The Ukrainian flag on its pole (release 274, the T-80U Kursk: the captured T-80Us' 2022 photographs, the 1st and 17th
// brigades): blue over yellow in equal bands, the same from both faces.
function drawUkraineFlag({ ctx, cx, cy, radius }: InsigniaPainterArgs): void {
  const w = radius * 1.7, h = radius * 1.28, x0 = cx - w / 2, y0 = cy - h / 2;
  ctx.fillStyle = '#2f5d9e';
  ctx.fillRect(x0, y0, w, h / 2);
  ctx.fillStyle = '#e2c43a';
  ctx.fillRect(x0, cy, w, h / 2);
}

// The 2022 identification paint on a captured T-80U's fender nose (the 1st brigade's photograph: the nose painted yellow,
// a blue band across it): brush-painted, so the edges are not ruled.
function drawUkraineFenderId({ ctx, cx, cy, radius }: InsigniaPainterArgs): void {
  const w = radius * 1.9, h = radius * 1.9, x0 = cx - w / 2, y0 = cy - h / 2;
  ctx.fillStyle = '#d9b62e';
  ctx.beginPath();
  ctx.moveTo(x0 + w * 0.02, y0 + h * 0.03);
  ctx.lineTo(x0 + w * 0.97, y0);
  ctx.lineTo(x0 + w, y0 + h * 0.96);
  ctx.lineTo(x0 + w * 0.04, y0 + h);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#2b5597';
  ctx.fillRect(x0 + w * 0.18, y0 + h * 0.58, w * 0.62, h * 0.22);
}

// The Thai tricolour (red, white, a double blue band, white, red) on the Royal Thai Army's Oplot-T.
function drawThaiFlag({ ctx, cx, cy, size }: InsigniaPainterArgs): void {
  const width = size * 0.92, height = size * 0.62, band = height / 6;
  const x = cx - width / 2, y = cy - height / 2;
  const bands: readonly [string, number][] = [['#b8333a', 1], ['#ece8dc', 1], ['#2d3a6b', 2], ['#ece8dc', 1], ['#b8333a', 1]];
  let top = y;
  for (const [colour, rows] of bands) {
    ctx.fillStyle = colour;
    ctx.fillRect(x, top, width, band * rows + 0.5);
    top += band * rows;
  }
}

/** The South African castle: the five-bastioned Castle of Good Hope outline the SANDF's insignia draw, gold on blue. */
function drawSouthAfricaCastle({ ctx, cx, cy, size, radius }: InsigniaPainterArgs): void {
  ring(ctx, cx, cy, radius * 0.86, '#2f4f86');
  ctx.fillStyle = '#e2b84e';
  ctx.beginPath();
  for (let k = 0; k < 10; k++) {
    const a = -Math.PI / 2 + k * Math.PI / 5, r = radius * (k % 2 === 0 ? 0.70 : 0.46);
    const x = cx + detMath.cos(a) * r, y = cy + detMath.sin(a) * r;
    if (k === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#ece6d6';
  ctx.lineWidth = size * 0.035;
  ctx.stroke();
}

/** The Australian kangaroo: a red bounding kangaroo in a white disc in a blue ring (the roundel the services share). */
function drawAustraliaKangaroo({ ctx, cx, cy, radius }: InsigniaPainterArgs): void {
  ring(ctx, cx, cy, radius * 0.86, '#2f4f86');
  ring(ctx, cx, cy, radius * 0.62, '#ece6d6');
  // facing left: tail low behind, the long hind foot, the body leaning forward, the head and ears raised
  const pts: readonly (readonly [number, number])[] = [
    [0.50, 0.30], [0.12, 0.22], [-0.10, 0.30], [-0.06, 0.18], [0.10, 0.06], [0.04, -0.12], [-0.14, -0.22], [-0.26, -0.30],
    [-0.36, -0.26], [-0.40, -0.36], [-0.30, -0.40], [-0.18, -0.36], [-0.04, -0.30], [0.14, -0.20], [0.26, -0.02],
    [0.24, 0.12], [0.54, 0.24],
  ];
  ctx.fillStyle = '#b73a3a';
  ctx.beginPath();
  pts.forEach(([x, y], k) => (k === 0 ? ctx.moveTo(cx + x * radius, cy + y * radius) : ctx.lineTo(cx + x * radius, cy + y * radius)));
  ctx.closePath();
  ctx.fill();
}

// Release 269: the Australian Army's own mark, a black kangaroo in mid-hop on the forward turret side and no roundel (the
// 2017 Talisman Sabre and 2024-26 photographs of the M1A1 and M1A2; the red kangaroo in the ring is the RAAF's roundel)
function drawAustralianArmyKangaroo({ ctx, cx, cy, radius }: InsigniaPainterArgs): void {
  // facing forward along the left of the field: ears up, the forearms tucked, the hind foot and the long tail level
  const pts: readonly (readonly [number, number])[] = [
    [-0.92, -0.22], [-0.80, -0.30], [-0.79, -0.46], [-0.72, -0.31], [-0.68, -0.44], [-0.63, -0.29], [-0.52, -0.25],
    [-0.30, -0.27], [-0.06, -0.21], [0.14, -0.09], [0.24, 0.03], [0.50, 0.07], [0.96, 0.09], [0.98, 0.14], [0.52, 0.18],
    [0.24, 0.21], [0.14, 0.30], [-0.04, 0.46], [-0.36, 0.52], [-0.38, 0.47], [-0.10, 0.36], [-0.04, 0.22], [-0.24, 0.12],
    [-0.44, 0.06], [-0.56, 0.16], [-0.60, 0.13], [-0.50, 0.00], [-0.62, -0.10], [-0.84, -0.14],
  ];
  ctx.fillStyle = '#212428';
  ctx.beginPath();
  pts.forEach(([x, y], k) => (k === 0 ? ctx.moveTo(cx + x * radius, cy + y * radius) : ctx.lineTo(cx + x * radius, cy + y * radius)));
  ctx.closePath();
  ctx.fill();
}

function drawFallbackShield({ ctx, cx, cy, radius }: InsigniaPainterArgs): void {
  ctx.fillStyle = '#d6a74f';
  ctx.beginPath();
  ctx.moveTo(cx - radius * 0.72, cy - radius * 0.78);
  ctx.lineTo(cx + radius * 0.72, cy - radius * 0.78);
  ctx.lineTo(cx + radius * 0.52, cy + radius * 0.48);
  ctx.lineTo(cx, cy + radius * 0.88);
  ctx.lineTo(cx - radius * 0.52, cy + radius * 0.48);
  ctx.closePath();
  ctx.fill();
}

const NATIONAL_INSIGNIA_PAINTERS: Readonly<Record<string, InsigniaPainter>> = Object.freeze({
  'us-star': drawUsStar,
  'de-cross': drawGermanCross,
  'ru-star': (args) => drawRedStar(args, '#eee9db'),
  'cn-star': (args) => drawRedStar(args, '#f1d45f'),
  'gb-roundel': (args) => drawRoundel(args, ['#2d4d83', '#e9e5d8', '#b93838']),
  'fr-roundel': (args) => drawRoundel(args, ['#b93838', '#e9e5d8', '#31548b']),
  'il-star': drawIsraelStar,
  'it-shield': drawItalyShield,
  'jp-roundel': drawJapanRoundel,
  'pl-checker': drawPolandChecker,
  'kr-taeguk': drawKoreaTaeguk,
  'se-crowns': drawSwedenCrowns,
  'dk-dannebrog': drawDenmarkDannebrog,
  // release 265 (the M41 family's blind critics): the early Bundeswehr's flared black cross with its white border, and the
  // JGSDF's cherry-blossom badge (its tanks wore no national roundel)
  'de-cross-1956': drawBundeswehrFlaredCross,
  'jp-jgsdf-sakura': drawJgsdfSakura,
  'dk-dannebrog-reverse': drawDenmarkDannebrogReverse,
  'leo1-rangefinder-blank': drawLeo1RangefinderBlank,
  'ua-trident': drawUkraineTrident,
  'ua-triangle': drawUkraineTriangle,
  'ua-flag': drawUkraineFlag,
  'ua-fender-id': drawUkraineFenderId,
  'th-flag': drawThaiFlag,
  'za-castle': drawSouthAfricaCastle,
  'au-kangaroo': drawAustraliaKangaroo,
  'au-army-kangaroo': drawAustralianArmyKangaroo,
  'br-eb-arms': drawBrazilArmyArms,
  'br-cruzeiro': drawBrazilSouthernCross,
  'br-ring': drawBrazilTurretRing,
  'br-osorio': drawOsorioEmblem,
});

/** Draw a deterministic, country-specific vehicle insignia into any 2D canvas. */
export function drawNationalInsignia(
  ctx: CanvasRenderingContext2D,
  insignia: string,
  cx: number,
  cy: number,
  size: number,
): void {
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  const painter = NATIONAL_INSIGNIA_PAINTERS[insignia] || drawFallbackShield;
  painter({ ctx, cx, cy, size, radius: size / 2 });
  ctx.restore();
}

/** The share of its bounds' width a tactical number may fill, outline included (drawTacticalNumber). */
const TACTICAL_NUMBER_FILL = 0.94;

/**
 * Glacis marking spacing, in thousandths of the em between glyphs. Its side bearings leave 5.6 % of the em between
 * glyphs, less than an 8 % outline: neighbours' outlines merged and counters clogged (blind critics, glacis-269).
 * Painted markings space wide, and a code that runs to its bounds comes down to them instead of standing taller.
 */
export const GLACIS_MARKING_TRACKING = 80;
/** A Glacis marking's outline as a share of its size (the shell face's 8 % fills Glacis's small counters). */
export const GLACIS_MARKING_OUTLINE = 0.06;
/**
 * The thinnest outline a Glacis marking takes, in texels of its 256 px decal: the old face's halo on a stencil
 * (glacis-269 round 2, Main's ruling 2026-11-04). 6 % of a small stencil's size left 1.5 to 3 texels and its pale edge
 * vanished on the camouflage (the Tamoyo's BERNARDINI and TAMOYO, blind critics); under 100 px a stencil's outline is
 * this halo, its neighbours' outlines meeting as the old face's did.
 */
export const GLACIS_MARKING_OUTLINE_FLOOR = 6;
/**
 * The outline under a Glacis marking's lettering at `size`: one rule for every marking that has one. 6 % of the size,
 * at least the floor, and never wider than `halo`, the old face's outline on the same marking (Main, 2026-11-05: without
 * that cap the floor took the 150 px "O" and "UN" stencils from 6 texels to 9).
 */
export function glacisMarkingOutline(size: number, halo: number): number {
  return Math.min(halo, Math.max(size * GLACIS_MARKING_OUTLINE, GLACIS_MARKING_OUTLINE_FLOOR));
}
/** The shell face's outline on a tactical number at `size`. */
function shellNumberOutline(size: number): number {
  return Math.max(2, size * 0.08);
}
/**
 * How far above its anchor the shell face's capitals stood, as a share of the size. Chrome sets canvas textBaseline
 * 'middle' halfway between the face's typo ascender and descender normalised to one em (Chakra Petch Bold: 992 and 308
 * of 1000, so 0.263 em above the baseline), and its capitals (700) centre 0.35 em up. Hull lettering was seated against
 * those capitals (the BMPT-90's side face ends just under them), so Glacis's stand where theirs did; a plate or a disc
 * centres its lettering instead.
 */
export const SHELL_MIDDLE_CAP_LIFT = 0.35 - (992 - 308) / (992 + 308) / 2;

export function drawTacticalNumber(
  ctx: CanvasRenderingContext2D,
  record: VehicleMarkingRecord,
  bounds: CanvasBounds = {},
): void {
  const x = bounds.x ?? 0, y = bounds.y ?? 0, width = bounds.width ?? ctx.canvas.width, height = bounds.height ?? ctx.canvas.height;
  const text = record.tacticalNumber;
  ctx.save();
  if (glacisSetsMarking(text)) {
    // Glacis outlines (DECISIONS 2026-11-03), sized by the measured run: the per-character rule, brought down where the
    // spaced number and its outline (glacisMarkingOutline, never wider than 6 % or the floor) would pass
    // TACTICAL_NUMBER_FILL of the bounds (the length rule alone ran 5-8 px past a 252 px decal for OTCO, KURSK and 99A2),
    // its caps where the shell face's stood. One path, stroked under its fill, corners mitred short.
    const run = glacisWidth(text, { size: 1, tracking: GLACIS_MARKING_TRACKING });
    const fill = width * TACTICAL_NUMBER_FILL;
    const fontSize = Math.max(16, Math.min(height * 0.68, width / Math.max(1, text.length) * 1.75,
      fill / (run + GLACIS_MARKING_OUTLINE), (fill - GLACIS_MARKING_OUTLINE_FLOOR) / run));
    ctx.beginPath();
    traceGlacis(ctx, text, x + width / 2, y + height / 2 - fontSize * SHELL_MIDDLE_CAP_LIFT,
      { size: fontSize, tracking: GLACIS_MARKING_TRACKING, align: 'center', baseline: 'middle' });
    ctx.lineWidth = glacisMarkingOutline(fontSize, shellNumberOutline(fontSize));
    ctx.lineJoin = 'miter';
    ctx.miterLimit = 2;
    ctx.strokeStyle = SURFACE_MARKING_STYLE.markingOutline;
    ctx.fillStyle = SURFACE_MARKING_STYLE.markingPigment;
    ctx.stroke();
    ctx.fill();
    ctx.restore();
    return;
  }
  // Text Glacis cannot set as written keeps the shell face, measured into its bounds the same way.
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  let fontSize = Math.min(height * 0.68, width / Math.max(1, text.length) * 1.75);
  ctx.font = `700 ${Math.max(16, fontSize)}px 'Cot UI', sans-serif`;
  // 264: the 1.75-per-character rule sizes digits; a letter code's bold capitals run wider (the Leopard 2A3's OTCO
  // clipped at both ends of its 252 px designation decal), so a number that measures wider than its bounds, outline
  // included, comes down to fit them. One that fits keeps its size.
  const measured = ctx.measureText?.(text)?.width;
  if (measured && measured + shellNumberOutline(fontSize) > width * TACTICAL_NUMBER_FILL) {
    fontSize *= width * TACTICAL_NUMBER_FILL / (measured + shellNumberOutline(fontSize));
    ctx.font = `700 ${Math.max(16, fontSize)}px 'Cot UI', sans-serif`;
  }
  ctx.lineWidth = shellNumberOutline(fontSize);
  ctx.strokeStyle = SURFACE_MARKING_STYLE.markingOutline;
  ctx.fillStyle = SURFACE_MARKING_STYLE.markingPigment;
  ctx.strokeText(text, x + width / 2, y + height / 2);
  ctx.fillText(text, x + width / 2, y + height / 2);
  ctx.restore();
}

/** Combined tactical marking used by generated identity cards. */
export function drawVehicleDesignation(
  ctx: CanvasRenderingContext2D,
  record: VehicleMarkingRecord,
  bounds: CanvasBounds = {},
): void {
  const x = bounds.x ?? 0, y = bounds.y ?? 0, width = bounds.width ?? ctx.canvas.width, height = bounds.height ?? ctx.canvas.height;
  const emblemSize = Math.min(height * 0.68, width * 0.34);
  drawNationalInsignia(ctx, record.insignia, x + width * 0.25, y + height / 2, emblemSize);
  drawTacticalNumber(ctx, record, { x: x + width * 0.42, y, width: width * 0.52, height });
}
