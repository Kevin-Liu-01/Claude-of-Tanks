// ifv-balance-286 (Kevin 12-14, "Yes, fire like bots"): the shell-slot probe's rules moved out of the controller into
// pure exports (botProbeRules.ts penGateRatio, probeCandidateScore, heSurfaceBurst, probeReadsSlot, probeStopsOnSlotZero,
// chooseProbedShellSlot) that the controller and the balance range both call. Bots' behaviour must not change: a frozen
// copy of the inline code they replaced (as at ca619babf7) is the oracle, and every probe pass of a fixed set (a grid of
// edges plus seeded draws) must choose the same slot, gate and HE fallback through the exports as through the oracle.
// Main 12-14 (R1): the probe's zones went the same way (ai.ts probeZoneSet; botProbeRules.ts probeLateralAxis,
// probeZonePoint, probeZoneRay; the balance range reads the normal set). A frozen copy of the inline zone code must give the same zones,
// points, sight lines and distances, bit for bit, over a grid of hulls and poses; a zone moved 0.01 must be caught.
// The probe passes' control is the oracle with one constant perturbed (the per-slot step 0.08 -> 0.09, the HE worth 80 -> 79): the
// same comparison must catch each.
import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import {
  chooseProbedShellSlot,
  EYE_FRAC,
  heSurfaceBurst,
  penGateRatio,
  probeCandidateScore,
  probeLateralAxis,
  probeReadsSlot,
  probeStopsOnSlotZero,
  probeZonePoint,
  probeZoneRay,
} from '../sim/botProbeRules.ts';
import { probeZoneSet } from './ai.ts';
import { isHeClass } from '../sim/damage.ts';
import * as detMath from '../sim/detMath.ts';
import '../vehicles/fleetFactory.ts';
import { TANK_SPECS } from '../vehicles/specs.ts';

// ---- the oracle: the inline code as it stood before the extraction (constants copied from ai.ts, now in botProbeRules.ts) ----
function oracle({ slotStep = 0.08, heWorthHp = 80 } = {}) {
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const penGate = (distance) => {
    const t = clamp((distance - 80) / (320 - 80), 0, 1);
    return 1.0 + (1.15 - 1.0) * t;
  };
  return {
    penGate,
    score: (ratio, slot, lateralFraction) => Math.min(ratio, 1.6) - slot * slotStep - Math.abs(lateralFraction) * 0.02,
    burst(shell, info) {
      let stackMm = 0;
      const layers = info.layers;
      if (layers.length) {
        for (let i = 0; i < layers.length; i++) stackMm += layers[i].plate.physicalMm || 0;
      } else {
        stackMm = info.plate.physicalMm || 0;
      }
      return 0.5 * (shell.dmg || 0) - 1.1 * stackMm;
    },
    reads: (hasAmmo, reloadS, readyWeapon) => !(!hasAmmo || (readyWeapon && reloadS > 1e-3)),
    stops: (ratio, slot, distance) => ratio >= Math.max(1.05, penGate(distance)) && slot === 0,
    choose(shells, heSlot, best, heBurstBest, distance, slotHasAmmo, firstAvailableSlot) {
      if (best.ratio >= penGate(distance)) return { slot: best.slot, gateOpen: true, heWorth: false };
      const heWorth = heSlot >= 0 && isHeClass(shells[heSlot]?.type ?? '') && slotHasAmmo(heSlot) && heBurstBest >= heWorthHp;
      let slot = heWorth ? heSlot : (best.score > -Infinity ? best.slot : firstAvailableSlot());
      if (!slotHasAmmo(slot)) slot = firstAvailableSlot();
      return { slot, gateOpen: false, heWorth };
    },
  };
}

const EXPORTS = {
  penGate: penGateRatio,
  score: probeCandidateScore,
  burst: heSurfaceBurst,
  reads: probeReadsSlot,
  stops: probeStopsOnSlotZero,
  choose: (...args) => ({ ...chooseProbedShellSlot(...args) }),
};

/**
 * One probe pass as the controller runs it (runProbes over the zones, evaluateProbeSlot's score and HE burst,
 * applyProbeResult's choice), through one set of rules. A case is the magazine, each slot's ratio per zone, rounds and
 * reload, the zones' armour and the range.
 */
function probePass(rules, c) {
  const slotHasAmmo = (slot) => (c.ammo[slot] || 0) > 0;
  const firstAvailableSlot = () => {
    for (let slot = 0; slot < c.shells.length; slot++) if (slotHasAmmo(slot)) return slot;
    return 0;
  };
  let readyWeapon = false;
  for (let slot = 0; slot < c.shells.length; slot++) if (slotHasAmmo(slot) && c.reload[slot] <= 1e-3) readyWeapon = true;
  const best = { score: -Infinity, ratio: 0, slot: 0 };
  let heBurstBest = 0;
  for (let slot = 0; slot < c.shells.length; slot++) {
    const shell = c.shells[slot];
    if (!shell || !rules.reads(slotHasAmmo(slot), c.reload[slot], readyWeapon)) continue;
    for (let zone = 0; zone < c.zones.length; zone++) {
      const z = c.zones[zone];
      const ratio = c.ratios[slot][zone];
      if (isHeClass(shell.type)) heBurstBest = Math.max(heBurstBest, rules.burst(shell, z.info));
      const score = rules.score(ratio, slot, z.lat);
      if (score <= best.score) continue;
      best.score = score;
      best.ratio = ratio;
      best.slot = slot;
    }
    if (rules.stops(best.ratio, best.slot, c.distance)) break;
  }
  const choice = rules.choose(c.shells, c.heSlot, best, heBurstBest, c.distance, slotHasAmmo, firstAvailableSlot);
  return `${choice.slot}/${choice.gateOpen ? 'open' : 'shut'}/${choice.heWorth ? 'he' : '-'}/${best.score.toFixed(9)}`;
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---- the fixed probe set ----
const MAGAZINES = [
  { shells: [{ type: 'APFSDS', dmg: 420 }, { type: 'HEAT', dmg: 460 }, { type: 'HE', dmg: 520 }], heSlot: 2 },
  { shells: [{ type: 'APFSDS', dmg: 180 }, { type: 'HEAT', dmg: 560, guided: true }, { type: 'HE', dmg: 160 }], heSlot: 2 },
  { shells: [{ type: 'HE', dmg: 700 }, { type: 'APFSDS', dmg: 380 }], heSlot: 0 },
  { shells: [{ type: 'APFSDS', dmg: 400 }, { type: 'APCR', dmg: 360 }], heSlot: 1 }, // no HE round: the last slot answers
  { shells: [{ type: 'APFSDS', dmg: 150 }, { type: 'APFSDS', dmg: 150 }, { type: 'HEAT', dmg: 600, guided: true }, { type: 'HE', dmg: 200 }], heSlot: 3 },
];
const EDGE_RATIOS = [0, 0.3, 0.59, 0.87, 0.99, 1.0, 1.0375, 1.05, 1.1, 1.15, 1.6, 2.5];
const DISTANCES = [0, 40, 80, 120, 200, 320, 600];
const ZONE_SETS = [
  // the HE fallback's edge: a 520-damage round on 164 mm bursts for 79.6 hp, a 200-damage one on 19 mm for 79.1
  [{ lat: 0, info: { layers: [], plate: { physicalMm: 164 } } }],
  [{ lat: 0.5, info: { layers: [{ plate: { physicalMm: 19 } }], plate: { physicalMm: 19 } } }],
  [{ lat: 0, info: { layers: [], plate: { physicalMm: 0 } } }],
  [{ lat: 0, info: { layers: [{ plate: { physicalMm: 40 } }, { plate: { physicalMm: 30 } }], plate: { physicalMm: 40 } } },
    { lat: -0.6, info: { layers: [], plate: { physicalMm: 160 } } }],
  [{ lat: 0.3, info: { layers: [{ plate: { physicalMm: 220 } }], plate: { physicalMm: 220 } } },
    { lat: -1, info: { layers: [], plate: { physicalMm: 15 } } }, { lat: 1, info: { layers: [], plate: { physicalMm: 600 } } }],
];

const cases = [];
// the grid: every magazine, range and zone set, with one slot at an edge ratio and the others below it
for (const mag of MAGAZINES) {
  const n = mag.shells.length;
  for (const distance of DISTANCES) {
    for (const zones of ZONE_SETS) {
      for (let lead = 0; lead < n; lead++) {
        for (const edge of EDGE_RATIOS) {
          const ratios = mag.shells.map((_, slot) => zones.map((_, z) => (slot === lead ? edge : edge * 0.92) - z * 0.04));
          cases.push({ ...mag, distance, zones, ratios, ammo: mag.shells.map(() => 5), reload: mag.shells.map(() => 0) });
          // the same pass with the lead slot reloading while another is ready, and with it empty
          cases.push({ ...mag, distance, zones, ratios, ammo: mag.shells.map(() => 5), reload: mag.shells.map((_, s) => (s === lead ? 2.4 : 0)) });
          cases.push({ ...mag, distance, zones, ratios, ammo: mag.shells.map((_, s) => (s === lead ? 0 : 5)), reload: mag.shells.map(() => 0) });
        }
      }
    }
  }
}
// seeded draws: ratios, rounds, reloads, armour and range all at once
const rng = mulberry32(286);
for (let i = 0; i < 4000; i++) {
  const mag = MAGAZINES[Math.floor(rng() * MAGAZINES.length)];
  const zones = Array.from({ length: 1 + Math.floor(rng() * 4) }, () => ({
    lat: Math.round((rng() * 2 - 1) * 4) / 4,
    info: rng() < 0.5
      ? { layers: [], plate: { physicalMm: Math.floor(rng() * 400) } }
      : { layers: Array.from({ length: 1 + Math.floor(rng() * 3) }, () => ({ plate: { physicalMm: Math.floor(rng() * 200) } })), plate: { physicalMm: 0 } },
  }));
  cases.push({
    ...mag,
    distance: Math.floor(rng() * 450),
    zones,
    ratios: mag.shells.map(() => zones.map(() => Math.round(rng() * 2.2 * 40) / 40)),
    ammo: mag.shells.map(() => (rng() < 0.2 ? 0 : 1 + Math.floor(rng() * 9))),
    reload: mag.shells.map(() => (rng() < 0.4 ? rng() * 6 : 0)),
  });
}

function mismatches(rules) {
  const base = oracle();
  let count = 0;
  let first = null;
  for (const c of cases) {
    const want = probePass(base, c);
    const got = probePass(rules, c);
    if (want !== got) {
      count++;
      first ??= { want, got, distance: c.distance, ratios: c.ratios };
    }
  }
  return { count, first };
}

// the extracted rules choose what the inline code chose, on every case
const extracted = mismatches(EXPORTS);
assert.equal(extracted.count, 0, `the extracted probe rules match the inline code: ${JSON.stringify(extracted.first)}`);

// and on their own, rule by rule, at the edges (a pass can hide a rule that never decides)
const base = oracle();
for (const distance of [...DISTANCES, 79.9, 80.1, 319.9, 320.1, 1e4]) {
  assert.equal(penGateRatio(distance), base.penGate(distance), `penGateRatio(${distance})`);
  for (const ratio of EDGE_RATIOS) {
    for (const slot of [0, 1, 2, 3]) {
      assert.equal(probeStopsOnSlotZero(ratio, slot, distance), base.stops(ratio, slot, distance), `stop ${ratio} ${slot} ${distance}`);
      for (const lat of [-1, -0.3, 0, 0.5, 1]) assert.equal(probeCandidateScore(ratio, slot, lat), base.score(ratio, slot, lat));
    }
  }
}
for (const hasAmmo of [false, true]) for (const reloadS of [0, 1e-3, 2e-3, 3]) for (const ready of [false, true]) {
  assert.equal(probeReadsSlot(hasAmmo, reloadS, ready), base.reads(hasAmmo, reloadS, ready), `reads ${hasAmmo} ${reloadS} ${ready}`);
}
for (const zones of ZONE_SETS) for (const z of zones) for (const dmg of [0, 160, 520, undefined]) {
  assert.equal(heSurfaceBurst({ dmg }, z.info), base.burst({ dmg }, z.info));
}

// controls: the same comparison catches a perturbed constant in the slot step and in the HE fallback's worth
const stepped = oracle({ slotStep: 0.09 });
const steppedRules = { ...stepped, choose: (...args) => stepped.choose(...args) };
const slotStepControl = mismatches(steppedRules);
assert.ok(slotStepControl.count > 0, 'control: a slot step of 0.09 must disagree with the inline code somewhere in the set');
const heWorthControl = mismatches(oracle({ heWorthHp: 79 }));
assert.ok(heWorthControl.count > 0, 'control: an HE worth of 79 hp must disagree with the inline code somewhere in the set');

// ---- R1: the zone set and its geometry, against the inline code it replaced (as at ca619babf7) ----
function zoneOracle({ lowerGlacis = 0.28, lateralSign = -1 } = {}) {
  const sets = [
    [[0.48, 0]],
    [[0.48, 0], [lowerGlacis, 0]],
    [[0.48, 0], [lowerGlacis, 0], [0.72, 0], [0.5, 0.28], [0.5, -0.28], [0.32, 0.28], [0.32, -0.28]],
  ];
  const levels = { easy: 0, normal: 1, hard: 2 };
  return {
    zones: (difficulty) => sets[levels[difficulty ?? 'normal']],
    // runProbes, evaluateProbeCandidate: the lateral axis, the zone's point, the eye and the sight line
    reading(source, target, targetDims, eyeHeightM, heightFraction, lateralFraction) {
      let lateralX = target.z - source.z;
      let lateralZ = lateralSign * (target.x - source.x);
      const lateralLength = detMath.hypot(lateralX, lateralZ) || 1;
      lateralX /= lateralLength;
      lateralZ /= lateralLength;
      const candidateX = target.x + lateralX * lateralFraction * targetDims.widthM;
      const candidateY = target.y + heightFraction * targetDims.heightM;
      const candidateZ = target.z + lateralZ * lateralFraction * targetDims.widthM;
      const eye = new Vector3(source.x, source.y + eyeHeightM, source.z);
      const direction = new Vector3(candidateX - source.x, candidateY - eye.y, candidateZ - source.z);
      const distance = direction.length();
      if (distance >= 1e-3) direction.multiplyScalar(1 / distance);
      return [lateralX, lateralZ, candidateX, candidateY, candidateZ, eye.x, eye.y, eye.z, direction.x, direction.y, direction.z, distance];
    },
  };
}
const zoneExports = {
  zones: probeZoneSet,
  reading(source, target, targetDims, eyeHeightM, heightFraction, lateralFraction) {
    const lateral = probeLateralAxis(source, target, { x: 0, z: 0 });
    const point = probeZonePoint(new Vector3(), target, targetDims, lateral, heightFraction, lateralFraction);
    const eye = new Vector3();
    const direction = new Vector3();
    const distance = probeZoneRay(eye, direction, source, eyeHeightM, point);
    return [lateral.x, lateral.z, point.x, point.y, point.z, eye.x, eye.y, eye.z, direction.x, direction.y, direction.z, distance];
  },
};
const HULLS = ['upior', 'pl01', 'olifant_mk2', 'm113a1_fsv', 'raiju_ifv'].map((id) => TANK_SPECS[id]);
const zr = mulberry32(2861);
const geometry = [];
for (let i = 0; i < 600; i++) {
  const shooter = HULLS[i % HULLS.length];
  const target = HULLS[Math.floor(zr() * HULLS.length)];
  const source = { x: (zr() - 0.5) * 800, y: zr() * 30, z: (zr() - 0.5) * 800 };
  const at = i % 50 === 0 ? { ...source } : { x: source.x + (zr() - 0.5) * 600, y: zr() * 30, z: source.z + (zr() - 0.5) * 600 };
  geometry.push({ source, at, dims: target.dims, eyeHeightM: shooter.dims.heightM * EYE_FRAC });
}
function zoneMismatches(oracleRules) {
  let count = 0;
  let first = null;
  for (const difficulty of ['easy', 'normal', 'hard', undefined]) {
    const want = oracleRules.zones(difficulty);
    const got = zoneExports.zones(difficulty);
    if (JSON.stringify(want) !== JSON.stringify(got)) { count++; first ??= { difficulty, want, got }; }
    for (const g of geometry) {
      for (const [heightFraction, lateralFraction] of want) {
        const a = oracleRules.reading(g.source, g.at, g.dims, g.eyeHeightM, heightFraction, lateralFraction);
        const b = zoneExports.reading(g.source, g.at, g.dims, g.eyeHeightM, heightFraction, lateralFraction);
        if (a.some((v, k) => !Object.is(v, b[k]))) { count++; first ??= { heightFraction, lateralFraction, a, b }; }
      }
    }
  }
  return { count, first };
}
const zonesExtracted = zoneMismatches(zoneOracle());
assert.equal(zonesExtracted.count, 0, `the extracted zone set and geometry match the inline code: ${JSON.stringify(zonesExtracted.first)}`);
assert.deepEqual(probeZoneSet('normal'), [[0.48, 0], [0.28, 0]], 'the range reads the normal set: centre mass and the lower glacis');
const zoneControl = zoneMismatches(zoneOracle({ lowerGlacis: 0.29 }));
assert.ok(zoneControl.count > 0, 'control: a lower-glacis zone moved to 0.29 must disagree with the inline code');
const sideControl = zoneMismatches(zoneOracle({ lateralSign: 1 }));
assert.ok(sideControl.count > 0, 'control: a lateral axis turned the other way must disagree with the inline code');

console.log(`aiProbeSlot.selftest: ${geometry.length} hull poses x every zone of every set read the same through the extracted `
  + `zone code (controls: lower glacis 0.29 caught on ${zoneControl.count}, lateral axis reversed on ${sideControl.count}); `
  + `${cases.length} probe passes, extracted rules = inline code on all; `
  + `controls caught: slot step 0.09 on ${slotStepControl.count}, HE worth 79 hp on ${heWorthControl.count}`);
