import {NATIONAL_LEGACY_IDS} from './nationalLegacyConfig.ts';
import {NATIONAL_MODERNIZATION_CONFIG} from './nationalModernizationConfig.ts';
// Published/internal-layout metadata for every playable vehicle. This is the
// presentation and topology source of truth shared by combat anatomy, Gallery
// diagnostics and the kill cam. Exact armour envelopes remain geometry-derived
// in combatAnatomyCalibrations.ts; classified dimensions are never invented.

interface InternalLayoutSource {
  readonly title: string;
  readonly url: string;
  readonly kind: string;
}

export interface InternalCrewStation {
  readonly role: string;
  readonly frame: 'hull' | 'turret';
  readonly station: string;
}

export interface InternalSystemPlacement {
  readonly placement: string;
  readonly form: string;
}

interface InternalSystems {
  readonly engine: InternalSystemPlacement;
  readonly transmission: InternalSystemPlacement;
  readonly optics: InternalSystemPlacement;
  readonly ammoRack: InternalSystemPlacement;
  readonly autoloader: InternalSystemPlacement | null;
  readonly feedSystem: InternalSystemPlacement | null;
  readonly missileRack: InternalSystemPlacement | null;
}

type InternalCrewTuple = readonly [
  role: string,
  frame: InternalCrewStation['frame'],
  station: string,
];

export const INTERNAL_LAYOUT_SOURCES = Object.freeze({
  // 266: the Engesa EE-T1 Osório (Forças Terrestres 2015: the driver front left, the commander and gunner on the turret's
  // right, the loader on its left; 12 rounds in the bustle magazine behind a sliding armoured door, 28-33 in the hull front)
  // 266: the Bernardini MB-3 Tamoyo (Tanks Encyclopedia after Bastos: the crew positions, the bustle's ammunition stowage)
  bernardiniTamoyo: Object.freeze({ title: 'Tanks Encyclopedia, "MB-3 Tamoyo 1" and "MB-3 Tamoyo 3", after E. C. S. Bastos',
    url: 'https://tanks-encyclopedia.com/tamoyo-1/', kind: 'operator-history' }),
  // ttd-275: the Olifant TTD (Tanks Encyclopedia: the driver front right under a single-piece hatch, the commander's
  // sunken cupola and the gunner on the turret's right, the loader on its left; 6 rounds in the turret basket, 16 in a
  // rotating carousel, 32 in racks left of the driver; blow-off panels in the bustle)
  tanksEncyclopediaTtd: Object.freeze({ title: 'Tanks Encyclopedia, "Tank Technology Demonstrator (TTD)" (2019), D. Venter',
    url: 'https://tanks-encyclopedia.com/modern/south-africa/tank-technology-demonstrator/', kind: 'operator-history' }),
  engesaOsorio: Object.freeze({ title: 'Forças Terrestres, "Engesa EE-T1 Osório" (2015), after Engesa and E. C. S. Bastos',
    url: 'https://www.forte.jor.br/2015/12/27/engesa-ee-t1-osorio/', kind: 'operator-history' }),
  ownerNationalModernization: Object.freeze({title:'Owner-approved national modernization concepts, 2026-10-01',url:'https://github.com/Kevin-Liu-01/Claude-of-Tanks/blob/main/docs/references/concepts/national-modernization-20261001.json',kind:'owner-authored-concept'}),
  amx10pHandbook: Object.freeze({ title: 'USMC MCIA Qatar and Singapore country handbooks: AMX-10P',
    url: 'https://info.publicintelligence.net/MCIA-QatarHandbook.pdf', kind: 'military-handbook' }),
  amx10pDragarStudy: Object.freeze({ title: 'AMX-10P 25 Dragar configuration and original photographic study',
    url: 'https://kementah.blogspot.com/2020/04/circuit-breaker-day-24-pix-singapore.html', kind: 'original-photography' }),
  bwp1Rcws30Photos: Object.freeze({ title: 'MSPO 2004: BWP-1 carrying the Rafael RCWS-30 unmanned station (Pibwl)',
    url: 'https://commons.wikimedia.org/wiki/File:MSPO2004_PICT0105_BWP1_RCWS30.JPG', kind: 'original-photography' }),
  ownerViper: Object.freeze({ title: 'Owner-directed modern American missile carrier, 2026-09-21',
    url: 'https://github.com/Kevin-Liu-01/Claude-of-Tanks/blob/main/docs/references/tanks/griffin_viper.md',
    kind: 'owner-authored-concept' }),
  ownerTosTagil: Object.freeze({
    title: 'Owner-directed TOS-1A launcher on T-90MS Tagil chassis, 2026-09-20',
    url: 'https://github.com/Kevin-Liu-01/Claude-of-Tanks/blob/main/docs/references/tanks/tos1a_tagil.md',
    kind: 'owner-authored-concept',
  }),
  ownerChineseIfv: Object.freeze({
    title: 'Owner-authored Type 100 IFV redesign, 2026-09-19',
    url: 'https://github.com/Kevin-Liu-01/Claude-of-Tanks/blob/main/docs/references/concepts/type100-ifv-20260919.json',
    kind: 'owner-authored-concept',
  }),
  ztz100SourceStudy: Object.freeze({
    title: 'Owner-supplied ZTZ-100 exterior study: measured unmanned turret over a sub-10 cm floor, bustle autoloader',
    url: 'https://github.com/Kevin-Liu-01/Claude-of-Tanks/blob/main/docs/references/tanks/ztz100_x.md',
    kind: 'owner-supplied-source-study',
  }),
  ownerZtz20Family: Object.freeze({
    title: 'Owner-authored ZTZ-20 family (ZTZ-20, pre-production ZTZ-100, ZTZ-100 Prototype testbed), 2026-10-27',
    url: 'https://github.com/Kevin-Liu-01/Claude-of-Tanks/blob/main/docs/references/concepts/ztz20-family-20261027.json',
    kind: 'owner-authored-concept',
  }),
  ownerMissileConcepts: Object.freeze({
    title: 'Owner-authored ZTZ-100 Prototype and Object 695 missile turret designs, 2026-09-19',
    url: 'https://github.com/Kevin-Liu-01/Claude-of-Tanks/blob/main/docs/references/concepts/missile-turrets-20260919.json',
    kind: 'owner-authored-concept',
  }),
  bundeswehrLeopard: Object.freeze({
    title: 'Bundeswehr — Leopard 2 anatomy and equipment',
    url: 'https://www.bundeswehr.de/de/meldungen/64-tonnen-kampfkraft-leopard-2-bundeswehr-5569556',
    kind: 'operator',
  }),
  bundeswehrLeopardVersions: Object.freeze({
    title: 'Bundeswehr — Leopard variants',
    url: 'https://www.bundeswehr.de/de/ausruestung-technik-bundeswehr/kampfpanzer-leopard-versionen-bundeswehr',
    kind: 'operator',
  }),
  usArmySystems: Object.freeze({
    title: 'U.S. Army Weapon Systems Handbook 2020–2021',
    url: 'https://www.army.mil/e2/downloads/rv7/2020-2021_Weapon_Systems_Handbook.pdf',
    kind: 'operator',
  }),
  usArmyAbramsAmmo: Object.freeze({
    title: 'U.S. Army Armor — Abrams ammunition stowage',
    url: 'https://www.benning.army.mil/Armor/eARMOR/content/issues/2005/SEP_OCT/ArmorSeptemberOctober2005web.pdf',
    kind: 'operator-journal',
  }),
  usArmyBradleyManual: Object.freeze({
    title: 'TM 9-2350-252-10-2 — M2/M3 turret operator manual',
    url: 'https://www.scribd.com/document/647553432/M2-Bradley-M3-Turret-Operators-Manual-TM-9-2350-252-10-2-1984',
    kind: 'technical-manual-scan',
  }),
  usArmySheridan: Object.freeze({
    title: 'U.S. Army — M551 Sheridan historical vehicle record',
    url: 'https://home.army.mil/mccoy/download_file/view/e92c872e-9f06-4f7f-9c44-d78560690da3/576',
    kind: 'operator-history',
  }),
  t72Manual: Object.freeze({
    title: 'T-72B technical description and operating instructions',
    url: 'https://djvu.online/file/9mQtcIE6pVd0Q',
    kind: 'technical-manual-scan',
  }),
  t72T90Carousel: Object.freeze({
    title: 'Indian Ministry of Defence — T-72/T-90 autoloader cell',
    url: 'https://www.ddpmod.gov.in/en/resources/products/cell-t-72-t90-tanks',
    kind: 'operator-industry',
  }),
  roeT90: Object.freeze({
    title: 'Rosoboronexport — T-90S',
    url: 'https://roe.ru/pdfs/pdf_6184.pdf',
    kind: 'manufacturer',
  }),
  apukhtinBoxer: Object.freeze({
    title: 'Yu. Apukhtin — How the last Soviet tank Boxer/Molot (Object 477) was made, part 2',
    url: 'https://web.archive.org/web/2019/https://topwar.ru/145828-kak-sozdavalsja-poslednij-sovetskij-tank-bokser-molot-obekt-477-chast-2-vooruzhenie-podvizhnost-zaschita.html',
    kind: 'manufacturer-history',
  }),
  rostecArmataOptics: Object.freeze({
    title: 'Rostec — T-14 electro-optical observation and aiming systems',
    url: 'https://elements.rostec.ru/media/news/uralvagonzavod-pokazhet-na-armii-2023-vozmozhnosti-modernizatsii-bronetekhniki-/',
    kind: 'manufacturer',
  }),
  bumarPt91: Object.freeze({
    title: 'Bumar Labedy — PT-91 family',
    url: 'https://bumar.gliwice.pl/en/strefa-militarna/o/czolg-pt-91a-twardy',
    kind: 'manufacturer',
  }),
  rheinmetallKf51: Object.freeze({
    title: 'Rheinmetall — Panther KF51 product brochure',
    url: 'https://www.rheinmetall.com/Rheinmetall%20Group/brochure-download/Vehicle-Systems/B405e0524-Panther-KF51-main-battle-tank.pdf',
    kind: 'manufacturer',
  }),
  hyundaiK2: Object.freeze({
    title: 'Hyundai Rotem — K2 Main Battle Tank',
    url: 'https://www.hyundai-rotem.co.kr/en/business/defense/details.do?productNm=K2+Main+Battle+Tank',
    kind: 'manufacturer',
  }),
  japanType10: Object.freeze({
    title: 'Japan Ministry of Defense — Type 10 systems evaluation',
    url: 'https://www.mod.go.jp/j/approach/hyouka/yosan_shikko/2018/04.pdf',
    kind: 'operator',
  }),
  britishChallenger: Object.freeze({
    title: 'British Army — Challenger 2',
    url: 'https://www.army.mod.uk/learn-and-explore/equipment/combat-vehicles/challenger-2/',
    kind: 'operator',
  }),
  idfMerkava: Object.freeze({
    title: 'Israel Defense Forces — Merkava crew and front engine',
    url: 'https://www.idf.il/en/mini-sites/training-and-preparation/the-merkava-celebrates-35-years-of-service-in-the-idf/',
    kind: 'operator',
  }),
  sibatNamer: Object.freeze({
    title: 'Israel Defense Directory 2018–19 — Namer APC',
    url: 'https://www.sibat.mod.gov.il/Industries/directory/Documents/Sibatdir-dfs-en-2018-19.pdf',
    kind: 'operator-industry',
  }),
  bundeswehrPuma: Object.freeze({
    title: 'Bundeswehr — Puma crew and unmanned turret',
    url: 'https://www.bundeswehr.de/de/organisation/heer/aktuelles/schuetzenpanzer-puma-technischer-quantensprung-5037928',
    kind: 'operator',
  }),
  bundeswehrMarder: Object.freeze({
    title: 'Bundeswehr — Marder crew and front powerpack',
    url: 'https://www.bundeswehr.de/de/ausruestung-technik-bundeswehr/landsysteme-bundeswehr/schuetzenpanzer-marder',
    kind: 'operator',
  }),
  britishWarrior: Object.freeze({
    title: 'British Army — Warrior infantry fighting vehicle',
    url: 'https://www.army.mod.uk/learn-and-explore/equipment/combat-vehicles/warrior/',
    kind: 'operator',
  }),
  usArmyM113A3: Object.freeze({
    title: 'BAE Systems — M113A3 armored personnel carrier (driver front left, commander at the centre cupola)',
    url: 'https://www.baesystems.com/en-us/product/m113-armored-personnel-carrier',
    kind: 'manufacturer',
  }),
  australianM113As4: Object.freeze({
    title: 'Australian Army — M113AS4 armoured personnel carrier',
    url: 'https://army.gov.au/equipment/vehicles-and-surveillance/m113as4-armoured-personnel-carrier',
    kind: 'operator',
  }),
  britishAjax: Object.freeze({
    title: 'General Dynamics UK — AJAX variants',
    url: 'https://generaldynamics.uk.com/wp-content/uploads/2021/09/Ajax-Variants-Super-Diary.pdf',
    kind: 'manufacturer',
  }),
  kndsLeclerc: Object.freeze({
    title: 'KNDS — Leclerc XLR',
    url: 'https://knds.com/en/products/systems/leclerc-xlr',
    kind: 'manufacturer',
  }),
  italianAriete: Object.freeze({
    title: 'Italian Army — Ariete',
    url: 'https://www.esercito.difesa.it/equipaggiamenti/veicoli-blindati-e-corazzati-da-combattimento/veicoli-da-combattimento/carro-armato-ariete/81543.html',
    kind: 'operator',
  }),
  roeBmp3: Object.freeze({
    title: 'Rosoboronexport — BMP-3 armament and stowage',
    url: 'https://roe.ru/pdfs/pdf_4442.pdf',
    kind: 'manufacturer',
  }),
  roeBmp2: Object.freeze({
    title: 'Rosoboronexport — BMP-2M',
    url: 'https://roe.ru/pdfs/pdf_2130.pdf',
    kind: 'manufacturer',
  }),
  jgsdfType89: Object.freeze({
    title: 'Japan Ground Self-Defense Force — Type 89 IFV',
    url: 'https://www.mod.go.jp/gsdf/equipment/ve/?modal-index=3%2F',
    kind: 'operator',
  }),
  saabStrv103: Object.freeze({
    title: 'Saab — Stridsvagn 103 history and fixed-gun layout',
    url: 'https://www.saab.com/newsroom/stories/2019/may/artillery-pieces-and-combat-vehicles',
    kind: 'manufacturer-history',
  }),
  gdAbramsX: Object.freeze({
    title: 'General Dynamics — AbramsX technology demonstrator',
    url: 'https://www.gd.com/Articles/2022/10/04/general-dynamics-business-units-to-participate-in-ausa-2022',
    kind: 'manufacturer',
  }),
  armyNgmbt: Object.freeze({
    title: 'U.S. Army Armor — Manning the next generation MBT',
    url: 'https://www.lineofdeparture.army.mil/Journals/Armor/Fall-2023-Edition/Manning-NGMBT/',
    kind: 'operator-journal',
  }),
  tigerManual: Object.freeze({
    title: 'Tiger I manual — 1945 French Army translation',
    url: 'https://www.fichier-pdf.fr/2017/05/01/manuel-tiger-i/',
    kind: 'technical-manual-scan',
  }),
  pantherManual: Object.freeze({
    title: 'Panther D655/3 load plan and manuals',
    url: 'https://www.panther1944.de/index.php/en/?id=23&view=category',
    kind: 'technical-manual-index',
  }),
  roeBmpt: Object.freeze({
    title: 'Rosoboronexport — BMPT',
    url: 'https://roe.ru/production/land-forces/boevye-bronirovannye-mashiny/boevaya-mashina-podderzhki-tankov-bmpt/',
    kind: 'manufacturer',
  }),
  suppliedWarriorMilanStudy: Object.freeze({
    title: 'Owner-supplied Warrior MILAN exterior study and configuration packet',
    url: 'https://github.com/Kevin-Liu-01/Claude-of-Tanks/blob/main/docs/references/tanks/fv510_milan_x.md',
    kind: 'owner-supplied-source-study',
  }),
  suppliedK21Study: Object.freeze({
    title: 'Owner-supplied K21 exterior study and twin launcher configuration',
    url: 'https://github.com/Kevin-Liu-01/Claude-of-Tanks/blob/main/docs/references/tanks/k21_x.md',
    kind: 'owner-supplied-source-study',
  }),
  suppliedCv90MkivStudy: Object.freeze({
    title: 'Owner-supplied CV90 Mk.IV exterior study and launcher configuration',
    url: 'https://github.com/Kevin-Liu-01/Claude-of-Tanks/blob/main/docs/references/tanks/cv90_mkiv_x.md',
    kind: 'owner-supplied-source-study',
  }),
  awCv90105TmlStudy: Object.freeze({
    title: 'Armored Warfare — CV90105 TML hull, manual gun and four-person crew',
    url: 'https://armoredwarfare.com/en/news/general/development-cv90105-tml',
    kind: 'source-model-publisher',
  }),
  awKurganetsStudy: Object.freeze({
    title: 'Armored Warfare — Kurganets-25 source-model configuration',
    url: 'https://armoredwarfare.com/en/news/general/development-kurganets-25',
    kind: 'source-model-publisher',
  }),
  gdGriffin2018Interview: Object.freeze({
    title: 'General Dynamics Mike Peck — Griffin III demonstrator interview, AUSA 2018',
    url: 'https://defaeroreport.com/2018/10/09/gds-peck-on-current-and-future-combat-vehicles/',
    kind: 'manufacturer-interview',
  }),
  awGriffin50Study: Object.freeze({
    title: 'Armored Warfare — Griffin 50mm source-model configuration',
    url: 'https://armoredwarfare.com/en/news/general/development-griffin-50mm',
    kind: 'source-model-publisher',
  }),
  awAft10Study: Object.freeze({
    title: 'Armored Warfare — AFT-10 source-model configuration',
    url: 'https://armoredwarfare.com/en/news/general/development-aft-10',
    kind: 'source-model-publisher',
  }),
  awDragun125Study: Object.freeze({
    title: 'Armored Warfare — Dragun BM 125 source-model configuration',
    url: 'https://armoredwarfare.com/en/news/general/development-bmp-3m-dragun',
    kind: 'source-model-publisher',
  }),
  // 268: the twin-cannon air defence (published crew and weapon configurations; no interior drawings)
  wikiTunguska: Object.freeze({ title: 'Wikipedia, "2K22 Tunguska" (the 2K22M and M1 data)',
    url: 'https://en.wikipedia.org/wiki/2K22_Tunguska', kind: 'encyclopedia' }),
  wikiPantsir: Object.freeze({ title: 'Wikipedia, "Pantsir missile system" (the tracked GM-352M1E option)',
    url: 'https://en.wikipedia.org/wiki/Pantsir_missile_system', kind: 'encyclopedia' }),
  dewikiGepard: Object.freeze({ title: 'Wikipedia (de), "Flugabwehrkanonenpanzer Gepard" (the 1A2 data)',
    url: 'https://de.wikipedia.org/wiki/Flugabwehrkanonenpanzer_Gepard', kind: 'encyclopedia' }),
  wikiPgz95: Object.freeze({ title: 'Wikipedia, "Type 95 SPAAA"',
    url: 'https://en.wikipedia.org/wiki/Type_95_SPAAA', kind: 'encyclopedia' }),
  wikiPgz09: Object.freeze({ title: 'Wikipedia, "PGZ-09"',
    url: 'https://en.wikipedia.org/wiki/PGZ-09', kind: 'encyclopedia' }),
  // 269: the second air-defence round (published crew and weapon configurations; no interior drawings)
  wikiType87: Object.freeze({ title: 'Wikipedia, "Type 87 self-propelled anti-aircraft gun"',
    url: 'https://en.wikipedia.org/wiki/Type_87_self-propelled_anti-aircraft_gun', kind: 'encyclopedia' }),
  wikiMarksman: Object.freeze({ title: 'Wikipedia, "Marksman anti-aircraft system" (the T-55AM and Leopard 2A4 hulls)',
    url: 'https://en.wikipedia.org/wiki/Marksman_anti-aircraft_system', kind: 'encyclopedia' }),
  wikiCv90Lvkv: Object.freeze({ title: 'Wikipedia, "Combat Vehicle 90" (the Lvkv 90 variant and its table column)',
    url: 'https://en.wikipedia.org/wiki/Combat_Vehicle_90', kind: 'encyclopedia' }),
  wikiK30: Object.freeze({ title: 'Wikipedia, "K30 Biho"',
    url: 'https://en.wikipedia.org/wiki/K30_Biho', kind: 'encyclopedia' }),
  wikiLoara: Object.freeze({ title: 'Wikipedia, "PZA Loara"',
    url: 'https://en.wikipedia.org/wiki/PZA_Loara', kind: 'encyclopedia' }),
  // 269: the M163 VADS (the crew of four, the linkless drum, the stowed rounds)
  wikiM163: Object.freeze({ title: 'Wikipedia, "M163 VADS"',
    url: 'https://en.wikipedia.org/wiki/M163_VADS', kind: 'encyclopedia' }),
} satisfies Record<string, InternalLayoutSource>);

type InternalLayoutSourceId = keyof typeof INTERNAL_LAYOUT_SOURCES;

interface InternalLayoutDefinition {
  readonly confidence: 'documented' | 'platform-inferred' | 'published-demonstrator' | 'owner-directed';
  readonly sources: readonly InternalLayoutSourceId[];
  readonly crew: readonly InternalCrewStation[];
  readonly systems: InternalSystems;
}

export interface InternalLayoutRecord extends InternalLayoutDefinition {
  readonly id: string;
  readonly layoutKey: string;
}

const crew = (...stations: InternalCrewTuple[]): InternalCrewStation[] => (
  stations.map(([role, frame, station]) => ({ role, frame, station }))
);
const systems = (overrides: Partial<InternalSystems> = {}): InternalSystems => ({
  engine: { placement: 'rear', form: 'dieselPowerpack' },
  transmission: { placement: 'rear', form: 'integratedFinalDrive' },
  optics: { placement: 'visibleSightStations', form: 'sightAndVisionBlocks' },
  ammoRack: { placement: 'hull', form: 'hullBins' },
  autoloader: null,
  feedSystem: null,
  missileRack: null,
  ...overrides,
});

const FOUR_MAN_TURRET = crew(
  ['driver', 'hull', 'frontCenter'],
  ['gunner', 'turret', 'frontRight'],
  ['commander', 'turret', 'rearRight'],
  ['loader', 'turret', 'frontLeft'],
);
const THREE_MAN_AUTO = crew(
  ['driver', 'hull', 'frontCenter'],
  ['gunner', 'turret', 'frontLeft'],
  ['commander', 'turret', 'rearRight'],
);
const IFV_TWO_MAN_TURRET = crew(
  ['driver', 'hull', 'frontLeft'],
  ['gunner', 'turret', 'frontRight'],
  ['commander', 'turret', 'rearRight'],
);

// The supplied exterior fixes launcher presence, not classified storage or
// feeding mechanisms. Hidden positions remain platform-level inference.
function suppliedTurretLauncherLayout(sources: readonly InternalLayoutSourceId[]): InternalLayoutDefinition {
  return {
    confidence: 'platform-inferred', sources, crew: IFV_TWO_MAN_TURRET,
    systems: systems({
      engine: { placement: 'front', form: 'frontDieselPowerpack' },
      transmission: { placement: 'front', form: 'integratedFinalDrive' },
      ammoRack: { placement: 'mixed', form: 'ifvAmmoBoxes' },
      feedSystem: { placement: 'turret', form: 'inferredCannonFeed' },
      missileRack: { placement: 'turret', form: 'launcherReadyRounds' },
    }),
  };
}

const LAYOUTS = Object.freeze({
  linebacker: { confidence: 'owner-directed', sources: ['usArmySystems'], crew: crew(
    ['driver','hull','frontLeft'], ['gunner','turret','frontRight'], ['commander','turret','rearLeft'],
  ), systems: systems({ engine:{placement:'front',form:'frontDieselPowerpack'}, transmission:{placement:'front',form:'integratedFinalDrive'},
    ammoRack:{placement:'mixed',form:'ifvAmmoBoxes'}, feedSystem:{placement:'turret',form:'dualBeltFeed'},
    missileRack:{placement:'turret',form:'sealedMissileCanisters'} }) },
  amx10p: { confidence: 'platform-inferred', sources: ['amx10pHandbook'], crew: crew(
    ['driver','hull','frontLeft'], ['gunner','turret','frontRight'], ['commander','turret','rearLeft'],
  ), systems: systems({ engine: { placement:'front', form:'frontDieselPowerpack' },
    transmission: { placement:'front', form:'integratedFinalDrive' },
    ammoRack: { placement:'mixed', form:'ifvAmmoBoxes' }, feedSystem: { placement:'turret', form:'cannonBeltFeed' } }) },
  amx10pDragar: { confidence: 'platform-inferred', sources: ['amx10pHandbook','amx10pDragarStudy'], crew: crew(
    ['driver','hull','frontLeft'], ['gunner','turret','frontLeft'], ['commander','hull','rearLeft'],
  ), systems: systems({ engine: { placement:'front', form:'frontDieselPowerpack' },
    transmission: { placement:'front', form:'integratedFinalDrive' },
    ammoRack: { placement:'mixed', form:'ifvAmmoBoxes' }, feedSystem: { placement:'turret', form:'cannonBeltFeed' } }) },
  conceptRocketBattery: { confidence: 'owner-directed', sources: ['ownerTosTagil'], crew: crew(
    ['driver', 'hull', 'frontCenter'], ['gunner', 'hull', 'midRight'], ['commander', 'hull', 'midLeft'],
  ), systems: systems({ ammoRack: { placement: 'hull', form: 'protectedReadyBins' },
    missileRack: { placement: 'turret', form: 'twentyFourTubeLauncher' } }) },
  heavyWw2Six: { confidence: 'platform-inferred', sources: ['tigerManual'], crew: crew(
    ['driver', 'hull', 'frontLeft'], ['radioOperator', 'hull', 'frontRight'],
    ['gunner', 'turret', 'frontLeft'], ['commander', 'turret', 'rearLeft'],
    ['loader', 'turret', 'frontRight'], ['assistantLoader', 'turret', 'rearRight'],
  ), systems: systems({ ammoRack: { placement: 'hull', form: 'twoPartStowage' } }) },
  casemateFour: { confidence: 'platform-inferred', sources: ['tigerManual'], crew: crew(
    ['driver', 'hull', 'frontLeft'], ['gunner', 'hull', 'frontRight'],
    ['commander', 'hull', 'midLeft'], ['loader', 'hull', 'midRight'],
  ), systems: systems({ ammoRack: { placement: 'hull', form: 'twoPartStowage' } }) },
  pershingFive: { confidence: 'platform-inferred', sources: ['usArmySystems'], crew: crew(
    ['driver', 'hull', 'frontLeft'], ['assistantDriver', 'hull', 'frontRight'],
    ['gunner', 'turret', 'frontLeft'], ['commander', 'turret', 'rearLeft'],
    ['loader', 'turret', 'frontRight'],
  ), systems: systems({ ammoRack: { placement: 'hull', form: 'wetHullRacks' } }) },
  westernManualHullAmmo: { confidence: 'platform-inferred', sources: ['britishChallenger'], crew: FOUR_MAN_TURRET, systems: systems({ ammoRack: { placement: 'hull', form: 'hullBins' } }) },
  // 262 (Main: the STB-1's kit stands on the sides the owner's model shows it, profiles/type74Family.ts): the gunner's
  // sight and the commander's station at -x, the loader's and the driver's hatches at +x, each crewman under his own
  stb1ModelSides: { confidence: 'owner-directed', sources: [], crew: crew(
    ['driver', 'hull', 'frontRight'], ['gunner', 'turret', 'frontLeft'], ['commander', 'turret', 'rearLeft'],
    ['loader', 'turret', 'frontRight'],
  ), systems: systems({ ammoRack: { placement: 'hull', form: 'hullBins' } }) },
  starship: { confidence: 'platform-inferred', sources: ['usArmySheridan'], crew: FOUR_MAN_TURRET, systems: systems({
    ammoRack: { placement: 'hull', form: 'mixed152mmStowage' },
    missileRack: { placement: 'hull', form: 'gunLaunchedRounds' },
  }) },
  westernTwoPart: { confidence: 'documented', sources: ['britishChallenger'], crew: FOUR_MAN_TURRET, systems: systems({ ammoRack: { placement: 'hull', form: 'twoPartStowage' } }) },
  // 266: the X1 kept the Stuart's two front stations (the co-driver as the radio operator); the X1A2 has three crew, the
  // commander loading (Tanks Encyclopedia); both turrets the BT-90's two-man layout
  bernardiniX1: { confidence: 'platform-inferred', sources: ['bernardiniTamoyo'], crew: crew(
    ['driver', 'hull', 'frontLeft'], ['radioOperator', 'hull', 'frontRight'], ['gunner', 'turret', 'frontRight'], ['commander', 'turret', 'rearRight'],
  ), systems: systems({ engine: { placement: 'rear', form: 'dieselPowerpack' }, transmission: { placement: 'front', form: 'integratedFinalDrive' }, ammoRack: { placement: 'split', form: 'hullAndBustleRacks' } }) },
  bernardiniX1A2: { confidence: 'platform-inferred', sources: ['bernardiniTamoyo'], crew: crew(
    ['driver', 'hull', 'frontLeft'], ['gunner', 'turret', 'frontRight'], ['commander', 'turret', 'rearRight'],
  ), systems: systems({ transmission: { placement: 'front', form: 'integratedFinalDrive' }, ammoRack: { placement: 'split', form: 'hullAndBustleRacks' } }) },
  bernardini: { confidence: 'platform-inferred', sources: ['bernardiniTamoyo'], crew: [ { role: 'driver', frame: 'hull', station: 'frontLeft' }, ...FOUR_MAN_TURRET.slice(1) ],
    systems: systems({ ammoRack: { placement: 'split', form: 'hullAndBustleRacks' } }) },
  osorio: { confidence: 'documented', sources: ['engesaOsorio'], crew: [ { role: 'driver', frame: 'hull', station: 'frontLeft' }, ...FOUR_MAN_TURRET.slice(1) ],
    systems: systems({ ammoRack: { placement: 'split', form: 'hullAndBustleRacks' } }) },
  ttd: { confidence: 'documented', sources: ['tanksEncyclopediaTtd'], crew: crew(
    ['driver', 'hull', 'frontRight'], ['gunner', 'turret', 'frontRight'],
    ['commander', 'turret', 'rearRight'], ['loader', 'turret', 'frontLeft'],
  ), systems: systems({ ammoRack: { placement: 'split', form: 'hullAndBustleRacks' } }) },
  // south-africa-modern-285: the TTD 140 (paper): the TTD's driver, gunner and commander; no loader, the bustle's
  // autoloader and its magazine behind blow-off panels, the TTD's hull magazine left of the driver kept as its reserve
  // (assumed, docs/references/tanks/ttd_140.md): mixed, as the Molot's, so the hull magazine is not moved into the bustle
  ttd140: { confidence: 'platform-inferred', sources: ['tanksEncyclopediaTtd'], crew: crew(
    ['driver', 'hull', 'frontRight'], ['gunner', 'turret', 'frontRight'], ['commander', 'turret', 'rearRight'],
  ), systems: systems({ ammoRack: { placement: 'mixed', form: 'bustleMagazine' }, autoloader: { placement: 'turret', form: 'bustleConveyor' } }) },
  leopard: { confidence: 'documented', sources: ['bundeswehrLeopard', 'bundeswehrLeopardVersions'], crew: crew(
    ['driver', 'hull', 'frontRight'], ['gunner', 'turret', 'frontRight'],
    ['commander', 'turret', 'rearRight'], ['loader', 'turret', 'frontLeft'],
  ), systems: systems({ ammoRack: { placement: 'split', form: 'hullAndBustleRacks' } }) },
  abrams: { confidence: 'documented', sources: ['usArmySystems', 'usArmyAbramsAmmo'], crew: FOUR_MAN_TURRET, systems: systems({ engine: { placement: 'rear', form: 'gasTurbinePowerpack' }, ammoRack: { placement: 'turret', form: 'blowOffBustleRack' } }) },
  merkava: { confidence: 'documented', sources: ['idfMerkava'], crew: crew(
    ['driver', 'hull', 'frontLeft'], ['gunner', 'turret', 'frontRight'],
    ['commander', 'turret', 'rearRight'], ['loader', 'turret', 'frontLeft'],
  ), systems: systems({ engine: { placement: 'front', form: 'frontDieselPowerpack' }, transmission: { placement: 'front', form: 'integratedFinalDrive' }, ammoRack: { placement: 'rear', form: 'individualCanisters' } }) },
  sovietManual: { confidence: 'platform-inferred', sources: ['t72Manual'], crew: crew(
    ['driver', 'hull', 'frontLeft'], ['gunner', 'turret', 'frontLeft'],
    ['commander', 'turret', 'rearLeft'], ['loader', 'turret', 'frontRight'],
  ), systems: systems({ ammoRack: { placement: 'hull', form: 'distributedHullRacks' } }) },
  arieteManual: { confidence: 'documented', sources: ['italianAriete'], crew: crew(
    ['driver', 'hull', 'frontRight'], ['gunner', 'turret', 'frontRight'],
    ['commander', 'turret', 'rearRight'], ['loader', 'turret', 'frontLeft'],
  ), systems: systems({ ammoRack: { placement: 'hull', form: 'hullBins' } }) },
  // September 30 owner-directed hybrids retain a three-person layout and
  // the donor chassis' carousel architecture; these are not sourced interiors.
  nationalSmDiesel: { confidence: 'owner-directed', sources: ['ownerNationalModernization'], crew: THREE_MAN_AUTO,
    systems: systems({ ammoRack: {placement:'hull',form:'azCarouselCassette'},autoloader:{placement:'hull',form:'azCarousel'} }) },
  nationalSmTurbine: { confidence: 'owner-directed', sources: ['ownerNationalModernization'], crew: THREE_MAN_AUTO,
    systems: systems({ engine:{placement:'rear',form:'gasTurbinePowerpack'},ammoRack: {placement:'hull',form:'azCarouselCassette'},autoloader:{placement:'hull',form:'azCarousel'} }) },
  conceptAzHybrid: { confidence: 'owner-directed', sources: [], crew: THREE_MAN_AUTO,
    systems: systems({ ammoRack: { placement: 'hull', form: 'azCarouselCassette' }, autoloader: { placement: 'hull', form: 'azCarousel' } }) },
  conceptMzHybrid: { confidence: 'owner-directed', sources: [], crew: THREE_MAN_AUTO,
    systems: systems({ ammoRack: { placement: 'hull', form: 'mzCarouselCassette' }, autoloader: { placement: 'hull', form: 'mzBasket' } }) },
  sovietAz: { confidence: 'documented', sources: ['t72Manual', 't72T90Carousel', 'roeT90'], crew: THREE_MAN_AUTO, systems: systems({ ammoRack: { placement: 'hull', form: 'azCarouselCassette' }, autoloader: { placement: 'hull', form: 'azCarousel' } }) },
  sovietMz: { confidence: 'platform-inferred', sources: ['t72Manual'], crew: THREE_MAN_AUTO, systems: systems({ ammoRack: { placement: 'hull', form: 'mzCarouselCassette' }, autoloader: { placement: 'hull', form: 'mzBasket' } }) },
  bustleAuto: { confidence: 'documented', sources: ['kndsLeclerc', 'hyundaiK2', 'japanType10'], crew: THREE_MAN_AUTO, systems: systems({ ammoRack: { placement: 'turret', form: 'bustleMagazine' }, autoloader: { placement: 'turret', form: 'bustleConveyor' } }) },
  fixedAuto: { confidence: 'platform-inferred', sources: ['saabStrv103'], crew: crew(
    ['driver', 'hull', 'frontLeft'], ['gunner', 'hull', 'frontRight'], ['commander', 'hull', 'midRight'],
  ), systems: systems({ engine: { placement: 'front', form: 'twinFrontPowerpack' }, transmission: { placement: 'front', form: 'frontFinalDrive' }, ammoRack: { placement: 'hull', form: 'fixedGunMagazine' }, autoloader: { placement: 'hull', form: 'fixedGunRamLoader' } }) },
  mbt70: { confidence: 'platform-inferred', sources: ['usArmySystems'], crew: crew(
    ['driver', 'turret', 'frontLeft'], ['gunner', 'turret', 'frontRight'], ['commander', 'turret', 'rearRight'],
  ), systems: systems({ ammoRack: { placement: 'turret', form: 'bustleMagazine' }, autoloader: { placement: 'turret', form: 'bustleConveyor' }, missileRack: { placement: 'turret', form: 'gunLaunchedRounds' } }) },
  sheridan: { confidence: 'documented', sources: ['usArmySheridan'], crew: FOUR_MAN_TURRET, systems: systems({
    ammoRack: { placement: 'hull', form: 'mixed152mmStowage' },
    missileRack: { placement: 'hull', form: 'gunLaunchedRounds' },
  }) },
  armata: { confidence: 'platform-inferred', sources: ['rostecArmataOptics'], crew: crew(
    ['driver', 'hull', 'frontLeft'], ['gunner', 'hull', 'frontCenter'], ['commander', 'hull', 'frontRight'],
  ), systems: systems({ optics: { placement: 'turretPerimeter', form: 'distributedElectroOpticalSuite' }, ammoRack: { placement: 'hull', form: 'isolatedCarousel' }, autoloader: { placement: 'hull', form: 'unmannedTurretCarousel' } }) },
  // release 269: the Object 477 Molot (Yu. Apukhtin, its project leader): the driver forward, the gunner and commander low
  // under the turret either side of the gun's breech, 8 ready rounds on a belt in the turret's rear niche fed from two
  // hull conveyors of 32
  molot: { confidence: 'documented', sources: ['apukhtinBoxer'], crew: crew(
    ['driver', 'hull', 'frontCenter'], ['gunner', 'turret', 'frontLeft'], ['commander', 'turret', 'frontRight'],
  ), systems: systems({ ammoRack: { placement: 'mixed', form: 'bustleMagazine' }, autoloader: { placement: 'turret', form: 'bustleConveyor' } }) },
  kf51_evo: { confidence: 'documented', sources: ['rheinmetallKf51'], crew: THREE_MAN_AUTO, systems: systems({ ammoRack: { placement: 'turret', form: 'bustleMagazine' }, autoloader: { placement: 'turret', form: 'bustleConveyor' } }) },
  // 268: the Eurosatory 2024 KF51-U carries its uncrewed turret over three crew side by side in the hull front, under the
  // three hull hatches its model draws (leopard.ts kf51uCrewStationsReceipt), the AbramsX arrangement
  kf51U: { confidence: 'published-demonstrator', sources: ['rheinmetallKf51'], crew: crew(
    ['gunner', 'hull', 'frontLeft'], ['driver', 'hull', 'frontCenter'], ['commander', 'hull', 'frontRight'],
  ), systems: systems({ ammoRack: { placement: 'turret', form: 'bustleMagazine' }, autoloader: { placement: 'turret', form: 'bustleConveyor' } }) },
  abramsX: { confidence: 'published-demonstrator', sources: ['gdAbramsX', 'armyNgmbt'], crew: crew(
    ['gunner', 'hull', 'frontLeft'], ['driver', 'hull', 'frontCenter'], ['commander', 'hull', 'frontRight'],
  ), systems: systems({ engine: { placement: 'rear', form: 'hybridDieselPowerpack' }, ammoRack: { placement: 'turret', form: 'blowOffBustleRack' }, autoloader: { placement: 'turret', form: 'bustleConveyor' } }) },
  // 244: the ZTZ-100's measured turret stands on a floor under 10 cm across and carries the gun and its bustle
  // autoloader only, so its three crew ride side by side in the hull front (the AbramsX arrangement), not in the turret.
  // 262: the ZTZ-20 family keeps the capsule; the production ZTZ-20 and the pre-production ZTZ-100 share the turret floor.
  ztz100HullCapsule: { confidence: 'platform-inferred', sources: ['ztz100SourceStudy', 'ownerZtz20Family'], crew: crew(
    ['gunner', 'hull', 'frontLeft'], ['driver', 'hull', 'frontCenter'], ['commander', 'hull', 'frontRight'],
  ), systems: systems({ ammoRack: { placement: 'turret', form: 'bustleMagazine' }, autoloader: { placement: 'turret', form: 'bustleConveyor' } }) },
  m1a3: { confidence: 'owner-directed', sources: ['gdAbramsX', 'armyNgmbt'], crew: crew(
    ['commander', 'hull', 'frontLeft'], ['driver', 'hull', 'frontCenter'], ['gunner', 'hull', 'frontRight'],
  ), systems: systems({
    engine: { placement: 'rear', form: 'hybridElectricPowerpack' },
    transmission: { placement: 'rear', form: 'electricCrossDrive' },
    optics: { placement: 'turretPerimeter', form: 'distributedSensorFusionSuite' },
    ammoRack: { placement: 'turret', form: 'isolatedBlowOffBustleRack' },
    autoloader: { placement: 'turret', form: 'fourRoundBustleConveyor' },
    missileRack: { placement: 'turret', form: 'gunLaunchedHypersonicRounds' },
  }) },
  ifvFrontTwoMan: { confidence: 'platform-inferred', sources: ['roeBmp2', 'bundeswehrMarder', 'britishWarrior', 'jgsdfType89'], crew: IFV_TWO_MAN_TURRET, systems: systems({ engine: { placement: 'front', form: 'frontDieselPowerpack' }, transmission: { placement: 'front', form: 'integratedFinalDrive' }, ammoRack: { placement: 'mixed', form: 'ifvAmmoBoxes' }, feedSystem: { placement: 'turret', form: 'dualBeltFeed' } }) },
  namerIfv: { confidence: 'platform-inferred', sources: ['sibatNamer'], crew: crew(
    ['driver', 'hull', 'frontLeft'], ['gunner', 'hull', 'midRight'],
    ['commander', 'hull', 'midLeft'],
  ), systems: systems({
    engine: { placement: 'front', form: 'frontDieselPowerpack' },
    transmission: { placement: 'front', form: 'integratedFinalDrive' },
    optics: { placement: 'turretPerimeter', form: 'unmannedTurretSightSuite' },
    ammoRack: { placement: 'turret', form: 'ifvAmmoBoxes' },
    feedSystem: { placement: 'turret', form: 'dualBeltFeed' },
    missileRack: null,
  }) },
  // 269: the M113AS4's crew of two, its crew commander in the one-man Tenix turret over the M113's front engine
  m113OneManTurret: { confidence: 'documented', sources: ['australianM113As4', 'usArmyM113A3'], crew: crew(
    ['driver', 'hull', 'frontLeft'], ['commander', 'turret', 'frontCenter'],
  ), systems: systems({ engine: { placement: 'front', form: 'frontDieselPowerpack' }, transmission: { placement: 'front', form: 'integratedFinalDrive' }, ammoRack: { placement: 'turret', form: 'remoteWeaponAmmoBox' }, feedSystem: { placement: 'turret', form: 'beltFeed' } }) },
  aresRemoteApc: { confidence: 'documented', sources: ['britishAjax'], crew: crew(
    ['driver', 'hull', 'frontRight'], ['commander', 'hull', 'midLeft'],
  ), systems: systems({ engine: { placement: 'front', form: 'frontDieselPowerpack' }, transmission: { placement: 'front', form: 'integratedFinalDrive' }, ammoRack: { placement: 'turret', form: 'remoteWeaponAmmoBox' }, feedSystem: { placement: 'turret', form: 'beltFeed' } }) },
  // 268: the BWP-1 under the unmanned RCWS-30 (profiles/bwp1Rcws30.ts): every seat stays in the hull and the station
  // carries its own ammunition box, belt feed and Spike canister. Seats are inferred; no interior drawing is published.
  bwp1Rcws30: { confidence: 'platform-inferred', sources: ['bwp1Rcws30Photos'], crew: crew(
    ['driver', 'hull', 'frontLeft'], ['gunner', 'hull', 'midRight'], ['commander', 'hull', 'midLeft'],
  ), systems: systems({ engine: { placement: 'front', form: 'frontDieselPowerpack' }, transmission: { placement: 'front', form: 'integratedFinalDrive' }, ammoRack: { placement: 'turret', form: 'remoteWeaponAmmoBox' }, feedSystem: { placement: 'turret', form: 'cannonBeltFeed' }, missileRack: { placement: 'turret', form: 'launcherReadyRounds' } }) },
  bradley: { confidence: 'documented', sources: ['usArmySystems', 'usArmyBradleyManual'], crew: IFV_TWO_MAN_TURRET, systems: systems({ engine: { placement: 'front', form: 'frontDieselPowerpack' }, transmission: { placement: 'front', form: 'integratedFinalDrive' }, ammoRack: { placement: 'mixed', form: 'bradleyAmmoBoxes' }, feedSystem: { placement: 'turret', form: 'dualBeltFeed' }, missileRack: { placement: 'hull', form: 'verticalTowStowage' } }) },
  puma: { confidence: 'documented', sources: ['bundeswehrPuma'], crew: crew(
    ['driver', 'hull', 'frontRight'], ['gunner', 'hull', 'midRight'], ['commander', 'hull', 'midLeft'],
  ), systems: systems({ engine: { placement: 'front', form: 'frontDieselPowerpack' }, transmission: { placement: 'front', form: 'integratedFinalDrive' }, ammoRack: { placement: 'turret', form: 'ifvAmmoBoxes' }, feedSystem: { placement: 'turret', form: 'dualBeltFeed' }, missileRack: { placement: 'turret', form: 'launcherReadyRounds' } }) },
  bmp3: { confidence: 'documented', sources: ['roeBmp3'], crew: IFV_TWO_MAN_TURRET, systems: systems({ ammoRack: { placement: 'mixed', form: 'bmp3ConveyorAndRacks' }, feedSystem: { placement: 'turret', form: 'dualCaliberFeed' }, missileRack: { placement: 'hull', form: 'gunLaunchedRounds' } }) },
  bmptFive: { confidence: 'documented', sources: ['roeBmpt'], crew: crew(
    ['driver', 'hull', 'frontCenter'], ['weaponOperatorLeft', 'hull', 'frontLeft'], ['weaponOperatorRight', 'hull', 'frontRight'],
    ['gunner', 'turret', 'frontLeft'], ['commander', 'turret', 'frontRight'],
  ), systems: systems({ ammoRack: { placement: 'turret', form: 'ifvAmmoBoxes' }, feedSystem: { placement: 'turret', form: 'dualBeltFeed' }, missileRack: { placement: 'turret', form: 'launcherReadyRounds' } }) },
  // 268: the twin-cannon air defence. Belt-fed guns and ready rounds in the turret, the SAMs in sealed canisters on the
  // gun cradle; crew per the published configurations (the Tunguska's radar operator is its fourth seat, the Gepard's
  // driver sits front right in the Leopard 1 hull)
  spaaTunguska: { confidence: 'platform-inferred', sources: ['wikiTunguska'], crew: crew(
    ['driver', 'hull', 'frontLeft'], ['commander', 'turret', 'frontLeft'], ['gunner', 'turret', 'frontRight'],
    ['radioOperator', 'turret', 'rearLeft'],
  ), systems: systems({ ammoRack: { placement: 'turret', form: 'ifvAmmoBoxes' }, feedSystem: { placement: 'turret', form: 'dualBeltFeed' },
    missileRack: { placement: 'turret', form: 'sealedMissileCanisters' } }) },
  spaaPantsir: { confidence: 'platform-inferred', sources: ['wikiPantsir'], crew: IFV_TWO_MAN_TURRET,
    systems: systems({ ammoRack: { placement: 'turret', form: 'ifvAmmoBoxes' }, feedSystem: { placement: 'turret', form: 'dualBeltFeed' },
      missileRack: { placement: 'turret', form: 'sealedMissileCanisters' } }) },
  spaaGepard: { confidence: 'platform-inferred', sources: ['dewikiGepard'], crew: crew(
    ['driver', 'hull', 'frontRight'], ['gunner', 'turret', 'frontLeft'], ['commander', 'turret', 'frontRight'],
  ), systems: systems({ ammoRack: { placement: 'turret', form: 'ifvAmmoBoxes' }, feedSystem: { placement: 'turret', form: 'dualBeltFeed' } }) },
  // the PLA pair's hulls carry the power pack at the front (the grilles beside the driver, profiles/plaAirDefenseChassis.ts)
  spaaPgz95: { confidence: 'platform-inferred', sources: ['wikiPgz95'], crew: IFV_TWO_MAN_TURRET,
    systems: systems({ engine: { placement: 'front', form: 'frontDieselPowerpack' }, transmission: { placement: 'front', form: 'integratedFinalDrive' },
      ammoRack: { placement: 'turret', form: 'ifvAmmoBoxes' }, feedSystem: { placement: 'turret', form: 'dualBeltFeed' },
      missileRack: { placement: 'turret', form: 'sealedMissileCanisters' } }) },
  spaaPgz09: { confidence: 'platform-inferred', sources: ['wikiPgz09'], crew: IFV_TWO_MAN_TURRET,
    systems: systems({ engine: { placement: 'front', form: 'frontDieselPowerpack' }, transmission: { placement: 'front', form: 'integratedFinalDrive' },
      ammoRack: { placement: 'turret', form: 'ifvAmmoBoxes' }, feedSystem: { placement: 'turret', form: 'dualBeltFeed' } }) },
  // 269: the second air-defence round. Belt-fed twin guns and their ready rounds in the turret (the Lvkv 9040's single
  // Bofors from its 24-round clips); the driver where the base hull seats him, the gunner (+x) and the commander side by
  // side in the turret, the fourth seat (the Lvkv's and the K30's radar operator) behind the gunner; the CV90 and the
  // K200 carry the power pack at the front
  spaaType87: { confidence: 'platform-inferred', sources: ['wikiType87'], crew: crew(
    ['driver', 'hull', 'frontCenter'], ['gunner', 'turret', 'frontLeft'], ['commander', 'turret', 'frontRight'],
  ), systems: systems({ ammoRack: { placement: 'turret', form: 'ifvAmmoBoxes' }, feedSystem: { placement: 'turret', form: 'dualBeltFeed' } }) },
  spaaMarksmanT55: { confidence: 'platform-inferred', sources: ['wikiMarksman'], crew: crew(
    ['driver', 'hull', 'frontLeft'], ['gunner', 'turret', 'frontLeft'], ['commander', 'turret', 'frontRight'],
  ), systems: systems({ ammoRack: { placement: 'turret', form: 'ifvAmmoBoxes' }, feedSystem: { placement: 'turret', form: 'dualBeltFeed' } }) },
  spaaMarksmanLeopard2: { confidence: 'platform-inferred', sources: ['wikiMarksman'], crew: crew(
    ['driver', 'hull', 'frontRight'], ['gunner', 'turret', 'frontLeft'], ['commander', 'turret', 'frontRight'],
  ), systems: systems({ ammoRack: { placement: 'turret', form: 'ifvAmmoBoxes' }, feedSystem: { placement: 'turret', form: 'dualBeltFeed' } }) },
  spaaLvkv9040: { confidence: 'platform-inferred', sources: ['wikiCv90Lvkv'], crew: crew(
    ['driver', 'hull', 'frontLeft'], ['gunner', 'turret', 'frontLeft'], ['commander', 'turret', 'frontRight'],
    ['radioOperator', 'turret', 'rearLeft'],
  ), systems: systems({ engine: { placement: 'front', form: 'frontDieselPowerpack' }, transmission: { placement: 'front', form: 'integratedFinalDrive' },
    ammoRack: { placement: 'mixed', form: 'ifvAmmoBoxes' }, feedSystem: { placement: 'turret', form: 'clipFeed' } }) },
  spaaK30: { confidence: 'platform-inferred', sources: ['wikiK30'], crew: crew(
    ['driver', 'hull', 'frontLeft'], ['gunner', 'turret', 'frontLeft'], ['commander', 'turret', 'frontRight'],
    ['radioOperator', 'turret', 'rearLeft'],
  ), systems: systems({ engine: { placement: 'front', form: 'frontDieselPowerpack' }, transmission: { placement: 'front', form: 'integratedFinalDrive' },
    ammoRack: { placement: 'turret', form: 'ifvAmmoBoxes' }, feedSystem: { placement: 'turret', form: 'dualBeltFeed' } }) },
  spaaLoara: { confidence: 'platform-inferred', sources: ['wikiLoara'], crew: crew(
    ['driver', 'hull', 'frontLeft'], ['gunner', 'turret', 'frontLeft'], ['commander', 'turret', 'frontRight'],
  ), systems: systems({ ammoRack: { placement: 'turret', form: 'ifvAmmoBoxes' }, feedSystem: { placement: 'turret', form: 'dualBeltFeed' } }) },
  // 269: the M163 VADS on the M741 (an M113A1): the driver at the front left beside the 6V53, the gunner alone in his
  // column at the open mount's rear right, the Vulcan on its left front and the radar on its right, the commander under
  // his hatch at the right rear and the loader opposite him; the linkless drum in the hull under the turret, its chute up
  // through the inboard trunnion
  spaaM163: { confidence: 'platform-inferred', sources: ['wikiM163'], crew: crew(
    ['driver', 'hull', 'frontLeft'], ['gunner', 'turret', 'midRight'], ['commander', 'hull', 'rearRight'],
    ['loader', 'hull', 'rearLeft'],
  ), systems: systems({ engine: { placement: 'front', form: 'frontDieselPowerpack' }, transmission: { placement: 'front', form: 'integratedFinalDrive' },
    ammoRack: { placement: 'hull', form: 'hullBins' }, feedSystem: { placement: 'turret', form: 'cannonBeltFeed' } }) },
  bmptThree: { confidence: 'platform-inferred', sources: ['roeBmpt'], crew: IFV_TWO_MAN_TURRET, systems: systems({ ammoRack: { placement: 'turret', form: 'ifvAmmoBoxes' }, feedSystem: { placement: 'turret', form: 'dualBeltFeed' }, missileRack: { placement: 'turret', form: 'launcherReadyRounds' } }) },
  fictionalAuto: { confidence: 'owner-directed', sources: [], crew: THREE_MAN_AUTO, systems: systems({ ammoRack: { placement: 'turret', form: 'bustleMagazine' }, autoloader: { placement: 'turret', form: 'bustleConveyor' } }) },
  fictionalIfv: { confidence: 'owner-directed', sources: [], crew: IFV_TWO_MAN_TURRET, systems: systems({ engine: { placement: 'front', form: 'frontDieselPowerpack' }, transmission: { placement: 'front', form: 'integratedFinalDrive' }, ammoRack: { placement: 'mixed', form: 'ifvAmmoBoxes' }, feedSystem: { placement: 'turret', form: 'dualBeltFeed' }, missileRack: { placement: 'turret', form: 'launcherReadyRounds' } }) },
  // Supplied exterior studies do not establish hidden crew/module dimensions.
  // These sources establish broad configurations, not exact station positions,
  // storage envelopes or partitions. See supplied-layout-source-audit-20260918.md.
  // Kurganets' automatic feed is inferred; the source does not establish dual belts.
  suppliedWarriorMilan: suppliedTurretLauncherLayout(['britishWarrior', 'suppliedWarriorMilanStudy']),
  suppliedK21: suppliedTurretLauncherLayout(['suppliedK21Study']),
  suppliedCv90Mkiv: suppliedTurretLauncherLayout(['suppliedCv90MkivStudy']),
  suppliedCv90105Tml: { confidence: 'platform-inferred', sources: ['awCv90105TmlStudy'],
    crew: [ { role: 'driver', frame: 'hull', station: 'frontLeft' }, ...FOUR_MAN_TURRET.slice(1) ],
    systems: systems({
      engine: { placement: 'front', form: 'frontDieselPowerpack' },
      transmission: { placement: 'front', form: 'integratedFinalDrive' },
      ammoRack: { placement: 'mixed', form: 'hullAndTurretReadyRacks' },
    }) },
  conceptViper: { confidence: 'owner-directed', sources: ['ownerViper'], crew: crew(
    ['driver','hull','frontLeft'], ['gunner','hull','midRight'], ['commander','hull','midLeft'],
  ), systems: systems({ engine: { placement:'front', form:'frontDieselPowerpack' },
    transmission: { placement:'front', form:'integratedFinalDrive' },
    ammoRack: { placement:'hull', form:'protectedMissileBins' },
    missileRack: { placement:'turret', form:'sixteenCanisterLauncher' } }) },
  conceptMissilePrototype: { confidence: 'owner-directed', sources: ['ownerMissileConcepts'], crew: crew(
    ['driver', 'hull', 'frontCenter'], ['gunner', 'hull', 'midRight'], ['commander', 'hull', 'midLeft'],
  ), systems: systems({ ammoRack: { placement: 'hull', form: 'protectedReadyBins' }, feedSystem: { placement: 'turret', form: 'cannonBeltFeed' }, missileRack: { placement: 'turret', form: 'eightCanisterLauncher' } }) },
  conceptChineseIfv: { confidence: 'owner-directed', sources: ['ownerChineseIfv'], crew: crew(
    ['driver', 'hull', 'frontLeft'], ['gunner', 'hull', 'midRight'], ['commander', 'hull', 'midLeft'],
  ), systems: systems({ engine: { placement: 'front', form: 'frontDieselPowerpack' }, transmission: { placement: 'front', form: 'integratedFinalDrive' }, ammoRack: { placement: 'hull', form: 'cannonBeltBoxes' }, feedSystem: { placement: 'turret', form: 'cannonBeltFeed' }, missileRack: { placement: 'turret', form: 'fourCanisterLauncher' } }) },
  conceptMissileHunter: { confidence: 'owner-directed', sources: ['ownerMissileConcepts'], crew: crew(
    ['driver', 'hull', 'frontLeft'], ['gunner', 'hull', 'midRight'], ['commander', 'hull', 'midLeft'],
  ), systems: systems({ engine: { placement: 'front', form: 'frontDieselPowerpack' }, transmission: { placement: 'front', form: 'integratedFinalDrive' }, ammoRack: { placement: 'hull', form: 'cannonBeltBoxes' }, feedSystem: { placement: 'turret', form: 'cannonBeltFeed' }, missileRack: { placement: 'turret', form: 'twelveCanisterLauncher' } }) },
  suppliedUnmannedIfv: { confidence: 'platform-inferred', sources: ['awKurganetsStudy'], crew: crew(
    ['driver', 'hull', 'frontLeft'], ['gunner', 'hull', 'midRight'], ['commander', 'hull', 'midLeft'],
  ), systems: systems({ engine: { placement: 'front', form: 'frontDieselPowerpack' }, transmission: { placement: 'front', form: 'integratedFinalDrive' }, ammoRack: { placement: 'turret', form: 'ifvAmmoBoxes' }, feedSystem: { placement: 'turret', form: 'inferredAutomaticFeed' }, missileRack: { placement: 'turret', form: 'launcherReadyRounds' } }) },
  // The 2018 Griffin III has two crew, unlike Kurganets. The existing gunner
  // damage role represents the combined weapon operator/commander. Hull seats
  // are inferred; neither source supplies an interior station drawing.
  suppliedGriffin50: { confidence: 'platform-inferred', sources: ['gdGriffin2018Interview', 'awGriffin50Study'], crew: crew(
    ['driver', 'hull', 'frontLeft'], ['gunner', 'hull', 'midRight'],
  ), systems: systems({ engine: { placement: 'front', form: 'frontDieselPowerpack' }, transmission: { placement: 'front', form: 'integratedFinalDrive' }, ammoRack: { placement: 'turret', form: 'ifvAmmoBoxes' }, feedSystem: { placement: 'turret', form: 'inferredAutomaticFeed' } }) },
  suppliedMissileCarrier: { confidence: 'platform-inferred', sources: ['awAft10Study'], crew: crew(
    ['driver', 'hull', 'frontLeft'], ['gunner', 'hull', 'midRight'], ['commander', 'hull', 'midLeft'],
  ), systems: systems({ engine: { placement: 'front', form: 'frontDieselPowerpack' }, transmission: { placement: 'front', form: 'integratedFinalDrive' }, ammoRack: { placement: 'turret', form: 'sealedMissileCanisters' }, missileRack: { placement: 'turret', form: 'eightCanisterLauncher' } }) },
  // BM 125 is manned; the other Dragun turret variants are unmanned. Automatic
  // loading is supported, but a hull carousel and its isolation are not documented.
  // Hull storage/loader placement remains inferred and uses generic visual forms.
  suppliedFrontAutoloader: { confidence: 'platform-inferred', sources: ['awDragun125Study'], crew: THREE_MAN_AUTO,
    systems: systems({ engine: { placement: 'front', form: 'frontDieselPowerpack' }, transmission: { placement: 'front', form: 'integratedFinalDrive' }, ammoRack: { placement: 'hull', form: 'hullBins' }, autoloader: { placement: 'hull', form: 'inferredAutomaticLoader' } }) },
} satisfies Record<string, InternalLayoutDefinition>);

const IDS_BY_LAYOUT = Object.freeze({
  conceptRocketBattery: ['tos1a_tagil'],
  conceptViper: ['griffin_viper'],
  heavyWw2Six: ['kv2'],
  casemateFour: ['jpz_e100', 't95'],
  pershingFive: ['m46_patton', 'm47_patton'],
  westernManualHullAmmo: ['olifant_mk1', 'olifant_mk1a', 'olifant_mk1b', 'olifant_mk1b_optimum', 'olifant_optimum_2', 'skokiaan', 'olifant_mk1a_cast', 'sabra_mk2', 'magach6b', 'magach7c', 'chieftain5', 'amx40', 'chieftain_mk10', 'k1a1', 'amx30b', 'semel', 'strv81', 'chieftain3', 'chieftain_mk9', 'k1e1', 'type74', 'amx40_proto', 'type59', 'm60a1', 'amx30', 'amx30b2', 'm48a5_patton', 'm48a3_patton', 'magach3', 'm48a2ga2', 'm48_super', 'vickers_mk1', 'centurion3', 'centurion5_2', 'centurion5_2dk', 'shot_kal', 'centurion13', 'strv105', 'olifant_mk2', 'olifant_mk2_gt9', 'centurion5_avre', 'centurion5_1_aus', 'm60a3', 'm41a3', 'm41_bw', 'm41_jgsdf', 'm41dk1', 't49', 'm113a1_fsv', 'm113a1_mrv'],
  starship: ['m60a2'],
  osorio: ['osorio_p1', 'osorio_p2', 'ee_t3_osorio', 'ee_t4_osorio'],
  bernardini: ['tamoyo1', 'tamoyo3'],
  bernardiniX1: ['x1_pioneiro'],
  bernardiniX1A2: ['x1a2_carcara'],
  arieteManual: ['c2_ariete', 'c1_ariete', 'c1_ariete_preserie', 'c1_ariete_proto_serie1', 'c2_ariete_proto'],
  westernTwoPart: ['challenger1_mk1', 'challenger1_mk3', 'challenger1_mk2', 'challenger_x', 'challenger_x_sleek', 'fv4034', 'challenger2', 'challenger2e', 'ua_challenger2', 'challenger3_proto', 'challenger3', 'challenger3_td', 'challenger3_td_rws'],
  leopard: ['strv122', 'leo2a6', 'leo1a5', 'leo1a3dk', 'leo1a5dk', 'leo1a5dk1', 'leo1a2a1', 'leopard2_proto', 'leo2a2', 'leo2a3', 'leo2a3_b4', 'leo2a4m_can', 'leo2a4_v', 'leo2a4m', 'leo2a4', 'leo2a4_otco', 'leo2_revolution_proto', 'leo2_revolution', 'leo2_improved', 'strv121', 'leo2a6_ua', 'leo2a7v', 'leo2a6m', 'leo2a5m', 'leo2a5', 'leo2a5dk', 'leo2a7dk', 'leopard_as1'],
  // south-africa-modern-285: the production TTD's crew and stowage are the demonstrator's
  ttd: ['ttd', 'ttd_120'],
  ttd140: ['ttd_140'],
  abrams: ['m1a1', 'm1a1_abrams_hc', 'm1a1_abrams_sa', 'm1a1ha', 'm1a1_abrams_aim', 'm1a1_abrams_fep', 'ua_m1a1',
    'm1a2_abrams', 'm1a2_abrams_tusk', 'm1a2_abrams_sepv2', 'm1a2_abrams_sepv3', 'ua_m1a2_abrams', 'm1a1_aim_sa_aus', 'm1a2_sepv3_aus'],
  merkava: [
    'merkava1b', 'merkava2b', 'merkava2d', 'merkava3c', 'merkava3_baz', 'merkava4b',
    'merkava4', 'merkava3d', 'merkava4_trophy', 'merkava4_barak',
  ],
  sovietManual: ['t62_1975', 't62mv1', 't55a'],
  nationalSmDiesel: [...NATIONAL_MODERNIZATION_CONFIG.filter(c=>c.model!==0).map(c=>c.id),...NATIONAL_LEGACY_IDS],
  nationalSmTurbine: NATIONAL_MODERNIZATION_CONFIG.filter(c=>c.model===0).map(c=>c.id),
  conceptAzHybrid: ['type96_72_long','type96_72m_lei','t64bv_donbas'],
  conceptMzHybrid: ['type96_80_feng','t72_rys'],
  // release 263: the rebuilt ZTZ-85-III carries the 85-IIM's T-72-derived carousel autoloader and a crew of three
  // (docs/references/tanks/ztz85_iii.md §263), not the Type 59's manual loader
  sovietAz: ['type96b', 'ztz85_iii', 't90ms_tagil', 't90a_burlak', 't90', 't72bu', 't72b3m_2016', 't72b3', 't72b_1987', 't72b3m_2022', 't72bu_1989', 'pt91m', 't90_1992', 't90a_2004', 't90a_2006', 't90a_burlak_proto', 't90sm_2013', 't90ms_2011', 't90am', 't90m_proryv', 'ztz99_longwei', 'ztz99a', 'ztz99a2', 'ztz99a2_qinglong', 'vt4a1_baihu', 't72b3_zhuque', 't72b3m_xuanwu', 't72m1_jaguar', 'pt91a_twardy', 't90a', 't90a_vladimir', 't90m', 't90sm'],
  sovietMz: ['t80u', 't64bv1', 't64bv', 't64b1v_2022', 't64bm1m', 'pt64_tur', 't80', 't80b', 't80bv', 't80uk', 't84', 'ua_t80bv', 't80u_kursk', 't84bm_oplot_m', 'bm_oplot_m', 'bm_oplot_t', 'pt84_orzel', 'pt84_sokol', 'pt84_zbik'],
  bustleAuto: ['object292', 'type90', 'type90b', 'type10', 'leclerc_xlr', 'amx56', 'xk2_black_panther', 'k2b', 'type90a', 'type10_tk_x', 'type10b', 'type10_dozer', 'christian2', 'leclerc_s2', 'leclerc_sxxi', 'leclerc_s1', 'vt4a1', 'k2_black_panther'],
  ztz100HullCapsule: ['ztz100', 'ztz20', 'ztz20_prototype'],
  fixedAuto: ['udes03', 'strv103a', 'strv103b', 'strv103b_net', 'strv103e', 'strv152'],
  mbt70: ['mbt70'],
  stb1ModelSides: ['stb1'],
  sheridan: ['m551_sheridan', 'm551a1_tts'],
  armata: ['object148_proto', 't14_armata', 'object195', 't14_152'],
  molot: ['object477_molot'],
  kf51_evo: ['kf51_evo', 'kf51_panther'],
  kf51U: ['kf51_u'],
  abramsX: ['abramsx'],
  m1a3: ['m1a3'],
  bradley: ['m2a2_bradley', 'ua_m2a3_bradley', 'm3a3_bradley', 'm3a2_bradley'],
  linebacker: ['m6_linebacker'],
  amx10p: ['amx10p'],
  amx10pDragar: ['amx10p_25'],
  // (269: the Redback's two-man T2000 turret, beside its LAND 400 rival the KF41)
  ifvFrontTwoMan: ['marder2', 'dardo', 'lrmv_lynx', 'cv9040c', 'ua_cv9040c', 'type89', 'ajax', 'kf41_lynx', 'bmp2', 'hayate_ifv', 'fv510', 'fv510_milan', 'marder1a3', 'cv90', 'redback',
    'redback_uk_40'],
  namerIfv: ['namer_ifv'],
  m113OneManTurret: ['m113as4', 'm113a3'],
  aresRemoteApc: ['ares_apc'],
  bwp1Rcws30: ['bwp1'],
  puma: ['borsuk', 'puma_s1', 'spz_puma', 'spz_wotan', 'raiju_ifv', 'cv90_mk4_concept'],
  bmp3: ['bmp3', 'bmp3_rok'],
  bmptFive: ['bmpt_t90', 'bmpt_terminator'],
  bmptThree: ['bmpt_terminator2'],
  spaaTunguska: ['tunguska_m'],
  spaaPantsir: ['pantsir_s1'],
  spaaGepard: ['gepard_1a2'],
  spaaPgz95: ['pgz95'],
  spaaPgz09: ['pgz09'],
  spaaType87: ['type87_aw'],
  spaaMarksmanT55: ['marksman_t55'],
  spaaMarksmanLeopard2: ['itpsv_leopard2'],
  spaaLvkv9040: ['lvkv9040'],
  spaaK30: ['k30_biho'],
  spaaLoara: ['pza_loara'],
  spaaM163: ['m163_vads'],
  fictionalAuto: ['carro45t', 'pl01', 'pl01_105'],
  fictionalIfv: ['upior'],
  suppliedWarriorMilan: ['warrior_tes_h'],
  suppliedK21: ['k21'],
  suppliedCv90Mkiv: ['cv90_mk4', 'cv9035dk'],
  suppliedCv90105Tml: ['cv90105_tml'],
  suppliedUnmannedIfv: ['kurganets25', 't15_armata'],
  conceptMissilePrototype: ['ztz100_prototype'],
  conceptMissileHunter: ['object695'],
  conceptChineseIfv: ['type100'],
  suppliedGriffin50: ['griffin50mm'],
  suppliedMissileCarrier: ['aft10'],
  suppliedFrontAutoloader: ['bmp3m_dragun125'],
} satisfies Record<keyof typeof LAYOUTS, readonly string[]>);

const entries: Record<string, InternalLayoutRecord> = {};
for (const [layoutKey, ids] of Object.entries(IDS_BY_LAYOUT) as Array<[
  keyof typeof IDS_BY_LAYOUT,
  readonly string[],
]>) {
  const layout = LAYOUTS[layoutKey];
  for (const id of ids) {
    if (entries[id]) throw new Error(`duplicate internal layout for ${id}`);
    entries[id] = Object.freeze({ id, layoutKey, ...layout });
  }
}

export const INTERNAL_LAYOUT_BY_TANK: Readonly<Record<string, InternalLayoutRecord>> = (
  Object.freeze(entries)
);

export function internalLayoutFor(id: string): InternalLayoutRecord | null {
  return INTERNAL_LAYOUT_BY_TANK[id] || null;
}
