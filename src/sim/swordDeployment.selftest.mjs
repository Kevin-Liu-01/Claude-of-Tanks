// swordDeployment.selftest — Sword Tanks deploys close (sword-tanks-281; Main's ruling 2, 2026-12-02: "a mode-level spawn
// rule, deployments ~200 m apart chosen from each map's own safe spawn ground, not map edits"). Registered before the
// rule was written: on every map the mode's deployment (sim/matchPlacement.ts through MatchRuleset.deploymentGapM)
//   - stands the two sides' centres SWORD_GAP_M apart within GAP_TOLERANCE_M (the maps' own deployments stand 300-900 m
//     apart: the control, measured on the same maps for Standard);
//   - keeps every slot to the spawn receipts' law (sim/deployment.selftest.mjs): dry, firm, level ground for the fleet's
//     largest hull, no obstacle in the slot, the slot spacing apart, the sides 180-degree rotations within 0.5 m with
//     opposite facings, and the largest and smallest hull seated on every slot as is;
//   - for the seats a Sword Tanks battle fills at most (seven a side: the rooms' largest symmetric side).
// The bots meeting within about 15 s on four seeds is server/swordBots.selftest.mjs's (firstMeetS).
import assert from 'node:assert/strict';
import '../vehicles/tankFactory.ts';
import { ALL_TANK_IDS, getSpec } from '../vehicles/specs.ts';
import { MAP_IDS } from '../world/maps/index.ts';
import { PLAYABLE_HALF_EXTENT_M } from '../world/battlefieldBounds.ts';
import { collisionFootprintContainsPoint } from '../world/collision.ts';
import { createDedicatedWorldCollision } from '../../server/dedicatedWorldCollision.ts';
import { createMatchPlacement, matchPlacementAnchors, placementTankRadius, placementTerrainSafe } from './matchPlacement.ts';
import { DEPLOYMENT_SLOT_RADIUS_M, DEPLOYMENT_SLOT_SPACING_M } from './deployment.ts';
import { matchRulesetFor } from './matchRuleset.ts';

const SWORD_GAP_M = 200;
const GAP_TOLERANCE_M = 40;
const SEATS = 7;
const SLOT = { radius: DEPLOYMENT_SLOT_RADIUS_M, relief: 2, normalY: 0.9, halfExtent: PLAYABLE_HALF_EXTENT_M };
const r1 = (value) => Math.round(value * 10) / 10;
assert.equal(matchRulesetFor('sword_tanks').deploymentGapM, SWORD_GAP_M, 'the mode\'s rule: deployments 200 m apart');
assert.equal(matchRulesetFor('standard').deploymentGapM ?? null, null, 'Standard keeps the maps\' own');

const radii = ALL_TANK_IDS.map((id) => placementTankRadius(getSpec(id)));
const bigSpec = ALL_TANK_IDS[radii.indexOf(Math.max(...radii))], smallSpec = ALL_TANK_IDS[radii.indexOf(Math.min(...radii))];
const report = [];
let widestStandard = 0;
for (const mapId of MAP_IDS) {
  const world = createDedicatedWorldCollision(mapId), field = world.heightField;
  const placementFor = (mode) => createMatchPlacement({ mapId, heightField: field, obstacles: world.getObstacles(),
    queryObstacles: world.queryObstacles, anchors: matchPlacementAnchors(field._layout.spawns), mode });
  const sword = placementFor('sword_tanks'), standard = placementFor('standard');
  const apart = (placement) => {
    const a = placement.deploymentCenter('alpha', SEATS), b = placement.deploymentCenter('bravo', SEATS);
    return Math.hypot(a.x - b.x, a.z - b.z);
  };
  const gap = apart(sword), control = apart(standard);
  widestStandard = Math.max(widestStandard, control);
  assert.ok(Math.abs(gap - SWORD_GAP_M) <= GAP_TOLERANCE_M,
    `${mapId}: the sides' centres stand ${SWORD_GAP_M} ± ${GAP_TOLERANCE_M} m apart (${r1(gap)} m; the map's own ${r1(control)} m)`);
  const pivot = sword.deployment().frame.pivot;
  for (let k = 0; k < SEATS; k++) {
    const pair = sword.deployment().pair(k), a = pair.alpha, b = pair.bravo;
    const rotation = Math.hypot(a.x + b.x - 2 * pivot.x, a.z + b.z - 2 * pivot.z);
    assert.ok(pair.symmetric && rotation <= 0.5, `${mapId} slot ${k}: the sides are rotations within 0.5 m (${r1(rotation)} m)`);
    assert.ok(Math.abs(Math.cos(a.yaw - b.yaw) + 1) < 1e-9, `${mapId} slot ${k}: opposite facings`);
    for (const [team, slot] of [['alpha', a], ['bravo', b]]) {
      const label = `${mapId} ${team} slot ${k}`;
      assert.ok(placementTerrainSafe(field, slot, SLOT), `${label}: dry, firm, level ground for the largest hull`);
      for (const obstacle of world.queryObstacles(slot.x - 8, slot.z - 8, slot.x + 8, slot.z + 8, [])) {
        if (obstacle.crushed || obstacle.dead) continue;
        const floor = field.getHeightAt(slot.x, slot.z);
        if (obstacle.max[1] < floor - 0.5 || obstacle.min[1] > floor + 5) continue;
        assert.ok(!collisionFootprintContainsPoint(obstacle, slot.x, slot.z, DEPLOYMENT_SLOT_RADIUS_M), `${label}: no obstacle in the slot (${obstacle.kind})`);
      }
      for (let j = 0; j < k; j++) {
        const other = sword.deployment().pair(j)[team];
        assert.ok(Math.hypot(slot.x - other.x, slot.z - other.z) >= DEPLOYMENT_SLOT_SPACING_M - 1e-6, `${label}: no overlap with slot ${j}`);
      }
    }
  }
  for (const spec of [bigSpec, smallSpec]) {
    const seat = placementFor('sword_tanks');
    for (let k = 0; k < SEATS; k++) for (const team of ['alpha', 'bravo']) {
      const slot = seat.deploymentSlot(team, k), placed = seat.spawn(slot, `${team}-${k}`, placementTankRadius(getSpec(spec)));
      assert.ok(placed.x === slot.x && placed.z === slot.z && placed.yaw === slot.yaw, `${mapId} ${team} slot ${k}: ${spec} seats on its slot`);
    }
  }
  report.push(`${mapId} ${r1(gap)} (own ${r1(control)})`);
  world.release?.();
}
assert.ok(widestStandard > SWORD_GAP_M + GAP_TOLERANCE_M, `control: the maps' own deployments stand further apart (widest ${r1(widestStandard)} m)`);
console.log(`swordDeployment.selftest: ${MAP_IDS.length} maps, Sword Tanks' sides ${SWORD_GAP_M} ± ${GAP_TOLERANCE_M} m apart on the spawn receipts' ground, `
  + `${SEATS} slots a side symmetric, clear, spaced and seated as is for ${bigSpec} and ${smallSpec}; centres apart (m):\n  ${report.join('\n  ')}`);
