import type { BladeState } from '../../sim/swordBlades.ts';
import type { NewModeCheckpoint } from '../../sim/authoritativeMatch.ts';
import type { BotBrain, BotDrive } from '../../game/ai.ts';
/**
 * The browser host (P2 client lane, 2026-09-28; docs/MULTIPLAYER-V2.md §13): the vocabulary between the main thread
 * (`matchHost.ts`: the room, the WebRTC acceptor, the host's own loopback client) and the Worker that runs the match
 * actor (`matchHostCore.ts`). Links are numbered by the main thread (0 = the host's own loopback link); frames travel
 * as transferred ArrayBuffers; the Worker never learns a player identity beyond the seat claims the actor verifies.
 * Pure types and one port shape, so the Node receipts drive the core through an in-process port pair.
 */
import type { CloseReasonId } from '../wire/constants.ts';
import type { SnapshotFrame } from '../wire/messages.ts';
import type { TeamArrangement } from '../../sim/matchRuleset.ts';
import type { SimKernelsStatus } from '../../world/simKernelsStatus.ts';

export interface HostBootSeat {
  seat: number;
  playerId: string;
  name: string;
  team: 'alpha' | 'bravo' | 'spectator';
  specId: string;
  equipment?: readonly string[] | null;
  /** The consumable in each slot (sim/consumableRules.ts); absent carries the default trio. */
  consumables?: readonly string[] | null;
  /** The seat's chosen camouflage (the room's camo); the actor turns it into the seat's spotting bonus on the map. */
  camo?: string | null;
}

export interface HostBootBot {
  playerId: string;
  name: string;
  team: 'alpha' | 'bravo';
  specId: string;
  difficulty?: 'easy' | 'normal' | 'hard';
  /** The bot's paint as the authority's roster carried it (an elected host's planFromRoster); absent, the authority
   * rolls it (sim/camoPaint.ts botCamoRoll). */
  camo?: 'auto' | 'factory';
}

/** A reload channel as the old host left it: [remaining s, total s, kind]. */
export type MigrationReload = [t: number, totalS: number, kind: string];

/**
 * What the old host serialized beside the wire keyframe: the parts of an entity a row does not carry. The optional
 * fields are the fight's combat counters (audit M1, 2026-11-02): without them a migration swapped a selected
 * launcher's cycle onto the cannon, left damaged modules at full hp, put fires out on their first tick and refilled
 * magazines, salvos, consumables and smoke. Times are seconds from the keyframe: the new host's authority clock
 * starts at 0. An extras entry without them (an older build's) restores what it carries.
 */
export interface MigrationEntityExtras {
  entityId: number;
  kills: number;
  damage: number;
  modules: Record<string, string>;
  crew: Record<string, boolean>;
  burning: boolean;
  /** Every module below full hp: [hp, red repair progress s]. */
  moduleHp?: Record<string, [hp: number, repairT: number]>;
  /** A burning fire's budget: [ticks left, tick timer]. */
  fire?: [ticksLeft: number, tickTimer: number];
  /**
   * Each shell slot's reload channel (slots sharing a channel carry the same values), and the cannon channel. Round 2
   * (U2): a channel at rest is null, a list or cannon channel all at rest absent, as a full magazine is: the fresh host's
   * own are that already.
   */
  reloads?: (MigrationReload | null)[];
  gunReload?: MigrationReload;
  magazineRounds?: number;
  launcherSalvoShots?: number;
  launcherCursor?: number;
  /** Each slot's charges, its cooldown left and every timed item still active (seconds left), by item; no cooldown, no item: absent. */
  consumables?: { readyIn?: number[]; charges: (number | null)[]; activeFor?: Record<string, number> };
  /** Lights, the roof gun's switch and rounds, the smoke kit's charges and cooldown left; absent while the kit is as a fresh host builds it. */
  auxiliary?: { lights: -1 | 0 | 1; gunOn: boolean; smokeCharges: number; smokeReadyIn: number; shots: number; nextShotIn: number; stations?: [shots: number, nextShotIn: number][] };
  /** The battle time Turbo is ready at, exact (turbo-spin-275; 292: a deadline on the battle clock, where it was seconds left to the millisecond); absent when ready or the mode has none. */
  turboReadyS?: number;
  /** The battle time the next boost press is ready at, exact (flip-boost-276; 292, as Turbo's); absent when ready or the mode has none. */
  airSpinReadyS?: number;
  /**
   * Sword Tanks' blade (sword-tanks-281; sim/swordBlades.ts BladeState), a live hull's, whole: its hit-stop, last tick's
   * sweep and pose (the next strike is swept from them), the strike and clash cooling deadlines on the battle clock, the
   * moves struck with, and (sword-combos-283) its moves: the stance, the move playing and its clock, the chain, the
   * buffered press, the stamina and the stagger (sim/swordMoves.ts), which a migration carries exact (its lay is the
   * turret's, which the hull carries). JSON keeps every double to the bit. Absent outside the mode.
   */
  blade?: BladeState;
  /**
   * A live hull exact (276; migrationState.ts packHull): what its row rounds (the pose, the hp) or does not carry (the
   * movement prediction checkpoint: movementPredictionState.ts, the one owner of the integrator state a pose cannot
   * rebuild: the spool, the turn rate, the gun's bloom and limit flags, the spring (a boosted flight's spin and drift among
   * it), the ride, the support, the rock, the boost still burning and the flight's boosts spent (thrust-boosts-279); what
   * the last step left beside it: the rollover's countdown, the contact and slope block a bot's brain reads, the fall
   * ledger and a landing's bounces; the roof guns' slew, the special action's toggle and the held input). base64url: the
   * layout, the checkpoint's version and flags, the flags, the further roof stations' count, a mask of the non-zero
   * numbers and those numbers as Float64s, exact (migrationHull.selftest's census). It replaces gaps 274's spool and turn rate
   * (`motion`), 275's hand-picked integrator parts (`integrator`) and the spin's own extras (turbo-spin-275 to
   * thrust-flips-277; the spin retired in thrust-boosts-279): a fight from a keyframe alone still parted by tens
   * of metres on the rows' rounding and the gun's limit flag (the CTF probe: 23 m in 10 s; none now).
   */
  hull?: string;
  /** A destroyed hull exact (293), packed as `hull` is: a bot that meets a wreck rounded to its row takes another way. */
  wreck?: string;
  /** A wreck's thrown turret exact (293; sim/wreckTurrets.ts capture): its body's slot, pose, velocities, clocks and
   *  contacts, in flight or settled. The row carries its pose alone, and a turret in the air fell straight down. */
  turret?: string;
  /** A live bot's way (game/ai.ts BotDrive; gaps 274, G3): its route, cursor, mission and progress watchdog. */
  way?: BotDrive;
  /** A bot down when the keyframe is sealed (gaps 274 fix-up r2): its brain's two seeded streams' positions alone (the
   *  controller's, the planner's), which its next life draws on from on the old host; its way is no life it drives again. */
  streams?: BotDrive['streams'];
  /** A bot's brain beside its way (game/ai.ts BotBrain; 275), live or down: what it decides on from tick to tick, where
   *  it differs from the brain's construction. A down bot's is the brain its next life drives on from. Its numbers and
   *  ability clocks packed (MigrationBrain: base64url doubles, exact). */
  brain?: MigrationBrain;
}

/**
 * A brain record as a keyframe carries it (275; migrationState.ts packBrain): BotBrain with its numbers packed, `n` the
 * base64url of a little-endian u16 mask length, the mask of the numbers present and their Float64 values, and `a` the
 * ability clocks' Float64s. JSON's shortest round-trip text ran 18-20 characters a number, the packed form 10.7, and a
 * full field's keyframe (42 hulls, CTF, 60 s) came to 61 of the 64 chunks with them as text.
 */
export type MigrationBrain = Omit<BotBrain, 'n' | 'a'> & { n?: string; a?: string };

/** The retained state a newly elected host boots from (decrypted on the main thread with the host secret). */
export interface HostResumeState {
  modeCheckpoint?: NewModeCheckpoint | null;
  /**
   * The battle the state belongs to (round 3 A3; WelcomeMessage.battleId): the sealed keyframe's, which a resume keeps, or a
   * fallback restart's new one (migrationState.ts migrationFallback). Absent: 0, a match's first battle.
   */
  battleId?: number;
  /** The authority tick the keyframe describes. */
  tick: number;
  battleTimeMs: number;
  phase: 'countdown' | 'playing' | 'ended';
  frame: SnapshotFrame;
  entities: MigrationEntityExtras[];
  /**
   * The tick the extras (`entities`) were captured at: the keyframe's, when a newer frame's rows overlay its rows and move
   * `tick` on (migrationState.ts resumeStateFromRetained). Absent: `tick`.
   */
  keyframeTick?: number;
  /**
   * The battle clock (ms) the extras were captured at (round 2 U2): the keyframe's, while `battleTimeMs` moves on with a
   * newer frame's. The sim time between the two ages the extras (migrationState.ts resumeFrameGapS); a tick gap overstates
   * it when the old host dropped ticks. Absent: the tick gap.
   */
  keyframeBattleTimeMs?: number;
  /** The old host's authority clock (s) at `keyframeTick`, the clock a row's auxiliary times count on. Absent on an older keyframe. */
  timeS?: number;
  /**
   * The old host's battle clock (s) at `tick`, exact (275; AuthoritativeMatch.battleS, gone on to a newer frame by its
   * steps): the new authority's battle clock starts from it (MatchActorResume.battleS). Absent: `battleTimeMs` alone.
   */
  battleS?: number;
  /**
   * The hulls a mode revived between the keyframe and their newer rows, by wire id (audit M1, review round 2): the
   * keyframe's row has them destroyed, the newer row alive. Their extras describe the life they left.
   */
  revivedEntityIds?: number[];
  /**
   * The tick of each entity's newest `mode_respawn` this seat was told of after the keyframe, by authoritative id: a revive
   * of a hull that was alive (a Turbo Ball goal's kick-off) leaves both its rows alive.
   */
  respawnTicks?: [id: string, tick: number][];
  /**
   * The tick of the newest Turbo Ball event of each kind that sets the ball's idle clock this seat was told of after the
   * keyframe (`shot`, `ram`, `reset`, `goal`; bot-turbo-anatomy-282). Present (perhaps empty) when the seat kept them:
   * the replay then dates the clock from them where its own ball events part from them (migrationState.ts replayWindow).
   */
  ballHitTicks?: [kind: string, tick: number][];
  /**
   * The window between the keyframe and the seat's newest frame, to be played again (276; migrationState.ts
   * replayWindow): present when a newer frame overlays the keyframe and the two can be stepped between. The actor is
   * built on the keyframe's clocks (resumeClocksOf), restored from the keyframe's own frame, and stepped `steps` times;
   * the state's frame (the keyframe's rows with the seat's newer rows over them) corrects the play.
   */
  replay?: HostResumeReplay;
}

/** What a replay reads beside the merged state (HostResumeState.replay; 276). */
export interface HostResumeReplay {
  /** The keyframe's own frame: its rows, meta, mode view, props and destruction at its tick. */
  frame: SnapshotFrame;
  /** The keyframe's battle clock (ms) and the old host's exact float clock (s) at its tick. */
  battleTimeMs: number;
  battleS: number;
  /** The old host's steps from the keyframe to the seat's newest frame (by the two battle clocks). */
  steps: number;
  /** The seat's own hull (its frame's viewer, by wire id): the mode view the frame shows is the one served it. */
  viewerEntityId: number | null;
}

export interface HostBootConfig {
  roomId: string;
  matchId: string;
  generation: number;
  mapId: string;
  mode: string;
  seed: number;
  seats: HostBootSeat[];
  bots: HostBootBot[];
  countdownS: number;
  battleLimitS?: number | null;
  /** The per-match secret the seat tokens are signed with (never leaves the host's browser). */
  hostSecret: string;
  /** Where the collision manifests are served (`<base>/index.json`, `<base>/<map>.json`); null = the bare height field. */
  manifestBase: string | null;
  /** The world kernels' module URL (?simKernels=wasm, src/world/wasmWorldKernels.ts); absent or null: the TypeScript. Host-local, never sealed. */
  simKernelsUrl?: string | null;
  /**
   * A migration: boot at this state, at the tick the main thread computed (the keyframe's plus the wall time since).
   * `holdForSeats` names the players the new host waits for before its world moves (the resume hold, matchHostCore.ts):
   * the seats that were in the match when the old host went, the elected seat among them and the old host not.
   */
  resume: (HostResumeState & { resumeTick: number; holdForSeats?: readonly string[] }) | null;
  /** The snapshot rate for the near tier (SNAPSHOT_HZ when absent; a divisor of the tick rate). */
  snapshotHz?: number;
  /** The room's team arrangement (sides, wave size, enemy nation, score target, respawn, Mars settings): with the mode it names the ruleset the actor plays by (hostRuleset.ts). Absent on a pre-lane sealed config: the mode's own table. */
  arrangement?: TeamArrangement | null;
  /** A Frontline room's campaign operation: its clock and difficulty bend the ruleset. */
  campaignOperationId?: string | null;
}

export interface HostMatchReport {
  matchId: string;
  generation: number;
  tick: number;
  phase: 'loading' | 'countdown' | 'playing' | 'ended';
  verdict?: { result: 'alpha' | 'bravo' | 'draw'; reason: string };
}

export interface HostCoreStats {
  tick: number;
  phase: string;
  clients: number;
  bytesOut: number;
  bytesIn: number;
  snapshots: number;
  keyframes: number;
  migrationKeyframes: number;
  tickP95Ms: number;
  /** The actor loop's tick cost (P3 certification, 2026-09-28): the median, the mean and the worst tick, and the loop's stalls. */
  tickP50Ms: number;
  tickMeanMs: number;
  tickMaxMs: number;
  tickCount: number;
  droppedTicks: number;
  stalls: number;
  lateWakeupMaxMs: number;
  verdict: string | null;
  /** The snapshot rate the actor publishes at (Hz). */
  snapshotHz: number;
  /** Snapshots skipped for a slow peer (its channel's bufferedAmount over the skip bound): never delayed, never queued (P3b). */
  snapshotSkips: number;
  /** Rows the interest tiers refreshed per tier (near, mid, far) and held over, and the tier populations of the newest snapshot summed over the viewers (P3b). */
  interest: { published: [number, number, number]; held: number; population: [number, number, number] };
  /** Own-row hints applied and refused after a migration (P3b: the migration seed for hulls this host could not see). */
  resumeHints: { applied: number; rejected: number };
  /**
   * The resume hold of a migrated host (null for a fresh boot, or a resume nobody else was in): how long the world stood
   * still, why it moved ('seats': every awaited seat was back; 'timeout': RESUME_HOLD_MS ran out; null: still holding),
   * and how many of the awaited seats came back in time.
   */
  resumeHold: { heldMs: number; released: 'seats' | 'timeout' | null; awaited: number; arrived: number } | null;
}

/**
 * A standby host's preparation (2026-10-14, the MP stream): what a boot of this match will need before any actor —
 * the battlefield's collision world (the mode's variant, from the manifests) and the roster's combat anatomy. A seat
 * that may host prepares its host thread while it plays as a peer, so an election boots the actor at once instead of
 * loading the thread, the world and the fleet while every seat waits (§13.21).
 */
export interface HostPrepareConfig {
  mapId: string;
  mode: string;
  manifestBase: string | null;
  simKernelsUrl?: string | null;
  /** The vehicles the match fields (seats and bots): the calibration groups the host loads. */
  specIds: string[];
  /** The match fields bots: the authority's bot navigation grid is built too (the dearest part of its creation). */
  bots?: boolean;
}

export type HostToWorkerMessage =
  | { type: 'boot'; config: HostBootConfig }
  /** Load the world and the fleet a later boot will use (a standby host thread; ignored once a boot began). */
  | { type: 'prepare'; prepare: HostPrepareConfig }
  // playerId: the room-authenticated peer behind the link (the relayed signal's `from`; the host's own id on the loopback)
  | { type: 'link_open'; peer: number; label: string; playerId: string }
  | { type: 'link_frame'; peer: number; bytes: ArrayBuffer }
  | { type: 'link_close'; peer: number }
  | { type: 'link_pressure'; peer: number; bufferedAmount: number }
  /** The room removed this player mid-match: drop its seat and refuse its token (MatchActor.revokeSeat). */
  | { type: 'seat_revoke'; playerId: string }
  | { type: 'stop'; reason: CloseReasonId; detail: string }
  | { type: 'stats' };

export type WorkerToHostMessage =
  /**
   * `kernels`: whether the booted world steps on the world kernels, and why not (the page reports it: simKernelsReport.ts).
   * `timings`: the boot's ms from its start: the world (built, or the standby's), the fleet's anatomy, the actor, and in all.
   */
  | { type: 'ready'; tick: number; entities: number; resumed: boolean; kernels?: SimKernelsStatus;
    timings?: { worldMs: number; fleetMs: number; actorMs: number; bootMs: number; prepared: boolean } }
  /** A standby's preparation finished (`ok` false: the boot will build its own world); `ms` from the prepare to the end. */
  | { type: 'prepared'; ok: boolean; ms: number; error?: string }
  | { type: 'boot_failed'; error: string }
  | { type: 'link_send'; peer: number; bytes: ArrayBuffer }
  /** The actor closed the link: the main thread sends the wire CLOSE and closes the channel. */
  | { type: 'link_close'; peer: number; reason: CloseReasonId; detail: string }
  | { type: 'report'; report: HostMatchReport }
  | { type: 'stats'; stats: HostCoreStats }
  | { type: 'log'; level: 'info' | 'warn' | 'error'; message: string; fields?: Record<string, unknown> };

/** One end of the main ↔ Worker channel (a Worker / `self` in the browser, an in-process pair in the receipts). */
export interface HostPort<Out, In> {
  post(message: Out, transfer?: ArrayBuffer[]): void;
  onMessage(listener: (message: In) => void): () => void;
  close(): void;
}

/** An in-process port pair (the receipts, the headless host): messages cross on a microtask, buffers are handed over as they are. */
export function createHostPortPair<A, B>(): { main: HostPort<A, B>; worker: HostPort<B, A> } {
  const toWorker = new Set<(message: A) => void>();
  const toMain = new Set<(message: B) => void>();
  let closed = false;
  const main: HostPort<A, B> = {
    post(message) { if (closed) return; queueMicrotask(() => { if (!closed) for (const listener of [...toWorker]) listener(message); }); },
    onMessage(listener) { toMain.add(listener); return () => { toMain.delete(listener); }; },
    close() { closed = true; toWorker.clear(); toMain.clear(); },
  };
  const worker: HostPort<B, A> = {
    post(message) { if (closed) return; queueMicrotask(() => { if (!closed) for (const listener of [...toMain]) listener(message); }); },
    onMessage(listener) { toWorker.add(listener); return () => { toWorker.delete(listener); }; },
    close() { closed = true; toWorker.clear(); toMain.clear(); },
  };
  return { main, worker };
}

/** The event kinds the host rides inside wire EVENT messages for migration (defined with the client's store). */
export { MIGRATION_EVENT_KIND } from '../match/migrationStore.ts';

/** The host's own loopback link number. */
export const HOST_LOOPBACK_PEER = 0;

/**
 * The most a HELLO that arrives during a host's boot waits for its WELCOME, as the host tells the seat (wire HOLD, round 3
 * B1/X6): what is left of the boot's bound, then the resume hold when the boot may await seats (one not yet configured may).
 * Its one teller is the host runtime, to every link before its actor runs (matchHost.ts bootHoldNotice, from its own boot
 * timer's bound and RESUME_HOLD_MS; round 4 F0: the core told its peers, once its Worker had evaluated). Rounded up to
 * whole milliseconds, within the wire's u32.
 */
export function bootHoldNoticeMs(bootLeftMs: number, holdMs: number, config: Pick<HostBootConfig, 'resume'> | null): number {
  const awaitsSeats = holdMs > 0 && (config === null || (config.resume?.holdForSeats?.length ?? 0) > 0);
  return Math.min(0xffffffff, Math.ceil(Math.max(0, bootLeftMs) + (awaitsSeats ? holdMs : 0)));
}
