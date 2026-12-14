// gl-census-weak.selftest (weak-gl-census-284): the Garage-return probe's GL census holds no GL object strongly. Chrome deletes
// a WebGL object the page no longer references at GC, as delete*() does (battle-growth-281's probe: renderer webgl 403 -> ~0 MB),
// so a strong hold in the census pinned every object the game releases by GC for the page's life and inflated M3/M3'.
// On a stub context in node: a dropped buffer, texture and shader leave `live` at GC and count in `released`; a deleted
// buffer leaves `live` and never counts as released; a held one stays live; a dropped texture's bytes leave the byte census.
// Controls, each the census's own source with one substitution: shaderInfo as a strong Map keeps the dropped shader; the
// per-kind live sets as strong Sets keep every dropped object. Both must fail the weak-release check.
import assert from 'node:assert/strict';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { installGlCensus } from './garage-return-memory.mjs';

setFlagsFromString('--expose-gc');
const gc = runInNewContext('gc');
const settle = async () => {
  for (let i = 0; i < 6; i++) { await new Promise((r) => setTimeout(r, 0)); gc(); }
  await new Promise((r) => setTimeout(r, 0));
};

const TEXTURE_2D = 0x0de1, RGBA = 0x1908, UNSIGNED_BYTE = 0x1401;
/** A census installed on a fresh stub context class; the scenario's census after GC. */
async function probe(install) {
  const saved = { gl: globalThis.WebGL2RenderingContext, doc: globalThis.Document, win: globalThis.window };
  class Ctx {
    constructor() { this.RGBA = RGBA; this.UNSIGNED_BYTE = UNSIGNED_BYTE; }
    createBuffer() { return {}; } deleteBuffer() {}
    createTexture() { return {}; } deleteTexture() {} activeTexture() {} bindTexture() {} texImage2D() {}
    createShader() { return {}; } deleteShader() {} shaderSource() {} attachShader() {}
    createProgram() { return {}; } deleteProgram() {}
  }
  globalThis.WebGL2RenderingContext = Ctx;
  globalThis.Document = class { createElement() { return {}; } };
  globalThis.window = {};
  try {
    install({ shaders: true });
    const gl = new Ctx();
    const texture = (side) => {
      const t = gl.createTexture();
      gl.bindTexture(TEXTURE_2D, t);
      gl.texImage2D(TEXTURE_2D, 0, RGBA, side, side, 0, RGBA, UNSIGNED_BYTE, null);
      gl.bindTexture(TEXTURE_2D, null); // the byte census keeps the bound texture per unit; unbound, nothing else holds it
      return t;
    };
    const shader = (name) => { const s = gl.createShader(); gl.shaderSource(s, `#define SHADER_NAME ${name}\nvoid main(){}`); return s; };
    const held = { buffer: gl.createBuffer(), texture: texture(1024), shader: shader('held') }; // 4 MB
    gl.deleteBuffer(gl.createBuffer());
    (() => { for (let i = 0; i < 3; i++) gl.createBuffer(); texture(2048); shader('dropped'); })(); // 16 MB dropped
    await settle();
    const census = window.__GL_CENSUS();
    assert.ok(held.buffer && held.texture && held.shader);
    return census;
  } finally {
    globalThis.WebGL2RenderingContext = saved.gl;
    if (saved.doc === undefined) delete globalThis.Document; else globalThis.Document = saved.doc;
    if (saved.win === undefined) delete globalThis.window; else globalThis.window = saved.win;
  }
}

/** The weak-release check: the names of the clauses a census breaks (none for a weak census). */
function releaseFailures(c) {
  const fail = [];
  if (c.created.buffer !== 5) fail.push(`created buffer ${c.created.buffer}`);
  if (c.live.buffer !== 1) fail.push(`live buffer ${c.live.buffer}`);
  if ((c.released?.buffer ?? 0) !== 3) fail.push(`released buffer ${c.released?.buffer ?? 0}`);
  if (c.live.texture !== 1) fail.push(`live texture ${c.live.texture}`);
  if ((c.released?.texture ?? 0) !== 1) fail.push(`released texture ${c.released?.texture ?? 0}`);
  if (c.live.shader !== 1) fail.push(`live shader ${c.live.shader}`);
  if ((c.released?.shader ?? 0) !== 1) fail.push(`released shader ${c.released?.shader ?? 0}`);
  if (c.shaders?.byState?.unattached !== 1) fail.push(`unattached shaders ${c.shaders?.byState?.unattached}`);
  if (c.bytes?.totalMb !== 4) fail.push(`bytes totalMb ${c.bytes?.totalMb}`);
  return fail;
}

// the census as shipped
const weak = await probe(installGlCensus);
assert.deepEqual(releaseFailures(weak), [], `the GL census releases every dropped object at GC: ${JSON.stringify(weak)}`);
assert.deepEqual(weak.released, { buffer: 3, texture: 1, shader: 1 }, 'the deleted buffer never counts as released');

/** The census's source with `from` replaced once (the count is asserted, so a control never runs unchanged code). */
const variant = (from, to) => {
  const src = installGlCensus.toString();
  assert.equal(src.split(from).length - 1, 1, `control: "${from}" occurs once in installGlCensus`);
  return new Function(`return (${src.replace(from, to)});`)();
};

// control (a): shaderInfo as a strong Map keeps the dropped shader; buffers and textures still release
const strongMap = await probe(variant('const shaderInfo = new WeakMap();', 'const shaderInfo = new Map();'));
assert.deepEqual(releaseFailures(strongMap), ['live shader 2', 'released shader 0', 'unattached shaders 2'],
  `control (a): a strong shaderInfo Map fails only the shader clauses: ${JSON.stringify(strongMap)}`);

// control (b): strong live Sets keep every dropped object and its bytes
const strongSets = await probe(variant('.map((key) => [key, new WeakLive(key)]));', '.map((key) => [key, new Set()]));'));
assert.deepEqual(releaseFailures(strongSets), ['live buffer 4', 'released buffer 0', 'live texture 2', 'released texture 0',
  'live shader 2', 'released shader 0', 'unattached shaders 2', 'bytes totalMb 20'],
  `control (b): strong live Sets fail every release clause: ${JSON.stringify(strongSets)}`);

console.log('gl-census-weak.selftest: the GL census holds GL objects weakly (a dropped buffer, texture and shader leave live at GC and count released, a deleted one never does, a held one stays, a dropped texture leaves the byte census); a strong shaderInfo Map and strong live Sets each fail the check');
