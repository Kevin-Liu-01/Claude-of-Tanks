/**
 * Reliable one-shot events (charter §4, v1 "Delivery model"): EVENT messages
 * arrive in order on the socket; they are released to the presentation only
 * once it renders the tick they belong to, and at most a few expensive beats
 * per rendered frame so a synchronized volley never turns into one CPU burst.
 * The viewer's own accepted shots bypass that delay (immediate feedback) and
 * the own-shot predictor decides when a trigger press may present a muzzle
 * flash before the authority confirms it: only when recent authority says
 * that exact slot is ready, alive, loaded and not weapon-disabled.
 */
import type { EventMessage, WireEvent } from '../wire/index.ts';

const DEFAULT_MAX_EVENTS_PER_FLUSH = 3;
const DEFAULT_MAX_PENDING = 4096;
/**
 * The budget's deadline (world state audit, 2026-10-01): a beat the budget has held this many ticks past its own tick is
 * released whatever the budget says. One heavy event per display frame spread a volley or a hull plowing a tree line
 * over as many frames as it had beats — the audit read hits and impacts 13–20 ticks (220–330 ms) behind their tick on a
 * 30 Hz presenter — so the smoothing applies to the first four ticks (67 ms, one snapshot interval at 20 Hz) and the
 * tail lands together rather than late.
 */
const DEFAULT_MAX_LATE_TICKS = 4;
/** Events that allocate large audio, particle, light or debris graphs end a flush. */
export const HEAVY_EVENT_KINDS: ReadonlySet<string> = new Set([
  'shell_fired', 'shell_hit', 'shell_impact', 'tank_destroyed', 'world_prop_destroyed',
  // destruction (2026-10-07): a stage change brings dust, debris and a collapse; a crater its ejecta
  'structure_stage', 'structure_breach', 'terrain_crater',
]);

/**
 * (pose-continuity-282 part 3) When each reliable event is presented. A WORLD event is drawn on the remote world, which
 * is shown at the render time: it is released when the render time reaches its tick, not when the interpolator's newer
 * frame does (up to a snapshot interval earlier: a far hull's kill blast landed 0.75 m ahead of the hull it killed). A
 * WORLD event whose subject or cause names the own player (`fields`: the payload's player ids) is that player's own
 * feedback (the hull drawn at the predicted present, its own hits and kills) and keeps the newer frame's tick, as OWN
 * (the seat's HUD) and GLOBAL (chat, roster, score, flow) events do. Every kind the authority emits has a class here
 * (events.selftest's static check). The rule: an event releases on the clock of whatever consumes it. A STATE event
 * changes the world the own hull's prediction collides with (a fall, a structure's stage or breach, a crater): the
 * prediction runs at the present, so it keeps the newer frame's tick (events.selftest: every kind the prediction meets
 * is STATE). Known limits: a fall or a stage a remote hull caused may start up to an interval before that hull is drawn
 * arriving; a strike round names no player on the wire and follows the render time; the own player's blast on a remote
 * hull keeps the newer frame's tick, so it may land up to an interval ahead of that hull.
 */
export type EventReleaseClass = 'world' | 'state' | 'own' | 'global';
export interface EventRelease {
  readonly class: EventReleaseClass;
  /** A WORLD event's payload fields naming a player as its subject or cause. */
  readonly fields?: readonly string[];
}
const world = (...fields: string[]): EventRelease => Object.freeze({ class: 'world', fields: Object.freeze(fields) });
const OWN: EventRelease = Object.freeze({ class: 'own' });
const STATE: EventRelease = Object.freeze({ class: 'state' });
const GLOBAL: EventRelease = Object.freeze({ class: 'global' });
export const EVENT_RELEASE: Readonly<Record<string, EventRelease>> = Object.freeze({
  shell_fired: world('shooterId'),
  shell_hit: world('targetId', 'shooterId', 'attackerId'),
  shell_impact: world('shooterId'),
  aps_intercept: world('id', 'shooterId'),
  drone_down: world('id', 'killerId'),
  tank_destroyed: world('id', 'killerId'),
  module_state: world('id', 'killerId'),
  tank_fire: world('id'),
  tank_spotted: world('id', 'spotterId'),
  tank_autoflip: world('id'),
  tank_impact: world('id'),
  tank_ram: world('aId', 'bId'),
  // Sword Tanks (281): a blade's strike on a hull, and two blades' clash, drawn where they met
  tank_blade: world('targetId', 'attackerId'),
  tank_clash: world('aId', 'bId'),
  // (283) a move started, drawn as the blade's path from its start; a parry or a broken guard, where the two blades met
  tank_move: world('id'),
  tank_parry: world('defenderId', 'attackerId'),
  mode_respawn: world('id'),
  mode_aircraft_hit: world('by'),
  mode_aircraft_down: world('by'),
  // the world's own state (a prop's fall, a structure's stage or breach, a crater): the own hull's prediction meets it at the
  // predicted present (predictionWorld.ts through the destruction mirror), so it keeps the newer frame's tick; it stands
  // still, so no hull is drawn behind it (a building the own ram brings down held the drawn hull 1.6 m back on the render
  // clock: predictionStructureYield.selftest)
  world_prop_destroyed: STATE,
  structure_stage: STATE,
  structure_breach: STATE,
  terrain_crater: STATE,
  // no player id on the wire
  mode_strike_round: world(),
  // the seat's own HUD (battlePresentation.ts LOCAL_PLAYER_EVENT_KINDS)
  consumable_used: OWN, consumable_denied: OWN, magazine_reload: OWN, magazine_reload_denied: OWN, special_action: OWN,
  special_action_denied: OWN, ammo_empty: OWN, ammo_selection_denied: OWN, ammo_depleted: OWN, tank_self_right: OWN,
  tank_turbo: OWN, tank_air_spin: OWN, tank_sword_refused: OWN,
  // nothing drawn on the world
  chat: GLOBAL, roster: GLOBAL, admin: GLOBAL, match_countdown: GLOBAL, match_started: GLOBAL, match_ended: GLOBAL, seat_bot: GLOBAL,
  mode_completed: GLOBAL, mode_counter_attack: GLOBAL, mode_destruction_scored: GLOBAL, mode_flag_captured: GLOBAL,
  mode_flag_dropped: GLOBAL, mode_flag_returned: GLOBAL, mode_flag_taken: GLOBAL, mode_goal_scored: GLOBAL,
  mode_horde_recycled: GLOBAL, mode_horde_retired: GLOBAL, mode_infected: GLOBAL, mode_line_advanced: GLOBAL,
  mode_line_reinforced: GLOBAL, mode_pickup_collected: GLOBAL, mode_pickup_spawned: GLOBAL, mode_recon_pass: GLOBAL,
  mode_strike_called: GLOBAL, mode_strike_denied: GLOBAL, mode_wave_cleared: GLOBAL, mode_wave_started: GLOBAL,
  mode_weapon_advanced: GLOBAL, mode_zone_captured: GLOBAL, mode_zone_contested: GLOBAL, mode_ball_hit: GLOBAL, mode_ball_reset: GLOBAL,
});

/** Whether `event` waits for the render time to reach its tick: a WORLD event naming no `ownPlayerId` as its subject or cause. */
export function releasesOnRenderTick(event: WireEvent, ownPlayerId: string | null): boolean {
  const release = EVENT_RELEASE[event.kind];
  if (!release || release.class !== 'world') return false;
  if (ownPlayerId) for (const field of release.fields ?? []) if (event.payload[field] != null && String(event.payload[field]) === ownPlayerId) return false;
  return true;
}

interface QueuedEvent {
  tick: number;
  event: WireEvent;
}

interface ReliableEventQueueOptions {
  maxEventsPerFlush?: number;
  maxPending?: number;
  isHeavy?: (event: WireEvent) => boolean;
  /** Ticks past its own tick a beat may be held by the budget before it is released regardless (DEFAULT_MAX_LATE_TICKS). */
  maxLateTicks?: number;
}

export interface ReliableEventQueueStats {
  pending: number;
  staged: number;
  emitted: number;
  peakPending: number;
}

export class ReliableEventQueue {
  readonly maxEventsPerFlush: number;
  readonly maxPending: number;
  readonly maxLateTicks: number;
  readonly isHeavy: (event: WireEvent) => boolean;
  private pending: QueuedEvent[] = [];
  private pendingHead = 0;
  private staged: QueuedEvent[] = [];
  private stagedHead = 0;
  /** WORLD events the newer frame has reached and the render time has not (releasesOnRenderTick), in tick order. */
  private held: QueuedEvent[] = [];
  private heldHead = 0;
  private emitted = 0;
  private peakPending = 0;
  /**
   * Obstacle indices of the `world_prop_destroyed` events this queue still owes the presentation — queued, staged, or
   * flushed into the frame being presented (released by `release`) — with a count per index (world state audit,
   * 2026-10-01): the persistent destroyed list a snapshot carries reaches the presentation ahead of the presented tick,
   * and a prop whose fall is still on its way here must not be laid down by that list first.
   */
  private readonly pendingObstacles = new Map<number, number>();
  /** Structure ids of the `structure_stage` and `structure_breach` events still owed to the presentation (destruction,
   * 2026-10-07; breaches P2): the snapshot's destruction log names a stage or a hole before its event is presented, and
   * the structure's entries belong to their events. */
  private readonly pendingStructures = new Map<number, number>();
  /** Crater ids of the `terrain_crater` events still owed to the presentation (P3): a crater belongs to its event too. */
  private readonly pendingCraters = new Map<number, number>();

  constructor({
    maxEventsPerFlush = DEFAULT_MAX_EVENTS_PER_FLUSH,
    maxPending = DEFAULT_MAX_PENDING,
    isHeavy = (event) => HEAVY_EVENT_KINDS.has(event.kind),
    maxLateTicks = DEFAULT_MAX_LATE_TICKS,
  }: ReliableEventQueueOptions = {}) {
    this.maxEventsPerFlush = maxEventsPerFlush;
    this.maxPending = maxPending;
    this.isHeavy = isHeavy;
    this.maxLateTicks = maxLateTicks;
  }

  get size(): number { return this.pending.length - this.pendingHead + this.staged.length - this.stagedHead + this.held.length - this.heldHead; }

  /** Append a message's events (the socket already ordered them). Throws when the backlog is absurd. */
  push(message: EventMessage): void {
    for (const event of message.events) {
      this.pending.push({ tick: message.tick, event });
      this.notePending(event, 1);
    }
    if (this.pending.length - this.pendingHead > this.maxPending) {
      throw new RangeError('reliable event backlog exceeded its limit');
    }
    this.peakPending = Math.max(this.peakPending, this.size);
  }

  /** The events a frame finished presenting (the client calls it before the next flush): no longer owed. */
  release(events: readonly WireEvent[]): void {
    for (const event of events) this.notePending(event, -1);
  }

  /** Whether a `world_prop_destroyed` for this obstacle is still owed to the presentation (queued, staged or being presented). */
  isObstaclePending(index: number): boolean {
    return this.pendingObstacles.has(index);
  }

  /** Whether a `structure_stage` or `structure_breach` for this structure is still owed to the presentation. */
  isStructurePending(structureId: number): boolean {
    return this.pendingStructures.has(structureId);
  }

  /** Whether a `terrain_crater` with this crater id is still owed to the presentation. */
  isCraterPending(craterId: number): boolean {
    return this.pendingCraters.has(craterId);
  }

  private notePending(event: WireEvent, delta: number): void {
    const counted = event.kind === 'world_prop_destroyed' ? this.pendingObstacles
      : event.kind === 'structure_stage' || event.kind === 'structure_breach' ? this.pendingStructures
        : event.kind === 'terrain_crater' ? this.pendingCraters : null;
    if (!counted) return;
    const index = Number(event.kind === 'world_prop_destroyed' ? event.payload.obstacleIndex
      : event.kind === 'terrain_crater' ? event.payload.craterId : event.payload.structureId);
    if (!Number.isSafeInteger(index) || index < 0) return;
    const next = (counted.get(index) ?? 0) + delta;
    if (next > 0) counted.set(index, next);
    else counted.delete(index);
  }

  /**
   * Stage every event whose tick the presentation has reached, then emit up
   * to the budget (a heavy event ends the flush). Staged events carry over —
   * for at most `maxLateTicks` past their tick, then the rest of what is due
   * is released together.
   */
  flush(throughTick: number, out: WireEvent[], renderTick = throughTick, ownPlayerId: string | null = null): number {
    // a WORLD event waits for the render time (EVENT_RELEASE): the held ones it has reached first, in their order
    while (this.heldHead < this.held.length && this.held[this.heldHead]!.tick <= renderTick) this.staged.push(this.held[this.heldHead++]!);
    if (this.heldHead === this.held.length) { this.held.length = 0; this.heldHead = 0; }
    while (this.pendingHead < this.pending.length && this.pending[this.pendingHead]!.tick <= throughTick) {
      const queued = this.pending[this.pendingHead++]!;
      if (queued.tick > renderTick && releasesOnRenderTick(queued.event, ownPlayerId)) this.held.push(queued);
      else this.staged.push(queued);
    }
    if (this.pendingHead > 256 && this.pendingHead * 2 > this.pending.length) {
      this.pending = this.pending.slice(this.pendingHead);
      this.pendingHead = 0;
    } else if (this.pendingHead === this.pending.length) {
      this.pending.length = 0;
      this.pendingHead = 0;
    }
    let count = 0;
    while (this.stagedHead < this.staged.length && count < this.maxEventsPerFlush) {
      const event = this.staged[this.stagedHead++]!.event;
      out.push(event);
      count++;
      this.emitted++;
      if (this.isHeavy(event)) break;
    }
    // the deadline: whatever the budget has held past its tick for maxLateTicks lands now, together
    while (this.stagedHead < this.staged.length && throughTick - this.staged[this.stagedHead]!.tick >= this.maxLateTicks) {
      out.push(this.staged[this.stagedHead++]!.event);
      count++;
      this.emitted++;
    }
    if (this.stagedHead === this.staged.length) {
      this.staged.length = 0;
      this.stagedHead = 0;
    } else if (this.stagedHead > 256 && this.stagedHead * 2 > this.staged.length) {
      this.staged = this.staged.slice(this.stagedHead);
      this.stagedHead = 0;
    }
    return count;
  }

  hasKind(kind: string): boolean {
    for (let index = this.pendingHead; index < this.pending.length; index++) {
      if (this.pending[index]!.event.kind === kind) return true;
    }
    for (let index = this.stagedHead; index < this.staged.length; index++) {
      if (this.staged[index]!.event.kind === kind) return true;
    }
    for (let index = this.heldHead; index < this.held.length; index++) {
      if (this.held[index]!.event.kind === kind) return true;
    }
    return false;
  }

  clear(): void {
    this.pending.length = 0;
    this.pendingHead = 0;
    this.staged.length = 0;
    this.stagedHead = 0;
    this.held.length = 0;
    this.heldHead = 0;
    this.pendingObstacles.clear();
    this.pendingStructures.clear();
    this.pendingCraters.clear();
  }

  stats(): ReliableEventQueueStats {
    return {
      pending: this.pending.length - this.pendingHead,
      staged: this.staged.length - this.stagedHead + this.held.length - this.heldHead,
      emitted: this.emitted,
      peakPending: this.peakPending,
    };
  }
}

/** What the authority row says about the viewer's weapon right now (presentation eligibility only). */
export interface ShotAuthority {
  tick: number;
  alive: boolean;
  shellSlot: number;
  reloadS: number;
  ammo: number;
  magazineRounds: number;
  magazineCapacity: number;
  guided: boolean;
  weaponBlocked: boolean;
}

export interface PredictedShot {
  fireSeq: number;
  shellSlot: number;
  confirmed: boolean;
}

const MAX_RECENT_PREDICTIONS = 64;
/** Authority older than this cannot vouch for a ready weapon. */
export const MAX_SHOT_AUTHORITY_AGE_MS = 250;

/**
 * Immediate own-shot feedback rule (v1 "shotFeedbackVersion 1"): a new fire
 * edge presents a flash only when the newest authority is fresh and says this
 * exact slot is ready, and only once per ready-epoch; the `shell_fired` event
 * carrying the same fireSeq confirms it (and suppresses a duplicate flash).
 * Nothing here creates a shell, consumes ammunition or infers a hit.
 */
export class OwnShotPredictor {
  private readonly predictions = new Map<number, PredictedShot>();
  private authority: ShotAuthority | null = null;
  private authorityReceivedAtMs: number | null = null;
  private readyEpoch = 0;
  private predictedEpoch = -1;
  private pendingFireSeq: number | null = null;
  private predictedCount = 0;
  private confirmedCount = 0;

  get authorityTick(): number { return this.authority?.tick ?? -1; }
  get predicted(): number { return this.predictedCount; }
  get confirmed(): number { return this.confirmedCount; }

  observe(authority: ShotAuthority, receivedAtMs: number): void {
    const previous = this.authority;
    if (previous && authority.tick <= previous.tick) return;
    if (!previous || previous.alive !== authority.alive || previous.shellSlot !== authority.shellSlot ||
        previous.ammo !== authority.ammo || previous.magazineRounds !== authority.magazineRounds ||
        OwnShotPredictor.ready(previous) !== OwnShotPredictor.ready(authority)) {
      this.readyEpoch++;
      this.pendingFireSeq = null;
    }
    this.authority = { ...authority };
    this.authorityReceivedAtMs = receivedAtMs;
  }

  static ready(authority: ShotAuthority): boolean {
    return authority.alive && !authority.weaponBlocked && authority.reloadS <= 0 && authority.ammo > 0 &&
      (authority.guided || authority.magazineCapacity <= 0 || authority.magazineRounds > 0);
  }

  /** A fire edge with sequence `fireSeq` on `shellSlot` at local time `nowMs`. */
  predict(fireSeq: number, shellSlot: number, nowMs: number): PredictedShot | null {
    const authority = this.authority;
    if (!authority || this.authorityReceivedAtMs === null || nowMs < this.authorityReceivedAtMs ||
        nowMs - this.authorityReceivedAtMs > MAX_SHOT_AUTHORITY_AGE_MS ||
        shellSlot !== authority.shellSlot || !OwnShotPredictor.ready(authority) ||
        this.pendingFireSeq !== null || this.predictedEpoch === this.readyEpoch ||
        this.predictions.has(fireSeq)) return null;
    const record: PredictedShot = { fireSeq, shellSlot, confirmed: false };
    this.predictions.set(fireSeq, record);
    if (this.predictions.size > MAX_RECENT_PREDICTIONS) this.predictions.delete(this.predictions.keys().next().value!);
    this.pendingFireSeq = fireSeq;
    this.predictedEpoch = this.readyEpoch;
    this.predictedCount++;
    return record;
  }

  /** The authority's `shell_fired` for the viewer: returns the prediction it confirms, if any. */
  confirm(event: WireEvent): PredictedShot | null {
    const payload = event.payload;
    const seq = typeof payload.fireIntentSeq === 'number' ? payload.fireIntentSeq
      : typeof payload.fireSeq === 'number' ? payload.fireSeq : null;
    const slot = payload.shellSlot;
    if (seq === null || typeof slot !== 'number') return null;
    const record = this.predictions.get(seq);
    if (!record || record.confirmed || record.shellSlot !== slot) return null;
    record.confirmed = true;
    this.confirmedCount++;
    if (this.pendingFireSeq === seq) this.pendingFireSeq = null;
    return record;
  }

  /** Keep the dedup receipts, drop the pending intent (an outage or a background tab). */
  cancel(): void { this.pendingFireSeq = null; }

  reset(): void {
    this.predictions.clear();
    this.authority = null;
    this.authorityReceivedAtMs = null;
    this.readyEpoch = 0;
    this.predictedEpoch = -1;
    this.pendingFireSeq = null;
  }
}
