// Runtime registry for geometry-derived armor/module/crew calibration data.
// Browser play registers only the families it is about to construct; fleet
// tools and the dedicated server register the complete generated set.

import type { RuntimeValue } from '../runtimeTypes.ts';
import type { TrackContactReceipt } from '../sim/trackContact.ts';

export interface AnatomyCalibrationBounds extends Record<string, RuntimeValue> {
  readonly min: readonly number[];
  readonly max: readonly number[];
}

export interface AnatomyCalibrationCell extends AnatomyCalibrationBounds {
  readonly vertices: readonly (readonly number[])[];
  readonly faces: readonly (readonly number[])[];
  readonly structureKind?: string | null;
  readonly structureIndex?: number;
  readonly interiorPoint?: readonly number[];
  readonly sourceStock?: string;
  readonly sourceStation?: number;
  /** Release 227 (gen-combat-anatomy HULL_LATERAL_CUTS): one band of a slice cut at a hull's glacis edges. */
  readonly lateralBand?: boolean;
}

export interface AnatomyCalibrationStructure extends AnatomyCalibrationBounds {
  readonly kind?: string;
  readonly sourceHash?: string;
  readonly index?: number;
  /** The main plate this structure's front face stands on (a builder's authoring hint; combatAnatomy
   *  applyStructureFrontPlates): that face takes the plate's armour, its other faces the roof's. */
  readonly frontPlate?: string;
}

export interface AnatomyModuleShapeReceipt extends Record<string, RuntimeValue> {
  readonly module: string;
  readonly turretLocal?: boolean;
  readonly gunFollow?: boolean;
  readonly parts: readonly AnatomyCalibrationBounds[];
}

export interface AnatomyEraPlateReceipt extends Record<string, RuntimeValue> {
  readonly name: string;
  readonly owner: 'hull' | 'turret';
  /** Exact visible cassette faces sharing one gameplay depletion id. */
  readonly surfaces?: readonly (readonly (readonly number[])[])[];
  /** r1 compatibility for receipts generated before multi-face ERA fitting. */
  readonly verts?: readonly (readonly number[])[];
  readonly visualSectors?: readonly string[];
}

/**
 * The turret ring as built (tools/gen-combat-anatomy.mjs, turretRingWell.ts measureTurretRing), in the rig_hull frame:
 * the rig_turret seat, the deck top under the ring, the hull-side race's outer radius (inside the turret base), how far
 * the deck falls away under the race's rim, the turret base's inscribed radius over the deck and the well's floor. A
 * wreck's ring plate and a hulk's well are sized from it, and the anatomy's turretRing volume (a sim module) centres on
 * its seat and deck (combatAnatomy.ts alignTurretRing, 240). The generator does not publish it yet (233: a fleet anatomy
 * update would be needed): a visual without one measures its own build once (turretRingWell.ts measureTurretRing), and
 * the volume stands on the turret pivot's axis.
 */
export interface AnatomyTurretRingReceipt extends Record<string, RuntimeValue> {
  readonly seat: readonly number[];
  readonly deckY: number;
  readonly rimR: number;
  readonly skirt: number;
  readonly footR: number;
  /** The well's floor: a floor plate over the highest of the hull's undersides under the opening, and over its skin. */
  readonly floorY?: number;
  /** The well's wall under the race's lip where the hull's skin keeps it narrower than the gear's band (a ledge). */
  readonly wellR?: number;
  /** The nearest the hull's skin comes to the ring's axis under the lip, when within a hulk crumple's reach of it. */
  readonly skinR?: number;
  /** The hull the turret traverses over (turretRingWell.ts measureTurretSweep): the first band's inner radius (m). */
  readonly sweepR0?: number;
  /** Per TURRET_SWEEP_BIN_M band out from sweepR0, the hull's highest top on any bearing over the deck (m). */
  readonly sweepDy?: readonly number[];
}

/**
 * 235 crew fit (tools/crew-seat-fit.mjs): a P50 (1.75 m) body seated at one crew station, in its frame (hull, or turret
 * at rest). The posture is the Gallery mannequin's joint angles (radians); `head` the head centre; `min`/`max` the
 * station box (the largest box inside the shell within the body's bounds); `shapes` the body's hit shapes (head first,
 * then torso, thighs and shins, held to the armour proper: a piece crossing the turret ring's open gap is cut out).
 * `relaxed` names the obstacles the seat had to ignore; `trimmed` is the body's outside share where no posture fitted.
 */
export interface AnatomyCrewSeatReceipt extends Record<string, RuntimeValue> {
  readonly crew: string;
  readonly frame: 'hull' | 'turret';
  readonly posture: {
    readonly kind: string;
    readonly tuck: number;
    readonly trunk: number;
    readonly hip: number;
    readonly knee: number;
    readonly shoulder: number;
    readonly elbow: number;
    readonly neck: number;
  };
  readonly pelvis: readonly number[];
  readonly head: readonly number[];
  readonly min: readonly number[];
  readonly max: readonly number[];
  readonly shapes: readonly (
    | { readonly kind: 'ellipsoid'; readonly center: readonly number[]; readonly radii: readonly number[] }
    | { readonly kind: 'capsule'; readonly a: readonly number[]; readonly b: readonly number[]; readonly radius: number }
  )[];
  /** Where HE splash strikes the body: head, torso, lap. */
  readonly blastPoints: readonly (readonly number[])[];
  readonly relaxed?: string;
  readonly trimmed?: number;
}

/**
 * hitbox-fit-274 (tools/gen-combat-anatomy.mjs plateFitsFor; tools/hitbox-fit-census-lib.mjs plateFitReceipts): an
 * authored non-main plate (spaced, external or ERA layer) that does not lie on this build's drawn geometry: its owner
 * frame, name and vertex mean in that frame (`at`, how the finalizer finds it), its centre's gap to the drawn mesh and the
 * share of it off the build, and what the finalizer does with it (combatAnatomy.ts applyPlateFits): `crop` it to the part
 * it overhangs, `fit` it onto the part it stands off (both with its new outlines, `pieces`, in its frame: one, or one per
 * face of a folded part), `drop` it (`why`: `notDrawn`, nothing but the structural wall is drawn there; `inShell`, it
 * lies buried in the main shell), or `hold` it where it stands (`why: 'unfitted'`: its part is drawn but not as one sheet,
 * a skirt fused into the hull's solid block; the model owes a separate sheet and tools/hitbox-fit-census.mjs holds it to
 * its ledger).
 */
export interface AnatomyPlateFitReceipt extends Record<string, RuntimeValue> {
  readonly owner: 'hull' | 'turret';
  readonly name: string;
  readonly kind: string;
  readonly at: readonly number[];
  readonly gapM: number;
  readonly offShare: number;
  readonly action: 'crop' | 'fit' | 'drop' | 'hold';
  readonly pieces?: readonly (readonly (readonly number[])[])[];
  readonly why?: 'notDrawn' | 'inShell' | 'unfitted';
}

/**
 * The combat frame and weapons' mouths as the build draws them (276; tools/combat-rig-measure.mjs measures them and
 * finalizeCombatAnatomy applies them on every driver): pivots in the hull and turret frames, the barrel to the drawn
 * mouth, the mouth across the bore, a twin plant's mouths, each launcher tube's mouth and bore, the track hitbox hulls.
 */
export interface AnatomyCombatRig {
  readonly turretPivot: readonly [number, number, number];
  readonly gunPivot: readonly [number, number, number];
  readonly lengthM?: number;
  readonly mouth?: { readonly x: number; readonly y: number };
  readonly mouths?: readonly { readonly x: number; readonly y: number }[];
  readonly launchers?: readonly { readonly x: number; readonly y: number; readonly z: number; readonly pitch: number; readonly yaw: number }[];
  readonly trackHulls?: readonly { readonly x0: number; readonly x1: number; readonly poly: readonly (readonly [number, number])[] }[];
}

export interface CombatAnatomyCalibration extends Record<string, RuntimeValue> {
  /** hitbox-fit-274: the authored layers not on this build's drawn geometry (absent when every layer sits on it). */
  readonly plateFits?: readonly AnatomyPlateFitReceipt[];
  readonly externalWeapons?: readonly AnatomyWeaponReceipt[];
  readonly hull: AnatomyCalibrationBounds;
  readonly turret?: AnatomyCalibrationBounds | null;
  readonly hullCollision?: readonly AnatomyCalibrationCell[];
  readonly turretCollision?: readonly AnatomyCalibrationCell[];
  readonly hullStructureCollision?: readonly AnatomyCalibrationCell[];
  readonly turretStructureCollision?: readonly AnatomyCalibrationCell[];
  readonly hullStructures?: readonly AnatomyCalibrationStructure[];
  readonly turretStructures?: readonly AnatomyCalibrationStructure[];
  readonly moduleShapes?: readonly AnatomyModuleShapeReceipt[];
  readonly eraPlates?: readonly AnatomyEraPlateReceipt[];
  tracks: {
    readonly left: AnatomyCalibrationBounds;
    readonly right: AnatomyCalibrationBounds;
  };
  /** The tracks' ground contact as the builder lays it (sim/trackContact.ts): the movement solve's receipt. */
  readonly trackContact?: TrackContactReceipt;
  /** The combat frame, mouths and track hulls as built (276): every driver's, through finalizeCombatAnatomy. */
  readonly rig?: AnatomyCombatRig;
  /** The turret ring as built (turreted tanks). */
  readonly turretRing?: AnatomyTurretRingReceipt;
  /** Where each crew member sits (235 crew fit), in the internal layout's crew order: joined from the tank's
   *  CrewSeatRow on read (281), never in the anatomy table itself. */
  readonly crewSeats?: readonly AnatomyCrewSeatReceipt[];
  /** Where each sketched module sits (266), placed around the seated crew in one priority order, inside its armour:
   *  joined from the CrewSeatRow on read (281). */
  readonly moduleSeats?: readonly AnatomyModuleSeatReceipt[];
}

/**
 * (281) One tank's seats (tools/gen-crew-seats.mjs, src/vehicles/crewSeatGroups): their own table beside the anatomy, so
 * a seat re-fit rewrites only them and an anatomy measurement never runs the fit. combatAnatomyCalibration(id) joins
 * them into the tank's calibration, so every reader sees the calibration it saw when the seats were in its row.
 */
export interface CrewSeatRow extends Record<string, RuntimeValue> {
  readonly crewSeats: readonly AnatomyCrewSeatReceipt[];
  readonly moduleSeats: readonly AnatomyModuleSeatReceipt[];
}

/**
 * 266 module placement (tools/crew-seat-fit.mjs placeModules): a sketched module's parts in its frame (hull, or turret
 * at rest), each the largest box inside its armour clear of the crew and of the modules placed before it.
 */
export interface AnatomyModuleSeatReceipt extends Record<string, RuntimeValue> {
  readonly module: string;
  readonly turretLocal: boolean;
  readonly parts: readonly AnatomyCalibrationBounds[];
}

export interface AnatomyWeaponReceipt extends AnatomyCalibrationCell {
  readonly module: 'missileRack' | 'gun';
  readonly armorMm: number;
  readonly turretLocal: boolean;
  readonly gunFollow: boolean;
}

const calibrations = new Map<string, CombatAnatomyCalibration>();
const seatRows = new Map<string, CrewSeatRow>();
const joined = new Map<string, CombatAnatomyCalibration>();

function isRecord(value: RuntimeValue): value is Record<string, RuntimeValue> {
  return value !== null && typeof value === 'object';
}

function isCalibration(value: RuntimeValue): value is CombatAnatomyCalibration {
  if (!isRecord(value) || !isRecord(value.hull) || !isRecord(value.tracks)) return false;
  return isRecord(value.tracks.left) && isRecord(value.tracks.right);
}

function isSeatRow(value: RuntimeValue): value is CrewSeatRow {
  return isRecord(value) && Array.isArray(value.crewSeats) && Array.isArray(value.moduleSeats);
}

export function registerCombatAnatomyCalibrations(
  nextCalibrations: Readonly<Record<string, RuntimeValue>> | null | undefined,
): void {
  for (const [id, calibration] of Object.entries(nextCalibrations || {})) {
    if (!isCalibration(calibration)) {
      throw new Error(`Invalid combat anatomy calibration: ${id}`);
    }
    // (281) a tank's seats come from its seat row alone: a joined calibration registered back (a receipt varying one
    // field) leaves its seats behind
    const { crewSeats: _crew, moduleSeats: _modules, ...anatomy } = calibration;
    calibrations.set(id, anatomy as CombatAnatomyCalibration);
    joined.delete(id);
  }
}

/** (281) Register tanks' seat rows (a crewSeatGroups module, or the crewSeats index for the whole fleet). */
export function registerCrewSeats(nextSeats: Readonly<Record<string, RuntimeValue>> | null | undefined): void {
  for (const [id, row] of Object.entries(nextSeats || {})) {
    if (!isSeatRow(row)) throw new Error(`Invalid crew seat row: ${id}`);
    seatRows.set(id, row);
    joined.delete(id);
  }
}

/** A tank's calibration with its seats joined in (281); null until both its anatomy and its seats are registered. */
export function combatAnatomyCalibration(id: string): CombatAnatomyCalibration | null {
  const cached = joined.get(id);
  if (cached) return cached;
  const calibration = calibrations.get(id), seats = seatRows.get(id);
  if (!calibration || !seats) return null;
  // the seats sit where the generator wrote them in the row before 281: after the measured cells, before plateFits
  const { plateFits, ...cells } = calibration;
  const row = Object.freeze({ ...cells, crewSeats: seats.crewSeats, moduleSeats: seats.moduleSeats, ...(plateFits ? { plateFits } : {}) });
  joined.set(id, row);
  return row;
}

export function hasCombatAnatomyCalibration(id: string): boolean {
  return calibrations.has(id) && seatRows.has(id);
}
