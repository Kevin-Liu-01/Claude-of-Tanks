// seat-search-279 (282, Main's ruling 2026-12-03): the hit shapes the seat fitter (tools/crew-seat-fit.mjs) seats its crew
// clear of, the gun's capsule and a hull gun's elliptic-cylinder mount, as columns: a body point at (x, z) lies outside
// the shape's vertical chord there; and (282) how deep a body reaches into those chords, the depth the fitter ranks a seat
// that may ignore the gun by. Pure numbers; tools/crew-seat-chord.selftest.mjs checks the chord against a point test.

/**
 * (282) The vertical chord of a hit shape grown by `pad` through (x, z): [lo, hi], or null where the line misses it. A
 * capsule is its two end spheres and the cylinder between (the line meets the convex capsule in one interval, the hull
 * of the three); an ellipsoid or an elliptic cylinder grows by `pad` along its axes.
 */
export function shapeChord(shape, x, z, pad = 0) {
  if (shape.kind === 'ellipsoid') {
    const s = ((x - shape.center[0]) / (shape.radii[0] + pad)) ** 2 + ((z - shape.center[2]) / (shape.radii[2] + pad)) ** 2;
    if (s >= 1) return null;
    const h = (shape.radii[1] + pad) * Math.sqrt(1 - s);
    return [shape.center[1] - h, shape.center[1] + h];
  }
  if (shape.kind === 'ellipticCylinder') {
    const [cx, cy, cz] = shape.center, length = shape.halfLength + pad;
    const [r0, r1] = shape.radii.map((value) => value + pad);
    if (shape.axis === 1) {
      return ((x - cx) / r0) ** 2 + ((z - cz) / r1) ** 2 < 1 ? [cy - length, cy + length] : null;
    }
    // a lying cylinder: its length along x (radii y, z) or z (radii x, y)
    const [along, across, acrossR] = shape.axis === 0 ? [x - cx, z - cz, r1] : [z - cz, x - cx, r0];
    const heightR = shape.axis === 0 ? r0 : r1;
    if (Math.abs(along) > length || Math.abs(across) >= acrossR) return null;
    const h = heightR * Math.sqrt(1 - (across / acrossR) ** 2);
    return [cy - h, cy + h];
  }
  if (shape.kind !== 'capsule') throw new Error(`crew-seat-fit: no chord for a ${shape.kind} hit shape`);
  const r = shape.radius + pad;
  let lo = Infinity, hi = -Infinity;
  for (const end of [shape.a, shape.b]) {
    const q = r * r - (x - end[0]) ** 2 - (z - end[2]) ** 2;
    if (q > 0) { const h = Math.sqrt(q); lo = Math.min(lo, end[1] - h); hi = Math.max(hi, end[1] + h); }
  }
  const d = [shape.b[0] - shape.a[0], shape.b[1] - shape.a[1], shape.b[2] - shape.a[2]];
  const dd = d[0] * d[0] + d[1] * d[1] + d[2] * d[2];
  if (dd > 1e-12) {
    // P(y) - a = w + y·ŷ; within r of the axis where |(w + y·ŷ) × d|² <= r²·|d|², on the segment where (P - a)·d in [0, |d|²]
    const w = [x - shape.a[0], -shape.a[1], z - shape.a[2]];
    const u = [w[1] * d[2] - w[2] * d[1], w[2] * d[0] - w[0] * d[2], w[0] * d[1] - w[1] * d[0]];
    const v = [d[2], 0, -d[0]];
    const qa = v[0] * v[0] + v[2] * v[2], qb = 2 * (u[0] * v[0] + u[2] * v[2]), qc = u[0] * u[0] + u[1] * u[1] + u[2] * u[2] - r * r * dd;
    let range = null;
    if (qa < 1e-12) range = qc <= 0 ? [-Infinity, Infinity] : null;
    else {
      const disc = qb * qb - 4 * qa * qc;
      if (disc >= 0) { const root = Math.sqrt(disc); range = [(-qb - root) / (2 * qa), (-qb + root) / (2 * qa)]; }
    }
    const along = w[0] * d[0] + w[1] * d[1] + w[2] * d[2];
    if (range && Math.abs(d[1]) < 1e-12) { if (along < 0 || along > dd) range = null; }
    else if (range) {
      const t0 = -along / d[1], t1 = (dd - along) / d[1];
      range = [Math.max(range[0], Math.min(t0, t1)), Math.min(range[1], Math.max(t0, t1))];
    }
    if (range && range[0] <= range[1]) { lo = Math.min(lo, range[0]); hi = Math.max(hi, range[1]); }
  }
  return lo <= hi ? [lo, hi] : null;
}

export const shiftShape = (shape, shift) => (shape.kind === 'capsule'
  ? { ...shape, a: shape.a.map((value, axis) => value + shift[axis]), b: shape.b.map((value, axis) => value + shift[axis]) }
  : { ...shape, center: shape.center.map((value, axis) => value + shift[axis]) });

/** A hit shape's bounding box grown by `pad`. */
export function shapeBounds(shape, pad) {
  if (shape.kind === 'capsule') {
    return {
      min: [0, 1, 2].map((axis) => Math.min(shape.a[axis], shape.b[axis]) - shape.radius - pad),
      max: [0, 1, 2].map((axis) => Math.max(shape.a[axis], shape.b[axis]) + shape.radius + pad),
    };
  }
  const half = shape.kind === 'ellipsoid' ? shape.radii
    : [0, 1, 2].map((axis) => (axis === shape.axis ? shape.halfLength : shape.radii[[0, 1, 2].filter((k) => k !== shape.axis).indexOf(axis)]));
  return { min: shape.center.map((value, axis) => value - half[axis] - pad), max: shape.center.map((value, axis) => value + half[axis] + pad) };
}


/** An obstacle's vertical span over (x, z) in its frame: [lo, hi], or null where the column misses it. */
export function obstacleSpan(obstacle, x, z) {
  if (!(x > obstacle.min[0] && x < obstacle.max[0] && z > obstacle.min[2] && z < obstacle.max[2])) return null;
  return obstacle.shape ? shapeChord(obstacle.shape, x, z, obstacle.pad) : [obstacle.min[1], obstacle.max[1]];
}

/** A body's chords through the obstacles at (px, pz), as pelvis heights: [lo, hi] per sample point the column meets. */
export function pelvisChords(body, obstacles, px, pz) {
  if (!obstacles.length) return [];
  const out = [];
  for (const p of body.points) {
    for (const obstacle of obstacles) {
      const span = obstacleSpan(obstacle, px + p[0], pz + p[2]);
      if (span) out.push([span[0] - p[1], span[1] - p[1]]);
    }
  }
  return out;
}
/** The deepest a body at pelvis height `py` lies inside its chords (m, vertical; 0 where every point is outside). */
export function depthAt(chords, py) {
  let deepest = 0;
  for (const [lo, hi] of chords) if (py > lo && py < hi) deepest = Math.max(deepest, Math.min(py - lo, hi - py));
  return deepest;
}
export const DEPTH_STEP_M = 0.005;
/** A lower bound on the depth over pelvis heights [lo, hi]: depth is 1-Lipschitz in height, so the least of its samples
 *  every DEPTH_STEP_M less half a step. */
export function depthFloor(chords, lo, hi) {
  if (!chords.length) return 0;
  let least = Infinity;
  for (let y = lo; least > 0; y += DEPTH_STEP_M) {
    least = Math.min(least, depthAt(chords, Math.min(y, hi)));
    if (y >= hi) break;
  }
  return Math.max(0, least - DEPTH_STEP_M / 2);
}

