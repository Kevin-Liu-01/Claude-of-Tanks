// heap-retainers.mjs on a synthetic snapshot fed in awkward chunks: the strong retainer path from a root to a marker,
// weak edges skipped, the shortest path first.
import assert from 'node:assert/strict';
import { createSnapshotParser, retainerPaths, snapshotIsWhole } from './heap-retainers.mjs';

const strings = ['', '(GC roots)', 'Window', 'cache', 'World', 'marker', 'LeakMarker_1', 'weakRefs', 'Holder', 'held'];
const meta = {
  node_fields: ['type', 'name', 'id', 'self_size', 'edge_count'],
  node_types: [['hidden', 'object', 'synthetic', 'closure']],
  edge_fields: ['type', 'name_or_index', 'to_node'],
  edge_types: [['context', 'element', 'property', 'internal', 'hidden', 'shortcut', 'weak']],
};
// nodes: 0 root (synthetic), 1 Window, 2 World, 3 LeakMarker_1, 4 Holder (reached only weakly from the root)
const node = (type, name, edgeCount) => [type, name, 0, 8, edgeCount];
const nodes = [node(2, 1, 2), node(1, 2, 1), node(1, 4, 1), node(1, 6, 0), node(1, 8, 1)].flat();
const F = 5;
const edge = (type, name, to) => [type, name, to * F];
const edges = [
  edge(2, 2, 1), // root .Window -> Window
  edge(6, 7, 4), // root .weakRefs (weak) -> Holder
  edge(2, 3, 2), // Window .cache -> World
  edge(2, 5, 3), // World .marker -> LeakMarker_1
  edge(2, 9, 3), // Holder .held -> LeakMarker_1
].flat();
const json = JSON.stringify({ snapshot: { meta, node_count: 5, edge_count: 5 }, nodes, edges, strings });
const parser = createSnapshotParser();
for (let at = 0; at < json.length; at += 7) parser.feed(json.slice(at, at + 7));
const snapshot = parser.finish();
assert.equal(snapshot.nodes.length, nodes.length, 'every node field parsed across chunk splits');
assert.equal(snapshot.edges.length, edges.length);
assert.ok(snapshotIsWhole(snapshot), 'whole: every declared node and edge, the strings read whole');
const short = createSnapshotParser();
short.feed(json.replace('"nodes":[2,1,0,8,2,', '"nodes":[')); // a node's fields lost in transit
assert.equal(snapshotIsWhole(short.finish()), false, 'a stream that lost a node is not whole');
const [paths] = retainerPaths(snapshot, 'LeakMarker_1', 3);
assert.deepEqual(paths, [['(GC roots) .Window', 'Window .cache', 'World .marker', 'LeakMarker_1']],
  'the strong path; the weakly held Holder does not retain it');
assert.deepEqual(retainerPaths(snapshot, 'Nothing', 3), [], 'no marker, no paths');
// a stretch of one chunk lost inside the string table (the tail of "Window", the comma, "cache" and the next opening quote):
// read string by string, the gap noted, the strings after it realigned by the graph's highest string index
const lost = json.replace('"Window","cache","World"', '"Win"World"');
const tolerant = createSnapshotParser();
for (let at = 0; at < lost.length; at += 11) tolerant.feed(lost.slice(at, at + 11));
const repaired = tolerant.finish();
assert.ok(repaired.fault && repaired.fault.gaps === 1 && repaired.fault.realigned === 1, `one gap, one string realigned (${JSON.stringify(repaired.fault)})`);
assert.deepEqual(repaired.strings.slice(4), strings.slice(4), 'every string after the gap at its own index');
assert.deepEqual(retainerPaths(repaired, 'LeakMarker_1', 3)[0][0], ['(GC roots) .Win', 'Win .(lost)', 'World .marker', 'LeakMarker_1'],
  'the marker found by name after the gap, the path whole');
// and by its heap id, whatever its name reads (a node's id field)
const byId = { ...snapshot, nodes: Float64Array.from(snapshot.nodes) };
byId.nodes[3 * F + 2] = 77; byId.nodes[3 * F + 1] = 8; // the marker's id 77, its name misread as "Holder"
assert.deepEqual(retainerPaths(byId, 'LeakMarker_1', 3), [], 'by name the misnamed marker is not found');
assert.equal(retainerPaths(byId, 'LeakMarker_1', 3, 77)[0][0].length, 4, 'by id it is, its strong path whole');
// (roster-growth-279) a WeakMap entry, in V8's shape: the table's internal edge "part of key (K @k) -> value (V @v)" to the
// value, and no edge from the key. The value lives while the key does: under a live key the table's path is a retainer;
// under a dead key nothing holds it. The old backward walk skipped every entry and found no path under a live key.
const weakMapCase = (keyAlive) => {
  const es = ['', '(GC roots)', 'cache', 'table', '1 / part of key (Key @106) -> value (Value @102) pair in WeakMap (table @101)',
    'Value', 'marker', 'LeakMarker_2', 'Window', 'keeper', 'Key', 'Keeper'];
  const idNode = (type, name, id, edgeCount) => [type, name, id, 8, edgeCount];
  // nodes: 0 root, 1 table, 2 Value, 3 LeakMarker_2, 4 Window, 5 Keeper, 6 Key
  const en = [idNode(2, 1, 100, 2), idNode(1, 3, 101, 1), idNode(1, 5, 102, 1), idNode(1, 7, 103, 0), idNode(1, 8, 104, keyAlive ? 1 : 0),
    idNode(1, 11, 105, 1), idNode(1, 10, 106, 0)].flat();
  const ee = [
    edge(2, 2, 1),  // root .cache -> table
    edge(2, 8, 4),  // root .Window -> Window
    edge(3, 4, 2),  // table internal "part of key (Key @106) -> value" -> Value
    edge(2, 6, 3),  // Value .marker -> LeakMarker_2
    ...(keyAlive ? [edge(2, 9, 5)] : []), // Window .keeper -> Keeper (keeps the key alive)
    edge(2, 10, 6), // Keeper .Key -> Key
  ].flat();
  const ej = JSON.stringify({ snapshot: { meta, node_count: 7, edge_count: ee.length / 3 }, nodes: en, edges: ee, strings: es });
  const ep = createSnapshotParser();
  ep.feed(ej);
  return ep.finish();
};
{
  const [live] = retainerPaths(weakMapCase(true), 'LeakMarker_2', 3);
  assert.deepEqual(live, [['(GC roots) .cache', 'table .1 / part of key (Key @106) -> value (Value @102) pair in Wea', 'Value .marker',
    'LeakMarker_2']], 'live key: the entry holds the value, its path found');
  assert.deepEqual(live[0].nodeIds, [100, 101, 102, 103], 'the path\'s heap ids');
  assert.deepEqual(retainerPaths(weakMapCase(false), 'LeakMarker_2', 3), [[]], 'dead key: nothing holds the value, no path');
  // the reverted control: the old backward walk finds no path under the live key
  assert.deepEqual(backwardRetainerPaths(weakMapCase(true), 'LeakMarker_2', 3), [[]], 'control: the old walk misses the live-key entry');
}
console.log('heap-retainers.selftest: streamed parse across chunk splits, strong retainer path, weak edges skipped, a lost stretch in the string table realigned, a marker found by heap id, a WeakMap entry followed only under a live key (the old walk, the control, missed it)');

// the old backward walk (before roster-growth-279), kept here only as the WeakMap case's reverted control
function backwardRetainerPaths({ meta, nodes, edges, strings }, markerName, max = 3, markerId = null) {
  const NF = meta.node_fields.length, EF = meta.edge_fields.length;
  const nType = meta.node_fields.indexOf('type'), nName = meta.node_fields.indexOf('name');
  const nEdges = meta.node_fields.indexOf('edge_count');
  const eType = meta.edge_fields.indexOf('type'), eName = meta.edge_fields.indexOf('name_or_index');
  const eTo = meta.edge_fields.indexOf('to_node');
  const nodeTypes = meta.node_types[nType], edgeTypes = meta.edge_types[eType];
  const N = nodes.length / NF, E = edges.length / EF;
  const typeOf = (i) => nodeTypes[nodes[i * NF + nType]], nameOf = (i) => strings[nodes[i * NF + nName]];
  const edgeFrom = new Int32Array(E);
  for (let i = 0, e = 0; i < N; i++) for (let k = nodes[i * NF + nEdges]; k > 0; k--) edgeFrom[e++] = i;
  const inStart = new Int32Array(N + 1);
  for (let e = 0; e < E; e++) inStart[edges[e * EF + eTo] / NF + 1]++;
  for (let i = 0; i < N; i++) inStart[i + 1] += inStart[i];
  const inEdges = new Int32Array(E), cursor = inStart.slice(0, N);
  for (let e = 0; e < E; e++) { const to = edges[e * EF + eTo] / NF; inEdges[cursor[to]++] = e; }
  const markers = [];
  const nId = meta.node_fields.indexOf('id');
  for (let i = 0; i < N; i++) {
    if (markerId != null ? nodes[i * NF + nId] === Number(markerId) : typeOf(i) === 'object' && nameOf(i) === markerName) markers.push(i);
  }
  return markers.map((marker) => {
    const via = new Int32Array(N).fill(-1), seen = new Uint8Array(N), queue = new Int32Array(N);
    let head = 0, tail = 0;
    queue[tail++] = marker; seen[marker] = 1;
    const roots = [];
    while (head < tail && roots.length < max) {
      const node = queue[head++];
      if (typeOf(node) === 'synthetic') { roots.push(node); continue; }
      for (let k = inStart[node]; k < inStart[node + 1]; k++) {
        const e = inEdges[k], kind = edgeTypes[edges[e * EF + eType]];
        if (kind === 'weak' || kind === 'shortcut') continue;
        // a WeakMap's table holds a value only while its key lives (an ephemeron: "part of key (K) -> value (V)"): the path
        // that keeps the key alive is the retainer, never the table itself
        if (kind === 'internal' && String(strings[edges[e * EF + eName]] ?? '').includes('part of key (')) continue;
        const from = edgeFrom[e];
        if (seen[from]) continue;
        seen[from] = 1; via[from] = e; queue[tail++] = from;
      }
    }
    return roots.map((root) => {
      const steps = [];
      // (the nodes' heap ids beside the steps: a caller can name them through the page when the strings are suspect)
      const nodeIds = [];
      for (let node = root; node !== marker && via[node] >= 0;) {
        nodeIds.push(nodes[node * NF + nId]);
        const e = via[node], kind = edgeTypes[edges[e * EF + eType]];
        const label = kind === 'element' || kind === 'hidden' ? `[${edges[e * EF + eName]}]` : strings[edges[e * EF + eName]];
        steps.push(`${typeOf(node) === 'closure' ? 'fn ' : ''}${nameOf(node) || typeOf(node)} .${String(label).slice(0, 60)}`);
        node = edges[e * EF + eTo] / NF;
      }
      steps.push(markerName);
      nodeIds.push(nodes[marker * NF + nId]);
      return Object.defineProperty(steps, 'nodeIds', { value: nodeIds, enumerable: false });
    });
  });
}

