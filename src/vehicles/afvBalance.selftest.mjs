/** Regression coverage for ordinary, explicit, per-vehicle IFV stats. */

import assert from 'node:assert/strict';
import './tankFactory.ts'; // registers the complete modern roster
import { ALL_TANK_IDS, TANK_SPECS, getSpec } from './specs.ts';
import { VEHICLE_SIZE_FACTORS } from './vehicleSizePolicy.ts';

const EXPECTED = Object.freeze({
  amx10p: { hp: 2000, speed: 65, reverse: 22, traverse: 53.8, damage: 44, pen: [190, 170, 150], reload: .22, sound: 'rh202', missile: null },
  amx10p_25: { hp: 2300, speed: 65, reverse: 22, traverse: 53.8, damage: 70, pen: [225, 205, 185], reload: .30, sound: 'm242-bushmaster', missile: null },
  m2a2_bradley:       { hp: 1650, speed: 61, reverse: 20, traverse: 44.5, damage: 58, pen: [130, 118, 106], reload: 0.42, sound: 'm242-bushmaster', missile: [540, 'tow-launch'] },
  // 268: the M3A2 (m3a2BradleySpecs.ts), the M2A2's vehicle and rounds under the classic turret; its recon doctrine (roleProfiles.ts) turns the hull faster
  m3a2_bradley:       { hp: 1650, speed: 61, reverse: 20, traverse: 47, damage: 58, pen: [130, 118, 106], reload: 0.42, sound: 'm242-bushmaster', missile: [540, 'tow-launch'] },
  bmp2:               { hp: 1050, speed: 65, reverse: 12, traverse: 53, damage: 42, pen: [74, 66, 58], reload: 0.28, sound: '2a42', missile: [430, 'konkurs-launch'] },
  spz_puma:           { hp: 2000, speed: 70, reverse: 30, traverse: 48.8, damage: 64, pen: [165, 150, 135], reload: 0.40, sound: 'mk30-2', missile: [520, 'spike-launch'] },
  marder2: { hp:2750,speed:60,reverse:27,traverse:44.5,damage:135,pen:[185,170,155],reload:.55,sound:'xm913-50',missile:null },
  spz_wotan:        { hp: 2750, speed: 70, reverse: 30, traverse: 53, damage: 82, pen: [210, 192, 174], reload: 0.38, sound: 'mk30-2', missile: [720, 'spike-launch'] },
  raiju_ifv: { hp: 2700, speed: 78, reverse: 32, traverse: 57.2, damage: 120, pen: [240, 220, 200], reload: 0.46, sound: 'kde-35', missile: [720, 'jyu-mat-launch'] },
  cv90:               { hp: 2425, speed: 70, reverse: 40, traverse: 51.9, damage: 115, pen: [210, 192, 174], reload: 0.44, sound: 'bofors-40', missile: null },
  // 265: the Danish CV9035 DK on the Mk IV (denmarkSpecs.ts): the 35 mm at tier V's footing, its report the fleet's 35 mm
  cv9035dk:           { hp: 2425, speed: 70, reverse: 40, traverse: 51.9, damage: 115, pen: [205, 188, 170], reload: 0.55, sound: 'kde-35', missile: null },
  // 265: the Ukrainian CV9040C (ukraineCv90Specs.ts), the Swedish CV9040C's combat
  ua_cv9040c:         { hp: 2425, speed: 70, reverse: 40, traverse: 51.9, damage: 115, pen: [210, 192, 174], reload: 0.44, sound: 'bofors-40', missile: null },
  // 2026-10-25: folded into the modern Tier X IFVs (fleetBalancePass applyModernEraFold): a slower 50 mm, a little less pen
  cv90_mk4_concept:          { hp: 2825, speed: 74, reverse: 42, traverse: 55.1, damage: 145, pen: [280, 258, 236], reload: 0.66, sound: 'xm913-50', missile: [760, 'spike-launch'] },
  hayate_ifv:             { hp: 1450, speed: 70, reverse: 16, traverse: 48.8, damage: 82, pen: [112, 100, 88], reload: 0.52, sound: 'kde-35', missile: [500, 'jyu-mat-launch'] },
  fv510:              { hp: 1400, speed: 75, reverse: 20, traverse: 47.7, damage: 90, pen: [96, 86, 76], reload: 0.75, sound: 'rarden-l21a1', missile: null },
  fv510_milan:        { hp: 1750, speed: 68, reverse: 20, traverse: 45.6, damage: 88, pen: [120, 108, 96], reload: 0.60, sound: 'rarden-l21a1', missile: [520, 'milan-launch'] },
  bmp3_rok:           { hp: 1700, speed: 70, reverse: 20, traverse: 50.9, damage: 60, pen: [165, 150, 135], reload: 0.45, sound: '2a72', missile: [500, 'arkan-launch'] },
  ua_m2a3_bradley:    { hp: 2150, speed: 61, reverse: 22, traverse: 42.4, damage: 68, pen: [165, 150, 135], reload: 0.38, sound: 'm242-bushmaster', missile: [560, 'tow-launch'] },
  // 258: lifted to its shown tier V by fleetBalancePass applyShownTierFloors (pen); marder1a3 and upior likewise
  bmpt_terminator2:   { hp: 2700, speed: 60, reverse: 18, traverse: 32, damage: 52, pen: [125, 112, 100], reload: 0.30, sound: 'twin-2a42', missile: [540, 'ataka-launch'] },
  bwp1:               { hp: 1850, speed: 68, reverse: 28, traverse: 50.9, damage: 62, pen: [158, 144, 130], reload: 0.32, sound: 'mk30-2', missile: [580, 'spike-launch'] },
  marder1a3:          { hp: 1250, speed: 65, reverse: 17, traverse: 53, damage: 32, pen: [76, 68, 60], reload: 0.20, sound: 'rh202', missile: [450, 'milan-launch'] },
  m3a3_bradley:       { hp: 2300, speed: 61, reverse: 20, traverse: 49.3, damage: 70, pen: [185, 170, 155], reload: 0.33, sound: 'm242-bushmaster', missile: [700, 'tow-launch'] },
  // 272 (airDefenseFirepower.ts): the M6 joins the air-defence rule: the cohort's 25 mm damage (52 -> 17) at the 0.05 s floor
  // 276 (Kevin: "make the m6 linebackers gun a minigun so its an evolution from the m163"): the GAU-12/U on the M163's rotary
  // path, one round a tick in 200-round bursts with the 2 s reset; the PGU-20/U API a step over the M163's M53 (9.2 a round
  // against 7.4, pen 125/108/90 against 90/72/55) and under the M242's M919 APFSDS (190/175/160), its sustained output
  // where the M242 had it (~20,800 a minute against 20,400)
  m6_linebacker:      { hp: 2400, speed: 60, reverse: 22, traverse: 47, damage: 9.2, pen: [125, 108, 90], reload: 2, cycle: 1 / 60, magazine: 200, rotary: true, sound: 'gau-12', missile: [340, 'tow-launch'] },
  bmp3:               { hp: 1450, speed: 70, reverse: 20, traverse: 50.9, damage: 55, pen: [112, 102, 92], reload: 0.34, sound: '2a72', missile: [500, 'arkan-launch'] },
  upior:              { hp: 2700, speed: 75, reverse: 30, traverse: 55.1, damage: 58, pen: [158, 143, 128], reload: 0.30, sound: '2a72', missile: [550, 'spike-launch'] },
  bmpt_t90:           { hp: 2950, speed: 60, reverse: 18, traverse: 30.1, damage: 50, pen: [122, 110, 98], reload: 0.28, sound: 'twin-2a42', missile: [500, 'ataka-launch'] },
  // 267: the original Terminator between the BMPT-72 and the BMPT T-90
  bmpt_terminator:    { hp: 2820, speed: 60, reverse: 18, traverse: 31, damage: 51, pen: [123, 111, 99], reload: 0.29, sound: 'twin-2a42', missile: [520, 'ataka-launch'] },
  // 2026-09-17 owner: the Type 100 becomes a Chinese IFV (30 mm belt, HJ-10 guided HEAT)
  type100:            { hp: 2700, speed: 76, reverse: 32, traverse: 57.2, damage: 92, pen: [235, 215, 195], reload: 0.40, sound: 'mk30-2', missile: [700, 'spike-launch'] },
  kurganets25:      { hp: 2750, speed: 70, reverse: 30, traverse: 53, damage: 82, pen: [210, 192, 174], reload: 0.38, sound: 'mk30-2', missile: [720, 'spike-launch'] },
  // 285: the T-15 Armata (russiaIfvSpecs.ts): the Kinzhal's 57 mm and the BMPT's Ataka-T on the Armata hull; heavier, slower, more hp
  t15_armata:       { hp: 3150, speed: 65, reverse: 25, traverse: 46.6, damage: 165, pen: [300, 276, 252], reload: 0.75, sound: 'xm913-50', missile: [520, 'ataka-launch'] },
  // 2026-10-13: the Tier X Warrior TES(H) envelope (FLEET_BALANCE_REVISION.warrior_tes_h): TES(H) armour, hotter L14A2.
  warrior_tes_h:      { hp: 2300, speed: 68, reverse: 20, traverse: 45.6, damage: 88, pen: [150, 135, 120], reload: 0.60, sound: 'rarden-l21a1', missile: [520, 'milan-launch'] },
  griffin50mm:        { hp: 2000, speed: 70, reverse: 30, traverse: 48.8, damage: 145, pen: [290, 266, 242], reload: 0.56, sound: 'xm913-50', missile: null },
  // 2026-10-25: the KF41, CV90 Mk IV, Type 89, LRMV and Borsuk rows fold into the modern Tier X IFVs (applyModernEraFold)
  kf41_lynx:        { hp: 2000, speed: 70, reverse: 30, traverse: 48.8, damage: 120, pen: [210, 192, 174], reload: 0.55, sound: 'kde-35', missile: null },
  k21:             { hp: 2425, speed: 70, reverse: 40, traverse: 54.9, damage: 115, pen: [210, 192, 174], reload: 0.44, sound: 'bofors-40', missile: [500, 'jyu-mat-launch'] },
  ajax:            { hp: 2425, speed: 70, reverse: 40, traverse: 54.9, damage: 115, pen: [210, 192, 174], reload: 0.44, sound: 'bofors-40', missile: null },
  cv90_mk4:       { hp: 2825, speed: 74, reverse: 42, traverse: 55.1, damage: 120, pen: [240, 220, 200], reload: 0.55, sound: 'kde-35', missile: [720, 'jyu-mat-launch'] },
  // 2026-09-19 owner: missile-primary Object concept trades protection for handling.
  object695:      { hp: 2150, speed: 84, reverse: 36, traverse: 63.6, damage: 320, pen: [880, 880, 880], reload: 14, sound: 'konkurs-launch', missile: [320, 'konkurs-launch'] },
  griffin_viper:    { hp: 2050, speed: 68, reverse: 30, traverse: 48.8, damage: 140, pen: [650, 650, 650], reload: 1, sound: 'konkurs-launch', missile: [140, 'konkurs-launch'] },
  namer_ifv:           { hp: 2650, speed: 54, reverse: 20, traverse: 32, damage: 70, pen: [180, 164, 148], reload: 0.35, sound: 'mk30-2', missile: null },
  ares_apc:          { hp: 1800, speed: 70, reverse: 30, traverse: 50.4, damage: 24, pen: [80, 70, 55], reload: 0.14, sound: 'heavy-machine-gun', missile: null },
  // 2026-09-25 IFV identity batch: the three X replicas inherit their kept originals' combat tuning
  // (docs/references/batches/ifv-replicas-20260925.md); the CV9040C carries no missile rack. The three
  // photographic additions are authored in europePhotoIfvSpecs.ts (docs/references/batches/europe-ifvs-20260925.md).
  puma_s1:       { hp: 2750, speed: 70, reverse: 30, traverse: 53, damage: 82, pen: [210, 192, 174], reload: 0.38, sound: 'mk30-2', missile: [720, 'spike-launch'] },
  cv9040c:              { hp: 2425, speed: 70, reverse: 40, traverse: 51.9, damage: 115, pen: [210, 192, 174], reload: 0.44, sound: 'bofors-40', missile: null },
  type89:            { hp: 2700, speed: 78, reverse: 32, traverse: 57.2, damage: 120, pen: [185, 170, 155], reload: 0.55, sound: 'kde-35', missile: [720, 'jyu-mat-launch'] },
  dardo:               { hp: 2150, speed: 70, reverse: 25, traverse: 48.8, damage: 68, pen: [185, 167, 149], reload: 0.42, sound: 'm242-bushmaster', missile: null },
  lrmv_lynx:           { hp: 2900, speed: 70, reverse: 30, traverse: 44.8, damage: 90, pen: [185, 170, 155], reload: 0.38, sound: 'kde-35', missile: null },
  borsuk:              { hp: 2650, speed: 65, reverse: 30, traverse: 51.5, damage: 84, pen: [185, 170, 155], reload: 0.38, sound: 'mk30-2', missile: [650, 'spike-launch'] },
  // 268: the twin-cannon air defence on the BMPT twin 2A42 rows (30 mm), scaled by calibre for 25 and 35 mm; their SAMs on
  // the M6 Linebacker's Stinger handling (gm352AirDefenseSpecs.ts, gepardSpecs.ts, chineseAirDefenseSpecs.ts)
  // 2026-11-06 (the owner: "a super super high fire rate and a tonn of ammo", airDefenseFirepower.ts): every air-defence gun
  // at the 0.05 s floor, each round's damage scaled for twice the sustained output, the M163 in 300-round bursts.
  tunguska_m:          { hp: 2300, speed: 65, reverse: 18, traverse: 44.8, damage: 17, pen: [125, 112, 100], reload: 0.05, sound: 'twin-2a42', missile: [360, 'tow-launch'] },
  pantsir_s1:          { hp: 2450, speed: 65, reverse: 18, traverse: 43.7, damage: 18, pen: [122, 110, 98], reload: 0.05, sound: 'twin-2a42', missile: [380, 'tow-launch'] },
  gepard_1a2:          { hp: 2500, speed: 65, reverse: 25, traverse: 42.6, damage: 17, pen: [146, 131, 117], reload: 0.05, sound: 'kde-35', missile: null },
  pgz95:               { hp: 2000, speed: 53, reverse: 16, traverse: 49.3, damage: 17, pen: [125, 112, 100], reload: 0.05, sound: 'm242-bushmaster', missile: [300, 'tow-launch'] },
  pgz09:               { hp: 2400, speed: 55, reverse: 18, traverse: 44.8, damage: 18, pen: [142, 128, 114], reload: 0.05, sound: 'kde-35', missile: null },
  // 269: the second air-defence round, guns only: the Gepard's KDA rows for the four twin-35 mm vehicles, the Tunguska-M's
  // 30 mm rows for the K30's KCB, and the twin-35 mm rows scaled by calibre (x 40/35) for the Lvkv 9040's one Bofors
  // (type87Specs.ts, marksmanSpecs.ts, lvkv9040Specs.ts, k30BihoSpecs.ts, loaraSpecs.ts)
  type87_aw:           { hp: 2350, speed: 53, reverse: 20, traverse: 42.6, damage: 17, pen: [146, 131, 117], reload: 0.05, sound: 'kde-35', missile: null },
  marksman_t55:        { hp: 2400, speed: 50, reverse: 12, traverse: 40.3, damage: 17, pen: [146, 131, 117], reload: 0.05, sound: 'kde-35', missile: null },
  itpsv_leopard2:      { hp: 2600, speed: 72, reverse: 25, traverse: 44.8, damage: 17, pen: [146, 131, 117], reload: 0.05, sound: 'kde-35', missile: null },
  lvkv9040:            { hp: 2350, speed: 70, reverse: 40, traverse: 51.5, damage: 18, pen: [167, 150, 134], reload: 0.05, sound: 'bofors-40', missile: null },
  k30_biho:            { hp: 2150, speed: 65, reverse: 20, traverse: 51.5, damage: 17, pen: [125, 112, 100], reload: 0.05, sound: 'mk30-2', missile: null },
  pza_loara:           { hp: 2550, speed: 60, reverse: 20, traverse: 38.1, damage: 17, pen: [146, 131, 117], reload: 0.05, sound: 'kde-35', missile: null },
  // 269 (the m113-hull-269 side, pinned at its merge into the air-defence lane at the merged tree's values): the
  // M113AS4's .50 and twin TOW-2A and the US M113A3's .50 on the Ares APC's rows (australiaSpecs.ts, usaM113Specs.ts),
  // the AS21 Redback's 30 mm and Spike LR2 (australiaSpecs.ts)
  m113as4:             { hp: 1300, speed: 65, reverse: 14, traverse: 61.6, damage: 24, pen: [80, 70, 55], reload: 0.14, sound: 'heavy-machine-gun', missile: [450, 'tow-launch'] },
  redback:             { hp: 2700, speed: 65, reverse: 30, traverse: 47, damage: 95, pen: [245, 224, 202], reload: 0.28, sound: 'mk30-2', missile: [680, 'spike-launch'] },
  // 285: the UK offer's AS21 Redback CT40: the Redback's hull and mobility, the Ajax's CT40, cannon-only (redbackUkSpecs.ts)
  redback_uk_40:       { hp: 2700, speed: 65, reverse: 30, traverse: 47, damage: 115, pen: [210, 192, 174], reload: 0.44, sound: 'bofors-40', missile: null },
  m113a3:              { hp: 1500, speed: 66, reverse: 14, traverse: 61.6, damage: 24, pen: [80, 70, 55], reload: 0.14, sound: 'heavy-machine-gun', missile: null },
  // 269: the M163 VADS (m163Specs.ts): its 20 mm Vulcan at the gun's 1,000 rounds a minute (cycle 0.06 s) in the burst
  // limiter's 60-round bursts, the headline reload the burst limiter's 4.0 s reset (a magazine's: fleetBalance.selftest)
  // (2026-11-06, airDefenseFirepower.ts: the floor cycle 0.05 s, 300-round bursts, the reset 2 s; 270: a rotary gun, one
  // round a tick, 7 damage a round for twice the authored output)
  m163_vads:           { hp: 1750, speed: 64, reverse: 14, traverse: 61.6, damage: 7.4, pen: [90, 72, 55], reload: 2, cycle: 1 / 60, magazine: 300, rotary: true, sound: 'rh202', missile: null },
});

const ifvIds = ALL_TANK_IDS.filter((id) => TANK_SPECS[id]?.role === 'ifv');
assert.equal(ifvIds.length, 62, 'complete selectable IFV fleet'); // Includes independent Marder 2 and M6; SPz Wotan remains selectable; 265: the CV9035 DK; 266: the Ukrainian CV9040C; 267: the BMPT Terminator; 268: the five twin-cannon air-defence vehicles and the M3A2; 269: the second air-defence round's six, then (the m113-hull-269 merge) the M113AS4, the Redback and the US M113A3, then the M163 VADS; 285: the AS21 Redback CT40; russia-ifv-285: the T-15 Armata.
assert.deepEqual([...ifvIds].sort(), Object.keys(EXPECTED).sort(),
  'the explicit stat table covers exactly the selectable IFVs');

const hpValues = new Set();
const cannonDamage = new Set();
const cannonReload = new Set();
const missileDamage = new Set();
const mobilitySignatures = new Set();

for (const id of ifvIds) {
  const expected = EXPECTED[id];
  const raw = TANK_SPECS[id];
  const spec = getSpec(id);
  assert.strictEqual(spec, raw, `${id}: lookup returns the canonical spec without a class-wide wrapper`);

  const before = JSON.stringify({ hp: raw.hp, gun: raw.gun, armor: raw.armor });
  getSpec(id);
  assert.equal(JSON.stringify({ hp: raw.hp, gun: raw.gun, armor: raw.armor }), before,
    `${id}: repeated lookups never mutate or stack balance values`);

  assert.equal(spec.hp, expected.hp, `${id}: HP`);
  assert.equal(spec.topSpeedKmh, expected.speed, `${id}: forward speed`);
  assert.equal(spec.reverseSpeedKmh, expected.reverse, `${id}: reverse speed`);
  assert.equal(spec.hullTraverseDegS, expected.traverse, `${id}: hull traverse`);
  assert.equal(spec.gun.soundProfile, expected.sound, `${id}: weapon report`);

  const round = spec.gun.shells[0];
  assert.equal(spec.gun.reloadS, expected.reload, `${id}: headline reload`);
  // (a burst magazine's rounds cycle at the magazine's own interval: the M163 VADS, 269)
  assert.equal(round.reloadS, expected.cycle ?? expected.reload, `${id}: default-round reload`);
  if (expected.magazine) {
    assert.deepEqual(spec.gun.autoloader, { magazineSize: expected.magazine, intraClipS: expected.cycle, fullReloadS: expected.reload,
      ...(expected.rotary ? { rotary: true } : {}) }, `${id}: the burst magazine`);
  }
  assert.equal(round.dmg, expected.damage, `${id}: default-round damage`);
  assert.deepEqual([round.pen100Mm, round.pen1000Mm, round.pen2000Mm], expected.pen,
    `${id}: default-round penetration curve`);

  const guided = spec.gun.shells.find((shell) => shell.guided);
  if (expected.missile) {
    assert.ok(guided, `${id}: guided weapon exists`);
    assert.equal(guided.dmg, expected.missile[0], `${id}: guided damage`);
    assert.equal(guided.soundProfile, expected.missile[1], `${id}: launcher report`);
    // (270, airDefenseFirepower.ts) a rack fired whole in salvos reloads as a group in 6 s
    assert.ok(spec.gun.primaryGuided ? guided.reloadS === expected.reload
      : spec.gun.launcherSalvo ? guided.reloadS === 6 : guided.reloadS >= 2 && guided.reloadS <= 3,
      `${id}: primary rack uses its authored cycle; auxiliary launcher remains independent`);
    missileDamage.add(guided.dmg);
  } else {
    assert.equal(guided, undefined, `${id}: gun-only vehicle stays gun-only`);
  }

  hpValues.add(spec.hp);
  cannonDamage.add(round.dmg);
  cannonReload.add(round.reloadS);
  mobilitySignatures.add(`${spec.topSpeedKmh}/${spec.reverseSpeedKmh}/${spec.hullTraverseDegS}`);
}

assert.ok(hpValues.size >= 14, `HP remains too uniform (${hpValues.size} unique)`);
assert.equal(Math.min(...hpValues), 1050, 'BMP-2 owns the lightest HP pool');
// 285: the T-15 Armata (3150, the heavy IFV on the MBT hull, approved plan) takes the heaviest pool from the BMPT T-90 (2950)
assert.equal(Math.max(...hpValues), 3150, 'T-15 Armata owns the heaviest HP pool');
assert.ok(cannonDamage.size >= 12, `autocannon damage remains too uniform (${cannonDamage.size} unique)`);
assert.ok(Math.max(...cannonDamage) - Math.min(...cannonDamage) >= 58,
  '20 mm volume fire and 30 mm RARDEN alpha are materially distinct');
assert.ok(cannonReload.size >= 12, `weapon cycles remain too uniform (${cannonReload.size} unique)`);
assert.ok(missileDamage.size >= 10, `missile damage remains too uniform (${missileDamage.size} unique)`);
assert.ok(mobilitySignatures.size >= 12,
  `mobility remains too uniform (${mobilitySignatures.size} unique signatures)`);

assert.equal(getSpec('bmp3').gun.shells[2].dmg, 360, 'BMP-3 keeps its 100 mm HE identity');
assert.equal(getSpec('bmp3').gun.shells[2].reloadS, 4, 'BMP-3 100 mm HE has a full reload');
assert.equal(getSpec('bmp3').gun.shells[2].soundProfile, 'bmp3-100mm',
  'BMP-3 100 mm report does not masquerade as its 30 mm autocannon');
// The authored axes are source-frame stations; the installed spec carries the owner's whole-vehicle size
// (bmpt_t90 at 1.05 with the T-90 family, 2026-10-02 main 245aa4e4e) exactly once.
for (const id of ['bmpt_terminator2', 'bmpt_t90', 'bmpt_terminator']) {
  assert.deepEqual(getSpec(id).gun.muzzles.map((muzzle) => muzzle.x),
    (id === 'bmpt_t90' ? [-0.20, 0.20] : id === 'bmpt_terminator' ? [-0.15, 0.15] : [-0.16, 0.16])
      .map((x) => x * (VEHICLE_SIZE_FACTORS[id] ?? 1)),
    `${id}: authentic twin-barrel fire axes`);
}

const abrams = TANK_SPECS.m1a1_abrams_hc;
const abramsBefore = JSON.stringify({ hp: abrams.hp, gun: abrams.gun, armor: abrams.armor });
getSpec('m1a1_abrams_hc');
assert.equal(JSON.stringify({ hp: abrams.hp, gun: abrams.gun, armor: abrams.armor }), abramsBefore,
  'IFV balancing never leaks into an MBT');

console.log(`afvBalance.selftest: ${ifvIds.length} canonical IFVs, ${hpValues.size} HP pools, ` +
  `${cannonDamage.size} damage values, ${cannonReload.size} reload cycles passed`);
