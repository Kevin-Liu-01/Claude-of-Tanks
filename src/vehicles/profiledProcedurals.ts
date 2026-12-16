import {NATIONAL_MODERNIZATION_PROFILES} from './profiles/nationalModernization.ts';
import {SINO_SOVIET_CONCEPT_PROFILES} from './profiles/sinoSovietConcepts.ts';
import {buildT72Rys} from './profiles/t72Rys.ts';
import { buildAmx10p } from './profiles/amx10p.ts';
import { buildDardo } from './profiles/dardo.ts';
import { buildLrmvLynx } from './profiles/lrmvLynx.ts';
import { buildBorsuk } from './profiles/borsuk.ts';
import { buildPumaS1X } from './profiles/pumaS1SourceX.ts';
import { buildCv9040CX } from './profiles/cv9040CSourceX.ts';
import { buildType89X } from './profiles/type89SourceX.ts';
import { XK2_PROFILES } from './profiles/xk2.ts';
import { GRIFFIN_VIPER_PROFILES } from './profiles/griffinViper.ts';
import { TOS1A_TAGIL_PROFILES } from './profiles/tos1aTagil.ts';
import { GM352_AIR_DEFENSE_PROFILES } from './profiles/gm352AirDefense.ts';
import { GEPARD_PROFILES } from './profiles/gepard.ts';
import { CHINESE_AIR_DEFENSE_PROFILES } from './profiles/chineseAirDefense.ts';
import { TYPE87_PROFILES } from './profiles/type87.ts';
import { MARKSMAN_PROFILES } from './profiles/marksman.ts';
import { LVKV9040_PROFILES } from './profiles/lvkv9040.ts';
import { K30_BIHO_PROFILES } from './profiles/k30Biho.ts';
import { LOARA_PROFILES } from './profiles/loara.ts';
import { M163_PROFILES } from './profiles/m163.ts';
import { buildFv510MilanX } from './profiles/fv510MilanX.ts';
import { buildGriffin50X } from './profiles/griffin50X.ts';
import { buildAjaxX } from './profiles/ajaxX.ts';
import { buildAft10X } from './profiles/aft10X.ts';
import { buildBmp3mDragun125X } from './profiles/bmp3mDragun125X.ts';
import { buildK21X } from './profiles/k21X.ts';
import { buildType96bX } from './profiles/type96bX.ts';
import { buildKf41LynxX } from './profiles/kf41LynxSourceX.ts';
import { buildCv90MkivX } from './profiles/cv90MkivSourceX.ts';
import { buildCv90105TmlX } from './profiles/cv90105TmlSourceX.ts';
import { buildSabraMk2X } from './profiles/sabraMk2SourceX.ts';
// Eager assembly point for release tools and headless fleet audits. Browser
// boot demand-loads the same family maps through fleetFactory.ts.
import { buildProfile, buildDonorVariant } from './profiles/kit.ts';
import { SOVIET_HEAVY_PROFILES } from './profiles/soviet-heavy.ts';
import { ABRAMS_PROFILES } from './profiles/abrams.ts';
import { buildAbramsX } from './profiles/abramsSourceX.ts';
import { FLEET_GROUP_IDS } from './fleetManifest.ts';
import { RUSSIA_PROFILES as RUSSIA_RESIDUE_PROFILES } from './profiles/russia.ts';
import { T90_PROFILES } from './profiles/t90.ts';
import { T72_PROFILES } from './profiles/t72.ts';
import { T80_PROFILES } from './profiles/t80.ts';
import { UK_PROFILES } from './profiles/uk.ts';
import { CHALLENGER_PROFILES } from './profiles/challenger.ts';
import { LEOPARD_PROFILES } from './profiles/leopard.ts';
import { MERKAVA_PROFILES } from './profiles/merkava.ts';
import { PATTON_PROFILES } from './profiles/patton.ts';
import { MISC_PROFILES } from './profiles/misc.ts';
import { ITALY_PROFILES } from './profiles/italy.ts';
import { UKRAINE_PROFILES } from './profiles/ukraine.ts';
import { CHINA_PROFILES } from './profiles/china.ts';
import { CHINESE_FRONTLINE_PROFILES } from './profiles/chineseFrontline.ts';
import { OBJECT695_X_PROFILES } from './profiles/object695X.ts';
import { SWEDEN_PROFILES } from './profiles/sweden.ts';
import { CV90_PROFILES } from './profiles/cv90.ts';
import { POLAND_PROFILES } from './profiles/poland.ts';
import { KOREA_PROFILES } from './profiles/korea.ts';
import { JAPAN_PROFILES } from './profiles/japan.ts';
import { AFV_FAMILY_PROFILES } from './profiles/afvFamily.ts';
import { SHERIDAN_PROFILES } from './profiles/sheridan.ts';
import { PUMA_S1_PROFILES } from './profiles/pumaS1.ts';
import { buildM6Linebacker } from './profiles/m6Linebacker.ts';
import { buildM3A2Bradley } from './profiles/m3a2Bradley.ts';
import { buildMarder2 } from './profiles/marder2.ts';
import { TYPE89_LIGHT_TIGER_PROFILES } from './profiles/type89LightTiger.ts';
import { LEOPARD_X_PROFILES } from './profiles/leopardX.ts';
import { T90_X_PROFILES } from './profiles/t90X.ts';
import { MERKAVA_X_PROFILES } from './profiles/merkavaX.ts';
import { K2_X_PROFILES } from './profiles/k2X.ts';
import { KF51_X_PROFILES } from './profiles/kf51X.ts';
import { T14_X_PROFILES } from './profiles/t14X.ts';
import { RUSSIA_152_PROFILES } from './profiles/russia152.ts';
import { KURGANETS_X_PROFILES } from './profiles/kurganetsX.ts';
import { T15_X_PROFILES } from './profiles/t15X.ts';
import { LEOPARD_A6_X_PROFILES } from './profiles/leopardA6X.ts';
import { LEOPARD_A6_UA_PROFILES } from './profiles/leopardA6Ua.ts';
import { K1A1_X_PROFILES } from './profiles/k1a1X.ts';
import { AMX30_X_PROFILES } from './profiles/amx30X.ts';
import { T62MV1_X_PROFILES } from './profiles/t62mv1X.ts';
import { T72B1987_X_PROFILES } from './profiles/t72b1987X.ts';
import { T80U_X_PROFILES } from './profiles/t80uX.ts';
import { T72B3_X_PROFILES } from './profiles/t72b3X.ts';
import { JPZE100_X_PROFILES } from './profiles/jagdpanzerE100X.ts';
import { TYPE10_X_PROFILES } from './profiles/type10X.ts';
import { TYPE90_X_PROFILES } from './profiles/type90X.ts';
import { CHRISTIAN2_PROFILES } from './profiles/christian2.ts';
import { LEOPARD2A3B4_PROFILES } from './profiles/leopard2a3B4.ts';
import { LEOPARD2A4_FAMILY_PROFILES } from './profiles/leopard2A4Family.ts';
import { DENMARK_PROFILES } from './profiles/denmark.ts';
import { BRAZIL_PROFILES } from './profiles/brazil.ts';
import { SOUTH_AFRICA_PROFILES } from './profiles/southAfrica.ts';
import { AUSTRALIA_PROFILES } from './profiles/australia.ts';
import { M41_PROFILES } from './profiles/m41.ts';
import { T95_PROFILES } from './profiles/t95.ts';
import { AMX40_X_PROFILES } from './profiles/amx40X.ts';
import { ARIETE_X_PROFILES } from './profiles/arieteX.ts';
import { STRV122_X_PROFILES } from './profiles/strv122X.ts';
import {T72B3M_X_PROFILES} from './profiles/t72b3mX.ts';
import {CHALLENGER1_X_PROFILES} from './profiles/challenger1X.ts';
import {T72BU_X_PROFILES} from './profiles/t72buX.ts';
import {CHIEFTAIN5_X_PROFILES} from './profiles/chieftain5X.ts';
import {T90_AW_X_PROFILES} from './profiles/t90AwX.ts';
import {T90_BURLAK_X_PROFILES} from './profiles/t90BurlakX.ts';
import {T90MS_X_PROFILES} from './profiles/t90msX.ts';
import { LECLERC_X_PROFILES } from './profiles/leclercX.ts';
import { LECLERC_CLASSIC_X_PROFILES } from './profiles/leclercClassicX.ts';
import { CHIEFTAIN10_X_PROFILES } from './profiles/chieftain10X.ts';
import { ARES_APC_X_PROFILES } from './profiles/aresApcX.ts';
import {
  createProfileBuilders,
  type VehicleProfileRecord,
} from './profileBuilderAdapter.ts';

// Preserve the historical Russia key order exactly while the builders live
// in family modules. Carousel/roster order is part of the pure-refactor law.
const RUSSIA_PROFILES: VehicleProfileRecord = {
  t90a_2004: T90_PROFILES.t90a_2004,
  t90_1992: T90_PROFILES.t90_1992,
  t90ms_2011: T90_PROFILES.t90ms_2011,
  t90a_burlak_proto: T90_PROFILES.t90a_burlak_proto,
  t55a: RUSSIA_RESIDUE_PROFILES.t55a,
  t62_1975: RUSSIA_RESIDUE_PROFILES.t62_1975,
  t64bv1: RUSSIA_RESIDUE_PROFILES.t64bv1,
  pt91m: T90_PROFILES.pt91m,
  t72b3m_2022: T72_PROFILES.t72b3m_2022,
  t72bu_1989: T72_PROFILES.t72bu_1989,
  t90sm_2013: T90_PROFILES.t90sm_2013,
  t90a_2006: T90_PROFILES.t90a_2006,
  t80: T80_PROFILES.t80,
  t80b: T80_PROFILES.t80b,
  t80bv: T80_PROFILES.t80bv,
  t90am: T90_PROFILES.t90am,
  t90m_proryv: T90_PROFILES.t90m_proryv,
  // China owns the redesigned Type 59 object, but its historical key position
  // remains in this Russia-order bridge.
  type59: CHINA_PROFILES.type59,
  t84: T80_PROFILES.t84,
  // 262: the true-T-64 T-64BV (t64KontaktFamily.ts), appended so every earlier key keeps its place
  t64bv: RUSSIA_RESIDUE_PROFILES.t64bv,
};

export const PROCEDURAL_PROFILES: VehicleProfileRecord = {
  ...TOS1A_TAGIL_PROFILES,
  ...GRIFFIN_VIPER_PROFILES,
  warrior_tes_h: { build: buildFv510MilanX },
  griffin50mm: { build: buildGriffin50X },
  ajax: { build: buildAjaxX },
  aft10: { build: buildAft10X },
  bmp3m_dragun125: { build: buildBmp3mDragun125X },
  k21: { build: buildK21X },
  type96b: { build: buildType96bX },
  kf41_lynx: { build: buildKf41LynxX },
  cv90_mk4: { build: buildCv90MkivX },
  cv90105_tml: { build: buildCv90105TmlX },
  sabra_mk2: { build: buildSabraMk2X },

  ...ARES_APC_X_PROFILES,
  ...CHIEFTAIN5_X_PROFILES,
  ...T90_AW_X_PROFILES,
  ...T90_BURLAK_X_PROFILES,
  ...T90MS_X_PROFILES,
  ...CHALLENGER1_X_PROFILES,
  ...T72BU_X_PROFILES,
  ...LEOPARD_A6_X_PROFILES,
  ...LEOPARD_A6_UA_PROFILES,
  ...K1A1_X_PROFILES,
  ...XK2_PROFILES,
  ...AMX30_X_PROFILES,
  ...T62MV1_X_PROFILES,
  ...T72B1987_X_PROFILES,
  ...T80U_X_PROFILES,
  ...T72B3_X_PROFILES,
  ...JPZE100_X_PROFILES,
  ...TYPE10_X_PROFILES,
  ...TYPE90_X_PROFILES,
  ...CHRISTIAN2_PROFILES,
  ...LEOPARD2A3B4_PROFILES,
  ...LEOPARD2A4_FAMILY_PROFILES,
  ...DENMARK_PROFILES,
  ...BRAZIL_PROFILES,
  ...SOUTH_AFRICA_PROFILES,
  ...AUSTRALIA_PROFILES,
  ...M41_PROFILES,
  ...T95_PROFILES,
  ...AMX40_X_PROFILES,
  ...ARIETE_X_PROFILES,
  ...STRV122_X_PROFILES,
  ...T72B3M_X_PROFILES,
  ...LECLERC_X_PROFILES,
  ...LECLERC_CLASSIC_X_PROFILES,
  ...CHIEFTAIN10_X_PROFILES,
  ...SOVIET_HEAVY_PROFILES,
  ...ABRAMS_PROFILES,
  ...Object.fromEntries(FLEET_GROUP_IDS.abramsSourceX.map((id) => [id, {build: buildAbramsX}])),
  ...RUSSIA_PROFILES,
  ...UK_PROFILES,
  ...CHALLENGER_PROFILES,
  ...LEOPARD_PROFILES,
  ...MERKAVA_PROFILES,
  ...PATTON_PROFILES,
  ...MISC_PROFILES,
  ...ITALY_PROFILES,
  ...UKRAINE_PROFILES,
  ...CHINA_PROFILES,
  ...CHINESE_FRONTLINE_PROFILES,
  ...OBJECT695_X_PROFILES,
  ...SWEDEN_PROFILES,
  ...CV90_PROFILES,
  puma_s1: { build: buildPumaS1X },
  amx10p: { build: buildAmx10p },
  amx10p_25: { build: buildAmx10p },
  dardo: { build: buildDardo },
  lrmv_lynx: { build: buildLrmvLynx },
  borsuk: { build: buildBorsuk },
  cv9040c: { build: buildCv9040CX },
  ua_cv9040c: { build: (P: Parameters<typeof buildCv9040CX>[0]) => buildCv9040CX(P, { ukrainian: true }) },
  type89: { build: buildType89X },

  ...SINO_SOVIET_CONCEPT_PROFILES,
  ...NATIONAL_MODERNIZATION_PROFILES,
  t72_rys: {build:buildT72Rys},
  ...POLAND_PROFILES,
  ...KOREA_PROFILES,
  ...JAPAN_PROFILES,
  ...AFV_FAMILY_PROFILES,
  ...SHERIDAN_PROFILES,
  ...PUMA_S1_PROFILES,
  m6_linebacker: { build: buildM6Linebacker },
  m3a2_bradley: { build: buildM3A2Bradley },
  marder2: { build: buildMarder2 },
  ...TYPE89_LIGHT_TIGER_PROFILES,
  ...LEOPARD_X_PROFILES,
  ...T90_X_PROFILES,
  ...MERKAVA_X_PROFILES,
  ...K2_X_PROFILES,
  ...KF51_X_PROFILES,
  ...T14_X_PROFILES,
  ...RUSSIA_152_PROFILES,
  ...KURGANETS_X_PROFILES,
  ...T15_X_PROFILES,
  // 268: the twin-cannon air-defence round
  ...GM352_AIR_DEFENSE_PROFILES,
  ...GEPARD_PROFILES,
  ...CHINESE_AIR_DEFENSE_PROFILES,
  // 269: the second air-defence round
  ...TYPE87_PROFILES,
  ...MARKSMAN_PROFILES,
  ...LVKV9040_PROFILES,
  ...K30_BIHO_PROFILES,
  ...LOARA_PROFILES,
  // 269: the M163 VADS
  ...M163_PROFILES,
};

export const PROFILED_BUILDERS = createProfileBuilders(PROCEDURAL_PROFILES, {
  buildProfile,
  buildDonorVariant,
});
