// prng-census.mjs — every seeded stream is the canonical mulberry32 of ARCHITECTURE §1.4, and the simulation, effects,
// world and vehicles hold no other random source (T-rng-1b; Main's ruling 2026-11-28: §1.4's "copy it, never share
// it" stays, and its risk is drift, so a census guards the copies instead of a shared module).
//
// - Streams: every function in shipped code and tools that steps with mulberry32's increment 0x6D2B79F5 is run in
//   isolation, its state seeded directly, and must draw the canonical sequence for every census seed. Copies hash their
//   seed in many ways before the first step; the step is what must not drift, so the step is what is run. A function the
//   census cannot run alone is run through its one-parameter factory when it has one (a stream that keeps its state on
//   itself, `next.state`); one it still cannot run (a one-shot first draw, a class stepping `this`) and one that draws
//   another sequence are pinned by name with the reason (PINNED_STREAMS): new ones fail, gone ones fail.
// - Other sources: src/sim, src/fx, src/world and src/vehicles call no Math.random and run no second generator (the
//   linear-congruential, Park-Miller and xorshift families by their constants and names), outside PINNED_SOURCES.
// tools/prng-census.selftest.mjs runs both on the tree and on planted controls. First-party tooling: Kevin B. Liu.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { transformSync } from 'esbuild';
import { parseModule } from './static-import-closure.mjs';

/** ARCHITECTURE §1.4, verbatim. */
export function canonicalMulberry32(a) {
  return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
/** Census seeds: zero, small, the house seeds' shape, negative, both int32 ends, a large one. */
const SEEDS = Object.freeze([0, 1, 1337, -7, 0x7fffffff, -0x80000000, 123456789]);
const DRAWS = 6;
const drawsOf = (factory) => SEEDS.map((seed) => { const next = factory(seed); return Array.from({ length: DRAWS }, () => next()); });
const GOLDEN = JSON.stringify(drawsOf(canonicalMulberry32));

const RECEIPT_RE = /\.(?:selftest|test-support|test|fixture|gencheck)\.|\/test\//;
const SCRIPT_RE = /\.(?:[cm]?[jt]s)$/;
const STREAM_ROOTS = Object.freeze(['src', 'server', 'api', 'cloudflare', 'tools']);
const SOURCE_ROOTS = Object.freeze(['src/sim', 'src/fx', 'src/world', 'src/vehicles']);
const FUNCTIONS = new Set(['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression']);
const isIncrement = (node) => node?.type === 'Literal' && typeof node.raw === 'string' && /^0x6d2b79f5$/i.test(node.raw);

/**
 * Streams pinned by `file#name`, each with why the census does not run it as a canonical stream. Shrink-only.
 */
export const PINNED_STREAMS = Object.freeze({
  'src/ui/garageSkylineKit.ts#random': 'seeded, off the step (Garage scenery): a class method stepping this.state',
  'src/sim/airSupport.ts#strikeRandom': 'seeded, on the step: one draw per strike round, the step on a hashed (seed, strike, round), no stream',
  'src/sim/camoPaint.ts#botCamoRoll': "seeded, at bot construction: mulberry32's first draw on a bot's seed, inline so the leaf imports nothing",
  'src/world/treeSprayAtlas.ts#snowRng': 'fixed-seed, off the step (a texture): a multiply-xorshift step that borrows the increment',
  'tools/jsmath-conformance.mjs#next': 'tooling: a 32-bit draw feeding a 53-bit double (the conformance corpus), not a unit stream',
});

/** Other random sources in the simulation, effects, world and vehicles, by `file#what`. Shrink-only. Spotting, the bot
 *  route planner and resolveMapId took a Math.random default until arch-3; their stream is now a required argument. */
export const PINNED_SOURCES = Object.freeze({
  'src/vehicles/materialPainter.ts#lcg': 'fixed-seed texel jitter in the paint painter, off the step; swapping it changes hash-pinned texture bytes',
  'src/vehicles/modern2.ts#park-miller': 'fixed-seed stowage placement in one kit builder at build time, off the step; swapping it regenerates modern2 geometry',
});

function walk(node, visit, stack = []) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) { for (const child of node) walk(child, visit, stack); return; }
  const here = typeof node.type === 'string' ? [...stack, node] : stack;
  if (typeof node.type === 'string') visit(node, here);
  for (const key of Object.keys(node)) if (key !== 'parent' && node[key] && typeof node[key] === 'object') walk(node[key], visit, here);
}

/** The name a function goes by: its declaration, the variable or property it initialises, or the method it is. */
function nameOf(fn, stack) {
  if (fn.id?.name) return fn.id.name;
  const parent = stack[stack.indexOf(fn) - 1];
  if (parent?.type === 'VariableDeclarator' && parent.id?.type === 'Identifier') return parent.id.name;
  if ((parent?.type === 'MethodDefinition' || parent?.type === 'Property' || parent?.type === 'PropertyDefinition') && parent.key) {
    return parent.key.name ?? String(parent.key.value);
  }
  if (parent?.type === 'TSAsExpression' || parent?.type === 'ParenthesizedExpression') return nameOf(parent, stack) ?? '(anonymous)';
  if (parent?.type === 'AssignmentExpression' && parent.left?.type === 'Identifier') return parent.left.name;
  return '(anonymous)';
}

/** Run one step function seeded through its state variable; the draws, or null when it cannot run alone. */
function runStep(source, fn, stateText) {
  if (!/^[A-Za-z_$][\w$]*$/.test(stateText)) return null;
  let js;
  try { js = transformSync(`(${source.slice(fn.start, fn.end)})`, { loader: 'ts', logLevel: 'silent' }).code.trim().replace(/;$/, ''); } catch { return null; }
  try {
    const factory = new Function(stateText, `return ${js};`);
    const draws = drawsOf((seed) => { const next = factory(seed); if (typeof next !== 'function') throw new TypeError('not a step'); return next; });
    return draws.every((row) => row.every((value) => typeof value === 'number')) ? JSON.stringify(draws) : null;
  } catch { return null; }
}

/** Run a one-parameter stream factory (`mulberry32(seed)` returning its step); the draws, or null when it cannot run alone. */
function runFactory(source, fn) {
  let js;
  try { js = transformSync(`(${source.slice(fn.start, fn.end)})`, { loader: 'ts', logLevel: 'silent' }).code.trim().replace(/;$/, ''); } catch { return null; }
  try {
    const factory = new Function(`return ${js};`)();
    const draws = drawsOf((seed) => { const next = factory(seed); if (typeof next !== 'function') throw new TypeError('not a step'); return next; });
    return draws.every((row) => row.every((value) => typeof value === 'number')) ? JSON.stringify(draws) : null;
  } catch { return null; }
}

/** Every mulberry32 step in one module: [{ key, verdict: 'canonical' | 'other' | 'unrun' }]. */
export function moduleStreams(source, file) {
  const found = [];
  const seen = new Map();
  walk(parseModule(source, file), (node, stack) => {
    if (!isIncrement(node)) return;
    const fn = [...stack].reverse().find((item) => FUNCTIONS.has(item.type));
    const assignment = [...stack].reverse().find((item) => item.type === 'AssignmentExpression' || item.type === 'VariableDeclarator');
    if (!fn) { found.push({ key: `${file}#(top level)`, verdict: 'unrun' }); return; }
    if (seen.has(fn)) return;
    const target = assignment?.type === 'VariableDeclarator' ? assignment.id : assignment?.left;
    const stateText = target ? source.slice(target.start, target.end) : '';
    let draws = runStep(source, fn, stateText);
    // A stream that keeps its state on itself (`next.state`) cannot run alone: run the one-parameter factory around it
    // instead, seeded through its parameter. Only a canonical result counts, since a factory may hash its seed first.
    if (draws === null) {
      const outer = [...stack].reverse().find((item) => item !== fn && FUNCTIONS.has(item.type) && item.end >= fn.end && item.start <= fn.start);
      const param = outer?.params?.length === 1 && outer.params[0].type === 'Identifier' ? outer.params[0].name : null;
      const factoryDraws = param ? runFactory(source, outer) : null;
      if (factoryDraws === GOLDEN) draws = factoryDraws;
    }
    const verdict = draws === null ? 'unrun' : draws === GOLDEN ? 'canonical' : 'other';
    const name = nameOf(fn, stack);
    seen.set(fn, true);
    found.push({ key: `${file}#${name}`, verdict });
  });
  return found;
}

const NATIVE_RANDOM = (node) => node.type === 'MemberExpression' && !node.computed && node.object?.type === 'Identifier' && node.object.name === 'Math'
  && node.property?.name === 'random';
/** Constants and names of the other generator families, matched as whole tokens in code (comments and strings aside). */
const LCG = new Set([1664525, 1013904223, 22695477, 69069, 0x5deece66d]);
const PARK_MILLER = new Set([16807, 48271]);
const GENERATOR_NAMES = /^(?:xorshift\w*|xoshiro\w*|splitmix\w*|sfc32|lcg\w*)$/i;

/** The other random sources in one module: ['file#Math.random' | 'file#lcg' | 'file#park-miller' | 'file#<name>']. */
export function moduleSources(source, file) {
  const found = new Set();
  walk(parseModule(source, file), (node) => {
    if (NATIVE_RANDOM(node)) found.add(`${file}#Math.random`);
    else if (node.type === 'Literal' && typeof node.value === 'number' && LCG.has(node.value)) found.add(`${file}#lcg`);
    else if (node.type === 'Literal' && typeof node.value === 'number' && PARK_MILLER.has(node.value)) found.add(`${file}#park-miller`);
    else if (node.type === 'Identifier' && GENERATOR_NAMES.test(node.name)) found.add(`${file}#${node.name}`);
  });
  return [...found];
}

const listed = (root, roots, filter) => execFileSync('git', ['ls-files', ...roots], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28 }).split('\n')
  .filter((file) => SCRIPT_RE.test(file) && !RECEIPT_RE.test(file) && !file.includes('/node_modules/') && !file.endsWith('.d.ts') && filter(file));

/** The census over a checkout: { streams, sources, violations }. `read` lets a receipt plant a module. */
export function prngCensus({ root = process.cwd(), read = (file) => readFileSync(resolve(root, file), 'utf8'), streamFiles = null, sourceFiles = null,
  pinnedStreams = PINNED_STREAMS, pinnedSources = PINNED_SOURCES } = {}) {
  const streamList = streamFiles ?? listed(root, STREAM_ROOTS, (file) => /0x6d2b79f5/i.test(read(file)));
  const sourceList = sourceFiles ?? listed(root, SOURCE_ROOTS, (file) => !file.includes('.generated.'));
  const streams = streamList.flatMap((file) => moduleStreams(read(file), file));
  const sources = sourceList.flatMap((file) => moduleSources(read(file), file));
  const violations = [];
  const offStream = new Set();
  for (const { key, verdict } of streams) {
    if (verdict === 'canonical') continue;
    offStream.add(key);
    if (!Object.hasOwn(pinnedStreams, key)) violations.push(`${key}: ${verdict === 'other' ? 'draws another sequence than' : 'cannot be run as'} the canonical mulberry32 (ARCHITECTURE §1.4)`);
  }
  for (const key of Object.keys(pinnedStreams)) if (!offStream.has(key)) violations.push(`pinned stream gone or now canonical (unpin it): ${key}`);
  const sourceSet = new Set(sources);
  for (const key of sourceSet) if (!Object.hasOwn(pinnedSources, key)) violations.push(`${key}: a random source in the simulation, effects, world or vehicles outside mulberry32 (ARCHITECTURE §1.4)`);
  for (const key of Object.keys(pinnedSources)) if (!sourceSet.has(key)) violations.push(`pinned random source gone (unpin it): ${key}`);
  return { streams, sources: [...sourceSet].sort(), violations };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { streams, sources, violations } = prngCensus();
  for (const line of violations) console.log(line);
  console.log(`prng-census: ${streams.filter((stream) => stream.verdict === 'canonical').length} canonical streams of ${streams.length}; `
    + `${sources.length} other sources (pinned); ${violations.length} violations`);
  process.exitCode = violations.length ? 1 : 0;
}
