// The South Africa tech tree (release 269; Main's ruling 2026-11-02 on the owner's "flesh out south african and
// australian tank trees"): lines as rows, tiers as columns, the special lane under them. `builds` are near-identical
// twins drawn on one node. One line, the Centurion as South Africa rebuilt it: the Olifant Mk 1 of 1978 the root, the
// Semel of 1974 (the Skokiaan's powerpack in service) its twin, then the Mk 1A of 1985, the Mk 1B of 1991 and the Mk 2
// of 2007 (moved here from the UK tree's special lane); the TTD, Project Loggim's 1992 demonstrator, the special. The
// wheeled Ratel, Rooikat, Eland and Badger are out (the fleet is tracked only). src/techTree/techTree.selftest.mjs
// checks its shape and pins its content. Pure data, Node-runnable. First-party: Kevin B. Liu (NOTICE.md).

import type { NationTree, TreeNode } from '../model.ts';

const node = (row: TreeNode): TreeNode => Object.freeze({
  ...row, parents: Object.freeze([...row.parents]), ...(row.builds ? { builds: Object.freeze([...row.builds]) } : {}),
});

export const SOUTH_AFRICA_TREE: NationTree = Object.freeze({
  id: 'south_africa',
  nations: Object.freeze(['South Africa']),
  flagNation: 'South Africa',
  name: 'South Africa',
  lines: Object.freeze([
    { id: 'olifant', name: 'Centurion and Olifant' },
    { id: 'loggim', name: 'Loggim' },
    { id: 'special', name: 'Special' },
  ].map((line) => Object.freeze(line))),
  nodes: Object.freeze([
    // Centurion and Olifant: the 20-pdr Mk 1 (and the Semel before it), the 105 mm Mk 1A, the torsion-bar Mk 1B and the
    // Mk 2's thermal fire control. The Mk 1A at II beside the Mk 1, where its same-tier duels hold (0.66; 0.16 at III:
    // the Mk 1's Centurion armour under the 105 mm), the Mk 1B's armour taking the line to III
    // (release 285; Kevin, 2026-12-14: "make the old mk1 and 1a into other tanks to keep the models") the Mk 1 and Mk 1A
    // on their faceted turrets, each node drawing the round cast build it had as its twin: the Skokiaan beside the Semel
    // on the Mk 1, the Mk 1A (cast turret) on the Mk 1A
    node({ id: 'olifant_mk1', tier: 2, line: 'olifant', lane: 0, parents: [], slot: 'line', builds: ['semel', 'skokiaan'] }),
    node({ id: 'olifant_mk1a', tier: 2, line: 'olifant', lane: 1, parents: ['olifant_mk1'], slot: 'line', builds: ['olifant_mk1a_cast'] }),
    node({ id: 'olifant_mk1b', tier: 3, line: 'olifant', lane: 1, parents: ['olifant_mk1a'], slot: 'line' }),
    node({ id: 'olifant_mk2', tier: 3, line: 'olifant', lane: 2, parents: ['olifant_mk1b'], slot: 'line' }),
    // south-africa-gt9-285 (Kevin's pick 2026-12-14, "Mk 2 GT-9"): the Mk 2 with LIW's 120 mm GT-9, the gun its turret was
    // laid out to take, a documented option never fitted; at IV, where its same-tier duels hold (0.67 over nine IV MBTs,
    // the Chieftain Mk 10 0.583; 0.417 at V: balanceScenarios.ts olifant-gt9-*)
    node({ id: 'olifant_mk2_gt9', tier: 4, line: 'olifant', lane: 2, parents: ['olifant_mk2'], slot: 'line' }),
    // Loggim (south-africa-modern-285; Kevin's pick 2026-12-14, "TTD 120 + TTD 140 + Mk 2 GT-9"): the TTD's production
    // standard with the 120 mm GT6 and its planned 140 mm step, both paper, on the 120 mm line from the Mk 2 GT-9 (284 integ, Main's B2 reparent). Tiers from
    // their same-tier duels (balanceScenarios.ts ttd120-tier6-peer 0.25, ttd140-tier8-peer 0.5)
    // on Loggim lane 1, one row down (Kevin 2026-12-16, "Move TTDs one row down"), so the Optimum 2's line off the Optimum
    // runs clear of them
    node({ id: 'ttd_120', tier: 6, line: 'loggim', lane: 1, parents: ['olifant_mk2_gt9'], slot: 'line' }),
    node({ id: 'ttd_140', tier: 8, line: 'loggim', lane: 1, parents: ['ttd_120'], slot: 'line' }),
    // release 285: LIW's Mk 1B Optimum (one prototype, late 1990s), the Mk 1B's other upgrade path at III beside the Mk 2
    node({ id: 'olifant_mk1b_optimum', tier: 3, line: 'olifant', lane: 0, parents: ['olifant_mk1b'], slot: 'line' }),
    // (Kevin, 2026-12-15: "a tier X version of the optimum") the Optimum 2, the owner's what-if after the prototype, at X
    node({ id: 'olifant_optimum_2', tier: 10, line: 'olifant', lane: 0, parents: ['olifant_mk1b_optimum'], slot: 'line' }),
    // the TTD (one prototype, 1992; at the SA Armour Museum) on its own construction (ttd-275), the South African special
    // at III, where its same-tier duels hold (0.44; 0.08 at IV: its 105 mm against the 120 mm guns)
    node({ id: 'ttd', tier: 3, line: 'special', lane: 0, parents: [], slot: 'special' }),
  ]),
});
