// Round parts of a gun assembly built on the bore (object292-gun-center-280, Kevin 2026-11-30: "center the object 292s
// cannon on here, also the super black components there are out of place"). The class it closes: a collar, flange, clamp
// band, lip ring or step that belongs on the tube's axis placed at a hard-coded height or offset in the gun frame,
// usually to hold its underside over the deck at full depression. onBore takes no x or y, so a part built with it is
// coaxial with the bore by construction; a part that must clear the deck gets a smaller radius, not a raised centre.
// tools/gun-collar-axis-census.mjs measures it on the built tank. First-party procedural geometry: Kevin B. Liu (NOTICE.md).
import type * as THREE from 'three';
import { cylZ } from '../factoryGeometry.ts';

/** Where a part goes: the builder's own placement in the gun frame (P.addGunExtra, or a slot's P.add bound to it). */
export type BorePlace = (geometry: THREE.BufferGeometry, x: number, y: number, z: number) => void;

/**
 * A round part on the bore, in a gun frame whose z axis is the tube's (x = y = 0 on the bore, +z toward the muzzle):
 * radius r at its front end and rBack at its rear, length len, centred z ahead of the frame's origin.
 */
export function onBore(place: BorePlace, r: number, len: number, z: number, segments: number, rBack = r): void {
  place(cylZ(r, len, segments, rBack), 0, 0, z);
}
