// seat-search-279 (282, Main's rulings 2026-12-03): every turret crew member's hit shapes keep CREW_MODULE_KEEP_M (2 cm) off
// each turret module's hit shapes, fleet-wide, read on the generated seats (crewModuleClearance.test-support.mjs; the seat
// fitter holds the same rule: the gun and a hull gun's mount are its crew's obstacles by their shapes, the sketched modules
// settle off the crew's shapes). Crew-vs-gun clearance was checked on one tank (lvkv9040's pin, on boxes).
//  - KNOWN: every pair under 2 cm when the rule landed, with its gap and its birth ("inherited: <release>" where the base
//    already had it under 2 cm, "born: seat-search-279" where the lane's fit brought it there). They are findings for
//    Main, not fixed here. A pair born in the lane may clear by 0-2 cm (a preference miss) but never meet (gap < 0).
//  - FAIL on: a pair under 2 cm that is not listed; a lane-born pair under 0 or whose gap shrinks by more than 1 mm; a
//    listed pair that now clears (drop it); a turret module with no hit shapes; and, per tank with inherited pairs, its
//    deepest pair more than 1 mm deeper into its module, or its summed overlap (the depths, max(0, -gap), of its pairs)
//    grown by more than 1 mm. The per-tank clauses replace a per-pair "no inherited pair 1 mm deeper" (Main 2026-12-03,
//    restated after seeing chieftain_mk9): the fit is joint over a tank's crew, so a pair may deepen where another clears
//    (chieftain_mk9's gunner took the loader's spot: its deepest held at 0.1871 m, its sum 0.393 -> 0.199 m). The per-tank
//    clauses are the fitter's objective, stricter on the sum. A near miss coming nearer is no deepening.
//  - the planted controls: on an id with no listed pair, its first turret crew member moved onto the gun's capsule is a
//    finding; on the first tank with an inherited overlap, its deepest pair 2 mm deeper (the rest unchanged) fails.
// CPU only (~10 s: the fleet's specs, 0.2 s of geometry).
import assert from 'node:assert/strict';
import './tankFactory.ts';
import { ALL_TANK_IDS, getSpec } from './specs.ts';
import { CREW_MODULE_KEEP_M, crewModuleGaps, turretCrewOf, turretModulesOf } from './crewModuleClearance.test-support.mjs';

/** id/crew/module -> its gap (m) when listed and its birth. */
const KNOWN = Object.freeze({
  'amx40_proto/commander/gun': Object.freeze({ gap: 0.0156, born: 'born: seat-search-279' }),
  'amx56/commander/gun': Object.freeze({ gap: 0.0138, born: 'born: seat-search-279' }),
  'bmp2/commander/gun': Object.freeze({ gap: 0.0185, born: 'inherited: 281 (c038692b89)' }),
  'bmpt_terminator2/commander/gun': Object.freeze({ gap: 0.0196, born: 'born: seat-search-279' }),
  'c1_ariete/commander/gun': Object.freeze({ gap: 0.0161, born: 'born: seat-search-279' }),
  'challenger1_mk1/loader/gun': Object.freeze({ gap: 0.018, born: 'born: seat-search-279' }),
  'challenger1_mk2/loader/gun': Object.freeze({ gap: 0.018, born: 'born: seat-search-279' }),
  'challenger1_mk3/loader/gun': Object.freeze({ gap: 0.018, born: 'born: seat-search-279' }),
  'challenger_x/loader/optics': Object.freeze({ gap: -0.001, born: 'inherited: 281 (c038692b89)' }),
  'chieftain_mk10/gunner/gun': Object.freeze({ gap: -0.001, born: 'inherited: 281 (c038692b89)' }),
  'chieftain_mk10/loader/gun': Object.freeze({ gap: -0.1081, born: 'inherited: 281 (c038692b89)', note: 'the 282 fit moved it 5 cm along z (the barrel\'s axis) and 4 mm down: a z-only move cannot change its 3D gap to the capsule' }),
  'chieftain_mk9/commander/gun': Object.freeze({ gap: -0.0122, born: 'inherited: 281 (c038692b89)' }),
  'chieftain_mk9/gunner/gun': Object.freeze({ gap: -0.1871, born: 'inherited: 281 (c038692b89)', note: 'the 282 joint fit traded turret seats: at c038692b89 gunner -0.1197, commander -0.0863, loader -0.1871 (all past "modules"); now gunner -0.1871, commander -0.0122, loader clear at "stowage". The crew\'s summed overlap with the gun 0.393 -> 0.199 m, its deepest held' }),
  'cv90105_tml/commander/gun': Object.freeze({ gap: 0.0165, born: 'born: seat-search-279' }),
  'cv9040c/commander/gun': Object.freeze({ gap: 0.0174, born: 'born: seat-search-279' }),
  'ee_t4_osorio/gunner/gun': Object.freeze({ gap: 0.0199, born: 'born: seat-search-279' }),
  'kf51_panther/commander/ammoRack': Object.freeze({ gap: 0.0196, born: 'inherited: 281 (c038692b89)' }),
  'kv2/gunner/gun': Object.freeze({ gap: 0.0169, born: 'born: seat-search-279' }),
  'kv2/loader/gun': Object.freeze({ gap: 0.0169, born: 'born: seat-search-279' }),
  'leo1a5dk/gunner/gun': Object.freeze({ gap: 0.0198, born: 'born: seat-search-279' }),
  'leo1a5dk1/gunner/gun': Object.freeze({ gap: 0.0198, born: 'born: seat-search-279' }),
  'leo2a5m/gunner/gun': Object.freeze({ gap: 0.02, born: 'born: seat-search-279' }),
  'leopard_as1/loader/gun': Object.freeze({ gap: 0.0152, born: 'born: seat-search-279' }),
  'm1a1/gunner/gun': Object.freeze({ gap: 0.0195, born: 'born: seat-search-279' }),
  'm1a1_abrams_fep/gunner/gun': Object.freeze({ gap: 0.0191, born: 'born: seat-search-279' }),
  'm1a1_abrams_hc/gunner/gun': Object.freeze({ gap: 0.0189, born: 'born: seat-search-279' }),
  'm1a1ha/gunner/gun': Object.freeze({ gap: 0.0195, born: 'born: seat-search-279' }),
  'm1a2_abrams/gunner/gun': Object.freeze({ gap: 0.0189, born: 'born: seat-search-279' }),
  'm1a2_sepv3_aus/gunner/gun': Object.freeze({ gap: 0.0189, born: 'born: seat-search-279' }),
  'm60a3/commander/gun': Object.freeze({ gap: 0.0171, born: 'born: seat-search-279' }),
  'magach6b/loader/gun': Object.freeze({ gap: 0.0184, born: 'born: seat-search-279' }),
  // olifant seats, 293 (Kevin 2026-12-30, turret rings half as tall): the turret sits 0.09-0.10 m nearer the floor, the refit seats clear the gun by 16.5-18.5 mm
  'olifant_mk1b/gunner/gun': Object.freeze({ gap: 0.0185, born: 'born: olifant seats, 293' }),
  // olifant-redesign-285 (Kevin 2026-12-14): the Mk 2's chamfered front and bevels refit its seats; its gunner 18.5 mm off
  // the gun (a preference miss), while the Mk 1B's gunner (0.0188 at seat-search-279) now clears 2 cm. A lane-born
  // exception for Main: the fit from the committed seats lands here, and the fresh fit that clears (20.6 mm) moves the
  // whole crew (driver 12-14 cm, gunner 5-11 cm, loader 5 cm), shifting the Mk 2's armour and anatomy past its measured duels
  'olifant_mk2/gunner/gun': Object.freeze({ gap: 0.0185, born: 'born: olifant-redesign-285' }),
  'olifant_mk2/loader/gun': Object.freeze({ gap: 0.0165, born: 'born: olifant seats, 293' }),
  // south-africa-gt9-285 (Kevin 2026-12-15, "Looks good"): the GT-9 is the Mk 2 with the 120 mm gun on the same mount; its
  // seats and gun hit box are the Mk 2's, so its gunner sits the Mk 2's 18.5 mm (0.01853) off the gun
  'olifant_mk2_gt9/gunner/gun': Object.freeze({ gap: 0.0185, born: 'born: south-africa-gt9-285' }),
  'olifant_mk2_gt9/loader/gun': Object.freeze({ gap: 0.0165, born: 'born: olifant seats, 293' }),
  'sabra_mk2/commander/gun': Object.freeze({ gap: 0.019, born: 'born: seat-search-279' }),
  'stb1/commander/gun': Object.freeze({ gap: 0.0152, born: 'born: seat-search-279' }),
  'stb1/loader/optics': Object.freeze({ gap: 0.019, born: 'inherited: 281 (c038692b89)' }),
  't55a/commander/gun': Object.freeze({ gap: -0.0887, born: 'inherited: 281 (c038692b89)' }),
  't55a/loader/gun': Object.freeze({ gap: 0.0191, born: 'born: seat-search-279' }),
  't72b3_baszta/gunner/gun': Object.freeze({ gap: 0.0112, born: 'born: seat-search-279' }),
  't72b3m_kunlun/gunner/gun': Object.freeze({ gap: -0.001, born: 'inherited: 281 (c038692b89)' }),
  't72b3m_szabla/gunner/gun': Object.freeze({ gap: 0.0191, born: 'born: seat-search-279' }),
  't80/commander/optics': Object.freeze({ gap: 0.0143, born: 'inherited: 281 (c038692b89)' }),
  't80/gunner/gun': Object.freeze({ gap: 0.0199, born: 'born: seat-search-279' }),
  't80b/gunner/gun': Object.freeze({ gap: 0.0199, born: 'born: seat-search-279' }),
  't80bv/gunner/gun': Object.freeze({ gap: 0.0199, born: 'born: seat-search-279' }),
  't80u_yun/gunner/gun': Object.freeze({ gap: -0.001, born: 'inherited: 281 (c038692b89)' }),
  'type59/commander/gun': Object.freeze({ gap: -0.0887, born: 'inherited: 281 (c038692b89)' }),
  'type59/loader/gun': Object.freeze({ gap: 0.0191, born: 'born: seat-search-279' }),
  'type74/commander/gun': Object.freeze({ gap: 0.0152, born: 'born: seat-search-279' }),
  'type87_aw/commander/gun': Object.freeze({ gap: 0.0194, born: 'born: seat-search-279' }),
  'type87_aw/gunner/gun': Object.freeze({ gap: 0.0135, born: 'born: seat-search-279' }),
  'type89/gunner/gun': Object.freeze({ gap: 0.0151, born: 'born: seat-search-279' }),
  'type96_72m_lei/gunner/gun': Object.freeze({ gap: -0.001, born: 'inherited: 281 (c038692b89)' }),
  'type96_80_feng/gunner/gun': Object.freeze({ gap: -0.001, born: 'inherited: 281 (c038692b89)' }),
  'ua_cv9040c/commander/gun': Object.freeze({ gap: 0.0174, born: 'born: seat-search-279' }),
  'ua_m1a1/gunner/gun': Object.freeze({ gap: 0.0195, born: 'born: seat-search-279' }),
  'ua_m1a2_abrams/gunner/gun': Object.freeze({ gap: 0.0189, born: 'born: seat-search-279' }),
  'ua_m2a3_bradley/commander/gun': Object.freeze({ gap: 0.0199, born: 'inherited: 281 (c038692b89)' }),
  'ua_t80bv/gunner/gun': Object.freeze({ gap: 0.0199, born: 'born: seat-search-279' }),
  'vickers_mk1/loader/gun': Object.freeze({ gap: 0.0178, born: 'born: seat-search-279' }),
});
const SHRINK_M = 0.001;
const LANE_BORN = 'born: seat-search-279';

/** The findings for one id's pairs (KNOWN read; `seen` collects the listed keys still under 2 cm). */
function judge(id, gaps, seen) {
  const findings = [];
  for (const { crew, module, gap } of gaps) {
    const key = `${id}/${crew}/${module}`;
    const known = KNOWN[key];
    if (gap >= CREW_MODULE_KEEP_M) continue;
    if (!known) { findings.push(`${key}: ${gap.toFixed(3)} m, under ${CREW_MODULE_KEEP_M} m and not listed`); continue; }
    seen?.add(key);
    if (known.born !== LANE_BORN) continue; // inherited: judged per tank, below
    if (gap < known.gap - SHRINK_M) findings.push(`${key}: ${gap.toFixed(3)} m, listed at ${known.gap.toFixed(3)} m`);
    if (gap < 0) findings.push(`${key}: ${gap.toFixed(3)} m, a lane-born pair that meets`);
  }
  const listed = Object.entries(KNOWN).filter(([key]) => key.startsWith(`${id}/`));
  if (listed.some(([, known]) => known.born !== LANE_BORN)) {
    const was = overlapOf(listed.map(([, known]) => known.gap)), now = overlapOf(gaps.map((g) => g.gap));
    if (now.deepest > was.deepest + SHRINK_M) findings.push(`${id}: its deepest pair ${now.deepest.toFixed(4)} m into its module, listed at ${was.deepest.toFixed(4)} m`);
    if (now.sum > was.sum + SHRINK_M) findings.push(`${id}: its summed overlap ${now.sum.toFixed(4)} m, listed at ${was.sum.toFixed(4)} m`);
  }
  return findings;
}
/** A tank's deepest pair and summed overlap, as depths into the module (max(0, -gap)). */
function overlapOf(gaps) {
  const depths = gaps.map((gap) => Math.max(0, -gap));
  return { deepest: Math.max(0, ...depths), sum: depths.reduce((a, b) => a + b, 0) };
}

const findings = [];
const seen = new Set();
let pairs = 0;
let clearId = null;
for (const id of ALL_TANK_IDS) {
  const spec = getSpec(id);
  for (const m of turretModulesOf(spec)) if (!(m.shapes || []).length) findings.push(`${id}/${m.module}: a turret module with no hit shapes`);
  const gaps = crewModuleGaps(spec);
  pairs += gaps.length;
  const own = judge(id, gaps, seen);
  findings.push(...own);
  if (!clearId && !own.length && gaps.every((g) => g.gap >= CREW_MODULE_KEEP_M) && turretCrewOf(spec).length
    && turretModulesOf(spec).some((m) => m.module === 'gun')) clearId = id;
}
for (const [key, known] of Object.entries(KNOWN)) {
  if (!seen.has(key)) findings.push(`${key}: listed at ${known.gap.toFixed(3)} m, now clear or gone (drop it from KNOWN)`);
}
assert.ok(pairs > 0, 'crewModuleClearance: measured no pairs');
assert.deepEqual(findings, [], `crewModuleClearance: ${findings.length} finding(s):\n  ${findings.join('\n  ')}`);

// the planted control
assert.ok(clearId, 'crewModuleClearance: the control needs an id whose turret crew all clear its gun');
{
  const spec = getSpec(clearId);
  const gun = turretModulesOf(spec).find((m) => m.module === 'gun');
  const [member] = turretCrewOf(spec);
  const axis = gun.shapes.find((s) => s.kind === 'capsule');
  const torso = member.shapes.find((s) => s.kind === 'capsule');
  const mid = (s) => s.a.map((v, k) => (v + s.b[k]) / 2);
  const by = mid(axis).map((v, k) => v - mid(torso)[k]);
  const moved = (s) => (s.kind === 'capsule' ? { ...s, a: s.a.map((v, k) => v + by[k]), b: s.b.map((v, k) => v + by[k]) }
    : { ...s, center: s.center.map((v, k) => v + by[k]) });
  const planted = judge(clearId, crewModuleGaps(spec, { crew: [{ ...member, shapes: member.shapes.map(moved) }], modules: [gun] }));
  assert.equal(planted.length, 1, `the control: ${clearId}'s ${member.crew} planted on the gun's capsule is a finding`);
}
// the planted per-tank control: the first tank with an inherited overlap, its deepest pair 2 mm deeper, the rest unchanged
{
  const id = Object.entries(KNOWN).find(([, known]) => known.born !== LANE_BORN && known.gap < 0)[0].split('/')[0];
  const gaps = crewModuleGaps(getSpec(id));
  const deepest = gaps.reduce((a, b) => (b.gap < a.gap ? b : a));
  const planted = judge(id, gaps.map((g) => (g === deepest ? { ...g, gap: g.gap - 0.002 } : g)));
  assert.ok(planted.some((finding) => finding.startsWith(`${id}: its deepest pair`)),
    `the per-tank control: ${id}'s ${deepest.crew}/${deepest.module} 2 mm deeper fails (${planted.join('; ') || 'no finding'})`);
}
const born = Object.values(KNOWN).filter((known) => known.born === LANE_BORN).length;
console.log(`crewModuleClearance: ${ALL_TANK_IDS.length} ids, ${pairs} turret crew x module pairs, ${Object.keys(KNOWN).length} listed under ${CREW_MODULE_KEEP_M} m (${born} born in the lane, none meeting; per tank with inherited pairs, none deeper and no sum grown), both planted controls caught PASS`);
