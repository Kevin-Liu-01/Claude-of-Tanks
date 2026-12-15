// range-aim-285: the balance range lays its guns. Until 285 every range input held the lay (aimLocked), so each tank
// fired at its rest pitch and struck the target near its own trunnion height whatever the aim point said. On a fixed
// pair and seed, each shooter's struck height must sit on the range's aim point, well below its own trunnion; the
// control holds the guns (holdGun, the old range) and must miss that mark.
// tier-pass-285 (Kevin 12-14, "Add shell drop now"): the range lays for its round's drop, as the bots do. A slow round
// (the Centurion AVRE's 165 mm HE, ~1 m of drop at 120 m) must strike within 0.15 m of the aim point over the six
// scenario seeds; the control lays straight at the aim point (layForDrop: false) and must strike at least 0.4 m low.
import assert from 'node:assert/strict';
import { rangeAimHeight, runBalanceDuel } from './balanceSimulation.ts';
import { TANK_SPECS } from './specs.ts';

const PAIR = { aId: 'c1_ariete', bId: 'm1a1_abrams_hc', seed: 101 };
const ON_AIM_M = 0.3;
const UNDER_TRUNNION_M = 0.4;

const trunnionM = (id) => {
  const armor = TANK_SPECS[id].armor;
  return armor?.turretPivot && armor.gunPivot ? armor.turretPivot[1] + armor.gunPivot[1] : TANK_SPECS[id].dims.heightM * 0.85;
};
const median = (values) => {
  const sorted = [...values].sort((x, y) => x - y);
  return sorted[Math.floor(sorted.length / 2)];
};

/** Each shooter's median struck height (m above the target's hull origin) over both range ends. */
function strikeHeights(options) {
  const heights = { [PAIR.aId]: [], [PAIR.bId]: [] };
  for (const swapSides of [false, true]) {
    runBalanceDuel({ ...PAIR, swapSides, ...options, onShellHit: (hit, shooter, target) => {
      if (target && shooter && target !== shooter) heights[shooter.specId].push(hit.pos[1] - target.state.pos.y);
    } });
  }
  return heights;
}

function verdict(heights) {
  const rows = [[PAIR.aId, PAIR.bId], [PAIR.bId, PAIR.aId]].map(([shooter, target]) => {
    const struckM = median(heights[shooter]);
    const aimM = rangeAimHeight(TANK_SPECS[target]);
    return { shooter, n: heights[shooter].length, struckM, aimM, trunnionM: trunnionM(shooter),
      pass: heights[shooter].length >= 3 && Math.abs(struckM - aimM) <= ON_AIM_M && struckM < trunnionM(shooter) - UNDER_TRUNNION_M };
  });
  return { pass: rows.every((row) => row.pass), rows };
}

const laid = verdict(strikeHeights({}));
assert.ok(laid.pass, `the range lays its guns on the aim point: ${JSON.stringify(laid.rows)}`);

const held = verdict(strikeHeights({ holdGun: true }));
assert.ok(!held.pass, `control: a held gun strikes near its trunnion, not the aim point: ${JSON.stringify(held.rows)}`);

const SLOW = { aId: 'centurion5_avre', bId: 'cv90105_tml' };
const SLOW_SEEDS = [101, 211, 307, 401, 503, 601];
const ON_DROP_AIM_M = 0.15;
const UNDER_DROP_AIM_M = 0.4;
function slowStrikeM(layForDrop) {
  const heights = [];
  for (const seed of SLOW_SEEDS) {
    for (const swapSides of [false, true]) {
      runBalanceDuel({ ...SLOW, seed, swapSides, layForDrop, onShellHit: (hit, shooter, target) => {
        if (target && shooter?.specId === SLOW.aId && target !== shooter) heights.push(hit.pos[1] - target.state.pos.y);
      } });
    }
  }
  return { n: heights.length, struckM: median(heights) };
}
const slowAimM = rangeAimHeight(TANK_SPECS[SLOW.bId]);
const dropLaid = slowStrikeM(true);
assert.ok(dropLaid.n >= 12 && Math.abs(dropLaid.struckM - slowAimM) <= ON_DROP_AIM_M,
  `a slow round laid for drop strikes the aim point: ${JSON.stringify({ ...dropLaid, aimM: slowAimM })}`);
const plainLaid = slowStrikeM(false);
assert.ok(plainLaid.n >= 12 && slowAimM - plainLaid.struckM >= UNDER_DROP_AIM_M,
  `control: a slow round laid straight at the aim point drops below it: ${JSON.stringify({ ...plainLaid, aimM: slowAimM })}`);

const first = runBalanceDuel({ ...PAIR });
assert.deepEqual(runBalanceDuel({ ...PAIR }), first, 'a laid duel reproduces exactly');

const fmt = (v) => v.rows.map((r) => `${r.shooter} ${r.struckM.toFixed(2)} m (aim ${r.aimM.toFixed(2)}, trunnion ${r.trunnionM.toFixed(2)})`).join('; ');
console.log(`balanceRangeLay.selftest: laid ${fmt(laid)}; held control ${fmt(held)}; ${SLOW.aId} aim ${slowAimM.toFixed(2)} m, `
  + `laid for drop ${dropLaid.struckM.toFixed(2)} m (n ${dropLaid.n}), plain-laid control ${plainLaid.struckM.toFixed(2)} m (n ${plainLaid.n})`);
