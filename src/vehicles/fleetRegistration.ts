// The one ordered fleet registration (2026-10-01). Every fleet facade imports
// this module: the browser fleet (fleetFactory.ts, players and solo), the
// spec-only authority fleet (authorityFleet.ts: the browser host Worker and
// the Node match service) and the eager tool fleet (tankFactory.ts). Spec
// packs register when they evaluate; keep donor waves ahead of their
// derivatives so every clone observes a complete source record. The
// registration passes below then run once per process, in this order, and
// the roster catalogs are sealed. Spec data only: no builders, no Three.js
// geometry, no calibration groups, no marking seats.
//
// modern1/modern2 rows register from their generated metadata on every path
// (the legacy builder files import it too), so no facade can register the
// legacy files' live objects: those alias plate vertices, and in-place armor
// fitting scaled an aliased vertex of a derived clone twice (the host's Type
// 96B X and the three Type 96 concepts, cloned from ztz99_longwei, carried different
// turret plates, modules, crew boxes and hit shells than the player's).
// src/vehicles/fleetParity.selftest.mjs digests every spec as each facade
// finalizes it on its own and asserts equality.
import { applyTacticalRoleBalance } from './tacticalRoleBalance.ts';
import { applyVehicleSizePolicy } from './vehicleSizePolicy.ts';
import { prepareXk2DonorMetadata, synchronizeXk2CombatMetadata } from './xk2Specs.ts';
import {
  applyBuildFootings, applyFleetBalancePass, applyModernEraFold, applySameTierFairness, applyShownTierFloors,
} from './fleetBalancePass.ts';
import { applyTurretScaleGunPitch } from './turretScaleGunPitch.ts';
import { applyCenturionGunPitch } from './centurionGunPitch.ts';
import { applyM1A1GunLimits } from './m1a1GunLimits.ts';
import { applyT90MarkSourceFrames } from './t90MarkFrames.ts';
import { applyT80MarkSourceFrames } from './t80MarkFrames.ts';
import { applyType10FamilyFrames } from './type10FamilyFrames.ts';

import './combatVariantSpecs.ts';
import './modern1Specs.generated.ts';
import './modern2Specs.generated.ts';
import './chineseFrontlineSpecs.ts';
import './russianFrontlineSpecs.ts';
import './kf51Specs.ts';
import './leo1a2a1Specs.ts';
import './abramsConceptSpecs.ts';
import './challengerSpecs.ts';
import './modern3Specs.ts';
import './additionalFleetSpecs.ts';
import './aresApcXSpecs.ts';
import './classicFleetSpecs.ts';
import './franceSpecs.ts';
import './ukraine.ts';
import './t64FamilySpecs.ts';
import './china.ts';
import './sweden.ts';
import './poland.ts';
import './korea.ts';
import './japan.ts';
import './germany.ts';
import './afvFamily.ts';
import './sheridan.ts';
import { synchronizeSourceXCombatMetadata } from './sourceXFleetSpecs.ts';
import { synchronizeSuppliedSourceCombatMetadata } from './suppliedSourceFleetSpecs.ts';
import { synchronizeSecondWaveXCombatMetadata } from './sourceXSecondWaveSpecs.ts';
import { synchronizeAbramsSourceXCombatMetadata } from './abramsSourceXSpecs.ts';
import './merkavaModernSpecs.ts';
import './arieteModernSpecs.ts';
import './type10DozerSpecs.ts';
import './type90bSpecs.ts';
// release 269: the Russian 152 mm line (the T-14 152 clones the source-X T-14 registered above)
import './russia152Specs.ts';
import './christian2Specs.ts';
import './m48VariantSpecs.ts';
import './shotKalSpecs.ts';
import './centurion13Specs.ts';
import './strv105Specs.ts';
import './olifantMk2Specs.ts';
// release 269: the South African line's Centurions (the Semel, the Olifant Mk 1, Mk 1A and Mk 1B)
import './southAfricaSpecs.ts';
import './centurionAvreSpecs.ts';
import './centurionAusSpecs.ts';
// release 269: the Australian line (the M113s, the Redback, the Leopard AS1 and the Abrams pair)
import './australiaSpecs.ts';
// 269: the US Army's M113A3 on the Australian line's M113 build (usaM113Specs.ts)
import './usaM113Specs.ts';
// 285: the UK offer's AS21 Redback CT40 on the Australian Redback's build (redbackUkSpecs.ts)
import './redbackUkSpecs.ts';
import './leopard2a3B4Specs.ts';
import { applyLeopard2A4FamilyEnvelopes } from './leopard2A4FamilySpecs.ts';
import { applyWarriorBellyModules } from './additionalFleetSpecs.ts';
import './denmarkSpecs.ts';
import './m60VariantSpecs.ts';
import './brazilSpecs.ts';
import './m41Specs.ts';
import './t95Specs.ts';
import './tos1aTagilSpecs.ts';
import './griffinViperSpecs.ts';
import { synchronizeIfvReplicaCombatMetadata } from './ifvReplicaSpecs.ts';
import './europePhotoIfvSpecs.ts';
import './ukraineCv90Specs.ts';
import './amx10pSpecs.ts';
import './marder2Specs.ts';
import './m6LinebackerSpecs.ts';
// release 268: the M3A2 clones the M2A2 row (modern3Specs.ts) under the classic turret
import './m3a2BradleySpecs.ts';
import { synchronizeFleetRenewalMetadata } from './fleetRenewalSpecs.ts';
import { synchronizeNationalModernizationMetadata } from './nationalModernizationSpecs.ts';
// release 264: the Longwei family clones the national concepts' hulls, so it registers and synchronizes after them
import { synchronizeLongweiFamilyMetadata } from './longweiFamilySpecs.ts';
// 268: the twin-cannon air-defence round registers last, so every earlier id keeps its roster place
import './gm352AirDefenseSpecs.ts';
import './gepardSpecs.ts';
import './chineseAirDefenseSpecs.ts';
// 269: the second air-defence round registers after the first, so every earlier id keeps its roster place
import { synchronizeType87Frame } from './type87Specs.ts';
import { synchronizeMarksmanFrames } from './marksmanSpecs.ts';
import { synchronizeLvkv9040Frame } from './lvkv9040Specs.ts';
import { synchronizeK30BihoFrame } from './k30BihoSpecs.ts';
import { synchronizeLoaraFrame } from './loaraSpecs.ts';
// 269: the M163 VADS on the M113 builder's M741 hull, registered after the second air-defence round
import { synchronizeM163Frame } from './m163Specs.ts';
// 285: the T-15 Armata on its Kinzhal module, registered last so every earlier id keeps its roster place
import { synchronizeT15ModuleFrame } from './russiaIfvSpecs.ts';

import { TANK_SPECS, finalizeFirstPartyRoster } from './specs.ts';
import { applyNativeFamilyOrderToCatalogs } from './fleetOrder.ts';

applyFleetBalancePass(TANK_SPECS);
prepareXk2DonorMetadata();
synchronizeSourceXCombatMetadata();
synchronizeSuppliedSourceCombatMetadata();
// 285: the T-15's 57 mm gun with the settled BMPT Ataka-T, the Kurganets-25's traverse and pitch (russiaIfvSpecs.ts)
synchronizeT15ModuleFrame();
synchronizeSecondWaveXCombatMetadata();
synchronizeAbramsSourceXCombatMetadata();
synchronizeXk2CombatMetadata();
synchronizeIfvReplicaCombatMetadata();
synchronizeFleetRenewalMetadata();
synchronizeNationalModernizationMetadata();
synchronizeLongweiFamilyMetadata();
// 264: the 2A4-era Leopards' plates move onto the release's construction after every registration-time copy of them
applyLeopard2A4FamilyEnvelopes(TANK_SPECS);
// warrior-fix-284: the FV510 and its MILAN stand their fuel and ammunition on the Warrior's belly, after the TES(H) and the
// Ares have copied their frames
applyWarriorBellyModules(TANK_SPECS);
// 269: the second air-defence round's hulls take their base vehicles' final frames (the T-72B3 frame the renewal gives the
// PT-91 Twardy, the 2A4 envelopes), once every pass that rewrites those frames has run
synchronizeType87Frame();
synchronizeMarksmanFrames();
synchronizeLvkv9040Frame();
synchronizeK30BihoFrame();
synchronizeLoaraFrame();
synchronizeM163Frame();
applyModernEraFold(TANK_SPECS);
applyShownTierFloors(TANK_SPECS);
applySameTierFairness(TANK_SPECS);
applyBuildFootings(TANK_SPECS);
applyTacticalRoleBalance(TANK_SPECS);
applyM1A1GunLimits(TANK_SPECS);
applyTurretScaleGunPitch(TANK_SPECS);
applyCenturionGunPitch(TANK_SPECS);
finalizeFirstPartyRoster();
applyT90MarkSourceFrames(TANK_SPECS);
// 274: the T-80, T-80B and T-80BV on the T-80U X build they draw (t80MarkFrames.ts)
applyT80MarkSourceFrames(TANK_SPECS);
applyType10FamilyFrames(TANK_SPECS);
applyVehicleSizePolicy(TANK_SPECS);
applyNativeFamilyOrderToCatalogs();
