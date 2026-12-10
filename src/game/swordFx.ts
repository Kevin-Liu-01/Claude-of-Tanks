/**
 * swordFx.ts — what a Sword Tanks blade throws off where it meets something (sword-combos-283; owner 2026-12-08: "make
 * the sword combat look a lot more fluid and dynamic and super cool"). A strike throws sparks off the struck plate, more
 * and bigger the harder it lands; two blades meeting (a clash) and a guard catching an attack (a parry) throw a shower of
 * streaks; the camera kicks when the own tank lands a strike, takes one, or is in a clash or a parry. A strike's sparks and
 * kick grow with the attacker's hit streak (fx/swordStreakLook.ts SWORD_STREAK_RAMP), past the share's own caps: from
 * the first strike in a row its sparks take the ramp's colour (fx/effects.ts bladeSparks), and at the cap a flare goes
 * off at the point (fx/swordStreakFlare.ts).
 *
 * Presentation only, on the bus's blade events (game/state.ts offline, mp/presentation/battlePresentation.ts online), at
 * the points the simulation found; the effects are the shells' (fx/effects.ts impact: 'nonpen' sparks off steel,
 * 'ricochet' streaks).
 */
import { Vector3 } from 'three';
import type { EventBus } from './stateCore.ts';
import { swordStreakLook } from '../fx/swordStreakLook.ts';

type Point = readonly [number, number, number];
interface BladeHit { attackerId?: string; targetId?: string; damage?: number; targetMaxHp?: number; streak?: number; pos?: Point }
interface BladeClash { aId?: string; bId?: string; speedMps?: number; pos?: Point }
interface BladeParry { attackerId?: string; defenderId?: string; broken?: boolean; pos?: Point }

export interface SwordFxOptions {
  bus: Pick<EventBus, 'on' | 'off'>;
  fx(): {
    impact(kind: string, pos: Vector3, normal: Vector3, caliberMm: number, material?: string): void;
    bladeSparks(pos: Vector3, normal: Vector3, caliberMm: number, colorHex: number, count: number): void;
  } | null;
  /** The streak's flare (fx/swordStreakFlare.ts), or null. */
  flare?(): { show(pos: Vector3, colorHex: number): void } | null;
  rig: { addTrauma(amount: number): void };
  ownId(): string | null;
  /** A tank's position (the struck plate's normal is taken from it), or null. */
  tankPos(id: string): { readonly x: number; readonly y: number; readonly z: number } | null;
}

/** The sparks' size by the strike's share of max hit points: a graze 40 mm's, a full-power hit 150 mm's. */
const CALIBER_MIN = 40, CALIBER_PER_SHARE = 700, CALIBER_MAX = 150;
/** A strike over this share also throws the streaks. */
const STREAK_SHARE = 0.08;
/** The camera's kick: landing a strike, taking one (by share), a clash, a parry. */
const KICK_LAND = 0.1, KICK_LAND_PER_SHARE = 1.2, KICK_TAKEN = 0.16, KICK_TAKEN_PER_SHARE = 2, KICK_MAX = 0.5;
const KICK_CLASH = 0.22, KICK_PARRY = 0.28;

export function bindSwordFx(options: SwordFxOptions): () => void {
  const pos = new Vector3(), normal = new Vector3();
  const at = (p: Point | undefined): boolean => {
    if (!p || !Number.isFinite(p[0]) || !Number.isFinite(p[1]) || !Number.isFinite(p[2])) return false;
    pos.set(p[0], p[1], p[2]);
    return true;
  };
  /** The normal off `id`'s hull toward the point (level), else up. */
  const off = (id: string | undefined): Vector3 => {
    const c = id ? options.tankPos(id) : null;
    if (c) normal.set(pos.x - c.x, 0.35, pos.z - c.z);
    else normal.set(0, 1, 0);
    if (normal.lengthSq() < 1e-6) normal.set(0, 1, 0);
    return normal.normalize();
  };
  const kick = (amount: number, scale = 1) => options.rig.addTrauma(Math.min(KICK_MAX, amount) * scale);
  const listeners: [string, (payload: unknown) => void][] = [
    ['tank:blade', (payload) => {
      const p = payload as BladeHit | null;
      if (!p || !at(p.pos)) return;
      const share = p.targetMaxHp && p.damage ? p.damage / p.targetMaxHp : 0;
      const look = swordStreakLook(p.streak);
      const fx = options.fx();
      if (fx) {
        off(p.targetId);
        const caliber = Math.min(CALIBER_MAX, CALIBER_MIN + share * CALIBER_PER_SHARE) * look.spark;
        if (look.color === null) fx.impact('nonpen', pos, normal, caliber);
        else fx.bladeSparks(pos, normal, caliber, look.color, look.sparkCount);
        if (share >= STREAK_SHARE || look.level > 0) fx.impact('ricochet', pos, normal, caliber);
      }
      if (look.flare !== null) options.flare?.()?.show(pos, look.flare);
      const own = options.ownId();
      if (own && p.attackerId === own) kick(KICK_LAND + share * KICK_LAND_PER_SHARE, look.kick);
      else if (own && p.targetId === own) kick(KICK_TAKEN + share * KICK_TAKEN_PER_SHARE, look.kick);
    }],
    ['tank:clash', (payload) => {
      const p = payload as BladeClash | null;
      if (!p || !at(p.pos)) return;
      const fx = options.fx();
      if (fx) {
        normal.set(0, 1, 0);
        fx.impact('ricochet', pos, normal, 100);
        fx.impact('nonpen', pos, normal, 70);
      }
      const own = options.ownId();
      if (own && (p.aId === own || p.bId === own)) kick(KICK_CLASH);
    }],
    ['tank:parry', (payload) => {
      const p = payload as BladeParry | null;
      if (!p || !at(p.pos)) return;
      const fx = options.fx();
      if (fx) {
        off(p.defenderId);
        fx.impact('ricochet', pos, normal, 130);
        fx.impact('ricochet', pos, normal.set(-normal.x, normal.y, -normal.z), 110);
        fx.impact('nonpen', pos, normal, p.broken ? 140 : 90);
      }
      const own = options.ownId();
      if (own && (p.attackerId === own || p.defenderId === own)) kick(KICK_PARRY);
    }],
  ];
  for (const [event, handler] of listeners) options.bus.on(event, handler);
  return () => { for (const [event, handler] of listeners) options.bus.off(event, handler); };
}
