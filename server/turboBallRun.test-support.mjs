// turboBallRun.test-support — where a Turbo Ball receipt sets its ball and its runner, one copy for
// server/botObjectives.selftest.mjs and src/sim/botTurboSpin.selftest.mjs (bot-turbo-anatomy-282, Main's ruling Q2 of
// 2026-12-02). Copyright (c) 2026 Kevin B. Liu.
//
// The ball `fromM` before a goal on the kick-off's line, the runner RUNNER_BEHIND_M behind it on that line facing the goal.
// Both receipts placed the runner from the height field alone, and a spot placed that way can start inside a world
// collider: desert->bravo's hull stood in an earthwork 22-23.4 m behind the ball, so its runner was pushed out and unstuck
// at tick ~10, lost the line-up and went round the ball, and the receipt judged that recovery instead of the run it was
// written for. The runner now steps back along the line, RUNNER_STEP_M at a time, to the first spot where its hull's
// footprint (its length and width, with the bots' lane margin) overlaps no world solid, read with the bots' own clearance
// ray (game/ai.ts solidAhead: rayCollisionClearanceEntry2; crushable, crushed and bridge records skipped). The lane on to
// the ball is the run's own: a building or a berm across it is driven round or over, as on 7 of the sweep's lines (a lane
// probe to the ball finds no clear spot within 60 m on them). A line with no clear spot to RUNNER_MAX_BEHIND_M keeps the
// 22 m spot and says so (`clear: false`): the run is still played.
import { rayCollisionClearanceEntry2 } from '../src/world/collision.ts';

export const RUNNER_BEHIND_M = 22;
export const RUNNER_STEP_M = 2;
export const RUNNER_MAX_BEHIND_M = 60;
/** The bots' own lane margin past the hull's half width (game/ai.ts solidAhead). */
const LANE_MARGIN_M = 0.25;

/**
 * The first world solid a hull `halfWidthM` wide and `halfLengthM` long, centred on (x, z) and heading along the unit
 * (fx, fz), stands in (its footprint from tail to nose, with the bots' lane margin), else null.
 */
export function hullFootprintBlocker(world, x, z, fx, fz, halfWidthM, halfLengthM) {
  const sx = x - fx * halfLengthM, sz = z - fz * halfLengthM, tx = x + fx * halfLengthM, tz = z + fz * halfLengthM;
  const reach = 2 * halfLengthM, margin = halfWidthM + LANE_MARGIN_M;
  const minX = Math.min(sx, tx) - margin, minZ = Math.min(sz, tz) - margin;
  const maxX = Math.max(sx, tx) + margin, maxZ = Math.max(sz, tz) + margin;
  for (const record of world.queryObstacles(minX, minZ, maxX, maxZ, [])) {
    if (record.crushed || record.crushable || record.kind === 'bridge') continue;
    if (rayCollisionClearanceEntry2(record, sx, sz, fx, fz, reach, margin) != null) return record;
  }
  return null;
}

/**
 * Sets the ball `fromM` before `goalTeam`'s goal and the entity `runner` behind it on the first clear spot (above), facing
 * the goal, and moves `opponent` 75 m aside. Returns the goal, the line, how far behind the ball the runner stands, whether
 * that spot is clear, and the spots it stepped past with what blocked each.
 */
export function placeTurboBallRun(match, world, goalTeam, fromM) {
  const { ball, goals } = match.modeController.state, goal = goals.find((g) => g.team === goalTeam);
  const dx = goal.x - ball.x, dz = goal.z - ball.z, length = Math.hypot(dx, dz), nx = dx / length, nz = dz / length;
  ball.x = goal.x - nx * fromM; ball.z = goal.z - nz * fromM;
  ball.y = match.heightField.getHeightAt(ball.x, ball.z) + 2.2;
  const bot = match.entityById.get('runner');
  const halfWidthM = bot.spec.dims.widthM * 0.5;
  const halfLengthM = (bot.spec.dims.hullLengthM ?? bot.spec.dims.lengthM) * 0.5;
  const blocked = [];
  let behindM = RUNNER_BEHIND_M, clear = false;
  for (let m = RUNNER_BEHIND_M; m <= RUNNER_MAX_BEHIND_M; m += RUNNER_STEP_M) {
    const blocker = hullFootprintBlocker(world, ball.x - nx * m, ball.z - nz * m, nx, nz, halfWidthM, halfLengthM);
    if (!blocker) { behindM = m; clear = true; break; }
    blocked.push({ behindM: m, blocker: blocker.kind ?? blocker.id ?? 'solid' });
  }
  const x = ball.x - nx * behindM, z = ball.z - nz * behindM;
  bot.state.pos.set(x, match.heightField.getHeightAt(x, z), z);
  bot.state.yaw = Math.atan2(nx, nz);
  // a passive opponent watches from outside the goal mouth
  const opponent = match.entityById.get('opponent');
  opponent.state.pos.x += 75;
  opponent.state.pos.y = match.heightField.getHeightAt(opponent.state.pos.x, opponent.state.pos.z);
  return { ball, goal, nx, nz, behindM, clear, blocked };
}
