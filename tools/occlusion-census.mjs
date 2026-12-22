#!/usr/bin/env node
// Occlusion census (2026-12-21, occlusion-cull-287): which colour-pass draws of a real battle frame put no sample on the
// screen because terrain, buildings or anything else stands in front of them. An oracle, not a culler: the frame's own
// draws are submitted again with the game's own programs (alpha tests, wind, skinning and all), depth and colour writes
// off, each inside its own ANY_SAMPLES_PASSED query, against a depth buffer laid by (a) every draw or (b) the occluders
// alone (terrain and buildings). A draw with no sample even on an empty depth buffer (z: outside the view or under a
// pixel) is hidden by nothing and counts in no arm. (c) is the part of (b) whose world bounding box is hidden too: what a
// bounds-based culler could reach; (t) the same behind terrain alone; (w) the draws of vehicles whose one box, around the
// whole vehicle, is hidden. The queries are read frames later, which an oracle can afford and a renderer cannot.
//
//   node tools/occlusion-census.mjs --root=<checkout with dist> [--maps=verdant,...] [--tier=desktop|mobile]
//     [--viewport=1920x1080] [--live-s=40] [--rides=6] [--query=<page query>] [--out=<dir>] [--tag=<tag>]
//     [--gate [--live-frames=120] [--lift=6] [--shrink=12]] [--free-cull [--cycles=16] [--block-frames=40]] [--views=chase,drive,sniper]
//
// Staging: the frame-budget probe's (14 v 14, the pinned roster, High pinned before boot, textures awaited), but the
// battle runs --live-s seconds before it freezes, so the tanks stand where bots go. Poses ride those tanks: `chase` (the
// game's default chase framing, along the turret), `drive` (the same 25 m further along the heading), `sniper` (the
// gunner's eye at zoom 4, down the gun), and one `centre-far` overview. --free-cull then takes a set out of the colour pass at no
// cost (casters keep their shadow through the shadow-only layer): `hidden` is (c), `empty` is (z), `off2` is a second
// untouched arm for the A/A spread, in mirrored blocks; it reads the main thread's
// thread-clock time per frame (CDP Performance.ThreadTime): the most any culler of this kind could save.
// --gate --free-cull times the engine's own gate (off, pools alone, ground alone, both, off again) the same way.
// Controls: a planted cube under the ground must read hidden and one before the lens visible, at every pose.
import path from 'node:path';
import os from 'node:os';
import { mkdirSync, writeFileSync } from 'node:fs';
import puppeteer from 'puppeteer';
import { launchGuardedBrowser } from './browser-launch.mjs';
import { openCaptureHold } from './capture-hold.mjs';
import { MAP_PROBE_BROWSER_ARGS, beginSoloBattle, isMainModule, sleep } from './map-probe-runtime.mjs';
import { BOOT_LOADED_EXPRESSION } from './game-readiness.mjs';
import { settleResidencyTerrain } from './world-residency-acquisition.mjs';
import { awaitTextures, foreignGpuCpu, freezeBattle, grassSettled, installObservers, openPreview, pinnedOpponents, poseView } from './frame-budget-probe.mjs';
import { installFramePassTimer, summarizePassFrames } from './frame-pass-timer.mjs';

/** Buildings and ground: a draw under one of these names lays the occluder depth. */
export const OCCLUDER_NAMES = ['terrain', 'props-bucket-', 'structure', 'building', 'landmark', 'baked-'];

/**
 * Page side: one frame's colour-pass draws, each tested against the full depth (a), the occluders' depth (b) and, by its
 * world box, the occluders' depth again (c). Resolves { rows, controls, totals } once the queries are readable.
 */
export function occlusionFrame({ occluders, plant = true, skip = 0 }) {
  const D = window.__DEBUG, R = D.renderer, scene = D.scene, cam = D.camera, gl = R.getContext();
  const chain = (o) => { const out = []; for (let p = o; p && p !== scene; p = p.parent) if (p.name) out.push(p.name); return out; };
  const kindOf = (names) => {
    if (names.some((n) => /^tank_/.test(n))) return 'vehicle';
    for (const [k, re] of [['terrain', /^terrain/], ['vegetation', /tree|forest|bush|grass|vegetation|canopy|hedge/i], ['horizon', /horizon|pano|vista|border|hinterland|outland/i],
      ['water', /water|ocean|river/i], ['props', /props|destructible|baked|rock|structure|building|wreck/i], ['sky', /sky|cloud|sun|moon|star/i]]) if (names.some((n) => re.test(n))) return k;
    return 'other';
  };
  const vehicleRoot = (o) => { let r = o; for (let p = o; p && p !== scene; p = p.parent) if (/^tank_/.test(p.name || '')) r = p; return r; };
  const isOccluder = (names) => names.some((n) => occluders.some((p) => n.startsWith(p)));
  // --- planted controls: two cubes that borrow an ordinary mesh's class and geometry classes
  const planted = [];
  if (plant) {
    if (window.__OC_PLANT) planted.push(...window.__OC_PLANT);
    else {
      // three's classes are not exposed: the base class of each kind is the one with the shortest prototype chain
      const depth = (o) => { let n = 0; for (let p = Object.getPrototypeOf(o); p; p = Object.getPrototypeOf(p)) n++; return n; };
      const best = { mesh: null, geometry: null, attribute: null }; let basic = null;
      const offer = (k, o) => { if (o && (!best[k] || depth(o) < depth(best[k]))) best[k] = o; };
      scene.traverse((o) => {
        if (o.isMesh && !o.isInstancedMesh && !o.isBatchedMesh && !o.isSkinnedMesh) offer('mesh', o);
        if (o.geometry) { offer('geometry', o.geometry); const a = o.geometry.attributes.position; if (a && !a.isInterleavedBufferAttribute) offer('attribute', a); }
        const m = o.material; if (!basic && m && !Array.isArray(m) && m.type === 'MeshBasicMaterial') basic = m;
      });
      const p = []; const f = [[0, 1, 2, 0, 2, 3], [4, 6, 5, 4, 7, 6], [0, 4, 5, 0, 5, 1], [3, 2, 6, 3, 6, 7], [0, 3, 7, 0, 7, 4], [1, 5, 6, 1, 6, 2]];
      const c = [[-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1], [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]];
      for (const face of f) for (const i of face) p.push(...c[i]);
      const g = new best.geometry.constructor(); g.setAttribute('position', new best.attribute.constructor(new Float32Array(p), 3));
      for (const name of ['oc-control-hidden', 'oc-control-visible']) {
        const m = new best.mesh.constructor(g, new basic.constructor({ side: 2 })); m.name = name; planted.push(m);
      }
      window.__OC_PLANT = planted.slice();
    }
    const V = cam.position.constructor; const dir = cam.getWorldDirection(new V()).normalize();
    // under the ground where the view's axis first runs 6 m below it: on screen, behind terrain
    const hf = D.world.heightField; const at = cam.position.clone(); let m = 6, buried = false;
    for (; m < 900 && !buried; m += 3) { at.copy(cam.position).addScaledVector(dir, m); buried = Math.max(Math.abs(at.x), Math.abs(at.z)) < 500 && at.y < hf.getHeightAt(at.x, at.z) - 6; }
    planted[0].visible = buried; planted[0].position.copy(at); planted[0].scale.setScalar(Math.max(0.3, Math.min(2, m / 60)));
    planted[1].position.copy(cam.position).addScaledVector(dir, 3); planted[1].scale.setScalar(0.02);
    for (const m of planted) scene.add(m);
  }
  const boxProgram = (() => {
    if (window.__OC_BOX) return window.__OC_BOX;
    const sh = (t, s) => { const x = gl.createShader(t); gl.shaderSource(x, s); gl.compileShader(x); if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(x)); return x; };
    const p = gl.createProgram();
    gl.attachShader(p, sh(gl.VERTEX_SHADER, `#version 300 es
      uniform mat4 vp; uniform vec3 lo, hi;
      void main(){ int i = gl_VertexID; int f[36] = int[36](0,1,2,0,2,3,4,6,5,4,7,6,0,4,5,0,5,1,3,2,6,3,6,7,0,3,7,0,7,4,1,5,6,1,6,2);
        int k = f[i]; vec3 u = vec3((k==1||k==2||k==5||k==6)?1.:0., (k==2||k==3||k==6||k==7)?1.:0., k>=4?1.:0.); gl_Position = vp * vec4(mix(lo,hi,u),1.); }`));
    gl.attachShader(p, sh(gl.FRAGMENT_SHADER, '#version 300 es\nprecision mediump float; out vec4 c; void main(){ c = vec4(0.); }'));
    gl.linkProgram(p);
    return (window.__OC_BOX = { p, vao: gl.createVertexArray(), vp: gl.getUniformLocation(p, 'vp'), lo: gl.getUniformLocation(p, 'lo'), hi: gl.getUniformLocation(p, 'hi') });
  })();
  const V3 = cam.position.constructor, M4 = cam.matrixWorld.constructor;
  /** World box of a drawn object: every instance of an instanced draw, half a metre of sway. */
  const worldBox = (o) => {
    const g = o.geometry; const lo = new V3(Infinity, Infinity, Infinity), hi = new V3(-Infinity, -Infinity, -Infinity); const v = new V3(), m = new M4();
    if (o.isBatchedMesh || o.isSkinnedMesh) {
      if (typeof o.computeBoundingSphere !== 'function') return null;
      const keep = o.boundingSphere; o.boundingSphere = null; o.computeBoundingSphere(); const s = o.boundingSphere; o.boundingSphere = keep;
      if (!s || !(s.radius >= 0)) return null;
      const c = s.center.clone().applyMatrix4(o.matrixWorld), r = s.radius * o.matrixWorld.getMaxScaleOnAxis() + 0.5;
      return { lo: [c.x - r, c.y - r, c.z - r], hi: [c.x + r, c.y + r, c.z + r] };
    }
    const had = g.boundingBox; if (!had) g.computeBoundingBox(); const b = g.boundingBox; if (!had) g.boundingBox = null;
    if (!b || !isFinite(b.min.x)) return null;
    const n = o.isInstancedMesh ? o.count : 1; if (n > 20000 || g.isInstancedBufferGeometry) return null;
    for (let i = 0; i < n; i++) {
      if (o.isInstancedMesh) { o.getMatrixAt(i, m); m.premultiply(o.matrixWorld); } else m.copy(o.matrixWorld);
      for (let k = 0; k < 8; k++) { v.set(k & 1 ? b.max.x : b.min.x, k & 2 ? b.max.y : b.min.y, k & 4 ? b.max.z : b.min.z).applyMatrix4(m); lo.min(v); hi.max(v); }
    }
    return { lo: [lo.x - 0.5, lo.y - 0.5, lo.z - 0.5], hi: [hi.x + 0.5, hi.y + 0.5, hi.z + 0.5] };
  };

  return new Promise((resolve, reject) => {
    const scenePass = D.post.sceneAA; const target = scenePass.sceneTarget;
    const origRender = R.render; let done = false, left = skip; // (skip: a split frame's later panes)
    const finish = (rows, controls) => {
      const pending = rows.flatMap((r) => [r.qz, r.qa, r.qb, r.qc, r.qt, r.hull?.q].filter(Boolean)); let tries = 0;
      const poll = () => {
        if (pending.some((q) => !gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) && ++tries < 600) { requestAnimationFrame(poll); return; }
        const read = (q) => (q ? !!gl.getQueryParameter(q, gl.QUERY_RESULT) : true);
        for (const r of rows) { r.vz = read(r.qz); r.va = read(r.qa); r.vb = read(r.qb); r.vc = read(r.qc); r.vt = read(r.qt); if (r.hull) r.vw = read(r.hull.q); }
        for (const q of new Set(pending)) gl.deleteQuery(q);
        for (const r of rows) for (const k of ['qz', 'qa', 'qb', 'qc', 'qt', 'hull']) delete r[k];
        for (const m of planted) m.removeFromParent();
        const setOf = (test) => { const m = new Map(); for (const r of rows) m.set(r.o, (m.get(r.o) ?? true) && test(r)); return [...m].filter(([o, all]) => all && !planted.includes(o)).map(([o]) => o); };
        window.__OC_SETS = { hidden: setOf((r) => r.vz && !r.vb && !r.vc), empty: setOf((r) => !r.vz) };
        const out = rows.map(({ o, ...r }) => r);
        resolve({ timedOut: tries >= 600, controls: { hidden: out.find((r) => r.name === 'oc-control-hidden') ?? null, visible: out.find((r) => r.name === 'oc-control-visible') ?? null },
          rows: out.filter((r) => !r.name.startsWith('oc-control')), planted: controls });
      };
      requestAnimationFrame(poll);
    };
    R.render = function (sc, camera) {
      if (done || camera !== cam || sc !== scene || R.getRenderTarget() !== target) return origRender.call(this, sc, camera);
      if (left-- > 0) return origRender.call(this, sc, camera);
      done = true;
      // what this very pass left out (engine/viewGate.ts lists it): back in for the oracle, and marked
      const gated = new Set(window.__VIEW_GATE?.hidden ?? []); window.__VIEW_GATE?.restore?.();
      const isGated = (o) => { for (let p = o; p; p = p.parent) if (gated.has(p)) return true; return false; };
      const real = { inval: gl.invalidateFramebuffer, clear: gl.clear, depthMask: gl.depthMask, colorMask: gl.colorMask, shadow: R.shadowMap.render, direct: R.renderBufferDirect, auto: scene.matrixWorldAutoUpdate };
      const rows = []; const index = new Map(); const count = new Map();
      const nth = (m, k) => { const n = m.get(k) ?? 0; m.set(k, n + 1); return n; }; // one draw key can be submitted twice (a double pass)
      try {
        gl.invalidateFramebuffer = () => {};
        // 0: the ordinary frame, its draws listed in order
        R.renderBufferDirect = function (camera2, sc2, geometry, material, object, group) {
          if (sc2 === scene) {
            const t0 = R.info.render.triangles, c0 = R.info.render.calls;
            real.direct.call(this, camera2, sc2, geometry, material, object, group);
            const calls = R.info.render.calls - c0;
            if (calls > 0) {
              const names = chain(object);
              const key = `${object.id}|${group ? group.start : -1}|${material.id}|${material.side}`;
              const row = { o: object, name: (object.name || names[0] || object.type).slice(0, 60), kind: kindOf(names), path: names.slice(-2).reverse().join('/').slice(0, 60),
                type: object.isInstancedMesh ? 'instanced' : object.isBatchedMesh ? 'batched' : 'mesh', tris: R.info.render.triangles - t0, calls,
                tank: names.find((n) => /^tank_/.test(n)) ? vehicleRoot(object).id : null, gated: gated.size > 0 && isGated(object), cast: !!object.castShadow, transparent: !!material.transparent, occ: !material.transparent && names.some((n) => n === 'terrain') ? 1 : isOccluder(names) && !material.transparent ? 2 : 0 };
              rows.push(row); index.set(`${key}#${nth(count, key)}`, row);
            }
            return;
          }
          return real.direct.call(this, camera2, sc2, geometry, material, object, group);
        };
        origRender.call(R, sc, camera);
        real.shadow = R.shadowMap.render; // (the gate holds this render until its first call: the one to put back is under it)
        // the later passes repeat the scene pass: no clears, no shadow maps, no matrix walk, no writes but the lay's depth
        const pass = (mode, field, level = 0) => {
          const seen = new Map(); const laying = mode === 'lay';
          R.shadowMap.render = () => {}; scene.matrixWorldAutoUpdate = false;
          gl.clear = () => {}; gl.colorMask = () => {}; gl.depthMask = laying ? real.depthMask : () => {};
          real.colorMask.call(gl, false, false, false, false);
          if (!laying) real.depthMask.call(gl, false);
          R.renderBufferDirect = function (camera2, sc2, geometry, material, object, group) {
            if (sc2 !== scene) return;
            const key = `${object.id}|${group ? group.start : -1}|${material.id}|${material.side}`;
            const row = index.get(`${key}#${nth(seen, key)}`);
            if (laying) { if (row?.occ === level) real.direct.call(this, camera2, sc2, geometry, material, object, group); return; }
            if (!row || row[field]) return;
            const q = gl.createQuery(); gl.beginQuery(gl.ANY_SAMPLES_PASSED, q);
            real.direct.call(this, camera2, sc2, geometry, material, object, group);
            gl.endQuery(gl.ANY_SAMPLES_PASSED); row[field] = q;
          };
          R.resetState(); R.setRenderTarget(target);
          real.colorMask.call(gl, false, false, false, false); if (!laying) real.depthMask.call(gl, false);
          origRender.call(R, sc, camera);
          gl.clear = real.clear; gl.colorMask = real.colorMask; gl.depthMask = real.depthMask;
          R.resetState(); R.setRenderTarget(target);
        };
        const keepAuto = R.autoClear; R.autoClear = false;
        pass('query', 'qa');
        gl.depthMask(true); gl.clearDepth(1); gl.clear(gl.DEPTH_BUFFER_BIT);
        pass('query', 'qz'); // nothing in front at all
        const boxes = new Map(), hulls = new Map();
        for (const r of rows) {
          if (!boxes.has(r.o)) boxes.set(r.o, worldBox(r.o)); const b = boxes.get(r.o); if (r.tank === null) continue;
          const h = hulls.get(r.tank) ?? { lo: [Infinity, Infinity, Infinity], hi: [-Infinity, -Infinity, -Infinity], whole: true }; hulls.set(r.tank, h);
          if (!b) h.whole = false; else for (let k = 0; k < 3; k++) { h.lo[k] = Math.min(h.lo[k], b.lo[k]); h.hi[k] = Math.max(h.hi[k], b.hi[k]); }
        }
        const e = new V3().setFromMatrixPosition(cam.matrixWorld); const pad = cam.near + 1.5;
        /** Each box against the depth laid so far; a box round the lens is never hidden. */
        const boxPass = (each) => {
          R.resetState(); R.setRenderTarget(target);
          gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND); gl.disable(gl.SCISSOR_TEST); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(false); gl.colorMask(false, false, false, false);
          gl.useProgram(boxProgram.p); gl.bindVertexArray(boxProgram.vao);
          gl.uniformMatrix4fv(boxProgram.vp, false, new Float32Array(new M4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse).elements));
          each((b) => {
            if (!b || b.whole === false || (e.x > b.lo[0] - pad && e.x < b.hi[0] + pad && e.y > b.lo[1] - pad && e.y < b.hi[1] + pad && e.z > b.lo[2] - pad && e.z < b.hi[2] + pad)) return null;
            gl.uniform3fv(boxProgram.lo, b.lo); gl.uniform3fv(boxProgram.hi, b.hi);
            const q = gl.createQuery(); gl.beginQuery(gl.ANY_SAMPLES_PASSED, q); gl.drawArrays(gl.TRIANGLES, 0, 36); gl.endQuery(gl.ANY_SAMPLES_PASSED); return q;
          });
          gl.bindVertexArray(null); gl.useProgram(null); R.resetState(); R.setRenderTarget(target);
        };
        // (b): the occluders' depth alone, the terrain first
        gl.depthMask(true); gl.clear(gl.DEPTH_BUFFER_BIT);
        pass('lay', null, 1);
        boxPass((test) => { for (const r of rows) r.qt = test(boxes.get(r.o)); });
        pass('lay', null, 2);
        pass('query', 'qb');
        boxPass((test) => { for (const r of rows) r.qc = test(boxes.get(r.o)); for (const h of hulls.values()) h.q = test(h); });
        for (const r of rows) if (r.tank !== null) r.hull = hulls.get(r.tank);
        R.autoClear = keepAuto;
      } catch (error) { reject(error); } finally {
        gl.invalidateFramebuffer = real.inval; gl.clear = real.clear; gl.depthMask = real.depthMask; gl.colorMask = real.colorMask;
        R.shadowMap.render = real.shadow; R.renderBufferDirect = real.direct; scene.matrixWorldAutoUpdate = real.auto; R.render = origRender;
        gl.depthMask(true); gl.colorMask(true, true, true, true); R.resetState(); R.setRenderTarget(target);
      }
      finish(rows, planted.length);
      return undefined;
    };
  });
}

/** Page side: what the gate left out of one live pass, drawn and not drawn, as pixels: the scene target read after the pass
 * as the gate had it (A), with everything back (B), and as the gate had it again (A2: the renderer's own floor). */
export function gatePixels() {
  const D = window.__DEBUG, R = D.renderer, scene = D.scene, cam = D.camera, target = D.post.sceneAA.sceneTarget;
  return new Promise((resolve) => {
    const orig = R.render; let done = false;
    R.render = function (sc, camera) {
      if (done || camera !== cam || sc !== scene || R.getRenderTarget() !== target) return orig.call(this, sc, camera);
      done = true; R.render = orig;
      const gated = [...(window.__VIEW_GATE?.hidden ?? [])]; window.__VIEW_GATE?.restore?.(); const w = target.width, h = target.height;
      const ranges = new Map(gated.filter((o) => o.isInstancedMesh).map((o) => [o.geometry, { ...o.geometry.drawRange }]));
      const put = (o, hide) => { const r = ranges.get(o.geometry); if (r) o.geometry.setDrawRange(r.start, hide ? Math.min(3, r.count) : r.count); else o.visible = !hide; }; // (the pools shortened, as the gate leaves them)
      const shot = (hide) => {
        for (const o of gated) put(o, hide);
        R.setRenderTarget(target); R.clear(true, true, true); orig.call(R, sc, camera);
        const px = new Uint16Array(w * h * 4); R.readRenderTargetPixels(target, 0, 0, w, h, px); R.setRenderTarget(target); return px;
      };
      const a = shot(true), b = shot(false), a2 = shot(true);
      const diff = (x, y) => { let n = 0; for (let i = 0; i < x.length; i += 4) if (x[i] !== y[i] || x[i + 1] !== y[i + 1] || x[i + 2] !== y[i + 2] || x[i + 3] !== y[i + 3]) n++; return n; };
      let lit = 0; for (let i = 0; i < a.length; i += 4) if (a[i] || a[i + 1] || a[i + 2]) lit++;
      for (const o of gated) put(o, false);
      resolve({ gated: gated.length, ab: diff(a, b), aa: diff(a, a2), lit, pixels: w * h });
      return undefined;
    };
  });
}

/** Page side: the tanks the poses ride (alive, both sides, spread), each with its nearest living enemy. */
export function sampleRides(count) {
  const tanks = window.__DEBUG.game.tanks.filter((t) => t.state && !(t.state.hp <= 0) && !t.dead && !t.destroyed);
  const teams = [...new Set(tanks.map((t) => t.team))]; const picked = [];
  for (const team of teams) {
    const side = tanks.filter((t) => t.team === team).sort((a, b) => a.state.pos.x - b.state.pos.x || a.state.pos.z - b.state.pos.z);
    const n = Math.min(side.length, Math.ceil(count / teams.length));
    for (let i = 0; i < n; i++) picked.push(side[Math.floor((i + 0.5) * side.length / n)]);
  }
  return picked.map((t) => {
    let near = null, best = Infinity;
    for (const o of tanks) if (o.team !== t.team) { const d = Math.hypot(o.state.pos.x - t.state.pos.x, o.state.pos.z - t.state.pos.z); if (d < best) { best = d; near = o; } }
    return { id: String(t.id), spec: t.specId, team: t.team, pos: [t.state.pos.x, t.state.pos.y, t.state.pos.z], yaw: t.state.yaw, turret: t.state.turretYaw ?? 0, gun: t.state.gunPitch ?? 0, h: t.spec?.dims?.heightM ?? 2.4,
      enemy: near ? [near.state.pos.x, near.state.pos.y, near.state.pos.z] : null, enemyM: Math.round(best) };
  });
}

/** Page side: put the camera at one ride's view: the game's own chase framing (13 m back at -10 degrees, the pivot a metre
 * over the turret roof, a 60-degree lens) looking where the turret looks, or the gunner's eye down the gun at zoom 4. */
export function rideView({ ride, kind }) {
  const D = window.__DEBUG, V = D.camera.position.constructor, hf = D.world.heightField;
  const ahead = kind === 'drive' ? 25 : 0; const x = ride.pos[0] + Math.sin(ride.yaw) * ahead, z = ride.pos[2] + Math.cos(ride.yaw) * ahead;
  const y = ahead ? hf.getHeightAt(x, z) : ride.pos[1]; const aim = ride.yaw + (kind === 'drive' ? 0 : ride.turret); const ux = Math.sin(aim), uz = Math.cos(aim);
  if (kind === 'sniper') {
    const p = Math.max(-0.12, Math.min(0.12, ride.gun)); const cam = new V(x + ux * 2.5, y + ride.h * 0.9, z + uz * 2.5);
    D.rig.setExternalPose(cam, new V(cam.x + ux * 100, cam.y + Math.tan(p) * 100, cam.z + uz * 100), 60 / 4);
  } else {
    const back = 13 * Math.cos(Math.PI / 18), cx = x - ux * back, cz = z - uz * back; const cy = Math.max(y + ride.h + 1 + 13 * Math.sin(Math.PI / 18), hf.getHeightAt(cx, cz) + 1);
    D.rig.setExternalPose(new V(cx, cy, cz), new V(x, y + ride.h + 1, z), 60);
  }
}

/** Page side: a camera that keeps moving over the running battle: each step cuts to another tank and kind of view, and a
 * per-frame driver then turns it (up to 220 degrees a second), rides the tank and zooms. */
export function startLiveCamera() {
  const D = window.__DEBUG, V = D.camera.position.constructor, hf = D.world.heightField; const S = (window.__OC_LIVE = { on: true, tank: null, kind: 0, spin: 0, yaw: 0, last: performance.now() });
  const tick = (now) => {
    if (!S.on) return; const dt = Math.min(0.1, (now - S.last) / 1000); S.last = now;
    if (S.tank) {
      const p = S.tank.state.pos, h = S.tank.spec?.dims?.heightM ?? 2.4; S.yaw += S.spin * dt; const ux = Math.sin(S.yaw), uz = Math.cos(S.yaw);
      if (S.kind % 3 === 2) D.rig.setExternalPose(new V(p.x + ux * 2.5, p.y + h * 0.9, p.z + uz * 2.5), new V(p.x + ux * 102, p.y + h * 0.9 - 2, p.z + uz * 102), [30, 15, 7.5][S.kind % 9 % 3]);
      else { const back = S.kind % 3 === 1 ? 6 : 13, cx = p.x - ux * back, cz = p.z - uz * back; D.rig.setExternalPose(new V(cx, Math.max(p.y + h + 1 + back * 0.17, hf.getHeightAt(cx, cz) + 1), cz), new V(p.x, p.y + h + 1, p.z), 60); }
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}
export function stepLiveCamera(i) {
  const S = window.__OC_LIVE, tanks = window.__DEBUG.game.tanks.filter((t) => t.state && !t.combat?.destroyed);
  if (i % 3 === 0) { S.tank = tanks[(i * 7) % tanks.length]; S.yaw = S.tank.state.yaw + (S.tank.state.turretYaw ?? 0); S.kind = i / 3; }
  S.spin = [0, 0.6, -1.5, 3.8][i % 4];
}
export function stopLiveCamera() { window.__OC_LIVE.on = false; }

/** Page side: the free culler's switch over the last oracle frame's hidden set. */
export function setFreeCull(name) {
  const keep = (window.__OC_KEEP ??= new Map()); let casters = 0;
  for (const [o, m] of keep) o.layers.mask = m;
  keep.clear();
  const set = window.__OC_SETS?.[name] ?? [];
  for (const o of set) { keep.set(o, o.layers.mask); if (o.castShadow) { o.layers.set(29); casters++; } else o.layers.mask = 0; }
  return { objects: set.length, casters };
}

/** Sums of one view: draws and triangles, and what each arm hides, over all draws and by kind. */
export function summarizeRows(rows) {
  const out = { draws: 0, tris: 0, z: 0, a: 0, b: 0, c: 0, t: 0, w: 0, g: 0, gTris: 0, bad: 0, bTris: 0, cTris: 0, kinds: {} };
  for (const r of rows) {
    const k = (out.kinds[r.kind] ??= { draws: 0, z: 0, a: 0, b: 0, c: 0, t: 0, w: 0, g: 0, gTris: 0, bad: 0, bTris: 0, cTris: 0 });
    const arms = { z: !r.vz, a: r.vz && !r.va, b: r.vz && !r.vb };
    arms.c = arms.b && !r.vc; arms.t = arms.b && !r.vt; arms.w = arms.b && r.vw === false; arms.g = !!r.gated; arms.bad = !!r.gated && r.va;
    for (const o of [out, k]) {
      o.draws += r.calls; for (const [n, hit] of Object.entries(arms)) if (hit) o[n] += r.calls;
      if (arms.b) o.bTris += r.tris; if (arms.c) o.cTris += r.tris; if (arms.g) o.gTris += r.tris;
    }
    out.tris += r.tris;
  }
  return out;
}

/** Each arm against the untouched frames of its own half cycle: the median of the paired differences, its bootstrap 95 %
 * interval (a fixed seed) and how many pairs fell; `off2 - off` is the null, the interval any real change must clear. */
export function pairedArms(blocks) {
  const order = [...new Set(blocks.map((b) => b.arm))], halves = [];
  for (let i = 0; i + order.length <= blocks.length; i += order.length) halves.push(Object.fromEntries(blocks.slice(i, i + order.length).map((b) => [b.arm, b])));
  let seed = 1; const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  const judge = (diffs) => {
    const boots = Array.from({ length: 1000 }, () => median(diffs.map(() => diffs[Math.floor(rnd() * diffs.length)]))).sort((a, b) => a - b);
    const m = median(diffs), lo = boots[25], hi = boots[974], down = diffs.filter((d) => d < 0).length;
    return { median: m, lo, hi, down, pairs: diffs.length, text: `${m.toFixed(3)} [${lo.toFixed(3)}, ${hi.toFixed(3)}] ${down}/${diffs.length}` };
  };
  return order.filter((a) => a !== 'off').map((arm) => {
    const against = (h, k) => (arm === 'off2' ? h.off[k] : (h.off[k] + h.off2[k]) / 2);
    return { arm, draws: median(halves.map((h) => h[arm].draws - against(h, 'draws'))), base: median(halves.map((h) => h.off.threadMs)),
      thread: judge(halves.map((h) => h[arm].threadMs - against(h, 'threadMs'))), gpu: judge(halves.map((h) => h[arm].gpuMs - against(h, 'gpuMs'))) };
  });
}

const median = (xs) => { const s = xs.filter(Number.isFinite).sort((a, b) => a - b); return s.length ? (s.length % 2 ? s[s.length >> 1] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : null; };

async function main() {
  const arg = (name, fallback) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
  const root = path.resolve(arg('root', '.')), maps = arg('maps', 'verdant').split(','), tier = arg('tier', 'desktop');
  const preset = arg('preset', tier === 'desktop' ? 'high' : 'mobile');
  const [width, height] = arg('viewport', tier === 'desktop' ? '1920x1080' : '1280x720').split('x').map(Number);
  const liveS = Number(arg('live-s', 40)), rideCount = Number(arg('rides', 6)), tag = arg('tag', 'occlusion');
  const out = path.resolve(arg('out', path.join(root, '.qa-dev/occlusion-census')));
  const freeCull = process.argv.includes('--free-cull'), cycles = Number(arg('cycles', 16)), blockFrames = Number(arg('block-frames', 40)), settleMs = Number(arg('settle-ms', 150));
  /** --spin=<degrees a second>: the timed ride views turn about their tank while they are timed (what a turning camera costs). */
  const spin = Number(arg('spin', 0));
  /** --saturate=<n>: every timed frame draws its post chain n times, so the GPU never idles into a lower clock between frames. */
  const saturate = Number(arg('saturate', 1));
  /** --gate: the engine's own view gate judged on each pose (and --live-frames of the running battle): every draw it left out
   * must read hidden in arm (a). --lift / --shrink break it on purpose, and the check must then fail. */
  const gate = process.argv.includes('--gate'), liveFrames = Number(arg('live-frames', 0));
  const breaks = { liftM: Number(arg('lift', 0)), shrinkM: Number(arg('shrink', 0)) };
  const treeCull = process.argv.includes('--tree-cull'); // --free-cull --tree-cull: vegetation.ts's near-tree cull, off and on
  const kinds = arg('views', 'chase,drive,sniper').split(',');
  const occluders = arg('occluders', OCCLUDER_NAMES.join(',')).split(',');
  mkdirSync(out, { recursive: true });
  const report = { root, tier, preset, viewport: `${width}x${height}`, occluders, maps: {}, loadAtStart: os.loadavg().map((v) => +v.toFixed(1)) };
  let hold = null, browser = null, server = null;
  try {
    server = await openPreview(root, 0);
    hold = await openCaptureHold({ label: 'occlusion-census', timeoutMs: 12 * 60 * 60 * 1000, lockClass: freeCull ? 'timing' : 'render', command: 'tools/occlusion-census.mjs' });
    // (--queries=a;b;c: a page a query on each map, every one in this hold; the report's key is map?query)
    for (const [mapId, query] of maps.flatMap((m) => arg('queries', arg('query', '')).split(';').map((q) => [m, q]))) {
      const key = query ? `${mapId}?${query}` : mapId;
      await browser?.close().catch(() => {});
      browser = await launchGuardedBrowser(puppeteer, { headless: true, timeout: 120000, protocolTimeout: 600000,
        args: [...MAP_PROBE_BROWSER_ARGS, '--use-angle=metal', '--enable-gpu', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'] }, { label: 'occlusion-census' });
      const page = await browser.newPage(); const errors = [];
      page.on('pageerror', (e) => errors.push(String(e?.message ?? e).slice(0, 300)));
      const mobile = tier === 'mobile';
      await page.setViewport({ width, height, deviceScaleFactor: 1, isMobile: mobile, hasTouch: mobile });
      await page.evaluateOnNewDocument(installObservers, { preset, allies: 13, enemies: 14 });
      await page.goto(`http://127.0.0.1:${server.port}/?${['nosplash=1', `tier=${tier}`, query].filter(Boolean).join('&')}`, { waitUntil: 'domcontentloaded', timeout: 180000 });
      await page.waitForFunction(BOOT_LOADED_EXPRESSION, { timeout: 300000 });
      const catalog = await page.evaluate(() => window.__DEBUG.game.allTanks.map((e) => e.specId));
      await page.evaluate((ids) => { const f = window.__DEBUG.flags; f.forceRoster = ids; f.rosterExact = true; }, pinnedOpponents(catalog, 't90m', 27));
      await beginSoloBattle(page, { specId: 't90m', mapId, timeoutMs: 420000 });
      await page.evaluate(awaitTextures, 90000);
      await sleep(liveS * 1000);
      const live = [];
      if (gate && liveFrames) {
        await page.evaluate((cfg) => { window.__VIEW_GATE = Object.assign(window.__VIEW_GATE ?? {}, cfg, { hidden: [] }); }, breaks);
        await page.evaluate(startLiveCamera);
        for (let i = 0; i < liveFrames; i++) {
          await page.evaluate(stepLiveCamera, i);
          await sleep(120 + (i * 37) % 160);
          const frame = await page.evaluate(occlusionFrame, { occluders, plant: false }); const sum = summarizeRows(frame.rows);
          live.push({ i, draws: sum.draws, gated: sum.g, wrong: sum.bad, kinds: Object.fromEntries(Object.entries(sum.kinds).map(([k, x]) => [k, x.g])), names: frame.rows.filter((r) => r.gated && r.va).map((r) => `${r.path} ${r.name}`).slice(0, 6) });
        }
        await page.evaluate(stopLiveCamera);
        const gatedSum = live.reduce((s, f) => s + f.gated, 0);
        console.log(`${mapId} live: ${live.length} frames, ${gatedSum} draws left out (${(gatedSum / live.reduce((s, f) => s + f.draws, 0) * 100).toFixed(1)}%), WRONG ${live.reduce((s, f) => s + f.wrong, 0)} in ${live.filter((f) => f.wrong).length} frames ${JSON.stringify(live.find((f) => f.wrong)?.names ?? [])}`);
      }
      await page.evaluate(freezeBattle, 'pinned');
      const rides = await page.evaluate(sampleRides, rideCount);
      const map = (report.maps[key] = { live, rides, views: [], errors });
      const settle = async () => {
        await sleep(1200);
        await page.waitForFunction(grassSettled, { timeout: 20000, polling: 250 }).catch(() => {});
        await page.evaluate(settleResidencyTerrain).catch(() => null);
        await sleep(1200);
      };
      const views = [...rides.flatMap((ride, i) => kinds.map((kind) => ({ kind, ride, name: `${kind}-${i}` }))), { kind: 'centre-far', name: 'centre-far' }];
      if (gate) await page.evaluate((cfg) => { window.__VIEW_GATE = Object.assign(window.__VIEW_GATE ?? {}, cfg, { hidden: [] }); }, breaks);
      const cdp = freeCull ? await page.createCDPSession() : null;
      if (cdp) { await cdp.send('Performance.enable', { timeDomain: 'threadTicks' }); await page.evaluate(installFramePassTimer); if (saturate > 1) await page.evaluate((n) => { const P = window.__DEBUG.post, r = P.render; P.render = function (...a) { let out; for (let i = 0; i < n; i++) out = r.apply(this, a); return out; }; }, saturate); }
      for (const v of views) {
        if (v.ride) await page.evaluate(rideView, { ride: v.ride, kind: v.kind }); else await poseView(page, v.kind);
        await settle();
        const frame = await page.evaluate(occlusionFrame, { occluders });
        const sum = summarizeRows(frame.rows);
        const controls = { hidden: frame.controls.hidden ? !frame.controls.hidden.vb && !frame.controls.hidden.vc && frame.controls.hidden.vz : 'off screen', visible: !!frame.controls.visible?.va && !!frame.controls.visible?.vb };
        const pixels = gate ? await page.evaluate(gatePixels) : null;
        const gateStats = gate ? await page.evaluate(() => ({ ...window.__VIEW_GATE.stats })) : null;
        const record = { pixels, gateStats, name: v.name, kind: v.kind, enemyM: v.ride?.enemyM, ...sum, controls, timedOut: frame.timedOut, rows: frame.rows };
        if (freeCull) {
          const threadMs = async () => (await cdp.send('Performance.getMetrics')).metrics.find((m) => m.name === 'ThreadTime').value * 1000;
          record.free = { sets: {}, blocks: [] };
          const order = treeCull ? ['off', 'cull', 'off2'] : gate ? ['off', 'pools', 'ground', 'both', 'off2'] : ['off', 'hidden', 'empty', 'off2'];
          if (spin && v.ride) { await page.evaluate(startLiveCamera); await page.evaluate(({ id, rate }) => { const S = window.__OC_LIVE; S.tank = window.__DEBUG.game.tanks.find((t) => String(t.id) === id); S.kind = 0; S.yaw = S.tank.state.yaw; S.spin = rate; }, { id: v.ride.id, rate: spin * Math.PI / 180 }); }
          for (let c = 0; c < cycles; c++) for (const arm of [...order, ...[...order].reverse()]) {
            record.free.sets[arm] = treeCull ? await page.evaluate((a) => { window.__TREE_DEBUG = Object.assign(window.__TREE_DEBUG ?? {}, { noViewCull: a !== 'cull' }); return a; }, arm)
              : gate ? await page.evaluate((a) => { Object.assign(window.__VIEW_GATE, { off: a.startsWith('off'), pools: a !== 'ground', ground: a !== 'pools' }); return a; }, arm)
              : await page.evaluate(setFreeCull, arm);
            await sleep(settleMs);
            const t0 = await threadMs();
            const s = summarizePassFrames(await page.evaluate((cfg) => window.__FRAME_PASS_TIMER.sample(cfg), { frames: blockFrames, block: blockFrames, modes: ['whole'], flush: false, timeoutMs: 60000 }));
            record.free.blocks.push({ arm, threadMs: +((await threadMs() - t0) / s.frames).toFixed(3), gpuMs: s.gpuFrame.med, gpuP25: s.gpuFrame.p25, cpuMs: s.cpuFrame.med, draws: s.calls.med, foreignGpu: foreignGpuCpu() });
          }
          if (spin && v.ride) await page.evaluate(stopLiveCamera);
          await page.evaluate(setFreeCull, 'off');
          if (gate) await page.evaluate(() => { Object.assign(window.__VIEW_GATE, { off: false, pools: true, ground: true }); });
        }
        map.views.push(record);
        const pc = (x) => `${(100 * x / Math.max(1, sum.draws)).toFixed(1)}%`;
        console.log(`${mapId} ${v.name}: draws ${sum.draws} tris ${(sum.tris / 1e6).toFixed(2)}M empty ${pc(sum.z)} hidden a ${pc(sum.a)} b ${pc(sum.b)} c ${pc(sum.c)} t ${pc(sum.t)} w ${pc(sum.w)} ${gate ? `gated ${pc(sum.g)} (${sum.g} draws, ${(sum.gTris / 1e3).toFixed(0)}k tris) WRONG ${sum.bad} pixels ${pixels.ab}/${pixels.aa} ` : ''}controls ${controls.hidden === true ? 'ok' : controls.hidden || 'BAD'}/${controls.visible ? 'ok' : 'BAD'}${record.free ? ` free ${pairedArms(record.free.blocks).map((d) => `${d.arm} ${d.draws} draws, thread ${d.thread.text}, gpu ${d.gpu.text}`).join(' | ')}` : ''}`);
      }
      const real = map.views.filter((r) => r.kind !== 'centre-far');
      map.medianShare = Object.fromEntries(['z', 'a', 'b', 'c', 't', 'w'].map((k) => [k, +median(real.map((r) => r[k] / r.draws)).toFixed(3)]));
      console.log(`${key} median hidden share over ${real.length} battle poses: ${JSON.stringify(map.medianShare)}; errors ${errors.length}`);
      await page.close().catch(() => {});
    }
  } catch (error) { report.error = String(error?.stack ?? error).slice(0, 800); console.error(report.error); process.exitCode = 1; } finally {
    try { await browser?.close(); } catch { /* closed */ }
    try { await server?.close(); } catch { /* closed */ }
    await hold?.release?.();
    report.loadAtEnd = os.loadavg().map((v) => +v.toFixed(1));
    const file = path.join(out, `${tag}.json`); writeFileSync(file, JSON.stringify(report)); console.log(`wrote ${file}`);
  }
  process.exit(process.exitCode ?? 0);
}
if (isMainModule(import.meta.url)) await main();
