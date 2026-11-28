
/**
 * spotting.ts — WoT-style concealment & spotting simulation (pure logic,
 * node-runnable; selftest: src/sim/spotting.selftest.mjs).
 *
 * Model (locked by the camo/spotting charter):
 *  - Per-tank base camo (stationary / moving), plausible per platform role per
 *    docs/history/research/tank-roster.md (heavies are billboards, mediums sneak,
 *    modern MBTs sit between; smaller silhouettes rate higher).
 *  - Firing bloom: a shot costs most of the tank's OWN camo, decaying
 *    exponentially back over a few seconds. The loss fraction scales with
 *    the gun's caliber (fireCamoLossFor: 76 mm sheds ~64%, 120 mm ~80%).
 *  - Fire reveal resolves THROUGH the formula (r2): notifyFired pulls the
 *    shooter's next check to `now`, and while the bloom is flash-hot a
 *    shooter with no real foliage on the sightline is revealed by its
 *    muzzle flash past the camo-formula range (r5: never past the SPOTTER'S
 *    effective view range — WoT parity, firing only strips camo — nor past
 *    445 m, and hard LOS still gates). The old AI-side spotting-gate bypass
 *    is gone (ai.ts).
 *  - Equipment (EQUIPMENT table): camo net (+still camo), binoculars
 *    (+still view range), vents — injected via deps.getEquipment.
 *  - Bush/foliage concealment: vegetation discs intersecting the 2D line
 *    spotter→target add camo (capped). The 15 m proximity rule: while a
 *    tank's fire bloom is hot, foliage within 15 m of it turns transparent
 *    (muzzle flash lights it up) — bushes further back keep concealing.
 *  - Per-tank view range; a camo paint pattern adds a flat bonus (+3–4%)
 *    only when it matches the battlefield biome (WoT season rule — AUTO
 *    always matches; the gate lives in sim/camoPaint.ts camoSelectionBonus,
 *    stamped per hull as camoBonus and read through the getCamoBonus dep;
 *    r3, one rule for both drivers since 268).
 *  - spotRange = viewRange − (viewRange − 50) × targetCamo, clamped to
 *    [50 m, MAX_SPOT_RANGE_M]. Inside 50 m the spot is unconditional —
 *    WoT's proximity rule detects THROUGH houses/terrain (no LOS test).
 *  - Periodic checks (0.5–2 s by proximity, staggered per target — never
 *    per-frame) with a 5 s spotted linger after the last successful check.
 *  - Sixth sense (r8): the raw per-team spotted state (isSpotted) flips the
 *    instant a check passes — enemies aim/fire on it — but the PLAYER only
 *    learns of it SIXTH_SENSE_DELAY_S later, and only for the lamp's display
 *    window. getConcealment() (the HUD snapshot source) reports that gated
 *    state so no HUD element can leak the information the 3 s fuse hides.
 *  - Armor doc §9 module debuffs: a damaged observation device halves the
 *    spotter's view range; a damaged radio halves the signal range over which
 *    a spot is shared to teammates (isSpotted's optional receiver argument).
 *
 * No three.js imports: positions/directions use a structural {x,y,z} contract and the
 * injected `raycast(origin, dir, maxDist)` only ever READS those fields.
 */

import { AERIAL_RULES } from './matchRuleset.ts';
import {
  BASE_CAMO, EQUIPMENT, VIEW_RANGE_M, baseCamoOf, equipCamoBonus, equipViewMult, viewRangeOf,
  type SpottingTankSpec,
} from './spottingStats.ts';

import * as detMath from './detMath.ts';
// The view ranges, base camo and equipment effects live in spottingStats.ts (the Garage reads them without this system).
export { BASE_CAMO, EQUIPMENT, VIEW_RANGE_M, baseCamoOf, equipCamoBonus, equipViewMult, viewRangeOf };

export interface SpottingVector3 {
  x: number;
  y: number;
  z: number;
}

type SpottingModuleState = 'ok' | 'yellow' | 'red';


export interface SpottingTank {
  aerial?: {kind: string;active: boolean;launching: boolean;x: number;y: number;z: number};
  id: string;
  team: string;
  spec: SpottingTankSpec;
  state: {
    pos: SpottingVector3;
    speed?: number;
  };
  combat?: {
    destroyed?: boolean;
    modules?: Partial<Record<'optics' | 'radio', { state?: SpottingModuleState }>>;
  };
  /** False while the mode keeps the hull off the field (sim/matchModes.ts ModeLife: benched, rescued). */
  modeActive?: boolean;
}

export interface ConcealerDisc {
  x: number;
  z: number;
  r: number;
  add: number;
  /** The tree under this canopy was felled (destruction, 2026-10-07): it conceals nothing until the battle resets. */
  dead?: boolean;
}

/**
 * A felled tree stops concealing (docs/DESTRUCTION.md §6): every canopy disc centred on its trunk (x, z, within 1 cm)
 * is marked dead; returns how many. The authority and the solo step call it when a tree falls.
 */
export function fellConcealersAt(concealers: readonly ConcealerDisc[] | null | undefined, x: number, z: number): number {
  if (!concealers) return 0;
  let felled = 0;
  for (let i = 0; i < concealers.length; i++) {
    const disc = concealers[i];
    if (!disc.dead && Math.abs(disc.x - x) <= 0.01 && Math.abs(disc.z - z) <= 0.01) { disc.dead = true; felled++; }
  }
  return felled;
}

/** A cached world's next battle: every canopy conceals again. */
export function restoreConcealers(concealers: readonly ConcealerDisc[] | null | undefined): void {
  if (!concealers) return;
  for (let i = 0; i < concealers.length; i++) if (concealers[i].dead) concealers[i].dead = false;
}

export interface SpottingRayHit {
  dist: number;
}

interface SpottingDependencies {
  /** Explicit match rule: render/intel visibility no longer depends on detection. */
  alwaysVisible?: boolean;
  opticalBlocked?: (a: SpottingVector3, b: SpottingVector3) => boolean;
  getTanks: () => SpottingTank[];
  raycast?: (
    origin: SpottingVector3,
    direction: SpottingVector3,
    maxDist: number,
  ) => SpottingRayHit | null | undefined;
  concealers?: ConcealerDisc[];
  getCamoBonus?: (tank: SpottingTank) => number;
  getEquipment?: (tank: SpottingTank) => readonly string[] | null | undefined;
  /** The match's seeded stream for check staggering (ARCHITECTURE §1.4): required, never Math.random (arch-3). */
  rng: () => number;
  teams?: readonly string[];
  /** Air Support's recon pass (sim/airSupport.ts): `team` holds tank `id` revealed now, whatever its eyes see. A reveal
   *  answers isSpotted as a sighting does, so the snapshots, the markers and the bots read it through the one filter. */
  revealed?: (id: string, team: string) => boolean;
}

interface SpottingEvent {
  id: string;
  team: string;
  timeS: number;
  spotterId: string;
}

interface ConcealmentSnapshot {
  camo: number;
  base: number;
  paint: number;
  equip: number;
  bush: number;
  bloom: number;
  moving: boolean;
  fired: boolean;
  inBush: boolean;
  spotted: boolean;
}

/**
 * What a migration keyframe carries of a match's spotting (275; authoritativeMatch.ts NewModeCheckpoint.spotting): the
 * rolls' stream and each hull's record, its times in seconds from the capture's clock. A migrated host's spotting began
 * empty: every pair checked afresh on a new stagger, every sighting and its linger forgotten, so its bots saw (and their
 * side's hunt led them) otherwise than the old host's (an Endless Horde wave fielded on the new host parted 51 m in 9 s).
 */
export interface SpottingCheckpoint {
  /** The rolls' stream position (null: not a readable stream). */
  stream: number | null;
  /** id, life ended, fired at, next check, fire loss (null: none), then per team (the system's order): spotted, the last
   *  pass, spotted at, the spotter [id, x, z, share range] or null. */
  records: [id: string, lifeEnded: boolean, firedAtS: number, nextCheckS: number, fireLoss: number | null,
    teams: [spotted: boolean, lastPassS: number, spottedAtS: number, spotter: [string, number, number, number] | null][]][];
}

export interface SpottingSystem {
  update(dt: number, timeS: number): SpottingEvent[];
  /** The spotting for a migration keyframe (275), its times less `timeS` (0: as they stand, on the clock it runs on). */
  capture(timeS: number): SpottingCheckpoint;
  /** A migrated host's spotting as the old host's had it (275), its times plus `timeS`; a record that is not one is skipped,
   *  a checkpoint that is not one changes nothing. */
  restore(saved: SpottingCheckpoint, timeS: number): void;
  forceCheck(timeS: number): SpottingEvent[];
  isSpotted(id: string, team: string, receiver?: SpottingTank | null): boolean;
  notifyFired(id: string, timeS: number, caliberMm?: number | null): void;
  getConcealment(tank: SpottingTank, timeS: number): ConcealmentSnapshot;
  bushBonusBetween(spotter: SpottingTank, target: SpottingTank, timeS: number): number;
  testSpot(spotter: SpottingTank, target: SpottingTank, timeS: number): boolean;
  readonly raycastCalls: number;
  reset(): void;
}



interface CamoParts {
  base: number;
  paint?: number;
  equip?: number;
  bloom?: number;
  bush?: number;
  fireLoss?: number;
}

interface SpotterContact {
  id: string;
  x: number;
  z: number;
  shareM: number;
}

interface TeamSpotState {
  spotted: boolean;
  lastPassS: number;
  spottedAtS: number;
  spotter: SpotterContact | null;
}

interface SpottingRecord {
  lifeEnded: boolean;
  firedAtS: number;
  nextCheckS: number;
  fireLoss?: number;
  byTeam: Record<string, TeamSpotState>;
}

// ---------------------------------------------------------------------------
// Tuning tables
// ---------------------------------------------------------------------------

export const MAX_SPOT_RANGE_M = 445;   // matches the HUD minimap spot circle
export const MIN_SPOT_RANGE_M = 50;    // WoT proximity spotting floor
// Armor doc §9 module debuffs wired into spotting:
export const OPTICS_VIEW_FACTOR = 0.5;   // damaged observation device: −50% view range
export const SIGNAL_RANGE_M = 600;       // healthy radio: team intel share range
export const RADIO_DAMAGED_FACTOR = 0.5; // damaged radio: share range halved
export const SPOT_LINGER_S = 5;        // spotted state persists after last pass
// Sixth sense: how long after the enemy's check passes the player LEARNS of
// it, and how long that knowledge stays displayed (mirrors the HUD lamp's
// 3 s fuse + 8 s bulb — src/ui/hud.ts SIXTH_DELAY_S/SIXTH_SHOW_S). Only the
// getConcealment() display state uses these; isSpotted stays instant.
export const SIXTH_SENSE_DELAY_S = 3;
export const SIXTH_SENSE_SHOW_S = 8;
const BUSH_FIRE_TRANSPARENT_M = 15; // 15 m rule radius
// MUZZLE-FLASH REVEAL (r2 — replaces the AI-side spotting-gate bypass):
// fire reveal is resolved THROUGH the camo math. notifyFired pulls the
// shooter's next check to `now`, so the bloom-stripped camo (+ the 15 m
// bush-transparency rule) is evaluated immediately; a shooter the formula
// STILL hides gets one extra concession — while the bloom is flash-hot and
// no real foliage covers the sightline, the muzzle flash itself is visible
// past the camo-formula spot range. r5 WoT-parity clamp: the concession is
// bounded by the SPOTTER'S effective view range (WoT firing only strips
// camo — detection never exceeds view range), by MAX_SPOT_RANGE_M, and by
// hard LOS. A deep double-bush ambush (bush bonus on the line
// >= MUZZLE_FLASH_BUSH_MAX) survives its own shot exactly like WoT; an
// open-field sniper hidden by the formula but inside the spotter's view
// range draws return fire the moment it shoots.
export const MUZZLE_FLASH_BLOOM_MIN = 0.45; // flash window ~1.4 s after the shot
export const MUZZLE_FLASH_BUSH_MAX = 0.2;   // line foliage that defeats the flash
// biome-MATCHED camo pattern (+3.5%, r3): its rule lives with the paint tables (sim/camoPaint.ts, 268)
export { CAMO_PAINT_BONUS } from './camoPaint.ts';
// r9 forest-camping balance: 0.6 let any tree clump stack to the cap (canopy
// discs add 0.13 each) and, with the own-camo term bloom-stripped to ~0.05,
// a firing tank in forest still carried ~0.65 total — at 250 m+ the WoT
// fire-reveal moment never happened outside isolated bushes. 0.5 keeps
// deliberate double-bush play (2 x 0.35 still caps) while bloom-hot forest
// targets light up. Pairs with vegetation.ts canopy add 0.13 -> 0.08
// (bushes stay 0.35): trees soft-conceal, bushes are the real hides.
export const MAX_BUSH_BONUS = 0.5;     // stacked-foliage cap
const FIRE_CAMO_LOSS = 0.82;    // fallback own-camo loss at full bloom (unknown caliber)
const FIRE_BLOOM_TAU_S = 1.7;   // bloom e-folding time
const FIRE_BLOOM_EPS = 0.03;           // below this the shot is "cold"
const MOVING_SPEED_MPS = 0.4;
const CHECK_NEAR_S = 0.5;              // spotting-check cadence by proximity
const CHECK_MID_S = 1.0;
const CHECK_FAR_S = 2.0;
const LOS_TOLERANCE_M = 2.0;           // raycast slack when the hit is the target


// ---------------------------------------------------------------------------
// Pure helpers
// ---------------------------------------------------------------------------

function clamp(x: number, lo: number, hi: number): number {
  return x < lo ? lo : x > hi ? hi : x;
}

/**
 * Module state off a duck-typed entity ('ok' when the entity carries no
 * combat state — headless fixtures, probes).
 * @param {object} ent {combat?: {modules?: {[name]: {state}}}}
 * @param {string} name module name
 * @returns {'ok'|'yellow'|'red'}
 */
function moduleStateOf(
  ent: SpottingTank | null | undefined,
  name: 'optics' | 'radio',
): SpottingModuleState {
  const m = ent && ent.combat && ent.combat.modules && ent.combat.modules[name];
  return m && m.state ? m.state : 'ok';
}

/**
 * View range with the armor doc §9 optics debuff: −50% while the observation
 * device is damaged (yellow or red).
 * @param {object} ent TankEntity-like ({spec, combat?})
 * @returns {number} meters
 */
export function effectiveViewRangeM(ent: SpottingTank): number {
  const vr = viewRangeOf(ent.spec);
  return moduleStateOf(ent, 'optics') !== 'ok' ? vr * OPTICS_VIEW_FACTOR : vr;
}

/**
 * Radio intel share range (armor doc §9: damaged radio = reduced signal /
 * minimap share range).
 * @param {object} ent TankEntity-like
 * @returns {number} meters
 */
export function signalRangeM(ent: SpottingTank): number {
  return moduleStateOf(ent, 'radio') !== 'ok'
    ? SIGNAL_RANGE_M * RADIO_DAMAGED_FACTOR
    : SIGNAL_RANGE_M;
}


/**
 * Firing bloom at `timeS` for a shot fired at `firedAtS` (1 → just fired).
 * @returns {number} bloom in [0,1]
 */
export function fireBloomAt(firedAtS: number, timeS: number): number {
  const age = timeS - firedAtS;
  if (age < 0) return 0;
  const b = detMath.exp(-age / FIRE_BLOOM_TAU_S);
  return b < FIRE_BLOOM_EPS ? 0 : b;
}

/**
 * Caliber-scaled firing camo loss (r7: a 76 mm Sherman and a 120 mm Abrams
 * shed identical camo when firing — WoT scales the penalty with gun size,
 * which is what keeps small-caliber scout play viable).
 * loss = 0.55 + 0.35 × clamp((caliberMm − 50) / 100, 0, 1);
 * unknown caliber falls back to FIRE_CAMO_LOSS.
 * @param {?number} caliberMm shooter's gun caliber
 * @returns {number} own-camo fraction lost at full bloom, in [0.55, 0.90]
 */
function fireCamoLossFor(caliberMm: number | null | undefined): number {
  if (caliberMm == null || caliberMm <= 0) return FIRE_CAMO_LOSS;
  return 0.55 + 0.35 * clamp((caliberMm - 50) / 100, 0, 1);
}


/**
 * The spotting formula (locked): spotRange = vr − (vr − 50) × camo,
 * clamped to [MIN_SPOT_RANGE_M, MAX_SPOT_RANGE_M].
 * @param {number} viewRangeM spotter view range
 * @param {number} targetCamo total target camo [0,1]
 * @returns {number} meters
 */
export function spotRangeM(viewRangeM: number, targetCamo: number): number {
  const c = clamp(targetCamo, 0, 1);
  const r = viewRangeM - (viewRangeM - MIN_SPOT_RANGE_M) * c;
  return clamp(r, MIN_SPOT_RANGE_M, MAX_SPOT_RANGE_M);
}

/**
 * Total camo of a target from its parts.
 * Own camo (base + paint + equipment) is scaled down by fire bloom; bush
 * bonus rides on top (the 15 m transparency rule is applied when the bonus
 * is computed). `fireLoss` is the caliber-scaled bloom penalty
 * (fireCamoLossFor) — omitted, it falls back to FIRE_CAMO_LOSS.
 * @param {{base:number, paint?:number, equip?:number, bloom?:number,
 *          bush?:number, fireLoss?:number}} p
 * @returns {number} camo in [0, 0.95]
 */
export function combineCamo(p: CamoParts): number {
  const loss = p.fireLoss != null ? p.fireLoss : FIRE_CAMO_LOSS;
  const own = (p.base + (p.paint || 0) + (p.equip || 0)) * (1 - loss * (p.bloom || 0));
  return clamp(own + (p.bush || 0), 0, 0.95);
}

/** Check cadence by spotter→target distance (0.5–2 s, per the charter). */
export function checkIntervalS(distM: number): number {
  return distM < 120 ? CHECK_NEAR_S : distM < 280 ? CHECK_MID_S : CHECK_FAR_S;
}

/**
 * Foliage camo bonus along the 2D segment (sx,sz)→(tx,tz).
 * Each concealer disc {x,z,r,add} that the segment crosses contributes `add`;
 * the sum is capped at MAX_BUSH_BONUS. When `targetFired` is true, discs
 * within BUSH_FIRE_TRANSPARENT_M of the TARGET are skipped (15 m rule).
 * @param {Array<{x:number,z:number,r:number,add:number}>} concealers
 * @returns {number} bonus in [0, MAX_BUSH_BONUS]
 */
export function bushBonusBetween(
  concealers: readonly ConcealerDisc[] | null | undefined,
  sx: number,
  sz: number,
  tx: number,
  tz: number,
  targetFired: boolean,
): number {
  if (!concealers || concealers.length === 0) return 0;
  let bonus = 0;
  for (let i = 0; i < concealers.length; i++) {
    const c = concealers[i];
    if (!discOnSightline(c, sx, sz, tx, tz, targetFired)) continue;
    bonus += c.add;
    if (bonus >= MAX_BUSH_BONUS) return MAX_BUSH_BONUS;
  }
  return bonus;
}

/** One disc's test for the sightline (sx, sz) → (tx, tz): live, within its radius of the segment, and not lit up by
 * the target's own muzzle flash. bushBonusBetween and the spotting system's indexed walk share it. */
function discOnSightline(c: ConcealerDisc, sx: number, sz: number, tx: number, tz: number, targetFired: boolean): boolean {
  if (c.dead) return false;
  // cheap reject: outside the segment's bounding box grown by r
  const r = c.r;
  if (c.x < Math.min(sx, tx) - r || c.x > Math.max(sx, tx) + r) return false;
  if (c.z < Math.min(sz, tz) - r || c.z > Math.max(sz, tz) + r) return false;
  // point-segment distance in 2D
  const dx = tx - sx, dz = tz - sz;
  const len2 = dx * dx + dz * dz;
  let t = len2 > 1e-9 ? ((c.x - sx) * dx + (c.z - sz) * dz) / len2 : 0;
  t = clamp(t, 0, 1);
  const px = sx + dx * t, pz = sz + dz * t;
  const ddx = c.x - px, ddz = c.z - pz;
  if (ddx * ddx + ddz * ddz > r * r) return false;
  if (targetFired) {
    const fx = c.x - tx, fz = c.z - tz;
    if (detMath.hypot(fx, fz) - r < BUSH_FIRE_TRANSPARENT_M) return false; // lit up
  }
  return true;
}

// ---------------------------------------------------------------------------
// Spotting system
// ---------------------------------------------------------------------------

const TEAMS: readonly string[] = ['player', 'enemy'];

/**
 * Create the battle spotting system.
 *
 * @param {object} deps
 * @param {() => Array<object>} deps.getTanks TankEntity[] — needs
 *   { id, team, spec: {id,role,dims:{heightM}}, state: {pos:{x,y,z}, speed},
 *     combat: {destroyed} } (duck-typed; extra fields ignored)
 * @param {(origin:{x,y,z}, dir:{x,y,z}, maxDist:number) => ?{dist:number}} [deps.raycast]
 *   hard-cover LOS test (terrain + props). Omit/null = always clear.
 * @param {Array<{x:number,z:number,r:number,add:number}>} [deps.concealers]
 *   vegetation concealment discs (world.getConcealment()).
 * @param {(ent:object) => number} [deps.getCamoBonus] equipped-pattern bonus.
 * @param {(ent:object) => ?Array<string>} [deps.getEquipment] equipped item
 *   ids (see EQUIPMENT). Omit = no equipment effects.
 * @param {() => number} deps.rng deterministic PRNG for check staggering (required).
 * @returns {object} SpottingSystem
 */
export function createSpottingSystem(deps: SpottingDependencies): SpottingSystem {
  if (!deps || typeof deps.getTanks !== 'function') {
    throw new Error('createSpottingSystem: deps.getTanks is required');
  }
  const raycast = typeof deps.raycast === 'function' ? deps.raycast : null;
  const concealers = deps.concealers || [];
  const getCamoBonus = typeof deps.getCamoBonus === 'function' ? deps.getCamoBonus : () => 0;
  const getEquipment = typeof deps.getEquipment === 'function' ? deps.getEquipment : () => null;
  if (typeof deps.rng !== 'function') throw new Error('createSpottingSystem: deps.rng (a seeded stream, ARCHITECTURE §1.4) is required');
  const rng = deps.rng;
  const teams = Array.isArray(deps.teams) && deps.teams.length >= 2
    ? [...new Set(deps.teams.map(String))]
    : TEAMS;

  function makeTeamState(): Record<string, TeamSpotState> {
    return Object.fromEntries(teams.map((team): [string, TeamSpotState] => [team, {
      spotted: false,
      lastPassS: -1e9,
      spottedAtS: -1e9,
      spotter: null,
    }]));
  }

  /** per-tank record: fire bloom + per-observing-team spotted state */
  const recs = new Map<string, SpottingRecord>();
  let raycastCalls = 0;   // instrumentation (selftest asserts staggering)
  const events: SpottingEvent[] = []; // reused churn buffer returned by update()

  const _o: SpottingVector3 = { x: 0, y: 0, z: 0 };
  const _d: SpottingVector3 = { x: 0, y: 0, z: 0 };

  function recOf(ent: SpottingTank): SpottingRecord {
    let r = recs.get(ent.id);
    if (!r) {
      r = {
        lifeEnded: false,
        firedAtS: -1e9,
        nextCheckS: rng() * CHECK_NEAR_S, // stagger initial checks
        byTeam: makeTeamState(),
      };
      recs.set(ent.id, r);
    }
    if (alive(ent)) r.lifeEnded = false;
    return r;
  }

  function retireContact(id: string): void {
    const record = recs.get(id);
    if (!record || record.lifeEnded) return;
    // Retain the allocation: a dead player's concealment HUD still queries
    // this record every frame, but none of its previous life can be inherited.
    record.lifeEnded = true;
    record.firedAtS = -1e9;
    record.nextCheckS = 0;
    record.fireLoss = undefined;
    for (const team of teams) {
      const state = record.byTeam[team];
      state.spotted = false;
      state.lastPassS = -1e9;
      state.spottedAtS = -1e9;
      state.spotter = null;
    }
  }

  /** A live hull on the field: not destroyed, and not one the mode keeps off the field (audit M4, 2026-11-02: an
   *  extracted or parked hull, inactive but not destroyed, was spotted where it stood, and spotted for its side). */
  function alive(e: SpottingTank | null | undefined): e is SpottingTank {
    return Boolean(e && e.state && (!e.combat || !e.combat.destroyed) && e.modeActive !== false);
  }

  /** A target's still-spotted window ends SPOT_LINGER_S after its last pass, checked every update (audit M4: only a
   *  check ended it, up to one check interval, 2 s, late). No raycast, no allocation. */
  function expireLinger(target: SpottingTank, record: SpottingRecord, timeS: number): void {
    for (const team of teams) {
      if (team === target.team) continue;
      const state = record.byTeam[team];
      if (state.spotted && timeS - state.lastPassS > SPOT_LINGER_S) state.spotted = false;
    }
  }

  function eyeY(e: SpottingTank): number {
    return e.state.pos.y + (e.spec.dims ? e.spec.dims.heightM : 2.6) * 0.9;
  }

  const _opticalTarget = {x:0,y:0,z:0};
  /** Hard-cover LOS: clear to either the turret top or the hull center. */
  function hardLos(spotter: SpottingTank, target: SpottingTank, drone = false): boolean {
    if (!raycast && !deps.opticalBlocked) return true;
    const sp = drone && spotter.aerial ? spotter.aerial : spotter.state.pos, tp = target.state.pos;
    const h = target.spec.dims ? target.spec.dims.heightM : 2.6;
    const sy = drone ? sp.y : eyeY(spotter);
    for (const frac of [0.85, 0.45]) {
      _o.x = sp.x; _o.y = sy; _o.z = sp.z;
      const dx = tp.x - sp.x, dy = tp.y + h * frac - sy, dz = tp.z - sp.z;
      const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (dist < 1e-3) return true;
      _d.x = dx / dist; _d.y = dy / dist; _d.z = dz / dist;
      _opticalTarget.x=tp.x;_opticalTarget.y=tp.y+h*frac;_opticalTarget.z=tp.z;
      if(deps.opticalBlocked?.(_o,_opticalTarget))continue;
      raycastCalls++;
      const hit = raycast?.(_o, _d, dist);
      if (!hit || hit.dist > dist - LOS_TOLERANCE_M) return true;
    }
    return false;
  }

  // PERF: reused arg/result objects for the staggered checks (same pattern as
  // _conc below) — checkTarget/canSpot ran every 0.5-2 s per tank and were the
  // last steady allocation sites in the spotting path.
  const _camoArgs: Required<CamoParts> = {
    base: 0, paint: 0, equip: 0, bloom: 0, bush: 0, fireLoss: 0,
  };
  const _seenVia = Object.fromEntries(
    teams.map((team): [string, SpotterContact | null] => [team, null]),
  ) as Record<string, SpotterContact | null>;

  /** Full spot test: does `spotter` see `target` right now? */
  function canSpotFrom(
    spotter: SpottingTank,
    target: SpottingTank,
    timeS: number,
    drone = false,
  ): boolean {
    const sp = drone && spotter.aerial ? spotter.aerial : spotter.state.pos, tp = target.state.pos;
    const dx = tp.x - sp.x, dy = tp.y - sp.y, dz = tp.z - sp.z;
    const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
    // Proximity rule: inside 50 m the spot is UNCONDITIONAL — WoT's proximity
    // detection works through obstacles (a tank idling 30 m away behind a
    // house lights up; r8: the old hardLos gate here read as a spotting bug
    // when brawling around the Steinburg blocks).
    if (!drone && dist <= MIN_SPOT_RANGE_M) return true;
    if (dist > MAX_SPOT_RANGE_M) return false;
    const rec = recOf(target);
    const bloom = fireBloomAt(rec.firedAtS, timeS);
    const moving = Math.abs(target.state.speed || 0) > MOVING_SPEED_MPS;
    const bush = sightlineBushBonus(sp.x, sp.z, tp.x, tp.z, bloom > 0);
    _camoArgs.base = baseCamoOf(target.spec, moving);
    _camoArgs.paint = getCamoBonus(target);
    _camoArgs.equip = equipCamoBonus(getEquipment(target), moving);
    _camoArgs.bloom = bloom;
    _camoArgs.bush = bush;
    _camoArgs.fireLoss = rec.fireLoss ?? FIRE_CAMO_LOSS;
    const camo = combineCamo(_camoArgs);
    // spotter view range: module damage (optics) x equipment (binocs/vents)
    const spotterMoving = Math.abs(spotter.state.speed || 0) > MOVING_SPEED_MPS;
    const vr = drone ? AERIAL_RULES.drone.spotRangeM : effectiveViewRangeM(spotter) *
      equipViewMult(getEquipment(spotter), spotterMoving);
    if (dist > spotRangeM(vr, camo)) {
      // Muzzle-flash reveal (see the constants block): the formula hides the
      // target, but a flash-hot shooter with no meaningful foliage on this
      // sightline is given away by its own muzzle flash. Range is already
      // inside MAX_SPOT_RANGE_M (early reject above) and hardLos still gates.
      // camo_spotting r5 (WoT parity): the flash is additionally clamped to
      // the SPOTTER'S effective view range — in WoT firing only strips the
      // shooter's camo, so detection can never exceed the spotter's view
      // range. Before the clamp a 370 m-view spotter revealed a bloom-hot
      // open-ground shooter all the way out to the 445 m hard cap.
      if (!(bloom >= MUZZLE_FLASH_BLOOM_MIN && bush < MUZZLE_FLASH_BUSH_MAX &&
            dist <= vr)) {
        return false;
      }
    }
    return hardLos(spotter, target, drone);
  }

  function canSpot(spotter: SpottingTank, target: SpottingTank, timeS: number): boolean {
    if (!alive(spotter) || (target.aerial?.kind === 'gunship' && target.team !== spotter.team)) return false;
    if (canSpotFrom(spotter,target,timeS)) return true;
    const view=spotter.aerial;
    return !!(view?.kind==='drone' && view.active && !view.launching && canSpotFrom(spotter,target,timeS,true));
  }

  function resetSeenVia(): void {
    for (const team of teams) _seenVia[team] = null;
  }

  function considerSpotter(
    spotter: SpottingTank,
    target: SpottingTank,
    timeS: number,
  ): number {
    if (spotter === target || !alive(spotter) || spotter.team === target.team) return Infinity;
    const distance = detMath.hypot(spotter.state.pos.x - target.state.pos.x,
      spotter.state.pos.z - target.state.pos.z);
    const current = _seenVia[spotter.team];
    if (current?.shareM === SIGNAL_RANGE_M) return distance;
    if (!canSpot(spotter, target, timeS)) return distance;
    const shareM = signalRangeM(spotter);
    if (!current || shareM > current.shareM) {
      _seenVia[spotter.team] = {
        id: spotter.id,
        x: spotter.state.pos.x,
        z: spotter.state.pos.z,
        shareM,
      };
    }
    return distance;
  }

  function updateTeamSpotState(
    target: SpottingTank,
    record: SpottingRecord,
    team: string,
    timeS: number,
  ): void {
    if (team === target.team) return;
    const state = record.byTeam[team];
    const spotter = _seenVia[team];
    if (!spotter) {
      if (state.spotted && timeS - state.lastPassS > SPOT_LINGER_S) state.spotted = false;
      return;
    }
    if (!state.spotted) {
      state.spottedAtS = timeS;
      events.push({ id: target.id, team, timeS, spotterId: spotter.id });
    }
    state.spotted = true;
    state.lastPassS = timeS;
    state.spotter = spotter;
  }

  /** Run the spot checks for one target against every live opposing tank. */
  function checkTarget(
    target: SpottingTank,
    tanks: readonly SpottingTank[],
    timeS: number,
  ): void {
    const rec = recOf(target);
    let nearest = Infinity;
    // Per team: the best spotter that passed this round (null = not seen).
    // A healthy-radio spotter shares team-wide (SIGNAL_RANGE_M); a spot known
    // only through a damaged-radio spotter travels half as far (§9 radio
    // debuff), so we keep checking spotters until a full-share one passes.
    resetSeenVia();
    for (let i = 0; i < tanks.length; i++) {
      nearest = Math.min(nearest, considerSpotter(tanks[i], target, timeS));
    }
    for (const team of teams) updateTeamSpotState(target, rec, team, timeS);
    rec.nextCheckS = timeS + checkIntervalS(isFinite(nearest) ? nearest : 1e9);
  }

  // reused result object for getConcealment (no per-frame allocation)
  const _conc: ConcealmentSnapshot = {
    camo: 0, base: 0, paint: 0, equip: 0, bush: 0, bloom: 0,
    moving: false, fired: false, inBush: false, spotted: false,
  };

  // PERF (2026-10-13, the perf stream): the hull's own bush bonus is asked for every frame (the HUD's concealment
  // snapshot) and walked every concealer of the map (~0.7 % of the battle's main thread on Verdant). The discs' places
  // never move, so a 16 m grid of them (indexed once, again if the list's length changes) yields every disc that can
  // reach the hull — the box of the largest disc's reach — and they are visited in ascending index order with the walk's
  // own tests, so the sum, its order and the cap's early return are the walk's.
  const CONCEALER_CELL_M = 16;
  const concealerCells = new Map<number, number[]>();
  let concealerCellsN = -1;
  let concealerMaxR = 0;
  const hullCandidates: number[] = [];
  const ascending = (a: number, b: number): number => a - b;
  const concealerCellKey = (ix: number, iz: number): number => (ix + 32768) * 65536 + (iz + 32768);
  function indexConcealers(): void {
    concealerCells.clear();
    concealerMaxR = 0;
    for (let i = 0; i < concealers.length; i++) {
      const c = concealers[i];
      const key = concealerCellKey(Math.floor(c.x / CONCEALER_CELL_M), Math.floor(c.z / CONCEALER_CELL_M));
      let list = concealerCells.get(key);
      if (!list) concealerCells.set(key, list = []);
      list.push(i);
      if (c.r > concealerMaxR) concealerMaxR = c.r;
    }
    concealerCellsN = concealers.length;
  }

  function hullBushBonus(position: SpottingVector3, bloom: number): number {
    if (concealerCellsN !== concealers.length) indexConcealers();
    const reach = concealerMaxR + 1.2;
    hullCandidates.length = 0;
    if (!Number.isFinite(position.x) || !Number.isFinite(position.z)) {
      for (let i = 0; i < concealers.length; i++) hullCandidates.push(i); // (a non-finite place: the walk's own verdict)
    } else {
      const x0 = Math.floor((position.x - reach) / CONCEALER_CELL_M), x1 = Math.floor((position.x + reach) / CONCEALER_CELL_M);
      const z0 = Math.floor((position.z - reach) / CONCEALER_CELL_M), z1 = Math.floor((position.z + reach) / CONCEALER_CELL_M);
      for (let ix = x0; ix <= x1; ix++) {
        for (let iz = z0; iz <= z1; iz++) {
          const list = concealerCells.get(concealerCellKey(ix, iz));
          if (list) for (let k = 0; k < list.length; k++) hullCandidates.push(list[k]);
        }
      }
    }
    if (hullCandidates.length > 1) hullCandidates.sort(ascending);
    let bush = 0;
    for (let k = 0; k < hullCandidates.length; k++) {
      const concealer = concealers[hullCandidates[k]];
      if (concealer.dead) continue;
      const dx = concealer.x - position.x;
      const dz = concealer.z - position.z;
      const radius = concealer.r + 1.2;
      if (dx * dx + dz * dz > radius * radius) continue;
      const flashExposesBush = bloom > 0
        && detMath.hypot(dx, dz) - concealer.r < BUSH_FIRE_TRANSPARENT_M;
      if (flashExposesBush) continue;
      bush += concealer.add;
      if (bush >= MAX_BUSH_BONUS) return MAX_BUSH_BONUS;
    }
    return bush;
  }

  // (2026-10-13, the MP stream: the authority's tick) every spot check's sightline walked every disc of the map too
  // (+0.2 ms of a 28-bot tick on Monsoon). A second grid lists each disc in every 16 m cell its own box (centre ± r)
  // overlaps, so a disc that can count lies in a cell the segment crosses: the line reads those cells (row by row, the
  // segment's x-span over the row's z-band, a metre of slack), marks the discs in a bitset over their indices — no
  // duplicates, ascending index order without a sort — and runs bushBonusBetween's own test on them, so the sum, its
  // order and the cap's early return are the walk's. A disc with a non-finite place or an outsize radius is marked for
  // every line.
  const LINE_SLACK_M = 1;
  const LINE_DISC_MAX_R_M = 128;
  const lineCells = new Map<number, number[]>();
  const lineEveryDisc: number[] = [];
  let lineCellsN = -1;
  let lineMarks = new Uint32Array(0);
  let lineLowWord = 0, lineHighWord = -1;
  function markLineDisc(index: number): void {
    const word = index >>> 5;
    lineMarks[word] |= 1 << (index & 31);
    if (word < lineLowWord) lineLowWord = word;
    if (word > lineHighWord) lineHighWord = word;
  }
  function indexSightlineCells(): void {
    lineCells.clear();
    lineEveryDisc.length = 0;
    for (let i = 0; i < concealers.length; i++) {
      const c = concealers[i];
      if (!Number.isFinite(c.x) || !Number.isFinite(c.z) || !(c.r >= 0 && c.r <= LINE_DISC_MAX_R_M)) { lineEveryDisc.push(i); continue; }
      const reach = c.r + LINE_SLACK_M;
      const x0 = Math.floor((c.x - reach) / CONCEALER_CELL_M), x1 = Math.floor((c.x + reach) / CONCEALER_CELL_M);
      const z0 = Math.floor((c.z - reach) / CONCEALER_CELL_M), z1 = Math.floor((c.z + reach) / CONCEALER_CELL_M);
      for (let ix = x0; ix <= x1; ix++) {
        for (let iz = z0; iz <= z1; iz++) {
          const key = concealerCellKey(ix, iz);
          let list = lineCells.get(key);
          if (!list) lineCells.set(key, list = []);
          list.push(i);
        }
      }
    }
    lineMarks = new Uint32Array((concealers.length >>> 5) + 1);
    lineCellsN = concealers.length;
  }
  function sightlineBushBonus(sx: number, sz: number, tx: number, tz: number, targetFired: boolean): number {
    if (concealers.length === 0) return 0;
    if (!Number.isFinite(sx) || !Number.isFinite(sz) || !Number.isFinite(tx) || !Number.isFinite(tz)) {
      return bushBonusBetween(concealers, sx, sz, tx, tz, targetFired); // (a non-finite line: the walk's own verdict)
    }
    if (lineCellsN !== concealers.length) indexSightlineCells();
    lineLowWord = lineMarks.length; lineHighWord = -1;
    for (let k = 0; k < lineEveryDisc.length; k++) markLineDisc(lineEveryDisc[k]);
    const dx = tx - sx, dz = tz - sz;
    const z0 = Math.floor((Math.min(sz, tz) - LINE_SLACK_M) / CONCEALER_CELL_M);
    const z1 = Math.floor((Math.max(sz, tz) + LINE_SLACK_M) / CONCEALER_CELL_M);
    for (let iz = z0; iz <= z1; iz++) {
      let lo = 0, hi = 1;
      if (dz !== 0) {
        const ta = (iz * CONCEALER_CELL_M - LINE_SLACK_M - sz) / dz, tb = ((iz + 1) * CONCEALER_CELL_M + LINE_SLACK_M - sz) / dz;
        lo = Math.max(0, Math.min(ta, tb)); hi = Math.min(1, Math.max(ta, tb));
        if (lo > hi) continue;
      }
      const xa = sx + dx * lo, xb = sx + dx * hi;
      const x0 = Math.floor((Math.min(xa, xb) - LINE_SLACK_M) / CONCEALER_CELL_M);
      const x1 = Math.floor((Math.max(xa, xb) + LINE_SLACK_M) / CONCEALER_CELL_M);
      for (let ix = x0; ix <= x1; ix++) {
        const list = lineCells.get(concealerCellKey(ix, iz));
        if (list) for (let k = 0; k < list.length; k++) markLineDisc(list[k]);
      }
    }
    let bonus = 0;
    const highWord = lineHighWord;
    for (let word = lineLowWord; word <= highWord; word++) {
      let bits = lineMarks[word];
      if (bits === 0) continue;
      lineMarks[word] = 0;
      while (bits !== 0) {
        const low = bits & -bits;
        const c = concealers[word * 32 + 31 - Math.clz32(low)];
        bits ^= low;
        if (!discOnSightline(c, sx, sz, tx, tz, targetFired)) continue;
        bonus += c.add;
        if (bonus >= MAX_BUSH_BONUS) {
          for (let rest = word + 1; rest <= highWord; rest++) lineMarks[rest] = 0;
          return MAX_BUSH_BONUS;
        }
      }
    }
    return bonus;
  }

  function spottedSightlineBushBonus(
    tank: SpottingTank,
    position: SpottingVector3,
  ): number {
    const tanks = deps.getTanks();
    let nearestX = 0;
    let nearestZ = 0;
    let nearestDistanceSq = Infinity;
    for (let i = 0; i < tanks.length; i++) {
      const enemy = tanks[i];
      if (enemy === tank || enemy.id === tank.id || !alive(enemy) || enemy.team === tank.team) continue;
      if (!recs.get(enemy.id)?.byTeam[tank.team]?.spotted) continue;
      const dx = enemy.state.pos.x - position.x;
      const dz = enemy.state.pos.z - position.z;
      const distanceSq = dx * dx + dz * dz;
      if (distanceSq >= nearestDistanceSq) continue;
      nearestDistanceSq = distanceSq;
      nearestX = enemy.state.pos.x;
      nearestZ = enemy.state.pos.z;
    }
    return nearestDistanceSq < Infinity
      ? sightlineBushBonus(nearestX, nearestZ, position.x, position.z, true)
      : 0;
  }

  function concealmentBushBonus(
    tank: SpottingTank,
    position: SpottingVector3,
    bloom: number,
  ): number {
    const ownBush = hullBushBonus(position, bloom);
    if (bloom <= 0 || !concealers.length) return ownBush;
    return Math.max(ownBush, spottedSightlineBushBonus(tank, position));
  }

  function sixthSenseVisible(
    tank: SpottingTank,
    record: SpottingRecord,
    timeS: number,
  ): boolean {
    const opposingTeam = teams.find((team) => team !== tank.team);
    const state = opposingTeam ? record.byTeam[opposingTeam] : undefined;
    const knownAge = state?.spotted ? timeS - state.spottedAtS : -1;
    return knownAge >= SIXTH_SENSE_DELAY_S
      && knownAge <= SIXTH_SENSE_DELAY_S + SIXTH_SENSE_SHOW_S;
  }

  function fillConcealmentSnapshot(
    tank: SpottingTank,
    record: SpottingRecord,
    timeS: number,
    moving: boolean,
    bloom: number,
    bush: number,
  ): ConcealmentSnapshot {
    _conc.base = baseCamoOf(tank.spec, moving);
    _conc.paint = getCamoBonus(tank);
    _conc.equip = equipCamoBonus(getEquipment(tank), moving);
    _conc.bloom = bloom;
    _conc.bush = bush;
    _conc.moving = moving;
    _conc.fired = bloom > 0;
    _conc.inBush = bush > 0 || (bloom > 0 && bushNearby(tank.state.pos));
    _camoArgs.base = _conc.base;
    _camoArgs.paint = _conc.paint;
    _camoArgs.equip = _conc.equip;
    _camoArgs.bloom = bloom;
    _camoArgs.bush = bush;
    _camoArgs.fireLoss = record.fireLoss ?? FIRE_CAMO_LOSS;
    _conc.camo = combineCamo(_camoArgs);
    _conc.spotted = sixthSenseVisible(tank, record, timeS);
    return _conc;
  }

  const sys: SpottingSystem = {
    /**
     * Advance the system. Cheap unless a target's check timer fires.
     * @param {number} dt seconds (unused directly; kept for symmetry)
     * @param {number} timeS sim clock
     * @returns {Array<{id:string,team:string,timeS:number}>} newly-spotted
     *   events (buffer reused across calls — consume synchronously)
     */
    update(_dt: number, timeS: number): SpottingEvent[] {
      events.length = 0;
      const tanks = deps.getTanks();
      for (let i = 0; i < tanks.length; i++) {
        const t = tanks[i];
        const id = t.id;
        if (!alive(t)) {
          // Contacts and firing bloom belong to this life. Keeping a wreck's
          // record would reveal its next spawn during the old spotting linger.
          retireContact(id);
          continue;
        }
        const rec = recOf(t);
        if (timeS >= rec.nextCheckS) checkTarget(t, tanks, timeS);
        else expireLinger(t, rec, timeS);
      }
      return events;
    },

    /** Force an immediate check of every live tank (tests/debug). */
    forceCheck(timeS: number): SpottingEvent[] {
      events.length = 0;
      const tanks = deps.getTanks();
      for (const t of tanks) {
        const id = t.id;
        if (alive(t)) checkTarget(t, tanks, timeS);
        else retireContact(id);
      }
      return events;
    },

    /**
     * Is tank `id` currently spotted by `team` (linger included)?
     *
     * With no `receiver` the answer is team-wide (legacy callers keep full
     * intel). Passing the receiving entity applies the armor doc §9 radio
     * debuff: intel from the spotter only reaches teammates within
     * min(spotter, receiver) signal range — halved for a damaged radio —
     * while the spotter itself always keeps its own eyes.
     * @param {string} id target tank id
     * @param {'player'|'enemy'} team observing team
     * @param {object} [receiver] TankEntity-like teammate asking for the intel
     */
    isSpotted(id: string, team: string, receiver?: SpottingTank | null): boolean {
      if (deps.alwaysVisible) return deps.getTanks().some(tank => tank.id === id && (tank.aerial?.kind !== 'gunship' || tank.team === team));
      if (deps.revealed?.(id, team)) return true;
      const r = recs.get(id);
      const st = r ? r.byTeam[team] : null;
      if (!st || !st.spotted) return false;
      if (!receiver || !st.spotter) return true; // team-wide query (legacy)
      if (receiver.id === st.spotter.id) return true; // own vision, no radio needed
      const p = receiver.state && receiver.state.pos;
      if (!p) return true;
      const shareM = Math.min(st.spotter.shareM, signalRangeM(receiver));
      return detMath.hypot(p.x - st.spotter.x, p.z - st.spotter.z) <= shareM;
    },

    /**
     * Register a shot for the fire-bloom penalty + 15 m rule.
     * The bloom's camo loss scales with the shooter's caliber
     * (fireCamoLossFor): pass `caliberMm` explicitly, or it is read off the
     * shooter's `spec.gun.caliberMm` via getTanks(); unknown guns keep the
     * flat FIRE_CAMO_LOSS fallback.
     */
    notifyFired(id: string, timeS: number, caliberMm?: number | null): void {
      let r = recs.get(id);
      if (!r) {
        r = {
          lifeEnded: false,
          firedAtS: -1e9, nextCheckS: 0,
          byTeam: makeTeamState(),
        };
        recs.set(id, r);
      }
      r.firedAtS = timeS;
      // Fire forces an immediate re-check THROUGH the formula (r2): the next
      // update() evaluates the shooter with bloom = 1 (own camo stripped,
      // near bushes fire-transparent, flash reveal armed) instead of waiting
      // out the 0.5-2 s cadence; the following natural check still lands
      // inside the flash window, giving the "two cycles" resolution.
      r.nextCheckS = Math.min(r.nextCheckS, timeS);
      let cal = caliberMm;
      if (cal == null) {
        const tanks = deps.getTanks();
        for (let i = 0; i < tanks.length; i++) {
          const tank = tanks[i];
          if (tank && tank.id === id) {
            cal = tank.spec.gun?.caliberMm ?? null;
            break;
          }
        }
      }
      r.fireLoss = fireCamoLossFor(cal);
    },

    /**
     * Live concealment snapshot for one tank (HUD camo/eye indicator).
     * `spotted` is the sixth-sense DISPLAY state (3 s fuse + 8 s window),
     * NOT the raw team intel — use isSpotted() for the server truth.
     * Returns a REUSED object — copy if you must keep it.
     */
    getConcealment(ent: SpottingTank, timeS: number): ConcealmentSnapshot {
      const rec = recOf(ent);
      const p = ent.state.pos;
      const moving = Math.abs(ent.state.speed || 0) > MOVING_SPEED_MPS;
      const bloom = fireBloomAt(rec.firedAtS, timeS);
      // Double-bush ambush truth (r7): while the bloom is hot the loop above
      // burns the OWN bush (15 m rule) but canSpot still honors screening
      // foliage farther down the sightline (bushBonusBetween keeps any disc
      // beyond 15 m of the firer). The snapshot used to report bush = 0 for
      // the full ~6 s decay — the HUD read "exposed" while every enemy check
      // still failed behind the second bush. Mirror the sim: evaluate the
      // real sightline bonus toward the nearest enemy THIS TEAM HAS SPOTTED
      // (minimap-known contacts only, so no hidden enemy's bearing leaks
      // into a HUD number) and keep the larger term.
      const bush = concealmentBushBonus(ent, p, bloom);
      const snapshot = fillConcealmentSnapshot(ent, rec, timeS, moving, bloom, bush);
      if (deps.alwaysVisible) { snapshot.spotted = false; snapshot.camo = 0; snapshot.inBush = false; }
      return snapshot;
    },

    /** Bush bonus along the observer→target LOS (debug/tests). */
    bushBonusBetween(
      spotter: SpottingTank,
      target: SpottingTank,
      timeS: number,
    ): number {
      const rec = recOf(target);
      return sightlineBushBonus(
        spotter.state.pos.x, spotter.state.pos.z,
        target.state.pos.x, target.state.pos.z,
        fireBloomAt(rec.firedAtS, timeS) > 0);
    },

    /** One-shot spot test bypassing timers/linger (debug/tests). */
    testSpot(spotter: SpottingTank, target: SpottingTank, timeS: number): boolean {
      return canSpot(spotter, target, timeS);
    },

    /** Raycast-call counter (selftest asserts checks are staggered). */
    get raycastCalls() { return raycastCalls; },

    reset(): void { recs.clear(); },

    capture(timeS: number): SpottingCheckpoint {
      const rel = (value: number): number => value - timeS;
      const records: SpottingCheckpoint['records'] = [];
      for (const [id, record] of recs) {
        records.push([id, record.lifeEnded, rel(record.firedAtS), rel(record.nextCheckS), record.fireLoss ?? null,
          teams.map((team) => {
            const state = record.byTeam[team]!;
            const spotter = state.spotter;
            return [state.spotted, rel(state.lastPassS), rel(state.spottedAtS), spotter ? [spotter.id, spotter.x, spotter.z, spotter.shareM] : null];
          })]);
      }
      const stream = (rng as unknown as { state?: unknown }).state;
      return { stream: typeof stream === 'number' ? stream : null, records };
    },

    restore(saved: SpottingCheckpoint, timeS: number): void {
      if (!saved || !Array.isArray(saved.records)) return;
      recs.clear();
      const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
      for (const entry of saved.records) {
        if (!Array.isArray(entry) || typeof entry[0] !== 'string' || !finite(entry[2]) || !finite(entry[3])
          || !(entry[4] === null || finite(entry[4])) || !Array.isArray(entry[5]) || entry[5].length !== teams.length) continue;
        const byTeam = makeTeamState();
        let fits = true;
        teams.forEach((team, i) => {
          const carried = entry[5][i];
          const spotter = carried?.[3];
          if (!Array.isArray(carried) || !finite(carried[1]) || !finite(carried[2])
            || !(spotter === null || (Array.isArray(spotter) && typeof spotter[0] === 'string' && finite(spotter[1]) && finite(spotter[2]) && finite(spotter[3])))) { fits = false; return; }
          const state = byTeam[team]!;
          state.spotted = carried[0] === true; state.lastPassS = timeS + carried[1]; state.spottedAtS = timeS + carried[2];
          state.spotter = spotter ? { id: spotter[0], x: spotter[1], z: spotter[2], shareM: spotter[3] } : null;
        });
        if (!fits) continue;
        recs.set(entry[0], { lifeEnded: entry[1] === true, firedAtS: timeS + entry[2], nextCheckS: timeS + entry[3],
          ...(entry[4] !== null ? { fireLoss: entry[4] } : {}), byTeam });
      }
      const stream = rng as unknown as { state?: unknown };
      if (Number.isInteger(saved.stream) && typeof stream.state === 'number') stream.state = saved.stream;
    },
  };

  function bushNearby(p: SpottingVector3): boolean {
    for (let i = 0; i < concealers.length; i++) {
      const c = concealers[i];
      if (c.dead) continue;
      const dx = c.x - p.x, dz = c.z - p.z;
      if (dx * dx + dz * dz <= (c.r + 1.2) * (c.r + 1.2)) return true;
    }
    return false;
  }

  return sys;
}
