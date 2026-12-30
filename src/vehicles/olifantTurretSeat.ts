// How far three Olifants' turrets sit lower on the hull than they were first drawn (292; Kevin, 2026-12-30: "make south
// african optimum 2, gt-9 optimum, olifant mk 1b need turret rings half as tall"). Each stood on a collar 0.18 m (the Mk
// 1B's faceted package) or 0.20 m (the Optimum's body, the Loggim turret) over the hull's roof; half of that is taken off.
// The whole turret comes down with its ring, so the drawing (profiles/centurionFamily.ts) and the spec's turret pivot,
// which carries the plates, modules, crew and gun, both read it here. First-party: Kevin B. Liu (NOTICE.md).
const DROP_M: Readonly<Record<string, number>> = Object.freeze({ olifant_mk1b: 0.09, olifant_optimum_2: 0.10, olifant_mk2_gt9: 0.10 }); // tank-ids:keep

/** The turret's drop from its first seat (m); 0 for every other tank. */
export const olifantTurretDropM = (id: string): number => DROP_M[id] ?? 0;

/** Lower a spec's turret pivot and height by its drop. */
export function seatOlifantTurret(spec: { id: string; armor: { turretPivot: [number, number, number] }; dims: { heightM: number } }): void {
  const drop = olifantTurretDropM(spec.id), [x, y, z] = spec.armor.turretPivot;
  spec.armor.turretPivot = [x, +(y - drop).toFixed(6), z];
  spec.dims.heightM = +(spec.dims.heightM - drop).toFixed(6);
}
