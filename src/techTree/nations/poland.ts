// The Poland tech tree: lines as rows, tiers as columns, the special lane under them. `builds` are
// near-identical twins drawn on one node. Generated with the other national trees; src/techTree/techTree.selftest.mjs
// checks its shape and pins its content. Pure data, Node-runnable. First-party: Kevin B. Liu (NOTICE.md).

import type { NationTree, TreeNode } from '../model.ts';

const node = (row: TreeNode): TreeNode => Object.freeze({
  ...row, parents: Object.freeze([...row.parents]), ...(row.builds ? { builds: Object.freeze([...row.builds]) } : {}),
});

export const POLAND_TREE: NationTree = Object.freeze({
  id: 'poland',
  nations: Object.freeze(['Poland']),
  flagNation: 'Poland',
  name: 'Poland',
  lines: Object.freeze([
    { id: 'pt91', name: 'T-72M1 to Zubr' },
    { id: 'pt91_side', name: 'Twardy to the PT-84s' },
    { id: 'bwp', name: 'BWP-1, Upiór and Borsuk' },
    { id: 'pl01', name: 'PL-01' },
    { id: 'special', name: 'Special' },
  ].map((line) => Object.freeze(line))),
  nodes: Object.freeze([
    // BWP-1, Upiór and Borsuk
    node({ id: 'bwp1', tier: 3, line: 'bwp', lane: 0, parents: [], slot: 'line' }),
    node({ id: 'upior', tier: 10, line: 'bwp', lane: 2, parents: ['bwp1'], slot: 'line' }),
    node({ id: 'borsuk', tier: 5, line: 'bwp', lane: 1, parents: ['bwp1'], slot: 'line' }),
    // T-72M1 to Zubr
    node({ id: 't72m1_jaguar', tier: 4, line: 'pt91', lane: 2, parents: ['bwp1'], slot: 'line' }),
    node({ id: 'pt91m', tier: 4, line: 'pt91', lane: 3, parents: ['t72m1_jaguar'], slot: 'line' }),
    node({ id: 't72_rys', tier: 5, line: 'pt91', lane: 3, parents: ['pt91m'], slot: 'line' }),
    node({
      id: 't72b3_zubr', tier: 6, line: 'pt91', lane: 3, parents: ['t72_rys'], slot: 'line', builds: ['t72b3_zubr_ii'],
    }),
    // Twardy
    node({ id: 'pt91a_twardy', tier: 5, line: 'pt91_side', lane: 2, parents: ['t72m1_jaguar'], slot: 'line' }),
    // release 262: the PT-64 Tur, the Polish what-if on the true T-64 (profiles/pt64Tur.ts)
    node({ id: 'pt64_tur', tier: 4, line: 'pt91_side', lane: 1, parents: ['t72m1_jaguar'], slot: 'line' }),
    node({ id: 'pt84_sokol', tier: 9, line: 'pt91_side', lane: 3, parents: ['pt91a_twardy'], slot: 'line' }),
    // 269: the PZA Loara, the PT-91 chassis under the twin 35 mm turret, at VI off the Twardy on lane 1 (lane 2 carries
    // the Twardy's run to the Sokół, and a drop to lane 4 would cross the Ryś's run to the Zubr on lane 3)
    node({ id: 'pza_loara', tier: 6, line: 'pt91_side', lane: 1, parents: ['pt91a_twardy'], slot: 'line' }),
    node({ id: 'pt84_orzel', tier: 10, line: 'pt91_side', lane: 3, parents: ['pt84_sokol'], slot: 'line' }),
    node({ id: 'pt84_zbik', tier: 10, line: 'pt91_side', lane: 4, parents: ['pt84_sokol'], slot: 'line' }),
    // PL-01
    node({ id: 'pl01', tier: 10, line: 'pl01', lane: 1, parents: ['upior'], slot: 'line', builds: ['pl01_105'] }),
    // Special
    node({ id: 't72b3m_wilk', tier: 7, line: 'special', lane: 1, parents: [], slot: 'special' }),
    node({ id: 't80u_husarz', tier: 7, line: 'special', lane: 0, parents: [], slot: 'special' }),
    // polish-trio-281 (owner 2026-12-01): the heavy cast concepts, the Bars-M, Bulat-M and Bastion-M until 280, at VIII
    node({ id: 't80u_irbis', tier: 8, line: 'special', lane: 2, parents: [], slot: 'special' }),
    node({ id: 't72b3m_szabla', tier: 8, line: 'special', lane: 3, parents: [], slot: 'special', builds: ['t72b3_baszta'] }),
  ]),
});
