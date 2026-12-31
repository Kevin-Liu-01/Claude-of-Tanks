/** Deterministic construction/event-time placement. No renderer, fleet or RNG owner. */
import { collisionFootprintContainsPoint, type CollisionRecord, type ObstacleQuery } from '../world/collision.ts';
import { MATCH_OBJECTIVE_LAYOUTS, MATCH_MODE_ARENA_HALF_EXTENT_M } from './matchObjectiveLayouts.ts';
import { PLAYABLE_HALF_EXTENT_M } from '../world/battlefieldBounds.ts';
import { createObjectiveAccess, type ObjectiveAccess } from './matchPlacementAccess.ts';
import { CLIFF_GRADE } from './terrainMobility.ts';
import type { BotNavigationGrid } from './botRoutePlanner.ts';
import {
  closeFrame, createDeployment, deploymentFrame, DEPLOYMENT_CLEARED_SLOTS, DEPLOYMENT_LATTICE_M, DEPLOYMENT_SLOT_RADIUS_M,
  DEPLOYMENT_SLOT_SPACING_M, type Deployment, type DeploymentCheck, type DeploymentFrame, type DeploymentPoint,
  type DeploymentSlot, type DeploymentSpawns, type DeploymentTeam,
} from './deployment.ts';

import * as detMath from './detMath.ts';
import { deploymentGapFor, objectivePlacementFor, rulesetKeepsMarkFacing } from './matchRuleset.ts';
export interface PlacementPoint { x: number; z: number }
interface PlacementSpawn extends PlacementPoint { yaw: number }
export interface PlacementTerrain {
  getHeightAt(x: number, z: number): number;
  getNormalAt?(x: number, z: number): { y: number };
  getWaterMaskAt?(x: number, z: number): number;
  getGroundType?(x: number, z: number): string;
  size?: number;
  navigationWaterPolicy?: 'avoid-liquid';
  /** Round 61: the bridge decks the dry-route proof crosses on (sim/bridgeDeckNavigation.ts). */
  readonly bridgeDecks?: readonly import('./bridgeDeckNavigation.ts').NavigationBridgeDeck[];
}
export interface PlacementAnchors {
  alpha: PlacementSpawn; bravo: PlacementSpawn;
  deployments?: { alpha: readonly PlacementPoint[]; bravo: readonly PlacementPoint[] };
}
interface Reservation extends PlacementPoint { radius: number; key: string }
/** A hull's reservation moved by a respawn (MatchPlacement.captureRespawns). */
export type PlacedRespawn = [key: string, x: number, z: number];
/**
 * A hull the search keeps clear of: its disc plus a metre, or `clearM` from its centre when set (a live enemy a respawn
 * keeps its safe radius from: the ruleset's respawnSafeM, sim/matchModes.ts reviveAtSpawn).
 */
interface OccupiedPlacement extends PlacementPoint { radius: number; clearM?: number }
interface PlacementWorld {
  heightField: PlacementTerrain;
  obstacles: readonly CollisionRecord[];
  queryObstacles?: ObstacleQuery | null;
}
interface PlacementOptions extends PlacementWorld {
  anchors: PlacementAnchors; mode: string; mapId?: string; assaultLines?: readonly (PlacementPoint | null)[] | null;
  /**
   * The span along the axis the mode's own objectives stand apart (gameplay-modes-228 round 3: the ruleset's CTF
   * flagPitch.baseAxisM and Turbo Ball ball.goalAxisM; null or absent keeps them on the bases reserved at the anchors).
   * Each is reserved through the same objective search as the bases (dry, firm, level, clear of solids, reachable by a
   * dry route from both deployments), so the point the mode controller uses is the point this placement proved.
   */
  objectiveAxisM?: number | null;
  /**
   * (battle-spikes-253) The world's objective access built once for several modes' placements on the same world, ground,
   * solids and anchors (world/scenery.ts fieldWorksKeepOut: it built the same navigation grid and floods for each of four
   * modes, 170-250 ms a mode on a phone in the Garage's background build); read only, so every mode places as with its own.
   */
  objectiveAccess?: ObjectiveAccess | null;
}
/** `facing`: a spawn's heading (yaw); its hull then also needs open ground ahead (spawnFacing). */
interface Footprint { radius: number; relief: number; normalY: number; solidOnly?: boolean; halfExtent?: number; facing?: number }
const SPAWN_NORMAL_Y = .90;
/**
 * A spawn faces open ground (spawns-234; the owner: "fix spawn points for all maps annd game modes too"): the hull's lane
 * from 2 m past its disc to 12 m past it, sampled every 2 m, holds no live solid record in the hull's body band (a 1.8 m
 * disc, 0.3-3 m over the ground there) and no stretch rising or falling steeper than CLIFF_GRADE (the wall the movement
 * stops against and the routes never cross: terrainMobility.ts). A heading
 * that fails turns by these steps (radians, nearest first) toward one that holds, so the hull still faces its front;
 * when none holds the point is refused and the search moves on. Crushable records (fences, cars, hedges) do not close
 * the lane: the hull drives through them.
 */
const SPAWN_LANE_M = 12, SPAWN_LANE_STEP_M = 2, SPAWN_LANE_HALF_M = 1.8;
const SPAWN_TURNS = [0, 15, -15, 30, -30, 45, -45, 60, -60].map((deg) => deg * Math.PI / 180);
const OBJECTIVE_NORMAL_Y = .94;
const SEARCH_RADII = [8, 16, 24, 32, 48, 64, 80, 104, 128, 160, 200, 248, 304, 368];
/** An axis objective moves at most this far across the axis (or inward) before the ring search takes over. */
const OBJECTIVE_SPAN_SHIFT_M = 160;

/** Uses ALL authored pads, never the selected roster or relocated vehicles. */
export function matchPlacementAnchors(spawns: {
  player: PlacementPoint & { yaw?: number };
  enemies: readonly (PlacementPoint & { yaw?: number })[];
}): PlacementAnchors {
  const alpha = { ...spawns.player, yaw: spawns.player.yaw ?? 0 };
  if (!spawns.enemies.length) return { alpha, bravo: { x: alpha.x, z: alpha.z + 300, yaw: Math.PI } };
  let x = 0, z = 0;
  for (const point of spawns.enemies) { x += point.x; z += point.z; }
  x /= spawns.enemies.length; z /= spawns.enemies.length;
  return { alpha, bravo: { x, z, yaw: detMath.atan2(alpha.x - x, alpha.z - z) },
    deployments: { alpha: [alpha], bravo: spawns.enemies } };
}

/** The authored pads a placement's anchors carry (matchPlacementAnchors keeps the enemy pads as bravo's deployments). */
function deploymentSpawnsOf(anchors: PlacementAnchors): DeploymentSpawns {
  const pads = anchors.deployments?.bravo;
  return { player: anchors.alpha, enemies: pads && pads.length ? pads : [anchors.bravo] };
}

/** A deployment slot's ground: the spawn footprint at the fleet's largest placement radius, whole inside the playable square. */
const SLOT_FOOTPRINT: Footprint = { radius: DEPLOYMENT_SLOT_RADIUS_M, relief: 2, normalY: SPAWN_NORMAL_Y, halfExtent: PLAYABLE_HALF_EXTENT_M };

/** How much wider than the slot's disc a close deployment's clearance query reaches (a record's footprint may reach past
 *  its box: the spawn receipts query 8 m round a 6 m disc). */
const CLOSE_SLOT_QUERY_PAD_M = 2;
/** How much nearer the middle line, and further from it, than its side's anchor a close deployment's slot may stand (m). */
const CLOSE_INWARD_M = 25;
const CLOSE_OUTWARD_M = 25;
/** A close deployment's sideways bound (m from its pivot across the axis), its candidates' gaps (the rule's, then this
 *  less and more) and pivot shifts across the axis (m), and the seats each candidate must stand symmetric (seven a side). */
const CLOSE_LATERAL_M = 100;
const CLOSE_GAP_STEP_M = 15;
const CLOSE_SHIFTS_M = Object.freeze([0, 40, -40, 80, -80, 120, -120]);
const CLOSE_SYMMETRIC_SEATS = 7;
/** A close deployment's dense slot ground: the slot footprint's disc on a CLOSE_DENSE_M lattice and its rim every
 *  CLOSE_DENSE_M, every sample sound at the spawn law's slope, the relief across them under CLOSE_DENSE_RELIEF_M (the
 *  slot's 2 m, less a margin for what falls between): any hull up to the slot's radius then seats where its samples fall. */
const CLOSE_DENSE_M = 0.5;
const CLOSE_DENSE_RELIEF_M = 1.9;
/** ... and its dense lane: the slot's heading read every CLOSE_LANE_STEP_M from its centre to the largest hull's lane end,
 *  each disc half a step wider than the spawn lane's, so every hull's own lane samples (spawnFacing: from its radius plus
 *  2 m, every 2 m) fall inside it (Urban's alpha slot 3 passed the slot's lane and turned the Challenger 3 TD 30 degrees). */
const CLOSE_LANE_STEP_M = 0.25;
function denseSlotGround(field: PlacementTerrain, point: PlacementPoint): boolean {
  const r = DEPLOYMENT_SLOT_RADIUS_M;
  let low = Infinity, high = -Infinity;
  const sample = (x: number, z: number): boolean => {
    if (!safeTerrainPoint(field, x, z, SPAWN_NORMAL_Y)) return false;
    const y = field.getHeightAt(x, z);
    if (y < low) low = y;
    if (y > high) high = y;
    return high - low <= CLOSE_DENSE_RELIEF_M;
  };
  for (let dz = -r; dz <= r + 1e-9; dz += CLOSE_DENSE_M) {
    for (let dx = -r; dx <= r + 1e-9; dx += CLOSE_DENSE_M) {
      if (dx * dx + dz * dz > r * r + 1e-9) continue;
      if (!sample(point.x + dx, point.z + dz)) return false;
    }
  }
  const count = Math.ceil(2 * Math.PI * r / CLOSE_DENSE_M);
  for (let i = 0; i < count; i++) {
    const angle = i / count * Math.PI * 2;
    if (!sample(point.x + detMath.sin(angle) * r, point.z + detMath.cos(angle) * r)) return false;
  }
  return true;
}

/** A slot's lane starts past the fleet's narrowest hull (placementTankRadius's 3.5 m floor). */
const SLOT_LANE_FROM_M = 3.5 + SPAWN_LANE_STEP_M;

/** Own half by the placement's rule: a slot stands its radius and 16 m off the middle line, on its side. */
function deploymentSideCheck(frame: DeploymentFrame): (team: DeploymentTeam, point: PlacementPoint) => boolean {
  const { pivot, forward } = frame;
  return (team, point) => {
    // forward points from bravo's anchor toward alpha's: alpha stands on the positive side
    const toward = (point.x - pivot.x) * forward.x + (point.z - pivot.z) * forward.z;
    return (team === 'alpha' ? toward : -toward) >= SLOT_FOOTPRINT.radius + 16;
  };
}

function spacedFrom(point: PlacementPoint, held: readonly PlacementPoint[]): boolean {
  for (const other of held) if (detMath.hypot(point.x - other.x, point.z - other.z) < DEPLOYMENT_SLOT_SPACING_M - 1e-6) return false;
  return true;
}

/** The ground a deployment's slots are judged on: the height field's ground reads, nothing of the world on it. */
type DeploymentGround = Pick<PlacementTerrain, 'getHeightAt' | 'getNormalAt' | 'getWaterMaskAt' | 'getGroundType' | 'size'>;

interface GroundStage { deployment: Deployment; ground: SlotGround }
type SlotGround = (team: DeploymentTeam, point: PlacementPoint) => boolean;
const terrainDeployments = new WeakMap<object, Map<string, GroundStage>>();
const clearingsByDeployment = new WeakMap<Deployment, readonly PlacementPoint[]>();

/** The slot footprint's samples in placementTerrainSafe's own arithmetic: the 2 m disc lattice, then the boundary. */
const SLOT_LATTICE: readonly (readonly [number, number])[] = (() => {
  const r = DEPLOYMENT_SLOT_RADIUS_M, out: [number, number][] = [];
  for (let dz = -r; dz <= r; dz += 2) for (let dx = -r; dx <= r; dx += 2) if (dx * dx + dz * dz <= r * r) out.push([dx, dz]);
  return out;
})();
const SLOT_BOUNDARY: readonly (readonly [number, number])[] = (() => {
  const r = DEPLOYMENT_SLOT_RADIUS_M, count = Math.max(16, Math.ceil(2 * Math.PI * r / 2)), out: [number, number][] = [];
  for (let i = 0; i < count; i++) { const angle = i / count * Math.PI * 2; out.push([detMath.sin(angle) * r, detMath.cos(angle) * r]); }
  return out;
})();

/**
 * The slot footprint's ground test: placementTerrainSafe's law at SLOT_FOOTPRINT (inside the map; every lattice and
 * boundary sample finite, dry, firm and under the spawn slope; the relief under 2 m), with each side's lattice samples
 * cached. The joint search seats its moved candidates on a side's 2 m lattice (alpha's: the world's; bravo's: its
 * rotation about the pivot), so the footprints one search tries share their reads, and the cheap reads (height, water,
 * ground) decide before the slope, which costs four height reads a sample. An off-lattice point (an authored pad) reads
 * directly. The deployment receipt holds it equal to placementTerrainSafe on lattice and off-lattice points.
 */
function createSlotGround(field: DeploymentGround, pivot: DeploymentPoint): SlotGround {
  const terrain = field as PlacementTerrain;
  const edge = placementLimit(terrain, SLOT_FOOTPRINT), normalY = SLOT_FOOTPRINT.normalY, relief = SLOT_FOOTPRINT.relief;
  const level = (x: number, z: number): number => {
    const y = terrain.getHeightAt(x, z);
    if (!Number.isFinite(y) || (terrain.getWaterMaskAt?.(x, z) ?? 0) > .05 || terrain.getGroundType?.(x, z) === 'soft') return NaN;
    return y;
  };
  const gentle = (x: number, z: number): boolean => {
    if (terrain.getNormalAt) return terrain.getNormalAt(x, z).y >= normalY;
    const dx = (terrain.getHeightAt(x + 1, z) - terrain.getHeightAt(x - 1, z)) * .5;
    const dz = (terrain.getHeightAt(x, z + 1) - terrain.getHeightAt(x, z - 1)) * .5;
    return 1 / detMath.hypot(dx, dz, 1) >= normalY;
  };
  const levels = { alpha: new Map<number, number>(), bravo: new Map<number, number>() };
  const slopes = { alpha: new Map<number, boolean>(), bravo: new Map<number, boolean>() };
  const step = DEPLOYMENT_LATTICE_M;
  /** The point's node on the side's lattice (bravo's lattice is alpha's rotated about the pivot), or null when off it. */
  const nodeOf = (team: DeploymentTeam, point: PlacementPoint): [number, number] | null => {
    const u = team === 'alpha' ? point.x : 2 * pivot.x - point.x, v = team === 'alpha' ? point.z : 2 * pivot.z - point.z;
    const gx = Math.round(u / step), gz = Math.round(v / step);
    return Math.abs(u - gx * step) < 1e-6 && Math.abs(v - gz * step) < 1e-6 ? [gx, gz] : null;
  };
  const sign = { alpha: 1, bravo: -1 };
  return (team, point) => {
    if (!Number.isFinite(point.x + point.z) || Math.abs(point.x) > edge || Math.abs(point.z) > edge) return false;
    const node = nodeOf(team, point), s = sign[team];
    const key = (dx: number, dz: number) => node ? (node[0] + s * dx / step + 4096) * 8192 + (node[1] + s * dz / step + 4096) : 0;
    let low = Infinity, high = -Infinity;
    for (const [dx, dz] of SLOT_LATTICE) {
      let y: number | undefined;
      if (node) {
        const k = key(dx, dz);
        y = levels[team].get(k);
        if (y === undefined) levels[team].set(k, y = level(point.x + dx, point.z + dz));
      } else y = level(point.x + dx, point.z + dz);
      if (Number.isNaN(y)) return false;
      if (y < low) low = y;
      if (y > high) high = y;
      if (high - low > relief) return false;
    }
    for (const [dx, dz] of SLOT_BOUNDARY) {
      const y = level(point.x + dx, point.z + dz);
      if (Number.isNaN(y)) return false;
      if (y < low) low = y;
      if (y > high) high = y;
      if (high - low > relief) return false;
    }
    for (const [dx, dz] of SLOT_LATTICE) {
      let ok: boolean | undefined;
      if (node) {
        const k = key(dx, dz);
        ok = slopes[team].get(k);
        if (ok === undefined) slopes[team].set(k, ok = gentle(point.x + dx, point.z + dz));
      } else ok = gentle(point.x + dx, point.z + dz);
      if (!ok) return false;
    }
    for (const [dx, dz] of SLOT_BOUNDARY) if (!gentle(point.x + dx, point.z + dz)) return false;
    return true;
  };
}

/**
 * The deployment's ground stage (sim/deployment.ts): both sides' slots moved, jointly and symmetrically, onto ground a
 * slot's footprint holds (dry, firm, under 2 m of relief, inside the map, on its own half, the slot spacing apart).
 * It reads only the height field, so the world dressing keeps its clearings round these slots before any prop stands,
 * and the match stage (createMatchPlacement) starts from them. Memoized per field and authored spawns.
 */
export function terrainDeployment(field: DeploymentGround, spawns: DeploymentSpawns): Deployment {
  return groundStage(field, spawns).deployment;
}

/** The ground stage's cached slot test (the deployment receipt holds it equal to placementTerrainSafe at the slot). */
export function deploymentGroundSafe(field: DeploymentGround, spawns: DeploymentSpawns, team: DeploymentTeam,
  point: PlacementPoint): boolean {
  return groundStage(field, spawns).ground(team, point);
}

function groundStage(field: DeploymentGround, spawns: DeploymentSpawns): GroundStage {
  let byField = terrainDeployments.get(field);
  if (!byField) terrainDeployments.set(field, byField = new Map());
  const key = JSON.stringify([spawns.player.x, spawns.player.z, ...spawns.enemies.flatMap((pad) => [pad.x, pad.z])]);
  let stage = byField.get(key);
  if (!stage) {
    const frame = deploymentFrame(spawns), onSide = deploymentSideCheck(frame), ground = createSlotGround(field, frame.pivot);
    const check: DeploymentCheck = (team, point, held) => onSide(team, point) && spacedFrom(point, held) && ground(team, point);
    byField.set(key, stage = { deployment: createDeployment(frame, check), ground });
  }
  return stage;
}

/**
 * The deployment's own spawn clearings: both sides' ground-stage slots up to the 14 v 14 preset. The world dressing keeps
 * the authored pads' clearings with its own rules; round these slots it leaves out what its seeded passes would stand
 * there AFTER their draws — the trees within 26 m (vegetation.ts excludeVegetation), the understorey (its admission) and
 * snags (their hash), the scatter destructibles within 20 m + r (props.ts addDestructible's veto), the boulders within
 * 16 m (tryRock) and the rock-field formations (scenery.ts) — so everything outside them stays exactly where it was.
 * `spawns` defaults to the field's own layout.
 */
export function deploymentClearings(field: DeploymentGround & { _layout?: { spawns?: DeploymentSpawns } },
  spawns: DeploymentSpawns | undefined = field._layout?.spawns): readonly PlacementPoint[] {
  if (!spawns) throw new TypeError('deployment clearings need the authored spawns');
  if (!spawns.enemies?.length) return [];
  const deployment = terrainDeployment(field, spawns);
  const cached = clearingsByDeployment.get(deployment);
  if (cached) return cached;
  const points: PlacementPoint[] = [];
  for (const team of ['alpha', 'bravo'] as const) {
    for (const slot of deployment.slots(team, DEPLOYMENT_CLEARED_SLOTS)) points.push(Object.freeze({ x: slot.x, z: slot.z }));
  }
  const frozen = Object.freeze(points);
  clearingsByDeployment.set(deployment, frozen);
  return frozen;
}

function safeTerrainPoint(field: PlacementTerrain, x: number, z: number, normalY: number): boolean {
  if (!Number.isFinite(field.getHeightAt(x, z))) return false;
  if ((field.getWaterMaskAt?.(x, z) ?? 0) > .05) return false;
  if (field.getGroundType?.(x, z) === 'soft') return false;
  if (field.getNormalAt) return field.getNormalAt(x, z).y >= normalY;
  const dx = (field.getHeightAt(x + 1, z) - field.getHeightAt(x - 1, z)) * .5;
  const dz = (field.getHeightAt(x, z + 1) - field.getHeightAt(x, z - 1)) * .5;
  return 1 / detMath.hypot(dx, dz, 1) >= normalY;
}

function footprintProbesSafe(field: PlacementTerrain, point: PlacementPoint, radius: number, normalY: number): boolean {
  // Cheap centre/cardinal rejection comes first; it never replaces the dense
  // interior or boundary checks needed to catch narrow wet/steep intrusions.
  for (let i = 0; i < 5; i++) {
    const x = point.x + (i === 1 ? radius : i === 2 ? -radius : 0);
    const z = point.z + (i === 3 ? radius : i === 4 ? -radius : 0);
    if (!safeTerrainPoint(field, x, z, normalY)) return false;
  }
  return true;
}

function placementLimit(field: PlacementTerrain, footprint: Footprint): number {
  return Math.min(footprint.halfExtent ?? 480, (field.size ?? 1024) * .5 - 24) - footprint.radius;
}

/** Sample the full disc interior at 2 m spacing, plus its exact boundary.
 * This is a bounded terrain-footprint test, not proof of global route access. */
export function placementTerrainSafe(field: PlacementTerrain, point: PlacementPoint, footprint: Footprint): boolean {
  const { radius, relief, normalY } = footprint;
  const edge = placementLimit(field, footprint);
  if (!Number.isFinite(point.x + point.z) || Math.abs(point.x) > edge || Math.abs(point.z) > edge) return false;
  if (!footprintProbesSafe(field, point, radius, normalY)) return false;
  let low = Infinity, high = -Infinity;
  for (let dz = -radius; dz <= radius; dz += 2) {
    for (let dx = -radius; dx <= radius; dx += 2) {
      if (dx * dx + dz * dz > radius * radius) continue;
      const x = point.x + dx, z = point.z + dz;
      if (!safeTerrainPoint(field, x, z, normalY)) return false;
      const y = field.getHeightAt(x, z); low = Math.min(low, y); high = Math.max(high, y);
      if (high - low > relief) return false;
    }
  }
  const count = Math.max(16, Math.ceil(2 * Math.PI * radius / 2));
  for (let i = 0; i < count; i++) {
    const angle = i / count * Math.PI * 2, x = point.x + detMath.sin(angle) * radius, z = point.z + detMath.cos(angle) * radius;
    if (!safeTerrainPoint(field, x, z, normalY)) return false;
    const y = field.getHeightAt(x, z); low = Math.min(low, y); high = Math.max(high, y);
    if (high - low > relief) return false;
  }
  return true;
}

function blockedByWorld(world: PlacementWorld, point: PlacementPoint, footprint: Footprint,
  scratch: CollisionRecord[]): boolean {
  const { x, z } = point, radius = footprint.radius;
  const obstacles = world.queryObstacles
    ? world.queryObstacles(x - radius, z - radius, x + radius, z + radius, scratch) : world.obstacles;
  const floor = world.heightField.getHeightAt(x, z);
  for (const obstacle of obstacles) {
    if (obstacle.crushed || obstacle.dead || (footprint.solidOnly && obstacle.crushable)) continue;
    if (obstacle.max[1] < floor - .5 || obstacle.min[1] > floor + 5) continue;
    if (x < obstacle.min[0] - radius || x > obstacle.max[0] + radius
      || z < obstacle.min[2] - radius || z > obstacle.max[2] + radius) continue;
    if (collisionFootprintContainsPoint(obstacle, x, z, radius)) return true;
  }
  return false;
}

/**
 * Whether a hull at `point` with heading `yaw` faces open ground from `fromM` to `toM` ahead of its centre (a hull of
 * radius r: r + SPAWN_LANE_STEP_M to r + SPAWN_LANE_M; no wall, no cliff).
 */
function laneOpen(world: PlacementWorld, point: PlacementPoint, fromM: number, toM: number, yaw: number,
  scratch: CollisionRecord[], stepM = SPAWN_LANE_STEP_M, halfM = SPAWN_LANE_HALF_M): boolean {
  const field = world.heightField, fx = detMath.sin(yaw), fz = detMath.cos(yaw);
  let previous = field.getHeightAt(point.x, point.z), previousD = 0;
  for (let d = fromM; d <= toM + 1e-6; d += stepM) {
    const x = point.x + fx * d, z = point.z + fz * d, y = field.getHeightAt(x, z);
    if (!Number.isFinite(y) || Math.abs(y - previous) > CLIFF_GRADE * (d - previousD)) return false;
    previous = y; previousD = d;
    // the query reaches a metre past the lane: the footprint test's margin is mitered, so a sharp corner it touches can
    // stand past the lane's own box
    const r = halfM, q = r + 1;
    const obstacles = world.queryObstacles ? world.queryObstacles(x - q, z - q, x + q, z + q, scratch) : world.obstacles;
    for (const obstacle of obstacles) {
      if (obstacle.crushed || obstacle.dead || obstacle.crushable) continue;
      if (obstacle.max[1] < y + .3 || obstacle.min[1] > y + 3) continue;
      if (collisionFootprintContainsPoint(obstacle, x, z, r)) return false;
    }
  }
  return true;
}

/** The heading nearest `yaw` (SPAWN_TURNS) whose lane is open, or null. */
function spawnFacing(world: PlacementWorld, point: PlacementPoint, radius: number, yaw: number,
  scratch: CollisionRecord[]): number | null {
  for (const turn of SPAWN_TURNS) {
    if (laneOpen(world, point, radius + SPAWN_LANE_STEP_M, radius + SPAWN_LANE_M, yaw + turn, scratch)) return wrapAngle(yaw + turn);
  }
  return null;
}

function wrapAngle(angle: number): number {
  const turn = Math.PI * 2;
  let out = angle % turn;
  if (out > Math.PI) out -= turn;
  if (out <= -Math.PI) out += turn;
  return out;
}

export interface MatchPlacement {
  readonly navigation: BotNavigationGrid | null;
  readonly anchors: PlacementAnchors;
  readonly centers: PlacementAnchors;
  readonly middle: PlacementPoint;
  readonly zones: readonly PlacementPoint[];
  /** Frontline Assault lines carved into the terrain (assault-trenches worlds), else null. */
  readonly assaultLines: readonly (PlacementPoint | null)[] | null;
  /**
   * The CTF flag bases or the Turbo Ball goals on the axis (options.objectiveAxisM), each a reserved objective footprint;
   * null when the mode keeps them on `centers`.
   */
  readonly objectives: { readonly alpha: PlacementPoint; readonly bravo: PlacementPoint } | null;
  /** Slot k of a side's symmetric deployment (sim/deployment.ts), on this world and clear of this mode's objectives. */
  deploymentSlot(team: DeploymentTeam, k: number): DeploymentSlot;
  /** The centroid of a side's first `count` slots: where its spawn marker stands. */
  deploymentCenter(team: DeploymentTeam, count: number): PlacementPoint;
  /** The match stage's deployment itself (receipts read its pairs and moves). */
  deployment(): Deployment;
  spawn(point: PlacementSpawn, key: string, radius?: number, explicit?: boolean,
    occupied?: readonly OccupiedPlacement[]): PlacementSpawn;
  respawn(point: PlacementSpawn, key: string, occupied: readonly OccupiedPlacement[]): PlacementSpawn | null;
  /**
   * A respawn that stays near its point (gameplay-modes-228, the Horde's arrival ring; spawns-234, a revive's pass
   * clear of live enemies by the ruleset's respawnSafeM): the same footprint, terrain and occupancy rules as `respawn`,
   * searched only on the rings within `maxShiftM`, and null past them — never the map-wide lattice, which could put an
   * arrival anywhere (beside the humans it was kept away from).
   */
  respawnNear(point: PlacementSpawn, key: string, occupied: readonly OccupiedPlacement[], maxShiftM: number): PlacementSpawn | null;
  pickup(point: PlacementPoint, occupied?: readonly OccupiedPlacement[]): PlacementPoint | null;
  /**
   * The ground each hull holds since a respawn (293): its reservation moves to where it rose, and every later search (a
   * respawn, a pickup) keeps clear of it wherever the hull has driven since. A migrated host's were the construction's
   * slots, so it stood a tank up 8 m from where the old host did.
   */
  captureRespawns(): PlacedRespawn[];
  restoreRespawns(entries: readonly PlacedRespawn[]): void;
}

/** Fail closed if the bounded search has no safe solution; never silently
 * return the known blocked/wet/steep original coordinate. */
export function createMatchPlacement(options: PlacementOptions): MatchPlacement {
  const { anchors, mode } = options;
  const reservations: Reservation[] = [], scratch: CollisionRecord[] = [];
  const explicitKeys = new Set<string>(), respawned = new Set<string>();
  const axisX = anchors.bravo.x - anchors.alpha.x, axisZ = anchors.bravo.z - anchors.alpha.z;
  const axisLength = detMath.hypot(axisX, axisZ) || 1;
  const ux = axisX / axisLength, uz = axisZ / axisLength;
  const originalMiddle = { x: (anchors.alpha.x + anchors.bravo.x) * .5, z: (anchors.alpha.z + anchors.bravo.z) * .5 };
  const access = mode === 'standard' ? null : options.objectiveAccess ?? createObjectiveAccess(options, anchors);

  /** The heading the last accepted spawn footprint faces (spawnFacing), read by `find` right after `acceptable`. */
  let acceptedFacing = 0;
  function acceptable(point: PlacementPoint, footprint: Footprint, key: string,
    half: number, occupied: readonly OccupiedPlacement[]): boolean {
    const along = (point.x - originalMiddle.x) * ux + (point.z - originalMiddle.z) * uz;
    if (half && along * half < footprint.radius + 16) return false;
    for (const other of reservations) {
      if (other.key !== key && detMath.hypot(point.x - other.x, point.z - other.z) < footprint.radius + other.radius + 3) return false;
    }
    for (const other of occupied) {
      if (detMath.hypot(point.x - other.x, point.z - other.z) < (other.clearM ?? footprint.radius + other.radius + 1)) return false;
    }
    if (blockedByWorld(options, point, footprint, scratch) || !placementTerrainSafe(options.heightField, point, footprint)
      || (footprint.solidOnly && access && !access.reachable(point))) return false;
    if (footprint.facing === undefined) return true;
    // a spawn drives out to the battle: a dry route from it into both deployments' flood (where the mode built one)
    if (access && !access.departs(point)) return false;
    const facing = spawnFacing(options, point, footprint.radius, footprint.facing, scratch);
    if (facing === null) return false;
    acceptedFacing = facing;
    return true;
  }

  /** The point (and, for a spawn footprint, the heading spawnFacing turned it to) nearest `preferred` that is acceptable. */
  function find(preferred: PlacementPoint, footprint: Footprint, key: string, half = 0,
    occupied: readonly OccupiedPlacement[] = [], maxShiftM = Infinity): (PlacementPoint & { yaw?: number }) | null {
    const found = (x: number, z: number) => footprint.facing === undefined ? { x, z } : { x, z, yaw: acceptedFacing };
    if (acceptable(preferred, footprint, key, half, occupied)) return found(preferred.x, preferred.z);
    const point = { x: 0, z: 0 };
    for (const radius of SEARCH_RADII) {
      if (radius > maxShiftM) return null;
      const steps = Math.max(16, Math.ceil(radius * Math.PI * 2 / 16));
      for (let step = 0; step < steps; step++) {
        const angle = step / steps * Math.PI * 2;
        point.x = preferred.x + detMath.sin(angle) * radius;
        point.z = preferred.z + detMath.cos(angle) * radius;
        if (acceptable(point, footprint, key, half, occupied)) return found(point.x, point.z);
      }
    }
    // Sparse local rings can miss a clearing on the opposite map edge. One
    // bounded 20 m lattice finds the nearest valid global fallback without
    // lowering terrain, water, footprint or reservation requirements.
    let best: (PlacementPoint & { yaw?: number }) | null = null, bestDistance = Infinity;
    const limit = placementLimit(options.heightField, footprint);
    for (let z = -limit; z <= limit; z += 20) for (let x = -limit; x <= limit; x += 20) {
      const distance = (x - preferred.x) ** 2 + (z - preferred.z) ** 2;
      if (distance >= bestDistance) continue;
      point.x = x; point.z = z;
      if (!acceptable(point, footprint, key, half, occupied)) continue;
      best = found(x, z); bestDistance = distance;
    }
    return best;
  }

  function reserve(point: PlacementPoint, footprint: Footprint, key: string, half = 0): PlacementPoint {
    const found = find(point, footprint, key, half);
    if (!found) throw new Error(`No safe ${key} placement within the bounded map search`);
    reservations.push({ ...found, radius: footprint.radius, key });
    return found;
  }

  const centers = { alpha: { ...anchors.alpha }, bravo: { ...anchors.bravo } };
  // the ruleset's objective footprint (each side's flag base or goal) and middle reserve (the kick-off, the extraction)
  const { objectiveFootprint = null, middleReserve = null } = objectivePlacementFor(mode) ?? {};
  if (objectiveFootprint) {
    const radius = objectiveFootprint.radiusM;
    const halfExtent = objectiveFootprint.arena ? MATCH_MODE_ARENA_HALF_EXTENT_M : undefined;
    for (const [team, half] of [['alpha', -1], ['bravo', 1]] as const) {
      Object.assign(centers[team], reserve(anchors[team], { radius, relief: 5, normalY: OBJECTIVE_NORMAL_Y, solidOnly: true, halfExtent }, `base-${team}`, half));
    }
  }
  const middle = !middleReserve ? originalMiddle : reserve(
    middleReserve.kind === 'kickoff' ? MATCH_OBJECTIVE_LAYOUTS[options.mapId ?? '']?.kickoff ?? originalMiddle : originalMiddle,
    { radius: middleReserve.radiusM, relief: middleReserve.reliefM, normalY: OBJECTIVE_NORMAL_Y, solidOnly: true,
      ...(middleReserve.arena ? { halfExtent: MATCH_MODE_ARENA_HALF_EXTENT_M } : {}) }, middleReserve.kind);
  // the flag bases / goals on the axis (objectiveAxisM): the middle ± half the span along the reserved bases' axis (the
  // mode controller's own frame), each moved by the objective search to ground the bases' footprint proves
  const objectiveSpan = options.objectiveAxisM ?? null;
  let objectives: MatchPlacement['objectives'] = null;
  if (objectiveFootprint && objectiveSpan != null) {
    const bx = centers.bravo.x - centers.alpha.x, bz = centers.bravo.z - centers.alpha.z, span = detMath.hypot(bx, bz) || 1;
    if (objectiveSpan < span) {
      const radius = objectiveFootprint.radiusM;
      const halfExtent = objectiveFootprint.arena ? MATCH_MODE_ARENA_HALF_EXTENT_M : undefined;
      const footprint = { radius, relief: 5, normalY: OBJECTIVE_NORMAL_Y, solidOnly: true, halfExtent };
      const ax = bx / span, az = bz / span;
      const at = (side: -1 | 1) => ({ x: middle.x + ax * side * 0.5 * objectiveSpan, z: middle.z + az * side * 0.5 * objectiveSpan });
      // the span is the rule: a point the footprint refuses moves across the axis (or inward) first, so the pitch keeps
      // its length (round 3: the plain ring search took one Desert goal 80 m outward, a 560 m pitch), then the ring search
      const reserveOnSpan = (side: -1 | 1, key: string): PlacementPoint => {
        const preferred = at(side), probe = { x: 0, z: 0 };
        if (acceptable(preferred, footprint, key, side, [])) {
          reservations.push({ ...preferred, radius: footprint.radius, key });
          return preferred;
        }
        for (const radius of SEARCH_RADII) {
          if (radius > OBJECTIVE_SPAN_SHIFT_M) break;
          for (const [ux, uz] of [[az, -ax], [-az, ax], [-ax * side, -az * side]] as const) {
            probe.x = preferred.x + ux * radius; probe.z = preferred.z + uz * radius;
            if (!acceptable(probe, footprint, key, side, [])) continue;
            const found = { x: probe.x, z: probe.z };
            reservations.push({ ...found, radius: footprint.radius, key });
            return found;
          }
        }
        return reserve(preferred, footprint, key, side);
      };
      objectives = Object.freeze({
        alpha: Object.freeze(reserveOnSpan(-1, 'objective-alpha')),
        bravo: Object.freeze(reserveOnSpan(1, 'objective-bravo')),
      });
    }
  }
  function placeZones(): PlacementPoint[] {
    const targets = MATCH_OBJECTIVE_LAYOUTS[options.mapId ?? '']?.zones
      ?? [-105, 0, 105].map(offset => ({ x: originalMiddle.x + uz * offset, z: originalMiddle.z - ux * offset }));
    const footprint = { radius: 30, relief: 7, normalY: OBJECTIVE_NORMAL_Y, solidOnly: true };
    const start = reservations.length;
    // Try each zone-order permutation before concluding that three clear
    // areas do not fit. Greedily using the centre first can strand a flank.
    for (const order of [[0, 1, 2], [2, 1, 0], [1, 0, 2], [1, 2, 0], [0, 2, 1], [2, 0, 1]]) {
      reservations.length = start;
      const placed: PlacementPoint[] = [];
      for (const index of order) {
        const key = `zone-${index + 1}`, found = find(targets[index], footprint, key);
        if (!found) break;
        placed[index] = found;
        reservations.push({ ...found, radius: footprint.radius, key });
      }
      if (reservations.length === start + 3) return placed;
    }
    throw new Error('No safe three-zone layout within the bounded map search');
  }
  const zones = mode === 'zone_control' || mode === 'mars' ? placeZones() : [];

  // The deployment's match stage: the ground stage's slots, moved (jointly, symmetrically) off this world's solids and
  // clear of this mode's objective reservations, so every vehicle the placement seats stands exactly on its slot.
  const spawnsOf = deploymentSpawnsOf(anchors);
  const objectiveReservations = reservations.slice();
  let deployment: Deployment | null = null;
  const deploymentOf = (): Deployment => {
    if (deployment) return deployment;
    const stage = groundStage(options.heightField, spawnsOf), ground = stage.deployment;
    const onSide = deploymentSideCheck(ground.frame);
    // the slot's own heading faces open ground (the lane of the fleet's narrowest hull to its widest: SPAWN_LANE_M);
    // a pair moves jointly, so both sides keep the same formation and facing
    const check: DeploymentCheck = (team, point, held, yaw) => {
      if (!onSide(team, point) || !spacedFrom(point, held)) return false;
      for (const other of objectiveReservations) {
        if (detMath.hypot(point.x - other.x, point.z - other.z) < SLOT_FOOTPRINT.radius + other.radius + 3) return false;
      }
      return !blockedByWorld(options, point, SLOT_FOOTPRINT, scratch) && stage.ground(team, point)
        && (!access || access.departs(point))
        && (yaw === undefined || laneOpen(options, point, SLOT_LANE_FROM_M, SLOT_FOOTPRINT.radius + SPAWN_LANE_M, yaw, scratch));
    };
    // a close deployment (sword-tanks-281, the ruleset's deploymentGapM) starts from its pulled block's nominal slots;
    // every other mode from the ground stage's (the world keeps its clearings round those). Its slots stand where the
    // world kept no clearing, so they are held to the spawn law's own clearance: no record of any kind in the slot's
    // disc, crushables included, queried as wide as a record's footprint reaches (blockedByWorld's box query, radius-
    // wide, missed a road sign whose footprint reaches 7.3 m off Verdant's bravo slot 4 while its box stood clear)
    const gapM = deploymentGapFor(mode);
    if (gapM == null) return deployment = createDeployment(ground.frame, check, (k) => ground.pair(k));
    const clearSlot = (point: PlacementPoint): boolean => {
      const floor = options.heightField.getHeightAt(point.x, point.z), reach = DEPLOYMENT_SLOT_RADIUS_M + CLOSE_SLOT_QUERY_PAD_M;
      const records = options.queryObstacles
        ? options.queryObstacles(point.x - reach, point.z - reach, point.x + reach, point.z + reach, scratch) : options.obstacles;
      for (const record of records) {
        if (record.crushed || record.dead || record.max[1] < floor - .5 || record.min[1] > floor + 5) continue;
        if (collisionFootprintContainsPoint(record, point.x, point.z, DEPLOYMENT_SLOT_RADIUS_M)) return false;
      }
      return true;
    };
    // and every slot stands in a band along the axis round its side's anchor, CLOSE_INWARD_M nearer the middle line to
    // CLOSE_OUTWARD_M further (the block's back row stands 13.5 m behind): a pair moved off an obstacle moves round it,
    // along the line, never far toward or away from the other side (the ring search's nearest valid ground took Desert's
    // centres to 157 m with no band, and Urban's to 255 m with only the inner bound)
    // and no further across the axis than CLOSE_LATERAL_M from the frame's pivot (mirrored moves across it part the sides'
    // centres: Delta's stood 274 m apart)
    const forward = ground.frame.forward;
    const closeCheckFor = (frame: DeploymentFrame, gap: number): DeploymentCheck => {
      const { pivot } = frame, nearest = gap / 2 - CLOSE_INWARD_M, furthest = gap / 2 + CLOSE_OUTWARD_M;
      const inBand = (point: PlacementPoint): boolean => {
        const dx = point.x - pivot.x, dz = point.z - pivot.z;
        const along = Math.abs(dx * forward.x + dz * forward.z), across = Math.abs(dx * forward.z - dz * forward.x);
        return along >= nearest && along <= furthest && across <= CLOSE_LATERAL_M;
      };
      // and the whole disc is sound: a hull's own footprint samples its disc at offsets the slot's 2 m lattice does not
      // (Steppe's bravo slot 5 passed the slot's test and refused the Challenger 3 TD's 5.69 m one), so a close slot reads
      // its disc densely (denseSlotGround) and its heading's lane (CLOSE_LANE_STEP_M), last, on a point every other test took
      return (team, point, held, yaw) => inBand(point) && clearSlot(point)
        && check(team, point, held, yaw) && denseSlotGround(options.heightField, point)
        && (yaw === undefined || laneOpen(options, point, CLOSE_LANE_STEP_M, SLOT_FOOTPRINT.radius + SPAWN_LANE_M + CLOSE_LANE_STEP_M,
          yaw, scratch, CLOSE_LANE_STEP_M, SPAWN_LANE_HALF_M + CLOSE_LANE_STEP_M / 2));
    };
    // the first of the candidates (gaps round the rule's, the pivot moved across the axis) whose first
    // CLOSE_SYMMETRIC_SEATS pairs all stand symmetric; else the one with the most (the first of them): a map whose mirrored
    // ground at the rule's gap on its axis is taken (Autumn, Railyard, Monsoon, Blackglass, Saltwind, Reservoir) deploys
    // beside it. Deterministic: the candidates in a fixed order.
    let best: Deployment | null = null, bestSymmetric = -1;
    for (const gap of [gapM, gapM - CLOSE_GAP_STEP_M, gapM + CLOSE_GAP_STEP_M]) {
      for (const shift of CLOSE_SHIFTS_M) {
        const frame = closeFrame(ground.frame, gap, shift);
        const candidate = createDeployment(frame, closeCheckFor(frame, gap));
        let symmetric = 0;
        while (symmetric < CLOSE_SYMMETRIC_SEATS && candidate.pair(symmetric).symmetric) symmetric++;
        if (symmetric === CLOSE_SYMMETRIC_SEATS) return deployment = candidate;
        if (symmetric > bestSymmetric) { best = candidate; bestSymmetric = symmetric; }
      }
    }
    return deployment = best!;
  };

  function resolveSpawn(point: PlacementSpawn, key: string, radius: number | undefined,
    explicit: boolean, occupied: readonly OccupiedPlacement[], maxShiftM = Infinity): PlacementSpawn | null {
    if (explicit) explicitKeys.add(key);
    const old = reservations.find(entry => entry.key === key);
    radius = radius ?? old?.radius ?? 4.5;
    // the facing and departure laws (spawnFacing, access.departs) hold for every battle seat; the proving ground's
    // marks are its measured lanes, each hull presented at its lane's angle, and the training battle's are its scenes'
    // (273), so they stand as their layout laid them out
    const footprint: Footprint = { radius, relief: 2, normalY: SPAWN_NORMAL_Y,
      ...(Number.isFinite(point.yaw) && !rulesetKeepsMarkFacing(mode) ? { facing: point.yaw } : {}) };
    const along = (point.x - originalMiddle.x) * ux + (point.z - originalMiddle.z) * uz;
    const half = Math.abs(along) > 60 ? Math.sign(along) : 0;
    const found = explicitKeys.has(key) ? point : find(point, footprint, key, half, occupied, maxShiftM);
    if (!found) return null;
    if (old) Object.assign(old, { x: found.x, z: found.z, radius });
    else reservations.push({ x: found.x, z: found.z, radius, key });
    return { x: found.x, z: found.z, yaw: found.yaw ?? point.yaw };
  }

  const respawn = (point: PlacementSpawn, key: string, occupied: readonly OccupiedPlacement[], maxShiftM?: number): PlacementSpawn | null => {
    const found = resolveSpawn(point, key, undefined, false, occupied, maxShiftM);
    if (found) respawned.add(key);
    return found;
  };

  return {
    navigation: access?.navigation ?? null,
    anchors, centers, middle, zones, objectives,
    assaultLines: options.assaultLines ?? null,
    deployment: deploymentOf,
    deploymentSlot: (team, k) => deploymentOf().slot(team, k),
    deploymentCenter(team, count) {
      const slots = deploymentOf().slots(team, Math.max(1, Math.floor(count)));
      let x = 0, z = 0;
      for (const slot of slots) { x += slot.x; z += slot.z; }
      return { x: x / slots.length, z: z / slots.length };
    },
    spawn(point, key, radius, explicit = false, occupied = []) {
      const found = resolveSpawn(point, key, radius, explicit, occupied);
      if (!found) throw new Error(`No safe spawn placement for ${key}`);
      return found;
    },
    respawn: (point, key, occupied) => respawn(point, key, occupied),
    respawnNear: (point, key, occupied, maxShiftM) => respawn(point, key, occupied, Math.max(0, maxShiftM)),
    captureRespawns: () => reservations.filter((entry) => respawned.has(entry.key)).map((entry): PlacedRespawn => [entry.key, entry.x, entry.z]),
    restoreRespawns(entries) {
      for (const entry of Array.isArray(entries) ? entries : []) {
        const held = Array.isArray(entry) ? reservations.find((other) => other.key === entry[0]) : undefined;
        if (!held || !Number.isFinite(entry[1]) || !Number.isFinite(entry[2])) continue;
        held.x = entry[1]; held.z = entry[2]; respawned.add(held.key);
      }
    },
    pickup(point, occupied = []) {
      return find(point, { radius: 7, relief: 2, normalY: SPAWN_NORMAL_Y, solidOnly: true }, 'pickup', 0, occupied);
    },
  };
}

export { placementTankRadius } from './hullRadius.ts';
