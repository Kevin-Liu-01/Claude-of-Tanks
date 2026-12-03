/**
 * Remote-entity interpolation (charter §4 "Interpolation"): entities render
 * at `serverNow − delay`, where the delay adapts between two and four
 * snapshot intervals from the measured arrival jitter and recent loss.
 * Positions blend with Hermite curves from the rows' velocities (monotone on
 * the ground so a stale tangent never overshoots a contact), angles take the
 * shortest arc, extrapolation past the newest frame is capped at one
 * interval, and the render clock never runs backward. Every sample object is
 * reused so a 120 Hz render loop allocates nothing here.
 *
 * Per-entity samples (P3b interest tiers, 2026-09-29; docs/MULTIPLAYER-V2.md §13.9): a row carries the authority tick
 * it was captured at, and the host holds a far entity's row over several snapshots (the delta codec then sends nothing
 * for it). Each entity is therefore presented between its own two nearest distinct samples — never between two frames
 * as if a held row were a fresh pose — and continued from its own newest sample when the render time has passed it.
 */
import { ENTITY_FLAGS, TICK_MS, dequantizePosition, dequantizeShellVelocity, shellTypeName } from '../wire/index.ts';
import type { EntityRow, PhaseId, ShellRow, SnapshotFrame, VerdictId } from '../wire/index.ts';
import {
  INTERP_MAX_DELAY_INTERVALS, INTERP_MAX_EXTRAPOLATION_INTERVALS, INTERP_MIN_DELAY_INTERVALS, continueRowPose, continuousPose, createEntitySample,
  decodeRow, shortestAngleDelta, type EntitySample,
} from './rowPose.ts';
export {
  INTERP_MAX_DELAY_INTERVALS, INTERP_MAX_EXTRAPOLATION_INTERVALS, INTERP_MIN_DELAY_INTERVALS, continueRowPose, createEntitySample, decodeRow,
} from './rowPose.ts';
export type { EntitySample } from './rowPose.ts';

const NO_UNSEEN_SHELLS: readonly number[] = Object.freeze([]);

export interface ShellSample {
  id: number;
  shooterEntityId: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  shellType: string;
  guided: boolean;
}

export interface FrameMetaSample {
  smokeJson?: string;
  phase: PhaseId;
  countdownMs: number;
  battleTimeMs: number;
  verdict: VerdictId;
  verdictReason: string;
  destructibleRevision: number;
}

export interface FrameSample {
  /** Tick of the newer frame of the pair. */
  tick: number;
  /** The server time rendered. */
  renderTimeMs: number;
  /** The simulation tick rendered (fractional), on the newer frame's own tick clock: what a reliable WORLD event waits for. */
  renderTick: number;
  entities: EntitySample[];
  shells: ShellSample[];
  /** The newer frame's rounds that left this view still in flight (wire 11, SnapshotFrame.unseenShells): a round gone from
   *  `shells` and named here is out of view, any other gone round ended. */
  unseenShells: readonly number[];
  meta: FrameMetaSample;
  modeStateJson: string | null;
  /** Milliseconds of extrapolation past the newest frame this sample used. */
  extrapolatedMs: number;
  /** The render time fell behind the buffer (an outage longer than it holds): every entity snapped. */
  resynced: boolean;
}

export interface InterpolatorOptions {
  snapshotIntervalMs?: number;
  minDelayIntervals?: number;
  maxDelayIntervals?: number;
  maxExtrapolationIntervals?: number;
  /** Frames kept (the delay never exceeds 4 intervals, so 16 is generous). */
  capacity?: number;
  /** Jitter estimator gains (faster attack than release). */
  jitterAttack?: number;
  jitterRelease?: number;
  /** Delay slew fractions of elapsed time (grow fast, recover latency slowly). */
  delayAttackFraction?: number;
  delayReleaseFraction?: number;
  /** A sequence gap younger than this adds one interval of delay. */
  lossMemoryMs?: number;
  /** A dry buffer holds the render clock for at most this long; a longer outage resyncs (jumps) instead. */
  maxStallMs?: number;
}

export interface InterpolatorStats {
  delayMs: number;
  targetDelayMs: number;
  arrivalJitterMs: number;
  samples: number;
  extrapolatedSamples: number;
  snappedSamples: number;
  bufferedFrames: number;
  maxExtrapolatedMs: number;
  /** Samples where the buffer ran dry and the render clock held at the extrapolation horizon. */
  stalledSamples: number;
  maxStallMs: number;
  /** Outages longer than the buffer: the timeline jumped forward once. */
  resyncs: number;
  /** The furthest any entity was continued past its own newest sample (a held row's age adds to the frame's extrapolation). */
  maxRowExtrapolatedMs: number;
}

const MAX_SAMPLE_ELAPSED_MS = 250;
export function lerpAngle(a: number, b: number, t: number): number {
  return a + shortestAngleDelta(a, b) * t;
}

export function hermite(p0: number, v0: number, p1: number, v1: number, t: number, durationS: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * p0 + (t3 - 2 * t2 + t) * durationS * v0 +
    (-2 * t3 + 3 * t2) * p1 + (t3 - t2) * durationS * v1;
}

/** Hermite whose tangents never overshoot the two authoritative samples (contact-safe). */
export function monotoneHermite(p0: number, v0: number, p1: number, v1: number, t: number, durationS: number): number {
  if (!(durationS > 0)) return p1;
  const slope = (p1 - p0) / durationS;
  if (Math.abs(slope) < 1e-8) return p0;
  let m0 = v0 * slope > 0 ? v0 : 0;
  let m1 = v1 * slope > 0 ? v1 : 0;
  const alpha = m0 / slope;
  const beta = m1 / slope;
  const magnitude = alpha * alpha + beta * beta;
  if (magnitude > 9) {
    const scale = 3 / Math.sqrt(magnitude);
    m0 = scale * alpha * slope;
    m1 = scale * beta * slope;
  }
  return hermite(p0, m0, p1, m1, t, durationS);
}

function decodeShell(row: ShellRow, out: ShellSample): ShellSample {
  out.id = row.id;
  out.shooterEntityId = row.shooterEntityId;
  out.x = dequantizePosition(row.x);
  out.y = dequantizePosition(row.y);
  out.z = dequantizePosition(row.z);
  out.vx = dequantizeShellVelocity(row.vx);
  out.vy = dequantizeShellVelocity(row.vy);
  out.vz = dequantizeShellVelocity(row.vz);
  out.shellType = shellTypeName(row.shellType);
  out.guided = (row.flags & 1) !== 0;
  return out;
}

interface BufferedFrame {
  frame: SnapshotFrame;
  serverTimeMs: number;
  rows: Map<number, EntityRow>;
}

export class RemoteInterpolator {
  snapshotIntervalMs: number;
  minDelayMs: number;
  maxDelayMs: number;
  maxExtrapolationMs: number;
  private readonly minDelayIntervals: number;
  private readonly maxDelayIntervals: number;
  private readonly maxExtrapolationIntervals: number;
  readonly capacity: number;
  readonly jitterAttack: number;
  readonly jitterRelease: number;
  readonly delayAttackFraction: number;
  readonly delayReleaseFraction: number;
  readonly lossMemoryMs: number;
  readonly maxStallMs: number;
  private readonly frames: BufferedFrame[] = [];
  private delayMs: number;
  private targetDelayMs: number;
  private arrivalJitterMs = 0;
  private lastArrivalMs: number | null = null;
  private lastArrivalServerMs: number | null = null;
  private lastLossServerMs = -Infinity;
  private lastSampleServerMs: number | null = null;
  private lastRenderTimeMs: number | null = null;
  private readonly samples = new Map<number, EntitySample>();
  private readonly scratchA = createEntitySample();
  private readonly scratchB = createEntitySample();
  private readonly shellSamples: ShellSample[] = [];
  private readonly olderShells = new Map<number, ShellRow>();
  private readonly present = new Set<number>();
  private readonly output: FrameSample;
  private sampleCount = 0;
  private extrapolatedSamples = 0;
  private snappedSamples = 0;
  private maxExtrapolatedMs = 0;
  private stalledSamples = 0;
  private maxObservedStallMs = 0;
  private resyncs = 0;
  private maxRowExtrapolatedMs = 0;

  constructor({
    snapshotIntervalMs = 1000 / 30,
    minDelayIntervals = INTERP_MIN_DELAY_INTERVALS,
    maxDelayIntervals = INTERP_MAX_DELAY_INTERVALS,
    maxExtrapolationIntervals = INTERP_MAX_EXTRAPOLATION_INTERVALS,
    capacity = 16,
    jitterAttack = 0.25,
    jitterRelease = 0.05,
    delayAttackFraction = 0.5,
    delayReleaseFraction = 0.1,
    lossMemoryMs = 2000,
    maxStallMs = 400,
  }: InterpolatorOptions = {}) {
    this.snapshotIntervalMs = snapshotIntervalMs;
    this.minDelayIntervals = minDelayIntervals;
    this.maxDelayIntervals = maxDelayIntervals;
    this.maxExtrapolationIntervals = maxExtrapolationIntervals;
    this.minDelayMs = minDelayIntervals * snapshotIntervalMs;
    this.maxDelayMs = maxDelayIntervals * snapshotIntervalMs;
    this.maxExtrapolationMs = maxExtrapolationIntervals * snapshotIntervalMs;
    this.capacity = capacity;
    this.jitterAttack = jitterAttack;
    this.jitterRelease = jitterRelease;
    this.delayAttackFraction = delayAttackFraction;
    this.delayReleaseFraction = delayReleaseFraction;
    this.lossMemoryMs = lossMemoryMs;
    this.maxStallMs = maxStallMs;
    this.delayMs = this.minDelayMs;
    this.targetDelayMs = this.minDelayMs;
    this.output = {
      tick: 0, renderTimeMs: 0, renderTick: 0, entities: [], shells: this.shellSamples, unseenShells: NO_UNSEEN_SHELLS,
      meta: { phase: 0, countdownMs: 0, battleTimeMs: 0, verdict: 0, verdictReason: '', destructibleRevision: 0 },
      modeStateJson: null, extrapolatedMs: 0, resynced: false,
    };
  }

  get delay(): number { return this.delayMs; }
  get bufferedFrames(): number { return this.frames.length; }

  /** The authority's snapshot interval as the WELCOME names it (P3b): the delay bounds and the extrapolation cap follow in intervals. */
  setSnapshotInterval(snapshotIntervalMs: number): void {
    if (!(snapshotIntervalMs > 0) || !Number.isFinite(snapshotIntervalMs)) throw new TypeError('the snapshot interval must be positive');
    if (snapshotIntervalMs === this.snapshotIntervalMs) return;
    this.snapshotIntervalMs = snapshotIntervalMs;
    this.minDelayMs = this.minDelayIntervals * snapshotIntervalMs;
    this.maxDelayMs = this.maxDelayIntervals * snapshotIntervalMs;
    this.maxExtrapolationMs = this.maxExtrapolationIntervals * snapshotIntervalMs;
    this.targetDelayMs = Math.max(this.minDelayMs, Math.min(this.maxDelayMs, this.targetDelayMs));
    this.delayMs = Math.max(this.minDelayMs, Math.min(this.maxDelayMs, this.delayMs));
  }
  get newest(): SnapshotFrame | null { return this.frames.length ? this.frames[this.frames.length - 1]!.frame : null; }

  /** A newly assembled frame; `serverTimeMs` is the unwrapped stamp, `receivedAtMs` the local clock. */
  push(frame: SnapshotFrame, serverTimeMs: number, receivedAtMs: number, lossObserved = false): boolean {
    const last = this.frames[this.frames.length - 1];
    if (last && (frame.tick <= last.frame.tick || serverTimeMs < last.serverTimeMs)) return false;
    this.frames.push({ frame, serverTimeMs, rows: new Map(frame.entities.map((row) => [row.entityId, row])) });
    if (this.frames.length > this.capacity) this.frames.shift();
    if (lossObserved) this.lastLossServerMs = serverTimeMs;
    this.observeArrival(serverTimeMs, receivedAtMs);
    return true;
  }

  private observeArrival(serverTimeMs: number, receivedAtMs: number): void {
    if (this.lastArrivalMs !== null && this.lastArrivalServerMs !== null && receivedAtMs >= this.lastArrivalMs) {
      const variation = Math.abs((receivedAtMs - this.lastArrivalMs) - (serverTimeMs - this.lastArrivalServerMs));
      const gain = variation > this.arrivalJitterMs ? this.jitterAttack : this.jitterRelease;
      this.arrivalJitterMs += (variation - this.arrivalJitterMs) * gain;
    }
    this.lastArrivalMs = receivedAtMs;
    this.lastArrivalServerMs = serverTimeMs;
    const lossBonus = serverTimeMs - this.lastLossServerMs <= this.lossMemoryMs ? this.snapshotIntervalMs : 0;
    this.targetDelayMs = Math.min(this.maxDelayMs,
      Math.max(this.minDelayMs, this.minDelayMs + 2 * this.arrivalJitterMs + lossBonus));
  }

  private advanceDelay(serverNowMs: number): void {
    if (this.lastSampleServerMs !== null) {
      const elapsedMs = Math.max(0, Math.min(MAX_SAMPLE_ELAPSED_MS, serverNowMs - this.lastSampleServerMs));
      const error = this.targetDelayMs - this.delayMs;
      if (error > 0) this.delayMs += Math.min(error, elapsedMs * this.delayAttackFraction);
      else if (error < 0) this.delayMs += Math.max(error, -elapsedMs * this.delayReleaseFraction);
    }
    this.lastSampleServerMs = serverNowMs;
  }

  private sampleFor(entityId: number): EntitySample {
    this.present.add(entityId);
    let sample = this.samples.get(entityId);
    if (!sample) {
      sample = createEntitySample(entityId);
      this.samples.set(entityId, sample);
    }
    return sample;
  }

  /** Render the world at `serverNowMs − delay`. Returns null before the first frame. */
  sample(serverNowMs: number): FrameSample | null {
    if (this.frames.length === 0) return null;
    this.sampleCount++;
    this.advanceDelay(serverNowMs);
    const desired = serverNowMs - this.delayMs;
    // A buffer that ran dry (a loss burst) holds the render clock at the
    // extrapolation horizon instead of freezing every entity and jumping when
    // the next frame lands; the extra delay this leaves then releases slowly.
    const horizon = this.frames[this.frames.length - 1]!.serverTimeMs + this.maxExtrapolationMs;
    let renderTime = Math.min(desired, horizon);
    if (this.lastRenderTimeMs !== null) renderTime = Math.max(renderTime, this.lastRenderTimeMs);
    let resynced = false;
    if (renderTime < desired - 1e-9) {
      this.stalledSamples++;
      this.maxObservedStallMs = Math.max(this.maxObservedStallMs, desired - renderTime);
      this.delayMs = serverNowMs - renderTime;
      // A stall past the budget is an outage: playing it back at 1.1× would take seconds.
      if (desired - renderTime > this.maxStallMs) resynced = true;
    }
    // An outage longer than the buffer holds: the held timeline is gone. A
    // render clock that leaps (the process itself was suspended) is one too.
    if (renderTime < this.frames[0]!.serverTimeMs) resynced = true;
    if (this.lastRenderTimeMs !== null && renderTime - this.lastRenderTimeMs > this.maxStallMs) resynced = true;
    if (resynced) {
      // The clock jumps once and every entity snaps (a teleport); the delay returns to its target.
      this.delayMs = Math.max(this.minDelayMs, Math.min(this.maxDelayMs, this.targetDelayMs));
      renderTime = Math.max(this.frames[0]!.serverTimeMs, Math.min(horizon, serverNowMs - this.delayMs));
      this.resyncs++;
    }
    this.lastRenderTimeMs = renderTime;

    let olderIndex = 0;
    let newerIndex = this.frames.length - 1;
    for (let index = 0; index < this.frames.length; index++) {
      const buffered = this.frames[index]!;
      if (buffered.serverTimeMs <= renderTime) olderIndex = index;
      if (buffered.serverTimeMs >= renderTime) { newerIndex = index; break; }
    }
    const older = this.frames[olderIndex]!;
    const newer = this.frames[newerIndex]!;
    const out = this.output;
    out.entities.length = 0;
    this.present.clear();
    let extrapolatedMs = 0;
    if (older === newer || newer.serverTimeMs <= older.serverTimeMs) {
      extrapolatedMs = Math.max(0, Math.min(this.maxExtrapolationMs, renderTime - newer.serverTimeMs));
    }
    this.sampleEntities(newerIndex, renderTime, out.entities);
    for (const entityId of this.samples.keys()) {
      if (!this.present.has(entityId)) this.samples.delete(entityId);
    }
    out.tick = newer.frame.tick;
    out.renderTimeMs = renderTime;
    out.renderTick = newer.frame.tick - (newer.serverTimeMs - renderTime) / TICK_MS;
    out.extrapolatedMs = extrapolatedMs;
    out.resynced = resynced;
    if (resynced) for (const entity of out.entities) entity.snapped = true;
    if (extrapolatedMs > 0) {
      this.extrapolatedSamples++;
      this.maxExtrapolatedMs = Math.max(this.maxExtrapolatedMs, extrapolatedMs);
    }
    this.sampleShells(older, newer, renderTime, extrapolatedMs);
    out.unseenShells = newer.frame.unseenShells ?? NO_UNSEEN_SHELLS;
    this.sampleMeta(older, newer, renderTime, extrapolatedMs);
    out.modeStateJson = newer.frame.modeStateJson;
    return out;
  }

  /** The server time of a row's own sample: the frame's stamp less the ticks the row predates its frame by. */
  private static rowTimeMs(buffered: BufferedFrame, row: EntityRow): number {
    const frameTick = buffered.frame.tick;
    return row.tick < frameTick
      ? buffered.serverTimeMs - (Math.round(frameTick * TICK_MS) - Math.round(row.tick * TICK_MS))
      : buffered.serverTimeMs;
  }

  /**
   * Present every entity of the frame at `index` (the first frame at or after the render time — its entity set is
   * what is visible at that time) between its own two nearest distinct samples: `a` is the entity's newest sample at
   * or before the render time, `b` the oldest after it. Both → blend; `a` alone → continue it from its own time (the
   * render clock is already held at the frame horizon, so this is at most the frame cap plus the entity's cadence);
   * `b` alone → the entity just appeared, snap. Rows of the same tick are one sample however many frames carry them.
   */
  private sampleEntities(index: number, renderTime: number, entities: EntitySample[]): void {
    const frames = this.frames;
    const newer = frames[index]!;
    for (const row of newer.frame.entities) {
      const id = row.entityId;
      const out = this.sampleFor(id);
      const rowTime = RemoteInterpolator.rowTimeMs(newer, row);
      let a: EntityRow | null = null;
      let aTime = 0;
      let aIndex = index;
      let b: EntityRow | null = null;
      let bTime = 0;
      if (rowTime > renderTime) {
        b = row; bTime = rowTime;
        for (let i = index - 1; i >= 0; i--) {
          const held = frames[i]!;
          const r = held.rows.get(id);
          if (!r) break;
          if (r.tick === b.tick) continue;
          const t = RemoteInterpolator.rowTimeMs(held, r);
          if (t > renderTime) { b = r; bTime = t; continue; }
          a = r; aTime = t; aIndex = i;
          break;
        }
      } else {
        a = row; aTime = rowTime;
        for (let i = index + 1; i < frames.length; i++) {
          const later = frames[i]!;
          const r = later.rows.get(id);
          if (!r) break;
          if (r.tick !== a.tick) { b = r; bTime = RemoteInterpolator.rowTimeMs(later, r); break; }
        }
      }
      if (a && b) {
        const durationMs = bTime - aTime;
        const durationS = durationMs / 1000;
        if (continuousPose(a, b, durationS)) {
          this.blend(a, b, Math.max(0, Math.min(1, (renderTime - aTime) / durationMs)), durationS, out);
          entities.push(out);
          continue;
        }
        // (pose-continuity-282 part 3) A death, a teleport or a respawn between two rows is shown at its own row's time:
        // until the render time reaches it the older row is continued as it would be without the newer one. Shown as soon
        // as the render time entered the pair, a hull killed between its far rows jumped to its wreck up to a row early.
        if (renderTime >= bTime) {
          decodeRow(b, out);
          this.snappedSamples++;
          entities.push(out);
          continue;
        }
        b = null;
      }
      if (!a) {
        decodeRow(b!, out);
        this.snappedSamples++;
        entities.push(out);
        continue;
      }
      let previous: EntityRow | null = null;
      let previousTime = 0;
      for (let i = aIndex - 1; i >= 0; i--) {
        const held = frames[i]!;
        const r = held.rows.get(id);
        if (!r) break;
        if (r.tick === a.tick) continue;
        previous = r; previousTime = RemoteInterpolator.rowTimeMs(held, r);
        break;
      }
      const extraMs = Math.max(0, renderTime - aTime);
      if (extraMs > this.maxRowExtrapolatedMs) this.maxRowExtrapolatedMs = extraMs;
      this.continueRow(a, previous, previous ? (aTime - previousTime) / 1000 : 0, extraMs / 1000, out);
      entities.push(out);
    }
  }

  /** Hermite blend between two samples `durationS` apart at fraction `t`. */
  private blend(previous: EntityRow, current: EntityRow, t: number, durationS: number, out: EntitySample): void {
    const a = decodeRow(previous, this.scratchA);
    const b = decodeRow(current, this.scratchB);
    decodeRow(current, out);
    const grounded = !(a.flags & ENTITY_FLAGS.AIRBORNE) && !(b.flags & ENTITY_FLAGS.AIRBORNE);
    out.x = monotoneHermite(a.x, a.vx, b.x, b.vx, t, durationS);
    out.y = grounded ? monotoneHermite(a.y, a.vy, b.y, b.vy, t, durationS) : hermite(a.y, a.vy, b.y, b.vy, t, durationS);
    out.z = monotoneHermite(a.z, a.vz, b.z, b.vz, t, durationS);
    out.vx = a.vx + (b.vx - a.vx) * t;
    out.vy = a.vy + (b.vy - a.vy) * t;
    out.vz = a.vz + (b.vz - a.vz) * t;
    out.yaw = lerpAngle(a.yaw, b.yaw, t);
    out.pitch = lerpAngle(a.pitch, b.pitch, t);
    out.roll = lerpAngle(a.roll, b.roll, t);
    out.turretYaw = lerpAngle(a.turretYaw, b.turretYaw, t);
    out.gunPitch = lerpAngle(a.gunPitch, b.gunPitch, t);
    out.reloadS = a.reloadS + (b.reloadS - a.reloadS) * t;
    out.gunReloadS = a.gunReloadS + (b.gunReloadS - a.gunReloadS) * t;
    if (a.wreckBody && b.wreckBody) {
      // the turret body between its two rows: linear, and nlerp on the short arc
      out.wbx = a.wbx + (b.wbx - a.wbx) * t;
      out.wby = a.wby + (b.wby - a.wby) * t;
      out.wbz = a.wbz + (b.wbz - a.wbz) * t;
      const sign = a.wbqx * b.wbqx + a.wbqy * b.wbqy + a.wbqz * b.wbqz + a.wbqw * b.wbqw < 0 ? -1 : 1;
      let qx = a.wbqx + (sign * b.wbqx - a.wbqx) * t, qy = a.wbqy + (sign * b.wbqy - a.wbqy) * t;
      let qz = a.wbqz + (sign * b.wbqz - a.wbqz) * t, qw = a.wbqw + (sign * b.wbqw - a.wbqw) * t;
      const n = 1 / (Math.sqrt(qx * qx + qy * qy + qz * qz + qw * qw) || 1);
      qx *= n; qy *= n; qz *= n; qw *= n;
      out.wbqx = qx; out.wbqy = qy; out.wbqz = qz; out.wbqw = qw;
    }
    out.snapped = false;
  }

  /** Continue a sample `extraS` past its own time along its velocity (its predecessor `durationS` earlier gives continuity, the ground secant and the angular motion). */
  private continueRow(row: EntityRow, previousRow: EntityRow | null, durationS: number, extraS: number, out: EntitySample): void {
    const continuous = continueRowPose(row, previousRow, durationS, extraS, out, this.scratchA);
    if (extraS <= 0 && !continuous) this.snappedSamples++;
  }

  private sampleShells(older: BufferedFrame, newer: BufferedFrame, renderTime: number, extraMs: number): void {
    const interpolating = older !== newer && newer.serverTimeMs > older.serverTimeMs;
    const durationS = interpolating ? (newer.serverTimeMs - older.serverTimeMs) / 1000 : 0;
    const t = interpolating ? Math.max(0, Math.min(1, (renderTime - older.serverTimeMs) / (durationS * 1000))) : 1;
    const extraS = extraMs / 1000;
    this.olderShells.clear();
    if (interpolating) for (const shell of older.frame.shells) this.olderShells.set(shell.id, shell);
    let count = 0;
    for (const shell of newer.frame.shells) {
      let target = this.shellSamples[count];
      if (!target) {
        target = { id: 0, shooterEntityId: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, shellType: 'OTHER', guided: false };
        this.shellSamples[count] = target;
      }
      decodeShell(shell, target);
      const previous = interpolating ? this.olderShells.get(shell.id) : undefined;
      if (previous && previous.shooterEntityId === shell.shooterEntityId && previous.shellType === shell.shellType) {
        const a = decodeShell(previous, this.scratchShell);
        target.x = hermite(a.x, a.vx, target.x, target.vx, t, durationS);
        target.y = hermite(a.y, a.vy, target.y, target.vy, t, durationS);
        target.z = hermite(a.z, a.vz, target.z, target.vz, t, durationS);
        target.vx = a.vx + (target.vx - a.vx) * t;
        target.vy = a.vy + (target.vy - a.vy) * t;
        target.vz = a.vz + (target.vz - a.vz) * t;
      } else if (extraS > 0) {
        target.x += target.vx * extraS;
        target.y += target.vy * extraS;
        target.z += target.vz * extraS;
      }
      count++;
    }
    this.shellSamples.length = count;
  }

  private readonly scratchShell: ShellSample = {
    id: 0, shooterEntityId: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, shellType: 'OTHER', guided: false,
  };

  private sampleMeta(older: BufferedFrame, newer: BufferedFrame, renderTime: number, extraMs: number): void {
    const meta = this.output.meta;
    const current = newer.frame.meta;
    meta.phase = current.phase;
    meta.verdict = current.verdict;
    meta.verdictReason = current.verdictReason;
    meta.destructibleRevision = current.destructibleRevision;
    meta.smokeJson = current.smokeJson || '';
    meta.countdownMs = current.countdownMs;
    meta.battleTimeMs = current.battleTimeMs;
    const previous = older.frame.meta;
    if (older !== newer && newer.serverTimeMs > older.serverTimeMs && previous.phase === current.phase) {
      const t = Math.max(0, Math.min(1, (renderTime - older.serverTimeMs) / (newer.serverTimeMs - older.serverTimeMs)));
      meta.countdownMs = previous.countdownMs + (current.countdownMs - previous.countdownMs) * t;
      meta.battleTimeMs = previous.battleTimeMs + (current.battleTimeMs - previous.battleTimeMs) * t;
    } else if (extraMs > 0) {
      // PHASE.COUNTDOWN = 1 counts down; PHASE.PLAYING = 2 counts up.
      if (current.phase === 1) meta.countdownMs = Math.max(0, current.countdownMs - extraMs);
      if (current.phase === 2) meta.battleTimeMs = current.battleTimeMs + extraMs;
    }
  }

  /** A reconnect or a new round: forget the timeline (the render clock may then move backward once). */
  clear(): void {
    this.frames.length = 0;
    this.samples.clear();
    this.present.clear();
    this.shellSamples.length = 0;
    this.lastArrivalMs = null;
    this.lastArrivalServerMs = null;
    this.lastSampleServerMs = null;
    this.lastRenderTimeMs = null;
    this.lastLossServerMs = -Infinity;
    this.arrivalJitterMs = 0;
    this.delayMs = this.minDelayMs;
    this.targetDelayMs = this.minDelayMs;
  }

  stats(): InterpolatorStats {
    return {
      delayMs: this.delayMs,
      targetDelayMs: this.targetDelayMs,
      arrivalJitterMs: this.arrivalJitterMs,
      samples: this.sampleCount,
      extrapolatedSamples: this.extrapolatedSamples,
      snappedSamples: this.snappedSamples,
      bufferedFrames: this.frames.length,
      maxExtrapolatedMs: this.maxExtrapolatedMs,
      stalledSamples: this.stalledSamples,
      maxStallMs: this.maxObservedStallMs,
      resyncs: this.resyncs,
      maxRowExtrapolatedMs: this.maxRowExtrapolatedMs,
    };
  }
}
