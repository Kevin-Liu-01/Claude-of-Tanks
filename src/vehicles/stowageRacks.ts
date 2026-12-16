// stowageRacks.ts — the stowage racks a mission seat keeps off (round 270, lane abrams-bradley). Main, 2026-11-06, on the
// M2A2 whose regenerated drone-dock seat stood over its bustle rack and turned the rack's duffel away: "move the
// drone-dock seat off the bustle rack and keep the duffel. The rack and its load are the real vehicle's stowage; the dock
// is a mission add-on, so it finds clear deck. Add a decor control that fails if a mission seat overlaps a stowage rack."
//
// One source, three readers:
// - decorations.ts loads these racks (LIVED_IN_ROWS: the M1A1 and tejas bustle racks, every Bradley turret's rack) from
//   the footprints here;
// - tools/gen-mission-attachment-seats.mjs treats every rack's volume as occupied when it seats the drone dock;
// - src/vehicles/stowageRackSeats.selftest.mjs fails when a seat record's keep-out boxes enter a rack's volume.
// A rack is either one the lived-in decor loads (LIVED_IN_RACKS, frame coordinates) or one a builder publishes: a
// KIT.fittings.stowageRack fitting (its root's userData.rackEnvelope), found on the built tank (publishedStowageRacks).
// A rack's volume is its footprint from its floor to its rails plus RACK_LOAD_HEAD, the load a full rack carries over its
// rails. A leaf: three and the dock's certified volumes only, so the decor path (the garage boot) can read it.
import * as THREE from 'three';
import type { MissionAttachment } from '../sim/missionAttachment.ts';
import { missionAirframeVolumes, missionCradleVolumes } from '../sim/missionDockVolumes.ts';

export type RackFrame = 'hull' | 'turret';
/** Where a rack is: a basket (its frame round its load), or open stowage strapped down on a fender or the deck (286,
 *  Kevin 2026-12-14: "dont be scared putting them on sides and rear"). */
export type RackPlace = 'basket' | 'fender' | 'deck';
/** A stowage rack in its frame's own coordinates: its footprint (x0..x1, z0..z1), its floor and its rails' top (edge). */
export interface StowageRack {
  readonly frame: RackFrame;
  readonly x0: number;
  readonly x1: number;
  readonly z0: number;
  readonly z1: number;
  readonly floor: number;
  readonly edge: number;
  /** What the rack already holds and keeps (a case, a can row that stops shells): its kit load packs round it. */
  readonly keepOut?: ReadonlyArray<{ readonly x0: number; readonly x1: number; readonly z0: number; readonly z1: number; readonly top: number; readonly bare?: boolean }>;
  /** Where it is (default 'basket'). */
  readonly place?: RackPlace;
  /** What stands over the rack that its load stays under (the Zubr's drone dock on its rails, Kevin 12-14). */
  readonly ceiling?: ReadonlyArray<StowageCeilingBox>;
  /** 'roof-U': a rail standing on the turret's own roof, along its rear and sides and open forward (the T-14's): it hangs
   *  from no plate, so the hung-basket wall rule (stowageRackSeats.selftest) reads it as a roof-U instead (Main 12-14).
   *  'ring': a basket walled on both depth faces, an arc round the turret's rear (the T-80UK's): no face is open, so the
   *  rule reads both faces walled by radius instead (rackWall.test-support.mjs ringWallReading).
   *  'shelf': a plate hung off the hull's stern on hanger rods, railed along its outer edge by one long beam (the
   *  Bulat-M's): read by down-rays instead (rackWall.test-support.mjs shelfReading). */
  readonly kind?: 'roof-U' | 'ring' | 'shelf';
}

/** The Zubr's drone-dock landing on its rack's top rails (profiles/polandDonorTurretKit.ts ZUBR_DOCK, turret frame; the
 *  built turret publishes it as userData.polishDockLanding, and stowageRackSeats.selftest holds the two equal). */
export const ZUBR_DOCK_LANDING: readonly [number, number, number] = Object.freeze([0.30, 0.528, -2.17]);
/** A dock standing on that landing, with the fleet's cradle (sim/missionAttachment.ts DRONE_DOCK_CRADLE, held equal by
 *  stowageRackSeats.selftest) and its airframe centred on it. */
export function zubrDockLandingSeat(): MissionAttachment {
  const [x, y, z] = ZUBR_DOCK_LANDING;
  return { frame: 'turret', x, y, z, width: 0.34, depth: 0.32, footX: 0.108, footZ: 0.09 };
}

/** The Zubr rack's ceiling: the underside of every keep-out box (cradle, parked airframe, launch column, each with its 3 cm
 *  clear) of the dock on its landing, over that box's footprint. The kit packs under it, so nothing it carries enters the
 *  dock's certified volume, and the seat rule lets a dock stand over a rack whose ceiling it keeps above. */
function zubrDockCeiling(): ReadonlyArray<StowageCeilingBox> {
  return dockCeiling(zubrDockLandingSeat());
}
/** The ceiling a dock on `seat` sets over a rack: the underside of each of its keep-out boxes, over that box's footprint. */
function dockCeiling(seat: MissionAttachment): ReadonlyArray<StowageCeilingBox> {
  return Object.freeze(missionDockKeepOutBoxes(seat).map((b) =>
    Object.freeze({ x0: b.min.x, x1: b.max.x, z0: b.min.z, z1: b.max.z, y: b.min.y })));
}
/** The T-90M's drone-dock seat on its bustle box, inside its turret basket (sim/missionDockSeats.generated.ts t90m;
 *  stowageRackSeats.selftest holds the two equal): its kit packs under the dock, as the Zubr's does (286, Main 12-14). */
export const T90M_DOCK_SEAT: MissionAttachment = Object.freeze({ frame: 'turret', x: -0.0181, y: 0.7112520170211792, z: -2.295599647887324,
  width: 0.34, depth: 0.32, footX: 0.108, footZ: 0.09,
  supportY: Object.freeze([0.62948438770837, 0.6662520170211792, 0.62948438770837, 0.6662520170211792]) });
export interface StowageCeilingBox { readonly x0: number; readonly x1: number; readonly z0: number; readonly z1: number; readonly y: number }

/** How high a full rack's load stands over its rails (m): the M1A1 rack's crew load stands 10-35 cm over them
 *  (decorations.ts M1A1_RACK), the M2A2's long duffel 31 cm over the bags it is lashed onto. */
export const RACK_LOAD_HEAD = 0.35;
/** Clearance kept round the drone dock's certified volumes (m); decorations.ts dockKeepOut keeps the decor this far off. */
export const DOCK_KEEP_OUT_CLEAR = 0.03;

const rack = (x0: number, x1: number, z0: number, z1: number, floor: number, edge: number): StowageRack =>
  Object.freeze({ frame: 'turret', x0, x1, z0, z1, floor, edge });
/** An open spot on the hull (its deck plates' top `floor`): no rails, so the load stands up to RACK_LOAD_HEAD over it. A
 *  kit vehicle's rear deck takes its national kit in place of the generic rear-deck decor (decorations.ts). */
const hullSpot = (place: RackPlace, x0: number, x1: number, z0: number, z1: number, floor: number): StowageRack =>
  Object.freeze({ frame: 'hull', place, x0, x1, z0, z1, floor, edge: floor });
/** A basket on the hull (a stern shelf between its hanger rods): its floor and its rails' top in the hull frame. */
const hullRack = (x0: number, x1: number, z0: number, z1: number, floor: number, edge: number): StowageRack =>
  Object.freeze({ frame: 'hull', place: 'basket', x0, x1, z0, z1, floor, edge });
type Box = { x0: number; x1: number; z0: number; z1: number };
/** A rack with what it keeps (keepOut, to its top) and what stands over it (ceiling, its underside). */
const holding = (r: StowageRack, keepOut: ReadonlyArray<Box & { top: number; bare?: boolean }> = [], ceiling: ReadonlyArray<Box & { y: number }> = []): StowageRack =>
  Object.freeze({ ...r, ...(keepOut.length ? { keepOut: Object.freeze(keepOut.map((k) => Object.freeze({ ...k }))) } : {}),
    ...(ceiling.length ? { ceiling: Object.freeze(ceiling.map((c) => Object.freeze({ ...c }))) } : {}) });
/** The 286 Russia/USSR batch's T-90 whip foot on the right rear corner of the SM/AM basket (its mast stands through it). */
const T90SM_ANTENNA = { x0: 0.762, x1: 0.901, z0: -2.901, z1: -2.776, top: 1.595 };
/** The BMPT-72's side basket ceilings (its turret's flank boxes over the basket, stepping up aft to fore), for side s. */
const bmpt72SideCeiling = (s: 1 | -1): Array<Box & { y: number }> => [[-0.5, -0.312, 0.705], [-0.68, -0.5, 0.784], [-0.88, -0.68, 0.86]]
  .map(([z0, z1, y]) => ({ x0: s > 0 ? 1.02 : -1.18, x1: s > 0 ? 1.18 : -1.02, z0: z0!, z1: z1!, y: y! }));
/** The bustle rack on the owner's M1A1 turret (profiles/abrams.ts m1a1Source): inner faces x +-1.03 inside its drawn end
 *  posts (40 mm, centred x +-1.05; 286, Main 12-15: the faces were published at +-1.355 from the rail rule, 0.3 m past
 *  the drawn basket, stowageRackSeats.selftest.mjs 7 reads them off the drawing), its front at the rear face z -2.60,
 *  0.34 m deep, the open mesh floor at 0.29, the rails at 0.66. */
export const M1A1_BUSTLE_RACK = rack(-1.03, 1.03, -2.94, -2.6, 0.29, 0.66);
/** The tejas-family bustle rack (m1a1_abrams_hc, m1a1_abrams_fep): x +-1.07, z -2.98..-2.60, floor 0.32, rails 0.84. */
export const TEJAS_BUSTLE_RACK = rack(-1.07, 1.07, -2.98, -2.6, 0.32, 0.84);
/** Each vehicle's racks the lived-in decor loads (decorations.ts LIVED_IN_ROWS reads its Bradley racks from here). */
export const LIVED_IN_RACKS: Readonly<Record<string, readonly StowageRack[]>> = Object.freeze({
  m1a1: [M1A1_BUSTLE_RACK],
  m1a1_abrams_sa: [M1A1_BUSTLE_RACK],
  m1a1_abrams_aim: [M1A1_BUSTLE_RACK],
  // the AIM's rack loaded as the AIM's, and its lengthened rack's extension behind the rear rail (profiles/abramsAus.ts
  // RACK: x +-1.65, z -2.95 to -3.45, floor 0.26, its full-width rail at 0.62) packed through decorations.ts LIVED_IN_ROWS
  m1a1_aim_sa_aus: [M1A1_BUSTLE_RACK, rack(-1.65, 1.65, -3.45, -2.95, 0.26, 0.62)],
  m1a1_abrams_hc: [TEJAS_BUSTLE_RACK],
  m1a1_abrams_fep: [TEJAS_BUSTLE_RACK],
  // 286 USA batch (Main 12-15, the Bradleys' ruling (i)): each turret's stowageRack fitting carries the US kit, its envelope
  // the fitting's own (publishedStowageRacks with its load off) inside its 2.4 cm bar stock.
  // The classic turret's bustle rack (bradleyClassicTurret.ts addClassicStowage): its sheet floor at 0.32, its rails at 0.60
  m2a2_bradley: [rack(-0.646, 0.546, -1.327, -1.005, 0.32, 0.6)],
  // the source-measured turret's rack (modern3.ts addBradleyTurretKit): its lattice floor at 0.30, its rails at 0.70
  m3a2_bradley: [rack(-0.336, 0.616, -1.567, -1.223, 0.3, 0.7)],
  // the 269 M3A3 turret's open rack on its bustle box's lid (bradleyA3Turret.ts BRADLEY_A3_BUSTLE), its load under 0.905
  // so the rear camera pods (0.905, looking aft and out from the roof's corners) see over it
  m3a3_bradley: [holding(rack(-0.636, 0.496, -1.635, -1.233, 0.55, 0.83), [],
    [{ x0: -0.636, x1: 0.496, z0: -1.635, z1: -1.233, y: 0.905 }])],
  ua_m2a3_bradley: [rack(-0.4, 0.62, -1.6, -1.28, 0.46, 0.6)],
  // the crew's bags across the turret's rear
  m6_linebacker: [rack(-0.3, 0.74, -1.76, -1.6, 0.5, 0.6)],
  // 286 (stowage-kits pilot): the Leopard 2A4's bustle rack (profiles/leopard2A4Kit.ts bustleRack: x +-1.05, from the
  // bustle's rear face z -2.64 back 0.42 m, its grid floor at 0.33, its top rail at 0.66), packed with the German kit
  // and its rear deck aft of the basket's sweep (hull frame, the grilles' frames at 1.82)
  // (Kevin via Main 12-15, "Keep the old can": the authored ammunition can stays at its seat, centre (0.92, -2.83), yaw
  // -0.1, its lid's top 0.554; the kit packs round it and nothing rests on its lid, which folds to a hit)
  leo2a4: [holding(rack(-1.05, 1.05, -3.06, -2.64, 0.33, 0.66), [{ x0: 0.82, x1: 1.02, z0: -3.01, z1: -2.65, top: 0.56, bare: true }]),
    hullSpot('deck', -1.55, 1.55, -3.72, -3.24, 1.82)],
  // the M1A2's four-course U basket (profiles/abramsSourceXRack.ts, its floor frame's inner faces x -1.527..1.388, from the
  // bustle's rear face z -2.664 back to -3.162, floor 0.412, top course 0.776; source frame less the rig's 0, 1.513,
  // 0.393), packed round the aft case (abramsSourceXAftCase.ts, to 1.026) and the mast foot on its front rail
  m1a2_abrams: [Object.freeze({ ...rack(-1.527, 1.388, -3.162, -2.664, 0.412, 0.776), keepOut: Object.freeze([
    Object.freeze({ x0: 0.128, x1: 0.954, z0: -3.116, z1: -2.664, top: 1.036 }),
    Object.freeze({ x0: -0.09, x1: 0.09, z0: -2.79, z1: -2.664, top: 1.5 })]) }),
    // and the rear deck aft of the basket's sweep (hull frame, its plates at 1.69-1.71)
    hullSpot('deck', -1.62, 1.62, -3.78, -3.40, 1.71)],
  // the Chieftain Mk 9's bustle rail basket (profiles/chieftainMk9X.ts bustleBasket: x -0.75..0.70, z -2.085..-2.56, its
  // rails 1.905 and 2.27, less the rig's 0, 1.513, 0.595)
  // (its rear deck, 1.75, lies inside the basket's sweep and under its arms: the decor sweep guard turns a deck load away)
  // (Kevin via Main 12-15, "Keep the old can": the authored ammunition can stays at its seat, centre (0.14, -2.995), its
  // lid's top 0.612; the kit packs round it and nothing rests on its lid)
  chieftain_mk9: [holding(rack(-0.75, 0.70, -3.155, -2.68, 0.392, 0.757), [{ x0: 0.05, x1: 0.23, z0: -3.155, z1: -2.81, top: 0.62, bare: true }])],
  // the Zubr's rack (profiles/polandDonorTurretKit.ts ZUBR.rack: x +-0.84, z -2.34..-2.00, its deck's top 0.159, its rails
  // 0.50), under the drone dock on its landing: Kevin 12-14, "it should carry cargo under drone dock", so the load packs
  // under the dock's keep-out (ZUBR_DOCK_CEILING)
  t72b3_zubr: [Object.freeze({ ...rack(-0.84, 0.84, -2.34, -2.0, 0.159, 0.5), ceiling: zubrDockCeiling() })],
  // 286 Russia/USSR batch: each builder keeps its basket's frame and its envelope is measured off the built frame's rails
  // (lane notes STATUS-2, the x1.05 ids at their installed size; the T-90SM's case fills its basket: not-basket bins,
  // Main 12-14; so is the T-90AM's: its case leaves a 0.126 m strip no kit item fits, Main 12-14)
  // the T-90SM 2013's wide cage (t90MarkSM2013Turret.ts bustleCage) round its systems box, the cans and tarp given way
  // (inside it the T-90SM's own basket and case: its top bars at 0.74 over the lid at 0.69, bare)
  t90sm_2013: [holding(rack(-1.415, 1.392, -3.5, -2.776, 0.229, 0.771), [{ x0: -1.045, x1: 1.035, z0: -3.45, z1: -2.776, top: 0.742, bare: true },
    T90SM_ANTENNA])],
  // the T-90M's turret basket (t90X.ts mTurretBasket) round the bustle's box (buildT90MX, measured down-ray off the built
  // parts: x -0.30..0.18, its top 0.623), under the backup sight's arm and the drone dock; its floor the kit floor's flat
  // bars (t90X.ts mTurretBasket, 286), their tops measured down off the build at 0.2638 (the feet's 0.2588 before)
  t90m: [holding(rack(-0.767, 0.778, -2.68, -2.354, 0.264, 0.582), [{ x0: -0.32, x1: 0.21, z0: -2.51, z1: -2.354, top: 0.623 }],
    [{ x0: 0.191, x1: 0.617, z0: -2.414, z1: -2.354, y: 0.66 }, ...dockCeiling(T90M_DOCK_SEAT)])],
  // the Proryv's own (x1.05), inside its cope cage; its floor the same bars, their tops at 0.2770 (the feet's 0.2717)
  t90m_proryv: [holding(rack(-0.805, 0.817, -2.802, -2.472, 0.277, 0.611), [{ x0: -0.32, x1: 0.21, z0: -2.63, z1: -2.472, top: 0.653 }],
    [{ x0: 0.2, x1: 0.648, z0: -2.535, z1: -2.472, y: 0.693 }])],
  // the T-90A 2004's rack on its bustle roof (t90MarkA2004Turret.ts), its chest given way
  t90a_2004: [rack(-0.64, 0.662, -1.755, -1.438, 0.613, 0.879)],
  // the T-80UK's arc basket (t80ukCommandFit.ts rearBasket), its inner rectangle; the canvas roll given way (Kevin 12-14,
  // sheet 5: "B, new kit")
  t80uk: [Object.freeze({ ...rack(-0.565, 0.565, -2.339, -2.054, 0.091, 0.428), kind: 'ring' as const })],
  // the T-90MS Tagil's bustle basket (t90msX.ts bustle, given its slat floor in 286): from its rear wall's bars to the
  // bustle's back plate, the two bracket plates standing back into it kept (measured down-ray off the built parts)
  t90ms_tagil: [holding(rack(-0.86, 0.86, -3.032, -2.664, 0.385, 0.68), [{ x0: -0.256, x1: -0.236, z0: -2.826, z1: -2.664, top: 0.673, bare: true },
    { x0: 0.217, x1: 0.238, z0: -2.826, z1: -2.664, top: 0.673, bare: true }], [])],
  // the BMPT-72's wrap-round basket (bmpt72Station.ts): across the rear under the station's dock and along each flank
  // under its boxes
  bmpt_terminator2: [
    holding(rack(-1.248, 1.248, -1.348, -1.04, 0.135, 0.535), [], [{ x0: -0.2, x1: 0.2, z0: -1.1, z1: -0.7, y: 0.28 },
      { x0: -0.387, x1: 0.387, z0: -1.291, z1: -0.517, y: 0.454 }]),
    holding(rack(-1.248, -1.02, -1.04, -0.312, 0.135, 0.535), [], bmpt72SideCeiling(-1)),
    holding(rack(1.02, 1.248, -1.04, -0.312, 0.135, 0.535), [], bmpt72SideCeiling(1))],
  // the T-14's roof rack aft of the cupolas (t14X.ts addRoofEquipment)
  t14_armata: [Object.freeze({ ...rack(-0.709, 0.709, -2.199, -1.849, 0.86, 1.0), kind: 'roof-U' as const })],
  // the Bulat-M's stern shelf (rearFieldStowage.ts, its cans and packs given way): between its hanger rods, under the
  // log's straps and the screen (Kevin 12-14, sheet 5: "B, new kit")
  t72b3m_bulat_m: [holding(Object.freeze({ ...hullRack(-1.284, 1.284, -3.551, -3.267, 0.709, 0.79), kind: 'shelf' as const }),
    [{ x0: 0.705, x1: 0.755, z0: -3.443, z1: -3.267, top: 0.85 }, { x0: -0.755, x1: -0.705, z0: -3.443, z1: -3.267, top: 0.85 }],
    [{ x0: -1.345, x1: 1.345, z0: -3.405, z1: -3.267, y: 0.897 }, { x0: -1.129, x1: 1.129, z0: -3.5, z1: -3.405, y: 0.93 },
      { x0: -1.129, x1: 1.129, z0: -3.551, z1: -3.5, y: 0.99 }])],
});

/** The racks a built tank's builders published: every KIT.fittings.stowageRack root, measured in its frame (the turret's
 *  rig or the hull root, unscaled, as the seat generator's stock is), its floor at its lowest point and its rails
 *  rackEnvelope.heightM over it. */
export function publishedStowageRacks(root: THREE.Object3D): StowageRack[] {
  root.updateMatrixWorld(true);
  const turret = root.getObjectByName('rig_turret');
  const frameInverse = (owner: THREE.Object3D): THREE.Matrix4 => new THREE.Matrix4().copy(owner.matrixWorld)
    .scale(new THREE.Vector3(1 / owner.scale.x, 1 / owner.scale.y, 1 / owner.scale.z)).invert();
  const out: StowageRack[] = [];
  root.traverse((fitting) => {
    const envelope = fitting.userData?.rackEnvelope as { heightM?: number } | undefined;
    if (fitting.userData?.fitting !== 'stowageRack' || !envelope || !Number.isFinite(envelope.heightM)) return;
    let onTurret = false;
    for (let p: THREE.Object3D | null = fitting; p && p !== root; p = p.parent) if (p === turret) onTurret = true;
    const inverse = frameInverse(onTurret ? turret! : root), box = new THREE.Box3(), part = new THREE.Box3();
    fitting.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh || !mesh.geometry) return;
      if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
      box.union(part.copy(mesh.geometry.boundingBox!).applyMatrix4(new THREE.Matrix4().multiplyMatrices(inverse, mesh.matrixWorld)));
    });
    if (box.isEmpty()) return;
    out.push(Object.freeze({ frame: onTurret ? 'turret' : 'hull', x0: box.min.x, x1: box.max.x, z0: box.min.z, z1: box.max.z,
      floor: box.min.y, edge: box.min.y + envelope.heightM! }));
  });
  return out;
}

/** A rack's volume: its footprint from its floor to its rails plus RACK_LOAD_HEAD. */
export function stowageRackVolume(r: StowageRack): THREE.Box3 {
  return new THREE.Box3(new THREE.Vector3(r.x0, r.floor, r.z0), new THREE.Vector3(r.x1, r.edge + RACK_LOAD_HEAD, r.z1));
}

/** The drone dock's keep-out boxes in its seat's frame: the cradle, the parked airframe and its launch column, each grown
 *  by DOCK_KEEP_OUT_CLEAR. */
export function missionDockKeepOutBoxes(seat: MissionAttachment): THREE.Box3[] {
  const at = new THREE.Vector3(seat.x, seat.y, seat.z);
  return [...missionCradleVolumes(seat), ...missionAirframeVolumes(seat, true)].map((v) =>
    new THREE.Box3(new THREE.Vector3(...v.min), new THREE.Vector3(...v.max)).translate(at).expandByScalar(DOCK_KEEP_OUT_CLEAR));
}

/** Where a seat's keep-out boxes enter a rack's volume (more than a millimetre deep on every axis): one row per rack, with
 *  the overlap's extent. Empty when the seat keeps off every rack in its frame. */
export function seatRackOverlaps(seat: MissionAttachment, racks: readonly StowageRack[]): Array<{ rack: StowageRack; overlap: THREE.Box3 }> {
  const boxes = missionDockKeepOutBoxes(seat), out: Array<{ rack: StowageRack; overlap: THREE.Box3 }> = [];
  for (const r of racks) {
    if (r.frame !== seat.frame) continue;
    const volume = stowageRackVolume(r), overlap = new THREE.Box3();
    for (const box of boxes) {
      // Kevin 12-14 (the Zubr carries cargo under its drone dock): a box that stands on or over a ceiling of the rack's,
      // inside that ceiling's footprint, is over a load that packs under it
      if (r.ceiling?.some((c) => box.min.x >= c.x0 - 1e-6 && box.max.x <= c.x1 + 1e-6 && box.min.z >= c.z0 - 1e-6
        && box.max.z <= c.z1 + 1e-6 && box.min.y >= c.y - 1e-6)) continue;
      const meet = box.clone().intersect(volume);
      if (!meet.isEmpty() && Math.min(meet.max.x - meet.min.x, meet.max.y - meet.min.y, meet.max.z - meet.min.z) > 0.001) overlap.union(meet);
    }
    if (!overlap.isEmpty()) out.push({ rack: r, overlap });
  }
  return out;
}
