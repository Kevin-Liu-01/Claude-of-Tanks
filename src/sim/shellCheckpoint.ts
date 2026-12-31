/**
 * shellCheckpoint.ts — the rounds in flight, as a host migration's keyframe carries them (NewModeCheckpoint.host.shells).
 *
 * A new host began with none: a round fired before the keyframe never landed there. A miss mattered too: its burst draws
 * from the authority's combat stream, so every later roll was another one (Turbo Ball on Airfield, seed 9: a round in
 * flight at the keyframe burst 57 steps on, and the hulls parted 0.006 m). Each round rides exact (JSON keeps a double
 * whole), its spec by its place among the shooter's own shells, or whole where it is none of them (a roof station's, an
 * airstrike's, a crash round, an earlier Gun Game stage's).
 *
 * Pure: no clock, no draw.
 */
import { Vector3 } from 'three';
import type { DamageShell, DamageShellSpec } from './damage.ts';

/** One round in flight. `n`: position, velocity, age, distance, gravity, penetration left, damage roll, bounces. */
export interface ShellCheckpoint {
  id: number;
  by: string;
  spec: number | DamageShellSpec;
  flags: number;
  n: number[];
  /** The penetration it rolled before any screen; absent: none rolled yet. */
  pen?: number;
  /** The airstrike that launched it (sim/airSupportFire.ts). */
  strike?: number;
  /** The outside weapons it has already rolled against, by target (damage.ts weaponDamageRolls). */
  rolls?: [targetId: string, modules: string[]][];
}

type FlyingShell = DamageShell & { strikeId?: number };
interface Shooter { spec: { gun: { shells?: readonly DamageShellSpec[] } } }

const IS_PLAYER = 1, PEN_ROLLED = 2, CARRIED_THROUGH = 4, ROCKET = 8, THINNED = 16, ROOF_STATION = 32;
const NUMBERS = 12;

/** The live rounds in the order they step, but for those another part of the checkpoint carries (`skip`: a drone's flight). */
export function captureShells(shells: readonly DamageShell[], shooterOf: (id: string) => Shooter | undefined, skip: ReadonlySet<number>): ShellCheckpoint[] {
  const out: ShellCheckpoint[] = [];
  for (const shell of shells as readonly FlyingShell[]) {
    if (shell.dead || skip.has(shell.id)) continue;
    const slot = shooterOf(shell.shooterId)?.spec.gun.shells?.indexOf(shell.spec) ?? -1;
    const entry: ShellCheckpoint = {
      id: shell.id, by: shell.shooterId, spec: slot >= 0 ? slot : shell.spec,
      flags: (shell.isPlayer ? IS_PLAYER : 0) | (shell.penRollDone ? PEN_ROLLED : 0) | (shell.carriedThrough ? CARRIED_THROUGH : 0)
        | (shell.rocket ? ROCKET : 0) | (shell.thinned ? THINNED : 0) | (shell.roofStation ? ROOF_STATION : 0),
      n: [shell.pos.x, shell.pos.y, shell.pos.z, shell.vel.x, shell.vel.y, shell.vel.z, shell.ageS, shell.distM,
        shell.gravityMps2, shell.remainingPenMm, shell.dmgRoll, shell.bounces],
    };
    if (shell.freshPenRollMm !== undefined) entry.pen = shell.freshPenRollMm;
    if (shell.strikeId !== undefined) entry.strike = shell.strikeId;
    if (shell.weaponModuleRolls?.size) entry.rolls = [...shell.weaponModuleRolls].map(([target, modules]) => [target, [...modules]]);
    out.push(entry);
  }
  return out;
}

/** The rounds as captured, in their order; one that does not read whole (or whose shell the shooter no longer has) is left out. */
export function restoreShells(entries: unknown, shooterOf: (id: string) => Shooter | undefined): DamageShell[] {
  const out: DamageShell[] = [];
  for (const entry of (Array.isArray(entries) ? entries : []) as ShellCheckpoint[]) {
    if (!entry || !Number.isInteger(entry.id) || typeof entry.by !== 'string' || !Number.isInteger(entry.flags)
      || !Array.isArray(entry.n) || entry.n.length !== NUMBERS || !entry.n.every((value) => Number.isFinite(value))) continue;
    const spec = typeof entry.spec === 'number' ? shooterOf(entry.by)?.spec.gun.shells?.[entry.spec] : entry.spec;
    if (!spec || !Number.isFinite(spec.velocityMps)) continue;
    const [x, y, z, vx, vy, vz, ageS, distM, gravityMps2, remainingPenMm, dmgRoll, bounces] = entry.n as [number, number, number, number,
      number, number, number, number, number, number, number, number];
    const has = (flag: number): boolean => (entry.flags & flag) !== 0;
    const shell: FlyingShell = {
      id: entry.id, shooterId: entry.by, isPlayer: has(IS_PLAYER), spec,
      // (a step sets prevPos from pos before anything reads it: ballistics.ts stepShell)
      pos: new Vector3(x, y, z), prevPos: new Vector3(x, y, z), vel: new Vector3(vx, vy, vz),
      ageS, distM, dead: false, penRollDone: has(PEN_ROLLED), remainingPenMm, dmgRoll, bounces, carriedThrough: has(CARRIED_THROUGH),
      gravityMps2, rocket: has(ROCKET), thinned: has(THINNED),
    };
    if (has(ROOF_STATION)) shell.roofStation = true;
    if (Number.isFinite(entry.pen)) shell.freshPenRollMm = entry.pen!;
    if (Number.isInteger(entry.strike)) shell.strikeId = entry.strike!;
    if (Array.isArray(entry.rolls)) shell.weaponModuleRolls = new Map(entry.rolls.map(([target, modules]) => [target, new Set(modules)])) as DamageShell['weaponModuleRolls'];
    out.push(shell);
  }
  return out;
}
