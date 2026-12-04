// seat-search-279 (282, Main's rulings 2026-12-03): a turret crew member's clearance from the turret's modules, measured on
// what the runtime hits on both sides: the crew's published hit shapes (spec.armor.crew[].shapes, the generated seats)
// against each module's published hit shapes (spec.armor.modules[].shapes), not the boxes round them. A box is the box
// round a posed body or a module's sketch and reaches past what either side holds (lvkv9040's radio operator: his
// station box 3 cm into the gun's box, his shapes 0.27 m off the gun's capsule). The fitter keeps the same rule
// (tools/crew-seat-fit.mjs CREW_MODULE_KEEP_M: the gun and a hull gun's mount by their shapes, the sketched modules
// settled off the crew's shapes). lvkv9040.selftest.mjs pins one tank with it and crewModuleClearance.selftest.mjs the
// fleet. Pure geometry over the spec's records.
import { CREW_MODULE_KEEP_M } from '../../tools/crew-seat-fit.mjs';

export { CREW_MODULE_KEEP_M };

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const clamp01 = (x) => Math.max(0, Math.min(1, x));

/** The distance between segments p1-q1 and p2-q2 (Ericson, Real-Time Collision Detection 5.1.9). */
function segmentDistance(p1, q1, p2, q2) {
  const d1 = sub(q1, p1), d2 = sub(q2, p2), r = sub(p1, p2);
  const a = dot(d1, d1), e = dot(d2, d2), f = dot(d2, r);
  let s, t;
  if (a <= 1e-12 && e <= 1e-12) return Math.sqrt(dot(r, r));
  if (a <= 1e-12) { s = 0; t = clamp01(f / e); } else {
    const c = dot(d1, r);
    if (e <= 1e-12) { t = 0; s = clamp01(-c / a); } else {
      const b = dot(d1, d2), denominator = a * e - b * b;
      s = denominator > 1e-12 ? clamp01((b * f - c * e) / denominator) : 0;
      t = (b * s + f) / e;
      if (t < 0) { t = 0; s = clamp01(-c / a); } else if (t > 1) { t = 1; s = clamp01((b - c) / a); }
    }
  }
  const gap = sub(p1.map((v, k) => v + d1[k] * s), p2.map((v, k) => v + d2[k] * t));
  return Math.sqrt(dot(gap, gap));
}

// a unit sphere every 7.5 deg (chord sag under 1.5 mm at the fleet's radii) and a coarser one for two sampled shapes
const sphere = (n) => {
  const out = [];
  for (let i = 0; i <= n; i++) {
    const theta = Math.PI * i / n, ring = i === 0 || i === n ? 1 : 2 * n;
    for (let j = 0; j < ring; j++) { const phi = 2 * Math.PI * j / ring; out.push([Math.sin(theta) * Math.cos(phi), Math.cos(theta), Math.sin(theta) * Math.sin(phi)]); }
  }
  return out;
};
const FINE = sphere(24), COARSE = sphere(12);

const radialAxes = (axis) => [0, 1, 2].filter((k) => k !== axis);
/** Surface samples of an ellipsoid or an elliptic cylinder (its side every 7.5 deg along 24 rings, and its two caps). */
function surface(shape, fine) {
  if (shape.kind === 'ellipsoid') return (fine ? FINE : COARSE).map((u) => shape.center.map((c, k) => c + shape.radii[k] * u[k]));
  const [i, j] = radialAxes(shape.axis), out = [];
  const steps = fine ? 48 : 24, rings = fine ? 24 : 12;
  for (let ring = 0; ring <= rings; ring++) {
    const along = -shape.halfLength + 2 * shape.halfLength * ring / rings;
    for (let step = 0; step < steps; step++) {
      for (const scale of ring === 0 || ring === rings ? [0, 0.5, 1] : [1]) {
        const angle = 2 * Math.PI * step / steps, p = shape.center.slice();
        p[shape.axis] += along; p[i] += shape.radii[0] * scale * Math.cos(angle); p[j] += shape.radii[1] * scale * Math.sin(angle);
        out.push(p);
      }
    }
  }
  return out;
}
function inside(shape, p) {
  if (shape.kind === 'ellipsoid') return [0, 1, 2].reduce((sum, k) => sum + ((p[k] - shape.center[k]) / shape.radii[k]) ** 2, 0) <= 1;
  if (shape.kind === 'ellipticCylinder') {
    const [i, j] = radialAxes(shape.axis);
    return Math.abs(p[shape.axis] - shape.center[shape.axis]) <= shape.halfLength
      && ((p[i] - shape.center[i]) / shape.radii[0]) ** 2 + ((p[j] - shape.center[j]) / shape.radii[1]) ** 2 <= 1;
  }
  return segmentDistance(p, p, shape.a, shape.b) <= shape.radius;
}
const centreOf = (shape) => (shape.kind === 'capsule' ? shape.a.map((v, k) => (v + shape.b[k]) / 2) : shape.center);

/**
 * The gap (m) between two hit shapes; under 0 where they meet (a sampled pair that meets reports -0.001). Two capsules:
 * exact. A capsule and a sampled shape: the least over the sampled surface of its distance to the capsule. Two sampled
 * shapes: the least distance between their (coarser) samples.
 */
export function shapeGap(a, b) {
  if (a.kind === 'capsule' && b.kind === 'capsule') return segmentDistance(a.a, a.b, b.a, b.b) - a.radius - b.radius;
  if (b.kind === 'capsule') [a, b] = [b, a];
  if (a.kind === 'capsule') {
    const points = surface(b, true);
    if (inside(b, a.a) || inside(b, a.b) || points.some((p) => inside(a, p))) return -0.001;
    let gap = Infinity;
    for (const p of points) gap = Math.min(gap, segmentDistance(p, p, a.a, a.b) - a.radius);
    return gap;
  }
  const pa = surface(a, false), pb = surface(b, false);
  if (inside(b, centreOf(a)) || inside(a, centreOf(b)) || pa.some((p) => inside(b, p)) || pb.some((p) => inside(a, p))) return -0.001;
  let gap = Infinity;
  for (const p of pa) for (const q of pb) gap = Math.min(gap, Math.hypot(...sub(p, q)));
  return gap;
}

function bounds(shape) {
  if (shape.kind === 'capsule') {
    return { min: [0, 1, 2].map((k) => Math.min(shape.a[k], shape.b[k]) - shape.radius), max: [0, 1, 2].map((k) => Math.max(shape.a[k], shape.b[k]) + shape.radius) };
  }
  const half = shape.kind === 'ellipsoid' ? shape.radii
    : [0, 1, 2].map((k) => (k === shape.axis ? shape.halfLength : shape.radii[radialAxes(shape.axis).indexOf(k)]));
  return { min: shape.center.map((v, k) => v - half[k]), max: shape.center.map((v, k) => v + half[k]) };
}
const boundsGap = (a, b) => Math.hypot(...[0, 1, 2].map((k) => Math.max(a.min[k] - b.max[k], 0, b.min[k] - a.max[k])));

const KINDS = new Set(['capsule', 'ellipsoid', 'ellipticCylinder']);
/** The turret's modules the clause reads: every turret-local module the spec carries hit shapes for, not an external one. */
export const turretModulesOf = (spec) => (spec.armor?.modules || []).filter((m) => m.turretLocal && m.external !== true);
export const turretCrewOf = (spec) => (spec.armor?.crew || []).filter((c) => c.turretLocal);
// (internalPlacement.selftest.mjs's exception: a crew member at the drawn sight he uses)
const exempt = (crew, module) => crew === 'gunner' && module === 'optics';

/**
 * Every (turret crew member, turret module) pair of one spec with its gap: the least over the crew's hit shapes and the
 * module's. A shape pair whose bounding boxes are CREW_MODULE_KEEP_M or more apart is clear and not measured (`gap` is
 * then that lower bound). `crew` / `modules` override the records (the planted controls). Throws on a shape kind it
 * cannot measure, so none is passed over.
 */
export function crewModuleGaps(spec, { crew = turretCrewOf(spec), modules = turretModulesOf(spec) } = {}) {
  const out = [];
  for (const c of crew) {
    const crewShapes = (c.shapes || []).map((shape) => ({ shape, box: bounds(shape) }));
    for (const m of modules) {
      if (exempt(c.crew, m.module)) continue;
      let gap = Infinity;
      for (const shape of m.shapes || []) {
        if (!KINDS.has(shape.kind)) throw new Error(`crewModuleGaps: ${spec.id} ${m.module}: no gap for a ${shape.kind} hit shape`);
        const box = bounds(shape);
        for (const entry of crewShapes) {
          if (!KINDS.has(entry.shape.kind)) throw new Error(`crewModuleGaps: ${spec.id} ${c.crew}: no gap for a ${entry.shape.kind} hit shape`);
          const lower = boundsGap(entry.box, box);
          gap = Math.min(gap, lower >= CREW_MODULE_KEEP_M ? lower : shapeGap(entry.shape, shape));
        }
      }
      out.push({ crew: c.crew, module: m.module, gap, crewShapes: crewShapes.length, moduleShapes: (m.shapes || []).length });
    }
  }
  return out;
}
