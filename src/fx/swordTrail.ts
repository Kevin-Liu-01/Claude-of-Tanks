/**
 * swordTrail.ts — the ribbon a Sword Tanks blade leaves through a strike (sword-combos-283; owner 2026-12-08: "make the
 * sword combat look a lot more fluid and dynamic and super cool"). The outer two thirds of the blade, sampled each frame
 * while a move swings, drawn as an additive strip that is white-hot at the blade and fades to the team's edge tint over
 * LIFE_S. Kept in the tank root's frame, so a hull driving through its own swing carries the ribbon with it.
 *
 * Rendering only: the simulation's blade (sim/swordBlades.ts) never reads it.
 */
import * as THREE from 'three';

/** How long a point of the ribbon lasts, s, and how many it keeps (a 60 Hz frame each). */
const LIFE_S = 0.16;
const POINTS = 14;
/** Where along the blade the ribbon starts (a share of its length from the guard); a hit streak runs it further in. */
const INNER = 0.35;
/** The ribbon's colour at a hit streak's full heat (game/swordStreakLook.ts SWORD_STREAK_HOT). */
const HOT = 0xffc44d;

export interface SwordTrail {
  readonly mesh: THREE.Mesh;
  /** One frame: `on` while a move swings (the presenter's window), `dtS` the frame's seconds. */
  update(on: boolean, dtS: number): void;
  setColor(color: number): void;
  /** The hit streak's look (game/swordStreakLook.ts): the span along the blade (a multiplier) and the heat (0..1). */
  setStreak(span: number, heat: number): void;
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
  const team = new THREE.Color(0x6fe887), hot = new THREE.Color(HOT), tint = new THREE.Color(0x6fe887);
  const toRoot = new THREE.Matrix4(), v = new THREE.Vector3();
  let innerZ = guardZ + (tipZ - guardZ) * INNER, heat = 0;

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
      for (let i = 0; i < count; i++) {
        const life = 1 - age[i]! / LIFE_S;
        const head = i === 0 ? 1 : life;
        // white-hot where the blade is, the team's tint behind it, fading out
        const white = Math.max(0, 1 - i / 3);
        const r = tint.r + (1 - tint.r) * white, g = tint.g + (1 - tint.g) * white, b = tint.b + (1 - tint.b) * white;
        const alpha = head * head;
        positions.set([base[i * 3]!, base[i * 3 + 1]!, base[i * 3 + 2]!, tip[i * 3]!, tip[i * 3 + 1]!, tip[i * 3 + 2]!], i * 6);
        // the inner edge dimmer than the tip's (the tip moves fastest)
        colors.set([r, g, b, alpha * 0.25, r, g, b, alpha * 0.9], i * 8);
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
    setColor(hex) { team.setHex(hex); tint.copy(team).lerp(hot, heat); },
    setStreak(span, h) {
      innerZ = tipZ - (tipZ - guardZ) * Math.min(1, (1 - INNER) * Math.max(1, span));
      heat = Math.max(0, Math.min(1, h));
      tint.copy(team).lerp(hot, heat);
    },
  };
}
