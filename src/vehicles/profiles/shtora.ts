// Shared OTShU emitter vocabulary extracted from the original ruShtora rig.
// Source-X callers use an equipment-only adapter; no Russian hull/turret pack
// is imported merely to construct two optical fittings.
import * as THREE from 'three';
import { KIT } from './kit.ts';
import { cloneRehookedVehicleMaterial } from '../materials.ts';
import { markVehicleNightLens, prepareVehicleNightLensParts, registerVehicleNightLensMesh } from '../vehicleNightLighting.ts';

interface ShtoraPort {
  readonly mats: { readonly dark: THREE.MeshStandardMaterial };
  readonly turretG: THREE.Group;
  /** The tank's disposables: the lens material holds its own cascade registration until the tank releases it, and the
   *  lens geometries end with the tank (battle-growth-281). */
  readonly disposables?: { push(resource: THREE.Material | THREE.BufferGeometry): unknown };
  _shtoraRed?: THREE.MeshStandardMaterial;
  _shtoraBlue?: THREE.MeshStandardMaterial;
  _shtoraSlit?: THREE.MeshStandardMaterial;
  add(slot: string, geometry: THREE.BufferGeometry, x: number, y: number, z: number): void;
}

interface ShtoraSeats {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly scale: number;
  readonly round: boolean;
  readonly kit: boolean;
  readonly offset?: readonly [number, number, number];
  /** Lens tint: the OTShU red by default; blue where the owner asked for it (T-90MS X, 2026-09-16). */
  readonly lens?: 'red' | 'blue';
  /** A narrow horizontal slit lens in a dark visor frame in place of the round lens (the Object 477 Molot, owner
   *  2026-11-11: "slit eyes instead of circles"); the kit's louvres stand above and below the slit. Off by default. */
  readonly slit?: boolean;
}

export function addShtoraEyes(P: ShtoraPort, seats: ShtoraSeats): void {
  const { box } = KIT;
  const { x, scale: es } = seats;
  const [dx, dy, dz] = seats.offset ?? [0, 0, 0];
  const y = seats.y + dy, zc = seats.z + dz;
  const blue = seats.lens === 'blue';
  if (seats.round && !(blue ? P._shtoraBlue : P._shtoraRed)) {
    const material = cloneRehookedVehicleMaterial(P.mats.dark);
    material.color.setHex(blue ? 0x0c2a5a : 0x54180e);
    material.emissive.setHex(blue ? 0x1a4a9a : 0x7c2410);
    P.disposables?.push(material); // released with the tank (2026-10-17)
    if (blue) P._shtoraBlue = material; else P._shtoraRed = material;
  }
  const lensMaterial = blue ? P._shtoraBlue : P._shtoraRed;
  // the slit's own lens (Main 2026-11-12): a narrow lens shows little of its glow, so it is a lighter tint of its colour
  // with a little more self-light, and it reads as blue (or red) rather than navy; the round lenses keep theirs
  if (seats.slit && !P._shtoraSlit) {
    const material = cloneRehookedVehicleMaterial(P.mats.dark);
    material.color.setHex(blue ? 0x1f5cb8 : 0x8c2a16);
    material.emissive.setHex(blue ? 0x2f6fd6 : 0xa8361a);
    P.disposables?.push(material);
    P._shtoraSlit = material;
  }
  for (const s of [-1, 1]) {
    P.add('turretDark', box(0.24 * es, 0.27 * es, 0.22 * es), s * x + dx, y, zc);
    if (seats.slit) {
      P.add('turretDark', box(0.21 * es, 0.085 * es, 0.03 * es), s * x + dx, y, zc + 0.11 * es);
      const geometry = markVehicleNightLens(box(0.17 * es, 0.026 * es, 0.012 * es), 'shtora');
      prepareVehicleNightLensParts([geometry]);
      const lens = new THREE.Mesh(geometry, P._shtoraSlit);
      lens.position.set(s * x + dx, y, zc + 0.127 * es);
      lens.castShadow = lens.receiveShadow = true;
      P.turretG.add(lens);
      P.disposables?.push(geometry);
      registerVehicleNightLensMesh(lens, [geometry]);
    } else if (seats.round) {
      P.add('turretDark', KIT.cylZ(0.100 * es, 0.055 * es, 16), s * x + dx, y, zc + 0.0975 * es);
      P.add('turretDetail', KIT.cylZ(0.106 * es, 0.016 * es, 16), s * x + dx, y, zc + 0.092 * es);
      const geometry = markVehicleNightLens(KIT.cylZ(0.072 * es, 0.014 * es, 16), 'shtora');
      prepareVehicleNightLensParts([geometry]);
      const lens = new THREE.Mesh(geometry, lensMaterial);
      lens.position.set(s * x + dx, y, zc + 0.123 * es);
      lens.castShadow = lens.receiveShadow = true;
      P.turretG.add(lens);
      P.disposables?.push(geometry);
      registerVehicleNightLensMesh(lens, [geometry]);
    } else {
      P.add('turretGlass', markVehicleNightLens(box(0.17, 0.18, 0.03), 'shtora'), s * x + dx, y, zc + 0.115);
    }
    P.add('turretDetail', box(0.27 * es, 0.04 * es, 0.24 * es), s * x + dx, y + 0.155 * es, zc + 0.01 * es);
    if (seats.kit) {
      const louvres = seats.slit ? [-0.09, 0.09] : [0, 1, 2].map((fi) => -0.056 + fi * 0.056);
      for (const ly of louvres) {
        P.add('turretDark', box(0.19 * es, 0.024 * es, 0.014 * es), s * x + dx, y + ly * es, zc + 0.118 * es);
      }
      P.add('turretDetail', box(0.014 * es, 0.21 * es, 0.19 * es), s * (x + 0.122 * es) + dx, y, zc - 0.005 * es);
      P.add('turretDetail', box(0.014 * es, 0.21 * es, 0.19 * es), s * (x - 0.122 * es) + dx, y, zc - 0.005 * es);
      P.add('turretDark', box(0.18 * es, 0.045 * es, 0.16 * es), s * x + dx, y - 0.155 * es, zc - 0.045 * es);
    }
  }
}
