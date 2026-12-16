// Fleet-wide deterministic balance pass. Applied once after every spec pack
// has registered and before combat anatomy is finalized.

import { scaleNonExternalArmor } from './fleetSpecRegistry.ts';
import { DONOR_SPECS, TKX_PROTOTYPE_FRAME } from './donorSpecs.ts';
import type { FleetTankSpec, TankSpecRegistry } from './specContracts.ts';

const appliedRegistries = new WeakSet<object>();

function spec(registry: TankSpecRegistry, id: string): FleetTankSpec {
  const value = registry[id];
  if (!value) throw new Error(`Fleet balance pass is missing ${id}`);
  return value;
}

function primary(
  registry: TankSpecRegistry,
  id: string,
  values: { damage?: number; pen100?: number; pen1000?: number; pen2000?: number },
): void {
  const round = spec(registry, id).gun.shells[0];
  if (values.damage != null) round.dmg = values.damage;
  if (values.pen100 != null) round.pen100Mm = values.pen100;
  if (values.pen1000 != null) round.pen1000Mm = values.pen1000;
  if (values.pen2000 != null) round.pen2000Mm = values.pen2000;
}

function armor(registry: TankSpecRegistry, id: string, factor: number): void {
  scaleNonExternalArmor(spec(registry, id), factor);
}

/**
 * 235 (turretRigScale.ts): these turrets' combat cells were measured at 1/scale until the builders' turret squash moved
 * off rig_turret. The cells now match the drawn turret, and its true face slopes change how much of a frontal shot the
 * turret stops. Each factor scales the turret's frontal zones (the main cheek, wedge, front, mantlet and gun-notch
 * plates, KE and CE), so that the share of frontal turret hits a tier-typical APFSDS fails to penetrate is back within
 * 10 % of what it was (0.8, 1.0 and 1.2 x the tier's median MBT pen100). Side plates are left as they were: the side-on
 * gains come from ricochets on the true cheek slopes, and thinner sides would not undo them.
 */
const TURRET_FRONT_COMPENSATION: Readonly<Record<string, number>> = Object.freeze({
  t90am: 0.857, fv4034: 1.427, challenger2: 1.251, challenger2e: 1.361, ua_challenger2: 1.361,
  merkava1b: 0.932, merkava3c: 0.852,
});
const TURRET_FRONT_ZONE = /cheek|wedge|front|mantlet|gun_notch/i;

/** Scales a turret's mantlet and gun-notch plates (KE and CE) alone. */
function mantlet(registry: TankSpecRegistry, id: string, factor: number): void {
  for (const plate of spec(registry, id).armor.turretPlates) {
    if (plate.kind !== 'main' || !/mantlet|gun_notch/i.test(plate.name)) continue;
    plate.keMm = Math.round(plate.keMm * factor);
    plate.ceMm = Math.round(plate.ceMm * factor);
  }
}

function turretFront(registry: TankSpecRegistry, id: string, factor: number): void {
  for (const plate of spec(registry, id).armor.turretPlates) {
    if (plate.kind !== 'main' || !TURRET_FRONT_ZONE.test(plate.name) || /side|cupola/i.test(plate.name)) continue;
    plate.keMm = Math.round(plate.keMm * factor);
    plate.ceMm = Math.round(plate.ceMm * factor);
  }
}

/** Scales a hull's frontal main plates (the glacis, the lower front and the forward hatch faces), KE and CE. */
function hullFront(registry: TankSpecRegistry, id: string, factor: number): void {
  for (const plate of spec(registry, id).armor.hullPlates) {
    if (plate.kind !== 'main' || !/glacis|lower_front|front/i.test(plate.name) || /side/i.test(plate.name)) continue;
    plate.keMm = Math.round(plate.keMm * factor);
    plate.ceMm = Math.round(plate.ceMm * factor);
  }
}

/** Gives a vehicle drawn on another's shell that shell's main plates (KE and CE, by plate name); add-on plates stay. */
function mainArmorFrom(registry: TankSpecRegistry, id: string, shellId: string): void {
  const shell = spec(registry, shellId).armor;
  const own = spec(registry, id).armor;
  for (const [plates, shellPlates] of [[own.hullPlates, shell.hullPlates], [own.turretPlates, shell.turretPlates]]) {
    for (const plate of plates) {
      if (plate.kind !== 'main') continue;
      const match = shellPlates.find((candidate) => candidate.kind === 'main' && candidate.name === plate.name);
      if (!match) throw new Error(`${id}: ${shellId} has no main plate ${plate.name}`);
      plate.keMm = match.keMm;
      plate.ceMm = match.ceMm;
    }
  }
}

/** Apply the reviewed 2026-09 full-fleet balance revision exactly once. */
export function applyFleetBalancePass(registry: TankSpecRegistry): void {
  if (appliedRegistries.has(registry)) return;
  appliedRegistries.add(registry);

  // Next-generation MBTs.
  {
    const tank = spec(registry, 'm1a3');
    Object.assign(tank, {
      hp: 2750, topSpeedKmh: 72, reverseSpeedKmh: 34,
      hullTraverseDegS: 44, turretTraverseDegS: 48,
    });
    Object.assign(tank.gun, { reloadS: 21, baseAccuracy: 0.25, aimTimeS: 1.45 });
    Object.assign(tank.gun.autoloader!, { intraClipS: 2.5, fullReloadS: 21 });
    // Main 2026-10-29: the SEPv3's M829A4 on the demonstrator's 120 mm (was 570 / 930-846-760 on the 130 mm XM1301).
    primary(registry, 'm1a3', { damage: 540, pen100: 916, pen1000: 833, pen2000: 750 });
    Object.assign(tank.gun.shells[1], {
      dmg: 600, pen100Mm: 950, pen1000Mm: 950, reloadS: 3, count: 4,
    });
    armor(registry, 'm1a3', 0.88);
  }
  {
    const tank = spec(registry, 'challenger3_proto');
    Object.assign(tank, { hp: 2650, topSpeedKmh: 62, reverseSpeedKmh: 24 });
    Object.assign(tank.gun, { reloadS: 5.9, baseAccuracy: 0.24, aimTimeS: 1.6 });
    primary(registry, 'challenger3_proto', { pen100: 880, pen1000: 810, pen2000: 730 });
  }
  {
    // release 262: the 2021 demonstrator a step under the prototype: DM63A1 for DM73, the Challenger 2's 1,200 hp; its
    // field fit shares the package (its remote M2 is its own auxiliary weapon, a tonne heavier and a shade slower)
    for (const id of ['challenger3_td', 'challenger3_td_rws']) {
      const tank = spec(registry, id);
      Object.assign(tank, { hp: 2550, topSpeedKmh: id === 'challenger3_td' ? 59 : 58, reverseSpeedKmh: 22 });
      Object.assign(tank.gun, { reloadS: 6.1, baseAccuracy: 0.245, aimTimeS: 1.65 });
      primary(registry, id, { pen100: 850, pen1000: 780, pen2000: 700 });
    }
  }
  {
    const tank = spec(registry, 'challenger3');
    Object.assign(tank, { hp: 2780, topSpeedKmh: 60, reverseSpeedKmh: 24 });
    // 2026-10-25: aim 1.5 -> 1.65 s, inside the modern Tier X fire-control ceiling, still a step over the prototype
    Object.assign(tank.gun, { reloadS: 5.7, baseAccuracy: 0.22, aimTimeS: 1.65 });
    primary(registry, 'challenger3', { pen100: 900, pen1000: 820, pen2000: 740 });
  }

  // T-90 family.
  {
    const tank = spec(registry, 't90_1992');
    Object.assign(tank, {
      hp: 2550, enginePowerHp: 1050, topSpeedKmh: 65, reverseSpeedKmh: 12,
      hullTraverseDegS: 42, turretTraverseDegS: 38,
    });
    Object.assign(tank.gun, { reloadS: 6.1, baseAccuracy: 0.31, aimTimeS: 1.85 });
    primary(registry, 't90_1992', { damage: 550, pen100: 840, pen1000: 780, pen2000: 700 });
    armor(registry, 't90_1992', 1.15);
  }
  {
    const tank = spec(registry, 't90m_proryv');
    Object.assign(tank, { hp: 2900, reverseSpeedKmh: 14 });
    Object.assign(tank.gun, { reloadS: 6.1, baseAccuracy: 0.3, aimTimeS: 1.7 });
    primary(registry, 't90m_proryv', { pen100: 880, pen1000: 820, pen2000: 740 });
    armor(registry, 't90m_proryv', 1.05);
  }

  // British Cold War troughs.
  {
    const tank = spec(registry, 'chieftain_mk9');
    Object.assign(tank, {
      hp: 2100, enginePowerHp: 900, topSpeedKmh: 50, reverseSpeedKmh: 13,
      hullTraverseDegS: 30, turretTraverseDegS: 28,
    });
    Object.assign(tank.gun, { reloadS: 6.2, baseAccuracy: 0.28, aimTimeS: 1.85 });
    primary(registry, 'chieftain_mk9', { damage: 510, pen100: 700, pen1000: 640, pen2000: 580 });
    armor(registry, 'chieftain_mk9', 1.5);
  }
  // release 262: the Sho't Kal (shotKalSpecs.ts), the Mk 13 (centurion13Specs.ts) and the Strv 105 (strv105Specs.ts) are the
  // Mk 5/2's hull, turret and L7 and share its package
  for (const id of ['centurion5_2', 'shot_kal', 'centurion13', 'strv105']) {
    const tank = spec(registry, id);
    Object.assign(tank, {
      hp: 1900, enginePowerHp: 850, topSpeedKmh: 48, reverseSpeedKmh: 15,
      hullTraverseDegS: 32, turretTraverseDegS: 30,
    });
    Object.assign(tank.gun, { reloadS: 6.6, baseAccuracy: 0.3, aimTimeS: 2 });
    primary(registry, id, { pen100: 570, pen1000: 525, pen2000: 480 });
    armor(registry, id, 1.12);
  }
  {
    const tank = spec(registry, 'fv4034');
    tank.hp = 2100;
    tank.gun.reloadS = 7.4;
    armor(registry, 'fv4034', 0.9);
  }

  // K2 progression.
  {
    const tank = spec(registry, 'xk2_black_panther');
    tank.hp = 2700;
    tank.gun.reloadS = 5.7;
    primary(registry, 'xk2_black_panther', { pen100: 890, pen1000: 815, pen2000: 740 });
    armor(registry, 'xk2_black_panther', 1.3);
  }
  {
    const tank = spec(registry, 'k2b');
    Object.assign(tank, { hp: 2600, enginePowerHp: 1100 });
    // tier-pass-285 (Kevin 12-14, "Up to VIII, slower reload"): VIII with a 6.4 s cycle (5.2 until 285)
    tank.gun.reloadS = 6.4;
    primary(registry, 'k2b', { pen100: 890, pen1000: 815, pen2000: 740 });
    armor(registry, 'k2b', 1.25);
  }

  // Cold War peer ceilings and family sidegrades.
  {
    const tank = spec(registry, 'merkava1b');
    Object.assign(tank, { hp: 1600, enginePowerHp: 1100 });
    tank.gun.reloadS = 8.1;
    primary(registry, 'merkava1b', { damage: 490, pen100: 560, pen1000: 515, pen2000: 470 });
    // 265 (FAIRNESS-265 P10): the Tier VII ceiling comes off the frontal arc only. The whole-armour x0.35 left a 16 mm
    // roof that a head-on 12.7 mm volley defeated (roofStations); the roof, sides and rear keep their own thickness.
    turretFront(registry, 'merkava1b', 0.35);
    hullFront(registry, 'merkava1b', 0.35);
  }
  {
    const tank = spec(registry, 't62_1975');
    tank.hp = 1850;
    tank.gun.reloadS = 6.6;
    primary(registry, 't62_1975', { damage: 430, pen100: 580, pen1000: 530, pen2000: 480 });
    armor(registry, 't62_1975', 1.1);
  }
  {
    const tank = spec(registry, 'm48a5_patton');
    Object.assign(tank, { hp: 2050, enginePowerHp: 900, topSpeedKmh: 50, reverseSpeedKmh: 18 });
    Object.assign(tank.gun, { reloadS: 7, baseAccuracy: 0.3, aimTimeS: 1.8 });
    primary(registry, 'm48a5_patton', { damage: 450, pen100: 580, pen1000: 535, pen2000: 490 });
  }
  // release 266: the M48s on the A5's castings (m48VariantSpecs.ts) share its package; each mark's own deltas follow
  for (const id of ['m48a3_patton', 'magach3', 'm48a2ga2', 'm48_super']) {
    const tank = spec(registry, id);
    Object.assign(tank, { hp: 2050, enginePowerHp: 900, topSpeedKmh: 50, reverseSpeedKmh: 18 });
    Object.assign(tank.gun, { reloadS: 7, baseAccuracy: 0.3, aimTimeS: 1.8 });
    primary(registry, id, { damage: 450, pen100: 580, pen1000: 535, pen2000: 490 });
  }
  {
    // the M48A3's 90 mm M41: the M47's round and cadence
    const tank = spec(registry, 'm48a3_patton');
    tank.gun.reloadS = 6.8;
    primary(registry, 'm48a3_patton', { damage: 440, pen100: 570, pen1000: 530, pen2000: 480 });
  }
  {
    // the M48 Super: the spaced armour over the turret and the skirts, a stabilised fire control, the MTU's 1,000 hp
    // carrying the weight it adds
    const tank = spec(registry, 'm48_super');
    Object.assign(tank, { hp: 2150, enginePowerHp: 1050, topSpeedKmh: 50 });
    Object.assign(tank.gun, { baseAccuracy: 0.29, aimTimeS: 1.75 });
    armor(registry, 'm48_super', 1.25);
  }
  Object.assign(spec(registry, 'm60a1'), {
    hp: 2100, enginePowerHp: 900, topSpeedKmh: 52, reverseSpeedKmh: 18,
  });
  // release 267: the Magachs on the A1's castings (m60VariantSpecs.ts) share its package; the 7C carries its passive
  // armour and skirts on the AVDS-1790-5A's 908 hp
  for (const id of ['magach6b', 'magach7c']) {
    Object.assign(spec(registry, id), { hp: 2100, enginePowerHp: 900, topSpeedKmh: 50, reverseSpeedKmh: 18 });
  }
  {
    const tank = spec(registry, 'magach7c');
    Object.assign(tank, { hp: 2200, enginePowerHp: 908, topSpeedKmh: 48 });
    Object.assign(tank.gun, { baseAccuracy: 0.29, aimTimeS: 1.75 });
    armor(registry, 'magach7c', 1.25);
  }
  Object.assign(spec(registry, 'm60a3'), { enginePowerHp: 950, reverseSpeedKmh: 18 });
  {
    const tank = spec(registry, 'm60a2');
    Object.assign(tank, { enginePowerHp: 900, reverseSpeedKmh: 18 });
    tank.gun.reloadS = 9;
    tank.gun.shells[0].reloadS = 9;
    Object.assign(tank.gun.shells[1], {
      dmg: 720, pen100Mm: 875, pen1000Mm: 875, reloadS: 3, count: 10,
    });
    tank.gun.shells[2].reloadS = 9;
  }
  {
    const tank = spec(registry, 't80');
    Object.assign(tank, {
      hp: 1850, enginePowerHp: 1200, reverseSpeedKmh: 14,
      hullTraverseDegS: 46, turretTraverseDegS: 40,
    });
    Object.assign(tank.gun, { reloadS: 7.2, baseAccuracy: 0.34, aimTimeS: 2 });
    armor(registry, 't80', 0.92);
  }
  {
    const tank = spec(registry, 't80b');
    Object.assign(tank, {
      enginePowerHp: 1250, reverseSpeedKmh: 14,
      hullTraverseDegS: 46, turretTraverseDegS: 40,
    });
    Object.assign(tank.gun, { reloadS: 7, baseAccuracy: 0.34, aimTimeS: 2 });
    armor(registry, 't80b', 0.95);
  }
  // 267: the Type 90 (B) keeps the Type 90's mobility (the Type 90 mirrors its donor's, the TK-X frame, sourceXSecondWave;
  // the frame is the removed STC-1's row, an unregistered template since 2026-11-20, donorSpecs.ts)
  const tkxFrame = { [TKX_PROTOTYPE_FRAME]: DONOR_SPECS[TKX_PROTOTYPE_FRAME]! };
  for (const [table, id] of [[tkxFrame, TKX_PROTOTYPE_FRAME], [registry, 'type90b']] as const) Object.assign(spec(table, id), {
    enginePowerHp: 1550, topSpeedKmh: 74, reverseSpeedKmh: 34,
    hullTraverseDegS: 48, turretTraverseDegS: 44,
  });
  {
    const tank = spec(registry, 't90a_2004');
    Object.assign(tank, { hp: 2250, hullTraverseDegS: 42, turretTraverseDegS: 38 });
    Object.assign(tank.gun, { reloadS: 6.8, baseAccuracy: 0.33, aimTimeS: 2 });
  }
  Object.assign(spec(registry, 'm1a1'), {
    enginePowerHp: 1600, topSpeedKmh: 69, reverseSpeedKmh: 28,
    hullTraverseDegS: 46, turretTraverseDegS: 44,
  });
  {
    const tank = spec(registry, 'type59');
    Object.assign(tank, {
      hp: 1700, enginePowerHp: 650, topSpeedKmh: 55, reverseSpeedKmh: 12,
      hullTraverseDegS: 44, turretTraverseDegS: 40,
    });
    tank.gun.reloadS = 6.8;
    primary(registry, 'type59', { pen100: 520, pen1000: 475, pen2000: 430 });
  }
  {
    // 262: the T-55A shares the Type 59's chassis and gun (profiles/t54Family.ts), so it takes the same package
    const tank = spec(registry, 't55a');
    Object.assign(tank, {
      hp: 1700, enginePowerHp: 650, topSpeedKmh: 55, reverseSpeedKmh: 12,
      hullTraverseDegS: 44, turretTraverseDegS: 40,
    });
    tank.gun.reloadS = 6.8;
    primary(registry, 't55a', { pen100: 520, pen1000: 475, pen2000: 430 });
  }
  {
    const tank = spec(registry, 'amx30');
    Object.assign(tank, { hp: 1650, reverseSpeedKmh: 20 });
    Object.assign(tank.gun, { reloadS: 6.2, baseAccuracy: 0.29, aimTimeS: 1.7 });
    primary(registry, 'amx30', { damage: 400, pen100: 500, pen1000: 460, pen2000: 420 });
  }

  // IFVs: tune cannon, missile, protection and mobility as one package.
  {
    const tank = spec(registry, 'spz_puma');
    tank.hp = 2000;
    Object.assign(tank.gun, { reloadS: 0.4, baseAccuracy: 0.29, aimTimeS: 1.35 });
    Object.assign(tank.gun.shells[0], {
      dmg: 64, pen100Mm: 165, pen1000Mm: 150, pen2000Mm: 135, reloadS: 0.4,
    });
    tank.gun.shells[2].reloadS = 0.4;
    armor(registry, 'spz_puma', 0.85);
  }
  {
    const tank = spec(registry, 'bmp3_rok');
    Object.assign(tank, { hp: 1700, enginePowerHp: 550 });
    Object.assign(tank.gun, { reloadS: 0.45, baseAccuracy: 0.29, aimTimeS: 1.3 });
    Object.assign(tank.gun.shells[0], {
      dmg: 60, pen100Mm: 165, pen1000Mm: 150, pen2000Mm: 135, reloadS: 0.45,
    });
    Object.assign(tank.gun.shells[1], {
      dmg: 500, pen100Mm: 780, pen1000Mm: 780, pen2000Mm: 780,
    });
    armor(registry, 'bmp3_rok', 2);
  }
  {
    const tank = spec(registry, 'spz_wotan');
    tank.hp = 2750;
    Object.assign(tank.gun, { reloadS: 0.38, baseAccuracy: 0.25, aimTimeS: 1.1 });
    Object.assign(tank.gun.shells[0], {
      dmg: 82, pen100Mm: 210, pen1000Mm: 192, pen2000Mm: 174, reloadS: 0.38,
    });
    Object.assign(tank.gun.shells[1], {
      dmg: 720, pen100Mm: 1000, pen1000Mm: 1000,
      reloadS: 2.8, count: 6, velocityMps: 240,
    });
    tank.gun.shells[2].reloadS = 0.38;
    armor(registry, 'spz_wotan', 0.9);
  }
  {
    const tank = spec(registry, 'bmpt_t90');
    // owner 2026-09-18: the missile load is never below one round per launcher tube — the T-90 BMPT carries two quad
    // Ataka racks (eight tubes, guidedLauncherTubes.selftest). Eight rounds at the old 3.0 s cadence pushed the reviewed
    // Puma S1 duel to 0.167 (band 0.2–0.8); inside the IFV launcher band (2–3 s, afvBalance.selftest) 2.9 s sits at 0.5
    // with even damage traded (.qa-dev/bmpt-balance-tune.mjs sweep, 2026-09-18).
    Object.assign(tank.gun.shells[1], { dmg: 500, reloadS: 2.9, count: 8 });
  }
  {
    const tank = spec(registry, 'fv510_milan');
    Object.assign(tank, { hp: 1750, enginePowerHp: 650 });
    Object.assign(tank.gun, { reloadS: 0.6, baseAccuracy: 0.29, aimTimeS: 1.3 });
    Object.assign(tank.gun.shells[0], {
      dmg: 88, pen100Mm: 120, pen1000Mm: 108, pen2000Mm: 96, reloadS: 0.6,
    });
    Object.assign(tank.gun.shells[2], {
      dmg: 520, pen100Mm: 850, pen1000Mm: 850, pen2000Mm: 850,
    });
  }
  {
    const tank = spec(registry, 'ua_m2a3_bradley');
    Object.assign(tank, {
      hp: 2150, enginePowerHp: 670, topSpeedKmh: 61, reverseSpeedKmh: 22,
    });
    Object.assign(tank.gun, { reloadS: 0.38, baseAccuracy: 0.29, aimTimeS: 1.3 });
    Object.assign(tank.gun.shells[0], {
      dmg: 68, pen100Mm: 165, pen1000Mm: 150, pen2000Mm: 135, reloadS: 0.38,
    });
    armor(registry, 'ua_m2a3_bradley', 1.3);
  }
  {
    const tank = spec(registry, 'raiju_ifv');
    tank.hp = 2700;
    Object.assign(tank.gun, { reloadS: 0.46, baseAccuracy: 0.23, aimTimeS: 0.95 });
    Object.assign(tank.gun.shells[0], {
      dmg: 120, pen100Mm: 240, pen1000Mm: 220, pen2000Mm: 200, reloadS: 0.46,
    });
    Object.assign(tank.gun.shells[1], {
      dmg: 720, pen100Mm: 950, pen1000Mm: 950,
    });
    tank.gun.shells[2].reloadS = 0.46;
    armor(registry, 'raiju_ifv', 1.08);
  }

  // Strong but no longer runaway peer packages.
  {
    const tank = spec(registry, 'leo2a4');
    tank.hp = 2300;
    tank.gun.reloadS = 6.1;
    armor(registry, 'leo2a4', 0.78);
  }
  {
    const tank = spec(registry, 'leo2a4m');
    tank.hp = 2725;
    tank.gun.reloadS = 6.1;
    armor(registry, 'leo2a4m', 0.96);
  }
  {
    const tank = spec(registry, 'leo2a4m_can');
    tank.hp = 2500;
    tank.gun.reloadS = 6.2;
    primary(registry, 'leo2a4m_can', { damage: 510, pen100: 720, pen1000: 665, pen2000: 610 });
    armor(registry, 'leo2a4m_can', 1.2);
  }
  {
    const tank = spec(registry, 'type10b');
    tank.gun.reloadS = 5.2;
    primary(registry, 'type10b', { damage: 540, pen100: 900, pen1000: 820, pen2000: 740 });
  }

  // Shared Soviet-derived fire-control floor. These retain looser handling
  // than Western peers without falling outside the complete tier envelope.
  for (const id of [
    'pt91a_twardy', 'pt91m', 't64bv1', 't72b3m_2022', 't72m1_jaguar', 't64bv_donbas', 't64bm1m', 't64bv', 't64b1v_2022', 'pt64_tur',
  ]) {
    Object.assign(spec(registry, id).gun, { baseAccuracy: 0.33, aimTimeS: 2 });
  }
  Object.assign(spec(registry, 'object148_proto').gun, { baseAccuracy: 0.29, aimTimeS: 1.8 });

  // Last, over every armour scale above: the turret shapes 235 corrected keep their frontal protection.
  for (const [id, factor] of Object.entries(TURRET_FRONT_COMPENSATION)) turretFront(registry, id, factor);
}

/** Sets a cannon's cadence: the gun's reload and every unguided round's. */
function cannonReload(registry: TankSpecRegistry, id: string, reloadS: number): void {
  const gun = spec(registry, id).gun;
  gun.reloadS = reloadS;
  for (const round of gun.shells) if (!round.guided) round.reloadS = reloadS;
}

/**
 * 265: a build drawn on another vehicle's tech-tree node takes that vehicle's tier footing after the same-tier pass. The
 * Leopard 1A2A1, on the 1A5's node at I, is the 1A5's spec with the DM23 round; at I hits to kill decide, so it takes the
 * 1A5's HP and round damage, whatever applySameTierFairness gives the 1A5. Runs after that pass and before the tactical
 * role balance (fleetRegistration.ts).
 */
export function applyBuildFootings(registry: TankSpecRegistry): void {
  const sibling = spec(registry, 'leo1a5');
  spec(registry, 'leo1a2a1').hp = sibling.hp;
  primary(registry, 'leo1a2a1', { damage: sibling.gun.shells[0].dmg });
}

/**
 * 2026-10-25 (owner: "properly label next gen vs modern"; taxonomy.ts): the IFVs relabelled modern leave the
 * next-generation envelope for their modern Tier X peers (balanceAudit.ts). The KF41 Lynx, the CV90 Mk IV and the Type 89
 * took the Raijū's next-generation cannon package by combat-donor synchronization: they keep its rounds at the modern
 * IFV cadence, the KF41's 35 mm pierces like the SPz Wotan's, and the Type 89's older 35 mm KDE round and the Borsuk's and
 * LRMV's 30 mm pierce like the Marder 2's. The CV90 Mk IV concept's 50 mm cycles slower and pierces a little less, still
 * the modern group's strongest round. Runs after the donor synchronization (fleetRegistration.ts), which would copy the
 * Raijū's package back, and before the tactical role balance.
 */
export function applyModernEraFold(registry: TankSpecRegistry): void {
  for (const id of ['kf41_lynx', 'cv90_mk4', 'type89']) cannonReload(registry, id, 0.55);
  cannonReload(registry, 'cv90_mk4_concept', 0.66);
  primary(registry, 'cv90_mk4_concept', { pen100: 280, pen1000: 258, pen2000: 236 });
  primary(registry, 'kf41_lynx', { pen100: 210, pen1000: 192, pen2000: 174 });
  for (const id of ['type89', 'lrmv_lynx', 'borsuk']) primary(registry, id, { pen100: 185, pen1000: 170, pen2000: 155 });
  // no longer the Raijū's tuning, so no longer its balance peer
  delete spec(registry, 'type89').balancePeerOf;
}

/**
 * 2026-10-26 (258): matchmaking reads the shown tier (tier.ts), so the audit groups every vehicle with its shown-tier
 * peers (balanceAudit.ts). Six sat just under a peer floor there; each is lifted just over it, to about two thirds of its
 * group's median: the BMPT Terminator 2's 30 mm and the Marder 1A3's 20 mm rounds, the Centurion 5/2's and Merkava 2B's
 * engines, the T-80BV's aim and the Upiór's hull and round. Runs with the era fold, before the tactical role balance.
 */
export function applyShownTierFloors(registry: TankSpecRegistry): void {
  primary(registry, 'bmpt_terminator2', { pen100: 125, pen1000: 112, pen2000: 100 });
  primary(registry, 'marder1a3', { pen100: 76, pen1000: 68, pen2000: 60 });
  spec(registry, 'centurion5_2').enginePowerHp = 880;
  // the Sho't Kal's AVDS-1790-2A diesel (750 hp against the Meteor's 650): the same shown-tier step over the Mk 5/2
  spec(registry, 'shot_kal').enginePowerHp = 960;
  spec(registry, 'shot_kal').reverseSpeedKmh = 17;
  // the Mk 13 keeps the Mk 5/2's Meteor and its shown-tier engine
  spec(registry, 'centurion13').enginePowerHp = 880;
  // the Strv 105's AVDS-1790-2DC (the Strv 104's 750 hp diesel): the Sho't Kal's step
  spec(registry, 'strv105').enginePowerHp = 960;
  spec(registry, 'merkava2b').enginePowerHp = 1060;
  const t80bv = spec(registry, 't80bv');
  t80bv.gun.aimTimeS = Math.round(t80bv.gun.aimTimeS * 0.93 * 100) / 100;
  // 286 (Kevin 12-14: Upior 8 Spikes + 2700 hp + twin cell (IFV balance decision 3)): 1820 -> 2700, the other tier X IFVs' median
  spec(registry, 'upior').hp = 2700;
  primary(registry, 'upior', { pen100: 158, pen1000: 143, pen2000: 128 });
}

/**
 * 2026-10-26 (259, Main's IV/VII balance round): same-tier fairness at the shown tiers IV and VII, measured by the
 * same-tier MBT round robin on the balance range (balanceSimulation.ts: six seeds, both range ends, 120 m, the
 * centre-of-mass aim). That aim meets a low Soviet-pattern turret on its mantlet or its sloped roof and a taller Western
 * tank on its glacis, so the Soviet line bounced while every Western round went through.
 * - Tier IV: the T-64BV, T-72M1, PT-91M and T-80B take a thicker mantlet, the pen to bite a Western glacis, a quicker
 *   autoloader and hull. The FV4034's turret compensation and the Chieftain Mk 9's armour bonus, both set against the
 *   251 tier-8 rounds, are trimmed; the Mk 10, its second-wave rebuild, keeps its cycle and hull. The C1 pre-series
 *   takes the Chieftain's round.
 * - Tier VII: the C2 Ariete pair brought Tier X armour (the 251 table) down to VII and is trimmed to it. The C2 keeps
 *   its cadence over the C1 (arieteModernSpecs) and fires its prototype's rounds, so the Hetmans' Relikt cheeks no
 *   longer shut it out; the prototype cycles slower and (261) carries 2,200 HP. The T-72B3 Sich's weaker donor hull takes hull and a quicker
 *   autoloader; the Husarz and the Wilk take hull.
 * - 263 (FAIRNESS-263, the round robin on the merged 263 fleet, after the gun-face fix): tier I's hits-to-kill race;
 *   IV's Soviet-pattern mantlets eased and the Leopard 2A3's trim undone; VI's Soviet-pattern line and the C1's gun
 *   face; 262's VIII levers with the Challenger 1 marks and the K1A1; the new Tier X Oplots and ZTZ-20s. Armour levers
 *   only where a donor holds the gun and hull (sourceXSecondWave).
 * - 265 (FAIRNESS-265, the next release's new and rebuilt tanks): the CN concepts' box cheeks, the Leopard 2A5's
 *   wedge read, the Leclerc's magazine cycle, the ZTZ-100's footing, the M1E3's lighter armour and the rebuilt
 *   Merkavas' glacis and round.
 * Runs after the shown-tier floors, before the tactical role balance.
 */
export function applySameTierFairness(registry: TankSpecRegistry): void {
  // Tier IV: the Soviet-pattern 125 mm line against the Chieftain, the FV4034 and the C1 pre-series
  // 262: the T-64BM1M and the T-64B1V mod. 2022 join the Soviet-pattern line at IV with the mod. 2017's footing
  for (const id of ['pt91m', 't80b']) mantlet(registry, id, 1.45);
  // 263 (FAIRNESS-263): since the gun-face fix (combatAnatomy.ts gunFacePlate) the range's rounds meet the mantlet, so
  // the T-64 line's and the T-72M1's x1.45 stacked on it and topped IV; x1.2 holds their row (IV 73 -> 74/91 fair)
  for (const id of ['t64bv_donbas', 't64bm1m', 't64b1v_2022', 'pt64_tur', 't72m1_jaguar']) mantlet(registry, id, 1.2);
  for (const id of ['t64bv_donbas', 't64bm1m', 't64b1v_2022', 'pt64_tur', 't72m1_jaguar']) {
    primary(registry, id, { pen100: 780, pen1000: 709, pen2000: 639 });
    spec(registry, id).hp = 2150;
  }
  primary(registry, 'pt91m', { pen100: 790, pen1000: 730, pen2000: 647 });
  primary(registry, 't80b', { pen100: 760, pen1000: 691, pen2000: 622 });
  for (const id of ['pt91m', 't80b']) spec(registry, id).hp = 2300;
  spec(registry, 't80b').gun.aimTimeS = 1.85;
  for (const id of ['t64bv_donbas', 't64bm1m', 't64b1v_2022', 'pt64_tur', 't72m1_jaguar']) cannonReload(registry, id, 6.2);
  cannonReload(registry, 't80b', 6.2);
  cannonReload(registry, 'pt91m', 6.0);
  // the FV4034's turret compensation (TURRET_FRONT_COMPENSATION) was set against the 251 tier-8 median round
  turretFront(registry, 'fv4034', 0.85);
  spec(registry, 'fv4034').hp = 2000;
  // the Mk 9's 1.5 armour (applyFleetBalancePass) made it a protected Tier VIII MBT; at IV it keeps 1.32
  armor(registry, 'chieftain_mk9', 0.88);
  // the Mk 10 is the Mk 9's second-wave rebuild and keeps its weapon and hull (sourceXSecondWave)
  for (const id of ['chieftain_mk9', 'chieftain_mk10']) {
    cannonReload(registry, id, 7.0);
    spec(registry, id).hp = 2000;
  }
  cannonReload(registry, 't80bv', 7.4);
  spec(registry, 't80bv').hp = 2100;
  cannonReload(registry, 'leo2a3', 6.4);
  // 263: 260's turret-front trim (x0.9) is undone, the 2A3's package reads true again; on the fixed gun face it was IV's
  // weakest (0.22). 2,400 HP, the Leopard 2's weight class at IV, lifts it to 0.37
  spec(registry, 'leo2a3').hp = 2400;
  // 262: the fourth batch's Leopard 2A3 (leopard2a3B4Specs.ts) carries the 2A3's combat data, these trims included
  // (265, merging 263: the 2A3's 2,400 HP in place of 260's turret-front trim)
  cannonReload(registry, 'leo2a3_b4', 6.4);
  spec(registry, 'leo2a3_b4').hp = 2400;
  // 264 (a balance trim, not fidelity): the 2A4-era Leopards on the release construction (leopard2A4FamilySpecs.ts)
  // keep their old builds' plates, but the square 2A4 front stands its wide flat mantlet where the old 2A6-look builds'
  // spaced wedges stood ahead of a narrow one (the range's aim point lands on it), and the CAN's MEXAS cheeks stand
  // near vertical where the old build's swept back 40 degrees. VIII round robin (balance range, 120 m): leo2a4 0.497 ->
  // 0.167, leo2a4_v 0.724 -> 0.121, leo2a4m_can 0.493 -> 0.157; these bring each back to its old standing.
  // 265 (FAIRNESS-265 P3): the 2A4's and the CAN's lines stay as named balance trims on the 27-degree rebuild (in band at
  // 0.61 and 0.55); at the published 2A4 turret read (590-690 mm KE) the square 2A4 falls to 0.18 at VIII, a tier
  // question the owner sees first.
  mantlet(registry, 'leo2a4', 2.45);
  // 265 (P2): the Ukrainian-service 2A4 under Kontakt-1 carries the 2A4's main plates, its ERA kit its own, in place of
  // 264's own x2.2 mantlet (0.85 -> 0.645 at VIII on the rebuild)
  mainArmorFrom(registry, 'leo2a4_v', 'leo2a4');
  // 265 (P13): the CAN's pair holds both of its reviewed matchups (balanceScenarios leopard-tier9-peer, v m1a1, and
  // tier9-rifled-peers, challenger1_mk2 v it). 264's x1.33 turret front shut out the M1A1 on the 27-degree rebuild (0.917):
  // the M1A1 pierced the trimmed cheeks 24 times in 86. x1.23-1.24 is the only window where both pass on their seeds and
  // on 24 (0.75 and 0.75; 0.74 and 0.76). Both sit at 9 of 12 games, one game from red, so any change to the m1a1, the
  // challenger1_mk2 or the CAN can flip one; 266 revisits the pair with the M1A1's deferred mantlet raise.
  mantlet(registry, 'leo2a4m_can', 1.28);
  turretFront(registry, 'leo2a4m_can', 1.24);
  primary(registry, 'c1_ariete_preserie', { pen100: 700, pen1000: 637, pen2000: 573 });
  cannonReload(registry, 'c1_ariete_preserie', 6.0);
  spec(registry, 'c1_ariete_preserie').hp = 2300;

  // Tier VII: the C2 Ariete pair against the modernized T-72B3/T-80U line
  armor(registry, 'c2_ariete', 0.65);
  spec(registry, 'c2_ariete').hp = 2400;
  // the C2 fires its prototype's rounds (Main ruling 2026-10-26: the 120/44 takes standard NATO rounds and no new-round
  // procurement is named; arieteModernSpecs.selftest cites it). Copied before the prototype's cadence below, so the C2
  // keeps its own 5.4 s cycle.
  spec(registry, 'c2_ariete').gun.shells = structuredClone(spec(registry, 'c2_ariete_proto').gun.shells);
  cannonReload(registry, 'c2_ariete_proto', 6.3);
  spec(registry, 'c2_ariete_proto').gun.aimTimeS = 1.6;
  armor(registry, 'c2_ariete_proto', 0.7);
  // 261 (Main's carried pairs: 12-0 over the T-90 with consumables, 0.83 over the Wilk): its 2,600 HP was the C2's
  // and more; 2,200, under the production C2, lets the T-90's and the B3 line's rounds kill it in four hits, not five.
  // Its row over 48 games (24 seeds) 10/14 -> 14/14 fair; no armour trim (259 ruling) and its rounds stay the C2's.
  spec(registry, 'c2_ariete_proto').hp = 2200;
  spec(registry, 't72b3_sich').hp = 2850;
  // the gun's cadence only: its rounds stay the T-90SM's (ammunitionFlow) and carry none of their own
  spec(registry, 't72b3_sich').gun.reloadS = 6.0;
  for (const id of ['t80u_husarz', 't72b3m_wilk']) spec(registry, id).hp = 2650;

  // Tier I (263, measured with the 264 STB-1 and Type 74 rebuilds): every round pierces every gun face at I, so hits to
  // kill and the cycle decide. The Leopard 1A5 (390 damage, 1,550 HP), the AMX-30s (400, 1,650) and the Type 59/T-55A
  // package died a hit early and needed a hit more; the ZTZ-85-III's 500-damage round killed every peer in four; the
  // M60A3's 2,200 HP took a sixth 430-damage hit; the Type 74 cycled quickest. The STB-1, the Type 74's prototype, takes
  // a hit more and a cycle a step over its production tank's. The AMX-30B keeps its donor's gun and hull (sourceXSecondWave).
  spec(registry, 'leo1a5').hp = 1750;
  primary(registry, 'leo1a5', { damage: 430 });
  for (const id of ['amx30', 'amx30b']) {
    spec(registry, id).hp = 1800;
    primary(registry, id, { damage: 420 });
  }
  for (const id of ['type59', 't55a']) {
    spec(registry, id).hp = 1850;
    primary(registry, id, { damage: 430 });
  }
  spec(registry, 'stb1').hp = 1850;
  cannonReload(registry, 'stb1', 6.6);
  cannonReload(registry, 'type74', 6.2);
  // 265 (FAIRNESS-265 P14, INTERIM pending the owner's re-tier): the ZTZ-85-III, a 125 mm composite-armour MBT, still
  // topped I at 0.961 with no pair in band once the STB-1/Type 74 rebuild took its last even pairs; both sides pierce
  // every hit, so its footing decided. The Type 74's 1,950 HP and the 105 mm peers' 430 damage bring it to 0.78 (6 of
  // 15 in band); no stat lever brings its pairs in, so its tier is the owner's question (Main's 266 recommendation)
  primary(registry, 'ztz85_iii', { damage: 430 });
  spec(registry, 'ztz85_iii').hp = 1950;
  spec(registry, 'm60a3').hp = 2100;
  cannonReload(registry, 'm60a3', 6.8);

  // Tier VI (263): the Soviet-pattern 125 mm line's gun face read ~390 mm and its rounds 611-696 mm, so every VI peer
  // pierced it and it bounced off them (0.13-0.24). It takes IV's footing: the x1.45 mantlet and the 760 mm round. The
  // T-80U keeps its T-80UK donor's gun and the T-72B3 its template's gun and hull (sourceXSecondWave), so the T-72B3
  // takes the mantlet alone.
  for (const id of ['t72b3', 't80u', 't80uk', 't84', 't84bm_oplot_m']) mantlet(registry, id, 1.45);
  for (const id of ['t80u', 't80uk', 't84', 't84bm_oplot_m']) primary(registry, id, { pen100: 760, pen1000: 691, pen2000: 622 });
  // the C1 Ariete topped VI (0.92) and shut out the XK2 on the move: its gun face read ~730 mm against the XK2's ~470.
  // Its gun and hull stay its serie-1 donor's (sourceXSecondWave), so its mantlet and turret front take the trim.
  mantlet(registry, 'c1_ariete', 0.6);
  turretFront(registry, 'c1_ariete', 0.85);

  // Tier VIII (263, 262's VIII v2 on the merged fleet): the gun face decides the range, and its slope sets how strong
  // it reads. The steep faces read 1,200-1,700 mm and are trimmed; the upright ones read 350-470 mm and are raised.
  // 265 (FAIRNESS-265 P1, re-measured on the rebuilt 27-degree fronts): the wedge three's sloped wedge mantlet reads
  // 1,300-1,690 mm on the range against the published Leopard 2A5-standard 850-930 mm turret front; 263's trims bring it
  // there (leo2a4m 0.93 -> 0.53, leo2a4_otco 0.96 -> 0.59, leo2_improved 0.90 -> 0.58)
  for (const id of ['leo2a4m', 'leo2a4_otco']) mantlet(registry, id, 0.55);
  mantlet(registry, 'leo2_improved', 0.7);
  mantlet(registry, 'vt4a1', 0.7);
  for (const id of ['leo2_revolution', 'leo2_revolution_proto']) mantlet(registry, id, 1.7);
  // 269: the Australian M1A1 AIM SA is the M1A1's turret and gun face (australiaSpecs.ts), so it takes the same raise
  for (const id of ['m1a1', 'm1a1_aim_sa_aus']) mantlet(registry, id, 1.5);
  mantlet(registry, 'm1a1ha', 2.0);
  spec(registry, 'm1a1ha').hp = 2500;
  // the M1A2 and M1A2 SEPv2 studies keep their HC and AIM donors' combat (abramsSourceX: the study's hp is its donor's),
  // so the four change together
  for (const id of ['m1a1_abrams_aim', 'm1a1_abrams_hc', 'm1a2_abrams_sepv2', 'm1a2_abrams']) spec(registry, id).hp = 2450;
  // the Type 90 family's 3-round clip (1,500 damage) was still reloading when it died
  for (const id of ['type90', 'type90b']) {
    autoloaderCycle(registry, id, 9);
    spec(registry, id).hp = 2450;
  }
  // 274 (the owner 2026-11-20): with the STC-1 retired the cold-war/8/mbt DPM median fell to 4,657 and the STC-2's 7,344
  // read 1.577x; 8.75 s is the smallest step under the 1.55 ceiling (7,200, 1.546x)
  autoloaderCycle(registry, 'type90a', 8.75);
  // the K1A1 keeps its K1E1 donor's gun and hull (sourceXSecondWave): its turret front takes the VIII step instead
  turretFront(registry, 'k1a1', 1.6);
  // (263, Main 10-29: the Vickers READY's Challenger 1 builds) C1 and C2 of FAIRNESS-263 §3 replace commit B's 263-build
  // CR1 lines (the slot x1.2 on Mk 1/Mk 2/Granby, the Mk 3's x0.7, the 790 mm round)
  // the FV4030/6's sleek turret read its gun face under every VIII round (tier9-rifled-peers' FV row 0.105): x1.4
  // holds it (0.538). The Challenger 1 marks on the Mk 3's build sit in band unlevered (the Mk 2 v 2A4M CAN 0.625).
  mantlet(registry, 'challenger_x_sleek', 1.4);
  // the Challenger 1 Mk 1, Mk 2 and Mk 3 share the Mk 3's turret, whose sloped gun-face cells read the 624 mm slot and
  // the 682 mm cheeks at ~1,020 mm effective (0.87-0.88, 8-9 of 34 in band); x0.7 brings the three to 0.55 (16 of 34)
  for (const id of ['challenger1_mk1', 'challenger1_mk2', 'challenger1_mk3']) turretFront(registry, id, 0.7);
  // tier-pass-285 (Kevin 12-14, "Buff stats, stay VIII"): on the laid range the Mk 2 read .32/.24/.23 at VII/VIII/IX
  // (2350 hp, 6.7 s); 2500 hp and the VIII median 6.2 s cycle
  spec(registry, 'challenger1_mk2').hp = 2500;
  cannonReload(registry, 'challenger1_mk2', 6.2);
  // 284 integ (Kevin 12-15, "Mk 3 gets the same buff"): the Mk 3 takes its donor Mk 2's tier-pass buff, so its gun stays
  // the Mk 2's payload (sourceXSecondWave.selftest.mjs compares a registered donor in full); tier stays VIII
  spec(registry, 'challenger1_mk3').hp = 2500;
  cannonReload(registry, 'challenger1_mk3', 6.2);

  // Tier X (263): the release-262 tanks sat under the band. The Oplot-M and Oplot-T's Soviet-pattern gun face read
  // 400 mm against X gun faces of ~1,000-1,100 mm (0.17); they take the X round (880 mm) and a x2 mantlet. The ZTZ-20's
  // fast 440-damage round needed a hit more than its peers to kill; the prototype stays a step under the production tank.
  for (const id of ['bm_oplot_m', 'bm_oplot_t']) {
    mantlet(registry, id, 2.0);
    primary(registry, id, { pen100: 880, pen1000: 815, pen2000: 740 });
  }
  spec(registry, 'ztz20').hp = 2800;
  primary(registry, 'ztz20', { damage: 480 });
  spec(registry, 'ztz20_prototype').hp = 2750;
  primary(registry, 'ztz20_prototype', { damage: 480 });

  // 264 (Main's ruling): the Leopard 2A6 UA is drawn on the source-measured 2A6's shell, but kept its Leopard 2A6M
  // donor's plates (x1.06), HP and cadence: about 1.72x the 2A6's KE on the same cells, so it topped IX at 0.86 (6 of 35
  // in band). It takes the 2A6's main plates, HP and loader cadence (same gun and rounds); its Kontakt-1 kit stays its
  // own. 0.60, 22 of 35 in band, as the 2A6 (0.60).
  mainArmorFrom(registry, 'leo2a6_ua', 'leo2a6');
  spec(registry, 'leo2a6_ua').hp = spec(registry, 'leo2a6').hp;
  cannonReload(registry, 'leo2a6_ua', spec(registry, 'leo2a6').gun.reloadS);

  // 265 (FAIRNESS-265, Main's rulings 2026-10-30): the next release's new and rebuilt tanks. Mantlet raises wait for
  // 266's per-hit gun-face split; these are reductions, non-armour steps and new concepts' faces.
  // Tier VII: the CN concepts' flat box cheeks read ~600 mm, which every VII round pierces (the T-72B3M Hetman's sloped
  // cheeks read ~925); x1.25 holds their rows (Zhuque 0.12 -> 0.56, Xuanwu 0.21 -> 0.55)
  for (const id of ['t72b3_zhuque', 't72b3m_xuanwu']) turretFront(registry, id, 1.25);
  // Tier IX: the Leopard 2A5's sloped wedge mantlet reads ~1,300 mm against the 2A5's published 850-930 mm turret front;
  // x0.7 brings it there (0.84 -> 0.71)
  mantlet(registry, 'leo2a5', 0.7);
  // Tier IX and X: the Leclerc's 3-round clip was still refilling when it died (16.5 s; the real loader is rated about
  // 12 rounds a minute); the Type 90's 9 s magazine cycle (263). Its armour reads true (602 mm against 620-700). The
  // AMX 56 keeps its S2 donor's gun (sourceXSecondWave), so it moves with it.
  for (const id of ['leclerc_s2', 'leclerc_sxxi', 'leclerc_xlr', 'amx56']) autoloaderCycle(registry, id, 9);
  // Tier X: the ZTZ-100, the ZTZ-20's prototype, takes the ZTZ-20 prototype's footing (263: a 430 round needed a hit more)
  spec(registry, 'ztz100').hp = 2750;
  primary(registry, 'ztz100', { damage: 480 });
  // the M1E3 on the 120 mm shut out the AbramsX (nextgen-abrams-peer 0.917): the published "about 25 % lighter" comes out
  // of passive armour, x0.75 on its 0.88 (the pair 0.75; its row 0.83 -> 0.55)
  armor(registry, 'm1a3', 0.75);
  // Tier III: the rebuilt Merkava 2B and 2D's sloped upper glacis read 1,055-1,850 mm on the range (the Mk 3's published
  // glacis is 760); x0.5 brings them into the band (0.92 / 0.82 -> 0.73 / 0.67)
  for (const id of ['merkava2b', 'merkava2d']) hullFront(registry, id, 0.5);
  // Tier IX: the rebuilt Merkava 4B fires the Mk 4M's M338 and carries its 2,850 HP: the same 65 t hull and MG253
  // (0.11 -> 0.25). Its flat 481 mm gun notch is a raise for 266's per-hit gun-face split.
  primary(registry, 'merkava4b', { damage: 550, pen100: 900, pen1000: 820, pen2000: 740 });
  spec(registry, 'merkava4b').hp = 2850;
}

/** Sets an autoloader's full magazine cycle, which the gun's headline reload repeats (fleetBalance.selftest). */
function autoloaderCycle(registry: TankSpecRegistry, id: string, fullReloadS: number): void {
  const gun = spec(registry, id).gun;
  if (!gun.autoloader) throw new Error(`${id}: no autoloader`);
  gun.autoloader.fullReloadS = fullReloadS;
  gun.reloadS = fullReloadS;
}

