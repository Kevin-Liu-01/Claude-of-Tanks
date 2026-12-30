// The South African Army line (release 269; the owner, 2026-11-02: "flesh out south african and australian tank trees";
// Main's ruling the same day, ~/cot-lanes/sa-aus-trees-269-evidence/PROPOSAL.md): the Centurion as South Africa rebuilt
// it, from the Semel of 1974 to the Olifant Mk 1B of 1991 (the Mk 2 of 2007 stays in olifantMk2Specs.ts), each on the
// Centurion family's own mark (profiles/centurionFamily.ts; docs/references/tanks/olifant_mk1.md and the packets beside
// it). Combat data from published figures (tanks-encyclopedia's Olifant Mk I, Mk 1B and Mk 2 articles; army-technology;
// the SA Armour Museum), rounds and armour at the family's footing where no figure exists, as each comment says; the
// shown tiers by capability (II for the 20-pdr marks, III for the 105 mm marks beside the Sho't Kal and the Mk 2), the
// lineage never stepping down to the Mk 2.
import './classicFleetSpecs.ts';
import './olifantMk2Specs.ts';
import { seatOlifantTurret } from './olifantTurretSeat.ts';
import './additionalFleetSpecs.ts';
import { ALL_TANK_IDS, MODEL_SOURCE, TANK_SPECS } from './specs.ts';
import { bindFleetRegistries, cloneFleetVariant, registerFleetSpecs, stripSilhouetteDimensions } from './fleetSpecRegistry.ts';
import { ttdArmor } from './ttdArmor.ts';
import { TTD_120_GUN_PITCH, TTD_140_GUN_PITCH } from './ttdMarkGunPitch.ts';
import { addOnBoxFaces, optimum2AddOnBoxes } from './profiles/olifantOptimum2Armor.ts';

const registries = bindFleetRegistries(TANK_SPECS, MODEL_SOURCE, ALL_TANK_IDS);

const southAfrican = (id: string, donor: string, name: string, era: 'cold-war' | 'modern') => {
  const spec = cloneFleetVariant(registries.tankSpecs, id, donor, { name, nation: 'South Africa', era, role: 'mbt' });
  // (each mark's own gun depression is measured on its build: tools/gun-depression-sweep.mjs)
  for (const key of ['balancePeerOf', 'publicVisualFallback', 'label', 'roster', 'variantOf', 'gunPitchByYawDeg'] as const) delete spec[key];
  stripSilhouetteDimensions(spec.dims);
  return spec;
};

// The SADF's nutria brown of the 1970s and 1980s (the Angola and De Brug photographs; TE's Mk 1A "dark sand livery") under
// the field disruption the bush units brushed over it (owner 2026-11-03: no plain coats, and the Mk 1 and Mk 1A told apart
// at a glance): the Semel in broad dark-earth and olive bands, the Mk 1 darkened with bush green and black-brown three-tone
// (it fights under a green net), the Mk 1A in the pale sand and earth fields of a dry-season disruptive (under a straw
// net). Each carries its tactical number on the turret's side bin.
const sadfCoat = (number: string, coat: { scheme: string; base: string; weather: string; patches: string[]; camoScale: number;
  patchK?: number }) => ({ ...coat, marking: 'number' as const, number });
const semelBands = (number: string) => sadfCoat(number, { scheme: 'stripes', base: '#857356', weather: '#917f62',
  patches: ['#4d4030', '#5f6443'], camoScale: 0.55 });
const bushThreeTone = (number: string) => sadfCoat(number, { scheme: 'nato', base: '#76684d', weather: '#827456',
  patches: ['#4b5535', '#2a2720'], camoScale: 0.55, patchK: 1.3 });
const drySeasonDisruptive = (number: string) => sadfCoat(number, { scheme: 'merdc', base: '#a08b63', weather: '#ab9770',
  patches: ['#6c5a3d', '#c8b48c', '#3b3428'], camoScale: 0.6, patchK: 1.2 });

// ------------------------------------------------------------------------------------------------------- Semel --
// 1974, 35 Centurion Mk 5s (TE: "Centurion Mk.5A"): the Skokiaan's Continental AVI-1790-8 fuel-injected petrol V12 of 810
// hp and its Allison CD-850-5 semi-automatic gearbox, hydraulic steering and brakes, about 1,400 litres of fuel, the air
// filters moved; the 20-pdr and the Mk 5's skirts kept. No published weight or speed: the Mk 5's 51.8 t, and the
// Olifant Mk 1's 45 km/h less the petrol engine's lower torque (42).
const semel = southAfrican('semel', 'strv81', 'Semel', 'cold-war');
Object.assign(semel.dims, { hullLengthM: 7.56, overallLengthM: 9.85, widthM: 3.39, heightM: 2.94 });
Object.assign(semel, { weightTons: 51.8, enginePowerHp: 810, topSpeedKmh: 42, reverseSpeedKmh: 13 });
semel.visual = { ...semel.visual, ...semelBands('11') };

// ------------------------------------------------------------------------------------------------- Olifant Mk 1 --
// 1978 (153 Centurion Mk 3s converted 1979-84; TE): the Teledyne Continental AVDS-1790-2A diesel of 750 hp and a
// semi-automatic gearbox, 56 t, 45 km/h; the 20-pdr kept with the new fire control and its laser rangefinder (the War
// Thunder forum's "The Earliest Elephant", from Venter), two banks of four 81 mm dischargers, the skirts off in the bush
// (the 1987-88 Angola photographs). Hull 7.56 x 3.39 (over the skirts) x 2.94 m (TE): 3.28 m over the guards with the
// skirts off, as the Australian Mk 5/1's.
const olifant_mk1 = southAfrican('olifant_mk1', 'strv81', 'Olifant Mk 1', 'cold-war');
Object.assign(olifant_mk1.dims, { hullLengthM: 7.56, overallLengthM: 9.85, widthM: 3.28, heightM: 2.94 });
Object.assign(olifant_mk1, { hp: 1500, weightTons: 56, enginePowerHp: 750, topSpeedKmh: 45, reverseSpeedKmh: 14 });
olifant_mk1.gun = { ...olifant_mk1.gun, baseAccuracy: 0.285, aimTimeS: 2.15 };
olifant_mk1.visual = { ...olifant_mk1.visual, ...bushThreeTone('22') };

// ------------------------------------------------------------------------------------------------ Olifant Mk 1A --
// 1985 (TE; Wikipedia): the Mk 1 rearmed with the stabilised 105 mm, an Israeli L7 first and then the GT3 from Lyttelton
// Engineering Works, the Eloptro 8x gunner's sight with its laser rangefinder and a passive night sight; the 750 hp AVDS
// and its two-range transmission, 56 t, 45 km/h; the long bustle box, the net racks and the bush bar (the De Brug and
// Angola photographs). Its APFSDS a step under the Mk 2's (no published figure for the GT3's 1985 rounds).
const olifant_mk1a = southAfrican('olifant_mk1a', 'centurion5_2', 'Olifant Mk 1A', 'cold-war');
Object.assign(olifant_mk1a.dims, { hullLengthM: 7.56, overallLengthM: 9.62, widthM: 3.28, heightM: 2.94 });
Object.assign(olifant_mk1a, { hp: 1950, weightTons: 56, enginePowerHp: 750, topSpeedKmh: 45, reverseSpeedKmh: 14 });
olifant_mk1a.gun = {
  ...olifant_mk1a.gun, reloadS: 6.9, baseAccuracy: 0.28, aimTimeS: 1.95,
  shells: olifant_mk1a.gun.shells.map((shell, i) => i === 0
    ? { ...shell, name: 'GT3 APFSDS', pen100Mm: 500, pen1000Mm: 468, pen2000Mm: 436, dmg: 420, velocityMps: 1500 }
    : shell),
};
olifant_mk1a.visual = { ...olifant_mk1a.visual, ...drySeasonDisruptive('21A') };

// ---------------------------------------------------------------------- Skokiaan and Olifant Mk 1A (cast turret) --
// release 285 (Kevin, 2026-12-14: "make the old mk1 and 1a into other tanks to keep the models"; his names): the Mk 1's
// and Mk 1A's round cast-turret builds (profiles/centurionFamily.ts, the marks 'skokiaan' and 'olifant_mk1a_cast') kept
// as tanks of their own when the Mk 1 and Mk 1A took the faceted turret. Each fights as the mark it was drawn as, its
// coat and number its own: the Skokiaan's name is the SADF's first Centurion conversion programme (1972), whose
// powerpack the Semel took into service.
const skokiaan = southAfrican('skokiaan', 'strv81', 'Skokiaan', 'cold-war');
Object.assign(skokiaan.dims, { ...olifant_mk1.dims });
Object.assign(skokiaan, { hp: olifant_mk1.hp, weightTons: 56, enginePowerHp: 750, topSpeedKmh: 45, reverseSpeedKmh: 14 });
skokiaan.gun = { ...olifant_mk1.gun };
skokiaan.visual = { ...skokiaan.visual, ...bushThreeTone('24') };
const olifant_mk1a_cast = southAfrican('olifant_mk1a_cast', 'centurion5_2', 'Olifant Mk 1A (cast turret)', 'cold-war');
Object.assign(olifant_mk1a_cast.dims, { ...olifant_mk1a.dims });
Object.assign(olifant_mk1a_cast, { hp: olifant_mk1a.hp, weightTons: 56, enginePowerHp: 750, topSpeedKmh: 45, reverseSpeedKmh: 14 });
olifant_mk1a_cast.gun = { ...olifant_mk1a.gun, shells: olifant_mk1a.gun.shells.map((shell) => ({ ...shell })) };
olifant_mk1a_cast.visual = { ...olifant_mk1a_cast.visual, ...drySeasonDisruptive('23A') };

// ------------------------------------------------------------------------------------------------ Olifant Mk 1B --
// 1991, 44 built by OMC (TE): the torsion-bar hull lengthened for the bigger engine compartment, a double floor, the
// armoured skirts; passive composite packs on the glacis and spaced add-on armour on the turret's front, sides and roof;
// the GT3B with its thermal sleeve and fume extractor, Reutech's fire control, the searchlight over the gun; 59 t, 58
// km/h; the Continental AVDS-1790 at 850 (TE), 900 (army-technology) or 950 hp (Wikipedia): 900. The Mk 2 conversion
// of 2007 kept this hull and armour and added the stabilised thermal sight and hunter-killer control, so the Mk 1B
// shoots slower to aim and a little less armour on the turret's cheeks than its successor's new composite turret.
const olifant_mk1b = southAfrican('olifant_mk1b', 'olifant_mk2', 'Olifant Mk 1B', 'cold-war');
Object.assign(olifant_mk1b, { hp: 2000, weightTons: 59, enginePowerHp: 900, topSpeedKmh: 58, reverseSpeedKmh: 18 });
// the box turret keeps the Centurion's bustle radio (the Mk 2's sits higher in the Loggim turret's bustle)
const centurionRadio = TANK_SPECS.centurion5_2.armor.modules.find((box) => box.module === 'radio');
olifant_mk1b.armor.modules = olifant_mk1b.armor.modules.map((box) => (box.module === 'radio' && centurionRadio ? structuredClone(centurionRadio) : box));
for (const plate of olifant_mk1b.armor.turretPlates) {
  if (plate.name === 'turret_cheek_R' || plate.name === 'turret_cheek_L') Object.assign(plate, { keMm: 480, ceMm: 700 });
  if (plate.name === 'mantlet') Object.assign(plate, { keMm: 410, ceMm: 560 });
}
olifant_mk1b.gun = {
  ...olifant_mk1b.gun, reloadS: 7.0, baseAccuracy: 0.27, aimTimeS: 1.9,
  shells: olifant_mk1b.gun.shells.map((shell, i) => i === 0 ? { ...shell, pen100Mm: 510, pen1000Mm: 480, pen2000Mm: 450 } : shell),
};
// The SANDF's three-colour camouflage of 1994 as the Tempe tank wears it (272; the SA Armour Museum's Mk 1B in TE's
// DSCF4690-4692, Dewald Venter; Hataka's South African Army set: "the new 3-colour camouflage of Military Dark Earth, MRG
// Stone and Buffalo Green was introduced to AFVs" in 1994): MRG Stone under broad interlocking bands of Military Dark Earth
// and Buffalo Green in about equal shares, a third or so of the stone showing (the NATO painter: its second patch colour
// draws the long bands, its first the bars along them; at the reference size, 0.5). The darkest colour is an earth brown,
// not a green, and a faded grey earth, not chocolate (272 critics): the 269 coat's sand under two greens in blotches read
// woodland, with no brown (blind critics, 2026-11-04).
// The 1991-94 tanks probably left the works in plain BS 381C 450 Dark Earth, the SADF's armour colour of 1975-94, but no
// photograph of a Mk 1B in it is known, and the owner rules out plain coats (2026-11-03). The Mk 2 wears the same three
// colours in the woodland painter's smaller patches (olifantMk2Specs.ts); the Mk 1 the SADF brown under green and black.
olifant_mk1b.visual = {
  ...olifant_mk1b.visual,
  scheme: 'nato', base: '#a8957c', weather: '#b3a28a', patches: ['#5a5f4d', '#584c3f'],
  marking: 'number', number: '31B', camoScale: 0.5, patchK: 1.2,
};

// -------------------------------------------------------------------------------------------- Olifant Mk 1B Optimum --
// Release 285 (Kevin, 2026-12-14: "add the olifant mk 1b optimum ... the optimum has leopard 2a5 like front"): LIW's
// late-1990s upgrade prototype of the Mk 1B, one built and kept at the SA Armour Museum (docs/references/tanks/
// olifant_mk1b_optimum.md): the 950 hp V-12, the 105 mm GT-8 and a spaced wedge package on the turret's front over the
// Mk 1B's hull. No armour figure is published: the wedge package sits between the Mk 1B's spaced add-on armour and the
// TTD's multi-layer cheeks; the GT-8 fires the Mk 2's rounds under the Mk 2's fire control level. 60 t with the package,
// the Mk 1B's 58 km/h.
const olifant_mk1b_optimum = southAfrican('olifant_mk1b_optimum', 'olifant_mk2', 'Olifant Mk 1B Optimum', 'modern');
Object.assign(olifant_mk1b_optimum, { hp: 2050, weightTons: 60, enginePowerHp: 950, topSpeedKmh: 58, reverseSpeedKmh: 18 });
// the Centurion's bustle radio, 0.16 of the Centurion turret's length forward: the anatomy maps the sketch over the drawn
// turret, which the Optimum's open bustle basket stretches back to -3.15 m, and in place 34 % of the sketch lay behind
// the armoured bustle (module-outside-share, olifant-redesign-285; 0.16 leaves 26.5 %, the Mk 1B's 29.6 %)
const OPTIMUM_RADIO_FORWARD = 0.16;
// the Optimum 2's side modules carry the drawn turret lower, so the mapped sketch's floor fell under the turret's (39 %
// outside, almost all in its bottom quarter; forward shifts moved it 8 points at 0.34): 0.06 up leaves 20.1 %
const OPTIMUM_2_RADIO_LIFT = 0.06;
type ModuleBoxes = typeof olifant_mk1b_optimum.armor.modules;
const optimumRadio = (modules: ModuleBoxes, forward = OPTIMUM_RADIO_FORWARD, lift = 0): ModuleBoxes => modules.map((box) => (box.module === 'radio' && centurionRadio
  ? { ...structuredClone(centurionRadio),
    min: [centurionRadio.min[0], centurionRadio.min[1] + lift, centurionRadio.min[2] + forward] as [number, number, number],
    max: [centurionRadio.max[0], centurionRadio.max[1] + lift, centurionRadio.max[2] + forward] as [number, number, number] }
  : box));
olifant_mk1b_optimum.armor.modules = optimumRadio(olifant_mk1b_optimum.armor.modules);
for (const plate of olifant_mk1b_optimum.armor.turretPlates) {
  if (plate.name === 'turret_cheek_R' || plate.name === 'turret_cheek_L') Object.assign(plate, { keMm: 540, ceMm: 820 });
  if (plate.name === 'mantlet') Object.assign(plate, { keMm: 430, ceMm: 600 });
}
olifant_mk1b_optimum.gun = {
  ...olifant_mk1b_optimum.gun, reloadS: 7.0, baseAccuracy: 0.25, aimTimeS: 1.8,
  shells: registries.tankSpecs.olifant_mk2.gun.shells.map((shell) => ({ ...shell })),
};
// The SANDF's three colours of 1994 as the museum's prototype wears them: MRG Stone under large soft blotches of Buffalo
// Green and Military Dark Earth (the paint paint_olifant_mk1b_optimum), told from the Mk 1B's interlocking bands
olifant_mk1b_optimum.visual = {
  ...olifant_mk1b_optimum.visual,
  scheme: 'blotch', base: '#b09c7e', weather: '#bba98c', patches: ['#566048', '#62513e'],
  marking: 'number', number: '30', camoScale: 0.62, patchK: 1.6,
};

// ---------------------------------------------------------------------------------------------- Olifant Optimum 2 --
// Release 285 (Kevin, 2026-12-15: "make a tier X version of the optimum wiht a proper wedge that meets at a > instead of
// a flat with a ton more modern equipment and cages and armors around it"; the name his pick): an owner-authored what-if
// on the Optimum (docs/references/concepts/olifant-optimum-2-20261215.json; profiles/centurionFamily.ts mark
// olifant_optimum_2), as South Africa might have carried the one prototype on into the 2020s. Nothing of it was built:
// every figure is the game's, at the tier X footing. The Optimum's hull under a 1,200 hp powerpack and 64 t of armour
// and cages; a 120 mm smoothbore in place of the GT-8, firing the NATO DM53 family (the Strv 122's rows); the wedges swept
// to a point either side of the mantlet (cheeks at the tier X footing), composite modules on the turret's sides and
// the skirts' front, slat cages round the bustle, over the rear skirts and across the rear plate (their stand-off adds
// to the chemical-energy figure behind them), a remote 12.7 mm station and an active protection system on the roof.
const olifant_optimum_2 = southAfrican('olifant_optimum_2', 'olifant_mk2', 'Olifant Optimum 2', 'modern');
Object.assign(olifant_optimum_2, { hp: 2650, weightTons: 64, enginePowerHp: 1200, topSpeedKmh: 62, reverseSpeedKmh: 22,
  hullTraverseDegS: 36, turretTraverseDegS: 40, gunPitchDegS: 32, gunElevationDeg: 20, gunDepressionDeg: 10,
  terrainResistance: { hard: 0.75, medium: 0.9, soft: 1.6 } });
olifant_optimum_2.armor.modules = optimumRadio(olifant_optimum_2.armor.modules, OPTIMUM_RADIO_FORWARD, OPTIMUM_2_RADIO_LIFT);
olifant_optimum_2.armor.gunBarrel = { lengthM: 5.25, radiusM: 0.104 };
// the walls keep the Optimum's sides (200/320, 90/160): the modules bolted over them are their own spaced layers, laid
// from the boxes the builder draws (profiles/olifantOptimum2Armor.ts; Main's gate O5), so a round meets a module where
// one is drawn (300/560 through a turret module, 110/420 through a skirt module) and the bare wall behind the cages
const OPTIMUM_2_PLATES: Readonly<Record<string, readonly [number, number]>> = Object.freeze({
  turret_cheek_R: [720, 1000], turret_cheek_L: [720, 1000], mantlet: [480, 700],
  turret_rear: [60, 260], upper_glacis: [480, 760], lower_front: [160, 200], hull_rear: [45, 250],
});
for (const plate of [...olifant_optimum_2.armor.hullPlates, ...olifant_optimum_2.armor.turretPlates]) {
  const row = OPTIMUM_2_PLATES[plate.name];
  if (row) Object.assign(plate, { keMm: row[0], ceMm: row[1] });
}
/** Each add-on's own layer [KE, CE] mm: the composite modules and the glacis tiles' second course. */
const OPTIMUM_2_ADD_ON: Readonly<Record<'turret_module' | 'skirt_module' | 'glacis_tile', readonly [number, number]>> = Object.freeze({
  turret_module: [100, 240], skirt_module: [20, 260], glacis_tile: [40, 120],
});
for (const box of optimum2AddOnBoxes()) {
  const kind = box.name.startsWith('turret_module') ? 'turret_module' : box.name.startsWith('skirt_module') ? 'skirt_module' : 'glacis_tile';
  const [keMm, ceMm] = OPTIMUM_2_ADD_ON[kind];
  addOnBoxFaces(box).forEach((verts, index) => (box.owner === 'turret' ? olifant_optimum_2.armor.turretPlates : olifant_optimum_2.armor.hullPlates).push({
    name: `${box.name}_${index}`, verts, convexPolygon: true, kind: 'spaced' as const, era: null, moduleLink: null, gunFollow: false,
    physicalMm: Math.round(box.size[0] < box.size[1] ? box.size[0] * 1000 : box.size[1] * 1000), keMm, ceMm,
    // one closed box is one layer even when a ray crosses two of its faces
    surfaceGroup: `olifant_optimum_2:${box.name}`, // tank-ids:keep
  }));
}
olifant_optimum_2.gun = {
  ...olifant_optimum_2.gun, caliberMm: 120, reloadS: 6.2, baseAccuracy: 0.28, aimTimeS: 1.65,
  shells: registries.tankSpecs.strv122.gun.shells.map((shell) => ({ ...shell })),
};
// the 1994 three colours carried on in a darker field scheme: Buffalo Green and a black-brown in hard-edged blotches over
// MRG Stone, told from the Optimum's soft winter blotches
olifant_optimum_2.visual = {
  ...olifant_optimum_2.visual,
  scheme: 'blotch', base: '#a3916f', weather: '#b09f80', patches: ['#4c5a3e', '#3a3229'],
  marking: 'number', number: '40', camoScale: 0.55, patchK: 2.2,
};

// ------------------------------------------------------------------------------------------------- Olifant TTD --
// Project Loggim's Tank Technology Demonstrator (one prototype, 1992; TE; the SA Armour Museum), on its own construction
// (ttd-275; Kevin, 2026-11-21: "make the ttd its own tank instead of being based off of the leopard 2"; profiles/ttd.ts
// on ttdArmor.ts): 58.3 t, a twin-turbo V-8 diesel of 1,234 hp (920 kW), 71 km/h, 360 degrees of traverse in under ten
// seconds, -10/+20 degrees; the 105 mm GT3 of its trials with the Mk 2's rounds (the 120 mm GT6 never fitted); spaced
// multi-layer armour, 750 mm effective over the glacis, at the tier IV footing; the CS60N and GS60 stabilised sights with
// thermal and hunter-killer control. Its record is the 269 build's, unchanged: the Mk 2's (the South African 105 mm
// donor) with the TTD's figures, the gun's 32 deg/s elevation and the ground resistances it carried from the 2A4 kept,
// each plate's protection carried by name onto the surface that now carries it. tier-pass-285 (Kevin 12-14, "Fix the
// record"): the lower front carries the glacis's 450/650 mm; its 140/180 left the 600 mm plate under the glacis, which
// the laid range strikes, at an APC's front.
// The TTD's record, one copy: the ttd, ttd_120 and ttd_140 read it (the 140 spreads its own cheek, mantlet and sides over it).
const TTD_PROTECTION = {
  upper_glacis: [45, 450, 650], lower_front: [600, 450, 650], hull_side: [40, 70, 90], skirt_heavy: [110, 160, 450],
  skirt_rear: [10, 45, 45], track: [25, 25, 25], hull_rear: [40, 45, 45], hull_roof: [40, 40, 40],
  turret_cheek: [700, 520, 740], mantlet: [350, 400, 560], turret_side: [320, 210, 300], turret_rear: [80, 45, 45],
  turret_roof: [45, 40, 40], turret_sight_recess: [250, 300, 350], turret_wedge: [90, 220, 750],
} as const;
const ttd = southAfrican('ttd', 'olifant_mk2', 'Olifant TTD', 'modern');
ttd.armor = ttdArmor(TTD_PROTECTION);
Object.assign(ttd, { hp: 2200, weightTons: 58.3, enginePowerHp: 1234, topSpeedKmh: 71, reverseSpeedKmh: 30,
  hullTraverseDegS: 32, turretTraverseDegS: 36, gunPitchDegS: 32, gunElevationDeg: 20, gunDepressionDeg: 10,
  terrainResistance: { hard: 0.7, medium: 0.8, soft: 1.5 } });
// its own envelope (the elevation on TE's 7.78 x 3.62 m hull): 9.41 m over the gun, 2.80 m to the CS60N head
Object.assign(ttd.dims, { hullLengthM: 7.78, overallLengthM: 9.41, widthM: 3.62, heightM: 2.80 });
// the GT3's 105 mm and the Mk 2's rounds (olifantMk2Specs.ts)
ttd.gun = { ...ttd.gun, caliberMm: 105, reloadS: 6.4, baseAccuracy: 0.24, aimTimeS: 1.65,
  shells: registries.tankSpecs.olifant_mk2.gun.shells.map((shell) => ({ ...shell })) };
// the SANDF's three-tone as the demonstrator wore it, the Mk 1B's of 269: sand under a mid green and a dark green in broad
// soft patches (the parade, mobility and museum photographs). Its Factory coat is the paint paint_olifant_mk1b, whose
// recipe these colours hold exactly: the Mk 1B moved to the 1994 three-colour (272), and a published paint keeps its
// recipe under its id (tools/gen-authored-paint-catalog.mjs), so the TTD and every saved selection draw what they did.
// (Before 272 these were a shade off the paint, #ab976f/#b6a37d/#5f6b45 at 0.78; the Factory coat painted the paint's.)
ttd.visual = {
  ...ttd.visual,
  scheme: 'blotch', base: '#a7936b', weather: '#b3a07a', patches: ['#5d6a43', '#3e4a35'],
  marking: 'number', number: '01', camoScale: 0.72, patchK: 2.0,
};

// ------------------------------------------------------------------------------------- TTD 120 and TTD 140 --
// south-africa-modern-285 (Kevin's pick, 2026-12-14: "TTD 120 + TTD 140"; docs/references/tanks/ttd_120.md, ttd_140.md).
// Both on the TTD's own construction (profiles/ttd.ts marks '120' and '140') with the TTD's record: 1,234 hp, 71 km/h,
// its traverse, elevation rate and ground resistances. The 120 is Project Loggim's production standard: the demonstrator's
// armour (SAAM: 750 mm effective over the glacis) with LIW's 120 mm GT6 (SAAM: "the 120 mm GT6 for production"); the gun's
// length, the weight and the rounds are assumed at the fleet's 120 mm footing for its tier. The 140 is paper: the GT6's
// planned modular step to 140 mm (Wikipedia, Loggim); its autoloader, three-man crew, add-on modules, weight and rounds
// are assumed, the rounds at a 140 mm premium over the tier's 120 mm guns.
const ttdMark = (id: 'ttd_120' | 'ttd_140', name: string) => {
  const spec = southAfrican(id, 'olifant_mk2', name, 'modern');
  Object.assign(spec, { hullTraverseDegS: 32, turretTraverseDegS: 36, gunPitchDegS: 32, gunElevationDeg: 20, gunDepressionDeg: 10,
    terrainResistance: { hard: 0.7, medium: 0.8, soft: 1.5 }, enginePowerHp: 1234, topSpeedKmh: 71, reverseSpeedKmh: 30 });
  return spec;
};

const ttd_120 = ttdMark('ttd_120', 'Olifant TTD 120');
ttd_120.armor = ttdArmor(TTD_PROTECTION, '120');
// 59.5 t (assumed: the demonstrator's 58.3 t and the heavier gun, mount and rounds)
Object.assign(ttd_120, { hp: 2300, weightTons: 59.5 });
// 9.78 m over the gun (the muzzle 4.70 m ahead of the trunnion), 2.80 m to the CS60N head
Object.assign(ttd_120.dims, { hullLengthM: 7.78, overallLengthM: 9.78, widthM: 3.62, heightM: 2.80 });
// the GT6 at 120 mm (assumed L/50) and its rounds (assumed: the fleet's 120 mm footing at V-VI); a manual loader
ttd_120.gun = { ...ttd_120.gun, caliberMm: 120, reloadS: 6.2, baseAccuracy: 0.25, aimTimeS: 1.7,
  shells: [
    { name: '120 mm APFSDS-T', type: 'APFSDS', caliberMm: 120, pen100Mm: 760, pen1000Mm: 691, pen2000Mm: 622, dmg: 520, velocityMps: 1650, moduleDmg: 125, tracer: 'APFSDS' },
    { name: '120 mm HEAT-MP-T', type: 'HEAT', caliberMm: 120, pen100Mm: 480, pen1000Mm: 480, dmg: 470, velocityMps: 1140, moduleDmg: 130, tracer: 'HEAT' },
    { name: '120 mm HE-T', type: 'HE', caliberMm: 120, pen100Mm: 70, pen1000Mm: 70, dmg: 560, velocityMps: 900, moduleDmg: 140, tracer: 'HE' },
  ] };
ttd_120.gunPitchByYawDeg = TTD_120_GUN_PITCH;
// the SANDF's bush pattern of the late 1990s over the 1994 sand: olive, a red-brown and a near-black in broad hard-edged
// patches (a coat of its own: the Mk 2's sand, olive and brown alone are paint_olifant_mk2), number 31 on the bins
ttd_120.visual = {
  ...ttd_120.visual,
  scheme: 'woodland', base: '#a6916a', weather: '#b29f78', patches: ['#56613e', '#74553a', '#2d2b25'],
  marking: 'number', number: '31', camoScale: 0.62, patchK: 1.4,
};

const ttd_140 = ttdMark('ttd_140', 'Olifant TTD 140');
// the add-on modules over the cheeks (their faces 0.24 m proud), the mantlet and the turret's sides, the thicker front
// skirt panels (all assumed); the hull's own glacis and every other plate the TTD's
ttd_140.armor = ttdArmor({ ...TTD_PROTECTION, turret_cheek: [940, 820, 1150], mantlet: [420, 470, 640], turret_side: [400, 300, 420],
  skirt_heavy: [180, 220, 600], turret_wedge: [90, 260, 800] }, '140');
// 62 t (assumed) on the real 1,234 hp: three crew, the autoloader bustle and its magazine
Object.assign(ttd_140, { hp: 2600, weightTons: 62 });
Object.assign(ttd_140.dims, { hullLengthM: 7.78, overallLengthM: 10.08, widthM: 3.66, heightM: 2.80 });
// the GT6 at 140 mm (assumed L/46): the autoloader's steady 7.6 s, a slower lay
ttd_140.gun = { ...ttd_140.gun, caliberMm: 140, reloadS: 7.6, baseAccuracy: 0.27, aimTimeS: 2.0, soundProfile: 'gt6-140',
  shells: [
    { name: '140 mm APFSDS-T', type: 'APFSDS', caliberMm: 140, pen100Mm: 1000, pen1000Mm: 930, pen2000Mm: 860, dmg: 640, velocityMps: 1700, moduleDmg: 150, tracer: 'APFSDS' },
    { name: '140 mm HEAT-MP-T', type: 'HEAT', caliberMm: 140, pen100Mm: 600, pen1000Mm: 600, dmg: 600, velocityMps: 1100, moduleDmg: 160, tracer: 'HEAT' },
    { name: '140 mm HE-T', type: 'HE', caliberMm: 140, pen100Mm: 90, pen1000Mm: 90, dmg: 700, velocityMps: 880, moduleDmg: 170, tracer: 'HE' },
  ] };
ttd_140.gunPitchByYawDeg = TTD_140_GUN_PITCH;
// a dry-season disruptive over the SANDF sand: straw, dark earth and olive in broad soft patches, number 41
ttd_140.visual = {
  ...ttd_140.visual,
  scheme: 'merdc', base: '#a89366', weather: '#b49f74', patches: ['#6a5838', '#cdb88e', '#55603d'],
  marking: 'number', number: '41', camoScale: 0.62, patchK: 1.25,
};

// The marks' measured gun depression by yaw (tools/gun-depression-sweep.mjs --no-suit, 2026-11-02): the Semel and the Mk 1
// share the 20-pdr on the Mk 5's hull and the 1790 deck (the hump holds the gun about level astern), the Mk 1A's L7 a
// little lower over the bow quarters, the Mk 1B the Olifant hull's; no mount conflicts, nothing blocked at +20
const SEMEL_MK1_GUN_PITCH: NonNullable<typeof semel.gunPitchByYawDeg> = [[0, -9.8], [1, -8.7], [2, -8.1], [3, -7.9],
  [13, -7.7], [18, -8.2], [19, -7.3], [20, -6.9], [21, -6.6], [32, -5.9], [34, -5.9], [37, -6.5], [39, -7.2],
  [40, -7.9], [41, -9], [45, -8.9], [50, -10], [51, -9.8], [53, -9.7], [55, -9.8], [57, -10], [124, -10], [130, -9],
  [133, -9], [135, -7.7], [142, -6.1], [143, -5.1], [144, -4.5], [145, -3], [146, -1.7], [147, -1.3], [148, -1],
  [150, -1], [151, -0.4], [152, -0.2], [153, -0.2], [154, 0.5], [155, 0.9], [159, 0.9], [162, 0.7], [164, 0.2],
  [177, 0.2], [180, 0]];
semel.gunPitchByYawDeg = SEMEL_MK1_GUN_PITCH;
// (release 285) the faceted Mk 1 and Mk 1A, measured on their builds (tools/gun-depression-sweep.mjs): the Mk 1B's mantlet
// at its height in the package's slot gives the full -10 degrees to the rear quarters, and astern the gun clears the
// netted AVDS deck by a degree or two more than the cast turret's lower trunnion did
olifant_mk1.gunPitchByYawDeg = [[0, -10], [5, -10], [8, -9.9], [11, -9.9], [12, -10], [134, -10], [136, -9], [143, -7.1],
  [146, -4.8], [147, -4.2], [150, -3], [154, -2], [157, -2.1], [160, -1.7], [164, -1.7], [169, -2.4], [173, -1.6],
  [175, -1.6], [178, -1.9], [180, -2.4]];
const OLIFANT_MK1A_CAST_GUN_PITCH: NonNullable<typeof semel.gunPitchByYawDeg> = [[0, -10], [1, -9.2], [2, -8.5], [3, -8.3], [11, -7.9], [19, -7.7], [20, -7.2],
  [22, -6.9], [32, -6.4], [34, -6.4], [37, -6.9], [39, -7.4], [41, -8.4], [43, -8.2], [45, -8.2], [50, -9.7],
  [51, -9.5], [55, -9.5], [59, -10], [123, -10], [130, -8.7], [133, -8.7], [135, -7.5], [141, -5.5], [142, -5.2],
  [144, -4.9], [146, -2.7], [147, -2.2], [149, -1.6], [150, -0.5], [151, 0.1], [152, 0.4], [154, 0.6], [160, 0.5],
  [163, -0.1], [177, -0.2], [180, -0.3]];
olifant_mk1a.gunPitchByYawDeg = [[0, -10], [134, -10], [136, -8.7], [137, -8.3], [138, -8], [139, -7], [140, -6.4],
  [142, -6.1], [143, -5.4], [144, -4.8], [148, -3.9], [149, -3.1], [150, -2.7], [151, -2.7], [152, -2], [155, -1.6],
  [157, -1.6], [162, -2.3], [164, -1.6], [166, -1.5], [167, -1.5], [169, -2.1], [173, -1.4], [175, -1.4], [178, -2.1],
  [179, -2.1], [180, -2.4]];
// (release 285) the round cast builds keep the curves measured on them
skokiaan.gunPitchByYawDeg = SEMEL_MK1_GUN_PITCH;
olifant_mk1a_cast.gunPitchByYawDeg = OLIFANT_MK1A_CAST_GUN_PITCH;
// (292) measured again on the lower seat, the mantlet's underside raised: 6.5 over the front corners, 4.3 astern
olifant_mk1b.gunPitchByYawDeg = [[0, -10], [9, -10], [10, -9.7], [14, -9.6], [20, -9.6], [23, -8.9], [24, -8.2], [25, -7.7], [29, -6.6],
  [32, -6.5], [38, -7.5], [39, -7.5], [45, -8.5], [46, -8.4], [50, -8.4], [60, -10], [120, -10], [130, -8.4],
  [136, -8], [138, -7.5], [145, -7.2], [156, -4.6], [179, -4.3], [180, -4.5]];
// (release 285) measured on the Optimum's own build (tools/gun-depression-sweep.mjs): the Mk 1B's hull under the longer
// bustle, its own floor over the rear plate's kit at 180 deg; measured again on the lower seat (292)
olifant_mk1b_optimum.gunPitchByYawDeg = [[0, -10], [3, -10], [6, -9.8], [13, -9.5], [20, -9.5], [23, -8.6], [24, -8], [25, -7.5], [28, -6.6],
  [29, -6.4], [32, -6.3], [37, -6.9], [44, -8], [48, -8], [60, -9.7], [64, -9.7], [66, -10], [114, -10],
  [116, -9.7], [124, -9.3], [132, -8], [148, -6.3], [156, -4.4], [179, -4.1], [180, -4.3]];
// the Optimum 2 on its own build (tools/gun-depression-sweep.mjs, 284): the 120 mm's longer tube over the side cages'
// caps and the engine deck; measured again on the lower seat (292): the full -10 degrees ahead and abeam, 5.7 over the
// front corners, 3.8 astern
olifant_optimum_2.gunPitchByYawDeg = [[0, -10], [3, -10], [6, -9.8], [18, -9.1], [21, -8.7], [23, -8.5], [24, -7.8], [25, -7.2], [27, -6.5],
  [29, -6.1], [37, -5.7], [39, -5.8], [44, -6.1], [55, -7.3], [56, -7.3], [80, -10], [98, -10], [128, -7.2],
  [129, -7], [143, -6], [147, -5.1], [153, -4.3], [166, -3.9], [179, -3.8], [180, -4]];
// the TTD on its own hull (tools/gun-depression-sweep.mjs, ttd-275): the full -10 degrees over the front arc, a degree
// less over the corner boxes and the side louvres, held near level over the raised engine deck astern
ttd.gunPitchByYawDeg = [[0, -10], [27, -10], [30, -9.2], [32, -9.1], [33, -9.1], [34, -9.4], [35, -10], [48, -10],
  [49, -9.4], [63, -9.4], [65, -10], [99, -10], [108, -9.7], [109, -9.7], [110, -8.6], [120, -8.5], [124, -8.5],
  [125, -9.3], [141, -8.8], [142, -8.1], [143, -6], [144, -4.5], [145, -3.8], [148, -3.3], [152, -3.3], [153, -2],
  [154, -1.7], [158, -1.2], [159, -0.8], [165, -0.8], [169, -1.5], [180, -1.5]];

// (the Mk 2 is seated here, after every spec above has been cloned from it)
for (const spec of [olifant_mk1b, olifant_mk1b_optimum, olifant_optimum_2, registries.tankSpecs.olifant_mk2]) seatOlifantTurret(spec);

registerFleetSpecs(registries, ['semel', 'olifant_mk1', 'olifant_mk1a', 'olifant_mk1b', 'olifant_mk1b_optimum', 'ttd', 'skokiaan', 'olifant_mk1a_cast', 'olifant_optimum_2'],
  { semel, olifant_mk1, olifant_mk1a, olifant_mk1b, olifant_mk1b_optimum, ttd, skokiaan, olifant_mk1a_cast, olifant_optimum_2 });
registerFleetSpecs(registries, ['ttd_120', 'ttd_140'], { ttd_120, ttd_140 });
