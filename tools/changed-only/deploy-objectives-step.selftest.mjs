// (arch-26) The Deploy screen's objective map is the regen chain's world step `deployObjectives` (steps.mjs): keyed per
// map on the bake's closure (the match placement, the mode controller, the rulesets), the map's config, the fleet and its
// wreck donors, so an edit that moves where objectives stand makes every map due, and a file the bake never reads makes
// none. public/minimaps/objectives.json went three weeks stale after 90208f0f06 (11-09) with nothing checking it (arch-25
// re-baked it). On the real rows, through the graph's overlay (nothing written): a code edit to matchPlacement.ts marks
// every map; one to a tool the bake does not load marks none (control); the file at its 10-26 bytes (d82a48e34e) moves
// the out-key of exactly the 11 maps that went stale, which fresh.selftest reads as an output edited outside the chain.
// First-party tooling: Kevin B. Liu.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { computeState, readRows } from './fingerprint.mjs';
import { createGraph, h16 } from './graph.mjs';
import { WORLD_STEPS, WORLD_TABLES } from './steps.mjs';

const root = resolve(import.meta.dirname, '../..');
const rows = readRows(root, process.env);
const text = (file) => readFileSync(resolve(root, file), 'utf8');
const stateOf = (overlay = {}, data = rows) => computeState({ root, rows: data, graph: createGraph({ root, overlay }) });

const step = WORLD_STEPS.find((entry) => entry.name === 'deployObjectives');
assert.ok(step && step.universe === 'maps' && step.outputs.includes('deployObjectives'), 'the objectives bake is a world step');
assert.equal(WORLD_TABLES.deployObjectives.file, 'public/minimaps/objectives.json');
const base = stateOf();
const maps = base.world.ids;
assert.deepEqual([base.world.steps.deployObjectives.decomposed, base.world.steps.deployObjectives.reasons], [true, []],
  'the step decomposes: its dynamic reads and its fleet use are declared and pinned');
const due = (after) => maps.filter((map) => base.world.inKey('deployObjectives', map) !== after.world.inKey('deployObjectives', map));

// planted: a code edit where objectives are placed makes every map due
const placement = 'src/sim/matchPlacement.ts';
const planted = due(stateOf({ [placement]: `${text(placement)}\nexport const ARCH26_PLANTED_PLACEMENT = 1;\n` }));
assert.equal(planted.length, maps.length, `an edit to ${placement} marks deployObjectives on every map (${planted.length} of ${maps.length})`);
// control: an edit to a tool the bake never loads marks none
const unrelated = 'tools/hinterland-draft.mjs';
assert.deepEqual(due(stateOf({ [unrelated]: `${text(unrelated)}\nexport const ARCH26_PLANTED_ELSEWHERE = 1;\n` })), [],
  `control: an edit to ${unrelated} marks no map`);

// the real stale file: objectives.json as shipped on 10-26, its rows hashed as the rows read hashes them
const stale = JSON.parse(execFileSync('git', ['show', 'd82a48e34e:public/minimaps/objectives.json'], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 26 }));
const staleRows = { ...rows, world: { ...rows.world, rows: { ...rows.world.rows,
  deployObjectives: Object.fromEntries(Object.entries(stale.maps).map(([map, entry]) => [map, h16(JSON.stringify(entry))])) } } };
const staleState = stateOf({}, staleRows);
const moved = maps.filter((map) => base.world.outKey('deployObjectives', map) !== staleState.world.outKey('deployObjectives', map)).sort();
assert.deepEqual(moved, ['badlands', 'blackglass', 'copper_mesa', 'desert', 'foundry', 'mangrove', 'mars', 'moon', 'railyard', 'urban', 'whiteout'],
  'the 10-26 file moves the out-key of exactly the 11 maps that went stale (an output edited outside the chain: fresh.selftest red)');

console.log(`deploy-objectives-step.selftest: PASS (a placement edit marks all ${maps.length} maps; an unrelated edit none; the 10-26 file `
  + `reads stale on ${moved.length} maps)`);
