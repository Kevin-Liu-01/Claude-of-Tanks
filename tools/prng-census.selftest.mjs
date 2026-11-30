// prng-census.selftest.mjs — every mulberry32 step in the tree draws ARCHITECTURE §1.4's sequence, the simulation,
// effects, world and vehicles hold no other random source outside the shrink-only pins, and each check catches a planted
// control (tools/prng-census.mjs, T-rng-1b). First-party tooling: Kevin B. Liu.
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { canonicalMulberry32, moduleSources, moduleStreams, prngCensus } from './prng-census.mjs';
import { createSpottingSystem } from '../src/sim/spotting.ts';
import { planBotRoute } from '../src/sim/botRoutePlanner.ts';
import { resolveMapId } from '../src/world/maps/mapIds.ts';

const root = resolve(import.meta.dirname, '..');

// 1. The tree.
const tree = prngCensus({ root });
assert.deepEqual(tree.violations, [], `random sources:\n${tree.violations.join('\n')}`);
const canonical = tree.streams.filter((stream) => stream.verdict === 'canonical').length;
assert.ok(canonical >= 100, `the census runs the copies (${canonical} canonical streams)`);

// 2. A copy's step runs in isolation whatever its seed hashing, and only the canonical step passes.
const step = (body) => `function rngOf(seed: number): () => number {\n  let a = (Math.imul(seed | 0, 0x9e3779b1) ^ 0x5bd1e995) | 0;\n  return () => {\n${body}\n  };\n}\n`;
const good = step('    a = (a + 0x6D2B79F5) | 0;\n    let t = Math.imul(a ^ (a >>> 15), 1 | a);\n    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;\n    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;');
assert.deepEqual(moduleStreams(good, 'src/world/planted.ts'), [{ key: 'src/world/planted.ts#(anonymous)', verdict: 'canonical' }]);
const drifted = good.replace('61 | t', '63 | t');
assert.deepEqual(moduleStreams(drifted, 'src/world/planted.ts').map((stream) => stream.verdict), ['other'], 'a mistyped constant draws another sequence');
const verbatim = `export ${canonicalMulberry32.toString().replace('function canonicalMulberry32', 'function mulberry32')}\n`;
assert.deepEqual(moduleStreams(verbatim, 'src/fx/planted.mjs'), [{ key: 'src/fx/planted.mjs#(anonymous)', verdict: 'canonical' }], '§1.4 verbatim');
// A stream that keeps its state on itself (a checkpoint seeks it) runs through its one-parameter factory; a drifted one
// stays unrun, so it fails unless pinned.
const selfState = "export function mulberry32(seed: number): (() => number) & { state: number } {\n  const next = (() => {\n    let s = next.state | 0;\n    s = (s + 0x6D2B79F5) | 0;\n    next.state = s;\n    let t = Math.imul(s ^ (s >>> 15), 1 | s);\n    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;\n    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;\n  }) as (() => number) & { state: number };\n  next.state = seed >>> 0;\n  return next;\n}\n";
assert.deepEqual(moduleStreams(selfState, 'src/sim/planted.ts'), [{ key: 'src/sim/planted.ts#next', verdict: 'canonical' }], 'a self-state stream');
assert.deepEqual(moduleStreams(selfState.replace('61 | t', '63 | t'), 'src/sim/planted.ts'), [{ key: 'src/sim/planted.ts#next', verdict: 'unrun' }],
  'a drifted self-state stream is not passed');

// 3. Other sources: Math.random (code, not a comment), a linear-congruential step, a named family.
assert.deepEqual(moduleSources('// no Math.random here\nexport const pick = (n: number, rng = Math.random) => Math.floor(rng() * n);\n', 'src/sim/planted.ts'),
  ['src/sim/planted.ts#Math.random']);
assert.deepEqual(moduleSources('let s = 1; export const next = () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;\n', 'src/world/planted.ts'),
  ['src/world/planted.ts#lcg']);
assert.deepEqual(moduleSources('export function xorshift32(x: number) { x ^= x << 13; return x; }\n', 'src/fx/planted.ts'), ['src/fx/planted.ts#xorshift32']);

// 4. Through the census: planted violations fail, and so do stale pins.
const planted = { 'src/world/planted.ts': drifted, 'src/sim/planted.ts': 'export const roll = () => Math.random();\n' };
const census = prngCensus({ root, read: (file) => planted[file], streamFiles: ['src/world/planted.ts'], sourceFiles: ['src/sim/planted.ts'] });
assert.ok(census.violations.includes('src/world/planted.ts#(anonymous): draws another sequence than the canonical mulberry32 (ARCHITECTURE §1.4)'));
assert.ok(census.violations.includes('src/sim/planted.ts#Math.random: a random source in the simulation, effects, world or vehicles outside mulberry32 (ARCHITECTURE §1.4)'));
assert.ok(census.violations.some((line) => line.startsWith('pinned stream gone or now canonical (unpin it): ')), 'a pinned stream that is gone fails');
assert.ok(census.violations.some((line) => line.startsWith('pinned random source gone (unpin it): ')), 'a pinned source that is gone fails');

// 5. The three that took a Math.random default until arch-3 now refuse to run without the caller's stream.
assert.throws(() => createSpottingSystem({ getTanks: () => [] }), /deps\.rng/, 'spotting without a seeded stream');
assert.throws(() => planBotRoute({ start: { x: 0, z: 0 }, goal: { x: 1, z: 1 } }), /rng/, 'a bot route without a seeded stream');
assert.throws(() => resolveMapId('random'), /rand is required/, 'a random map pick without a draw');
assert.equal(typeof createSpottingSystem({ getTanks: () => [], rng: () => 0.5 }).update, 'function');

console.log(`prng-census.selftest: ${canonical} canonical mulberry32 streams of ${tree.streams.length}; ${tree.sources.length} other sources, `
  + 'all pinned; planted drift, self-state, Math.random, LCG, named-generator and stale-pin controls caught; spotting, routes and map picks require their stream');
