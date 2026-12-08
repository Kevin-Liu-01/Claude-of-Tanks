/**
 * The world the viewer's prediction integrates against: the map's height
 * field plus a collision resolver that mirrors the authority's contact
 * geometry — the playable bounds, static obstacles the hull cannot pass, and
 * the hulls of disclosed tanks (never a hidden one). Parity with the
 * authority's spec-derived footprint is what keeps a teammate contact from
 * becoming a correction loop; fast overruns of crushable dressing are left
 * to the authority so the local hull does not stop at a fence the next
 * snapshot is about to destroy.
 *
 * Disclosed hulls are met where the authority had them at the tick being
 * stepped, never where they are presented (pose-continuity-280). `rewind`
 * takes the rows of the frame a reconciliation rewinds to (each hull at its own
 * capture tick) and `beginStep` carries every hull from its row along its own
 * motion, the arc its speed and its yaw rate since its previous row describe, to
 * the tick the replay or the prediction steps. The presented hulls were one
 * interpolation delay old and still while a replay ran: a hull reversing out of
 * the viewer's lane stayed in it (client soak, 2026-10-01: 2.2 m of
 * misprediction; an anchor seated it against each rewound pose), and a hull
 * ramming the viewer never pushed it through the replay's ticks (client soak,
 * 280: 1.2 m, every seed but one over 1 m). A hull with no row yet (before the
 * first reconciliation) is met where it is presented.
 */
import type { Vector3 } from 'three';
import type { MovementCollisionResolver, MovementHeightField, TankState } from '../../sim/movement.ts';
import { tankBodyTopM, tankContactRect } from '../../sim/tankContactShape.ts';
import { pushHullInsidePlayableBounds } from '../../world/battlefieldBounds.ts';
import {
  createHullFootprint, crushableLoadedFromAbove, hullFootprint, hullPassesRecordTop, hullUndersideOver, obstacleContactBottom, obstacleContactTop,
  pushHullFromHull, pushHullFromObstacle,
} from '../../world/collision.ts';
import type { CollisionRecord } from '../../world/collision.ts';
import { matchRulesetFor, rulesetPhysicsAt, type RulesetPhysics } from '../../sim/matchRuleset.ts';
import { createHullSupportPose, createStructureSupportField, hullSupportPose } from '../../sim/structureSupport.ts';
import { prefersVerticalTankContact, tanksVerticallyClear } from '../../sim/tankBodyContacts.ts';
import { normalizeGameMode } from '../../sim/gameModeCatalog.ts';
import type { PredictionAuthority, PredictionWorld } from '../match/prediction.ts';
import { ENTITY_FLAGS, TICK_MS, dequantizeAngle, dequantizePosition, dequantizeVelocity } from '../wire/index.ts';
import type { EntityRow } from '../wire/index.ts';

export interface PredictionObstacle extends CollisionRecord {
  crushed?: boolean;
  crushable?: boolean;
  crushMin?: number;
}

export interface WorldCollisionLike {
  heightField?: MovementHeightField | null;
  /** The device tier the world's placements were counted at (map.ts); 'mobile' lays out fewer props and trees. */
  layoutTier?: string | null;
  /** A terrain variant of the map (Frontline Assault's trench works add records); null for the base map. */
  terrainVariant?: string | null;
  queryObstacles?(minX: number, minZ: number, maxX: number, maxZ: number, target: PredictionObstacle[]): PredictionObstacle[];
  getObstacles?(): PredictionObstacle[];
  /** `options.settled` lays the prop at its final pose at once — no fall, no debris, no sound (the world's seam: src/world/map.ts). */
  crushObstacle?(
    obstacle: PredictionObstacle, directionX: number, directionZ: number, speedMps: number,
    cause?: 'ram' | 'shell', options?: { settled?: boolean },
  ): boolean | void;
}

/** A disclosed tank the prediction may collide with. */
export interface CollidableTank {
  /** The wire's entity id: the hull is met at the pose its authority rows give for the stepped tick. */
  entityId: number;
  spec: Parameters<typeof tankContactRect>[0];
  /** The presented state: its attitude and body (the vertical contact rules); its pose only before any row. */
  state: TankState;
  collidable: boolean;
}

/** A hull is carried along its motion at most this far past its row (a stall's replay is capped as far). */
const MAX_HULL_LEAD_TICKS = 30;
/** A yaw rate is read from two of a hull's rows at most this far apart (a far tier's cadence is 9 ticks). */
const MAX_YAW_RATE_SPAN_TICKS = 30;
const TICK_S = TICK_MS / 1000;

/** Two rows further apart than max(this, TELEPORT x the row speed x their span) are a teleport, not motion (interpolation.ts). */
const HULL_TELEPORT_FLOOR_M = 8;
const HULL_TELEPORT_SPEED_MULTIPLIER = 3;

/**
 * A disclosed hull as the authority had it: its newest row, its motion since its previous row (the ground track and
 * speed of the displacement, and the yaw rate), its pose at the stepped tick. The track is the rows' own displacement,
 * not the hull's heading: a hull pushed or skidding sideways moves off its yaw (the client soak's rammed hull, 13 degrees
 * off; carried along its yaw the replay met it 1 m from where the authority had it).
 */
interface AuthorityHull {
  row: EntityRow;
  yawRate: number;
  /** The ground track (radians, forward +sin/+cos) and speed (m/s) the hull moves at; speed 0 = still. */
  track: number;
  trackSpeed: number;
  seen: boolean;
  /** The presented state the pose overrides (attitude and body read through it), and the pose at the stepped tick. */
  base: TankState | null;
  pose: TankState;
  entity: { spec: CollidableTank['spec']; state: TankState };
}

function wrapAngle(angle: number): number {
  return Math.atan2(Math.sin(angle), Math.cos(angle));
}

/** The pose `ticks` past the hull's row: along the arc of its signed speed and its yaw rate (forward is +sin, +cos). */
function placeHull(hull: AuthorityHull, ticks: number): void {
  const row = hull.row;
  const lead = Math.max(-MAX_HULL_LEAD_TICKS, Math.min(MAX_HULL_LEAD_TICKS, ticks)) * TICK_S;
  const turn = hull.yawRate * lead;
  const pos = hull.pose.pos;
  pos.x = dequantizePosition(row.x);
  pos.y = dequantizePosition(row.y);
  pos.z = dequantizePosition(row.z);
  const track = hull.track, speed = hull.trackSpeed;
  if (Math.abs(turn) < 1e-6) {
    pos.x += Math.sin(track) * speed * lead;
    pos.z += Math.cos(track) * speed * lead;
  } else {
    // the track turns with the hull: an arc of the track speed at the yaw rate
    const radius = speed / hull.yawRate;
    pos.x += radius * (Math.cos(track) - Math.cos(track + turn));
    pos.z += radius * (Math.sin(track + turn) - Math.sin(track));
  }
  hull.pose.yaw = dequantizeAngle(row.yaw) + turn;
}

/** The hull's motion from its new row and its previous one (null: its first row), carried along its yaw when the pair is no motion. */
function observeHullMotion(hull: AuthorityHull, row: EntityRow, previous: EntityRow | null): void {
  hull.row = row;
  hull.yawRate = 0;
  const destroyed = (row.flags & ENTITY_FLAGS.DESTROYED) !== 0;
  const rowSpeed = destroyed ? 0 : dequantizeVelocity(row.speed);
  // the hull's own heading and speed: a first row, a teleport, a wreck
  hull.track = dequantizeAngle(row.yaw) + (rowSpeed < 0 ? Math.PI : 0);
  hull.trackSpeed = Math.abs(rowSpeed);
  if (!previous || destroyed || (previous.flags & ENTITY_FLAGS.DESTROYED) !== 0) return;
  const span = row.tick - previous.tick;
  if (span <= 0 || span > MAX_YAW_RATE_SPAN_TICKS) return;
  const dx = dequantizePosition(row.x - previous.x), dz = dequantizePosition(row.z - previous.z);
  const distance = Math.hypot(dx, dz);
  const spanS = span * TICK_S;
  const fastest = Math.max(Math.abs(rowSpeed), Math.abs(dequantizeVelocity(previous.speed)));
  if (distance > Math.max(HULL_TELEPORT_FLOOR_M, fastest * spanS * HULL_TELEPORT_SPEED_MULTIPLIER)) return;
  hull.yawRate = wrapAngle(dequantizeAngle(row.yaw) - dequantizeAngle(previous.yaw)) / spanS;
  if (distance < 1e-4) { hull.trackSpeed = 0; return; }
  // the displacement's track at the newer row: the secant's direction advanced by half the span's turn
  hull.track = Math.atan2(dx, dz) + hull.yawRate * spanS / 2;
  hull.trackSpeed = distance / spanS;
}

export interface PredictionWorldOptions {
  worldCollision: WorldCollisionLike;
  /** The viewer's vehicle spec (contact footprint). */
  ownSpec: Parameters<typeof tankContactRect>[0];
  /** The viewer's simulation state while it integrates (yaw for the hull frame). */
  ownState: () => TankState | null;
  /** Every other actor; only `collidable` ones (disclosed, or wrecks) push. */
  others: () => Iterable<CollidableTank>;
  /** The room's game mode: its ruleset's impact physics (landing rebound) rides the prediction. */
  mode?: string | null;
  /**
   * Whether the structure `record` belongs to yields to the viewer's ram at `closingMps` (destructionMirror.ts
   * yieldsToRam: the authority's rule, structureDamage.ts yieldTo). Absent: every structure holds. The authority lets a hull
   * it yields to drive on through the building while it falls; a prediction that held there shoved the drawn hull out of
   * the building at every reconciliation and snapped it back (the 263+264 preview's "slingshot", 2026-10-29: up to 9.9 m).
   */
  structureYields?: ((record: PredictionObstacle, massTons: number, closingMps: number) => boolean) | null;
  /** (aircraft-solid-277) Solids the mode adds to the world (Air Support's aircraft wrecks: sim/airframeVolumes.ts), met
   *  after the world's records as the authority meets them (sim/authoritativeMatch.ts obstacleCandidates). */
  modeObstacles?: (() => readonly PredictionObstacle[]) | null;
}

interface ContactFrame {
  centerX: number;
  centerZ: number;
  halfLength: number;
  halfWidth: number;
  forwardX: number;
  forwardZ: number;
  rightX: number;
  rightZ: number;
  broadRadius: number;
}

function contactFrame(spec: Parameters<typeof tankContactRect>[0], x: number, z: number, yaw: number, out: ContactFrame): ContactFrame {
  const rect = tankContactRect(spec);
  const forwardX = Math.sin(yaw);
  const forwardZ = Math.cos(yaw);
  const rightX = forwardZ;
  const rightZ = -forwardX;
  out.centerX = x + rightX * rect.centerX + forwardX * rect.centerZ;
  out.centerZ = z + rightZ * rect.centerX + forwardZ * rect.centerZ;
  out.halfLength = rect.halfLength;
  out.halfWidth = rect.halfWidth;
  out.forwardX = forwardX;
  out.forwardZ = forwardZ;
  out.rightX = rightX;
  out.rightZ = rightZ;
  out.broadRadius = Math.hypot(rect.halfLength, rect.halfWidth) + 0.01;
  return out;
}

/** Build the prediction world; returns null when the map has no height field yet. */
export function createPredictionWorld({
  worldCollision, ownSpec, ownState, others, mode = null, structureYields = null, modeObstacles = null,
}: PredictionWorldOptions): PredictionWorld | null {
  const heightField = worldCollision.heightField;
  if (!heightField || typeof heightField.getHeightAt !== 'function') return null;
  const massTons = (ownSpec as { weightTons?: number }).weightTons ?? 0;
  /** The authority's closing speed along the contact (sim/authoritativeMatch.ts structureYield), asked of the world. */
  const yieldsTo = (record: PredictionObstacle, state: TankState, pushX: number, pushZ: number): boolean => {
    if (!structureYields) return false;
    const length = Math.hypot(pushX, pushZ);
    if (length <= 1e-9) return false;
    const closing = Math.max(0, -state.speed * (Math.sin(state.yaw) * pushX + Math.cos(state.yaw) * pushZ) / length);
    return structureYields(record, massTons, closing);
  };
  // impact physics: the mode's rebound law is a pure function of the mode, so the prediction bounces like the authority
  const physics = matchRulesetFor(normalizeGameMode(mode || 'standard')).physics;
  const frame: ContactFrame = { centerX: 0, centerZ: 0, halfLength: 0, halfWidth: 0, forwardX: 0, forwardZ: 1, rightX: 1, rightZ: 0, broadRadius: 0 };
  const otherFrame: ContactFrame = { ...frame };
  const nearby: PredictionObstacle[] = [];
  const footCenter = { x: 0, y: 0, z: 0 };
  const ownFoot = createHullFootprint();
  const hardObstacles: PredictionObstacle[] = [];
  const withAdded: PredictionObstacle[] = [];
  const bodyTop = tankBodyTopM(ownSpec);
  const ownRect = tankContactRect(ownSpec);
  // physics lane (2026-10-03): the authority's two vertical rules, which the replay lacked. A hull on a roof stands on
  // the structure support field the authority rides (sim/structureSupport.ts; the replay fell through roofs and decks:
  // up to 9.5 m replay error landing on a roof edge), and a hull above or on another hull is not shoved sideways off it
  // (tankBodyContacts: the replay pushed a hull resting on a wreck 1.9 m off in 12 ticks).
  const support = createStructureSupportField(heightField, worldCollision);
  const ownBody = { spec: ownSpec, state: null as TankState | null };
  // The disclosed hulls as the authority had them, by entity id (pose-continuity-280): set by each rewind, moved to each
  // stepped tick.
  const hulls = new Map<number, AuthorityHull>();
  let steppedTick: number | null = null;
  const rewind = (authority: PredictionAuthority): void => {
    for (const hull of hulls.values()) hull.seen = false;
    for (const row of authority.others ?? []) {
      if (row.entityId === authority.row.entityId) continue;
      let hull = hulls.get(row.entityId);
      if (!hull) {
        const pose = { pos: { x: 0, y: 0, z: 0 }, yaw: 0 } as unknown as TankState;
        hull = { row, yawRate: 0, track: 0, trackSpeed: 0, seen: true, base: null, pose, entity: { spec: ownSpec, state: pose } };
        observeHullMotion(hull, row, null);
        hulls.set(row.entityId, hull);
      } else if (row.tick > hull.row.tick) observeHullMotion(hull, row, hull.row);
      hull.seen = true;
    }
    for (const [entityId, hull] of hulls) if (!hull.seen) hulls.delete(entityId);
    placeAll(authority.tick);
  };
  const placeAll = (tick: number): void => {
    steppedTick = tick;
    for (const hull of hulls.values()) placeHull(hull, tick - hull.row.tick);
  };
  /** The hull `other` is met as: its authority pose at the stepped tick over its presented state, else as presented. */
  const metAs = (other: CollidableTank): { spec: CollidableTank['spec']; state: TankState } => {
    const hull = steppedTick === null ? undefined : hulls.get(other.entityId);
    if (!hull) return other;
    if (hull.base !== other.state) {
      // the attitude and the body read through to the presented state; the pose is the authority's
      const pos = hull.pose.pos;
      hull.pose = Object.create(other.state, { pos: { value: pos, writable: true }, yaw: { value: hull.pose.yaw, writable: true } }) as TankState;
      hull.base = other.state;
    }
    hull.entity.spec = other.spec;
    hull.entity.state = hull.pose;
    return hull.entity;
  };
  /** Overlap of the own hull at `frame` with `other`'s hull, into `out`; false when apart. */
  const hullOverlap = (other: { spec: CollidableTank['spec']; state: TankState }, out: { x: number; z: number }): boolean => {
    contactFrame(other.spec, other.state.pos.x, other.state.pos.z, other.state.yaw, otherFrame);
    const dx = frame.centerX - otherFrame.centerX;
    const dz = frame.centerZ - otherFrame.centerZ;
    const outer = frame.broadRadius + otherFrame.broadRadius - 0.02;
    if (dx * dx + dz * dz > outer * outer) return false;
    return pushHullFromHull(
      frame.centerX, frame.centerZ, frame.forwardX, frame.forwardZ, frame.rightX, frame.rightZ, frame.halfLength, frame.halfWidth,
      otherFrame.centerX, otherFrame.centerZ, otherFrame.forwardX, otherFrame.forwardZ, otherFrame.rightX, otherFrame.rightZ,
      otherFrame.halfLength, otherFrame.halfWidth, out,
    );
  };
  const collide: MovementCollisionResolver = (position: Vector3, _radius: number, outPush: Vector3): boolean => {
    outPush.set(0, 0, 0);
    const state = ownState();
    const yaw = state ? state.yaw : 0;
    const speed = state ? Math.abs(state.speed) : 0;
    contactFrame(ownSpec, position.x, position.z, yaw, frame);
    pushHullInsidePlayableBounds(
      frame.centerX, frame.centerZ, frame.forwardX, frame.forwardZ, frame.rightX, frame.rightZ,
      frame.halfLength, frame.halfWidth, outPush,
    );
    const near = typeof worldCollision.queryObstacles === 'function'
      ? worldCollision.queryObstacles(
        frame.centerX - frame.broadRadius, frame.centerZ - frame.broadRadius,
        frame.centerX + frame.broadRadius, frame.centerZ + frame.broadRadius, nearby,
      )
      : (typeof worldCollision.getObstacles === 'function' ? worldCollision.getObstacles() : []);
    const added = modeObstacles?.();
    let obstacles: readonly PredictionObstacle[] = near;
    if (added?.length) {
      withAdded.length = 0;
      for (const record of near) withAdded.push(record);
      for (const record of added) withAdded.push(record);
      obstacles = withAdded;
    }
    // the authority's standing rule and per-part vertical extents (sim/authoritativeMatch.ts collideWithObstacles): the
    // hull's footprint at its attitude and its underside there, the body's top for parts it passes beneath
    const foot = hullFootprint(ownRect, position.x, position.z, yaw, state ? state.visualPitch || 0 : 0,
      state ? state.visualRoll || 0 : 0, ownFoot);
    const footRadius = Math.hypot(foot.halfLength, foot.halfWidth) + 0.01;
    const spanTop = position.y + bodyTop;
    // each record meets the hull where the records before it have pushed it, as the authority resolves them
    const baseX = foot.centerX, baseZ = foot.centerZ, startX = outPush.x, startZ = outPush.z;
    let hardCount = 0;
    for (const obstacle of obstacles) {
      if (obstacle.crushed) continue;
      foot.centerX = baseX + outPush.x - startX;
      foot.centerZ = baseZ + outPush.z - startZ;
      footCenter.x = foot.centerX; footCenter.y = position.y; footCenter.z = foot.centerZ;
      const spanBottom = hullUndersideOver(obstacle, foot, position.y);
      const clearBottom = foot.clearBottom;
      if (hullPassesRecordTop(obstacle, spanBottom, clearBottom)) continue;
      if (obstacle.crushable && speed > (obstacle.crushMin ?? 2.8)) continue;
      const closestX = Math.max(obstacle.min[0], Math.min(foot.centerX, obstacle.max[0]));
      const closestZ = Math.max(obstacle.min[2], Math.min(foot.centerZ, obstacle.max[2]));
      const dx = foot.centerX - closestX;
      const dz = foot.centerZ - closestZ;
      if (dx * dx + dz * dz >= footRadius * footRadius) continue;
      const beforeX = outPush.x, beforeZ = outPush.z;
      if (pushHullFromObstacle(
        footCenter, foot.forwardX, foot.forwardZ, foot.rightX, foot.rightZ, foot.halfLength, foot.halfWidth, obstacle, outPush,
        spanBottom, spanTop, clearBottom,
      )) {
        // (the authority crushes a crushable a hull comes onto from above: world/collision.ts crushableLoadedFromAbove)
        if (crushableLoadedFromAbove(obstacle, spanBottom, state ? (state._ride.groundV ?? 0) - state._ride.v : 0, obstacleContactTop(),
          obstacleContactBottom())) {
          outPush.x = beforeX; outPush.z = beforeZ;
        } else if (state && obstacle.structureIdx !== undefined && yieldsTo(obstacle, state, outPush.x - beforeX, outPush.z - beforeZ)) {
          // (the authority's structureYield: a building this ram brings down, or one already going down, lets it through)
          outPush.x = beforeX; outPush.z = beforeZ;
        } else hardObstacles[hardCount++] = obstacle;
      }
    }
    // the authority's second sweep over the contacts that pushed
    for (let index = 0; index < hardCount; index++) {
      const obstacle = hardObstacles[index]!;
      foot.centerX = baseX + outPush.x - startX;
      foot.centerZ = baseZ + outPush.z - startZ;
      footCenter.x = foot.centerX; footCenter.y = position.y; footCenter.z = foot.centerZ;
      const spanBottom = hullUndersideOver(obstacle, foot, position.y);
      if (hullPassesRecordTop(obstacle, spanBottom, foot.clearBottom)) continue;
      pushHullFromObstacle(
        footCenter, foot.forwardX, foot.forwardZ, foot.rightX, foot.rightZ, foot.halfLength, foot.halfWidth, obstacle, outPush,
        spanBottom, spanTop, foot.clearBottom,
      );
    }
    hardObstacles.length = 0;
    ownBody.state = state;
    for (const other of others()) {
      if (!other.collidable) continue;
      const met = metAs(other);
      if (state && (prefersVerticalTankContact(ownBody as never, met as never) || tanksVerticallyClear(ownBody as never, met as never))) continue;
      hullOverlap(met, outPush);
    }
    return outPush.x !== 0 || outPush.z !== 0;
  };

  // the authority's floor rule: the hull's underside over each part (structureSupport.ts hullSupportPose)
  const supportPose = createHullSupportPose();
  const beginStep = (state: TankState, tick: number): void => {
    support.beginHull(state.pos.x, state.pos.z, state.pos.y, hullSupportPose(ownSpec, state, supportPose));
    placeAll(tick);
  };
  const gameMode = normalizeGameMode(mode || 'standard');
  const physicsAt = (gravityScale: number): RulesetPhysics => rulesetPhysicsAt(gameMode, gravityScale);
  // the mode's air spin (thrust-flips-277): a replayed burn shoves the hull by the rules the authority's burn reads
  const ruleset = matchRulesetFor(gameMode);
  const airSpin = ruleset.airSpin ?? null;
  // Sword Tanks (sword-tanks-281): the own turret lays the blade at the mode's rates, as the authority's movement does
  const sword = ruleset.sword ?? null;
  return { heightField: support, collide, physics, physicsAt, airSpin, sword, rewind, beginStep };
}
