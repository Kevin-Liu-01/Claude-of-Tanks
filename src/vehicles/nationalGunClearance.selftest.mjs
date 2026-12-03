// Release 227 follow-up (the CN lane's cnClearance check 1, carried to the other national concepts and the fleet's
// published curves): the main gun keeps 25 mm from its own hull at every whole degree of turret yaw, at that yaw's
// published depression stop (sim/gunPitchLimits.ts), at level and at full elevation (gunHullClearance.test-support.mjs:
// every gun mesh, the recoiling parts in battery and at 0.135 m, against every hull mesh, nets included; gun samples
// inside the turret's own outline are not measured). The curves were measured with tools/gun-depression-sweep.mjs at
// 26 mm. Negative control: the same gun at its bare depression (no curve) comes within 25 mm of its hull.
// A tank whose gun mount (mantlet, boot) stands in a known conflict with its hull at some yaws, which no depression stop
// cures (the sweep's mountConflicts), lists those yaw windows (absolute degrees): there only the barrel is held to 25 mm,
// and the window is the owning lane's geometry fix to make.
// fleet-reds-281: a failing tank no longer stops the tanks after it; every row is judged at the end against the named
// carries (tools/fleet-carry.mjs, docs/geometry-gate/fleet-carry.json, rows `gunHullClearance <id>`).
import assert from 'node:assert/strict';
import { gunHullProbe, gunHullSweep, GUN_HULL_KEEP_M } from './gunHullClearance.test-support.mjs';
import { betweenBuilds } from '../../tools/build-loop-yield.mjs';
import { createFleetCarryRows } from '../../tools/fleet-carry.mjs';

const DEG = Math.PI / 180, T0 = Date.now();
/** id -> the yaw windows [from, to] (absolute degrees) where its gun mount stands in a known conflict with the hull, or
 * [from, to, 'skip'] where a hull fitting stands in the barrel's own path at every pitch (a geometry defect, not held). */
const CURVES = {
  t72b3m_hetman: [], // 230: its mantlet chin 16 mm shallower (mantletChinLift), the mount 35.7 mm over the periscope
  t72b3m_hetman_ii: [[0, 26], [48, 133]],
  t72b3_sich: [],
  t72b3_zubr: [[0, 22]],
  t72b3_zubr_ii: [[0, 22]],
  t80u_zoria: [],
  t80u_husarz: [],
  t72b3m_wilk: [],
  t80u_bars_m: [],
  // national-realism-280: its turret 6 mm over the B3M ring seat, the mount clear of the hull's driver's hatch by 25 mm
  t72b3m_bulat_m: [],
  t72b3_bastion_m: [],
  // polish-trio-281: the heavy cast kit (the Bars-M, Bulat-M and Bastion-M until national-realism-280)
  t80u_irbis: [],
  t72b3m_szabla: [],
  t72b3_baszta: [],
  type96b: [],
  gepard_1a2: [], // 268: its published curve lifts the guns at most 1 deg over the stern deck's outlet covers (yaw 140-180)
  // 269: the Marksman turret's measured stern curve on the Leopard 2A4 deck (marksmanSpecs.ts). The T-55 Marksman has
  // none since round 5 (929d5f9131: its guns keep their full -10 deg all round over the T-55A deck); profiles/marksman.selftest
  // holds its hull clearance at every bearing from -10 to full elevation
  itpsv_leopard2: [],
  type96_72_long: [],
  type96_80_feng: [],
  type96_72m_lei: [],
  strv121: [], // release 265: on the 2A4 construction's measured stops the sweep finds no mount conflicts (262 skipped 140-162)
  m1a1: [],
  m1a1ha: [],
  m1a1_abrams_hc: [],
  m1a1_abrams_sa: [],
  m1a1_abrams_aim: [], // release 230: the glacis wind-sensor mast in the barrel's path at yaw 0-8 is gone (profiles/abrams.ts)
  m1a1_abrams_fep: [],
  m1a3: [], // 2026-10-28: the M1E3 rebuilt on the M1 hull (m1e3-264), its measured curve (m1a1GunLimits.ts)
  ua_m1a1: [],
  c1_ariete: [],
  c2_ariete: [],
  m3a3_bradley: [], // 269: the A3 turret on the A2 shell and trunnion (bradleyA3Turret.ts); the sweep finds no mount conflict
  m6_linebacker: [],
  // 268: the M3A2 under the classic turret, its turret-fixed TOW pod clear of the gun; its measured rear stops (m3a2BradleySpecs.ts).
  // 2026-11-08 (270, after the owner's 269 swap): the classic turret and its rear stops are the M2A2's now; the M3A2 carries
  // the source-measured turret with the full 9 deg of depression at every yaw, so the measured-curve entry follows the turret
  m2a2_bradley: [],
  // release 230 (the gun-hull lane): the T-72B3's measured stops (t72b3XArmor.ts) and the T-72 Ryś on its raised ring
  // (t80uXArmor.ts T80U_X_RING_RAISE_M; before it, its mount stood in the deck through most of the traverse)
  t72b3: [],
  t72_rys: [],
  // 2026-10-26: the M48A5's trunnion at 2.10 under its compact shield; its measured curve (supplementalFleetSpecs.ts)
  m48a5_patton: [],
  // 262: the Leopard 1A5 proportion rebuild (deck 1.58, cast B&V turret); its measured curve (modern2.ts)
  leo1a5: [],
  // 263: the Leopard 1A2A1, its bare casting on the 1A5's pre-262 hull; its measured curve (leo1a2a1Specs.ts)
  leo1a2a1: [],
  // 265: the Danish Leopards (denmarkSpecs.ts): the welded 1A3 DK turret on the 1A5 hull without its deck tools (the
  // breech swung through the shovel and crowbar at full elevation), the 2A5 DK's bar armour clear of the gun
  leo1a3dk: [],
  leo1a5dk: [],
  leo1a5dk1: [],
  leo2a5dk: [],
  cv9035dk: [], // the 35 mm on the CV90 Mk IV's mount (the owner 2026-10-30)
  // 265: the M41 family (profiles/m41.ts), the gun shield the cast turret's own nose
  m41a3: [],
  m41_bw: [],
  m41_jgsdf: [],
  m41dk1: [],
  t49: [], // the M551's turret and gun-launcher on the M41's hull (the owner 2026-10-30)
  leo2a7dk: [], // its measured curve over the rear deck (the 2A7V publishes none)
  // release 231: the fleet T-80U and T-80UK on the raised T-80U X ring
  t80u: [],
  t80uk: [],
  // release 269: the Russian 152 mm line on their measured curves (russia152Specs.ts): the Object 292 on the T-80U X hull
  // and casting, its LP-83 inside the X's trunnion block; the Molot's 2A73 over its high hull; the T-14 152's 2A83
  object292: [],
  object477_molot: [],
  t14_152: [],
  // release 231: the C1 Ariete pre-series, its hull under the turret's sweep and its mantlet raked (profiles/misc.ts)
  c1_ariete_preserie: [],
  // release 231: the Ariete prototypes, their turrets' undersides at the hull slab and the roof ahead of the turret at the
  // hull's fore line (profiles/italy.ts)
  c1_ariete_proto_serie1: [],
  c2_ariete_proto: [],
  // release 231: the M1A2 X family, its turret race cover and race inside the turret's ring disc
  // (profiles/abramsSourceXHull.ts)
  m1a2_abrams: [],
  m1a2_abrams_tusk: [],
  m1a2_abrams_sepv2: [],
  m1a2_abrams_sepv3: [],
  ua_m1a2_abrams: [],
  // release 240: the rebuilt MBT-70 (its cast mantlet's chin raised over the glacis array, modern2.ts)
  mbt70: [],
  // 242: the turrets whose squash 235 moved off rig_turret (turretScaleGunPitch.ts; mount windows: the sweep's
  // mountConflicts, the geometry fixes to make)
  t90am: [[179,180]],
  t90m_proryv: [],
  t90a_burlak_proto: [],
  // strv81 left with release 262: the rebuilt Centurion family's curves and their receipt (centurionGunClearance.selftest)
  challenger_x: [],
  challenger_x_sleek: [],
  fv4034: [],
  challenger2: [],
  challenger2e: [[177,177]],
  fv510: [],
  fv510_milan: [],
  merkava2d: [[139, 145, 'skip']], // 262: the source's raked rear marker poles stand in the barrel's path at every pitch (owner decision)
  ua_challenger2: [[177,177]],
  challenger3_td: [], // 262: measured with the mantlet's lower edge 6 cm over the deck (no mount conflict)
  challenger3_td_rws: [],
  leo2a5: [],
  leo2a6m: [],
  merkava3c: [],
  merkava3_baz: [],
  merkava4b: [],
  t62mv1: [],
  leo2a2: [],
  leo2a3: [],
  // 252: the K2B on the K2 gun front, its mantlet's lower corner trimmed to 0.24 m under the bore (profiles/korea.ts)
  k2b: [],
  // 262 (cn-type59-longwei lane): the Type 59 and the new T-55A on the T-54/T-55 family construction (over the driver's
  // periscopes and headlights ahead, the rear drums astern) and the Longwei on its new 99A-pattern hull, all swept with
  // tools/gun-depression-sweep.mjs
  type59: [],
  t55a: [],
  ztz99_longwei: [],
  // 262: the true T-64s on t64Foundation.ts (the measured curves in t64Armor.ts)
  t64bm1m: [],
  t64bv: [],
  t64b1v_2022: [],
  pt64_tur: [],
  // 266: the Brazil line (brazilSpecs.ts; the X1s keep their full depression all round and publish no curve)
  tamoyo1: [],
  tamoyo3: [],
  osorio_p1: [],
  osorio_p2: [],
  ee_t3_osorio: [],
  ee_t4_osorio: [],
  // 268: the mantlet's underside lifted off the deck (france.ts); its measured whole-gun stops (franceSpecs.ts) ride over
  // the engine deck aft (267 held the barrel alone in [0, 71] and [108, 180])
  amx40_proto: [],
};
// Tanks whose camouflage suit (ghillieSuit.ts, cut to the gun's own stops, so it regrows under any stop it is given) comes
// within 25 mm of the gun: the curve holds their hull stock and the suit's working clearance is the suit's to fix (the Type
// 96B's hull net 15.8 mm at yaw 29 at its stop, the Zubr II's rear leaves 23.8 mm at yaw 174 at its stop). Release 230 (the
// gun-hull lane): the C2 Ariete's glacis net (13.2 mm at yaw 8) and the Ukrainian M1A1's leaves (touching the gun at level
// at yaw 143 and under the mantlet at -10 ahead) were fixed in their suits and are held with them, and so are the Type 96B
// (clothClearsGunStops) and the Zubr II (conservativeGunEnvelope), regenerated on the combined turret tree. Release 245:
// the T-90AM's suit (its front-deck net 10.9 mm under the barrel at yaw 37, its rear leaves 19.3 mm from it at yaw 180,
// regrown under its measured curve) and the M1A2 TUSK's hull net (22 mm at yaw 124) keep 25 mm with clothClearsGunStops,
// and the T-90AM's engine-deck leaves with a centre lane under the gun turned aft.
const SUIT_TOO_CLOSE = new Set([]);
// GUN_CLEARANCE_IDS=<ids> limits a local run (the suite runs them all)
const ids = process.env.GUN_CLEARANCE_IDS?.split(',') ?? Object.keys(CURVES);
const rows = createFleetCarryRows('nationalGunClearance', { audits: ['gunHullClearance'] });
for (const id of ids) {
  await betweenBuilds(); // the last build is free to go (tools/build-loop-yield.mjs)
  rows.measure('gunHullClearance', id);
  let probe = null;
  try {
    const t0 = Date.now(), windows = CURVES[id] ?? [];
    probe = gunHullProbe(id, { suit: !SUIT_TOO_CLOSE.has(id) });
    const { spec } = probe, partsAt = (yd) => {
      const w = windows.find(([a, b]) => yd >= a && yd <= b);
      return !w ? 'all' : w[2] === 'skip' ? null : 'barrel';
    };
    assert.ok(spec.gunPitchByYawDeg, `${id}: publishes its measured gunPitchByYawDeg`);
    const worst = gunHullSweep(probe, spec, { partsAt });
    assert.ok(worst.d >= GUN_HULL_KEEP_M - 1e-4, `${id}: the main gun (${worst.parts}) keeps 25 mm from its hull at every yaw `
      + `(${(worst.d * 1000).toFixed(2)} mm at yaw ${worst.yd}, pitch ${(worst.pitch / DEG).toFixed(2)} deg, from ${worst.part})`);
    const bare = gunHullSweep(probe, { gunDepressionDeg: spec.gunDepressionDeg }, { stop: GUN_HULL_KEEP_M, partsAt });
    assert.ok(bare.d < GUN_HULL_KEEP_M, `${id}: negative control: without its curve the gun at -${spec.gunDepressionDeg} deg comes within 25 mm `
      + `of its hull (its nearest approach ${(bare.d * 1000).toFixed(2)} mm)`);
    if (process.env.GUN_CLEARANCE_PROGRESS) console.error(`  ${id}: ${(worst.d * 1000).toFixed(2)} mm at yaw ${worst.yd}; bare: first approach `
      + `under 25 mm at yaw ${bare.yd} (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
  } catch (error) { rows.fail('gunHullClearance', id, error); } finally { probe?.dispose(); }
}
const { carried } = rows.judge();
console.log(`nationalGunClearance: ${ids.length} published curves keep each main gun 25 mm from its hull at every yaw and legal pitch; `
  + `each bare depression meets the hull PASS (${carried} carried red; ${((Date.now() - T0) / 1000).toFixed(0)} s)`);
