import type { SnapGroupOptions } from '../tankFactoryCore.ts';
import { markVehicleNightLens } from '../vehicleNightLighting.ts';
import { antennaPart } from './antennaPart.ts';
import { beginAuxiliaryStation } from './auxiliaryStation.ts';
import { markSmokeTube } from '../vehicleAuxiliaryGeometry.ts';
// First-party procedural M551 Sheridan. The hull proportions were measured
// from a local comparison print, while all topology here is built from the
// shared primitive kit and remains independent of that source asset.

import { sheridanWheelFaceLayers } from '../nationWheelConstructions.ts';
import * as THREE from 'three';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { KIT, FITTINGS, muzzleBore } from './kit.ts';
import { stockTopFace, upSlopeTurn } from './stockFaceSeat.ts';
import { fitsInSkirt, profileSkirtGeometry, skirtBottomAt, skirtTopAt, type ProfileSkirt } from './profileSkirt.ts';
import type { VehicleProfileRecord } from '../profileBuilderAdapter.ts';

type Vec2Tuple = [number, number];
type ReadonlyVec2Tuple = readonly [number, number];
type Vec3Tuple = [number, number, number];
type ReadonlyVec3Tuple = readonly [number, number, number];
type VehicleAssemblyOwner = 'hull' | 'turret';
type EraPut = (...transform: number[]) => void;

interface MeasuredRing {
  readonly points: readonly ReadonlyVec2Tuple[];
  readonly y: number;
  readonly xScale?: number;
}

interface MeasuredStation {
  readonly z: number;
  readonly points: readonly ReadonlyVec2Tuple[];
}

interface ForwardTrapezoidOptions {
  rearHalfWidth: number;
  rearHalfHeight: number;
  frontHalfWidth: number;
  frontHalfHeight: number;
  rearZ: number;
  frontZ: number;
}

interface SheridanMaterials extends Record<string, THREE.Material> {
  dark: THREE.Material;
  detail: THREE.Material;
  wheels: THREE.Material;
}

interface SheridanBuilderPort {
  forEachBucketPart(names:string|string[],visitor:(geometry:THREE.BufferGeometry,box:THREE.Box3|null,bucket:string)=>void):void;
  readonly hullG: THREE.Group;
  readonly turretG: THREE.Group;
  readonly gunG: THREE.Group;
  readonly mats: SheridanMaterials;
  readonly q?: boolean;
  readonly spec: {
    id: string;
    armor: { turretPivot: ReadonlyVec3Tuple };
  };
  readonly geometryReceipt?: boolean;
  topY?: number;
  muzzleAxisY?: number;
  add(slot: string, geometry: THREE.BufferGeometry, ...transform: number[]): void;
  addCupola(owner: VehicleAssemblyOwner, geometry: THREE.BufferGeometry, ...transform: number[]): void;
  addEquipment(owner: VehicleAssemblyOwner, geometry: THREE.BufferGeometry, ...transform: number[]): void;
  addExternalArmor(owner: VehicleAssemblyOwner, geometry: THREE.BufferGeometry, ...transform: number[]): void;
  addGunExtra(geometry: THREE.BufferGeometry, ...transform: number[]): void;
  addGunExtraDark(geometry: THREE.BufferGeometry, ...transform: number[]): void;
  addHatch(owner: VehicleAssemblyOwner, geometry: THREE.BufferGeometry, ...transform: number[]): void;
  addModuleVisual(module: string, slot: string, geometry: THREE.BufferGeometry, ...transform: number[]): void;
  snapGroup(label: string, build: () => void, options?: SnapGroupOptions): void;
  decal(
    owner: VehicleAssemblyOwner,
    kind: string,
    label: string | null,
    scale: number,
    position: Vec3Tuple,
    ...orientation: number[]
  ): void;
  eraCluster(key: string, build: (put: EraPut) => void, turret?: boolean): void;
}

interface AntennaStage {
  x: number;
  z: number;
  stages: Array<[number, number, number, 'dark' | 'detail']>;
}

interface SheridanRoofStation {
  readonly x: number;
  readonly z: number;
  readonly mg: 'm2' | 'mag';
  readonly scale: number;
  readonly ammo: boolean;
}

interface ArmorSurfaceFrame {
  readonly normalAxis: THREE.Vector3;
  readonly alongAxis: THREE.Vector3;
  readonly acrossAxis: THREE.Vector3;
  readonly euler: THREE.Euler;
}

const nonUniformXform = KIT.xform as (
  geometry: THREE.BufferGeometry,
  x: number,
  y: number,
  z: number,
  rotationX: number,
  rotationY: number,
  rotationZ: number,
  scale: number | readonly number[],
) => THREE.BufferGeometry;

const D2R = Math.PI / 180;

// 2026-10-21 (owner on the M551A1 TTS: "fix the era at front"): the glacis ERA courses stood as fins. The upper glacis
// rises 25 degrees from its crease with the bow deck (z 2.39) toward the turret, and both courses were turned -25 to
// -26 degrees about x, which stands a cassette's face 65 degrees off that surface. Each cassette now lies on the hull's
// own face under its centre (a ray down onto the hull stock, which also rolls the outer columns with the crowned
// glacis), its back 8 mm in. The two courses take four rows up the slope from the crease, 8 mm apart: the Sheridan's
// own course the lower two, the TTS's second course the upper two (its last row ends at z 1.69, 10 cm under the
// turret's and the depressed gun's swept underside). Their columns stay inside the fenders' inner edges (|x| 1.07).
const GLACIS_CREASE_Z = 2.39;
const GLACIS_RAKE = 25 * D2R;
const GLACIS_ERA_EMBED_M = 0.008;
/** Each row's centre, along the slope from the crease: the Sheridan course's two 0.2015 m rows, then the TTS course's
 * two 0.1664 m rows, 8 mm apart from 10 mm behind the crease. */
const GLACIS_ERA_ROW_ALONG = [0.1108, 0.3203, 0.5122, 0.6866] as const;

/** One glacis ERA course: `cols` cassettes a row on the given rows, each lying on the hull face under its centre (its
 * width across, its height up the slope, its depth along the face's normal). */
function layGlacisEra(P: SheridanBuilderPort, put: EraPut, rows: readonly number[], cols: number, spacing: number,
  [sx, sy, sz]: readonly [number, number, number]): void {
  const depth = 0.07 * sz;
  for (const along of rows) {
    for (let col = 0; col < cols; col++) {
      const x = (col - (cols - 1) / 2) * spacing;
      const { point, normal } = stockTopFace(P, x, GLACIS_CREASE_Z - along * Math.cos(GLACIS_RAKE));
      const turn = upSlopeTurn(normal);
      const centre = point.addScaledVector(normal, depth / 2 - GLACIS_ERA_EMBED_M);
      put(centre.x, centre.y, centre.z, turn.x, turn.y, turn.z, sx, sy, sz);
    }
  }
}
const SHERIDAN_X_SCALE = 2.82 / 3.04;
const SHERIDAN_Y_SCALE = 0.965;
const SHERIDAN_TURRET_X_SCALE = 1.028;
const SHERIDAN_HULL_CREASE_DEG = 16;
const SHERIDAN_TURRET_CREASE_DEG = 13;
const SHERIDAN_END_WHEEL_SCALE = 1.25;
const SHERIDAN_REAR_FUEL_Z = -3.12;
const SHERIDAN_RETURN_ROLLERS = Object.freeze([
  Object.freeze({ z: 1.45, y: 0.926, r: 0.095 }),
  Object.freeze({ z: 0.00, y: 0.945, r: 0.095 }),
  Object.freeze({ z: -1.45, y: 0.964, r: 0.095 }),
]);
const SHERIDAN_TURRET_ROOF_PLAN = Object.freeze([
  [0.0619, -0.9573], [0.4054, -0.7439], [0.5562, -0.3040], [0.7030, 0.1371],
  [0.6089, 0.5674], [0.1998, 0.7885], [-0.2139, 0.7928], [-0.5984, 0.5314],
  [-0.8565, 0.1602], [-1.0148, -0.2725], [-0.8026, -0.6722], [-0.3950, -0.8889],
]) satisfies readonly ReadonlyVec2Tuple[];

// Connected procedural shell through independently measured horizontal
// sections. Unlike polyMultiLoft, this does not assume every higher section is
// a uniform scale of the widest ring—an assumption that turns Sheridan's
// offset cast turret into a generic dome. The points remain a deliberately
// sparse first-party reconstruction; no source triangles or indices are used.
function measuredRingLoft(rings: readonly MeasuredRing[]): THREE.BufferGeometry {
  const count = rings[0].points.length;
  if (rings.length < 2 || rings.some((ring) => ring.points.length !== count)) {
    throw new Error('measuredRingLoft requires equally sampled rings');
  }
  const loops: Vec3Tuple[][] = rings.map((ring) => ring.points.map(([x, z]) => [
    x * (ring.xScale ?? 1) * SHERIDAN_TURRET_X_SCALE, ring.y, z,
  ]));
  const positions: number[] = [];
  const tri = (a: Vec3Tuple, b: Vec3Tuple, c: Vec3Tuple): number => positions.push(...a, ...b, ...c);
  for (let ring = 0; ring < loops.length - 1; ring++) {
    const lower = loops[ring];
    const upper = loops[ring + 1];
    const cx = lower.reduce((sum, point) => sum + point[0], 0) / count;
    const cz = lower.reduce((sum, point) => sum + point[2], 0) / count;
    for (let i = 0; i < count; i++) {
      const j = (i + 1) % count;
      const mx = (lower[i][0] + lower[j][0]) / 2 - cx;
      const mz = (lower[i][2] + lower[j][2]) / 2 - cz;
      const ex = lower[j][0] - lower[i][0];
      const ez = lower[j][2] - lower[i][2];
      if (ex * mz - ez * mx > 0) {
        tri(lower[i], lower[j], upper[j]);
        tri(lower[i], upper[j], upper[i]);
      } else {
        tri(lower[j], lower[i], upper[i]);
        tri(lower[j], upper[i], upper[j]);
      }
    }
  }
  const cap = (loop: Vec3Tuple[], top: boolean): void => {
    const center: Vec3Tuple = [
      loop.reduce((sum, point) => sum + point[0], 0) / count,
      loop[0][1],
      loop.reduce((sum, point) => sum + point[2], 0) / count,
    ];
    for (let i = 0; i < count; i++) {
      const j = (i + 1) % count;
      // sealed check 2026-09-13: orient each fan triangle from its own
      // geometry so the cap faces outward whatever the ring's winding — the
      // measured rings run clockwise in plan and the old order-based cap put
      // the turret roof inside-out (culled from above, the crew compartment
      // showed through the roof).
      const normalY = (loop[j][2] - loop[i][2]) * (center[0] - loop[i][0])
        - (loop[j][0] - loop[i][0]) * (center[2] - loop[i][2]);
      const upward = normalY > 0;
      if (upward === top) tri(loop[i], loop[j], center);
      else tri(loop[j], loop[i], center);
    }
  };
  cap(loops[0], false);
  cap(loops[loops.length - 1], true);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(new Array((positions.length / 3) * 2).fill(0), 2));
  geometry.computeVertexNormals();
  return geometry;
}

// Connected hull shell through sparse measured transverse sections. Station
// points are supplied in final world metres and inversely pre-scaled here so
// the production hull articulation root can retain the fleet-wide Sheridan
// width/height correction used by its wheels, fittings and decals.
function measuredStationLoft(stations: readonly MeasuredStation[]): THREE.BufferGeometry {
  if (stations.length < 2 || stations.some((station) => station.points.length < 3)) {
    throw new Error('measuredStationLoft requires at least two closed station outlines');
  }
  const count = 24;
  const resample = (source: readonly ReadonlyVec2Tuple[]): Vec2Tuple[] => {
    let points = source.slice();
    const area = points.reduce((sum, point, index) => {
      const next = points[(index + 1) % points.length];
      return sum + point[0] * next[1] - next[0] * point[1];
    }, 0);
    if (area < 0) points.reverse();
    const minY = Math.min(...points.map((point) => point[1]));
    const candidates = points
      .map((point, index) => ({ point, index }))
      .filter(({ point }) => Math.abs(point[1] - minY) < 1e-4);
    const start = candidates.reduce((best, item) => (
      item.point[0] < best.point[0] ? item : best
    )).index;
    points = points.slice(start).concat(points.slice(0, start));
    const lengths: number[] = [];
    let perimeter = 0;
    for (let index = 0; index < points.length; index++) {
      const next = points[(index + 1) % points.length];
      const length = Math.hypot(next[0] - points[index][0], next[1] - points[index][1]);
      lengths.push(length);
      perimeter += length;
    }
    const result: Vec2Tuple[] = [];
    let edge = 0;
    let edgeStart = 0;
    for (let sample = 0; sample < count; sample++) {
      const distance = perimeter * sample / count;
      while (edge < lengths.length - 1 && distance > edgeStart + lengths[edge]) {
        edgeStart += lengths[edge++];
      }
      const left = points[edge];
      const right = points[(edge + 1) % points.length];
      const t = lengths[edge] > 1e-8 ? (distance - edgeStart) / lengths[edge] : 0;
      result.push([
        left[0] + (right[0] - left[0]) * t,
        left[1] + (right[1] - left[1]) * t,
      ]);
    }
    return result;
  };
  const loops: Vec3Tuple[][] = stations.map((station) => resample(station.points).map(([x, y]) => [
    x / SHERIDAN_X_SCALE,
    y / SHERIDAN_Y_SCALE,
    station.z,
  ]));
  const positions: number[] = [];
  const tri = (a: Vec3Tuple, b: Vec3Tuple, c: Vec3Tuple): number => positions.push(...a, ...b, ...c);
  for (let station = 0; station < loops.length - 1; station++) {
    const rear = loops[station];
    const front = loops[station + 1];
    for (let i = 0; i < count; i++) {
      const j = (i + 1) % count;
      tri(rear[i], rear[j], front[j]);
      tri(rear[i], front[j], front[i]);
    }
  }
  const cap = (loop: Vec3Tuple[], front: boolean): void => {
    const center: Vec3Tuple = [
      loop.reduce((sum, point) => sum + point[0], 0) / count,
      loop.reduce((sum, point) => sum + point[1], 0) / count,
      loop[0][2],
    ];
    for (let i = 0; i < count; i++) {
      const j = (i + 1) % count;
      if (front) tri(loop[i], loop[j], center);
      else tri(loop[j], loop[i], center);
    }
  };
  cap(loops[0], false);
  cap(loops[loops.length - 1], true);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(new Array((positions.length / 3) * 2).fill(0), 2));
  geometry.computeVertexNormals();
  return geometry;
}


// Shallow structural course from a measured transverse X/Y outline. The
// source Sheridan turret is the visible union of several overlapping cast
// sections; reconstructing only the largest horizontal loft leaves holes in
// the canonical front/rear silhouettes even when every ring extent matches.
function measuredTransverseCourse(
  profile: readonly ReadonlyVec2Tuple[],
  depth: number,
): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(profile[0][0], profile[0][1]);
  for (let index = 1; index < profile.length; index++) {
    shape.lineTo(profile[index][0], profile[index][1]);
  }
  shape.closePath();
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: false,
    curveSegments: 1,
    steps: 1,
  });
  geometry.translate(0, 0, -depth * 0.5);
  geometry.computeVertexNormals();
  return geometry;
}

// Thin articulated plate extruded between measured X planes from a sparse
// longitudinal Z/Y outline. The M81 recoil mechanism includes one such
// stepped side plate that cannot be represented by a box without filling the
// wrong voids around the breech. Coordinates stay in the authored gun-pivot
// frame and deliberately describe only the exterior course, not source
// triangles or indices.
function measuredGunSidePlate(
  profile: readonly ReadonlyVec2Tuple[],
  minX: number,
  maxX: number,
): THREE.BufferGeometry {
  const shape = profile.map(([z, y]) => new THREE.Vector2(z, y));
  const faces = THREE.ShapeUtils.triangulateShape(shape, []);
  const loops: Vec3Tuple[][] = [minX, maxX].map((x) => profile.map(([z, y]) => [x, y, z]));
  const positions: number[] = [];
  const tri = (a: Vec3Tuple, b: Vec3Tuple, c: Vec3Tuple): number => positions.push(...a, ...b, ...c);
  for (const [a, b, c] of faces) {
    tri(loops[1][a], loops[1][b], loops[1][c]);
    tri(loops[0][c], loops[0][b], loops[0][a]);
  }
  for (let index = 0; index < profile.length; index++) {
    const next = (index + 1) % profile.length;
    tri(loops[0][index], loops[1][index], loops[1][next]);
    tri(loops[0][index], loops[1][next], loops[0][next]);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(
    new Array((positions.length / 3) * 2).fill(0), 2));
  geometry.computeVertexNormals();
  return geometry;
}

// Closed M81 mantlet shell with a short forward face. The former mask ended
// in a zero-height ridge, making each side a triangle. Keeping a reduced but
// finite front height turns that side elevation into the requested trapezoid
// while retaining the Sheridan's straight, faceted casting language.
function forwardTrapezoidGunMask({
  rearHalfWidth, rearHalfHeight, frontHalfWidth, frontHalfHeight, rearZ, frontZ,
}: ForwardTrapezoidOptions): THREE.BufferGeometry {
  if (rearHalfWidth <= 0 || rearHalfHeight <= 0
    || frontHalfWidth <= 0 || frontHalfHeight <= 0 || frontZ <= rearZ) {
    throw new RangeError('forwardTrapezoidGunMask expects positive dimensions and a forward face');
  }
  const rear: Vec3Tuple[] = [
    [-rearHalfWidth, -rearHalfHeight, rearZ],
    [rearHalfWidth, -rearHalfHeight, rearZ],
    [rearHalfWidth, rearHalfHeight, rearZ],
    [-rearHalfWidth, rearHalfHeight, rearZ],
  ];
  const front: Vec3Tuple[] = [
    [-frontHalfWidth, -frontHalfHeight, frontZ],
    [frontHalfWidth, -frontHalfHeight, frontZ],
    [frontHalfWidth, frontHalfHeight, frontZ],
    [-frontHalfWidth, frontHalfHeight, frontZ],
  ];
  const positions: number[] = [];
  const tri = (a: Vec3Tuple, b: Vec3Tuple, c: Vec3Tuple): number => positions.push(...a, ...b, ...c);
  const quad = (a: Vec3Tuple, b: Vec3Tuple, c: Vec3Tuple, d: Vec3Tuple): void => {
    tri(a, b, c);
    tri(a, c, d);
  };
  quad(rear[0], rear[3], rear[2], rear[1]);
  quad(front[0], front[1], front[2], front[3]);
  quad(rear[3], front[3], front[2], rear[2]);
  quad(rear[0], rear[1], front[1], front[0]);
  quad(rear[0], front[0], front[3], rear[3]);
  quad(rear[1], rear[2], front[2], front[1]);

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(
    new Array((positions.length / 3) * 2).fill(0), 2));
  geometry.computeVertexNormals();
  return geometry;
}

// Build a cylinder on a measured 3D centerline. Three.js cylinders point up
// local +Y; reference fittings such as Sheridan's smoke dischargers are both
// pitched and splayed, so two Euler guesses cannot preserve their surveyed
// endpoints. Keeping the centerline explicit also lets collars and bores share
// exactly the same axis without visible kinks.
function cylinderOnAxis(
  center: Vec3Tuple,
  axis: Vec3Tuple,
  length: number,
  radius: number,
  segments: number,
  radiusTop = radius,
): THREE.BufferGeometry {
  const geometry = KIT.cylY(radiusTop, radius, length, segments);
  const direction = new THREE.Vector3(...axis).normalize();
  geometry.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(
    new THREE.Vector3(0, 1, 0), direction));
  geometry.translate(...center);
  geometry.computeBoundingBox();
  return geometry;
}

// Rotate a primitive through a measured orthonormal basis. The source
// stowage packs are pitched, rolled and yawed together; a single yaw value
// preserves their plan footprint but still overfills the direct side mask.
// Reconstructing only the PCA frame and envelope keeps this first-party and
// sparse while retaining all three surveyed axes.
function boxOnBasis(size: Vec3Tuple, axisX: Vec3Tuple, axisY: Vec3Tuple): THREE.BufferGeometry {
  const x = new THREE.Vector3(...axisX).normalize();
  const y = new THREE.Vector3(...axisY).normalize();
  const z = new THREE.Vector3().crossVectors(x, y).normalize();
  y.crossVectors(z, x).normalize();
  const geometry = KIT.box(...size);
  geometry.applyMatrix4(new THREE.Matrix4().makeBasis(x, y, z));
  geometry.computeBoundingBox();
  return geometry;
}

// Construct a stable local frame on a surveyed armor plane. Local +Z is the
// surface normal, local +X follows the projected fore/aft course, and local
// +Y completes the right-handed frame. This lets bolt-on protection share the
// cast cheek's actual pitch and roll instead of hovering on a guessed yaw.
function armorSurfaceFrame(
  normal: ReadonlyVec3Tuple,
  alongHint: ReadonlyVec3Tuple = [0, 0, 1],
): ArmorSurfaceFrame {
  const normalAxis = new THREE.Vector3(...normal).normalize();
  const alongAxis = new THREE.Vector3(...alongHint)
    .addScaledVector(normalAxis, -new THREE.Vector3(...alongHint).dot(normalAxis))
    .normalize();
  const acrossAxis = new THREE.Vector3().crossVectors(normalAxis, alongAxis).normalize();
  const matrix = new THREE.Matrix4().makeBasis(alongAxis, acrossAxis, normalAxis);
  const euler = new THREE.Euler().setFromRotationMatrix(matrix, 'XYZ');
  return { normalAxis, alongAxis, acrossAxis, euler };
}

function pointOnArmorFrame(
  point: ReadonlyVec3Tuple,
  frame: ArmorSurfaceFrame,
  along: number,
  across: number,
  normal: number,
): THREE.Vector3 {
  return new THREE.Vector3(...point)
    .addScaledVector(frame.alongAxis, along)
    .addScaledVector(frame.acrossAxis, across)
    .addScaledVector(frame.normalAxis, normal);
}


// Purpose-built remote 30 mm station for the M551A1 TTS. This deliberately
// does not reuse the AbramsX XM914 silhouette: a low hexagonal turntable,
// split asymmetric shield, side ammunition coffin and separate sight head
// give the Sheridan demonstrator its own compact airborne-vehicle solution.
// The group remains one exact fitting for equipment census purposes.
function sheridanTtsAutocannon(P: SheridanBuilderPort): THREE.Group {
  const station=beginAuxiliaryStation(P,{name:'m551a1TtsRemoteAutocannon',caliberMm:30,
    yaw:[-.49,.942,-.43],pivot:[-.49,1.205,-.28],muzzle:[-.49,1.345,1.51]});
  const body: THREE.BufferGeometry[] = [];
  const dark: THREE.BufferGeometry[] = [];
  const detail: THREE.BufferGeometry[] = [];
  const glass: THREE.BufferGeometry[] = [];
  const { box, cylX, cylY, cylZ, frustum, torus, xform } = KIT;

  // Foundation is buried through the commander's roof ring so the station
  // has a visible load path instead of hovering over the old manned mount.
  body.push(xform(cylY(0.285, 0.335, 0.185, P.q ? 20 : 14), -0.49, 0.846, -0.43));
  dark.push(xform(torus(0.275, 0.030, P.q ? 22 : 16), -0.49, 0.942, -0.43));
  body.push(xform(frustum(0.31, 0.27, -0.28, 0.27, 0.24, -0.24, 0.93, 1.16),
    -0.49, 0, -0.43));
  dark.push(xform(cylX(0.085, 0.66, P.q ? 18 : 12), -0.49, 1.205, -0.28));

  for(const g of body)P.addEquipment('turret',g);
  for(const g of dark)P.add('turretDark',g);
  body.length=0;dark.length=0;station.mark('yaw');

  // Breech and recoil cradle. Angled cheek plates leave a service gap below
  // the weapon while the top bridge joins both halves along a straight line.
  body.push(xform(box(0.46, 0.25, 0.58), -0.49, 1.30, -0.06));
  for (const side of [-1, 1]) {
    body.push(xform(box(0.115, 0.49, 0.66), -0.49 + side * 0.285, 1.34, -0.06,
      0, 0, side * 0.18));
    dark.push(xform(box(0.040, 0.30, 0.48), -0.49 + side * 0.215, 1.31, -0.02));
  }
  body.push(xform(box(0.62, 0.09, 0.62), -0.49, 1.59, -0.06));
  detail.push(xform(box(0.54, 0.025, 0.54), -0.49, 1.648, -0.06));

  // 30 mm barrel, articulated sleeve and block muzzle all face vehicle +Z.
  dark.push(xform(cylZ(0.047, 1.18, P.q ? 20 : 14), -0.49, 1.345, 0.80));
  body.push(xform(cylZ(0.083, 0.28, P.q ? 20 : 14), -0.49, 1.345, 0.30));
  dark.push(xform(cylZ(0.062, 0.12, P.q ? 18 : 12), -0.49, 1.345, 1.43));
  dark.push(xform(cylZ(0.021, 0.020, P.q ? 14 : 10), -0.49, 1.345, 1.50));
  for (const z of [0.45, 0.67, 0.89]) {
    dark.push(xform(torus(0.055, 0.008, P.q ? 18 : 12), -0.49, 1.345, z));
  }

  // Asymmetric ammunition coffin and protected feed bridge distinguish the
  // TTS station from the AbramsX's open feed-wheel architecture.
  body.push(xform(box(0.36, 0.42, 0.54), -0.88, 1.34, -0.16, 0, -0.08, 0));
  detail.push(xform(box(0.38, 0.035, 0.56), -0.88, 1.565, -0.16, 0, -0.08, 0));
  dark.push(xform(box(0.16, 0.13, 0.28), -0.70, 1.42, 0.10, 0, -0.28, 0));
  for (const y of [1.23, 1.43]) {
    detail.push(xform(box(0.025, 0.025, 0.46), -1.07, y, -0.16, 0, -0.08, 0));
  }

  // Independent gun-right EO head with two apertures and a laser-warning
  // crown. It is armored, but remains visibly separate from the feed box.
  body.push(xform(box(0.28, 0.34, 0.30), -0.11, 1.43, -0.12, 0, 0.10, 0));
  dark.push(xform(box(0.245, 0.27, 0.028), -0.095, 1.43, 0.045, 0, 0.10, 0));
  glass.push(xform(box(0.095, 0.105, 0.024), -0.145, 1.48, 0.066, 0, 0.10, 0));
  glass.push(xform(box(0.060, 0.060, 0.024), -0.035, 1.37, 0.075, 0, 0.10, 0));
  detail.push(xform(cylY(0.045, 0.055, 0.085, P.q ? 14 : 10), -0.11, 1.645, -0.12));

  for(const g of body)P.addEquipment('turret',g);
  for(const g of dark)P.add('turretDark',g);
  for(const g of detail)P.add('turretDetail',g);
  for(const g of glass)P.add('turretGlass',g);
  station.mark('pitch');
  // VH.02 (2026-10-14): the traverse that keeps the barrel out of the roof M2, the two antenna masts and the right-hand
  // stowage (tools/roof-station-arcs.mjs: clear -150..37° level to full elevation; 2° margin each side), and over the
  // turret front the depression the roof allows (clear 0.115 rad dead ahead against the weapon's 0.18; 0.01 margin).
  station.root.userData.yawArc = [-2.5831, 0.6109];
  station.root.userData.depressionByYaw = [[-0.3491,0.18],[-0.2618,0.147],[-0.1745,0.122],[-0.0873,0.108],[0.0,0.105],[0.0873,0.11],[0.1745,0.127],[0.2618,0.155],[0.3491,0.18]];
  return station.root;
}

function buildSheridanTtsUpgrade(P: SheridanBuilderPort) {
  const { box, cylY, xform } = KIT;
  // Release 240 (the owner, 2026-10-24: "update the sideskirts of tanks like the m551a1 tts ... to not be just
  // rectangles, and instead match the geometries of their upperglacis and hull side profile (like the m6 linebacker)"):
  // one plate a side whose top runs along the hull's side edge (1.47) from the stern's rake to the glacis crest (z 1.50),
  // comes down the upper glacis with the hull (1.22 at z 2.40) and rakes its nose like the lower glacis; its bottom keeps
  // the six old panels' drop over the wheels. The seams, hangers, ERA courses and stand-off cage follow it.
  const skirt: ProfileSkirt = { inner: 1.525, outer: 1.635, stations: [
    [-2.95, 1.29, 1.30], [-2.70, 0.72, 1.44], [-2.40, 0.70, 1.47], [-1.50, 0.66, 1.47], [0.00, 0.64, 1.47],
    [1.00, 0.64, 1.47], [1.50, 0.66, 1.47], [2.40, 0.70, 1.22], [2.60, 0.80, 1.20], [2.82, 1.19, 1.20],
  ] };
  const skirtSeamZ = [1.86, 0.90, -0.06, -1.02, -1.98];
  const skirtHangerZ = [1.39, 0.43, -0.53, -1.49, -2.30];
  const skirtCageStations = [2.55, 1.86, 0.97, 0.08, -0.81, -1.70, -2.59];
  const turretPivot = P.spec.armor.turretPivot;
  const cheekSeats: ReadonlyArray<{
    side: -1 | 1;
    point: ReadonlyVec3Tuple;
    normal: ReadonlyVec3Tuple;
  }> = [
    { side: -1, point: [-0.82, 0.61, 0.70], normal: [-0.36548, 0.91326, 0.17995] },
    { side: 1, point: [0.84, 0.58, 0.72], normal: [0.60851, 0.78428, 0.12096] },
  ];
  const carrierDepthM = 0.10;
  const contactEmbedM = 0.012;
  const eraBodyDepthM = 0.07 * 0.90;

  const buildTtsPowerpack = (): void => {
  // The rear deck extension overlaps the original stern by 0.59 m and stays
  // wholly above the unchanged sprocket/track course. Sparse straight
  // stations retain the welded Sheridan language instead of rounding the
  // extension into a generic engine pod.
  P.add('hull', toCreasedNormals(measuredStationLoft([
    { z: -3.62, points: [
      [-1.18, 1.13], [1.18, 1.13], [1.30, 1.27], [1.22, 1.51],
      [0.78, 1.60], [-0.78, 1.60], [-1.22, 1.51], [-1.30, 1.27],
    ] },
    { z: -3.28, points: [
      [-1.22, 1.12], [1.22, 1.12], [1.34, 1.28], [1.29, 1.55],
      [0.82, 1.64], [-0.82, 1.64], [-1.29, 1.55], [-1.34, 1.28],
    ] },
    { z: -2.55, points: [
      [-1.22, 1.13], [1.22, 1.13], [1.38, 1.30], [1.32, 1.57],
      [0.82, 1.65], [-0.82, 1.65], [-1.32, 1.57], [-1.38, 1.30],
    ] },
  ]), SHERIDAN_HULL_CREASE_DEG * D2R));

  // Split grille banks, armored APU and electronics enclosures sit directly
  // on the new deck. Their bases penetrate the 1.60 m crown by 20–35 mm.
  for (const x of [-0.48, 0.15]) {
    P.add('hullDark', box(0.52, 0.026, 0.72), x, 1.626, -3.08);
    for (let index = 0; index < 7; index++) {
      P.add('hullDetail', box(0.46, 0.020, 0.030), x, 1.644,
        -3.36 + index * 0.09);
    }
  }
  P.addEquipment('hull', box(0.48, 0.25, 0.62), 0.86, 1.72, -3.03, 0, -0.05, 0);
  P.add('hullDark', box(0.43, 0.035, 0.57), 0.86, 1.858, -3.03, 0, -0.05, 0);
  P.addEquipment('hull', box(0.40, 0.19, 0.42), -0.92, 1.69, -3.18, 0, 0.08, 0);
  P.add('hullDetail', box(0.34, 0.025, 0.36), -0.92, 1.798, -3.18, 0, 0.08, 0);
  for (const x of [-1.08, 0, 1.08]) {
    P.add('hullDark', box(0.055, 0.22, 0.82), x, 1.54, -3.16, 0.05, 0, 0);
  }
  };
  buildTtsPowerpack();

  let skirtEraPerSide = 0;
  const buildTtsSkirts = (): void => {
  // A second glacis course plus deep, full-length modular skirts. Six backing
  // panels per side overlap at their vertical seams and drop over the upper
  // wheel run. Two ERA courses span the complete track length, while a thin
  // stand-off cage ties back through every panel seam without becoming a
  // second solid wall. ERA keeps the fleet-standard continuous vehicle-scale
  // camouflage and two-layer cassette construction supplied by eraCluster.
  P.eraCluster('m551a1_tts_glacis_era', (put) => {
    layGlacisEra(P, put, GLACIS_ERA_ROW_ALONG.slice(2), 6, 0.36, [1.24, 1.28, 0.64]);
  });
  // a bar of the cage between two points of the hull's side elevation (z, y), at a fixed x
  const bar = (bucket: string, w: number, h: number, x: number, z0: number, y0: number, z1: number, y1: number): void => {
    const length = Math.hypot(z1 - z0, y1 - y0);
    P.add(bucket, box(w, h, length), x, (y0 + y1) * 0.5, (z0 + z1) * 0.5, -Math.atan2(y1 - y0, z1 - z0), 0, 0);
  };
  const eraW = 0.28 * 1.44, eraH = 0.13 * 1.90;
  for (const side of [-1, 1] as const) {
    P.addExternalArmor('hull', profileSkirtGeometry(skirt, side));
    // its top hangers lap the hull's 1.496 side along the level run (owner 2026-10-19 sweep: the whole TTS skirt, its ERA
    // and cage stood 29 mm off the hull)
    for (const z of skirtHangerZ) P.add('hull', box(0.04, 0.05, 0.85), side * 1.51, skirtTopAt(skirt, z) - 0.025, z);
    // the old panels' seams, ridges on the plate's face over its height there
    for (const z of skirtSeamZ) {
      const bottom = skirtBottomAt(skirt, z), top = skirtTopAt(skirt, z);
      P.add('hullDetail', box(0.020, (top - bottom) * 0.82, 0.055), side * 1.646, (top + bottom) * 0.5, z);
    }
    // two ERA courses on the plate's face, every cassette inside its profile: the upper course steps down the glacis
    // line where the plate has the room over the lower one, and ends where it has not
    P.eraCluster(`m551a1_tts_hull_era_${side > 0 ? 'R' : 'L'}`, (put) => {
      for (let index = 0; index < 12; index++) {
        const z = 2.40 - index * 0.48, z0 = z - eraW / 2, z1 = z + eraW / 2;
        const lower = 0.86;
        const lowerFits = fitsInSkirt(skirt, z0, z1, lower - eraH / 2, lower + eraH / 2, 0.012);
        if (lowerFits) {
          put(side * 1.65, lower, z, 0, side * Math.PI / 2, 0, 1.44, 1.90, 0.90);
          if (side > 0) skirtEraPerSide++;
        }
        const room = Math.min(skirtTopAt(skirt, z0), skirtTopAt(skirt, z1)) - 0.015 - eraH / 2;
        const upper = Math.min(1.19, room);
        if (upper >= lower + eraH + 0.02 && fitsInSkirt(skirt, z0, z1, upper - eraH / 2, upper + eraH / 2, 0.012)) {
          put(side * 1.65, upper, z, 0, side * Math.PI / 2, 0, 1.44, 1.90, 0.90);
          if (side > 0) skirtEraPerSide++;
        }
      }
    });

    // Outer cage rails, alternating diagonal braces, and short transverse
    // stand-offs visibly close the load path into the armored skirt.
    // Art fixes 230 (2026-10-21, hero-card critics: "a scaffolding frame", "the TTS truss"): the cage is painted steel
    // in the open-lattice bucket like every fleet slat cage, not bare gunmetal. Finish only: the same members.
    // (release 240: its rails, uprights and braces follow the plate's profile, its top rail 1 cm over the plate's top)
    for (let index = 0; index + 1 < skirtCageStations.length; index++) {
      const za = skirtCageStations[index], zb = skirtCageStations[index + 1];
      bar('hullOpenLattice', 0.045, 0.045, side * 1.75, za, skirtTopAt(skirt, za) + 0.01, zb, skirtTopAt(skirt, zb) + 0.01);
      bar('hullOpenLattice', 0.045, 0.045, side * 1.75, za, skirtBottomAt(skirt, za), zb, skirtBottomAt(skirt, zb));
      // A narrow upper grating bridges the panel lip to the outer rail. It is
      // edge-on in side elevation, but prevents the stand-offs from outlining
      // unsupported enclosed cells when the protection is inspected overhead.
      bar('hullDetail', 0.17, 0.022, side * 1.665, za, skirtTopAt(skirt, za) - 0.005, zb, skirtTopAt(skirt, zb) - 0.005);
      const up = index % 2 === 0;
      bar('hullOpenLattice', 0.038, 0.038, side * 1.75,
        za, up ? skirtBottomAt(skirt, za) + 0.06 : skirtTopAt(skirt, za) - 0.06,
        zb, up ? skirtTopAt(skirt, zb) - 0.06 : skirtBottomAt(skirt, zb) + 0.06);
    }
    for (const z of skirtCageStations) {
      const bottom = skirtBottomAt(skirt, z), top = skirtTopAt(skirt, z);
      P.add('hullOpenLattice', box(0.045, top - bottom + 0.03, 0.045), side * 1.75, (top + bottom) * 0.5 + 0.005, z);
      for (const y of [bottom + 0.09, top - 0.08]) {
        P.add('hullOpenLattice', box(0.26, 0.040, 0.040), side * 1.66, y, z);
      }
    }
  }
  };
  buildTtsSkirts();

  const buildTtsBustle = (): void => {
  // Replace the monolithic rear box with a compact armored core and an open
  // tubular basket. The front of the basket penetrates the cast rear shell;
  // top/floor rails and side diagonals converge on the five rear uprights.
  P.add('turret', toCreasedNormals(measuredTransverseCourse([
    [-0.91, 0.22], [0.91, 0.22], [1.04, 0.40], [0.93, 0.72],
    [0.68, 0.80], [-0.68, 0.80], [-0.93, 0.72], [-1.04, 0.40],
  ], 0.62), 14 * D2R), 0, 0, -1.30);
  P.addEquipment('turret', box(0.62, 0.33, 0.46), -0.48, 0.43, -1.66);
  P.addEquipment('turret', box(0.48, 0.27, 0.42), 0.42, 0.40, -1.68);
  // Release 240 (the owner: "make sure all tank turrets are clear of hulls"): the basket's floor rails ride at 0.28,
  // 1.4 cm over the rear deck's crest (1.707) as the basket swings across it; at 0.23 they hung 4 cm into it, 3.3 cm
  // already at rest. The uprights and diagonals span the shallower basket.
  const floorY = 0.28, topY = 0.79, midY = (floorY + topY) / 2, postH = topY - floorY;
  for (const side of [-1, 1]) {
    for (const y of [floorY, topY]) {
      P.add('turretDark', box(0.050, 0.050, 0.92), side * 1.19, y, -1.84);
    }
    P.add('turretDark', box(0.045, 0.045, Math.hypot(0.92, postH) - 0.02), side * 1.19, midY, -1.84,
      side * Math.atan2(postH, 0.92), 0, 0);
    P.add('turretDark', box(0.045, postH, 0.045), side * 1.19, midY, -1.43);
  }
  for (const y of [floorY, topY]) {
    P.add('turretDark', box(2.42, 0.050, 0.050), 0, y, -2.26);
  }
  for (const x of [-1.19, -0.595, 0, 0.595, 1.19]) {
    P.add('turretDark', box(0.045, postH, 0.045), x, midY, -2.26);
    P.add('turretDetail', box(0.045, 0.045, 0.84), x, floorY, -1.84);
  }
  for (const z of [-1.55, -1.90, -2.25]) {
    P.add('turretDetail', box(2.38, 0.040, 0.040), 0, 0.79, z);
  }
  };
  buildTtsBustle();

  const buildTtsTurretEra = (): void => {
  // The cheek carriers are seated from the selected armor planes themselves.
  // Their inner faces penetrate those planes by 12 mm; every ERA body then
  // overlaps its carrier by the same amount. This preserves the asymmetric
  // cast-turret normals instead of mirroring a floating rectangular slab.
  for (const seat of cheekSeats) {
    const frame = armorSurfaceFrame(seat.normal);
    const carrierCenter = pointOnArmorFrame(seat.point, frame, 0, 0,
      carrierDepthM * 0.5 - contactEmbedM);
    P.addExternalArmor('turret', boxOnBasis([1.10, 0.43, carrierDepthM],
      frame.alongAxis.toArray(), frame.acrossAxis.toArray()), ...carrierCenter.toArray());

    const carrierOuterM = carrierDepthM - contactEmbedM;
    P.eraCluster(`m551a1_tts_turret_era_${seat.side > 0 ? 'R' : 'L'}`, (put) => {
      for (const along of [-0.34, 0, 0.34]) {
        for (const across of [-0.105, 0.105]) {
          const center = pointOnArmorFrame(seat.point, frame, along, across,
            carrierOuterM + eraBodyDepthM * 0.5 - contactEmbedM);
          put(center.x, center.y + turretPivot[1], center.z + turretPivot[2],
            frame.euler.x, frame.euler.y, frame.euler.z, 1.20, 1.35, 0.90);
        }
      }
    }, true);
  }
  // 2026-10-21 (owner on the TTS's front ERA): four of the roof course's eight cassettes stood 3 mm over the roof's front
  // (hull-contact-census); the course beds 6 mm into it.
  P.eraCluster('m551a1_tts_turret_roof_era', (put) => {
    for (let row = 0; row < 2; row++) {
      for (let col = 0; col < 4; col++) {
        put((col - 1.5) * 0.40, 2.283, 0.50 - row * 0.42,
          -Math.PI / 2, 0, 0, 1.25, 1.25, 0.55);
      }
    }
  }, true);
  };
  buildTtsTurretEra();

  const buildTtsOpticsAndAutocannon = (): void => {
  // Large protected searchlight to gun-right, as in the supplied silhouette.
  // 2026-10-21 (owner: "fix the light by its gun that glitches into mantlet"): the light's box (x 0.42-0.90), its inner
  // guard post (x 0.355-0.425) and its bracket (x 0.32-0.46) stood inside the gun mask's 0.519 m half-width, so the
  // mantlet passed through them at every pitch, and the box's back ran into the right cheek ERA bank (front z 1.274).
  // The light now stands outboard of the mask: its inner face at x 0.56 is 41 mm clear of it at any pitch (the mask
  // turns about the trunnion's x axis). Its back beds 14 mm into the bank's front and the cheek's front edge, its foot
  // stands 11 mm over the cheek's smoke tubes (to y 0.479), a bracket under it runs into the cheek, a visor shades the
  // lens, and the lens stays proud of the housing.
  P.addEquipment('turret', box(0.36, 0.36, 0.30), 0.74, 0.67, 1.41);
  P.add('turretDark', box(0.32, 0.32, 0.03), 0.74, 0.67, 1.571);
  P.addModuleVisual('optics', 'turretGlass', markVehicleNightLens(box(0.26, 0.26, 0.022), 'headlight', { searchlight: true }), 0.74, 0.67, 1.591);
  P.add('turretDark', box(0.38, 0.02, 0.10), 0.74, 0.858, 1.55);
  P.add('turretDetail', box(0.19, 0.04, 0.12), 0.685, 0.47, 1.30);

  // Additional armored lamp emplacements, laser-warning nodes and roof
  // electronics reinforce the high-technology TTS read without changing the
  // underlying running gear.
  for (const side of [-1, 1]) {
    P.addEquipment('hull', box(0.32, 0.22, 0.25), side * 1.02, 1.38, 2.52,
      -0.14, 0, 0);
    P.add('hullDark', box(0.27, 0.17, 0.025), side * 1.02, 1.39, 2.66,
      -0.14, 0, 0);
    P.add('hullGlass', box(0.19, 0.10, 0.020), side * 1.02, 1.40, 2.678,
      -0.14, 0, 0);
    // 2026-10-19 (owner float sweep): over the right side's lower roof the periscope stood 100 mm clear of the sight
    // housing beside it; each periscope is seated on its nearest stock
    P.snapGroup('tts-roof-periscope', () => {
      P.addEquipment('turret', xform(cylY(0.075, 0.090, 0.15, P.q ? 16 : 10),
        0, 0, 0, 0, 0, 0), side * 0.82, 0.90, -0.72);
      P.add('turretGlass', box(0.11, 0.07, 0.020), side * 0.82, 0.92, -0.63);
    }, { reachM: 0.12 });
  }
  P.addEquipment('turret', box(0.46, 0.26, 0.46), 0.44, 0.99, -0.52, 0, 0.10, 0);
  P.add('turretGlass', box(0.28, 0.13, 0.025), 0.44, 1.01, -0.275, 0, 0.10, 0);
  // 2026-10-19 (owner float sweep): the aerial base stood 41 mm over the basket's front course; base and whip drop
  // 42 mm so the base beds 2 mm into it
  P.add('turretDark', cylY(0.050, 0.070, 0.50, P.q ? 16 : 10),
    -0.96, 1.058, -1.48);
  P.add('turretDetail', antennaPart(cylY(0.014, 0.014, 1.42, P.q ? 12 : 8)),
    -0.96, 1.998, -1.48);

  P.turretG.add(sheridanTtsAutocannon(P));
  };
  buildTtsOpticsAndAutocannon();
  return {
    rearDeckEndZ: -3.62,
    runningGearReused: true,
    remoteAutocannonCaliberMm: 30,
    remoteAutocannonBarrelDiameterM: 0.094,
    largeGunRightSearchlight: true,
    // (the 80 cassettes of the old rectangular skirts' full courses, less those the profile has no room for)
    additionalEraCassettes: 80 - 2 * (24 - skirtEraPerSide),
    skirtArmorPanelsPerSide: skirtSeamZ.length + 1,
    skirtEraRows: 2,
    skirtEraCassettesPerSide: skirtEraPerSide,
    skirtCageStations: skirtCageStations.length,
    turretCheekEraCassettesPerSide: 6,
    turretCheekContactEmbedM: contactEmbedM,
    bustleConstruction: 'armored-core-open-cage',
    bustleCageRearZ: -2.26,
    rearFuelDrums: 0,
  };
}

function addSheridanHull(P: SheridanBuilderPort): void {
  const {
    box, cylZ, sph, torus, periscope,
  } = KIT;

  // Amphibious aluminum hull rebuilt from eleven source-derived convex
  // transverse sections. The lower courses form a deliberate recessed track
  // pocket: the belly stays inboard of the visible shoe lane, then steps
  // horizontally out to the upper sponson above the complete return run.
  // This preserves the pointed shoulder breaks without hiding the tracks
  // behind a full-width wall or letting the 25%-larger end-wheel wraps pass
  // through the armor shell.
  P.add('hull', toCreasedNormals(measuredStationLoft([
    { z: -3.140, points: [
      [-0.805, 0.950], [-0.774, 0.925], [0.774, 0.925], [0.805, 0.950],
      [0.805, 0.960], [0.774, 0.988], [-0.774, 0.988], [-0.805, 0.960],
    ] },
    { z: -3.000, points: [
      [-1.390, 1.180], [-0.780, 1.180], [-0.780, 0.937], [-0.776, 0.920],
      [0.776, 0.920], [0.780, 0.937], [0.780, 1.180], [1.390, 1.180],
      [1.390, 1.241], [1.379, 1.294],
      [1.298, 1.325], [-1.298, 1.325], [-1.379, 1.294], [-1.390, 1.241],
    ] },
    { z: -2.700, points: [
      [-1.390, 1.180], [-0.780, 1.180], [-0.780, 0.903], [-0.770, 0.562],
      [0.770, 0.562], [0.780, 0.903], [0.780, 1.180], [1.390, 1.180],
      [1.390, 1.412], [1.372, 1.451],
      [1.324, 1.477], [0.785, 1.530], [-0.292, 1.543], [-0.785, 1.530],
      [-1.324, 1.477], [-1.372, 1.451], [-1.390, 1.412],
    ] },
    { z: -2.400, points: [
      [-1.401, 1.407], [-1.390, 1.180], [-0.780, 1.180], [-0.780, 0.672],
      [-0.770, 0.474], [0.770, 0.474], [0.780, 0.672], [0.780, 1.180],
      [1.390, 1.180], [1.401, 1.407],
      [1.397, 1.546], [1.376, 1.597], [1.346, 1.624], [1.292, 1.647],
      [0.439, 1.707], [0.196, 1.707], [-1.292, 1.647], [-1.346, 1.624],
      [-1.376, 1.597], [-1.397, 1.546], [-1.401, 1.422],
    ] },
    { z: -1.500, points: [
      [-1.390, 1.180], [-0.780, 1.180], [-0.780, 0.474], [0.780, 0.474],
      [0.780, 1.180], [1.390, 1.180],
      [1.390, 1.220], [1.390, 1.461], [1.382, 1.565], [1.365, 1.588],
      [1.309, 1.619], [1.236, 1.628], [-1.236, 1.628], [-1.309, 1.619],
      [-1.365, 1.588], [-1.382, 1.565], [-1.390, 1.461],
    ] },
    { z: 0.000, points: [
      [-1.395, 1.475], [-1.390, 1.180], [-0.780, 1.180], [-0.780, 0.474],
      [0.780, 0.474], [0.780, 1.180], [1.390, 1.180], [1.395, 1.475],
      [1.395, 1.491], [1.382, 1.565],
      [1.365, 1.588], [1.309, 1.619], [1.293, 1.624], [-1.293, 1.624],
      [-1.309, 1.619], [-1.365, 1.588], [-1.382, 1.565], [-1.395, 1.491],
    ] },
    { z: 1.500, points: [
      [-1.398, 1.432], [-1.390, 1.180], [-0.780, 1.180], [-0.780, 0.474],
      [0.780, 0.474], [0.780, 1.180], [1.390, 1.180], [1.398, 1.432],
      [1.393, 1.472], [1.373, 1.495],
      [1.313, 1.517], [0.345, 1.627], [0.000, 1.635], [-0.345, 1.627],
      [-1.313, 1.517], [-1.373, 1.495], [-1.393, 1.472],
    ] },
    { z: 2.400, points: [
      [-1.390, 1.180], [-0.780, 1.180], [-0.780, 0.474], [0.780, 0.474],
      [0.780, 1.180], [1.390, 1.180],
      [1.390, 1.210], [1.378, 1.220], [-1.378, 1.220], [-1.390, 1.210],
    ] },
    { z: 2.700, points: [
      [-1.390, 1.180], [-0.780, 1.180], [-0.780, 0.605], [0.780, 0.605],
      [0.780, 1.180], [1.390, 1.180],
      [1.390, 1.210], [1.083, 1.210], [-1.083, 1.210], [-1.390, 1.210],
    ] },
    { z: 3.000, points: [
      [-1.390, 1.190], [-0.720, 1.190], [-0.720, 1.030], [-0.700, 0.927],
      [0.700, 0.927], [0.720, 1.030], [0.720, 1.190], [1.390, 1.190],
      [1.390, 1.210], [1.289, 1.220],
      [-1.289, 1.220], [-1.390, 1.210],
    ] },
    { z: 3.080, points: [
      [-0.804, 0.960], [-0.796, 0.939], [-0.774, 0.930], [0.774, 0.930],
      [0.796, 0.939], [0.804, 0.960], [0.801, 0.968], [0.774, 0.988],
      [-0.774, 0.988], [-0.801, 0.968],
    ] },
  // Keep the amphibious shell's welded break lines readable. The earlier
  // 48-degree normal weld rounded together neighboring measured planes and
  // visually erased the pointed bow/shoulder intersections even though the
  // vertices were correct.
  ]), SHERIDAN_HULL_CREASE_DEG * D2R));
  // Object_24/25 store separate asymmetric engine-deck grille banks. The
  // former single 1.18 m panel crossed the center seam and shifted both
  // banks aft. Preserve each measured envelope and its own slat cadence.
  for (const [x, z, width, depth, slats] of [
    [ 0.37924, -1.77469, 0.60560, 0.73816, 7],
    [-0.37601, -1.87595, 0.60560, 0.94051, 9],
  ]) {
    P.add('hullDark', box(width, 0.018, depth), x, 1.6332, z);
    const usable = depth - 0.08;
    for (let index = 0; index < slats; index++) {
      const slatZ = z - usable * 0.5 + usable * index / (slats - 1);
      P.add('hullDetail', box(width - 0.045, 0.016, 0.026),
        x, 1.6475, slatZ);
    }
    P.add('hullDetail', box(0.022, 0.020, depth),
      x - width * 0.5 + 0.011, 1.6475, z);
    P.add('hullDetail', box(0.022, 0.020, depth),
      x + width * 0.5 - 0.011, 1.6475, z);
  }
  // Object_24 components 0..5 form one broad domed driver's hatch. Its
  // measured envelope is 0.821 x 0.394 x 0.421 m at Z=1.953 m; the former
  // 0.58 m flat disk was visibly the wrong component even though it occupied
  // little silhouette area. Sink the lower half of an original low-poly dome
  // through the glacis and retain the source's elliptical bearing footprint.
  P.addHatch('hull', nonUniformXform(sph(0.5, P.q ? 24 : 16), 0, 0, 0,
    0, 0, 0, [0.821, 0.394, 0.421]), 0, 1.4205, 1.9527);
  P.add('hullDark', nonUniformXform(torus(0.410, 0.018, P.q ? 28 : 18),
    0, 0, 0, 0, 0, 0, [1, 1, 0.513]), 0, 1.394, 1.9527);
  for (const x of [-0.19, 0, 0.19]) {
    periscope(P, 'hullDetail', x, 1.585, 1.750, 0);
  }

  // Track guards and their side rail. Art fixes 230 (2026-10-21, hero-card critics: "a thin pale rod sticks out ahead
  // of the bow at deck height"): the guards ran flat at y 1.44 to z 2.94 while the loft's side top falls from 1.47
  // (z 1.5) to the 1.21 bow sponson (z 2.4), so their front metre stood in the air ahead of the bow. Each guard now
  // stays flat to z 1.60, follows that fall to z 2.40 and runs on along the bow sponson; the rail and its bolts ride
  // the same line.
  const fallStartZ = 1.60, fallEndZ = 2.40, fallDropM = 0.205;
  const fallLength = Math.hypot(fallEndZ - fallStartZ, fallDropM);
  const fallPitch = Math.atan2(fallDropM, fallEndZ - fallStartZ);
  const guardLine = (z: number, y: number): number => (z <= fallStartZ ? y : z >= fallEndZ ? y - fallDropM
    : y - fallDropM * (z - fallStartZ) / (fallEndZ - fallStartZ));
  for (const side of [-1, 1]) {
    const x = side * 1.30;
    P.add('hull', box(0.36, 0.035, fallStartZ + 2.96), x, 1.44, (fallStartZ - 2.96) / 2);
    P.add('hull', box(0.36, 0.035, fallLength + 0.03), x, 1.44 - fallDropM / 2, (fallStartZ + fallEndZ) / 2,
      fallPitch, 0, 0);
    P.add('hull', box(0.36, 0.035, 2.94 - fallEndZ), x, 1.44 - fallDropM, (fallEndZ + 2.94) / 2);
    P.add('hullDark', box(0.035, 0.10, fallStartZ + 2.80), side * 1.39, 1.48, (fallStartZ - 2.80) / 2);
    P.add('hullDark', box(0.035, 0.10, fallLength + 0.03), side * 1.39, 1.48 - fallDropM / 2,
      (fallStartZ + fallEndZ) / 2, fallPitch, 0, 0);
    P.add('hullDark', box(0.035, 0.10, 2.76 - fallEndZ), side * 1.39, 1.48 - fallDropM, (fallEndZ + 2.76) / 2);
    for (let i = 0; i < 8; i++) {
      const z = 2.38 - i * 0.68;
      P.add('hullDetail', cylZ(0.018, 0.025, 8), side * 1.415, guardLine(z, 1.51), z,
        0, side * Math.PI / 2, 0);
    }
  }
}

function addSheridanRunningGear(P: SheridanBuilderPort): void {
  const { buildRunningGear } = KIT;
  // Five road wheels and one continuous closed course.  These stations are
  // the averaged left/right centers measured from the comparison print (the
  // real torsion-bar rows are staggered by roughly 100 mm).  Author-space Y
  // values account for the 0.965 root-height correction applied below.
  buildRunningGear(P, {
    style: 'rubber',
    wheelR: 0.368,
    // The complete source wheel pack spans 261 mm in X. The generic 300 mm
    // hub stack protruded almost to the shoe face; a 200 mm base plus the
    // measured suspension-bound face layers below lands at X=1.302 m.
    wheelW: 0.20,
    wheelY: 0.425,
    wheelZs: [1.991, 1.102, 0.182, -0.675, -1.565],
    // 1.257 * (2.82 / 3.04) = 1.166 m, the measured wheel/track lane axis.
    xc: 1.257,
    // The production end wheels are intentionally 25% larger than the first
    // source-envelope pass. Their physical radii also drive the shared band
    // course, so the track wraps the actual wheels rather than an invisible
    // 110 mm proxy circle.
    sprocket: { z: -2.440, y: 0.767, r: 0.244 * SHERIDAN_END_WHEEL_SCALE },
    idler: { z: 2.886, y: 0.764, r: 0.190 * SHERIDAN_END_WHEEL_SCALE },
    // Three compact return rollers follow the slight rise toward the rear
    // drive wheel. Their crowns land on the terminal-wheel tangent, so the
    // newly supported top course remains continuous rather than zig-zagging.
    rollerR: 0.095,
    rollers: SHERIDAN_RETURN_ROLLERS.map((roller) => ({ ...roller })),
    trackW: 0.48,
    trackTh: 0.085,
    topY: 0.86,
    botY: 0.068,
    // The shared NATO shoe is deeper than the thin Sheridan source casting.
    // Radial-only scaling retains the exact 0.445 m world-space shoe width.
    shoeRadialScale: 0.39,
    paintedEnds: true,
    coveredTop: false,
    arms: true,
    linkPitchM: 0.145,
    // Generate the closed course from the enlarged terminal wheels. Dense
    // tangent arcs replace the old hand-authored polygon whose rear join met
    // at a visible point instead of flowing around the sprocket.
    frontArcSteps: 14,
    rearArcSteps: 14,
    smoothRearTopTangent: true,
    tautFrontSpan: true,
    tautRearSpan: true,
    deadSag: 0.018,
    dedupeLoopPoints: true,
    // The TTS rim, dish well, hub drum and cap stack is the USA light-hull wheel construction
    // (nationWheelConstructions.ts, owner 2026-09-22); 2026-09-14 seats: rim 2 cm proud of the 0.120 tire face,
    // dish well and hub drum inside the face, cap 2 mm inside the rim.
    wheelFaceLayers: sheridanWheelFaceLayers(Boolean(P.q)).map((layer) => ({
      geometry: layer.geometry, material: layer.paint === 'dark' ? P.mats.dark : P.mats.wheels,
      outset: layer.outset, name: layer.name, appearanceRole: layer.role,
    })),
  });
}

function addSheridanHullProtectionAndFurniture(
  P: SheridanBuilderPort,
  isTts: boolean,
): void {
  const { box, cylX, torus, headlight, liftEye } = KIT;
  // Layered, damageable hull ERA. Every cassette has a continuous
  // vehicle-space camouflage projection and a shallow top cover. These are
  // applique fields on the measured armor surfaces, not a second low skirt:
  // the former Y=0.81 course covered the suspension and erased Sheridan's
  // characteristic boat hull in every side comparison.
  P.eraCluster('sheridan_glacis_era', (put) => {
    layGlacisEra(P, put, GLACIS_ERA_ROW_ALONG.slice(0, 2), 5, 0.43, [1.50, 1.55, 0.58]);
  });
  for (const side of [-1, 1]) {
    P.eraCluster(`sheridan_skirt_era_${side > 0 ? 'R' : 'L'}`, (put) => {
      for (let i = 0; i < 10; i++) {
        const z = 1.34 - i * 0.40;
        put(side * 1.425, 1.28, z, 0, side * Math.PI / 2, 0, 1.28, 1.54, 0.52);
      }
    });
      P.add('hullDetail', box(0.045, 0.09, 4.72), side * 1.405, 1.49, -0.02);
  }

  // Headlamps, brush guards, tow eyes and the Sheridan's compact bow trim.
  headlight(P, -0.82, 1.18, 2.66, -0.28, 0.04);
  headlight(P, 0.82, 1.18, 2.66, -0.28, 0.04);
  for (const side of [-1, 1]) {
    P.add('hullDark', torus(0.12, 0.015, 14), side * 0.82, 1.18, 2.73, Math.PI / 2, 0, 0);
    liftEye(P, 'hullDetail', side * 0.73, 1.55, 1.15, side * 0.08);
    // 2026-10-19 (owner float sweep): the right tow eye stood 35 mm off the nose plate; each eye is seated on it
    P.snapGroup('m551-tow-eye', () => P.add('hullDetail', torus(0.10, 0.022, 12), side * 0.76, 0.73, 2.91, Math.PI / 2, 0, 0),
      { reachM: 0.05 });
  }

  if (!isTts) {
    // Twin giant rear fuel drums: move the cylinders aft of the sloped rear
    // plate and bridge them back to it with a real cradle. The old Z=-2.59 m
    // centers buried most of each drum inside the hull shell.
    P.add('hullDetail', box(2.25, 0.06, 0.16), 0, 1.42, -2.91);
    for (const x of [-0.58, 0.58]) {
      P.addEquipment('hull', cylX(0.29, 0.96, P.q ? 22 : 14),
        x, 1.58, SHERIDAN_REAR_FUEL_Z);
      P.add('hullDark', cylX(0.298, 0.055, P.q ? 22 : 14),
        x - 0.28, 1.58, SHERIDAN_REAR_FUEL_Z);
      P.add('hullDark', cylX(0.298, 0.055, P.q ? 22 : 14),
        x + 0.28, 1.58, SHERIDAN_REAR_FUEL_Z);
      // Lower saddle and upper tie meet the cylinder skin and terminate in the
      // rear armor instead of merely sharing its volume.
      P.add('hullDetail', box(0.08, 0.34, 0.34), x, 1.45, -2.98, -0.26, 0, 0);
      P.add('hullDark', box(0.07, 0.13, 0.30), x, 1.72, -2.96, 0.42, 0, 0);
    }
    for (const x of [-1.08, 0, 1.08]) {
      P.add('hullDark', box(0.055, 0.42, 0.30), x, 1.54, -2.96, -0.20, 0, 0);
    }
  }
}

function addSheridanTurretShellAndStowage(P: SheridanBuilderPort, stowage = true): void {
  const { box, sph, torus } = KIT;
  // Low asymmetric cast turret. These are 24 equal-perimeter samples from
  // eight exact horizontal intersections through the five connected source
  // shell components (Object_12 only). ERA, cupolas, rails, internal parts,
  // and the separate nose lip are deliberately excluded from the samples so
  // they cannot inflate the armor casting. Heights are relative to the
  // measured 1.466 m turret pivot.
  P.add('turret', toCreasedNormals(measuredRingLoft([
    { y: 0.1365, points: [
      [0.0000, -0.7452], [0.2505, -0.7122], [0.4840, -0.6155], [0.6845, -0.4617],
      [0.8383, -0.2612], [0.9350, -0.0278], [0.9679, 0.2228], [0.9350, 0.4733],
      [0.8382, 0.7067], [0.6845, 0.9072], [0.4840, 1.0610], [0.2505, 1.1577],
      [0.0000, 1.1907], [-0.2505, 1.1577], [-0.4840, 1.0610], [-0.6845, 0.9072],
      [-0.8383, 0.7067], [-0.9350, 0.4732], [-0.9679, 0.2227], [-0.9350, -0.0278],
      [-0.8382, -0.2612], [-0.6844, -0.4617], [-0.4839, -0.6155], [-0.2505, -0.7122],
    ] },
    { y: 0.2340, points: [
      [0.0000, -0.8379], [0.2767, -0.8008], [0.5339, -0.6923], [0.7543, -0.5210],
      [0.9227, -0.2983], [1.0287, -0.0401], [1.0648, 0.2366], [1.0220, 0.5124],
      [0.9082, 0.7671], [0.7338, 0.9849], [0.5179, 1.1628], [0.2661, 1.2774],
      [-0.0004, 1.3616], [-0.2670, 1.2772], [-0.5230, 1.1691], [-0.7355, 0.9870],
      [-0.9091, 0.7685], [-1.0209, 0.5128], [-1.0607, 0.2366], [-1.0266, -0.0405],
      [-0.9223, -0.2994], [-0.7551, -0.5229], [-0.5345, -0.6939], [-0.2768, -0.8012],
    ] },
    { y: 0.3340, points: [
      [0.0000, -0.9637], [0.3151, -0.9201], [0.6070, -0.7930], [0.8555, -0.5944],
      [1.0434, -0.3375], [1.1596, -0.0415], [1.1950, 0.2743], [1.1331, 0.5864],
      [0.9893, 0.8702], [0.7913, 1.1202], [0.5881, 1.3663], [0.3189, 1.4725],
      [-0.0002, 1.4725], [-0.3194, 1.4725], [-0.5902, 1.3698], [-0.7939, 1.1241],
      [-0.9916, 0.8738], [-1.1304, 0.5874], [-1.1862, 0.2745], [-1.1545, -0.0422],
      [-1.0421, -0.3399], [-0.8572, -0.5988], [-0.6085, -0.7970], [-0.3154, -0.9208],
    ] },
    { y: 0.4340, points: [
      [0.0000, -1.0895], [0.3329, -1.0448], [0.6432, -0.9157], [0.8693, -0.6834],
      [0.9993, -0.3725], [1.1049, -0.0530], [1.1346, 0.2819], [1.0747, 0.6122],
      [0.9396, 0.9207], [0.7964, 1.2258], [0.5623, 1.4643], [0.2476, 1.5213],
      [-0.0894, 1.5213], [-0.4264, 1.5213], [-0.7020, 1.3542], [-0.9184, 1.1036],
      [-1.0667, 0.8010], [-1.2149, 0.4983], [-1.3106, 0.1838], [-1.2558, -0.1478],
      [-1.1203, -0.4553], [-0.9155, -0.7217], [-0.6455, -0.9217], [-0.3333, -1.0463],
    ] },
    { y: 0.5340, points: [
      [0.0000, -1.2153], [0.3331, -1.1743], [0.6012, -1.0091], [0.7305, -0.6983],
      [0.8545, -0.3853], [0.9678, -0.0684], [1.0119, 0.2641], [0.9484, 0.5928],
      [0.8102, 0.8997], [0.6673, 1.2045], [0.5014, 1.4958], [0.1654, 1.4971],
      [-0.1713, 1.4971], [-0.5072, 1.4953], [-0.7023, 1.2284], [-0.8504, 0.9261],
      [-0.9984, 0.6237], [-1.1465, 0.3214], [-1.2787, 0.0123], [-1.2838, -0.3210],
      [-1.1566, -0.6303], [-0.9310, -0.8788], [-0.6502, -1.0632], [-0.3335, -1.1753],
    ] },
    { y: 0.6340, points: [
      [0.0236, -1.1286], [0.3232, -1.0897], [0.5226, -0.8977], [0.6307, -0.6148],
      [0.7365, -0.3310], [0.8372, -0.0454], [0.8890, 0.2516], [0.8319, 0.5469],
      [0.7070, 0.8228], [0.5783, 1.0970], [0.3705, 1.3065], [0.0971, 1.3956],
      [-0.2057, 1.3956], [-0.4744, 1.2673], [-0.6522, 1.0343], [-0.7830, 0.7612],
      [-0.9138, 0.4880], [-1.0446, 0.2149], [-1.1626, -0.0635], [-1.1566, -0.3625],
      [-1.0359, -0.6386], [-0.8266, -0.8561], [-0.5645, -1.0057], [-0.2772, -1.1001],
    ] },
    { y: 0.7340, points: [
      [0.0514, -1.0045], [0.3002, -0.9703], [0.4387, -0.7873], [0.5220, -0.5500],
      [0.6053, -0.3126], [0.6878, -0.0750], [0.7571, 0.1663], [0.7443, 0.4150],
      [0.6495, 0.6473], [0.4642, 0.8018], [0.2440, 0.9234], [0.0238, 1.0449],
      [-0.2084, 0.9753], [-0.4051, 0.8218], [-0.5917, 0.6531], [-0.7659, 0.4752],
      [-0.8745, 0.2483], [-0.9832, 0.0214], [-1.0569, -0.2167], [-1.0077, -0.4601],
      [-0.8684, -0.6661], [-0.6700, -0.8178], [-0.4416, -0.9231], [-0.1989, -0.9875],
    ] },
    { y: 0.7720, points: [
      [0.0619, -0.9573], [0.2919, -0.9248], [0.4054, -0.7439], [0.4808, -0.5240],
      [0.5562, -0.3040], [0.6316, -0.0841], [0.7030, 0.1371], [0.7087, 0.3673],
      [0.6089, 0.5674], [0.4043, 0.6780], [0.1998, 0.7885], [-0.0049, 0.8944],
      [-0.2139, 0.7928], [-0.4062, 0.6621], [-0.5984, 0.5314], [-0.7543, 0.3690],
      [-0.8565, 0.1602], [-0.9552, -0.0503], [-1.0148, -0.2725], [-0.9467, -0.4932],
      [-0.8026, -0.6722], [-0.6081, -0.7966], [-0.3950, -0.8889], [-0.1696, -0.9445],
    ] },
  // The casting is polygonal rather than spherical: retain the measured
  // 24-sided cheek/crown facets and let their straight runs meet at visible
  // vertices. Small within-facet triangles still share normals.
  ]), SHERIDAN_TURRET_CREASE_DEG * D2R));
  // Close the crown with a shallow, twelve-sided structural roof plate. Its
  // lower course is buried in the measured shell cap while the slightly
  // inset upper course leaves a crisp perimeter seam and a genuinely closed
  // roof. Straight facets deliberately meet at points; this is not a rounded
  // dome or a decorative coplanar patch.
  P.add('turret', toCreasedNormals(measuredRingLoft([
    { y: 0.758, points: SHERIDAN_TURRET_ROOF_PLAN },
    { y: 0.804, points: SHERIDAN_TURRET_ROOF_PLAN, xScale: 0.985 },
  ]), 8 * D2R));
  // Object_12 components 3/7/17 are two concentric turret-race rings. Their
  // measured world-space centers are only about 11 mm apart vertically; they
  // are not a deep hanging basket. Preserve the source radii and separation
  // without inventing lower posts that distort the turret silhouette.
  P.add('turretDark', torus(0.968, 0.012, P.q ? 32 : 20), 0, 0.148, 0.223);
  P.add('turretDetail', torus(0.898, 0.022, P.q ? 32 : 20), 0, 0.159, 0.223);
  // The apparent nose "lip" is not a continuous transverse bar. Exact
  // connected-component inspection of source Objects 13/15 resolves three
  // small stacked cast lugs at each outer cheek, with open space between
  // them. The former full-width box filled 2.13 m of nonexistent armor and
  // dominated both the front and plan-curve error despite sharing the right
  // aggregate bounds.
  // 2026-10-19 (owner float sweep): the base Sheridan's surveyed lugs stood 0.39-0.47 m clear of its casting too; both
  // marks seat them on the lower cheek
  if (P.spec.id === 'm551a1_tts' || P.spec.id === 'm551_sheridan' || P.spec.id === 't49') {
    // The donor's surveyed loose lugs sat below and ahead of the casting.
    // Seat each complete three-layer lug on the actual TTS lower cheek.
    // Points/normals are measured from the bare procedural shell, not bounds.
    for (const [point, normal] of [
      [[-.78, .36, 1.197497], [-.602001, -.611844, .513070]],
      [[ .78, .36, 1.188678], [ .617730, -.586078, .524330]],
    ] satisfies Array<[Vec3Tuple, Vec3Tuple]>) {
      const frame = armorSurfaceFrame(normal);
      for (const [w, h, d, offset] of [
        [.11996, .12335, .06079, .010],
        [.07499, .08912, .01566, -.02823],
        [.10210, .10214, .00528, .03996],
      ]) {
        const center = pointOnArmorFrame(point, frame, 0, 0, offset);
        P.add('turret', boxOnBasis([w, h, d],
          frame.alongAxis.toArray(), frame.acrossAxis.toArray()), ...center.toArray());
      }
    }
  } else {
    for (const side of [-1, 1]) {
      const x = side > 0 ? 1.06290 : -1.19296;
      P.add('turret', box(0.11996, 0.12335, 0.06079), x, 0.04745, 1.69647);
      P.add('turret', box(0.07499, 0.08912, 0.01566),
        x, 0.04747, 1.65824);
      P.add('turret', box(0.10210, 0.10214, 0.00528),
        side > 0 ? 1.06295 : -1.19291, 0.04747, 1.72643);
    }
  }
  // (the T49 goes without the rear stowage: buildSheridanTurret)
  if (stowage) {
    // Object_3 is the Sheridan's broad rear canvas bank. Exact vertical-bin
    // measurements show eight touching soft lobes, not a solid bustle plate:
    // its scalloped plan outline runs X=-0.850..0.436, Z=-1.521..-0.962 m.
    // Rebuild each lobe from its independent X/Y/Z envelope. Their slight
    // overlaps provide a real connection path into the turret/stowage mass
    // while retaining the source gaps and uneven rear edge in plan view.
    for (const [x, minY, maxY, minZ, maxZ] of [
      [-0.769, 1.794, 2.127, -1.290, -0.962],
      [-0.609, 1.766, 2.186, -1.403, -0.965],
      [-0.448, 1.748, 2.178, -1.448, -1.026],
      [-0.287, 1.804, 2.186, -1.461, -1.060],
      [-0.127, 1.823, 2.186, -1.463, -1.100],
      [ 0.034, 1.837, 2.186, -1.493, -1.104],
      [ 0.195, 1.823, 2.184, -1.521, -1.099],
      [ 0.355, 1.797, 2.189, -1.486, -1.064],
    ]) {
      P.add('turretCloth', nonUniformXform(sph(0.5, P.q ? 18 : 12), 0, 0, 0,
        0, 0, 0, [0.174, maxY - minY, maxZ - minZ]),
      x, (minY + maxY) * 0.5 - 1.466, (minZ + maxZ) * 0.5);
    }
    // Object_11 contains two soft base rolls with five *rectangular* strapped
    // pouches above them. The previous pass interpreted every major island as
    // a canvas ellipsoid, erasing the Sheridan's characteristic stepped rear
    // silhouette. Preserve the PCA-oriented envelopes of the two rolls first.
    for (const [x, y, z, w, h, d, yaw] of [
      [-0.51341, 0.48845, -1.21920, 0.68153, 0.40050, 0.34665, -0.43003],
      [ 0.10144, 0.52368, -1.34468, 0.65813, 0.37303, 0.32435, -0.08357],
    ]) {
      P.add('turretCloth', nonUniformXform(sph(0.5, P.q ? 18 : 12), 0, 0, 0,
        0, yaw, 0, [w, h, d]), x, y, z);
    }
    // Exact 3D PCA envelopes for connected components 0, 1, 2, 4 and 5.
    // These packs are visibly pitched and rolled as well as yawed; treating
    // them as flat boxes made the rear station 107 mm too tall in side view.
    for (const [x, y, z, size, axisX, axisY] of [
      [-0.372476, 0.564372, -1.511923, [0.392042, 0.262308, 0.194759],
        [-0.972794, -0.231303, -0.013103], [-0.209713, 0.855135, 0.474093]],
      [ 0.252804, 0.680867, -1.422393, [0.391982, 0.262421, 0.195335],
        [-0.970368, 0.219579, -0.100849], [-0.013249, 0.368387, 0.929578]],
      [-0.697080, 0.724782, -1.274923, [0.327308, 0.325603, 0.179982],
        [0.825301, -0.115934, -0.552664], [0.487713, 0.639647, 0.594127]],
      [ 0.059771, 0.772353, -1.238791, [0.266679, 0.227067, 0.158234],
        [-0.726688, -0.151457, -0.670064], [0.679923, -0.297898, -0.670046]],
      [-0.286688, 0.742240, -1.334852, [0.266792, 0.226982, 0.158259],
        [-0.522162, 0.367820, 0.769451], [0.852712, 0.209174, 0.478673]],
    ] satisfies Array<[number, number, number, Vec3Tuple, Vec3Tuple, Vec3Tuple]>) {
      P.add('turretCloth', boxOnBasis(size, axisX, axisY), x, y, z);
    }
    // Five surveyed retaining bands cross those packs. Several source
    // components are duplicate front/back faces of the same physical strap;
    // use one shallow solid per band instead of stacking coincident geometry.
    for (const [x, y, z, size, axisX, axisY] of [
      [-0.298164, 0.682017, -1.199197, [0.590480, 0.140319, 0.023839],
        [-0.040522, 0.338707, 0.940019], [-0.213590, 0.916109, -0.339299]],
      [ 0.329340, 0.678940, -1.178247, [0.512282, 0.048514, 0.031253],
        [-0.121298, 0.389667, 0.912933], [0.744946, 0.643567, -0.175716]],
      [-0.459322, 0.693741, -1.133031, [0.546353, 0.059112, 0.052349],
        [-0.592820, -0.283346, -0.753843], [-0.460585, -0.648574, 0.605981]],
      [ 0.141117, 0.702991, -1.220663, [0.532128, 0.069869, 0.020701],
        [0.047150, -0.323593, -0.945021], [-0.306591, -0.905096, 0.294625]],
      [-0.686175, 0.709045, -1.048354, [0.515932, 0.093265, 0.023033],
        [-0.586069, -0.308844, -0.749092], [0.192812, -0.951108, 0.241283]],
    ] satisfies Array<[number, number, number, Vec3Tuple, Vec3Tuple, Vec3Tuple]>) {
      P.add('turretDark', boxOnBasis(size, axisX, axisY), x, y, z);
    }

  }

  // Object_11 also carries the Sheridan's asymmetric right-roof equipment
  // bank. Component isolation resolves three rising, rotated housings rather
  // than one generic loader hatch: their exact OBBs step inward from the
  // turret edge while remaining joined to the cast crown. Keep the user's
  // second crew station, but restore these source-defining housings around it
  // so the plan silhouette no longer loses 0.76 m at X~=1.32 m.
  for (const [x, y, z, w, h, d, yaw] of [
    [1.080583, 0.487309, -0.380627, 0.365801, 0.160670, 0.119058, -1.140015],
    [0.909676, 0.644724, -0.398660, 0.248498, 0.161220, 0.090406, -0.868573],
    [0.727630, 0.770214, -0.231409, 0.190234, 0.149060, 0.123163, -1.081799],
  ]) {
    P.addEquipment('turret', box(w, h, d), x, y, z, 0, yaw, 0);
  }
}

function addSheridanM81Gun(P: SheridanBuilderPort): void {
  const { box, cylZ, frustum } = KIT;
  // Exact connected-component reconstruction of the M81 gun assembly. Move
  // the marked front receiver out of the turret bucket and into gunMount in
  // gun-pivot coordinates (turret-local pivot Y=.44, Z=1.10). It now pitches
  // with the mantlet instead of remaining behind as a disconnected triangle.
  P.addGunExtra(frustum(
    0.49, 1.58, 1.39,
    0.45, 1.58, 1.40,
    0.20, 0.68,
  ), 0, -0.44, -1.10);
  // A recessed stationary seal remains inside the opening and is fully
  // overlapped by the articulated receiver at neutral and elevated poses.
  P.add('turretDark', box(0.70, 0.32, 0.026), 0, 0.44, 1.585);
  P.addGunExtra(forwardTrapezoidGunMask({
    rearHalfWidth: 0.515,
    rearHalfHeight: 0.265,
    frontHalfWidth: 0.485,
    frontHalfHeight: 0.110,
    rearZ: 0.18,
    frontZ: 0.86,
  }), 0.0038, 0.0186, 0);
  // The M81's articulated geometry continues through the turret to the
  // breech. Object_16 separates this hidden run into three nearly circular
  // connected islands and one rear trunnion plate. Omitting them made the
  // direct gun mask begin at the mantlet even though the reference assembly
  // reaches Z=0.539 m. Coordinates below are the measured world envelopes
  // translated into the production gun pivot frame (Y=1.90655, Z=1.10032).
  // The overlaps are intentional: they preserve one mechanically continuous
  // elevation assembly without copying any source topology.
  P.addGunExtra(nonUniformXform(cylZ(0.5, 0.0660, P.q ? 24 : 14), 0, 0, 0,
    0, 0, 0, [0.320, 0.434, 1]), 0.005, -0.0556, -0.5283);
  P.addGunExtra(cylZ(0.1530, 0.4577, P.q ? 24 : 14),
    0, 0.0072, -0.2468);
  P.addGunExtra(cylZ(0.1825, 0.4859, P.q ? 24 : 14, 0.1530),
    0, 0.0072, 0.2225);
  // gun-collar-fleet-280 (Main 2026-12-01, "judge what's drawn"): the run's four dark relief rings are gone; no census
  // camera (the gallery's fit distance, gun at -5/0/+10) saw any of them on the M551, the M551A1 TTS or the T49.
  // A thin, open recoil cage forms the remaining rear envelope. The source
  // component is a rectangular four-member frame (not a diagonal strut):
  // X=-0.221..-0.174, Y=1.437..2.013, Z=-0.094..0.639 m. Reconstructing the
  // void is important because a solid plate or diagonal reads as a different
  // gun mechanism in the direct side mask.
  const cageX = -0.1975;
  const cageY = -0.1818;
  const cageZ = -0.8278;
  const cageW = 0.047;
  const cageH = 0.576;
  const cageD = 0.733;
  for (const y of [cageY - cageH / 2, cageY + cageH / 2]) {
    P.addGunExtraDark(box(cageW, 0.022, cageD), cageX, y, cageZ);
  }
  for (const z of [cageZ - cageD / 2, cageZ + cageD / 2]) {
    P.addGunExtraDark(box(cageW, cageH, 0.022), cageX, cageY, z);
  }
  // The third connected recoil island is a stepped side plate, not another
  // rail. Its source envelope is X=-0.218..-0.192, Y=1.461..1.986 and
  // Z=-0.068..0.621 m. The seven-point course below is the measured exterior
  // silhouette translated into the M81 pivot frame; the open cage members
  // remain visible alongside it rather than being replaced by a solid box.
  P.addGunExtraDark(measuredGunSidePlate([
    [-1.1686, -0.4207],
    [-1.1492, -0.4454],
    [-0.4985, -0.4454],
    [-0.4791, -0.4207],
    [-0.4789,  0.0798],
    [-1.0681,  0.0798],
    [-1.1686,  0.0026],
  ], -0.2180, -0.1918), 0, 0, 0);
  // Upper recoil shield and coaxial sight housing. These disconnected source
  // islands are what form the characteristic step over the left side of the
  // mantlet; treating the main casting as a symmetric ellipsoid cannot make
  // this outline. Their envelopes are retained independently so the gun tree
  // reaches the measured Y=2.2675 m without making the entire mantlet taller.
  P.addGunExtra(box(0.288, 0.112, 0.3505),
    0.0037, 0.3046, 0.6536);
  P.addGunExtraDark(box(0.030, 0.103, 0.363),
    0.1626, 0.2050, 0.6600);
  P.addGunExtraDark(box(0.030, 0.103, 0.363),
    -0.1554, 0.2050, 0.6600);
  P.addGunExtraDark(cylZ(0.101, 0.012, P.q ? 18 : 12),
    -0.293, 0.0859, 0.7781);
  P.addGunExtra(box(0.113, 0.113, 0.163),
    -0.281, 0.0849, 0.8127);
  // Separate circular sealing face: source Z=1.703..1.743 m.
  P.addGunExtra(cylZ(0.1536, 0.0392, P.q ? 28 : 16), 0, 0.0072, 0.6229);
  // Inner sleeve, outer sleeve and terminal tube respectively.
  P.addGunExtra(cylZ(0.1290, 0.4862, P.q ? 28 : 16, 0.1536),
    0, 0.0072, 0.8470);
  P.addGunExtra(cylZ(0.1258, 0.6120, P.q ? 28 : 16, 0.1290),
    0, 0.0072, 1.4034);
  // CDX-62 (2026-10-17): the terminal tube carries the mouth, so it is the gun's own stock (recoil frame), not the
  // pitching mount: the muzzle-bore probe read its rim as gunMount, owned apart from the bore it frames. Same matte
  // scheme paint; at 0.45 m it is still too short to stroke (recoilHasTube needs 0.5 m), so nothing slides.
  P.add('gun', cylZ(0.0906, 0.4502, P.q ? 28 : 16, 0.1258),
    0, 0.0072, 1.8622);
  // Painted relief rings preserve the measured sleeve breaks without
  // drawing high-contrast black bands across the M81 barrel.
  for (const [z, r, depth] of [
    [0.6229, 0.1536, 0.018], [1.0937, 0.1472, 0.014],
    [1.7094, 0.1471, 0.014], [1.6371, 0.096, 0.020],
  ]) P.addGunExtra(cylZ(r, depth, P.q ? 24 : 14), 0, 0.0072, z);
  // gun-collar-fleet-280: the measured M81 run (sealing face, sleeves, terminal tube, relief rings and the rear
  // cylinders and dark rings above) is one tube 7.2 mm over the pivot, so its mouth and the fire anchor (rig_muzzle:
  // the flash and the round) sit on that axis too (tools/gun-collar-axis-census.mjs reads every round collar face the
  // bore passes through within 2 mm of it).
  P.muzzleAxisY = 0.0072;
  muzzleBore(P, { len: 2.09, r: 0.115, y: 0.0072 });
  P.gunG.userData.americanGunFinishReceipt = Object.freeze({
    decorativeBlackBands: 0,
    jacketBands: 'painted-relief',
    muzzleBoresDark: true,
    exposedWeaponsGunmetal: true,
  });
}

// Local datums surveyed on the bare casting at y=.30. Its asymmetric lower
// cheek slopes downward, so mirroring yaw alone leaves the ERA backs in air.
function addTtsLowerCheekEra(P: SheridanBuilderPort, side: number): void {
  const seats: Array<[Vec3Tuple, Vec3Tuple]> = side < 0 ? [
    [[-1.132968, .30, .50], [-.626218, -.774110, .092764]],
    [[-1.055044, .30, .70], [-.535274, -.801477, .266677]],
    [[-.940186, .30, .90], [-.468301, -.797564, .380245]],
    [[-.776529, .30, 1.10], [-.453838, -.802758, .386795]],
  ] : [
    [[1.138481, .30, .50], [.607079, -.784943, .123776]],
    [[1.059049, .30, .70], [.563415, -.772294, .293473]],
    [[.935269, .30, .90], [.470986, -.792379, .387695]],
    [[.761169, .30, 1.10], [.359195, -.818635, .448126]],
  ];
  const frames = seats.map(([point, normal]) => ({point, frame: armorSurfaceFrame(normal)}));
  // Individual steel feet bridge the curved casting; no broad armor slab
  // spans the gun opening. The carrier embeds 35 mm and the cassette 12 mm.
  for (const {point, frame} of frames) {
    const center = pointOnArmorFrame(point, frame, 0, 0, .015);
    P.addEquipment('turret', boxOnBasis([.14, .09, .10],
      frame.alongAxis.toArray(), frame.acrossAxis.toArray()), ...center.toArray());
  }
  const [, py, pz] = P.spec.armor.turretPivot;
  P.eraCluster(`sheridan_turret_era_${side > 0 ? 'R' : 'L'}`, put => {
    for (const {point, frame} of frames) {
      const center = pointOnArmorFrame(point, frame, 0, 0, .065 + .0252 - .012);
      put(center.x, center.y + py, center.z + pz,
        frame.euler.x, frame.euler.y, frame.euler.z, .82, 1.34, .72);
    }
  }, true);
}

function addSheridanTurretProtection(P: SheridanBuilderPort, era = true): void {
  const { box } = KIT;
  // Turret cheek ERA follows the cast tangent, with attachment rails buried
  // into the shell rather than suspended in front of it.
  for (const side of [-1, 1]) {
    const suffix = side > 0 ? 'R' : 'L';
    // Object_10 resolves into two independent 35 mm-high diagonal carrier
    // rails on each cheek. Preserve their measured centers, projected lengths
    // and (critically) inward-facing yaw. The former single rail used the
    // opposite yaw, placing its outer end ~0.58 m aft of the reference and
    // dominating the plan-view curve error at X=1.32..1.39 m.
    P.add('turretDetail', box(0.035, 0.0354, 0.846),
      side * 1.09340, 0.38575, 1.12983, 0, -side * 0.690, 0);
    P.add('turretDetail', box(0.035, 0.0354, 0.656),
      side * 0.98142, 0.18222, 0.97406, 0, -side * 0.620, 0);
    if (P.spec.id === 'm551a1_tts') {
      addTtsLowerCheekEra(P, side);
      continue;
    }
    if (!era) continue;
    P.eraCluster(`sheridan_turret_era_${suffix}`, (put) => {
      // Custom applique sits on the lower cast cheek. The previous pass
      // accidentally treated the Object_10 smoke-tube envelopes as ERA
      // cassettes, producing four large square blocks exactly where the
      // launchers belong. Preserve layered/damageable ERA, but keep it below
      // the surveyed launcher bank and tangent to the armor course.
      for (const [x, y, z, yaw] of [
        [1.184, 1.594, 0.660, 0.43],
        [1.120, 1.615, 0.840, 0.63],
        [1.035, 1.636, 1.012, 0.86],
        [0.918, 1.657, 1.166, 1.13],
      ]) put(side * x, y, z, 0, side * yaw, 0, 0.82, 1.34, 0.72);
    }, true);
  }
}

function addSheridanCommanderStation(
  P: SheridanBuilderPort,
  station: SheridanRoofStation,
  isTts: boolean,
): void {
  const { box, cylX, cylY, torus } = KIT;
  // The commander station is not the same small ring as the loader's. Its
  // independently measured lower collar, upper bearing, vision blocks, open
  // annular lid, and hinges remain separate connected mechanical courses.
  P.addCupola('turret', nonUniformXform(
    cylY(0.408, 0.408, 0.15605, P.q ? 26 : 18),
    0, 0, 0, 0, 0, 0, [1, 1, 0.9985]),
    station.x, 0.79752, station.z);
  P.addCupola('turret', nonUniformXform(
    cylY(0.43, 0.556, 0.09530, P.q ? 26 : 18),
    0, 0, 0, 0, 0, 0, [1, 1, 0.9604]),
    station.x, 0.85347, station.z);
  for (let index = 0; index < 8; index++) {
    const angle = index * Math.PI / 4;
    const radius = 0.405;
    const x = station.x + Math.sin(angle) * radius;
    const z = station.z + Math.cos(angle) * radius;
    P.add('turretDark', box(0.145, 0.082, 0.070), x, 0.827, z, 0, angle, 0);
    P.add('turretGlass', box(0.104, 0.044, 0.014),
      x + Math.sin(angle) * 0.041, 0.832,
      z + Math.cos(angle) * 0.041, 0, angle, 0);
  }
  P.add('turretDark', torus(0.405, 0.018, P.q ? 24 : 16),
    station.x, 0.944, station.z);
  P.addHatch('turret', nonUniformXform(
    torus(0.270, 0.040, P.q ? 30 : 20),
    0, 0, 0, -0.410, 0, 0, [1, 1, 0.755]),
    -0.5002, 1.0114, 0.2745);
  P.add('turretDark', nonUniformXform(
    torus(0.238, 0.014, P.q ? 28 : 18),
    0, 0, 0, -0.410, 0, 0, [1, 1, 0.755]),
    -0.5002, 1.025, 0.2685);
  P.add('turretDark', cylinderOnAxis(
    [-0.5002, 1.0169, 0.2630], [0, 0.623, 0.782], 0.348, 0.009,
    P.q ? 14 : 10), 0, 0, 0);
  for (const x of [-0.676, -0.324]) {
    P.add('turretDark', cylX(0.038, 0.135, P.q ? 16 : 10),
      x, 0.952, 0.036);
    P.add('turretDetail', box(0.080, 0.100, 0.150),
      x, 0.980, 0.072, -0.30, 0, 0);
  }
  if (isTts) return;
  // VH.14 (coordinator ruling 2026-10-14: every drawn gun works): a working station (the commander's M2)
  const m2 = FITTINGS.americanM2({
    mats: P.mats,
    tone: 'dark',
    ammoSide: 1,
    barrelLength: 0.42,
    elev: 0,
    ring: { r: 0.235, stubs: 4 },
    seed: 551,
    working: true,
  });
  m2.name = 'm551CommanderM2';
  m2.position.set(-0.498, 0.965, 0.290);
  m2.userData.sourceVehicle = 'm551_sheridan';
  P.turretG.add(m2);
}

/**
 * The TTS roof M2's pedestal (turret frame): its base plate on the flat turret roof (y 0.804 m) right of the loader's
 * hatch, between the roof ERA rows and behind the right periscope, and the height of the gun's pintle socket on top.
 */
const TTS_ROOF_M2_PEDESTAL: readonly [number, number] = [0.645, 0.215];
const TTS_ROOF_M2_SOCKET_Y = 0.945;
const TTS_ROOF_Y = 0.804;

/**
 * 2026-10-10 (owner hotfix on production 211: "move the sheridan mg onto the roof instead of floating up there", with a
 * Tank Gallery markup of the flat turret roof, faces 420-431, anchor x 0.348 z 0.239): the shielded M2 that a0b6b3a64
 * activated on the commander's cupola, moved off the cupola on 2026-10-09 when the remote 30 mm came back there ("give the
 * tts its old machine gun back, except put the new machine gun you added on it somewhere else"), now stands on that roof on
 * a pedestal: a base plate bolted to the roof plate, a tapered post, and the gun's own pintle in the socket collar on top.
 * It replaces the pintle arm that reached out from the loader's hatch ring, which read as a gun floating over the roof.
 * The pedestal stands at the anchor's depth and as near it as the roof allows: the roof sight's window behind the
 * hatch looks forward through x 0.29-0.60 m at y 0.94-1.08 m, so the pedestal stands just right of that lane (x 0.645)
 * and its short post lifts the gun's receiver over it (every gun vertex inside the lane's width above 1.08 m); the gun's
 * left edge stays right of the 30 mm station's sight head (x 0.07); the hatches keep their discs and rings. Both the
 * 30 mm and this M2 are registered remote stations, but the roof-gun system drives one working station per vehicle
 * (guns[0] of the controls inventory). Since 2026-10-12 (owner order: "make the big roof autocannon on the m551 tts the
 * autocannon, not the tiny machine gun in front of the cupola") tools/vehicle-controls-inventory.mjs lists the heaviest
 * station first, so the 30 mm is the working gun and this M2 stays on its pedestal at rest.
 */
function addTtsRoofM2Station(P: SheridanBuilderPort): void {
  const { box, cylY } = KIT;
  const [x, z] = TTS_ROOF_M2_PEDESTAL;
  const y = TTS_ROOF_M2_SOCKET_Y;
  // base plate on the roof plate and its four bolt heads; two welded fins brace the tapered post; the socket collar the
  // gun's pintle sits in
  const plateTop = TTS_ROOF_Y + 0.014;
  P.add('turretDetail', box(0.085, 0.014, 0.080), x, TTS_ROOF_Y + 0.007, z);
  for (const [dx, dz] of [[-0.032, -0.029], [0.032, -0.029], [-0.032, 0.029], [0.032, 0.029]] as const) {
    P.add('turretDark', cylY(0.0065, 0.0065, 0.008, P.q ? 8 : 6), x + dx, plateTop + 0.004, z + dz);
  }
  P.add('turretDetail', box(0.010, 0.046, 0.074), x, plateTop + 0.023, z);
  P.add('turretDetail', box(0.074, 0.046, 0.010), x, plateTop + 0.023, z);
  const collarBottom = y - 0.024;
  P.add('turretDark', cylY(0.034, 0.042, collarBottom - plateTop, P.q ? 14 : 10), x, (collarBottom + plateTop) / 2, z);
  P.add('turretDark', cylY(0.047, 0.047, 0.024, P.q ? 16 : 12), x, y - 0.012, z);
  const m2 = FITTINGS.americanM2({
    mats: P.mats,
    tone: 'dark',
    ammoSide: 1,
    barrelLength: 0.42,
    elev: 0,
    seed: 551,
    shield: true,
  });
  m2.position.set(x, y, z);
  m2.userData.sourceVehicle = 'm551_sheridan';
  // The station turns on the pedestal and pitches at the gun's receiver, firing along its barrel.
  m2.updateMatrixWorld(true);
  const gunBox = new THREE.Box3().setFromObject(m2.getObjectByName('americanM2HBBody') ?? m2);
  const axisY = (gunBox.min.y + gunBox.max.y) / 2;
  const gunStation = beginAuxiliaryStation(P, { name: 'm551a1TtsRoofM2', caliberMm: 12.7,
    yaw: [x, y, z], pivot: [x, axisY, z], muzzle: [x, axisY, gunBox.max.z] });
  // one physical gun is one weapon fitting: the station root carries it
  delete m2.userData.fittingRoot;
  delete m2.userData.fitting;
  delete m2.userData.fittingExact;
  const stock = new THREE.Group();
  stock.add(m2);
  gunStation.attachPitch(stock);
  // VH.02 (2026-10-14): the M2 fires as the second station; its traverse stays clear of the right-hand antenna mast
  // and of the 30 mm station and its barrel (tools/roof-station-arcs.mjs: clear -58..14° level to full elevation, the
  // full 0.18 rad depression throughout; 2° margin each side).
  gunStation.root.userData.yawArc = [-0.9774, 0.2094];
}

function addSheridanLoaderStation(
  P: SheridanBuilderPort,
  station: SheridanRoofStation,
  isTts = false,
): void {
  const { box, cylY, torus } = KIT;
  P.addHatch('turret', nonUniformXform(
    cylY(0.225, 0.225, 0.02475, P.q ? 24 : 16),
    0, 0, 0, 0, 0, 0, [1, 1, 1.271]),
    station.x, 0.75926, station.z);
  P.add('turretDark', nonUniformXform(
    torus(0.205, 0.010, P.q ? 24 : 16),
    0, 0, 0, 0, 0, 0, [1, 1, 1.271]),
    station.x, 0.7720, station.z);
  if (isTts) {
    addTtsRoofM2Station(P);
    return;
  }
  const mg = FITTINGS.pintleMG({
    mats: P.mats,
    cls: station.mg,
    scale: station.scale,
    tone: 'dark',
    ammoSlot: 'dark',
    machineGunFinish: 'gunmetal',
    elev: 0.035,
    ammo: station.ammo,
    ring: { r: 0.21, stubs: 3 },
    seed: 552,
    // VH.14: the requested loader's gun (the M60 crews fitted at the loader's hatch) is a working station
    working: true, ridingCradle: true,
  });
  mg.name = 'm551LoaderMg';
  mg.scale.set(0.92, 0.72, 0.92);
  mg.position.set(station.x, 0.805, station.z + 0.13);
  P.turretG.add(mg);
  // Seat the loader weapon on a connected stepped pintle rather than leaving
  // the fitting as an isolated silhouette island during traverse.
  P.add('turretDark', cylY(0.030, 0.038, 0.205, P.q ? 14 : 10),
    station.x, 0.850, station.z + 0.030);
  P.add('turretDark', box(0.060, 0.050, 0.245),
    station.x, 0.922, station.z + 0.105, -0.66, 0, 0);
}

function addSheridanRoofStations(P: SheridanBuilderPort, isTts: boolean): void {
  const { periscope } = KIT;
  const commander: SheridanRoofStation = {
    x: -0.50, z: -0.247, mg: 'm2', scale: 1.10, ammo: true,
  };
  // Object_10 components 3/8 define the flush second station. Seat the
  // requested loader weapon on that measured oval without changing the roof.
  const loader: SheridanRoofStation = {
    x: 0.32622, z: -0.16774, mg: 'mag', scale: 0.72, ammo: false,
  };
  addSheridanCommanderStation(P, commander, isTts);
  addSheridanLoaderStation(P, loader, isTts);
  for (const [x, z, yaw] of [[0.18, 0.64, 0], [0.56, 0.32, -0.20], [-0.58, 0.30, 0.20]]) {
    // The cast crown at these stations is Y=0.772 m. The previous 0.960 m
    // center left a 153 mm air gap below every optic; at 90° traverse their
    // combined glass slits became a separate connected-component island.
    // Bury the 70 mm housings 17 mm into the measured roof so the optics are
    // mechanically seated while retaining a visible glass face.
    periscope(P, 'turretDetail', x, 0.790, z, yaw);
  }
}

function addSheridanSmokeAndAntenna(P: SheridanBuilderPort): void {
  const { cylY } = KIT;
  // Exact Object_10 smoke-bank centerlines. Each body, collar and dark bore
  // uses the same surveyed 3D axis, eliminating the generic fitting's fan
  // angle errors and making all eight tubes terminate on one coherent arc.
  const smokeTubes: Array<[
    number, number, number, number, number, number, number,
  ]> = [
    [-0.849710, 1.808775, 1.261650, -0.032641, 0.635442, 0.771458, 0.339435],
    [-0.963521, 1.804380, 1.141501, -0.260660, 0.667405, 0.697586, 0.338749],
    [-1.061774, 1.801967, 1.010892, -0.459412, 0.686395, 0.563740, 0.338962],
    [-1.144252, 1.801373, 0.870882, -0.613620, 0.692011, 0.380251, 0.339367],
    [0.849709, 1.808744, 1.261620, 0.032697, 0.635444, 0.771455, 0.339327],
    [0.963569, 1.804504, 1.141633, 0.260676, 0.667407, 0.697579, 0.339149],
    [1.061882, 1.802127, 1.011027, 0.459448, 0.686381, 0.563727, 0.339467],
    [1.144184, 1.801301, 0.870843, 0.613621, 0.692013, 0.380246, 0.339135],
  ];
  for (const [x, worldY, z, ax, ay, az, length] of smokeTubes) {
    const axis: Vec3Tuple = [ax, ay, az];
    const center: Vec3Tuple = [x, worldY - 1.466, z];
    P.add('turretDetail', markSmokeTube(cylinderOnAxis(center, axis, length, 0.036,
      P.q ? 18 : 12), axis), 0, 0, 0);
    const muzzle: Vec3Tuple = [
      center[0] + ax * (length * 0.5 + 0.006),
      center[1] + ay * (length * 0.5 + 0.006),
      center[2] + az * (length * 0.5 + 0.006),
    ];
    P.add('turretDetail', cylinderOnAxis(muzzle, axis, 0.030, 0.045,
      P.q ? 18 : 12), 0, 0, 0);
    const bore: Vec3Tuple = [
      muzzle[0] + ax * 0.018,
      muzzle[1] + ay * 0.018,
      muzzle[2] + az * 0.018,
    ];
    P.add('turretDark', cylinderOnAxis(bore, axis, 0.010, 0.026,
      P.q ? 16 : 10), 0, 0, 0);
    // A short foot from each lower endpoint into the diagonal carrier makes
    // the complete array mechanically continuous with the turret cheek.
    const foot: Vec3Tuple = [
      center[0] - ax * (length * 0.5 - 0.010),
      center[1] - ay * (length * 0.5 - 0.010),
      center[2] - az * (length * 0.5 - 0.010),
    ];
    P.add('turretDark', cylinderOnAxis(foot, axis, 0.055, 0.043,
      P.q ? 16 : 10), 0, 0, 0);
    // 2026-10-19 (owner float sweep): the whole cheek bank (ERA, carrier rails, tubes and feet) stood 40 mm off the
    // cast cheek; a strut from the aft tube's foot up into the cheek (its nearest point, turret-local) carries it
    if (Math.abs(x) > 1.1 && P.spec.id !== 'm551a1_tts') {
      const end: Vec3Tuple = [Math.sign(x) * 1.0108, 0.3093, 0.7984];
      const v: Vec3Tuple = [end[0] - foot[0], end[1] - foot[1], end[2] - foot[2]];
      P.add('turretDark', cylinderOnAxis([(foot[0] + end[0]) / 2, (foot[1] + end[1]) / 2, (foot[2] + end[2]) / 2],
        v, Math.hypot(v[0], v[1], v[2]) + 0.01, 0.018, P.q ? 12 : 8), 0, 0, 0);
    }
  }
  // Exact connected envelopes from source Object 14. The generic antenna
  // fitting used 120 mm square pedestal blocks and overran the source tips
  // by 12–14 cm. Rebuild the two asymmetric multi-stage mounts at their
  // measured diameters/heights and bridge each pedestal into the cast roof,
  // which also keeps the articulation-island gate honest at 90° traverse.
  const turretY = (worldY: number): number => worldY - 1.466;
  const antennaStages: AntennaStage[] = [
    { x: 0.29174, z: -0.59165, stages: [
      [2.2260, 2.3327, 0.0400, 'dark'],
      [2.3327, 2.4409, 0.0306, 'dark'],
      [2.4406, 2.4733, 0.0154, 'dark'],
      [2.4733, 4.5090, 0.0086, 'detail'],
    ] },
    { x: 0.82592, z: 0.69825, stages: [
      [2.2140, 2.2620, 0.0340, 'dark'],
      [2.2620, 2.7772, 0.0220, 'dark'],
      [2.7770, 4.5299, 0.0090, 'detail'],
    ] },
  ];
  // 2026-10-19 (owner float sweep): the right mount's base stood 81 mm over the roof (99 mm island); each mount is
  // seated on its nearest roof stock.
  for (const antenna of antennaStages) P.snapGroup('m551-antenna', () => {
    for (const [minY, maxY, radius, bucket] of antenna.stages) {
      P.add(bucket === 'detail' ? 'turretDetail' : 'turretDark',
        antennaPart(cylY(radius, radius, maxY - minY, P.q ? 14 : 10)),
        antenna.x, turretY((minY + maxY) * 0.5), antenna.z);
    }
  }, { reachM: 0.12 });
}

function finishSheridan(P: SheridanBuilderPort, isTts: boolean): void {
  const ttsReceipt = isTts ? buildSheridanTtsUpgrade(P) : null;

  // Keep both unit insignia and tactical numbers on clean, mirrored side
  // surfaces so neither the skirt ERA nor the asymmetric roof weapons can
  // hide the production marking seats.
  P.decal('hull', 'star', null, 0.28, [1.225, 1.08, -1.10], Math.PI / 2);
  P.decal('hull', 'star', null, 0.28, [-1.225, 1.08, -1.10], -Math.PI / 2);
  P.decal('turret', 'number', '551', 0.28, [1.20, 0.43, -0.36], Math.PI / 2);
  P.decal('turret', 'number', '551', 0.28, [-1.20, 0.43, -0.36], -Math.PI / 2);
  // The source envelope is 2.82 m across its track faces. Keep the long
  // 6.30 m hull untouched in Z, while compressing only the authored lateral
  // and vertical print frame to the published cross-section. This is applied
  // at both articulation roots so the gun/turret hierarchy remains coherent.
  P.hullG.scale.set(SHERIDAN_X_SCALE, SHERIDAN_Y_SCALE, 1);
  P.turretG.scale.set(1, 1, 1);
  P.topY = 0.96;

  if (P.geometryReceipt) {
    P.hullG.userData.sheridanReceipt = {
      roadWheelsPerSide: 5,
      missileOnly: true,
      layeredEraSectors: 5,
      roofMachineGuns: isTts ? 1 : 2,
      rearFuelDrums: isTts ? 0 : 2,
      fuelDrumSupportRails: isTts ? 0 : 3,
      rearFuelCenterZ: isTts ? null : SHERIDAN_REAR_FUEL_Z,
      backgroundTrackPanels: 0,
      endWheelScale: SHERIDAN_END_WHEEL_SCALE,
      returnRollersPerSide: SHERIDAN_RETURN_ROLLERS.length,
      returnRollerProfile: SHERIDAN_RETURN_ROLLERS.map(({ z, y, r }) => ({ z, y, r })),
      roadWheelFaceProfile: 'stepped-noncoplanar-v2',
      commanderAmmoBoxClosed: true,
      turretRoofClosed: true,
      mantletProfile: 'faceted-forward-trapezoid-integrated-m81',
      mantletSideTrapezoid: true,
      mantletForwardFace: true,
      mantletIntegratedReceiver: true,
      mantletFrontWidth: 0.97,
      mantletFrontHeight: 0.22,
      hullCreaseDeg: SHERIDAN_HULL_CREASE_DEG,
      turretCreaseDeg: SHERIDAN_TURRET_CREASE_DEG,
      ...(isTts ? { ttsUpgrade: ttsReceipt } : {}),
    };
  }
}

function buildSheridan(P: SheridanBuilderPort): void {
  const isTts = P.spec.id === 'm551a1_tts';
  addSheridanHull(P);
  addSheridanRunningGear(P);
  addSheridanHullProtectionAndFurniture(P, isTts);
  addSheridanTurretShellAndStowage(P);
  addSheridanM81Gun(P);
  addSheridanTurretProtection(P);
  addSheridanRoofStations(P, isTts);
  addSheridanSmokeAndAntenna(P);
  finishSheridan(P, isTts);
}

/** The M551's turret on another hull (release 265: the T49 seats it on the M41's ring, profiles/m41.ts; the owner
 *  2026-10-30): the cast shell, the M81 gun-launcher, the cheek rails, both roof stations, the smoke banks and the
 *  antennas, without the cheek ERA (the T49's armour carries no ERA sectors) or the rear stowage. */
export function buildSheridanTurret(P: SheridanBuilderPort): void {
  // (its rear canvas, rolls and packs left off: the c5 critics saw them float over the M41's lower engine deck)
  addSheridanTurretShellAndStowage(P, false);
  addSheridanM81Gun(P);
  addSheridanTurretProtection(P, false);
  addSheridanRoofStations(P, false);
  addSheridanSmokeAndAntenna(P);
}

export const SHERIDAN_PROFILES = Object.freeze({
  m551_sheridan: Object.freeze({ build: buildSheridan }),
  m551a1_tts: Object.freeze({ build: buildSheridan }),
}) satisfies VehicleProfileRecord;
