// The Kinzhal (DUBM-57) unmanned combat module's datums (russia-ifv-285), shared by its builder (profiles/kinzhal.ts),
// the T-15's spec (russiaIfvSpecs.ts) and its launch exits (fleetLauncherMuzzles.ts, the t15_armata branch); no other
// vehicle reads it. Pure data: no three.js, so the spec registry and the simulation can read it.
//
// Kevin 12-14: "give t15 a better gun and turret". The T-15 as shown at Army-2018 (Wikimedia Commons "ТБМП Т-15 (1)"
// to "(7)", Alexey Vasilenko, CC BY-SA 4.0): the Burevestnik 57 mm module on the Armata's ring. A low wide base on the
// hull roof; on it a tall bolted armour box over the rear half, its front face leaning back; the 57 mm gun on the
// centreline in a long faceted cradle running out from the box's front; the twin 9M120 Ataka launcher, its two tubes
// stacked, on the gun's left; the gunner's sight on the gun's right, the commander's panoramic sight on the box's roof,
// smoke dischargers on the cradle's front. Sizes are authored to the photographs' proportions on the T-15's ring.
// k2 (Kevin 12-14: "adjust the turret shape especially this rectangular bit that connects it to hull ... needs a lot more
// detail and reshaped"): the photographs show no slab under the box: a thin bolted ring guard on the hull roof, a
// recessed many-sided neck in its shadow, and the box overhanging it on an underside chamfered in toward the neck.
// k4 (Kevin 12-14: "make the turret side wider and have a better design"): the box widened to 2.48 m over its flanks as
// the photographs' module stands well past its ring; its rear corners chamfered, its front corners cut back into cheeks
// that carry the smoke banks, and a bolted armour cassette standing proud along each flat flank.
//
// Frame: turret-local, the ring plane at y 0 (the hull roof 0.19 m under it), +Z forward, +X the vehicle's LEFT.

export const KINZHAL = Object.freeze({
  /** The ring guard on the hull roof: an octagon in plan (half-width, rear and front ends, its corners cut by `corner`),
   * from its foot on the roof to its bevelled top. */
  collar: Object.freeze({ halfW: 1.16, rearZ: -1.46, frontZ: 0.78, corner: 0.34, footY: -0.19, topY: -0.07 }),
  /** The recessed neck between the ring guard and the box: an octagon in plan, standing to the box's floor. */
  neck: Object.freeze({ halfW: 0.84, rearZ: -1.20, frontZ: 0.32, corner: 0.24, topY: 0.30 }),
  /** The armour box over the rear half: the flank's half-width from sideZ0 to sideZ1, the rear face's (its corners
   * chamfered) and the cheeks' at the front foot; the front face's foot and top (it leans back), floor and roof, and the
   * underside's chamfer in toward the neck. */
  box: Object.freeze({ halfW: 1.24, rearHalfW: 1.06, rearZ: -1.40, sideZ0: -1.18, sideZ1: -0.48, cheekHalfW: 0.86,
    frontFootZ: 0.05, frontTopZ: -0.32, floorY: 0.24, roofY: 1.00, underBevel: 0.24 }),
  /** The gun's cradle block on the centreline ahead of the box: half-width, rear and front, roof. */
  cradle: Object.freeze({ halfW: 0.34, rearZ: -0.30, frontZ: 0.48, roofY: 0.80 }),
  /** The 57 mm gun's trunnion (gun pivot) in the turret frame and its muzzle in the gun frame; the faceted jacket ahead of
   * the trunnion and the barrel's radius. */
  gun: Object.freeze({ x: 0, y: 0.55, z: 0.30 }),
  muzzleZ: 4.10,
  jacketZ: 1.50,
  barrelR: 0.042,
  /** The twin Ataka launcher on the gun's left: tube axis x, the two tubes' heights, rear end and mouth plane, the
   * container's radius. */
  ataka: Object.freeze({ x: 0.96, ys: Object.freeze([0.42, 0.68]), rearZ: 0.10, mouthZ: 1.78, tubeR: 0.075 }),
  /** The commander's panoramic sight's top above the ring plane (measured off the build). */
  sightTopY: 1.30,
} as const);

/** The two Ataka launch exits (turret frame, 2 cm ahead of the tubes' mouth caps): the lower tube, then the upper. */
export function kinzhalAtakaMouths(scale = 1): readonly (readonly [number, number, number])[] {
  const A = KINZHAL.ataka;
  return A.ys.map((y) => [A.x * scale, y * scale, (A.mouthZ + 0.02) * scale] as const);
}
