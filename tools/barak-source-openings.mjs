// The Barak's approved bow opening (tools/approved-openings.mjs), first pinned 2026-09-19; hull-frame lattice cells
// since 227.
import {isLatticeCellCenter,scanMatchesLatticeCells} from './contig-grid.mjs';
export const BARAK_OPENING_CELLS = Object.freeze([[-9,69],[-5,69],[-3,69],[-9,68],[-8,68],[-7,68],[-6,68],[-5,68],[-4,68],[-3,68],[2,68],[3,68],[4,68],[5,68],[6,68],[7,68],[8,68],[-9,67],[-8,67],[-7,67],[-6,67],[-5,67],[-4,67],[-3,67],[2,67],[3,67],[4,67],[5,67],[6,67],[7,67],[8,67],[-9,66],[-8,66],[-7,66],[-6,66],[-5,66],[-4,66],[-3,66],[2,66],[3,66],[4,66],[5,66],[6,66],[7,66],[8,66],[-9,65],[-8,65],[-7,65],[-6,65],[-5,65],[-4,65],[-3,65],[2,65],[3,65],[4,65],[5,65],[6,65],[7,65],[8,65],[-9,64],[-8,64],[-7,64],[-6,64],[-5,64],[-4,64],[-3,64],[2,64],[3,64],[4,64],[5,64],[6,64],[7,64],[8,64]].map(cell=>Object.freeze(cell)));
export function barakOpeningCell(x,z){
  return isLatticeCellCenter(x,z,BARAK_OPENING_CELLS);
}
export function validBarakOpeningRaster(scan){
  return scanMatchesLatticeCells(scan,BARAK_OPENING_CELLS);
}
