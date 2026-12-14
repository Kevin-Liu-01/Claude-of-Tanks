// The Arietes' approved rear-coupler opening (tools/approved-openings.mjs). History:
// docs/tank-generation/history/ariete-rear-openings-20260921.md.
import {isLatticeCellCenter,scanMatchesLatticeCells} from './contig-grid.mjs';
// The approved rear-coupler air as hull-frame lattice cells [kx, kz] of the §B2 raster (tools/contig-grid.mjs:
// cell k spans [k, k + 1) x 6 cm from the tank root, never from the AABB), per scan quality.
// Measured 2026-10-17 on main 16aeab482 from the page's own gate scans (C1 high and LOW read the same cells).
// Through 226 the pin carried the AABB-framed raster's gridW/gridH/bounds, so any change that moved the AABB
// invalidated the approved opening whether or not the coupler changed (C2's AABB on main 16aeab482 reaches
// 9.7 cm further to +x than when it was pinned).
// C2 carries C1's retained rear coupler, so its approved cells
// are C1's. On main 16aeab482 C2's native coupler is partly filled (hullDetail under the C at y 0.80, interior fill in
// the lower hook throat, the ghillie hull net 2.6 cm proud of the flared root): its raster reads 1 of the 4 cells, an inherited red the vehicle lanes own (hidden-gaps.md, guards 227).
export const ARIETE_OPENING_RASTERS = {"c1_ariete":{"high":{"cells":[[-2,-70],[-1,-70],[0,-70],[-1,-71]]},"low":{"cells":[[-2,-70],[-1,-70],[0,-70],[-1,-71]]}},"c2_ariete":{"high":{"cells":[[-2,-70],[-1,-70],[0,-70],[-1,-71]]},"low":{"cells":[[-2,-70],[-1,-70],[0,-70],[-1,-71]]}}};
export function isArieteOpeningTarget(id) { return Object.hasOwn(ARIETE_OPENING_RASTERS,id); }
function cells(id,quality) { return ARIETE_OPENING_RASTERS[id]?.[quality]?.cells; }
export function validArieteOpeningRaster(id,scan,quality='high') {
  return scanMatchesLatticeCells(scan,cells(id,quality));
}
export function arieteOpeningCell(id,x,z,quality='high') {
  return isLatticeCellCenter(x,z,cells(id,quality));
}
