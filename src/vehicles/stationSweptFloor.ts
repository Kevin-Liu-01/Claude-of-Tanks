// fleet-reds-281 (Main's ruling on the Leclercs' roof guns, 2026-12-02): a working station's moving parts never pass
// through what stands under them. The Leclerc S2's roof 7.62 was lowered 3 cm on a hand-picked negative riser (267 round
// 5) and its receiver's rear then swung 5.2 cm into the turret roof at full elevation; the S1's RWS gun dipped 1.2 cm
// into its own body. Stock under a station takes its shape from the gun's measured swing, so it cannot drift when the
// gun, its cradle or its elevation change: a station low over its stock rises on its riser (stationOnSweptRiser), a
// body under a station keeps a pocket where the gun's rear swings (stationSweptPocket).
//
// The swing: every pose of the station's pitch group from -depression to +elevation (its auxiliary weapon profile, whole
// degrees and both ends), its recoiling group at rest and at full stroke, in the station's own frame (the fitting root,
// yaw at rest).
import * as THREE from 'three';
import { auxiliaryWeaponProfile } from './auxiliaryWeapons.ts';

/** Visit every vertex of the station's pitch group (station frame) over its swing; the pose is restored after. */
function eachSweptPoint(station: THREE.Object3D, vehicleId: string, visit: (point: THREE.Vector3) => void): void {
  const pitch = station.getObjectByName('auxiliaryWeaponPitch');
  if (!pitch) throw new Error(`stationSweptFloor: ${station.name || 'station'} has no auxiliaryWeaponPitch`);
  const recoil = pitch.getObjectByName('auxiliaryWeaponRecoil') ?? null;
  const caliberMm = Number(station.userData.caliberMm);
  if (!(caliberMm > 0)) throw new Error(`stationSweptFloor: ${station.name || 'station'} has no caliberMm`);
  const profile = auxiliaryWeaponProfile(caliberMm, vehicleId);
  const stroke = recoil ? Number(station.userData.auxiliaryRecoilM) || 0 : 0;
  const pitchAt = pitch.rotation.x, recoilAt = recoil?.position.z ?? 0;
  const toStation = new THREE.Matrix4(), fromStation = new THREE.Matrix4(), v = new THREE.Vector3();
  const elevations: number[] = [];
  for (let el = -profile.depressionRad; el < profile.elevationRad; el += Math.PI / 180) elevations.push(el);
  elevations.push(profile.elevationRad);
  try {
    for (const el of elevations) for (const r of stroke > 0 ? [0, stroke] : [0]) {
      pitch.rotation.x = -el;
      if (recoil) recoil.position.z = recoilAt - r;
      station.updateMatrixWorld(true);
      fromStation.copy(station.matrixWorld).invert();
      pitch.traverse((o) => {
        const mesh = o as THREE.Mesh;
        const pos = mesh.isMesh ? mesh.geometry?.getAttribute('position') : undefined;
        if (!pos) return;
        toStation.multiplyMatrices(fromStation, mesh.matrixWorld);
        for (let i = 0; i < pos.count; i++) visit(v.fromBufferAttribute(pos, i).applyMatrix4(toStation));
      });
    }
  } finally {
    pitch.rotation.x = pitchAt;
    if (recoil) recoil.position.z = recoilAt;
    station.updateMatrixWorld(true);
  }
}

/** The lowest y (station frame, m) a built working station's pitch group reaches over its swing, within `radius` of the yaw axis. */
export function stationSweptFloor(station: THREE.Object3D, { radius = Infinity, vehicleId = '' } = {}): number {
  let floor = Infinity;
  eachSweptPoint(station, vehicleId, (p) => { if (p.y < floor && Math.hypot(p.x, p.z) <= radius) floor = p.y; });
  return floor;
}

/**
 * A station built on the lowest riser its gun's swing allows over a stock top at `standY` (station frame): built once on
 * `riser` (the authored, lowest wish), its swept floor within `radius` measured, and, where the floor comes nearer the
 * stock than `clearanceM`, built again on a riser lifted by the difference (rounded up to the millimetre). Returns the
 * station and the lift (0 when the authored riser already clears), so a housing round the gun can rise with it.
 */
export function stationOnSweptRiser(build: (riser: number) => THREE.Object3D, { riser, standY, clearanceM, radius, vehicleId = '' }:
  { riser: number; standY: number; clearanceM: number; radius: number; vehicleId?: string }): { station: THREE.Object3D; liftM: number } {
  const first = build(riser);
  const lift = standY + clearanceM - stationSweptFloor(first, { radius, vehicleId });
  if (!(lift > 0)) return { station: first, liftM: 0 };
  const liftM = Math.ceil(lift * 1000) / 1000;
  // the measured first build goes: its geometries are its own (kit.ts copies a cached cradle's parts); materials are shared
  first.traverse((o) => { (o as THREE.Mesh).geometry?.dispose(); });
  const station = build(riser + liftM);
  const floor = stationSweptFloor(station, { radius, vehicleId });
  if (floor < standY + clearanceM - 1e-6) {
    throw new Error(`stationOnSweptRiser: ${station.name || 'station'} still sweeps to ${floor.toFixed(4)} m over its stock at `
      + `${standY} m on a riser lifted ${liftM} m (the riser's clamp, or a part that does not rise with it)`);
  }
  return { station, liftM };
}

/** A pocket in a stock top: its plan rectangle and floor (station frame, m). */
export interface StationSweptPocket { readonly x0: number; readonly x1: number; readonly z0: number; readonly z1: number; readonly floorY: number }

/**
 * Where a built station's swing comes within `clearanceM` of a stock top at `topY` inside the plan rectangle `over`
 * (station frame): the pocket that keeps it clear, the bounding rectangle of those swept points grown by the clearance
 * (clipped to `over`) and its floor `clearanceM` under the lowest of them; null when the swing stays clear of the top.
 */
export function stationSweptPocket(station: THREE.Object3D, { topY, clearanceM, over, vehicleId = '' }:
  { topY: number; clearanceM: number; over: { x0: number; x1: number; z0: number; z1: number }; vehicleId?: string }): StationSweptPocket | null {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity, low = Infinity;
  eachSweptPoint(station, vehicleId, (p) => {
    if (p.y >= topY + clearanceM || p.x < over.x0 || p.x > over.x1 || p.z < over.z0 || p.z > over.z1) return;
    x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); z0 = Math.min(z0, p.z); z1 = Math.max(z1, p.z); low = Math.min(low, p.y);
  });
  if (!Number.isFinite(low)) return null;
  return { x0: Math.max(over.x0, x0 - clearanceM), x1: Math.min(over.x1, x1 + clearanceM),
    z0: Math.max(over.z0, z0 - clearanceM), z1: Math.min(over.z1, z1 + clearanceM), floorY: low - clearanceM };
}

/** One box of stock: its size and centre (the builder's frame, m). */
export interface StockBox { readonly w: number; readonly h: number; readonly d: number; readonly x: number; readonly y: number; readonly z: number }

/**
 * A box of stock (centre x, y, z; size w, h, d) with `pocket` sunk into its top, for a station standing at `at` in the
 * box's frame: a slab under the pocket's floor and the four walls round it (any part thinner than 0.1 mm dropped). With
 * no pocket, the box whole.
 */
export function stockBoxesWithPocket(box: StockBox, pocket: StationSweptPocket | null, at: readonly [number, number, number]): StockBox[] {
  if (!pocket) return [box];
  const { w, h, d, x, y, z } = box;
  const bx0 = x - w / 2, bx1 = x + w / 2, by0 = y - h / 2, by1 = y + h / 2, bz0 = z - d / 2, bz1 = z + d / 2;
  const px0 = at[0] + pocket.x0, px1 = at[0] + pocket.x1, pz0 = at[2] + pocket.z0, pz1 = at[2] + pocket.z1, floor = at[1] + pocket.floorY;
  const parts: StockBox[] = [];
  const part = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number): void => {
    if (x1 - x0 > 1e-4 && y1 - y0 > 1e-4 && z1 - z0 > 1e-4) {
      parts.push({ w: x1 - x0, h: y1 - y0, d: z1 - z0, x: (x0 + x1) / 2, y: (y0 + y1) / 2, z: (z0 + z1) / 2 });
    }
  };
  part(bx0, bx1, by0, floor, bz0, bz1);
  part(bx0, px0, floor, by1, bz0, bz1);
  part(px1, bx1, floor, by1, bz0, bz1);
  part(px0, px1, floor, by1, bz0, pz0);
  part(px0, px1, floor, by1, pz1, bz1);
  return parts;
}
