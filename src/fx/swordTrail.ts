/**
 * swordTrail.ts — the ribbon a Sword Tanks blade leaves through a strike (sword-combos-283; owner 2026-12-08: "make the
 * sword combat look a lot more fluid and dynamic and super cool"). The outer two thirds of the blade, sampled each frame
 * while a move swings, drawn as a strip that is white-hot at the blade and fades to the team's edge tint over LIFE_S:
 * added to the scene in the team's tint, laid over it in a hit streak's colour (fx/swordStreakLook.ts). Kept in the tank
 * root's frame, so a hull driving through its own swing carries the ribbon with it.
 *
 * Rendering only: the simulation's blade (sim/swordBlades.ts) never reads it.
 */
import * as THREE from 'three';
import { nightEmissionSharedUniforms } from '../engine/nightEmissionMaterial.ts';

/** How long a point of the ribbon lasts, s, and how many it keeps (a 60 Hz frame each). */
const LIFE_S = 0.16;
const POINTS = 14;
/** Where along the blade the ribbon starts (a share of its length from the guard); a hit streak runs it further in. */
const INNER = 0.35;
/** The camera's exposure (post.ts sets it each frame), by reference: a streak's colour is held under its level after it. */
const cameraExposure = nightEmissionSharedUniforms().nightEmissionExposure as { value: number };

export interface SwordTrail {
  readonly mesh: THREE.Mesh;
  /** One frame: `on` while a move swings (the presenter's window), `dtS` the frame's seconds. */
  update(on: boolean, dtS: number): void;
  setColor(color: number): void;
  /** The hit streak's look (fx/swordStreakLook.ts SWORD_STREAK_RAMP): the span along the blade (a multiplier) and the
   *  ribbon's colour (null: the team's tint, setColor's) and its level at the tone curve's input (its brightest channel
   *  after the camera's exposure; 1 when absent). */
  setStreak(span: number, color: number | null, level?: number): void;
}

/** A trail for `blade` (its tip at `tipZ` along its +Z, its guard at `guardZ`), drawn in `root`'s frame. */
export function createSwordTrail(root: THREE.Object3D, blade: THREE.Object3D, guardZ: number, tipZ: number): SwordTrail {
  const positions = new Float32Array(POINTS * 2 * 3);
  const colors = new Float32Array(POINTS * 2 * 4);
  const index: number[] = [];
  for (let i = 0; i < POINTS - 1; i++) {
    const a = i * 2, b = a + 1, c = a + 2, d = a + 3;
    index.push(a, b, c, b, d, c);
  }
  const geometry = new THREE.BufferGeometry();
  const position = new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage);
  const color = new THREE.BufferAttribute(colors, 4).setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('position', position);
  geometry.setAttribute('color', color);
  geometry.setIndex(index);
  geometry.setDrawRange(0, 0);
  const material = new THREE.MeshBasicMaterial({
    vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
    side: THREE.DoubleSide, toneMapped: false, fog: false,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'sword_trail';
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.visible = false;
  mesh.renderOrder = 3;
  root.add(mesh);

  // the ring of samples, newest first: base xyz, tip xyz (root frame) and age
  const base = new Float32Array(POINTS * 3), tip = new Float32Array(POINTS * 3), age = new Float32Array(POINTS);
  let count = 0;
  const team = new THREE.Color(0x6fe887), tint = new THREE.Color(0x6fe887);
  const toRoot = new THREE.Matrix4(), v = new THREE.Vector3();
  let innerZ = guardZ + (tipZ - guardZ) * INNER, streakColor: number | null = null, streakLevel = 1;
  const streakBase = new THREE.Color();

  function sample(): void {
    blade.updateWorldMatrix(true, false);
    root.updateWorldMatrix(true, false);
    toRoot.copy(root.matrixWorld).invert().multiply(blade.matrixWorld);
    for (let i = Math.min(count, POINTS - 1); i > 0; i--) {
      base[i * 3] = base[(i - 1) * 3]!; base[i * 3 + 1] = base[(i - 1) * 3 + 1]!; base[i * 3 + 2] = base[(i - 1) * 3 + 2]!;
      tip[i * 3] = tip[(i - 1) * 3]!; tip[i * 3 + 1] = tip[(i - 1) * 3 + 1]!; tip[i * 3 + 2] = tip[(i - 1) * 3 + 2]!;
      age[i] = age[i - 1]!;
    }
    v.set(0, 0, innerZ).applyMatrix4(toRoot);
    base[0] = v.x; base[1] = v.y; base[2] = v.z;
    v.set(0, 0, tipZ).applyMatrix4(toRoot);
    tip[0] = v.x; tip[1] = v.y; tip[2] = v.z;
    age[0] = 0;
    count = Math.min(POINTS, count + 1);
  }

  return {
    mesh,
    update(on, dtS) {
      const dt = Math.max(0, Math.min(0.1, dtS || 0));
      for (let i = 0; i < count; i++) age[i] = age[i]! + dt;
      while (count > 0 && age[count - 1]! > LIFE_S) count--;
      if (on && mesh.parent) sample();
      if (count < 2) { mesh.visible = false; geometry.setDrawRange(0, 0); return; }
      if (streakColor !== null) {
        // held under its level through any exposure (a dimmer colour stays as it is)
        const peak = Math.max(streakBase.r, streakBase.g, streakBase.b, 1e-6) * Math.max(1e-6, cameraExposure.value);
        tint.copy(streakBase).multiplyScalar(Math.min(1, streakLevel / peak));
      }
      for (let i = 0; i < count; i++) {
        const life = 1 - age[i]! / LIFE_S;
        const head = i === 0 ? 1 : life;
        // white-hot where the blade is, the team's tint behind it, fading out
        // (a streak's colour keeps only a thin white edge at the blade: the strip folds over itself through a swing, and a
        // wide white head laid over it would wash the colour out)
        const white = streakColor === null ? Math.max(0, 1 - i / 3) : Math.max(0, 1 - i * 0.75) * 0.5;
        const r = tint.r + (1 - tint.r) * white, g = tint.g + (1 - tint.g) * white, b = tint.b + (1 - tint.b) * white;
        // a streak's ribbon holds solid for the first half of its life, then fades: a bold slash whose colour is its own,
        // not the ground's through it
        const alpha = streakColor === null ? head * head : Math.min(1, head * 2);
        positions.set([base[i * 3]!, base[i * 3 + 1]!, base[i * 3 + 2]!, tip[i * 3]!, tip[i * 3 + 1]!, tip[i * 3 + 2]!], i * 6);
        // the inner edge dimmer than the tip's (the tip moves fastest)
        // (a streak's ribbon near opaque, so its colour reads over any ground, registered K2)
        const inner = streakColor === null ? 0.25 : 0.85, outer = streakColor === null ? 0.9 : 1;
        colors.set([r, g, b, alpha * inner, r, g, b, alpha * outer], i * 8);
      }
      position.needsUpdate = true;
      color.needsUpdate = true;
      position.clearUpdateRanges();
      color.clearUpdateRanges();
      position.addUpdateRange(0, count * 6);
      color.addUpdateRange(0, count * 8);
      geometry.setDrawRange(0, (count - 1) * 6);
      mesh.visible = true;
    },
    setColor(hex) { team.setHex(hex); if (streakColor === null) tint.copy(team); },
    setStreak(span, color, level = 1) {
      innerZ = tipZ - (tipZ - guardZ) * Math.min(1, (1 - INNER) * Math.max(1, span));
      streakColor = color;
      streakLevel = level;
      if (color === null) tint.copy(team); else { streakBase.setHex(color); tint.copy(streakBase); }
      // a streak's colour is drawn over what lies behind (an added amber washes into a sunlit ground); the team's glows
      const blending = color === null ? THREE.AdditiveBlending : THREE.NormalBlending;
      if (material.blending !== blending) { material.blending = blending; material.needsUpdate = true; }
    },
  };
}
