/**
 * (arch-27, T-ui-1) The client's first trusted copy of a room's hit and kill events: every closed-set member is held to
 * its set here, before any consumer (the shot log, the killcam, the end screen, the replay recorder) sees it.
 *
 * A room's authority runs in the host player's browser (src/mp/SKILL.md), so a modified host can put any string in any
 * member. A hit's `zone` went from the wire through zoneLabel and t() (neither escapes) into the shot log's innerHTML: one
 * host could write markup into every other player's page. The zone is not free text: it is a plate, a module, a seam or
 * the barrel of the struck tank, a set both sides compute from the same first-party spec. So is every member below.
 *
 * One rule for a value outside its set, decided here: a member the sim always writes (HitEvent's `string | null`) reads as
 * null, the sim's own "none"; a member the sim writes only sometimes is removed; an outcome reads as `nonpen`, the
 * outcome the sim starts every hit from (damage.ts baseEvent); a list keeps only its members in the set. A member
 * naming the struck tank (`targetName`, `targetSpecId`) is replaced by this client's own record of that tank.
 * Validation, not a format change: the wire and PROTOCOL_VERSION stand.
 *
 * Not held here, and why (the census in docs/architecture/PROGRESS.md arch-27): the ids (`shooterId`, `attackerId`,
 * `targetId`, `id`, `killerId`) name the room's own players, looked up, never rendered raw; `shellName` is the
 * shooter's weapon's name, which every sink escapes (shotInfo, the end screen).
 *
 * Pure TypeScript, Node-runnable. First-party: Kevin B. Liu.
 */
import { MODULE_IDS } from '../../sim/moduleCatalog.ts';
import { PLATE_MATERIALS } from '../../sim/plateMaterial.ts';
import { MUNITION_CLASSES } from '../../sim/destructionEvents.ts';
import { SHELL_BEHAVIOR } from '../../sim/damage.ts';
import { eraPlateNames } from '../wire/era.ts';

type Value = {} | null | undefined;
type Payload = Record<string, Value>;

/** The outcomes damage.ts writes to a hit (`event.kind = '...'`, baseEvent's `nonpen`); the receipt reads them there. */
export const HIT_KINDS: ReadonlySet<string> = new Set([
  'nonpen', 'pen', 'ricochet', 'era', 'spaced_absorb', 'screen_pierce', 'he_pen', 'he_splash',
]);
/** The armour trace's frames (armor.ts FRAME_NAME); the receipt reads them there. */
export const IMPACT_FRAMES: ReadonlySet<string> = new Set(['hull', 'turret', 'gun', 'barrel', 'roofGun']);
/** How a hull died, as the authority writes `tank_destroyed.cause` (authoritativeMatch.ts; impact.ts HullImpactKind). */
export const KILL_CAUSES: ReadonlySet<string> = new Set(['shot', 'ammo_rack', 'fire', 'ram', 'blade', 'ringout', 'scuttle', 'impact', 'fall']);
/** A kill or hit made from a weapons platform rather than the vehicle (sim/aerialCombat.ts supportKillSource). */
export const SUPPORT_SOURCES: ReadonlySet<string> = new Set(['ac130', 'drone']);
const MODULES: ReadonlySet<string> = new Set(MODULE_IDS);
const MODULE_STATES: ReadonlySet<string> = new Set(['ok', 'yellow', 'red']);
const MATERIALS: ReadonlySet<string> = new Set(PLATE_MATERIALS);
const MUNITIONS: ReadonlySet<string> = new Set(MUNITION_CLASSES);
const SHELL_TYPES: ReadonlySet<string> = new Set(Object.keys(SHELL_BEHAVIOR));

/** The struck tank as this client has it (its roster actor): its spec, the spec's id, and its crew's seats. */
interface AdoptionTarget {
  readonly spec: { readonly name?: string; readonly armor?: object | null };
  readonly specId: string;
  readonly combat?: { readonly crew?: Readonly<Record<string, unknown>> | null } | null;
}

interface ArmorSets { key: readonly unknown[]; zones: ReadonlySet<string>; plateKinds: ReadonlySet<string>; era: ReadonlySet<string> }
const armorSetsOf = new WeakMap<object, ArmorSets>();
/** What finalizing a spec's combat anatomy changes in place (vehicles/combatAnatomy.ts finalizeCombatAnatomy): a set
 *  computed before it is recomputed after. */
function armorKey(armor: Record<string, unknown>): unknown[] {
  const length = (list: unknown) => (Array.isArray(list) ? list.length : -1);
  return [length(armor.hullPlates), length(armor.turretPlates), length(armor.modules), length(armor.crew), armor.collisionShells,
    armor.trackShapes, armor.externalWeapons, armor.droneScreens, armor.roofGun, armor._seamPlate];
}
const NO_ARMOR: ArmorSets = Object.freeze({ key: [], zones: new Set<string>(), plateKinds: new Set<string>(), era: new Set<string>() });

/**
 * The zones a shot can name on this armour (damage.ts: a plate's name, a module's id, `gun_barrel`, `seam_<plate>` or
 * `seam_hull`) and its plates' kinds: every plate (an object with a `name` and `physicalMm`) and module volume reachable
 * from the model, whichever list holds it (hull, turret, collision cells, track prisms, external weapons, drone screens).
 */
function armorSets(armor: object | null | undefined): ArmorSets {
  if (!armor) return NO_ARMOR;
  const key = armorKey(armor as Record<string, unknown>);
  const cached = armorSetsOf.get(armor);
  if (cached && cached.key.every((value, index) => value === key[index])) return cached;
  const zones = new Set<string>(MODULES);
  zones.add('gun_barrel');
  zones.add('seam_hull');
  const plateKinds = new Set<string>(['main']); // (a seam hit is typed 'main', damage.ts resolveSeamCompatibilityHit)
  const seen = new Set<object>();
  const stack: object[] = [armor];
  while (stack.length) {
    const node = stack.pop()!;
    if (seen.has(node)) continue;
    seen.add(node);
    if (Array.isArray(node)) {
      if (typeof node[0] === 'number') continue; // a vertex or a vector
      for (const item of node) if (item && typeof item === 'object') stack.push(item);
      continue;
    }
    if (ArrayBuffer.isView(node)) continue;
    const record = node as Record<string, unknown>;
    if (typeof record.name === 'string' && typeof record.physicalMm === 'number') {
      zones.add(record.name);
      zones.add(`seam_${record.name}`);
      if (typeof record.kind === 'string') plateKinds.add(record.kind);
    }
    if (typeof record.module === 'string') zones.add(record.module);
    for (const key of Object.keys(record)) {
      const value = record[key];
      if (value && typeof value === 'object') stack.push(value);
    }
  }
  const sets = { key, zones, plateKinds, era: new Set(eraPlateNames(armor)) };
  armorSetsOf.set(armor, sets);
  return sets;
}

const inSet = (set: ReadonlySet<string>, value: Value): value is string => typeof value === 'string' && set.has(value);

/** A member the sim always writes: its value, or null outside the set. */
function always(hit: Payload, key: string, set: ReadonlySet<string>): void {
  if (key in hit && hit[key] !== null && !inSet(set, hit[key])) hit[key] = null;
}
/** A member the sim writes only sometimes: removed outside the set. */
function sometimes(hit: Payload, key: string, set: ReadonlySet<string>): void {
  if (key in hit && !inSet(set, hit[key])) delete hit[key];
}

/**
 * A `shell_hit` payload as the client adopts it: a copy, every closed member held to its set (the module doc's rule).
 * `target` is the struck tank's roster actor, or null when this client has none (every tank-specific member then reads
 * as none).
 */
export function adoptShellHit(payload: Readonly<Payload>, target: AdoptionTarget | null): Payload {
  const hit: Payload = { ...payload };
  const armor = armorSets(target?.spec.armor);
  if (!inSet(HIT_KINDS, hit.kind)) hit.kind = 'nonpen';
  always(hit, 'zone', armor.zones);
  always(hit, 'eraPlate', armor.era);
  always(hit, 'plateKind', armor.plateKinds);
  always(hit, 'impactFrame', IMPACT_FRAMES);
  always(hit, 'shellType', SHELL_TYPES);
  sometimes(hit, 'material', MATERIALS);
  sometimes(hit, 'screenMaterial', MATERIALS);
  sometimes(hit, 'munition', MUNITIONS);
  sometimes(hit, 'attackerSource', SUPPORT_SOURCES);
  if ('modulesHit' in hit) {
    hit.modulesHit = Array.isArray(hit.modulesHit) ? hit.modulesHit.filter((entry: Value) => entry && typeof entry === 'object'
      && inSet(MODULES, (entry as Payload).module) && inSet(MODULE_STATES, (entry as Payload).newState)) : [];
  }
  if ('crewHit' in hit) {
    const seats = target?.combat?.crew ?? null;
    hit.crewHit = Array.isArray(hit.crewHit) && seats
      ? hit.crewHit.filter((name: Value) => typeof name === 'string' && Object.prototype.hasOwnProperty.call(seats, name)) : [];
  }
  if ('eraActivations' in hit) {
    hit.eraActivations = Array.isArray(hit.eraActivations) ? hit.eraActivations.filter((entry: Value) => entry && typeof entry === 'object'
      && inSet(armor.era, (entry as Payload).plate)) : [];
  }
  if ('targetName' in hit) {
    if (typeof target?.spec.name === 'string') hit.targetName = target.spec.name;
    else delete hit.targetName;
  }
  if ('targetSpecId' in hit) {
    if (target) hit.targetSpecId = target.specId;
    else delete hit.targetSpecId;
  }
  return hit;
}

/** A `tank_destroyed` payload's cause and source as the client adopts them: the authority's values, or none. */
export function adoptKill(payload: Readonly<Payload>): { cause: string | undefined; source: string | undefined } {
  return {
    cause: inSet(KILL_CAUSES, payload.cause) ? payload.cause : undefined,
    source: inSet(SUPPORT_SOURCES, payload.source) ? payload.source : undefined,
  };
}
