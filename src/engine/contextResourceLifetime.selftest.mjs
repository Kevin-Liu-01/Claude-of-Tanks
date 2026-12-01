import assert from 'node:assert/strict';
import { installContextResourceLifetime } from './contextResourceLifetime.ts';

const families = ['Buffer', 'Texture', 'Framebuffer', 'Renderbuffer', 'Program',
  'Shader', 'VertexArray', 'Query', 'Sampler', 'TransformFeedback', 'Sync'];
const canvas = new EventTarget();
const gl = {};
const errors = [], deleted = [];
let nativeGeneration = 0, failAllocation = false;
for (const family of families) {
  gl[family === 'Sync' ? 'fenceSync' : 'create' + family] = function (...args) {
    assert.equal(this, gl);
    if (failAllocation) return null;
    return { family, generation: nativeGeneration, args };
  };
  gl['delete' + family] = function (handle) {
    assert.equal(this, gl);
    if (!handle) return;
    if (handle.family !== family || handle.generation !== nativeGeneration) errors.push(1282);
    else deleted.push(handle);
  };
}
// a program's attached shaders (attachShader records them, as the browser's WebGLProgram does)
const attached = new Map();
gl.attachShader = function (program, shader) { (attached.get(program) ?? attached.set(program, []).get(program)).push(shader); };
gl.getAttachedShaders = function (program) {
  assert.equal(this, gl);
  if (program.generation !== nativeGeneration) { errors.push(1282); return null; }
  return [...(attached.get(program) ?? [])];
};
const originalCreate = gl.createTexture, originalDelete = gl.deleteTexture, originalDeleteProgram = gl.deleteProgram;
const guard = installContextResourceLifetime(gl, canvas);
const allocate = () => families.map(f => gl[f === 'Sync' ? 'fenceSync' : 'create' + f](42, 9));
const dispose = handles => handles.forEach((h, i) => gl['delete' + families[i]](h));
const old = allocate();
assert.deepEqual(old[0].args, [42, 9], 'creation forwards arguments');
const live = allocate();
dispose(live);
assert.equal(deleted.length, families.length, 'same-context disposal stays native');
// a program released undrawn (three never reached onFirstUse) gives up its two shaders with it
{
  const program = gl.createProgram(), vs = gl.createShader(35633), fs = gl.createShader(35632);
  gl.attachShader(program, vs); gl.attachShader(program, fs);
  const before = deleted.length;
  gl.deleteProgram(program);
  assert.deepEqual(deleted.slice(before), [vs, fs, program], 'the attached shaders, then the program');
  // control: the native deleteProgram alone (the leak) leaves both shaders undeleted
  const p2 = gl.createProgram(), v2 = gl.createShader(35633), f2 = gl.createShader(35632);
  gl.attachShader(p2, v2); gl.attachShader(p2, f2);
  const mark = deleted.length;
  originalDeleteProgram.call(gl, p2);
  assert.deepEqual(deleted.slice(mark), [p2], 'control: native deleteProgram deletes the program alone');
  deleted.length = before;
}
// Model browser invalidation and Three retaining old disposal listeners.
nativeGeneration++;
canvas.dispatchEvent(new Event('webglcontextlost'));
{
  // a lost generation's program with shaders attached: no getAttachedShaders on its invalid handle, no native delete
  const p = old[families.indexOf('Program')];
  gl.attachShader(p, old[families.indexOf('Shader')]);
}
dispose(old);
assert.deepEqual(errors, [], 'stale geometry, targets, programs and queries never reach native deletes');
assert.equal(deleted.length, families.length);
const restored = allocate();
dispose(restored);
assert.equal(deleted.length, families.length * 2, 'restored resources still release normally');
nativeGeneration++;
canvas.dispatchEvent(new Event('webglcontextlost'));
dispose(old); dispose(restored);
assert.deepEqual(errors, [], 'multiple restore generations retire correctly');
const current = gl.createBuffer();
gl.deleteTexture(current);
assert.deepEqual(errors, [1282], 'wrong-type current resource errors are not swallowed');
gl.deleteTexture({ family: 'Texture', generation: -1 });
assert.deepEqual(errors, [1282, 1282], 'unknown resources retain native error reporting');
gl.deleteTexture(null);
failAllocation = true;
assert.equal(gl.createBuffer(), null, 'context-lost/null allocations are not tracked');
guard.dispose();
assert.equal(gl.createTexture, originalCreate);
assert.equal(gl.deleteTexture, originalDelete);
assert.equal(gl.deleteProgram, originalDeleteProgram, 'the shader-releasing deleteProgram restores to native too');
console.log('contextResourceLifetime: live cleanup, two restored generations, all 11 GL resource families, the shaders of a deleted program released (native control leaks them), and native error negative controls passed');
