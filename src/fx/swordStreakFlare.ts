/**
 * swordStreakFlare.ts — the flare a Sword Tanks strike throws at the top of a hit streak (sword-combos-283; owner
 * 2026-12-08: "yes make the streak read stronger"; fx/swordStreakLook.ts SWORD_STREAK_RAMP's last row). A soft disc in
 * the ramp's orange-hot facing the camera at the strike's point, swelling and fading over FLARE_LIFE_S of FX time (the
 * battle presentation's frame: still while the battle is paused or in photo mode). Normal blending at FLARE_OPACITY at
 * most, so the struck hull still shows through it (registered K3: under 0.6 over the hull's silhouette); drawn over the
 * hull rather than into it (the strike's point lies on its plate, which would hide half the disc).
 */
import * as THREE from 'three';

export const FLARE_LIFE_S = 0.35;
/** Its opacity at its brightest; registered K3 holds the drawn alpha over the hull under 0.6. */
export const FLARE_OPACITY = 0.35;
/** Its size at birth and at the end of its life (m). */
const SIZE0_M = 2.6, SIZE1_M = 3.6;

export interface SwordStreakFlare {
  readonly sprite: THREE.Sprite;
  /** Go off at `pos` (world) in `colorHex`. */
  show(pos: { readonly x: number; readonly y: number; readonly z: number }, colorHex: number): void;
  /** Advance by `dtS` of FX time (0 holds it). */
  update(dtS: number): void;
  dispose(): void;
}

/** A soft radial disc (white centre to clear rim), drawn once; null outside a browser (the sprite draws a flat disc). */
function discTexture(): THREE.Texture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const g = canvas.getContext('2d');
  if (!g) return null;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.35, 'rgba(255,255,255,0.7)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export function createSwordStreakFlare(parent: THREE.Object3D): SwordStreakFlare {
  const material = new THREE.SpriteMaterial({
    map: discTexture(), color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, depthTest: false,
    blending: THREE.NormalBlending, toneMapped: false, fog: false,
  });
  const sprite = new THREE.Sprite(material);
  sprite.name = 'sword_streak_flare';
  sprite.visible = false;
  sprite.renderOrder = 4;
  parent.add(sprite);
  let age = Infinity;
  const draw = (): void => {
    if (!(age < FLARE_LIFE_S)) { sprite.visible = false; material.opacity = 0; return; }
    const t = age / FLARE_LIFE_S;
    sprite.visible = true;
    // at its brightest from birth, fading on a square
    material.opacity = FLARE_OPACITY * (1 - t * t);
    sprite.scale.setScalar(SIZE0_M + (SIZE1_M - SIZE0_M) * t);
  };
  return {
    sprite,
    show(pos, colorHex) {
      sprite.position.set(pos.x, pos.y, pos.z);
      material.color.setHex(colorHex);
      age = 0;
      draw();
    },
    update(dtS) {
      if (!(age < FLARE_LIFE_S)) return;
      age += Math.max(0, Math.min(0.1, dtS || 0));
      draw();
    },
    dispose() {
      sprite.removeFromParent();
      material.map?.dispose();
      material.dispose();
    },
  };
}
