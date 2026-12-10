import { PLAYER_ACTION_BITS } from '../../sim/playerActions.ts';
/**
 * Multiplayer v2 wire vocabulary, limits and quantization.
 *
 * Every number here is part of the client/server contract documented in
 * README.md. Bump WIRE_VERSION when a layout changes; bump PROTOCOL_VERSION
 * when the handshake or the semantics of a message change.
 */

// Vehicle controls widen action words and add auxiliary state plus smoke envelopes.
// 4 (destruction, 2026-10-07): snapshots carry the destruction log (SNAPSHOT_FLAGS.HAS_DESTRUCTION, destructionLog.ts)
// and the event kinds gain structure_stage, structure_breach and terrain_crater.
// 5 (physics, 2026-10-10): entity rows carry a wreck's turret body (ROW_GROUP.WRECK_BODY): its pose while it flies and
// where it lies once it sleeps, the authority's (sim/wreckTurrets.ts).
// 6 (the MP stream, 2026-10-13): a snapshot's destroyed-prop set is the smaller of a gap list and a bitset over the
// obstacle index (destroyedSet.ts) — wire 5's list was capped at 4,096 and the encoder threw past it, below Monsoon's
// 9,119 crushable props; now any legal set fits (at most 8 KB).
// 7 (the MP stream, 2026-10-15): a delta's viewer names only the movement checkpoint values that changed since its
// baseline's (a mask and those values; the version byte's high bit marks it): 253 -> ~152 bytes a snapshot while driving.
// 8 (mp-scale-251, 2026-10-24): an event's payload is a tagged binary value instead of JSON (eventPayload.ts: keys from a
// fixed table, numbers as varints at 4 decimals), length-prefixed: a 14v14 viewer's event bytes fall by about two thirds.
// 9 (consumables-260, 2026-10-26): the viewer's equipment multipliers gain `power` (VIEWER_EQUIPMENT), a Governor
// Override's engine burst (sim/consumableRules.ts), so the predictor drives at the authority's power.
// 10 (audit M8, 2026-11-02): ENTITY_FLAGS gains TUMBLING, the hull's rigid phase itself (src/sim/hullBodyMode.ts), and
// STACKED, the hull bearing on another hull (tankBodyContacts.ts hullBearsOnBody); the row's status word becomes a varint
// (18 bits; 1 to 3 bytes, a flagless row's 1 where the u16 took 2). Before, a client rebuilt the tumble as
// overturned-or-righting and judged a stack from a support cache its copy of the hull never filled, so the prediction
// world's tank contacts and the authority's split the same pair (src/mp/match/hullBodyRow.ts).
// 11 (round 2 of the 2026-11-02 audit, 2026-11-05): two snapshot additions. (a) U27: SNAPSHOT_FLAGS.HAS_DESTROYED_FALLS
// and, as the frame's last field, each index of its destroyed set's fall (destroyedSet.ts writeDestroyedFalls;
// src/sim/obstacleFall.ts: cause and heading in a byte, none where the viewer may not read them), so a late joiner lays a
// prop as it fell, not as a ram toward +Z; the falls take only the room the frame leaves under MAX_MESSAGE_BYTES (past it
// they travel as none), so they never stop a keyframe. (b) U31:
// SNAPSHOT_FLAGS.HAS_UNSEEN_SHELLS and, after the shells, the rounds this viewer was shown that left its view still in
// flight (codec.ts writeUnseenShells), so a client tells a spotting loss from an end. Round 3 (2026-11-05, unreleased with
// it, so no further bump): WELCOME ends with a u32 battleId, RESUME_HINT with a varint of the row's body bits, and HOLD
// (type 22) is new (README.md).
// 12 (improve-271 plan 020, release 273): a delta's mode-state JSON or smoke text equal to its acknowledged baseline's is
// not resent. With HAS_MODE_STATE the mode state's varint length 0 means the baseline's (a mode state is a JSON object,
// never empty); the meta's smoke text is written with its length plus one, 0 meaning the baseline's. No flag bit (bit 7
// of SNAPSHOT_FLAGS stays free). Every mode but Standard sent its whole mode state to every viewer in every snapshot: in
// Capture the Flag it was most of a viewer's snapshot bytes although it rarely changes (codec.ts KEEPS_BASELINE).
// 13 (air-support-275): a control's actionBits is a u32 (was u16): Air Support's sixth call-in (the Maverick run) needs a
// seventeenth action bit (sim/playerActions.ts STRIKE_MISSILE). A control is 18 B (was 16).
export const WIRE_VERSION = 13;
/**
 * 2 (P3b, 2026-09-29): entity rows carry the authority tick they were captured at (`EntityRow.tick`, ROW_GROUP.AGE on the
 * wire when it predates the packet) so the host's interest tiers may hold a far entity's row across snapshots and the
 * client interpolates it at its own cadence; the client sends RESUME_HINT after a migration. The frame layout is
 * otherwise unchanged (WIRE_VERSION stays 1: the handshake is where a mismatch is caught, cleanly, as PROTOCOL_VERSION).
 */
// 4: complete module health uses a 32-bit word (wire layout 3).
// 7 (2026-10-13, SSOT 2.19): tank id schema 2 (src/vehicles/tankIdAliases.ts). Builds of two id schemas never share a
// match: a swapped id would name another vehicle on the other side.
// 8 (ID.04/05, SSOT 2.19): tank id schema 3, the bulk rename (130 ids, 27 swaps).
// 9 (release 252, 2026-10-25): wire 8 (mp-scale-251's binary event payloads, per-viewer keyframe slots and budgets),
// rooms sized by each mode's ruleset, the authority's equipment validation (equipment-249) and detMath in the authority:
// a 251 tab and a 252 tab never share a match (the joining side reads "Refresh to join this match").
// 10 (consumables-260, 2026-10-26): wire 9 and the consumable catalog (each seat's consumables; consumable_used names
// its item and charges): a 259 tab and a 260 tab never share a match.
// 11 (the 2026-11-02 audit, round 1): wire 10, the TUMBLING and STACKED row flags the clients' hull copies restore their
// body mode and their tank contacts from (audit M8); and the host handover a migration seals, which two builds would read
// differently: the mode checkpoint's objective pitch (`ModeCheckpoint.objectives`, M1), every tank's life
// (`ModeCheckpoint.lives`, M4: an older checkpoint derives them) and the pillboxes' booked points
// (`NewModeCheckpoint.fortified`, M1); a resumed verdict (`AuthoritativeMatch.restoreVerdict`, M1: a keyframe sealed after
// the verdict resumed as a running match); the extras' combat counters (`MigrationEntityExtras` moduleHp, fire, reloads,
// magazines, consumables, auxiliary) and the resume state's keyframeTick, timeS, revivedEntityIds and respawnTicks (M1);
// and the room's adminLocked (M2).
// 12 (round 2 of the 2026-11-02 audit, 2026-11-05): wire 11, the destroyed list's falls (U27) and the unseen rounds (U31);
// and the host handover a migration seals, which an older build would misread (round 2 U2, mp-resume): the extras'
// reload channels at rest as null and the consumables' and auxiliary kit's at-rest fields absent (`MigrationEntityExtras`,
// hostProtocol.ts: only what differs from a fresh host's state), and the resume state's keyframeBattleTimeMs.
// Round 3 (mp-resume, 2026-11-05; still unreleased, so 12 carries it): the battle's identity (WelcomeMessage.battleId: 0 for
// a match's first battle, kept by every resume through the sealed keyframe's battleId, new for a fallback restart; a client
// judges a restart by it, round 3 A3), the resume hint's body bits (ResumeHintMessage.flags: the new host seats the hint's
// contact and body mode as a row's, round 3 A14) and the held seat's HOLD notice (HoldMessage: a host that holds a HELLO
// through its boot or its resume hold says how long, round 3 B1/X6).
// 13 (improve-271 plan 020, release 273): wire 12, a snapshot's mode state and smoke text kept from its baseline: a 272 tab
// and a 273 tab never share a match.
// 14 (japan-274, 2026-11-20, SSOT 2.19): tank id schema 4, the STC-1 (type90_kyumaru) folded into the STC-2 (type90a):
// a tab that still offers the STC-1 and one that resolves it never share a match.
// 15 (air-support-275): wire 13, the u32 action bits and the Maverick run's call-in (a sixth AirStrikeKind in the mode
// state, the checkpoint and the call events): a 274 tab and a 275 tab never share a match. The Rooms Worker ships first.
// turbo-spin-275, unreleased with it (no further bump): Turbo and the air spin (action bits 18 and 19, the mask derived
// from the action table), F's airborne meaning (a flip or roll, not the rocket's re-boost), the movement checkpoint's
// version 10 (the spin in progress, its 64th value), the migration extras' turboReadyIn and airSpin, and the
// tank_turbo and tank_air_spin events.
// flip-boost-276 (no bump: the match build's prediction and authority digests already part builds that differ): the air
// spin a dodge, the movement checkpoint's version 11 (flag bit 13, the flight's dodge spent), the migration extras'
// airSpinReadyIn and the spent dodge's, and tank_air_spin's readyS.
// thrust-boosts-279 (rides 279's 18, Main's ruling): the air spin a boost, nozzles as plain force vectors and five a
// flight; the movement checkpoint's version 12 (its 64th value the boost, flag bits 13-15 the boosts spent), which the
// migration keyframe's hull exact carries in its version and flag bytes (no field of its own).
// 16 (combined-arms-276, release 276): a new battle mode id, Combined Arms (BATTLE_MODE_IDS), which a 275 Rooms Worker or
// tab would refuse or play as Standard: a 275 tab and a 276 tab never share a match. The wire is unchanged (13). The Rooms
// Worker ships first. One bump for the release: a later 276 change rides 16 unreleased.
// 17 (aircraft-solid-277, release 277): the authority's air rules, which a 276 build plays differently: a round or a drone
// strikes an Air Support aircraft where its path enters the airframe's boxes, of either side (friendly fire), and a downed
// aircraft's wreck is a solid the hulls meet and the rounds stop on (the mode state's `air.wrecks`, the migration
// checkpoint's `wrecks`). The wire is unchanged (13). The Rooms Worker ships first. A later 277 change rides 17 unreleased.
// 18 (mp-migration-drift-279, release 279): the migration keyframe a 278 build cannot read (each live hull exact, 276's
// `hull` for 275's `motion`, `integrator` and the spin's extras; the brains and ways; the authority's kill-credit
// ledgers) and authority rules a 278 build plays otherwise (a damaged gun's dispersion online, one weapons order, one
// contact footprint). The keyframe now names its own layout as well (migrationState.ts MIGRATION_KEYFRAME_LAYOUT), which
// refuses a keyframe of another build between peers the HELLO's build check admits (the authority's code differs
// alone, or an unstamped build). The wire is unchanged (13). A later 279 change rides 18 unreleased.
// 19 (sword-tanks-281, release 281): the Sword Tanks mode a 279 build does not know (its blades are authority rules and
// ride the migration keyframe, layout 2), and its two events, `tank_blade` and `tank_clash`, named in EVENT_KIND_NAMES
// instead of riding kind 255 inline. The wire is unchanged (13). A later 281 change rides 19 unreleased.
// 20 (sword-combos-283, release 283): Sword Tanks' moves, a 281 build plays otherwise (its blade swings with the turret;
// a 283 blade swings only in a move's path, and stamina, stances, parries and module damage are authority rules), the two
// attack bits SWORD_LIGHT and SWORD_HEAVY (bits 20 and 21 of the u32), three named events (`tank_move`, `tank_parry`,
// `tank_sword_refused`) and the migration keyframe's layout 3 (the blade's moves). The wire is unchanged (13). A later 283
// change rides 20 unreleased: so does the WELCOME's ruleset leaving out its mode's own sword table (mp/rulesetWire.ts),
// which a 281 build would read as no blade at all; that build is turned away at this handshake.
export const PROTOCOL_VERSION = 20; // wire 13 (u32 action bits)

export const TICK_HZ = 60;
/**
 * The near tier's snapshot rate (P3b, 2026-09-29; docs/MULTIPLAYER-V2.md §13.9): 20 Hz, as §13.3 designed — the 14v14
 * soak at 30 Hz stayed over the host's 4 Mbit/s line with the interest tiers (4,201 kbit/s median) and at 20 Hz landed
 * at 3,114 with the same desync and migration figures; the interpolation delay (two intervals) is the one measurable
 * cost. A host may name another divisor of TICK_HZ in its WELCOME; the client adopts it.
 */
export const SNAPSHOT_HZ = 20;
export const TICK_MS = 1000 / TICK_HZ;

export const MAX_ENTITIES = 64;
export const MAX_SHELLS = 256;
export const MAX_SEATS = 64;
export const MAX_CONTROLS_PER_INPUT = 3;
export const MAX_EVENTS_PER_MESSAGE = 64;
/** Destroyed props one snapshot can name: every obstacle index 0..MAX_DESTROYED_INDEX (wire 6, destroyedSet.ts). */
export const MAX_DESTROYED_PER_SNAPSHOT = 0x10000;
export const MAX_ERA_PER_ROW = 4096;
export const MAX_MOVEMENT_VALUES = 64;

/** Byte bounds: the decoder rejects anything larger before allocating. */
export const MAX_MESSAGE_BYTES = 64 * 1024;
export const MAX_CLIENT_MESSAGE_BYTES = 4 * 1024;
export const MAX_ID_BYTES = 64;
export const MAX_NAME_BYTES = 96;
export const MAX_TOKEN_BYTES = 1024;
export const MAX_BUILD_BYTES = 64;
export const MAX_DETAIL_BYTES = 240;
export const MAX_CHAT_CHARS = 240;
export const MAX_CHAT_BYTES = MAX_CHAT_CHARS * 4;
export const MAX_EVENT_JSON_BYTES = 4096;
export const MAX_RULESET_JSON_BYTES = 4096;
export const MAX_MODE_STATE_JSON_BYTES = 8192;
export const MAX_REASON_BYTES = 64;

/** Entity ids are 1..MAX_ENTITIES; 0 means "no entity" (a spectator viewer). */
export const NO_ENTITY = 0;
/** Seat ids are 0..MAX_SEATS-1; 255 means "no seat" (a bot). */
export const NO_SEAT = 255;
/** Tick sentinel for "none" in u32 tick fields. */
export const NO_TICK = 0xffffffff;

export const MESSAGE_TYPE = Object.freeze({
  // client -> server
  HELLO: 1,
  INPUT: 2,
  SNAPSHOT_ACK: 3,
  PING: 4,
  CHAT: 5,
  LEAVE: 6,
  /** After a host migration: the viewer's own newest authority row from the old host (P3b; the actor bounds it). */
  RESUME_HINT: 7,
  // server -> client
  WELCOME: 16,
  SNAPSHOT: 17,
  EVENT: 18,
  PONG: 19,
  CLOSE: 20,
  ERROR: 21,
  /**
   * Before the WELCOME (round 3 B1/X6, protocol 12): this host holds the seat's HELLO (its boot, its resume hold) and
   * answers within `holdMs`. The seat's stall clock allows that long (MatchClient receiveHold); a host that announces
   * nothing leaves the clock as it was.
   */
  HOLD: 22,
} as const);

/** Finite reasons for CLOSE, ERROR and LEAVE. */
export const CLOSE_REASON = Object.freeze({
  NONE: 0,
  PROTOCOL_VERSION: 1,
  BAD_TOKEN: 2,
  TOKEN_EXPIRED: 3,
  SEAT_TAKEN: 4,
  ROOM_UNKNOWN: 5,
  ROOM_CLOSED: 6,
  MALFORMED: 7,
  RATE_LIMITED: 8,
  BACKPRESSURE: 9,
  HELLO_REQUIRED: 10,
  INPUT_TOO_FAR_AHEAD: 11,
  UNEXPECTED_MESSAGE: 12,
  SERVER_DRAIN: 13,
  CLIENT_LEAVE: 14,
  REPLACED: 15,
  IDLE_TIMEOUT: 16,
  ORIGIN_FORBIDDEN: 17,
  PAYLOAD_TOO_LARGE: 18,
  MATCH_ENDED: 19,
  INTERNAL_ERROR: 20,
  CHAT_REJECTED: 21,
  NOT_SEATED: 22,
  CAPACITY: 23,
} as const);
export type CloseReasonId = typeof CLOSE_REASON[keyof typeof CLOSE_REASON];
export const CLOSE_REASON_NAMES: readonly string[] = Object.freeze(
  Object.entries(CLOSE_REASON).sort((a, b) => a[1] - b[1]).map(([name]) => name.toLowerCase()),
);

export const TEAM = Object.freeze({ ALPHA: 0, BRAVO: 1, SPECTATOR: 2 } as const);
export type TeamId = typeof TEAM[keyof typeof TEAM];
export const TEAM_NAMES = Object.freeze(['alpha', 'bravo', 'spectator'] as const);

export const PHASE = Object.freeze({ LOADING: 0, COUNTDOWN: 1, PLAYING: 2, ENDED: 3 } as const);
export type PhaseId = typeof PHASE[keyof typeof PHASE];

export const VERDICT = Object.freeze({ NONE: 0, ALPHA: 1, BRAVO: 2, DRAW: 3 } as const);
export type VerdictId = typeof VERDICT[keyof typeof VERDICT];

export const HELLO_CAPABILITY = Object.freeze({
  /** The client presents immediate own-shot feedback (v1 shotFeedbackVersion 1). */
  SHOT_FEEDBACK: 1 << 0,
} as const);

/** Reload channel phases, two bits each in the status word. */
export const RELOAD_KIND = Object.freeze({ READY: 0, SHELL: 1, INTRA_CLIP: 2, MAGAZINE: 3 } as const);
export const RELOAD_KIND_NAMES = Object.freeze(['ready', 'shell', 'intraClip', 'magazine'] as const);

/** Eleven presentation flags, identical values to v1's SNAPSHOT_FLAGS (src/sim/worldSnapshot.ts). */
export const ENTITY_FLAGS = Object.freeze({
  DESTROYED: 1 << 0,
  BURNING: 1 << 1,
  FIRING: 1 << 2,
  SPOTTED: 1 << 3,
  SPECIAL_ACTIVE: 1 << 4,
  SPECIAL_PENDING: 1 << 5,
  AIRBORNE: 1 << 6,
  OVERTURNED: 1 << 7,
  AUTO_RIGHTING: 1 << 8,
  /**
   * The rigid phase (wire 10, audit M8): tumbling or righting (src/sim/hullBodyMode.ts). OVERTURNED and AUTO_RIGHTING are
   * its sub-states; a plain tumble (a hull rolling on the ground after a stack kick or a landing on its side) is this bit
   * alone, which the tank contacts read as a dynamic body (tankBodyContacts.ts isDynamicBodyContact).
   */
  TUMBLING: 1 << 9,
  /**
   * The hull is supported by another hull or elevated above its own static support (wire 10, audit M8): on a roof, held
   * by the contact pass, or riding more than 0.5 m above its own static support, a plain jump included
   * (tankBodyContacts.ts hullBearsOnBody, the dynamic-contact term). A client's copy of the hull has neither a contact
   * pass nor a support cache, so its tank contacts read this bit instead (src/mp/match/hullBodyRow.ts).
   */
  STACKED: 1 << 10,
} as const);
export const ENTITY_FLAG_BITS = 11;

/**
 * The authority holds a seat's last control this many ticks past its last fresh one, then releases drive and fire
 * (keeping aim and ammunition): v1's 500 ms (server/match/inputBuffer.ts). The seat's prediction replays a gap in its
 * own controls on the same rule (prediction.ts), so a stall longer than the hold does not snap the hull back.
 */
export const HELD_INPUT_LEASE_TICKS = 30;

/** Per-tick control flags. */
export const CONTROL_FLAGS = Object.freeze({
  FIRE_HELD: 1 << 0,
  BRAKE: 1 << 1,
  AIM_LOCKED: 1 << 2,
} as const);

/** Edge-triggered actions (identical to v1 PLAYER_ACTION_BITS). */
/** The simulation's action bits (src/sim/playerActions.ts): one table for the solo step and the wire. */
export const ACTION_BITS = PLAYER_ACTION_BITS;
/**
 * Every action bit the table defines (turbo-spin-275, at the coordinator's ask: three 275 lanes add bits, so the mask is
 * derived, never written by hand): the OR of PLAYER_ACTION_BITS, so a new row is on the wire with no second edit, and a
 * bit no row names is refused both ways (codec.ts). Bits 0-15 are the u16's (FPV launch/return, the supply drops, Air
 * Support's call-ins: Air Support reads the two supply-drop bits as its artillery and recon, sim/playerActions.ts
 * AIR_STRIKE_BITS; sim/airSupport.selftest.mjs checks no mode reads both); 16 the Maverick run (wire 13's u32); 17 death-flow-275's scuttle; 18 and 19
 * Turbo and the air spin. src/mp/wire/actionBitMask.selftest.mjs pins the derivation.
 */
export const ACTION_BIT_MASK = Object.values(PLAYER_ACTION_BITS).reduce((mask, bit) => (mask | bit) >>> 0, 0);

/** Shell types the fleet authors; unknown types encode as OTHER. */
export const SHELL_TYPE_NAMES = Object.freeze(['AP', 'APCR', 'APFSDS', 'HEAT', 'HE', 'DRONE'] as const);
export const SHELL_TYPE_OTHER = 255;
export const SHELL_FLAGS = Object.freeze({ GUIDED: 1 << 0 } as const);

/** Snapshot header flags. */
export const SNAPSHOT_FLAGS = Object.freeze({
  KEYFRAME: 1 << 0,
  HAS_VIEWER: 1 << 1,
  HAS_MODE_STATE: 1 << 2,
  HAS_VERDICT: 1 << 3,
  /** The packet carries destruction log entries (docs/DESTRUCTION.md §8.2). */
  HAS_DESTRUCTION: 1 << 4,
  /** The packet names rounds this viewer was shown that left its view in flight (wire 11, SnapshotFrame.unseenShells). */
  HAS_UNSEEN_SHELLS: 1 << 5,
  /** The packet ends with a fall for each index of its destroyed set (wire 11, destroyedSet.ts writeDestroyedFalls). */
  HAS_DESTROYED_FALLS: 1 << 6,
} as const);
/**
 * How long a round that left a viewer's view in flight stays named in its snapshots (wire 11, round 2 U31): ten snapshots
 * at 20 Hz, so a lost one does not lose the mark. Fixed, whatever becomes of the round, so the mark never tells its end;
 * a mark ends sooner only when its round is in view again, or when a burst past MAX_SHELLS departures takes its place
 * (server/match/unseenShellMarks.ts, round 3 A13).
 */
export const UNSEEN_SHELL_MARK_TICKS = TICK_HZ / 2;

/** Entity row groups (a varint mask, low bits are the motion groups that change every interval). */
export const ROW_GROUP = Object.freeze({
  POS_ABS: 1 << 0,     // 3 x i32 mm
  POS_REL: 1 << 1,     // 3 x i16 mm, relative to the baseline row
  VEL: 1 << 2,         // i16 speed cm/s along yaw, i16 vertical speed cm/s
  YAW: 1 << 3,         // u16 turn
  TILT_ABS: 1 << 4,    // pitch, roll u16 turns
  TILT_REL: 1 << 5,    // pitch, roll i8 turn deltas
  TURRET: 1 << 6,      // turretYaw, gunPitch u16 turns
  HP: 1 << 7,          // u16
  MAX_HP: 1 << 8,      // u16
  RELOAD: 1 << 9,      // remaining, total u16 (2 ms units)
  GUN_RELOAD: 1 << 10, // remaining, total u16 (2 ms units)
  MAGAZINE: 1 << 11,   // rounds u8, capacity u8
  AMMO: 1 << 12,       // 3 x varint
  STATUS: 1 << 13,     // varint status word (kinds, slot, mirror bit, flags; wire 10, was u16)
  ERA_ADD: 1 << 14,    // varint count + gap-coded plate indices added to the baseline set
  ERA_RESET: 1 << 15,  // varint count + gap-coded plate indices replacing the set
  /**
   * varint age = packet tick − the tick the row was captured at (P3b interest tiers, 2026-09-29): present only when
   * the row predates its packet (a keyframe carrying a held row, or a delta whose row was refreshed before this packet);
   * a patched row without it was captured at the packet's tick. A row a delta leaves untouched keeps its baseline tick.
   */
  AGE: 1 << 16,
  AUXILIARY: 1 << 17,
  /**
   * u8 flags (bit 0 a body, bit 1 asleep), then with a body 3 × i32 mm and 4 × i16 quaternion units (WRECK_BODY_Q_SCALE):
   * a wreck's turret frame where its rigid body lies (physics lane, wire 5). Sent while it changes; flags 0 = no body.
   */
  WRECK_BODY: 1 << 18,
} as const);
/** The widest row mask the decoder admits (19 groups). */
export const ROW_GROUP_MASK_MAX = (1 << 19) - 1;
/** A wreck body's quaternion components as i16: ±1 = ±WRECK_BODY_Q_SCALE. */
export const WRECK_BODY_Q_SCALE = 32767;

/** Status word layout. */
export const STATUS_RELOAD_KIND_SHIFT = 0;
export const STATUS_GUN_RELOAD_KIND_SHIFT = 2;
export const STATUS_SHELL_SLOT_SHIFT = 4;
export const STATUS_GUN_RELOAD_MIRRORS = 1 << 6;
export const STATUS_FLAGS_SHIFT = 7;
/** The widest status word the decoder admits (wire 10: 7 + ENTITY_FLAG_BITS bits, a varint). */
export const STATUS_WORD_MAX = (1 << (STATUS_FLAGS_SHIFT + ENTITY_FLAG_BITS)) - 1;

/** Quantization: integers on the wire, SI units in the simulation. The seat control's four are the core's (sim/seatControl.ts). */
export { AIM_DISTANCE_SCALE, AIM_PITCH_UNITS, ANGLE_TURN_UNITS, CONTROL_AXIS_SCALE } from '../../sim/seatControl.ts';
export const POSITION_SCALE = 1000;          // mm
export const VELOCITY_SCALE = 100;           // cm/s (tanks)
export const SHELL_VELOCITY_SCALE = 10;      // dm/s (shells fly at up to 1800 m/s)
export const RELOAD_MS_UNITS = 2;            // u16 in 2 ms steps (max 131 s)
export const MULTIPLIER_SCALE = 1000;        // u16, max 65.535
export const MAX_POS_REL_MM = 32767;
export const MAX_TILT_REL_UNITS = 127;
export const INPUT_MARGIN_UNKNOWN = 127;

/** Module and crew order of the viewer prediction section. */
export const VIEWER_MODULES = Object.freeze(['engine', 'transmission', 'trackL', 'trackR', 'turretRing', 'gunMount', 'gun', 'missileRack', 'feedSystem', 'roofGun', 'autoloader', 'ammoRack', 'fuelTank', 'radio', 'optics'] as const);
export const VIEWER_CREW = Object.freeze(['driver', 'gunner'] as const);
// wire 9 (2026-10-26): `power`, a Governor Override's engine burst (sim/consumableRules.ts), so the predictor drives
// what the authority drives
export const VIEWER_EQUIPMENT = Object.freeze(['traverse', 'turret', 'aimTime', 'bloom', 'power'] as const);
export const MODULE_STATE_NAMES = Object.freeze(['ok', 'yellow', 'red'] as const);

/** Known event kinds; 255 carries the type name inline. */
export const EVENT_KIND_NAMES = Object.freeze([
  'shell_fired', 'shell_hit', 'shell_impact', 'tank_destroyed', 'tank_ram', 'tank_fire',
  'tank_spotted', 'module_state', 'world_prop_destroyed', 'match_countdown', 'match_started',
  'match_ended', 'ammo_empty', 'ammo_depleted', 'ammo_selection_denied', 'consumable_used',
  'consumable_denied', 'magazine_reload', 'magazine_reload_denied', 'special_action',
  'special_action_denied', 'tank_self_right', 'tank_autoflip',
  // v2 server-originated
  'chat', 'roster', 'admin',
  // destruction (2026-10-07, wire 4): world state every viewer receives (docs/DESTRUCTION.md §8.1)
  'structure_stage', 'structure_breach', 'terrain_crater',
  // turbo-spin-275 (protocol 15): Turbo's leap and the air spin, the seat's own HUD and sound
  'tank_turbo', 'tank_air_spin',
  // sword-tanks-281 (protocol 19): a blade's strike and two blades' clash
  'tank_blade', 'tank_clash',
  // sword-combos-283 (protocol 20): a move started (the presentation plays its path), an attack parried or a guard broken,
  // and the seat's press refused (stamina, a stagger, a stance's swap)
  'tank_move', 'tank_parry', 'tank_sword_refused',
] as const);
export const EVENT_KIND_OTHER = 255;
