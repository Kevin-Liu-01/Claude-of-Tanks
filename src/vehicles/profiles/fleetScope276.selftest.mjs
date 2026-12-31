// Release 276 (cn-turrets-276b): the cn-turrets-276 redesign reaches only its three turrets. That lane rewrote the
// VT-4A1's turret plates inside vtFamilyTurretPlates, which the Type 96B frame's armour also called, so the Type 96B and
// the six tanks that copy its armour (type96_72_long, type96_80_feng, type96_72m_lei, t80u_yun, t72b3_qilin,
// t72b3m_kunlun) took the VT-4A1's plates: the integrator measured the k2-tier9-peer duel move from 0.75 to 0.083. Kevin's
// standing rule is that stats hold unless he says otherwise.
//
// This receipt builds every playable id and fingerprints its armour envelope (the spec the simulation traces), its build
// (tools/fleet-geometry-digest.mjs, HIGH) and its committed combat anatomy row. Every id outside ZTZ-99A2, ZTZ-99A and
// VT-4A1 must match fleetScope276.baseline.json, which was measured on integ/276 with cn-turrets-276's three builder
// files (china.ts, chineseFrontline.ts, type99Armor.ts) put back as they stood before it. Planted control: one plate of
// type96_80_feng's armour changed in memory must be caught and named, and a change to a target id must pass.
//
//   node src/vehicles/profiles/fleetScope276.selftest.mjs            # the check (manual fleet suite: the whole fleet built)
//   node src/vehicles/profiles/fleetScope276.selftest.mjs --write    # re-pin the baseline from this tree (a lane that
//                                                                    # moves another id on purpose re-pins and says so)
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import '../../../tools/tank-surface-collect.mjs';
import { digestTankRoot, fleetRoster, ledgerBuildOptions } from '../../../tools/fleet-geometry-digest.mjs';
import { COMBAT_ANATOMY_GROUP_LOADERS } from '../combatAnatomyLoaders.generated.ts';
import { CREW_SEAT_GROUP_LOADERS } from '../crewSeatLoaders.generated.ts';
import { combatAnatomyCalibration, registerCombatAnatomyCalibrations, registerCrewSeats } from '../combatAnatomyCalibrationRegistry.ts';
import { getSpec } from '../specs.ts';
import { createTank } from '../tankFactory.ts';
import { betweenBuilds } from '../../../tools/build-loop-yield.mjs';

// seat-search-279 (281, Main's ruling 2026-12-02: re-pin, not a block over every id): the crew seats are their own
// rows-keyed step, and seats enter the armour through combatAnatomy.ts addPreciseInternalShapes (applyCrewSeat,
// applyModuleSeat), so every id's armour and anatomy fingerprints moved with the bootstrap (783 of 1083 seats on 302
// ids; 11 more changed seat shapes only). The armour and anatomy columns of all 313 rows were re-pinned from the
// bootstrapped tree (fa6c244d40); the build column was not touched, so every build pin and exemption row above still holds.
// seat-search-279 (282, the same ruling): the whole-fleet seat fit 28d335ef39 (one clearance rule: the gun's and a hull
// gun mount's hit shapes are the crew's obstacles, the sketched modules settle 2 cm off the crew) moved 204 ids' crew
// seats and 26 more ids' module seats; their armour and anatomy columns (230 rows) were re-pinned from that tree. The
// build column was not touched.
const BASELINE = fileURLToPath(new URL('./fleetScope276.baseline.json', import.meta.url));
const TARGETS = Object.freeze(['ztz99a2', 'ztz99a', 'vt4a1']);
// Other 276 lanes that move an id on purpose, each with its owner ruling; every id not named here stays pinned.
const MOVED_ON_PURPOSE = Object.freeze({
  olifant_mk2: "Kevin OK'd Olifant Mk 2 on the Loggim turret for 276 (11-24 18:40); ttd and olifant_mk1b held byte-identical; olifant-redesign-285 (Kevin 2026-12-14): running gear, chamfered front, side bevels, stowage (ttd held); stowage-kits-286 rack turn, the turret-rear stowage rack faces the tank (Kevin 2026-12-16, the rack-turn sheet: \"Ship as shown\")",
  pza_loara: 'tank-reds-276 (Main 11-24): the dark disc 2 mm proud of each brake face removed; the bore mouth is the brake face, barrel 3.302 -> 3.3',
  // hull-plates-fit-277 (Main, fire-center-277): the legacy track pair that ran past the drawn hull is seated on the measured
  // track prisms (combatAnatomy.ts seatPlatesOnTrack; tools/plate-overhang-census.mjs). Armour only: build and anatomy held.
  ...Object.fromEntries(['t95', 'm46_patton', 'm47_patton', 'ajax', 'amx56', 'merkava3d', 'leclerc_xlr', 'c1_ariete', 'c2_ariete',
    'chieftain3', 'sabra_mk2', 'pl01', 'pl01_105', 'warrior_tes_h', 'griffin50mm', 'griffin_viper', 'namer_ifv', 'merkava3c',
    'merkava3_baz', 'k21'].map((id) => [id, 'hull-plates-fit-277: its track pair seated on the drawn track (armour only)'])),
  // fleet-debt-278 batch 3 (Main's rulings, 278): fidelity, the gameplay armour matches what is drawn and authored, not
  // stat tuning; Kevin chose to wait for this batch. Kinds moved per id in brackets. The batch's raised-end-wheel band for
  // the three T-90s was reverted in integ (b231cf1468, to 279), so they hold again; the T-90AM's gun stop (80e05efd9e)
  // moves none of armour, build or anatomy.
  bmpt_t90: 'fleet-debt-278 1d7476826a: the drawn turret ERA bricks bind their plates and protect [armor, anatomy]',
  magach3: 'fleet-debt-278 b6d5840df3: the turret ERA clusters carry their own side\'s name and protect that side [armor, anatomy]',
  magach6b: 'fleet-debt-278 b6d5840df3: the turret ERA clusters carry their own side\'s name and protect that side [armor, anatomy]; gun-collar-fleet-280 (Main 2026-12-02): the gun sleeve runs round under its straps [build]',
  marder1a3: 'fleet-debt-278 c1b8637aea: the MILAN launcher is damageable weapon stock [armor, anatomy]',
  cv90_mk4_concept: 'fleet-debt-278 2c4e36606e + c96b7db78b: anatomy measures the authored launcher exits (twin pod) [anatomy]',
  raiju_ifv: Object.freeze({
    kinds: Object.freeze(['anatomy', 'build']),
    why: 'fleet-debt-278 cdcd7700c9: the launch exits on its Jyu-MAT pods [anatomy] (278 DEPLOYS: anatomy only); slab-mirror-279: the settled slab split, 1 gunMount quad re-split [build]',
  }),
  // turret-foot-seat-279 (Main 2026-11-26): the turret seat's foot fit (turretSeatRace.ts TURRET_FOOT_FIT) closes the
  // slots under the lip; the turret's drawn foot, its armour plates and its anatomy follow. m46_patton, pl01 and pl01_105
  // (split) are named above already.
  ...Object.fromEntries(['t90a_burlak_proto', 'm6_linebacker', 'object148_proto', 'amx40_proto', 'mbt70', 'chieftain_mk10',
    'm48_super'].map((id) => [id, 'turret-foot-seat-279: the seat\'s foot fit closes the slots under the lip [armor, build, anatomy]'])),
  // t90-lamps-279 (Main ruling 2026-11-27, t90-lamps regen approved 2026-11-26 17:08): the glacis lamps are drawn on the
  // hull, so the build moves and armour and anatomy hold. A { kinds } row exempts only the kinds it names: any other kind
  // that moves is still caught. t90a_burlak_proto is named above (turret-foot-seat-279); bmpt_t90 holds its build.
  ...Object.fromEntries(['t90a', 't90a_2004', 't90a_2006', 't90a_vladimir', 't90m', 't90m_proryv'].map((id) => [id, Object.freeze({
    kinds: Object.freeze(['build']),
    why: 't90-lamps-279 (Main ruling 2026-11-27, t90-lamps regen approved 2026-11-26 17:08): the glacis lamps on the hull [build]',
  })])),
  // fleet-debt-279 8a03d75d8e (Main 2026-11-27, ruling (a) on the t90-endwrap fix-back): the T-90SM X build's raised outer
  // road wheels (front +59.5 mm, rear +16.9 mm) keep their track wrapped at the seated radius with a tangent lay-in, and
  // the hull rides the support span past them; kinds measured by integ-279 fleetScope276 on 1be6e141e9
  ...Object.fromEntries(['t90am', 't90sm', 't90sm_2013'].map((id) => [id, Object.freeze({
    kinds: Object.freeze(['armor', 'build', 'anatomy']),
    why: 'fleet-debt-279 8a03d75d8e: the raised outer road wheels wrap their track at the seated radius and carry the hull (support span) [armor, build, anatomy]',
  })])),
  // slab-mirror-279 df1371c63e (Main ruling 2026-11-27, slab-mirror-279 ledger approved): mirror-disagreeing twisted slab
  // quads settle to the convex split at the end of the build (slabDiagonalSettle.ts), so the build moves and the anatomy
  // that measures it follows; where a moved slab is a collision plate, the collision follows the drawn skin (armour).
  // Kinds measured by integ-279 fleetScope276 on the merge (15f046965b + df1371c63e), 59 ids. pl01, pl01_105 and mbt70
  // move too and are named above (prose rows).
  ...Object.fromEntries(['abramsx', 'challenger2', 'challenger3_proto', 'fv4034', 'leclerc_s1', 'leo1a2a1', 'leo2_revolution',
    'leo2_revolution_proto', 'strv152', 'ua_challenger2'].map((id) => [id, Object.freeze({
    kinds: Object.freeze(['armor', 'build', 'anatomy']),
    why: 'slab-mirror-279 (Main ruling 2026-11-27, slab-mirror-279 ledger approved): the settled slab split; collision follows the drawn skin [armor, build, anatomy]',
  })])),
  challenger2e: Object.freeze({
    kinds: Object.freeze(['armor', 'build', 'anatomy']),
    why: 'slab-mirror-279 (Main ruling 2026-11-27, slab-mirror-279 ledger approved): the settled slab split; collision follows the drawn skin; CR2E cheeks settled at L10/R10 by era-seat-279 608fa61b2b (each cheek cassette seated on its drawn surface; eraGameplayRegistration keeps ten) [armor, build, anatomy]',
  }),
  ...Object.fromEntries(['amx30', 'amx30b2', 'bmp2', 'bmp3', 'bmp3_rok', 'cv9040c', 'fv510', 'fv510_milan',
    'gepard_1a2', 'k1e1', 'k2b', 'kf51_panther', 'leclerc_s2', 'leclerc_sxxi', 'leo1a3dk', 'leo1a5', 'leo1a5dk', 'leo1a5dk1',
    'leopard_as1', 'm1a1', 'm1a1_abrams_aim', 'm1a1_abrams_fep', 'm1a1_abrams_hc', 'm1a1_abrams_sa', 'm1a1_aim_sa_aus', 'm1a1ha',
    'olifant_mk1', 'olifant_mk1a', 'semel', 'shot_kal', 'strv103a', 'strv103b', 'strv103b_net', 'strv103e', 't14_152',
    't14_armata', 'ua_m1a1', 'udes03'].map((id) => [id, Object.freeze({
    kinds: Object.freeze(['build', 'anatomy']),
    why: 'slab-mirror-279 (Main ruling 2026-11-27, slab-mirror-279 ledger approved): the settled slab split [build, anatomy]',
  })])),
  // upior-hull-284 (Kevin 12-13 "redesign the upior hull", 12-14 "redesign the upior turret too"; Main's rulings): a new
  // 6.3 m Borsuk-layout hull (profiles/upiorHull.ts) and a faceted turret (profiles/upiorUpgrade.ts) with refitted hull and
  // turret plates (afvFamily.ts ifvArmor). It also carried the slab-mirror-279 build/anatomy move. pl01_105 shares the
  // escort field kit builder and stays byte-identical (the rear-screen flag defaults to drawn).
  upior: Object.freeze({
    kinds: Object.freeze(['armor', 'build', 'anatomy']),
    why: 'upior-hull-284 (Kevin 12-13 and 12-14): redesigned hull and turret with refitted plates [armor, build, anatomy]; upior-u2-286 (Kevin 12-14, IFV balance decision 3): a twin Spike cell on the launcher box and its second mouth [build, anatomy; armor unchanged]',
  }),
  // fleet-reds-281 (Main's ruling 2026-12-02 on the Leclercs' roof guns): the S2's roof 7.62 stands on the riser its own
  // swing allows (stationSweptFloor.ts), so leclerc_s2's build moves; the slab-mirror-279 row above already names that
  // kind, so it needs no row of its own (armour and anatomy measured unmoved by it). The S1's RWS body keeps a pocket
  // where its gun swings (stationSweptPocket), so leclerc_s1's build moves, a kind its slab-mirror-279 row names already.
  // leo2-wedge-fit-280 7f4572b3b3 (Main ruling 2026-11-28; Kevin approved the armour): the Leopard 2 frontal wedges start
  // on their drawn cheeks, and the 2A5 and 2A5 DK wedges carry armour. Merged at 95821113c5; kinds measured by integ-279
  // fleetScope276 on b5da57a594. leo2a7-cheeks-fenders-280 (Kevin 2026-11-30, Main's moved-ids report): the cheek backs
  // stand on the body's front station, the sight floor's back is squared and the window wall filled; the turret's
  // collision hulls and the plate fits on the new cheeks follow; the 2A7V and 2A7 DK carry front fenders (no armour)
  ...Object.fromEntries(['leo2a5', 'leo2a5dk', 'leo2a5m', 'leo2a6m', 'leo2a7v', 'leo2a7dk'].map((id) => [id, Object.freeze({
    kinds: Object.freeze(['armor', 'build', 'anatomy']),
    why: 'leo2-wedge-fit-280 7f4572b3b3 (Main ruling 2026-11-28; Kevin approved the armour): Leopard 2 frontal wedges start on their drawn cheeks; the 2A5/2A5 DK wedges carry armour [armor, build, anatomy]; leo2a7-cheeks-fenders-280: the cheek backs stand on the body, the turret collision and cheek plate fits follow; 2A7 front fenders [armor, build, anatomy]',
  })])),
  // era-seat-279 608fa61b2b (Main ruling 2026-11-28, era-seat ledger approved): floating ERA cassettes seat on the drawn
  // surface behind them, so the armour that is their collision follows. challenger3 also moves by slab-mirror's settle
  // (build, anatomy). Kinds measured by integ-279 fleetScope276 on the merge (dd6a50719d + 608fa61b2b)
  challenger3: Object.freeze({
    kinds: Object.freeze(['armor', 'build', 'anatomy']),
    why: 'slab-mirror-279: the settled slab split [build, anatomy]; era-seat-279 608fa61b2b: the turret-side ERA sits on the turret side [armor]',
  }),
  leo2a4_v: Object.freeze({
    kinds: Object.freeze(['armor', 'build', 'anatomy']),
    why: 'era-seat-279 608fa61b2b (Main ruling 2026-11-28): ERA bricks seat on their drawn armour [armor, build, anatomy]',
  }),
  ...Object.fromEntries(['bwp1', 'object695', 'tamoyo1', 'ua_cv9040c', 'vt4a1_baihu', 'ztz99a2_qinglong'].map((id) => [id, Object.freeze({
    kinds: Object.freeze(['build']),
    why: 'slab-mirror-279 (Main ruling 2026-11-27, slab-mirror-279 ledger approved): the settled slab split [build]',
  })])),
  // leo2a7-cheeks-fenders-280 (Main's ruling (a), 2026-11-30): a camouflage suit is never a layer's part
  // (hitbox-fit-census-lib.mjs plateFitReceipts leaves suitDressing.ts isSuitDressing out of the drawn build), so the
  // suited ids' skirt and screen fits are measured off their own parts, not the net over them (anatomy plateFits only;
  // tools/plate-fit-dressing.selftest.mjs); a fit that re-seats or crops a plate moves the armour the simulation traces.
  // leo2_revolution, leo2a5, leo2a7v and t90am carry armour and anatomy above.
  cv90: Object.freeze({
    kinds: Object.freeze(['armor', 'build', 'anatomy']),
    why: "slab-mirror-279: the settled slab split [build]; leo2a7-cheeks-fenders-280: its skirt fits measured without its suit's net [armor, anatomy]",
  }),
  type90a: Object.freeze({
    kinds: Object.freeze(['armor', 'build', 'anatomy']),
    why: "slab-mirror-279: the settled slab split [build, anatomy]; leo2a7-cheeks-fenders-280: its skirt fits measured without its suit's net [armor, anatomy]",
  }),
  type96b: Object.freeze({
    kinds: Object.freeze(['armor', 'anatomy']),
    why: "leo2a7-cheeks-fenders-280: its turret stowage screens cropped to their part, measured without its suit's net [armor, anatomy]",
  }),
  // slab-mirror-279 (Main ruling 2026-11-28): vt4a1 and raiju_ifv were in the lane's settled-ids census; the settle
  // re-splits quads and moves no corner. Neither was recorded by its row (vt4a1 is a TARGET, raiju_ifv had a prose row),
  // so roof-pocket-census caught them at integ-279 checkpoint B; these rows record the move
  // marksman-t55-skirts-280 (Kevin 2026-11-30, "update the marksma t55 sideskirts too!" then "like how we did the t80
  // skirts"; Main accepted the moved list): the hull hangs the T-80's rubber skirts. Equipment, no plates: the build moves,
  // armour and anatomy hold
  marksman_t55: Object.freeze({
    kinds: Object.freeze(['build']),
    why: "marksman-t55-skirts-280 (Kevin 2026-11-30; Main accepted the moved list): the T-80's segmented rubber skirts on the T-55 fender line [build]",
  }),
  // object292-gun-center-280 (Kevin 2026-11-30; row ruled by Main 2026-11-30, missed at merge 4e58075141): the gun
  // assembly coaxial with its bore. Build digest measured 0c2620d20db3f35a at 4e58075141 (baseline fcfbeca47f33b92b);
  // armour and anatomy hold until the regen re-measures the gun group
  object292: Object.freeze({
    kinds: Object.freeze(['build']),
    why: 'object292-gun-center-280 (Kevin 2026-11-30; Main ruling 2026-11-30): the gun assembly on its bore [build]',
  }),
  vt4a1: Object.freeze({
    kinds: Object.freeze(['build', 'anatomy']),
    why: 'slab-mirror-279 (Main ruling 2026-11-27; kinds measured 2026-11-28 by slab-mirror-279-fb): the settled slab split, 10 quads re-split on hullExternalArmor and the turret (anatomy: turret sourceHash only; its turret fill 3 voxels fewer) [build, anatomy]; a TARGET, so the row records the move',
  }),
  // national-realism-280 (Kevin 2026-11-30: "redesign the bars m, bulat m, bastion m, and zoria to look more realistic";
  // Main cleared the geometry and Kevin ruled "Leave it" on the duel move): each rides its base vehicle's turret and hull
  // without the invented ERA, so armour, build and anatomy all move. Kinds measured by this receipt on 45173f69ad
  ...Object.fromEntries(['t80u_bars_m', 't72b3m_bulat_m', 't72b3_bastion_m', 't80u_zoria'].map((id) => [id, Object.freeze({
    kinds: Object.freeze(['armor', 'build', 'anatomy']),
    why: 'national-realism-280 (Kevin 2026-11-30; Main cleared the geometry, Kevin ruled "Leave it" on the duels): on its base vehicle, invented ERA removed [armor, build, anatomy]',
  })])),
  // bulat-fit-284 (Main 2026-12-14): the B3M hull's slices are cut at its glacis plate's edges (gen-combat-anatomy.mjs
  // HULL_LATERAL_CUTS, as Hetman II), so no convex cell bridges the fender sponsons in front of the plate (hitbox-fit
  // census 8 -> 0 bridges): its hull collision cells move, and the armour's collisionShells with them
  t72b3m_bulat_m: Object.freeze({
    kinds: Object.freeze(['armor', 'build', 'anatomy']),
    why: 'national-realism-280 (Kevin 2026-11-30; Main cleared the geometry, Kevin ruled "Leave it" on the duels): on its base vehicle, invented ERA removed [armor, build, anatomy]; bulat-fit-284 (Main 2026-12-14): hull slices cut at the glacis plate edges, no cell bridges the fender sponsons [armor, anatomy]',
  }),
  // k2-mantlet-light-280 (owner 2026-11-30, "connect these to the turret and fill them in properly, they are supposed to
  // be part of the light"; "Make it a lamp"; r2 "the k2 boxes should be one connected box"): the K2 / K2B light box over
  // the mantlet is one closed body on the gun riding the turret's concentric seat (profiles/gunSeat.ts), its window a
  // searchlight; the K2B's roof over the mantlet is cut to the seat, which moves two turret collision hulls (Kevin
  // approved, 2026-11-30): spec.armor's collisionShells.turret 7 and 8 and the turret contacts drawn from them [armor].
  // r3 (Kevin 2026-11-30, "close the K2 gun-port cavity"; "trim it if the battles hold"): a gun-slaved fill closes the
  // mantlet's upper-rear pocket on both ids (the K2's armour byte-identical); the K2B's loft nose over the mantlet's width
  // is held inside the same seat (gunSeat.ts holdOutOfGunSweep), which recuts collisionShells.turret 7 and 8 again and
  // its turret contacts (102 -> 106); k2b duels against 6b0bef8e20 moved 0/12 series (cut cells hit 2473 times; planted
  // cell-7 delete moved 5/12, max |d| 0.062). Plates held. k2b keeps its slab-mirror-279 kinds.
  k2_black_panther: Object.freeze({
    kinds: Object.freeze(['build']),
    why: 'k2-mantlet-light-280 (owner 2026-11-30, Main relayed): the light over the mantlet one closed box on the gun, the window a searchlight [build]; r3: the gun-port pocket closed by a gun-slaved fill and turret plates (armour byte-identical) [build]',
  }),
  k2b: Object.freeze({
    kinds: Object.freeze(['armor', 'build', 'anatomy']),
    why: 'slab-mirror-279 (Main ruling 2026-11-27): the settled slab split [build, anatomy]; k2-mantlet-light-280 (owner 2026-11-30): the light over the mantlet one closed box [build]; the roof cut to the gun seat, turretCollision hulls 7 and 8 (Kevin approved 2026-11-30): collisionShells.turret 7 and 8 and the turret bodyContactPoints (101 -> 102) [armor], plates unchanged; the anatomy turret sourceHash [anatomy]; r3 (Kevin 2026-11-30, "trim it if the battles hold"): the gun-port pocket fill, and the loft nose held inside the gun seat over the mantlet\'s width, which recuts collisionShells.turret 7 and 8 and the turret bodyContactPoints (102 -> 106) [armor, build], the anatomy turret and turretCollision [anatomy]; duels against 6b0bef8e20 0/12 moved',
  }),
  // leo2rev-skirt-281 (Main ruling 2026-12-01): a skirt layer whose part is two sheets standing apart (a step) is fitted as
  // the two sheets, each half on its own (hitbox-fit-census-lib.mjs fitLayer stepCut, whole layers only), so the hit
  // volume lies on the visible skirts: the Leopard 2 Revolution's rear lattice and solid skirt, the Leclerc S2's rear
  // sheet and front module, the T-90AM / T-90SM rubber skirt and its rear segment (no coverage over bare road wheels).
  // anatomy plateFits only; the fits re-seat and crop plates, so the armour the simulation traces follows. Each id keeps
  // the kinds of its earlier row; leclerc_s2 adds armour.
  ...Object.fromEntries(Object.entries({
    leo2_revolution: 'slab-mirror-279: the settled slab split; collision follows the drawn skin [armor, build, anatomy]',
    leclerc_s2: 'slab-mirror-279: the settled slab split [build, anatomy]',
    t90am: 'fleet-debt-279 8a03d75d8e: the raised outer road wheels wrap their track at the seated radius and carry the hull (support span) [armor, build, anatomy]',
    t90sm: 'fleet-debt-279 8a03d75d8e: the raised outer road wheels wrap their track at the seated radius and carry the hull (support span) [armor, build, anatomy]',
    t90sm_2013: 'fleet-debt-279 8a03d75d8e: the raised outer road wheels wrap their track at the seated radius and carry the hull (support span) [armor, build, anatomy]',
  }).map(([id, earlier]) => [id, Object.freeze({
    kinds: Object.freeze(['armor', 'build', 'anatomy']),
    why: `${earlier}; leo2rev-skirt-281 (Main ruling 2026-12-01): a stepped skirt part fitted as its two sheets, the hit volume on the visible skirts [armor, anatomy]`,
  })])),
  // challenger1-front-280/281 (Kevin 2026-11-28: "the geometry of the challenger turrets is wrong and tilted and making the
  // turret non symetric, and they need proper gun assemblies and mantlets"; Kevin approved the armour on "wins and losses
  // unchanged"; Main pushed r1 ecc1e69b3f and ruled r2, the drawn mantlet_slot on the L11A5 block's face, 2026-11-28):
  // the sealed symmetric turret front, the mantlet block on the gun and the drawn slot plate. Kinds measured by this
  // receipt on c66f4f8e9f
  ...Object.fromEntries(['challenger1_mk1', 'challenger1_mk2', 'challenger1_mk3'].map((id) => [id, Object.freeze({
    kinds: Object.freeze(['armor', 'build', 'anatomy']),
    why: 'challenger1-front-280 (Kevin 2026-11-28; Main pushed r1, ruled r2): sealed symmetric turret front, L11A5 mantlet block, mantlet_slot drawn on its face [armor, build, anatomy]',
  })])),
  // gun-collar-fleet-280 (Main's rulings 2026-11-29..12-02; the stack ships in 281): gun-assembly round parts go on the
  // bore, and parts no census camera sees are deleted, one family per commit, rows held (sweep-diff rowsSame, no gun
  // clearance closer). Kinds measured by this receipt on 1f6b75b5eb. Ids the lane moves that hold a row above stay
  // under it (the Leclercs, challenger2/3, type90a, amx30, amx30b2, leo2a4_v, t90a_vladimir, t90a_burlak_proto, k21; the R1
  // 2-5 mm class, Main 2026-12-03..04: leo2a5, leo2a5dk, t14_armata, amx56; ztz100_prototype is listed here).
  ...Object.fromEntries(['bm_oplot_m', 'bm_oplot_t', 'bmp3m_dragun125', 'c1_ariete_proto_serie1', 'c2_ariete_proto', 'centurion13',
    'centurion5_2', 'centurion5_2dk', 'chieftain5', 'christian2', 'cv90105_tml', 'dardo', 'leo2_improved', 'leo2a2',
    'leo2a3', 'leo2a3_b4', 'leo2a4', 'leo2a4_otco', 'leo2a4m', 'leo2a4m_can', 'leo2a6', 'leo2a6_ua', 'm113a3', 'm113as4',
    'm2a2_bradley', 'merkava4', 'merkava4_trophy', 'object195', 'olifant_mk1b', 'pt84_orzel',
    'pt84_sokol', 'pt84_zbik', 'strv105', 'strv121', 't62mv1', 't84bm_oplot_m', 'ztz100_prototype'].map((id) => [id, Object.freeze({
    kinds: Object.freeze(['build']),
    why: 'gun-collar-fleet-280 (Main 2026-11-29..12-02): gun collars, rings and bands on the bore; unseen ones deleted [build]',
  })])),
  // gun-collar-281-fix (Main 2026-12-03, the 281 technicalDrawing red): the track hitbox takes rig_hull's scale
  // (tankFactoryCore trackHitboxInHullFrame; merkava4_barak's prisms 33-48 mm inboard onto its drawn track), and the
  // KF51-U's leading skirt block is hit on its own outward triangles. Both also hold gun-collar-fleet-280's build move.
  // The other movers hold rows that cover them: m551_sheridan and m551a1_tts (below), namer_ifv and mbt70 (prose, above).
  ...Object.fromEntries(['kf51_u', 'merkava4_barak'].map((id) => [id, Object.freeze({
    kinds: Object.freeze(['armor', 'build', 'anatomy']),
    why: 'gun-collar-281-fix (Main 2026-12-03): track prisms at the hull rig\'s scale / skirt block hit on its drawn faces; gun-collar-fleet-280 build [armor, build, anatomy]',
  })])),
  // 019b7150f5 (M551 turret, t49 reuses it) and 36f1d37927 (ARES APC): the mouth and fire anchor on the measured bore,
  // so anatomy's rig.mouth follows (+7.2 mm and +9 mm in y); this receipt measured the armour fingerprint moving with it
  ...Object.fromEntries(['ares_apc', 'm551_sheridan', 'm551a1_tts', 't49'].map((id) => [id, Object.freeze({
    kinds: Object.freeze(['armor', 'build', 'anatomy']),
    why: 'gun-collar-fleet-280 (Main 2026-11-29): the mouth and fire anchor on the measured bore; gun collars on it [armor, build, anatomy]',
  })])),
  // gun-collar-fleet-280 (Main 2026-12-02): the Longwei turret's canvas boot closes round under its clamp band (shared by
  // the family; vt4a1_baihu and ztz99a2_qinglong stay under their slab-mirror-279 build rows above)
  ...Object.fromEntries(['t72b3_zhuque', 't72b3m_xuanwu', 'ztz99_longwei'].map((id) => [id, Object.freeze({
    kinds: Object.freeze(['build']),
    why: 'gun-collar-fleet-280 (Main 2026-12-02): the Longwei boot closes round under its clamp band [build]',
  })])),
  ztz85_iii: Object.freeze({
    kinds: Object.freeze(['build']),
    why: 'gun-collar-fleet-280 (Main 2026-12-02): the gun cover runs round under its clamp band [build]',
  }),
  // cv90-clipping-284 (the owner 12-14 on the CV9035 DK, "do for all variations"; cv90LauncherSeats.selftest.mjs): the
  // Mk IV gun cradle's face stands 30 mm proud of the turret nose and the cheek smoke arrays stand on seats cut into the
  // lower shell. Kinds measured by this receipt: build on the lane's source; armour and anatomy too once
  // tank:regen:changed --ids=cv9035dk,cv90_mk4 rewrites their anatomy and fill groups (the seated shell is their skin).
  // cv90_mk4_concept (its cheek banks out of the modules) and cv90105_tml (its front banks turned to the cut corner)
  // move their build under the rows above (prose; gun-collar-fleet-280); the regen moves no other kind of theirs.
  ...Object.fromEntries(['cv9035dk', 'cv90_mk4'].map((id) => [id, Object.freeze({
    kinds: Object.freeze(['armor', 'build', 'anatomy']),
    why: 'cv90-clipping-284 (the owner 12-14): the gun cradle off the turret nose; the cheek smoke arrays seated in the shell [armor, build, anatomy]',
  })])),
  // puma-redesign-284 (Kevin 2026-12-13: "redesign the spa puma german tank"): a new builder (profiles/spzPuma.ts) on the
  // unchanged spec; the plates seat on the new drawn hull and turret, so the armour fingerprint moves with them.
  // kf41_lynx, griffin50mm and kurganets25 read only its spec and hold (digest receipt in the lane's READY).
  spz_puma: Object.freeze({
    kinds: Object.freeze(['armor', 'build', 'anatomy']),
    why: 'puma-redesign-284 (Kevin 2026-12-13): the redesigned Puma, level C hull and a shaped turret, spec unchanged [armor, build, anatomy]',
  }),
  // warrior-redesign-284 (Kevin 12-13 "redesign the ... old warrior ifvs"; 12-14 "the warriors have really cool
  // sideskirts and texture layers that our warrior tesh has ... however for the warrior tesh it needs an actual gun
  // assembly instead of a literal cube", "make actual gun assemblies"): the FV510 and MILAN hang a corrugated armour band
  // over a narrower hull wall (slat cage / Granby panels under it), so their hull plates, build and anatomy move; the
  // TES(H) moves only its gun group (hull, turret and running-gear digests held). These rows replace the ids' earlier rows
  // and keep the kinds those named (slab-mirror-279 [build, anatomy]; hull-plates-fit-277 [armor]). Kinds measured by this
  // receipt on the lane's regenerated tree.
  ...Object.fromEntries(['fv510', 'fv510_milan'].map((id) => [id, Object.freeze({
    kinds: Object.freeze(['armor', 'build', 'anatomy']),
    why: 'warrior-redesign-284: corrugated side band on a narrower hull wall, slat cage / Granby panels, mounted RARDEN [armor, build, anatomy]; slab-mirror-279 [build, anatomy]',
  })])),
  warrior_tes_h: Object.freeze({
    kinds: Object.freeze(['armor', 'build']),
    why: 'warrior-redesign-284: the mounted RARDEN replaces the block gun [build]; hull-plates-fit-277: its track pair seated on the drawn track [armor]',
  }),
  // south-africa-modern-285 (Main's ruling 2026-12-14): Kevin had the TTD's sprocket and idler raised (TTD_HULL, shared by
  // ttd_120 and ttd_140; "new way is good"). Its build moves in the running gear only; the drawn track's ends rise, so its
  // measured track cells follow and seatPlatesOnTrack moves the fingerprint of the plates seated on them. tier-pass-285:
  // the TTD's lower front record (protection only; no plate moves).
  ttd: Object.freeze({
    kinds: Object.freeze(['armor', 'build', 'anatomy']),
    why: "south-africa-modern-285: track cells and track plates follow the raised drawn track (Kevin, 'new way is good'), no hull, turret or module cell moves; tier-pass-285 (Kevin 2026-12-14 via Main: \"Fix the record\"): lower_front 140/180 -> 450/650 mm KE/CE [armor, build, anatomy]",
  }),
  // olifant-redesign-285 (Kevin 2026-12-14: "update all the olifants to have proper wheel positioning and proper turret
  // shapes which are actually more angular ... a lot more equipment and tank decorations and camo netting"): the Mk 1 and
  // Mk 1A on Horstmann pairs and on the angular turret, the torsion-bar marks' stations under the skirts' joints and their
  // scalloped skirt modules, the Mk 1B's faceted package turret, the Mk 2's chamfered front and side bevels, the stowage.
  // Kinds measured on the regenerated lane tree. The Semel, the TTD and the other Centurions hold (their builds measured
  // byte-identical to 87a56ad799). The Olifant Mk 1B Optimum, the Skokiaan and the Olifant Mk 1A (cast turret) (Kevin:
  // "make the old mk1 and 1a into other tanks to keep the models") are new ids with their own baseline rows.
  ...Object.fromEntries(['olifant_mk1', 'olifant_mk1a', 'olifant_mk1b'].map((id) => [id, Object.freeze({
    kinds: Object.freeze(['armor', 'build', 'anatomy']),
    why: 'olifant-redesign-285 (Kevin 2026-12-14): running gear, angular turret, stowage [armor, build, anatomy]',
  })])),
  // russia-ifv-285 (Kevin 2026-12-14, "the previous kurganets wasnt bad lets just clean it up and improve it to match the
  // model"): the Kurganets-25's drawn build cleaned up to its model; loadout, mouths, armour and spec held byte-identical
  // (Main's pass rule). Kinds measured on the lane's regenerated tree. The new t15_armata has its own baseline row.
  kurganets25: Object.freeze({
    kinds: Object.freeze(['build']),
    why: 'russia-ifv-285 (Kevin 2026-12-14): the Kurganets-25 cleaned up to its model; armour and anatomy held [build]',
  }),
  // stowage-kits-286 (Kevin 2026-12-14, "national versions for all of these rear basket primitives"; Main's pilot go
  // 2026-12-14): the pilot's baskets carry the national kit (decor), so the builder's own basket loads are deleted and the
  // frames kept. Kinds measured by this receipt on a tree regenerated with tank:regen:changed --ids of the pilot: build
  // only (no armour or anatomy row moves). The batches' regen (below) adds chieftain_mk9's and leo2a4's anatomy.
  chieftain_mk9: Object.freeze({
    kinds: Object.freeze(['build', 'anatomy']),
    why: 'stowage-kits-286 (Main 2026-12-14): the bustle basket\'s tarp rolls give way to the national kit; the old ammo can stays (Kevin, "Keep the old can") [build]; turretRing.sweepDy resampled on the new turret reach (29 of 49 bands, +-1 mm, the outermost +6 mm) [anatomy]',
  }),
  // stowage-kits-286, the batches (Main 2026-12-15): kinds measured by this receipt on a tree regenerated with
  // tank:regen:changed --ids of every id it named (outputs restored after). The kit ids' baskets are drawn as real
  // baskets (stowageFrame.ts) and their own loads give way to the national kit; the fleet's stowage-rack fittings hung
  // with their cage on the hull turn wall-out (fittingSnap.ts faceStowageRacksOutward, Kevin 12-14: "the caged part is
  // facing the tank"), which moves the Centurions' and the Wotan's builds and, where the rack bounds a body, its anatomy.
  // The M1A1s move decor only (their record is the decor digest and the sheet), so they have no row.
  ...Object.fromEntries(['t72b3_zubr', 't90ms_tagil', 't80uk', 'm3a2_bradley'].map((id) => [id, Object.freeze({
    kinds: Object.freeze(['build']),
    why: 'stowage-kits-286 (Main 2026-12-15): the basket drawn as a real one; its own load gives way to the national kit [build]',
  })])),
  t90ms_2011: Object.freeze({
    kinds: Object.freeze(['build']),
    why: 'stowage-kits-286 (Main 2026-12-14): the shared t90msX bustle basket gets its floor (flat bars on two bearers), ungated [build]',
  }),
  centurion5_1_aus: Object.freeze({
    kinds: Object.freeze(['build']),
    why: 'stowage-kits-286 (Main 2026-12-14): its stowage-rack fittings turn wall-out, cage away from the hull [build]',
  }),
  // The anatomy moves are the ring sweep only (turretRingWell.ts measureTurretSweep: the hull's highest top per band of
  // radius out to the turret's reach, sampled on a grid anchored at that reach). Control (Main 12-15, one scoped regen of
  // the three ids with the kit basket reverted and faceStowageRacksOutward off): all three calibrations equal HEAD's.
  ...Object.fromEntries(['centurion5_avre', 'spz_wotan'].map((id) => [id, Object.freeze({
    kinds: Object.freeze(['build', 'anatomy']),
    why: 'stowage-kits-286 (Main 2026-12-14): its stowage-rack fitting turns wall-out, cage away from the hull; turretRing.sweepDy follows (centurion5_avre +1 mm; spz_wotan -4..-7 mm and one more band), measured by a control with the turn off [build, anatomy]',
  })])),
  m1a2_abrams: Object.freeze({
    kinds: Object.freeze(['armor', 'build', 'anatomy']),
    why: 'stowage-kits-286 (Main 2026-12-15): the drawn kit basket moves the turret\'s reach, so the ring sweep is resampled (sweepDy -1..-3 mm, one more band); the turret collision underside follows by <= 2 mm, no plate added or removed; measured by a control with the basket reverted [armor, build, anatomy]',
  }),
  // The whole-batch regen (all 45 ids, 9df0b5895c) moves six more ids that already hold a build row above
  // (gun-collar-fleet-280, slab-mirror-279); these rows carry those kinds and add the ones this lane moves. Control
  // (Main 12-15, ctl9df286: STOWAGE_KIT_IDS empty and faceStowageRacksOutward off, the 45 ids regenerated): anatomy and
  // crew seats equal HEAD's for every id, so each move below is the kit's or the turn's. The anatomy moves are the ring
  // sweep resampled on the new turret reach, a band edge crossing a hull step where one band moves more; the armour moves
  // are the turret collision underside resampled the same way, every plate's box held, no plate added or removed.
  // centurion5_2dk shares centurion5_2's turret; its armour move shows once its anatomy is written against its new fill
  // (tank:regen:changed's later anatomy passes miss it; one gen-combat-anatomy --ids=centurion5_2dk write settles it).
  ...Object.fromEntries(['centurion5_2', 'centurion5_2dk'].map((id) => [id, Object.freeze({
    kinds: Object.freeze(['armor', 'build', 'anatomy']),
    why: 'gun-collar-fleet-280: gun collars on the bore [build]; stowage-kits-286 (Main 2026-12-15): turretRing.sweepDy resampled on the new turret reach (5 bands; band 16 crosses a hull step, -24 mm) [anatomy]; the turret collision underside follows by <= 1 mm, every plate box held [armor]',
  })])),
  centurion13: Object.freeze({
    kinds: Object.freeze(['armor', 'build', 'anatomy']),
    why: 'gun-collar-fleet-280: gun collars on the bore [build]; stowage-kits-286 (Main 2026-12-15): turretRing.sweepDy resampled on the new turret reach (9 bands, +-1 mm) [anatomy]; the front plate\'s two underside corners resampled (x +-1.01, y .030 -> .048, z .83 -> .86), every plate box held [armor]',
  }),
  shot_kal: Object.freeze({
    kinds: Object.freeze(['armor', 'build', 'anatomy']),
    why: 'slab-mirror-279: the settled slab split [build, anatomy]; stowage-kits-286 (Main 2026-12-15): turretRing.sweepDy resampled on the new turret reach (8 bands, +1..+3 mm) [anatomy]; the front plate\'s two underside corners follow by 3 mm, every plate box held [armor]',
  }),
  leo2a4: Object.freeze({
    kinds: Object.freeze(['build', 'anatomy']),
    why: 'gun-collar-fleet-280: gun collars on the bore [build]; stowage-kits-286 (Main 2026-12-15): turretRing.sweepDy resampled on the new turret reach (26 of 44 bands, +-1..3 mm; band 39 crosses a hull step, +49 mm) [anatomy]',
  }),
  // 284 integ: olifant_mk1b keeps olifant-redesign-285's armour kind (its row above); the lane measured it on the 283 Olifant.
  olifant_mk1b: Object.freeze({
    kinds: Object.freeze(['armor', 'build', 'anatomy']),
    why: 'olifant-redesign-285 (Kevin 2026-12-14): running gear, angular turret, stowage [armor, build, anatomy]; gun-collar-fleet-280: gun collars on the bore [build]; stowage-kits-286 (Main 2026-12-15): turretRing.sweepDy resampled on the new turret reach (17 bands, +-1..3 mm) [anatomy]',
  }),
  // 284 integ (Main 2026-12-16): Kevin's 12-14 rack turn ("the caged part is facing the tank", stowage-kits-286
  // faceStowageRacksOutward in fittingSnap.ts) reaches every turret-rear stowageRack fleet-wide; these three ids came
  // after the lane's base, so its census missed them. Their turret group alone moves at 40e778b39b, same meshes and tris.
  // Kinds measured by this receipt on the batch-3 tree (2fd7e3ca57). Kevin 2026-12-16 saw the rack-turn sheet
  // (stowage-kits-286-m40-rack-turn.jpg): "Ship as shown"; on redback_uk_40's stern, case + drum became one soft bag:
  // "Keep the soft bag".
  ...Object.fromEntries([
    ['olifant_mk1b_optimum', ['build', 'anatomy'], ''],
    ['redback_uk_40', ['build', 'anatomy'], '; the stern case + drum drawn as one soft bag (Kevin 2026-12-16: "Keep the soft bag")'],
    ['skokiaan', ['build'], ''],
  ].map(([id, kinds, extra]) => [id, Object.freeze({
      kinds: Object.freeze(kinds),
      why: `stowage-kits-286 rack turn (Kevin 2026-12-14; Main 2026-12-16, 284 batch 3): the turret-rear stowage rack faces the tank (Kevin 2026-12-16, the rack-turn sheet: "Ship as shown")${extra} [${kinds.join(', ')}]`,
    })])),
  // gun-fit-292 (Kevin 2026-12-29 and 12-30, each tank approved on its before/after sheet: "All six look right", "all seven
  // look right, lower the other two olifants to match", "Both look right"). These rows carry the kinds the ids' earlier rows
  // name and add the ones this receipt measured on the regenerated tree. Four tanks it also shapes already have a row above
  // that names every kind they move: olifant_mk1b, olifant_mk2, ttd and upior.
  ...Object.fromEntries([
    ...['t72b3_zhuque', 't72b3m_xuanwu', 'vt4a1_baihu', 'ztz99a2_qinglong'].map((id) => [id, ['build', 'anatomy'],
      'the gun assembly continues the slope and angles of the turret cheeks (Kevin 2026-12-29)']),
    ['pt84_orzel', ['armor', 'build', 'anatomy'], 'the cheek chevrons lie flat, "- instead of |" (Kevin 2026-12-29)'],
    ['type10b', ['armor', 'build'], 'the cheek chevrons lie flat and meld with the turret (Kevin 2026-12-30)'],
    ...['olifant_mk1b_optimum', 'olifant_mk2_gt9', 'olifant_optimum_2'].map((id) => [id, ['armor', 'build', 'anatomy'],
      'the turret ring is half as tall, so the turret and its plates sit lower (Kevin 2026-12-30)']),
    ...['ttd_120', 'ttd_140'].map((id) => [id, ['armor', 'build', 'anatomy'],
      'the idler and the sprocket are raised, and the track plates follow (Kevin 2026-12-30)']),
  ].map(([id, kinds, why]) => [id, Object.freeze({ kinds: Object.freeze(kinds), why: `gun-fit-292: ${why} [${kinds.join(', ')}]` })])),
  // roof-guns-292 (Kevin 2026-12-29: "make these older auto cannon/ auto turret / machine guns a lot more realistic"; 2026-12-30
  // on the sheets: "Yes, do the rest", "Yes, approved"). The roof mounts are drawn anew and their own hit boxes follow; no plate of
  // a tank moved. Each row carries the kinds its id's earlier row names and adds the ones measured on the rebuilt 293 tree. The
  // mounts' other tanks move only kinds an earlier row already names.
  ...Object.fromEntries([
    ...['amx30b', 'amx40', 'bm_oplot_m', 'bm_oplot_t', 'challenger3_td_rws', 'ee_t3_osorio', 'ee_t4_osorio',
      'jpz_e100', 'kf51_evo', 'object195', 'pt84_sokol', 'pt84_zbik', 'strv122', 't64bv1', 't64bv_donbas',
      't72b3_baszta', 't72b3_sich', 't72b3_zubr', 't72b3_zubr_ii', 't72b3m_hetman', 't72b3m_hetman_ii',
      't72b3m_szabla', 't72b3m_wilk', 't80u_husarz', 't80u_irbis', 't80u_yun', 't84bm_oplot_m', 't90a', 't90a_2004',
      't90a_2006', 't90a_vladimir', 'type10', 'type10_dozer', 'type10_tk_x', 'type90', 'type90b', 'ua_m1a2_abrams']
      .map((id) => [id, ['armor', 'build']]),
    ...['chieftain_mk9', 'leclerc_sxxi', 'leo2_improved', 'leo2a4_otco', 'leo2a4m_can', 'leopard2_proto',
      'm1a1_abrams_aim', 'm1a1_abrams_fep', 'm1a1_abrams_hc', 'm1a1_abrams_sa', 'm1a3', 'strv103e', 't90m',
      't90m_proryv', 't90ms_2011', 't90ms_tagil', 'ztz100', 'ztz20', 'ztz99a2_qinglong']
      .map((id) => [id, ['armor', 'build', 'anatomy']]),
    ...['object477_molot', 'pt64_tur', 't64b1v_2022', 't64bm1m', 't64bv', 't90', 't90_1992']
      .map((id) => [id, ['build']]),
  ].map(([id, kinds]) => [id, Object.freeze({ kinds: Object.freeze(kinds), why: `roof-guns-292: the roof mount is drawn anew and its hit box follows [${kinds.join(', ')}]` })])),
});
const KINDS = Object.freeze(['armor', 'build', 'anatomy']);
const fingerprint = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 16);

// (281) the committed row is the anatomy row joined with its crew seats (the seat table, crewSeatGroups), as the runtime
// joins them (combatAnatomyCalibration): the row the generator wrote before 281, so a split that moves no seat moves no id
const anatomy = {};
for (const load of Object.values(COMBAT_ANATOMY_GROUP_LOADERS)) Object.assign(anatomy, (await load()).COMBAT_ANATOMY_CALIBRATIONS);
for (const load of Object.values(CREW_SEAT_GROUP_LOADERS)) registerCrewSeats((await load()).CREW_SEATS);
registerCombatAnatomyCalibrations(anatomy);
for (const id of Object.keys(anatomy)) anatomy[id] = combatAnatomyCalibration(id);

const rows = {};
for (const id of fleetRoster()) {
  await betweenBuilds(); // the last build is free to go (tools/build-loop-yield.mjs)
  const tank = createTank(id, null, ledgerBuildOptions('high'));
  try {
    rows[id] = { armor: fingerprint(getSpec(id).armor), build: digestTankRoot(tank.root).digest, anatomy: fingerprint(anatomy[id] ?? null) };
  } finally { tank.dispose(); }
}

/** The ids outside the targets whose fingerprints differ from the baseline (or that it lacks), with the kinds moved. */
function outOfScope(baseline, measured) {
  const moved = [];
  for (const id of Object.keys(measured).sort()) {
    if (TARGETS.includes(id)) continue;
    const exempt = MOVED_ON_PURPOSE[id];
    if (typeof exempt === 'string') continue; // a prose row: every kind of that id may move
    const before = baseline[id];
    const kinds = (before ? KINDS.filter((kind) => before[kind] !== measured[id][kind]) : ['missing from the baseline'])
      .filter((kind) => !exempt?.kinds.includes(kind));
    if (kinds.length) moved.push(`${id} (${kinds.join(', ')})`);
  }
  return moved;
}

if (process.argv.includes('--write')) {
  writeFileSync(BASELINE, `${JSON.stringify({ release: 276, targets: TARGETS, rows }, null, 1)}\n`);
  console.log(`fleetScope276: wrote ${Object.keys(rows).length} rows to ${BASELINE}`);
} else {
  const baseline = JSON.parse(readFileSync(BASELINE, 'utf8')).rows;
  const moved = outOfScope(baseline, rows);
  assert.deepEqual(moved, [], `ids outside ${TARGETS.join(', ')} moved from the pre-cn-turrets-276 fleet: ${moved.join('; ')}`);

  // planted control: one plate of a non-target id changed must be caught and named; a target id may move
  const feng = structuredClone(getSpec('type96_80_feng').armor);
  feng.turretPlates[0].physicalMm += 1;
  const planted = { ...rows, type96_80_feng: { ...rows.type96_80_feng, armor: fingerprint(feng) } };
  assert.deepEqual(outOfScope(baseline, planted), ['type96_80_feng (armor)'], 'control: a 1 mm change to one Feng plate is caught');
  const target = { ...rows, ztz99a2: { armor: 'moved', build: 'moved', anatomy: 'moved' } };
  assert.deepEqual(outOfScope(baseline, target), [], 'control: the target ids may move');
  // a row whose kinds leave armour out lets the others move, not the armour. The control picks its own id: the first, in
  // fleet order, with such a row. A named id broke whenever a lane moved it on purpose: the TTD (south-africa-modern-285),
  // then the Olifant Mk 1A (olifant-redesign-285), each in its row above (284 integ, Main 2026-12-15).
  const buildOnly = Object.keys(rows).find((id) => !TARGETS.includes(id) && baseline[id]
    && typeof MOVED_ON_PURPOSE[id] === 'object' && !MOVED_ON_PURPOSE[id].kinds.includes('armor'));
  assert.ok(buildOnly, 'control: some id has a moved-on-purpose row without armour');
  const armorMoved = { ...rows, [buildOnly]: { ...rows[buildOnly], armor: 'moved' } };
  assert.deepEqual(outOfScope(baseline, armorMoved), [`${buildOnly} (armor)`], `control: ${buildOnly}'s armour moving is caught (its row names ${MOVED_ON_PURPOSE[buildOnly].kinds.join(', ')})`);
  // a { kinds: ['build'] } row, picked the same way (the T-90A until roof-guns-292 moved its roof gun's hit box): its build
  // may move, its armour may not
  const buildRow = Object.keys(rows).find((id) => !TARGETS.includes(id) && baseline[id] && MOVED_ON_PURPOSE[id]?.kinds?.join() === 'build');
  assert.ok(buildRow, 'control: some id has a build-only row');
  const buildMoved = { ...rows, [buildRow]: { ...rows[buildRow], build: 'moved' } };
  assert.deepEqual(outOfScope(baseline, buildMoved), [], `control: ${buildRow}'s build-only row lets its build move`);
  buildMoved[buildRow].armor = 'moved';
  assert.deepEqual(outOfScope(baseline, buildMoved), [`${buildRow} (armor)`], `control: ${buildRow}'s build-only row still catches its armour`);
  // a slab-mirror { kinds: ['build'] } row: the BWP-1's anatomy moving is still caught
  const bwp1Anatomy = { ...rows, bwp1: { ...rows.bwp1, anatomy: 'moved' } };
  assert.deepEqual(outOfScope(baseline, bwp1Anatomy), ['bwp1 (anatomy)'], 'control: the BWP-1 build-only slab row still catches its anatomy');
  // the Raiju's { kinds: ['anatomy', 'build'] } row (it was a prose row that let every kind move): its armour moving is caught
  const raijuArmor = { ...rows, raiju_ifv: { ...rows.raiju_ifv, armor: 'moved' } };
  assert.deepEqual(outOfScope(baseline, raijuArmor), ['raiju_ifv (armor)'], 'control: the Raiju anatomy-and-build row still catches its armour');

  console.log(`fleetScope276.selftest: ${Object.keys(rows).length - TARGETS.length - Object.keys(MOVED_ON_PURPOSE).length} ids outside ${TARGETS.join(", ")} and ${Object.keys(MOVED_ON_PURPOSE).join(", ")} keep their armour, build and anatomy fingerprints; planted Feng plate change caught PASS`);
}
