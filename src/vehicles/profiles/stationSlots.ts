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
