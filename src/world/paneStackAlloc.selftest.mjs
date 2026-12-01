// paneStackAlloc.selftest (hover-build-280, card B): the pane-stack test's scratch is bounded by its input. The blackglass
// build allocated 12.8 GB in ~10 s, 2.6 GB of it in paneStack.ts: five vectors, a cloned box and a string key per metre
// cell for every triangle, and the building's other faces indexed again for every pane (twice). paneStackLayers now
// indexes each list of faces once, in flat arrays. A real facade from the regional kit (four storeys of framed windows over
// a wall with its reveals, one bare opening a storey), as PartSink.splitPaneStacks hands it over, is layered under node's
// sampling heap profiler (objects collected by either GC counted): the bytes allocated per input triangle must stay under
// the budget, with the facade's layers still drawn apart. That the layers are the same as before is the equality harness's
// (hover-build-280 evidence: every map's recorded inputs, base vs fix, exact). COT_PANE_STACK_MODULE=<path to a
// paneStack.ts> runs the receipt against another copy. Measured on this facade (1154 triangles, B a triangle): the fix
// 1796-1895 (6 runs); the reverted file 9651-9696; a copy that indexes again per call 4417-4596. Both controls FAIL.
import assert from 'node:assert/strict';
import { Session } from 'node:inspector/promises';
import { pathToFileURL } from 'node:url';
import { PartSink } from './maps/regional/geometry.ts';
import { holedPolygon } from './maps/regional/house.ts';
import { windowUnit } from './maps/regional/openings.ts';

/** Bytes allocated per input triangle (panes + darks + others) the layering may spend (the fix measured 1.8-1.9 KB). */
export const PANE_STACK_BYTES_PER_INPUT_TRIANGLE = 2600;

const modulePath = process.env.COT_PANE_STACK_MODULE;
const { paneStackLayers } = await import(modulePath ? pathToFileURL(modulePath).href : './paneStack.ts');

// the facade: 24 m wide, four storeys of six openings (five framed, one bare), the wall holed for them, 0.34 m reveals
const sink = new PartSink();
const face = { origin: [0, 0, 0], u: [1, 0, 0], out: [0, 0, 1], width: 24 };
const style = { frame: [0.9, 0.9, 0.88], frameWidth: 0.06, frameOut: 0.03, bars: 'cross', surround: null, sill: null, shutters: null };
const holes = [];
for (let storey = 0; storey < 4; storey++) for (let i = 0; i < 6; i++) holes.push({ u0: -10 + i * 4 - 0.45, u1: -10 + i * 4 + 0.45, y0: 1 + storey * 3.2, y1: 2.3 + storey * 3.2, storey, i });
holedPolygon(sink, 'plaster', face, [[-12, 0], [12, 0], [12, 13], [-12, 13]], holes, 0.4, 0.34);
sink.recess = 0.34;
for (const h of holes) if (h.i !== 5) windowUnit(sink, face, (h.u0 + h.u1) / 2, h.y0, 0.9, 1.3, style, () => (h.i % 2 ? 0.99 : 0), h.i % 3);
sink.recess = 0;

// the sink's groups as splitPaneStacks reads them (PartSink.groups: bucket|role|... -> accumulator)
const bucketOf = (key) => key.slice(0, key.indexOf('|'));
const groups = [...sink.groups].filter(([, g]) => g.pos.length);
const panes = groups.filter(([key]) => ['glass', 'curtain'].includes(bucketOf(key))).map(([, g]) => g.pos);
const darks = groups.filter(([key]) => bucketOf(key) === 'dark').map(([, g]) => g.pos);
const others = groups.filter(([key]) => !['glass', 'curtain', 'dark'].includes(bucketOf(key))).map(([, g]) => g.pos);
const tris = (lists) => lists.reduce((n, l) => n + l.length / 9, 0);
const inputTriangles = tris(panes) + tris(darks) + tris(others);
assert.ok(tris(panes) >= 40 && tris(darks) >= 40 && tris(others) >= 1000, `a real facade (${tris(panes)} pane, ${tris(darks)} dark, ${tris(others)} other triangles)`);

// warm the module's code paths first: the budget is the layering's scratch, not its first compile
paneStackLayers(panes, darks, others);

const session = new Session();
session.connect();
await session.post('HeapProfiler.enable');
await session.post('HeapProfiler.startSampling', { samplingInterval: 1024, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true });
const layers = paneStackLayers(panes, darks, others);
const { profile } = await session.post('HeapProfiler.stopSampling');
await session.post('HeapProfiler.disable');
session.disconnect();
let allocated = 0;
const walk = (node) => { allocated += node.selfSize; for (const child of node.children ?? []) walk(child); };
walk(profile.head);
const perTriangle = allocated / inputTriangles;

// the answer is the facade's: every framed opening's pane one back and its dark two, the bare opening's dark where it was
const count = (rows, value) => rows.reduce((n, row) => n + row.filter((v) => v === value).length, 0);
assert.ok(count(layers.panes, 1) > 0 && count(layers.darks, 2) > 0 && count(layers.darks, 0) > 0, `the facade layers (${JSON.stringify({ panes1: count(layers.panes, 1), darks2: count(layers.darks, 2), darks0: count(layers.darks, 0) })})`);

assert.ok(perTriangle <= PANE_STACK_BYTES_PER_INPUT_TRIANGLE,
  `${modulePath ?? 'paneStack.ts'}: layering a ${inputTriangles}-triangle facade allocated ${(allocated / 1048576).toFixed(1)} MB, ${Math.round(perTriangle)} B a triangle (budget ${PANE_STACK_BYTES_PER_INPUT_TRIANGLE})`);

console.log(`paneStackAlloc.selftest: layering a ${inputTriangles}-triangle facade (${tris(panes)} pane, ${tris(darks)} dark) allocates ${Math.round(perTriangle)} B a triangle, under ${PANE_STACK_BYTES_PER_INPUT_TRIANGLE} PASS`);
