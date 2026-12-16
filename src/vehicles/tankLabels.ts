// Canonical public labels for the first-party fleet.
//
// Vehicle IDs are stable save/protocol keys. They are intentionally not used
// as display copy: the garage, generated assets and accessibility surfaces all
// consume this one label record instead of inventing their own punctuation or
// abbreviations.

import type { RuntimeValue } from '../runtimeTypes.ts';

interface TankLabelSpec {
  id?: RuntimeValue;
  name?: RuntimeValue;
}

interface TankLabelRecord {
  readonly id: string;
  readonly displayName: string;
  readonly shortName: string;
  readonly searchAliases: readonly string[];
  /** i18n key of a one-sentence note the Gallery adds to the vehicle's brief, or null. */
  readonly noteKey: string | null;
}

interface TankLabelOverride {
  displayName: string;
  shortName?: string;
  searchAliases?: readonly string[];
  noteKey?: string;
}

const LABEL_OVERRIDES: Readonly<Record<string, TankLabelOverride>> = Object.freeze({
  griffin50mm: { displayName: 'Griffin 50 mm', searchAliases: ['Griffin 50 mm X'] },
  ajax: { displayName: 'Ajax', searchAliases: ['Ajax X'] },
  sabra_mk2: { displayName: 'Sabra Mk 2', searchAliases: ['Sabra Mk 2 X'] },
  cv90105_tml: { displayName: 'CV90105 TML', searchAliases: ['CV90105 TML X'] },
  kf41_lynx: { displayName: 'KF41 Lynx', searchAliases: ['KF41 Lynx X'] },
  k21: { displayName: 'K21', searchAliases: ['K21 X'] },
  m551_sheridan: {
    displayName: 'M551 Sheridan', shortName: 'M551',
    searchAliases: ['Sheridan', 'M551 Shillelagh', 'US airborne light tank'],
  },
  m551a1_tts: {
    displayName: 'M551A1 TTS', shortName: 'M551A1 TTS',
    searchAliases: ['Sheridan TTS', 'M551A1', 'TTS Sheridan', 'advanced Sheridan'],
  },
  strv81: {
    displayName: 'Stridsvagn 81', shortName: 'Strv 81',
    searchAliases: ['Centurion Strv 81', 'Swedish Centurion'],
  },
  udes03: {
    displayName: 'UDES 03', shortName: 'UDES 03',
    searchAliases: ['UDES 03 Swedish tank destroyer', 'Swedish siege TD'],
  },
  strv103b: {
    displayName: 'Stridsvagn 103B', shortName: 'Strv 103B',
    searchAliases: ['S-Tank', 'S-Tank B'],
  },
  strv103a: {
    displayName: 'Stridsvagn 103A', shortName: 'Strv 103A',
    searchAliases: ['S-Tank A'],
  },
  // 274: the project's modern concept on the S-tank casemate (status 'concept', vehicleFacets.ts)
  strv103b_net: {
    displayName: 'Stridsvagn 103B (Netted)', shortName: 'Strv 103B (Netted)',
    searchAliases: ['S-Tank B netted', 'Strv 103B ghillie', 'Strv 103B camouflage net'],
  },
  // 274: the project's 152 mm concept on the S-tank casemate (status 'concept', vehicleFacets.ts)
  strv152: {
    displayName: 'Stridsvagn 152', shortName: 'Strv 152',
    searchAliases: ['Strv 152 concept', 'S-Tank 152', '152 mm S-Tank'],
  },
  strv103e: {
    displayName: 'Stridsvagn 103E', shortName: 'Strv 103E',
    searchAliases: ['S-Tank E', 'Strv 103E concept', 'Modernized S-Tank', 'Strv 103 Modernized'],
  },
  strv121: {
    displayName: 'Stridsvagn 121', shortName: 'Strv 121',
    searchAliases: ['Swedish Leopard 2', 'Strv 122A', 'Stridsvagn 122A'],
  },
  cv90: {
    displayName: 'CV90', shortName: 'CV90',
    searchAliases: ['Combat Vehicle 90', 'Stridsfordon 90', 'CV9040', 'Swedish IFV'],
  },
  cv90_mk4_concept: {
    displayName: 'CV90 Mk 4 Concept', shortName: 'CV90 Mk 4 Concept',
    searchAliases: ['CV90 Mk IV', 'CV90 Mark IV', 'CV90 MkIV', 'CV90 D-series'],
  },
  puma_s1: {displayName:'Puma S1',shortName:'Puma S1',searchAliases:['SPz Puma S1 X','RCT30 MELLS']},
  amx10p: {displayName:'AMX-10P',shortName:'AMX-10P',searchAliases:['AMX 10 P','Toucan II']},
  amx10p_25: {displayName:'AMX-10P 25',shortName:'AMX-10P 25',searchAliases:['AMX 10 P 25','Dragar']},
  dardo: {displayName:'Dardo',shortName:'Dardo',searchAliases:['VCC Dardo','HITFIST 25']},
  lrmv_lynx: {displayName:'LRMV Lynx',shortName:'LRMV Lynx',searchAliases:['Italian Lynx KF41','A2CS IFV','Lance 30']},
  borsuk: {displayName:'Borsuk',shortName:'Borsuk',searchAliases:['BWP Borsuk','ZSSW-30']},
  cv9040c: {displayName:'CV9040C',shortName:'CV9040C',searchAliases:['CV90 X','Stridsfordon 9040C']},
  ua_cv9040c: {displayName:'CV9040C (Ukraine)',shortName:'CV9040C UA',searchAliases:['Ukrainian CV90','CV90 Ukraine','CV9040 UA']},
  type89: {displayName:'Type 89',shortName:'Type 89',searchAliases:['Japanese Type 89 IFV X']},
  cv90_mk4: {
    displayName: 'CV90 Mk 4', shortName: 'CV90 Mk 4',
    searchAliases: ['CV90 Mk IV X', 'CV90 MkIV X', 'CV90 Mark 4 X'],
  },
  t72m1_jaguar: {
    displayName: 'T-72M1 Jaguar', shortName: 'T-72M1 Jaguar',
    searchAliases: ['T-72M1 Jaguar Poland', 'Jaguar MBT'],
  },
  pt91a_twardy: {
    displayName: 'PT-91A Twardy', shortName: 'PT-91A Twardy',
    searchAliases: ['PT-91 Twardy', 'Twardy MBT'],
  },
  pl01: {
    displayName: 'PL-01', shortName: 'PL-01',
    searchAliases: ['PL-01 Concept', 'Polish stealth tank'],
  },
  pl01_105: {
    displayName: 'PL-01 (105)', shortName: 'PL-01 105',
    searchAliases: ['PL-01 105 mm', 'Polish 105 autoloader'],
  },
  xk2_black_panther: {
    displayName: 'XK2 Black Panther', shortName: 'XK2',
    searchAliases: ['K2 Main Battle Tank', 'K2 MBT'],
  },
  k2_black_panther: {
    displayName: 'K2 Black Panther', shortName: 'K2',
    searchAliases: ['K2 Main Battle Tank', 'K2 MBT'],
  },
  kurganets25: {
    displayName: 'Kurganets-25', shortName: 'Kurganets-25',
    searchAliases: ['Kurganets 25', 'Object 693', 'Russian tracked IFV'],
  },
  t15_armata: {
    displayName: 'T-15 Armata', shortName: 'T-15',
    searchAliases: ['T-15', 'TBMP T-15', 'Object 149', 'Armata heavy IFV'],
  },
  k2b: {
    displayName: 'K2B', shortName: 'K2B',
    searchAliases: ['K2B Black Panther', 'Korean stealth K2'],
  },
  chieftain3: { displayName: 'Chieftain Mk 3' },
  challenger1_mk1: { displayName: 'Challenger 1 Mk 1' },
  challenger1_mk2: { displayName: 'Challenger 1 Mk 2' },
  // The fictional Challenger 1 developments take the numbers after the Challenger 1's FV4030/4 (the Shir 1 was /2, the
  // Shir 2 /3); no real vehicle carries FV4030/5 or /6 (the owner, 2026-10-28: "proper numerical or fv designations").
  challenger_x: { displayName: 'FV4030/5', searchAliases: ['Challenger X', 'FV 4030/5', 'Challenger 1 development'] },
  challenger_x_sleek: {
    displayName: 'FV4030/6', searchAliases: ['Challenger X Sleek', 'FV 4030/6', 'Challenger 1 development'],
  },
  fv4034: { displayName: 'FV4034', searchAliases: ['Challenger predecessor', 'FV 4034'] },
  challenger2e: { displayName: 'Challenger 2E', searchAliases: ['Enhanced Challenger 2', 'CR2E'] },
  ua_challenger2: {
    displayName: 'Challenger 2 (Ukraine)', shortName: 'Challenger 2 UA',
    searchAliases: ['Ukrainian Challenger 2', 'Ukraine Challenger 2'],
  },
  challenger3_td: {
    displayName: 'Challenger 3 TD', shortName: 'Challenger 3 TD',
    searchAliases: ['Challenger 3 Technology Demonstrator', 'Challenger 3 ATD', 'CR3 TD', 'RBSL demonstrator'],
  },
  challenger3_td_rws: {
    displayName: 'Challenger 3 TD (RWS)', shortName: 'Challenger 3 TD RWS',
    searchAliases: ['Challenger 3 TD remote weapon station', 'CR3 TD RWS', 'Challenger 3 TD field fit'],
  },
  challenger3: {
    displayName: 'Challenger 3', shortName: 'Challenger 3',
    searchAliases: ['Challenger 3X', 'CR3X', 'Challenger 3 X'],
  },
  fv510_milan: {
    displayName: 'FV510 Warrior MILAN', shortName: 'Warrior MILAN',
    searchAliases: ['FV510 MILAN', 'Warrior ATGM'],
  },
  // VEH-11 (2026-10-13): the Warrior MILAN X is its own Warrior type, the slat-caged Theatre Entry Standard (Herrick)
  // fit, and keeps the MILAN firing post the owner knows it by.
  warrior_tes_h: {
    displayName: 'Warrior TES(H)', shortName: 'Warrior TES(H)',
    searchAliases: ['Warrior MILAN X', 'Warrior MILAN', 'Warrior TES', 'Warrior Theatre Entry Standard', 'FV510 Warrior TES(H)'],
    noteKey: 'gallery.brief.note.warriorTesH',
  },
  // 2026-10-13: no two garage cards read "Type 90"; type90 keeps the plain name.
  // 2026-10-13: no vehicle keeps an "X" suffix (the 2026-09-15 naming ruling).
  type96b: { displayName: 'Type 96B', searchAliases: ['Type 96B X', 'ZTZ-96B'] },
  aft10: { displayName: 'AFT-10', searchAliases: ['AFT-10 X'] },
  bmp3m_dragun125: { displayName: 'BMP-3M Dragun 125', searchAliases: ['BMP-3M Dragun 125 X', 'Dragun 125'] },
  stb1: { displayName: 'STB-1', shortName: 'STB-1', searchAliases: ['STB 1 Japan'] },
  // owner 2026-10-25 ("change the type 90a and type 90 kyu maru into prototype-named vriants"): the procedural Type 90 is
  // the TK-X programme's second first-series prototype, named as the STB-1 names the Type 74's first: STC-2 (TK-X-0002,
  // June 1985) on the Japan Steel Works 120 mm smoothbore before the Rheinmetall gun of the 1986-88 second series. The
  // STC-1 (TK-X-0001, type90_kyumaru) left the fleet 2026-11-20 (owner: "remove the stc 1"); its saves resolve here
  // (tankIdAliases.ts schema 4).
  type90a: {
    displayName: 'STC-2', shortName: 'STC-2',
    searchAliases: ['TK-X-0002', 'Type 90 second prototype', 'Type 90A', 'Type 90 Kai'],
  },
  type10b: { displayName: 'Type 10B', shortName: 'Type 10B', searchAliases: ['Type 10 Kai'] },
  // 267 (owner 2026-10-31, "add a type 90 b esp with that awesome machine gun"): the Type 90 with the dozer kit and a
  // remote 12.7 mm station (type90bSpecs.ts)
  type90b: { displayName: 'Type 90 (B)', shortName: 'Type 90 (B)', searchAliases: ['Type 90B', 'Type 90 B', 'Type 90 dozer', 'Type 90 RWS', '90式戦車 ドーザ付'] },
  // 266: the Brazilian Army line
  osorio_p1: { displayName: 'EE-T1 Osório (105)', shortName: 'Osório 105', searchAliases: ['EE-T1 Osorio', 'Osorio P1', 'Osório P.1', 'Engesa Osorio 105', 'Brazilian tank'] },
  x1_pioneiro: { displayName: 'CCL X1 Pioneiro', shortName: 'X1 Pioneiro', searchAliases: ['X1', 'Pioneiro', 'Bernardini X1', 'X1A', 'Brazilian Stuart', 'MB-1'] },
  x1a2_carcara: { displayName: 'CCL X1A2 Carcará', shortName: 'X1A2 Carcará', searchAliases: ['X1A2', 'Carcara', 'Carcará', 'Bernardini X1A2', 'MB-2'] },
  tamoyo1: { displayName: 'MB-3 Tamoyo 1', shortName: 'Tamoyo 1', searchAliases: ['Tamoyo', 'Tamoyo I', 'Bernardini Tamoyo', 'X-30', 'XMB-3'] },
  tamoyo3: { displayName: 'MB-3 Tamoyo 3', shortName: 'Tamoyo 3', searchAliases: ['Tamoyo III', 'Tamoyo 105', 'Bernardini Tamoyo 3', 'XMB-3'] },
  osorio_p2: { displayName: 'EE-T1 Osório (120)', shortName: 'Osório 120', searchAliases: ['EE-T1 Osorio', 'EE-T2 Osorio', 'Osorio P2', 'Osório P.2', 'Al Fahd', 'Engesa Osorio 120'] },
  // the fictional Osório developments (owner 2026-10-30, Main's ruling the same day: the "concept" facet)
  ee_t3_osorio: { displayName: 'EE-T3 Osório', shortName: 'Osório T3', searchAliases: ['EE-T3 Osorio', 'Osorio T3', 'Osório modernised', 'Engesa Osorio tier IX'] },
  ee_t4_osorio: { displayName: 'EE-T4 Osório', shortName: 'Osório T4', searchAliases: ['EE-T4 Osorio', 'Osorio T4', 'Osório APS', 'Engesa Osorio 130'] },
  // owner 2026-10-22: "give this a unique name for a variannt instad of just 'dozer'" (開拓, land-clearing)
  christian2: { displayName: 'Christian II', searchAliases: ['Christian 2', 'Christian II MBT', 'Danish concept MBT'] },
  // 265: the Danish Army line
  leo1a3dk: { displayName: 'Leopard 1A3 DK', searchAliases: ['Leopard 1A3', 'Danish Leopard 1', 'Leopard 1 DK', 'Kampvogn Leopard 1'] },
  leo1a5dk: { displayName: 'Leopard 1A5 DK', searchAliases: ['Leopard 1A5DK', 'Danish Leopard 1A5', 'Leopard 1 A5 DK'] },
  leo2a5dk: { displayName: 'Leopard 2A5 DK', searchAliases: ['Leopard 2A5DK', 'Danish Leopard 2A5', 'Leopard 2 A5 DK'] },
  m41a3: { displayName: 'M41A3 Walker Bulldog', shortName: 'M41A3', searchAliases: ['M41', 'Walker Bulldog', 'M41A3', 'Little Bulldog'] },
  m41_bw: { displayName: 'M41 (Bundeswehr)', shortName: 'M41 BW', searchAliases: ['M41 Germany', 'Bundeswehr M41', 'M41A1 BW', 'Walker Bulldog Germany'] },
  m41_jgsdf: { displayName: 'M41 (JGSDF)', shortName: 'M41 JGSDF', searchAliases: ['M41 Japan', 'JGSDF M41', 'Walker Bulldog Japan'] },
  m41dk1: { displayName: 'M41 DK-1', searchAliases: ['M41DK1', 'M41 DK1', 'Walker Bulldog DK', 'Danish M41', 'M41 Walker Bulldog'] },
  leo2a7dk: { displayName: 'Leopard 2A7 DK', searchAliases: ['Leopard 2A7DK', 'Danish Leopard 2A7', 'Leopard 2 A7 DK', 'Leopard 2A7 Denmark'] },
  t95: { displayName: 'T95 (152 mm)', shortName: 'T95', searchAliases: ['T95', 'T28', 'T28 Super Heavy Tank', 'T95 GMC', 'T95 152', 'Doomturtle'] },
  t49: { displayName: 'T49', searchAliases: ['T49', 'T49 light tank', 'M41 Sheridan turret', 'Walker Bulldog 152'] },
  leo1a5dk1: { displayName: 'Leopard 1A5 DK-1', searchAliases: ['Leopard 1A5DK1', 'Leopard 1A5 DK1', 'Bøllebank', 'Bollebank', 'UN Leopard', 'Danish Leopard Bosnia'] },
  type10_dozer: { displayName: 'Type 10 Kaitaku', shortName: 'Type 10 Kaitaku', searchAliases: ['Kaitaku', 'Type 10 (Dozer)', 'Type 10 Dozer', 'Type 10 dozer blade', 'Type 10 dozer kit'] },
  leo1a2a1: { displayName: 'Leopard 1A2A1', searchAliases: ['Leopard 1', 'Leo 1', 'Leopard 1A2', 'Leopard 1 A2 A1', 'Leopard cast turret'] },
  // 262: the 2A3 OTCO, a fourth-batch 2A3 with the OTCO field modification (the owner, 2026-10-28; Main had shown it as
  // the 2A2 OTCO earlier in the release); the plain fourth-batch 2A3 is leo2a3_b4
  leo2a3: {
    displayName: 'Leopard 2A3 OTCO', shortName: 'Leopard 2A3 OTCO',
    searchAliases: ['Leopard 2A2 OTCO', 'Leopard 2A4 OTCO', '2A3 OTCO', '2A2 OTCO'],
  },
  leo2a3_b4: {
    displayName: 'Leopard 2A3', shortName: 'Leopard 2A3',
    searchAliases: ['Leopard 2A3 fourth batch', '2A3', 'Leopard 2A3 4. Los'],
  },
  leo2a4m_can: {
    displayName: 'Leopard 2A4M CAN', shortName: 'Leopard 2A4M CAN',
    searchAliases: ['Leopard 2A4M Canada', '2A4M CAN'],
  },
  leo2a4m: {
    displayName: 'Leopard 2A4M', shortName: 'Leopard 2A4M',
    searchAliases: ['Leopard 2A5/A5NL', 'A5NL', '2A4M'],
  },
  leo2a4_otco: {
    displayName: 'Leopard 2A4 OTCO', shortName: 'Leopard 2A4 OTCO',
    searchAliases: ['Leopard 2A6M', '2A4 OTCO'],
  },
  leo2a6_ua: {
    displayName: 'Leopard 2A6 UA', shortName: 'Leopard 2A6 UA',
    searchAliases: ['Ukrainian Leopard 2A6', 'Leopard 2A6 Ukraine', '2A6 UA'],
  },
  leo2_revolution_proto: {
    displayName: 'Leopard 2 Revolution Proto', shortName: 'Revolution Proto',
    searchAliases: ['Leopard 2 Revolution Prototype', 'Revolution Prototype'],
  },
  bmp3_rok: {
    displayName: 'BMP-3 (ROK)', shortName: 'BMP-3 ROK',
    searchAliases: ['South Korean BMP-3', 'ROK BMP-3'],
  },
  ua_m2a3_bradley: {
    displayName: 'M2A3 Bradley (Ukraine)', shortName: 'M2A3 Bradley UA',
    searchAliases: ['Ukrainian M2A3 Bradley', 'Ukraine Bradley'],
  },
  bmpt_terminator2: {
    displayName: 'BMPT Terminator 2', shortName: 'Terminator 2',
    searchAliases: ['BMPT-72', 'Terminator 2 AFV'],
  },
  bmpt_t90: {
    displayName: 'BMPT T-90', shortName: 'BMPT T-90',
    searchAliases: ['Terminator 3', 'BMPT-90', 'T-90 Terminator'],
  },
  // 267: the original Ob'yekt 199 "Ramka" (2009-2013, Kazakhstan's)
  bmpt_terminator: {
    displayName: 'BMPT Terminator', shortName: 'Terminator',
    searchAliases: ['BMPT', 'Object 199', "Ob'yekt 199", 'Ramka', 'Ramka-99', 'Terminator 1'],
  },
  bwp1: {
    displayName: 'BWP-1 (Bojowy Wóz Piechoty 1)', shortName: 'BWP-1',
    searchAliases: ['Bojowy Wóz Piechoty 1', 'BWP 1', 'Polish BMP-1', 'BMP-1 Poland'],
  },
  marder1a3: {
    displayName: 'Schützenpanzer Marder 1A3', shortName: 'Marder 1A3',
    searchAliases: ['SPz Marder 1A3', 'Schützenpanzer Marder'],
  },
  m3a3_bradley: {
    displayName: 'M3A3 Bradley CFV', shortName: 'M3A3 Bradley',
    searchAliases: ['M3A3 Cavalry Fighting Vehicle', 'Bradley CFV'],
  },
  bmp3: {
    displayName: 'BMP-3', shortName: 'BMP-3',
    searchAliases: ['BMP-3 IFV', 'Russian BMP-3'],
  },
  upior: {
    displayName: 'Upiór IFV', shortName: 'Upiór',
    searchAliases: ['Upior concept IFV', 'Upiór'],
  },
  spz_puma: {
    displayName: 'Schützenpanzer Puma', shortName: 'Puma',
    searchAliases: ['SPz Puma', 'Puma IFV'],
  },
  m6_linebacker: {displayName:'M6 Linebacker',shortName:'M6 Linebacker',searchAliases:['Linebacker modernization','Bradley air defense concept']},
  // 268: the twin-cannon air-defence round
  tunguska_m: {
    displayName: '2K22M Tunguska-M', shortName: 'Tunguska-M',
    searchAliases: ['Tunguska', '2S6M', '2K22M', '2K22 Tunguska', 'SA-19 Grison', 'Тунгуска-М'],
  },
  pantsir_s1: {
    displayName: 'Pantsir-S1 (tracked)', shortName: 'Pantsir-S1',
    searchAliases: ['Pantsir', 'Pantsir S1', '96K6', 'Pantsir-S1 GM-352M1E', 'tracked Pantsir', 'SA-22 Greyhound', 'Панцирь-С1'],
  },
  gepard_1a2: {
    displayName: 'Flakpanzer Gepard 1A2', shortName: 'Gepard 1A2',
    searchAliases: ['Gepard', 'Flakpanzer Gepard', 'Flugabwehrkanonenpanzer Gepard', 'FlakPz Gepard', 'Gepard SPAAG'],
  },
  pgz95: {
    displayName: 'PGZ-95', shortName: 'PGZ-95',
    searchAliases: ['PGZ95', 'Type 95 SPAAA', 'Type 95 SPAAG', 'Type 95 self-propelled anti-aircraft gun', '95式自行高炮'],
  },
  pgz09: {
    displayName: 'PGZ-09', shortName: 'PGZ-09',
    searchAliases: ['PGZ09', 'Type 09 SPAAA', 'Type 09 SPAAG', 'Type 09 self-propelled anti-aircraft gun', '09式自行高炮'],
  },
  // 269: the second air-defence round
  type87_aw: {
    displayName: 'Type 87 Self-Propelled Anti-Aircraft Gun', shortName: 'Type 87',
    searchAliases: ['Type 87 SPAAG', 'Type 87 AW', '87AW', 'Type 87 self-propelled anti-aircraft gun', '87式自走高射機関砲'],
  },
  marksman_t55: {
    displayName: 'Marksman (T-55)', shortName: 'Marksman T-55',
    searchAliases: ['Marksman', 'UK Marksman', 'Marconi Marksman', 'T-55 Marksman', 'T-55AM Marksman', 'ItPsv 90',
      'ItPsv 90 Marksman'],
  },
  itpsv_leopard2: {
    displayName: 'ItPsv Leopard 2 (Leopard 2 Marksman)', shortName: 'ItPsv Leopard 2',
    searchAliases: ['Leopard 2 Marksman', 'Leopard 2A4 Marksman', 'ItPsv Leopard', 'Finnish Leopard 2 Marksman',
      'Ilmatorjuntapanssarivaunu Leopard 2'],
  },
  lvkv9040: {
    displayName: 'Lvkv 9040', shortName: 'Lvkv 9040',
    searchAliases: ['Lvkv 90', 'Lvkv9040', 'Luftvärnskanonvagn 9040', 'Luftvarnskanonvagn 90', 'CV9040 AAV',
      'CV90 anti-aircraft'],
  },
  k30_biho: {
    displayName: 'K30 Biho', shortName: 'K30 Biho',
    searchAliases: ['Biho', 'K-30', 'K30', 'K30 SPAAG', 'Flying Tiger', 'K30 비호'],
  },
  pza_loara: {
    displayName: 'PZA Loara', shortName: 'PZA Loara',
    searchAliases: ['Loara', 'Loara-A', 'PZA Loara-A', 'Przeciwlotniczy Zestaw Artyleryjski Loara'],
  },
  // 269: the M163 VADS
  m163_vads: {
    displayName: 'M163 VADS', shortName: 'M163',
    searchAliases: ['M163', 'M163A1', 'VADS', 'Vulcan Air Defense System', 'M163 Vulcan', 'M741', 'M168 Vulcan', 'Vulcan SPAAG'],
  },
  m3a2_bradley: {
    displayName: 'M3A2 Bradley', shortName: 'M3A2 Bradley',
    searchAliases: ['M3A2 ODS', 'M3A2 Cavalry Fighting Vehicle', 'Bradley CFV'],
  },
  marder2: {displayName:'Marder 2',shortName:'Marder 2',searchAliases:['Marder 2 VT 001','TS503']},
  spz_wotan: {
    displayName: 'SPz Wotan', shortName: 'SPz Wotan',
    searchAliases: ['SPz Puma S1', 'Former Puma S1 upgrade'],
  },
  raiju_ifv: {
    displayName: 'Raijū IFV', shortName: 'Raijū',
    searchAliases: ['Type 89 Light Tiger IFV', 'Type 89 LT', 'JGSDF Light Tiger'],
  },
  ares_apc: {
    displayName: 'Ares APC', shortName: 'Ares',
    searchAliases: ['ARES APC', 'Ajax Ares', 'Ajax-family APC', 'British Ares'],
  },
  ztz99_longwei: {
    displayName: 'ZTZ-99 Longwei', shortName: 'Longwei',
    searchAliases: ['ZTZ-99A (Type 99A)', 'Type 99A (ZTZ-99A)', 'Type 99A', 'Longwei original concept'],
  },
  vt4a1: {
    displayName: 'VT-4A1', shortName: 'VT-4A1',
    searchAliases: ['VT4A1', 'VT-4 A1', 'Chinese export main battle tank'],
  },
  ztz85_iii: {
    displayName: 'ZTZ-85-III', shortName: 'ZTZ-85-III',
    searchAliases: ['Type 85-III', 'Type 85 III'],
  },
  ztz99a2: {
    displayName: 'ZTZ-99A2', shortName: 'ZTZ-99A2',
    searchAliases: ['Type 99A2', 'ZTZ 99A2'],
  },
  ztz99a2_qinglong: {
    displayName: 'ZTZ-99A2 Qinglong', shortName: 'Qinglong',
    searchAliases: ['Qinglong', 'Azure Dragon', '青龙', 'Longwei turret on the ZTZ-99A2'],
  },
  vt4a1_baihu: {
    displayName: 'VT-4A1 Baihu', shortName: 'Baihu',
    searchAliases: ['Baihu', 'White Tiger', '白虎', 'Longwei turret on the VT-4A1'],
  },
  t72b3_zhuque: {
    displayName: 'T-72B3 Zhuque', shortName: 'Zhuque',
    searchAliases: ['Zhuque', 'Vermilion Bird', '朱雀', 'Longwei turret on the Qilin hull'],
  },
  t72b3m_xuanwu: {
    displayName: 'T-72B3M Xuanwu', shortName: 'Xuanwu',
    searchAliases: ['Xuanwu', 'Black Tortoise', '玄武', 'Longwei turret on the Kunlun hull'],
  },
  ztz99a: {
    displayName: 'ZTZ-99A', shortName: 'ZTZ-99A',
    searchAliases: ['Type 99A2 Prototype', 'ZTZ 99A2 Prototype', '99A2-P'],
  },
  type100: {
    displayName: 'Type 100 IFV', shortName: 'Type 100 IFV',
    searchAliases: ['Type 100 support vehicle', 'ZBD-100', 'PLA next-generation IFV', '100式支援战车'],
  },
  ztz100: {
    displayName: 'ZTZ-100', shortName: 'ZTZ-100',
    searchAliases: ['Type 100', 'Type 100 main battle tank', 'ZTZ-20 pre-production', 'ZTZ-20 prototype', '100式坦克'],
  },
  ztz20_prototype: {
    displayName: 'ZTZ-20 Prototype', shortName: 'ZTZ-20 Proto',
    searchAliases: ['ZTZ-20 prototype', 'ZTZ 20 prototype', 'ZTZ-20 testbed', '20式坦克 原型车'],
  },
  ztz20: {
    displayName: 'ZTZ-20', shortName: 'ZTZ-20',
    searchAliases: ['ZTZ 20', 'Type 20', 'PLA next-generation tank', 'ZTZ-100 production', '20式坦克'],
  },
  ztz100_prototype: {
    displayName: 'ZTZ-100 Prototype', shortName: 'ZTZ-100 Proto',
    searchAliases: ['ZTZ-100 original', 'ZTZ-100 prototype', 'Type 100 prototype'],
  },
  object695: {
    displayName: 'Object 695', shortName: 'Object 695',
    searchAliases: ['Object 695 IFV', 'Kurganets', 'Kurganets-25 variant', 'Epokha', 'B-11', 'Объект 695'],
  },
  m1a1ha: { displayName: 'M1A1 Abrams HA' },
  m1a1_abrams_fep: { displayName: 'M1A1 Abrams FEP' },
  m1a3: {
    displayName: 'M1E3 Abrams', shortName: 'M1E3 Abrams',
    searchAliases: ['M1E3', 'M1A3 Abrams', 'M1A3 Abrams concept', 'Next-generation Abrams'],
  },
  kf51_u: { displayName: 'KF51-U', shortName: 'KF51-U', searchAliases: ['KF51B Panther'] },
  merkava1b: { displayName: 'Merkava Mk 1B' },
  merkava2b: { displayName: 'Merkava Mk 2B' },
  merkava2d: { displayName: 'Merkava Mk 2D' },
  merkava3c: { displayName: 'Merkava Mk 3C' },
  merkava3_baz: { displayName: 'Merkava Mk 3 Baz' },
  merkava4b: { displayName: 'Merkava Mk 4B' },
  vickers_mk1: { displayName: 'Vickers MBT Mk 1' },
  centurion3: { displayName: 'Centurion Mk 3' },
  centurion5_2: { displayName: 'Centurion Mk 5/2' },
  centurion5_2dk: { displayName: 'Centurion Mk 5/2 DK', searchAliases: ['Centurion DK', 'Danish Centurion', 'Centurion Mk V/2 DK', 'Centurion Mk 5/2 Denmark'] },
  // release 266: the M48s drawn on the M48A5's castings
  m48a3_patton: { displayName: 'M48A3 Patton', searchAliases: ['M48A3', 'Patton III', 'Vietnam Patton'] },
  magach3: { displayName: 'Magach 3', searchAliases: ['Magach', "Magach 3 Blazer", 'IDF M48', 'Israeli Patton'] },
  // release 267: the IDF's M60s
  magach6b: { displayName: 'Magach 6B', searchAliases: ['Magach 6', 'Magach 6B Blazer', 'IDF M60A1', 'Israeli M60'] },
  magach7c: { displayName: 'Magach 7C', searchAliases: ['Magach 7', 'Magach 7C', 'IDF M60 passive armour'] },
  m48a2ga2: {
    displayName: 'Kpz M48A2GA2', shortName: 'M48A2GA2',
    searchAliases: ['M48A2GA2', 'Kampfpanzer M48A2GA2', 'M48A2G A2', 'Bundeswehr M48'],
  },
  m48_super: { displayName: 'M48 Super', searchAliases: ['Rheinmetall M48 Super', 'M48A2 Super', 'German M48 upgrade'] },
  centurion13: { displayName: 'Centurion Mk 13', searchAliases: ['Centurion Mk.13', 'Centurion searchlight', 'Centurion IR'] },
  shot_kal: { displayName: "Sho't Kal", searchAliases: ['Shot Kal', "Sho't", 'Shot', "Centurion Sho't", 'IDF Centurion'] },
  strv105: { displayName: 'Strv 105', searchAliases: ['Stridsvagn 105', 'Strv 104', 'Swedish Centurion'] },
  semel: { displayName: 'Semel', searchAliases: ['Centurion Semel', 'Centurion Mk 5A', 'Skokiaan', 'South African Centurion', 'SADF'] },
  olifant_mk1: { displayName: 'Olifant Mk 1', searchAliases: ['Olifant', 'Olifant Mk1', 'Olifant Mk.1', 'South African Centurion', 'SADF'] },
  olifant_mk1a: { displayName: 'Olifant Mk 1A', searchAliases: ['Olifant', 'Olifant Mk1A', 'Olifant Mk.1A', 'Olifant GT3', 'SADF'] },
  // release 285: the round cast builds kept (Kevin's names)
  skokiaan: { displayName: 'Skokiaan', searchAliases: ['Skokiaan', 'Olifant', 'Olifant Mk 1 cast turret', 'South African Centurion', 'SADF'] },
  olifant_mk1a_cast: { displayName: 'Olifant Mk 1A (cast turret)', shortName: 'Olifant Mk 1A (cast)', searchAliases: ['Olifant', 'Olifant Mk1A cast', 'Olifant Mk 1A cast turret', 'Olifant GT3', 'SADF'] },
  olifant_mk1b: { displayName: 'Olifant Mk 1B', searchAliases: ['Olifant', 'Olifant Mk1B', 'Olifant Mk.1B', 'Olifant GT3B', 'SADF'] },
  olifant_mk1b_optimum: { displayName: 'Olifant Mk 1B Optimum', searchAliases: ['Olifant', 'Optimum', 'Olifant Optimum', 'Olifant Mk1B Optimum', 'Olifant GT-8', 'SANDF'] },
  olifant_optimum_2: { displayName: 'Olifant Optimum 2', searchAliases: ['Olifant', 'Optimum 2', 'Olifant Optimum II', 'Olifant 120', 'SANDF'] },
  ttd: { displayName: 'Olifant TTD', shortName: 'TTD', searchAliases: ['TTD', 'Tank Technology Demonstrator', 'Project Loggim', 'Loggim', 'South African MBT prototype'] },
  // south-africa-modern-285: the TTD's production standard (120 mm GT6) and its 140 mm step, both paper
  ttd_120: { displayName: 'Olifant TTD 120', shortName: 'TTD 120', searchAliases: ['TTD 120', 'TTD', 'GT6', 'GT-6', 'Project Loggim', 'Loggim', 'South African 120 mm tank'] },
  ttd_140: { displayName: 'Olifant TTD 140', shortName: 'TTD 140', searchAliases: ['TTD 140', 'TTD', 'GT6 140', 'GT-6 140 mm', 'Project Loggim', 'Loggim', 'South African 140 mm tank'] },
  olifant_mk2_gt9: { displayName: 'Olifant Mk 2 GT-9', shortName: 'Olifant GT-9', searchAliases: ['Olifant', 'GT-9', 'GT9', 'Olifant Mk 2 GT9', 'Olifant 120', 'South African 120 mm', 'SANDF'] },
  olifant_mk2: { displayName: 'Olifant Mk 2', searchAliases: ['Olifant', 'Olifant Mk2', 'Olifant Mk.2', 'South African Centurion', 'SANDF'] },
  redback: { displayName: 'AS21 Redback', shortName: 'Redback', searchAliases: ['Redback', 'AS21', 'Hanwha Redback', 'LAND 400 IFV', 'K21 Redback'] },
  redback_uk_40: { displayName: 'AS21 Redback CT40', shortName: 'Redback CT40', searchAliases: ['Redback 40 mm', 'Redback UK', 'AS21 CT40', 'Hanwha Lockheed Martin Redback', 'WCSP turret Redback', 'Redback 40'] },
  m1a1_aim_sa_aus: { displayName: 'M1A1 AIM SA', shortName: 'M1A1 SA', searchAliases: ['Australian Abrams', 'M1A1 AIM SA', 'M1A1 SA', 'Abrams Australia'] },
  m1a2_sepv3_aus: { displayName: 'M1A2 SEPv3 (Aus)', shortName: 'M1A2 SEPv3', searchAliases: ['Australian M1A2', 'M1A2C Australia', 'Abrams SEPv3 Australia', 'LAND 907'] },
  leopard_as1: { displayName: 'Leopard AS1', searchAliases: ['Leopard 1 AS1', 'Australian Leopard', 'Leopard AS-1', 'RAAC Leopard'] },
  m113a1_fsv: { displayName: 'M113A1 FSV', searchAliases: ['M113 FSV', 'Fire Support Vehicle', 'M113 Saladin', 'Saladin turret M113', 'RAAC'] },
  m113a1_mrv: { displayName: 'M113A1 MRV', searchAliases: ['M113 MRV', 'Medium Reconnaissance Vehicle', 'M113 Scorpion', 'Scorpion turret M113', 'RAAC'] },
  m113as4: { displayName: 'M113AS4', searchAliases: ['M113 AS4', 'M113AS4 APC', 'Australian M113', 'Tenix turret'] },
  m113a3: { displayName: 'M113A3', searchAliases: ['M113 A3', 'M113A3 APC', 'US M113', 'ACAV shield'] },
  centurion5_1_aus: { displayName: 'Centurion Mk 5/1 (Aust)', searchAliases: ['Centurion Mk 5/1', 'Centurion Mk 5/1 RAAC', 'Australian Centurion', 'RAAC Centurion', 'Centurion Vietnam'] },
  centurion5_avre: { displayName: 'Centurion Mk 5 AVRE', searchAliases: ['Centurion AVRE', 'AVRE 165', 'FV4003', 'Centurion dozer'] },
  cv9035dk: { displayName: 'CV9035 DK', searchAliases: ['CV9035DK', 'CV90 Denmark', 'Danish CV90', 'CV90 MkIII DK'] },
  carro45t: { displayName: 'Carro 45t', searchAliases: ['Carro da Combattimento 45t'] },
  c1_ariete_preserie: { displayName: 'C1 Ariete Preserie', shortName: 'Ariete Preserie' },
  c1_ariete_proto_serie1: { displayName: 'C1 Ariete Prototype (Serie 1)', shortName: 'C1 Prototype S1' },
  c2_ariete_proto: { displayName: 'C2 Ariete Prototype', shortName: 'C2 Prototype' },
  c1_ariete: { displayName: 'C1 Ariete', shortName: 'C1 Ariete' },
  c2_ariete: { displayName: 'C2 Ariete', shortName: 'C2 Ariete' },
  // owner 2026-10-22: the Ukrainian Army's 2017 T-64BV modernisation (T-64BV zrazka 2017 roku); "Donbas" was the
  // kitbash source's label. The id stays.
  t64bv_donbas: { displayName: 'T-64BV mod. 2017', shortName: 'T-64BV mod. 2017', searchAliases: ['T-64BV Donbas'] },
  t64bm1m: { displayName: 'T-64BM1M', shortName: 'T-64BM1M', searchAliases: ['T-64B1M', 'T-64BV-1M'] },
  t64bv: { displayName: 'T-64BV', shortName: 'T-64BV' },
  t64b1v_2022: { displayName: 'T-64B1V mod. 2022', shortName: 'T-64B1V mod. 2022', searchAliases: ['T-64BV mod. 2022'] },
  pt64_tur: { displayName: 'PT-64 Tur', shortName: 'PT-64 Tur', searchAliases: ['T-64 Tur', 'Polish T-64'] },
  ua_t80bv: { displayName: 'T-80BV (Ukraine)', shortName: 'T-80BV UA' },
  t80u_kursk: { displayName: 'T-80U Kursk', shortName: 'T-80U Kursk' },
  // Release 262 (owner 2026-10-27: "make the existing ones into lower tier tanks with new names / prototype names"): the
  // two older Oplot builds take the names of what they are. t84 (an angular welded turret with integrated cheek ERA and
  // its smoke banks moved to the turret rear, on a T-72-pattern chassis) is the 1992-95 T-84 prototype, Object 478DU2;
  // t84bm_oplot_m (the welded Duplet turret before the armoured bustle compartment, in its wartime field kit) is the
  // 2000 serial T-84U Oplot, Object 478DU9. The new T-84BM Oplot-M (478DU9-1) and Oplot-T (478DU9-T) are bm_oplot_m and
  // bm_oplot_t. The ids stay: saves, rooms, replays and the Gallery key on them.
  // release 269: the 152 mm line
  object292: { displayName: 'Object 292', shortName: 'Obj. 292', searchAliases: ['Obiekt 292', 'Объект 292', 'T-80 152', 'LP-83'] },
  object477_molot: { displayName: 'Object 477 Molot', shortName: 'Molot', searchAliases: ['Object 477A', 'Obyekt 477', 'Boxer', 'Hammer', 'Объект 477', 'Молот'] },
  object195: { displayName: 'Object 195', shortName: 'Obj. 195', searchAliases: ['T-95', 'Obyekt 195', 'Объект 195', 'Sovershenstvovanie-88'] },
  t14_152: { displayName: 'T-14 152', shortName: 'T-14 152', searchAliases: ['T-14 Armata 152', 'Armata 152 mm', 'T-14 2A83'] },
  t84: {
    displayName: 'Object 478DU2', shortName: 'Object 478DU2',
    searchAliases: ['T-84', 'T-84 prototype', 'T-84 Oplot', 'Obyekt 478DU2', 'Ob. 478DU2'],
  },
  t84bm_oplot_m: {
    displayName: 'T-84U Oplot', shortName: 'T-84U Oplot',
    searchAliases: ['Object 478DU9', 'BM Oplot (2000)', 'T-84 Oplot (2000)', 'Obyekt 478DU9'],
  },
  bm_oplot_m: {
    displayName: 'T-84BM Oplot-M', shortName: 'Oplot-M',
    searchAliases: ['BM Oplot-M', 'BM Oplot', 'Object 478DU9-1', 'Oplot M'],
  },
  bm_oplot_t: {
    displayName: 'T-84BM Oplot-T', shortName: 'Oplot-T',
    searchAliases: ['BM Oplot-T', 'Object 478DU9-T', 'Oplot T', 'Royal Thai Army Oplot', 'Thai Oplot'],
  },
  // Release 262 (owner 2026-10-28): the Polish concept on the Oplot-M's base (Orzeł, "eagle")
  pt84_orzel: {
    displayName: 'PT-84 Orzeł', shortName: 'PT-84 Orzeł',
    searchAliases: ['PT-84 Orzel', 'Polish Oplot', 'Oplot PL', 'Orzel', 'T-84 Poland'],
  },
  // the light hunter (Sokół, "falcon") and the assault tank (Żbik, "wildcat") on the same base
  pt84_sokol: {
    displayName: 'PT-84 Sokół', shortName: 'PT-84 Sokół',
    searchAliases: ['PT-84 Sokol', 'Sokol', 'Polish Oplot hunter', 'PT-84 mast'],
  },
  pt84_zbik: {
    displayName: 'PT-84 Żbik', shortName: 'PT-84 Żbik',
    searchAliases: ['PT-84 Zbik', 'Zbik', 'Polish Oplot assault', 'PT-84 dozer'],
  },
  ua_m1a1: { displayName: 'M1A1 SA (Ukraine)', shortName: 'M1A1 SA UA', searchAliases: ['M1A1 Abrams UA', 'M1A1 Abrams (Ukraine)'] },
});

function cleanDisplayName(value: RuntimeValue): string {
  return String(value || '')
    .replace(/\bMk\.(?=\s*\d)/g, 'Mk')
    .replace(/\s+/g, ' ')
    .trim();
}

function humanizeId(id: RuntimeValue): string {
  return String(id || '').replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
}

function uniqueStrings(values: readonly RuntimeValue[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const value of values) {
    const text = String(value || '').trim();
    const key = text.toLocaleLowerCase('en-US');
    if (!text || seen.has(key)) continue;
    seen.add(key);
    out.push(text);
  }
  return out;
}

export function tankLabelRecord(spec: TankLabelSpec | null | undefined): TankLabelRecord {
  const id = String(spec?.id || '');
  const override = LABEL_OVERRIDES[id] || {};
  const originalName = cleanDisplayName(spec?.name || humanizeId(id));
  const displayName = cleanDisplayName(override.displayName || originalName);
  const shortName = cleanDisplayName(override.shortName || displayName);
  const searchAliases = uniqueStrings([
    displayName,
    shortName,
    originalName,
    id,
    humanizeId(id),
    ...(override.searchAliases || []),
  ]);
  return Object.freeze({
    id,
    displayName,
    shortName,
    searchAliases: Object.freeze(searchAliases),
    noteKey: override.noteKey ?? null,
  });
}

export function tankDisplayName(spec: TankLabelSpec | null | undefined): string {
  return tankLabelRecord(spec).displayName;
}
