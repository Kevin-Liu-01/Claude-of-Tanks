// Small machined and plate stock for weapon stations (roof-guns-292): turned parts, bevelled plates, cut plates and bolt
// heads, cheaper than the rounded KIT.box where a station needs many of them. A leaf: kit.ts and the station builders
// both draw from it.
import * as THREE from 'three';
import { xform } from '../factoryGeometry.ts';
import { sectionSolid } from './sectionSolid.ts';

export type RZ = readonly [radius: number, z: number];
export type XY = readonly [x: number, y: number];

/** A turned part along +Z from its outline (radius, z), rear to front: smooth round the axis, crisp at every step.
 *  `flat` gives each side its own face (a hexagon head, an eight-sided pedestal). */
export function turned(outline: readonly RZ[], segments: number, flat = false): THREE.BufferGeometry {
  const position: number[] = [], normal: number[] = [];
  const phase = flat ? Math.PI / segments : 0;
  for (let i = 0; i + 1 < outline.length; i++) {
    const [r0, z0] = outline[i]!, [r1, z1] = outline[i + 1]!, length = Math.hypot(r1 - r0, z1 - z0);
    if (length < 1e-6) continue;
    const radial = (z1 - z0) / length, axial = (r0 - r1) / length;
    for (let s = 0; s < segments; s++) {
      const a = phase + s / segments * Math.PI * 2, b = phase + (s + 1) / segments * Math.PI * 2, m = (a + b) / 2;
      const put = (r: number, z: number, angle: number): void => {
        position.push(r * Math.cos(angle), r * Math.sin(angle), z);
        const n = flat ? m : angle;
        normal.push(radial * Math.cos(n), radial * Math.sin(n), axial);
      };
      if (r0 > 0) { put(r0, z0, a); put(r0, z0, b); put(r1, z1, b); }
      if (r1 > 0) { put(r0, z0, a); put(r1, z1, b); put(r1, z1, a); }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(position.length / 3 * 2), 2));
  return geometry;
}
export const turnedX = (outline: readonly RZ[], segments: number, flat = false): THREE.BufferGeometry =>
  xform(turned(outline, segments, flat), 0, 0, 0, 0, Math.PI / 2);
export const turnedY = (outline: readonly RZ[], segments: number, flat = false): THREE.BufferGeometry =>
  xform(turned(outline, segments, flat), 0, 0, 0, -Math.PI / 2);

/** An armour plate or case with every edge bevelled: `c` across the long edges, `e` at its two z ends. */
export function bevelled(w: number, h: number, d: number, c: number, e = c): THREE.BufferGeometry {
  // a thin plate's two bevels never meet in its middle
  const fit = Math.min(1, Math.min(w, h) * .45 / (c + e));
  c *= fit; e *= fit;
  const ring = (inset: number): XY[] => {
    const x = w / 2 - inset, y = h / 2 - inset, k = c;
    return [[-x + k, -y], [x - k, -y], [x, -y + k], [x, y - k], [x - k, y], [-x + k, y], [-x, y - k], [-x, -y + k]];
  };
  return sectionSolid([{ z: -d / 2, ring: ring(e) }, { z: -d / 2 + e, ring: ring(0) },
    { z: d / 2 - e, ring: ring(0) }, { z: d / 2, ring: ring(e) }]);
}

/** A flat plate `t` thick from its outline in its own plane, standing on z -t to 0 (the outer face at 0), edges broken by
 *  `c` on both faces. */
function plateSolid(outline: readonly XY[], t: number, c: number): THREE.BufferGeometry {
  let ring: XY[] = [...outline];
  const area = ring.reduce((sum, [x, y], i) => { const [u, v] = ring[(i + 1) % ring.length]!; return sum + x * v - u * y; }, 0);
  if (area < 0) ring = ring.reverse();
  const inset = ring.map(([x, y], i): XY => {
    const [px, py] = ring[(i + ring.length - 1) % ring.length]!, [nx, ny] = ring[(i + 1) % ring.length]!;
    const la = Math.hypot(x - px, y - py), lb = Math.hypot(nx - x, ny - y);
    const ax = -(y - py) / la, ay = (x - px) / la, bx = -(ny - y) / lb, by = (nx - x) / lb;
    const k = c / Math.max(.35, 1 + ax * bx + ay * by);
    return [x + (ax + bx) * k, y + (ay + by) * k];
  });
  return c > 0
    ? sectionSolid([{ z: -t, ring: inset }, { z: -t + c, ring }, { z: -c, ring }, { z: 0, ring: inset }])
    : sectionSolid([{ z: -t, ring }, { z: 0, ring }]);
}

/** A flat plate cut to an outline given as (z, y) and standing across the station, `t` thick along x, edges broken by `c`. */
export function cutPlate(outline: readonly XY[], t: number, c = 0): THREE.BufferGeometry {
  // the solid is lofted along its own z and turned to x, so its x is the station's -z
  return xform(xform(plateSolid(outline.map(([z, y]): XY => [-z, y]), t, c), 0, 0, t / 2), 0, 0, 0, 0, Math.PI / 2);
}

export type XYZ = readonly [x: number, y: number, z: number];
/** The frame of a flat face through `points`, its normal turned away from `from`. */
function faceFrame(points: readonly XYZ[], from: XYZ): { matrix: THREE.Matrix4; local: XY[] } {
  const p = points.map((q) => new THREE.Vector3(...q)), o = p[0]!;
  const u = p[1]!.clone().sub(o).normalize(), n = u.clone().cross(p[2]!.clone().sub(p[1]!)).normalize();
  if (n.dot(o.clone().sub(new THREE.Vector3(...from))) < 0) n.negate();
  const v = n.clone().cross(u), matrix = new THREE.Matrix4().makeBasis(u, v, n).setPosition(o);
  return { matrix, local: p.map((q): XY => { const d = q.clone().sub(o); return [d.dot(u), d.dot(v)]; }) };
}
/** An armour plate whose outer face runs through `points` (a flat outline in the station's frame), `t` thick towards
 *  `from`, its edges broken by `c`. */
export function facePlate(points: readonly XYZ[], t: number, c = 0, from: XYZ = [0, 0, 0]): THREE.BufferGeometry {
  const { matrix, local } = faceFrame(points, from);
  return plateSolid(local, t, c).applyMatrix4(matrix);
}
/** Bolt heads `inset` in from the corners of a face plate (and on the middle of any edge longer than `span`). */
export function faceBolts(points: readonly XYZ[], inset: number, r = .007, h = .006, from: XYZ = [0, 0, 0], span = Infinity): THREE.BufferGeometry[] {
  const { matrix, local } = faceFrame(points, from), n = local.length;
  const cx = local.reduce((s, [x]) => s + x, 0) / n, cy = local.reduce((s, [, y]) => s + y, 0) / n;
  const pull = ([x, y]: XY, by: number): XY => { const d = Math.hypot(cx - x, cy - y), k = Math.min(.45, by / d); return [x + (cx - x) * k, y + (cy - y) * k]; };
  const at: XY[] = local.map((q) => pull(q, inset * Math.SQRT2));
  local.forEach(([x, y], i) => { const [u, v] = local[(i + 1) % n]!; if (Math.hypot(u - x, v - y) > span) at.push(pull([(x + u) / 2, (y + v) / 2], inset)); });
  return at.map(([x, y]) => boltHead('z+', r, h).applyMatrix4(matrix.clone().multiply(new THREE.Matrix4().makeTranslation(x, y, 0))));
}

export type Facing = 'x+' | 'x-' | 'y+' | 'z+' | 'z-';
/** A hexagon bolt head standing on a face, its foot 1.5 mm in it. */
export function boltHead(facing: Facing, r = .008, h = .007): THREE.BufferGeometry {
  const ry = facing === 'x+' ? Math.PI / 2 : facing === 'x-' ? -Math.PI / 2 : facing === 'z-' ? Math.PI : 0;
  const head = xform(turned([[r, -.0015], [r * .94, h], [0, h]], 6, true), 0, 0, 0, facing === 'y+' ? -Math.PI / 2 : 0, ry);
  // the low tier leaves bolt heads off (stationSlots.ts stationSink)
  head.userData.fastener = true;
  return head;
}
