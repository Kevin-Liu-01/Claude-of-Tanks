// The Olifant Optimum 2's add-on armour (284, Kevin 2026-12-15: "a ton more modern equipment and cages and armors around
// it"; Main's gate O5: add-on armour meant to stop rounds is structural and the hit model traces it). One list of boxes,
// drawn by profiles/centurionFamily.ts (buildOptimum2TurretArmour, buildOptimum2HullKit) and laid as closed spaced
// layers by southAfricaSpecs.ts, so the plates a round meets are the modules a player sees (the Ariete C2's pattern,
// arieteC2XArmor.ts). The slat cages are not here: an open lattice is equipment, never armour (profiles/oplotBM.ts).
// Hull boxes in the hull frame, turret boxes in the ring frame (the turret plates' own); protection ratings stay a
// balance decision in the spec. First-party: Kevin B. Liu.
type Point = [number, number, number];

export interface OlifantAddOnBox {
  readonly name: string;
  readonly owner: 'hull' | 'turret';
  /** The box's centre and its size along its own axes (x across, y up, z along), before the pitch. */
  readonly centre: Point;
  readonly size: Point;
  /** Its turn about x (a glacis tile lies on the glacis): three.js's rotation.x. */
  readonly pitch: number;
}

/** The turret's side modules: 0.12 m deep on the side wall (x 1.33) from the bins (z -1.18) to the wedges' roots. */
export const OPTIMUM_2_TURRET_MODULE = Object.freeze({ face: 1.33, t: 0.12, z0: -1.18, z1: 1.28, y0: 0.32, y1: 0.84 });
/** The skirts' modules: 0.10 m deep on the skirt's face (x 1.69) over its front three panels (from the joint at -0.04). */
export const OPTIMUM_2_SKIRT_MODULE = Object.freeze({ face: 1.69, t: 0.10, z0: -0.02, z1: 2.91, y0: 0.86, y1: 1.72 });
/** The glacis tiles: two columns a side outboard of the Mk 1B's appliqué (its edge at x 0.65), on the glacis from the
 * nose (3.62, 1.08) to its top (2.66, 1.66), 0.28 x 0.26 m and 0.08 m proud. The track's band runs from x 0.995 to 1.605
 * and climbs to y 1.35 over the bow: the inner column stops 25 mm short of it, and the outer column holds only its top
 * tile, the two below it sat in the band (track-clip audit 284: 444 voxels, then 188 with the nose tile alone off). */
export const OPTIMUM_2_GLACIS_TILES = Object.freeze({
  nose: [3.62, 1.08] as const, top: [2.66, 1.66] as const, along: [0.18, 0.46, 0.74] as const, xs: [0.83, 1.18] as const,
  size: [0.28, 0.08, 0.26] as const, omit: [[0, 1], [1, 1]] as const,
});

export function optimum2AddOnBoxes(): OlifantAddOnBox[] {
  const boxes: OlifantAddOnBox[] = [];
  for (const s of [1, -1]) {
    const side = s > 0 ? 'R' : 'L';
    for (const [owner, m] of [['turret', OPTIMUM_2_TURRET_MODULE], ['hull', OPTIMUM_2_SKIRT_MODULE]] as const) {
      boxes.push({ name: `${owner === 'turret' ? 'turret_module' : 'skirt_module'}_${side}`, owner,
        centre: [s * (m.face + m.t / 2), (m.y0 + m.y1) / 2, (m.z0 + m.z1) / 2], size: [m.t, m.y1 - m.y0, m.z1 - m.z0], pitch: 0 });
    }
    const G = OPTIMUM_2_GLACIS_TILES;
    const pitch = Math.atan2(G.top[1] - G.nose[1], G.nose[0] - G.top[0]), nY = Math.cos(pitch), nZ = Math.sin(pitch);
    G.along.forEach((t, row) => G.xs.forEach((x, column) => {
      if (G.omit.some(([r, c]) => r === row && c === column)) return;
      const z = G.nose[0] - t * (G.nose[0] - G.top[0]), y = G.nose[1] + t * (G.top[1] - G.nose[1]);
      const lift = G.size[1] / 2;
      boxes.push({ name: `glacis_tile_${side}${row}${column}`, owner: 'hull', centre: [s * x, y + nY * lift, z + nZ * lift],
        size: [...G.size], pitch });
    }));
  }
  return boxes;
}

/** A box's closed outward face set (its two ends and four sides), as spec plate polygons. */
export function addOnBoxFaces(box: OlifantAddOnBox): Point[][] {
  const [hx, hy, hz] = box.size.map((v) => v / 2) as Point;
  const c = Math.cos(box.pitch), sn = Math.sin(box.pitch);
  const place = (x: number, y: number, z: number): Point =>
    [box.centre[0] + x, box.centre[1] + y * c - z * sn, box.centre[2] + y * sn + z * c];
  const ring: [number, number][] = [[-hx, -hy], [hx, -hy], [hx, hy], [-hx, hy]];
  const fore = ring.map(([x, y]) => place(x, y, hz)), rear = ring.map(([x, y]) => place(x, y, -hz));
  return [rear.slice().reverse(), fore, ...rear.map((p, i) => [p, rear[(i + 1) % 4]!, fore[(i + 1) % 4]!, fore[i]!])];
}
