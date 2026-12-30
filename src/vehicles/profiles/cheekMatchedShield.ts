// Gun shields cut to their own turret's cheeks (292, Kevin 2026-12-29: "a gun assembly that matches the slope and angles
// of the turret cheeks and plates like we do for the ztz 99a2"): the elevating armour round the gun continues the cheek
// planes either side of the throat, so with the gun level the turret front reads as one faceted face. Each turret gives
// its own sections across the throat (longwei.ts addCheekMatchedShield, upiorUpgrade.ts upiorShieldSection); this file
// owns the loft they share. First-party: Kevin B. Liu (NOTICE.md).
import * as THREE from 'three';
import { sectionSolid, type SectionPoint } from './sectionSolid.ts';

/** A profile point in a side section: [z, y]. */
export type ZY = readonly [number, number];

function signedArea(ring: readonly SectionPoint[]): number {
  let area = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    area += a[0] * b[1] - b[0] * a[1];
  }
  return area;
}

/** A closed solid lofted along +X from per-station (z, y) profiles: sectionSolid's loft turned onto the X axis. */
export function loftX(stations: readonly { x: number; ring: readonly ZY[] }[]): THREE.BufferGeometry {
  const sorted = [...stations].sort((a, b) => a.x - b.x);
  let rings: SectionPoint[][] = sorted.map(({ ring }) => ring.map(([z, y]) => [-z, y] as const));
  if (signedArea(rings[0]) < 0) rings = rings.map((ring) => [...ring].reverse());
  const geometry = sectionSolid(sorted.map((station, i) => ({ z: station.x, ring: rings[i] })));
  // (a, y, x) -> (x, y, -a): a proper rotation, so the outward winding holds
  return geometry.applyMatrix4(new THREE.Matrix4().set(0, 0, 1, 0, 0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 0, 1));
}

/** The shield's solid across the throat: `section(|x|)` at each half station, mirrored. */
export function shieldAcross(halfStations: readonly number[], section: (a: number) => readonly ZY[]): THREE.BufferGeometry {
  const xs = [...new Set(halfStations.flatMap((a) => (a === 0 ? [0] : [-a, a])))];
  return loftX(xs.map((x) => ({ x, ring: section(Math.abs(x)) })));
}
