import type * as THREE from 'three';
import { KIT } from './kit.ts';
import { sourceMachineGun } from './sourceMachineGun.ts';
import type { StationSink, StationSlot } from './remoteCannonStation.ts';
type Gun = ReturnType<typeof sourceMachineGun>;
type Slot = Parameters<Gun['add']>[0];
/** A station part's material as the factory's bucket. */
export const STATION_SLOTS: Readonly<Record<StationSlot, Slot>> = { steel: 'turretDark', paint: 'turretDetail', drab: 'turretAmmo', rounds: 'turretRounds', glass: 'turretGlass' };
/** Station parts drawn round the bore, filed into a sourceMachineGun station whose bore datum is (x, y, z) in the turret.
 *  The low tier (`q` false) leaves the bolt heads off. */
export const stationSink = (gun: Gun, x: number, y: number, z: number, q: boolean): StationSink =>
  (slot, geometry, px = 0, py = 0, pz = 0, rx = 0, ry = 0, rz = 0) => {
    if (!q && geometry.userData.fastener) return;
    gun.add(STATION_SLOTS[slot], geometry, x + px, y + py, z + pz, rx, ry, rz);
  };
/** Station parts drawn round (x, y, z) and filed into a vehicle's own part buckets (a station that captures its stock from
 *  them, or a mount's fixed foot). `painted` files the steel with the paint, so a housing's bolts, frames and hinges take
 *  no draw of their own. */
export const bucketSink = (put: (bucket: Slot, geometry: THREE.BufferGeometry, x: number, y: number, z: number) => void,
  x: number, y: number, z: number, q: boolean, painted = false): StationSink =>
  (slot, geometry, px = 0, py = 0, pz = 0, rx = 0, ry = 0, rz = 0) => {
    if (!q && geometry.userData.fastener) return;
    put(STATION_SLOTS[painted && slot === 'steel' ? 'paint' : slot], KIT.xform(geometry, px, py, pz, rx, ry, rz), x, y, z);
  };
/** The same sink in a frame moved to (x, y, z) and turned: parts for a sloped or swung face, authored square. */
export const placed = (add: StationSink, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): StationSink =>
  (slot, geometry, px = 0, py = 0, pz = 0, ax = 0, ay = 0, az = 0) => {
    const part = KIT.xform(geometry, px, py, pz, ax, ay, az);
    if (geometry.userData.fastener) part.userData.fastener = true;
    add(slot, part, x, y, z, rx, ry, rz);
  };
